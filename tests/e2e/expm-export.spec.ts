/**
 * EXPM: the Multi-Format Export Manager through the real Export window: several formats in one session, the files
 * downloaded and checked from disk (the web page played offline, the .sfm reopened, the zip unpacked), a failed format
 * retried alone, cancel, batches of maps and a whole campaign, edits during an export never mixing in, and the project
 * never changed by exporting.
 */
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { listZip, readZip } from '../../src/project/zip';
import { collectErrors } from './helpers';

const OUT = resolve(process.env.SFM_EXPM_OUT ?? 'test-results/expm-exports');
const SHOTS = process.env.SFM_SHOTS ?? 'test-results/expm-shots';
const dec = (b?: Uint8Array) => new TextDecoder().decode(b);

/** Project data as an object (what a .sfm or a game holds is read the same way). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Data = any;

/**
 * An .sfm (or the package inside a game) read here in Node: readZip checks every file's checksum; the project and the
 * manifest are read as data. (package.ts needs the app's built-in art lists, so the full check runs in the app: importBackup.)
 */
async function openSfm(bytes: Uint8Array): Promise<{ z: Map<string, Uint8Array>; project: Data; manifest: Data }> {
  const z = await readZip(bytes);
  expect(z.has('project.json'), 'the project is inside').toBe(true);
  return { z, project: JSON.parse(dec(z.get('project.json'))), manifest: z.has('manifest.json') ? JSON.parse(dec(z.get('manifest.json'))) : null };
}

/** Project data to compare, cells left out (an .sfm packs them small; reopening it in the app compares them too). */
const noCells = (p: Data) => JSON.parse(JSON.stringify({ ...p, updatedAt: 0 }, (k, v) => (k === 'cells' ? null : v)));
/** The open project, to compare after reopening a copy of it (a copy has its own id, name and dates). */
const openProjectData = (page: Page) =>
  page.evaluate(() => JSON.parse(JSON.stringify({ ...window.sfm.getProject()!, id: 0, name: 0, createdAt: 0, updatedAt: 0 })));

/** A small finished game: a room, a start, a checkpoint, an exit, an intro, Persistent World Respawn, and a second map in a campaign. */
async function makeGame(page: Page, title: string): Promise<void> {
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await page.evaluate(async (t) => {
    const sfm = window.sfm;
    await sfm.newProject(t, 'empty');
    sfm.createRoom(4, 4, 20, 10);
    sfm.placePlayerStart(6, 8, 0);
    sfm.placeThing(12, 8, 'checkpoint');
    sfm.placeThing(20, 8, 'exit');
    const intro = sfm.story.addSequence('Intro', [{ title: 'Welcome', text: 'An exported game.' }]);
    sfm.story.setMapStory({ intro });
    sfm.setGameSettings({ checkpointRespawn: 'persistent' });
    const first = sfm.getProject()!.levels[0].id;
    const second = sfm.addMap('empty', 'Second Map');
    sfm.createRoom(4, 4, 14, 10);
    sfm.placePlayerStart(6, 8, 0);
    sfm.placeThing(14, 8, 'exit');
    sfm.setMapTypes(second, { campaign: true });
    sfm.setMapTypes(first, { campaign: true });
    const ep = sfm.story.addEpisode('Episode One', [first, second]);
    sfm.story.addCampaign('The Run', [ep]);
    await sfm.save();
  }, title);
  await expect(page.getByTestId('editor')).toBeVisible();
}

const projectText = (page: Page) => page.evaluate(() => JSON.stringify({ ...window.sfm.getProject()!, updatedAt: 0 }));

async function openExport(page: Page): Promise<void> {
  await page.getByTestId('export-button').click();
  await expect(page.getByTestId('export-dialog')).toBeVisible();
}

async function tick(page: Page, formats: string[]): Promise<void> {
  await page.getByTestId('export-clear').click();
  for (const f of formats) await page.getByTestId(`export-format-${f}`).check();
}

