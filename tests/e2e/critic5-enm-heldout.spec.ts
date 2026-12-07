/**
 * Critic 5 (enemies): held-out tests for ENM-2, ENM-23, ENM-26, ENM-27, ENM-29 and ENM-30, written without the builders'
 * reports. Shapes a player meets that the builders' tests do not use: upper floors, closed and locked doors, the far edge of
 * a 512 map, solid props, shallow water, stairs, lifts, crowds of fliers and leapers, library creatures, friendly creatures
 * (STY-48) mixed in, and the same checks in an exported game opened from a file with no network.
 */
import { expect, test, type Browser, type Page } from '@playwright/test';
import { mkdirSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { collectErrors } from './helpers';

test.describe.configure({ timeout: 600_000 });

async function home(page: Page): Promise<void> {
  await page.goto('/', { timeout: 120_000 });
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible({ timeout: 120_000 });
}

// ---------------------------------------------------------------- ENM-2: no dead zone

/** In the page: the enemy `id` at (ex, ey) on `floor`, the player `d` west of it, all awake: in 10 s, does it fight or get away? */
const fightOrFlee = (page: Page, id: string, ex: number, ey: number, d: number, floor = 0) =>
  page.evaluate(
    ([id, ex, ey, d, floor]) => {
      const p = window.sfm.play;
      p.moveEnemy(id, ex, ey, floor);
      p.teleport(ex - d, ey, floor);
      p.face(0);
      p.wakeAll();
      let s = p.simulate({}, 0.05);
      const e0 = s.enemies.find((e) => e.id === id)!;
      let fought = false;
      let moved = 0;
      for (let t = 0; t < 10 && !fought; t += 0.1) {
        p.setCondition(100);
        s = p.simulate({}, 0.1);
        const e = s.enemies.find((q) => q.id === id)!;
        fought = s.health < 100 || e.mode === 'attack';
        moved = Math.max(moved, Math.hypot(e.x - e0.x, e.y - e0.y));
      }
      return fought || moved > 1;
    },
    [id, ex, ey, d, floor] as const,
  );

const RANGED = ['enemy_soldier', 'enemy_alien', 'enemy_boss', 'enemy_alien_sniper', 'enemy_ppl_rocket_soldier', 'enemy_ppl_sniper', 'enemy_alien_drone', 'enemy_boss_giant_mech'];

const DEAD_END = `
  sfm.createRoom(2, 2, 26, 14, { roomHeight: 24 });
  const w = [];
  for (let x = 14; x <= 26; x++) for (let y = 3; y <= 14; y++) if (y !== 8) w.push({ x, y });
  sfm.paint(w, 'wall');
`;

const SHAPES: { name: string; js: string; ex: number; ey: number; floor?: number }[] = [
  {
    name: 'at the dead end of a corridor on the upper floor',
    js: `sfm.createRoom(2, 2, 10, 10); sfm.placePlayerStart(5, 5, 0); sfm.addFloor('top'); ${DEAD_END} const id = sfm.placeThing(26, 8, type, { angle: 180 }); sfm.switchFloor(0); return id;`,
    ex: 26.5,
    ey: 8.5,
    floor: 1,
  },
  {
    name: 'backed against a closed, locked door at the end of a corridor',
    js: `${DEAD_END} sfm.createRoom(27, 4, 8, 9, { roomHeight: 24 }); sfm.paint([{ x: 27, y: 8 }], 'floor'); sfm.placeDoor(26, 8, { key: 'red' }); sfm.placePlayerStart(5, 8, 0); return sfm.placeThing(25, 8, type, { angle: 180 });`,
    ex: 25.5,
    ey: 8.5,
  },
  {
    name: 'at a dead end by the far edge of a 512 x 512 map',
    js: `sfm.buildLevel({ width: 512, height: 512, rooms: [{ id: 'r', x: 482, y: 490, w: 30, h: 16, ceilingHeight: 24 }], start: 'r' }, { replace: true });
      const w = []; for (let x = 496; x <= 510; x++) for (let y = 491; y <= 504; y++) if (y !== 498) w.push({ x, y }); sfm.paint(w, 'wall');
      return sfm.placeThing(510, 498, type, { angle: 180 });`,
    ex: 510.5,
    ey: 498.5,
  },
  {
    name: 'in the open, backed against solid crates on three sides',
    js: `sfm.createRoom(2, 2, 26, 16, { roomHeight: 24 });
      const art = sfm.props({ mount: 'stand' }).find((p) => /crate|box/i.test(p.name ?? p.id))?.id ?? sfm.props({ mount: 'stand' })[0].id;
      for (const [x, y] of [[16, 9], [17, 9], [16, 11], [17, 11], [17, 10]]) sfm.placeThing(x, y, 'decoration', { props: { art, solid: true, size: 1.5 } });
      sfm.placePlayerStart(5, 10, 0); return sfm.placeThing(16, 10, type, { angle: 180 });`,
    ex: 16.5,
    ey: 10.5,
  },
  {
    name: 'at the top of a one-cell staircase that ends in a dead end',
    js: `${DEAD_END} sfm.createStairs({ x: 20, y: 8 }, { x: 26, y: 8 }, { stepHeight: 1 }); sfm.placePlayerStart(5, 8, 0); return sfm.placeThing(26, 8, type, { angle: 180 });`,
    ex: 26.5,
    ey: 8.5,
  },
];

for (const shape of SHAPES)
  test(`ENM-2: ranged enemies ${shape.name}, the player close: they fight or get away`, async ({ page }) => {
    const errors = collectErrors(page);
    await home(page);
    const quiet: string[] = [];
    for (const type of RANGED) {
      const id = await page.evaluate(
        async ([js, type]) => {
          const sfm = window.sfm;
          sfm.play.stop();
          await sfm.newProject('Dead zone', 'empty');
          const id = new Function('sfm', 'type', js)(sfm, type) as string | null;
          if (!id || !(await sfm.play.start())) return null;
          sfm.play.holdTime(true);
          return id;
        },
        [shape.js, type] as const,
      );
      if (!id) {
        quiet.push(`${type}: not built`);
        continue;
      }
      for (const d of [0.7, 1.7]) if (!(await fightOrFlee(page, id, shape.ex, shape.ey, d, shape.floor))) quiet.push(`${type} ${d} away`);
    }
    expect(quiet, 'neither attacked nor got away in 10 s').toEqual([]);
    expect(errors).toEqual([]);
  });

test('ENM-2 / STY-48: a ranged creature made friendly, cornered with the player close, never attacks (and a hostile one beside it does)', async ({ page }) => {
  const errors = collectErrors(page);
  await home(page);
  const r = await page.evaluate(async (deadEnd) => {
    const sfm = window.sfm;
    await sfm.newProject('Friendly corner', 'empty');
    new Function('sfm', deadEnd)(sfm);
    sfm.placePlayerStart(5, 8, 0);
    const friend = sfm.placeThing(26, 8, 'enemy_alien_sniper', { angle: 180 })!;
    sfm.setThingProps(friend, { friendly: true });
    const foe = sfm.placeThing(5, 12, 'enemy_alien_sniper', { angle: 90 })!;
    await sfm.play.start();
    const p = sfm.play;
    p.holdTime(true);
    p.teleport(25.8, 8.5);
    p.face(0);
    p.wakeAll();
    let friendAttacked = false;
    for (let t = 0; t < 12; t += 0.1) {
      p.setCondition(100);
      const s = p.simulate({}, 0.1);
      friendAttacked ||= s.enemies.find((e) => e.id === friend)!.mode === 'attack';
    }
    // The hostile one, cornered too: it fights.
    p.moveEnemy(foe, 26.5, 8.5);
    p.moveEnemy(friend, 5.5, 12.5);
    p.teleport(25.8, 8.5);
    let foeFought = false;
    for (let t = 0; t < 10 && !foeFought; t += 0.1) {
      p.setCondition(100);
      const s = p.simulate({}, 0.1);
      foeFought = s.health < 100 || s.enemies.find((e) => e.id === foe)!.mode === 'attack';
    }
    return { friendAttacked, foeFought };
  }, DEAD_END);
  expect(r.friendAttacked, 'the friendly sniper attacked').toBe(false);
  expect(r.foeFought, 'the hostile sniper, cornered, fought').toBe(true);
  expect(errors).toEqual([]);
});

// ---------------------------------------------------------------- ENM-23: the map check on creatures too tall for their room

test('ENM-23: the map check on tall creatures: "a" or "an", a boss by its name, a height above the room, the floor named upstairs', async ({ page }) => {
  const errors = collectErrors(page);
  await home(page);
  const r = await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('Low rooms', 'empty');
    sfm.createRoom(2, 2, 30, 12, { roomHeight: 7 });
    sfm.placePlayerStart(4, 4, 0);
    const ids: Record<string, string> = {};
    for (const [i, type] of ['enemy_boss', 'enemy_elephant', 'enemy_fantasy_troll', 'enemy_boss_dragon', 'enemy_demon', 'enemy_undead_executioner'].entries())
      ids[type] = sfm.placeThing(6 + i * 3, 8, type as 'enemy_zombie') ?? '';
    const all = new Map(sfm.problems().map((p) => [p.id, p.message]));
    const said = Object.fromEntries(Object.entries(ids).map(([k, id]) => [k, all.get(`enemy-too-tall:${id}`) ?? null]));
    sfm.addFloor('top');
    sfm.createRoom(2, 2, 12, 12);
    const up = sfm.placeThing(6, 6, 'enemy_trex')!;
    const upSaid = sfm.problems().find((p) => p.id === `enemy-too-tall:${up}`)?.message ?? null;
    return { said, upSaid };
  });
  expect(r.said.enemy_boss).toBe('A Warlord is 13 steps tall, but its room is only 7 steps high.');
  expect(r.said.enemy_elephant).toBe('An elephant is 11.8 steps tall, but its room is only 7 steps high.');
  expect(r.said.enemy_fantasy_troll).toBe('A troll is 8.4 steps tall, but its room is only 7 steps high.');
  expect(r.said.enemy_boss_dragon).toBe('A Dragon is 16 steps tall, but its room is only 7 steps high.');
  expect(r.said.enemy_demon).toBe('A fire demon is 7.8 steps tall, but its room is only 7 steps high.');
  expect(r.said.enemy_undead_executioner).toBe('An undead executioner is 8 steps tall, but its room is only 7 steps high.');
  expect(r.upSaid).toMatch(/^A tyrannosaurus rex on .+ is 16\.6 steps tall, but its room is only 8 steps high\.$/);
  expect(errors).toEqual([]);
});

