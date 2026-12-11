/**
 * RECOV-LOOP (owner P0, 2026-12-11): "Recover Last Session shows the same window again; the work cannot be restored."
 * The owner's acceptance: a real session left unsaved is recovered, edited, saved again, and recovered again after
 * another restart. Recovering now saves the work (before, it stayed unsaved, so the same offer came back at every
 * start), an older second copy says which it is, and the home screen's Recover window lists unsaved work left behind.
 */
import { expect, test, type Page } from '@playwright/test';
import { collectErrors } from './helpers';

const kind = (page: Page, x: number) => page.evaluate((x) => window.sfm.getCell(x, 4)?.kind, x);
/** Unsaved work left behind: past the autosave delay, then the page is closed (reloaded). */
async function leaveUnsaved(page: Page, x: number) {
  await page.evaluate((x) => window.sfm.createRoom(x, 2, 6, 6), x);
  await page.waitForTimeout(4500);
  await page.reload();
  await expect(page.getByTestId('editor')).toBeVisible({ timeout: 30_000 });
}
/** Started again with nothing to offer: the editor opens with no recovery window (the offer comes within a second). */
async function noOffer(page: Page) {
  await page.reload();
  await expect(page.getByTestId('editor')).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(2000);
  await expect(page.getByTestId('recover-dialog')).toHaveCount(0);
}

test('recovered, started again: nothing offered and the work is there; edited, saved, started again; interrupted again: recovered again', async ({ page }) => {
  test.setTimeout(180_000);
  const errors = collectErrors(page);
  await page.goto('/');
  await page.evaluate(async () => {
    await window.sfm.newProject('Loop', 'empty');
    window.sfm.createRoom(2, 2, 6, 6);
    await window.sfm.save();
  });
  await leaveUnsaved(page, 14);
  await expect(page.getByTestId('recover-dialog')).toBeVisible({ timeout: 10_000 });
  await expect(page.getByTestId('recover-dialog')).toContainText('Recovering opens them and saves them');
  await page.getByTestId('recover-accept').click();
  await expect(page.getByTestId('recover-dialog')).toHaveCount(0);
  expect(await kind(page, 14)).toBe('wall');
  await expect.poll(() => page.evaluate(() => window.sfm.isDirty())).toBe(false);
  // Started again: the same window does not come back, and the recovered room is there.
  await noOffer(page);
  expect([await kind(page, 2), await kind(page, 14)]).toEqual(['wall', 'wall']);
  // Edited and saved, started again.
  await page.evaluate(() => window.sfm.createRoom(26, 2, 6, 6));
  expect(await page.evaluate(() => window.sfm.save())).toBe(true);
  await noOffer(page);
  expect(await kind(page, 26)).toBe('wall');
  // Interrupted again: offered, recovered, kept.
  await leaveUnsaved(page, 38);
  await expect(page.getByTestId('recover-dialog')).toBeVisible({ timeout: 10_000 });
  await page.getByTestId('recover-accept').click();
  await expect.poll(() => page.evaluate(() => window.sfm.isDirty())).toBe(false);
  await noOffer(page);
  expect([await kind(page, 2), await kind(page, 14), await kind(page, 26), await kind(page, 38)]).toEqual(['wall', 'wall', 'wall', 'wall']);
  expect(errors).toEqual([]);
});

test('the home screen\'s Recover window lists unsaved work left behind and opens it to recover; with none, it says so', async ({ page }) => {
  test.setTimeout(180_000);
  const errors = collectErrors(page);
  await page.goto('/');
  await page.getByTestId('recover-project').click();
  await expect(page.getByTestId('vh-unsaved-none')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.evaluate(async () => {
    await window.sfm.newProject('Left behind', 'empty');
    window.sfm.createRoom(2, 2, 6, 6);
    await window.sfm.save();
  });
  await leaveUnsaved(page, 14);
  // Decided later; then back to the project list.
  await expect(page.getByTestId('recover-dialog')).toBeVisible({ timeout: 10_000 });
  await page.getByTestId('recover-ignore').click();
  await page.keyboard.press('Control+o');
  await expect(page.getByTestId('home')).toBeVisible();
  await page.getByTestId('recover-project').click();
  await expect(page.getByTestId('vh-unsaved')).toHaveCount(1);
  await expect(page.getByTestId('vh-unsaved')).toContainText('Left behind');
  await page.getByTestId('vh-unsaved-open').click();
  await expect(page.getByTestId('recover-dialog')).toBeVisible({ timeout: 15_000 });
  await page.getByTestId('recover-accept').click();
  expect(await kind(page, 14)).toBe('wall');
  await expect.poll(() => page.evaluate(() => window.sfm.isDirty())).toBe(false);
  await noOffer(page);
  expect(await kind(page, 14)).toBe('wall');
  expect(errors).toEqual([]);
});
