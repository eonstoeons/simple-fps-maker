/**
 * EXPQA driver for the Export window (test-id contract from EXPM, 2026-12-08) and the per-format file checks.
 * Shared by expqa-integrity, expqa-batch and expqa-stress. Held out: written from the owner's spec, not EXPM's tests.
 */
import { expect, type Browser, type Download, type Page } from '@playwright/test';
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { verifyApk } from '../../src/export/apk/apksign';
import { readZip } from '../../src/project/zip';
import { diffPaths, embeddedPackage, essentials, heapMB, OUT, playOffline, record, reopenSfm, richProject, sha, zipTree, type Fingerprint } from './expqa-lib';

export const FIXTURE = join(OUT, 'fixture', 'EXPQA Source.sfm');
export const ALL = ['html', 'windows', 'mac', 'linux', 'android', 'sfm', 'zip'] as const;
export type Format = (typeof ALL)[number];
export const RUNNING = /^(waiting|preparing|exporting|packaging|validating)$/;

export interface Job {
  format: string;
  status: string;
  file: string;
  text: string;
}

/** The rich source project, made once and kept as a .sfm (made by the toolbar's Backup), then imported per test. */
export async function ensureFixture(browser: Browser): Promise<void> {
  if (existsSync(FIXTURE)) return;
  const ctx = await browser.newContext({ acceptDownloads: true });
  const page = await ctx.newPage();
  await richProject(page, 'EXPQA Source');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.locator('[data-tip="Download a backup file of this project (.sfm)"]').click()]);
  mkdirSync(dirname(FIXTURE), { recursive: true });
  await dl.saveAs(FIXTURE);
  await ctx.close();
}

/** Open the source project in this (fresh) page: imported from the fixture, saved. Returns it as the editor holds it. */
export async function openSource(page: Page): Promise<Record<string, unknown>> {
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible({ timeout: 60_000 });
  const ok = await page.evaluate(async (b64) => {
    const id = await window.sfm.importBackup(b64);
    return id ? window.sfm.save() : false;
  }, readFileSync(FIXTURE).toString('base64'));
  expect(ok).toBe(true);
  await expect(page.getByTestId('editor')).toBeVisible();
  return (await page.evaluate(() => window.sfm.getProject())) as unknown as Record<string, unknown>;
}

export async function openExport(page: Page): Promise<void> {
  if (await page.getByTestId('export-dialog').isVisible()) return;
  await page.getByTestId('export-button').click();
  await expect(page.getByTestId('export-dialog')).toBeVisible();
}

export async function tick(page: Page, formats: readonly string[]): Promise<void> {
  await page.getByTestId('export-clear').click();
  for (const f of formats) await page.getByTestId(`export-format-${f}`).check();
  for (const f of ALL) await expect(page.getByTestId(`export-format-${f}`)).toBeChecked({ checked: formats.includes(f) });
}

export async function jobs(page: Page): Promise<Job[]> {
  return page.getByTestId('export-job').evaluateAll((rows) =>
    rows.map((r) => ({
      format: r.getAttribute('data-format') ?? '',
      status: r.getAttribute('data-status') ?? '',
      file: r.getAttribute('data-file') ?? '',
      text: (r as HTMLElement).innerText,
    })),
  );
}

export async function waitSettled(page: Page, timeout = 300_000): Promise<Job[]> {
  await expect(page.getByTestId('export-job').first()).toBeVisible({ timeout: 60_000 });
  await expect.poll(async () => (await jobs(page)).filter((j) => RUNNING.test(j.status)).length, { timeout, intervals: [500, 1000, 2000] }).toBe(0);
  return jobs(page);
}

/** Every download the page makes, saved under `dir`. */
export function downloads(page: Page, dir: string): { files: string[]; pending: Promise<void>[] } {
  const out = { files: [] as string[], pending: [] as Promise<void>[] };
  page.on('download', (d: Download) => {
    const file = join(dir, d.suggestedFilename());
    out.pending.push(d.saveAs(file).then(() => void out.files.push(file)));
  });
  return out;
}

/** Click Export Selected; wait for the session to settle; fetch each completed file (auto-download or the row's Download). */
export async function runSession(page: Page, dir: string, label: string): Promise<{ jobs: Job[]; files: Map<string, string>; ms: number; heap: number }> {
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const dl = downloads(page, dir);
  const t0 = Date.now();
  await page.getByTestId('export-go').click();
  const settled = await waitSettled(page);
  const ms = Date.now() - t0;
  const heap = await heapMB(page);
  await Promise.all(dl.pending);
  const done = settled.filter((j) => j.status === 'completed');
  if (done.length > 1 || dl.files.length === 0) {
    const rows = page.getByTestId('export-job');
    for (let i = 0; i < (await rows.count()); i++) {
      const row = rows.nth(i);
      if ((await row.getAttribute('data-status')) !== 'completed') continue;
      const name = (await row.getAttribute('data-file')) ?? '';
      if (dl.files.some((f) => f.endsWith(name))) continue;
      const [d] = await Promise.all([page.waitForEvent('download'), row.getByTestId('export-job-download').click()]);
      const file = join(dir, d.suggestedFilename());
      await d.saveAs(file);
      dl.files.push(file);
    }
  }
  await Promise.all(dl.pending);
  const files = new Map<string, string>();
  for (const j of done) {
    const f = dl.files.find((x) => x.endsWith(`${j.file}`) || x.endsWith(`\\${j.file}`) || x.endsWith(`/${j.file}`));
    if (f) files.set(j.format, f);
  }
  record('integrity', {
    label,
    ms,
    heapMB: heap,
    jobs: settled.map((j) => ({ format: j.format, status: j.status, file: j.file, bytes: files.get(j.format) ? statSync(files.get(j.format)!).size : null })),
  });
  return { jobs: settled, files, ms, heap };
}

