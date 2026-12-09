/**
 * 0.9: the new weapons (axe, magnum, double-barrel, SMG, grenade launcher,
 * sniper rifle, plasma rifle), bows and crossbows, aiming down the sights and
 * the sniper scope, controllers, the flashlight and its battery, recharge and
 * health stations, the four new enemies, and the library's theme packs.
 */
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { collectErrors, openTab } from './helpers';

const SHOTS = process.env.SFM_SHOTS ?? 'test-results/play-shots';

type S = NonNullable<Awaited<ReturnType<typeof state>>>;
const state = (page: Page) => page.evaluate(() => window.sfm.play.state()!);

/** An empty project with one long room: inside is x 5…22, y 5…12. The start is at (6, 8) facing east. */
async function arena(page: Page, name: string, setup?: () => void): Promise<void> {
  await page.goto('/');
  // The app opens on the home screen, or (a second time) on the project used last.
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
  await page.evaluate(async (name) => {
    const sfm = window.sfm;
    await sfm.newProject(name, 'empty');
    sfm.createRoom(4, 4, 20, 10, { roomHeight: 32 });
    sfm.placePlayerStart(6, 8, 0);
  }, name);
  if (setup) await page.evaluate(setup);
  await expect(page.getByTestId('editor')).toBeVisible();
}

/** A target that takes a lot of damage and stays put. */
const target = (page: Page, x: number, y: number, type = 'enemy_zombie', health = 5000) =>
  page.evaluate(
    ([x, y, type, health]) => {
      const id = window.sfm.placeThing(x, y, type as 'enemy_zombie')!;
      window.sfm.setThingProps(id, { health, speed: 0, aggression: 0, damage: 0 });
      return id;
    },
    [x, y, type, health] as const,
  );

async function play(page: Page, held = true): Promise<S> {
  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  await expect(page.getByTestId('play-view')).toBeVisible();
  if (held) await page.evaluate(() => window.sfm.play.holdTime(true));
  return state(page);
}

/** Take a weapon, stand somewhere facing a way, and wait until it is in the hands. */
const ready = (page: Page, w: string, x: number, y: number, face: number, pitch = 0) =>
  page.evaluate(
    ([w, x, y, face, pitch]) => {
      const p = window.sfm.play;
      p.give(w as 'pistol');
      p.simulate({ weapon: w as 'pistol' }, 0.8);
      p.teleport(x, y);
      return p.face(face, pitch);
    },
    [w, x, y, face, pitch] as const,
  );

const health = async (page: Page, i = 0) => (await state(page)).enemies[i].health;

test('the new guns: the axe, magnum, double-barrel, SMG and sniper rifle hit; grenades bounce and blow up; plasma flies', async ({ page }) => {
  const errors = collectErrors(page);
  await arena(page, 'Range');
  await target(page, 12, 8);
  await play(page);
  for (const [w, x] of [
    ['axe', 11.7],
    ['magnum', 8.5],
    ['double', 9.5],
    ['smg', 10.5],
    ['sniper', 6.5],
  ] as const) {
    const before = await health(page);
    let s = await ready(page, w, x, 8.5, 0);
    expect(s.weapon).toBe(w);
    s = await page.evaluate(() => window.sfm.play.fire(0.05));
    await page.evaluate(() => window.sfm.play.simulate({}, 0.2));
    expect(await health(page), `${w} hurts the target`).toBeLessThan(before);
  }

  // Plasma: a bolt that flies, then hurts.
  let before = await health(page);
  await ready(page, 'plasma', 8.5, 8.5, 0);
  let s = await page.evaluate(() => window.sfm.play.fire(0.05));
  expect(s.shotsFlying.map((f) => f.kind)).toContain('plasma');
  await page.evaluate(() => window.sfm.play.simulate({}, 0.4));
  expect(await health(page)).toBeLessThan(before);

  // A grenade straight at the target goes off on it.
  before = await health(page);
  await ready(page, 'grenade', 8.5, 8.5, 0);
  s = await page.evaluate(() => window.sfm.play.fire(0.05));
  expect(s.shotsFlying.map((f) => f.kind)).toContain('grenade');
  await page.evaluate(() => window.sfm.play.simulate({}, 0.6));
  expect(await health(page)).toBeLessThan(before);
  expect((await state(page)).health).toBe(100);

  // A lobbed grenade drops, bounces off the floor, and goes off by itself after two seconds.
  await ready(page, 'grenade', 21.5, 11.5, 180, 0.3);
  await page.evaluate(() => window.sfm.play.fire(0.02));
  const heights: number[] = [];
  for (let i = 0; i < 26; i++) {
    s = await page.evaluate(() => window.sfm.play.simulate({}, 0.05));
    if (s.shotsFlying[0]) heights.push(s.shotsFlying[0].z);
  }
  const bounced = heights.some((z, i) => i > 1 && heights[i - 1] < heights[i - 2] && z > heights[i - 1] + 0.05);
  expect(bounced, `heights ${heights.map((z) => z.toFixed(2)).join(' ')}`).toBe(true);
  s = await page.evaluate(() => window.sfm.play.simulate({}, 1));
  expect(s.shotsFlying).toHaveLength(0);
  await page.screenshot({ path: `${SHOTS}/n-new-guns.png` });
  expect(errors).toEqual([]);
});

