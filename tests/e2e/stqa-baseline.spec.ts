/**
 * STQA baseline (browser): today's stairs tool, 2D map vs 3D Build mode, on the same two-floor layout.
 * The same drag on the map and in 3D must make the same cells on both floors; the stairs are then
 * selected with one click on the map, deleted, undone and redone, and climbed in Playtest.
 * (view3d-stairs.spec.ts and stairs-acceptance.spec.ts already cover the 3D build/delete/save and the
 * exported game; this file adds the 2D/3D comparison and the map-view select/delete/undo path.)
 */
import { expect, test, type Page } from '@playwright/test';
import { clickCell, collectErrors, dragCells } from './helpers';

type Cam = { x: number; y: number; z: number; yaw: number; pitch: number };
const LOOK: Cam = { x: 13.5, y: 11, z: 6.5, yaw: 180, pitch: -28 };

/** The same room on the ground and on Floor 2 (inside x 5..16, y 5..16), as view3d-stairs.spec.ts lays it out. */
async function setup(page: Page, upper = true) {
  if (await page.getByTestId('editor').isVisible().catch(() => false)) {
    await page.evaluate(async () => {
      await window.sfm.newProject('STQA', 'empty');
    });
  } else {
    await page.goto('/');
    await expect(page.getByTestId('home')).toBeVisible();
    await page.evaluate(async () => {
      await window.sfm.newProject('STQA', 'empty');
    });
  }
  await expect(page.getByTestId('editor')).toBeVisible();
  await page.evaluate(() => {
    const sfm = window.sfm;
    sfm.createRoom(4, 4, 14, 14);
    sfm.placePlayerStart(14, 15);
    sfm.setView({ zoom: 30, x: 20, y: 20 });
  });
  if (upper)
    await page.evaluate(() => {
      const sfm = window.sfm;
      sfm.addFloor('top');
      sfm.createRoom(4, 4, 14, 14);
      sfm.switchFloor(0);
      sfm.setView({ zoom: 30, x: 20, y: 20 });
    });
}

const cells = (page: Page) => page.evaluate(() => JSON.stringify(window.sfm.getLevel()!.floors.map((f) => f.cells)));

async function stairsTool(page: Page, width: number) {
  await page.locator('.tool-btn[data-tool="stairs"]').click();
  await page.getByTestId('opt-stairs-mode').getByRole('radio', { name: 'Drag a staircase' }).click();
  // Direction and width are behind "Optional…".
  const more = page.getByTestId('opt-stairs-more');
  if ((await more.getAttribute('aria-expanded')) !== 'true') await more.click();
  await page.getByTestId('opt-stairs-dir').getByRole('radio', { name: 'Auto' }).click();
  await page.getByTestId('opt-stairs-width').getByRole('radio', { name: String(width), exact: true }).click();
}

async function screen(page: Page, x: number, y: number, z = 0) {
  const p = await page.evaluate(([x, y, z]) => window.sfm.view.screenPoint(x, y, z), [x, y, z] as const);
  expect(p, `${x}, ${y} is in sight`).not.toBeNull();
  return p!;
}

async function drag3d(page: Page, from: [number, number], to: [number, number]) {
  await page.evaluate((c) => window.sfm.view.setCamera(c), LOOK);
  const a = await screen(page, from[0] + 0.5, from[1] + 0.5);
  const b = await screen(page, to[0] + 0.5, to[1] + 0.5);
  await page.mouse.move(a.x - 2, a.y);
  await page.mouse.move(a.x, a.y);
  await expect.poll(() => page.evaluate(() => (document.querySelector('[data-testid="view3d-wrap"]') as HTMLElement).dataset.cell)).toBe(`0:${from[0]},${from[1]}`);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 14 });
  await page.mouse.up();
}

async function open3d(page: Page) {
  await page.getByTestId('view-mode-3d').click();
  await expect.poll(() => page.evaluate(() => window.sfm.view.sample()?.builds ?? 0)).toBeGreaterThan(0);
  const build = page.getByTestId('view3d-build');
  if ((await build.getAttribute('aria-pressed')) !== 'true') await build.click();
}

/** Walk in Playtest from a spot on a floor, facing `angle` degrees, holding forward. */
async function walk(page: Page, at: [number, number], floor: number, angle: number, secs = 5) {
  return page.evaluate(
    ([at, floor, angle, secs]) => {
      const p = window.sfm.play;
      p.holdTime(true);
      p.teleport(at[0], at[1], floor);
      p.face(angle);
      const s = p.simulate({ forward: 1 }, secs);
      return { x: s.x, y: s.y, z: s.z, floor: s.floor };
    },
    [at, floor, angle, secs] as const,
  );
}

for (const width of [1, 2, 3]) {
  test(`STQA-B1 width ${width}: the same stairs up to Floor 2 from a drag on the map and in 3D`, async ({ page }) => {
    test.setTimeout(120_000);
    const errors = collectErrors(page);
    await setup(page);
    await page.getByTestId('view-mode-map').click();
    await stairsTool(page, width);
    await dragCells(page, [6, 16], [6, 7]);
    const onMap = await cells(page);
    expect(onMap).not.toBe(JSON.stringify([]));

    await setup(page);
    await stairsTool(page, width);
    await open3d(page);
    await drag3d(page, [6, 16], [6, 7]);
    await expect.poll(() => cells(page)).toBe(onMap);
    expect(errors).toEqual([]);
  });
}

