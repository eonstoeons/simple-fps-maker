/**
 * Critic 3 (editor) probes for the new floor and ceiling tools' edge cases. Print and screenshot.
 */
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { cellPoint, collectErrors, openTab } from './helpers';

const SHOTS = '.agents/critic3-editor/shots';
mkdirSync(SHOTS, { recursive: true });

async function pickRoom(page: Page, x: number, y: number, add = false) {
  const p = await cellPoint(page, x, y);
  if (add) await page.keyboard.down('Shift');
  await page.mouse.dblclick(p.x, p.y);
  if (add) await page.keyboard.up('Shift');
}

/** One room 3..16 x 3..12 with a lift, water, stairs and a player start. */
async function oddRoom(page: Page) {
  await page.goto('/');
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
  return page.evaluate(async () => {
    const s = window.sfm;
    await s.newProject('Odd Room', 'empty');
    s.createRoom(2, 2, 16, 12);
    s.placePlayerStart(4, 4, 0);
    const lift = s.setLift(
      [
        { x: 5, y: 9 },
        { x: 6, y: 9 },
        { x: 5, y: 10 },
        { x: 6, y: 10 },
      ],
      { to: 2 },
    );
    const water = s.setWater({ x: 10, y: 8, w: 4, h: 4 }, { depth: 'shallow' });
    const stairs = s.createStairs({ x: 14, y: 4 }, { x: 16, y: 4 });
    const hole = s.paint([{ x: 9, y: 4 }], 'floor', 'open');
    const err = s.lastError();
    s.placeThing(8, 11, 'enemy_zombie');
    return { lift, water, stairs, hole, err };
  });
}

const cellsInfo = (page: Page) =>
  page.evaluate(() => {
    const out: Record<string, unknown> = {};
    for (const [n, x, y] of [
      ['plain', 8, 6],
      ['lift', 5, 9],
      ['water', 11, 9],
      ['stair', 15, 4],
      ['hole', 9, 4],
      ['start', 4, 4],
    ] as const) {
      const c = window.sfm.getCell(x, y)!;
      out[n] = { floor: c.floor, ceiling: c.ceiling, step: c.wall, h: c.floorHeight, light: c.light, lift: !!c.lift, water: !!window.sfm.getWater(x, y) };
    }
    return out;
  });

test('R1 lift, water, stairs, hole: apply, restyle with furniture, reset', async ({ page }) => {
  const errors = collectErrors(page);
  console.log('SETUP', JSON.stringify(await oddRoom(page)));
  await expect(page.getByTestId('editor')).toBeVisible();
  console.log('BEFORE', JSON.stringify(await cellsInfo(page)));
  await page.keyboard.press('v');
  await pickRoom(page, 8, 6);
  console.log('SELECTED', await page.locator('.prop-summary').textContent());
  await page.screenshot({ path: `${SHOTS}/r1-odd-room-selected.png` });
  await openTab(page, 'floors');
  await page.getByTestId('tex-floor_wood').click();
  await page.getByTestId('tex-apply-rooms').click();
  console.log('AFTER APPLY FLOOR', JSON.stringify(await cellsInfo(page)));
  await page.keyboard.press('Control+z');
  // Restyle with furniture.
  const things0 = await page.evaluate(() => window.sfm.things().map((t) => t.id));
  await page.getByTestId('prop-restyle').click();
  for (const style of ['office', 'lab', 'warehouse', 'library', 'kitchen']) {
    const has = await page.getByTestId('restyle-style').locator(`option[value="${style}"]`).count();
    if (!has) continue;
    await page.getByTestId('restyle-style').selectOption(style);
    break;
  }
  const style = await page.getByTestId('restyle-style').inputValue();
  await page.getByTestId('restyle-furniture').focus();
  await page.keyboard.press('Space');
  await page.screenshot({ path: `${SHOTS}/r1-restyle-dialog.png` });
  await page.getByTestId('restyle-go').click();
  const added = await page.evaluate(
    (before) =>
      window.sfm
        .things()
        .filter((t) => !before.includes(t.id))
        .map((t) => {
          const x = Math.floor(t.x);
          const y = Math.floor(t.y);
          const c = window.sfm.getCell(x, y)!;
          return `${t.type}${t.props?.art ? ':' + t.props.art : ''}@${x},${y}${c.lift ? ' ON-LIFT' : ''}${window.sfm.getWater(x, y) ? ' IN-WATER' : ''}${c.floor === 'open' ? ' ON-HOLE' : ''} h${c.floorHeight}`;
        }),
    things0,
  );
  console.log('STYLE', style, 'FURNITURE', added.length, JSON.stringify(added));
  console.log('AFTER RESTYLE', JSON.stringify(await cellsInfo(page)));
  console.log('PROBLEMS', JSON.stringify(await page.evaluate(() => window.sfm.problems().map((p) => `${p.level}: ${p.message}`))));
  await page.screenshot({ path: `${SHOTS}/r1-after-restyle.png` });
  // Reset to default.
  await page.getByTestId('prop-reset-textures').click();
  console.log('AFTER RESET', JSON.stringify(await cellsInfo(page)));
  console.log('ERRORS', JSON.stringify(errors));
});

