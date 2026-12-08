/**
 * CKQA (independent checkpoint bug hunter), round 3: the player shell around checkpoints, in an EXPORTED game opened
 * offline (what players get).
 *   SAVE-03 changing the difficulty in the pause menu starts the map again without its checkpoint, and Continue does not
 *           bring that checkpoint back.
 *   SAVE-04 "Restart level" drops the checkpoint (and Continue does not bring it back); dying right after a new map
 *           never takes the player to the last map's checkpoint (Normal and Persistent); New game starts the campaign
 *           again from map 1 with no checkpoint.
 * Two Campaign maps in an episode: map 1 has checkpoint 1 at x 10, map 2 has checkpoints at x 12 and 18; both rooms are
 * inside x 5..27, y 5..13 with the start at (6, 8) and the exit at (26, 12).
 */
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { collectErrors } from './helpers';

const OUT = resolve('.agents/ckqa/exports');

async function playing(page: Page): Promise<void> {
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0), { timeout: 60_000 }).toBeGreaterThan(2);
}
/** Click through title, episode cards, story slides and "next map" until a map is being played. */
async function toPlay(page: Page, first = 'title-new'): Promise<void> {
  for (let k = 0; k < 80; k++) {
    const running = await page.evaluate(() => {
      const s = window.sfm.play.state();
      return (
        !!s &&
        s.frames > 2 &&
        !s.finished &&
        !document.querySelector(
          '[data-testid="story-sequence"],[data-testid="episode-card"],[data-testid="title-screen"],[data-testid="play-next"],[data-testid="episode-done"]',
        )
      );
    });
    if (running) return;
    for (const id of [first, 'episode-card-go', 'episode-done-go', 'story-next', 'play-next']) {
      const b = page.getByTestId(id);
      if (await b.isVisible().catch(() => false)) {
        await b.click().catch(() => undefined);
        break;
      }
    }
    await page.waitForTimeout(250);
  }
  throw new Error('the map never started');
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
const now = (page: Page) => page.evaluate(() => window.sfm.play.state()!);
const whichMap = (page: Page) =>
  page.evaluate(() => {
    const xs = (window.sfm.play.state()?.checkpoints ?? []).map((c) => Math.floor(c.x)).sort((a, b) => a - b);
    return xs.join(',') === '10' ? 1 : xs.join(',') === '12,18' ? 2 : `unknown (${xs.join(',')})`;
  });
const atStart = (s: { x: number; y: number }) => Math.hypot(s.x - 6.5, s.y - 8.5) < 1.5;
async function menu(page: Page): Promise<void> {
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('play-menu')).toBeVisible();
}
async function resume(page: Page): Promise<void> {
  await page.getByTestId('play-resume').click();
  await expect(page.getByTestId('play-menu')).toHaveCount(0);
}
/** A fresh map run started: the frame count went back down, or the position is the start again. */
async function restarted(page: Page): Promise<void> {
  await expect.poll(async () => atStart(await now(page)) && (await now(page)).checkpoint === 0, { timeout: 20_000 }).toBe(true);
}
async function finishMap(page: Page): Promise<void> {
  await stand(page, 26.5, 12.5);
  await expect
    .poll(
      () => page.evaluate(() => !!window.sfm.play.state()?.finished || !!document.querySelector('[data-testid="play-next"],[data-testid="episode-done"]')),
      {
        timeout: 20_000,
      },
    )
    .toBe(true);
}
async function reloadAndContinue(page: Page): Promise<boolean> {
  await page.reload();
  await expect(page.getByTestId('title-screen')).toBeVisible({ timeout: 60_000 });
  const cont = page.getByTestId('title-continue');
  if (!(await cont.isVisible().catch(() => false))) return false;
  await cont.click();
  await playing(page);
  await page.evaluate(() => window.sfm.play.holdTime(true));
  return true;
}

