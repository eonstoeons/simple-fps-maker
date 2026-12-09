/**
 * The 3D view coming up (the owner: "when the player switches to 3D preview or 3D map it puts the camera in the center
 * of the ground portion of the map, not way far away or up in the sky"). A 48 x 48 map with two rooms off in its
 * north-east: switched to Map + 3D, and again (from the map) to 3D, the camera is over what is built on the floor
 * being edited, a few walls up and a few cells off, looking at its floor a little down, far closer than Reset view.
 * Between Map + 3D and 3D (the 3D view stays up) the camera is kept; Reset view still gives the overview. Real clicks
 * on the view buttons; the camera is read with sfm.view.camera(). sfm only lays out the rooms.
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

/** The camera is the close framing over the rooms: over their floor, looking at a floor cell a little down, a few walls up. */
async function framed(page: Page, what: string) {
  const c = await camera(page);
  const sees = await looksAt(page);
  expect(Math.round(c.yaw), `${what}: looking north`).toBe(270);
  expect(c.pitch, `${what}: a little down, not from the sky`).toBeLessThan(-15);
  expect(c.pitch, `${what}: a little down, not from the sky`).toBeGreaterThan(-45);
  expect(c.z, `${what}: two to four walls up`).toBeGreaterThanOrEqual(16);
  expect(c.z, `${what}: two to four walls up`).toBeLessThanOrEqual(32);
  expect(sees.kind, `${what}: it looks at the rooms' floor ${JSON.stringify(sees)}`).toBe('floor');
  // The rooms' floor is x 31..44, y 5..21: the camera looks into it, from a few cells off.
  expect(sees.x).toBeGreaterThan(31);
  expect(sees.x).toBeLessThan(45);
  expect(sees.y).toBeGreaterThan(5);
  expect(sees.y).toBeLessThan(22);
  expect(sees.off, `${what}: close (cells from the camera to what it looks at)`).toBeLessThan(10);
  return c;
}

test('switched to Map + 3D and to 3D, the camera starts over the middle of what is built, close; kept between the two; Reset view is still the overview', async ({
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

  // ---- Map + 3D: the 3D view comes up over the rooms, close.
  await page.getByTestId('view-mode-split').click();
  await expect.poll(() => page.evaluate(() => window.sfm.view.sample()?.builds ?? 0)).toBeGreaterThan(0);
  const split = await framed(page, 'Map + 3D');
  await page.screenshot({ path: test.info().outputPath('split-start.png') });

  // ---- Reset view: the overview (high over the whole of it), as before; far higher than the start.
  await page.getByTestId('view3d-reset').click();
  const far = await camera(page);
  expect(far.z).toBeGreaterThan(split.z + 8);
  // ---- 3D from Map + 3D: the 3D view was up already, the camera is kept.
  await page.getByTestId('view-mode-3d').click();
  await expect(page.getByTestId('view-mode-3d')).toHaveAttribute('aria-pressed', 'true');
  expect(await camera(page)).toEqual(far);

  // ---- Back to the map, then 3D: it comes up over the rooms again, close.
  await page.getByTestId('view-mode-map').click();
  await expect(page.getByTestId('view3d')).toHaveCount(0);
  await page.getByTestId('view-mode-3d').click();
  await expect.poll(() => page.evaluate(() => window.sfm.view.sample()?.builds ?? 0)).toBeGreaterThan(0);
  const full = await framed(page, '3D');
  expect(full).toEqual(split);
  await page.waitForTimeout(300);
  await page.screenshot({ path: test.info().outputPath('3d-start.png') });
  expect(errors).toEqual([]);
});
