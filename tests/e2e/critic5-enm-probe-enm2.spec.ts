/**
 * Critic 5 (enemies) probe for ENM-2: ranged enemies must never stand in a "dead zone" where they neither attack nor move.
 * New shapes a player meets: a dead end on an upper floor, a dead end shut by a closed or locked door, a dead end at the
 * far edge of a 512 map, backed against solid props, standing in shallow water, at the top of a one-cell staircase, and
 * every ranged kind in the open with the player hugging it.
 */
import { expect, test, type Page } from '@playwright/test';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { collectErrors } from './helpers';

test.describe.configure({ timeout: 900_000 });

async function home(page: Page): Promise<void> {
  await page.goto('/', { timeout: 120_000 });
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible({ timeout: 120_000 });
}

/** Ranged kinds: classic and library (burst, fireball or volley attacks). */
function rangedKinds(): string[] {
  const out = ['enemy_soldier', 'enemy_demon', 'enemy_boss', 'enemy_alien', 'enemy_gunner'];
  const dir = resolve('src/assets/builtin/creatures');
  for (const file of readdirSync(dir).filter((f) => f.endsWith('.json'))) {
    const pack = JSON.parse(readFileSync(resolve(dir, file), 'utf8')) as {
      creatures?: Record<string, { def?: { attacks?: { kind: string }[] } }>;
    };
    for (const [id, c] of Object.entries(pack.creatures ?? {}))
      if ((c.def?.attacks ?? []).some((a) => a.kind === 'burst' || a.kind === 'fireball' || a.kind === 'volley')) out.push(`enemy_${id}`);
  }
  return out;
}

const SOME = [
  'enemy_soldier',
  'enemy_alien',
  'enemy_gunner',
  'enemy_demon',
  'enemy_boss',
  'enemy_alien_sniper',
  'enemy_ppl_rocket_soldier',
  'enemy_ppl_sniper',
  'enemy_demon_hell_crawler',
  'enemy_bug_venom_spider',
  'enemy_alien_drone',
  'enemy_robot_platform',
  'enemy_demon_winged',
  'enemy_boss_giant_mech',
];

/**
 * In the page: with the enemy `id` at (ex, ey) on `floor` and the player `d` cells west of it (same row), awake: for up to
 * 10 s, did it hurt the player, start an attack, or get more than 1 cell away from where it stood?
 */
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
      let hurt = false;
      let attacked = false;
      let moved = 0;
      let saw = false;
      for (let t = 0; t < 10 && !hurt && !attacked; t += 0.1) {
        p.setCondition(100);
        s = p.simulate({}, 0.1);
        const e = s.enemies.find((q) => q.id === id)!;
        hurt = s.health < 100;
        attacked = e.mode === 'attack';
        saw ||= e.sees;
        moved = Math.max(moved, Math.hypot(e.x - e0.x, e.y - e0.y));
      }
      const e = s.enemies.find((q) => q.id === id)!;
      return { hurt, attacked, saw, moved: +moved.toFixed(2), at: `${e.x.toFixed(2)},${e.y.toFixed(2)} z${e.z.toFixed(1)} ${e.mode}`, me: `${s.x.toFixed(2)},${s.y.toFixed(2)}` };
    },
    [id, ex, ey, d, floor] as const,
  );

type Built = { id: string; ex: number; ey: number; floor?: number } | { error: string };

async function sweep(page: Page, label: string, kinds: string[], build: (type: string) => Promise<Built>, dists: number[]) {
  const quiet: string[] = [];
  for (const type of kinds) {
    const b = await build(type);
    if ('error' in b) {
      quiet.push(`${type}: ${b.error}`);
      continue;
    }
    for (const d of dists) {
      const r = await fightOrFlee(page, b.id, b.ex, b.ey, d, b.floor ?? 0);
      if (!r.hurt && !r.attacked && r.moved <= 1) quiet.push(`${type} ${d} away: saw ${r.saw}, moved ${r.moved}, ended ${r.at}, player ${r.me}`);
    }
  }
  console.log(`[ENM-2 ${label}] quiet: ${quiet.length ? '\n  ' + quiet.join('\n  ') : 'none'}`);
  return quiet;
}

/** The corridor of the gauntlet's dead end: a room x 3..26, y 3..14, walls x 14..26 but row 8; the dead end's last cell x 26. */
const deadEnd = `
  sfm.createRoom(2, 2, 26, 14, { roomHeight: 24 });
  const w = [];
  for (let x = 14; x <= 26; x++) for (let y = 3; y <= 14; y++) if (y !== 8) w.push({ x, y });
  sfm.paint(w, 'wall');
`;