test('bows: hold to draw, let go to shoot; a full draw hits harder; arrows fly and drop; fixed damage and no-draw work', async ({ page }) => {
  const errors = collectErrors(page);
  await arena(page, 'Archery', () => {
    window.sfm.setGameSettings({ weapons: { shortbow: { archery: { crit: 0, headshot: 1 } } } });
  });
  await target(page, 14, 8);
  await play(page);
  let s = await ready(page, 'shortbow', 8.5, 8.5, 0);
  expect(s.weapon).toBe('shortbow');
  expect(s.ammo).toBe(1);
  const shots = s.shots;

  // Holding fire draws the bow; nothing is shot yet.
  s = await page.evaluate(() => window.sfm.play.simulate({ fire: true }, 0.25));
  expect(s.draw).toBeGreaterThan(0.35);
  expect(s.draw).toBeLessThan(0.65);
  expect(s.shots).toBe(shots);
  // Letting go shoots an arrow, which flies before it hits.
  s = await page.evaluate(() => window.sfm.play.simulate({}, 1 / 60));
  expect(s.shots).toBe(shots + 1);
  expect(s.shotsFlying.map((f) => f.kind)).toEqual(['arrow']);
  let before = await health(page);
  s = await page.evaluate(() => window.sfm.play.simulate({}, 0.6));
  const tap = before - s.enemies[0].health;
  expect(tap).toBeGreaterThan(15);
  expect(tap).toBeLessThan(30);
  // The next arrow is nocked by itself (after the bow's rest and a short nock); a full draw does the full damage (35).
  s = await page.evaluate(() => window.sfm.play.simulate({}, 0.4));
  expect(s.ammo).toBe(1);
  before = s.enemies[0].health;
  await page.evaluate(() => window.sfm.play.drawAndRelease(0.6));
  s = await page.evaluate(() => window.sfm.play.simulate({}, 0.6));
  const full = before - s.enemies[0].health;
  expect(full).toBeGreaterThan(tap);
  expect(full).toBeGreaterThanOrEqual(31);
  expect(full).toBeLessThanOrEqual(39);

  // An arrow shot level drops as it flies down the room.
  await page.evaluate(() => {
    window.sfm.play.teleport(21.5, 6.5);
    window.sfm.play.face(180);
    window.sfm.play.drawAndRelease(0.6);
  });
  const zs: number[] = [];
  for (let i = 0; i < 4; i++) {
    s = await page.evaluate(() => window.sfm.play.simulate({}, 0.08));
    if (s.shotsFlying[0]) zs.push(s.shotsFlying[0].z);
  }
  expect(zs.length).toBeGreaterThan(2);
  expect(zs[zs.length - 1]).toBeLessThan(zs[0]);
  await page.evaluate(() => window.sfm.play.simulate({}, 1));

  // Out of arrows: nothing to nock, so nothing shoots.
  s = await page.evaluate(() => {
    window.sfm.play.setReserve('arrows', 0);
    window.sfm.play.drawAndRelease(0.6);
    return window.sfm.play.simulate({}, 1);
  });
  expect(s.ammo).toBe(0);
  s = await page.evaluate(() => window.sfm.play.drawAndRelease(0.6));
  expect(s.shotsFlying.filter((f) => f.kind === 'arrow')).toHaveLength(0);
  expect(s.draw).toBe(0);
  // It says so and takes out a weapon that can still shoot.
  await expect(page.getByTestId('play-message')).toContainText('Out of arrows');
  expect(s.weapon).toBe('pistol');
  expect(errors).toEqual([]);
});

