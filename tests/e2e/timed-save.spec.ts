/**
 * TSAVE (owner, 2026-12-09): "an autosave on and off function for the project file that saves automatically when the
 * file is created if they want and every 15 minutes thereafter … give them the option". The page's clock is the test's
 * (Playwright's clock), so 15 minutes pass in a moment. A new project is saved when made; with the setting on (the
 * default), unsaved changes are saved 15 minutes after the last save; off (in the New project window or Settings),
 * nothing is saved by itself, and Ctrl+S still saves.
 */
import { expect, test, type Page } from '@playwright/test';

const dirty = (page: Page) => page.evaluate(() => window.sfm.isDirty());
const storedRooms = (page: Page) =>
  page.evaluate(async () => {
    const id = window.sfm.getProject()!.id;
    const list = await window.sfm.listProjects();
    return { stored: list.some((p: { id: string }) => p.id === id) };
  });

test('saved when made; then every 15 minutes while there are changes; off: never by itself', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.clock.install();
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();

  // The New project window asks too: on by default.
  await page.getByTestId('new-project').click();
  await expect(page.getByTestId('new-project-dialog')).toBeVisible();
  await expect(page.getByTestId('new-project-timed-save')).toBeChecked();
  await page.getByTestId('project-name-input').fill('Timed save');
  await page.getByTestId('create-project').click();
  await expect(page.getByTestId('editor')).toBeVisible();
  // Saved when made.
  expect(await storedRooms(page)).toEqual({ stored: true });
  expect(await dirty(page)).toBe(false);

  // A change: not saved before 15 minutes, saved after.
  await page.evaluate(() => window.sfm.createRoom(4, 4, 10, 8));
  expect(await dirty(page)).toBe(true);
  await page.clock.fastForward('10:00');
  await page.waitForTimeout(200);
  expect(await dirty(page), 'not yet: 10 minutes').toBe(true);
  await page.clock.fastForward('05:31');
  await expect.poll(() => dirty(page), { timeout: 10_000 }).toBe(false);

  // Off (Settings): a change stays unsaved however long; Save still saves.
  await page.getByTestId('open-settings').click();
  await expect(page.getByTestId('settings-timed-save')).toBeChecked();
  await page.getByTestId('settings-timed-save').uncheck({ force: true });
  await page.keyboard.press('Escape');
  await page.evaluate(() => window.sfm.createRoom(14, 4, 6, 6));
  expect(await dirty(page)).toBe(true);
  await page.clock.fastForward('31:00');
  await page.waitForTimeout(300);
  expect(await dirty(page), 'off: never saved by itself').toBe(true);
  expect(await page.evaluate(() => window.sfm.save())).toBe(true);
  expect(await dirty(page)).toBe(false);

  // The choice is remembered (the New project window shows it off now).
  await page.reload();
  await expect(page.getByTestId('editor').or(page.getByTestId('home'))).toBeVisible();
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('sfm.settings') ?? '{}').timedSave)).toBe(false);
  expect(errors).toEqual([]);
});
