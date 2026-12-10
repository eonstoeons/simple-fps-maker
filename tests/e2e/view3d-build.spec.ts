/**
 * Build mode in the 3D view: putting objects down with real clicks (ground floor and Floor 2), the red
 * ghost where they cannot go, picking up, moving, turning (grid and free), copying, deleting, Esc, undo
 * and redo of each, the map showing it, Play from here, and nothing happening while typing.
 */
import { mkdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import { readZip } from '../../src/project/zip';
import { cellPoint, collectErrors } from './helpers';

const SHOTS = process.env.SFM_SHOTS ?? 'test-results/view3d-shots';
/** The API's camera turns in degrees: 270 looks north (up the map). */
const NORTH = 270;

type Thing = { id: string; type: string; x: number; y: number; angle: number };
type Cam = { x: number; y: number; z: number; yaw: number; pitch: number };

async function newCourtyardHouse(page: Page): Promise<void> {
  await page.goto('/');
  await page.getByTestId('new-project').click();
  await page.getByTestId('project-name-input').fill('Courtyard');
  await page.getByTestId('template-courtyard-house').click();
  await page.getByTestId('create-project').click();
  await expect(page.getByTestId('editor')).toBeVisible();
  // These tests put objects down: the Place Object tool (Build mode keeps the tool chosen).
  await page.evaluate(() => window.sfm.setTool('thing'));
}

/** The 3D view, full size, built and drawn. */
async function open3d(page: Page): Promise<void> {
  await page.getByTestId('view-mode-3d').click();
  await expect(page.getByTestId('view3d-canvas')).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.sfm.view.sample()?.builds ?? 0)).toBeGreaterThan(0);
}

const setCamera = (page: Page, c: Cam) => page.evaluate((c) => window.sfm.view.setCamera(c), c);
const camera = async (page: Page) => (await page.evaluate(() => window.sfm.view.camera()))!;

/** Every object of the map, by floor (0 ground, 1 Floor 2). */
const things = (page: Page) => page.evaluate(() => window.sfm.getLevel()!.floors.map((f) => f.things.map((t) => ({ ...t }))) as Thing[][]);
const medkits = async (page: Page, floor = 0) => (await things(page))[floor].filter((t) => t.type === 'pickup_medkit');

/** Where a map spot shows in the 3D view (page pixels). */
async function spot(page: Page, x: number, y: number, z: number): Promise<{ x: number; y: number }> {
  const p = await page.evaluate(([x, y, z]) => window.sfm.view.screenPoint(x, y, z), [x, y, z] as const);
  expect(p, `spot ${x}, ${y}, ${z} is on the picture`).not.toBeNull();
  return p!;
}

/** Point at a map spot in the 3D view (and wait for it to be aimed at). */
async function pointAt(page: Page, x: number, y: number, z: number, aim = 'floor'): Promise<{ x: number; y: number }> {
  const p = await spot(page, x, y, z);
  await page.mouse.move(p.x - 3, p.y - 3);
  await page.mouse.move(p.x, p.y);
  await expect(page.getByTestId('view3d-wrap')).toHaveAttribute('data-aim', aim);
  return p;
}

async function clickAt(page: Page, x: number, y: number, z: number, aim = 'floor'): Promise<void> {
  const p = await pointAt(page, x, y, z, aim);
  await page.mouse.click(p.x, p.y);
}

/** The colour of Build mode's layer over the picture at a page point. */
async function overlayAt(page: Page, x: number, y: number): Promise<[number, number, number, number]> {
  return page.evaluate(
    ([x, y]) => {
      const c = document.querySelector('[data-testid="view3d-overlay"]') as HTMLCanvasElement;
      const r = c.getBoundingClientRect();
      const k = c.width / r.width;
      const d = c.getContext('2d')!.getImageData(Math.round((x - r.left) * k), Math.round((y - r.top) * k), 1, 1).data;
      return [d[0], d[1], d[2], d[3]] as [number, number, number, number];
    },
    [x, y] as const,
  );
}

