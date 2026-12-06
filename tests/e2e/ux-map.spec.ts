/**
 * UX round, the map: a new map opens with room to draw; Fit says what it does;
 * the floor strip sits beside the map; clicks and drags that do nothing say why
 * (and scripts stay quiet); what is placed gets selected (notes open to write
 * in); a dropped floor texture paints one room; the Door tool changes a door;
 * stairs meet the room they end at.
 */
import { expect, test, type Page } from '@playwright/test';
import { cell, cellPoint, clickCell, collectErrors, dragCells, newProject, openTab } from './helpers';

const SHOTS = process.env.SFM_SHOTS ?? 'test-results/ux-map-shots';

async function start(page: Page, name: string, template: 'starter-room' | 'two-rooms' | 'empty') {
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await newProject(page, name, template);
}

const view = (page: Page) => page.evaluate(() => window.sfm.getView());
const canvasBox = async (page: Page) => (await page.getByTestId('map-canvas').boundingBox())!;
const toasts = (page: Page) => page.getByTestId('toasts');
const propsTitle = (page: Page) => page.getByTestId('properties').locator('.panel-head h2');

test('a new map opens with free space round it; Fit fits what is drawn, then the whole map', async ({ page }) => {
  const errors = collectErrors(page);
  await start(page, 'First View', 'starter-room');
  // The starter room covers cells 17..30 × 18..28 of a 48 × 48 map.
  const box = await canvasBox(page);
  const v = await view(page);
  const free = (v: { zoom: number; x: number; y: number }) => ({
    left: (v.x + 17 * v.zoom) / v.zoom,
    right: (box.width - (v.x + 31 * v.zoom)) / v.zoom,
    top: (v.y + 18 * v.zoom) / v.zoom,
    bottom: (box.height - (v.y + 29 * v.zoom)) / v.zoom,
  });
  const f0 = free(v);
  for (const side of Object.values(f0)) expect(side).toBeGreaterThanOrEqual(9);
  await page.screenshot({ path: `${SHOTS}/01-first-view.png` });

  const fit = page.getByTestId('view-fit');
  await expect(fit).toHaveAttribute('data-fit', 'drawn');
  await expect(fit).toHaveAttribute('data-tip', /Fit what's drawn/);
  await fit.click();
  const v1 = await view(page);
  expect(v1.zoom).toBeGreaterThan(v.zoom);
  expect(Math.min(...Object.values(free(v1)))).toBeLessThan(4);
  // Pressed again it shows the whole map, and says so first.
  await expect(fit).toHaveAttribute('data-fit', 'whole');
  await expect(fit).toHaveAttribute('data-tip', 'Show the whole map');
  await fit.click();
  const v2 = await view(page);
  expect(v2.x).toBeGreaterThanOrEqual(0);
  expect(v2.y).toBeGreaterThanOrEqual(0);
  expect(v2.x + 48 * v2.zoom).toBeLessThanOrEqual(box.width + 0.5);
  expect(v2.y + 48 * v2.zoom).toBeLessThanOrEqual(box.height + 0.5);
  await expect(fit).toHaveAttribute('data-fit', 'drawn');
  // Key 0 does the same, in turn.
  await page.keyboard.press('0');
  expect((await view(page)).zoom).toBeCloseTo(v1.zoom, 3);
  await page.keyboard.press('0');
  expect((await view(page)).zoom).toBeCloseTo(v2.zoom, 3);
  expect(errors).toEqual([]);
});

test('the floor strip sits beside the map, so a drag from the corner builds a room; it keeps every floor action', async ({ page }) => {
  const errors = collectErrors(page);
  await start(page, 'Floors Beside', 'empty');
  await page.evaluate(() => window.sfm.setView({ zoom: 20, x: 2, y: 2 }));
  const strip = (await page.getByTestId('floor-bar').boundingBox())!;
  const box = await canvasBox(page);
  expect(strip.x + strip.width).toBeLessThanOrEqual(box.x + 1);

  // A room dragged from the map's top-left corner, where the floor panel used to be.
  await page.keyboard.press('r');
  await dragCells(page, [0, 0], [6, 5]);
  expect((await cell(page, 3, 3))!.kind).toBe('floor');
  expect((await cell(page, 0, 0))!.kind).toBe('wall');

  // Add a floor on top and one below, switch between them, open the floor menu.
  await page.getByTestId('floor-add-top').click();
  await page.getByTestId('floor-add-bottom').click();
  expect(await page.evaluate(() => window.sfm.floors().length)).toBe(3);
  await expect(page.getByTestId('floor-caption')).toBeVisible();
  await page.getByTestId('floor-1').click();
  await expect(page.getByTestId('floor-1')).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByTestId('floor-caption')).toContainText('G');
  await page.screenshot({ path: `${SHOTS}/02-floor-strip.png` });
  await page.getByTestId('floor-menu').click();
  await expect(page.getByRole('menuitem', { name: /Rename or change height/ })).toBeVisible();
  await page.keyboard.press('Escape');
  expect(errors).toEqual([]);
});

