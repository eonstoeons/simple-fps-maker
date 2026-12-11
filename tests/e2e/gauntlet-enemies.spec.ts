/**
 * Enemy gauntlet: seeing, attacking, finding the way, bodies, events and hearing.
 * Each test states what should happen; each was a bug once (tall enemies blind in
 * ordinary rooms, a distance where ranged enemies froze, non-swimmers stuck at deep
 * water, the Warlord stuck at doorways, bodies floating down, "every enemy is dead"
 * never happening, enemies trapped in doorways, enemies stuck at the top of stairs,
 * bosses left out on Easy, gunfire from a ledge waking nobody…).
 */
import { expect, test, type Page } from '@playwright/test';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import type { ThingType } from '../../src/project/types';
import { collectErrors } from './helpers';

/** What placeThing takes (anything but the player start). */
type Placeable = Exclude<ThingType, 'player_start'>;

const cells = (x0: number, y0: number, x1: number, y1: number) => {
  const out: { x: number; y: number }[] = [];
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) out.push({ x, y });
  return out;
};

/** Start the playtest with time held, so only simulate() and fire() move it on. */
async function start(page: Page): Promise<void> {
  await expect(page.getByTestId('editor')).toBeVisible();
  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  await page.evaluate(() => window.sfm.play.holdTime(true));
}

/** Run up to `secs` with every enemy awake, stopping once the first one is within `near` of the player (on about their level). */
async function chase(page: Page, secs: number, near = 1.2) {
  return page.evaluate(
    ([secs, near]) => {
      const p = window.sfm.play;
      p.wakeAll();
      let s = p.simulate({}, 0.1);
      let best = Infinity;
      for (let t = 0; t < secs; t += 0.5) {
        s = p.simulate({}, 0.5);
        const e = s.enemies[0];
        if (Math.abs(e.z - s.z) < 3) best = Math.min(best, Math.hypot(e.x - s.x, e.y - s.y));
        if (best < near) break;
      }
      const e = s.enemies[0];
      return { closest: +best.toFixed(2), x: +e.x.toFixed(2), y: +e.y.toFixed(2), z: +e.z.toFixed(2), health: s.health };
    },
    [secs, near] as const,
  );
}

test.describe('seeing and attacking', () => {
  /** One room `roomHeight` steps high, the start at (6, 9) and one enemy at (16, 9). */
  async function arena(page: Page, name: string, enemy: Placeable, roomHeight: number): Promise<string> {
    await page.goto('/');
    await expect(page.getByTestId('home')).toBeVisible();
    const id = await page.evaluate(
      async ([name, enemy, roomHeight]) => {
        const sfm = window.sfm;
        await sfm.newProject(name, 'empty');
        sfm.createRoom(4, 4, 24, 12, { roomHeight });
        sfm.placePlayerStart(6, 9, 0);
        return sfm.placeThing(16, 9, enemy)!;
      },
      [name, enemy, roomHeight] as const,
    );
    await start(page);
    return id;
  }

  /** From a fresh start: the player at (10.5, 9.5), the enemy `gap` map units east, awake; run `secs`. */
  async function standAt(page: Page, id: string, gap: number, secs: number) {
    return page.evaluate(
      ([id, gap, secs]) => {
        const p = window.sfm.play;
        p.restart();
        p.teleport(10.5, 9.5);
        p.face(0);
        p.moveEnemy(id, 10.5 + gap, 9.5);
        p.wakeAll();
        let s = p.simulate({}, 0.1);
        let everSaw = false;
        let attacked = false;
        for (let t = 0; t < secs; t += 0.25) {
          s = p.simulate({}, 0.25);
          everSaw ||= s.enemies[0].sees;
          attacked ||= s.enemies[0].mode === 'attack';
        }
        return { health: s.health, everSaw, attacked };
      },
      [id, gap, secs] as const,
    );
  }

  // Ranged enemies that keep their distance: in a room tall enough for everyone (16 steps).
  for (const [type, gap] of [
    ['enemy_demon', 1.3],
    ['enemy_boss', 1.7],
    ['enemy_alien', 0.9],
  ] as const) {
    test(`a ${type.slice(6)} attacks a player ${gap} units away (no distance where it neither attacks nor moves)`, async ({ page }) => {
      const errors = collectErrors(page);
      const id = await arena(page, `Close ${type}`, type, 16);
      const far = await standAt(page, id, 3.5, 10);
      expect(far.health, 'from 3.5 units it attacks').toBeLessThan(100);
      const near = await standAt(page, id, gap, 10);
      expect(near.everSaw, 'it sees the player').toBe(true);
      expect(near.attacked, `it attacks a player ${gap} units away within 10 s`).toBe(true);
      expect(errors).toEqual([]);
    });
  }

  // Tall enemies in low rooms: a default room is 8 steps high; the lowest is 6.
  for (const [type, roomHeight] of [
    ['enemy_boss', 8],
    ['enemy_boss', 10],
    ['enemy_demon', 6],
    ['enemy_alien', 6],
  ] as const) {
    test(`a ${type.slice(6)} sees and attacks in a room ${roomHeight} steps high`, async ({ page }) => {
      const errors = collectErrors(page);
      const id = await arena(page, `Low room ${type}`, type, roomHeight);
      const r = await standAt(page, id, 3.5, 10);
      expect(r.everSaw, 'it sees the player in plain view').toBe(true);
      expect(r.health, 'it hurts the player within 10 s').toBeLessThan(100);
      expect(errors).toEqual([]);
    });
  }
});

