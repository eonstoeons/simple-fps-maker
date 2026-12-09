/**
 * ARCH-1 (owner, 2026-12-09: "sometimes in 3d mode it will hightlight the door sometimes everything around it"): a
 * Select click in the 3D view that moves the mouse a pixel or two while pressed selected a box of cells from the door
 * to where the pointer's line met the floor's plane, cells behind the door, instead of the door. A click (moved less
 * than a few pixels) selects the one thing clicked, a door, a wall; a real drag still selects a box of floor.
 */
import { expect, test, type Page } from '@playwright/test';
import { cellPoint, collectErrors } from './helpers';

test.use({ actionTimeout: 30_000 });
test.setTimeout(180_000);

type Cam = { x: number; y: number; z: number; yaw: number; pitch: number };

const hover = (page: Page) => page.evaluate(() => (document.querySelector('[data-testid="view3d-wrap"]') as HTMLElement).dataset.cell ?? '');
const summary = (page: Page) => page.locator('.prop-summary').first().innerText();

/** Aim at spot from a camera inside room A, until the 3D view says the pointer is on `cell`. */
async function aimAt(page: Page, spot: [number, number, number], cell: string): Promise<{ x: number; y: number }> {
  for (const yaw of [0, 90, 180, 270]) {
    const cam: Cam = { x: 7.5, y: spot[1] < 7 ? 6.5 : 8.5, z: 5, yaw, pitch: 0 };
    await page.evaluate((c) => window.sfm.view.setCamera(c), cam);
    const p = await page.evaluate(([x, y, z]) => window.sfm.view.screenPoint(x, y, z), spot);
    if (!p) continue;
    await page.mouse.move(p.x + 2, p.y);
    await page.mouse.move(p.x, p.y);
    try {
      await expect.poll(() => hover(page), { timeout: 1500 }).toBe(cell);
      return p;
    } catch {
      // not this way round
    }
  }
  throw new Error(`could not aim at ${cell}`);
}

/** A click as a hand makes it: pressed, moved a few pixels, let go. */
async function shakyClick(page: Page, p: { x: number; y: number }, dx: number, dy: number) {
  await page.mouse.move(p.x, p.y);
  await page.mouse.down();
  await page.mouse.move(p.x + dx, p.y + dy, { steps: 2 });
  await page.mouse.up();
}

test('3D Select: a click that wobbles a few pixels selects the door (or the wall) clicked, not the cells round it', async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await page.evaluate(async () => window.sfm.newProject('ARCH door select', 'empty'));
  await expect(page.getByTestId('editor')).toBeVisible();
  await page.evaluate(() => {
    const sfm = window.sfm;
    // Room A (inside x 5..10) and room B (x 12..17) share the wall at x 11; a door in it at y 6.
    sfm.createRoom(4, 4, 8, 8, { wall: 'wall_brick' });
    sfm.createRoom(11, 4, 8, 8, { wall: 'wall_brick' });
    sfm.placeDoor(11, 6);
    sfm.placePlayerStart(6, 9);
  });
  await page.getByTestId('view-mode-3d').click();
  await expect.poll(() => page.evaluate(() => window.sfm.view.sample()?.builds ?? 0)).toBeGreaterThan(0);
  await page.locator('.tool-btn[data-tool="select"]').click();

  // The door, clicked with a wobble of 3 pixels: the door cell alone.
  let p = await aimAt(page, [11.02, 6.5, 3], '0:11,6');
  await shakyClick(page, p, 3, 2);
  await expect.poll(() => summary(page)).toMatch(/^Cell 11, 6 · 1 floor/);
  await expect(page.getByTestId('prop-door').getByRole('radio', { name: 'Door', exact: true })).toHaveAttribute('aria-checked', 'true');

  // The wall beside it, the same way: that wall cell alone.
  p = await aimAt(page, [11.02, 8.5, 3], '0:11,8');
  await shakyClick(page, p, -3, 2);
  await expect.poll(() => summary(page)).toMatch(/^Cell 11, 8 · 1 wall/);

  // A real drag across the floor still selects a box of floor.
  let a: { x: number; y: number } | null = null;
  let b: { x: number; y: number } | null = null;
  // (z is in height steps, 8 to a storey: looking down from a few storeys up.)
  for (const z of [32, 24, 16])
    for (const yaw of [0, 90, 180, 270]) {
      if (a && b) break;
      await page.evaluate((c) => window.sfm.view.setCamera(c), { x: 7.5, y: 7.5, z, yaw, pitch: -85 } as Cam);
      a = await page.evaluate(() => window.sfm.view.screenPoint(6.5, 8.5, 0));
      b = await page.evaluate(() => window.sfm.view.screenPoint(8.5, 6.5, 0));
    }
  if (!a || !b) throw new Error('the floor of room A is not in sight');
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 8 });
  await page.mouse.up();
  await expect.poll(() => summary(page)).toMatch(/\b9 floor/);
  expect(errors).toEqual([]);
});

