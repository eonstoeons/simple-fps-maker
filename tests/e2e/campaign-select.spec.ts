/**
 * Spec 1 §6.2 Campaign Select. An exported game with two campaigns, opened offline: Campaign opens a card for each
 * (cover, name, description, number of episodes); picking the second plays its first map, and Continue goes on in it.
 * One campaign (or one campaign previewed from the editor): Campaign starts straight in, as before.
 */
import { expect, test, type Browser, type Page } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { collectErrors } from './helpers';

const OUT = join(process.cwd(), '.agents', 'tidy', 'pw-files');

async function fresh(page: Page, name: string): Promise<void> {
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await page.evaluate(async (n) => {
    await window.sfm.newProject(n, 'starter-room');
  }, name);
  await expect(page.getByTestId('editor')).toBeVisible();
}

/** Three maps; "Night Shift" plays the first, "The Coast" (with a cover) the other two, one episode each. */
async function twoCampaigns(page: Page): Promise<{ first: string; harbour: string; lighthouse: string; night: string; coast: string }> {
  return page.evaluate(async () => {
    const sfm = window.sfm;
    const blue = Array.from({ length: 16 }, (_, y) => Array.from({ length: 16 }, (_, x) => ((x + y) % 4 < 2 ? '#2a5a8a' : '#c8d8e8')));
    const cover = await sfm.addArt('Coast cover', 'sprite', blue);
    const first = sfm.getProject()!.levels[0].id;
    const harbour = sfm.addMap('starter-room', 'Harbour')!;
    const lighthouse = sfm.addMap('starter-room', 'Lighthouse')!;
    const e1 = sfm.story.addEpisode('Arrival', [first]);
    const e2 = sfm.story.addEpisode('The Harbour', [harbour]);
    const e3 = sfm.story.addEpisode('The Lighthouse', [lighthouse]);
    const night = sfm.story.addCampaign('Night Shift', [e1], { description: 'One long night at the station.' });
    const coast = sfm.story.addCampaign('The Coast', [e2, e3], { description: 'Down by the sea.', cover });
    return { first, harbour, lighthouse, night: night!, coast: coast! };
  });
}

