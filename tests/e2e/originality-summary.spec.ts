/**
 * ORIG: Generate campaign shows the originality check's summary for the planned campaign, in plain words, and never
 * says the story is legally cleared. Planning the same campaign twice in one project: the second is compared with
 * the first once it was built (the memory is kept in the project).
 *
 * Waiting on CAMP: the window must embed OriginalitySummary (src/editor/components/OriginalityParts.tsx). Until then
 * this test is marked fixme; take the mark off when it is wired.
 */
import { expect, test } from '@playwright/test';
import { collectErrors, openTab } from './helpers';

test.use({ actionTimeout: 30_000 });

test.fixme('a planned campaign shows its originality summary, in plain words', async ({ page }) => {
  test.setTimeout(240_000);
  const errors = collectErrors(page);
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await page.evaluate(async () => window.sfm.newProject('ORIG summary', 'empty'));
  await openTab(page, 'maps');
  await page.getByTestId('generate-campaign').click();
  await expect(page.getByTestId('campaign-gen-dialog')).toBeVisible();
  const len = page.getByTestId('cg-length').locator('input');
  await len.fill('3');
  await len.press('Enter');
  await page.getByTestId('cg-seed').fill('ORIGSUM1');
  await page.getByTestId('cg-plan').click();
  await expect(page.getByTestId('cg-outline')).toBeVisible({ timeout: 60_000 });

  const summary = page.getByTestId('originality-summary');
  await expect(summary).toBeVisible();
  await expect(page.getByTestId('originality-summary-text')).toHaveText(/^Originality check: /);
  await expect(summary).toContainText('not a legal clearance');
  await expect(summary).not.toContainText(/copyright cleared|cleared for/i);
  // Clear: no "Make a different one" needed. Flagged: the button is there and makes another version.
  const redo = page.getByTestId('originality-redo');
  if (await redo.isVisible()) {
    await redo.click();
    await expect(summary).toBeVisible();
  }
  expect(errors).toEqual([]);
});