test('R2 a huge map: select, apply, replace, restyle times', async ({ page }) => {
  test.setTimeout(180_000);
  const errors = collectErrors(page);
  await page.goto('/');
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
  await page.evaluate(async () => {
    const s = window.sfm;
    await s.newProject('Huge', 'empty');
    s.buildLevel(
      {
        width: 256,
        height: 256,
        rooms: [
          { id: 'a', x: 1, y: 1, w: 200, h: 200 },
          { id: 'b', x: 204, y: 1, w: 50, h: 50 },
        ],
        links: [{ from: 'a', to: 'b' }],
        start: 'a',
      },
      { replace: true },
    );
  });
  await expect(page.getByTestId('editor')).toBeVisible();
  await page.keyboard.press('v');
  const t0 = Date.now();
  await pickRoom(page, 100, 100);
  await expect(page.locator('.prop-summary')).toContainText('floor');
  console.log('SELECT ROOM ms', Date.now() - t0, await page.locator('.prop-summary').textContent());
  await openTab(page, 'floors');
  await page.getByTestId('tex-floor_wood').click();
  const t1 = Date.now();
  await page.getByTestId('tex-apply-rooms').click();
  await expect.poll(() => page.evaluate(() => window.sfm.getCell(100, 100)!.floor)).toBe('floor_wood');
  console.log('APPLY ms', Date.now() - t1);
  const t2 = Date.now();
  await page.getByTestId('tex-replace-all').click();
  await page.getByTestId('replace-texture-from').selectOption('floor_wood');
  await page.getByTestId('replace-texture-to').click();
  await page.getByTestId('tex-option-floor_stone').click();
  const t3 = Date.now();
  await page.getByTestId('replace-texture-go').click();
  await expect.poll(() => page.evaluate(() => window.sfm.getCell(100, 100)!.floor)).toBe('floor_stone');
  console.log('REPLACE dialog open ms', t3 - t2, 'replace ms', Date.now() - t3);
  await page.getByTestId('prop-restyle').click();
  await page.getByTestId('restyle-furniture').focus();
  await page.keyboard.press('Space');
  const t4 = Date.now();
  await page.getByTestId('restyle-go').click();
  await expect(page.getByTestId('restyle-dialog')).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => window.sfm.history().undo.at(-1))).toMatch(/Room style/);
  console.log('RESTYLE+FURNITURE ms', Date.now() - t4, 'things', await page.evaluate(() => window.sfm.things().length));
  const t5 = Date.now();
  await page.keyboard.press('Control+z');
  console.log('UNDO ms', Date.now() - t5);
  // Ctrl+A then apply: every room on the map.
  await page.keyboard.press('Control+a');
  const t6 = Date.now();
  await page.getByTestId('tex-floor_grass').click().catch(() => null);
  await page.getByTestId('tex-apply-rooms').click();
  console.log('CTRL+A APPLY ms', Date.now() - t6, 'b room floor', await page.evaluate(() => window.sfm.getCell(220, 20)!.floor));
  console.log('ERRORS', JSON.stringify(errors));
});

