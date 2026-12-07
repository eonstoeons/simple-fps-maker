/**
 * Critic 4 (editor): a verbatim copy of the builders' Level Exit test as committed in ded5f58 (gauntlet-editor.spec.ts),
 * before 4d468a8 added the story builder's episode-card step, which the critic's 04:08 build predates.
 */
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { clickCell, collectErrors, dragCells, problemIds } from './helpers';

const STAIR_SHOTS = '.agents/critic4-editor/shots/copy';

// ---------------------------------------------------------------- the Level Exit tool, under Player Start

/** Hold W (facing `angle`) until the map-complete screen shows. */
async function walkToExit(page: Page, angle: number): Promise<void> {
  await page.evaluate((a) => window.sfm.play.face(a), angle);
  await page.keyboard.down('w');
  await expect(page.getByTestId('play-done')).toBeVisible({ timeout: 20_000 });
  await page.keyboard.up('w');
}

/** Click through story slides, episode cards and "episode complete" until map `id` is being played. */
async function untilMap(page: Page, id: string): Promise<void> {
  for (let i = 0; i < 16; i++) {
    const sc = await page.evaluate(() => window.sfm.shell.screen());
    const at = await page.evaluate(() => window.sfm.shell.position()?.levelId ?? null);
    if (sc === 'play' && at === id && (await page.evaluate(() => (window.sfm.play.state()?.frames ?? 0) > 2))) return;
    if (sc === 'episode-done') await page.getByTestId('episode-done-go').click();
    else if (sc !== 'play') await page.evaluate(() => window.sfm.shell.skipStory());
    await page.waitForTimeout(300);
  }
  expect(await page.evaluate(() => window.sfm.shell.position()?.levelId)).toBe(id);
}

