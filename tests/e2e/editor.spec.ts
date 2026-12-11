import { expect, test } from '@playwright/test';
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { cell, cellPoint, clickCell, collectErrors, dragCells, newProject, openTab, problemIds } from './helpers';

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
});

test('build a level with the mouse, save it, and find it again after a reload', async ({ page }) => {
  const errors = collectErrors(page);
  await expect(page.getByTestId('home-empty')).toBeVisible();
  await newProject(page, 'Mouse Built', 'empty');
  expect(await problemIds(page)).toEqual(['no-start', 'no-floor']);

  // Two rooms with the Room tool.
  await page.keyboard.press('r');
  await dragCells(page, [10, 10], [20, 18]);
  await dragCells(page, [30, 10], [38, 18]);
  expect((await cell(page, 15, 14))!.kind).toBe('floor');
  expect((await cell(page, 10, 10))!.kind).toBe('wall');
  expect((await cell(page, 30, 14))!.kind).toBe('wall');

  // A player start in the first room: the second room is now unreachable.
  await page.keyboard.press('p');
  await clickCell(page, 13, 13);
  expect(await problemIds(page)).toContain('unreachable');
  await expect(page.getByTestId('problem-unreachable')).toBeVisible();

  // A corridor between them cuts through both walls and connects them.
  await page.keyboard.press('h');
  await dragCells(page, [18, 14], [32, 14]);
  expect((await cell(page, 20, 14))!.kind).toBe('floor');
  expect((await cell(page, 30, 14))!.kind).toBe('floor');
  expect((await cell(page, 25, 13))!.kind).toBe('wall');
  expect(await problemIds(page)).not.toContain('unreachable');
  // Only the note that there is no exit yet.
  expect(await problemIds(page)).toEqual(['no-exit']);

  // Stairs going up inside the first room.
  await page.keyboard.press('s');
  await dragCells(page, [12, 16], [15, 16]);
  const heights = [];
  for (let x = 12; x <= 15; x++) heights.push((await cell(page, x, 16))!.floorHeight);
  expect(heights).toEqual([1, 2, 3, 4]);

  // A door in the second room's south wall.
  await page.keyboard.press('d');
  await clickCell(page, 34, 18);
  expect((await cell(page, 34, 18))!.door).toEqual({ texture: 'door_metal', key: null });

  // Undo and redo with the keyboard.
  await page.keyboard.press('Control+z');
  expect((await cell(page, 34, 18))!.door).toBeNull();
  await page.keyboard.press('Control+y');
  expect((await cell(page, 34, 18))!.door).not.toBeNull();

  // Save, reload: the project reopens by itself with everything in place.
  await expect(page.getByTestId('save-status')).toHaveText(/Unsaved/);
  await page.keyboard.press('Control+s');
  await expect(page.getByTestId('save-status')).toHaveText('All changes saved');
  await page.reload();
  await expect(page.getByTestId('editor')).toBeVisible();
  expect((await cell(page, 34, 18))!.door).not.toBeNull();
  expect((await cell(page, 14, 16))!.floorHeight).toBe(3);
  await expect(page.getByTestId('save-status')).toHaveText('All changes saved');
  expect(errors).toEqual([]);
});

test('painting tools, brush strokes as one undo step, fill and eraser', async ({ page }) => {
  await newProject(page, 'Painter', 'starter-room');
  // Starter room spans 17..30 × 18..28; paint a wall stroke across it.
  await openTab(page, 'walls');
  await page.getByTestId('tex-wall_brick').click(); // also picks the Wall tool
  await expect(page.locator('[data-tool=wall]')).toHaveAttribute('aria-pressed', 'true');
  await dragCells(page, [20, 22], [26, 22]);
  for (let x = 20; x <= 26; x++) expect((await cell(page, x, 22))!).toMatchObject({ kind: 'wall', wall: 'wall_brick' });
  await page.keyboard.press('Control+z');
  for (let x = 20; x <= 26; x++) expect((await cell(page, x, 22))!.kind).toBe('floor');

  // Floor texture via the library, then the Fill tool on the floor.
  await openTab(page, 'floors');
  await page.getByTestId('tex-floor_tile').click();
  await page.keyboard.press('g');
  await clickCell(page, 22, 22);
  expect((await cell(page, 18, 19))!.floor).toBe('floor_tile');
  expect((await cell(page, 29, 27))!.floor).toBe('floor_tile');

  // Eraser with a 3 × 3 brush.
  await page.keyboard.press('e');
  await page.keyboard.press(']');
  await page.keyboard.press(']');
  await clickCell(page, 24, 24);
  for (const [x, y] of [
    [23, 23],
    [25, 25],
    [24, 24],
  ])
    expect((await cell(page, x, y))!.kind).toBe('empty');
  expect((await cell(page, 22, 24))!.kind).toBe('floor');
});