test('ENM-2 probe: dead end on the upper floor of a two-floor map', async ({ page }) => {
  const errors = collectErrors(page);
  await home(page);
  const quiet = await sweep(
    page,
    'upper floor',
    SOME,
    (type) =>
      page.evaluate(
        async ([type, deadEnd]) => {
          const sfm = window.sfm;
          sfm.play.stop();
          await sfm.newProject('Upper dead end', 'empty');
          sfm.createRoom(2, 2, 10, 10);
          sfm.placePlayerStart(5, 5, 0);
          if (!sfm.addFloor('top')) return { error: 'no floor' };
          new Function('sfm', deadEnd)(sfm);
          const id = sfm.placeThing(26, 8, type as 'enemy_zombie', { angle: 180 });
          sfm.switchFloor(0);
          if (!id || !(await sfm.play.start())) return { error: 'did not start' };
          sfm.play.holdTime(true);
          return { id, ex: 26.5, ey: 8.5, floor: 1 };
        },
        [type, deadEnd] as const,
      ),
    [0.7, 1.7],
  );
  expect(quiet).toEqual([]);
  expect(errors).toEqual([]);
});

for (const door of ['plain', 'red', 'remote'] as const)
  test(`ENM-2 probe: dead end shut by a closed ${door} door behind the enemy`, async ({ page }) => {
    const errors = collectErrors(page);
    await home(page);
    const quiet = await sweep(
      page,
      `${door} door`,
      SOME,
      (type) =>
        page.evaluate(
          async ([type, deadEnd, door]) => {
            const sfm = window.sfm;
            sfm.play.stop();
            await sfm.newProject('Door dead end', 'empty');
            new Function('sfm', deadEnd)(sfm);
            // A room behind the corridor's end, a door at its last cell (x 26).
            sfm.createRoom(27, 4, 8, 9, { roomHeight: 24 });
            sfm.paint([{ x: 27, y: 8 }], 'floor');
            const ok = sfm.placeDoor(26, 8, door === 'red' ? { key: 'red' } : door === 'remote' ? { remote: true } : {});
            if (!ok) return { error: 'no door: ' + sfm.lastError()?.message };
            sfm.placePlayerStart(5, 8, 0);
            const id = sfm.placeThing(25, 8, type as 'enemy_zombie', { angle: 180 });
            if (!id || !(await sfm.play.start())) return { error: 'did not start' };
            sfm.play.holdTime(true);
            return { id, ex: 25.5, ey: 8.5 };
          },
          [type, deadEnd, door] as const,
        ),
      [0.7, 1.7],
    );
    expect(quiet).toEqual([]);
    expect(errors).toEqual([]);
  });

test('ENM-2 probe: dead end at the far edge of a 512 x 512 map', async ({ page }) => {
  const errors = collectErrors(page);
  await home(page);
  const quiet = await sweep(
    page,
    '512 edge',
    SOME,
    (type) =>
      page.evaluate(async (type) => {
        const sfm = window.sfm;
        sfm.play.stop();
        await sfm.newProject('Edge', 'empty');
        sfm.buildLevel({ width: 512, height: 512, rooms: [{ id: 'r', x: 482, y: 490, w: 30, h: 16, ceilingHeight: 24 }], start: 'r' }, { replace: true });
        // Walls fill x 496..510 but row 498: a corridor whose dead end is the last cell before the map's edge wall (x 511).
        const w = [];
        for (let x = 496; x <= 510; x++) for (let y = 491; y <= 504; y++) if (y !== 498) w.push({ x, y });
        sfm.paint(w, 'wall');
        const id = sfm.placeThing(510, 498, type as 'enemy_zombie', { angle: 180 });
        if (!id || !(await sfm.play.start())) return { error: 'did not start ' + sfm.lastError()?.message };
        sfm.play.holdTime(true);
        return { id, ex: 510.5, ey: 498.5 };
      }, type),
    [0.7, 1.7],
  );
  expect(quiet).toEqual([]);
  expect(errors).toEqual([]);
});

