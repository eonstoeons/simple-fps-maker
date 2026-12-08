/**
 * RECOV: Version History, backups and crash recovery through the real UI (spec Phases 3, 5, 9, 12, 16):
 * Create Backup in one action, the list survives a reload, restore with its confirmation keeps the state before it,
 * a generated campaign is rolled back, an interrupted session offers the spec's four choices, and a restored project
 * still exports.
 */
import { expect, test, type Page } from '@playwright/test';
import { collectErrors } from './helpers';

async function home(page: Page) {
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
}

/** How many recovery copies of a project the browser holds. */
function copies(page: Page, id: string): Promise<number> {
  return page.evaluate(
    (id) =>
      new Promise<number>((resolve, reject) => {
        const r = indexedDB.open('simple-fps-maker');
        r.onsuccess = () => {
          const q = r.result.transaction('autosave').objectStore('autosave').getAllKeys();
          q.onsuccess = () => {
            r.result.close();
            resolve((q.result as string[]).filter((k) => k === id || k.startsWith(`${id}~`)).length);
          };
          q.onerror = () => reject(q.error);
        };
        r.onerror = () => reject(r.error);
      }),
    id,
  );
}

const versions = (page: Page) => page.evaluate(async () => (await window.sfm.backups.list()) ?? []);

test('Create Backup, Version History after a reload, and restore with confirmation', async ({ page }) => {
  const errors = collectErrors(page);
  await home(page);
  const id = await page.evaluate(async () => {
    await window.sfm.newProject('History test', 'empty');
    window.sfm.createRoom(2, 2, 8, 8);
    return window.sfm.getProject()!.id;
  });
  // One action: History → Create Backup.
  await page.getByTestId('history-button').click();
  await page.getByText('Create Backup', { exact: true }).click();
  await expect.poll(async () => (await versions(page)).filter((v) => v.kind === 'manual').length, { timeout: 15_000 }).toBe(1);
  await page.evaluate(() => window.sfm.save());
  // More work after the backup.
  await page.evaluate(() => window.sfm.createRoom(20, 2, 6, 6));
  await page.evaluate(() => window.sfm.save());
  expect(await page.evaluate(() => window.sfm.getCell(21, 3)?.kind)).toBe('floor');

  // The list survives closing and reopening the app.
  await page.reload();
  await expect(page.getByTestId('editor')).toBeVisible();
  await page.getByTestId('history-button').click();
  await page.getByText('Version History…', { exact: true }).click();
  const dialog = page.getByTestId('version-history');
  await expect(dialog).toBeVisible();
  const manual = dialog.locator('[data-testid="vh-item"][data-kind="manual"]');
  await expect(manual).toHaveCount(1);
  await expect(manual).toContainText('Manual Snapshot');
  await expect(manual).toContainText('Checked, safe to restore');

  // Restore asks first, with the spec's words.
  await manual.getByTestId('vh-restore').click();
  await expect(dialog.getByTestId('vh-confirm')).toContainText(
    'Restoring this version will replace the current project state. A backup of your current version will be created automatically first.',
  );
  await dialog.getByTestId('vh-confirm-restore').click();
  await expect(dialog.getByTestId('vh-note')).toContainText('Restored the version from');
  expect(await page.evaluate(() => window.sfm.getCell(21, 3)?.kind)).toBe('empty');
  expect(await page.evaluate(() => window.sfm.getCell(3, 3)?.kind)).toBe('floor');
  expect(await page.evaluate(() => window.sfm.isDirty())).toBe(false);
  // The state from before the restore is in Version History (here the version made when it was reopened holds
  // exactly it, so no duplicate is made), and restoring it brings the second room back.
  await expect(dialog.getByTestId('vh-note')).toContainText('The project as it was before it is in Version History');
  const list = await versions(page);
  expect(list.filter((v) => v.reason === 'Before Restoring a Version')).toHaveLength(0);
  const before = list.find((v) => v.reason === 'Automatic Backup (when opened)' && v.createdAt > list.find((m) => m.kind === 'manual')!.createdAt);
  expect(before?.restorable).toBe(true);
  expect(await page.evaluate((v) => window.sfm.backups.restore(v), before!.id)).toBe(true);
  expect(await page.evaluate(() => window.sfm.getCell(21, 3)?.kind)).toBe('floor');
  // Compare says what differs, in words.
  const c = await page.evaluate(async (v) => window.sfm.backups.compare(v, 'now'), (await versions(page)).find((v) => v.kind === 'manual')!.id);
  expect(c?.same).toBe(false);
  expect(JSON.stringify(c?.sections)).toMatch(/square/);
  expect(id).toBeTruthy();
  expect(errors).toEqual([]);
});