test.describe('finding the way', () => {
  test('a zombie walks round a deep pool when there is a dry way', async ({ page }) => {
    const errors = collectErrors(page);
    await page.goto('/');
    await expect(page.getByTestId('home')).toBeVisible();
    await page.evaluate(async () => {
      const sfm = window.sfm;
      await sfm.newProject('Pool detour', 'empty');
      sfm.createRoom(4, 4, 24, 12, { roomHeight: 16 }); // inside x 5..26, y 5..14
      sfm.setWater({ x: 14, y: 5, w: 3, h: 8 }, { depth: 'deep' }); // a deep channel, dry at y 13..14
      sfm.placePlayerStart(8, 8, 0);
      sfm.placeThing(22, 8, 'enemy_zombie', { angle: 180 });
    });
    await start(page);
    // The dry way round is 9 cells longer than straight across.
    const r = await chase(page, 40);
    expect(r.closest, `the zombie reached the player within 40 s (it ended at ${r.x}, ${r.y})`).toBeLessThan(1.2);
    expect(errors).toEqual([]);
  });

  test("with no dry way round deep water, a zombie that cannot see the player still comes to the water's edge", async ({ page }) => {
    const errors = collectErrors(page);
    await page.goto('/');
    await expect(page.getByTestId('home')).toBeVisible();
    await page.evaluate(async () => {
      const sfm = window.sfm;
      await sfm.newProject('Channel', 'empty');
      sfm.createRoom(4, 4, 32, 12, { roomHeight: 16 }); // inside x 5..34, y 5..14
      sfm.setWater({ x: 14, y: 5, w: 3, h: 10 }, { depth: 'deep' }); // wall to wall: x 14..16
      sfm.placePlayerStart(8, 8, 180);
      sfm.placeThing(31, 8, 'enemy_zombie', { angle: 0 }); // facing away
    });
    await start(page);
    const r = await chase(page, 40);
    expect(r.x, `it came from x 31.5 to the far shore (x 17) of the channel (it ended at ${r.x}, ${r.y})`).toBeLessThan(19);
    expect(errors).toEqual([]);
  });

  test('the Warlord comes through a one-cell doorway and corridor', async ({ page }) => {
    const errors = collectErrors(page);
    await page.goto('/');
    await expect(page.getByTestId('home')).toBeVisible();
    await page.evaluate(async () => {
      const sfm = window.sfm;
      await sfm.newProject('Boss door', 'empty');
      sfm.createRoom(0, 0, 8, 12, { roomHeight: 16 });
      sfm.createRoom(13, 0, 10, 12, { roomHeight: 16 });
      sfm.connect({ x: 7, y: 6 }, { x: 13, y: 6 }, { width: 1 });
      sfm.placeDoor(10, 6);
      // At the back of the room: the Warlord stops 5 cells away (to fire its rockets), out in the room.
      sfm.placePlayerStart(1, 6, 0);
      sfm.placeThing(18, 6, 'enemy_boss', { angle: 180 });
    });
    await start(page);
    // Straight after the start, before any game step, the map is there.
    const nav = await page.evaluate(() => window.sfm.play.navDistance(18.5, 6.5, 0));
    expect(nav, 'the map says there is a way').toBeGreaterThan(0);
    const r = await chase(page, 40, 3);
    expect(r.x, 'the Warlord got through the doorway and the corridor, into the room').toBeLessThan(7);
    expect(errors).toEqual([]);
  });

  test('a zombie that sees the player through a window goes round by the doorway', async ({ page }) => {
    const errors = collectErrors(page);
    await page.goto('/');
    await expect(page.getByTestId('home')).toBeVisible();
    await page.evaluate(async () => {
      const sfm = window.sfm;
      await sfm.newProject('Window chase', 'empty');
      // Two rooms side by side sharing the wall x = 12; a window at (12, 4), a doorway at (12, 12).
      sfm.createRoom(4, 2, 9, 12); // inside x 5..11, y 3..12
      sfm.createRoom(12, 2, 9, 12); // inside x 13..19, y 3..12
      sfm.placeWindow(12, 4, 'large');
      sfm.paint([{ x: 12, y: 12 }], 'floor');
      sfm.placePlayerStart(9, 4, 0);
      sfm.placeThing(16, 4, 'enemy_zombie', { angle: 180 });
    });
    await start(page);
    // Straight after the start, before any game step, the map is there.
    const nav = await page.evaluate(() => window.sfm.play.navDistance(16.5, 4.5, 0));
    expect(nav, 'the map says there is a way').toBeGreaterThan(0);
    const sees = await page.evaluate(() => {
      window.sfm.play.wakeAll();
      return window.sfm.play.simulate({}, 0.5).enemies[0].sees;
    });
    expect(sees, 'it sees the player through the window').toBe(true);
    const r = await chase(page, 40);
    expect(r.closest, 'the zombie reached the player within 40 s').toBeLessThan(1.2);
    expect(errors).toEqual([]);
  });

  for (const [way, enemyFloor, playerFloor] of [
    ['down', 1, 0],
    ['up', 0, 1],
  ] as const) {
    test(`a zombie follows the player ${way} "next-floor" stairs`, async ({ page }) => {
      const errors = collectErrors(page);
      await page.goto('/');
      await expect(page.getByTestId('home')).toBeVisible();
      await page.evaluate(
        async ([enemyFloor, playerFloor]) => {
          const sfm = window.sfm;
          await sfm.newProject('Floors', 'empty');
          sfm.addFloor('top');
          sfm.switchFloor(0);
          sfm.createRoom(0, 0, 16, 16);
          sfm.createStairs({ x: 3, y: 4 }, { x: 7, y: 4 }, { direction: 'next-floor', stepHeight: 2 });
          sfm.switchFloor(1);
          sfm.createRoom(0, 0, 16, 16);
          sfm.switchFloor(playerFloor);
          sfm.placePlayerStart(12, 10, 180);
          sfm.switchFloor(enemyFloor);
          sfm.placeThing(12, 12, 'enemy_zombie', { angle: 180 });
        },
        [enemyFloor, playerFloor] as const,
      );
      await start(page);
      const r = await chase(page, 40);
      expect(r.closest, `the zombie reached the player (it ended at ${r.x}, ${r.y}, height ${r.z})`).toBeLessThan(1.2);
      expect(errors).toEqual([]);
    });
  }

  // Big creatures too: the Warlord beside the stairwell on the upper floor once hovered on its edge, flickering between two spots.
  for (const [x, y] of [
    [5, 6],
    [5, 2],
    [3, 6],
    [9, 4],
  ] as const)
    test(`the Warlord at (${x}, ${y}) upstairs comes down "next-floor" stairs`, async ({ page }) => {
      const errors = collectErrors(page);
      await page.goto('/');
      await expect(page.getByTestId('home')).toBeVisible();
      await page.evaluate(
        async ([x, y]) => {
          const sfm = window.sfm;
          await sfm.newProject('Floors', 'empty');
          sfm.addFloor('top');
          sfm.switchFloor(0);
          sfm.createRoom(0, 0, 16, 16);
          sfm.createStairs({ x: 3, y: 4 }, { x: 7, y: 4 }, { direction: 'next-floor', stepHeight: 2 });
          sfm.switchFloor(1);
          sfm.createRoom(0, 0, 16, 16);
          sfm.switchFloor(0);
          sfm.placePlayerStart(12, 10, 180);
          sfm.switchFloor(1);
          sfm.placeThing(x, y, 'enemy_boss', { angle: 180 });
        },
        [x, y] as const,
      );
      await start(page);
      const r = await page.evaluate(() => {
        const p = window.sfm.play;
        p.wakeAll();
        let s = p.simulate({}, 0.1);
        for (let t = 0; t < 40 && s.enemies[0].z > 1; t += 0.5) {
          p.setCondition(100);
          s = p.simulate({}, 0.5);
        }
        const e = s.enemies[0];
        return { z: e.z, at: `${e.x.toFixed(2)}, ${e.y.toFixed(2)}` };
      });
      expect(r.z, `the Warlord got downstairs within 40 s (it ended at ${r.at}, height ${r.z})`).toBeLessThan(1);
      expect(errors).toEqual([]);
    });

  test('awake zombies come to the foot of a ledge the player stands on, and can hit them there', async ({ page }) => {
    const errors = collectErrors(page);
    await page.goto('/');
    await expect(page.getByTestId('home')).toBeVisible();
    await page.evaluate(async () => {
      const sfm = window.sfm;
      await sfm.newProject('Ledge', 'empty');
      sfm.createRoom(4, 4, 20, 10, { roomHeight: 16 }); // inside x 5..22, y 5..12
      sfm.select([
        { x: 8, y: 8 },
        { x: 9, y: 8 },
        { x: 8, y: 9 },
        { x: 9, y: 9 },
      ]);
      sfm.setHeights({ floorHeight: 3 });
      sfm.placePlayerStart(8, 8, 180);
      sfm.placeThing(18, 11, 'enemy_zombie', { angle: 180 });
    });
    await start(page);
    const r = await page.evaluate(() => {
      const p = window.sfm.play;
      p.wakeAll();
      let s = p.simulate({}, 0.1);
      let best = Infinity;
      for (let t = 0; t < 30 && s.health === 100; t += 0.5) {
        s = p.simulate({}, 0.5);
        best = Math.min(best, Math.hypot(s.enemies[0].x - s.x, s.enemies[0].y - s.y));
      }
      return { z: s.z, closest: +best.toFixed(2), health: s.health };
    });
    expect(r.z, 'the player is on the ledge').toBe(3);
    expect(r.closest, 'the zombie came right up to the ledge').toBeLessThan(1.2);
    expect(r.health, 'and hit the player from below').toBeLessThan(100);
    expect(errors).toEqual([]);
  });

  // Ranged enemies below a ledge they cannot climb: they shoot from where they stand, or step back until they can, never idle at its foot.
  for (const type of ['enemy_demon', 'enemy_boss', 'enemy_alien'] as const)
    for (const ledge of [3, 4, 6]) {
      test(`a ${type.slice(6)} that sees the player on a ${ledge}-step ledge keeps attacking`, async ({ page }) => {
        const errors = collectErrors(page);
        await page.goto('/');
        await expect(page.getByTestId('home')).toBeVisible();
        await page.evaluate(
          async ([type, ledge]) => {
            const sfm = window.sfm;
            await sfm.newProject('Ledge', 'empty');
            sfm.createRoom(4, 4, 20, 10, { roomHeight: 16 }); // inside x 5..22, y 5..12
            sfm.select([
              { x: 8, y: 8 },
              { x: 9, y: 8 },
              { x: 8, y: 9 },
              { x: 9, y: 9 },
            ]);
            sfm.setHeights({ floorHeight: ledge });
            sfm.placePlayerStart(8, 8, 0);
            sfm.placeThing(16, 8, type, { angle: 180 });
          },
          [type, ledge] as const,
        );
        await start(page);
        const r = await page.evaluate(() => {
          const p = window.sfm.play;
          p.wakeAll();
          let s = p.simulate({}, 0.1);
          let attacks = 0;
          let was = false;
          let t = 0;
          for (; t < 40 && attacks < 3; t += 0.1) {
            p.setCondition(100); // kept alive, to count its attacks
            s = p.simulate({}, 0.1);
            const now = s.enemies[0].mode === 'attack';
            if (now && !was) attacks++;
            was = now;
          }
          const e = s.enemies[0];
          return { z: s.z, attacks, t: +t.toFixed(1), at: `${e.x.toFixed(2)}, ${e.y.toFixed(2)}`, health: s.health };
        });
        expect(r.z, 'the player is on the ledge').toBe(ledge);
        expect(r.attacks, `it attacked 3 times in 40 s (it ended at ${r.at} after ${r.t} s)`).toBe(3);
        expect(errors).toEqual([]);
      });
    }
});

