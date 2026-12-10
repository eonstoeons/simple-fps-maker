/**
 * The 3D view beside the map: the Map, Map + 3D and 3D buttons and the 3 key, a live picture that
 * follows edits, Jump to map spot, flying, the choice kept between visits (not in the project),
 * the view freed when turned off, and Playtest pausing it.
 */
import { expect, test, type Page } from '@playwright/test';
import { cellPoint, collectErrors } from './helpers';

/** Screenshots for reviewing the look; written next to the test results. */
const SHOTS = process.env.SFM_SHOTS ?? 'test-results/view3d-shots';

type Sample = { brightness: number; coverage: number; center: [number, number, number]; builds: number; frames: number; buildMs: number };

async function newCourtyardHouse(page: Page): Promise<void> {
  await page.goto('/');
  await page.getByTestId('new-project').click();
  await page.getByTestId('project-name-input').fill('Courtyard');
  await page.getByTestId('template-courtyard-house').click();
  await page.getByTestId('create-project').click();
  await expect(page.getByTestId('editor')).toBeVisible();
}

const mode = (page: Page) => page.evaluate(() => window.sfm.view.mode());
type Cam = { x: number; y: number; z: number; yaw: number; pitch: number };

/** Hold a key down for a while (the pointer stays where it is). */
async function hold(page: Page, key: string, ms: number): Promise<void> {
  await page.keyboard.down(key);
  await page.waitForTimeout(ms);
  await page.keyboard.up(key);
}

const sample = (page: Page) => page.evaluate(() => window.sfm.view.sample() as Sample | null);
const camera = async (page: Page) => (await page.evaluate(() => window.sfm.view.camera()))!;

/** Wait until the 3D view has built the map and drawn it. */
async function ready(page: Page): Promise<Sample> {
  await expect(page.getByTestId('view3d-canvas')).toBeVisible();
  await expect.poll(async () => (await sample(page))?.builds ?? 0).toBeGreaterThan(0);
  return (await sample(page))!;
}

/** The colour at the picture's centre moved by more than a little. */
function differs(a: Sample, b: Sample): boolean {
  return Math.abs(a.center[0] - b.center[0]) + Math.abs(a.center[1] - b.center[1]) + Math.abs(a.center[2] - b.center[2]) > 12;
}

test('the Map, Map + 3D and 3D buttons and the 3 key switch the view; 3 does nothing while typing', async ({ page }) => {
  const errors = collectErrors(page);
  await newCourtyardHouse(page);
  expect(await mode(page)).toBe('map');
  await expect(page.getByTestId('view3d')).toHaveCount(0);
  await expect(page.getByTestId('view-mode-map')).toHaveAttribute('aria-pressed', 'true');
  await page.screenshot({ path: `${SHOTS}/mode-map.png` });

  // ---- by button
  await page.getByTestId('view-mode-split').click();
  expect(await mode(page)).toBe('split');
  await expect(page.getByTestId('map-canvas')).toBeVisible();
  const first = await ready(page);
  // AUD-12 (owner, 2026-12-10): the first look frames everything built with sky round it, so less of the view is the
  // map than with the old close-up (about 0.7 here): still most of it.
  expect(first.coverage).toBeGreaterThan(0.5);
  expect(first.brightness).toBeGreaterThan(0.05);
  await expect(page.getByTestId('view-mode-split')).toHaveAttribute('aria-pressed', 'true');
  // Side by side on a wide screen.
  const mapBox = (await page.getByTestId('map-canvas').boundingBox())!;
  const viewBox = (await page.getByTestId('view3d-canvas').boundingBox())!;
  expect(viewBox.x).toBeGreaterThanOrEqual(mapBox.x + mapBox.width - 2);
  await page.screenshot({ path: `${SHOTS}/mode-split.png` });

  await page.getByTestId('view-mode-3d').click();
  expect(await mode(page)).toBe('3d');
  await expect(page.getByTestId('map-canvas')).toHaveCount(0);
  await ready(page);
  // In 3D any tool but Grab builds (the Room tool here); with Grab it only looks, and says how to build.
  await expect(page.getByTestId('view3d-help')).toContainText('Click or drag: use the tool (right-drag looks round)');
  await page.locator('.tool-btn[data-tool="hand"]').click();
  await expect(page.getByTestId('view3d-help')).toContainText('Pick a tool on the left (or press B) to build here');
  await page.screenshot({ path: `${SHOTS}/mode-3d.png` });

  await page.getByTestId('view-mode-map').click();
  expect(await mode(page)).toBe('map');
  await expect(page.getByTestId('view3d-canvas')).toHaveCount(0);

  // ---- by the 3 key: Map → Map + 3D → 3D → Map
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  for (const next of ['split', '3d', 'map']) {
    await page.keyboard.press('3');
    expect(await mode(page)).toBe(next);
  }

  // ---- typing a 3 in a text box only types it
  const search = page.getByPlaceholder('Search by name or kind');
  await search.fill('');
  await search.focus();
  await page.keyboard.press('3');
  await expect(search).toHaveValue('3');
  expect(await mode(page)).toBe('map');
  expect(errors).toEqual([]);
});