test('STQA-B2 on the map: one click selects the staircase, Delete removes it and its opening, Ctrl+Z and Ctrl+Y exact; climbed in Playtest', async ({ page }) => {
  test.setTimeout(150_000);
  const errors = collectErrors(page);
  await setup(page);
  const bare = await cells(page);
  await page.getByTestId('view-mode-map').click();
  await stairsTool(page, 2);
  await dragCells(page, [6, 16], [6, 7]);
  const withStairs = await cells(page);
  expect(withStairs).not.toBe(bare);
  const run = await page.evaluate(() => {
    const g = window.sfm.getLevel()!.floors[0];
    return g.cells.flatMap((c, i) => (c.stairs ? [i] : [])).length;
  });

  await page.locator('.tool-btn[data-tool="select"]').click();
  await clickCell(page, 6, 12);
  await expect(page.locator('.opt-note', { hasText: / selected$/ }), 'the whole staircase is selected').toHaveText(`${run} selected`);
  await page.keyboard.press('Delete');
  const after = await page.evaluate(() => {
    const [g, up] = window.sfm.getLevel()!.floors;
    return { raised: g.cells.filter((c) => c.kind === 'floor' && c.floorHeight !== 0).length, open: up.cells.filter((c) => c.floor === 'open').length };
  });
  expect(after).toEqual({ raised: 0, open: 0 });
  const deleted = await cells(page);
  await page.keyboard.press('Control+z');
  await expect.poll(() => cells(page)).toBe(withStairs);
  await page.keyboard.press('Control+y');
  await expect.poll(() => cells(page)).toBe(deleted);
  await page.keyboard.press('Control+z');
  await expect.poll(() => cells(page)).toBe(withStairs);

  // Playtest: up both lanes onto Floor 2, and back down.
  await page.getByTestId('play-button').click();
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0), { timeout: 30_000 }).toBeGreaterThan(5);
  for (const x of [6.5, 7.5]) {
    const up = await walk(page, [x, 16.5], 0, 270, 5);
    expect(up.floor, `lane ${x} up: ${JSON.stringify(up)}`).toBe(1);
    const down = await walk(page, [x, 5.5], 1, 90, 5);
    expect(down.floor, `lane ${x} down: ${JSON.stringify(down)}`).toBe(0);
  }
  await page.evaluate(() => window.sfm.play.stop());
  expect(errors).toEqual([]);
});

test('STQA-B3 (STAIR-6): a 3D drag that ends on a raised floor ends where the pointer is, as the same drag on the map; walked up in Playtest', async ({ page }) => {
  test.setTimeout(150_000);
  const errors = collectErrors(page);
  const raise = () =>
    page.evaluate(() => {
      const cells = [];
      for (let x = 5; x <= 16; x++) for (let y = 5; y <= 8; y++) cells.push({ x, y });
      window.sfm.select(cells);
      window.sfm.setHeights({ floorHeight: 6, ceilingHeight: 14 });
      window.sfm.select([]);
    });
  await setup(page, false);
  await raise();
  await page.getByTestId('view-mode-map').click();
  await stairsTool(page, 1);
  await dragCells(page, [7, 16], [7, 7]);
  const onMap = await cells(page);
  const col = await page.evaluate(() => {
    const g = window.sfm.getLevel()!.floors[0];
    const out: number[] = [];
    for (let y = 16; y >= 5; y--) out.push(g.cells[y * g.width + 7].floorHeight);
    return out;
  });
  console.log('STQA-B3 map column x=7, y 16..5:', JSON.stringify(col));
  expect(col.at(-1), 'the platform is still 6 high').toBe(6);
  expect(col.some((h) => h > 0 && h < 6), 'stairs were built up to the platform on the map').toBe(true);

  await setup(page, false);
  await raise();
  await stairsTool(page, 1);
  await open3d(page);
  await page.evaluate((c) => window.sfm.view.setCamera(c), LOOK);
  const a = await screen(page, 7.5, 16.5, 0);
  const b = await screen(page, 7.5, 7.5, 6);
  // Pointing at the platform: the cell is the platform's (7, 7), not one past it on the starting floor's plane.
  await page.mouse.move(b.x - 2, b.y);
  await page.mouse.move(b.x, b.y);
  await expect.poll(() => page.evaluate(() => (document.querySelector('[data-testid="view3d-wrap"]') as HTMLElement).dataset.cell)).toBe('0:7,7');
  await page.mouse.move(a.x - 2, a.y);
  await page.mouse.move(a.x, a.y);
  await expect.poll(() => page.evaluate(() => (document.querySelector('[data-testid="view3d-wrap"]') as HTMLElement).dataset.cell)).toBe('0:7,16');
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 14 });
  const said = await page.evaluate(() => (document.querySelector('[data-testid="view3d-wrap"]') as HTMLElement).dataset.preview ?? '');
  console.log('STQA-B3 3D preview:', said);
  await page.mouse.up();
  await expect.poll(() => cells(page)).toBe(onMap);

  await page.getByTestId('play-button').click();
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0), { timeout: 30_000 }).toBeGreaterThan(5);
  const up = await walk(page, [7.5, 16.5], 0, 270, 4);
  expect(up.z, `walked up onto the platform: ${JSON.stringify(up)}`).toBe(6);
  await page.evaluate(() => window.sfm.play.stop());
  expect(errors).toEqual([]);
});