test('a bow set to fixed damage, and one with no drawing at all', async ({ page }) => {
  const errors = collectErrors(page);
  await arena(page, 'Fixed', () => {
    window.sfm.setGameSettings({
      weapons: {
        recurve: { damage: 40, archery: { minPower: 100, crit: 0, headshot: 1 } },
        longbow: { damage: 40, archery: { draw: 0, crit: 0, headshot: 1, pierce: 0 } },
      },
    });
  });
  await target(page, 14, 8);
  await play(page);
  // Fixed damage: a quick tap still does the full 40 (± 10%).
  await ready(page, 'recurve', 8.5, 8.5, 0);
  let before = await health(page);
  await page.evaluate(() => window.sfm.play.drawAndRelease(0.05));
  let s = await page.evaluate(() => window.sfm.play.simulate({}, 0.6));
  expect(before - s.enemies[0].health).toBeGreaterThanOrEqual(36);
  // No drawing: it shoots the moment fire is pressed, at full strength.
  await ready(page, 'longbow', 8.5, 8.5, 0);
  before = await health(page);
  const shots = (await state(page)).shots;
  s = await page.evaluate(() => window.sfm.play.fire(0.03));
  expect(s.shots).toBe(shots + 1);
  s = await page.evaluate(() => window.sfm.play.simulate({}, 0.6));
  expect(before - s.enemies[0].health).toBeGreaterThanOrEqual(36);
  expect(errors).toEqual([]);
});

test('crossbows: fire and reload; the repeater shoots eight first; bolts pierce, hit heads, stop at walls, and can be picked up', async ({ page }) => {
  const errors = collectErrors(page);
  await arena(page, 'Crossbows', () => {
    const sfm = window.sfm;
    sfm.createRoom(26, 4, 8, 10);
    sfm.setGameSettings({
      weapons: {
        crossbow: { archery: { crit: 0, recover: 100 } },
        // Only the standard crossbow's bolts can be picked up again here, so the pickup check counts one.
        heavyxbow: { archery: { crit: 0, recover: 0 } },
        repeater: { archery: { recover: 0 } },
        handxbow: { magazine: 30, reload: 0.2, shotsPerSecond: 5, archery: { crit: 0, headshot: 3, drop: 0, spread: 0 } },
      },
    });
  });
  await target(page, 12, 8);
  await target(page, 15, 8);
  await target(page, 29, 8);
  await play(page);

  // The standard crossbow: one bolt, then a slow reload that takes a bolt from the spare ones.
  let s = await ready(page, 'crossbow', 8.5, 8.5, 0);
  const spare = s.reserve.bolts;
  expect(s.ammo).toBe(1);
  s = await page.evaluate(() => window.sfm.play.fire(0.05));
  expect(s.ammo).toBe(0);
  expect(s.shotsFlying.map((f) => f.kind)).toEqual(['quarrel']);
  s = await page.evaluate(() => window.sfm.play.simulate({}, 1.1));
  expect(s.reloading).toBe(true);
  s = await page.evaluate(() => window.sfm.play.simulate({}, 2));
  expect(s.reloading).toBe(false);
  expect(s.ammo).toBe(1);
  expect(s.reserve.bolts).toBe(spare - 1);

  // The heavy crossbow's bolt goes through the first target into the second.
  const h = [await health(page, 0), await health(page, 1)];
  await ready(page, 'heavyxbow', 8.5, 8.5, 0);
  await page.evaluate(() => window.sfm.play.fire(0.05));
  s = await page.evaluate(() => window.sfm.play.simulate({}, 0.5));
  expect(s.enemies[0].health).toBeLessThan(h[0]);
  expect(s.enemies[1].health).toBeLessThan(h[1]);

  // The repeating crossbow: eight bolts, then it reloads.
  s = await ready(page, 'repeater', 8.5, 6.5, 270);
  expect(s.ammo).toBe(8);
  const before = s.shots;
  s = await page.evaluate(() => window.sfm.play.fire(2.6));
  expect(s.shots - before).toBe(8);
  expect(s.ammo).toBe(0);
  s = await page.evaluate(() => window.sfm.play.simulate({}, 0.5));
  expect(s.reloading).toBe(true);

  // A bolt into a wall falls there, and walking over it gives it back.
  s = await ready(page, 'crossbow', 10.5, 10.5, 90);
  await page.evaluate(() => window.sfm.play.fire(0.05));
  s = await page.evaluate(() => window.sfm.play.simulate({}, 0.5));
  const dropped = s.pickups.find((p) => p.type === 'ammo_bolts' && !p.taken);
  expect(dropped).toBeTruthy();
  const bolts = s.reserve.bolts;
  s = await page.evaluate(
    ([x, y]) => {
      window.sfm.play.teleport(x, y - 0.2);
      return window.sfm.play.simulate({}, 0.1);
    },
    [dropped!.x, dropped!.y] as const,
  );
  expect(s.reserve.bolts).toBe(bolts + 1);

  // A wall stops bolts: the target in the next room is not hurt.
  const behind = await health(page, 2);
  await ready(page, 'crossbow', 21.5, 8.5, 0);
  await page.evaluate(() => window.sfm.play.simulate({}, 3));
  await page.evaluate(() => window.sfm.play.fire(0.05));
  s = await page.evaluate(() => window.sfm.play.simulate({}, 1));
  expect(s.enemies[2].health).toBe(behind);
  expect(s.shotsFlying).toHaveLength(0);

  // A hit on the head does three times the damage.
  await ready(page, 'handxbow', 8.5, 8.5, 0);
  let body = 0;
  {
    const b = await health(page);
    await page.evaluate(() => window.sfm.play.fire(0.02));
    s = await page.evaluate(() => window.sfm.play.simulate({}, 0.4));
    body = b - s.enemies[0].health;
    expect(s.lastShotNote).toBe(null);
  }
  let head = 0;
  for (const pitch of [0.03, 0.04, 0.05, 0.02]) {
    const b = await health(page);
    await page.evaluate((pitch) => window.sfm.play.face(0, pitch), pitch);
    await page.evaluate(() => window.sfm.play.fire(0.02));
    s = await page.evaluate(() => window.sfm.play.simulate({}, 0.4));
    if (s.lastShotNote === 'head') {
      head = b - s.enemies[0].health;
      break;
    }
  }
  expect(head).toBeGreaterThan(body * 2.3);
  expect(errors).toEqual([]);
});

