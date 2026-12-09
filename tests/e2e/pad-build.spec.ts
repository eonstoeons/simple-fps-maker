/**
 * Building with game controllers in the editor (src/editor/coop): one controller in the 3D view (fly, place with RT,
 * Undo with View, its Start menu), Build together (2 to 4 players split-screen on one map, one undo list), and the
 * "Controller detected" box in the editor. The controllers are stand-ins for navigator.getGamepads (a real one can't
 * be plugged into the test browser), as in split-screen.spec.ts.
 */
import { expect, test, type Page } from '@playwright/test';

type Btn = { pressed: boolean; touched: boolean; value: number };
type Pad = { id: string; index: number; axes: number[]; buttons: Btn[] };
type PadWin = { __pads: Pad[]; __plugged: number };
type Coop = {
  sfmCoop: {
    players(): { player: number; name: string; pad: string | null }[];
    setCamera(player: number, cam: { x?: number; y?: number; z?: number; yawDeg?: number; pitchDeg?: number }): boolean;
    phase(): string;
  };
};

const A = 0;
const B = 1;
const LT = 6;
const RT = 7;
const BACK = 8;
const START = 9;
const UP = 12;
const LEFT = 14;

async function fakePads(page: Page, promptOn = false): Promise<void> {
  await page.addInitScript((promptOn) => {
    const pad = (index: number, name: string) => ({
      id: `${name} (STANDARD GAMEPAD Vendor: 045e Product: 02ea)`,
      index,
      connected: true,
      mapping: 'standard',
      timestamp: 0,
      axes: [0, 0, 0, 0],
      buttons: Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 })),
    });
    const w = window as unknown as PadWin;
    w.__pads = [pad(0, 'Test Pad One'), pad(1, 'Test Pad Two'), pad(2, 'Test Pad Three')];
    w.__plugged = 0;
    Object.defineProperty(navigator, 'getGamepads', {
      configurable: true,
      value: () => [0, 1, 2, 3].map((i) => (i < w.__plugged ? w.__pads[i] : null)),
    });
    localStorage.setItem('sfm.play.touch', 'off');
    if (!promptOn) localStorage.setItem('sfm.padPrompt', 'off');
  }, promptOn);
}

const plug = (page: Page, n: number) => page.evaluate((n) => ((window as unknown as PadWin).__plugged = n), n);

/** A few of the page's frames (the controllers are read once a frame). */
const frames = (page: Page, n = 4) =>
  page.evaluate(
    (n) =>
      new Promise<void>((done) => {
        let k = 0;
        const f = () => (++k >= n ? done() : requestAnimationFrame(f));
        requestAnimationFrame(f);
      }),
    n,
  );

async function hold(page: Page, pad: number, button: number, on: boolean): Promise<void> {
  await page.evaluate(([p, b, on]) => ((window as unknown as PadWin).__pads[p].buttons[b] = { pressed: on, touched: on, value: on ? 1 : 0 }), [
    pad,
    button,
    on,
  ] as const);
  await page.waitForTimeout(60);
  await frames(page);
}

/** Press a button on a controller (0 = the first plugged in), and let go. */
async function hit(page: Page, pad: number, button: number): Promise<void> {
  await hold(page, pad, button, true);
  await hold(page, pad, button, false);
}

const axes = (page: Page, pad: number, a: number[]) => page.evaluate(([p, a]) => ((window as unknown as PadWin).__pads[p].axes = a), [pad, a] as const);

const thingCount = (page: Page) => page.evaluate(() => window.sfm.getLevel()!.floors[0].things.length);

async function build(page: Page, name: string): Promise<void> {
  await page.goto('/');
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
  await page.evaluate(async (name) => {
    const sfm = window.sfm;
    await sfm.newProject(name, 'empty');
    sfm.createRoom(4, 4, 24, 12, { roomHeight: 32 });
    sfm.select([]);
    sfm.placePlayerStart(6, 8, 0);
    sfm.setTool('thing');
  }, name);
  await expect(page.getByTestId('editor')).toBeVisible();
}

async function open3d(page: Page): Promise<void> {
  await page.getByTestId('view-mode-3d').click();
  await expect.poll(() => page.evaluate(() => window.sfm.view.sample()?.builds ?? 0)).toBeGreaterThan(0);
}

function errorsOf(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text()) && errors.push(m.text()));
  return errors;
}

