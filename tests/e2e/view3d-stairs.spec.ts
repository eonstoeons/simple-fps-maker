/**
 * The owner's spec 7, §13: stairs built in the 3D view. A drag with the Stairs tool in 3D shows what it will
 * make as it goes (how many steps, to which floor, and the opening it cuts in the floor above); let go, the
 * stairs join the two floors. Selected with one click and deleted, they leave nothing behind (the opening above
 * closes); Ctrl+Z brings them back exactly; saved and opened again they are the same; and in Playtest the
 * player walks up them and back down. Real mouse and keys; sfm only lays out the rooms and the camera.
 */
import { expect, test, type Page } from '@playwright/test';
import { collectErrors } from './helpers';

type Cam = { x: number; y: number; z: number; yaw: number; pitch: number };

async function setup(page: Page) {
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await page.getByTestId('new-project').click();
  await page.getByTestId('project-name-input').fill('Stairs in 3D');
  await page.getByTestId('template-empty').click();
  await page.getByTestId('create-project').click();
  await expect(page.getByTestId('editor')).toBeVisible();
  await page.evaluate(() => {
    const sfm = window.sfm;
    // The same room on the ground and on Floor 2 (inside x 5..16, y 5..16).
    sfm.createRoom(4, 4, 14, 14);
    sfm.placePlayerStart(14, 15);
    sfm.addFloor('top');
    sfm.createRoom(4, 4, 14, 14);
    sfm.switchFloor(0);
  });
  await page.getByTestId('view-mode-3d').click();
  await expect.poll(() => page.evaluate(() => window.sfm.view.sample()?.builds ?? 0)).toBeGreaterThan(0);
}

const floors = (page: Page) => page.evaluate(() => JSON.stringify(window.sfm.getLevel()!.floors.map((f) => f.cells)));
/** The cells that differ between two floors() results, in words ("1:6,9 floor open→floor_concrete"). */
function diff(a: string, b: string): string[] {
  const A = JSON.parse(a) as Record<string, unknown>[][];
  const B = JSON.parse(b) as Record<string, unknown>[][];
  const out: string[] = [];
  A.forEach((cells, f) =>
    cells.forEach((c, i) => {
      for (const k of new Set([...Object.keys(c), ...Object.keys(B[f][i])]))
        if (JSON.stringify(c[k]) !== JSON.stringify(B[f][i][k]))
          out.push(`${f}:${i % 48},${Math.floor(i / 48)} ${k} ${JSON.stringify(c[k])}→${JSON.stringify(B[f][i][k])}`);
    }),
  );
  return out;
}
const wrapData = (page: Page) =>
  page.evaluate(() => {
    const w = document.querySelector('[data-testid="view3d-wrap"]') as HTMLElement;
    return { cell: w.dataset.cell ?? '', preview: w.dataset.preview ?? '', aim: w.dataset.aim ?? '' };
  });
async function screen(page: Page, x: number, y: number, z = 0) {
  const p = await page.evaluate(([x, y, z]) => window.sfm.view.screenPoint(x, y, z), [x, y, z] as const);
  expect(p, `${x}, ${y} is in sight`).not.toBeNull();
  return p!;
}

/** Walk in Playtest: from a cell on a floor, facing `angle`, for `secs` seconds. */
async function walk(page: Page, at: [number, number], floor: number, angle: number, secs = 4) {
  return page.evaluate(
    ([at, floor, angle, secs]) => {
      const p = window.sfm.play;
      p.holdTime(true);
      p.teleport(at[0] + 0.5, at[1] + 0.5, floor);
      p.face(angle);
      const s = p.simulate({ forward: 1 }, secs);
      return { x: s.x, y: s.y, z: s.z, floor: s.floor };
    },
    [at, floor, angle, secs] as const,
  );
}

const LOOK: Cam = { x: 13.5, y: 11, z: 6.5, yaw: 180, pitch: -28 };

