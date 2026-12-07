/**
 * QA (QPL): an exported game opened offline from a file, played from its title screen with the mouse, as a player gets
 * it: only the modes with maps are offered (no Co-op here), map cards with pictures, Horde with a number of waves and
 * Endless, Deathmatch to a score and with No limit, Campaign Select for two campaigns, and Continue.
 */
import { expect, test, type Browser, type Page } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { collectErrors } from './helpers';

const OUT = join(process.cwd(), '.agents', 'qpl', 'pw-files');

async function openGame(browser: Browser, file: string) {
  const ctx = await browser.newContext();
  await ctx.setOffline(true);
  const game = await ctx.newPage();
  const errors = collectErrors(game);
  const requests: string[] = [];
  game.on('request', (r) => {
    if (!/^(file|data|blob):/.test(r.url())) requests.push(r.url());
  });
  await game.goto(pathToFileURL(file).href);
  await expect(game.getByTestId('title-screen')).toBeVisible({ timeout: 60_000 });
  return { game, errors, requests, close: () => ctx.close() };
}

const TITLE = ['title-continue', 'title-new', 'title-coop', 'title-horde', 'title-multiplayer', 'title-join'] as const;
async function titleButtons(page: Page): Promise<string[]> {
  await expect(page.getByTestId('title-screen')).toBeVisible({ timeout: 60_000 });
  const out: string[] = [];
  for (const id of TITLE) if (await page.getByTestId(id).count()) out.push(id);
  return out;
}

/** Start the match on the setup screen and hold the game's clock. */
async function start(game: Page): Promise<void> {
  await game.getByTestId('mp-start-bots').click();
  await expect(game.getByTestId('play-view')).toBeVisible();
  await expect.poll(() => game.evaluate(() => window.sfm.play.state()?.frames ?? 0), { timeout: 60_000 }).toBeGreaterThan(2);
  await game.evaluate(() => window.sfm.play.holdTime(true));
}

const status = (game: Page) => game.evaluate(() => window.sfm.play.match()!.status!);

/** Kill the bot `times` times (waiting for it to come back each time). */
const killBot = (game: Page, times: number) =>
  game.evaluate((times) => {
    const p = window.sfm.play;
    const bot = () => p.match()!.fighters.find((f) => f.kind === 'bot')!;
    for (let i = 0; i < times; i++) {
      for (let t = 0; t < 12 && bot().dead; t += 0.1) {
        p.setCondition(100, 100);
        p.simulate({}, 0.1);
      }
      p.hurtFighter(bot().slot, 1000, 0);
    }
    return p.match()!.status!;
  }, times);