/**
 * ARCH-2 (owner, 2026-12-09: "when you pick a door you need the option to add a keycard if it's selected … the layout is a
 * bit confusing"): a selected door shows its Door section (look, the key that locks it, a switch) straight after the cell
 * type, above the textures and heights; the key is set there (one undo step), and the panel says whether that key is on
 * the map, with a button that takes the Place Object tool with the key in hand.
 */
test('a selected door: the Door section comes first, "Locked with" sets its key, and says whether the key is on the map', async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await page.evaluate(async () => window.sfm.newProject('ARCH door key', 'empty'));
  await expect(page.getByTestId('editor')).toBeVisible();
  await page.evaluate(() => {
    const sfm = window.sfm;
    sfm.createRoom(4, 4, 8, 8, { wall: 'wall_brick' });
    sfm.createRoom(11, 4, 8, 8, { wall: 'wall_brick' });
    sfm.placeDoor(11, 6);
    sfm.placePlayerStart(6, 9);
    sfm.select([{ x: 11, y: 6 }]);
  });
  const section = page.getByTestId('prop-door-section');
  await expect(section).toBeVisible();
  const textures = page.locator('.prop-section h3', { hasText: /^Textures$/ });
  expect((await section.boundingBox())!.y).toBeLessThan((await textures.boundingBox())!.y);

  const key = page.getByTestId('prop-door-key');
  const opt = (name: string) => key.locator('button[role="radio"]', { hasText: new RegExp(`^${name}$`) });
  await expect(opt('None')).toHaveAttribute('aria-checked', 'true');
  await opt('Red').click();
  await expect.poll(() => page.evaluate(() => window.sfm.getCell(11, 6)?.door?.key ?? null)).toBe('red');
  await expect(page.getByTestId('prop-door-keynote')).toContainText('No red key on this map yet');

  // The button takes the Place Object tool with the red key.
  await page.getByTestId('prop-door-place-key').click();
  await expect(page.locator('.tool-btn[data-tool="thing"]')).toHaveClass(/\bon\b|\bactive\b/);

  // A red key on the map: the panel says so.
  await page.evaluate(() => {
    window.sfm.placeThing(6, 6, 'key_red');
    window.sfm.select([{ x: 11, y: 6 }]);
  });
  await expect(page.getByTestId('prop-door-keynote')).toContainText('The red key is on this map');

  // A selection of a door and floor keeps the Door section below the textures, as before.
  await page.evaluate(() =>
    window.sfm.select([
      { x: 11, y: 6 },
      { x: 10, y: 6 },
    ]),
  );
  await expect(section).toBeVisible();
  expect((await section.boundingBox())!.y).toBeGreaterThan((await textures.boundingBox())!.y);
  expect(errors).toEqual([]);
});

