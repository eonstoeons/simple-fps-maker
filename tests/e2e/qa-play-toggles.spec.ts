/**
 * QA (QPL): the switches (.toggle, now position: relative so the hidden box stays in its row) in Game settings, with
 * the real mouse: each hidden box sits inside its own switch row, and a click on the switch turns it on and off.
 * Screenshots of Game settings → Multiplayer and the title screen's Options are kept for a look by eye.
 */
import { expect, test } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { collectErrors } from './helpers';

const OUT = join(process.cwd(), '.agents', 'qpl', 'pw-files');

test('Game settings switches: each hidden box stays inside its row, clicks flip them; title Options look right', async ({ page }) => {
  test.setTimeout(120_000);
  mkdirSync(OUT, { recursive: true });
  const errors = collectErrors(page);
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await page.evaluate(async () => {
    await window.sfm.newProject('Toggles', 'starter-room');
  });
  await expect(page.getByTestId('editor')).toBeVisible();
  await page.getByTestId('open-game-settings').click();
  await page.getByTestId('game-settings-tabs').getByText('Multiplayer').click();
  // The switches of the settings window (the editor behind it has its own).
  const dialog = page.locator('.modal-backdrop').last();
  const toggles = dialog.locator('.toggle');
  await expect(toggles.first()).toBeVisible();
  // Scroll the page of settings to the bottom: the boxes must still sit in their own rows.
  await toggles.last().scrollIntoViewIfNeeded();
  const outside = await page.evaluate(
    () =>
      [...document.querySelectorAll('.modal-backdrop .toggle')].filter((t) => {
        const box = t.getBoundingClientRect();
        const inp = t.querySelector('input')!.getBoundingClientRect();
        return inp.top < box.top - 1 || inp.bottom > box.bottom + 1 || inp.left < box.left - 1 || inp.right > box.right + 1;
      }).length,
  );
  expect(outside).toBe(0);
  const count = await toggles.count();
  expect(count).toBeGreaterThan(1);
  // Each switch on the page: a click on its track flips it, a second click flips it back.
  for (let i = 0; i < count; i++) {
    const t = toggles.nth(i);
    if (!(await t.isVisible())) continue;
    const input = t.locator('input');
    if (await input.isDisabled()) continue;
    const before = await input.isChecked();
    await t.locator('.toggle-track').click();
    await expect(input).toBeChecked({ checked: !before });
    await t.locator('.toggle-track').click();
    await expect(input).toBeChecked({ checked: before });
  }
  await dialog.screenshot({ path: join(OUT, 'game-settings-multiplayer.png') });
  await page.getByTestId('game-settings-done').click();

  // The title screen's Options.
  expect(await page.evaluate(() => window.sfm.play.fromTitle())).toBe(true);
  await page.getByTestId('title-options').click();
  await expect(page.getByTestId('title-options-panel')).toBeVisible();
  await page.getByTestId('title-options-panel').screenshot({ path: join(OUT, 'title-options.png') });
  await page.getByTestId('title-options-done').click();
  await expect(page.getByTestId('title-screen')).toBeVisible();
  expect(errors).toEqual([]);
});
