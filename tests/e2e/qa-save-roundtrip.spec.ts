/**
 * QSV (QA, area H): a project that uses every recent feature survives Save → close → reopen, and a backup file →
 * Import, with the real mouse where the owner clicks; older projects (tests/fixtures/legacy) open unchanged and
 * their maps count as every type.
 */
import { expect, test, type Page } from '@playwright/test';
import { readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Project } from '../../src/project/types';
import { readZip } from '../../src/project/zip';
import { collectErrors, newProject, openTab } from './helpers';
import { buildRich, fileBytes, inside, thumbDrawn, toHome } from './qa-save-helpers';

const backup = async (page: Page) => {
  const f = await page.evaluate(() => window.sfm.backupFile());
  return inside(new Uint8Array(Buffer.from(f.base64, 'base64')));
};
/** Home → Import project → choose the file (the file chooser the button opens). */
async function chooseImport(page: Page, path: string): Promise<void> {
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.getByTestId('import-project').click()]);
  await chooser.setFiles(path);
}
/** A project without what a copy changes (its id, name and times). */
const content = (p: Project) => ({ ...p, id: '', name: '', createdAt: 0, updatedAt: 0 });

test('a project with every recent feature: Save, close, reopen, and a backup file imported back', async ({ page }, info) => {
  test.setTimeout(240_000);
  const errors = collectErrors(page);
  await page.goto('/');
  await newProject(page, 'QSV Rich', 'starter-room');
  const rich = await buildRich(page);
  // Save with the mouse.
  await page.getByTestId('save-button').click();
  await expect(page.getByTestId('save-status')).toHaveText('All changes saved');
  const before = await page.evaluate(() => window.sfm.getProject()!);
  const file1 = await backup(page);

  // What was built is really there (so the comparison below compares something).
  const c1 = before.levels.find((l) => l.id === rich.maps.c1)!;
  const things = c1.floors.flatMap((f) => f.things);
  // (Numbered by the way through, Block 7: the one at (25,27) is off the way, by the start, so it is 1. DQA-27.)
  expect(
    things
      .filter((t) => t.type === 'checkpoint')
      .map((t) => Number(t.props.order))
      .sort((a, b) => a - b),
  ).toEqual([1, 2]);
  expect(c1.floors.length).toBe(2);
  const stairs = c1.floors[0].cells.filter((c) => typeof c.stairs === 'number');
  expect(stairs.length).toBeGreaterThan(3);
  expect(c1.story.events.map((e) => e.name)).toContain('QSV hello');
  expect(c1.environment.music).toBe(rich.tune);
  expect(before.levels.map((l) => [l.name, l.modes])).toEqual([
    ['Map 1', { campaign: true, coop: true, deathmatch: false, team: false, horde: false }],
    ['Courtyard', { campaign: true, coop: true, deathmatch: false, team: false, horde: false }],
    ['Tower', { campaign: true, coop: true, deathmatch: false, team: false, horde: false }],
    ['Cellar', { campaign: true, coop: true, deathmatch: false, team: false, horde: false }],
    ['Coop Yard', { campaign: false, coop: true, deathmatch: false, team: false, horde: false }],
    ['The Pit', { campaign: false, coop: false, deathmatch: false, team: false, horde: true }],
    ['Arena', { campaign: false, coop: false, deathmatch: true, team: true, horde: false }],
  ]);
  expect(before.campaigns.map((c) => [c.name, c.episodes.length])).toEqual([
    ['Campaign A', 2],
    ['Campaign B', 1],
  ]);
  expect(before.settings.multiplayer.deathmatch).toMatchObject({
    fragLimit: 7,
    timeLimit: 4,
    spawnProtection: 1,
    startWith: 'pistol',
    powerups: false,
    tie: 'draw',
  });
  expect(before.settings.multiplayer.horde).toMatchObject({ waves: 4, refill: 'all', toughen: 25, lives: 3, revive: false });
  expect(before.settings.export.presets?.map((p) => p.name)).toEqual(['QSV demo']);
  expect(before.assets.map((a) => a.name).sort()).toEqual(['QSV Lamp', 'QSV Moss', 'QSV Tiles', 'QSV Tune']);
  // Own art files are in the backup.
  for (const a of before.assets.filter((x) => x.kind !== 'music')) expect(file1.files.has(a.file ?? a.id), a.name).toBe(true);

  // Close the project (Open → the projects list), close the page, open it again and click the project.
  await toHome(page);
  await page.reload();
  await expect(page.getByTestId('home')).toBeVisible();
  await page.getByRole('button', { name: 'Open QSV Rich' }).click();
  await expect(page.getByTestId('editor')).toBeVisible();
  const after = await page.evaluate(() => window.sfm.getProject()!);
  expect(after).toEqual(before);
  // Byte for byte: the reopened project writes the same file (TDY-9).
  const file2 = await backup(page);
  expect(file2.text).toBe(file1.text);
  expect([...file2.files.keys()].sort()).toEqual([...file1.files.keys()].sort());
  for (const [k, v] of file1.files) expect(Buffer.compare(Buffer.from(file2.files.get(k)!), Buffer.from(v)), k).toBe(0);
  // Nothing to save after opening.
  expect(await page.evaluate(() => window.sfm.isDirty())).toBe(false);
  // Own art: thumbnails drawn after reopening.
  await openTab(page, 'library');
  for (const id of [rich.tex, rich.floorTex, rich.spr]) {
    const img = page.getByTestId(`art-${id}`).locator('img, canvas').first();
    await expect(img).toBeVisible();
    await expect.poll(() => thumbDrawn(img)).toBe(true);
  }
  await page.getByTestId('library').screenshot({ path: info.outputPath('library-after-reopen.png') });

  // A backup file (the projects list's download button), imported back with the mouse as a copy.
  await toHome(page);
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByTestId('export-project').click()]);
  expect(download.suggestedFilename()).toBe('QSV Rich.sfm');
  const sfmPath = info.outputPath('QSV Rich.sfm');
  await download.saveAs(sfmPath);
  const fromDisk = await inside(fileBytes(sfmPath));
  expect(fromDisk.text).toBe(file1.text);
  await chooseImport(page, sfmPath);
  await expect(page.getByTestId('import-conflict-dialog')).toBeVisible();
  await page.getByTestId('import-copy').click();
  await expect(page.getByTestId('editor')).toBeVisible();
  await expect(page.getByText('Imported with repairs')).toHaveCount(0);
  const copy = await page.evaluate(() => window.sfm.getProject()!);
  expect(copy.name).toBe('QSV Rich (imported)');
  expect(copy.id).not.toBe(before.id);
  expect(content(copy)).toEqual(content(before));
  // The copy's own files are there (pictures drawn), and it saves and reopens the same.
  const file3 = await backup(page);
  for (const [k, v] of file1.files) expect(Buffer.compare(Buffer.from(file3.files.get(k)!), Buffer.from(v)), k).toBe(0);
  expect(await page.evaluate(() => window.sfm.save())).toBe(true);
  await page.reload();
  // The app opens the last project by itself.
  await expect.poll(() => page.evaluate(() => window.sfm.getProject()?.id ?? null), { timeout: 30_000 }).toBe(copy.id);
  await expect(page.getByTestId('editor')).toBeVisible();
  const copy2 = await page.evaluate(() => window.sfm.getProject()!);
  expect(copy2.id).toBe(copy.id);
  expect(content(copy2)).toEqual(content(before));

  // Import the backup again, replacing the original (closed): the same project as saved.
  await toHome(page);
  await chooseImport(page, sfmPath);
  await expect(page.getByTestId('import-conflict-dialog')).toBeVisible();
  await page.getByTestId('import-replace').click();
  await expect(page.getByTestId('import-conflict-dialog')).toBeHidden();
  // It opens straight away.
  await expect(page.getByTestId('editor')).toBeVisible();
  const replaced = await page.evaluate(() => window.sfm.getProject()!);
  expect({ ...replaced, updatedAt: 0 }).toEqual({ ...before, updatedAt: 0 });
  expect(errors).toEqual([]);
});

