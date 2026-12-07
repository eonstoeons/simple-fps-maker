/**
 * The owner's spec 7, §10: the hand-run sequence, done with the real mouse and keys in the 3D view.
 * Five walls built in 3D; each hovered and clicked (the Properties panel names the one selected); the camera
 * moved with the keys, the selection stays; the third wall deleted: exactly one goes and nothing takes its
 * place; the rest deleted one by one; a new wall made and deleted; an object put down, picked up and moved,
 * and deleted; in 2D everything deleted is gone; an object made in 2D is selected and deleted in 3D; saved
 * and opened again, nothing deleted comes back. sfm only lays out the room and points the camera.
 */
import { expect, test, type Page } from '@playwright/test';
import { cellPoint, collectErrors } from './helpers';

type Cam = { x: number; y: number; z: number; yaw: number; pitch: number };
const WALLS = [6, 8, 10, 12, 14]; // x of the five walls, on row y 8
// From the south of the room, above it, looking north at row 8.
const VIEW: Cam = { x: 10.5, y: 14.5, z: 3.5, yaw: 270, pitch: -32 };

const pickTool = (page: Page, id: string) => page.locator(`.tool-btn[data-tool="${id}"]`).click();
const cells = (page: Page) => page.evaluate(() => window.sfm.getLevel()!.floors[0].cells.map((c) => c.kind));
const things = (page: Page) => page.evaluate(() => window.sfm.getLevel()!.floors[0].things.map((t) => ({ type: t.type, x: t.x, y: t.y })));
const summary = (page: Page) => page.getByTestId('properties').locator('.prop-summary').first();
const hover = (page: Page) =>
  page.evaluate(() => {
    const w = document.querySelector('[data-testid="view3d-wrap"]') as HTMLElement;
    return { aim: w.dataset.aim ?? '', cell: w.dataset.cell ?? '' };
  });
/** The selection's own look (cyan) on the 3D view's overlay, in pixels. */
const cyan = (page: Page) =>
  page.evaluate(() => {
    const c = document.querySelector('[data-testid="view3d-overlay"]') as HTMLCanvasElement;
    const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
    let n = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 200 && d[i] < 110 && d[i + 1] > 170 && d[i + 2] > 220) n++;
    return n;
  });

/** The pointer on a spot of the map (height in height steps) as the 3D view shows it; the view says it is on `cell`. */
async function pointAt(page: Page, [x, y, z]: [number, number, number], cell: string, aim?: string) {
  const p = await page.evaluate(([x, y, z]) => window.sfm.view.screenPoint(x, y, z), [x, y, z] as const);
  expect(p, `${x}, ${y}, ${z} is in sight`).not.toBeNull();
  await page.mouse.move(p!.x - 3, p!.y);
  await page.mouse.move(p!.x, p!.y);
  await expect.poll(async () => (await hover(page)).cell).toBe(cell);
  if (aim) await expect.poll(async () => (await hover(page)).aim).toBe(aim);
  return p!;
}
const wallFace = (x: number): [number, number, number] => [x + 0.5, 8.98, 4];

