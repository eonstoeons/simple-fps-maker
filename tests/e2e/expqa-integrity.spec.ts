/**
 * EXPQA held-out integrity tests for the Multi-Format Export Manager (owner spec Phases 2, 5, 6, 8, 9, 10, 12).
 * Written from the spec and the Export window's test-id contract only (EXPM's message, 2026-12-08), never from the
 * builder's own tests. Each test opens the real Export window, ticks formats, clicks Export Selected once, collects
 * the files a person would download, and checks the FILES: the web page plays offline from disk, the .sfm opens as an
 * editable project in a brand-new browser profile with everything kept, the zip extracts to a clean tree, the
 * desktop wrappers carry the same game, and the source project is byte-for-byte unchanged.
 *
 * Test-only hooks (EXPM's contract, never in the UI): window.__sfmExportTestFail = [format ids] fails those jobs;
 * window.__sfmExportTestDelay = ms slows every job (cancel, double-click and edit-during-export tests).
 */
import { expect, test, type Browser, type Page } from '@playwright/test';
import { mkdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { readZip } from '../../src/project/zip';
import { ALL, downloads, ensureFixture, jobs, openExport, openSource, runSession, tick, validate, waitSettled, type Format } from './expqa-driver';
import { collect, diffPaths, embeddedPackage, fingerprint, OUT, record, sha } from './expqa-lib';

/** One combination: tick, Export Selected once, every file there and valid, names consistent, source unchanged. */
async function combo(page: Page, browser: Browser, formats: readonly Format[], label: string): Promise<void> {
  const source = await openSource(page);
  const errors = collect(page);
  const before = await fingerprint(page);
  await openExport(page);
  await tick(page, formats);
  const dir = join(OUT, 'integrity', label);
  const s = await runSession(page, dir, label);
  // One job per ticked format, all completed, one file each, no name used twice.
  expect(s.jobs.map((j) => j.format).sort()).toEqual([...formats].sort());
  for (const j of s.jobs) expect(j.status, `${j.format}: ${j.text}`).toBe('completed');
  expect(new Set(s.jobs.map((j) => j.file)).size).toBe(s.jobs.length);
  expect([...s.files.keys()].sort()).toEqual([...formats].sort());
  // Consistent names from the game title (spec 6: My-Campaign.html / .sfm / .zip).
  const title = String((source.settings as { title?: string }).title || source.name);
  for (const j of s.jobs) expect(j.file.startsWith(title.replace(/[\\/:*?"<>|]+/g, ' ').trim()), `${j.format} file "${j.file}"`).toBe(true);
  for (const [f, ext] of [
    ['html', '.html'],
    ['sfm', '.sfm'],
    ['zip', '.zip'],
    ['windows', '.exe'],
    ['linux', '.sh'],
  ] as const)
    if (formats.includes(f)) expect(s.jobs.find((j) => j.format === f)!.file.endsWith(ext)).toBe(true);
  // Exporting changed nothing in the source project. (Android's first APK keeps its signing key in the project: the
  // one documented exception, checked separately.)
  const after = await fingerprint(page);
  if (!formats.includes('android')) expect(after).toEqual(before);
  else expect(after.files).toEqual(before.files);
  // EXPQA-1: with Android ticked, the project file is written from the project as it now is, key included (the
  // editable file keeps the key so updates sign alike). That key, and the save that kept it, must be the only change.
  let expected = source;
  if (formats.includes('android')) {
    const now = (await page.evaluate(() => window.sfm.getProject())) as unknown as Record<string, unknown>;
    expect(diffPaths(source, now).map((d) => d.split(':')[0]).sort()).toEqual(['.settings.export.signingKey', '.updatedAt']);
    expected = now;
  }
  for (const [f, file] of s.files) await validate(browser, f, file, expected, before, join(dir, `v-${f}`));
  expect(errors.filter((e) => !/favicon/i.test(e))).toEqual([]);
}

test.describe('EXPQA integrity', () => {
  test.beforeAll(async ({ browser }) => {
    test.setTimeout(300_000);
    await ensureFixture(browser);
  });

  test('menu lists formats with checkboxes; select all, clear, settings only for ticked formats', async ({ page }) => {
    await openSource(page);
    await openExport(page);
    for (const f of ALL) await expect(page.getByTestId(`export-format-${f}`)).toHaveAttribute('type', 'checkbox');
    await page.getByTestId('export-clear').click();
    for (const f of ALL) await expect(page.getByTestId(`export-format-${f}`)).not.toBeChecked();
    await expect(page.getByTestId('export-go')).toBeDisabled();
    await page.getByTestId('export-select-all').click();
    for (const f of ALL) await expect(page.getByTestId(`export-format-${f}`)).toBeChecked();
    await page.getByTestId('export-clear').click();
    await page.getByTestId('export-format-sfm').check();
    await expect(page.getByTestId('export-settings-android')).toHaveCount(0);
    await expect(page.getByTestId('export-settings-zip')).toHaveCount(0);
    await page.getByTestId('export-format-zip').check();
    await expect(page.getByTestId('export-settings-zip')).toBeVisible();
    await expect(page.getByTestId('export-go')).toBeEnabled();
  });

  test('dmg is not faked: shown unavailable with a reason, never ticked by Select all, never made', async ({ page }) => {
    await openSource(page);
    await openExport(page);
    const dmg = page.getByTestId('export-format-dmg');
    await expect(dmg).toBeDisabled();
    await expect(page.getByTestId('export-format-dmg-reason')).not.toBeEmpty();
    const reason = (await page.getByTestId('export-format-dmg-reason').innerText()).trim();
    expect(reason.length).toBeGreaterThan(15);
    await page.getByTestId('export-select-all').click();
    await expect(dmg).not.toBeChecked();
    await dmg.check({ force: true }).catch(() => undefined);
    await expect(dmg).not.toBeChecked();
  });

  test('remembered selections survive closing the window and reopening the app; Restore defaults', async ({ page }) => {
    await openSource(page);
    await openExport(page);
    await tick(page, ['html', 'sfm']);
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('export-dialog')).toBeHidden();
    await openExport(page);
    for (const f of ALL) await expect(page.getByTestId(`export-format-${f}`)).toBeChecked({ checked: f === 'html' || f === 'sfm' });
    await page.reload();
    await expect(page.getByTestId('editor').or(page.getByTestId('home'))).toBeVisible({ timeout: 60_000 });
    if (await page.getByTestId('home').isVisible()) {
      const id = await page.evaluate(() => window.sfm.listProjects()[0].id);
      await page.evaluate((id) => window.sfm.openProject(id), id);
    }
    await openExport(page);
    for (const f of ALL) await expect(page.getByTestId(`export-format-${f}`)).toBeChecked({ checked: f === 'html' || f === 'sfm' });
    await page.getByTestId('export-defaults').click();
    for (const f of ALL) await expect(page.getByTestId(`export-format-${f}`)).toBeChecked({ checked: f === 'html' });
  });

  const COMBOS: [string, Format[]][] = [
    ['html', ['html']],
    ['sfm', ['sfm']],
    ['zip', ['zip']],
    ['html+sfm', ['html', 'sfm']],
    ['html+zip', ['html', 'zip']],
    ['sfm+zip', ['sfm', 'zip']],
    ['html+sfm+zip', ['html', 'sfm', 'zip']],
  ];
  for (const [label, formats] of COMBOS)
    test(`combo ${label}`, async ({ page, browser }) => {
      test.setTimeout(600_000);
      await combo(page, browser, formats, label);
    });

  test('combo all supported formats (dmg excluded: not supported)', async ({ page, browser }) => {
    test.setTimeout(600_000);
    await combo(page, browser, [...ALL], 'all');
  });

  test('forced failure keeps the rest; retry runs only the failed one', async ({ page, browser }) => {
    test.setTimeout(600_000);
    const source = await openSource(page);
    const before = await fingerprint(page);
    await openExport(page);
    await tick(page, ['html', 'sfm', 'windows']);
    await page.evaluate(() => ((window as unknown as { __sfmExportTestFail?: string[] }).__sfmExportTestFail = ['windows']));
    const dir = join(OUT, 'integrity', 'forced-failure');
    const s = await runSession(page, dir, 'forced-failure');
    const by = (f: string) => s.jobs.find((j) => j.format === f)!;
    expect(by('windows').status).toBe('failed');
    expect(by('html').status).toBe('completed');
    expect(by('sfm').status).toBe('completed');
    // The failure is explained in plain words on its row, and the rest are kept and downloadable.
    expect(by('windows').text).toMatch(/fail/i);
    expect(by('windows').text).not.toMatch(/undefined|TypeError|stack|\bat\s+\w+\s*\(/);
    await validate(browser, 'html', s.files.get('html')!, source, before, join(dir, 'v-html'));
    await validate(browser, 'sfm', s.files.get('sfm')!, source, before, join(dir, 'v-sfm'));
    const sumBefore = { html: sha(readFileSync(s.files.get('html')!)), sfm: sha(readFileSync(s.files.get('sfm')!)) };

    // Retry only the failed one. If the retry rebuilt the successful ones, they would now fail (the hook names them).
    await page.evaluate(() => ((window as unknown as { __sfmExportTestFail?: string[] }).__sfmExportTestFail = ['html', 'sfm']));
    const retryDir = join(dir, 'retry');
    mkdirSync(retryDir, { recursive: true });
    const dl = downloads(page, retryDir);
    const row = page.getByTestId('export-job').filter({ has: page.locator('[data-testid="export-job-retry"]') });
    await expect(row).toHaveCount(1);
    await row.getByTestId('export-job-retry').click();
    const after = await waitSettled(page);
    await Promise.all(dl.pending);
    const by2 = (f: string) => after.find((j) => j.format === f)!;
    expect(by2('windows').status, by2('windows').text).toBe('completed');
    expect(by2('html').status).toBe('completed');
    expect(by2('sfm').status).toBe('completed');
    expect(after.length).toBe(3);
    // The earlier files are still offered, unchanged.
    for (const f of ['html', 'sfm'] as const) {
      const r = page.locator(`[data-testid="export-job"][data-format="${f}"]`);
      const [d] = await Promise.all([page.waitForEvent('download'), r.getByTestId('export-job-download').click()]);
      const file = join(retryDir, `again-${d.suggestedFilename()}`);
      await d.saveAs(file);
      expect(sha(readFileSync(file)), `${f} kept as it was`).toBe(sumBefore[f]);
    }
    const r = page.locator('[data-testid="export-job"][data-format="windows"]');
    const [d] = await Promise.all([page.waitForEvent('download'), r.getByTestId('export-job-download').click()]);
    const exe = join(retryDir, d.suggestedFilename());
    await d.saveAs(exe);
    await validate(browser, 'windows', exe, source, before, join(retryDir, 'v-exe'));
    await page.evaluate(() => delete (window as unknown as { __sfmExportTestFail?: string[] }).__sfmExportTestFail);
    expect(await fingerprint(page)).toEqual(before);
  });

  test('cancel stops safely: nothing half-made offered, source unchanged, a new export works after', async ({ page, browser }) => {
    test.setTimeout(600_000);
    const source = await openSource(page);
    const before = await fingerprint(page);
    await openExport(page);
    await tick(page, ['html', 'sfm', 'zip']);
    await page.evaluate(() => ((window as unknown as { __sfmExportTestDelay?: number }).__sfmExportTestDelay = 4000));
    const dir = join(OUT, 'integrity', 'cancel');
    rmSync(dir, { recursive: true, force: true });
    const dl = downloads(page, dir);
    await page.getByTestId('export-go').click();
    await expect(page.getByTestId('export-cancel')).toBeVisible();
    await expect.poll(async () => (await jobs(page)).some((j) => /preparing|exporting|packaging|validating/.test(j.status)), { timeout: 30_000 }).toBe(true);
    await page.getByTestId('export-cancel').click();
    const settled = await waitSettled(page, 60_000);
    await page.waitForTimeout(1500);
    await Promise.all(dl.pending);
    expect(settled.some((j) => j.status === 'cancelled'), JSON.stringify(settled)).toBe(true);
    // No cancelled job offers a file, and nothing half-made was downloaded.
    for (const j of settled.filter((x) => x.status === 'cancelled')) {
      await expect(page.locator(`[data-testid="export-job"][data-format="${j.format}"]`).getByTestId('export-job-download')).toHaveCount(0);
    }
    for (const f of dl.files) {
      const j = settled.find((x) => f.endsWith(x.file));
      expect(j?.status, `${f} was downloaded but its job is ${j?.status}`).toBe('completed');
    }
    expect(await fingerprint(page)).toEqual(before);
    // The export works again straight after.
    await page.evaluate(() => delete (window as unknown as { __sfmExportTestDelay?: number }).__sfmExportTestDelay);
    await tick(page, ['html', 'sfm']);
    const s = await runSession(page, join(dir, 'again'), 'after-cancel');
    for (const j of s.jobs) expect(j.status).toBe('completed');
    await validate(browser, 'sfm', s.files.get('sfm')!, source, before, join(dir, 'again', 'v-sfm'));
  });

  test('double click on Export Selected makes one session', async ({ page }) => {
    test.setTimeout(300_000);
    await openSource(page);
    await openExport(page);
    await tick(page, ['html', 'sfm']);
    await page.evaluate(() => ((window as unknown as { __sfmExportTestDelay?: number }).__sfmExportTestDelay = 1500));
    let n = 0;
    page.on('download', () => n++);
    await page.getByTestId('export-go').dblclick();
    // Also a second click a moment later, while it runs.
    await page.getByTestId('export-go').click({ timeout: 2000 }).catch(() => undefined);
    const settled = await waitSettled(page);
    expect(settled.length, JSON.stringify(settled)).toBe(2);
    expect(settled.every((j) => j.status === 'completed')).toBe(true);
    await page.waitForTimeout(1500);
    expect(n, 'no automatic downloads for a two-file session, and never twice').toBe(0);
    await page.evaluate(() => delete (window as unknown as { __sfmExportTestDelay?: number }).__sfmExportTestDelay);
  });

  test('snapshot: an edit made while exporting does not leak into the files, and is not lost', async ({ page, browser }) => {
    test.setTimeout(600_000);
    const source = await openSource(page);
    const before = await fingerprint(page);
    await openExport(page);
    await tick(page, ['html', 'sfm']);
    await page.evaluate(() => ((window as unknown as { __sfmExportTestDelay?: number }).__sfmExportTestDelay = 4000));
    const dir = join(OUT, 'integrity', 'snapshot');
    rmSync(dir, { recursive: true, force: true });
    mkdirSync(dir, { recursive: true });
    await page.getByTestId('export-go').click();
    await expect.poll(async () => (await jobs(page)).some((j) => /preparing|exporting|packaging|validating/.test(j.status)), { timeout: 30_000 }).toBe(true);
    // An automation script edits the project mid-export (the Export window covers the editor, so only a script can).
    const edit = await page.evaluate(() => {
      try {
        const id = window.sfm.story.addDocument('EXPQA LEAK', { text: 'made during the export' });
        return { id, error: null };
      } catch (e) {
        return { id: null, error: String(e) };
      }
    });
    const settled = await waitSettled(page);
    await page.evaluate(() => delete (window as unknown as { __sfmExportTestDelay?: number }).__sfmExportTestDelay);
    for (const j of settled) expect(j.status).toBe('completed');
    const files = new Map<string, string>();
    for (const f of ['html', 'sfm']) {
      const r = page.locator(`[data-testid="export-job"][data-format="${f}"]`);
      const [d] = await Promise.all([page.waitForEvent('download'), r.getByTestId('export-job-download').click()]);
      const file = join(dir, d.suggestedFilename());
      await d.saveAs(file);
      files.set(f, file);
    }
    // The files are the project as it was when Export Selected was clicked: no leaked document, all else the same.
    const sfmText = (await readZip(new Uint8Array(readFileSync(files.get('sfm')!)))).get('project.json')!;
    expect(new TextDecoder().decode(sfmText)).not.toContain('EXPQA LEAK');
    const inner = await readZip(new Uint8Array(embeddedPackage(readFileSync(files.get('html')!))!));
    expect(new TextDecoder().decode(inner.get('project.json')!)).not.toContain('EXPQA LEAK');
    await validate(browser, 'sfm', files.get('sfm')!, source, before, join(dir, 'v-sfm'));
    // The edit itself is not lost: it is in the project now (or was refused in plain words while exporting).
    const now = (await page.evaluate(() => window.sfm.getProject()!.story.documents.map((d) => d.name))) as string[];
    if (edit.id) expect(now).toContain('EXPQA LEAK');
    else expect(edit.error).not.toMatch(/TypeError|undefined/);
  });
  test('interrupted: the page is reloaded in the middle of an export; the project is intact and exporting works after', async ({ page, browser }) => {
    test.setTimeout(600_000);
    const source = await openSource(page);
    const before = await fingerprint(page);
    const id = String(source.id);
    await openExport(page);
    await tick(page, ['html', 'sfm', 'zip']);
    await page.evaluate(() => ((window as unknown as { __sfmExportTestDelay?: number }).__sfmExportTestDelay = 4000));
    await page.getByTestId('export-go').click();
    await expect.poll(async () => (await jobs(page)).some((j) => /preparing|exporting|packaging|validating/.test(j.status)), { timeout: 30_000 }).toBe(true);
    await page.reload();
    await expect(page.getByTestId('editor').or(page.getByTestId('home'))).toBeVisible({ timeout: 60_000 });
    // Whatever the app offers after the interruption (its own project, or the list), the project is as it was.
    if (!(await page.getByTestId('editor').isVisible())) await page.evaluate((id) => window.sfm.openProject(id), id);
    await expect.poll(() => page.evaluate(() => window.sfm.getProject()?.id ?? null), { timeout: 30_000 }).toBe(id);
    const after = await fingerprint(page);
    expect({ stored: after.stored, files: after.files, open: after.open }).toEqual({ stored: before.stored, files: before.files, open: before.open });
    // A new export works straight away.
    await openExport(page);
    await tick(page, ['sfm']);
    const s = await runSession(page, join(OUT, 'integrity', 'interrupted'), 'after-reload');
    expect(s.jobs.map((j) => j.status)).toEqual(['completed']);
    await validate(browser, 'sfm', s.files.get('sfm')!, source, before, join(OUT, 'integrity', 'interrupted', 'v-sfm'));
  });

  test('storage failure while exporting: plain-words failure, no hang, project unchanged; Retry works once storage is back', async ({ page, browser }) => {
    test.setTimeout(600_000);
    const source = await openSource(page);
    const before = await fingerprint(page);
    await openExport(page);
    await tick(page, ['html', 'sfm']);
    // The browser's storage starts failing: every read of stored files throws, as a full or broken disk does.
    await page.evaluate(() => {
      const w = window as unknown as { __expqaTx?: typeof IDBDatabase.prototype.transaction };
      w.__expqaTx = IDBDatabase.prototype.transaction;
      IDBDatabase.prototype.transaction = function (this: IDBDatabase, names: string | string[], ...rest: unknown[]) {
        const list = Array.isArray(names) ? names : [names];
        if (list.includes('files')) throw new DOMException('The disk is not answering.', 'UnknownError');
        return (w.__expqaTx as (...a: unknown[]) => IDBTransaction).call(this, names, ...rest);
      } as typeof IDBDatabase.prototype.transaction;
    });
    const dir = join(OUT, 'integrity', 'storage-failure');
    rmSync(dir, { recursive: true, force: true });
    mkdirSync(dir, { recursive: true });
    await page.getByTestId('export-go').click();
    // Either the jobs fail on their rows, or the session says why it could not start; never a hang.
    const never = <T,>() => new Promise<T>(() => undefined);
    const settled = await Promise.race([
      waitSettled(page, 120_000).catch(() => never<Awaited<ReturnType<typeof jobs>>>()),
      expect(page.getByTestId('export-done').or(page.getByTestId('export-error')).first())
        .toContainText(/\w/, { timeout: 120_000 })
        .then(() => jobs(page))
        .catch(() => never<Awaited<ReturnType<typeof jobs>>>()),
      new Promise<never>((_, fail) => setTimeout(() => fail(new Error('the export neither finished nor said why within 2 minutes (a hang)')), 125_000)),
    ]);
    // Let any job still running settle (a failed session leaves none running).
    await expect.poll(async () => (await jobs(page)).filter((j) => /^(waiting|preparing|exporting|packaging|validating)$/.test(j.status)).length, { timeout: 60_000 }).toBe(0);
    const text = await page.getByTestId('export-dialog').innerText();
    await page.evaluate(() => {
      const w = window as unknown as { __expqaTx?: typeof IDBDatabase.prototype.transaction };
      IDBDatabase.prototype.transaction = w.__expqaTx!;
    });
    record('integrity', { label: 'storage-failure', jobs: settled.map((j) => ({ format: j.format, status: j.status, text: j.text.slice(0, 200) })) });
    expect(text).not.toMatch(/TypeError|undefined|\bat\s+\w+\s*\(/);
    expect(await fingerprint(page)).toEqual(before);
    // Storage back: Retry failed exports finishes them. (A job that completed anyway must still be a whole, valid file:
    // the .sfm is checked below with every sound byte for byte.)
    // EXPQA-2: a session that could not start made no rows: it must have said why, and Export runs it again.
    if (settled.length === 0) await expect(page.getByTestId('export-error')).toContainText(/w/);
    if (settled.length === 0 || settled.some((j) => j.status !== 'completed')) {
      const retry = page.getByTestId('export-retry-failed');
      if (await retry.count()) await retry.click();
      else await page.getByTestId('export-go').click();
    }
    const again = await waitSettled(page);
    for (const j of again) expect(j.status, j.text).toBe('completed');
    const r = page.locator('[data-testid="export-job"][data-format="sfm"]');
    const [d] = await Promise.all([page.waitForEvent('download'), r.getByTestId('export-job-download').click()]);
    const file = join(dir, d.suggestedFilename());
    await d.saveAs(file);
    await validate(browser, 'sfm', file, source, before, join(dir, 'v-sfm'));
  });

  test('missing asset: a sound whose stored file is gone is named to the person, never silently left out', async ({ page }) => {
    test.setTimeout(300_000);
    const source = await openSource(page);
    const sound = (source.assets as { id: string; name: string; file?: string }[]).find((a) => a.name.startsWith('EXPQA Sound'))!;
    expect(sound).toBeTruthy();
    // Its stored file disappears (browser storage cleared in part).
    await page.evaluate(
      async ({ pid, key }) => {
        const db = await new Promise<IDBDatabase>((ok, fail) => {
          const r = indexedDB.open('simple-fps-maker');
          r.onsuccess = () => ok(r.result);
          r.onerror = () => fail(r.error);
        });
        await new Promise<void>((ok, fail) => {
          const tx = db.transaction('files', 'readwrite');
          tx.objectStore('files').delete(`${pid}/${key}`);
          tx.oncomplete = () => ok();
          tx.onerror = () => fail(tx.error);
        });
        db.close();
      },
      { pid: String(source.id), key: sound.file ?? sound.id },
    );
    await openExport(page);
    await tick(page, ['sfm', 'html']);
    const dir = join(OUT, 'integrity', 'missing-asset');
    rmSync(dir, { recursive: true, force: true });
    mkdirSync(dir, { recursive: true });
    const go = page.getByTestId('export-go');
    if (await go.isEnabled()) {
      await go.click();
      await waitSettled(page);
    }
    // The window names the sound (a problem before export, or the job's details / summary after).
    const details = page.getByTestId('export-job-details');
    for (let i = 0; i < (await details.count()); i++) await details.nth(i).click().catch(() => undefined);
    await expect(page.getByTestId('export-dialog')).toContainText(sound.name);
  });
});