/** Chosen in the library: a large medkit. */
async function chooseMedkit(page: Page): Promise<void> {
  await page.getByTestId('tab-objects').click();
  await page.getByTestId('thing-pickup_medkit').click();
  await expect(page.getByTestId('view3d-hand-name')).toHaveText('Placing: Large medkit');
}

const GROUND: Cam = { x: 13.5, y: 26.5, z: 6, yaw: NORTH, pitch: -29 };

test('Build mode puts objects down with a click, on the ground floor and on Floor 2, and refuses a wall with a red ghost', async ({ page }) => {
  const errors = collectErrors(page);
  await newCourtyardHouse(page);
  await open3d(page);

  // ---- In 3D any tool but Grab is Build mode (Place Object here); B over the view and the button turn it
  // off (Grab: look round) and on again (the tool there was).
  await expect(page.getByTestId('view3d-build')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('view3d-help')).toContainText('Click floor: put down');
  const mid = (await page.getByTestId('view3d-canvas').boundingBox())!;
  await page.mouse.move(mid.x + mid.width / 2, mid.y + mid.height / 2);
  await page.keyboard.press('b');
  await expect(page.getByTestId('view3d-build')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('.tool-btn[data-tool="hand"]')).toHaveAttribute('aria-pressed', 'true');
  await page.getByTestId('view3d-build').click();
  await expect(page.getByTestId('view3d-build')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('view3d-snap')).toHaveText(/Snap: grid/);

  // ---- what to put down: the library's choice (Choose… opens its tab)
  await expect(page.getByTestId('view3d-hand-name')).toHaveText('Placing: Pistol');
  await page.getByTestId('view3d-choose').click();
  await expect(page.getByTestId('thing-weapon_pistol')).toBeVisible();
  await chooseMedkit(page);

  // ---- ground floor: a click puts it in the middle of the cell, one undo step
  await setCamera(page, GROUND);
  const p = await pointAt(page, 13.3, 22.7, 0);
  await expect(page.getByTestId('view3d-wrap')).toHaveAttribute('data-ok', 'true');
  // The cell outline is green.
  await page.screenshot({ path: `${SHOTS}/build-ghost.png` });
  await page.mouse.click(p.x, p.y);
  await expect.poll(() => medkits(page)).toHaveLength(1);
  const placed = (await medkits(page))[0];
  expect([placed.x, placed.y]).toEqual([13.5, 22.5]);
  expect((await page.evaluate(() => window.sfm.history().undo)).at(-1)).toBe('Place large medkit');
  await page.keyboard.press('Control+z');
  await expect.poll(() => medkits(page)).toHaveLength(0);
  await page.keyboard.press('Control+y');
  await expect.poll(() => medkits(page)).toHaveLength(1);

  // ---- a wall: red, and a click does nothing
  await setCamera(page, { x: 13.5, y: 14.5, z: 5, yaw: NORTH, pitch: 0 });
  const w = await pointAt(page, 13.5, 10.98, 3, 'wall');
  await expect(page.getByTestId('view3d-wrap')).toHaveAttribute('data-ok', 'false');
  const red = await overlayAt(page, w.x, w.y - 6);
  expect(red[0]).toBeGreaterThan(150);
  expect(red[0]).toBeGreaterThan(red[1] * 2);
  expect(red[3]).toBeGreaterThan(50);
  await page.screenshot({ path: `${SHOTS}/build-wall-red.png` });
  const before = await things(page);
  await page.mouse.click(w.x, w.y);
  await page.waitForTimeout(150);
  expect(await things(page)).toEqual(before);

  // ---- Floor 2, right above: it goes on Floor 2
  await setCamera(page, { x: 13.5, y: 25.5, z: 16, yaw: NORTH, pitch: -29 });
  await clickAt(page, 13.5, 21.5, 10);
  await expect.poll(() => medkits(page, 1)).toHaveLength(1);
  expect((await medkits(page, 1))[0]).toMatchObject({ x: 13.5, y: 21.5 });
  expect(await medkits(page, 0)).toHaveLength(1);
  expect(await page.evaluate(() => window.sfm.floors().find((f) => f.current)!.name)).toBe('Floor 2');
  await setCamera(page, { x: 13.5, y: 25.5, z: 16, yaw: NORTH, pitch: -29 });
  await pointAt(page, 15.5, 21.5, 10);
  await page.screenshot({ path: `${SHOTS}/build-floor2.png` });
  await page.keyboard.press('Control+z');
  await expect.poll(() => medkits(page, 1)).toHaveLength(0);
  await page.keyboard.press('Control+y');
  await expect.poll(() => medkits(page, 1)).toHaveLength(1);

  expect(errors).toEqual([]);
});