/**
 * ARCH-4 (the architectural editor brief: doors "not recognized as being attached to walls", "when the wall is invalid,
 * explain why instead of silently refusing placement"): the Door tool, by hand, puts a door in a wall between two open
 * spaces (a wall two cells thick is opened right through, so the door never faces a wall); in the middle of a room it
 * does nothing and says why; in an outer wall it goes in as always (a false or locked door at the map's edge is fair)
 * with a note that it leads nowhere yet. The map's hover and the 3D view say the same before the click.
 */
test('the Door tool: a door goes in a wall between two open spaces (through a double wall); it says first what it does or why not', async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await page.evaluate(async () => window.sfm.newProject('ARCH door rules', 'empty'));
  await expect(page.getByTestId('editor')).toBeVisible();
  await page.evaluate(() => {
    const sfm = window.sfm;
    // A (x 4..11) and B (11..18) share a wall at x 11; C (19..26) stands against B: a wall two cells thick (18, 19).
    sfm.createRoom(4, 4, 8, 8, { wall: 'wall_brick' });
    sfm.createRoom(11, 4, 8, 8, { wall: 'wall_brick' });
    sfm.createRoom(19, 4, 8, 8, { wall: 'wall_brick' });
    sfm.placePlayerStart(6, 9);
  });
  await page.locator('.tool-btn[data-tool="door"]').click();
  const does = () => page.getByTestId('map-canvas').getAttribute('data-does');
  const cellOf = (x: number, y: number) => page.evaluate(([x, y]) => window.sfm.getCell(x, y), [x, y] as const);
  const hoverCell = async (x: number, y: number) => {
    const p = await cellPoint(page, x, y);
    await page.mouse.move(p.x + 1, p.y);
    await page.mouse.move(p.x, p.y);
    return p;
  };

  // The middle of room A: red, why, and a click does nothing.
  let p = await hoverCell(7, 7);
  await expect.poll(does).toMatch(/middle of a room/);
  await page.mouse.click(p.x, p.y);
  expect((await cellOf(7, 7))?.door ?? null).toBeNull();

  // A's outer wall (nothing behind it): the door goes in, with a note that it leads nowhere yet; undo takes it out.
  p = await hoverCell(4, 7);
  await expect.poll(does).toMatch(/leads nowhere yet.*one side only/);
  await page.mouse.click(p.x, p.y);
  await expect.poll(async () => !!(await cellOf(4, 7))?.door).toBe(true);
  await page.keyboard.press('Control+z');
  await expect.poll(async () => (await cellOf(4, 7))?.kind).toBe('wall');

  // The wall A and B share: a door, selected, its Door section in Properties.
  p = await hoverCell(11, 6);
  await expect.poll(does).toBe('Door here');
  await page.mouse.click(p.x, p.y);
  await expect.poll(async () => !!(await cellOf(11, 6))?.door).toBe(true);
  await expect(page.getByTestId('prop-door-section')).toBeVisible();

  // The double wall between B and C: the door goes in and the wall behind it is opened; one undo takes both back.
  p = await hoverCell(18, 6);
  await expect.poll(does).toMatch(/opened too/);
  await page.mouse.click(p.x, p.y);
  await expect.poll(async () => !!(await cellOf(18, 6))?.door).toBe(true);
  expect(await cellOf(19, 6)).toMatchObject({ kind: 'floor', door: null });
  await page.keyboard.press('Control+z');
  await expect.poll(async () => (await cellOf(18, 6))?.kind).toBe('wall');
  expect((await cellOf(19, 6))?.kind).toBe('wall');

  // The 3D view says the same before the click.
  await page.getByTestId('view-mode-3d').click();
  await expect.poll(() => page.evaluate(() => window.sfm.view.sample()?.builds ?? 0)).toBeGreaterThan(0);
  await aimAt(page, [4.98, 7.5, 3], '0:4,7');
  await expect
    .poll(() => page.evaluate(() => (document.querySelector('[data-testid="view3d-wrap"]') as HTMLElement).dataset.does ?? ''))
    .toMatch(/one side only/);
  expect(errors).toEqual([]);
});