// ---------------------------------------------------------------- ENM-26: crowds never end inside the player

/** Run `secs` with all awake and report, by kind, how far any came inside its whole radius + the player's 0.24 (heights overlapping). */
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
      const friends: string[] = (window as unknown as { __friends?: string[] }).__friends ?? [];
      const worst: Record<string, number> = {};
      const how: Record<string, string> = {};
      const landed = new Set<string>();
      let checked = 0;
      let prev = p.simulate({}, 0.01);
      for (let t = 0; t < secs; t += 0.05) {
        p.setCondition(100000);
        const s = p.simulate(strafe ? { strafe: Math.sin(t * 0.7) > 0 ? 1 : -1, turn: 0.2, forward: Math.cos(t * 0.5) > 0 ? 0.5 : -0.5 } : {}, 0.05);
        for (const e of s.enemies) {
          if (e.mode === 'dead' || e.z >= s.z + 6 || e.z + height[e.type] <= s.z) continue;
          if (radius[e.type] === undefined) throw new Error('no radius for ' + e.type);
          const by = radius[e.type] + 0.24 - Math.hypot(e.x - s.x, e.y - s.y);
          // A player knocked into the air by a big creature's blow, moving, can come down into others' heads (bodies have no
          // tops) and stay inside them: another bug (see critic5-enm-probe-repeat), not enemies pressing in. Those are left
          // out until they part.
          if (!s.onGround) {
            if (by > 0.02) landed.add(e.id);
            continue;
          }
          if (landed.has(e.id)) {
            if (by <= 0.02) landed.delete(e.id);
            continue;
          }
          checked++;
          if (by > (worst[e.type] ?? 0.02)) {
            worst[e.type] = Math.round(by * 100) / 100;
            const pe = prev.enemies.find((q) => q.id === e.id);
            const gap = (ex: number, ey: number, px: number, py: number) => (radius[e.type] + 0.24 - Math.hypot(ex - px, ey - py)).toFixed(2);
            how[e.type] = `${friends.includes(e.id) ? 'friendly' : 'hostile'} ${e.type} ${by.toFixed(2)} in at ${t.toFixed(2)} s (${e.mode}); a step before ${pe ? gap(pe.x, pe.y, prev.x, prev.y) : '?'}; with only its move ${pe ? gap(e.x, e.y, prev.x, prev.y) : '?'}, only the player's ${pe ? gap(pe.x, pe.y, s.x, s.y) : '?'}`;
          }
        }
        prev = s;
      }
      if (Object.keys(how).length) console.log('[ENM-26 overlap] ' + Object.values(how).join(' | '));
      return { worst, checked, how };
    },
    [secs, strafe] as const,
  );

