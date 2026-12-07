/**
 * Spec 1 §6 through the real UI: the title screen offers Campaign, Co-op, Horde, Multiplayer and Join a Game only when
 * each can be played; the menus offer only their modes; maps are picked from cards with an automatic picture; the
 * player's name and colour are kept; and an exported game of only Horde and Arena maps works on its own, offline.
 */
import { expect, test, type Browser, type Page } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { collectErrors } from './helpers';

const OUT = join(process.cwd(), '.agents', 'modes', 'pw-files');

async function fresh(page: Page, name: string): Promise<void> {
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await page.evaluate(async (n) => {
    await window.sfm.newProject(n, 'starter-room');
  }, name);
  await expect(page.getByTestId('editor')).toBeVisible();
  const tab = page.getByTestId('tab-maps');
  if ((await tab.getAttribute('aria-selected')) !== 'true') await tab.click();
}

async function newMapIn(page: Page, button: string, name: string): Promise<void> {
  await page.getByTestId(button).click();
  await page.getByTestId('new-map-dialog').locator('input.text-input').first().fill(name);
  await page.getByTestId('create-map').click();
  await expect(page.getByTestId('new-map-dialog')).toHaveCount(0);
}

const TITLE = ['title-new', 'title-coop', 'title-horde', 'title-multiplayer', 'title-join'] as const;
async function titleButtons(page: Page): Promise<string[]> {
  await expect(page.getByTestId('title-screen')).toBeVisible();
  const out: string[] = [];
  for (const id of TITLE) if (await page.getByTestId(id).count()) out.push(id);
  return out;
}

test('title screen: each mode only when it can be played; menus offer their modes; map cards; name and colour kept', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  await fresh(page, 'Title menus');
  // Map 1 only (Campaign + Co-op).
  await page.getByTestId('play-from-title').click();
  expect(await titleButtons(page)).toEqual(['title-new', 'title-coop', 'title-join']);
  await expect(page.getByTestId('title-new')).toContainText('Campaign');
  await page.getByTestId('title-exit').click();
  await newMapIn(page, 'add-map-horde', 'Waves');
  await newMapIn(page, 'add-map-arena', 'Pit');
  await page.getByTestId('play-from-title').click();
  expect(await titleButtons(page)).toEqual([...TITLE]);
  // Horde: alone, with bots or online; only Horde maps, as cards with their automatic picture.
  await page.getByTestId('title-horde').click();
  await expect(page.getByTestId('mp-title')).toContainText('Horde');
  await page.getByTestId('mp-name').fill('Ada');
  await page.getByTestId('mp-color-3').click();
  await page.getByTestId('mp-solo-menu').click();
  await expect(page.getByTestId('mp-mode-horde')).toBeVisible();
  await expect(page.getByTestId('mp-mode-deathmatch')).toHaveCount(0);
  await expect(page.getByTestId('mp-bots-count')).toHaveText('0');
  await expect(page.getByTestId('mp-map').getByRole('radio')).toHaveCount(1);
  await expect(page.getByTestId('mp-map').getByRole('radio', { name: 'Waves' })).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByTestId('mp-map-pic')).toHaveAttribute('src', /^data:image\/jpeg;base64,/, { timeout: 20_000 });
  await page.getByTestId('mp-map').screenshot({ path: join(OUT, 'map-cards.png') });
  await page.getByTestId('mp-start-bots').click();
  await expect.poll(async () => (await page.evaluate(() => window.sfm.play.match()))?.mode ?? null, { timeout: 20_000 }).toBe('horde');
  // The player's colour and name are kept on this computer.
  expect(await page.evaluate(() => [localStorage.getItem('sfm.play.name'), localStorage.getItem('sfm.play.color')])).toEqual(['Ada', '3']);
  await page.evaluate(() => window.sfm.play.stop());
  await expect(page.getByTestId('editor')).toBeVisible();
  // Multiplayer: Deathmatch and Team only, on the arena map.
  await page.getByTestId('play-from-title').click();
  await page.getByTestId('title-multiplayer').click();
  await expect(page.getByTestId('mp-name')).toHaveValue('Ada');
  await expect(page.getByTestId('mp-color-3')).toHaveAttribute('aria-checked', 'true');
  await page.getByTestId('mp-bots-menu').click();
  await expect(page.getByTestId('mp-mode-deathmatch')).toBeVisible();
  await expect(page.getByTestId('mp-mode-team')).toBeVisible();
  await expect(page.getByTestId('mp-mode-horde')).toHaveCount(0);
  await expect(page.getByTestId('mp-mode-coop')).toHaveCount(0);
  await expect(page.getByTestId('mp-map').getByRole('radio')).toHaveText(['Pit']);
  await page.getByTestId('mp-back').click();
  await page.getByTestId('mp-back').click();
  // Join a Game: straight to the invite code; Back returns to the title screen.
  await page.getByTestId('title-join').click();
  await expect(page.getByTestId('mp-invite-input')).toBeVisible();
  await page.getByTestId('mp-back').click();
  await expect(page.getByTestId('title-screen')).toBeVisible();
  await page.getByTestId('title-exit').click();
  // Multiplayer off: only the campaign.
  await page.evaluate(() => window.sfm.setGameSettings({ multiplayer: { enabled: false } } as never));
  await page.getByTestId('play-from-title').click();
  expect(await titleButtons(page)).toEqual(['title-new']);
  await expect(page.getByTestId('title-new')).toHaveText(/Start/);
  expect(errors).toEqual([]);
});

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

test('an exported game of only Horde and Arena maps opens offline with its modes and map pictures, and plays', async ({ page, browser }) => {
  test.setTimeout(180_000);
  const errors = collectErrors(page);
  await fresh(page, 'Arena Only');
  await newMapIn(page, 'add-map-horde', 'Waves');
  await newMapIn(page, 'add-map-arena', 'Pit');
  // Map 1 is no longer a Campaign or Co-op map: untick both (Map properties).
  await page.getByTestId('map-group-campaign').getByTestId('map-row').click();
  await page.getByTestId('prop-map-type-campaign').uncheck({ force: true });
  await page.getByTestId('prop-map-type-coop').uncheck({ force: true });
  await expect(page.getByTestId('map-group-campaign').getByTestId('map-row')).toHaveCount(0);
  const out = await page.evaluate(() => window.sfm.exportGame());
  expect(out, 'export').toBeTruthy();
  mkdirSync(OUT, { recursive: true });
  const file = join(OUT, 'arena-only.html');
  writeFileSync(file, Buffer.from(out!.base64, 'base64'));
  expect(errors).toEqual([]);

  const { game, errors: gameErrors, requests, close } = await openGame(browser, file);
  expect(await titleButtons(game)).toEqual(['title-horde', 'title-multiplayer', 'title-join']);
  await game.getByTestId('title-multiplayer').click();
  await game.getByTestId('mp-bots-menu').click();
  // The arena's card has the picture the editor took of it.
  await expect(game.getByTestId('mp-map').getByRole('radio')).toHaveText(['Pit']);
  await expect(game.getByTestId('mp-map-pic')).toHaveAttribute('src', /^data:image\/jpeg;base64,/);
  await game.getByTestId('mp-screen').screenshot({ path: join(OUT, 'exported-arena-setup.png') });
  await game.getByTestId('mp-start-bots').click();
  await expect.poll(async () => (await game.evaluate(() => window.sfm.play.match()))?.fighters.length ?? 0, { timeout: 30_000 }).toBeGreaterThan(1);
  expect(gameErrors).toEqual([]);
  expect(requests).toEqual([]);
  await close();
});