async function openGame(browser: Browser, file: string): Promise<{ game: Page; errors: string[]; requests: string[]; close: () => Promise<void> }> {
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

const where = (page: Page) => page.evaluate(() => ({ screen: window.sfm.shell.screen(), level: window.sfm.shell.position()?.levelId ?? null }));

test('an exported game with two campaigns: Campaign Select, the second campaign plays its first map, Continue goes on in it (offline)', async ({
  page,
  browser,
}) => {
  test.setTimeout(180_000);
  const errors = collectErrors(page);
  await fresh(page, 'Two Campaigns');
  const ids = await twoCampaigns(page);
  // The export plays the first campaign made; the game has both.
  expect(await page.evaluate(() => window.sfm.getProject()!.settings.export.play)).toBe(`campaign:${ids.night}`);
  const out = await page.evaluate(() => window.sfm.exportGame());
  expect(out, 'export').toBeTruthy();
  mkdirSync(OUT, { recursive: true });
  const file = join(OUT, 'two-campaigns.html');
  writeFileSync(file, Buffer.from(out!.base64, 'base64'));
  expect(errors).toEqual([]);

  const { game, errors: gameErrors, requests, close } = await openGame(browser, file);
  // The game's own title (not the first campaign's), and no episode list here: that is per campaign.
  await expect(game.getByTestId('title-name')).toHaveText('Two Campaigns');
  await expect(game.locator('[data-testid^="title-episode-"]')).toHaveCount(0);
  await game.getByTestId('title-new').click();
  const select = game.getByTestId('campaign-select');
  await expect(select).toBeVisible();
  const cards = select.locator('[data-testid^="campaign-select-card-"]');
  await expect(cards).toHaveCount(2);
  await expect(cards.nth(0)).toContainText('Night Shift');
  await expect(cards.nth(0)).toContainText('One long night at the station.');
  await expect(cards.nth(0)).toContainText('1 episode');
  await expect(cards.nth(1)).toContainText('The Coast');
  await expect(cards.nth(1)).toContainText('Down by the sea.');
  await expect(cards.nth(1)).toContainText('2 episodes');
  // The cover is the picture the campaign was given.
  await expect(cards.nth(1).locator('img')).toHaveAttribute('src', /^data:image\/png;base64,/);
  await expect(cards.nth(0).locator('img')).toHaveCount(0);
  // The first campaign is picked to start with; Back returns to the title screen.
  await expect(cards.nth(0)).toHaveAttribute('aria-pressed', 'true');
  await game.getByTestId('campaign-select-back').click();
  await expect(game.getByTestId('title-screen')).toBeVisible();
  await game.getByTestId('title-new').click();
  // Pick The Coast: its episodes show; Play starts its first episode's title card, then its first map.
  await cards.nth(1).click();
  await expect(cards.nth(1)).toHaveAttribute('aria-pressed', 'true');
  await expect(cards.nth(0)).toHaveAttribute('aria-pressed', 'false');
  await expect(select.locator('[data-testid^="campaign-select-episode-"]')).toHaveText([/The Harbour/, /The Lighthouse/]);
  await game.getByTestId('campaign-select').screenshot({ path: join(OUT, 'campaign-select.png') });
  await game.getByTestId('campaign-select-play').click();
  await expect(game.getByTestId('episode-card-go')).toBeVisible();
  await game.getByTestId('episode-card-go').click();
  await expect.poll(() => where(game), { timeout: 30_000 }).toEqual({ screen: 'play', level: ids.harbour });

  // Opened again: Continue goes on in The Coast (the game was saved there, not in the campaign the export plays).
  await game.reload();
  await expect(game.getByTestId('title-screen')).toBeVisible({ timeout: 60_000 });
  await expect(game.getByTestId('title-continue')).toContainText('Harbour');
  await game.getByTestId('title-continue').click();
  // Saved on an episode's first map: its title card first (as a new game), then the map.
  await expect.poll(() => where(game), { timeout: 30_000 }).toEqual({ screen: 'card', level: ids.harbour });
  await expect(game.getByTestId('episode-card')).toContainText('The Harbour');
  await game.getByTestId('episode-card-go').click();
  await expect.poll(() => where(game), { timeout: 30_000 }).toEqual({ screen: 'play', level: ids.harbour });
  expect(gameErrors).toEqual([]);
  expect(requests).toEqual([]);
  await close();
});

test('one campaign, or one campaign previewed from the editor: Campaign starts straight in', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  await fresh(page, 'Previews');
  // One campaign: Play from Title Screen (the game as exported) goes straight in, as before.
  const first = await page.evaluate(() => {
    const sfm = window.sfm;
    const id = sfm.getProject()!.levels[0].id;
    sfm.story.addCampaign('Night Shift', [sfm.story.addEpisode('Arrival', [id])]);
    return id;
  });
  await page.getByTestId('play-from-title').click();
  await expect(page.getByTestId('title-name')).toHaveText('Night Shift');
  await page.getByTestId('title-new').click();
  await expect(page.getByTestId('episode-card-go')).toBeVisible();
  await expect(page.getByTestId('campaign-select')).toHaveCount(0);
  await page.getByTestId('episode-card-go').click();
  await expect.poll(() => where(page), { timeout: 30_000 }).toEqual({ screen: 'play', level: first });
  await page.evaluate(() => window.sfm.play.stop());
  await expect(page.getByTestId('editor')).toBeVisible();
  // A second campaign: previewing one of them (sfm.play.startGame, the Campaigns tab's Play) plays that one, no Campaign Select.
  const coast = await page.evaluate(() => {
    const sfm = window.sfm;
    const harbour = sfm.addMap('starter-room', 'Harbour')!;
    return sfm.story.addCampaign('The Coast', [sfm.story.addEpisode('The Harbour', [harbour])])!;
  });
  expect(await page.evaluate((c) => window.sfm.play.startGame(`campaign:${c}`), coast)).toBe(true);
  await expect(page.getByTestId('title-name')).toHaveText('The Coast');
  await page.getByTestId('title-new').click();
  await expect(page.getByTestId('episode-card-go')).toBeVisible();
  await expect(page.getByTestId('campaign-select')).toHaveCount(0);
  await page.evaluate(() => window.sfm.play.stop());
  await expect(page.getByTestId('editor')).toBeVisible();
  // Play from Title Screen with both: Campaign Select; Esc goes back to the title screen.
  await page.getByTestId('play-from-title').click();
  await expect(page.getByTestId('title-name')).toHaveText('Previews');
  await page.getByTestId('title-new').click();
  await expect(page.getByTestId('campaign-select').locator('[data-testid^="campaign-select-card-"]')).toHaveCount(2);
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('title-screen')).toBeVisible();
  expect(errors).toEqual([]);
});