test('moving around the map: the Grab tool and the scroll bars', async ({ page }) => {
  const errors = collectErrors(page);
  await newProject(page, 'Look Around', 'starter-room');
  await page.evaluate(() => window.sfm.setView({ zoom: 30, x: 0, y: 0 }));
  const view = () => page.evaluate(() => window.sfm.getView());
  const history = () => page.evaluate(() => window.sfm.history().undo.length);
  const undoSteps = await history();

  // The Grab tool (M, or its button) drags the map and changes nothing in it.
  await page.locator('[data-tool=hand]').click();
  await expect(page.locator('[data-tool=hand]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('map-canvas')).toHaveCSS('cursor', 'grab');
  const box = (await page.getByTestId('map-canvas').boundingBox())!;
  const before = await view();
  await page.mouse.move(box.x + 300, box.y + 300);
  await page.mouse.down();
  await page.mouse.move(box.x + 200, box.y + 240, { steps: 5 });
  await page.mouse.up();
  let v = await view();
  expect(v.x - before.x).toBeCloseTo(-100, 0);
  expect(v.y - before.y).toBeCloseTo(-60, 0);
  expect(await history()).toBe(undoSteps);
  await page.keyboard.press('v');
  await page.keyboard.press('m');
  await expect(page.locator('[data-tool=hand]')).toHaveAttribute('aria-pressed', 'true');

  // Dragging the bottom scroll bar's handle to the right shows more of the map to the right.
  await page.evaluate(() => window.sfm.setView({ zoom: 30, x: 0, y: 0 }));
  const thumbX = page.getByTestId('map-scroll-x-thumb');
  const tx = (await thumbX.boundingBox())!;
  expect(tx.width).toBeGreaterThan(20);
  await page.mouse.move(tx.x + tx.width / 2, tx.y + tx.height / 2);
  await page.mouse.down();
  await page.mouse.move(tx.x + tx.width / 2 + 120, tx.y + tx.height / 2, { steps: 6 });
  await page.mouse.up();
  v = await view();
  expect(v.x).toBeLessThan(-200);
  expect(v.y).toBe(0);
  // The handle followed the drag.
  expect((await thumbX.boundingBox())!.x).toBeCloseTo(tx.x + 120, -1);

  // The side scroll bar's handle moves the view up and down.
  const thumbY = page.getByTestId('map-scroll-y-thumb');
  const ty = (await thumbY.boundingBox())!;
  await page.mouse.move(ty.x + ty.width / 2, ty.y + ty.height / 2);
  await page.mouse.down();
  await page.mouse.move(ty.x + ty.width / 2, ty.y + ty.height / 2 + 80, { steps: 6 });
  await page.mouse.up();
  const afterY = await view();
  expect(afterY.y).toBeLessThan(-100);
  expect(afterY.x).toBe(v.x);

  // The arrows at the ends nudge it, and a click on the bar beside the handle moves a page.
  await page.getByTestId('map-scroll-y-back').click();
  expect((await view()).y).toBeGreaterThan(afterY.y);
  const x0 = (await view()).x;
  const bar = (await page.getByTestId('map-scroll-x').boundingBox())!;
  await page.mouse.click(bar.x + 24, bar.y + bar.height / 2);
  expect((await view()).x).toBeGreaterThan(x0);
  // The mouse wheel over a scroll bar scrolls along it.
  const y0 = (await view()).y;
  const side = (await page.getByTestId('map-scroll-y').boundingBox())!;
  await page.mouse.move(side.x + side.width / 2, side.y + side.height - 40);
  await page.mouse.wheel(0, 200);
  await expect.poll(async () => (await view()).y).toBeLessThan(y0);

  // Zoom stayed the same throughout, and the map was never changed.
  expect((await view()).zoom).toBe(30);
  expect(await history()).toBe(undoSteps);
  expect(errors).toEqual([]);
});

test('select a room, change its height in the properties panel, and use the right-click menu', async ({ page }) => {
  await newProject(page, 'Heights', 'starter-room');
  await page.keyboard.press('v');
  const p = await cellPoint(page, 22, 22);
  await page.mouse.dblclick(p.x, p.y);
  await expect(page.getByTestId('properties')).toContainText('108 Cells');
  const floor = page.getByTestId('prop-floor-height');
  await floor.locator('input').fill('5');
  await floor.locator('input').press('Enter');
  expect((await cell(page, 20, 20))!).toMatchObject({ floorHeight: 5, ceilingHeight: 11 });

  // Right-click a single cell outside the selection and lower it.
  await page.keyboard.press('Escape');
  await clickCell(page, 25, 25, { button: 'right' });
  await page.getByRole('menuitem', { name: /Lower floor one step/ }).click();
  expect((await cell(page, 25, 25))!.floorHeight).toBe(4);
  expect((await cell(page, 24, 25))!.floorHeight).toBe(5);
});

test('drag a texture from the library onto a room to repaint its walls', async ({ page }) => {
  await newProject(page, 'Drag Drop', 'starter-room');
  await openTab(page, 'walls');
  const target = await cellPoint(page, 22, 22);
  const box = (await page.getByTestId('map-canvas').boundingBox())!;
  await page.getByTestId('tex-wall_hospital').dragTo(page.getByTestId('map-canvas'), {
    targetPosition: { x: target.x - box.x, y: target.y - box.y },
  });
  expect((await cell(page, 17, 18))!.wall).toBe('wall_hospital');
  expect((await cell(page, 30, 28))!.wall).toBe('wall_hospital');
  expect((await cell(page, 22, 22))!.kind).toBe('floor');
});

test('maps: add, rename and delete, with undo bringing a map back', async ({ page }) => {
  await newProject(page, 'Many Maps', 'starter-room');
  await openTab(page, 'maps');
  await page.getByTestId('add-map').click();
  await page.getByTestId('template-two-rooms').click();
  await page.getByTestId('create-map').click();
  await expect(page.getByTestId('map-row')).toHaveCount(2);
  await page.getByTestId('map-row').nth(1).dblclick();
  await page.getByTestId('prompt-dialog').locator('input').fill('Basement');
  await page.getByTestId('prompt-ok').click();
  await expect(page.getByTestId('map-row').nth(1)).toContainText('Basement');
  await page.getByTestId('map-row').nth(1).click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Delete map…' }).click();
  await page.getByTestId('confirm-ok').click();
  await expect(page.getByTestId('map-row')).toHaveCount(1);
  await page.keyboard.press('Control+z');
  await expect(page.getByTestId('map-row')).toHaveCount(2);
  await expect(page.getByTestId('map-row').nth(1)).toContainText('Basement');
});

test('unsaved changes are offered back after the page is refreshed', async ({ page }) => {
  await newProject(page, 'Crash Test', 'starter-room');
  await page.keyboard.press('b');
  await dragCells(page, [20, 20], [24, 20]);
  // Hiding the page writes the recovery copy straight away (as when a tab is closed).
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await expect(page.getByTestId('save-status')).toHaveText(/recovery copy kept/);
  page.on('dialog', (d) => void d.accept());
  await page.reload();
  await expect(page.getByTestId('recover-dialog')).toBeVisible();
  await page.getByTestId('recover-accept').click();
  expect((await cell(page, 22, 20))!.kind).toBe('wall');
  // RECOV-LOOP (owner P0, 2026-12-11): recovering saves them at once (before: left unsaved, so the same offer came back
  // at every start until Save was pressed).
  await expect(page.getByTestId('save-status')).toHaveText('All changes saved');
  // Saving clears the recovery copy, so another reload asks nothing.
  await page.keyboard.press('Control+s');
  await expect(page.getByTestId('save-status')).toHaveText('All changes saved');
  await page.reload();
  await expect(page.getByTestId('editor')).toBeVisible();
  await expect(page.getByTestId('recover-dialog')).toHaveCount(0);
  expect((await cell(page, 22, 20))!.kind).toBe('wall');
});

test('export a backup file and import it back as a copy', async ({ page }, info) => {
  await newProject(page, 'Backup Me', 'two-rooms');
  await page.keyboard.press('Control+s');
  await expect(page.getByTestId('save-status')).toHaveText('All changes saved');
  await page.getByRole('button', { name: 'Open', exact: true }).click();
  await expect(page.getByTestId('project-card')).toHaveCount(1);
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByTestId('export-project').click()]);
  expect(download.suggestedFilename()).toBe('Backup Me.sfm');
  const file = info.outputPath('Backup Me.sfm');
  await download.saveAs(file);
  expect(readFileSync(file).subarray(0, 2).toString()).toBe('PK');

  await page.getByTestId('import-input').setInputFiles(file);
  await expect(page.getByTestId('import-conflict-dialog')).toBeVisible();
  await page.getByTestId('import-copy').click();
  // The copy opens straight away; the home screen lists both.
  await expect(page.getByTestId('editor')).toBeVisible();
  expect(await page.evaluate(() => window.sfm.getProject()!.name)).toBe('Backup Me (imported)');
  await page.getByRole('button', { name: 'Open', exact: true }).click();
  await expect(page.getByTestId('project-card')).toHaveCount(2);
  await page.getByRole('button', { name: 'Open Backup Me (imported)' }).click();
  await expect(page.getByTestId('editor')).toBeVisible();
  expect((await cell(page, 28, 21))!.door).not.toBeNull();
  expect((await cell(page, 27, 21))!.floorHeight).toBe(4);
});

