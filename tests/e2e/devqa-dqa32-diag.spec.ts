/**
 * DEVQA diagnostic for DQA-32 (runs only with DQA_DIAG=1): a tab that was just closed leaves a recovery copy, the
 * first page reloads at once, and no recover dialog shows. This prints, at each step, the project locks the browser
 * still holds and the recovery copies on disk, then reloads again after a pause, to tell lock-release timing from
 * another cause. It checks nothing; it only reports.
 */
import { expect, test, type Page } from '@playwright/test';

test.skip(!process.env.DQA_DIAG, 'DEVQA diagnostic: set DQA_DIAG=1 to run it');

const state = (page: Page, id: string) =>
  page.evaluate(async (id) => {
    const q = await navigator.locks.query();
    const locks = (q.held ?? []).map((l) => l.name ?? '').filter((n) => n.includes(id));
    const keys = await new Promise<string[]>((resolve, reject) => {
      const r = indexedDB.open('simple-fps-maker');
      r.onsuccess = () => {
        const g = r.result.transaction('autosave').objectStore('autosave').getAllKeys();
        g.onsuccess = () => (r.result.close(), resolve((g.result as string[]).filter((k) => k === id || k.startsWith(`${id}~`))));
        g.onerror = () => reject(g.error);
      };
      r.onerror = () => reject(r.error);
    });
    return { locks, keys, dialog: !!document.querySelector('[data-testid="recover-dialog"]') };
  }, id);

test('DQA-32 diagnostic: locks and copies around a closed tab and a reload', async ({ page, context }) => {
  test.setTimeout(120_000);
  const log = (step: string, v: unknown) => console.log(`[dqa32] ${step}: ${JSON.stringify(v)}`);
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  const id = await page.evaluate(async () => {
    await window.sfm.newProject('Recover while waiting', 'empty');
    return window.sfm.getProject()!.id;
  });
  const other = await context.newPage();
  await other.goto('/');
  await other.waitForFunction(() => !!window.sfm);
  await other.evaluate((id) => window.sfm.openProject(id), id);
  await expect(other.getByTestId('editor')).toBeVisible();
  await other.evaluate(() => window.sfm.createRoom(20, 2, 6, 6));
  await expect.poll(async () => (await state(other, id)).keys.length, { timeout: 30_000 }).toBe(1);
  log('before close (other tab)', await state(other, id));
  await other.close();
  log('just after close (first page)', await state(page, id));
  await page.reload();
  const shown = await page
    .getByTestId('recover-dialog')
    .waitFor({ timeout: 5000 })
    .then(() => true)
    .catch(() => false);
  log('after reload at once', { shown, ...(await state(page, id)) });
  await page.waitForTimeout(3000);
  log('3 s later, before a second reload', await state(page, id));
  await page.reload();
  const shown2 = await page
    .getByTestId('recover-dialog')
    .waitFor({ timeout: 5000 })
    .then(() => true)
    .catch(() => false);
  log('after a second reload', { shown2, ...(await state(page, id)) });
});