test('one controller in the 3D view: the left stick flies, RT places an object at the crosshair, View undoes it, Start opens its menu', async ({ page }) => {
  const errors = errorsOf(page);
  await fakePads(page);
  await build(page, 'Pad build');
  await open3d(page);
  await expect(page.getByTestId('view3d-build')).toHaveAttribute('aria-pressed', 'true');
  await page.evaluate(() => window.sfm.view.setCamera({ x: 9, y: 10, z: 4, yaw: 0, pitch: -40 }));
  await plug(page, 1);

  // The left stick pushed forward: the camera flies the way it looks (east).
  const x0 = (await page.evaluate(() => window.sfm.view.camera()))!.x;
  await axes(page, 0, [0, -1, 0, 0]);
  await expect.poll(async () => (await page.evaluate(() => window.sfm.view.camera()))!.x, { timeout: 5_000 }).toBeGreaterThan(x0 + 0.8);
  await axes(page, 0, [0, 0, 0, 0]);
  await frames(page);
  const cam = (await page.evaluate(() => window.sfm.view.camera()))!;
  expect(cam.y).toBeCloseTo(10, 0);
  // The crosshair aims (the view's pointer is in its middle): a floor cell of the room.
  await expect(page.getByTestId('view3d-wrap')).toHaveAttribute('data-cell', /^0:\d+,\d+$/);

  // RT places the object in hand at the crosshair; View (let go) undoes it.
  const before = await thingCount(page);
  await hit(page, 0, RT);
  await expect.poll(() => thingCount(page)).toBe(before + 1);
  await hit(page, 0, BACK);
  await expect.poll(() => thingCount(page)).toBe(before);
  // View + A: Redo.
  await hold(page, 0, BACK, true);
  await hit(page, 0, A);
  await hold(page, 0, BACK, false);
  await expect.poll(() => thingCount(page)).toBe(before + 1);
  // LT erases what the crosshair is on: the object just put back.
  await hit(page, 0, LT);
  await expect.poll(() => thingCount(page)).toBe(before);

  // Start: the controller menu, with the buttons listed; B closes it.
  await hit(page, 0, START);
  const menu = page.getByTestId('pad-build-menu');
  await expect(menu).toBeVisible();
  await expect(menu.getByTestId('pad-item-undo')).toBeVisible();
  await menu.getByTestId('pad-item-help').click();
  await expect(page.getByTestId('pad-build-help')).toContainText('View + A');
  await hit(page, 0, B);
  await expect(menu).toHaveCount(0);

  // On the map alone (no 3D view) the controller does nothing in the editor.
  await page.getByTestId('view-mode-map').click();
  await hit(page, 0, RT);
  await hit(page, 0, START);
  await page.waitForTimeout(300);
  expect(await thingCount(page)).toBe(before);
  await expect(page.getByTestId('pad-build-menu')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('Build together: two controllers join, P2 places an object while P3 paints the floor, one at a time; P1 undoes; the editor has both after', async ({
  page,
}) => {
  const errors = errorsOf(page);
  await fakePads(page);
  await build(page, 'Build together');
  await open3d(page);
  await plug(page, 2);
  await page.getByTestId('view3d-together').click();
  const join = page.getByTestId('coop-join');
  await expect(join).toBeVisible();
  await expect(join).toContainText('Press A on a controller to join');
  await expect(page.getByTestId('coop-seat-1')).toHaveAttribute('data-joined', '1');

  // Both join with A; B leaves; A again joins again.
  await hit(page, 0, A);
  await expect(page.getByTestId('coop-seat-2')).toHaveAttribute('data-joined', '1');
  await hit(page, 1, A);
  await expect(page.getByTestId('coop-seat-3')).toHaveAttribute('data-joined', '1');
  await hit(page, 1, B);
  await expect(page.getByTestId('coop-seat-3')).toHaveAttribute('data-joined', '');
  await hit(page, 1, A);
  await expect(page.getByTestId('coop-seat-3')).toHaveAttribute('data-joined', '1');

  // Start begins: three parts (player 1 wide on top).
  await hit(page, 0, START);
  await expect(page.getByTestId('coop-panes')).toHaveClass(/coop-n3/);
  for (const n of [1, 2, 3]) await expect(page.getByTestId(`coop-pane-${n}`)).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as Coop).sfmCoop.players().map((p) => p.pad))).toEqual([null, 'Test Pad One', 'Test Pad Two']);

  await page.evaluate(() => {
    const c = (window as unknown as Coop).sfmCoop;
    c.setCamera(2, { x: 9, y: 10, z: 4, yawDeg: 0, pitchDeg: -40 });
    c.setCamera(3, { x: 22, y: 8, z: 4, yawDeg: 180, pitchDeg: -40 });
  });
  const p2 = page.getByTestId('coop-pane-2');
  const p3 = page.getByTestId('coop-pane-3');
  await expect(p2).toHaveAttribute('data-tool', 'thing');
  await expect(page.getByTestId('coop-label-2')).toContainText('P2 · Place Object');

  // P3: D-pad left to Paint floor (six steps), D-pad up to the next floor texture.
  for (let i = 0; i < 6; i++) await hit(page, 1, LEFT);
  await expect(p3).toHaveAttribute('data-tool', 'floor');
  await expect(page.getByTestId('coop-label-3')).toContainText('P3 · Paint floor');
  const item0 = await p3.getAttribute('data-item');
  await hit(page, 1, UP);
  await expect(p3).not.toHaveAttribute('data-item', item0 ?? '');
  await expect(p3).toHaveAttribute('data-cell', /^0:\d+,\d+$/);
  const at = (await p3.getAttribute('data-cell'))!.slice(2).split(',').map(Number);
  const floorBefore = await page.evaluate(([x, y]) => window.sfm.getCell(x, y)!.floor, at);

  // P3 holds RT (painting: a drag); P2's RT waits for it.
  const things0 = await thingCount(page);
  await hold(page, 1, RT, true);
  await expect(p3).toHaveAttribute('data-drawing', '1');
  await hit(page, 0, RT);
  await expect(page.getByTestId('coop-note-2')).toContainText('Wait: Player 3 is drawing');
  expect(await thingCount(page)).toBe(things0);
  await hold(page, 1, RT, false);
  await expect(p3).toHaveAttribute('data-drawing', '');
  await expect.poll(() => page.evaluate(([x, y]) => window.sfm.getCell(x, y)!.floor, at)).not.toBe(floorBefore);
  const floorAfter = await page.evaluate(([x, y]) => window.sfm.getCell(x, y)!.floor, at);

  // P2 places an object now.
  await expect(p2).toHaveAttribute('data-ok', 'true');
  await hit(page, 0, RT);
  await expect.poll(() => thingCount(page)).toBe(things0 + 1);

  // One undo list: player 1's Ctrl+Z takes back the last change (P2's object), Ctrl+Y puts it back.
  await page.keyboard.press('Control+z');
  await expect.poll(() => thingCount(page)).toBe(things0);
  await page.keyboard.press('Control+y');
  await expect.poll(() => thingCount(page)).toBe(things0 + 1);

  // P2's menu: Start; the controller buttons; B closes.
  await hit(page, 0, START);
  await expect(page.getByTestId('coop-menu-2-list')).toBeVisible();
  await expect(page.getByTestId('coop-menu-2-list')).toContainText('Play this map together');
  await hit(page, 0, B);
  await expect(page.getByTestId('coop-menu-2-list')).toHaveCount(0);

  // Esc: back to the editor, with both changes on the map.
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('coop')).toHaveCount(0);
  expect(await thingCount(page)).toBe(things0 + 1);
  expect(await page.evaluate(([x, y]) => window.sfm.getCell(x, y)!.floor, at)).toBe(floorAfter);
  await page.getByTestId('view-mode-map').click();
  await expect(page.getByTestId('map-canvas')).toBeVisible();
  // The editor's own undo goes on from there: the object, then the paint.
  await page.evaluate(() => window.sfm.undo());
  expect(await thingCount(page)).toBe(things0);
  await page.evaluate(() => window.sfm.undo());
  expect(await page.evaluate(([x, y]) => window.sfm.getCell(x, y)!.floor, at)).toBe(floorBefore);
  expect(errors).toEqual([]);
});