test('clicks and drags that do nothing say why, and scripts stay quiet', async ({ page }) => {
  const errors = collectErrors(page);
  await start(page, 'Say Why', 'starter-room');
  // Scripts first: none of these may show a message.
  const quiet = await page.evaluate(() => [
    window.sfm.placeThing(17, 20, 'weapon_shotgun'),
    window.sfm.placeThing(5, 5, 'weapon_shotgun'),
    window.sfm.placeThing(60, 5, 'weapon_shotgun'),
    window.sfm.placeDoor(80, 80),
  ]);
  expect(quiet).toEqual([null, null, null, false]);
  await page.waitForTimeout(200);
  await expect(toasts(page)).not.toContainText('outside the map');
  await expect(toasts(page)).not.toContainText('inside a wall');
  await expect(toasts(page)).not.toContainText('Nothing is built');

  // A room dragged past the edge of the map.
  await page.evaluate(() => window.sfm.setView({ zoom: 16, x: -30 * 16, y: 40 }));
  await page.keyboard.press('r');
  const steps = (await page.evaluate(() => window.sfm.history())).undo.length;
  await dragCells(page, [40, 4], [50, 9]);
  await expect(toasts(page)).toContainText('the drag went outside the map');
  expect((await cell(page, 43, 6))!.kind).toBe('empty');
  expect((await page.evaluate(() => window.sfm.history())).undo.length).toBe(steps);
  // A room too small to draw.
  await dragCells(page, [40, 4], [41, 5]);
  await expect(toasts(page)).toContainText('at least 3 × 3');

  // An object clicked into a wall, onto empty space, and outside the map.
  await page.evaluate(() => window.sfm.setView({ zoom: 16, x: 40, y: 40 }));
  await openTab(page, 'weapons');
  await page.getByTestId('thing-weapon_shotgun').click();
  await clickCell(page, 17, 20);
  await expect(toasts(page)).toContainText('Objects cannot go inside a wall');
  await clickCell(page, 5, 5);
  await expect(toasts(page)).toContainText('Nothing is built there yet');
  await page.screenshot({ path: `${SHOTS}/03-say-why.png` });
  expect((await page.evaluate(() => window.sfm.things())).filter((t) => t.type === 'weapon_shotgun')).toHaveLength(0);
  expect(errors).toEqual([]);
});

test('what is placed with the mouse is selected; notes and computers open to write in, signs get the cursor', async ({ page }) => {
  const errors = collectErrors(page);
  await start(page, 'Placed', 'starter-room');
  await openTab(page, 'enemies');
  await page.getByTestId('thing-enemy_zombie').click();
  await clickCell(page, 22, 22);
  await expect(propsTitle(page)).toHaveText('Zombie');
  // Clicking again places another, and that one is selected.
  await clickCell(page, 25, 22);
  expect((await page.evaluate(() => window.sfm.things())).filter((t) => t.type === 'enemy_zombie')).toHaveLength(2);
  await expect(page.getByTestId('prop-thing-pos')).toHaveText('25.5, 22.5');
  // Clicking one that is there picks it, without replacing it.
  const before = await page.evaluate(() =>
    window.sfm
      .things()
      .filter((t) => t.type === 'enemy_zombie')
      .map((t) => t.id),
  );
  await clickCell(page, 22, 22);
  expect(
    await page.evaluate(() =>
      window.sfm
        .things()
        .filter((t) => t.type === 'enemy_zombie')
        .map((t) => t.id),
    ),
  ).toEqual(before);

  // A document: a new note goes with it, and its window opens. One undo takes both away.
  await openTab(page, 'story');
  await page.getByTestId('thing-document').click();
  await clickCell(page, 20, 26);
  await expect(page.getByTestId('story-doc-dialog')).toBeVisible();
  const linked = await page.evaluate(() => {
    const t = window.sfm.getLevel()!.floors[0].things.find((x) => x.type === 'document')!;
    return { doc: t.props.doc, docs: window.sfm.getProject()!.story.documents.map((d) => d.id) };
  });
  expect(linked.docs).toContain(linked.doc);
  await page.screenshot({ path: `${SHOTS}/04-document-opens.png` });
  await page.getByTestId('story-doc-done').click();
  await expect(propsTitle(page)).toHaveText('Document');
  await page.keyboard.press('Control+z');
  expect(await page.evaluate(() => window.sfm.things().some((x) => x.type === 'document'))).toBe(false);
  expect(await page.evaluate(() => window.sfm.getProject()!.story.documents.length)).toBe(0);

  // A wall computer does the same.
  await page.getByTestId('thing-terminal').click();
  await clickCell(page, 18, 23);
  await expect(page.getByTestId('story-doc-dialog')).toBeVisible();
  await page.getByTestId('story-doc-done').click();

  // A wall sign: its words in Properties get the cursor, ready to type over.
  await page.getByTestId('thing-sign').click();
  await clickCell(page, 29, 23);
  await expect(page.getByTestId('prop-sign-text')).toBeFocused();
  await page.keyboard.type('ARMORY');
  await page.getByTestId('prop-sign-text').blur();
  expect(await page.evaluate(() => window.sfm.getLevel()!.floors[0].things.find((x) => x.type === 'sign')!.props.text)).toBe('ARMORY');
  await page.screenshot({ path: `${SHOTS}/05-sign-words.png` });

  // A script placing a document opens nothing.
  expect(await page.evaluate(() => window.sfm.placeThing(24, 26, 'document'))).not.toBeNull();
  await page.waitForTimeout(200);
  await expect(page.getByTestId('story-doc-dialog')).toBeHidden();
  expect(errors).toEqual([]);
});