const ring = `
  const [kinds, n, cx, cy, r0] = args;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const d = r0 + (i % 3) * 2.5;
    const id = sfm.placeThing(Math.round(cx + Math.cos(a) * d), Math.round(cy + Math.sin(a) * d), kinds[i % kinds.length], { angle: ((a * 180) / Math.PI + 180) % 360 });
    if (id && args[5] && i % 4 === 0) {
      sfm.setThingProps(id, { friendly: true });
      (window.__friends = window.__friends || []).push(id);
    }
  }
`;

const ALL = ['enemy_trex', 'enemy_demon', 'enemy_hound', 'enemy_zombie', 'enemy_soldier', 'enemy_boss', 'enemy_bloater', 'enemy_skitter', 'enemy_boss_hell_beast', 'enemy_elephant', 'enemy_utahraptor', 'enemy_fantasy_troll'];

for (const c of [
  { name: 'the player in a corner, 30 of all kinds', build: `sfm.createRoom(2, 2, 34, 34, { roomHeight: 48 }); sfm.placePlayerStart(3, 3, 45);`, args: [ALL, 30, 3.5, 3.5, 7] },
  {
    name: 'the player half way up wide stairs',
    build: `sfm.createRoom(2, 2, 34, 34, { roomHeight: 48 }); sfm.createStairs({ x: 14, y: 17 }, { x: 21, y: 17 }, { width: 3, stepHeight: 1 }); sfm.placePlayerStart(17, 18, 0);`,
    args: [ALL, 24, 17.5, 18.5, 7],
  },
  {
    name: 'fliers and leapers',
    build: `sfm.createRoom(2, 2, 34, 34, { roomHeight: 48 }); sfm.placePlayerStart(18, 18, 0);`,
    args: [['enemy_giant_bat', 'enemy_fantasy_wyvern', 'enemy_pteranodon', 'enemy_hound', 'enemy_utahraptor', 'enemy_boss_hell_beast', 'enemy_boss_titan_beetle'], 28, 18.5, 18.5, 6],
  },
  {
    name: 'every 4th made friendly, the player walking about',
    build: `sfm.createRoom(2, 2, 34, 34, { roomHeight: 48 }); sfm.placePlayerStart(18, 18, 0);`,
    args: [ALL, 30, 18.5, 18.5, 6, true],
    strafe: true,
  },
  {
    name: 'at the far corner of a 512 map',
    build: `sfm.buildLevel({ width: 512, height: 512, rooms: [{ id: 'r', x: 476, y: 476, w: 36, h: 36, ceilingHeight: 48 }], start: 'r' }, { replace: true }); sfm.placePlayerStart(494, 494, 0);`,
    args: [ALL, 40, 494.5, 494.5, 7],
  },
])
  test(`ENM-26: crowds, ${c.name}: none ends inside the player`, async ({ page }) => {
    const errors = collectErrors(page);
    await home(page);
    expect(
      await page.evaluate(
        async ([build, ring, args]) => {
          const sfm = window.sfm;
          await sfm.newProject('Crowd', 'empty');
          new Function('sfm', build)(sfm);
          new Function('sfm', 'args', ring)(sfm, args);
          return sfm.play.start();
        },
        [c.build, ring, c.args] as const,
      ),
    ).toBe(true);
    const r = await overlap(page, 20, c.strafe);
    expect(r.checked, 'enemies were measured').toBeGreaterThan(1000);
    expect(r.worst, `kinds that ended inside the player, by how much: ${Object.values(r.how).join(' | ')}`).toEqual({});
    expect(errors).toEqual([]);
  });