async function build(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('CKQA shell restart', 'empty');
    const room = (cps: number[]) => {
      sfm.createRoom(4, 4, 24, 10, { roomHeight: 32 });
      sfm.selectRoom(10, 8);
      sfm.setLight(85);
      sfm.select([]);
      sfm.placePlayerStart(6, 8, 0);
      for (const x of cps) sfm.placeThing(x, 8, 'checkpoint');
      sfm.placeThing(26, 12, 'exit');
    };
    const m1 = sfm.getLevel()!.id;
    room([10]);
    const m2 = sfm.newMap({ type: 'campaign', name: 'CKQA Map 2', template: 'empty' }).id;
    room([12, 18]);
    sfm.story.addEpisode('CKQA Episode', [m1, m2]);
    sfm.setGameSettings({ checkpointRespawn: 'normal', difficulty: { playerChooses: true } } as never);
    sfm.switchMap(m1);
  });
}
async function exportHtml(page: Page): Promise<string> {
  mkdirSync(OUT, { recursive: true });
  await page.getByTestId('export-button').click();
  await page.getByTestId('export-platform-html').click();
  const [download] = await Promise.all([page.waitForEvent('download', { timeout: 90_000 }), page.getByTestId('export-go').click()]);
  const file = resolve(OUT, 'Shell restart.html');
  await download.saveAs(file);
  return file;
}
async function offline(browser: Browser, file: string) {
  const ctx = await browser.newContext({ viewport: { width: 1600, height: 940 } });
  await ctx.setOffline(true);
  const game = await ctx.newPage();
  const errors = collectErrors(game);
  await game.addInitScript(() => localStorage.setItem('sfm.play.touch', 'off'));
  await game.goto(pathToFileURL(file).href);
  await expect(game.getByTestId('title-screen')).toBeVisible({ timeout: 60_000 });
  return { game, errors, close: () => ctx.close() };
}

