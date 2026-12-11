/**
 * PROG: "can this map be finished" in the editor: the Problems list names a key behind its own door; Check map says
 * so and changes nothing; Check and fix map moves the key in one undo step (Ctrl+Z puts it back); the same through
 * sfm.checkMap, sfm.fixMap and sfm.checkCampaign.
 */
import { expect, test, type Page } from '@playwright/test';
import { collectErrors } from './helpers';

/** Room A (inside x 3..8) with the start, room B (inside x 10..15) with the exit and the red key, a red door between. */
async function keyBehindItsDoor(page: Page): Promise<void> {
  await page.goto('/');
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
  await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('Check map', 'empty');
    sfm.createRoom(2, 2, 8, 8);
    sfm.createRoom(9, 2, 8, 8);
    sfm.placeDoor(9, 5, { key: 'red' });
    sfm.placePlayerStart(4, 4, 0);
    sfm.placeThing(12, 7, 'key_red');
    sfm.placeThing(14, 5, 'exit');
  });
  await expect(page.getByTestId('editor')).toBeVisible();
  const tab = page.getByTestId('bottom-tab-problems');
  if ((await tab.getAttribute('aria-selected')) !== 'true') await tab.click();
}

const playIds = (page: Page) =>
  page.evaluate(() =>
    window.sfm
      .problems()
      .filter((p) => p.id.startsWith('play-'))
      .map((p) => p.id.split(':')[0]),
  );
const keyAt = (page: Page) =>
  page.evaluate(() =>
    window.sfm
      .getProject()!
      .levels[0].floors[0].things.filter((t) => t.type === 'key_red')
      .map((t) => [Math.floor(t.x), Math.floor(t.y)]),
  );

test('Problems names a key behind its own door; Check map changes nothing; Check and fix map moves the key (one undo step)', async ({ page }) => {
  const errors = collectErrors(page);
  await keyBehindItsDoor(page);
  expect(await playIds(page)).toEqual(['play-key-behind-own-door']);
  await expect(page.getByTestId('problem-play-key-behind-own-door')).toContainText('red key');
  await expect(page.getByTestId('play-checks')).toBeVisible();

  await page.getByTestId('check-map').click();
  await expect(page.getByTestId('toasts')).toContainText("can't be finished");
  expect(await keyAt(page)).toEqual([[12, 7]]);

  await page.getByTestId('check-fix-map').click();
  await expect(page.getByTestId('toasts')).toContainText('the map can be finished now');
  const moved = await keyAt(page);
  expect(moved).toHaveLength(1);
  expect(moved[0][0]).toBeLessThan(9);
  expect(await playIds(page)).toEqual([]);
  expect(await page.evaluate(() => window.sfm.checkMap()!.ok)).toBe(true);

  await page.evaluate(() => window.sfm.undo());
  expect(await keyAt(page)).toEqual([[12, 7]]);
  expect(await playIds(page)).toEqual(['play-key-behind-own-door']);
  expect(errors).toEqual([]);
});

test('sfm.checkMap, sfm.fixMap and sfm.checkCampaign', async ({ page }) => {
  const errors = collectErrors(page);
  await keyBehindItsDoor(page);
  const before = await page.evaluate(() => window.sfm.checkMap());
  expect(before!.ok).toBe(false);
  expect(before!.modes[0].failures.map((f) => f.code)).toEqual(['key-behind-own-door']);
  expect(before!.modes[0].failures[0].at).toEqual({ floor: 0, x: 12, y: 7 });
  const camp = await page.evaluate(() => window.sfm.checkCampaign());
  expect(camp!.ok).toBe(false);
  expect(camp!.problems.join(' ')).toContain('red key');
  const fixed = await page.evaluate(() => window.sfm.fixMap());
  expect(fixed!.ok).toBe(true);
  expect(fixed!.fixed.join(' ')).toContain('red key');
  expect(fixed!.left).toEqual([]);
  // Nothing left to fix: the map is not changed again.
  // PROG-7: sfm.getProject() is a fresh copy each call, so the map is compared by content, and no undo step is added.
  const again = await page.evaluate(() => {
    const was = JSON.stringify(window.sfm.getProject()!.levels[0]);
    const undo = window.sfm.history().undo;
    const r = window.sfm.fixMap();
    const now = window.sfm.history().undo;
    return { r, same: JSON.stringify(window.sfm.getProject()!.levels[0]) === was, steps: [now.length - undo.length, now.at(-1) === undo.at(-1)] };
  });
  expect(again.r!.fixed).toEqual([]);
  expect(again.same).toBe(true);
  expect(again.steps).toEqual([0, true]);
  expect(await page.evaluate(() => window.sfm.checkCampaign()!.ok)).toBe(true);
  expect(errors).toEqual([]);
});
