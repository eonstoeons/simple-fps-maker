/**
 * Aiming and looking from several inputs at once, and the Max ammo box with a backpack, a bow and a crossbow.
 * (These began as the gauntlet review's reproductions of two bugs, now fixed: simulate({ pitch }) kept the view
 * tilting afterwards, and letting go of a controller trigger lowered the weapon while Q was still held.)
 */
import { expect, test, type Page } from '@playwright/test';

const state = (page: Page) => page.evaluate(() => window.sfm.play.state()!);

async function arena(page: Page, name: string, things: [number, number, string][] = []): Promise<void> {
  await page.goto('/');
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
  await page.evaluate(
    async ([name, things]) => {
      const sfm = window.sfm;
      await sfm.newProject(name, 'empty');
      sfm.createRoom(4, 4, 20, 10, { roomHeight: 32 });
      sfm.placePlayerStart(6, 8, 0);
      for (const [x, y, t] of things) sfm.placeThing(x, y, t as 'ammo_all');
    },
    [name, things] as const,
  );
  await expect(page.getByTestId('editor')).toBeVisible();
}

test('simulate({ pitch }) lets go of the look keys afterwards, like it does for turn', async ({ page }) => {
  await arena(page, 'Pitch');
  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  await expect(page.getByTestId('play-view')).toBeVisible();
  await page.evaluate(() => window.sfm.play.holdTime(true));
  const a = await page.evaluate(() => window.sfm.play.simulate({ pitch: 1 }, 0.2));
  expect(a.pitch).toBeGreaterThan(0.2);
  // Nothing held now: the view should stay where it is.
  const b = await page.evaluate(() => window.sfm.play.simulate({}, 0.5));
  expect(b.pitch, 'the view keeps tilting up after simulate({ pitch: 1 }) ended').toBeCloseTo(a.pitch, 2);
});

test('holding Q keeps aiming when a controller trigger is pulled and let go meanwhile', async ({ page }) => {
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
    const w = window as unknown as { __pad: typeof pad };
    w.__pad = pad;
    // The "Controller detected" box (split-screen.spec.ts tests it) would pause the game here: off.
    localStorage.setItem('sfm.padPrompt', 'off');
    Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => [pad, null, null, null] });
    localStorage.setItem('sfm.play.touch', 'off');
  });
  await arena(page, 'Pad and Q');
  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  await expect(page.getByTestId('play-view')).toBeVisible();
  await expect.poll(async () => (await state(page)).frames ?? 0).toBeGreaterThan(5);
  await page.waitForTimeout(800); // the pistol comes up
  await page.keyboard.down('q');
  await expect.poll(async () => (await state(page)).aim.t).toBe(1);
  // Pull and let go of the left trigger while Q stays held.
  await page.evaluate(() => ((window as unknown as { __pad: { buttons: unknown[] } }).__pad.buttons[6] = { pressed: true, touched: true, value: 1 }));
  await page.waitForTimeout(200);
  await page.evaluate(() => ((window as unknown as { __pad: { buttons: unknown[] } }).__pad.buttons[6] = { pressed: false, touched: false, value: 0 }));
  await page.waitForTimeout(400);
  expect((await state(page)).aim.t, 'Q is still held, but the weapon was lowered').toBe(1);
  await page.keyboard.up('q');
});

test('the max ammo box: a backpack raises the most, a bow and a crossbow are reloaded', async ({ page }) => {
  await arena(page, 'Box', [
    [9, 8, 'power_backpack'],
    [13, 8, 'ammo_all'],
  ]);
  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  await expect(page.getByTestId('play-view')).toBeVisible();
  await page.evaluate(() => window.sfm.play.holdTime(true));
  let s = await page.evaluate(() => {
    const p = window.sfm.play;
    p.teleport(9.5, 8.5);
    return p.simulate({}, 0.1);
  });
  expect(s.maxAmmo.bullets).toBeGreaterThan(300);
  // A shortbow and a crossbow, both empty, with no spare arrows or bolts.
  s = await page.evaluate(() => {
    const p = window.sfm.play;
    p.teleport(6.5, 8.5);
    p.give('crossbow' as 'pistol');
    p.give('shortbow' as 'pistol');
    p.setReserve('arrows', 0);
    p.setReserve('bolts', 0);
    p.simulate({ weapon: 'crossbow' as 'pistol' }, 0.8);
    for (let i = 0; i < 12; i++) p.simulate({ fire: true }, 0.6);
    p.simulate({ weapon: 'shortbow' as 'pistol' }, 0.8);
    p.simulate({ fire: true }, 1.2);
    return p.simulate({}, 0.6);
  });
  expect(s.weapon).toBe('shortbow');
  expect(s.ammo).toBe(0);
  s = await page.evaluate(() => {
    const p = window.sfm.play;
    p.teleport(13.5, 8.5);
    return p.simulate({}, 0.1);
  });
  expect(s.pickups.find((p) => p.type === 'ammo_all')!.taken).toBe(true);
  expect(s.reserve).toEqual(s.maxAmmo);
  expect(s.ammo, 'the bow in hand has an arrow nocked').toBe(1);
  s = await page.evaluate(() => window.sfm.play.simulate({ weapon: 'crossbow' as 'pistol' }, 0.8));
  expect(s.weapon).toBe('crossbow');
  expect(s.ammo).toBe(await page.evaluate(() => window.sfm.gameSettings().weapons.crossbow.magazine));
});