test.describe('bodies and events', () => {
  // ENM-15: a chasing enemy held up on a lift rides it, whether the lift starts when stepped on or only when used
  // (the player can use any lift by standing on it; an enemy now can too).
  for (const touch of [true, false])
    test(`ENM-15: a hunting zombie rides a lift ${touch ? 'that goes when stepped on' : 'that only goes when used'} up to the player on a high ledge`, async ({ page }) => {
      const errors = collectErrors(page);
      await page.goto('/');
      await expect(page.getByTestId('home')).toBeVisible();
      await page.evaluate(async (touch) => {
        const sfm = window.sfm;
        await sfm.newProject('Lift chase', 'empty');
        sfm.createRoom(4, 4, 20, 10, { roomHeight: 16 }); // inside x 5..22, y 5..12
        // A ledge 8 steps up along the left wall (too high to climb or hit from below); one lift cell beside it.
        const ledge: { x: number; y: number }[] = [];
        for (let y = 5; y <= 12; y++) for (let x = 5; x <= 8; x++) ledge.push({ x, y });
        sfm.select(ledge);
        sfm.setHeights({ floorHeight: 8 });
        sfm.setLift([{ x: 9, y: 8 }], { to: 8, wait: 3, speed: 8, touch });
        sfm.placePlayerStart(6, 8, 0);
        sfm.placeThing(18, 9, 'enemy_zombie', { angle: 180 });
      }, touch);
      await start(page);
      const r = await page.evaluate(() => {
        const p = window.sfm.play;
        p.wakeAll();
        let s = p.simulate({}, 0.1);
        let high = -Infinity;
        for (let t = 0; t < 40 && high < 7; t += 0.5) {
          s = p.simulate({}, 0.5);
          high = Math.max(high, s.enemies[0].z);
        }
        return { z: s.z, high: +high.toFixed(2), x: +s.enemies[0].x.toFixed(2), y: +s.enemies[0].y.toFixed(2) };
      });
      expect(r.z, 'the player is on the ledge').toBe(8);
      expect(r.high, `the zombie rode the lift up (it ended at ${r.x}, ${r.y})`).toBeGreaterThanOrEqual(7);
      expect(errors).toEqual([]);
    });

  test('a body (and its ammo) falls to the floor when the enemy is killed in mid-air', async ({ page }) => {
    const errors = collectErrors(page);
    await page.goto('/');
    await expect(page.getByTestId('home')).toBeVisible();
    await page.evaluate(
      async ([ledge]) => {
        const sfm = window.sfm;
        await sfm.newProject('Ledge fall', 'empty');
        sfm.createRoom(2, 2, 26, 12, { roomHeight: 80 }); // inside x 3..26, y 3..12
        sfm.select(ledge);
        sfm.setHeights({ floorHeight: 40 });
        sfm.placePlayerStart(8, 7, 0);
        const z = sfm.placeThing(17, 7, 'enemy_soldier', { angle: 180 })!;
        sfm.setThingProps(z, { health: 1 });
      },
      [cells(16, 3, 26, 12)] as const,
    );
    await start(page);
    const r = await page.evaluate(() => {
      const p = window.sfm.play;
      p.wakeAll();
      let s = p.simulate({}, 0.02);
      // Wait until it has walked off the ledge and is falling.
      for (let i = 0; i < 400 && s.enemies[0].z > 36; i++) s = p.simulate({}, 1 / 60);
      // Shoot it in mid-air.
      let shots = 0;
      while (s.enemies[0].mode !== 'dead' && shots < 20) {
        const e = s.enemies[0];
        const dist = Math.hypot(e.x - s.x, e.y - s.y);
        const yaw = (Math.atan2(e.y - s.y, e.x - s.x) * 180) / Math.PI;
        p.face(yaw, Math.atan2((e.z + 3 - s.eyeZ) / 8, dist));
        s = p.fire(1 / 60);
        shots++;
      }
      const killedAt = s.enemies[0].z;
      // Free fall from 40 steps takes about 0.7 s; give it 3 s.
      let t = 0;
      while (s.enemies[0].z > 0.01 && t < 3) {
        s = p.simulate({}, 0.1);
        t += 0.1;
      }
      const ammo = s.pickups.find((pk) => pk.type === 'ammo_bullets');
      return { killedAt, dead: s.enemies[0].mode === 'dead', zAfter: s.enemies[0].z, ammoZ: ammo?.z ?? null };
    });
    expect(r.dead, 'the soldier was shot in mid-air').toBe(true);
    expect(r.killedAt, 'it was still in the air').toBeGreaterThan(5);
    expect(r.zAfter, 'the body reached the floor within 3 s').toBeLessThan(0.1);
    expect(r.ammoZ, 'the dropped ammo is on the floor, where the player can pick it up').toBeLessThan(0.1);
    expect(errors).toEqual([]);
  });

  test("ammo dropped by enemies follows the difficulty's ammo pickups", async ({ page }) => {
    const errors = collectErrors(page);
    await page.goto('/');
    await expect(page.getByTestId('home')).toBeVisible();
    await page.evaluate(async () => {
      const sfm = window.sfm;
      await sfm.newProject('Drops', 'empty');
      sfm.createRoom(4, 4, 20, 10);
      sfm.placePlayerStart(6, 8, 0);
      // A soldier on lava that cannot walk off it: it dies on its own and drops 10 bullets (at 100%).
      sfm.setHazard([{ x: 18, y: 8 }], 'lava');
      const s = sfm.placeThing(18, 8, 'enemy_soldier', { angle: 0 })!;
      sfm.setThingProps(s, { health: 1, speed: 0 });
    });
    await start(page);
    const gained: Record<string, number> = {};
    for (const d of ['medium', 'insane'] as const) {
      expect(await page.evaluate((d) => window.sfm.play.setDifficulty(d), d)).toBe(true);
      gained[d] = await page.evaluate(() => {
        const p = window.sfm.play;
        p.holdTime(true);
        let s = p.simulate({}, 3);
        const before = s.reserve.bullets;
        const drop = s.pickups.find((pk) => pk.type === 'ammo_bullets')!;
        p.teleport(drop.x - 0.6, drop.y);
        s = p.simulate({ forward: 1 }, 0.5);
        return s.reserve.bullets - before;
      });
    }
    expect(gained.medium).toBe(10);
    expect(gained.insane, 'at 60% ammo pickups').toBe(6);
    expect(errors).toEqual([]);
  });

  test('"every enemy is dead" still happens after an event hid a body', async ({ page }) => {
    const errors = collectErrors(page);
    await page.goto('/');
    await expect(page.getByTestId('home')).toBeVisible();
    await page.evaluate(async () => {
      const sfm = window.sfm;
      await sfm.newProject('Hide body', 'empty');
      sfm.createRoom(4, 4, 20, 10);
      sfm.placePlayerStart(6, 8, 0);
      // Two zombies standing on lava that cannot walk off it: they die on their own.
      sfm.setHazard(
        [
          { x: 18, y: 6 },
          { x: 18, y: 10 },
        ],
        'lava',
      );
      const a = sfm.placeThing(18, 6, 'enemy_zombie', { angle: 0 })!;
      const b = sfm.placeThing(18, 10, 'enemy_zombie', { angle: 0 })!;
      sfm.setThingProps(a, { health: 1, speed: 0 });
      sfm.setThingProps(b, { health: 1, speed: 0 });
      sfm.story.addEvent('Clear away the body', { kind: 'kill', thing: a }, [{ do: 'hide', thing: a }]);
      sfm.story.addEvent('All dead', { kind: 'all_killed' }, [{ do: 'flag', flag: 'cleared', on: true }]);
      sfm.story.addEvent('Bring it back', { kind: 'flag', flag: 'cleared' }, [{ do: 'show', thing: a }]);
    });
    await start(page);
    const r = await page.evaluate(() => {
      const s = window.sfm.play.simulate({}, 4);
      return { modes: s.enemies.map((e) => e.mode), flags: s.story.flags };
    });
    expect(r.flags, 'the "every enemy is dead" event ran').toContain('cleared');
    // Shown again, the body comes back as a body, not as a new zombie.
    expect(r.modes).toEqual(['dead', 'dead']);
    expect(errors).toEqual([]);
  });

  test('an enemy cannot be placed in a doorway, and the map check finds one already there', async ({ page }) => {
    const errors = collectErrors(page);
    await page.goto('/');
    await expect(page.getByTestId('home')).toBeVisible();
    const r = await page.evaluate(async () => {
      const sfm = window.sfm;
      await sfm.newProject('Doorway', 'empty');
      sfm.createRoom(0, 0, 8, 12);
      sfm.createRoom(13, 0, 10, 12);
      sfm.connect({ x: 7, y: 6 }, { x: 13, y: 6 }, { width: 1 });
      sfm.placePlayerStart(3, 6, 0);
      // One placed before the door was put in.
      const z = sfm.placeThing(10, 6, 'enemy_zombie')!;
      sfm.placeDoor(10, 6);
      const problems = sfm.problems().map((p) => `${p.severity} ${p.id}`);
      const inDoor = sfm.placeThing(10, 6, 'enemy_soldier');
      const key = sfm.placeThing(10, 6, 'key_red');
      return { z, inDoor, key: !!key, problems };
    });
    expect(r.problems, 'the map check warns about the zombie in the doorway').toContain(`warning enemy-in-door:${r.z}`);
    expect(r.inDoor, 'the editor refuses an enemy in a doorway').toBeNull();
    expect(r.key, 'other objects can still go there').toBe(true);
    expect(errors).toEqual([]);
  });

  test('in the game, an enemy a door was put on starts beside the door, not shut in it, and comes for the player', async ({ page }) => {
    const errors = collectErrors(page);
    await page.goto('/');
    await expect(page.getByTestId('home')).toBeVisible();
    await page.evaluate(async () => {
      const sfm = window.sfm;
      await sfm.newProject('Doorway', 'empty');
      sfm.createRoom(0, 0, 8, 12);
      sfm.createRoom(13, 0, 10, 12);
      sfm.connect({ x: 7, y: 6 }, { x: 13, y: 6 }, { width: 1 });
      sfm.placePlayerStart(3, 6, 0);
      sfm.placeThing(10, 6, 'enemy_zombie', { angle: 180 });
      sfm.placeDoor(10, 6); // put on it afterwards
    });
    await start(page);
    const at = await page.evaluate(() => window.sfm.play.simulate({}, 0.05).enemies[0]);
    expect(Math.floor(at.x), `it starts beside the door (at ${at.x}, ${at.y})`).not.toBe(10);
    expect(Math.floor(at.y)).toBe(6);
    const r = await chase(page, 30);
    expect(r.closest, `it came through the door to the player (it ended at ${r.x}, ${r.y})`).toBeLessThan(1.2);
    expect(errors).toEqual([]);
  });

  test('an enemy a door was put on steps out on the side it faces, and never through a wall', async ({ page }) => {
    const errors = collectErrors(page);
    await page.goto('/');
    await expect(page.getByTestId('home')).toBeVisible();
    const r = await page.evaluate(async () => {
      const sfm = window.sfm;
      const out: Record<string, { x: number; y: number }> = {};
      const first = async () => {
        await sfm.play.start();
        sfm.play.holdTime(true);
        const e = sfm.play.simulate({}, 0.05).enemies[0];
        sfm.play.stop();
        return { x: e.x, y: e.y };
      };
      for (const [side, angle] of [
        ['east', 0],
        ['west', 180],
      ] as const) {
        await sfm.newProject('Doorway', 'empty');
        sfm.createRoom(0, 0, 8, 12);
        sfm.createRoom(13, 0, 10, 12);
        sfm.connect({ x: 7, y: 6 }, { x: 13, y: 6 }, { width: 1 });
        sfm.placePlayerStart(3, 3, 0);
        sfm.placeThing(10, 6, 'enemy_zombie', { angle });
        sfm.placeDoor(10, 6);
        out[side] = await first();
      }
      // A door put on a soldier in a sealed pocket beside the player's room (the wall x = 10 between them).
      await sfm.newProject('Pocket', 'empty');
      sfm.createRoom(1, 6, 10, 10);
      sfm.createRoom(10, 10, 3, 3);
      sfm.placePlayerStart(4, 8, 0);
      sfm.placeThing(11, 11, 'enemy_soldier', { angle: 180 });
      sfm.placeDoor(11, 11);
      out.pocket = await first();
      return out;
    });
    expect(Math.floor(r.east.x), `facing east, it starts east of the door (at ${r.east.x}, ${r.east.y})`).toBe(11);
    expect(Math.floor(r.west.x), `facing west, it starts west of the door (at ${r.west.x}, ${r.west.y})`).toBe(9);
    expect([Math.floor(r.pocket.x), Math.floor(r.pocket.y)], 'with no way out of the doorway it stays, rather than pass through the wall').toEqual([11, 11]);
    expect(errors).toEqual([]);
  });

  test('a flier or a turret a door was put on also starts beside the door, not shut in it', async ({ page }) => {
    const errors = collectErrors(page);
    await page.goto('/');
    await expect(page.getByTestId('home')).toBeVisible();
    const r = await page.evaluate(async () => {
      const sfm = window.sfm;
      const out: Record<string, number[]> = {};
      for (const type of ['enemy_giant_bat', 'enemy_robot_attack_drone', 'enemy_robot_missile_turret'] as const) {
        await sfm.newProject('Doorway', 'empty');
        sfm.createRoom(0, 0, 8, 12);
        sfm.createRoom(13, 0, 10, 12);
        sfm.connect({ x: 7, y: 6 }, { x: 13, y: 6 }, { width: 1 });
        sfm.placePlayerStart(3, 3, 0);
        sfm.placeThing(10, 6, type, { angle: 0 });
        sfm.placeDoor(10, 6);
        await sfm.play.start();
        sfm.play.holdTime(true);
        const e = sfm.play.simulate({}, 0.05).enemies[0];
        sfm.play.stop();
        out[type] = [Math.floor(e.x), Math.floor(e.y)];
      }
      return out;
    });
    for (const [type, at] of Object.entries(r)) expect(at, `the ${type.slice(6)} starts east of the door, the way it faces`).toEqual([11, 6]);
    expect(errors).toEqual([]);
  });
});