test('an exported game opened offline: its modes, map cards, Horde waves and Endless, Deathmatch to 5 and No limit, Campaign Select and Continue', async ({
  page,
  browser,
}) => {
  test.setTimeout(360_000);
  const errors = collectErrors(page);
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  const ids = await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('Export QA', 'starter-room');
    const first = sfm.getProject()!.levels[0].id;
    const harbour = sfm.addMap('starter-room', 'Harbour')!;
    // Campaign maps only (no Co-op map in this game).
    sfm.setMapTypes(first, { campaign: true, coop: false });
    sfm.setMapTypes(harbour, { campaign: true, coop: false });
    const night = sfm.story.addCampaign('Night Shift', [sfm.story.addEpisode('Arrival', [first])], { description: 'One long night.' });
    const coast = sfm.story.addCampaign('The Coast', [sfm.story.addEpisode('The Harbour', [harbour])], { description: 'Down by the sea.' });
    const waves = sfm.newMap({ type: 'horde', name: 'Waves' });
    const pit = sfm.newMap({ type: 'arena', name: 'Pit' });
    sfm.setGameSettings({
      multiplayer: {
        enabled: true,
        internet: false,
        horde: { waves: 2, firstWave: 1, growth: 0, breakTime: 3, bossEvery: 0, enemies: ['zombie'] },
        deathmatch: { fragLimit: 5, timeLimit: 10, spawnProtection: 0 },
      },
    });
    localStorage.setItem('sfm.play.touch', 'off');
    return { first, harbour, night, coast, waves: waves.id, pit: pit.id };
  });
  expect(ids.night && ids.coast).toBeTruthy();
  const out = await page.evaluate(() => window.sfm.exportGame({}));
  expect(out, 'export').toBeTruthy();
  mkdirSync(OUT, { recursive: true });
  const file = join(OUT, 'export-qa.html');
  writeFileSync(file, Buffer.from(out!.base64, 'base64'));
  expect(errors).toEqual([]);

  const { game, errors: gameErrors, requests, close } = await openGame(browser, file);
  await game.evaluate(() => localStorage.setItem('sfm.play.touch', 'off'));
  // Campaign, Horde, Multiplayer and Join a Game; no Co-op (no map is for it), nothing to continue yet.
  expect(await titleButtons(game)).toEqual(['title-new', 'title-horde', 'title-multiplayer', 'title-join']);
  await game.getByTestId('title-screen').screenshot({ path: join(OUT, 'title.png') });

  // Horde, alone: only the Horde map, as a card with its picture; 2 waves (the game's setting).
  await game.getByTestId('title-horde').click();
  await game.getByTestId('mp-name').fill('Tester');
  await game.getByTestId('mp-solo-menu').click();
  await expect(game.getByTestId('mp-map').getByRole('radio')).toHaveText(['Waves']);
  await expect(game.getByTestId('mp-map-pic')).toHaveAttribute('src', /^data:image\/jpeg;base64,/);
  await game.getByTestId('mp-rules').locator('summary').click();
  await expect(game.getByTestId('mp-rule-waves')).toHaveValue('2');
  await game.getByTestId('mp-screen').screenshot({ path: join(OUT, 'horde-setup.png') });
  await start(game);
  await game.evaluate(() => window.sfm.play.simulate({}, 6));
  await expect(game.getByTestId('match-wave')).toContainText('Wave 1 of 2');
  expect((await status(game)).waves).toBe(2);

  // Horde again, Endless for this match.
  await game.reload();
  expect(await titleButtons(game)).toEqual(['title-new', 'title-horde', 'title-multiplayer', 'title-join']);
  await game.getByTestId('title-horde').click();
  await game.getByTestId('mp-solo-menu').click();
  await game.getByTestId('mp-rules').locator('summary').click();
  await game.getByTestId('mp-rule-waves-none').click();
  await expect(game.getByTestId('mp-rule-waves')).toHaveCount(0);
  await start(game);
  await game.evaluate(() => window.sfm.play.simulate({}, 6));
  await expect(game.getByTestId('match-wave')).toContainText('Wave 1 ·');
  await expect(game.getByTestId('match-wave')).not.toContainText(' of ');
  expect((await status(game)).waves).toBe(0);

  // Deathmatch with a bot: only the Arena map; play to 5 (the game's setting) with a 10 minute clock.
  await game.reload();
  await game.getByTestId('title-multiplayer').click();
  await game.getByTestId('mp-bots-menu').click();
  await game.getByTestId('mp-mode-deathmatch').click();
  await game.getByTestId('mp-bots').fill('1');
  await expect(game.getByTestId('mp-map').getByRole('radio')).toHaveText(['Pit']);
  await expect(game.getByTestId('mp-map-pic')).toHaveAttribute('src', /^data:image\/jpeg;base64,/);
  await game.getByTestId('mp-rules').locator('summary').click();
  await expect(game.getByTestId('mp-rule-score')).toHaveValue('5');
  await start(game);
  await expect(game.getByTestId('match-clock')).toContainText(/^\s*(10:00|9:5\d)/);
  let s = await killBot(game, 4);
  expect(s.phase).toBe('playing');
  s = await killBot(game, 1);
  expect(s.phase).toBe('over');
  expect(s.result).toBe('Tester wins with 5 kills!');

  // Deathmatch with No limit for score and time: no clock; past 5 kills; the player ends it from the Esc menu.
  await game.reload();
  await game.getByTestId('title-multiplayer').click();
  await game.getByTestId('mp-bots-menu').click();
  await game.getByTestId('mp-mode-deathmatch').click();
  await game.getByTestId('mp-bots').fill('1');
  await game.getByTestId('mp-rules').locator('summary').click();
  await game.getByTestId('mp-rule-score-none').click();
  await game.getByTestId('mp-rule-time-none').click();
  await start(game);
  await expect(game.getByTestId('match-clock')).toHaveCount(0);
  s = await killBot(game, 7);
  expect(s.phase).toBe('playing');
  expect(s.scores.find((l) => l.slot === 0)!.frags).toBe(7);
  await game.evaluate(() => {
    const p = window.sfm.play;
    if (p.state()!.dead) {
      p.simulate({}, 2);
      p.respawn();
    }
  });
  await game.getByTestId('play-pause').click();
  await game.getByTestId('mpx-end').click();
  await game.getByTestId('mpx-end-yes').click();
  expect((await status(game)).result).toBe('The host ended the match.');

  // Campaign: two campaigns, so Campaign Select; the second one plays its first map.
  await game.reload();
  await game.getByTestId('title-new').click();
  const cards = game.getByTestId('campaign-select').locator('[data-testid^="campaign-select-card-"]');
  await expect(cards).toHaveCount(2);
  await expect(cards.nth(1)).toContainText('The Coast');
  await cards.nth(1).click();
  await game.getByTestId('campaign-select-play').click();
  await game.getByTestId('episode-card-go').click();
  const where = () => game.evaluate(() => ({ screen: window.sfm.shell.screen(), level: window.sfm.shell.position()?.levelId ?? null }));
  await expect.poll(where, { timeout: 30_000 }).toEqual({ screen: 'play', level: ids.harbour });
  // Opened again: Continue goes on there.
  await game.reload();
  expect(await titleButtons(game)).toEqual(['title-continue', 'title-new', 'title-horde', 'title-multiplayer', 'title-join']);
  await expect(game.getByTestId('title-continue')).toContainText('Harbour');
  await game.getByTestId('title-continue').click();
  await game.getByTestId('episode-card-go').click();
  await expect.poll(where, { timeout: 30_000 }).toEqual({ screen: 'play', level: ids.harbour });
  expect(gameErrors).toEqual([]);
  expect(requests).toEqual([]);
  await close();
});
