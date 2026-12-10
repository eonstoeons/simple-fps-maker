/**
 * The 3D view coming up. The owner, 2026-12-10 (replacing the earlier close-up of the floor being edited): the map
 * centred on its footprint with the ground floor as its foundation, the camera at a useful elevated angle that shows the
 * floor and its boundaries, adapted to the map's size, never looking at empty space. A 48 x 48 map with two rooms off
 * in its north-east: switched to Map + 3D, and again (from the map) to 3D, the camera looks at the rooms at ground
 * level from the south and above, and every corner of what is built (ground to ceiling) is on screen. Between Map + 3D
 * and 3D (the 3D view stays up) the camera is kept; Reset view frames it with a little more room. Real clicks on the
 * view buttons; the camera is read with sfm.view.camera(), corners with sfm.view.screenPoint(). sfm only lays out the rooms.
 */
import { expect, test, type Page } from '@playwright/test';
import { collectErrors } from './helpers';

type Cam = { x: number; y: number; z: number; yaw: number; pitch: number };
const camera = (page: Page) => page.evaluate(() => window.sfm.view.camera()) as Promise<Cam>;

/** Where the camera looks: the cell its line of sight meets the floor at, that cell's kind and height, and how far off it is. */
const looksAt = (page: Page) =>
  page.evaluate(() => {
    const c = window.sfm.view.camera()!;
    const f = window.sfm.getLevel()!.floors[0];
    const down = (-c.pitch * Math.PI) / 180;
    // Looking north (yaw 270; z in height steps, 8 a cell): the sight line meets the floor (height 0) this far north.
    const y = c.y - c.z / 8 / Math.tan(down);
    const cell = f.cells[Math.floor(y) * f.width + Math.floor(c.x)];
    return { x: c.x, y, kind: cell?.kind ?? 'off the map', height: cell?.floorHeight ?? -1, off: Math.hypot(c.z / 8, c.y - y) };
  });

/** The camera frames the rooms: looking north and down at their middle at ground level, every built corner on screen. */
async function framed(page: Page, what: string) {
  const c = await camera(page);
  const sees = await looksAt(page);
  expect(Math.round(c.yaw), `${what}: looking north`).toBe(270);
  expect(c.pitch, `${what}: well down, never straight down`).toBeLessThan(-35);
  expect(c.pitch, `${what}: well down, never straight down`).toBeGreaterThan(-76);
  // It looks at the rooms (x 30..45, y 4..22), not the map's empty middle (24, 24).
  expect(sees.x, `${what} ${JSON.stringify(sees)}`).toBeGreaterThan(31);
  expect(sees.x).toBeLessThan(45);
  expect(sees.y).toBeGreaterThan(4);
  expect(sees.y).toBeLessThan(22);
  // Every corner of what is built, on the ground and at the ceiling (8 steps), is on screen.
  const off = await page.evaluate(() => {
    const miss: string[] = [];
    for (const x of [30, 46]) for (const y of [4, 23]) for (const z of [0, 8]) if (!window.sfm.view.screenPoint(x, y, z)) miss.push(`${x},${y},${z}`);
    return miss;
  });
  expect(off, `${what}: corners off screen`).toEqual([]);
  // Only as far as it takes: a 16 x 19 area is seen from well under 40 cells away.
  expect(sees.off, `${what}: not far away`).toBeLessThan(40);
  return c;
}

test('switched to Map + 3D and to 3D, the camera frames what is built on the ground floor, all of it on screen; kept between the two; Reset view a little further', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await page.getByTestId('new-project').click();
  await page.getByTestId('project-name-input').fill('Start camera');
  await page.getByTestId('template-empty').click();
  await page.getByTestId('create-project').click();
  await expect(page.getByTestId('editor')).toBeVisible();
  if ((await page.getByTestId('view-mode-map').getAttribute('aria-pressed')) !== 'true') await page.getByTestId('view-mode-map').click();
  const size = await page.evaluate(() => {
    const sfm = window.sfm;
    // Two rooms off in the north-east of the map (its middle, 24, 24, is empty space). The middle of their floor (38,
    // 13.5) is the wall between them: the camera frames the floor cell nearest it.
    sfm.createRoom(30, 4, 16, 10);
    sfm.createRoom(34, 13, 8, 10);
    sfm.placePlayerStart(36, 8, 0);
    const l = sfm.getLevel()!;
    return [l.width, l.height, l.floors[0].cells[24 * l.width + 24].kind];
  });
  expect(size).toEqual([48, 48, 'empty']);

  // ---- Map + 3D: the 3D view comes up framing the rooms.
  await page.getByTestId('view-mode-split').click();
  await expect.poll(() => page.evaluate(() => window.sfm.view.sample()?.builds ?? 0)).toBeGreaterThan(0);
  const split = await framed(page, 'Map + 3D');
  await page.screenshot({ path: test.info().outputPath('split-start.png') });

  // ---- Reset view: the same framing with a little more room (at least as high), everything still on screen.
  await page.getByTestId('view3d-reset').click();
  const far = await camera(page);
  expect(far.z).toBeGreaterThanOrEqual(split.z);
  await framed(page, 'Reset view');
  // ---- 3D from Map + 3D: the 3D view was up already, the camera is kept.
  await page.getByTestId('view-mode-3d').click();
  await expect(page.getByTestId('view-mode-3d')).toHaveAttribute('aria-pressed', 'true');
  expect(await camera(page)).toEqual(far);

  // ---- Back to the map, then 3D: it comes up framing the rooms again, for the wider 3D canvas.
  await page.getByTestId('view-mode-map').click();
  await expect(page.getByTestId('view3d')).toHaveCount(0);
  await page.getByTestId('view-mode-3d').click();
  await expect.poll(() => page.evaluate(() => window.sfm.view.sample()?.builds ?? 0)).toBeGreaterThan(0);
  const full = await framed(page, '3D');
  // The same look point and angle; nearer, since the 3D canvas is wider than half the screen.
  expect(full.x).toBeCloseTo(split.x, 1);
  expect(full.z).toBeLessThanOrEqual(split.z + 0.5);
  await page.waitForTimeout(300);
  await page.screenshot({ path: test.info().outputPath('3d-start.png') });
  expect(errors).toEqual([]);
});