/** A game page's embedded project: no signing key, no version history or recovery data. */
export async function checkEmbedded(html: Buffer, source: Record<string, unknown>): Promise<void> {
  const pkg = embeddedPackage(html);
  expect(pkg, 'the game data is inside the page').not.toBeNull();
  const zip = await readZip(new Uint8Array(pkg!));
  const proj = JSON.parse(new TextDecoder().decode(zip.get('project.json')!)) as Record<string, unknown> & { settings: { export: { signingKey?: unknown } } };
  expect(proj.settings.export.signingKey ?? null).toBeNull();
  const extra = Object.keys(proj).filter((k) => !(k in source));
  expect(extra, 'no keys the source project does not have (history, recovery, snapshots)').toEqual([]);
  // `version` (the project format version, which the source has and spec 3C requires) is not history: only `versions`.
  expect(Object.keys(proj).filter((k) => /^(versions|versionHistory|history|recovery|backups?|snapshots?|autosaves?)$/i.test(k))).toEqual([]);
  expect([...zip.keys()].filter((k) => /history|recover|autosave|snapshot/i.test(k))).toEqual([]);
  expect(essentials(proj).maps.map((m) => m.id)).toEqual(essentials(source).maps.map((m) => m.id));
}

/** Validate one finished file by its format, as a person would use it. */
export async function validate(browser: Browser, format: string, file: string, source: Record<string, unknown>, before: Fingerprint, dir: string): Promise<void> {
  const bytes = readFileSync(file);
  expect(bytes.length, `${format} is not empty`).toBeGreaterThan(1000);
  switch (format) {
    case 'html': {
      expect(bytes.subarray(0, 200).toString('latin1').toLowerCase()).toContain('<!doctype html');
      await checkEmbedded(bytes, source);
      const played = await playOffline(browser, file);
      expect(played.errors, 'no errors in the offline game').toEqual([]);
      expect(played.requests, 'no network requests').toEqual([]);
      expect(essentials(source).maps.map((m) => m.id)).toContain(played.level);
      break;
    }
    case 'sfm': {
      // Opens as an editable project in a new browser profile, with everything the source had.
      const r = await reopenSfm(browser, file);
      expect(r.ok, JSON.stringify(r.error)).toBe(true);
      expect(r.editable, 'can be edited and saved after opening').toBe(true);
      expect(essentials(r.project!)).toEqual(essentials(source));
      expect(diffPaths(source, r.project)).toEqual([]);
      // Own pictures and sounds, byte for byte.
      const zip = await readZip(new Uint8Array(bytes));
      const got: Record<string, string> = {};
      for (const [k, v] of zip) if (k.startsWith('assets/')) got[k.slice('assets/'.length)] = sha(v);
      expect(got).toEqual(before.files);
      break;
    }
    case 'zip': {
      const tree = await zipTree(file);
      record('integrity', { check: 'zip-tree', file, names: tree.names });
      expect(tree.junk, 'no temporary or junk files').toEqual([]);
      expect(tree.dirsOnly, 'no empty folders').toEqual([]);
      expect(tree.names.length).toBeGreaterThan(0);
      const files = tree.names.filter((n) => !n.endsWith('/'));
      for (const n of files) expect(tree.entries.get(n)!.length, `${n} is not empty`).toBeGreaterThan(0);
      // Extract to disk (as a person would) and check what is inside works.
      const into = join(dir, 'extracted');
      for (const n of files) {
        const to = join(into, ...n.split('/'));
        mkdirSync(dirname(to), { recursive: true });
        writeFileSync(to, tree.entries.get(n)!);
      }
      const sfms = files.filter((n) => n.toLowerCase().endsWith('.sfm'));
      const htmls = files.filter((n) => n.toLowerCase().endsWith('.html'));
      expect(sfms.length + htmls.length, 'a project or a game inside').toBeGreaterThan(0);
      expect(files.some((n) => /readme|export-information/i.test(n)), 'documentation inside').toBe(true);
      for (const n of sfms) await validate(browser, 'sfm', join(into, ...n.split('/')), source, before, join(dir, 'in-sfm'));
      for (const n of htmls) await validate(browser, 'html', join(into, ...n.split('/')), source, before, join(dir, 'in-html'));
      break;
    }
    case 'windows': {
      expect(bytes.subarray(0, 2).toString('latin1')).toBe('MZ');
      const r = await reopenSfm(browser, file);
      expect(r.ok, JSON.stringify(r.error)).toBe(true);
      expect(essentials(r.project!).campaigns).toEqual(essentials(source).campaigns);
      break;
    }
    case 'mac': {
      const tree = await zipTree(file);
      expect(tree.junk).toEqual([]);
      expect(tree.names.some((n) => /\.app\/Contents\/Info\.plist$/.test(n)), 'an .app bundle').toBe(true);
      expect(tree.names.filter((n) => /\.dmg$/i.test(n)), 'no file pretending to be a disk image').toEqual([]);
      const r = await reopenSfm(browser, file);
      expect(r.ok, JSON.stringify(r.error)).toBe(true);
      break;
    }
    case 'linux': {
      expect(bytes.subarray(0, 2).toString('latin1')).toBe('#!');
      const r = await reopenSfm(browser, file);
      expect(r.ok, JSON.stringify(r.error)).toBe(true);
      break;
    }
    case 'android': {
      if (file.endsWith('.apk')) expect((await verifyApk(new Uint8Array(bytes))).ok, 'APK signature verifies').toBe(true);
      const r = await reopenSfm(browser, file);
      expect(r.ok, JSON.stringify(r.error)).toBe(true);
      break;
    }
  }
}

