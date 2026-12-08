/** RECQA probe: does the app answer after a reload, and does opening the project then finish? (H3/H11 hung there.) */
import { expect, test } from '@playwright/test';
import { collectErrors, newProject } from './helpers';

test('probe: reload, then sfm.openProject of the project that reopened by itself', async ({ page }) => {
  test.setTimeout(45_000);
  const errors = collectErrors(page);
  await page.goto('/');
  await newProject(page, 'RQA Probe', 'starter-room');
  await page.evaluate(() => window.sfm.save());
  const id = await page.evaluate(() => window.sfm.getProject()!.id);
  await page.reload();
  const t0 = Date.now();
  const alive = await Promise.race([page.evaluate(() => 1), new Promise((r) => setTimeout(() => r('frozen'), 10_000))]);
  console.log(`[probe] page answers after reload: ${alive} in ${Date.now() - t0} ms`);
  await page.waitForTimeout(1500);
  const state = await Promise.race([
    page.evaluate(() => ({ open: window.sfm.getProject()?.id ?? null, dialogs: document.querySelectorAll('[role="dialog"]').length })),
    new Promise((r) => setTimeout(() => r('frozen'), 10_000)),
  ]);
  console.log(`[probe] state: ${JSON.stringify(state)}`);
  const t1 = Date.now();
  const opened = await Promise.race([
    page.evaluate((i) => window.sfm.openProject(i).then(() => 'opened'), id),
    new Promise((r) => setTimeout(() => r('openProject did not finish in 15 s'), 15_000)),
  ]);
  console.log(`[probe] openProject: ${opened} after ${Date.now() - t1} ms; errors: ${JSON.stringify(errors)}`);
  const after = await Promise.race([page.evaluate(() => 1), new Promise((r) => setTimeout(() => r('frozen'), 5_000))]);
  console.log(`[probe] page answers after openProject: ${after}`);
  expect(opened).toBe('opened');
});

test('probe 2: as H11: Create Backup and Version History used, then reload and openProject', async ({ page }) => {
  test.setTimeout(60_000);
  const errors = collectErrors(page);
  await page.goto('/');
  await newProject(page, 'RQA Probe 2', 'starter-room');
  await page.evaluate(() => window.sfm.save());
  const made = await page.evaluate(() => window.sfm.backups.create('probe'));
  console.log(`[probe2] backup made: ${!!made}`);
  const id = await page.evaluate(() => window.sfm.getProject()!.id);
  await page.getByTestId('history-button').click();
  await page.getByRole('menuitem', { name: /version history/i }).click();
  await expect(page.getByTestId('version-history')).toBeVisible();
  await page.reload();
  const t0 = Date.now();
  const alive = await Promise.race([page.evaluate(() => 1), new Promise((r) => setTimeout(() => r('frozen'), 10_000))]);
  console.log(`[probe2] page answers after reload: ${alive} in ${Date.now() - t0} ms`);
  const t1 = Date.now();
  const opened = await Promise.race([
    page.evaluate((i) => window.sfm.openProject(i).then(() => 'opened'), id),
    new Promise((r) => setTimeout(() => r('openProject did not finish in 20 s'), 20_000)),
  ]);
  const status = await Promise.race([
    page.evaluate(() => JSON.stringify({ st: window.sfm.backups.status(), dialogs: document.querySelectorAll('[role="dialog"]').length })),
    new Promise((r) => setTimeout(() => r('frozen'), 5_000)),
  ]);
  console.log(`[probe2] openProject: ${opened} after ${Date.now() - t1} ms; status ${status}; errors: ${JSON.stringify(errors)}`);
  expect(opened).toBe('opened');
});