// ---------------------------------------------------------------- older projects

const LEGACY = readdirSync(resolve('tests/fixtures/legacy')).filter((f) => f.endsWith('.sfm'));

for (const name of LEGACY)
  test(`an older project (${name}) opens unchanged, every map is every type, and it saves and reopens the same`, async ({ page }) => {
    test.setTimeout(90_000);
    const errors = collectErrors(page);
    const path = resolve('tests/fixtures/legacy', name);
    const zip = await readZip(fileBytes(path));
    const raw = JSON.parse(new TextDecoder().decode(zip.get('project.json')!));
    await page.goto('/');
    await expect(page.getByTestId('home')).toBeVisible();
    await chooseImport(page, path);
    await expect(page.getByTestId('editor')).toBeVisible();
    // old.sfm has one broken object on purpose: it is said plainly; the others need nothing.
    const notice = page.getByTestId('notice-dialog');
    await page.waitForTimeout(300);
    if (await notice.isVisible()) {
      await expect(notice).toContainText(/Imported with repairs/i);
      await notice.getByRole('button').last().click();
    }
    const p = await page.evaluate(() => window.sfm.getProject()!);
    expect(p.levels.map((l) => [l.id, l.name])).toEqual(raw.levels.map((l: { id: string; name: string }) => [l.id, l.name]));
    expect(p.settings.title).toBe(raw.settings.title);
    expect(p.assets.length).toBe((raw.assets ?? []).length);
    // Every map counts as every type, in the editor and in the export summary.
    const types = await page.evaluate(() => window.sfm.getProject()!.levels.map((l) => window.sfm.mapTypes(l.id)));
    for (const t of types) expect(t).toEqual({ campaign: true, coop: true, deathmatch: true, team: true, horde: true });
    const s = (await page.evaluate(() => window.sfm.exportSummary()))!.summary;
    const n = p.levels.length;
    expect([s.uniqueMaps, s.coopMaps, s.hordeMaps, s.deathmatchMaps, s.teamMaps]).toEqual([n, n, n, n, n]);
    // Save with the mouse, close, reopen: the same.
    await page.getByTestId('save-button').click();
    await expect(page.getByTestId('save-status')).toHaveText('All changes saved');
    const saved = await page.evaluate(() => window.sfm.getProject()!);
    await toHome(page);
    await page.reload();
    await page.getByRole('button', { name: `Open ${p.name}`, exact: true }).click();
    await expect(page.getByTestId('editor')).toBeVisible();
    const again = await page.evaluate(() => window.sfm.getProject()!);
    expect(again).toEqual(saved);
    // Opening an older project changes nothing but what reading it filled in: the maps are as they were.
    expect(again.levels.map((l) => l.modes)).toEqual(p.levels.map(() => undefined));
    expect(errors).toEqual([]);
  });