test('a damaged import is refused with a clear message', async ({ page }, info) => {
  const file = info.outputPath('broken.sfm');
  writeFileSync(file, 'this is not a project');
  await page.getByTestId('import-input').setInputFiles(file);
  await expect(page.getByTestId('notice-dialog')).toContainText(/not a project package|not valid|not a ZIP|not a Simple FPS Maker - Retro project/i);
});

test('the single-file build works straight from disk', async ({ browser }) => {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  const errors = collectErrors(page);
  await page.goto(pathToFileURL(resolve('release/Simple FPS Maker.html')).href);
  await expect(page.getByTestId('home')).toBeVisible();
  await newProject(page, 'From Disk', 'two-rooms');
  await page.keyboard.press('Control+s');
  await expect(page.getByTestId('save-status')).toHaveText('All changes saved');
  await page.reload();
  await expect(page.getByTestId('editor')).toBeVisible();
  expect((await page.evaluate(() => window.sfm.getProject()))!.name).toBe('From Disk');
  // Textures are embedded: every library image decoded.
  await openTab(page, 'walls');
  const broken = await page.$$eval('.tex-card img', (imgs) => imgs.filter((i) => !(i as HTMLImageElement).naturalWidth).length);
  expect(broken).toBe(0);
  // The game runs from the disk file too, with its textures.
  await page.getByTestId('play-button').click();
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0)).toBeGreaterThan(2);
  const look = await page.evaluate(() => window.sfm.play.sample());
  expect(look.coverage).toBeGreaterThan(0.5);
  await page.keyboard.press('Escape');
  await page.getByTestId('play-exit').click();
  await expect(page.getByTestId('play-view')).toBeHidden();
  expect(errors).toEqual([]);
  await ctx.close();
});

test('the automation API example in ARCHITECTURE.md works as written', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('Script Test', 'empty');
    sfm.createRoom(4, 4, 10, 8);
    sfm.createRoom(20, 4, 10, 8, { floorHeight: 2, wall: 'wall_brick' });
    sfm.connect({ x: 12, y: 8 }, { x: 22, y: 8 });
    sfm.placePlayerStart(7, 8, 0);
    return { problems: sfm.problems(), brick: sfm.getCell(20, 4)!.wall, raised: sfm.getCell(25, 8)!.floorHeight };
  });
  // Only the note that the map has no exit yet.
  expect(result.problems.map((p) => p.id)).toEqual(['no-exit']);
  expect(result.brick).toBe('wall_brick');
  expect(result.raised).toBe(2);
  // Each call was one undo step, just like using the mouse.
  await page.keyboard.press('Control+z');
  expect(await page.evaluate(() => window.sfm.getLevel()!.floors[0].things.length)).toBe(0);
});