test.describe('difficulty and cutscenes', () => {
  test('on Easy, bosses and enemies that events wait for are never left out', async ({ page }) => {
    const errors = collectErrors(page);
    await page.goto('/');
    await expect(page.getByTestId('home')).toBeVisible();
    const ids = await page.evaluate(async () => {
      const sfm = window.sfm;
      await sfm.newProject('Easy boss', 'empty');
      sfm.createRoom(2, 2, 30, 12, { roomHeight: 24 });
      sfm.placePlayerStart(4, 7, 0);
      const ids: string[] = [];
      for (let i = 0; i < 16; i++) {
        const id = sfm.placeThing(6 + (i % 8) * 3, 4 + Math.floor(i / 8) * 6, 'enemy_demon', { angle: 0 })!;
        if (i % 2) sfm.setThingProps(id, { boss: true, name: `Boss ${i + 1}` });
        else sfm.story.addEvent(`Demon ${i + 1} down`, { kind: 'kill', thing: id }, [{ do: 'message', text: `Demon ${i + 1} is dead` }]);
        ids.push(id);
      }
      return ids;
    });
    expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
    expect(await page.evaluate(() => window.sfm.play.setDifficulty('easy'))).toBe(true);
    const inGame = await page.evaluate(() => window.sfm.play.state()!.enemies.map((e) => e.id));
    expect(
      ids.filter((id) => !inGame.includes(id)),
      'every boss and every enemy a "killed" event waits for is in the game',
    ).toEqual([]);
    expect(errors).toEqual([]);
  });

  test('on Easy, every enemy a dialogue line waits for ("an enemy has been defeated") is in the game', async ({ page }) => {
    const errors = collectErrors(page);
    await page.goto('/');
    await expect(page.getByTestId('home')).toBeVisible();
    const r = await page.evaluate(async () => {
      const sfm = window.sfm;
      await sfm.newProject('Easy lines', 'empty');
      sfm.createRoom(2, 2, 30, 12, { roomHeight: 16 });
      sfm.placePlayerStart(4, 7, 0);
      const d = sfm.addDialogue('Tally');
      const ids: string[] = [];
      const plain: string[] = [];
      for (let i = 0; i < 32; i++) {
        const id = sfm.placeThing(6 + (i % 8) * 3, 4 + Math.floor(i / 8) * 2, 'enemy_zombie', { angle: 0 })!;
        // Every other one is named in a line; the rest show the count still leaves some out.
        if (i % 2) plain.push(id);
        else {
          sfm.addLine(d, `Zombie ${i + 1} is down.`, { when: { if: 'killed', thing: id } });
          ids.push(id);
        }
      }
      return { ids, plain, problems: sfm.problems().filter((p) => p.id.startsWith('story-enemy-left-out')).length };
    });
    expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
    expect(await page.evaluate(() => window.sfm.play.setDifficulty('easy'))).toBe(true);
    const inGame = await page.evaluate(() => window.sfm.play.state()!.enemies.map((e) => e.id));
    expect(
      r.ids.filter((id) => !inGame.includes(id)),
      'every zombie a line names is in the game',
    ).toEqual([]);
    expect(r.plain.filter((id) => !inGame.includes(id)).length, 'Easy still leaves out some of the others').toBeGreaterThan(0);
    expect(r.problems, 'nothing for the map check to warn about').toBe(0);
    expect(errors).toEqual([]);
  });

  test('a map whose enemies Easy would all leave out keeps one, and "every enemy is dead" happens once it dies', async ({ page }) => {
    const errors = collectErrors(page);
    await page.goto('/');
    await expect(page.getByTestId('home')).toBeVisible();
    await page.evaluate(async () => {
      const sfm = window.sfm;
      await sfm.newProject('Easy all', 'empty');
      sfm.setGameSettings({ difficulty: { levels: { easy: { enemyCount: 0 } } } });
      sfm.createRoom(4, 4, 20, 10);
      sfm.placePlayerStart(6, 8, 0);
      // Zombies on lava that cannot walk off it: they die on their own after a moment.
      const spots = [
        { x: 18, y: 6 },
        { x: 18, y: 8 },
        { x: 18, y: 10 },
      ];
      sfm.setHazard(spots, 'lava');
      for (const p of spots) sfm.setThingProps(sfm.placeThing(p.x, p.y, 'enemy_zombie', { angle: 0 })!, { health: 30, speed: 0 });
      sfm.story.addEvent('All dead', { kind: 'all_killed' }, [{ do: 'flag', flag: 'cleared', on: true }]);
    });
    expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
    expect(await page.evaluate(() => window.sfm.play.setDifficulty('easy'))).toBe(true);
    await page.evaluate(() => window.sfm.play.holdTime(true));
    const r = await page.evaluate(() => {
      const p = window.sfm.play;
      const first = p.simulate({}, 0.05);
      const atStart = { count: first.enemies.length, cleared: first.story.flags.includes('cleared') };
      let s = first;
      for (let t = 0; t < 20 && !s.story.flags.includes('cleared'); t += 0.5) s = p.simulate({}, 0.5);
      return { atStart, modes: s.enemies.map((e) => e.mode), cleared: s.story.flags.includes('cleared') };
    });
    expect(r.atStart.count, 'Easy kept one of the three').toBe(1);
    expect(r.atStart.cleared, 'not cleared at the start: there is still an enemy').toBe(false);
    expect(r.modes).toEqual(['dead']);
    expect(r.cleared, '"every enemy is dead" happened when it died').toBe(true);
    expect(errors).toEqual([]);
  });

  test('after a cutscene walks an enemy somewhere, it waits there (it has not seen the player)', async ({ page }) => {
    const errors = collectErrors(page);
    await page.goto('/');
    await expect(page.getByTestId('home')).toBeVisible();
    await page.evaluate(async () => {
      const sfm = window.sfm;
      await sfm.newProject('Walk', 'empty');
      sfm.createRoom(4, 4, 20, 11); // inside x 5..22, y 5..13
      // A wall at x = 14 (gap at y = 13): the player west of it, a sleeping ambush zombie east of it.
      sfm.paint(cells(14, 5, 14, 12), 'wall');
      sfm.placePlayerStart(6, 8, 180);
      const z = sfm.placeThing(20, 6, 'enemy_zombie', { angle: 0 })!;
      sfm.setThingProps(z, { ambush: true });
      const cut = sfm.story.addCutscene('It moves', [
        { do: 'walk', thing: z, x: 20.5, y: 10.5 },
        { do: 'wait', seconds: 4 },
      ]);
      sfm.story.addEvent('Show it', { kind: 'start' }, [{ do: 'cutscene', id: cut }]);
      function cells(x0: number, y0: number, x1: number, y1: number) {
        const out: { x: number; y: number }[] = [];
        for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) out.push({ x, y });
        return out;
      }
    });
    await start(page);
    const r = await page.evaluate(() => {
      const p = window.sfm.play;
      let s = p.simulate({}, 0.1);
      const during = s.story.cutscene;
      s = p.simulate({}, 3.95); // the cutscene plays out (it ends 4 s after it starts)
      const after = { cut: s.story.cutscene, x: s.enemies[0].x, y: s.enemies[0].y, mode: s.enemies[0].mode };
      s = p.simulate({}, 6);
      return { during, after, later: { x: s.enemies[0].x, y: s.enemies[0].y, mode: s.enemies[0].mode } };
    });
    expect(r.during, 'the cutscene was playing').toBe('It moves');
    expect(r.after.cut).toBeNull();
    expect(Math.hypot(r.after.x - 20.5, r.after.y - 10.5), 'it got there').toBeLessThan(0.2);
    expect(r.after.mode, 'standing, not chasing').toBe('idle');
    expect(Math.hypot(r.later.x - 20.5, r.later.y - 10.5), 'an ambush zombie that never saw the player stays put').toBeLessThan(0.2);
    expect(errors).toEqual([]);
  });

  // ENM-17: a cutscene walked a creature with its whole body (the Warlord's 0.62), so it stuck in a one-cell doorway
  // that it walks through in the game (as narrow as WALK_RADIUS). Watched and skipped, it gets through.
  for (const skip of [false, true])
    test(`a cutscene walks the Warlord through a one-cell doorway (${skip ? 'skipped' : 'watched'})`, async ({ page }) => {
      const errors = collectErrors(page);
      await page.goto('/');
      await expect(page.getByTestId('home')).toBeVisible();
      await page.evaluate(async () => {
        const sfm = window.sfm;
        await sfm.newProject('Big walk', 'empty');
        sfm.createRoom(4, 4, 20, 11, { roomHeight: 16 }); // inside x 5..22, y 5..13
        // A wall at x = 14 with a one-cell gap at y = 9: the Warlord east of it walks west through the gap.
        sfm.paint(
          [5, 6, 7, 8, 10, 11, 12, 13].map((y) => ({ x: 14, y })),
          'wall',
        );
        sfm.placePlayerStart(6, 6, 0);
        const w = sfm.placeThing(19, 9, 'enemy_boss', { angle: 180 })!;
        sfm.setThingProps(w, { ambush: true });
        const cut = sfm.story.addCutscene('It comes', [
          { do: 'walk', thing: w, x: 17.5, y: 9.5 },
          { do: 'walk', thing: w, x: 10.5, y: 9.5 },
          { do: 'wait', seconds: 6 },
        ]);
        sfm.story.addEvent('Show it', { kind: 'start' }, [{ do: 'cutscene', id: cut }]);
      });
      await start(page);
      const r = await page.evaluate((skip) => {
        const p = window.sfm.play;
        let s = p.simulate({}, 0.1);
        const during = s.story.cutscene;
        if (skip) p.skipCutscene();
        s = p.simulate({}, skip ? 0.2 : 6);
        const boss = s.enemies[0];
        return { during, cut: s.story.cutscene, x: boss.x, y: boss.y };
      }, skip);
      expect(r.during, 'the cutscene was playing').toBe('It comes');
      expect(r.cut).toBeNull();
      expect(Math.hypot(r.x - 10.5, r.y - 9.5), `it got through the doorway (at ${r.x.toFixed(2)}, ${r.y.toFixed(2)})`).toBeLessThan(0.2);
      expect(errors).toEqual([]);
    });
});

