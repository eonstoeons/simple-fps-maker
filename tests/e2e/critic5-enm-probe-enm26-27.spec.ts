/**
 * Critic 5 (enemies) probe for ENM-26 (no enemy ends partly inside the player in a crowd) and ENM-27 (no jitter in queues
 * at one-cell gaps), in shapes the builders' tests do not use: the player in a corner, on stairs, in shallow water, on a
 * lift, crowded by fliers and leapers, friendly giants mixed in, a 512 map's far corner; queues of library creatures, gaps
 * with doors, a one-cell staircase through the wall, mixed sizes, an upper floor.
 */
import { expect, test, type Page } from '@playwright/test';
import { collectErrors } from './helpers';

test.describe.configure({ timeout: 900_000 });

async function home(page: Page): Promise<void> {
  await page.goto('/', { timeout: 120_000 });
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible({ timeout: 120_000 });
}

/**
 * In the page, after the map is built and the game started: run `secs` with all awake, the player kept alive (and, with
 * `strafe`, walking round), and report how far any enemy got inside its whole radius + the player's 0.24 (only while their
 * heights overlap), by kind.
 */
const overlap = (page: Page, secs: number, strafe = false) =>
  page.evaluate(
    ([secs, strafe]) => {
      const radius: Record<string, number> = { boss: 0.62, demon: 0.36, hound: 0.32, zombie: 0.3, soldier: 0.28, bloater: 0.38, skitter: 0.3, alien: 0.27, gunner: 0.34 };
      const height: Record<string, number> = { boss: 13, demon: 7.8, hound: 3.6, zombie: 6.2, soldier: 6.4, bloater: 6.4, skitter: 3, alien: 7.4, gunner: 7 };
      for (const c of window.sfm.creatures()) {
        radius[c.id] = c.radius;
        height[c.id] = c.height;
      }
      const p = window.sfm.play;
      p.holdTime(true);
      p.wakeAll();
      const worst: Record<string, { by: number; at: string }> = {};
      for (let t = 0; t < secs; t += 0.05) {
        p.setCondition(100000);
        const ctl = strafe ? { strafe: Math.sin(t * 0.7) > 0 ? 1 : -1, turn: 0.2, forward: Math.cos(t * 0.5) > 0 ? 0.5 : -0.5 } : {};
        const s = p.simulate(ctl, 0.05);
        for (const e of s.enemies) {
          if (e.mode === 'dead') continue;
          if (e.z >= s.z + 6 || e.z + height[e.type] <= s.z) continue;
          const d = Math.hypot(e.x - s.x, e.y - s.y);
          const by = radius[e.type] + 0.24 - d;
          if (by > (worst[e.type]?.by ?? 0.02)) worst[e.type] = { by: Math.round(by * 100) / 100, at: `${t.toFixed(2)} s, ${e.mode}, ${d.toFixed(2)} away, z ${e.z.toFixed(1)} vs ${s.z.toFixed(1)}` };
        }
      }
      return worst;
    },
    [secs, strafe] as const,
  );

/** A ring of `n` of `kinds` round (cx, cy), facing in. */
const ringJs = `
  const [kinds, n, cx, cy, r0, friendly] = args;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const d = r0 + (i % 3) * 2.5;
    const id = sfm.placeThing(Math.round(cx + Math.cos(a) * d), Math.round(cy + Math.sin(a) * d), kinds[i % kinds.length], { angle: ((a * 180) / Math.PI + 180) % 360 });
    if (id && friendly && i % 4 === 0) sfm.setThingProps(id, { friendly: true });
  }
`;