test('aiming down the sights is on at first (Hip-fire only turns it off): it zooms, slows walking, and a sniper looks through a scope', async ({ page }) => {
  const errors = collectErrors(page);
  await arena(page, 'Sights');
  expect(await page.evaluate(() => window.sfm.gameSettings().aim.mode)).toBe('hold');
  await page.evaluate(() => window.sfm.setGameSettings({ aim: { mode: 'off' } }));
  let s = await play(page);
  await page.evaluate(() => window.sfm.play.simulate({}, 0.5));
  s = await page.evaluate(() => window.sfm.play.simulate({ aim: true }, 0.4));
  expect(s.aim.zoom).toBe(1);
  await page.evaluate(() => window.sfm.play.stop());

  await page.evaluate(() => window.sfm.setGameSettings({ aim: { mode: 'hold' } }));
  s = await play(page);
  expect(s.weapon).toBe('pistol');
  await page.evaluate(() => window.sfm.play.simulate({}, 0.5)); // the pistol comes up first
  s = await page.evaluate(() => window.sfm.play.simulate({ aim: true }, 0.4));
  expect(s.aim.t).toBe(1);
  expect(s.aim.zoom).toBeCloseTo(1.3, 2);
  await expect(page.getByTestId('play-sight')).toHaveCount(0); // iron sights: no extra mark
  // Walking while aiming is slower.
  const walk = (aim: boolean) =>
    page.evaluate((aim) => {
      const p = window.sfm.play;
      p.teleport(6.5, 8.5);
      p.face(0);
      p.simulate({ aim }, 0.4);
      return p.simulate({ forward: 1, aim }, 0.5).x - 6.5;
    }, aim);
  const free = await walk(false);
  const aimed = await walk(true);
  expect(aimed).toBeLessThan(free * 0.75);
  // Letting go lowers the weapon again.
  s = await page.evaluate(() => window.sfm.play.simulate({}, 0.4));
  expect(s.aim.t).toBe(0);
  // The sniper rifle: four times closer, through a scope that hides the weapon.
  await ready(page, 'sniper', 8.5, 8.5, 0);
  s = await page.evaluate(() => window.sfm.play.simulate({ aim: true }, 0.4));
  expect(s.aim.zoom).toBeCloseTo(4, 2);
  expect(s.viewFrame).toBe('scope');
  await expect(page.getByTestId('play-scope')).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/n-sniper-scope.png` });
  // The rifle has a red dot.
  await ready(page, 'rifle', 8.5, 8.5, 0);
  await page.evaluate(() => window.sfm.play.simulate({ aim: true }, 0.4));
  await expect(page.getByTestId('play-sight')).toHaveClass(/reflex/);
  // Every ranged weapon aims, the minigun too (a simple zoom); melee weapons do not.
  await ready(page, 'minigun', 8.5, 8.5, 0);
  s = await page.evaluate(() => window.sfm.play.simulate({ aim: true }, 0.4));
  expect(s.aim.zoom).toBeCloseTo(1.2, 2);
  await ready(page, 'knife', 8.5, 8.5, 0);
  s = await page.evaluate(() => window.sfm.play.simulate({ aim: true }, 0.4));
  expect(s.aim.zoom).toBe(1);
  expect(errors).toEqual([]);
});

test('a controller works once connected: move, look, fire, flashlight; unplugging lets go', async ({ page }) => {
  const errors = collectErrors(page);
  // A pretend controller (no real one is plugged in during tests).
  await page.addInitScript(() => {
    const pad = {
      id: 'Test Controller (STANDARD GAMEPAD)',
      index: 0,
      connected: true,
      mapping: 'standard',
      timestamp: 0,
      axes: [0, 0, 0, 0],
      buttons: Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 })),
    };
    const w = window as unknown as { __pad: typeof pad; __padOn: boolean };
    w.__pad = pad;
    w.__padOn = false;
    // The "Controller detected" box (split-screen.spec.ts tests it) would pause the game here: off.
    localStorage.setItem('sfm.padPrompt', 'off');
    Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => (w.__padOn ? [pad, null, null, null] : [null, null, null, null]) });
  });
  await arena(page, 'Pad', () => window.sfm.setGameSettings({ flashlight: { enabled: true } }));
  await play(page, false);
  type W = { __pad: { axes: number[]; buttons: { pressed: boolean; value: number }[] }; __padOn: boolean };
  const pad = (fn: (w: W) => void) => page.evaluate(`(${fn.toString()})(window)`);
  await expect(page.getByTestId('play-hint')).not.toContainText('Controller');

  await pad((w) => (w.__padOn = true));
  await expect(page.getByTestId('play-hint')).toContainText('Controller');
  await expect(page.getByTestId('play-message')).toContainText('Controller connected');

  // Left stick forward: the player walks.
  const x0 = (await state(page)).x;
  await pad((w) => (w.__pad.axes[1] = -1));
  await page.waitForTimeout(500);
  await pad((w) => (w.__pad.axes[1] = 0));
  await page.waitForTimeout(100);
  const x1 = (await state(page)).x;
  expect(x1 - x0).toBeGreaterThan(0.8);
  // Right stick: the view turns.
  const yaw0 = (await state(page)).yaw;
  await pad((w) => (w.__pad.axes[2] = 1));
  await page.waitForTimeout(300);
  await pad((w) => (w.__pad.axes[2] = 0));
  expect(Math.abs((await state(page)).yaw - yaw0)).toBeGreaterThan(5);
  // Right trigger fires.
  const shots = (await state(page)).shots;
  await pad((w) => (w.__pad.buttons[7] = { pressed: true, value: 1 }));
  await page.waitForTimeout(250);
  await pad((w) => (w.__pad.buttons[7] = { pressed: false, value: 0 }));
  expect((await state(page)).shots).toBeGreaterThan(shots);
  // D-pad up: the flashlight.
  await pad((w) => (w.__pad.buttons[12] = { pressed: true, value: 1 }));
  await page.waitForTimeout(100);
  await pad((w) => (w.__pad.buttons[12] = { pressed: false, value: 0 }));
  await expect.poll(async () => (await state(page)).torch?.on).toBe(true);
  // Unplugged while walking: the player stops.
  await pad((w) => (w.__pad.axes[1] = -1));
  await page.waitForTimeout(150);
  await pad((w) => (w.__padOn = false));
  await expect(page.getByTestId('play-message')).toContainText('Controller disconnected');
  const a = (await state(page)).x;
  await page.waitForTimeout(300);
  expect((await state(page)).x).toBeCloseTo(a, 2);
  await expect(page.getByTestId('play-hint')).not.toContainText('Controller');
  expect(errors).toEqual([]);
});

test('the flashlight: F turns it on; its battery runs down, a battery and a recharge station fill it; a health station heals', async ({ page }) => {
  const errors = collectErrors(page);
  await arena(page, 'Torch', () => {
    const sfm = window.sfm;
    sfm.setGameSettings({ flashlight: { enabled: true, battery: true, capacity: 10, pickup: 50, recharge: 50 } });
    sfm.placeThing(12, 10, 'pickup_battery');
    sfm.placeThing(5, 5, 'charger', { angle: 270 });
    sfm.placeThing(9, 5, 'medic_station', { angle: 270 });
  });
  let s = await play(page);
  expect(s.torch).toEqual({ on: false, battery: 1, charging: false });
  expect(s.stations.map((x) => x.kind).sort()).toEqual(['charger', 'medic']);
  await page.keyboard.press('KeyF');
  s = await state(page);
  expect(s.torch!.on).toBe(true);
  await page.screenshot({ path: `${SHOTS}/n-flashlight.png` });
  // Ten seconds of battery: after eight, a fifth is left.
  s = await page.evaluate(() => window.sfm.play.simulate({}, 8));
  expect(s.torch!.battery).toBeCloseTo(0.2, 1);
  // A battery adds half.
  s = await page.evaluate(() => {
    window.sfm.play.teleport(12.5, 10.5);
    return window.sfm.play.simulate({}, 0.1);
  });
  expect(s.torch!.battery).toBeCloseTo(0.7, 1);
  expect(s.pickups.find((p) => p.type === 'pickup_battery')!.taken).toBe(true);
  // The recharge station fills it while the player stays close.
  s = await page.evaluate(() => {
    window.sfm.play.teleport(5.5, 5.7);
    window.sfm.play.face(270);
    return window.sfm.play.use(0.05);
  });
  expect(s.torch!.charging).toBe(true);
  s = await page.evaluate(() => window.sfm.play.simulate({}, 1));
  expect(s.torch!.charging).toBe(false); // full: it stops by itself
  expect(s.torch!.battery).toBeGreaterThan(0.97);
  // The health station heals from the 100 it holds.
  s = await page.evaluate(() => {
    window.sfm.play.setCondition(40);
    window.sfm.play.teleport(9.5, 5.7);
    window.sfm.play.face(270);
    return window.sfm.play.use(0.05);
  });
  expect(s.health).toBe(100);
  expect(s.stations.find((x) => x.kind === 'medic')!.charge).toBe(40);
  // A flat battery turns the light off.
  s = await page.evaluate(() => window.sfm.play.simulate({}, 11));
  expect(s.torch).toMatchObject({ on: false, battery: 0 });
  expect(errors).toEqual([]);
});

test('the new enemies: the Stalker fires energy bolts, the others close in and hurt', async ({ page }) => {
  const errors = collectErrors(page);
  await arena(page, 'Beasts', () => {
    const sfm = window.sfm;
    sfm.placeThing(20, 6, 'enemy_alien');
    sfm.placeThing(20, 11, 'enemy_gunner');
    sfm.placeThing(16, 8, 'enemy_hound');
  });
  let s = await play(page);
  expect(s.enemies.map((e) => e.type)).toEqual(['alien', 'gunner', 'hound']);
  expect(s.enemies.every((e) => !e.frame.includes('undefined'))).toBe(true);
  await page.evaluate(() => {
    window.sfm.play.teleport(7.5, 8.5);
    window.sfm.play.face(0);
    window.sfm.play.wakeAll();
  });
  let bolts = 0;
  for (let i = 0; i < 40 && !bolts; i++) {
    s = await page.evaluate(() => window.sfm.play.simulate({}, 0.15));
    bolts = s.fireballs;
  }
  expect(bolts).toBeGreaterThan(0);
  await page.screenshot({ path: `${SHOTS}/n-new-enemies.png` });
  for (let i = 0; i < 20 && s.health === 100; i++) s = await page.evaluate(() => window.sfm.play.simulate({}, 0.25));
  expect(s.health).toBeLessThan(100);
  expect(errors).toEqual([]);
});

test('a Bloater bursts when it dies and hurts what is near it', async ({ page }) => {
  const errors = collectErrors(page);
  await arena(page, 'Burst');
  await page.evaluate(() => {
    // The bloater's burst is as strong as its attack damage, so that is left as it is.
    const id = window.sfm.placeThing(12, 8, 'enemy_bloater')!;
    window.sfm.setThingProps(id, { health: 50, speed: 0, aggression: 0 });
  });
  await target(page, 13, 8, 'enemy_zombie', 500);
  let s = await play(page);
  await ready(page, 'sniper', 6.5, 8.5, 0);
  await page.evaluate(() => window.sfm.play.fire(0.05));
  s = await page.evaluate(() => window.sfm.play.simulate({}, 0.3));
  expect(s.enemies[0].mode).toBe('dead');
  expect(s.enemies[1].health).toBeLessThan(500);
  expect(s.health).toBe(100);
  expect(errors).toEqual([]);
});

test('the library: weapons in groups, theme pack filters, search by kind, and recently used', async ({ page }) => {
  const errors = collectErrors(page);
  await arena(page, 'Library');
  await openTab(page, 'weapons');
  const grid = page.getByTestId('thing-grid-weapons');
  await expect(grid.locator('.thing-card')).toHaveCount(28);
  await expect(grid.locator('.thing-group')).toHaveText(['Guns and close combat', 'Bows (hold to draw, let go to shoot)', 'Crossbows']);

  await openTab(page, 'walls');
  const walls = page.getByTestId('tex-grid-wall').locator('.tex-card');
  const all = await walls.count();
  await page.getByTestId('tex-pack-military').click();
  const military = await walls.count();
  expect(military).toBeGreaterThan(3);
  expect(military).toBeLessThan(all);
  await page.screenshot({ path: `${SHOTS}/n-library-military.png` });
  await page.getByTestId('tex-pack-all').click();
  await expect(walls).toHaveCount(all);
  // Searching finds textures by their kind of place, not only their names.
  await page.getByTestId('tex-search').fill('scifi');
  expect(await walls.count()).toBeGreaterThan(3);
  await page.getByTestId('tex-search').fill('');
  // Painting with one puts it in "Recently used".
  const first = (await walls.first().getAttribute('data-testid'))!.replace(/^tex-/, '');
  await walls.first().click();
  await expect(page.getByTestId(`recent-${first}`)).toBeVisible();
  expect(errors).toEqual([]);
});

test('game settings: arrow and bolt settings, aiming and the flashlight are kept with the project', async ({ page }) => {
  const errors = collectErrors(page);
  await arena(page, 'Settings');
  await page.getByTestId('open-game-settings').click();
  await page.getByTestId('game-settings-tabs').getByText('Weapons', { exact: true }).click();
  await page.getByTestId('gs-weapon-longbow-more').click();
  await expect(page.getByTestId('gs-archery-longbow')).toBeVisible();
  await page.getByTestId('gs-archery-longbow-draw').fill('2');
  await page.getByTestId('gs-archery-longbow-draw').press('Enter');
  await page.getByTestId('gs-weapon-crossbow-more').click();
  await expect(page.getByTestId('gs-archery-crossbow-draw')).toHaveCount(0); // crossbows do not draw
  await page.getByTestId('gs-archery-crossbow-pierce').fill('3');
  await page.getByTestId('gs-archery-crossbow-pierce').press('Enter');
  await page.screenshot({ path: `${SHOTS}/n-settings-archery.png` });
  await page.getByTestId('game-settings-tabs').getByText('Aiming', { exact: true }).click();
  await page.getByTestId('gs-aim-mode').getByText('Press to aim').click(); // not the default, so the save proves the buttons work
  await page.getByTestId('gs-aim-sniper-zoom').fill('6');
  await page.getByTestId('gs-aim-sniper-zoom').press('Enter');
  await page.screenshot({ path: `${SHOTS}/n-settings-aiming.png` });
  await page.getByTestId('game-settings-tabs').getByText('Flashlight', { exact: true }).click();
  await expect(page.getByTestId('gs-fl-enabled')).toBeChecked(); // on unless the creator turns it off
  await page.getByTestId('gs-fl-enabled').uncheck({ force: true });
  await page.getByTestId('game-settings-done').click();

  const check = () =>
    page.evaluate(() => {
      const g = window.sfm.gameSettings();
      return {
        draw: g.weapons.longbow.archery!.draw,
        pierce: g.weapons.crossbow.archery!.pierce,
        mode: g.aim.mode,
        zoom: g.weapons.sniper.aim!.zoom,
        light: g.flashlight.enabled,
      };
    });
  expect(await check()).toEqual({ draw: 2, pierce: 3, mode: 'toggle', zoom: 6, light: false });
  expect(await page.evaluate(() => window.sfm.save())).toBe(true);
  await page.reload();
  await expect(page.getByTestId('editor')).toBeVisible();
  expect(await check()).toEqual({ draw: 2, pierce: 3, mode: 'toggle', zoom: 6, light: false });
  expect(errors).toEqual([]);
});

test('a glowing lamp lights a dark room; an ordinary prop does not', async ({ page }) => {
  const errors = collectErrors(page);
  const lookAt = async (art: string) => {
    await arena(page, `Lamp ${art}`);
    await page.evaluate((art) => {
      const sfm = window.sfm;
      sfm.selectRoom(10, 8);
      sfm.setLight(5); // nearly dark
      sfm.placeThing(10, 8, 'decoration', { props: { art } });
    }, art);
    await play(page);
    await page.evaluate(() => {
      window.sfm.play.teleport(7.5, 8.5);
      window.sfm.play.face(0);
    });
    await page.evaluate(() => window.sfm.play.simulate({}, 0.1));
    const b = (await page.evaluate(() => window.sfm.play.sample())).brightness;
    await page.screenshot({ path: `${SHOTS}/n-lamp-${art}.png` });
    await page.evaluate(() => window.sfm.play.stop());
    return b;
  };
  const crate = await lookAt('deco_crate');
  const brazier = await lookAt('deco_brazier');
  expect(brazier).toBeGreaterThan(crate * 1.3);
  expect(errors).toEqual([]);
});

test('a project with the new things saves, opens again and plays; an exported game has them too', async ({ browser }) => {
  test.setTimeout(120_000);
  const ctx = await browser.newContext({ acceptDownloads: true });
  const page = await ctx.newPage();
  const errors = collectErrors(page);
  await page.goto(pathToFileURL(resolve('release/Simple FPS Maker.html')).href);
  await expect(page.getByTestId('home')).toBeVisible();
  await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('Quiver', 'empty');
    sfm.createRoom(4, 4, 20, 10, { roomHeight: 32 });
    sfm.placePlayerStart(6, 8, 0);
    sfm.placeThing(8, 8, 'weapon_repeater');
    sfm.placeThing(8, 10, 'ammo_bolts');
    sfm.placeThing(9, 6, 'pickup_medkit');
    sfm.placeThing(5, 5, 'charger', { angle: 270 });
    sfm.placeThing(15, 8, 'enemy_hound');
    sfm.placeThing(12, 11, 'decoration', { props: { art: 'deco_work_light' } });
    sfm.placeThing(20, 8, 'exit');
    sfm.setGameSettings({ aim: { mode: 'toggle' }, flashlight: { battery: true }, weapons: { repeater: { magazine: 6 } } });
  });
  await expect(page.getByTestId('editor')).toBeVisible();
  expect(await page.evaluate(() => window.sfm.save())).toBe(true);
  await page.reload();
  await expect(page.getByTestId('editor')).toBeVisible();
  const kept = await page.evaluate(() => ({
    things: window.sfm
      .things()
      .map((t) => t.type)
      .sort(),
    aim: window.sfm.gameSettings().aim.mode,
    mag: window.sfm.gameSettings().weapons.repeater.magazine,
  }));
  expect(kept).toEqual({
    things: ['ammo_bolts', 'charger', 'decoration', 'enemy_hound', 'exit', 'pickup_medkit', 'player_start', 'weapon_repeater'],
    aim: 'toggle',
    mag: 6,
  });

  // Export the web page and play it on its own.
  await page.getByTestId('export-button').click();
  await page.getByTestId('export-platform-html').click();
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByTestId('export-go').click()]);
  mkdirSync(resolve('test-results/exports'), { recursive: true });
  const file = resolve('test-results/exports', 'Quiver.html');
  await download.saveAs(file);
  const game = await ctx.newPage();
  const gameErrors = collectErrors(game);
  await game.goto(pathToFileURL(file).href);
  await game.getByTestId('title-new').click();
  await expect.poll(() => game.evaluate(() => window.sfm.play.state()?.frames ?? 0)).toBeGreaterThan(2);
  let s = await game.evaluate(() => {
    const p = window.sfm.play;
    p.holdTime(true);
    p.teleport(8.5, 8.5);
    return p.simulate({}, 0.1);
  });
  expect(s.enemies.map((e) => e.type)).toEqual(['hound']);
  expect(s.stations.map((x) => x.kind)).toEqual(['charger']);
  expect(s.torch).toMatchObject({ on: false, battery: 1 });
  s = await game.evaluate(() => {
    window.sfm.play.slot(10);
    return window.sfm.play.simulate({}, 0.8);
  });
  expect(s.weapon).toBe('repeater');
  expect(s.ammo).toBe(6);
  s = await game.evaluate(() => {
    window.sfm.play.face(90);
    return window.sfm.play.fire(0.05);
  });
  expect(s.shotsFlying.map((f) => f.kind)).toEqual(['quarrel']);
  await game.keyboard.press('KeyF');
  expect((await game.evaluate(() => window.sfm.play.state()!)).torch!.on).toBe(true);
  expect(gameErrors).toEqual([]);
  expect(errors).toEqual([]);
  await ctx.close();
});