test('ENM-26: critic 4\'s giants crowd at its first tolerance (0.02): none comes closer than it walks up alone', async ({ page }) => {
  const errors = collectErrors(page);
  await home(page);
  const kinds = ['enemy_boss_dragon', 'enemy_boss_titan_beetle', 'enemy_boss_hell_beast', 'enemy_boss_alien_queen', 'enemy_boss', 'enemy_trex'];
  const r = await page.evaluate(async (kinds) => {
    const sfm = window.sfm;
    const radius: Record<string, number> = Object.fromEntries(sfm.creatures().map((c) => [c.type, c.radius]));
    radius.enemy_boss = 0.62;
    const alone: Record<string, number> = {};
    for (const k of kinds) {
      sfm.play.stop();
      await sfm.newProject('Alone', 'empty');
      sfm.createRoom(2, 2, 32, 32, { roomHeight: 48 });
      sfm.placePlayerStart(18, 18, 0);
      sfm.placeThing(25, 18, k as 'enemy_zombie', { angle: 180 });
      await sfm.play.start();
      const p = sfm.play;
      p.holdTime(true);
      p.wakeAll();
      let min = Infinity;
      for (let t = 0; t < 12; t += 0.05) {
        p.setCondition(100000);
        const s = p.simulate({}, 0.05);
        min = Math.min(min, Math.hypot(s.enemies[0].x - s.x, s.enemies[0].y - s.y));
      }
      alone[k] = min;
    }
    sfm.play.stop();
    await sfm.newProject('Crowd', 'empty');
    sfm.createRoom(2, 2, 34, 34, { roomHeight: 48 });
    sfm.placePlayerStart(18, 18, 0);
    for (let i = 0; i < 18; i++) {
      const a = (i / 18) * Math.PI * 2;
      const d = 7 + (i % 3) * 3;
      sfm.placeThing(Math.round(18 + Math.cos(a) * d), Math.round(18 + Math.sin(a) * d), kinds[i % kinds.length] as 'enemy_zombie', { angle: ((a * 180) / Math.PI + 180) % 360 });
    }
    await sfm.play.start();
    const p = sfm.play;
    p.holdTime(true);
    p.wakeAll();
    const worst: Record<string, string> = {};
    for (let t = 0; t < 20; t += 0.05) {
      p.setCondition(100000);
      const s = p.simulate({}, 0.05);
      for (const e of s.enemies) {
        if (e.mode === 'dead') continue;
        const k = 'enemy_' + e.type;
        if (alone[k] === undefined || radius[k] === undefined) throw new Error('unknown kind ' + k);
        const d = Math.hypot(e.x - s.x, e.y - s.y);
        const line = Math.min(alone[k], radius[k] + 0.24);
        if (d < line - 0.02 && !worst[k]) worst[k] = `${d.toFixed(3)} away (alone ${alone[k].toFixed(3)}, body ${radius[k]}) at ${t.toFixed(2)} s`;
      }
    }
    return { worst, alone };
  }, kinds);
  console.log('[ENM-26 strict] alone:', JSON.stringify(r.alone), 'worst:', JSON.stringify(r.worst));
  expect(r.worst).toEqual({});
  expect(errors).toEqual([]);
});

