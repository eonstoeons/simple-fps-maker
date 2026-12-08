/**
 * The 3D staircase overhaul (STAIR) S2: a drag with the Stairs tool in the 3D view, real mouse. The drag ends on the
 * floor under the pointer (here the top of a raised platform, not the ground far beyond it where the pointer's line
 * meets the plane the stairs start on), the preview says how many steps, how long and wide, and where they start
 * and end, and letting go builds exactly that. The time from pressing the mouse to the stairs being built is
 * written to the test's annotations (the spec's bar: a staircase in seconds).
 */
import { expect, test, type Page } from '@playwright/test';
import { collectErrors } from './helpers';

async function setup(page: Page) {
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await page.getByTestId('new-project').click();
  await page.getByTestId('project-name-input').fill('Stairs drag');
  await page.getByTestId('template-empty').click();
  await page.getByTestId('create-project').click();
  await expect(page.getByTestId('editor')).toBeVisible();
  await page.evaluate(() => {
    const sfm = window.sfm;
    // One long room (inside x 3..28, y 5..12) with a platform 4 high across it at x 20..21.
    sfm.createRoom(2, 4, 28, 10);
    sfm.placePlayerStart(5, 10);
    const cells = [];
    for (let x = 20; x <= 21; x++) for (let y = 5; y <= 12; y++) cells.push({ x, y });
    sfm.select(cells);
    sfm.setHeights({ floorHeight: 4 });
    sfm.select([]);
  });
  await page.getByTestId('view-mode-3d').click();
  await expect.poll(() => page.evaluate(() => window.sfm.view.sample()?.builds ?? 0)).toBeGreaterThan(0);
}

const wrapData = (page: Page) =>
  page.evaluate(() => {
    const w = document.querySelector('[data-testid="view3d-wrap"]') as HTMLElement;
    return { cell: w.dataset.cell ?? '', preview: w.dataset.preview ?? '', detail: w.dataset.previewDetail ?? '', ok: w.dataset.previewOk !== '0' };
  });

async function screen(page: Page, x: number, y: number, z: number) {
  const p = await page.evaluate(([x, y, z]) => window.sfm.view.screenPoint(x, y, z), [x, y, z] as const);
  expect(p, `${x}, ${y} (height ${z}) is in sight`).not.toBeNull();
  return p!;
}

const row8 = (page: Page) =>
  page.evaluate(() => {
    const f = window.sfm.getLevel()!.floors[0];
    return Array.from({ length: 10 }, (_, k) => {
      const c = f.cells[8 * f.width + 12 + k];
      return `${c.floorHeight}${c.stairs ? 's' : ''}`;
    }).join(' ');
  });

test('a 3D drag onto a raised platform: the end is on the platform, the preview gives steps, length, width, start and end; letting go builds it', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  await setup(page);
  await page.locator('.tool-btn[data-tool="stairs"]').click();
  await expect(page.getByTestId('view3d-build')).toHaveAttribute('aria-pressed', 'true');
  // Low in the west of the room, looking east along it: the pointer's line through the platform's top meets the
  // ground plane far past the room's east wall.
  await page.evaluate(() => window.sfm.view.setCamera({ x: 3.5, y: 8.5, z: 6.5, yaw: 0, pitch: -30 }));
  const before = await row8(page);

  const a = await screen(page, 11.5, 8.5, 0);
  const b = await screen(page, 20.5, 8.5, 4);
  await page.mouse.move(a.x, a.y);
  await expect.poll(async () => (await wrapData(page)).cell).toBe('0:11,8');
  const t0 = Date.now();
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 10 });
  await expect.poll(async () => (await wrapData(page)).preview).toMatch(/^4 steps up to the higher room \(height 0 → 4\)$/);
  const shown = await wrapData(page);
  expect(shown.ok).toBe(true);
  // The top stair is the cell before the platform: the drag ended on the platform, not past the room.
  expect(shown.detail).toMatch(/^\d+ cells long, 1 wide · from \d+, 8 to 19, 8$/);
  await page.screenshot({ path: test.info().outputPath('stair-3d-preview.png') });
  await page.mouse.up();
  await expect.poll(() => row8(page)).not.toBe(before);
  const ms = Date.now() - t0;
  test.info().annotations.push({ type: 'drag-to-built-ms', description: String(ms) });
  console.log(`[stair] 3D drag to built stairs: ${ms} ms (press, drag across 10 moves, preview checked, release, built)`);

  // Built as previewed: 1, 2, 3 and 4 up to the platform (numbered), the platform and the floor before them unchanged.
  const after = await row8(page);
  expect(after.split(' ').slice(4, 10)).toEqual(['1s', '2s', '3s', '4s', '4', '4']);
  expect(after.split(' ')[0]).toMatch(/^0/);
  expect(ms, 'a whole staircase in seconds').toBeLessThan(10_000);
  expect(errors).toEqual([]);
});
