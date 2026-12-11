/**
 * EXPQA stress and performance (owner spec Phase 10, acceptance 14). Each test is one resumable slice of at most
 * ~10 minutes (run one at a time with -g through runheavy). Real numbers go to .agents/expqa/out/stress.jsonl:
 * time per session, JS heap before / after (after a forced garbage collection), file sizes, the longest freeze of the
 * editor's main thread while exporting.
 *
 * Thresholds, fixed before any run (never loosened afterwards):
 * - every ticked format completes and its files are valid (as in expqa-integrity);
 * - the source project is unchanged;
 * - repeated sessions: heap after the 5th session at most 150 MB above heap after the 1st (temporary files released);
 * - responsiveness: no single main-thread freeze longer than 5 s during an export.
 */
import { expect, test, type Page } from '@playwright/test';
import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { ensureFixture, openExport, openSource, runSession, tick, validate, type Format } from './expqa-driver';
import { fingerprint, OUT, record, richProject } from './expqa-lib';
// EXPQA-3: not src/project/sfm, whose project checks load the asset lists (.json); Node 26 refuses those imports without
// an import attribute, and Playwright then loads no spec at all. The package is read with the app's own zip reader instead.
import { readZip } from '../../src/project/zip';

test.use({ launchOptions: { args: ['--js-flags=--expose-gc'] } });