test('ENM-2 probe: in the open, backed against solid crates on three sides', async ({ page }) => {
  const errors = collectErrors(page);
  await home(page);
  const quiet = await sweep(
    page,
    'crates',
    SOME,
    (type) =>
      page.evaluate(async (type) => {
        const sfm = window.sfm;
        sfm.play.stop();
        await sfm.newProject('Crates', 'empty');
        sfm.createRoom(2, 2, 26, 16, { roomHeight: 24 });
        const art = sfm.props({ mount: 'stand' }).find((p) => /crate|box/i.test(p.name ?? p.id))?.id ?? sfm.props({ mount: 'stand' })[0].id;
        for (const [x, y] of [
          [16, 9],
          [17, 9],
          [16, 11],
          [17, 11],
          [17, 10],
        ])
          if (!sfm.placeThing(x, y, 'decoration', { props: { art, solid: true, size: 1.5 } })) return { error: 'no crate ' + sfm.lastError()?.message };
        sfm.placePlayerStart(5, 10, 0);
        const id = sfm.placeThing(16, 10, type as 'enemy_zombie', { angle: 180 });
        if (!id || !(await sfm.play.start())) return { error: 'did not start' };
        sfm.play.holdTime(true);
        return { id, ex: 16.5, ey: 10.5 };
      }, type),
    [0.7, 1.7],
  );
  expect(quiet).toEqual([]);
  expect(errors).toEqual([]);
});

test('ENM-2 probe: dead end flooded with shallow water', async ({ page }) => {
  const errors = collectErrors(page);
  await home(page);
  const quiet = await sweep(
    page,
    'shallow water',
    SOME,
    (type) =>
      page.evaluate(
        async ([type, deadEnd]) => {
          const sfm = window.sfm;
          sfm.play.stop();
          await sfm.newProject('Wet dead end', 'empty');
          new Function('sfm', deadEnd)(sfm);
          if (!sfm.setWater({ x: 18, y: 8, w: 9, h: 1 }, { depth: 'shallow' })) return { error: 'no water ' + sfm.lastError()?.message };
          sfm.placePlayerStart(5, 8, 0);
          const id = sfm.placeThing(26, 8, type as 'enemy_zombie', { angle: 180 });
          if (!id || !(await sfm.play.start())) return { error: 'did not start' };
          sfm.play.holdTime(true);
          return { id, ex: 26.5, ey: 8.5 };
        },
        [type, deadEnd] as const,
      ),
    [0.7, 1.7],
  );
  expect(quiet).toEqual([]);
  expect(errors).toEqual([]);
});

test('ENM-2 probe: at the top of a one-cell staircase that ends in a dead end, the player on the stairs below', async ({ page }) => {
  const errors = collectErrors(page);
  await home(page);
  const quiet = await sweep(
    page,
    'stairs',
    SOME,
    (type) =>
      page.evaluate(
        async ([type, deadEnd]) => {
          const sfm = window.sfm;
          sfm.play.stop();
          await sfm.newProject('Stair dead end', 'empty');
          new Function('sfm', deadEnd)(sfm);
          if (!sfm.createStairs({ x: 20, y: 8 }, { x: 26, y: 8 }, { stepHeight: 1 })) return { error: 'no stairs ' + sfm.lastError()?.message };
          sfm.placePlayerStart(5, 8, 0);
          const id = sfm.placeThing(26, 8, type as 'enemy_zombie', { angle: 180 });
          if (!id || !(await sfm.play.start())) return { error: 'did not start' };
          sfm.play.holdTime(true);
          return { id, ex: 26.5, ey: 8.5 };
        },
        [type, deadEnd] as const,
      ),
    [0.7, 1.7],
  );
  expect(quiet).toEqual([]);
  expect(errors).toEqual([]);
});

test('ENM-2 probe: every ranged kind in an open room, the player hugging it (0.6 and 1.2 away)', async ({ page }) => {
  const errors = collectErrors(page);
  await home(page);
  const quiet = await sweep(
    page,
    'open room',
    rangedKinds(),
    (type) =>
      page.evaluate(async (type) => {
        const sfm = window.sfm;
        sfm.play.stop();
        await sfm.newProject('Open', 'empty');
        sfm.createRoom(2, 2, 30, 20, { roomHeight: 32 });
        sfm.placePlayerStart(5, 11, 0);
        const id = sfm.placeThing(18, 11, type as 'enemy_zombie', { angle: 180 });
        if (!id || !(await sfm.play.start())) return { error: 'did not start' };
        sfm.play.holdTime(true);
        return { id, ex: 18.5, ey: 11.5 };
      }, type),
    [0.6, 1.2],
  );
  expect(quiet).toEqual([]);
  expect(errors).toEqual([]);
});