test('the 3D picture shows the map and follows its edits within a second; it is only built again when the map changed', async ({ page }) => {
  const errors = collectErrors(page);
  await newCourtyardHouse(page);
  await page.evaluate(() => window.sfm.view.setMode('3d'));
  const shown = await ready(page);
  expect(shown.coverage).toBeGreaterThan(0.9);

  // Look straight at the east room's far wall from inside it.
  await page.evaluate(() => window.sfm.view.setCamera({ x: 34, y: 19.5, z: 5, yaw: 0, pitch: 0 }));
  await expect.poll(async () => (await sample(page))!.frames).toBeGreaterThan(shown.frames);
  const before = (await sample(page))!;
  await page.screenshot({ path: `${SHOTS}/edit-before.png` });

  // Selecting is not a change: nothing is built again.
  await page.evaluate(() => window.sfm.select([{ x: 30, y: 20 }]));
  await page.waitForTimeout(500);
  expect((await sample(page))!.builds).toBe(before.builds);

  // ---- paint the room's walls white marble: the picture changes within a second
  const walls = await page.evaluate(() => {
    const out: { x: number; y: number }[] = [];
    for (let y = 8; y < 32; y++) for (let x = 25; x < 41; x++) if (window.sfm.getCell(x, y)?.kind === 'wall') out.push({ x, y });
    return out;
  });
  expect(walls.length).toBeGreaterThan(20);
  const painted = Date.now();
  expect(await page.evaluate((cells) => window.sfm.paint(cells, 'wall', 'wall_marble'), walls)).toBe(true);
  await expect.poll(async () => (await sample(page))!.builds, { timeout: 1000 }).toBeGreaterThan(before.builds);
  await expect.poll(async () => differs(before, (await sample(page))!), { timeout: 1000 }).toBe(true);
  expect(Date.now() - painted).toBeLessThan(1500);
  await page.screenshot({ path: `${SHOTS}/edit-painted.png` });

  // ---- raise a floor on the map (select the cells, Page Up): the picture changes within a second
  await page.evaluate(() => window.sfm.view.setMode('split'));
  await ready(page);
  // Low down (2 steps) looking east along the floor: raised 3 steps, the floor ahead fills the middle of the picture.
  await page.evaluate(() => window.sfm.view.setCamera({ x: 30, y: 19.5, z: 2, yaw: 0, pitch: 0 }));
  await page.waitForTimeout(300);
  const flat = (await sample(page))!;
  const cells: { x: number; y: number }[] = [];
  for (let y = 16; y < 24; y++) for (let x = 32; x < 38; x++) cells.push({ x, y });
  await page.evaluate((c) => window.sfm.select(c), cells);
  await page.getByTestId('map-canvas').hover();
  const raised = Date.now();
  for (let i = 0; i < 3; i++) await page.keyboard.press('PageUp');
  expect(await page.evaluate(() => window.sfm.getCell(34, 20)!.floorHeight)).toBe(3);
  await expect.poll(async () => differs(flat, (await sample(page))!), { timeout: 1000 }).toBe(true);
  expect(Date.now() - raised).toBeLessThan(1500);
  await page.screenshot({ path: `${SHOTS}/edit-raised.png` });
  expect(errors).toEqual([]);
});