async function gcHeap(page: Page): Promise<number> {
  return page.evaluate(async () => {
    const g = (window as unknown as { gc?: () => void }).gc;
    for (let i = 0; i < 3; i++) {
      g?.();
      await new Promise((r) => setTimeout(r, 100));
    }
    return Math.round(((performance as unknown as { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize ?? 0) / 1048576);
  });
}

/** Start counting main-thread freezes (gaps between animation frames). */
async function watchFreezes(page: Page): Promise<void> {
  await page.evaluate(() => {
    const w = window as unknown as { __expqaGap: number; __expqaStop: boolean };
    w.__expqaGap = 0;
    w.__expqaStop = false;
    let last = performance.now();
    const tickFn = (t: number) => {
      w.__expqaGap = Math.max(w.__expqaGap, t - last);
      last = t;
      if (!w.__expqaStop) requestAnimationFrame(tickFn);
    };
    requestAnimationFrame(tickFn);
  });
}
const longestFreeze = (page: Page) =>
  page.evaluate(() => {
    const w = window as unknown as { __expqaGap: number; __expqaStop: boolean };
    w.__expqaStop = true;
    return Math.round(w.__expqaGap);
  });

/** One measured session on the open project: tick, export, validate every file, source unchanged. */
async function measured(page: Page, browser: import('@playwright/test').Browser, formats: Format[], label: string, extra: Record<string, unknown> = {}) {
  const source = (await page.evaluate(() => window.sfm.getProject())) as unknown as Record<string, unknown>;
  const before = await fingerprint(page);
  const heap0 = await gcHeap(page);
  await openExport(page);
  await tick(page, formats);
  await watchFreezes(page);
  const s = await runSession(page, join(OUT, 'stress', label), label);
  const freeze = await longestFreeze(page);
  const heap1 = await gcHeap(page);
  const sizes = Object.fromEntries([...s.files].map(([f, file]) => [f, statSync(file).size]));
  record('stress', { label, ms: s.ms, heapBeforeMB: heap0, heapPeakishMB: s.heap, heapAfterGcMB: heap1, longestFreezeMs: freeze, sizes, ...extra });
  for (const j of s.jobs) expect(j.status, `${j.format}: ${j.text}`).toBe('completed');
  expect(await fingerprint(page)).toEqual(before);
  for (const [f, file] of s.files) await validate(browser, f, file, source, before, join(OUT, 'stress', label, `v-${f}`));
  return { ...s, freeze, heap0, heap1 };
}

test.describe('EXPQA stress', () => {
  test('large maps: two large campaign maps, html + sfm + zip + windows', async ({ page, browser }) => {
    test.setTimeout(600_000);
    const t0 = Date.now();
    await richProject(page, 'EXPQA Large Maps', { campaignMaps: 2, size: 'large', horde: 0, deathmatch: 0 });
    const cells = await page.evaluate(() => window.sfm.getProject()!.levels.reduce((s, l) => s + l.floors.length * l.width * l.height, 0));
    const r = await measured(page, browser, ['html', 'sfm', 'zip', 'windows'], 'large-maps', { buildMs: Date.now() - t0, cells });
    expect(r.freeze).toBeLessThanOrEqual(5000);
  });

  test('large campaign: twelve maps, html + sfm + zip', async ({ page, browser }) => {
    test.setTimeout(600_000);
    const t0 = Date.now();
    await richProject(page, 'EXPQA Big Campaign', { campaignMaps: 12, size: 'small', horde: 1, deathmatch: 1 });
    const maps = await page.evaluate(() => window.sfm.getProject()!.levels.length);
    const r = await measured(page, browser, ['html', 'sfm', 'zip'], 'large-campaign', { buildMs: Date.now() - t0, maps });
    expect(r.freeze).toBeLessThanOrEqual(5000);
  });

  test('big audio set: eight 2-minute sounds (about 15 MB), html + sfm + zip', async ({ page, browser }) => {
    test.setTimeout(600_000);
    const t0 = Date.now();
    await richProject(page, 'EXPQA Big Audio', { campaignMaps: 1, size: 'small', horde: 0, deathmatch: 0, sounds: 8, soundSeconds: 120 });
    const audio = await page.evaluate(() => window.sfm.sounds().filter((a) => !a.recipe).length);
    expect(audio).toBe(8);
    const r = await measured(page, browser, ['html', 'sfm', 'zip'], 'big-audio', { buildMs: Date.now() - t0, audio });
    // The .sfm carries every sound whole (about 1.9 MB each). The file deflates them (d82f689), and these test tones
    // pack down to almost nothing, so its size says nothing: read it back instead (AUD-7; src/project/sfm-sounds.test.ts).
    // Read the way src/project/package.ts readPackage does: project.json, and each stored file at assets/<file or id>.
    const zip = await readZip(new Uint8Array(readFileSync(r.files.get('sfm')!)));
    const projectKey = [...zip.keys()].find((k) => k === 'project.json' || k.endsWith('/project.json'));
    expect(projectKey, 'project.json in the .sfm').toBeTruthy();
    const prefix = projectKey!.slice(0, -'project.json'.length);
    type Asset = { kind: string; recipe?: unknown; file?: string; id: string; name: string };
    const project = JSON.parse(new TextDecoder().decode(zip.get(projectKey!)!)) as { assets: Asset[] };
    const sounds = project.assets.filter((a) => a.kind === 'sound' && !a.recipe);
    expect(sounds).toHaveLength(8);
    for (const a of sounds) expect(zip.get(`${prefix}assets/${a.file ?? a.id}`)?.length ?? 0, a.name).toBeGreaterThan(1_500_000);
    expect(r.freeze).toBeLessThanOrEqual(5000);
  });

  test('repeated sessions: five html + sfm + zip sessions in a row release their memory', async ({ page, browser }) => {
    test.setTimeout(600_000);
    await ensureFixture(browser);
    await openSource(page);
    const heaps: number[] = [];
    for (let i = 1; i <= 5; i++) {
      const r = await measured(page, browser, ['html', 'sfm', 'zip'], `repeat-${i}`);
      heaps.push(r.heap1);
      expect(r.freeze).toBeLessThanOrEqual(5000);
    }
    record('stress', { label: 'repeat-summary', heapsAfterGcMB: heaps });
    expect(heaps[4] - heaps[0], `heap after each session: ${heaps.join(', ')} MB`).toBeLessThanOrEqual(150);
  });
});