test('Build mode picks up, moves, turns, copies, deletes and puts back; each one undo step; the map shows it', async ({ page }) => {
  const errors = collectErrors(page);
  await newCourtyardHouse(page);
  await page.getByTestId('view-mode-split').click();
  await expect.poll(() => page.evaluate(() => window.sfm.view.sample()?.builds ?? 0)).toBeGreaterThan(0);
  await page.getByTestId('view3d-build').click();
  await chooseMedkit(page);
  await setCamera(page, GROUND);

  // The map shows what Build mode does, in its cell.
  const mapPixel = async (x: number, y: number) => {
    const q = await cellPoint(page, x, y);
    return page.evaluate(
      ([x, y]) => {
        const c = document.querySelector('[data-testid="map-canvas"]') as HTMLCanvasElement;
        const r = c.getBoundingClientRect();
        const k = c.width / r.width;
        const ctx = c.getContext('2d');
        if (!ctx) return null;
        const d = ctx.getImageData(Math.round((x - r.left) * k) - 2, Math.round((y - r.top) * k) - 2, 5, 5).data;
        return Array.from(d);
      },
      [q.x, q.y] as const,
    );
  };
  /** How far apart two patches of the map are (mean colour difference). */
  const apart = (a: number[] | null, b: number[] | null) => (a && b ? a.reduce((sum, v, i) => sum + Math.abs(v - b[i]), 0) / a.length : 999);
  const empty13 = await mapPixel(13, 22);
  const empty15 = await mapPixel(15, 22);
  expect(empty13).not.toBeNull();
  await clickAt(page, 13.5, 22.5, 0);
  await expect.poll(() => medkits(page)).toHaveLength(1);
  const id = (await medkits(page))[0].id;
  const at = async () => (await medkits(page)).find((t) => t.id === id)!;
  await expect.poll(async () => apart(await mapPixel(13, 22), empty13)).toBeGreaterThan(20);

  // ---- pick up and move: one "Move" step
  await clickAt(page, 13.5, 22.5, 1, 'object');
  await expect(page.getByTestId('view3d-hand-name')).toHaveText('Holding: Large medkit');
  await pointAt(page, 15.4, 22.6, 0);
  await page.screenshot({ path: `${SHOTS}/build-holding.png` });
  await page.mouse.click((await spot(page, 15.4, 22.6, 0)).x, (await spot(page, 15.4, 22.6, 0)).y);
  await expect.poll(async () => [(await at()).x, (await at()).y]).toEqual([15.5, 22.5]);
  expect((await page.evaluate(() => window.sfm.history().undo)).at(-1)).toBe('Move large medkit');
  await expect(page.getByTestId('view3d-hand-name')).toHaveText('Placing: Large medkit');
  // On the map too: the old cell is empty again, the new one shows it.
  await expect.poll(async () => apart(await mapPixel(15, 22), empty15)).toBeGreaterThan(20);
  await expect.poll(async () => apart(await mapPixel(13, 22), empty13)).toBeLessThan(8);
  await page.screenshot({ path: `${SHOTS}/build-split-map.png` });
  await page.keyboard.press('Control+z');
  await expect.poll(async () => (await at()).x).toBe(13.5);
  await page.keyboard.press('Control+y');
  await expect.poll(async () => (await at()).x).toBe(15.5);

  // ---- turning on the grid: 45° steps with ] and the wheel; one "Turn" step
  await clickAt(page, 15.5, 22.5, 1, 'object');
  await page.keyboard.press(']');
  await page.keyboard.press(']');
  await page.mouse.wheel(0, 100);
  await page.keyboard.press('[');
  await page.mouse.wheel(0, 100);
  await clickAt(page, 15.5, 22.5, 0);
  await expect.poll(async () => (await at()).angle).toBe(135);
  expect((await page.evaluate(() => window.sfm.history().undo)).at(-1)).toBe('Turn large medkit');
  await page.keyboard.press('Control+z');
  await expect.poll(async () => (await at()).angle).toBe(0);
  await page.keyboard.press('Control+y');
  await expect.poll(async () => (await at()).angle).toBe(135);

  // ---- Snap off (G over the view, or the button): free spots and smooth turns
  await page.keyboard.press('g');
  await expect(page.getByTestId('view3d-snap')).toHaveText(/Snap: free/);
  await page.getByTestId('view3d-snap').click();
  await expect(page.getByTestId('view3d-snap')).toHaveText(/Snap: grid/);
  await page.getByTestId('view3d-snap').click();
  await expect(page.getByTestId('view3d-snap')).toHaveText(/Snap: free/);
  await clickAt(page, 15.5, 22.5, 1, 'object');
  await page.keyboard.press(']');
  await page.mouse.wheel(0, 30);
  await pointAt(page, 15.8, 22.2, 0);
  await page.screenshot({ path: `${SHOTS}/build-free.png` });
  await clickAt(page, 15.8, 22.2, 0);
  await expect.poll(async () => (await at()).angle).toBe(143);
  const free = await at();
  expect(Math.abs(free.x - 15.8)).toBeLessThan(0.06);
  expect(Math.abs(free.y - 22.2)).toBeLessThan(0.06);
  expect(free.x).not.toBe(15.5);
  await page.keyboard.press('Control+z');
  await expect.poll(async () => [(await at()).x, (await at()).angle]).toEqual([15.5, 135]);
  await page.keyboard.press('Control+y');
  await expect.poll(async () => (await at()).angle).toBe(143);

  // ---- a free copy next to it (C), in the same cell: both stay; one step
  await pointAt(page, free.x, free.y, 1, 'object');
  await page.keyboard.press('c');
  await expect(page.getByTestId('view3d-hand-name')).toHaveText('Copy of: Large medkit');
  await clickAt(page, 15.2, 22.8, 0);
  await expect.poll(() => medkits(page)).toHaveLength(2);
  const kit2 = (await medkits(page)).find((t) => t.id !== id)!;
  expect(kit2.angle).toBe(143);
  expect([Math.floor(kit2.x), Math.floor(kit2.y)]).toEqual([15, 22]);
  await page.keyboard.press('Control+z');
  await expect.poll(() => medkits(page)).toHaveLength(1);
  await page.keyboard.press('Control+y');
  await expect.poll(() => medkits(page)).toHaveLength(2);
  await page.keyboard.press('g');
  await expect(page.getByTestId('view3d-snap')).toHaveText(/Snap: grid/);

  // ---- Esc puts it back where it was
  const kept = await at();
  await clickAt(page, kept.x, kept.y, 1, 'object');
  await pointAt(page, 11.5, 20.5, 0);
  await page.keyboard.press(']');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('view3d-hand-name')).toHaveText('Placing: Large medkit');
  expect(await at()).toEqual(kept);

  // ---- Delete what is pointed at: one step
  await pointAt(page, kept.x, kept.y, 1, 'object');
  await page.keyboard.press('Delete');
  await expect.poll(() => medkits(page)).toHaveLength(1);
  expect((await page.evaluate(() => window.sfm.history().undo)).at(-1)).toBe('Delete large medkit');
  await page.keyboard.press('Control+z');
  await expect.poll(() => medkits(page)).toHaveLength(2);
  await page.keyboard.press('Control+y');
  await expect.poll(() => medkits(page)).toHaveLength(1);

  // The player start is picked up and moved like any object, but never deleted.
  await setCamera(page, { x: 10.5, y: 19.5, z: 6, yaw: NORTH, pitch: -34 });
  await pointAt(page, 10.5, 15.5, 1, 'object');
  await page.keyboard.press('Delete');
  expect((await things(page))[0].filter((t) => t.type === 'player_start')).toHaveLength(1);

  expect(errors).toEqual([]);
});

