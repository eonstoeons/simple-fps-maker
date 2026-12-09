/**
 * STAIRS: staircases stacked on staircases in the 3D view, real mouse. Three flights, each dragged from the top stair
 * of the one before (a switchback, 0 → 6 → 12 → 18); a right-click on the middle one gives a small staircase menu
 * (inside the 3D view), Select staircase outlines it and Properties shows it, Delete staircase takes only it (the
 * flights below and above stay exactly as they were); a right-click on plain floor has no staircase items. Dragged
 * again from the first flight's top it joins the stack once more. Then stacked flights are changed like any other
 * (STAIRS-2): the top one turned 90° from its menu (about the stair it stands on), the middle one dragged a cell west
 * with Select (it stands on the first flight's stair there, its start recomputed), the top one moved west from
 * Properties (onto the middle one's new top: stacked again), the middle one made wider from its menu. Saved and opened
 * again it is the same; in Playtest and in the exported game (one HTML file) the player walks up all three flights.
 * sfm only lays out the room.
 */
import { writeFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { collectErrors } from './helpers';
import { fileBytes, inside, openGame, untilPlaying } from './qa-save-helpers';

async function setup(page: Page) {
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await page.getByTestId('new-project').click();
  await page.getByTestId('project-name-input').fill('Stacked stairs');
  await page.getByTestId('template-empty').click();
  await page.getByTestId('create-project').click();
  await expect(page.getByTestId('editor')).toBeVisible();
  await page.evaluate(() => {
    const sfm = window.sfm;
    // One tall room (inside x 3..24, y 3..20), room for stairs up to height 18 and a camera above them.
    sfm.createRoom(2, 2, 24, 20, { roomHeight: 40 });
    sfm.placePlayerStart(4, 18, 0);
    sfm.placeThing(22, 18, 'exit');
  });
  await page.getByTestId('view-mode-3d').click();
  await expect.poll(() => page.evaluate(() => window.sfm.view.sample()?.builds ?? 0)).toBeGreaterThan(0);
}

const wrapData = (page: Page) =>
  page.evaluate(() => {
    const w = document.querySelector('[data-testid="view3d-wrap"]') as HTMLElement;
    return { cell: w.dataset.cell ?? '', preview: w.dataset.preview ?? '' };
  });
async function screen(page: Page, x: number, y: number, z: number) {
  const p = await page.evaluate(([x, y, z]) => window.sfm.view.screenPoint(x, y, z), [x, y, z] as const);
  expect(p, `${x}, ${y} (height ${z}) is in sight`).not.toBeNull();
  return p!;
}
/** Point at the middle of cell x, y whose top is at height z, and wait until the 3D view says that cell is pointed at. */
async function pointAt(page: Page, x: number, y: number, z: number) {
  const p = await screen(page, x + 0.5, y + 0.5, z);
  await page.mouse.move(p.x + 2, p.y);
  await page.mouse.move(p.x, p.y);
  await expect.poll(async () => (await wrapData(page)).cell).toBe(`0:${x},${y}`);
  return p;
}
/** A Stairs drag in 3D from cell a (its top at height az) to the floor of cell b: the preview says `says`, then let go. */
async function stairsDrag(page: Page, a: [number, number, number], b: [number, number, number], says: string) {
  await pointAt(page, ...a);
  await page.mouse.down();
  const to = await screen(page, b[0] + 0.5, b[1] + 0.5, b[2]);
  await page.mouse.move(to.x, to.y, { steps: 12 });
  await expect.poll(async () => (await wrapData(page)).preview).toBe(says);
  await page.mouse.up();
}
/** Floor heights of cells on the ground floor, "x,y" → height. */
const heights = (page: Page, cells: [number, number][]) =>
  page.evaluate((cells) => {
    const f = window.sfm.getLevel()!.floors[0];
    return cells.map(([x, y]) => f.cells[y * f.width + x].floorHeight);
  }, cells);
const cellsOf = (page: Page) => page.evaluate(() => JSON.stringify(window.sfm.getLevel()!.floors[0].cells));
type Shape = { kind: string; floorHeight: number; ceilingHeight: number; stairs?: number };
/** What the game is built from, cell by cell: kind, heights, staircase number (empty space is just empty). */
const geometry = (cells: Shape[]) =>
  cells.map((c) => (c.kind === 'empty' ? 'empty' : `${c.kind} ${c.floorHeight} ${c.ceilingHeight} ${c.stairs ?? 0}`)).join('|');
/** Cells as a saved or exported project keeps them: a plain list, or a palette and runs (normalize.ts packCells). */
const unpack = (raw: unknown): Shape[] => {
  if (Array.isArray(raw)) return raw as Shape[];
  const { palette, runs } = raw as { palette: Shape[]; runs: number[] };
  const out: Shape[] = [];
  for (let k = 0; k + 1 < runs.length; k += 2) for (let m = 0; m < runs[k + 1]; m++) out.push(palette[runs[k]]);
  return out;
};
const line = (x0: number, y0: number, dx: number, dy: number, n: number): [number, number][] =>
  Array.from({ length: n }, (_, k) => [x0 + dx * k, y0 + dy * k] as [number, number]);
const FLIGHT1 = line(6, 8, 1, 0, 6); // x 6..11, y 8: 1..6
const FLIGHT2 = line(11, 9, 0, 1, 6); // x 11, y 9..14: 7..12
const FLIGHT3 = line(10, 14, -1, 0, 6); // x 10..5, y 14: 13..18
const UP = [1, 2, 3, 4, 5, 6];
// After the changes: the top flight turned south (x 11, then moved to x 10, y 15..20: 13..18), the middle one moved to
// x 10 (on the first flight's stair at 5: 6 → 12 in six stairs) and made two wide (x 10 and 11).
const TURNED = line(11, 15, 0, 1, 6);
const TOP = line(10, 15, 0, 1, 6);
const MIDDLE = line(10, 9, 0, 1, 6);
const MIDDLE_WIDE = line(11, 9, 0, 1, 6);
const MOVED = [6, 7, 9, 10, 11, 12];
const FLAT = [0, 0, 0, 0, 0, 0];

/** Walk the player (Playtest or the exported game) from the foot of the stack up all three flights: the heights reached. */
const walkUp = (page: Page) =>
  page.evaluate(() => {
    const p = window.sfm.play;
    p.holdTime(true);
    let s = p.teleport(5.5, 8.5, 0);
    const reached: number[] = [];
    for (const [tx, ty] of [
      [11.5, 8.5],
      [10.5, 14.5],
      [10.5, 20.5],
    ]) {
      for (let i = 0; i < 400; i++) {
        const d = Math.hypot(tx - s.x, ty - s.y);
        if (d < 0.15) break;
        p.face((Math.atan2(ty - s.y, tx - s.x) * 180) / Math.PI);
        s = p.simulate({ forward: Math.min(1, d / 0.3) }, 0.05);
      }
      s = p.simulate({}, 0.3);
      reached.push(Math.round(s.z * 100) / 100);
    }
    return reached;
  });

test('three staircases stacked in 3D; right-click: select and delete just the middle one, the others stay; stacked again; the top one turned, the middle one moved and widened, the top one moved back onto it; saved, reopened, walked up in Playtest and in the exported game', async ({
  page,
  browser,
}) => {
  test.setTimeout(300_000);
  const errors = collectErrors(page);
  await setup(page);
  await page.locator('.tool-btn[data-tool="stairs"]').click();
  await expect(page.getByTestId('view3d-build')).toHaveAttribute('aria-pressed', 'true');
  await page.evaluate(() => window.sfm.view.setCamera({ x: 8.5, y: 19.5, z: 36, yaw: 270, pitch: -45 }));

  // ---- Place: the first flight from the floor, as before; then two stacked, each from the top stair of the last.
  await stairsDrag(page, [6, 8, 0], [11, 8, 0], '6 steps up (height 0 → 6)');
  expect(await heights(page, FLIGHT1)).toEqual(UP);
  await stairsDrag(page, [11, 8, 6], [11, 14, 0], '6 steps up (height 6 → 12) · stacked on the stairs at 11, 8');
  await stairsDrag(page, [11, 14, 12], [5, 14, 0], '6 steps up (height 12 → 18) · stacked on the stairs at 11, 14');
  expect(await heights(page, FLIGHT1)).toEqual(UP);
  expect(await heights(page, FLIGHT2)).toEqual(UP.map((h) => h + 6));
  expect(await heights(page, FLIGHT3)).toEqual(UP.map((h) => h + 12));
  const numbers = await page.evaluate(() => {
    const f = window.sfm.getLevel()!.floors[0];
    return [...new Set(f.cells.map((c) => c.stairs ?? 0).filter((n) => n > 0))].length;
  });
  expect(numbers, 'three staircases, each its own').toBe(3);
  const stacked = await cellsOf(page);
  await page.mouse.move(5, 5);
  await page.waitForTimeout(300);
  await page.screenshot({ path: test.info().outputPath('stack-built.png') });

  // ---- Right-click a step of the middle flight: its small menu, inside the 3D view.
  const mid = await pointAt(page, 11, 11, 9);
  await page.mouse.click(mid.x, mid.y, { button: 'right' });
  const menu = page.locator('.context-menu');
  await expect(menu).toBeVisible();
  expect(await menu.getByRole('menuitem').allTextContents()).toEqual([
    'Select staircase',
    'Delete staircase',
    'Turn staircase around',
    'Turn stairs 90° left',
    'Turn stairs 90° right',
    'Make stairs wider',
    'Make stairs narrower',
    'More…',
  ]);
  const box = (await menu.boundingBox())!;
  const view = (await page.getByTestId('view3d-wrap').boundingBox())!;
  expect(
    box.x >= view.x && box.y >= view.y && box.x + box.width <= view.x + view.width && box.y + box.height <= view.y + view.height,
    'the menu is inside the 3D view',
  ).toBe(true);
  // Select staircase: Properties shows that staircase. Stacked, it turns about the stair it stands on: right would run
  // onto the first flight (greyed out, saying where), left is free.
  await menu.getByRole('menuitem', { name: 'Select staircase' }).click();
  await expect(menu).toBeHidden();
  const edit = page.getByTestId('stairs-edit');
  await expect(edit).toContainText('1 wide, 6 long, climbing south');
  await expect(page.getByTestId('stairs-turn-right')).toBeDisabled();
  await expect(page.getByTestId('stairs-turn-right')).toHaveAttribute('data-tip', 'Other stairs are in the way at 10, 8.');
  await expect(page.getByTestId('stairs-turn-left')).toBeEnabled();
  await page.screenshot({ path: test.info().outputPath('stack-selected.png') });
  expect(await cellsOf(page), 'selecting changes nothing').toBe(stacked);

  // Delete staircase: only the middle flight goes; the flights below and above are exactly as they were.
  await page.mouse.move(mid.x + 2, mid.y);
  await page.mouse.move(mid.x, mid.y);
  await expect.poll(async () => (await wrapData(page)).cell).toBe('0:11,11');
  await page.mouse.click(mid.x, mid.y, { button: 'right' });
  await menu.getByRole('menuitem', { name: 'Delete staircase' }).click();
  await expect.poll(() => heights(page, FLIGHT2)).toEqual([0, 0, 0, 0, 0, 0]);
  expect(await heights(page, FLIGHT1)).toEqual(UP);
  expect(await heights(page, FLIGHT3)).toEqual(UP.map((h) => h + 12));
  const changed = await page.evaluate((was) => {
    const before = JSON.parse(was) as unknown[];
    const f = window.sfm.getLevel()!.floors[0];
    return f.cells.flatMap((c, i) => (JSON.stringify(c) !== JSON.stringify(before[i]) ? [`${i % f.width},${Math.floor(i / f.width)}`] : []));
  }, stacked);
  expect(changed.sort(), 'only the middle flight changed').toEqual(FLIGHT2.map(([x, y]) => `${x},${y}`).sort());

  // A right-click on plain floor: the map's menu, no staircase items.
  const plain = await pointAt(page, 8, 17, 0);
  await page.mouse.click(plain.x, plain.y, { button: 'right' });
  await expect(menu).toBeVisible();
  const items = await menu.getByRole('menuitem').allTextContents();
  expect(items.filter((t) => /stair/i.test(t))).toEqual([]);
  expect(items).toContain('Make wall (this cell)');
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();

  // ---- Stacked again from the first flight's top: it joins the stack once more (the flight above is untouched).
  await stairsDrag(page, [11, 8, 6], [11, 14, 0], '6 steps up (height 6 → 12) · stacked on the stairs at 11, 8');
  expect(await heights(page, FLIGHT2)).toEqual(UP.map((h) => h + 6));
  expect(await heights(page, FLIGHT3)).toEqual(UP.map((h) => h + 12));

  // ---- The top flight turned 90° left from its menu: about the stair it stands on (the middle one's top), now
  // climbing south from it, 13 → 18. Right would run onto the middle flight: greyed out.
  let at = await pointAt(page, 8, 14, 15);
  await page.mouse.click(at.x, at.y, { button: 'right' });
  await expect(menu).toBeVisible();
  await expect(menu.getByRole('menuitem', { name: 'Turn stairs 90° right' })).toBeDisabled();
  await menu.getByRole('menuitem', { name: 'Turn stairs 90° left' }).click();
  await expect.poll(() => heights(page, TURNED)).toEqual(UP.map((h) => h + 12));
  expect(await heights(page, FLIGHT3)).toEqual(FLAT);
  expect(await heights(page, FLIGHT2)).toEqual(UP.map((h) => h + 6));

  // ---- The middle flight dragged a cell west with Select: it stands on the first flight's stair there (height 5),
  // its start recomputed from it, up to the same top in its six stairs.
  await page.locator('.tool-btn[data-tool="select"]').click();
  at = await pointAt(page, 11, 11, 9);
  await page.mouse.click(at.x, at.y);
  await expect(edit).toContainText('1 wide, 6 long, climbing south');
  await page.mouse.move(at.x + 2, at.y);
  await page.mouse.move(at.x, at.y);
  await expect.poll(async () => (await wrapData(page)).cell).toBe('0:11,11');
  await page.mouse.down();
  const west = await screen(page, 10.5, 11.5, 9);
  await page.mouse.move(west.x, west.y, { steps: 10 });
  await expect.poll(async () => (await wrapData(page)).preview).toBe('Move stairs 1 west (still climbing south)');
  await page.mouse.up();
  await expect.poll(() => heights(page, MIDDLE)).toEqual(MOVED);
  expect(await heights(page, FLIGHT2)).toEqual(FLAT);
  expect(await heights(page, FLIGHT1)).toEqual(UP);
  await page.screenshot({ path: test.info().outputPath('stack-moved.png') });

  // ---- The top flight (left with no way onto it) moved a cell west from Properties: beside the middle one's new top,
  // it stands on it again, 13 → 18.
  at = await pointAt(page, 11, 16, 14);
  await page.mouse.click(at.x, at.y);
  await expect(edit).toContainText('1 wide, 6 long, climbing south');
  await page.getByTestId('stairs-move-west').click();
  await expect.poll(() => heights(page, TOP)).toEqual(UP.map((h) => h + 12));
  expect(await heights(page, TURNED)).toEqual(FLAT);

  // ---- The middle flight made wider from its menu: two lanes, still on the stair at 10, 8; the top one still on it.
  at = await pointAt(page, 10, 11, 9);
  await page.mouse.click(at.x, at.y, { button: 'right' });
  await menu.getByRole('menuitem', { name: 'Make stairs wider' }).click();
  await expect.poll(() => heights(page, MIDDLE_WIDE)).toEqual(MOVED);
  expect(await heights(page, MIDDLE)).toEqual(MOVED);
  expect(await heights(page, TOP)).toEqual(UP.map((h) => h + 12));
  expect(await heights(page, FLIGHT1)).toEqual(UP);
  await page.mouse.move(5, 5);
  await page.waitForTimeout(300);
  await page.screenshot({ path: test.info().outputPath('stack-changed.png') });
  const final = await cellsOf(page);

  // ---- Saved and opened again: the same stairs.
  await page.keyboard.press('Control+s');
  await expect(page.getByTestId('save-status')).toHaveText('All changes saved', { timeout: 30_000 });
  await page.reload();
  await expect(page.getByTestId('editor')).toBeVisible({ timeout: 30_000 });
  expect(await cellsOf(page)).toBe(final);

  // ---- Playtest: up all three flights.
  await page.getByTestId('play-button').click();
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0), { timeout: 30_000 }).toBeGreaterThan(5);
  expect(await walkUp(page)).toEqual([6, 12, 18]);
  await page.evaluate(() => window.sfm.play.stop());
  await expect(page.getByTestId('editor')).toBeVisible();

  // ---- The exported game (one HTML file): the same stairs, walked up.
  const out = await page.evaluate(() => window.sfm.exportGame());
  expect(out, JSON.stringify(await page.evaluate(() => window.sfm.lastError()))).toBeTruthy();
  const file = test.info().outputPath('Stacked stairs.html');
  writeFileSync(file, Buffer.from(out!.base64, 'base64'));
  const g = await inside(fileBytes(file));
  expect(geometry(unpack(g.project.levels[0].floors[0].cells)), 'the exported map has the same stairs').toBe(geometry(JSON.parse(final) as Shape[]));
  expect(errors).toEqual([]);
  const { game, errors: gameErrors, close } = await openGame(browser, file);
  await game.getByTestId('title-new').click();
  await untilPlaying(game);
  expect(await walkUp(game)).toEqual([6, 12, 18]);
  await close();
  expect(gameErrors).toEqual([]);
});