test('R3 keyboard only: filters, apply, replace', async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto('/');
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
  await page.evaluate(async () => {
    await window.sfm.newProject('Keys', 'empty');
    window.sfm.createRoom(4, 4, 10, 10);
    window.sfm.placePlayerStart(6, 6, 0);
    window.sfm.select([{ x: 9, y: 9 }]);
    window.sfm.selectRoom(9, 9);
  });
  await expect(page.getByTestId('editor')).toBeVisible();
  await openTab(page, 'floors');
  await page.getByTestId('tab-floors').focus();
  const seen: string[] = [];
  for (let i = 0; i < 60; i++) {
    await page.keyboard.press('Tab');
    const id = await page.evaluate(() => document.activeElement?.getAttribute('data-testid') ?? document.activeElement?.tagName ?? '');
    seen.push(id);
    if (id === 'tex-apply-rooms') break;
  }
  console.log('TAB ORDER to apply', seen.length, JSON.stringify(seen));
  await page.screenshot({ path: `${SHOTS}/r3-focus-apply.png` });
  await page.keyboard.press('Tab');
  console.log('NEXT', await page.evaluate(() => document.activeElement?.getAttribute('data-testid')));
  await page.keyboard.press('Tab');
  const card = await page.evaluate(() => document.activeElement?.getAttribute('data-testid'));
  console.log('CARD', card);
  await page.keyboard.press('Enter'); // pick that card
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Shift+Tab');
  console.log('BACK ON', await page.evaluate(() => document.activeElement?.getAttribute('data-testid')));
  await page.keyboard.press('Enter');
  console.log('FLOOR NOW', await page.evaluate(() => window.sfm.getCell(9, 9)!.floor));
  // The right-click menu by keyboard (ContextMenu key / Shift+F10) on a card?
  await page.getByTestId('tex-floor_wood').focus();
  await page.keyboard.press('Shift+F10');
  console.log('Shift+F10 menu items', JSON.stringify(await page.getByRole('menuitem').allInnerTexts().catch(() => [])));
  await page.keyboard.press('Escape');
  console.log('ERRORS', JSON.stringify(errors));
});

test('R4 playtest and offline export show the chosen floors and ceilings', async ({ browser }) => {
  test.setTimeout(180_000);
  const ctx = await browser.newContext({ acceptDownloads: true, viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage();
  const errors = collectErrors(page);
  await page.goto('/');
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
  await page.evaluate(async () => {
    await window.sfm.newProject('Looks Play', 'empty');
    window.sfm.createRoom(4, 4, 12, 12);
    window.sfm.placePlayerStart(6, 9, 0);
    window.sfm.placeThing(13, 9, 'exit');
  });
  await expect(page.getByTestId('editor')).toBeVisible();
  // Use the new tools: lava-free "bloody" floor and an "organic" ceiling picked from the filters.
  await page.keyboard.press('v');
  await pickRoom(page, 9, 9);
  await openTab(page, 'floors');
  await page.getByTestId('tex-condition-bloody').click();
  const floorCard = page.getByTestId('tex-grid-floor').locator('.tex-card').first();
  const floorId = (await floorCard.getAttribute('data-testid'))!.slice(4);
  await floorCard.click();
  await page.getByTestId('tex-apply-rooms').click();
  await openTab(page, 'ceilings');
  await page.getByTestId('tex-structure-open').click();
  const ceilCard = page.getByTestId('tex-grid-ceiling').locator('.tex-card').first();
  const ceilId = (await ceilCard.getAttribute('data-testid'))!.slice(4);
  await ceilCard.click();
  await page.getByTestId('tex-apply-rooms').click();
  console.log('CHOSEN', floorId, ceilId, JSON.stringify(await page.evaluate(() => window.sfm.getCell(9, 9))));
  await page.keyboard.press('Control+s');
  await expect.poll(() => page.evaluate(() => window.sfm.isDirty())).toBe(false);
  const id = await page.evaluate(() => window.sfm.getProject()!.id);
  await page.reload();
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
  if (await page.getByTestId('home').isVisible()) await page.evaluate((p) => window.sfm.openProject(p), id);
  await expect(page.getByTestId('editor')).toBeVisible();
  console.log('AFTER RELOAD', JSON.stringify(await page.evaluate(() => ({ f: window.sfm.getCell(9, 9)!.floor, c: window.sfm.getCell(9, 9)!.ceiling }))));
  await page.screenshot({ path: `${SHOTS}/r4-editor-after-reload.png` });
  // Playtest.
  await page.evaluate(() => window.sfm.play.start());
  await page.evaluate(() => window.sfm.play.holdTime(true));
  await page.evaluate(() => window.sfm.play.face(0, -0.9));
  await page.evaluate(() => window.sfm.play.simulate({}, 0.2));
  await page.screenshot({ path: `${SHOTS}/r4-play-floor.png` });
  await page.evaluate(() => window.sfm.play.face(0, 0.9));
  await page.evaluate(() => window.sfm.play.simulate({}, 0.2));
  await page.screenshot({ path: `${SHOTS}/r4-play-ceiling.png` });
  await page.evaluate(() => window.sfm.play.stop());
  // Export to web, open offline.
  await page.getByTestId('export-button').click();
  await expect(page.getByTestId('export-dialog')).toBeVisible();
  await page.getByTestId('export-platform-html').click();
  await expect(page.getByTestId('export-dialog')).toContainText('The game file will be about');
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByTestId('export-go').click()]);
  const file = resolve('.agents/critic3-editor', 'looks-export.html');
  await download.saveAs(file);
  await ctx.close();
  const gctx = await browser.newContext({ offline: true, viewport: { width: 1280, height: 800 } });
  const game = await gctx.newPage();
  const gameErrors = collectErrors(game);
  await game.goto(pathToFileURL(file).href);
  await expect(game.getByTestId('title-screen')).toBeVisible();
  await game.getByTestId('title-new').click();
  await expect.poll(() => game.evaluate(() => window.sfm.play.state()?.frames ?? 0)).toBeGreaterThan(2);
  await game.evaluate(() => window.sfm.play.holdTime(true));
  await game.evaluate(() => window.sfm.play.face(0, -0.9));
  await game.evaluate(() => window.sfm.play.simulate({}, 0.2));
  await game.screenshot({ path: `${SHOTS}/r4-export-floor.png` });
  await game.evaluate(() => window.sfm.play.face(0, 0.9));
  await game.evaluate(() => window.sfm.play.simulate({}, 0.2));
  await game.screenshot({ path: `${SHOTS}/r4-export-ceiling.png` });
  console.log('GAME ERRORS', JSON.stringify(gameErrors), 'EDITOR ERRORS', JSON.stringify(errors));
  await gctx.close();
});