const results = (page: Page) => page.getByTestId('export-results');
const finished = (page: Page) => expect(results(page)).toHaveAttribute('data-busy', 'no', { timeout: 240_000 });
const jobsBy = (page: Page) =>
  page
    .getByTestId('export-job')
    .evaluateAll((els) =>
      els.map((e) => ({ format: e.getAttribute('data-format'), status: e.getAttribute('data-status'), file: e.getAttribute('data-file') })),
    );

async function downloadJob(page: Page, format: string, dir: string): Promise<string> {
  const row = page.locator(`[data-testid="export-job"][data-format="${format}"]`).first();
  const [d] = await Promise.all([page.waitForEvent('download'), row.getByTestId('export-job-download').click()]);
  const file = resolve(dir, d.suggestedFilename());
  await d.saveAs(file);
  return file;
}

test('HTML + SFM + ZIP in one session: every file checked, the web page plays offline, the project reopens, the zip unpacks, the project unchanged', async ({
  browser,
}) => {
  test.setTimeout(300_000);
  const dir = resolve(OUT, 'multi');
  mkdirSync(dir, { recursive: true });
  mkdirSync(SHOTS, { recursive: true });
  const ctx = await browser.newContext({ acceptDownloads: true });
  const page = await ctx.newPage();
  const errors = collectErrors(page);
  await makeGame(page, 'Night Shift Run');
  const before = await projectText(page);
  await openExport(page);
  // The list: every real format with a checkbox, .dmg unavailable with its reason.
  for (const f of ['html', 'windows', 'mac', 'linux', 'android', 'sfm', 'zip']) await expect(page.getByTestId(`export-format-${f}`)).toBeEnabled();
  await expect(page.getByTestId('export-format-dmg')).toBeDisabled();
  await expect(page.getByTestId('export-format-dmg-reason')).toContainText('only be made on a Mac');
  // Settings only for what is ticked.
  await tick(page, ['sfm']);
  await expect(page.getByTestId('export-settings-zip')).toHaveCount(0);
  await expect(page.getByTestId('export-settings-game')).toHaveCount(0);
  await tick(page, ['html', 'sfm', 'zip']);
  await expect(page.getByTestId('export-settings-zip')).toBeVisible();
  await page.getByTestId('export-zip-kind').selectOption('complete');
  await page.screenshot({ path: `${SHOTS}/01-formats.png` });
  // Double click: still one session.
  await page.getByTestId('export-go').dblclick();
  await finished(page);
  const jobs = await jobsBy(page);
  expect(jobs).toEqual([
    { format: 'html', status: 'completed', file: 'Night Shift Run.html' },
    { format: 'sfm', status: 'completed', file: 'Night Shift Run.sfm' },
    { format: 'zip', status: 'completed', file: 'Night Shift Run (package).zip' },
  ]);
  await expect(page.getByTestId('export-done')).toContainText('3 of 3 files made');
  await page.locator('[data-format="zip"]').getByTestId('export-job-details').click();
  await expect(page.locator('[data-format="zip"]').getByTestId('export-job-details')).toContainText('exactly the files planned');
  await page.screenshot({ path: `${SHOTS}/02-results.png` });
  // Exporting changed nothing.
  expect(await projectText(page)).toBe(before);
  expect(await page.evaluate(() => window.sfm.isDirty())).toBe(false);

  const html = await downloadJob(page, 'html', dir);
  const sfmFile = await downloadJob(page, 'sfm', dir);
  const zipFile = await downloadJob(page, 'zip', dir);
  const [all] = await Promise.all([page.waitForEvent('download'), page.getByTestId('export-download-all').click()]);
  const allFile = resolve(dir, all.suggestedFilename());
  await all.saveAs(allFile);
  expect(all.suggestedFilename()).toBe('Night Shift Run - all exports.zip');
  expect([...(await readZip(new Uint8Array(readFileSync(allFile)))).keys()].sort()).toEqual(
    ['Night Shift Run (package).zip', 'Night Shift Run.html', 'Night Shift Run.sfm'].sort(),
  );

  // The .sfm: a complete editable project.
  const back = await openSfm(new Uint8Array(readFileSync(sfmFile)));
  expect(back.manifest.formatVersion).toBe(2);
  expect(back.manifest.contents).toMatchObject({ maps: 2, checkpoints: 1, episodes: 1, campaigns: 1, sequences: 1, checkpointRespawn: 'persistent' });
  expect(back.project.settings.checkpointRespawn).toBe('persistent');
  expect(back.project.campaigns.map((c: Data) => c.name)).toEqual(['The Run']);
  expect(back.project.episodes[0].levels).toEqual(back.project.levels.map((l: Data) => l.id));
  expect(noCells(back.project)).toEqual(noCells(JSON.parse(before)));

  // The zip: one folder, only folders with something in them, the project and the game inside, and no strays.
  const zbytes = new Uint8Array(readFileSync(zipFile));
  const names = listZip(zbytes).map((e) => e.name);
  expect(names.every((n) => n.startsWith('Night Shift Run/'))).toBe(true);
  expect(names).toEqual(
    expect.arrayContaining([
      'Night Shift Run/Project/Night Shift Run.sfm',
      'Night Shift Run/Builds/Night Shift Run.html',
      'Night Shift Run/Documentation/README.txt',
      'Night Shift Run/Documentation/Export-Information.txt',
    ]),
  );
  expect(names.some((n) => /Windows|macOS|Assets\//.test(n))).toBe(false); // nothing ticked or owned for them
  const z = await readZip(zbytes);
  expect(Buffer.from(z.get('Night Shift Run/Project/Night Shift Run.sfm')!).equals(readFileSync(sfmFile))).toBe(true);
  expect(Buffer.from(z.get('Night Shift Run/Builds/Night Shift Run.html')!).equals(readFileSync(html))).toBe(true);
  expect(new TextDecoder().decode(z.get('Night Shift Run/Documentation/Export-Information.txt'))).toContain('Episode 1: Episode One');

  // The .sfm opens again as a project, through the app.
  const source = await openProjectData(page);
  await page.keyboard.press('Escape');
  const id = await page.evaluate(async (b64) => window.sfm.importBackup(b64), readFileSync(sfmFile).toString('base64'));
  expect(id).toBeTruthy();
  expect(await page.evaluate(() => window.sfm.lastError())).toBeNull();
  expect(await openProjectData(page)).toEqual(source); // every cell, thing and setting, as a copy

  // The web page is the game on its own, offline.
  const game = await ctx.newPage();
  const gameErrors = collectErrors(game);
  await ctx.setOffline(true);
  await game.goto(pathToFileURL(html).href);
  await expect(game.getByTestId('title-screen')).toBeVisible();
  // The game plays its campaign, so the title screen shows the campaign's name (as exported games always have).
  await expect(game.getByTestId('title-name')).toHaveText('The Run');
  await game.getByTestId('title-new').click();
  // The campaign's episode card, then the map's intro: the game runs from the file alone.
  await expect(game.getByTestId('episode-card-title')).toHaveText('Episode One');
  await game.getByTestId('episode-card-go').click();
  await expect(game.getByTestId('story-slide-title')).toHaveText('Welcome');
  expect(gameErrors).toEqual([]);
  await ctx.setOffline(false);
  expect(errors).toEqual([]);
  await ctx.close();
});

test('a failed format keeps the others, Retry makes only it, Cancel is safe, and the project is never changed', async ({ page }) => {
  test.setTimeout(300_000);
  const errors = collectErrors(page);
  await makeGame(page, 'Retry Test');
  const before = await projectText(page);
  await openExport(page);
  await tick(page, ['html', 'linux', 'sfm']);
  await page.evaluate(() => ((window as unknown as { __sfmExportTestFail: string[] }).__sfmExportTestFail = ['linux']));
  await page.getByTestId('export-go').click();
  await finished(page);
  expect((await jobsBy(page)).map((j) => j.status)).toEqual(['completed', 'failed', 'completed']);
  const linux = page.locator('[data-testid="export-job"][data-format="linux"]');
  await expect(linux.getByTestId('export-job-status')).toContainText('Forced failure for testing.');
  await expect(page.getByTestId('export-done')).toContainText('2 of 3 files made, 1 failed');
  // Retry only the failed one: the others are not made again.
  await page.evaluate(() => delete (window as unknown as { __sfmExportTestFail?: string[] }).__sfmExportTestFail);
  await page.getByTestId('export-retry-failed').click();
  await finished(page);
  expect((await jobsBy(page)).map((j) => j.status)).toEqual(['completed', 'completed', 'completed']);
  await linux.getByTestId('export-job-details').click();
  await expect(linux.getByTestId('export-job-details')).toContainText('attempt 2');
  await expect(page.locator('[data-format="html"]').getByTestId('export-job-details')).not.toContainText('attempt');
  await expect(linux.getByTestId('export-job-details')).toContainText('cannot run Linux programs');

  // Cancel: waiting and running jobs stop, finished files stay, nothing half-made is offered.
  await page.getByTestId('export-new').click();
  await tick(page, ['sfm', 'html', 'windows']);
  await page.evaluate(() => ((window as unknown as { __sfmExportTestDelay: number }).__sfmExportTestDelay = 400));
  await page.getByTestId('export-go').click();
  await expect(page.locator('[data-format="html"]')).not.toHaveAttribute('data-status', 'waiting');
  await page.getByTestId('export-cancel').click();
  await finished(page);
  const st = (await jobsBy(page)).map((j) => j.status);
  expect(st).toContain('cancelled');
  for (const j of await page.getByTestId('export-job').all())
    if ((await j.getAttribute('data-status')) !== 'completed') await expect(j.getByTestId('export-job-download')).toHaveCount(0);
  await page.evaluate(() => delete (window as unknown as { __sfmExportTestDelay?: number }).__sfmExportTestDelay);
  expect(await projectText(page)).toBe(before);
  expect(errors).toEqual([]);
});

test('batch: chosen maps each get their own files, a campaign stays whole and in order, and edits during an export never mix in', async ({ page }) => {
  test.setTimeout(300_000);
  const errors = collectErrors(page);
  await makeGame(page, 'Batch Test');
  const things = () => page.evaluate(() => window.sfm.getProject()!.levels[1].floors[0].things.length);
  const before = await things();
  await openExport(page);
  await tick(page, ['sfm', 'html']);
  await page.getByTestId('export-scope').selectOption('maps');
  await page.getByTestId('export-scope-all').click();
  // Slow each step down so an edit lands while it runs: the files keep the project as it was when Export was clicked.
  await page.evaluate(() => ((window as unknown as { __sfmExportTestDelay: number }).__sfmExportTestDelay = 150));
  await page.getByTestId('export-go').click();
  // The open map is the second one: a health pickup put on it while the export runs.
  await page.evaluate(() => window.sfm.placeThing(10, 8, 'pickup_health'));
  expect(await things()).toBe(before + 1);
  await finished(page);
  await page.evaluate(() => delete (window as unknown as { __sfmExportTestDelay?: number }).__sfmExportTestDelay);
  const jobs = await jobsBy(page);
  expect(jobs.map((j) => j.file)).toEqual([
    'Batch Test - 01 Map 1.html',
    'Batch Test - 01 Map 1.sfm',
    'Batch Test - 02 Second Map.html',
    'Batch Test - 02 Second Map.sfm',
  ]);
  expect(jobs.every((j) => j.status === 'completed')).toBe(true);
  const dir = resolve(OUT, 'batch');
  mkdirSync(dir, { recursive: true });
  const two = page.locator('[data-testid="export-job"][data-file="Batch Test - 02 Second Map.sfm"]');
  const [d] = await Promise.all([page.waitForEvent('download'), two.getByTestId('export-job-download').click()]);
  const f = resolve(dir, d.suggestedFilename());
  await d.saveAs(f);
  const one = await openSfm(new Uint8Array(readFileSync(f)));
  expect(one.project.levels.map((l: Data) => l.name)).toEqual(['Second Map']);
  expect(one.project.levels[0].floors[0].things.length).toBe(before); // as it was when Export was clicked
  expect(one.manifest.contents.maps).toBe(1);

  // The whole campaign: one game, its maps in order.
  await page.getByTestId('export-new').click();
  await page.getByTestId('export-scope').selectOption('campaigns');
  await page.getByTestId('export-scope-all').click();
  await tick(page, ['html']);
  await page.getByTestId('export-go').click();
  await finished(page);
  const cj = await jobsBy(page);
  expect(cj).toEqual([{ format: 'html', status: 'completed', file: 'Batch Test - The Run.html' }]);
  const html = resolve(dir, 'campaign.html');
  // One file: it downloads at once, as exports always have; it is also in the list.
  const [d2] = await Promise.all([page.waitForEvent('download'), page.locator('[data-format="html"]').getByTestId('export-job-download').click()]);
  await d2.saveAs(html);
  const text = readFileSync(html, 'utf8');
  const m = /<script[^>]*id="sfm-game"[^>]*data-play="([^"]+)"[^>]*>([^<]*)<\/script>/.exec(text)!;
  expect(m[1]).toMatch(/^campaign:/);
  const inner = await openSfm(new Uint8Array(Buffer.from(m[2], 'base64')));
  expect(inner.project.campaigns.map((c: Data) => c.name)).toEqual(['The Run']);
  expect(inner.project.episodes[0].levels.map((id: string) => inner.project.levels.find((l: Data) => l.id === id)!.name)).toEqual(['Map 1', 'Second Map']);
  expect(errors).toEqual([]);
});

