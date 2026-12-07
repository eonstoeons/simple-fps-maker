/**
 * Endless mode and Random map: turned on in Game settings (kept after a save and a reload), then in an exported game
 * opened offline: the title screen's Endless button makes a map, it plays, finishing it makes the next one, and the
 * run's stats and best run show at the end; Random map plays one random map.
 */
import { expect, test } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { collectErrors } from './helpers';

const OUT = process.env.SFM_SHOTS ?? 'test-results/endless';

test('Endless mode: set in Game settings, played in an exported game offline', async ({ page, browser }) => {
  test.setTimeout(360_000);
  const errors = collectErrors(page);
  await page.goto('/');
  await page.evaluate(async () => window.sfm.newProject('Endless Test', 'starter-room'));
  await page.getByTestId('open-game-settings').click();
  await page.getByTestId('game-settings-tabs').getByText('Endless').click();
  await page.getByTestId('gs-endless-on').check({ force: true });
  await page.getByTestId('gs-endless-random').check({ force: true });
  await page.getByTestId('gs-endless-theme-zombie').check();
  await page.getByTestId('gs-endless-size').getByText('Small').click();
  await page.screenshot({ path: `${OUT}/endless-settings.png` });
  await page.keyboard.press('Escape');
  // Kept after a save and a reload (the project opens again by itself).
  expect(await page.evaluate(() => window.sfm.save())).toBe(true);
  await page.reload();
  await expect(page.getByTestId('editor')).toBeVisible({ timeout: 60_000 });
  const kept = await page.evaluate(() => window.sfm.gameSettings().endless);
  expect(kept).toMatchObject({ on: true, randomMap: true, themes: ['zombie'], size: 'small' });
  // The same through the automation API: only what is given changes, and a wrong value is refused.
  expect(await page.evaluate(() => window.sfm.setEndless({ climb: 2 }))).toMatchObject({ on: true, themes: ['zombie'], climb: 2 });
  await expect(page.evaluate(() => (window.sfm.setEndless as (p: unknown) => unknown)({ themes: ['zombi'] }))).rejects.toThrow(/no theme "zombi".*zombie/);

  const out = await page.evaluate(() => window.sfm.exportGame());
  expect(out, 'export').toBeTruthy();
  mkdirSync(OUT, { recursive: true });
  const file = join(OUT, 'endless.html');
  writeFileSync(file, Buffer.from(out!.base64, 'base64'));

  const ctx = await browser.newContext();
  await ctx.setOffline(true);
  const game = await ctx.newPage();
  const gameErrors = collectErrors(game);
  await game.goto(pathToFileURL(file).href);
  await expect(game.getByTestId('title-screen')).toBeVisible({ timeout: 60_000 });
  await game.getByTestId('title-endless').click();
  await expect(game.getByTestId('endless-map')).toContainText('Map 1:', { timeout: 20_000 });
  await expect(game.getByTestId('endless-map')).toContainText(/zombie/i);
  await game.screenshot({ path: `${OUT}/endless-card-1.png` });
  const runCode = (await game.getByTestId('endless-code').textContent())!;
  expect(runCode).toMatch(/^[A-Z0-9]{4}-[A-Z0-9]{4}$/);
  await game.getByTestId('endless-play').click();
  await expect(game.getByTestId('play-view')).toBeVisible({ timeout: 20_000 });
  await game.waitForTimeout(1500);
  await game.screenshot({ path: `${OUT}/endless-map-1.png` });
  // Finish the map at its exit: the next map is made.
  const done = await game.evaluate(() => {
    const p = window.sfm.play;
    const exit = p.automap().exits[0];
    p.setCondition(200, 200);
    p.teleport(Math.floor(exit.x) + 0.5, Math.floor(exit.y) + 0.5);
    p.simulate({}, 0.3);
    return p.state()!.finished;
  });
  expect(done).toBe(true);
  // The map's end screen, then on to the next.
  const next = game.getByTestId('play-next');
  await expect(next).toBeVisible({ timeout: 20_000 });
  await expect(next).toContainText('Map 2');
  await next.click();
  await expect(game.getByTestId('endless-map')).toContainText('Map 2:', { timeout: 20_000 });
  await expect(game.getByTestId('endless-stats')).toContainText('Maps cleared 1');
  // The same run: its code stays.
  await expect(game.getByTestId('endless-code')).toHaveText(runCode);
  await game.screenshot({ path: `${OUT}/endless-card-2.png` });
  await game.getByTestId('endless-quit').click();
  await expect(game.getByTestId('endless-over')).toBeVisible();
  await expect(game.getByTestId('endless-best')).toContainText('Best run: 1 maps');
  await game.getByTestId('endless-back').click();
  // Random map: one random map, from the allowed themes.
  await game.getByTestId('title-random-map').click();
  await expect(game.getByTestId('endless-map')).toContainText(/zombie/i, { timeout: 20_000 });
  await game.getByTestId('endless-play').click();
  await expect(game.getByTestId('play-view')).toBeVisible({ timeout: 20_000 });
  await game.waitForTimeout(800);
  await game.screenshot({ path: `${OUT}/random-map.png` });
  expect(gameErrors).toEqual([]);
  expect(errors).toEqual([]);
  await ctx.close();
});