// ---------------------------------------------------------------- ENM-27: queues at one-cell gaps

const MAZE = `
  const [kinds, n, gap, doors, room] = args;
  sfm.createRoom(1, 1, 36, 22, room ? { roomHeight: room } : {});
  const walls = [];
  for (const [x, g] of [[10, 5], [16, 16], [22, 9]]) for (let y = 2; y <= 21; y++) if (y !== g) walls.push({ x, y });
  sfm.paint(walls, 'wall');
  if (doors) for (const [x, g] of [[10, 5], [16, 16], [22, 9]]) sfm.placeDoor(x, g);
  sfm.placePlayerStart(4, 11, 0);
  let k = 0;
  for (let y = 3; y <= 20 && k < n; y += gap) for (let x = 24; x <= 34 && k < n; x += gap) if (sfm.placeThing(x, y, kinds[k % kinds.length])) k++;
  return k;
`;

for (const q of [
  { name: 'forty enemies in an ordinary 8-step room (the builders\' test uses 32)', args: [['enemy_zombie', 'enemy_soldier', 'enemy_demon', 'enemy_hound'], 40, 2, false, 0], from: 10, to: 20 },
  { name: 'forty library walkers', args: [['enemy_wolf', 'enemy_velociraptor', 'enemy_fantasy_orc', 'enemy_undead_knight'], 40, 2, false, 32], from: 10, to: 20 },
  { name: 'forty of mixed sizes', args: [['enemy_boss', 'enemy_skitter', 'enemy_hound', 'enemy_trex'], 40, 2, false, 32], from: 15, to: 30 },
  { name: 'forty enemies at gaps with doors', args: [['enemy_zombie', 'enemy_soldier', 'enemy_demon', 'enemy_hound'], 40, 2, true, 32], from: 10, to: 20 },
  { name: 'sixteen giants at gaps with doors', args: [['enemy_boss', 'enemy_boss_hell_beast', 'enemy_boss_alien_queen', 'enemy_trex'], 16, 3, true, 32], from: 15, to: 30 },
])
  test(`ENM-27: ${q.name}, queued at one-cell gaps, wait their turn`, async ({ page }) => {
    const errors = collectErrors(page);
    await home(page);
    const placed = await page.evaluate(
      async ([maze, args]) => {
        const sfm = window.sfm;
        await sfm.newProject('Maze', 'empty');
        const n = new Function('sfm', 'args', maze)(sfm, args) as number;
        return (await sfm.play.start()) ? n : -1;
      },
      [MAZE, q.args] as const,
    );
    expect(placed).toBeGreaterThan(10);
    const r = await page.evaluate(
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
              l.at = `a ${e.type} at ${e.x.toFixed(1)}, ${e.y.toFixed(1)}`;
            }
            if (moving) {
              l.vx = vx;
              l.vy = vy;
            }
            l.x = e.x;
            l.y = e.y;
          }
        }
        return [...seen.values()].sort((a, b) => b.turns - a.turns).slice(0, 3);
      },
      [q.from, q.to] as const,
    );
    expect(r[0].turns, `turned back on itself most: ${r[0].at} (then ${r[1].turns}, ${r[2].turns})`).toBeLessThanOrEqual(5);
    expect(errors).toEqual([]);
  });