const ALL = ['enemy_trex', 'enemy_demon', 'enemy_hound', 'enemy_zombie', 'enemy_soldier', 'enemy_boss', 'enemy_bloater', 'enemy_skitter', 'enemy_boss_hell_beast', 'enemy_elephant', 'enemy_utahraptor', 'enemy_fantasy_troll'];
const FLIERS = ['enemy_giant_bat', 'enemy_vampire_bat', 'enemy_fantasy_wyvern', 'enemy_pteranodon', 'enemy_bug_giant_hornet', 'enemy_fantasy_harpy', 'enemy_quetzalcoatlus'];
const LEAPERS = ['enemy_hound', 'enemy_utahraptor', 'enemy_boss_hell_beast', 'enemy_boss_titan_beetle', 'enemy_boss_spider_queen'];

const CROWDS: { name: string; build: string; args: unknown[]; strafe?: boolean }[] = [
  {
    name: 'player in a room corner, 30 of all kinds',
    build: `sfm.createRoom(2, 2, 34, 34, { roomHeight: 48 }); sfm.placePlayerStart(3, 3, 45);`,
    args: [ALL, 30, 3.5, 3.5, 7, false],
  },
  {
    name: 'player half way up 3-wide stairs, 24 of all kinds',
    build: `sfm.createRoom(2, 2, 34, 34, { roomHeight: 48 }); sfm.createStairs({ x: 14, y: 17 }, { x: 21, y: 17 }, { width: 3, stepHeight: 1 }); sfm.placePlayerStart(17, 18, 0);`,
    args: [ALL, 24, 17.5, 18.5, 7, false],
  },
  {
    name: 'player in shallow water, 30 of all kinds',
    build: `sfm.createRoom(2, 2, 34, 34, { roomHeight: 48 }); sfm.setWater({ x: 10, y: 10, w: 16, h: 16 }, { depth: 'shallow' }); sfm.placePlayerStart(18, 18, 0);`,
    args: [ALL, 30, 18.5, 18.5, 6, false],
  },
  {
    name: 'player on a resting 3x3 lift, 24 of all kinds',
    build: `sfm.createRoom(2, 2, 34, 34, { roomHeight: 48 }); sfm.setLift([{x:17,y:17},{x:18,y:17},{x:19,y:17},{x:17,y:18},{x:18,y:18},{x:19,y:18},{x:17,y:19},{x:18,y:19},{x:19,y:19}], { to: 8 }); sfm.placePlayerStart(18, 18, 0);`,
    args: [ALL, 24, 18.5, 18.5, 7, false],
  },
  {
    name: '21 fliers',
    build: `sfm.createRoom(2, 2, 34, 34, { roomHeight: 48 }); sfm.placePlayerStart(18, 18, 0);`,
    args: [FLIERS, 21, 18.5, 18.5, 6, false],
  },
  {
    name: '20 leapers',
    build: `sfm.createRoom(2, 2, 34, 34, { roomHeight: 48 }); sfm.placePlayerStart(18, 18, 0);`,
    args: [LEAPERS, 20, 18.5, 18.5, 7, false],
  },
  {
    name: '30 of all kinds, every 4th made friendly',
    build: `sfm.createRoom(2, 2, 34, 34, { roomHeight: 48 }); sfm.placePlayerStart(18, 18, 0);`,
    args: [ALL, 30, 18.5, 18.5, 6, true],
  },
  {
    name: '30 of all kinds, the player walking about in the middle',
    build: `sfm.createRoom(2, 2, 34, 34, { roomHeight: 48 }); sfm.placePlayerStart(18, 18, 0);`,
    args: [ALL, 30, 18.5, 18.5, 6, false],
    strafe: true,
  },
  {
    name: '40 of all kinds at the far corner of a 512 map',
    build: `sfm.buildLevel({ width: 512, height: 512, rooms: [{ id: 'r', x: 476, y: 476, w: 36, h: 36, ceilingHeight: 48 }], start: 'r' }, { replace: true }); sfm.placePlayerStart(494, 494, 0);`,
    args: [ALL, 40, 494.5, 494.5, 7, false],
  },
];

