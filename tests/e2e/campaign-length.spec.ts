/**
 * LEN (owner brief 2026-12-09, campaign length): the Generate campaign dialog's Length choice. Short, Medium and Long
 * set the number of maps (4, 8, 15); Custom keeps any number typed (1 to 100); typing a preset's number shows that
 * preset. A Short campaign plans exactly 4 missions.
 */
import { expect, test } from '@playwright/test';
import { collectErrors, openTab } from './helpers';

test.use({ actionTimeout: 30_000 });
test.setTimeout(180_000);

test('campaign length: Short, Medium, Long and Custom set and show the number of maps; Short plans 4 missions', async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await page.evaluate(async () => window.sfm.newProject('LEN campaign', 'empty'));
  await expect(page.getByTestId('editor')).toBeVisible();
  await openTab(page, 'maps');
  await page.getByTestId('generate-campaign').click();
  await expect(page.getByTestId('campaign-gen-dialog')).toBeVisible();

  const kind = page.getByTestId('cg-length-kind');
  const len = page.getByTestId('cg-length').locator('input');
  const opt = (name: string) => kind.locator('button[role="radio"]', { hasText: new RegExp(`^${name}$`) });
  // LEN-2: each choice is named by its own text, and the group by the field's label (it was "Length Short Medium…").
  await expect(page.getByRole('radio', { name: 'Short', exact: true })).toHaveCount(1);
  await expect(page.getByRole('radiogroup', { name: 'Length', exact: true })).toHaveCount(1);
  const chosen = (name: string) => expect(opt(name)).toHaveAttribute('aria-checked', 'true');

  await opt('Medium').click();
  await expect(len).toHaveValue('8');
  await chosen('Medium');
  await opt('Long').click();
  await expect(len).toHaveValue('15');
  await chosen('Long');
  // Custom: the number stays until changed; any number shows Custom, a preset's number shows that preset.
  await opt('Custom').click();
  await chosen('Custom');
  await expect(len).toHaveValue('15');
  await len.fill('7');
  await len.press('Enter');
  await chosen('Custom');
  await len.fill('8');
  await len.press('Enter');
  await chosen('Medium');
  await len.fill('1');
  await len.press('Enter');
  await chosen('Custom');

  await opt('Short').click();
  await expect(len).toHaveValue('4');
  await chosen('Short');
  await page.getByTestId('cg-seed').fill('LENSHORT');
  await page.getByTestId('cg-plan').click();
  await expect(page.getByTestId('cg-outline')).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId('cg-mission-3')).toBeVisible();
  await expect(page.getByTestId('cg-mission-4')).toHaveCount(0);
  expect(errors).toEqual([]);
});
