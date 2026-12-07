/**
 * The Max ammo box: one pickup that fills every kind of ammunition to the most the
 * player can carry and reloads every weapon they carry. It stays on the floor when
 * everything is already full.
 */
import { expect, test, type Page } from '@playwright/test';
import { collectErrors, openTab } from './helpers';

const SHOTS = process.env.SFM_SHOTS ?? 'test-results/play-shots';
const state = (page: Page) => page.evaluate(() => window.sfm.play.state()!);
/** Whether each max ammo box (west to east) has been taken. */
const boxes = (s: { pickups: { type: string; x: number; taken: boolean }[] }) =>
  s.pickups
    .filter((p) => p.type === 'ammo_all')
    .sort((a, b) => a.x - b.x)
    .map((p) => p.taken);
const go = (page: Page, x: number, y: number) =>
  page.evaluate(
    ([x, y]) => {
      window.sfm.play.teleport(x, y);
      return window.sfm.play.simulate({}, 0.05);
    },
    [x, y] as const,
  );

test('the max ammo box fills every ammo type and reloads, and stays when all is full', async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('Max ammo', 'empty');
    sfm.createRoom(4, 4, 20, 10);
    sfm.placePlayerStart(6, 8, 0);
    sfm.placeThing(10, 8, 'weapon_shotgun');
    sfm.placeThing(13, 8, 'ammo_all');
    sfm.placeThing(16, 8, 'ammo_all');
  });
  await expect(page.getByTestId('editor')).toBeVisible();

  // The editor offers it in the Objects tab, with its own picture.
  await openTab(page, 'objects');
  await expect(page.getByTestId('thing-ammo_all')).toBeVisible();
  await expect(page.getByTestId('thing-ammo_all')).toContainText('Max ammo box');

  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  await expect(page.getByTestId('play-view')).toBeVisible();
  await page.evaluate(() => window.sfm.play.holdTime(true));
  let s = await go(page, 10.5, 8.5);
  expect(s.owned).toContain('shotgun');
  // Spend some: two shotgun shots, then empty the pistol's spare bullets.
  s = await page.evaluate(() => {
    window.sfm.play.setReserve('bullets', 0);
    return window.sfm.play.simulate({ weapon: 'shotgun' }, 1);
  });
  s = await page.evaluate(() => window.sfm.play.fire(2));
  expect(s.ammo!).toBeLessThan(8);

  s = await go(page, 13.5, 8.5);
  const max = s.maxAmmo;
  expect(s.reserve).toEqual(max);
  expect(s.ammo, 'the shotgun in hand is reloaded').toBe(8);
  await expect(page.getByTestId('play-message')).toContainText('Max ammo');
  expect(boxes(s)).toEqual([true, false]);
  await page.screenshot({ path: `${SHOTS}/max-ammo-taken.png` });

  // Everything is full now: the second box stays on the floor for later.
  s = await go(page, 16.5, 8.5);
  expect(boxes(s)).toEqual([true, false]);
  s = await state(page);
  expect(s.reserve).toEqual(max);
  expect(errors).toEqual([]);
});