test.describe('hearing', () => {
  for (const ledge of [0, 3] as const) {
    test(`a shot from a ${ledge}-step ledge wakes a zombie 6 cells away`, async ({ page }) => {
      const errors = collectErrors(page);
      await page.goto('/');
      await expect(page.getByTestId('home')).toBeVisible();
      await page.evaluate(async (ledge) => {
        const sfm = window.sfm;
        await sfm.newProject('Hear', 'empty');
        sfm.createRoom(4, 4, 20, 10, { roomHeight: 16 }); // inside x 5..22, y 5..12
        sfm.select([
          { x: 8, y: 8 },
          { x: 9, y: 8 },
          { x: 8, y: 9 },
          { x: 9, y: 9 },
        ]);
        sfm.setHeights({ floorHeight: ledge });
        sfm.placePlayerStart(8, 8, 180);
        // Facing away (east), so it cannot see the player.
        sfm.placeThing(15, 8, 'enemy_zombie', { angle: 0 });
      }, ledge);
      await start(page);
      const r = await page.evaluate(() => {
        const p = window.sfm.play;
        let s = p.simulate({}, 0.2);
        const before = s.enemies[0].awake;
        p.face(180);
        s = p.fire(0.05);
        s = p.simulate({}, 0.3);
        return { z: s.z, before, after: s.enemies[0].awake };
      });
      expect(r.before).toBe(false);
      expect(r.z).toBe(ledge);
      expect(r.after, 'the gunshot woke the zombie').toBe(true);
      expect(errors).toEqual([]);
    });
  }

  test('an explosion far away wakes enemies near it, not those near the player', async ({ page }) => {
    const errors = collectErrors(page);
    await page.goto('/');
    await expect(page.getByTestId('home')).toBeVisible();
    await page.evaluate(async () => {
      const sfm = window.sfm;
      await sfm.newProject('Far blast', 'empty');
      sfm.createRoom(2, 2, 44, 8, { roomHeight: 16 }); // inside x 3..44, y 3..8
      sfm.placePlayerStart(4, 5, 0);
      // A zombie near the player, facing away from them.
      sfm.placeThing(6, 3, 'enemy_zombie', { angle: 0 });
      // Far off (over 18 steps), a bloater on lava that cannot walk off it: it dies there and bursts. A zombie 5 cells on (out of the blast) faces away.
      sfm.setHazard([{ x: 32, y: 5 }], 'lava');
      const b = sfm.placeThing(32, 5, 'enemy_bloater', { angle: 0 })!;
      sfm.setThingProps(b, { health: 1, speed: 0 });
      sfm.placeThing(37, 5, 'enemy_zombie', { angle: 0 });
    });
    await start(page);
    const r = await page.evaluate(() => {
      const p = window.sfm.play;
      let s = p.simulate({}, 0.1);
      const zombie = (far: boolean) => s.enemies.find((e) => e.type === 'zombie' && e.x > 20 === far);
      const health = zombie(true)?.health;
      let boom = false;
      for (let t = 0; t < 5 && !boom; t += 0.05) {
        s = p.simulate({}, 0.05);
        boom = s.explosions > 0;
      }
      s = p.simulate({}, 0.2);
      return { boom, near: zombie(false)?.awake, far: zombie(true)?.awake, unhurt: zombie(true)?.health === health };
    });
    expect(r.boom, 'the bloater burst').toBe(true);
    expect(r.unhurt, 'the far zombie was not caught in the blast').toBe(true);
    expect(r.far, 'the zombie by the blast woke up').toBe(true);
    expect(r.near, 'the zombie by the player, over 18 steps from the blast, did not').toBe(false);
    expect(errors).toEqual([]);
  });
});