for (const c of CROWDS)
  test(`ENM-26 probe: ${c.name}: none ends inside the player`, async ({ page }) => {
    const errors = collectErrors(page);
    await home(page);
    const started = await page.evaluate(
      async ([build, ringJs, args]) => {
        const sfm = window.sfm;
        await sfm.newProject('Crowd', 'empty');
        new Function('sfm', build)(sfm);
        new Function('sfm', 'args', ringJs)(sfm, args);
        return sfm.play.start();
      },
      [c.build, ringJs, c.args] as const,
    );
    expect(started).toBe(true);
    const worst = await overlap(page, 20, c.strafe);
    console.log(`[ENM-26 ${c.name}]`, JSON.stringify(worst));
    await page.screenshot({ path: `.agents/critic5-enm/shots/enm26-${c.name.replace(/[^a-z0-9]+/gi, '-').slice(0, 40)}.png` });
    expect(worst, 'kinds that ended inside the player (by how much)').toEqual({});
    expect(errors).toEqual([]);
  });

// ---------------------------------------------------------------- ENM-27: queues

/** How often each enemy turned back on itself between `from` and `to` s (as the gauntlet measures), away from the player. */
const jitter = (page: Page, from: number, to: number) =>
  page.evaluate(
    ([from, to]) => {
      const p = window.sfm.play;
      p.holdTime(true);
      p.wakeAll();
      const seen = new Map<string, { x: number; y: number; vx: number; vy: number; turns: number; at: string }>();
      for (let t = 0; t < to; t += 0.1) {
        p.setCondition(100000);
        const s = p.simulate({}, 0.1);
        for (const e of s.enemies) {
          const l = seen.get(e.id) ?? { x: e.x, y: e.y, vx: 0, vy: 0, turns: 0, at: '' };
          seen.set(e.id, l);
          const vx = e.x - l.x;
          const vy = e.y - l.y;
          const moving = Math.hypot(vx, vy) > 0.02;
          if (t >= from && moving && Math.hypot(l.vx, l.vy) > 0.02 && vx * l.vx + vy * l.vy < 0 && Math.hypot(e.x - s.x, e.y - s.y) > 2.5) {
            l.turns++;
            l.at = `a ${e.type} at ${e.x.toFixed(1)}, ${e.y.toFixed(1)} z ${e.z.toFixed(1)}`;
          }
          if (moving) {
            l.vx = vx;
            l.vy = vy;
          }
          l.x = e.x;
          l.y = e.y;
        }
      }
      return [...seen.values()].sort((a, b) => b.turns - a.turns).slice(0, 4);
    },
    [from, to] as const,
  );

/** The gauntlet's maze (walls at x 10, 16, 22 with one-cell gaps), with options. */
const mazeJs = `
  const [kinds, n, gap, doors, upstairs] = args;
  if (upstairs) { sfm.createRoom(1, 1, 8, 8); sfm.placePlayerStart(3, 3, 0); sfm.addFloor('top'); }
  sfm.createRoom(1, 1, 36, 22, { roomHeight: 32 });
  const walls = [];
  for (const [x, g] of [[10, 5], [16, 16], [22, 9]]) for (let y = 2; y <= 21; y++) if (y !== g) walls.push({ x, y });
  sfm.paint(walls, 'wall');
  if (doors) for (const [x, g] of [[10, 5], [16, 16], [22, 9]]) sfm.placeDoor(x, g);
  if (!upstairs) sfm.placePlayerStart(4, 11, 0);
  let k = 0;
  for (let y = 3; y <= 20 && k < n; y += gap) for (let x = 24; x <= 34 && k < n; x += gap) if (sfm.placeThing(x, y, kinds[k % kinds.length])) k++;
  if (upstairs) sfm.switchFloor(0);
  return k;
`;

