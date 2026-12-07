/**
 * 0.6: exporting games and importing them back. Runs the real single-file
 * app from disk, as people use it.
 */
import { expect, test, type Page } from '@playwright/test';
import { copyFileSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { verifyApk } from '../../src/export/apk/apksign';
import { readZip } from '../../src/project/zip';
import { collectErrors, openTab } from './helpers';

const SHOTS = process.env.SFM_SHOTS ?? 'test-results/export-shots';
const OUT = resolve('test-results/exports');

async function exportAs(page: Page, platform: string): Promise<string> {
  await page.getByTestId(`export-platform-${platform}`).click();
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByTestId('export-go').click()]);
  const file = resolve(OUT, download.suggestedFilename());
  await download.saveAs(file);
  await expect(page.getByTestId('export-done')).toContainText('Saved');
  return file;
}

test('export a game for every system, play the web page on its own, and open the files again as projects', async ({ browser }) => {
  test.setTimeout(180_000);
  mkdirSync(OUT, { recursive: true });
  const ctx = await browser.newContext({ acceptDownloads: true });
  const page = await ctx.newPage();
  const errors = collectErrors(page);
  await page.goto(pathToFileURL(resolve('release/Simple FPS Maker.html')).href);
  await expect(page.getByTestId('home')).toBeVisible();
  await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('Export Test', 'empty');
    sfm.createRoom(4, 4, 20, 10);
    sfm.placePlayerStart(6, 8, 0);
    sfm.placeThing(20, 8, 'exit');
    sfm.placeThing(12, 8, 'enemy_zombie');
    const intro = sfm.story.addSequence('Intro', [{ title: 'Welcome', text: 'An exported game.' }]);
    sfm.story.setMapStory({ intro });
  });
  await expect(page.getByTestId('editor')).toBeVisible();

  await page.getByTestId('export-button').click();
  await expect(page.getByTestId('export-dialog')).toBeVisible();
  await page.getByTestId('export-title').fill('Night Run');
  await page.getByTestId('export-title').blur();
  await page.getByTestId('export-description').fill('Get out before dawn.');
  await page.getByTestId('export-description').blur();
  await expect(page.getByTestId('export-problems')).toContainText('Everything looks ready');
  await page.screenshot({ path: `${SHOTS}/01-export-dialog.png` });

  const html = await exportAs(page, 'html');
  const exe = await exportAs(page, 'windows');
  const mac = await exportAs(page, 'mac');
  const sh = await exportAs(page, 'linux');
  // Android: a signed app (.apk) by default, the Android Studio project as the other choice.
  await page.getByTestId('export-platform-android').click();
  await expect(page.getByTestId('export-apk-help')).toContainText('allow installing apps');
  await expect(page.getByTestId('export-apk-key')).toContainText('The first export makes a signing key');
  // The app id comes from the title in one click, and a bad one is refused.
  await page.getByTestId('export-package').fill('my game');
  await page.getByTestId('export-package').blur();
  await expect(page.getByTestId('export-problems')).toContainText('The Android app id must look like');
  await expect(page.getByTestId('export-go')).toBeDisabled();
  await page.getByTestId('export-package-from-title').click();
  await expect(page.getByTestId('export-package')).toHaveValue('com.example.nightrun');
  await expect(page.getByTestId('export-package-from-title')).toHaveCount(0);
  await page.screenshot({ path: `${SHOTS}/05-export-android.png` });
  const apk = await exportAs(page, 'android');
  expect(apk.endsWith('Night Run.apk')).toBe(true);
  const signingKey = await page.evaluate(() => window.sfm.getProject()!.settings.export.signingKey);
  expect(signingKey?.certificate.length).toBeGreaterThan(500);
  await expect(page.getByTestId('export-apk-key')).toContainText('Signed with this project’s own key');
  // The key is in the saved copy at once, and undo never takes it away.
  const savedCert = await page.evaluate(
    (id) =>
      new Promise<string | null>((done, fail) => {
        const open = indexedDB.open('simple-fps-maker');
        open.onerror = () => fail(open.error);
        open.onsuccess = () => {
          const get = open.result.transaction('data').objectStore('data').get(id);
          get.onerror = () => fail(get.error);
          get.onsuccess = () => done(get.result?.project?.settings?.export?.signingKey?.certificate ?? null);
        };
      }),
    await page.evaluate(() => window.sfm.getProject()!.id),
  );
  expect(savedCert).toBe(signingKey!.certificate);
  const certNow = () => page.evaluate(() => window.sfm.getProject()!.settings.export.signingKey?.certificate);
  await page.evaluate(() => [1, 2, 3].forEach(() => window.sfm.undo()));
  expect(await certNow()).toBe(signingKey!.certificate);
  await page.evaluate(() => [1, 2, 3].forEach(() => window.sfm.redo()));
  expect(await certNow()).toBe(signingKey!.certificate);
  await expect(page.getByTestId('export-package')).toHaveValue('com.example.nightrun');
  // An update: same key, so it installs over the first one.
  const apk1 = resolve(OUT, 'Night Run (first).apk');
  copyFileSync(apk, apk1);
  await page.getByTestId('export-version-code').fill('2');
  await page.getByTestId('export-version-code').blur();
  expect(await exportAs(page, 'android')).toBe(apk);
  const first = await verifyApk(new Uint8Array(readFileSync(apk1)));
  const second = await verifyApk(new Uint8Array(readFileSync(apk)));
  expect(first.ok && second.ok).toBe(true);
  expect(Buffer.from(first.certificate).toString('base64')).toBe(signingKey!.certificate);
  expect(second.certificate).toEqual(first.certificate);
  expect(await page.evaluate(() => window.sfm.getProject()!.settings.export.signingKey)).toEqual(signingKey);
  // The key never goes inside a game.
  for (const f of [html, apk]) expect(readFileSync(f).toString('latin1')).not.toContain(signingKey!.privateKey.slice(0, 64));
  const gameInApk = (await readZip(new Uint8Array(readFileSync(apk)))).get('assets/game.html')!;
  expect(Buffer.from(gameInApk).toString('latin1')).not.toContain(signingKey!.privateKey.slice(0, 64));
  await page.getByTestId('export-android-kind').getByText('Android Studio project (.zip)').click();
  await expect(page.getByTestId('export-apk-help')).toHaveCount(0);
  const studio = await exportAs(page, 'android');
  expect(studio.endsWith('Night Run (Android Studio project).zip')).toBe(true);
  expect(html.endsWith('Night Run.html')).toBe(true);
  expect(exe.endsWith('Night Run.exe')).toBe(true);
  const htmlSize = statSync(html).size;
  expect(htmlSize).toBeGreaterThan(1_000_000);
  for (const f of [exe, sh]) expect(statSync(f).size).toBeGreaterThan(htmlSize * 0.5);
  // The .zip and .apk files hold the whole game page, compressed (their size says little: the page packs to about a third).
  for (const f of [mac, apk, studio]) {
    const inside = [...(await readZip(new Uint8Array(readFileSync(f)))).entries()].filter(([k]) => k.endsWith('game.html'));
    expect(inside.length, f).toBe(1);
    expect(Math.abs(inside[0][1].length - htmlSize), f).toBeLessThan(htmlSize * 0.01); // the same page (its version number may differ)
  }
  expect(readFileSync(exe).subarray(0, 2).toString('latin1')).toBe('MZ');
  expect(readFileSync(sh).subarray(0, 2).toString('latin1')).toBe('#!');
  await page.keyboard.press('Escape');

  // The web page is the game on its own: title screen, then the story, then the map.
  const game = await ctx.newPage();
  const gameErrors = collectErrors(game);
  await game.goto(pathToFileURL(html).href);
  await expect(game.getByTestId('title-screen')).toBeVisible();
  await expect(game.getByTestId('title-name')).toHaveText('Night Run');
  await expect(game.getByTestId('title-screen')).toContainText('Get out before dawn.');
  await expect(game.getByTestId('title-exit')).toHaveCount(0);
  expect(await game.title()).toBe('Night Run');
  await game.screenshot({ path: `${SHOTS}/02-exported-title.png` });
  await game.getByTestId('title-new').click();
  await expect(game.getByTestId('story-slide-title')).toHaveText('Welcome');
  await game.getByTestId('story-next').click();
  await expect.poll(() => game.evaluate(() => window.sfm.play.state()?.frames ?? 0)).toBeGreaterThan(2);
  expect((await game.evaluate(() => window.sfm.play.sample())).coverage).toBeGreaterThan(0.5);
  await game.screenshot({ path: `${SHOTS}/03-exported-game.png` });
  // No editor in an exported game.
  await expect(game.getByTestId('editor')).toHaveCount(0);
  await expect(game.getByTestId('home')).toHaveCount(0);
  expect(gameErrors).toEqual([]);
  await game.close();

  // Every exported file opens again as a project.
  await page.evaluate(() => window.sfm.save());
  await page.locator('[data-tip="Open another project"]').click();
  await expect(page.getByTestId('home')).toBeVisible();
  for (const f of [html, exe, mac, sh, apk, studio]) {
    await page.getByTestId('import-input').setInputFiles(f);
    await page.getByTestId('import-copy').click();
    await expect(page.getByTestId('import-conflict-dialog')).toBeHidden();
    // It opens; back to the list for the next one.
    await expect(page.getByTestId('editor')).toBeVisible();
    await page.locator('[data-tip="Open another project"]').click();
    await expect(page.getByTestId('home')).toBeVisible();
  }
  // The last import may still be saving.
  await expect
    .poll(async () => (await page.evaluate(() => window.sfm.listProjects().map((p) => p.name))).filter((n) => n.startsWith('Export Test')).length)
    .toBe(7);

  // Bring the map and its story into another project.
  await page.evaluate(async () => {
    await window.sfm.newProject('Receiver', 'starter-room');
  });
  await expect(page.getByTestId('editor')).toBeVisible();
  await openTab(page, 'maps');
  await page.getByTestId('import-maps-file').setInputFiles(html);
  await expect(page.getByTestId('import-parts-dialog')).toBeVisible();
  const mapId = (await page.evaluate(() => window.sfm.getProject()!)).levels[0].id;
  await page.getByTestId('import-parts-levels').locator('input[type=checkbox]').first().check();
  await page.screenshot({ path: `${SHOTS}/04-import-parts.png` });
  await page.getByTestId('import-parts-go').click();
  await expect(page.getByTestId('import-parts-dialog')).toBeHidden();
  const p1 = await page.evaluate(() => window.sfm.getProject()!);
  expect(p1.levels.length).toBe(2);
  expect(p1.levels[0].id).toBe(mapId);
  // Same name as a map here: it is renamed "(Imported)" (spec 1, §8.7; it used to get a number).
  expect(p1.levels[1].name).toBe('Map 1 (Imported)');
  // Its introduction came with it.
  expect(p1.story.sequences.map((q) => q.name)).toContain('Intro');
  expect(p1.levels[1].story.intro).toBe(p1.story.sequences.find((q) => q.name === 'Intro')!.id);
  // One undo takes it all back out.
  await page.evaluate(() => window.sfm.undo());
  expect((await page.evaluate(() => window.sfm.getProject()!)).levels.length).toBe(1);
  expect(errors).toEqual([]);
  await ctx.close();
});