test('Duplicate on the projects list copies everything (files too), and saving over a project twice keeps the latest', async ({ page }) => {
  test.setTimeout(150_000);
  const errors = collectErrors(page);
  await page.goto('/');
  await newProject(page, 'QSV Dup', 'starter-room');
  const rich = await buildRich(page);
  await page.getByTestId('save-button').click();
  await expect(page.getByTestId('save-status')).toHaveText('All changes saved');
  // Overwrite: change, save, change again, save; the second save is what reopens.
  await page.evaluate(() => window.sfm.placeThing(26, 26, 'enemy_zombie'));
  await page.keyboard.press('Control+s');
  await expect(page.getByTestId('save-status')).toHaveText('All changes saved');
  await page.evaluate((m) => {
    window.sfm.switchMap(m);
    window.sfm.placeThing(27, 26, 'enemy_zombie');
  }, rich.maps.c2);
  await page.keyboard.press('Control+s');
  await expect(page.getByTestId('save-status')).toHaveText('All changes saved');
  const saved = await page.evaluate(() => window.sfm.getProject()!);
  const files = await backup(page);
  await toHome(page);
  await page.reload();
  await page.getByRole('button', { name: 'Open QSV Dup' }).click();
  await expect(page.getByTestId('editor')).toBeVisible();
  expect(await page.evaluate(() => window.sfm.getProject()!)).toEqual(saved);
  // Duplicate (the projects list's Duplicate button).
  await toHome(page);
  await page.locator('.project-card', { hasText: 'QSV Dup' }).locator('[data-tip="Duplicate"]').click();
  await expect(page.getByRole('button', { name: 'Open QSV Dup (copy)' })).toBeVisible();
  await page.getByRole('button', { name: 'Open QSV Dup (copy)' }).click();
  await expect(page.getByTestId('editor')).toBeVisible();
  const copy = await page.evaluate(() => window.sfm.getProject()!);
  expect(copy.name).toBe('QSV Dup (copy)');
  // The game's title followed the project name (it was the same), by design (storage.ts duplicate); all else is the same.
  expect(copy.settings.title).toBe('QSV Dup (copy)');
  expect(content({ ...copy, settings: { ...copy.settings, title: saved.settings.title } })).toEqual(content(saved));
  const copyFiles = await backup(page);
  for (const [k, v] of files.files) expect(Buffer.compare(Buffer.from(copyFiles.files.get(k)!), Buffer.from(v)), k).toBe(0);
  // Own art draws in the copy.
  await openTab(page, 'library');
  await expect.poll(() => thumbDrawn(page.getByTestId(`art-${rich.tex}`).locator('canvas, img').first())).toBe(true);
  expect(errors).toEqual([]);
});