const QUEUES: { name: string; args: unknown[]; from: number; to: number; teleport?: [number, number, number] }[] = [
  { name: 'forty library walkers (wolves, raptors, orcs, undead knights)', args: [['enemy_wolf', 'enemy_velociraptor', 'enemy_fantasy_orc', 'enemy_undead_knight'], 40, 2, false, false], from: 10, to: 20 },
  { name: 'forty of mixed sizes (Warlords, skitters, hounds, T-rex)', args: [['enemy_boss', 'enemy_skitter', 'enemy_hound', 'enemy_trex'], 40, 2, false, false], from: 15, to: 30 },
  { name: 'forty enemies at gaps with doors', args: [['enemy_zombie', 'enemy_soldier', 'enemy_demon', 'enemy_hound'], 40, 2, true, false], from: 10, to: 20 },
  { name: 'sixteen giants at gaps with doors', args: [['enemy_boss', 'enemy_boss_hell_beast', 'enemy_boss_alien_queen', 'enemy_trex'], 16, 3, true, false], from: 15, to: 30 },
  { name: 'forty enemies on the upper floor', args: [['enemy_zombie', 'enemy_soldier', 'enemy_demon', 'enemy_hound'], 40, 2, false, true], from: 10, to: 20, teleport: [4.5, 11.5, 1] },
];

for (const q of QUEUES)
  test(`ENM-27 probe: ${q.name} queued at one-cell gaps wait their turn`, async ({ page }) => {
    const errors = collectErrors(page);
    await home(page);
    const placed = await page.evaluate(
      async ([mazeJs, args]) => {
        const sfm = window.sfm;
        await sfm.newProject('Maze', 'empty');
        const n = new Function('sfm', 'args', mazeJs)(sfm, args) as number;
        if (!(await sfm.play.start())) return -1;
        return n;
      },
      [mazeJs, q.args] as const,
    );
    expect(placed).toBeGreaterThan(10);
    if (q.teleport) await page.evaluate(([x, y, f]) => window.sfm.play.teleport(x, y, f), q.teleport);
    const r = await jitter(page, q.from, q.to);
    console.log(`[ENM-27 ${q.name}] placed ${placed}:`, JSON.stringify(r));
    await page.screenshot({ path: `.agents/critic5-enm/shots/enm27-${q.name.replace(/[^a-z0-9]+/gi, '-').slice(0, 40)}.png` });
    expect(r[0].turns, `turned back on itself most: ${r[0].at} (then ${r.slice(1).map((x) => x.turns).join(', ')})`).toBeLessThanOrEqual(5);
    expect(errors).toEqual([]);
  });

test('ENM-27 probe: a crowd queued at a one-cell staircase through a wall, up to the player on a platform', async ({ page }) => {
  const errors = collectErrors(page);
  await home(page);
  await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('Stair queue', 'empty');
    sfm.createRoom(1, 1, 36, 22, { roomHeight: 32 });
    // A wall at x 14 with a one-cell staircase through it (row 11) rising west to a platform 6 steps up (x 2..9).
    const walls = [];
    for (let y = 2; y <= 21; y++) if (y !== 11) walls.push({ x: 14, y });
    sfm.paint(walls, 'wall');
    sfm.createStairs({ x: 15, y: 11 }, { x: 10, y: 11 }, { stepHeight: 1 });
    sfm.placePlayerStart(5, 11, 0);
    const kinds = ['enemy_zombie', 'enemy_soldier', 'enemy_demon', 'enemy_hound', 'enemy_boss'] as const;
    let n = 0;
    for (let y = 3; y <= 20 && n < 30; y += 2) for (let x = 20; x <= 34 && n < 30; x += 2) if (sfm.placeThing(x, y, kinds[n % kinds.length])) n++;
  });
  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  const r = await jitter(page, 10, 20);
  console.log('[ENM-27 stair queue]', JSON.stringify(r));
  expect(r[0].turns, `turned back on itself most: ${r[0].at}`).toBeLessThanOrEqual(5);
  expect(errors).toEqual([]);
});