test('exported, offline: difficulty change, Restart level, dying right after a new map and New game all drop the old checkpoint', async ({ page, browser }) => {
  test.setTimeout(300_000);
  await page.goto('/');
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
  await page.evaluate(() => localStorage.setItem('sfm.play.touch', 'off'));
  const editorErrors = collectErrors(page);
  await build(page);
  await expect(page.getByTestId('editor')).toBeVisible();
  const file = await exportHtml(page);
  expect(editorErrors).toEqual([]);
  const { game, errors, close } = await offline(browser, file);
  const seen: Record<string, unknown> = {};

  // SAVE-03: checkpoint 1 on map 1, then another difficulty from the pause menu.
  await toPlay(game);
  await game.evaluate(() => window.sfm.play.holdTime(true));
  expect(await whichMap(game)).toBe(1);
  expect((await stand(game, 10.5, 8.5)).checkpoint).toBe(1);
  await stand(game, 15.5, 8.5);
  await menu(game);
  const other = game.locator('[data-testid^="play-difficulty-"][aria-pressed="false"]').first();
  const picked = await other.getAttribute('data-testid');
  await expect(game.getByTestId('play-difficulty-note')).toContainText('Changing it starts the map again');
  await other.click();
  await playing(game);
  await game.evaluate(() => window.sfm.play.holdTime(true));
  await restarted(game);
  expect(await whichMap(game)).toBe(1);
  if (await game.getByTestId('play-menu').isVisible()) await resume(game);
  await menu(game);
  await expect(game.getByTestId(picked!)).toHaveAttribute('aria-pressed', 'true');
  await resume(game);
  // Dying now: no way back to the dropped checkpoint.
  await game.evaluate(() => window.sfm.play.damage(1000));
  await expect(game.getByTestId('play-dead')).toBeVisible();
  await expect(game.getByTestId('play-dead-checkpoint')).toHaveCount(0);
  await expect(game.getByTestId('play-dead-restart')).toBeEnabled({ timeout: 10_000 });
  await game.getByTestId('play-dead-restart').click();
  await restarted(game);
  // Continue after the change: not at the dropped checkpoint.
  if (await reloadAndContinue(game)) {
    const s = await now(game);
    seen.continueAfterDifficulty = { map: await whichMap(game), checkpoint: s.checkpoint, x: s.x, y: s.y };
    expect(s.checkpoint).toBe(0);
  } else seen.continueAfterDifficulty = 'no Continue';
  if (
    !(await game
      .getByTestId('title-screen')
      .isVisible()
      .catch(() => false))
  ) {
    // still playing: fine
  } else await toPlay(game);
  await game.evaluate(() => window.sfm.play.holdTime(true));

  // SAVE-04 a: Restart level drops checkpoint 1.
  expect((await stand(game, 10.5, 8.5)).checkpoint).toBe(1);
  await stand(game, 15.5, 8.5);
  await menu(game);
  await game.getByTestId('play-restart').click();
  await playing(game);
  await game.evaluate(() => window.sfm.play.holdTime(true));
  await restarted(game);
  if (await game.getByTestId('play-menu').isVisible()) await resume(game);
  await game.evaluate(() => window.sfm.play.damage(1000));
  await expect(game.getByTestId('play-dead')).toBeVisible();
  await expect(game.getByTestId('play-dead-checkpoint')).toHaveCount(0);
  await expect(game.getByTestId('play-dead-restart')).toBeEnabled({ timeout: 10_000 });
  await game.getByTestId('play-dead-restart').click();
  await restarted(game);
  if (await reloadAndContinue(game)) {
    const s = await now(game);
    seen.continueAfterRestart = { map: await whichMap(game), checkpoint: s.checkpoint, x: s.x, y: s.y };
    expect(s.checkpoint).toBe(0);
  } else {
    seen.continueAfterRestart = 'no Continue';
    await toPlay(game);
  }
  await game.evaluate(() => window.sfm.play.holdTime(true));

  // SAVE-04 b: checkpoint 1 on map 1, to the exit, then dying at once on map 2 (Normal): map 2's start, never map 1's checkpoint.
  expect((await stand(game, 10.5, 8.5)).checkpoint).toBe(1);
  await finishMap(game);
  await toPlay(game);
  await game.evaluate(() => window.sfm.play.holdTime(true));
  expect(await whichMap(game)).toBe(2);
  expect((await now(game)).checkpoint).toBe(0);
  await game.evaluate(() => window.sfm.play.damage(1000));
  await expect(game.getByTestId('play-dead')).toBeVisible();
  await expect(game.getByTestId('play-dead-checkpoint')).toHaveCount(0);
  await expect(game.getByTestId('play-dead-restart')).toBeEnabled({ timeout: 10_000 });
  await game.getByTestId('play-dead-restart').click();
  await restarted(game);
  expect(await whichMap(game)).toBe(2);
  // The same in Persistent: "Back to the start" is map 2's start.
  await menu(game);
  await game.getByTestId('play-respawn-persistent').click();
  await resume(game);
  await game.evaluate(() => window.sfm.play.damage(1000));
  const back = game.getByTestId('play-dead-checkpoint');
  await expect(back).toBeEnabled({ timeout: 10_000 });
  seen.persistentDeadLabel = await back.textContent();
  await expect(back).toContainText('Back to the start');
  await back.click();
  await expect(game.getByTestId('play-dead')).toHaveCount(0);
  const p2 = await now(game);
  seen.persistentBack = { map: await whichMap(game), checkpoint: p2.checkpoint, x: p2.x, y: p2.y };
  expect(await whichMap(game)).toBe(2);
  expect(p2.checkpoint).toBe(0);
  expect(atStart(p2)).toBe(true);

  // SAVE-04 c: a checkpoint on map 2, then New game from the title: map 1, no checkpoint; Continue then is that new game.
  expect((await stand(game, 12.5, 8.5)).checkpoint).toBe(1);
  await game.reload();
  await expect(game.getByTestId('title-screen')).toBeVisible({ timeout: 60_000 });
  await game.getByTestId('title-new').click();
  await toPlay(game);
  await game.evaluate(() => window.sfm.play.holdTime(true));
  const n1 = await now(game);
  seen.newGame = { map: await whichMap(game), checkpoint: n1.checkpoint };
  expect(await whichMap(game)).toBe(1);
  expect(n1.checkpoint).toBe(0);
  expect(atStart(n1)).toBe(true);
  if (await reloadAndContinue(game)) {
    const s = await now(game);
    seen.continueAfterNewGame = { map: await whichMap(game), checkpoint: s.checkpoint };
    expect(await whichMap(game)).toBe(1);
    expect(s.checkpoint).toBe(0);
  } else seen.continueAfterNewGame = 'no Continue';
  console.log('CKQA shell:', JSON.stringify(seen));
  test.info().annotations.push({ type: 'ckqa', description: JSON.stringify(seen) });
  expect(errors).toEqual([]);
  await close();
});