/** Every creature with an attack from afar: the classic ones, and those in the creature packs (read from the pack files). */
function rangedKinds(): Placeable[] {
  const out: Placeable[] = ['enemy_soldier', 'enemy_demon', 'enemy_boss', 'enemy_alien', 'enemy_gunner'];
  const dir = resolve('src/assets/builtin/creatures');
  for (const file of readdirSync(dir).filter((f) => f.endsWith('.json'))) {
    const pack = JSON.parse(readFileSync(resolve(dir, file), 'utf8')) as { creatures?: Record<string, { def?: { attacks?: { kind: string }[] } }> };
    for (const [id, c] of Object.entries(pack.creatures ?? {}))
      if ((c.def?.attacks ?? []).some((a) => a.kind === 'burst' || a.kind === 'fireball' || a.kind === 'volley')) out.push(`enemy_${id}` as Placeable);
  }
  return out;
}

test('every creature with an attack from afar fights back through a large window, with no way round', async ({ page }) => {
  test.setTimeout(20 * 60_000);
  const errors = collectErrors(page);
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  const kinds = rangedKinds();
  expect(kinds.length).toBeGreaterThan(50);
  const quiet: string[] = [];
  for (const type of kinds) {
    const r = await page.evaluate(async (type) => {
      const sfm = window.sfm;
      sfm.play.stop();
      await sfm.newProject('Window', 'empty');
      // Two rooms 24 high with the wall at x 12 between them, and a large window in it (sill 3, top 7).
      sfm.createRoom(1, 2, 12, 12, { roomHeight: 24 });
      sfm.createRoom(12, 2, 12, 12, { roomHeight: 24 });
      if (sfm.placeWindow(12, 8, 'large') !== true) return { error: 'no window' };
      sfm.placePlayerStart(9, 8, 0);
      sfm.placeThing(17, 8, type, { angle: 180 });
      if (!(await sfm.play.start())) return { error: 'did not start' };
      const p = sfm.play;
      p.holdTime(true);
      p.wakeAll();
      let s = p.simulate({}, 0.1);
      let attacks = 0;
      let was = false;
      let hurt = false;
      for (let t = 0; t < 30 && !hurt; t += 0.1) {
        p.setCondition(100);
        s = p.simulate({}, 0.1);
        hurt = s.health < 100;
        const now = s.enemies[0].mode === 'attack';
        if (now && !was) attacks++;
        was = now;
      }
      const e = s.enemies[0];
      return { attacks, hurt, at: `${e.x.toFixed(2)}, ${e.y.toFixed(2)}, height ${e.z.toFixed(1)}, ${e.mode}, sees ${e.sees}` };
    }, type);
    if ('error' in r) quiet.push(`${type}: ${r.error}`);
    else if (!r.hurt) quiet.push(`${type} (${r.attacks} attack${r.attacks === 1 ? '' : 's'}; ended at ${r.at})`);
  }
  expect(quiet, 'every one of them hurt the player through the window').toEqual([]);
  expect(errors).toEqual([]);
});

