/**
 * The Eraser on the map takes one layer at a time, as it does in the 3D view (src/editor/map/peel.ts is
 * shared): the objects in a cell, a wall (opened up to floor), a door, a window or a lift, stairs (the
 * whole staircase flattens), on an upper floor the floor over stairs below (it becomes their opening) and
 * then those stairs; only last does bare floor go to empty space. The hover says what a click takes
 * (data-does on the map, the same words as in 3D), and each click is one undo step named like the 3D one.
 *
 * This replaces the old map Eraser, which made any cell empty space at once (doors, objects and all).
 */
import { expect, test, type Page } from '@playwright/test';
import { cellPoint, clickCell, collectErrors } from './helpers';

const FLOOR_LAST = 'Erase: removes this floor (it becomes solid)';

async function setup(page: Page) {
  await page.goto('/');
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
  await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('Eraser layers', 'empty');
    sfm.createRoom(2, 2, 20, 14, { floor: 'floor_wood' });
    sfm.placeThing(8, 6, 'enemy_zombie');
    sfm.placeDoor(10, 2);
    // A window in a wall between two parts of the room (x 18, y 3..7).
    sfm.paint([3, 4, 5, 6, 7].map((y) => ({ x: 18, y })), 'wall', 'wall_brick');
    sfm.placeWindow(18, 5, 'large');
    sfm.createStairs({ x: 4, y: 12 }, { x: 8, y: 12 }, { direction: 'up', stepHeight: 1 });
    sfm.placeThing(6, 12, 'pickup_health');
    sfm.placePlayerStart(16, 10, 0);
    sfm.setView({ zoom: 28, x: 20, y: 20 });
  });
  await expect(page.getByTestId('editor')).toBeVisible();
  await page.keyboard.press('e');
}

const at = (page: Page, x: number, y: number) =>
  page.evaluate(
    ([x, y]) => {
      const f = window.sfm.getLevel()!.floors[window.sfm.floors().findIndex((q) => q.current)];
      const c = f.cells[y * f.width + x];
      return {
        kind: c.kind,
        h: c.floorHeight,
        floor: c.floor,
        door: !!c.door,
        window: !!c.window,
        things: f.things.filter((t) => Math.floor(t.x) === x && Math.floor(t.y) === y).map((t) => t.type),
      };
    },
    [x, y] as const,
  );

/** Point at a cell: the hover names the layer a click would take. */
async function hover(page: Page, x: number, y: number, does: string | RegExp) {
  const p = await cellPoint(page, x, y);
  await page.mouse.move(p.x - 3, p.y);
  await page.mouse.move(p.x, p.y);
  await expect(page.getByTestId('map-canvas')).toHaveAttribute('data-does', does);
}
const lastUndo = (page: Page) => page.evaluate(() => window.sfm.history().undo.at(-1));

test('the map Eraser takes one layer a click, as in 3D: objects, a door, a window, a wall, stairs, and only last the bare floor; the hover says which first', async ({
  page,
}) => {
  const errors = collectErrors(page);
  await setup(page);

  // A zombie: it goes, the floor stays. Then the bare floor: the hover warns, and the next click empties it.
  await hover(page, 8, 6, /^Erase: zombie$/i);
  await clickCell(page, 8, 6);
  expect(await at(page, 8, 6)).toMatchObject({ kind: 'floor', things: [] });
  expect(await lastUndo(page)).toBe('Erase objects');
  await hover(page, 8, 6, FLOOR_LAST);
  await clickCell(page, 8, 6);
  expect((await at(page, 8, 6)).kind).toBe('empty');
  expect(await lastUndo(page)).toBe('Erase');

  // A door leaves a doorway; a window an opening; each one click, one undo step.
  await hover(page, 10, 2, 'Erase: this door (leaves a doorway)');
  await clickCell(page, 10, 2);
  expect(await at(page, 10, 2)).toMatchObject({ kind: 'floor', door: false });
  expect(await lastUndo(page)).toBe('Remove door');
  await hover(page, 18, 5, 'Erase: this window (leaves an opening)');
  await clickCell(page, 18, 5);
  expect(await at(page, 18, 5)).toMatchObject({ kind: 'floor', window: false, h: 0 });
  expect(await lastUndo(page)).toBe('Remove window');

  // A wall opens up to floor like the floor beside it.
  await hover(page, 2, 8, 'Erase: this wall (it opens up to floor)');
  await clickCell(page, 2, 8);
  expect(await at(page, 2, 8)).toMatchObject({ kind: 'floor', h: 0, floor: 'floor_wood' });
  expect(await lastUndo(page)).toBe('Open up wall');

  // On stairs with a pickup: the pickup, then the whole staircase (flat), then that cell's floor.
  const stairs = () => Promise.all([4, 5, 6, 7, 8].map(async (x) => (await at(page, x, 12)).h));
  expect(await stairs()).toEqual([1, 2, 3, 4, 5]);
  await hover(page, 6, 12, /^Erase: health/i);
  await clickCell(page, 6, 12);
  expect(await stairs()).toEqual([1, 2, 3, 4, 5]);
  expect((await at(page, 6, 12)).things).toEqual([]);
  await hover(page, 6, 12, 'Erase: these stairs (they flatten to floor)');
  await clickCell(page, 6, 12);
  expect(await stairs()).toEqual([0, 0, 0, 0, 0]);
  expect(await lastUndo(page)).toBe('Remove stairs');
  await hover(page, 6, 12, FLOOR_LAST);
  await clickCell(page, 6, 12);
  expect((await at(page, 6, 12)).kind).toBe('empty');
  expect((await at(page, 5, 12)).kind).toBe('floor');

  // The player start is never erased: the floor under it is the layer.
  await hover(page, 16, 10, FLOOR_LAST);

  // Undo takes the clicks back one at a time.
  await page.keyboard.press('Control+z');
  expect((await at(page, 6, 12)).kind).toBe('floor');
  await page.keyboard.press('Control+z');
  expect(await stairs()).toEqual([1, 2, 3, 4, 5]);
  expect(errors).toEqual([]);
});