test('a dropped floor texture paints only the room under it; the Door tool changes a door', async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('One Room', 'empty');
    sfm.createRoom(4, 4, 8, 8);
    sfm.createRoom(11, 4, 8, 8);
    sfm.placeDoor(11, 7);
    sfm.placePlayerStart(7, 7, 0);
  });
  await expect(page.getByTestId('editor')).toBeVisible();
  const floorBefore = (await cell(page, 14, 7))!.floor;
  await openTab(page, 'floors');
  const target = await cellPoint(page, 7, 9);
  const box = await canvasBox(page);
  await page.getByTestId('tex-floor_tile').dragTo(page.getByTestId('map-canvas'), { targetPosition: { x: target.x - box.x, y: target.y - box.y } });
  expect((await cell(page, 5, 5))!.floor).toBe('floor_tile');
  expect((await cell(page, 10, 10))!.floor).toBe('floor_tile');
  expect((await cell(page, 14, 7))!.floor).toBe(floorBefore); // the room behind the door keeps its floor
  expect((await cell(page, 11, 7))!.door).toBeTruthy();

  // Door tool on the door that is there: the chosen key goes on it, as one undo step.
  await page.keyboard.press('d');
  await page.getByTestId('tool-options').getByText('Red', { exact: true }).click();
  await clickCell(page, 11, 7);
  expect((await cell(page, 11, 7))!.door).toMatchObject({ key: 'red' });
  await expect(toasts(page)).toContainText('Door now needs the red key.');
  await expect(propsTitle(page)).toHaveText('Cell');
  await page.screenshot({ path: `${SHOTS}/06-door-key.png` });
  await page.keyboard.press('Control+z');
  expect((await cell(page, 11, 7))!.door).toMatchObject({ key: null });
  expect(errors).toEqual([]);
});

test('stairs dragged toward a higher room meet it', async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('Meet', 'empty');
    sfm.createRoom(4, 4, 8, 8);
    sfm.createRoom(19, 4, 8, 8, { floorHeight: 4 });
    sfm.connect({ x: 10, y: 7 }, { x: 20, y: 7 });
    sfm.placePlayerStart(6, 7, 0);
    sfm.setView({ zoom: 26, x: 20, y: 20 });
  });
  await expect(page.getByTestId('editor')).toBeVisible();
  // The corridor runs from the low room to the high room's wall (x = 19); the high floor starts at x = 20.
  await page.keyboard.press('s');
  const a = await cellPoint(page, 13, 7);
  const b = await cellPoint(page, 19, 7);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 10 });
  await page.screenshot({ path: `${SHOTS}/07-stairs-meet-preview.png` });
  await page.mouse.up();
  const h = [];
  for (let x = 13; x <= 20; x++) h.push((await cell(page, x, 7))!.floorHeight);
  expect(h).toEqual([0, 0, 0, 1, 2, 3, 4, 4]);
  // The high room can be reached by the stairs.
  expect(await page.evaluate(() => window.sfm.problems().filter((p) => p.id.startsWith('unreachable')))).toEqual([]);
  expect(errors).toEqual([]);
});
