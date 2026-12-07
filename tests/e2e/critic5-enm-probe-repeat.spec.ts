/**
 * Critic 5 (enemies) probe: the same scene run again and again, for two held-out failures that an earlier probe of the same
 * scene passed. ENM-27: how often does any one enemy turn back on itself at a one-cell gap (the builders' test allows 5 in
 * 10 s), for library walkers and for the builders' own forty? ENM-26: with friendly creatures mixed in and the player
 * walking about, which ones end inside the player: friendly or hostile?
 */
import { expect, test, type Page } from '@playwright/test';
import { collectErrors } from './helpers';

test.describe.configure({ timeout: 900_000 });

async function home(page: Page): Promise<void> {
  await page.goto('/', { timeout: 120_000 });
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible({ timeout: 120_000 });
}

const MAZE = `
  const [kinds, n] = args;
  sfm.createRoom(1, 1, 36, 22, { roomHeight: 32 });
  const walls = [];
  for (const [x, g] of [[10, 5], [16, 16], [22, 9]]) for (let y = 2; y <= 21; y++) if (y !== g) walls.push({ x, y });
  sfm.paint(walls, 'wall');
  sfm.placePlayerStart(4, 11, 0);
  let k = 0;
  for (let y = 3; y <= 20 && k < n; y += 2) for (let x = 24; x <= 34 && k < n; x += 2) if (sfm.placeThing(x, y, kinds[k % kinds.length])) k++;
  return k;
`;

for (const set of [
  { name: 'library walkers', kinds: ['enemy_wolf', 'enemy_velociraptor', 'enemy_fantasy_orc', 'enemy_undead_knight'] },
  { name: "the builders' forty", kinds: ['enemy_zombie', 'enemy_soldier', 'enemy_demon', 'enemy_hound'] },
])
  test.skip(`ENM-27 repeat: ${set.name} at one-cell gaps, 10 runs`, async ({ page }) => {
    const errors = collectErrors(page);
    await home(page);
    const runs: string[] = [];
    let over = 0;
    for (let run = 0; run < 10; run++) {
      const r = await page.evaluate(
        async ([maze, kinds]) => {
          const sfm = window.sfm;
          sfm.play.stop();
          await sfm.newProject('Maze', 'empty');
          new Function('sfm', 'args', maze)(sfm, [kinds, 40]);
          await sfm.play.start();
          const p = sfm.play;
          p.holdTime(true);
          p.wakeAll();
          const seen = new Map<string, { x: number; y: number; vx: number; vy: number; turns: number; at: string }>();
          for (let t = 0; t < 20; t += 0.1) {
            p.setCondition(100000);
            const s = p.simulate({}, 0.1);
            for (const e of s.enemies) {
              const l = seen.get(e.id) ?? { x: e.x, y: e.y, vx: 0, vy: 0, turns: 0, at: '' };
              seen.set(e.id, l);
              const vx = e.x - l.x;
              const vy = e.y - l.y;
              const moving = Math.hypot(vx, vy) > 0.02;
              if (t >= 10 && moving && Math.hypot(l.vx, l.vy) > 0.02 && vx * l.vx + vy * l.vy < 0 && Math.hypot(e.x - s.x, e.y - s.y) > 2.5) {
                l.turns++;
                l.at = `${e.type} ${e.x.toFixed(1)},${e.y.toFixed(1)}`;
              }
              if (moving) {
                l.vx = vx;
                l.vy = vy;
              }
              l.x = e.x;
              l.y = e.y;
            }
          }
          const top = [...seen.values()].sort((a, b) => b.turns - a.turns).slice(0, 3);
          return { top: top.map((x) => x.turns), at: top[0].at };
        },
        [MAZE, set.kinds] as const,
      );
      if (r.top[0] > 5) over++;
      runs.push(`run ${run}: ${r.top.join(', ')} (${r.at})`);
    }
    console.log(`[ENM-27 repeat ${set.name}] over 5 in ${over} of 10\n  ${runs.join('\n  ')}`);
    expect(errors).toEqual([]);
  });

