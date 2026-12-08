/**
 * DEVQA (Agent 10, Independent Regression Director for the Multi-Format Export and Recovery specs): every export
 * format that exists today still works, from the real single-file app run from disk (DQA_APP: DEVQA's own build, not
 * release/). Web page, Windows, Mac, Linux, Android app and Android Studio project: each made, each the right kind of
 * file holding the same game page, the web page plays on its own, every file opens again as a project, and exporting
 * leaves the source project as it was. Skipped when DQA_APP is not set.
 */
import { expect, test, type Page } from '@playwright/test';
import { existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { verifyApk } from '../../src/export/apk/apksign';
import { readZip } from '../../src/project/zip';
import { collectErrors } from './helpers';

const APP = process.env.DQA_APP ?? '';
const OUT = resolve('.agents/devqa/exports');

async function exportAs(page: Page, platform: string): Promise<string> {
  await page.getByTestId(`export-platform-${platform}`).click();
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByTestId('export-go').click()]);
  const file = resolve(OUT, download.suggestedFilename());
  await download.saveAs(file);
  await expect(page.getByTestId('export-done')).toContainText('Saved');
  return file;
}

test('DEVQA: every existing export format still works, and exporting leaves the project as it was', async ({ browser }) => {
  test.skip(!APP || !existsSync(APP), 'set DQA_APP to a single-file build');
  test.setTimeout(240_000);
  mkdirSync(OUT, { recursive: true });
  const ctx = await browser.newContext({ acceptDownloads: true });
  const page = await ctx.newPage();
  const errors = collectErrors(page);
  await page.goto(pathToFileURL(resolve(APP)).href);
  await expect(page.getByTestId('home')).toBeVisible();
  await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('DQA Export', 'empty');
    sfm.createRoom(4, 4, 20, 10);
    sfm.placePlayerStart(6, 8, 0);
    sfm.placeThing(20, 8, 'exit');
    sfm.placeThing(12, 8, 'enemy_zombie');
    sfm.placeThing(10, 6, 'checkpoint');
  });
  await expect(page.getByTestId('editor')).toBeVisible();
  await page.evaluate(() => window.sfm.save());

  await page.getByTestId('export-button').click();
  await expect(page.getByTestId('export-dialog')).toBeVisible();
  await page.getByTestId('export-title').fill('DQA Run');
  await page.getByTestId('export-title').blur();
  await expect(page.getByTestId('export-problems')).toContainText('Everything looks ready');
  // (The "Game title" field is the game's own title, settings.title, as it has been since 12-06: typing it is the
  // owner's edit, not the export's. So the project is taken as it is now, title included. DEVQA 17:3x, DQA-37.)
  await expect.poll(() => page.evaluate(() => window.sfm.getProject()!.settings.title)).toBe('DQA Run');
  const before = await page.evaluate(() => JSON.stringify({ ...window.sfm.getProject()!, updatedAt: 0 }));

  const made: Record<string, string> = {};
  made.html = await exportAs(page, 'html');
  made.windows = await exportAs(page, 'windows');
  made.mac = await exportAs(page, 'mac');
  made.linux = await exportAs(page, 'linux');
  await page.getByTestId('export-platform-android').click();
  if (await page.getByTestId('export-package-from-title').count()) await page.getByTestId('export-package-from-title').click();
  made.apk = await exportAs(page, 'android');
  await page.getByTestId('export-android-kind').getByText('Android Studio project (.zip)').click();
  made.studio = await exportAs(page, 'android');
  console.log(
    `[DQA] exports ${JSON.stringify(Object.fromEntries(Object.entries(made).map(([k, f]) => [k, `${f.split(/[\\/]/).pop()} ${statSync(f).size}`])))}`,
  );

  // Each is the right kind of file, holding the same game page.
  expect(made.html.endsWith('DQA Run.html')).toBe(true);
  const htmlSize = statSync(made.html).size;
  expect(htmlSize).toBeGreaterThan(1_000_000);
  expect(readFileSync(made.windows).subarray(0, 2).toString('latin1')).toBe('MZ');
  expect(readFileSync(made.linux).subarray(0, 2).toString('latin1')).toBe('#!');
  for (const f of [made.windows, made.linux]) expect(statSync(f).size).toBeGreaterThan(htmlSize * 0.5);
  for (const f of [made.mac, made.apk, made.studio]) {
    const inside = [...(await readZip(new Uint8Array(readFileSync(f)))).entries()].filter(([k]) => k.endsWith('game.html'));
    expect(inside.length, f).toBe(1);
    expect(Math.abs(inside[0][1].length - htmlSize), f).toBeLessThan(htmlSize * 0.01);
  }
  expect((await verifyApk(new Uint8Array(readFileSync(made.apk)))).ok, 'the .apk is signed and verifies').toBe(true);
  await page.keyboard.press('Escape');

  // Exporting changed nothing in the project but its export settings (title, Android id and signing key).
  const after = await page.evaluate(() => JSON.stringify({ ...window.sfm.getProject()!, updatedAt: 0 }));
  const strip = (s: string) => {
    const p = JSON.parse(s);
    delete p.settings.export;
    return p;
  };
  expect(strip(after)).toEqual(strip(before));

  // The web page is the game on its own.
  const game = await ctx.newPage();
  const gameErrors = collectErrors(game);
  await game.goto(pathToFileURL(made.html).href);
  await expect(game.getByTestId('title-screen')).toBeVisible();
  await expect(game.getByTestId('title-name')).toHaveText('DQA Run');
  await game.getByTestId('title-new').click();
  await expect.poll(() => game.evaluate(() => window.sfm.play.state()?.frames ?? 0), { timeout: 20_000 }).toBeGreaterThan(2);
  await expect(game.getByTestId('editor')).toHaveCount(0);
  expect(gameErrors).toEqual([]);
  await game.close();

  // Every exported file opens again as a project.
  await page.evaluate(() => window.sfm.save());
  await page.locator('[data-tip="Open another project"]').click();
  await expect(page.getByTestId('home')).toBeVisible();
  for (const f of Object.values(made)) {
    await page.getByTestId('import-input').setInputFiles(f);
    await page.getByTestId('import-copy').click();
    await expect(page.getByTestId('import-conflict-dialog')).toBeHidden();
    await expect(page.getByTestId('editor')).toBeVisible();
    const things = await page.evaluate(() =>
      window.sfm
        .getLevel()!
        .floors[0].things.map((t) => t.type)
        .sort(),
    );
    expect(things, f).toEqual(['checkpoint', 'enemy_zombie', 'exit', 'player_start']);
    await page.locator('[data-tip="Open another project"]').click();
    await expect(page.getByTestId('home')).toBeVisible();
  }
  expect(errors).toEqual([]);
  await ctx.close();
});
