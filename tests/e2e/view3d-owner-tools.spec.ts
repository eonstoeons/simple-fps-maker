/**
 * The owner's report (build 3e19165): "delete tool still doesnt work in 3d mode", and a right-click with
 * the Select tool in 3D should give the same menu as on the map. Done the owner's way, with the mouse and
 * keyboard only: the 3D button, a tool from the tool strip on the left, clicks in the view. (sfm sets up
 * the scene and puts the camera where the test can see what it clicks; it never does the clicking.)
 *
 * Root cause: the 3D view's tools only worked in Build mode, which was off until B or the Build button was
 * pressed; without it a click only looked round. Now in the 3D view any tool but Grab is Build mode (the
 * Build button shows it; turned off, it picks Grab), so a tool chosen in the strip works at once.
 */
import { expect, test, type Page } from '@playwright/test';
import { collectErrors } from './helpers';

const NORTH = 270;
type Cam = { x: number; y: number; z: number; yaw: number; pitch: number };
type Spot = [number, number, number];
/** Inside the first room, looking north over the floor (cells 12..16, 21..24 are in sight). */
const GROUND: Cam = { x: 13.5, y: 26.5, z: 6, yaw: NORTH, pitch: -29 };
/** South of the wall row (y 20), looking at it. */
const AT_ROW: Cam = { x: 13.5, y: 24, z: 5, yaw: NORTH, pitch: -5 };
/** Inside the first room, looking at its west wall. */
const WEST: Cam = { x: 10.5, y: 21, z: 5, yaw: 180, pitch: -5 };

const ZOMBIE: Spot = [13.5, 22.5, 4];
const HEALTH: Spot = [15.5, 23.5, 1];
const DOOR: Spot = [13.5, 20.98, 3];
const WALL: Spot = [6.98, 21.5, 3];

async function setup(page: Page) {
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await page.getByTestId('new-project').click();
  await page.getByTestId('project-name-input').fill('Owner 3D');
  await page.getByTestId('template-courtyard-house').click();
  await page.getByTestId('create-project').click();
  await expect(page.getByTestId('editor')).toBeVisible();
  await page.evaluate(() => {
    const sfm = window.sfm;
    sfm.placeThing(13, 22, 'enemy_zombie');
    sfm.placeThing(15, 23, 'pickup_health');
    sfm.paint([11, 12, 13, 14, 15].map((x) => ({ x, y: 20 })), 'wall', 'wall_brick');
    sfm.placeDoor(13, 20);
  });
  await page.getByTestId('view-mode-3d').click();
  await expect.poll(() => page.evaluate(() => window.sfm.view.sample()?.builds ?? 0)).toBeGreaterThan(0);
}

const pickTool = (page: Page, id: string) => page.locator(`.tool-btn[data-tool="${id}"]`).click();

/** Put the camera somewhere (setup), and the mouse on a spot of the map as the 3D view shows it. */
async function pointAt(page: Page, cam: Cam, [x, y, z]: Spot) {
  await page.evaluate((c) => window.sfm.view.setCamera(c), cam);
  const p = await page.evaluate(([x, y, z]) => window.sfm.view.screenPoint(x, y, z), [x, y, z] as const);
  expect(p, `${x}, ${y}, ${z} is in sight`).not.toBeNull();
  await page.mouse.move(p!.x - 2, p!.y);
  await page.mouse.move(p!.x, p!.y);
  return p!;
}

const has = (page: Page, type: string) => page.evaluate((t) => window.sfm.getLevel()!.floors[0].things.some((x) => x.type === t), type);
const cell = (page: Page, x: number, y: number) => page.evaluate(([x, y]) => window.sfm.getCell(x, y)!, [x, y] as const);

test('the Eraser chosen in the tool strip works in 3D at once (no B): a zombie, a health pack, a door and a wall, one click each', async ({ page }) => {
  const errors = collectErrors(page);
  await setup(page);
  await pickTool(page, 'erase');
  await expect(page.getByTestId('view3d-build')).toHaveAttribute('aria-pressed', 'true');
  let p = await pointAt(page, GROUND, ZOMBIE);
  await page.mouse.click(p.x, p.y);
  await expect.poll(() => has(page, 'enemy_zombie')).toBe(false);
  p = await pointAt(page, GROUND, HEALTH);
  await page.mouse.click(p.x, p.y);
  await expect.poll(() => has(page, 'pickup_health')).toBe(false);
  p = await pointAt(page, AT_ROW, DOOR);
  await page.mouse.click(p.x, p.y);
  await expect.poll(async () => (await cell(page, 13, 20)).door ?? null).toBeNull();
  // The house's outer wall: it becomes empty space, the edge of the level (the owner, build 2892f05: nothing is built
  // in its place; view3d-delete-owner.spec.ts). A wall between two rooms opens up to floor.
  p = await pointAt(page, WEST, WALL);
  await page.mouse.click(p.x, p.y);
  await expect.poll(async () => (await cell(page, 6, 21)).kind).toBe('empty');
  expect(errors).toEqual([]);
});