test('stairs built in 3D with a drag: a live preview with steps, floor and opening; one click selects them, Delete leaves nothing; undo, save and reopen; walked up and down in Playtest', async ({
  page,
}) => {
  test.setTimeout(180_000);
  const errors = collectErrors(page);
  await setup(page);
  const bare = await floors(page);
  await page.locator('.tool-btn[data-tool="stairs"]').click();
  await expect(page.getByTestId('view3d-build')).toHaveAttribute('aria-pressed', 'true');
  await page.evaluate((c) => window.sfm.view.setCamera(c), LOOK);

  // The drag: from the south end of the room (y 16) north to y 7. The preview says what it will make as it goes.
  const a = await screen(page, 6.5, 16.5);
  const b = await screen(page, 6.5, 7.5);
  await page.mouse.move(a.x, a.y);
  await expect.poll(async () => (await wrapData(page)).cell).toBe('0:6,16');
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 14 });
  await expect.poll(async () => (await wrapData(page)).preview).toMatch(/^\d+ steps up to Floor 2 \(height 0 → \d+\) · opens Floor 2 above them: 1 × \d+$/);
  const said = (await wrapData(page)).preview;
  await page.screenshot({ path: test.info().outputPath('stairs-preview.png') });
  const builds = await page.evaluate(() => window.sfm.view.sample()?.builds ?? 0);
  await page.mouse.up();

  // Built: each step one higher than the last, the top level with Floor 2, and the opening over them on Floor 2.
  const built = await page.evaluate(() => {
    const l = window.sfm.getLevel()!;
    const [g, up] = l.floors;
    const col = (f: typeof g, y: number) => f.cells[y * f.width + 6];
    const h: number[] = [];
    for (let y = 16; y >= 5; y--) h.push(col(g, y).floorHeight);
    const open: number[] = [];
    for (let y = 5; y <= 16; y++) if (col(up, y).floor === 'open') open.push(y);
    return { h, open, rise: up.elevation - g.elevation };
  });
  const steps = Number(said.match(/^(\d+)/)![1]);
  const climbing = built.h.filter((v) => v > 0);
  expect(climbing.length).toBe(steps);
  for (let k = 1; k < climbing.length; k++) expect(climbing[k] - climbing[k - 1], 'even steps').toBe(climbing[1] - climbing[0]);
  expect(Math.max(...built.h)).toBeLessThanOrEqual(built.rise);
  expect(built.open.length).toBe(Number(said.match(/1 × (\d+)$/)![1]));
  const withStairs = await floors(page);
  // The picture shows them at once (it is built again as soon as they are made).
  await expect.poll(() => page.evaluate(() => window.sfm.view.sample()?.builds ?? 0)).toBeGreaterThan(builds);
  // Seen from the foot of the room, at eye height: the run of steps going up into Floor 2.
  await page.mouse.move(5, 5);
  await page.evaluate(() => window.sfm.view.setCamera({ x: 9, y: 16.8, z: 0.7, yaw: 235, pitch: 15 }));
  await page.waitForTimeout(400);
  await page.screenshot({ path: test.info().outputPath('stairs-built.png') });
  await page.evaluate((c) => window.sfm.view.setCamera(c), LOOK);

  // One click with Select on a step selects the whole staircase; Delete takes all of it and its opening away.
  await page.locator('.tool-btn[data-tool="select"]').click();
  const s = await screen(page, 6.5, 12.5, built.h[4]);
  await page.mouse.move(s.x + 2, s.y);
  await page.mouse.move(s.x, s.y);
  await expect.poll(async () => (await wrapData(page)).cell).toBe('0:6,12');
  await page.mouse.click(s.x, s.y);
  await page.keyboard.press('Delete');
  // Nothing is left on either floor: heights, the opening above, all as before. Only the riser paint the steps
  // were given stays on their (now flat) cells: it shows nowhere while the floor is level (as when erased on the map).
  await expect
    .poll(async () => diff(bare, await floors(page)).filter((d) => !/ wall "wall_concrete"→"trim_step"$/.test(d)), {
      message: 'nothing of the stairs is left, on either floor',
    })
    .toEqual([]);
  const flatDel = await floors(page);

  // Ctrl+Z: the stairs come back exactly (one step); Ctrl+Y takes them again; Ctrl+Z once more for the rest.
  await page.keyboard.press('Control+z');
  await expect.poll(() => floors(page)).toBe(withStairs);
  await page.keyboard.press('Control+y');
  await expect.poll(() => floors(page)).toBe(flatDel);
  await page.keyboard.press('Control+z');
  await expect.poll(() => floors(page)).toBe(withStairs);

  // Saved and opened again: the same stairs.
  await page.keyboard.press('Control+s');
  await expect(page.getByTestId('save-status')).toHaveText('All changes saved', { timeout: 30_000 });
  await page.reload();
  await expect(page.getByTestId('editor')).toBeVisible({ timeout: 30_000 });
  expect(await floors(page)).toBe(withStairs);

  // Playtest: up from the ground floor in front of the stairs onto Floor 2, and back down from Floor 2.
  await page.getByTestId('play-button').click();
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0), { timeout: 30_000 }).toBeGreaterThan(5);
  const top = 16 - climbing.length; // the cell past the top step, on Floor 2
  const up = await walk(page, [6, 16], 0, 270, 5);
  expect(up.floor, `walked up onto Floor 2 (${JSON.stringify(up)})`).toBe(1);
  const down = await walk(page, [6, top], 1, 90, 5);
  expect(down.floor, `walked back down (${JSON.stringify(down)})`).toBe(0);
  await page.evaluate(() => window.sfm.play.stop());
  await expect(page.getByTestId('editor')).toBeVisible();
  expect(errors).toEqual([]);
});