test('the old way still works: one format, Export, it downloads and says Saved', async ({ page }) => {
  test.setTimeout(180_000);
  await makeGame(page, 'Old Way');
  await openExport(page);
  await page.getByTestId('export-platform-windows').click();
  await expect(page.getByTestId('export-format-windows')).toBeChecked();
  await expect(page.getByTestId('export-format-html')).not.toBeChecked();
  const [d] = await Promise.all([page.waitForEvent('download', { timeout: 120_000 }), page.getByTestId('export-go').click()]);
  expect(d.suggestedFilename()).toBe('Old Way.exe');
  await expect(page.getByTestId('export-done')).toContainText('Saved "Old Way.exe"');
  // Remembered next time (this browser), and Restore default brings back the web page only.
  await page.keyboard.press('Escape');
  await openExport(page);
  await expect(page.getByTestId('export-format-windows')).toBeChecked();
  await page.getByTestId('export-defaults').click();
  await expect(page.getByTestId('export-format-html')).toBeChecked();
  await expect(page.getByTestId('export-format-windows')).not.toBeChecked();
  await page.getByTestId('export-select-all').click();
  await expect(page.getByTestId('export-format-dmg')).not.toBeChecked();
  await expect(page.getByTestId('export-go')).toContainText('Export selected (7 files)');
});