test('the "Controller detected" box in the editor: Not now closes it, Don\'t ask again sticks after a reload, Build with this controller turns on 3D Build mode', async ({
  page,
}) => {
  const errors = errorsOf(page);
  await fakePads(page, true);
  await build(page, 'Pad box');
  await page.getByTestId('view-mode-map').click();

  await plug(page, 1);
  const box = page.getByTestId('pad-prompt');
  await expect(box).toBeVisible({ timeout: 5_000 });
  await expect(page.getByTestId('pad-prompt-name')).toContainText('Test Pad One');
  await expect(page.getByTestId('pad-prompt-build')).toBeVisible();
  await expect(page.getByTestId('pad-prompt-together')).toBeVisible();
  await expect(page.getByTestId('pad-prompt-play')).toBeVisible();
  await page.getByTestId('pad-prompt-later').click();
  await expect(box).toHaveCount(0);

  // A second controller: asked about too; "Don't ask again" then Not now.
  await plug(page, 2);
  await expect(box).toBeVisible({ timeout: 5_000 });
  await expect(page.getByTestId('pad-prompt-name')).toContainText('Test Pad Two');
  await page.getByTestId('pad-prompt-never').check();
  await page.getByTestId('pad-prompt-later').click();
  await expect(box).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem('sfm.padPrompt'))).toBe('off');

  // After a reload: not asked.
  await build(page, 'Pad box again');
  await plug(page, 2);
  await page.waitForTimeout(1500);
  await expect(box).toHaveCount(0);

  // Asked again (Options turns it back on): A on the controller is "Build with this controller".
  await page.evaluate(() => localStorage.removeItem('sfm.padPrompt'));
  await build(page, 'Pad box build');
  await page.getByTestId('view-mode-map').click();
  await page.evaluate(() => window.sfm.setTool('hand'));
  await plug(page, 1);
  await expect(box).toBeVisible({ timeout: 5_000 });
  await hit(page, 0, A);
  await expect(box).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => window.sfm.view.mode())).toBe('3d');
  await expect(page.getByTestId('view3d-build')).toHaveAttribute('aria-pressed', 'true');
  // The A that chose is not also a press in the 3D view (no "pick up" message).
  await page.waitForTimeout(400);
  await expect(page.getByText('Point the crosshair at an object to pick it up.')).toHaveCount(0);

  // The next controller: X is "Split-screen: build together", with it as player 2.
  await plug(page, 2);
  await expect(box).toBeVisible({ timeout: 5_000 });
  await expect(page.getByTestId('pad-prompt-name')).toContainText('Test Pad Two');
  await hit(page, 1, 2);
  await expect(page.getByTestId('coop-join')).toBeVisible();
  await expect(page.getByTestId('coop-seat-2')).toHaveAttribute('data-joined', '1');
  await expect(page.getByTestId('coop-seat-3')).toHaveAttribute('data-joined', '');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('coop')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('Build together: "Play this map together" plays split-screen with the same players, and building goes on after', async ({ page }) => {
  test.setTimeout(90_000);
  const errors = errorsOf(page);
  await fakePads(page);
  await build(page, 'Play together');
  await open3d(page);
  await plug(page, 1);
  await page.getByTestId('view3d-together').click();
  await hit(page, 0, A);
  await expect(page.getByTestId('coop-seat-2')).toHaveAttribute('data-joined', '1');
  await page.getByTestId('coop-start').click();
  await expect(page.getByTestId('coop-panes')).toHaveClass(/coop-n2/);

  // Player 1's menu (Tab): Play this map together, straight into the game with both players.
  await page.keyboard.press('Tab');
  await expect(page.getByTestId('coop-menu-1-list')).toBeVisible();
  await page.getByTestId('coop-item-play').click();
  await expect(page.getByTestId('split-view')).toHaveAttribute('data-players', '2', { timeout: 20_000 });
  await expect(page.getByTestId('coop-resting')).toBeAttached();
  await expect.poll(async () => (await page.evaluate(() => window.sfm.play.split())).length, { timeout: 20_000 }).toBe(2);

  // The game ends: back to building together, the same two players.
  await page.evaluate(() => window.sfm.play.stop());
  await expect(page.getByTestId('coop-panes')).toHaveClass(/coop-n2/, { timeout: 10_000 });
  await expect(page.getByTestId('coop-pane-2')).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as Coop).sfmCoop.phase())).toBe('build');
  // P2's controller still builds.
  await page.evaluate(() => (window as unknown as Coop).sfmCoop.setCamera(2, { x: 9, y: 10, z: 4, yawDeg: 0, pitchDeg: -40 }));
  await expect(page.getByTestId('coop-pane-2')).toHaveAttribute('data-ok', 'true');
  const n = await thingCount(page);
  await hit(page, 0, RT);
  await expect.poll(() => thingCount(page)).toBe(n + 1);
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('coop')).toHaveCount(0);
  expect(errors).toEqual([]);
});
