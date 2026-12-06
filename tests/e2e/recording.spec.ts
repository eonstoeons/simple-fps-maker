/**
 * Recording a sound with the microphone (Chrome's fake microphone: a beep),
 * in its own file because it needs the browser started with fake media.
 */
import { expect, test } from '@playwright/test';
import { collectErrors, openTab } from './helpers';

test.use({ launchOptions: { args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] } });

test('a microphone recording becomes one of the project sounds', async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await page.evaluate(() => window.sfm.newProject('Voices', 'starter-room'));
  await expect(page.getByTestId('editor')).toBeVisible();
  await openTab(page, 'library');
  await page.getByTestId('lib-record').click();
  await expect(page.getByTestId('lib-record-stop')).toBeVisible();
  await page.waitForTimeout(1200);
  await page.getByTestId('lib-record-stop').click();
  await expect.poll(() => page.evaluate(() => window.sfm.getProject()!.assets.find((a) => a.kind === 'sound')?.name), { timeout: 10_000 }).toBe('Recording 1');
  const rec = await page.evaluate(() => window.sfm.getProject()!.assets.find((a) => a.kind === 'sound')!);
  expect(rec.duration).toBeGreaterThan(0.5);
  await expect(page.getByTestId('lib-record')).toBeVisible();
  expect(errors).toEqual([]);
});