test('several projects get the same formats, and the API runs the same session (a .dmg is refused with its reason)', async ({ page }) => {
  test.setTimeout(300_000);
  const errors = collectErrors(page);
  await makeGame(page, 'First Project');
  const firstId = await page.evaluate(() => window.sfm.getProject()!.id);
  await makeGameInPlace(page, 'Second Project');
  const list = await page.evaluate(() => window.sfm.exportFormatList());
  expect(list.filter((f) => f.available).map((f) => f.id)).toEqual(['html', 'windows', 'mac', 'linux', 'android', 'sfm', 'zip']);
  expect(list.find((f) => f.id === 'dmg')).toMatchObject({ available: false });
  expect(await page.evaluate(() => window.sfm.exportFormats({ formats: ['html', 'dmg'] }))).toBeNull();
  expect((await page.evaluate(() => window.sfm.lastError()))?.message).toMatch(/only be made on a Mac/);

  const r = await page.evaluate(
    async (ids) => window.sfm.exportFormats({ formats: ['sfm', 'html', 'zip'], scope: 'projects', ids, zip: { kind: 'editable' }, data: true }),
    [await page.evaluate(() => window.sfm.getProject()!.id), firstId],
  );
  expect(r).not.toBeNull();
  expect(r!.jobs.map((j) => [j.unit, j.format, j.status])).toEqual([
    ['Second Project', 'html', 'completed'],
    ['Second Project', 'sfm', 'completed'],
    ['Second Project', 'zip', 'completed'],
    ['First Project', 'html', 'completed'],
    ['First Project', 'sfm', 'completed'],
    ['First Project', 'zip', 'completed'],
  ]);
  // Sizes and times, for the record (EXPM report).
  console.log('EXPM timings', JSON.stringify(r!.jobs.map((j) => ({ unit: j.unit, format: j.format, bytes: j.bytes, ms: j.ms }))));
  const firstSfm = r!.jobs.find((j) => j.unit === 'First Project' && j.format === 'sfm')!;
  const back = await openSfm(new Uint8Array(Buffer.from(firstSfm.base64!, 'base64')));
  expect(back.project.name).toBe('First Project');
  expect(back.project.levels.length).toBe(2);
  const z = listZip(new Uint8Array(Buffer.from(r!.jobs[2].base64!, 'base64'))).map((e) => e.name);
  expect(z.some((n) => n.includes('/Builds/'))).toBe(false); // an editable package has no builds
  expect(z).toContain('Second Project/Documentation/Built-in pictures and sounds.txt');
  // The Export window shows the same session.
  await openExport(page);
  await expect(page.getByTestId('export-job')).toHaveCount(6);
  expect(errors).toEqual([]);
});