test('Jump to map spot, flying with the keys over the 3D view, dragging to look, and the camera mark on the map', async ({ page }) => {
  const errors = collectErrors(page);
  await newCourtyardHouse(page);
  await page.evaluate(() => window.sfm.view.setMode('split'));
  await ready(page);

  // Nothing clicked yet: a plain note in Activity.
  await page.getByTestId('view3d-jump').click();

  // Click a step of the stairs in the west room (8 steps up) with the Select tool, then jump there: eye height above it.
  await page.evaluate(() => {
    window.sfm.setTool('select');
    window.sfm.setView({ zoom: 8, x: 8, y: 8 });
  });
  const p = await cellPoint(page, 12, 28);
  const box = (await page.getByTestId('map-canvas').boundingBox())!;
  expect(p.x).toBeLessThan(box.x + box.width);
  await page.mouse.click(p.x, p.y);
  await page.getByTestId('view3d-jump').click();
  const there = await camera(page);
  expect(there).toMatchObject({ x: 12.5, y: 28.5, z: 13 });
  await page.screenshot({ path: `${SHOTS}/jump.png` });

  // ---- W over the 3D view flies forward and does not pick the Window tool
  const view = page.getByTestId('view3d-canvas');
  await view.hover();
  await page.keyboard.down('w');
  await page.waitForTimeout(300);
  await page.keyboard.up('w');
  const flown = await camera(page);
  expect(Math.hypot(flown.x - there.x, flown.y - there.y)).toBeGreaterThan(0.3);
  await expect(page.locator('.tool-btn[data-tool="select"]')).toHaveAttribute('aria-pressed', 'true');

  // ---- each key moves the camera its way. Looking east from the middle of the west room, 20 steps up:
  // W east, S west, A north (left), D south (right), E and Space up, Q down; none of them picks a tool.
  const moves: [string, (a: Cam, b: Cam) => boolean][] = [
    ['w', (a, b) => b.x > a.x + 0.3 && Math.abs(b.y - a.y) < 0.01],
    ['s', (a, b) => b.x < a.x - 0.3 && Math.abs(b.y - a.y) < 0.01],
    ['a', (a, b) => b.y < a.y - 0.3 && Math.abs(b.x - a.x) < 0.01],
    ['d', (a, b) => b.y > a.y + 0.3 && Math.abs(b.x - a.x) < 0.01],
    ['e', (a, b) => b.z > a.z + 2 && b.x === a.x && b.y === a.y],
    ['Space', (a, b) => b.z > a.z + 2 && b.x === a.x && b.y === a.y],
    ['q', (a, b) => b.z < a.z - 2 && b.x === a.x && b.y === a.y],
  ];
  for (const [key, ok] of moves) {
    await page.evaluate(() => window.sfm.view.setCamera({ x: 14, y: 19.5, z: 20, yaw: 0, pitch: 0 }));
    const a = await camera(page);
    await hold(page, key, 250);
    const b = await camera(page);
    expect(ok(a, b), `${key}: ${JSON.stringify(a)} → ${JSON.stringify(b)}`).toBe(true);
  }
  await expect(page.locator('.tool-btn[data-tool="select"]')).toHaveAttribute('aria-pressed', 'true');
  // In Map + 3D a tool picked works in the 3D half at once (the owner, build 2892f05): Select is on there, and the help says so.
  await expect(page.getByTestId('view3d-help')).toContainText('WASD E/Q fly · arrows look');

  // ---- the wheel moves forward and back
  const beforeWheel = await camera(page);
  await page.mouse.wheel(0, -200);
  await expect.poll(async () => Math.hypot((await camera(page)).x - beforeWheel.x, (await camera(page)).y - beforeWheel.y)).toBeGreaterThan(0.5);

  // ---- right-drag to look (with a tool working in the 3D half, a left drag uses the tool)
  const vb = (await view.boundingBox())!;
  const yaw0 = (await camera(page)).yaw;
  await page.mouse.move(vb.x + vb.width / 2, vb.y + vb.height / 2);
  await page.mouse.down({ button: 'right' });
  await page.mouse.move(vb.x + vb.width / 2 + 120, vb.y + vb.height / 2 + 30, { steps: 8 });
  await page.mouse.up({ button: 'right' });
  expect((await camera(page)).yaw).not.toBe(yaw0);

  // ---- with the pointer over the map again, W is the Window tool
  await page.mouse.move(p.x, p.y, { steps: 4 });
  await page.keyboard.press('w');
  await expect(page.locator('.tool-btn[data-tool="window"]')).toHaveAttribute('aria-pressed', 'true');

  // ---- the map shows where the camera is: a mark drawn in its colour at the camera's cell
  await page.evaluate(() => {
    window.sfm.setTool('select');
    window.sfm.view.setCamera({ x: 20.5, y: 24.5, z: 5, yaw: 0, pitch: 0 });
  });
  await page.waitForTimeout(200);
  const mark = await cellPoint(page, 20, 24);
  const px = await page.evaluate(
    ([x, y]) => {
      const c = document.querySelector('[data-testid="map-canvas"]') as HTMLCanvasElement;
      const r = c.getBoundingClientRect();
      const k = c.width / r.width;
      const g = document.createElement('canvas');
      g.width = c.width;
      g.height = c.height;
      const ctx = g.getContext('2d')!;
      ctx.drawImage(c, 0, 0);
      return Array.from(ctx.getImageData(Math.round((x - r.left) * k), Math.round((y - r.top) * k), 1, 1).data);
    },
    [mark.x, mark.y] as const,
  );
  // The mark's cyan: little red, plenty of green and blue.
  expect(px[0]).toBeLessThan(120);
  expect(px[1]).toBeGreaterThan(150);
  expect(px[2]).toBeGreaterThan(150);
  expect(errors).toEqual([]);
});