test('R5 a room with a rug: what "this room" means for Restyle and Reset', async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto('/');
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
  const carpet = await page.evaluate(async () => {
    const s = window.sfm;
    await s.newProject('Rug Room', 'empty');
    s.createRoom(2, 2, 14, 12);
    s.placePlayerStart(3, 3, 0);
    const carpet = s.textures({ category: 'floor', search: 'carpet' })[0].id;
    const cells = [];
    for (let x = 6; x <= 10; x++) for (let y = 5; y <= 9; y++) cells.push({ x, y });
    s.paint(cells, 'floor', carpet);
    return carpet;
  });
  await expect(page.getByTestId('editor')).toBeVisible();
  await page.keyboard.press('v');
  await pickRoom(page, 8, 7);
  console.log('DBL-CLICK ON RUG selects', await page.locator('.prop-summary').textContent(), '(room interior is 12x10 = 120)');
  await page.keyboard.press('Escape');
  await pickRoom(page, 4, 10);
  console.log('DBL-CLICK OFF RUG selects', await page.locator('.prop-summary').textContent());
  await page.keyboard.press('Escape');
  // Right-click the rug: "Restyle this room…".
  const p = await cellPoint(page, 8, 7);
  await page.mouse.click(p.x, p.y, { button: 'right' });
  await page.getByRole('menuitem', { name: /Restyle this room/ }).click();
  await page.getByTestId('restyle-style').selectOption('lab');
  console.log('DIALOG SAYS', await page.getByTestId('restyle-count').innerText(), '| button', await page.getByTestId('restyle-go').innerText());
  await page.getByTestId('restyle-go').click();
  const look = (x: number, y: number) => page.evaluate(([px, py]) => window.sfm.getCell(px, py)!.floor + '/' + window.sfm.getCell(px, py)!.ceiling, [x, y] as const);
  console.log('AFTER "Restyle this room" on the rug: rug', await look(8, 7), '| rest of room', await look(4, 10), '| wall', await page.evaluate(() => window.sfm.getCell(2, 2)!.wall));
  await page.screenshot({ path: `${SHOTS}/r5-restyle-this-room-rug.png` });
  // Ceiling layer view.
  await page.keyboard.press('Shift+c');
  await page.screenshot({ path: `${SHOTS}/r5-restyle-this-room-rug-ceilings.png` });
  await page.keyboard.press('Shift+c');
  await page.keyboard.press('Control+z');
  // Reset from the right-click menu on the floor around the rug after the whole room was restyled by the API.
  await page.evaluate(() => window.sfm.applyRoomStyle({ x: 2, y: 2, w: 14, h: 12 }, 'lab'));
  console.log('API restyled whole room', await look(8, 7), await look(4, 10));
  await page.keyboard.press('Escape');
  const q = await cellPoint(page, 4, 10);
  await page.mouse.click(q.x, q.y, { button: 'right' });
  await page.getByRole('menuitem', { name: /Reset this room to default textures/ }).click();
  console.log('AFTER "Reset this room": spot', await look(4, 10), '| centre', await look(8, 7), '| another', await look(14, 4));
  await page.screenshot({ path: `${SHOTS}/r5-reset-this-room.png` });
  console.log('ERRORS', JSON.stringify(errors));
});
