/**
 * EXPQA held-out batch tests (owner spec Phase 7, 12): selected maps × formats in one session with unambiguous
 * names (also two maps with the SAME name), a whole campaign kept whole and in order, a game pack, Download all as one
 * zip holding exactly the files, byte for byte. Driven through the Export window (EXPM's test-id contract).
 */
import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { readZip } from '../../src/project/zip';
import { ensureFixture, openExport, openSource, runSession, tick, validate } from './expqa-driver';
import { embeddedPackage, essentials, fingerprint, OUT, playOffline, reopenSfm, sha, storedHash, zipTree } from './expqa-lib';

interface Src {
  levels: { id: string; name: string }[];
  campaigns: { id: string; name: string; episodes: string[] }[];
  episodes: { id: string; levels: string[] }[];
  packs?: { id?: string; packId?: string }[];
  settings: { title?: string };
  name: string;
}

const campaignMaps = (p: Src) => p.campaigns[0].episodes.flatMap((e) => p.episodes.find((x) => x.id === e)!.levels);

async function scope(page: Page, value: string): Promise<void> {
  await page.getByTestId('export-scope').selectOption(value);
}

test.describe('EXPQA batch', () => {
  test.beforeAll(async ({ browser }) => {
    test.setTimeout(300_000);
    await ensureFixture(browser);
  });

  test('selected maps × three formats: one session, a file per map and format, names never collide (even two maps with one name)', async ({
    page,
    browser,
  }) => {
    test.setTimeout(600_000);
    await openSource(page);
    // Two more maps with the same name, to force a name collision.
    await page.evaluate(() => {
      window.sfm.addMap('starter-room', 'Twin');
      window.sfm.addMap('starter-room', 'Twin');
    });
    const p = (await page.evaluate(() => window.sfm.getProject())) as unknown as Src & Record<string, unknown>;
    const before = await fingerprint(page);
    const twins = p.levels.filter((l) => l.name === 'Twin').map((l) => l.id);
    expect(twins.length).toBe(2);
    const picked = [campaignMaps(p)[0], ...twins];
    await openExport(page);
    await scope(page, 'maps');
    for (const id of picked) await page.getByTestId(`export-scope-map-${id}`).check();
    await tick(page, ['html', 'sfm', 'zip']);
    const dir = join(OUT, 'batch', 'maps');
    const s = await runSession(page, dir, 'batch-maps');
    expect(s.jobs.length, JSON.stringify(s.jobs)).toBe(9);
    for (const j of s.jobs) expect(j.status, `${j.format} ${j.file}: ${j.text}`).toBe('completed');
    const names = s.jobs.map((j) => j.file);
    expect(new Set(names).size, `names: ${names.join(' | ')}`).toBe(9);
    // Each file is named after its map (spec 7: Map-01.html, Map-01.sfm, ...).
    for (const id of picked) {
      const name = p.levels.find((l) => l.id === id)!.name;
      expect(names.filter((n) => n.includes(name)).length, `files for "${name}"`).toBeGreaterThanOrEqual(3);
    }
    // Every file: fetch it, then each web page plays its own map offline and each .sfm opens holding its map.
    const rows = page.getByTestId('export-job');
    const got: { format: string; file: string }[] = [];
    for (let i = 0; i < (await rows.count()); i++) {
      const row = rows.nth(i);
      const [d] = await Promise.all([page.waitForEvent('download'), row.getByTestId('export-job-download').click()]);
      const file = join(dir, 'each', d.suggestedFilename());
      await d.saveAs(file);
      got.push({ format: (await row.getAttribute('data-format'))!, file });
    }
    expect(new Set(got.map((g) => g.file)).size, 'no download overwrote another').toBe(9);
    const htmlMaps: string[] = [];
    for (const g of got.filter((x) => x.format === 'html')) {
      const played = await playOffline(browser, g.file);
      expect(played.errors).toEqual([]);
      htmlMaps.push(played.level!);
    }
    expect(htmlMaps.sort()).toEqual([...picked].sort());
    for (const g of got.filter((x) => x.format === 'sfm')) {
      const r = await reopenSfm(browser, g.file);
      expect(r.ok, JSON.stringify(r.error)).toBe(true);
      expect(r.editable).toBe(true);
      const ids = essentials(r.project!).maps.map((m) => m.id);
      expect(ids.some((id) => picked.includes(id)), `${g.file} holds one of the picked maps`).toBe(true);
    }
    for (const g of got.filter((x) => x.format === 'zip')) {
      const t = await zipTree(g.file);
      expect(t.junk).toEqual([]);
      expect(t.dirsOnly).toEqual([]);
    }

    // Download all: one zip with every file, byte for byte, no extra or junk files.
    const [all] = await Promise.all([page.waitForEvent('download'), page.getByTestId('export-download-all').click()]);
    const allFile = join(dir, all.suggestedFilename());
    await all.saveAs(allFile);
    const title = String(p.settings.title || p.name);
    // Named "all exports" since d82f689 (as expm-export.spec.ts expects).
    expect(all.suggestedFilename()).toBe(`${title} - all exports.zip`);
    const t = await zipTree(allFile);
    expect(t.junk).toEqual([]);
    const inside = t.names.filter((n) => !n.endsWith('/'));
    expect(inside.length).toBe(9);
    const want = new Map(got.map((g) => [sha(readFileSync(g.file)), g.file]));
    for (const n of inside) expect(want.has(sha(t.entries.get(n)!)), `${n} is one of the files, unchanged`).toBe(true);
    expect(await fingerprint(page)).toEqual(before);
  });

  test('whole campaign: one game, not split; maps and episodes in order; the .sfm keeps the campaign', async ({ page, browser }) => {
    test.setTimeout(600_000);
    const source = await openSource(page);
    const p = source as unknown as Src;
    const before = await fingerprint(page);
    await openExport(page);
    await scope(page, 'campaigns');
    await page.getByTestId(`export-scope-campaign-${p.campaigns[0].id}`).check();
    await tick(page, ['html', 'sfm']);
    const dir = join(OUT, 'batch', 'campaign');
    const s = await runSession(page, dir, 'batch-campaign');
    expect(s.jobs.length, 'one file per format, the campaign is not split into maps').toBe(2);
    for (const j of s.jobs) expect(j.status, j.text).toBe('completed');
    const html = s.files.get('html')!;
    const inner = await readZip(new Uint8Array(embeddedPackage(readFileSync(html))!));
    const proj = JSON.parse(new TextDecoder().decode(inner.get('project.json')!)) as Src;
    expect(campaignMaps(proj)).toEqual(campaignMaps(p));
    const played = await playOffline(browser, html);
    expect(played.level).toBe(campaignMaps(p)[0]);
    const r = await reopenSfm(browser, s.files.get('sfm')!);
    expect(r.ok, JSON.stringify(r.error)).toBe(true);
    const e = essentials(r.project!);
    expect(e.campaigns.find((c) => c.id === p.campaigns[0].id)).toEqual({ id: p.campaigns[0].id, episodes: p.campaigns[0].episodes });
    expect(campaignMaps(r.project as unknown as Src)).toEqual(campaignMaps(p));
    expect(await fingerprint(page)).toEqual(before);
  });

  test('game pack: the pack exports whole in html + sfm, and both open', async ({ page, browser }) => {
    test.setTimeout(600_000);
    const source = await openSource(page);
    const before = await fingerprint(page);
    await openExport(page);
    await scope(page, 'packs');
    const pk = (source as unknown as Src).packs![0];
    await page.getByTestId(`export-scope-pack-${pk.id ?? pk.packId}`).check();
    await tick(page, ['html', 'sfm']);
    const dir = join(OUT, 'batch', 'pack');
    const s = await runSession(page, dir, 'batch-pack');
    expect(s.jobs.length, 'one pack, two formats: two files').toBe(2);
    for (const j of s.jobs) expect(j.status, j.text).toBe('completed');
    await validate(browser, 'html', s.files.get('html')!, source, before, join(dir, 'v-html'));
    const r = await reopenSfm(browser, s.files.get('sfm')!);
    expect(r.ok, JSON.stringify(r.error)).toBe(true);
    expect(essentials(r.project!).packs).toBe(1);
    expect(await fingerprint(page)).toEqual(before);
  });
  test('several projects (two with the same name): a .sfm and a zip each, named apart, each its own project; neither project changed', async ({
    page,
    browser,
  }) => {
    test.setTimeout(600_000);
    // A second project with the very same name, then the source open again.
    await openSource(page);
    const srcId = await page.evaluate(() => window.sfm.getProject()!.id);
    const srcName = await page.evaluate(() => window.sfm.getProject()!.name);
    const otherId = await page.evaluate(async (name) => {
      await window.sfm.newProject(name, 'starter-room');
      window.sfm.placeThing(12, 8, 'exit');
      await window.sfm.save();
      return window.sfm.getProject()!.id;
    }, srcName);
    await page.evaluate((id) => window.sfm.openProject(id), srcId);
    await expect.poll(() => page.evaluate(() => window.sfm.getProject()?.id)).toBe(srcId);
    const other = (await page.evaluate(async (id) => {
      // The other project as stored, for comparing what its .sfm holds.
      const list = window.sfm.listProjects();
      return list.find((x) => x.id === id) ?? null;
    }, otherId)) as unknown as { name: string } | null;
    expect(other?.name).toBe(srcName);
    const hashes = { src: await storedHash(page, srcId), other: await storedHash(page, otherId) };
    await openExport(page);
    await scope(page, 'projects');
    await page.getByTestId(`export-scope-project-${srcId}`).check();
    await page.getByTestId(`export-scope-project-${otherId}`).check();
    await tick(page, ['sfm', 'zip']);
    const dir = join(OUT, 'batch', 'projects');
    const s = await runSession(page, dir, 'batch-projects');
    expect(s.jobs.length, JSON.stringify(s.jobs)).toBe(4);
    for (const j of s.jobs) expect(j.status, `${j.format} ${j.file}: ${j.text}`).toBe('completed');
    const names = s.jobs.map((j) => j.file);
    expect(new Set(names).size, `names: ${names.join(' | ')}`).toBe(4);
    // Each .sfm is one of the two projects, whole: one holds the source's maps, the other the starter room.
    const rows = page.getByTestId('export-job');
    const opened: string[] = [];
    for (let i = 0; i < (await rows.count()); i++) {
      const row = rows.nth(i);
      if ((await row.getAttribute('data-format')) !== 'sfm') continue;
      const [d] = await Promise.all([page.waitForEvent('download'), row.getByTestId('export-job-download').click()]);
      const file = join(dir, 'each', d.suggestedFilename());
      await d.saveAs(file);
      const r = await reopenSfm(browser, file);
      expect(r.ok, JSON.stringify(r.error)).toBe(true);
      expect(r.editable).toBe(true);
      opened.push(String((r.project as { id: string }).id));
    }
    expect(opened.sort()).toEqual([srcId, otherId].sort());
    expect(await storedHash(page, srcId)).toEqual(hashes.src);
    expect(await storedHash(page, otherId)).toEqual(hashes.other);
  });
});