test('the arrow keys turn the 3D camera in Map + 3D and in 3D; not while typing; over the map they still move the map', async ({ page }) => {
  const errors = collectErrors(page);
  await newCourtyardHouse(page);
  /** How far it turned, in degrees: the way it looks round (right +), or up and down (up +). */
  const turned = (a: Cam, b: Cam, way: 'yaw' | 'pitch') => (way === 'yaw' ? ((b.yaw - a.yaw + 540) % 360) - 180 : b.pitch - a.pitch);
  for (const m of ['split', '3d'] as const) {
    await page.getByTestId(`view-mode-${m}`).click();
    await ready(page);
    await page.getByTestId('view3d-canvas').hover();
    const turns: [string, 'yaw' | 'pitch', number][] = [
      ['ArrowRight', 'yaw', 1],
      ['ArrowLeft', 'yaw', -1],
      ['ArrowUp', 'pitch', 1],
      ['ArrowDown', 'pitch', -1],
    ];
    for (const [key, way, sign] of turns) {
      await page.evaluate(() => window.sfm.view.setCamera({ x: 14, y: 19.5, z: 6, yaw: 0, pitch: 0 }));
      const a = await camera(page);
      await hold(page, key, 400);
      const b = await camera(page);
      const d = turned(a, b, way) * sign;
      // About 90° a second: some 36° in 0.4 s (the picture comes in frames).
      expect(d, `${m} ${key}: ${JSON.stringify(a)} → ${JSON.stringify(b)}`).toBeGreaterThan(12);
      expect(d).toBeLessThan(70);
      expect(Math.abs(turned(a, b, way === 'yaw' ? 'pitch' : 'yaw'))).toBeLessThan(0.01);
      expect([b.x, b.y, b.z]).toEqual([a.x, a.y, a.z]);
    }
    // Shift: faster.
    await page.evaluate(() => window.sfm.view.setCamera({ x: 14, y: 19.5, z: 6, yaw: 0, pitch: 0 }));
    await hold(page, 'ArrowRight', 400);
    const slow = (await camera(page)).yaw;
    await page.evaluate(() => window.sfm.view.setCamera({ x: 14, y: 19.5, z: 6, yaw: 0, pitch: 0 }));
    await page.keyboard.down('Shift');
    await hold(page, 'ArrowRight', 400);
    await page.keyboard.up('Shift');
    expect((await camera(page)).yaw).toBeGreaterThan(slow * 1.3);
  }

  // ---- typing in a text box: the arrows only move the text cursor
  await page.evaluate(() => window.sfm.view.setCamera({ x: 14, y: 19.5, z: 6, yaw: 0, pitch: 0 }));
  const search = page.getByPlaceholder('Search by name or kind');
  await search.fill('abc');
  await page.getByTestId('view3d-canvas').hover();
  const still = await camera(page);
  for (const key of ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown']) await hold(page, key, 150);
  expect(await camera(page)).toEqual(still);
  await expect(search).toHaveValue('abc');
  await expect(search).toBeFocused();
  await search.fill('');

  // ---- over the map (Map + 3D), the arrows move the map as before, and the 3D camera stays
  await page.getByTestId('view-mode-split').click();
  await ready(page);
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.getByTestId('map-canvas').hover({ position: { x: 40, y: 200 } });
  const v0 = await page.evaluate(() => window.sfm.getView());
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowUp');
  const v1 = await page.evaluate(() => window.sfm.getView());
  expect([v1.x - v0.x, v1.y - v0.y]).toEqual([60, 60]);
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowDown');
  expect(await page.evaluate(() => window.sfm.getView())).toEqual(v0);
  expect(await camera(page)).toEqual(still);
  expect(errors).toEqual([]);
});

test('never lost: the camera stays over the map and above the lowest floor; the first look frames what is built; Reset view (button and R) puts it back high over the map', async ({
  page,
}) => {
  const errors = collectErrors(page);
  await newCourtyardHouse(page);
  await page.getByTestId('view-mode-3d').click();
  await ready(page);

  // ---- the first look (AUD-12, owner 2026-12-10, replacing the 2026-12-09 close-up): everything built framed from the
  // south and above, looking at its middle at ground level (view3d-start-camera.spec.ts checks the framing itself);
  // Reset view is the same with a little more room: over the map, high up, looking down
  const start = await camera(page);
  expect(start.pitch).toBeLessThan(-15);
  expect(start.pitch).toBeGreaterThan(-60);
  const first = await page.evaluate(() => window.sfm.view.reset());
  expect(start.z).toBeLessThanOrEqual(first.z);
  expect(first.pitch).toBeLessThan(-20);
  expect(first.z).toBeGreaterThan(60);
  expect(first.x).toBeGreaterThan(0);
  expect(first.x).toBeLessThan(48);
  expect(first.y).toBeLessThanOrEqual(52);
  expect(await camera(page)).toEqual(first);
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${SHOTS}/reset-view.png` });

  const view = page.getByTestId('view3d-canvas');
  await view.hover();
  // ---- Q (fast) for a long time: it stops a step over the floor, never under it
  await page.evaluate(() => window.sfm.view.setCamera({ x: 14, y: 19.5, z: 30, yaw: 0, pitch: 0 }));
  await page.keyboard.down('Shift');
  await hold(page, 'q', 1500);
  await page.keyboard.up('Shift');
  expect((await camera(page)).z).toBe(1);
  // Looking straight down and flying forward: the same.
  await page.evaluate(() => window.sfm.view.setCamera({ z: 10, pitch: -85 }));
  await hold(page, 'w', 800);
  expect((await camera(page)).z).toBe(1);
  // On the stairs (8 steps up), it stays over the step.
  expect(await page.evaluate(() => window.sfm.view.setCamera({ x: 12.5, y: 28.5, z: -50 }))).toMatchObject({ z: 9 });

  // ---- flying west for a long time: it stops 4 cells past the edge
  await page.evaluate(() => window.sfm.view.setCamera({ x: 10, y: 19.5, z: 20, yaw: 180, pitch: 0 }));
  await page.keyboard.down('Shift');
  await hold(page, 'w', 1500);
  await page.keyboard.up('Shift');
  expect((await camera(page)).x).toBe(-4);
  // A script cannot put it off the map either.
  expect(await page.evaluate(() => window.sfm.view.setCamera({ x: -500, y: 900, z: -900 }))).toMatchObject({ x: -4, y: 52, z: 1 });

  // ---- Reset view: the button, and R over the 3D view (where R is not the Room tool)
  await page.getByTestId('view3d-reset').click();
  expect(await camera(page)).toEqual(first);
  await page.evaluate(() => window.sfm.view.setCamera({ x: 3, y: 3, z: 3, yaw: 45, pitch: 10 }));
  await view.hover();
  await page.keyboard.press('r');
  expect(await camera(page)).toEqual(first);
  await expect(page.locator('.tool-btn[data-tool="room"]')).toHaveAttribute('aria-pressed', 'true'); // the tool it had
  await page.evaluate(() => window.sfm.setTool('select'));
  await view.hover();
  await page.keyboard.press('r');
  await expect(page.locator('.tool-btn[data-tool="select"]')).toHaveAttribute('aria-pressed', 'true');
  expect(errors).toEqual([]);
});

test('the choice is kept after a reload but not in the project; turning 3D off frees it; Playtest pauses it', async ({ page }) => {
  const errors = collectErrors(page);
  await newCourtyardHouse(page);
  await page.evaluate(() => localStorage.setItem('sfm.play.touch', 'off'));
  await page.getByTestId('view-mode-split').click();
  await ready(page);

  // ---- kept on this computer, not saved in the project
  expect(await page.evaluate(() => window.sfm.save())).toBe(true);
  const json = await page.evaluate(() => JSON.stringify(window.sfm.getProject()));
  expect(json).not.toMatch(/viewMode|"split"/);
  await page.reload();
  await expect(page.getByTestId('editor')).toBeVisible();
  expect(await mode(page)).toBe('split');
  await ready(page);

  // ---- Playtest: the 3D view lets go while the game runs, and comes back after
  await page.getByTestId('play-button').click();
  await expect(page.getByTestId('play-view')).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0)).toBeGreaterThan(1);
  await expect(page.getByTestId('view3d-canvas')).toHaveCount(0);
  expect(await sample(page)).toBeNull();
  await page.evaluate(() => window.sfm.play.stop());
  await expect(page.getByTestId('play-view')).toHaveCount(0);
  const back = await ready(page);
  expect(back.coverage).toBeGreaterThan(0.5); // (AUD-12 framing, as above)

  // ---- turning it off: no canvas left and its WebGL context is lost (freed)
  await page.evaluate(() => {
    (window as unknown as { __v3d: HTMLCanvasElement }).__v3d = document.querySelector('[data-testid="view3d-canvas"]') as HTMLCanvasElement;
  });
  await page.getByTestId('view-mode-map').click();
  await expect(page.getByTestId('view3d')).toHaveCount(0);
  expect(await page.locator('.views canvas').count()).toBe(1); // only the map
  expect(await sample(page)).toBeNull();
  const lost = await page.evaluate(() => {
    const c = (window as unknown as { __v3d: HTMLCanvasElement }).__v3d;
    return { inPage: c.isConnected, lost: (c.getContext('webgl2') as WebGL2RenderingContext).isContextLost() };
  });
  expect(lost).toEqual({ inPage: false, lost: true });
  expect(errors.filter((e) => !/WebGL: CONTEXT_LOST_WEBGL/.test(e))).toEqual([]);
});

test('on a phone-sized screen, Map + 3D stacks the 3D view under the map, and one finger drags to look', async ({ page }) => {
  const errors = collectErrors(page);
  await page.setViewportSize({ width: 412, height: 860 });
  await newCourtyardHouse(page);
  await page.evaluate(() => window.sfm.view.setMode('split'));
  await ready(page);
  const mapBox = (await page.getByTestId('map-canvas').boundingBox())!;
  const viewBox = (await page.getByTestId('view3d-canvas').boundingBox())!;
  expect(viewBox.y).toBeGreaterThanOrEqual(mapBox.y + mapBox.height - 2);
  await page.screenshot({ path: `${SHOTS}/phone-split.png` });

  await page.getByTestId('view-mode-3d').click();
  await ready(page);
  // In 3D a finger builds with the tool chosen; with Grab it looks round.
  await page.evaluate(() => window.sfm.setTool('hand'));
  const yaw0 = (await camera(page)).yaw;
  // A one-finger drag, as pointer events from a touch screen.
  await page.getByTestId('view3d-canvas').evaluate((c) => {
    const r = c.getBoundingClientRect();
    const at = (type: string, dx: number) =>
      c.dispatchEvent(
        new PointerEvent(type, {
          bubbles: true,
          pointerId: 7,
          pointerType: 'touch',
          isPrimary: true,
          clientX: r.left + r.width / 2 + dx,
          clientY: r.top + r.height / 2,
          buttons: type === 'pointerup' ? 0 : 1,
        }),
      );
    at('pointerdown', 0);
    for (let i = 1; i <= 6; i++) at('pointermove', i * 15);
    at('pointerup', 90);
  });
  expect((await camera(page)).yaw).not.toBe(yaw0);
  await page.screenshot({ path: `${SHOTS}/phone-3d.png` });
  expect(errors).toEqual([]);
});