test('ENM-26 repeat: friendly creatures mixed in, the player walking about: who ends inside the player', async ({ page }) => {
  const errors = collectErrors(page);
  await home(page);
  const ALL = ['enemy_trex', 'enemy_demon', 'enemy_hound', 'enemy_zombie', 'enemy_soldier', 'enemy_boss', 'enemy_bloater', 'enemy_skitter', 'enemy_boss_hell_beast', 'enemy_elephant', 'enemy_utahraptor', 'enemy_fantasy_troll'];
  const out: string[] = [];
  const cases: [string, number, boolean][] = [];
  for (let i = 0; i < 40; i++) cases.push([`friendly every 4th, walking, run ${i}`, 4, true]);
  for (const [label, friendlyEvery, strafe] of cases) {
    const r = await page.evaluate(
      async ([ALL, friendlyEvery, strafe]) => {
        const sfm = window.sfm;
        sfm.play.stop();
        await sfm.newProject('Crowd', 'empty');
        sfm.createRoom(2, 2, 34, 34, { roomHeight: 48 });
        sfm.placePlayerStart(18, 18, 0);
        const friends = new Set<string>();
        for (let i = 0; i < 30; i++) {
          const a = (i / 30) * Math.PI * 2;
          const d = 6 + (i % 3) * 2.5;
          const id = sfm.placeThing(Math.round(18.5 + Math.cos(a) * d), Math.round(18.5 + Math.sin(a) * d), ALL[i % ALL.length] as 'enemy_zombie', { angle: ((a * 180) / Math.PI + 180) % 360 });
          if (id && friendlyEvery && i % friendlyEvery === 0) {
            sfm.setThingProps(id, { friendly: true });
            friends.add(id);
          }
        }
        const radius: Record<string, number> = { boss: 0.62, demon: 0.36, hound: 0.32, zombie: 0.3, soldier: 0.28, bloater: 0.38, skitter: 0.3, alien: 0.27, gunner: 0.34 };
        const height: Record<string, number> = { boss: 13, demon: 7.8, hound: 3.6, zombie: 6.2, soldier: 6.4, bloater: 6.4, skitter: 3, alien: 7.4, gunner: 7 };
        for (const c of sfm.creatures()) {
          radius[c.id] = c.radius;
          height[c.id] = c.height;
        }
        await sfm.play.start();
        const p = sfm.play;
        p.holdTime(true);
        p.wakeAll();
        const worst: Record<string, string> = {};
        const best: Record<string, number> = {};
        let prev = p.simulate({}, 0.01);
        for (let t = 0; t < 20; t += 0.05) {
          p.setCondition(100000);
          const s = p.simulate(strafe ? { strafe: Math.sin(t * 0.7) > 0 ? 1 : -1, turn: 0.2, forward: Math.cos(t * 0.5) > 0 ? 0.5 : -0.5 } : {}, 0.05);
          for (const e of s.enemies) {
            if (e.mode === 'dead' || e.z >= s.z + 6 || e.z + height[e.type] <= s.z) continue;
            const by = radius[e.type] + 0.24 - Math.hypot(e.x - s.x, e.y - s.y);
            const k = `${s.onGround ? 'ON THE GROUND' : 'in the air'}: ${friends.has(e.id) ? 'FRIENDLY' : 'hostile'} ${e.type}`;
            if (by > (best[k] ?? 0.02)) {
              best[k] = by;
              const pe = prev.enemies.find((q) => q.id === e.id);
              const before = pe ? radius[e.type] + 0.24 - Math.hypot(pe.x - prev.x, pe.y - prev.y) : NaN;
              // Who closed the gap this step: the gap with only the enemy's move, and with only the player's.
              const enemyOnly = pe ? radius[e.type] + 0.24 - Math.hypot(e.x - prev.x, e.y - prev.y) : NaN;
              const playerOnly = pe ? radius[e.type] + 0.24 - Math.hypot(pe.x - s.x, pe.y - s.y) : NaN;
              worst[k] = `${by.toFixed(2)} in at ${t.toFixed(2)} s, ${e.mode}; a step before ${before.toFixed(2)}, enemy's move alone ${enemyOnly.toFixed(2)}, player's move alone ${playerOnly.toFixed(2)}; enemy moved ${pe ? Math.hypot(e.x - pe.x, e.y - pe.y).toFixed(2) : '?'}, player ${Math.hypot(s.x - prev.x, s.y - prev.y).toFixed(2)}, z ${e.z.toFixed(1)}/${s.z.toFixed(1)}`;
            }
          }
          prev = s;
        }
        return worst;
      },
      [ALL, friendlyEvery, strafe] as const,
    );
    if (Object.keys(r).length) out.push(`${label}: ${JSON.stringify(r)}`);
  }
  console.log(`[ENM-26 repeat] ${cases.length} runs, ${out.length} with an overlap: ` + out.join(' || '));
  expect(errors).toEqual([]);
});