test('a generated run of maps can be rolled back to the version kept before it', async ({ page }) => {
  await home(page);
  await page.evaluate(async () => {
    await window.sfm.newProject('Gen rollback', 'empty');
    window.sfm.createRoom(2, 2, 8, 8);
  });
  const mapsBefore = await page.evaluate(() => window.sfm.getProject()!.levels.length);
  const made = await page.evaluate(() => window.sfm.generateRun({ count: 2, size: 'small' }));
  expect(made).toBeTruthy();
  const after = await page.evaluate(() => window.sfm.getProject()!.levels.length);
  expect(after).toBeGreaterThan(mapsBefore);
  const before = await expect
    .poll(async () => (await versions(page)).find((v) => v.reason === 'Before Run Generation')?.id ?? null, { timeout: 20_000 })
    .not.toBeNull()
    .then(async () => (await versions(page)).find((v) => v.reason === 'Before Run Generation')!);
  expect(before.unsaved).toBe(true);
  expect(await page.evaluate((v) => window.sfm.backups.restore(v), before.id)).toBe(true);
  expect(await page.evaluate(() => window.sfm.getProject()!.levels.length)).toBe(mapsBefore);
  expect(await page.evaluate(() => window.sfm.getCell(3, 3)?.kind)).toBe('floor');
});

test('an interrupted session offers the four choices, and "Open the last saved version" keeps the changes in Version History', async ({ page, context }) => {
  await home(page);
  const id = await page.evaluate(async () => {
    await window.sfm.newProject('Crash test', 'empty');
    await window.sfm.save();
    return window.sfm.getProject()!.id;
  });
  // Another tab edits and crashes before saving: its recovery copy is left.
  const other = await context.newPage();
  await other.goto('/');
  await expect(other.getByTestId('editor')).toBeVisible();
  await other.evaluate(() => window.sfm.createRoom(4, 4, 6, 6));
  // The recovery copy is written a few seconds after the change.
  await expect.poll(() => copies(other, id), { timeout: 30_000 }).toBe(1);
  await other.close();
  // Its "project open here" lock is gone (a tab still open keeps its own copy, so it would not be offered).
  await expect
    .poll(
      () =>
        page.evaluate(async (pid) => ((await navigator.locks.query()).held ?? []).filter((l) => l.name?.startsWith(`sfm-open~${pid}~`)).length, id),
      { timeout: 15_000 },
    )
    .toBeLessThanOrEqual(1);
  expect(await copies(page, id), 'the crashed tab left its recovery copy').toBe(1);
  await page.reload();
  const d = page.getByTestId('recover-dialog');
  await expect(d).toBeVisible();
  await expect(d).toContainText('An interrupted session was detected. A recoverable version of this project is available.');
  await expect(d.getByTestId('recover-accept')).toHaveText('Recover the latest session');
  await expect(d.getByTestId('recover-discard')).toHaveText('Open the last saved version');
  await expect(d.getByTestId('recover-ignore')).toBeVisible();
  await d.getByTestId('recover-compare').click();
  await expect(d.getByTestId('recover-comparison')).toContainText('square');
  await d.getByTestId('recover-discard').click();
  await expect(d).toBeHidden();
  expect(await page.evaluate(() => window.sfm.getCell(5, 5)?.kind)).toBe('empty');
  await expect
    .poll(async () => (await page.evaluate((pid) => window.sfm.backups.list(pid), id))?.filter((v) => v.kind === 'emergency').length ?? 0, { timeout: 15_000 })
    .toBe(1);
});

test('a restored project still exports as a playable web page, and exporting adds no version data', async ({ page }) => {
  await home(page);
  await page.evaluate(async () => {
    await window.sfm.newProject('Export after restore', 'starter-room');
    await window.sfm.backups.create('Start');
    window.sfm.createRoom(30, 2, 6, 6);
  });
  const v = (await versions(page)).find((x) => x.kind === 'manual')!;
  expect(await page.evaluate((id) => window.sfm.backups.restore(id), v.id)).toBe(true);
  const f = await page.evaluate(() => window.sfm.exportGame());
  expect(f).toBeTruthy();
  const html = Buffer.from(f!.base64, 'base64').toString('utf8');
  expect(html.length).toBeGreaterThan(1000);
  expect(html).not.toContain(v.id); // no version data in the game
  // Version History stays as it was after exporting.
  expect((await versions(page)).some((x) => x.id === v.id)).toBe(true);
});