// ---------------------------------------------------------------- ENM-29: fliers a door was put on

const FLIERS = ['enemy_giant_bat', 'enemy_alien_drone', 'enemy_robot_attack_drone', 'enemy_fantasy_wyvern', 'enemy_pteranodon', 'enemy_quetzalcoatlus', 'enemy_robot_platform'];

test('ENM-29: fliers a door was put on (corridor, shared wall, locked, upstairs, sealed pocket) start beside it the way they face, never through a wall', async ({ page }) => {
  const errors = collectErrors(page);
  await home(page);
  const r = await page.evaluate(async (fliers) => {
    const sfm = window.sfm;
    const first = async () => {
      await sfm.play.start();
      sfm.play.holdTime(true);
      const e = sfm.play.simulate({}, 0.05).enemies[0];
      sfm.play.stop();
      return `${Math.floor(e.x)},${Math.floor(e.y)}`;
    };
    const out: string[] = [];
    for (const type of fliers) {
      for (const upstairs of [false, true]) {
        await sfm.newProject('Corridor', 'empty');
        if (upstairs) {
          sfm.createRoom(0, 0, 8, 12);
          sfm.placePlayerStart(3, 3, 0);
          sfm.addFloor('top');
        }
        sfm.createRoom(0, 0, 8, 12, { roomHeight: 24 });
        sfm.createRoom(13, 0, 10, 12, { roomHeight: 24 });
        sfm.connect({ x: 7, y: 6 }, { x: 13, y: 6 }, { width: 1 });
        if (!upstairs) sfm.placePlayerStart(3, 3, 0);
        sfm.placeThing(10, 6, type as 'enemy_zombie', { angle: 180 });
        sfm.placeDoor(10, 6, { key: 'blue' });
        sfm.switchFloor(0);
        out.push(`${type} corridor${upstairs ? ' upstairs' : ''}: ${await first()} (want 9,6)`);
      }
      await sfm.newProject('Shared wall', 'empty');
      sfm.createRoom(2, 2, 10, 10, { roomHeight: 24 });
      sfm.createRoom(11, 2, 10, 10, { roomHeight: 24 });
      sfm.paint([{ x: 11, y: 6 }], 'floor');
      sfm.placePlayerStart(4, 4, 0);
      sfm.placeThing(11, 6, type as 'enemy_zombie', { angle: 0 });
      sfm.placeDoor(11, 6, { remote: true });
      out.push(`${type} shared wall: ${await first()} (want 12,6)`);
      await sfm.newProject('Pocket', 'empty');
      sfm.createRoom(1, 6, 10, 10, { roomHeight: 24 });
      sfm.createRoom(10, 10, 3, 4, { roomHeight: 24 });
      sfm.placePlayerStart(4, 8, 0);
      sfm.placeThing(11, 11, type as 'enemy_zombie', { angle: 180 });
      sfm.placeDoor(11, 11);
      out.push(`${type} pocket: ${await first()} (want 11,12)`);
    }
    return out;
  }, FLIERS);
  const wrong = r.filter((l) => {
    const m = /: (\d+,\d+) \(want (\d+,\d+)\)$/.exec(l)!;
    return m[1] !== m[2];
  });
  expect(wrong).toEqual([]);
  expect(errors).toEqual([]);
});