test('a drag with the Eraser takes one layer from each cell; begun on an object it leaves the bare floor, begun on bare floor it erases it (one undo step)', async ({ page }) => {
  const errors = collectErrors(page);
  await setup(page);
  await page.evaluate(() => {
    for (const x of [10, 12]) window.sfm.placeThing(x, 6, 'barrel');
  });
  const row = () => Promise.all([8, 9, 10, 11, 12, 13].map(async (x) => (await at(page, x, 6)).kind));
  const things = () => Promise.all([8, 9, 10, 11, 12, 13].map(async (x) => (await at(page, x, 6)).things.length));
  const before = await page.evaluate(() => window.sfm.history().undo.length);
  const a = await cellPoint(page, 8, 6);
  const b = await cellPoint(page, 13, 6);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 12 });
  // Back over the same cells in the same drag: still only one layer each.
  await page.mouse.move(a.x, a.y, { steps: 12 });
  await page.mouse.up();
  expect(await things()).toEqual([0, 0, 0, 0, 0, 0]);
  expect(await row()).toEqual(['floor', 'floor', 'floor', 'floor', 'floor', 'floor']);
  expect(await page.evaluate(() => window.sfm.history().undo.length)).toBe(before + 1);
  // Begun on bare floor: the bare floor goes (the old Eraser's drag).
  const c = await cellPoint(page, 9, 6);
  await page.mouse.move(c.x, c.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 12 });
  await page.mouse.up();
  expect(await row()).toEqual(['floor', 'empty', 'empty', 'empty', 'empty', 'empty']);
  // The right-click eraser peels the same way.
  await page.keyboard.press('Control+z');
  await page.evaluate(() => void window.sfm.placeThing(11, 6, 'barrel'));
  await page.getByTestId('right-erase').click();
  await page.keyboard.press('r');
  await clickCell(page, 11, 6, { button: 'right' });
  expect(await at(page, 11, 6)).toMatchObject({ kind: 'floor', things: [] });
  await clickCell(page, 11, 6, { button: 'right' });
  expect((await at(page, 11, 6)).kind).toBe('empty');
  await page.getByTestId('right-erase').click();
  expect(errors).toEqual([]);
});

test('on an upper floor over stairs: the first click opens the floor over them, the next takes the stairs below away and closes it', async ({ page }) => {
  const errors = collectErrors(page);
  await setup(page);
  await page.evaluate(() => {
    const sfm = window.sfm;
    sfm.createStairs({ x: 6, y: 9 }, { x: 15, y: 9 }, { direction: 'up', stepHeight: 1 });
    sfm.addFloor('top');
    sfm.createRoom(2, 2, 20, 14);
  });
  const below = () =>
    page.evaluate(() => {
      const f = window.sfm.getLevel()!.floors[0];
      return [6, 10, 15].map((x) => f.cells[9 * f.width + x].floorHeight);
    });
  expect(await below()).toEqual([1, 5, 10]);
  await hover(page, 12, 9, 'Erase: the floor over the stairs below (it becomes their opening)');
  await clickCell(page, 12, 9);
  expect(await at(page, 12, 9)).toMatchObject({ kind: 'floor', floor: 'open' });
  await hover(page, 12, 9, 'Erase: the stairs coming up here (the opening over them closes)');
  await clickCell(page, 12, 9);
  expect(await below()).toEqual([0, 0, 0]);
  expect((await at(page, 12, 9)).floor).not.toBe('open');
  expect((await at(page, 12, 9)).kind).toBe('floor');
  // Beside the stairs, bare floor is the only layer.
  await hover(page, 12, 12, FLOOR_LAST);
  expect(errors).toEqual([]);
});
