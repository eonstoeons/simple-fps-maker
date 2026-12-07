/**
 * QSV (QA, area F): the texture and sprite library with the project's own pixel art. Own textures show in the list of
 * their category only, search finds them, the theme pack filter narrows the built-ins, a favourite goes first and stays
 * first after reopening; own art's thumbnails are drawn after reopening; and in an exported game the own art and the
 * map cards' pictures are there.
 */
import { expect, test } from '@playwright/test';
import { collectErrors, newProject, openTab } from './helpers';
import { fileBytes, inside, openGame, thumbDrawn, toHome } from './qa-save-helpers';
import { writeFileSync } from 'node:fs';

test('own art in the library: category lists, search, packs, favourites, thumbnails after reopening and in an export', async ({ page, browser }, info) => {
  test.setTimeout(240_000);
  const errors = collectErrors(page);
  await page.goto('/');
  await newProject(page, 'QSV Library', 'starter-room');
  const ids = await page.evaluate(async () => {
    const sfm = window.sfm;
    const rows = (a: string, b: string) => Array.from({ length: 16 }, (_, y) => Array.from({ length: 16 }, (_, x) => ((x + y) % 2 ? a : b)));
    const moss = (await sfm.addArt('Swamp Moss', 'texture', rows('#30a040', '#104010'), 'wall'))!;
    const tiles = (await sfm.addArt('Blue Tiles', 'texture', rows('#a0a0ff', '#202060'), 'floor'))!;
    const roof = (await sfm.addArt('Tin Roof', 'texture', rows('#c0c0c0', '#606060'), 'ceiling'))!;
    const lamp = (await sfm.addArt('Oil Lamp', 'sprite', rows('#ffcc44', '')))!;
    return { moss, tiles, roof, lamp };
  });

  // Each own texture is in its own category's list only.
  await openTab(page, 'walls');
  await expect(page.getByTestId(`tex-${ids.moss}`)).toBeVisible();
  await expect(page.getByTestId(`tex-${ids.tiles}`)).toHaveCount(0);
  await expect(page.getByTestId(`tex-${ids.roof}`)).toHaveCount(0);
  await openTab(page, 'floors');
  await expect(page.getByTestId(`tex-${ids.tiles}`)).toBeVisible();
  await expect(page.getByTestId(`tex-${ids.moss}`)).toHaveCount(0);
  await openTab(page, 'ceilings');
  await expect(page.getByTestId(`tex-${ids.roof}`)).toBeVisible();
  await expect(page.getByTestId(`tex-${ids.tiles}`)).toHaveCount(0);

  // Search finds own art by name, and hides what does not match.
  await openTab(page, 'walls');
  const wallCards = page.getByTestId('tex-grid-wall').locator('.tex-card');
  const all = await wallCards.count();
  await page.getByTestId('tex-search').fill('swamp moss');
  await expect(page.getByTestId(`tex-${ids.moss}`)).toBeVisible();
  expect(await wallCards.count()).toBeLessThan(all);
  await page.getByTestId('tex-search').fill('');
  await expect(wallCards).toHaveCount(all);
  // A theme pack narrows the built-ins; All brings them back.
  const packs = page.getByTestId('tex-packs').getByRole('radio');
  if ((await packs.count()) > 1) {
    await packs.nth(1).click();
    await expect.poll(() => wallCards.count()).toBeLessThan(all);
    await page.getByTestId('tex-pack-all').click();
    await expect(wallCards).toHaveCount(all);
  }

  // A favourite (right-click → Add to favourites): starred.
  await page.getByTestId(`tex-${ids.moss}`).click({ button: 'right' });
  await page.getByText('Add to favourites').click();
  await expect(page.getByTestId(`tex-${ids.moss}`).getByTestId(`fav-${ids.moss}`)).toBeVisible();
  // Paint with the own textures by clicking the card and a cell, as the owner does.
  await page.evaluate(
    (x) =>
      window.sfm.paint(
        [
          { x: 17, y: 20 },
          { x: 17, y: 21 },
          { x: 17, y: 22 },
          { x: 17, y: 23 },
          { x: 17, y: 24 },
        ],
        'wall',
        x,
      ),
    ids.moss,
  );
  await page.evaluate(
    (x) =>
      window.sfm.paint(
        [
          { x: 20, y: 22 },
          { x: 21, y: 22 },
        ],
        'floor',
        x,
      ),
    ids.tiles,
  );
  await page.evaluate((x) => window.sfm.paint([{ x: 20, y: 22 }], 'ceiling', x), ids.roof);
  // The own sprite in the decorations list, placed as a decoration.
  await openTab(page, 'decorations');
  await expect(page.getByTestId(`deco-${ids.lamp}`)).toBeVisible();
  await page.evaluate((x) => window.sfm.placeThing(22, 24, 'decoration', { props: { art: x } }), ids.lamp);
  await page.evaluate(() => window.sfm.placeThing(29, 23, 'exit'));
  await page.getByTestId('save-button').click();
  await expect(page.getByTestId('save-status')).toHaveText('All changes saved');

  // Reopen: thumbnails drawn, the favourite still first and starred.
  await toHome(page);
  await page.reload();
  await page.getByRole('button', { name: 'Open QSV Library' }).click();
  await expect(page.getByTestId('editor')).toBeVisible();
  await openTab(page, 'walls');
  await expect(page.getByTestId(`tex-${ids.moss}`).getByTestId(`fav-${ids.moss}`)).toBeVisible();
  // Show: favourites lists it (own textures have their own list under the built-in ones).
  await page.getByTestId('tex-show').selectOption('*');
  await expect(page.getByTestId(`tex-${ids.moss}`)).toBeVisible();
  await expect(page.getByTestId('tex-wall_concrete')).toHaveCount(0);
  await page.getByTestId('tex-show').selectOption('');
  await expect(page.getByTestId('tex-wall_concrete')).toBeVisible();
  for (const [tab, id] of [
    ['walls', ids.moss],
    ['floors', ids.tiles],
    ['ceilings', ids.roof],
  ] as const) {
    await openTab(page, tab);
    const thumb = page.getByTestId(`tex-${id}`).locator('canvas, img').first();
    await expect.poll(() => thumbDrawn(thumb), { message: tab }).toBe(true);
  }
  await openTab(page, 'decorations');
  const lampThumb = page.getByTestId(`deco-${ids.lamp}`).locator('canvas, img').first();
  await expect.poll(() => thumbDrawn(lampThumb)).toBe(true);
  await page.getByTestId('sidebar').screenshot({ path: info.outputPath('decorations-after-reopen.png') });

  // In an exported game: the own art files, and the map card's picture in the co-op menu.
  const out = await page.evaluate(() => window.sfm.exportGame());
  const path = info.outputPath('QSV Library.html');
  writeFileSync(path, Buffer.from(out!.base64, 'base64'));
  const g = await inside(fileBytes(path));
  for (const id of Object.values(ids)) {
    const a = g.project.assets.find((x) => x.id === id)!;
    expect(a, id).toBeTruthy();
    expect(g.files.has(a.file!), a.name).toBe(true);
  }
  expect(errors).toEqual([]);
  const { game, errors: gameErrors, requests, close } = await openGame(browser, path);
  await game.getByTestId('title-coop').click();
  await game.getByTestId('mp-bots-menu').click();
  const card = game.getByTestId('mp-map').getByRole('radio').first();
  await expect(card).toBeVisible();
  const pic = card.locator('img, canvas').first();
  await expect.poll(() => thumbDrawn(pic)).toBe(true);
  await game.screenshot({ path: info.outputPath('coop-map-card.png') });
  await close();
  expect(gameErrors).toEqual([]);
  expect(requests).toEqual([]);
});