test('ENM-29: the map check on a flier in a doorway tells the truth, and the flier then comes through the door and fights', async ({ page }) => {
  const errors = collectErrors(page);
  await home(page);
  const r = await page.evaluate(async (fliers) => {
    const sfm = window.sfm;
    const out: Record<string, { said: string; fought: boolean }> = {};
    for (const type of fliers) {
      await sfm.newProject('Door', 'empty');
      sfm.createRoom(0, 0, 8, 12, { roomHeight: 24 });
      sfm.createRoom(13, 0, 10, 12, { roomHeight: 24 });
      sfm.connect({ x: 7, y: 6 }, { x: 13, y: 6 }, { width: 1 });
      sfm.placePlayerStart(3, 6, 0);
      const id = sfm.placeThing(10, 6, type as 'enemy_zombie', { angle: 0 })!;
      sfm.placeDoor(10, 6);
      const said = sfm.problems().find((p) => p.id === `enemy-in-door:${id}`)?.message ?? '';
      await sfm.play.start();
      const p = sfm.play;
      p.holdTime(true);
      p.wakeAll();
      let fought = false;
      for (let t = 0; t < 40 && !fought; t += 0.1) {
        p.setCondition(100);
        const s = p.simulate({}, 0.1);
        fought = s.health < 100 || s.enemies[0].mode === 'attack';
      }
      p.stop();
      out[type] = { said, fought };
    }
    return out;
  }, FLIERS);
  for (const [type, v] of Object.entries(r)) {
    expect(v.said, type).toMatch(/starts it on the open floor beside the door/);
    expect(v.fought, `${type} came through the door and fought`).toBe(true);
  }
  expect(errors).toEqual([]);
});

// ---------------------------------------------------------------- ENM-30: short creatures behind a window sill

test('ENM-30: the hell crawler and the venomous spider behind a 3-step sill hurt the player from wherever the player can shoot them', async ({ page }) => {
  const errors = collectErrors(page);
  await home(page);
  const unfair: string[] = [];
  for (const kind of ['enemy_demon_hell_crawler', 'enemy_bug_venom_spider'])
    for (const room of [8, 24]) {
      const r = await page.evaluate(
        async ([kind, room]) => {
          const sfm = window.sfm;
          sfm.play.stop();
          await sfm.newProject('Sill', 'empty');
          sfm.createRoom(1, 2, 12, 12, { roomHeight: room });
          sfm.createRoom(12, 2, 12, 12, { roomHeight: room });
          sfm.placeWindow(12, 8, 'large');
          sfm.placePlayerStart(5, 8, 0);
          const id = sfm.placeThing(20, 8, kind as 'enemy_zombie', { angle: 180 })!;
          await sfm.play.start();
          const p = sfm.play;
          p.give('minigun');
          p.setReserve('bullets', 999);
          const height = sfm.creatures().find((c) => c.type === kind)!.height;
          const out: string[] = [];
          for (const ex of [14.5, 15.5, 17.5, 21.5])
            for (const px of [11.5, 9.5, 6.5]) {
              p.restart();
              p.holdTime(true);
              p.teleport(px, 8.5);
              p.moveEnemy(id, ex, 8.5);
              let s = p.simulate({ weapon: 'minigun' }, 1);
              const h0 = s.enemies[0].health;
              const e = s.enemies[0];
              p.face(0, Math.atan2((e.z + height * 0.6 - s.eyeZ) / 8, Math.hypot(e.x - s.x, e.y - s.y)));
              s = p.fire(0.6);
              if (!(s.enemies[0].health < h0)) continue;
              p.restart();
              p.holdTime(true);
              p.teleport(px, 8.5);
              p.moveEnemy(id, ex, 8.5);
              p.face(0);
              p.wakeAll();
              let fought = false;
              for (let t = 0; t < 15 && !fought; t += 0.1) {
                p.setCondition(100);
                s = p.simulate({}, 0.1);
                fought = s.health < 100; // hurt: shots that only hit the sill do not count
              }
              if (!fought) out.push(`${kind} at x ${ex}, player at x ${px}, room ${room}`);
            }
          return out;
        },
        [kind, room] as const,
      );
      unfair.push(...r);
    }
  expect(unfair, 'the player shoots it through the window, it never fights back').toEqual([]);
  expect(errors).toEqual([]);
});

// ---------------------------------------------------------------- the same in an exported game, offline

/**
 * One map with three sealed areas far apart: A, a giant bat a door was put on (facing east); B, an alien sniper at a
 * corridor's dead end; C, a hell crawler behind a large window. Returns what happened in each.
 */
async function threeAreas(page: Page) {
  return page.evaluate(() => {
    const p = window.sfm.play;
    p.holdTime(true);
    let s = p.simulate({}, 0.05);
    const find = (t: string) => s.enemies.find((e) => e.type === t)!;
    const bat = find('giant_bat');
    const batAt = `${Math.floor(bat.x)},${Math.floor(bat.y)}`;
    // B: the sniper cornered, the player 0.7 away.
    const sniper = find('alien_sniper').id;
    p.moveEnemy(sniper, 74.5, 8.5);
    p.teleport(73.8, 8.5);
    p.face(0);
    p.wakeAll();
    let cornered = false;
    for (let t = 0; t < 10 && !cornered; t += 0.1) {
      p.setCondition(100);
      s = p.simulate({}, 0.1);
      cornered = s.health < 100 || s.enemies.find((e) => e.id === sniper)!.mode === 'attack';
    }
    // C: the crawler 5 cells behind the window, the player 3 cells in front of it.
    const crawler = find('demon_hell_crawler').id;
    p.moveEnemy(crawler, 100.5, 8.5);
    p.teleport(92.5, 8.5);
    p.face(0);
    let sill = false;
    for (let t = 0; t < 15 && !sill; t += 0.1) {
      p.setCondition(100);
      s = p.simulate({}, 0.1);
      sill = s.health < 100;
    }
    return { batAt, cornered, sill };
  });
}

