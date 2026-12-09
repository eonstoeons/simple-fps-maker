/**
 * Controllers and split-screen (padPrompt.ts, ControllerPrompt.tsx, SplitScreen.tsx):
 *  - a controller plugged in during a game: the "Controller detected" box asks how to play and the game waits; B
 *    ("Not now") resumes; "Don't ask again" turns the box off on this computer;
 *  - online the box asks but the game goes on, and split-screen is not offered;
 *  - "Split-screen multiplayer" from the box: that controller is player 2, another joins with A, Start starts, each
 *    player gets their own part of the screen and game; Start on a controller pauses everyone; leaving goes back;
 *  - split-screen from the API: B leaves, the D-pad changes colour, a controller joins a game already running with Start.
 * Controllers are stand-ins for navigator.getGamepads (a real one can't be plugged into the test browser).
 */
import { expect, test, type Page } from '@playwright/test';

type Btn = { pressed: boolean; touched: boolean; value: number };
type Pad = { id: string; index: number; connected: boolean; buttons: Btn[]; axes: number[] };
type PadWin = { __pads: Pad[]; __plugged: number };

const A = 0;
const B = 1;
const X = 2;
const BACK = 8;
const START = 9;
const RIGHT = 15;

async function fakePads(page: Page, promptOn = true): Promise<void> {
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

/** A few of the page's frames (what reads the controllers runs once a frame): a busy page still sees a press. */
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

/** Press a button on a controller (0 = the first plugged in), and let go. */
async function hit(page: Page, pad: number, button: number): Promise<void> {
  const set = (on: boolean) =>
    page.evaluate(([p, b, on]) => ((window as unknown as PadWin).__pads[p].buttons[b] = { pressed: on, touched: on, value: on ? 1 : 0 }), [pad, button, on] as const);
  await set(true);
  await page.waitForTimeout(80);
  await frames(page);
  await set(false);
  await page.waitForTimeout(80);
  await frames(page);
}

const state = (page: Page) => page.evaluate(() => window.sfm.play.state());
const split = (page: Page) => page.evaluate(() => window.sfm.play.split());

async function build(page: Page, name: string): Promise<void> {
  await page.goto('/');
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
  await page.evaluate(async (name) => {
    const sfm = window.sfm;
    await sfm.newProject(name, 'empty');
    sfm.createRoom(4, 4, 24, 12, { roomHeight: 32 });
    sfm.selectRoom(10, 8);
    sfm.setLight(85);
    sfm.select([]);
    sfm.placePlayerStart(6, 8, 0);
  }, name);
  await expect(page.getByTestId('editor')).toBeVisible();
}

async function playing(page: Page): Promise<void> {
  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  await expect(page.getByTestId('play-canvas')).toBeVisible({ timeout: 20_000 });
  await expect.poll(async () => (await state(page))?.frames ?? 0).toBeGreaterThan(5);
}

function errorsOf(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  return errors;
}

test('a controller plugged in during a game: the box asks how to play and the game waits; B resumes; "Don\'t ask again" sticks', async ({ page }) => {
  const errors = errorsOf(page);
  await fakePads(page);
  await build(page, 'Pad box');
  await playing(page);
  expect((await state(page))!.paused).toBe(false);

  await plug(page, 1);
  await expect(page.getByTestId('pad-prompt')).toBeVisible({ timeout: 5_000 });
  await expect(page.getByTestId('pad-prompt-name')).toContainText('Test Pad One');
  await expect(page.getByTestId('pad-prompt-note')).toContainText('paused');
  await expect.poll(async () => (await state(page))!.paused).toBe(true);
  // The game's clock stops while it asks.
  const time = (await state(page))!.stats.time;
  await page.waitForTimeout(400);
  expect((await state(page))!.stats.time).toBe(time);
  // Not now (B): the box goes and the game goes on.
  await hit(page, 0, B);
  await expect(page.getByTestId('pad-prompt')).toHaveCount(0);
  await expect.poll(async () => (await state(page))!.paused).toBe(false);
  await expect.poll(async () => (await state(page))!.stats.time).toBeGreaterThan(time + 0.2);
  // Asked once: the same controller pressed again brings no box.
  await hit(page, 0, A);
  await page.waitForTimeout(900);
  await expect(page.getByTestId('pad-prompt')).toHaveCount(0);

  // Another controller: Back ticks "Don't ask again", A plays on alone.
  await plug(page, 2);
  await expect(page.getByTestId('pad-prompt')).toBeVisible({ timeout: 5_000 });
  await expect(page.getByTestId('pad-prompt-name')).toContainText('Test Pad Two');
  await hit(page, 1, BACK);
  await expect(page.getByTestId('pad-prompt-never')).toBeChecked();
  await hit(page, 1, A);
  await expect(page.getByTestId('pad-prompt')).toHaveCount(0);
  await expect.poll(async () => (await state(page))!.paused).toBe(false);
  expect(await page.evaluate(() => localStorage.getItem('sfm.padPrompt'))).toBe('off');
  await plug(page, 3);
  await page.waitForTimeout(1200);
  await expect(page.getByTestId('pad-prompt')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('split-screen from the box: the controller is player 2, another joins with A, Start starts, everyone has a game; Start pauses everyone', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = errorsOf(page);
  await fakePads(page);
  await build(page, 'Split from the box');
  await playing(page);
  await plug(page, 1);
  await expect(page.getByTestId('pad-prompt')).toBeVisible({ timeout: 5_000 });
  await hit(page, 0, X);

  // The setup: player 1 on the keyboard and mouse, player 2 the controller that answered.
  await expect(page.getByTestId('split-setup')).toBeVisible();
  await expect(page.getByTestId('split-seat-1')).toContainText('Keyboard');
  await expect(page.getByTestId('split-seat-2')).toContainText('Test Pad One');
  await expect(page.getByTestId('split-seat-3')).toHaveClass(/empty/);
  await expect(page.getByTestId('split-mode-coop')).toHaveAttribute('aria-checked', 'true');
  // The playtest's game is gone (no game runs under the setup).
  await expect(page.getByTestId('play-canvas')).toHaveCount(0);

  // A second controller: no box for it (split-screen seats controllers itself); A joins as player 3.
  await plug(page, 2);
  await page.waitForTimeout(600);
  await expect(page.getByTestId('pad-prompt')).toHaveCount(0);
  await hit(page, 1, A);
  await expect(page.getByTestId('split-seat-3')).toContainText('Test Pad Two');

  // Start (on any controller of a player).
  await hit(page, 1, START);
  await expect(page.getByTestId('split-view')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId('split-view')).toHaveAttribute('data-players', '3');
  await expect(page.getByTestId('play-canvas')).toHaveCount(3, { timeout: 20_000 });
  await expect.poll(async () => (await split(page)).map((s) => s.player).join(','), { timeout: 20_000 }).toBe('1,2,3');
  await expect.poll(async () => Math.min(...(await split(page)).map((s) => s.frames)), { timeout: 20_000 }).toBeGreaterThan(10);
  // Three players in one game, each in their own body.
  const players = await split(page);
  expect(new Set(players.map((p) => `${p.x.toFixed(2)},${p.y.toFixed(2)}`)).size, JSON.stringify(players.map((p) => [p.player, p.x, p.y, p.stats.time]))).toBe(3);
  // Each part of the screen is its own: player 1 on top, 2 and 3 below.
  const box = async (n: number) => (await page.getByTestId(`split-pane-${n}`).boundingBox())!;
  const [b1, b2, b3] = [await box(1), await box(2), await box(3)];
  expect(b2.y).toBeGreaterThan(b1.y + b1.height / 2);
  expect(b3.x).toBeGreaterThan(b2.x + b2.width / 2);

  // Each controller works its own player only: player 2's left stick walks player 2 (the way is clear), player 3's
  // right stick turns player 3.
  const stick = async (pad: number, axes: number[]) => {
    await page.evaluate(([p, a]) => ((window as unknown as PadWin).__pads[p].axes = a), [pad, axes] as const);
    await page.waitForTimeout(700);
    await page.evaluate((p) => ((window as unknown as PadWin).__pads[p].axes = [0, 0, 0, 0]), pad);
    await page.waitForTimeout(200);
  };
  const before = await split(page);
  await stick(0, [0, -1, 0, 0]);
  await stick(1, [0, 0, 1, 0]);
  const after = await split(page);
  const moved = (i: number) => Math.hypot(after[i].x - before[i].x, after[i].y - before[i].y);
  const turned = (i: number) => Math.abs(after[i].yaw - before[i].yaw);
  expect(moved(1), 'player 2 walked').toBeGreaterThan(0.5);
  expect(turned(2), 'player 3 turned').toBeGreaterThan(0.2);
  expect(moved(0), 'player 1 stayed').toBeLessThan(0.05);
  expect(turned(0), 'player 1 did not turn').toBeLessThan(0.01);
  expect(moved(2), 'player 3 stayed').toBeLessThan(0.05);
  expect(turned(1), 'player 2 did not turn').toBeLessThan(0.01);

  // Start on player 2's controller: everyone waits, in one menu.
  await hit(page, 0, START);
  await expect(page.getByTestId('split-pause')).toBeVisible();
  await expect.poll(async () => (await split(page)).every((s) => s.paused)).toBe(true);
  await expect(page.getByTestId('split-players')).toContainText('P3');
  await page.getByTestId('split-resume').click();
  await expect(page.getByTestId('split-pause')).toHaveCount(0);
  await expect.poll(async () => (await split(page)).every((s) => !s.paused)).toBe(true);

  // Leave: back to the editor, no game left running.
  await hit(page, 1, START);
  await expect(page.getByTestId('split-pause')).toBeVisible();
  await page.getByTestId('split-leave').click();
  await expect(page.getByTestId('split-view')).toHaveCount(0);
  await expect(page.getByTestId('editor')).toBeVisible();
  expect(await split(page)).toEqual([]);
  expect(errors).toEqual([]);
});

test('split-screen setup from the API: B leaves, the D-pad picks a colour; a controller joins a game already running with Start', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = errorsOf(page);
  await fakePads(page, false);
  await build(page, 'Split from the API');
  await plug(page, 2);
  expect(await page.evaluate(() => window.sfm.play.splitScreen())).toBe(true);
  await expect(page.getByTestId('split-setup')).toBeVisible();
  await expect(page.getByTestId('split-start')).toBeDisabled();
  // A button already down as the setup shows is not a press (the X that chose split-screen, say): a few frames first.
  await frames(page, 8);

  // A joins, B leaves again, A comes back.
  await hit(page, 0, A);
  await expect(page.getByTestId('split-seat-2')).toContainText('Test Pad One');
  await hit(page, 0, B);
  await expect(page.getByTestId('split-seat-2')).toHaveClass(/empty/);
  await hit(page, 0, A);
  await expect(page.getByTestId('split-seat-2')).toContainText('Test Pad One');
  // The D-pad: another colour, never one someone has.
  const color = () => page.getByTestId('split-seat-2').locator('[role="radio"][aria-checked="true"]').getAttribute('aria-label');
  const first = await color();
  await hit(page, 0, RIGHT);
  await expect.poll(color).not.toBe(first);
  const p1 = await page.getByTestId('split-seat-1').locator('[role="radio"][aria-checked="true"]').getAttribute('aria-label');
  expect(await color()).not.toBe(p1);

  // Two players, side by side.
  await expect(page.getByTestId('split-start')).toBeEnabled();
  await page.getByTestId('split-start').click();
  await expect(page.getByTestId('split-view')).toHaveAttribute('data-players', '2', { timeout: 20_000 });
  await expect.poll(async () => (await split(page)).length, { timeout: 20_000 }).toBe(2);
  const [l, r] = [(await page.getByTestId('split-pane-1').boundingBox())!, (await page.getByTestId('split-pane-2').boundingBox())!];
  expect(r.x).toBeGreaterThan(l.x + l.width / 2);
  expect(Math.abs(l.height - r.height)).toBeLessThan(2);

  // The other controller, not playing yet: Start joins the game being played.
  await hit(page, 1, START);
  await expect(page.getByTestId('split-view')).toHaveAttribute('data-players', '3', { timeout: 20_000 });
  await expect.poll(async () => (await split(page)).length, { timeout: 20_000 }).toBe(3);
  await expect.poll(async () => Math.min(...(await split(page)).map((s) => s.frames)), { timeout: 20_000 }).toBeGreaterThan(5);

  // From the pause menu: a player leaves, then back to the setup with the others still there.
  await hit(page, 0, START);
  await expect(page.getByTestId('split-pause')).toBeVisible();
  await page.getByTestId('split-kick-3').click();
  await expect(page.getByTestId('split-players')).not.toContainText('P3');
  await page.getByTestId('split-to-setup').click();
  await expect(page.getByTestId('split-setup')).toBeVisible();
  await expect(page.getByTestId('split-seat-2')).toContainText('Test Pad One');
  await expect(page.getByTestId('split-seat-3')).toHaveClass(/empty/);
  await page.getByTestId('split-back').click();
  await expect(page.getByTestId('editor')).toBeVisible();
  expect(errors).toEqual([]);
});

test('online, the box asks but the game goes on, and split-screen is not offered', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = errorsOf(page);
  await fakePads(page);
  await build(page, 'Pad box online');
  await page.evaluate(() => {
    const sfm = window.sfm;
    sfm.setMapTypes(sfm.getLevel()!.id, { campaign: true, coop: true });
    sfm.setGameSettings({ multiplayer: { enabled: true, internet: false } } as never);
  });
  expect(await page.evaluate(() => window.sfm.play.startGame('maps'))).toBe(true);
  // On the title screen the box offers split-screen too.
  await page.getByTestId('title-coop').click();
  await expect(page.getByTestId('mp-screen')).toBeVisible();
  await page.getByTestId('mp-host-menu').click();
  await page.getByTestId('mp-mode-coop').click();
  await page.getByTestId('mp-start-online').click();
  await expect.poll(async () => (await page.evaluate(() => window.sfm.play.match()))?.online, { timeout: 20_000 }).toBe('host');
  await expect.poll(async () => (await state(page))?.frames ?? 0).toBeGreaterThan(5);

  await plug(page, 1);
  await expect(page.getByTestId('pad-prompt')).toBeVisible({ timeout: 5_000 });
  await expect(page.getByTestId('pad-prompt-note')).toContainText('online');
  await expect(page.getByTestId('pad-prompt-split')).toBeDisabled();
  const time = (await state(page))!.stats.time;
  await page.waitForTimeout(500);
  expect((await state(page))!.paused).toBe(false);
  expect((await state(page))!.stats.time).toBeGreaterThan(time + 0.2);
  // X does nothing here; A plays on.
  await hit(page, 0, X);
  await expect(page.getByTestId('pad-prompt')).toBeVisible();
  await hit(page, 0, A);
  await expect(page.getByTestId('pad-prompt')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('the title screen has a Split-screen button, and the box there offers it', async ({ page }) => {
  const errors = errorsOf(page);
  await fakePads(page);
  await build(page, 'Pad box title');
  expect(await page.evaluate(() => window.sfm.play.fromTitle())).toBe(true);
  await expect(page.getByTestId('title-screen')).toBeVisible();
  await plug(page, 1);
  await expect(page.getByTestId('pad-prompt')).toBeVisible({ timeout: 5_000 });
  await hit(page, 0, X);
  await expect(page.getByTestId('split-setup')).toBeVisible();
  await expect(page.getByTestId('split-seat-2')).toContainText('Test Pad One');
  await page.getByTestId('split-back').click();
  await expect(page.getByTestId('title-screen')).toBeVisible();
  await page.getByTestId('title-split').click();
  await expect(page.getByTestId('split-setup')).toBeVisible();
  // Asked once: no box this time; the controller joins with A.
  await expect(page.getByTestId('split-seat-2')).toHaveClass(/empty/);
  await hit(page, 0, A);
  await expect(page.getByTestId('split-seat-2')).toContainText('Test Pad One');
  expect(errors).toEqual([]);
});