test('the Build button shows the tools are on; turned off it picks Grab (a click looks round), and a tool picked again works', async ({ page }) => {
  const errors = collectErrors(page);
  await setup(page);
  // The default tool (Room) in 3D: Build mode is on.
  await expect(page.getByTestId('view3d-build')).toHaveAttribute('aria-pressed', 'true');
  await page.getByTestId('view3d-build').click();
  await expect(page.getByTestId('view3d-build')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('.tool-btn[data-tool="hand"]')).toHaveAttribute('aria-pressed', 'true');
  let p = await pointAt(page, GROUND, ZOMBIE);
  await page.mouse.click(p.x, p.y);
  expect(await has(page, 'enemy_zombie')).toBe(true);
  // B over the view turns it on again, with the tool there was.
  await page.keyboard.press('b');
  await expect(page.getByTestId('view3d-build')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.tool-btn[data-tool="room"]')).toHaveAttribute('aria-pressed', 'true');
  await pickTool(page, 'erase');
  p = await pointAt(page, GROUND, ZOMBIE);
  await page.mouse.click(p.x, p.y);
  await expect.poll(() => has(page, 'enemy_zombie')).toBe(false);
  expect(errors).toEqual([]);
});

test('the Select tool in 3D: click a zombie and press Delete, click a health pack and press Backspace (also with the mouse moved off the view)', async ({ page }) => {
  const errors = collectErrors(page);
  await setup(page);
  await pickTool(page, 'select');
  let p = await pointAt(page, GROUND, ZOMBIE);
  await page.mouse.click(p.x, p.y);
  await page.keyboard.press('Delete');
  await expect.poll(() => has(page, 'enemy_zombie')).toBe(false);
  p = await pointAt(page, GROUND, HEALTH);
  await page.mouse.click(p.x, p.y);
  // Off the view (over the tool strip), then Backspace: the selection goes, as on the map.
  const strip = (await page.locator('.tool-btn[data-tool="select"]').boundingBox())!;
  await page.mouse.move(strip.x + strip.width / 2, strip.y + strip.height / 2);
  await page.keyboard.press('Backspace');
  await expect.poll(() => has(page, 'pickup_health')).toBe(false);
  expect(errors).toEqual([]);
});

test('right-click erase in 3D (switched on under the tools): a right-click takes the zombie; a right-drag only looks round', async ({ page }) => {
  const errors = collectErrors(page);
  await setup(page);
  // The switch is under the map (and in Settings): on there, then back to 3D.
  await page.getByTestId('view-mode-map').click();
  await page.getByTestId('right-erase').click();
  await expect(page.getByTestId('right-erase')).toHaveAttribute('aria-pressed', 'true');
  await page.getByTestId('view-mode-3d').click();
  await expect.poll(() => page.evaluate(() => window.sfm.view.sample()?.builds ?? 0)).toBeGreaterThan(0);
  await pickTool(page, 'select');
  // A right-drag: the camera turns, nothing is erased.
  let p = await pointAt(page, GROUND, ZOMBIE);
  const yaw = await page.evaluate(() => window.sfm.view.camera()!.yaw);
  await page.mouse.down({ button: 'right' });
  await page.mouse.move(p.x + 80, p.y, { steps: 8 });
  await page.mouse.up({ button: 'right' });
  expect(await page.evaluate(() => window.sfm.view.camera()!.yaw)).not.toBe(yaw);
  expect(await has(page, 'enemy_zombie')).toBe(true);
  p = await pointAt(page, GROUND, ZOMBIE);
  await page.mouse.click(p.x, p.y, { button: 'right' });
  await expect.poll(() => has(page, 'enemy_zombie')).toBe(false);
  expect(errors).toEqual([]);
});

test("a right-click in 3D opens the map's menu for what is under the pointer: Delete zombie, Remove door, Raise floor one step", async ({ page }) => {
  const errors = collectErrors(page);
  await setup(page);
  await pickTool(page, 'select');
  const menu = page.locator('.context-menu');
  let p = await pointAt(page, GROUND, ZOMBIE);
  await page.mouse.click(p.x, p.y, { button: 'right' });
  await expect(menu).toBeVisible();
  await expect(menu.getByRole('menuitem', { name: 'Select zombie' })).toBeVisible();
  await menu.getByRole('menuitem', { name: 'Delete zombie' }).click();
  await expect(menu).toHaveCount(0);
  await expect.poll(() => has(page, 'enemy_zombie')).toBe(false);
  // A door: Remove door.
  p = await pointAt(page, AT_ROW, DOOR);
  await page.mouse.click(p.x, p.y, { button: 'right' });
  await menu.getByRole('menuitem', { name: 'Remove door' }).click();
  await expect.poll(async () => (await cell(page, 13, 20)).door ?? null).toBeNull();
  // A floor cell: Raise floor one step (the whole cell, as on the map).
  p = await pointAt(page, GROUND, [14.5, 23.5, 0]);
  await page.mouse.click(p.x, p.y, { button: 'right' });
  await menu.getByRole('menuitem', { name: /^Raise floor one step/ }).click();
  await expect.poll(async () => (await cell(page, 14, 23)).floorHeight).toBe(1);
  // Escape closes it without doing anything; a right-drag opens no menu.
  p = await pointAt(page, GROUND, [12.5, 22.5, 0]);
  await page.mouse.click(p.x, p.y, { button: 'right' });
  await expect(menu).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
  await page.mouse.down({ button: 'right' });
  await page.mouse.move(p.x - 80, p.y, { steps: 8 });
  await page.mouse.up({ button: 'right' });
  await expect(menu).toHaveCount(0);
  expect(errors).toEqual([]);
});