test('every creature with an attack from afar, cornered at the dead end of a one-cell corridor with the player close, fights back', async ({ page }) => {
  test.setTimeout(20 * 60_000);
  const errors = collectErrors(page);
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  const quiet: string[] = [];
  for (const type of rangedKinds()) {
    const r = await page.evaluate(async (type) => {
      const sfm = window.sfm;
      sfm.play.stop();
      await sfm.newProject('Dead end', 'empty');
      sfm.createRoom(2, 2, 26, 14, { roomHeight: 24 });
      // Walls fill x 14..26 but for row 8: a corridor with its dead end at x 26.
      const w: { x: number; y: number }[] = [];
      for (let x = 14; x <= 26; x++) for (let y = 3; y <= 14; y++) if (y !== 8) w.push({ x, y });
      sfm.paint(w, 'wall');
      sfm.placePlayerStart(5, 8, 0);
      const id = sfm.placeThing(26, 8, type, { angle: 180 });
      if (!id || !(await sfm.play.start())) return ['did not start'];
      const p = sfm.play;
      p.holdTime(true);
      const out: string[] = [];
      // The player inside every ranged attack's least range, and further off.
      for (const d of [0.7, 1.7, 3]) {
        p.moveEnemy(id, 26.5, 8.5);
        p.teleport(26.5 - d, 8.5);
        p.face(0);
        p.wakeAll();
        let fought = false;
        for (let t = 0; t < 10 && !fought; t += 0.1) {
          p.setCondition(100);
          const s = p.simulate({}, 0.1);
          fought = s.health < 100 || s.enemies.find((e) => e.id === id)!.mode === 'attack';
        }
        if (!fought) out.push(`${d} away`);
      }
      return out;
    }, type);
    if (r.length) quiet.push(`${type}: ${r.join(', ')}`);
  }
  expect(quiet, 'every one fought the player').toEqual([]);
  expect(errors).toEqual([]);
});

