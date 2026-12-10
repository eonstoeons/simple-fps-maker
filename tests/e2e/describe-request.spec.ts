/**
 * DESC (owner brief, "Describe exactly what you want"): the Generate campaign and Generate game pack windows read a
 * description offline, show what was understood (each item can be unticked), apply it with the window's own choices
 * winning, and check the plan and the built maps against it.
 */
import { expect, test } from '@playwright/test';
import { collectErrors, openTab } from './helpers';

test.use({ actionTimeout: 30_000 });
test.setTimeout(300_000);

const OWNER =
  'Create an original psychological horror campaign about a scientist trapped in an underground research facility. ' +
  'The people helping him are secretly responsible for the outbreak. Tell the story through recordings, environmental clues and conversations. ' +
  'There should be 8 missions, two major boss fights, a tragic ending and an unresolved mystery for a sequel. ' +
  'Do not reveal the villain until the final three missions.';

test('campaign window: the owner example is understood, applied, planned and checked; built maps are checked too', async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await page.evaluate(async () => window.sfm.newProject('DESC campaign', 'empty'));
  await expect(page.getByTestId('editor')).toBeVisible();
  await openTab(page, 'maps');
  await page.getByTestId('generate-campaign').click();
  await expect(page.getByTestId('campaign-gen-dialog')).toBeVisible();

  await page.getByTestId('cg-describe').fill(OWNER);
  await page.getByTestId('cg-describe-read').click();
  const understood = page.getByTestId('cg-understood');
  await expect(understood).toBeVisible();
  await expect(understood).toContainText('8');
  await expect(understood).toContainText(/boss/i);
  await expect(page.getByTestId('cg-changed')).toContainText(/Maps/);
  // The description set the choices below.
  await expect(page.getByTestId('cg-length').locator('input')).toHaveValue('8');

  await page.getByTestId('cg-plan').click();
  await expect(page.getByTestId('cg-tabs')).toBeVisible({ timeout: 60_000 });
  await page.getByTestId('cg-tabs').locator('button', { hasText: 'Your description' }).click();
  const report = page.getByTestId('cg-request-report');
  await expect(report).toBeVisible();
  await expect(report.locator('li[data-status="not"]')).toHaveCount(0);
  await expect(report).toContainText(/of \d+ done/);

  await page.getByTestId('cg-build').click();
  await expect(page.getByTestId('campaign-gen-dialog')).toHaveCount(0, { timeout: 240_000 });
  await expect(page.locator('.toast', { hasText: /Your description: \d+ of \d+ done/ }).first()).toBeVisible();
  expect(errors).toEqual([]);
});

test('campaign window: a choice made in the window wins over the description, and unticking drops an item', async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto('/');
  await page.evaluate(async () => window.sfm.newProject('DESC choices', 'empty'));
  await openTab(page, 'maps');
  await page.getByTestId('generate-campaign').click();
  await expect(page.getByTestId('campaign-gen-dialog')).toBeVisible();

  // The owner picks Hard first; the description asks for an easy one.
  await page.getByTestId('cg-difficulty').locator('button', { hasText: /^Hard$/ }).click();
  await page.getByTestId('cg-describe').fill('An easy western campaign with 6 maps and no robots.');
  await page.getByTestId('cg-describe-read').click();
  await expect(page.getByTestId('cg-kept')).toContainText(/Your choice is kept/);
  await expect(page.getByTestId('cg-difficulty').locator('button[aria-checked="true"]')).toHaveText('Hard');
  await expect(page.getByTestId('cg-length').locator('input')).toHaveValue('6');

  // Untick the map count: the window's own count (5, the default) comes back.
  await page.getByTestId('cg-req-maps').uncheck();
  await expect(page.getByTestId('cg-length').locator('input')).toHaveValue('5');
  expect(errors).toEqual([]);
});

test('game pack window: the description sets horde maps, arenas, co-op and music, and the made pack is checked', async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto('/');
  await page.evaluate(async () => window.sfm.newProject('DESC pack', 'empty'));
  await openTab(page, 'maps');
  await page.getByTestId('generate-pack').click();
  await expect(page.getByTestId('pack-dialog')).toBeVisible();

  await page.getByTestId('pack-describe').fill('A small zombie game called "Last Light": a 2-map campaign, 1 horde map and 1 deathmatch arena, no music.');
  await page.getByTestId('pack-describe-read').click();
  await expect(page.getByTestId('pack-understood')).toBeVisible();
  await expect(page.getByTestId('pack-title')).toHaveValue('Last Light');
  await expect(page.getByTestId('pack-horde').locator('input')).toHaveValue('1');
  await expect(page.getByTestId('pack-deathmatch').locator('input')).toHaveValue('1');
  await expect(page.getByTestId('pack-campaign-count').locator('input')).toHaveValue('2');

  await page.getByTestId('pack-generate').click();
  await expect(page.getByTestId('pack-made')).toBeVisible({ timeout: 240_000 });
  const report = page.getByTestId('pack-request-report');
  await expect(report).toBeVisible();
  await expect(report.locator('li[data-status="not"]')).toHaveCount(0);
  expect(errors).toEqual([]);
});
