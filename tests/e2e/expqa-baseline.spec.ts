/**
 * EXPQA baseline: what the export window makes today, one format at a time, through the real buttons. Records each
 * file's size and time (.agents/expqa/out/baseline.jsonl) and checks that each one opens: the web page plays offline
 * from disk, every file opens again as a project in a brand-new browser profile, the Mac zip's tree is clean, and
 * the source project is unchanged by exporting.
 */
import { expect, test, type Page } from '@playwright/test';
import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { diffPaths, embeddedPackage, essentials, fingerprint, OUT, playOffline, record, reopenSfm, richProject, zipTree } from './expqa-lib';

const DIR = join(OUT, 'baseline');

async function exportVia(page: Page, platform: string): Promise<{ file: string; ms: number; bytes: number }> {
  await page.getByTestId(`export-platform-${platform}`).click();
  const t0 = Date.now();
  const [download] = await Promise.all([page.waitForEvent('download', { timeout: 180_000 }), page.getByTestId('export-go').click()]);
  const file = join(DIR, download.suggestedFilename());
  await download.saveAs(file);
  const ms = Date.now() - t0;
  await expect(page.getByTestId('export-done')).toContainText('Saved');
  const bytes = statSync(file).size;
  record('baseline', { format: platform, file: download.suggestedFilename(), bytes, ms });
  return { file, ms, bytes };
}

test('baseline: every existing export format, sizes, opens, and the source project is unchanged', async ({ page, browser }) => {
  test.setTimeout(600_000);
  const ids = await richProject(page, 'EXPQA Baseline');
  const source = (await page.evaluate(() => window.sfm.getProject())) as unknown as Record<string, unknown>;
  const before = await fingerprint(page);
  expect(Object.keys(before.files).length).toBeGreaterThanOrEqual(2); // the drawn texture and the imported sound

  // .sfm through the toolbar's backup button.
  const t0 = Date.now();
  const [dl] = await Promise.all([page.waitForEvent('download'), page.locator('[data-tip="Download a backup file of this project (.sfm)"]').click()]);
  const sfm = join(DIR, dl.suggestedFilename());
  await dl.saveAs(sfm);
  record('baseline', { format: 'sfm', file: dl.suggestedFilename(), bytes: statSync(sfm).size, ms: Date.now() - t0 });

  await page.getByTestId('export-button').click();
  await expect(page.getByTestId('export-dialog')).toBeVisible();
  const html = await exportVia(page, 'html');
  const exe = await exportVia(page, 'windows');
  const mac = await exportVia(page, 'mac');
  const sh = await exportVia(page, 'linux');
  await page.keyboard.press('Escape');

  // Exporting changed nothing in the source project (in the editor, in storage, its files, its undo steps).
  const after = await fingerprint(page);
  expect(after).toEqual(before);

  // The web page plays offline, from disk, with no network request.
  const played = await playOffline(browser, html.file);
  expect(played.errors).toEqual([]);
  expect(played.requests).toEqual([]);
  expect(ids.campaignMapIds).toContain(played.level);
  // The game inside it is this project.
  const inner = embeddedPackage(readFileSync(html.file));
  expect(inner).not.toBeNull();

  // Every file opens again as a project in a new browser profile; the .sfm keeps everything.
  const reopened = await reopenSfm(browser, sfm);
  expect(reopened.ok, JSON.stringify(reopened.error)).toBe(true);
  expect(reopened.editable).toBe(true);
  expect(essentials(reopened.project!)).toEqual(essentials(source));
  const diff = diffPaths(source, reopened.project);
  record('baseline', { check: 'sfm-full-diff', diff });
  expect(diff).toEqual([]);
  for (const f of [html.file, exe.file, mac.file, sh.file]) {
    const r = await reopenSfm(browser, f);
    expect(r.ok, `${f}: ${JSON.stringify(r.error)}`).toBe(true);
    // A game file carries the maps and campaign (not the signing key or presets): the maps and order are kept.
    expect(essentials(r.project!).maps.map((m) => m.id), f).toEqual(essentials(source).maps.map((m) => m.id));
    expect(essentials(r.project!).campaigns, f).toEqual(essentials(source).campaigns);
  }

  // The Mac zip's tree, for the record and junk.
  const tree = await zipTree(mac.file);
  record('baseline', { check: 'mac-zip-tree', names: tree.names, junk: tree.junk });
  expect(tree.junk).toEqual([]);
  expect(readFileSync(exe.file).subarray(0, 2).toString('latin1')).toBe('MZ');
  expect(readFileSync(sh.file).subarray(0, 2).toString('latin1')).toBe('#!');
});