test('Play from here starts at the camera, facing its way, and comes back to Build mode; keys do nothing while typing', async ({ page }) => {
  const errors = collectErrors(page);
  await page.addInitScript(() => localStorage.setItem('sfm.play.touch', 'off'));
  await newCourtyardHouse(page);
  await open3d(page);
  await expect(page.getByTestId('view3d-build')).toHaveAttribute('aria-pressed', 'true'); // any tool but Grab: Build mode

  // ---- typing in a text box: B, G, C, P, Delete and fly keys only type
  const search = page.getByPlaceholder('Search by name or kind');
  await search.click();
  const box = (await page.getByTestId('view3d-canvas').boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  const cam0 = await camera(page);
  await page.keyboard.type('bgcpwq');
  await page.keyboard.press('Delete');
  await expect(search).toHaveValue('bgcpwq');
  await expect(page.getByTestId('view3d-build')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('view3d-snap')).toHaveText(/Snap: grid/);
  await expect(page.getByTestId('play-view')).toHaveCount(0);
  expect(await camera(page)).toEqual(cam0);
  await search.fill('');

  // ---- P over the view: play from the camera's spot
  const here: Cam = { x: 12.3, y: 20.7, z: 5, yaw: 0, pitch: 0 };
  await setCamera(page, here);
  // ARCH-3: out of the search box and the pointer over the view (P needs no click; a click near the top of the view
  // now lands on the Build together button, whose window then holds the keys by design).
  await search.blur();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.keyboard.press('p');
  await expect(page.getByTestId('play-view')).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0)).toBeGreaterThan(1);
  const s = (await page.evaluate(() => window.sfm.play.state()))!;
  expect(Math.abs(s.x - 12.3)).toBeLessThan(0.05);
  expect(Math.abs(s.y - 20.7)).toBeLessThan(0.05);
  expect(s.floorName).toBe('Ground floor');
  expect(Math.min(s.yaw, 360 - s.yaw)).toBeLessThan(1);
  await page.screenshot({ path: `${SHOTS}/build-play-from-here.png` });
  await page.evaluate(() => window.sfm.play.stop());
  await expect(page.getByTestId('play-view')).toHaveCount(0);
  // Back where it was, still building; the map's own player start did not move.
  await expect(page.getByTestId('view3d-canvas')).toBeVisible();
  await expect(page.getByTestId('view3d-build')).toHaveAttribute('aria-pressed', 'true');
  const back = await camera(page);
  expect([back.x, back.y, back.z, back.yaw]).toEqual([here.x, here.y, here.z, here.yaw]);
  const start = (await things(page))[0].find((t) => t.type === 'player_start')!;
  expect([start.x, start.y]).toEqual([10.5, 15.5]);

  // From high over the roofs, P says where to go instead.
  await page.evaluate(() => window.sfm.view.reset());
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.keyboard.press('p');
  await page.waitForTimeout(200);
  await expect(page.getByTestId('play-view')).toHaveCount(0);

  expect(errors).toEqual([]);
});

