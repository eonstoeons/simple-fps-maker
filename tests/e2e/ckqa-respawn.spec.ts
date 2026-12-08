/**
 * CKQA: Persistent World Respawn and switching in the real app (owner spec Blocks 5 and 6): the project's choice
 * reaches the game, the pause menu shows it and switches it, the next death follows the switch, and an exported
 * game (offline) keeps the choice, keeps the world after dying, and Continue comes back in the mode chosen.
 */
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import { collectErrors } from './helpers';

/** One long room (inside x 5..26, y 5..12): start 6,8; checkpoint 1 at 10,8; checkpoint 2 at 16,8; a shotgun at 20,8; the red key at 23,8; exit 26,12. */
async function course(page: Page, persistent: boolean): Promise<void> {
  await page.evaluate(async (persistent) => {
    const sfm = window.sfm;
    await sfm.newProject('Persistent course', 'empty');
    sfm.createRoom(4, 4, 24, 10, { roomHeight: 32 });
    sfm.selectRoom(10, 8);
    sfm.setLight(85);
    sfm.select([]);
    sfm.placePlayerStart(6, 8, 0);
    sfm.placeThing(10, 8, 'checkpoint');
    sfm.placeThing(16, 8, 'checkpoint');
    sfm.placeThing(20, 8, 'weapon_shotgun');
    sfm.placeThing(23, 8, 'key_red');
    sfm.placeThing(26, 12, 'exit');
    if (persistent) sfm.setGameSettings({ checkpointRespawn: 'persistent' });
  }, persistent);
  await expect(page.getByTestId('editor')).toBeVisible();
}

async function playing(page: Page): Promise<void> {
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0), { timeout: 60_000 }).toBeGreaterThan(2);
}
const stand = (page: Page, x: number, y: number) =>
  page.evaluate(
    ([x, y]) => {
      const p = window.sfm.play;
      p.teleport(x, y);
      return p.simulate({}, 0.1);
    },
    [x, y] as const,
  );
async function dieAndComeBack(page: Page): Promise<void> {
  await page.evaluate(() => window.sfm.play.damage(1000));
  const back = page.getByTestId('play-dead-checkpoint');
  await expect(back).toBeEnabled();
  await back.click();
  await expect(page.getByTestId('play-dead')).toHaveCount(0);
}
async function menuMode(page: Page): Promise<string> {
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('play-menu')).toBeVisible();
  const on = await page.locator('[data-testid^="play-respawn-"][aria-pressed="true"]').getAttribute('data-testid');
  return (on ?? '').replace('play-respawn-', '');
}

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
  await page.evaluate(() => localStorage.setItem('sfm.play.touch', 'off'));
});

test('play-test: Persistent keeps what was taken after dying; switched to Normal in the pause menu, the next death rewinds', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  await course(page, true);
  await page.getByTestId('play-button').click();
  await playing(page);
  await page.evaluate(() => window.sfm.play.holdTime(true));
  expect(await menuMode(page)).toBe('persistent');
  await page.getByTestId('play-resume').click();
  await stand(page, 10.5, 8.5);
  expect((await stand(page, 16.5, 8.5)).checkpoint).toBe(2);
  expect((await stand(page, 20.5, 8.5)).owned).toContain('shotgun');
  await dieAndComeBack(page);
  let s = await page.evaluate(() => window.sfm.play.state()!);
  expect({ shotgun: s.owned.includes('shotgun'), checkpoint: s.checkpoint, near: Math.hypot(s.x - 16.5, s.y - 8.5) < 1 }).toEqual({
    shotgun: true,
    checkpoint: 2,
    near: true,
  });
  // Switch to Normal Checkpoints: nothing changes now.
  const before = JSON.stringify(await page.evaluate(() => window.sfm.play.state()!.owned));
  expect(await menuMode(page)).toBe('persistent');
  await page.getByTestId('play-respawn-normal').click();
  await expect(page.getByTestId('play-respawn-normal')).toHaveAttribute('aria-pressed', 'true');
  await page.getByTestId('play-resume').click();
  expect(JSON.stringify(await page.evaluate(() => window.sfm.play.state()!.owned))).toBe(before);
  // The red key, then death: Normal goes back to what was kept at the last comeback (shotgun, no key).
  expect((await stand(page, 23.5, 8.5)).keys).toEqual(['red']);
  await dieAndComeBack(page);
  s = await page.evaluate(() => window.sfm.play.state()!);
  expect({ shotgun: s.owned.includes('shotgun'), keys: s.keys }).toEqual({ shotgun: true, keys: [] });
  expect(errors).toEqual([]);
});

test('an exported game, offline: Persistent kept, the world kept after dying, Continue in the mode chosen in the game', async ({ page, browser }) => {
  test.setTimeout(180_000);
  const out = resolve('.agents/ckqa/exports');
  mkdirSync(out, { recursive: true });
  await course(page, true);
  await page.getByTestId('export-button').click();
  await page.getByTestId('export-platform-html').click();
  const [download] = await Promise.all([page.waitForEvent('download', { timeout: 60_000 }), page.getByTestId('export-go').click()]);
  const file = resolve(out, 'Persistent course.html');
  await download.saveAs(file);

  const ctx = await browser.newContext({ viewport: { width: 1600, height: 940 } });
  await ctx.setOffline(true);
  const game = await ctx.newPage();
  const errors = collectErrors(game);
  await game.addInitScript(() => localStorage.setItem('sfm.play.touch', 'off'));
  await game.goto(pathToFileURL(file).href);
  await game.getByTestId('title-new').click();
  await playing(game);
  await game.evaluate(() => window.sfm.play.holdTime(true));
  expect(await menuMode(game)).toBe('persistent');
  await game.getByTestId('play-resume').click();
  await stand(game, 10.5, 8.5);
  expect((await stand(game, 16.5, 8.5)).checkpoint).toBe(2);
  expect((await stand(game, 20.5, 8.5)).owned).toContain('shotgun');
  await dieAndComeBack(game);
  expect((await game.evaluate(() => window.sfm.play.state()!)).owned).toContain('shotgun');

  // Leave and come back: Continue, still Persistent, the shotgun kept.
  await game.reload();
  await expect(game.getByTestId('title-continue')).toBeVisible();
  await game.getByTestId('title-continue').click();
  await playing(game);
  const resumed = await game.evaluate(() => window.sfm.play.state()!);
  expect({ checkpoint: resumed.checkpoint, shotgun: resumed.owned.includes('shotgun') }).toEqual({ checkpoint: 2, shotgun: true });
  expect(await menuMode(game)).toBe('persistent');
  // Switched to Normal in the game, then leave and Continue: Normal (the player's choice for this game is kept).
  await game.getByTestId('play-respawn-normal').click();
  await game.getByTestId('play-resume').click();
  await game.reload();
  await game.getByTestId('title-continue').click();
  await playing(game);
  expect(await menuMode(game)).toBe('normal');
  expect(errors).toEqual([]);
  await ctx.close();
});