test('§10 by hand in 3D: five walls made, hovered, selected one by one, the third deleted alone, the rest deleted; an object moved and deleted; 2D agrees; saved and reopened', async ({
  page,
}) => {
  test.setTimeout(180_000);
  const errors = collectErrors(page);
  // 1. Open a project.
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await page.getByTestId('new-project').click();
  await page.getByTestId('project-name-input').fill('Manual sequence');
  await page.getByTestId('template-empty').click();
  await page.getByTestId('create-project').click();
  await expect(page.getByTestId('editor')).toBeVisible();
  await page.evaluate(() => {
    window.sfm.createRoom(4, 4, 14, 12); // inside x 5..16, y 5..14
    window.sfm.placePlayerStart(15, 13);
  });
  const bare = await cells(page);
  const W = 48;

  // 2. The 3D editor.
  await page.getByTestId('view-mode-3d').click();
  await expect.poll(() => page.evaluate(() => window.sfm.view.sample()?.builds ?? 0)).toBeGreaterThan(0);
  await page.evaluate((c) => window.sfm.view.setCamera(c), VIEW);

  // 3. Five walls, a click each with the Wall tool on the floor.
  await pickTool(page, 'wall');
  for (const x of WALLS) {
    const p = await pointAt(page, [x + 0.5, 8.5, 0], `0:${x},8`);
    await page.mouse.click(p.x, p.y);
    await expect.poll(async () => (await cells(page))[8 * W + x]).toBe('wall');
  }
  const five = await cells(page);
  expect(five.filter((k, i) => k !== bare[i]).length, 'five cells changed, no more').toBe(5);
  await page.screenshot({ path: test.info().outputPath('1-five-walls.png') });

  // 4-5. Each hovered (the view says which wall) and clicked: the Properties panel names that one.
  await pickTool(page, 'select');
  for (const x of WALLS) {
    const p = await pointAt(page, wallFace(x), `0:${x},8`, 'wall');
    await page.mouse.click(p.x, p.y);
    await expect(summary(page)).toHaveText(`Cell ${x}, 8 · 1 wall`);
  }
  // The third one selected.
  const third = await pointAt(page, wallFace(10), '0:10,8', 'wall');
  await page.mouse.click(third.x, third.y);
  await expect(summary(page)).toHaveText('Cell 10, 8 · 1 wall');

  // 6-7. The camera moved with the keys (back and to the side): the third wall stays selected, and shown.
  const cam0 = await page.evaluate(() => window.sfm.view.camera());
  await page.keyboard.down('s');
  await page.waitForTimeout(250);
  await page.keyboard.up('s');
  await page.keyboard.down('d');
  await page.waitForTimeout(250);
  await page.keyboard.up('d');
  await page.keyboard.press('ArrowLeft');
  const cam1 = await page.evaluate(() => window.sfm.view.camera());
  expect(Math.hypot(cam1!.x - cam0!.x, cam1!.y - cam0!.y), 'the camera moved').toBeGreaterThan(0.2);
  await page.mouse.move(5, 5);
  await expect(summary(page)).toHaveText('Cell 10, 8 · 1 wall');
  await expect.poll(() => cyan(page)).toBeGreaterThan(40);
  await page.screenshot({ path: test.info().outputPath('2-third-selected-after-moving.png') });

  // 8-10. Delete: exactly the third wall goes (it opens up to floor), nothing takes its place, it says so.
  await page.keyboard.press('Delete');
  await expect.poll(async () => (await cells(page))[8 * W + 10]).toBe('floor');
  const after = await cells(page);
  expect(after.map((k, i) => (k !== five[i] ? i : -1)).filter((i) => i >= 0)).toEqual([8 * W + 10]);
  await expect.poll(() => cyan(page)).toBe(0);
  // Where the wall was, the pointer now meets the floor behind it, not another wall.
  await page.evaluate((c) => window.sfm.view.setCamera(c), VIEW);
  const p = await page.evaluate(() => window.sfm.view.screenPoint(10.5, 8.5, 0));
  await page.mouse.move(p!.x + 2, p!.y);
  await page.mouse.move(p!.x, p!.y);
  await expect.poll(async () => hover(page)).toEqual({ aim: 'floor', cell: '0:10,8' });
  await page.screenshot({ path: test.info().outputPath('3-third-deleted.png') });

  // 11. The rest, one at a time.
  for (const x of [6, 8, 12, 14]) {
    const q = await pointAt(page, wallFace(x), `0:${x},8`, 'wall');
    await page.mouse.click(q.x, q.y);
    await expect(summary(page)).toHaveText(`Cell ${x}, 8 · 1 wall`);
    await page.keyboard.press('Delete');
    await expect.poll(async () => (await cells(page))[8 * W + x]).toBe('floor');
  }
  expect(await cells(page)).toEqual(bare);

  // 12-14. A new wall: made, selected, deleted. (Walls are cells of the grid: they are drawn where they go,
  // not moved; objects are moved, below.)
  await pickTool(page, 'wall');
  let q = await pointAt(page, [10.5, 11.5, 0], '0:10,11');
  await page.mouse.click(q.x, q.y);
  await expect.poll(async () => (await cells(page))[11 * W + 10]).toBe('wall');
  await pickTool(page, 'select');
  q = await pointAt(page, [10.5, 11.98, 4], '0:10,11', 'wall');
  await page.mouse.click(q.x, q.y);
  await page.keyboard.press('Backspace');
  await expect.poll(() => cells(page)).toEqual(bare);

  // An object: put down in 3D, picked up and moved (one click to lift, one to put down), then deleted.
  await page.getByTestId('tab-objects').click();
  await page.getByTestId('thing-pickup_medkit').click();
  q = await pointAt(page, [8.5, 11.5, 0], '0:8,11');
  await page.mouse.click(q.x, q.y);
  await expect.poll(() => things(page)).toContainEqual({ type: 'pickup_medkit', x: 8.5, y: 11.5 });
  q = await pointAt(page, [8.5, 11.5, 1], '0:8,11', 'object');
  await page.mouse.click(q.x, q.y);
  await expect(page.getByTestId('view3d-hand-name')).toHaveText('Holding: Large medkit');
  q = await pointAt(page, [12.5, 10.5, 0], '0:12,10');
  await page.mouse.click(q.x, q.y);
  await expect.poll(() => things(page)).toContainEqual({ type: 'pickup_medkit', x: 12.5, y: 10.5 });
  expect((await things(page)).filter((t) => t.type === 'pickup_medkit').length, 'moved, not copied').toBe(1);
  await pickTool(page, 'select');
  q = await pointAt(page, [12.5, 10.5, 1], '0:12,10', 'object');
  await page.mouse.click(q.x, q.y);
  await page.keyboard.press('Delete');
  await expect.poll(async () => (await things(page)).map((t) => t.type)).toEqual(['player_start']);

  // 15-16. In 2D: all of it gone there too.
  await page.getByTestId('view-mode-map').click();
  await expect(page.getByTestId('map-canvas')).toBeVisible();
  expect(await cells(page)).toEqual(bare);
  await page.screenshot({ path: test.info().outputPath('4-in-2d.png') });

  // 17. An object made in 2D: a zombie, with a click on the map.
  await page.getByTestId('tab-enemies').click();
  await page.getByTestId('thing-enemy_zombie').click();
  const z = await cellPoint(page, 9, 7);
  await page.mouse.click(z.x, z.y);
  await expect.poll(async () => (await things(page)).map((t) => t.type)).toContain('enemy_zombie');

  // 18-19. Back in 3D: selected and deleted there.
  await page.getByTestId('view-mode-3d').click();
  await pickTool(page, 'select');
  await page.evaluate((c) => window.sfm.view.setCamera(c), VIEW);
  q = await pointAt(page, [9.5, 7.5, 3], '0:9,7', 'object');
  await page.mouse.click(q.x, q.y);
  await page.keyboard.press('Delete');
  await expect.poll(async () => (await things(page)).map((t) => t.type)).toEqual(['player_start']);
  // Delete again: nothing more goes, and it says why.
  await page.keyboard.press('Delete');
  await expect(page.getByText(/Nothing is selected/).first()).toBeVisible();
  expect(await cells(page)).toEqual(bare);

  // 20-22. Saved, opened again: nothing deleted has come back.
  await page.keyboard.press('Control+s');
  await expect(page.getByTestId('save-status')).toHaveText('All changes saved', { timeout: 30_000 });
  await page.reload();
  await expect(page.getByTestId('editor')).toBeVisible({ timeout: 30_000 });
  expect(await cells(page)).toEqual(bare);
  expect((await things(page)).map((t) => t.type)).toEqual(['player_start']);
  expect(errors).toEqual([]);
});