async function exportOffline(page: Page, browser: Browser, dir: string) {
  await page.getByTestId('export-button').click();
  await expect(page.getByTestId('export-dialog')).toBeVisible();
  await page.getByTestId('export-platform-html').click();
  const [download] = await Promise.all([page.waitForEvent('download', { timeout: 240_000 }), page.getByTestId('export-go').click()]);
  mkdirSync(dir, { recursive: true });
  const file = resolve(dir, 'enemies.html');
  await download.saveAs(file);
  await expect(page.getByTestId('export-done')).toContainText('Saved', { timeout: 60_000 });
  await page.keyboard.press('Escape');
  const ctx = await browser.newContext();
  await ctx.setOffline(true);
  const net: string[] = [];
  await ctx.route(/^(https?|wss?|ftp):/, (r) => {
    net.push(r.request().url());
    return r.abort();
  });
  const game = await ctx.newPage();
  const errors = collectErrors(game);
  await game.goto(pathToFileURL(file).href);
  await expect(game.getByTestId('title-screen')).toBeVisible({ timeout: 120_000 });
  await game.getByTestId('title-new').click();
  await expect.poll(() => game.evaluate(() => window.sfm.play.state()?.frames ?? 0), { timeout: 60_000 }).toBeGreaterThan(2);
  return { ctx, game, errors, net };
}

test('ENM-2 / ENM-29 / ENM-30 in Playtest and in the exported game opened offline: the same', async ({ page, browser }) => {
  test.setTimeout(600_000);
  const errors = collectErrors(page);
  await home(page);
  await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('Enemy export', 'empty');
    sfm.buildLevel({ width: 120, height: 20, rooms: [{ id: 's', x: 1, y: 1, w: 8, h: 8 }], start: 's' }, { replace: true });
    // A: a giant bat a door was put on, facing east.
    sfm.createRoom(20, 0, 8, 12, { roomHeight: 24 });
    sfm.createRoom(33, 0, 10, 12, { roomHeight: 24 });
    sfm.connect({ x: 27, y: 6 }, { x: 33, y: 6 }, { width: 1 });
    sfm.placeThing(30, 6, 'enemy_giant_bat', { angle: 0 });
    sfm.placeDoor(30, 6);
    // B: a dead-end corridor x 62..74 on row 8.
    sfm.createRoom(50, 2, 26, 14, { roomHeight: 24 });
    const w: { x: number; y: number }[] = [];
    for (let x = 62; x <= 74; x++) for (let y = 3; y <= 14; y++) if (y !== 8) w.push({ x, y });
    sfm.paint(w, 'wall');
    sfm.placeThing(74, 8, 'enemy_alien_sniper', { angle: 180 });
    // C: two rooms with a wall at x 95 and a large window in it.
    sfm.createRoom(84, 2, 12, 12, { roomHeight: 24 });
    sfm.createRoom(95, 2, 12, 12, { roomHeight: 24 });
    sfm.placeWindow(95, 8, 'large');
    sfm.placeThing(100, 8, 'enemy_demon_hell_crawler', { angle: 180 });
    sfm.placeThing(5, 5, 'exit');
  });
  // Playtest
  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  const played = await threeAreas(page);
  await page.evaluate(() => window.sfm.play.stop());
  await expect(page.getByTestId('editor')).toBeVisible();
  expect(played).toEqual({ batAt: '31,6', cornered: true, sill: true });
  // Exported, from a file, with no network
  const dir = resolve('.agents/critic5-enm/export');
  const { ctx, game, errors: gameErrors, net } = await exportOffline(page, browser, dir);
  try {
    const exported = await threeAreas(game);
    await game.screenshot({ path: '.agents/critic5-enm/shots/exported-game.png' });
    expect(exported, 'the exported game plays as the Playtest did').toEqual(played);
    expect(gameErrors).toEqual([]);
    expect(net).toEqual([]);
  } finally {
    await ctx.close();
    rmSync(dir, { recursive: true, force: true });
  }
  expect(errors).toEqual([]);
});