test.describe('crowds and props', () => {
  for (const door of [false, true])
    test(`six zombies all get through a one-cell corridor${door ? ' with a door' : ''}, not jammed at its mouth`, async ({ page }) => {
      const errors = collectErrors(page);
      await page.goto('/');
      await expect(page.getByTestId('home')).toBeVisible();
      await page.evaluate(async (door) => {
        const sfm = window.sfm;
        await sfm.newProject('Crowd', 'empty');
        sfm.createRoom(0, 0, 8, 12);
        sfm.createRoom(13, 0, 10, 12);
        sfm.connect({ x: 7, y: 6 }, { x: 13, y: 6 }, { width: 1 });
        if (door) sfm.placeDoor(10, 6);
        sfm.placePlayerStart(2, 2, 0);
        for (const [x, y] of [
          [14, 4],
          [14, 6],
          [14, 8],
          [16, 5],
          [16, 7],
          [18, 6],
        ])
          sfm.placeThing(x, y, 'enemy_zombie', { angle: 180 });
      }, door);
      await start(page);
      const r = await page.evaluate(() => {
        const p = window.sfm.play;
        p.wakeAll();
        let s = p.simulate({}, 0.1);
        const through = new Set<string>();
        for (let t = 0; t < 60 && through.size < 6; t += 0.5) {
          p.setCondition(100); // kept alive: only the crowd is being tested
          s = p.simulate({}, 0.5);
          for (const e of s.enemies) if (e.x < 7.5) through.add(e.id);
        }
        return { through: through.size, left: s.enemies.filter((e) => !through.has(e.id)).map((e) => `${e.x.toFixed(2)}, ${e.y.toFixed(2)}`) };
      });
      expect(r.through, `all six came through in 60 s (still stuck: ${r.left.join(' / ')})`).toBe(6);
      expect(errors).toEqual([]);
    });

  for (const type of ['enemy_zombie', 'enemy_hound'] as const)
    test(`a ${type.slice(6)} goes round a solid prop in its way`, async ({ page }) => {
      const errors = collectErrors(page);
      await page.goto('/');
      await expect(page.getByTestId('home')).toBeVisible();
      await page.evaluate(async (type) => {
        const sfm = window.sfm;
        await sfm.newProject('Prop', 'empty');
        sfm.createRoom(0, 0, 8, 12);
        sfm.createRoom(13, 0, 10, 12);
        sfm.connect({ x: 7, y: 6 }, { x: 13, y: 6 }, { width: 2 }); // two lanes
        // A solid standing prop (a tree, a drum) in one of the lanes.
        const art = sfm.props({ mount: 'stand' })[0].id;
        const lane = [6, 7].find((y) => sfm.placeThing(10, y, 'decoration', { props: { art, solid: true, size: 1.5 } }))!;
        sfm.placePlayerStart(3, lane, 0);
        sfm.placeThing(18, lane, type, { angle: 180 });
      }, type);
      await start(page);
      const r = await chase(page, 30);
      expect(r.closest, `it came round the prop to the player (it ended at ${r.x}, ${r.y})`).toBeLessThan(1.5);
      expect(errors).toEqual([]);
    });

  test('zombies coming in single file go round the one in front, rather than queueing behind it', async ({ page }) => {
    const errors = collectErrors(page);
    await page.goto('/');
    await expect(page.getByTestId('home')).toBeVisible();
    await page.evaluate(async () => {
      const sfm = window.sfm;
      await sfm.newProject('Queue', 'empty');
      sfm.createRoom(2, 2, 24, 12);
      sfm.placePlayerStart(5, 8, 180);
      for (const x of [10, 12, 14, 16]) sfm.placeThing(x, 8, 'enemy_zombie', { angle: 180 });
    });
    await start(page);
    const r = await page.evaluate(() => {
      const p = window.sfm.play;
      p.wakeAll();
      let s = p.simulate({}, 0.1);
      let most = 0;
      for (let t = 0; t < 25 && most < 3; t += 0.25) {
        p.setCondition(100);
        s = p.simulate({}, 0.25);
        most = Math.max(most, s.enemies.filter((e) => Math.hypot(e.x - s.x, e.y - s.y) < 1.4).length);
      }
      return { most, at: s.enemies.map((e) => `${e.x.toFixed(1)}, ${e.y.toFixed(1)}`) };
    });
    expect(r.most, `three or more reached the player at once (they ended at ${r.at.join(' / ')})`).toBeGreaterThanOrEqual(3);
    expect(errors).toEqual([]);
  });

  for (const crowd of ['forty enemies', 'sixteen giants'] as const)
    test(`${crowd} queued at one-cell gaps wait their turn, rather than shuffle to and fro`, async ({ page }) => {
      test.setTimeout(180_000);
      const errors = collectErrors(page);
      await page.goto('/');
      await expect(page.getByTestId('home')).toBeVisible();
      await page.evaluate(async (crowd) => {
        const sfm = window.sfm;
        await sfm.newProject('Maze', 'empty');
        sfm.createRoom(1, 1, 36, 22, { roomHeight: 32 });
        // Walls across the room at x 10, 16 and 22, each with a one-cell gap.
        const walls: { x: number; y: number }[] = [];
        for (const [x, gap] of [
          [10, 5],
          [16, 16],
          [22, 9],
        ] as const)
          for (let y = 2; y <= 21; y++) if (y !== gap) walls.push({ x, y });
        sfm.paint(walls, 'wall');
        sfm.placePlayerStart(4, 11, 0);
        const giants = crowd === 'sixteen giants';
        const kinds: Placeable[] = giants
          ? ['enemy_boss', 'enemy_boss_hell_beast', 'enemy_boss_alien_queen', 'enemy_trex']
          : ['enemy_zombie', 'enemy_soldier', 'enemy_demon', 'enemy_hound'];
        const [n0, gap] = giants ? [16, 3] : [40, 2];
        let n = 0;
        for (let y = 3; y <= 20 && n < n0; y += gap) for (let x = 24; x <= 34 && n < n0; x += gap) if (sfm.placeThing(x, y, kinds[n % kinds.length])) n++;
      }, crowd);
      expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
      const r = await page.evaluate((crowd) => {
        // Giants take longer to queue up.
        const [from, to] = crowd === 'sixteen giants' ? [15, 30] : [10, 20];
        const p = window.sfm.play;
        p.holdTime(true);
        p.wakeAll();
        // How often each turns back on itself (two moves of 0.1 s in opposite directions) in 10 s, once the queues have formed;
        // not at the player, where they fight.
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
        return [...seen.values()].map((l) => ({ turns: l.turns, at: l.at })).sort((a, b) => b.turns - a.turns);
      }, crowd);
      expect(
        r[0].turns,
        `the most any one turned back on itself in 10 or 15 s (${r[0].at}; the next: ${r
          .slice(1, 4)
          .map((q) => q.turns)
          .join(', ')})`,
      ).toBeLessThanOrEqual(5);
      expect(errors).toEqual([]);
    });

  for (const crowd of ['eight Warlords', 'forty of all kinds', 'twenty giants'] as const)
    test(`${crowd} round the player: none comes closer than it walks up alone (none ends up inside the player)`, async ({ page }) => {
      test.setTimeout(120_000);
      const errors = collectErrors(page);
      await page.goto('/');
      await expect(page.getByTestId('home')).toBeVisible();
      await page.evaluate(async (crowd) => {
        const sfm = window.sfm;
        await sfm.newProject('Crowd', 'empty');
        sfm.createRoom(2, 2, 34, 34, { roomHeight: 48 });
        sfm.placePlayerStart(18, 18, 0);
        const kinds: Placeable[] =
          crowd === 'eight Warlords'
            ? ['enemy_boss']
            : crowd === 'twenty giants'
              ? ['enemy_trex', 'enemy_boss_titan_beetle', 'enemy_boss_hell_beast', 'enemy_woolly_mammoth', 'enemy_elephant', 'enemy_boss_dragon', 'enemy_boss']
              : ['enemy_trex', 'enemy_demon', 'enemy_hound', 'enemy_zombie', 'enemy_soldier', 'enemy_boss', 'enemy_bloater', 'enemy_skitter'];
        const n = crowd === 'eight Warlords' ? 8 : crowd === 'twenty giants' ? 20 : 40;
        for (let i = 0; i < n; i++) {
          const a = (i / n) * Math.PI * 2;
          const d = crowd === 'twenty giants' ? 7 + (i % 3) * 3 : 6 + (i % 3) * 2.5;
          sfm.placeThing(Math.round(18 + Math.cos(a) * d), Math.round(18 + Math.sin(a) * d), kinds[i % kinds.length], {
            angle: ((a * 180) / Math.PI + 180) % 360,
          });
        }
      }, crowd);
      expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
      const r = await page.evaluate(() => {
        // Alone, each walks up until its whole body meets the player's (its radius and the player's 0.24), even a giant that
        // walks narrower through doorways.
        const radius: Record<string, number> = { boss: 0.62, demon: 0.36, hound: 0.32, zombie: 0.3, soldier: 0.28, bloater: 0.38, skitter: 0.3 };
        for (const c of window.sfm.creatures()) radius[c.id] = c.radius;
        const p = window.sfm.play;
        p.holdTime(true);
        p.wakeAll();
        const worst: Record<string, { by: number; at: string }> = {};
        for (let t = 0; t < 20; t += 0.05) {
          p.setCondition(100000);
          const s = p.simulate({}, 0.05);
          for (const e of s.enemies) {
            if (e.mode === 'dead') continue;
            const by = radius[e.type] + 0.24 - Math.hypot(e.x - s.x, e.y - s.y);
            if (by > (worst[e.type]?.by ?? 0.02))
              worst[e.type] = { by: Math.round(by * 100) / 100, at: `${t.toFixed(2)} s, ${e.mode}, ${Math.hypot(e.x - s.x, e.y - s.y).toFixed(2)} away` };
          }
        }
        return worst;
      });
      expect(r, 'how far each kind came inside the distance it keeps alone').toEqual({});
      expect(errors).toEqual([]);
    });
});

test('many awake enemies: a game step stays quick', async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('Crowd', 'empty');
    const lv = sfm.getLevel()!;
    const W = Math.min(lv.width, 64);
    const H = Math.min(lv.height, 64);
    sfm.createRoom(0, 0, W, H);
    // Pillars, so they have to find their way round things.
    const pillars: { x: number; y: number }[] = [];
    for (let y = 6; y < H - 6; y += 6) for (let x = 6; x < W - 6; x += 6) pillars.push({ x, y }, { x: x + 1, y }, { x, y: y + 1 });
    sfm.paint(pillars, 'wall');
    sfm.placePlayerStart(2, 2, 45);
    let n = 0;
    const kinds: Placeable[] = ['enemy_zombie', 'enemy_soldier', 'enemy_demon', 'enemy_hound'];
    for (let y = 20; y < H - 2 && n < 200; y += 2) for (let x = 20; x < W - 2 && n < 200; x += 2) if (sfm.placeThing(x, y, kinds[n % 4])) n++;
  });
  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  const r = await page.evaluate(() => {
    const p = window.sfm.play;
    p.holdTime(true);
    p.setCondition(100000);
    p.wakeAll();
    p.simulate({}, 0.5);
    const times: number[] = [];
    for (let i = 0; i < 6; i++) {
      p.setCondition(100000);
      const t0 = performance.now();
      // Run around so the distance map is rebuilt often.
      p.simulate({ forward: 1, turn: 0.3, run: true }, 1);
      times.push(performance.now() - t0);
    }
    return { msPerStep: Math.round((Math.min(...times) / 60) * 100) / 100 };
  });
  expect(r.msPerStep, 'a 60 Hz step with 200 awake enemies fits in 8 ms').toBeLessThan(8);
  expect(errors).toEqual([]);
});