test('on a phone, Build mode and choosing what to place still work', async ({ page }) => {
  const errors = collectErrors(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await newCourtyardHouse(page);
  await page.getByTestId('view-mode-3d').click();
  await expect(page.getByTestId('view3d-canvas')).toBeVisible();
  await expect(page.getByTestId('view3d-build')).toHaveAttribute('aria-pressed', 'true'); // any tool but Grab: Build mode
  await expect(page.getByTestId('view3d-hand')).toBeVisible();
  await page.getByTestId('view3d-choose').click();
  await expect(page.getByTestId('thing-weapon_pistol')).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/build-phone-choose.png` });
  await page.getByTestId('thing-weapon_pistol').click();
  if (!(await page.getByTestId('view3d-canvas').isVisible())) await page.getByTestId('view-mode-3d').click();
  await expect(page.getByTestId('view3d-hand-name')).toHaveText('Placing: Pistol');
  await expect.poll(() => page.evaluate(() => window.sfm.view.sample()?.builds ?? 0)).toBeGreaterThan(0);

  // A tap puts it down, a tap picks it up, and the buttons do what the keys do.
  await setCamera(page, GROUND);
  await clickAt(page, 13.5, 22.5, 0);
  const pistols = async () => (await things(page))[0].filter((t) => t.type === 'weapon_pistol');
  await expect.poll(pistols).toHaveLength(1);
  await clickAt(page, 13.5, 22.5, 1, 'object');
  await expect(page.getByTestId('view3d-hand-name')).toHaveText('Holding: Pistol');
  await page.getByTestId('view3d-turn-right').click();
  await page.screenshot({ path: `${SHOTS}/build-phone.png` });
  await page.getByTestId('view3d-put-back').click();
  await expect(page.getByTestId('view3d-hand-name')).toHaveText('Placing: Pistol');
  expect((await pistols())[0].angle).toBe(0);
  await clickAt(page, 13.5, 22.5, 1, 'object');
  await page.getByTestId('view3d-turn-right').click();
  await clickAt(page, 13.5, 22.5, 0);
  await expect.poll(async () => (await pistols())[0].angle).toBe(45);
  await clickAt(page, 13.5, 22.5, 1, 'object');
  await page.getByTestId('view3d-delete').click();
  await expect.poll(pistols).toHaveLength(0);
  expect(errors).toEqual([]);
});

test('placed freely in 3D (between cells, turned a few degrees): the exported game, offline, has each one exactly there', async ({ page, browser }) => {
  test.setTimeout(240_000);
  const errors = collectErrors(page);
  await newCourtyardHouse(page);
  await page.getByTestId('view-mode-3d').click();
  await expect.poll(() => page.evaluate(() => window.sfm.view.sample()?.builds ?? 0)).toBeGreaterThan(0);
  await expect(page.getByTestId('view3d-build')).toHaveAttribute('aria-pressed', 'true'); // any tool but Grab: Build mode
  await setCamera(page, GROUND);
  // A Level Exit on the grid (the game needs one).
  await page.evaluate(() => window.sfm.setTool('exit'));
  await clickAt(page, 13.5, 24.5, 0);
  // Free: a zombie, a medkit and a barrel between cells; the zombie turned 20°.
  await page.keyboard.press('g');
  await expect(page.getByTestId('view3d-snap')).toHaveText(/Snap: free/);
  await page.getByTestId('tab-enemies').click();
  await page.getByTestId('thing-enemy_zombie').click();
  const mid = await spot(page, 14, 22, 0);
  await page.mouse.move(mid.x, mid.y);
  for (let i = 0; i < 4; i++) await page.keyboard.press(']');
  await clickAt(page, 15.3, 21.7, 0);
  await page.getByTestId('tab-objects').click();
  await page.getByTestId('thing-pickup_medkit').click();
  await clickAt(page, 12.2, 23.6, 0);
  await page.getByTestId('thing-barrel').click();
  await clickAt(page, 15.6, 23.2, 0);
  // The player start: picked up, turned 10° (two turns, free), put down between cells.
  const was = (await things(page))[0].find((t) => t.type === 'player_start')!.angle;
  await setCamera(page, { x: 10.5, y: 19.5, z: 6, yaw: NORTH, pitch: -34 });
  await clickAt(page, 10.5, 15.5, 1, 'object');
  await page.keyboard.press(']');
  await page.keyboard.press(']');
  await clickAt(page, 11.3, 17.6, 0);
  const placed = (await things(page))[0];
  const byType = (type: string) => placed.find((t) => t.type === type)!;
  const zombie = byType('enemy_zombie');
  const kit = byType('pickup_medkit');
  const barrel = byType('barrel');
  const start = byType('player_start');
  expect(zombie.angle).toBe(20);
  expect(start.angle).toBe((was + 10) % 360);
  for (const t of [zombie, kit, barrel, start]) {
    expect(t.x % 0.5, `${t.type} is off the grid`).not.toBe(0);
    expect(Math.abs(t.x * 100 - Math.round(t.x * 100))).toBeLessThan(1e-6);
  }
  expect(Math.hypot(zombie.x - 15.3, zombie.y - 21.7)).toBeLessThan(0.06);
  expect(Math.hypot(start.x - 11.3, start.y - 17.6)).toBeLessThan(0.06);

  // ---- export the web page
  const out = resolve('.agents/view3d/exports');
  mkdirSync(out, { recursive: true });
  await page.getByTestId('export-button').click();
  await page.getByTestId('export-platform-html').click();
  const [download] = await Promise.all([page.waitForEvent('download', { timeout: 90_000 }), page.getByTestId('export-go').click()]);
  const file = resolve(out, 'Free placing.html');
  await download.saveAs(file);

  // In the file: the same spots and angles.
  const html = readFileSync(file, 'latin1');
  const b64 = /<script[^>]*id="sfm-game"[^>]*>([^<]*)<\/script>/.exec(html)![1];
  const zip = await readZip(new Uint8Array(Buffer.from(b64, 'base64')));
  const project = JSON.parse(new TextDecoder().decode(zip.get('project.json')!)) as { levels: { floors: { things: Thing[] }[] }[] };
  const saved = project.levels[0].floors[0].things;
  for (const t of [zombie, kit, barrel, start]) expect(saved.find((s) => s.id === t.id)).toMatchObject({ x: t.x, y: t.y, angle: t.angle });

  // ---- the game on its own, offline: each one exactly there, and the player where the start is, facing its way
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await ctx.setOffline(true);
  const game = await ctx.newPage();
  const gameErrors = collectErrors(game);
  await game.addInitScript(() => localStorage.setItem('sfm.play.touch', 'off'));
  await game.goto(pathToFileURL(file).href);
  await game.getByTestId('title-new').click();
  await expect.poll(() => game.evaluate(() => window.sfm.play.state()?.frames ?? 0), { timeout: 60_000 }).toBeGreaterThan(1);
  await game.evaluate(() => window.sfm.play.holdTime(true));
  const s = (await game.evaluate(() => window.sfm.play.state()))!;
  expect(Math.abs(s.x - start.x)).toBeLessThan(0.001);
  expect(Math.abs(s.y - start.y)).toBeLessThan(0.001);
  expect(Math.abs(((s.yaw - start.angle + 540) % 360) - 180)).toBeLessThan(0.01);
  const z = s.enemies.find((e) => e.type === 'zombie')!;
  expect(Math.hypot(z.x - zombie.x, z.y - zombie.y)).toBeLessThan(0.05);
  const k = s.pickups.find((p) => p.type === 'pickup_medkit')!;
  expect([k.x, k.y]).toEqual([kit.x, kit.y]);
  const b = s.barrels[0];
  expect([b.x, b.y]).toEqual([barrel.x, barrel.y]);
  await game.screenshot({ path: `${SHOTS}/build-exported-free.png` });
  await ctx.close();
  expect(gameErrors).toEqual([]);
  expect(errors).toEqual([]);
});