test('Select all: every format in one session, each completed and checked, the games inside all the same', async ({ page }) => {
  test.setTimeout(420_000);
  const errors = collectErrors(page);
  await makeGame(page, 'Every Format');
  const before = await projectText(page);
  await openExport(page);
  await page.getByTestId('export-select-all').click();
  await expect(page.getByTestId('export-settings-android')).toBeVisible();
  await page.getByTestId('export-go').click();
  await finished(page);
  const jobs = await jobsBy(page);
  expect(jobs.map((j) => [j.format, j.status, j.file])).toEqual([
    ['html', 'completed', 'Every Format.html'],
    ['windows', 'completed', 'Every Format.exe'],
    ['mac', 'completed', 'Every Format (Mac).zip'],
    ['linux', 'completed', 'Every Format.sh'],
    ['android', 'completed', 'Every Format.apk'],
    ['sfm', 'completed', 'Every Format.sfm'],
    ['zip', 'completed', 'Every Format (package).zip'],
  ]);
  for (const f of ['windows', 'mac', 'linux', 'android'])
    await expect(page.locator(`[data-format="${f}"]`).getByTestId('export-job-details')).toContainText('byte for byte');
  // The first Android app export keeps its signing key in the project: the one change exporting may make.
  const after = JSON.parse(await projectText(page));
  const want = JSON.parse(before);
  expect(after.settings.export.signingKey).toBeTruthy();
  delete after.settings.export.signingKey;
  delete want.settings.export.signingKey;
  expect(after).toEqual(want);
  // Sizes and times, for the record (EXPM report).
  const rows = await page.getByTestId('export-job').evaluateAll((els) =>
    els.map((e) => [e.getAttribute('data-file'), e.querySelector('[data-testid="export-job-status"]')?.textContent, /Took [\d.]+ s/.exec(e.textContent ?? '')?.[0]]),
  );
  console.log('EXPM select-all', JSON.stringify(rows));
  expect(errors).toEqual([]);
});

/** makeGame without going back to the home page (a second project in the same tab). */
async function makeGameInPlace(page: Page, title: string): Promise<void> {
  await page.evaluate(async (t) => {
    const sfm = window.sfm;
    await sfm.newProject(t, 'empty');
    sfm.createRoom(4, 4, 20, 10);
    sfm.placePlayerStart(6, 8, 0);
    sfm.placeThing(20, 8, 'exit');
    await sfm.save();
  }, title);
}