test('the Level Exit tool under Player Start puts exits on open floor, the map check asks for one, and walking onto it goes on to the next episode, then the ending (also exported)', async ({
  page,
  browser,
}) => {
  test.setTimeout(400_000);
  const errors = collectErrors(page);
  await page.goto('/', { waitUntil: 'domcontentloaded', timeout: 120_000 });
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible({ timeout: 60_000 });
  const A = await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('Start to exit', 'empty');
    sfm.createRoom(4, 4, 20, 10);
    sfm.setView({ zoom: 30, x: 20, y: 20 });
    return sfm.getProject()!.levels[0].id;
  });
  await expect(page.getByTestId('editor')).toBeVisible();
  // The tool comes right after Player Start, with X as its key.
  const order = await page.locator('[data-testid="tool-strip"] [data-tool]').evaluateAll((els) => els.map((e) => e.getAttribute('data-tool')));
  expect(order.slice(order.indexOf('start'), order.indexOf('start') + 2)).toEqual(['start', 'exit']);
  await page.locator('[data-tool="start"]').click();
  await clickCell(page, 6, 8);
  // No exit yet: the map check says so plainly.
  const noExit = await page.evaluate(() => window.sfm.problems().find((p) => p.id === 'no-exit'));
  expect(noExit?.message).toBe("No exit: the player can't finish this map.");
  expect(noExit?.hint).toContain('Level Exit');
  await page.keyboard.press('x');
  await expect(page.locator('[data-tool="exit"]')).toHaveAttribute('aria-pressed', 'true');
  const exits = () =>
    page.evaluate(() =>
      window.sfm
        .getLevel()!
        .floors[0].things.filter((t) => t.type === 'exit')
        .map((t) => [t.x, t.y]),
    );
  // Not in a wall, not in empty space: the usual plain message.
  await clickCell(page, 4, 8);
  await expect(page.getByTestId('toasts')).toContainText('Objects cannot go inside a wall');
  await clickCell(page, 1, 1);
  await expect(page.getByTestId('toasts')).toContainText('Nothing is built there yet');
  expect(await exits()).toEqual([]);
  await clickCell(page, 12, 8);
  expect(await exits()).toEqual([[12.5, 8.5]]);
  expect(await problemIds(page)).not.toContain('no-exit');
  // A click on it selects it; a drag moves it.
  await dragCells(page, [12, 8], [16, 8]);
  expect(await exits()).toEqual([[16.5, 8.5]]);
  // Several exits are allowed; right-click → Delete takes one away.
  await clickCell(page, 20, 10);
  expect(await exits()).toHaveLength(2);
  await clickCell(page, 20, 10, { button: 'right' });
  await page
    .locator('.context-menu')
    .getByRole('menuitem', { name: /^Delete level exit/ })
    .click();
  expect(await exits()).toEqual([[16.5, 8.5]]);
  await page.screenshot({ path: `${STAIR_SHOTS}/exit-1-start-and-exit-on-the-map.png` });

  // Map B, the only map of episode 2, gets its start and exit with the tool strip too.
  const ids = await page.evaluate((A) => {
    const sfm = window.sfm;
    const B = sfm.addMap('empty', 'Map B');
    sfm.createRoom(4, 4, 20, 10);
    sfm.setView({ zoom: 30, x: 20, y: 20 });
    return { A, B };
  }, A);
  await page.locator('[data-tool="start"]').click();
  await clickCell(page, 6, 8);
  await page.locator('[data-tool="exit"]').click();
  await clickCell(page, 14, 8);
  const camp = await page.evaluate(({ A, B }) => {
    const sfm = window.sfm;
    const e1 = sfm.story.addEpisode('Episode One', [A]);
    const e2 = sfm.story.addEpisode('Episode Two', [B]);
    const c = sfm.story.addCampaign('Two chapters', [e1, e2]);
    sfm.switchMap(A);
    return c;
  }, ids);

  // Play map A, walk onto its exit with the keyboard, "Map complete", Next: map B of episode 2.
  await page.getByTestId('play-button').click();
  // Adapted (FXA), as the gauntlet original was (commit 4d468a8): Play on an episode's first map shows the
  // episode's title card first, on purpose (the Play button's tip says so); Begin goes past it.
  await expect(page.getByTestId('episode-card-title')).toHaveText('Episode One');
  await page.getByTestId('episode-card-go').click();
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0), { timeout: 30_000 }).toBeGreaterThan(5);
  await walkToExit(page, 0);
  await expect(page.getByTestId('play-done')).toContainText('Map complete');
  await page.screenshot({ path: `${STAIR_SHOTS}/exit-2-map-complete.png` });
  await page.getByTestId('play-next').click();
  await untilMap(page, ids.B);
  // The last map: its exit gives the ending.
  await walkToExit(page, 0);
  await expect(page.getByTestId('play-done')).toContainText('You finished the game!');
  await expect(page.getByTestId('play-next')).toHaveCount(0);
  await page.screenshot({ path: `${STAIR_SHOTS}/exit-3-the-end.png` });
  await page.getByTestId('play-done-exit').click();
  await expect(page.getByTestId('editor')).toBeVisible();

  // The same in the exported game (Export → web page), opened from disk with no network.
  const out = resolve('.agents/critic4-editor/exports');
  mkdirSync(out, { recursive: true });
  await page.getByTestId('export-button').click();
  await expect(page.getByTestId('export-dialog')).toBeVisible();
  await page.getByTestId('export-target').selectOption(`campaign:${camp}`);
  await page.getByTestId('export-platform-html').click();
  const [download] = await Promise.all([page.waitForEvent('download', { timeout: 240_000 }), page.getByTestId('export-go').click()]);
  const file = resolve(out, `level-exit-${Date.now()}.html`);
  await download.saveAs(file);
  const ctx = await browser.newContext();
  await ctx.setOffline(true);
  const game = await ctx.newPage();
  const gameErrors = collectErrors(game);
  await game.goto(pathToFileURL(file).href);
  await expect(game.getByTestId('title-screen')).toBeVisible({ timeout: 60_000 });
  await game.getByTestId('title-new').click();
  await untilMap(game, ids.A);
  await walkToExit(game, 0);
  await expect(game.getByTestId('play-done')).toContainText('Map complete');
  await game.getByTestId('play-next').click();
  await untilMap(game, ids.B);
  await walkToExit(game, 0);
  await expect(game.getByTestId('play-done')).toContainText('You finished the game!');
  await game.screenshot({ path: `${STAIR_SHOTS}/exit-4-exported-game-the-end.png` });
  expect(gameErrors).toEqual([]);
  await ctx.close();
  expect(errors).toEqual([]);
});
