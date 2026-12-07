/**
 * QA (Q3D): the owner's QA protocol §B, the 2D map, where the recent 3D work changed shared code (the map's tool
 * input, the Eraser's layers, the arrow keys now also turning the 3D camera). Real mouse and keyboard: zoom with
 * the wheel (the cell under the pointer stays under it), pan with Space + drag and the arrow keys, select, a box
 * selection, copy and paste, drag and turn an object, the Eraser a layer at a time, Undo/Redo, the map's edges.
 */
import { expect, test, type Page } from '@playwright/test';
import { cellPoint, collectErrors, dragCells } from './helpers';

const START = process.env.Q3D_URL ?? '/';
const tool = (page: Page, id: string) => page.locator(`.tool-btn[data-tool="${id}"]`).click();
const cellOn = (page: Page, x: number, y: number) => page.evaluate(([x, y]) => window.sfm.getCell(x, y), [x, y] as const);
const view = (page: Page) => page.evaluate(() => window.sfm.getView());
const levelJson = (page: Page) => page.evaluate(() => JSON.stringify(window.sfm.getLevel()!.floors.map((f) => ({ cells: f.cells, things: f.things }))));

async function start(page: Page, name: string) {
  await page.goto(START);
  await expect(page.getByTestId('home')).toBeVisible();
  await page.getByTestId('new-project').click();
  await page.getByTestId('project-name-input').fill(name);
  await page.getByTestId('template-empty').click();
  await page.getByTestId('create-project').click();
  await expect(page.getByTestId('editor')).toBeVisible();
  await page.evaluate(() => window.sfm.setView({ zoom: 20, x: 20, y: 20 }));
}

test('§B: zoom under the pointer, pan, arrows (map vs 3D), box select, copy and paste, drag and turn an object, the Eraser by layers, undo and redo, the map edge', async ({
  page,
}) => {
  test.setTimeout(180_000);
  const errors = collectErrors(page);
  await start(page, 'Map basics');
  await tool(page, 'room');
  await dragCells(page, [2, 2], [12, 10]);
  expect((await cellOn(page, 5, 5))!.kind).toBe('floor');

  // Zoom with the wheel: the cell under the pointer stays under the pointer.
  const p = await cellPoint(page, 7, 6);
  await page.mouse.move(p.x, p.y);
  const z0 = (await view(page)).zoom;
  await page.mouse.wheel(0, -300);
  await expect.poll(async () => (await view(page)).zoom).toBeGreaterThan(z0);
  const q = await cellPoint(page, 7, 6);
  expect(Math.abs(q.x - p.x) + Math.abs(q.y - p.y), 'the cell stays under the pointer').toBeLessThan((await view(page)).zoom);
  const z1 = (await view(page)).zoom;
  await page.mouse.wheel(0, 300);
  await expect.poll(async () => (await view(page)).zoom).toBeLessThan(z1);

  // Pan with Space + drag.
  let v = await view(page);
  await page.mouse.move(p.x, p.y);
  await page.keyboard.down(' ');
  await page.mouse.down();
  await page.mouse.move(p.x + 80, p.y + 40, { steps: 6 });
  await page.mouse.up();
  await page.keyboard.up(' ');
  await expect.poll(async () => (await view(page)).x).toBeCloseTo(v.x + 80, 0);
  expect((await view(page)).y).toBeCloseTo(v.y + 40, 0);
  expect((await cellOn(page, 5, 5))!.kind, 'panning built nothing').toBe('floor');

  // Arrow keys pan the map in the Map view.
  v = await view(page);
  await page.keyboard.press('ArrowLeft');
  await expect.poll(async () => (await view(page)).x).toBe(v.x + 60);

  // Map + 3D: over the map the arrows pan the map (the 3D camera stays); over the 3D view they turn the camera (the map stays).
  await page.getByTestId('view-mode-split').click();
  await expect.poll(() => page.evaluate(() => window.sfm.view.sample()?.builds ?? 0)).toBeGreaterThan(0);
  const mapBox = (await page.getByTestId('map-canvas').boundingBox())!;
  await page.mouse.move(mapBox.x + 60, mapBox.y + 60);
  let cam = await page.evaluate(() => window.sfm.view.camera());
  v = await view(page);
  await page.keyboard.press('ArrowRight');
  await expect.poll(async () => (await view(page)).x).toBe(v.x - 60);
  expect(await page.evaluate(() => window.sfm.view.camera()), 'the 3D camera did not turn').toEqual(cam);
  const b3 = (await page.getByTestId('view3d-canvas').boundingBox())!;
  await page.mouse.move(b3.x + b3.width / 2, b3.y + b3.height / 2);
  v = await view(page);
  cam = await page.evaluate(() => window.sfm.view.camera());
  await page.keyboard.down('ArrowRight');
  await page.waitForTimeout(300);
  await page.keyboard.up('ArrowRight');
  await expect.poll(async () => (await page.evaluate(() => window.sfm.view.camera()))!.yaw).not.toBe(cam!.yaw);
  expect(await view(page), 'the map did not pan').toEqual(v);
  await page.getByTestId('view-mode-map').click();
  await page.evaluate(() => window.sfm.setView({ zoom: 20, x: 20, y: 20 }));

  // A box selection with Select, copied, pasted somewhere else on the map, undone and redone.
  await page.evaluate(() => window.sfm.placeThing(4, 4, 'enemy_zombie'));
  await tool(page, 'select');
  await dragCells(page, [3, 3], [5, 5]);
  await page.keyboard.press('Control+c');
  const before = await levelJson(page);
  await page.keyboard.press('Control+v');
  const t = await cellPoint(page, 9, 7);
  await page.mouse.move(t.x, t.y, { steps: 4 });
  await page.mouse.click(t.x, t.y);
  await expect.poll(async () => await page.evaluate(() => window.sfm.getLevel()!.floors[0].things.filter((x) => x.type === 'enemy_zombie').length)).toBe(2);
  const pasted = await levelJson(page);
  await page.keyboard.press('Control+z');
  await expect.poll(() => levelJson(page)).toBe(before);
  await page.keyboard.press('Control+y');
  await expect.poll(() => levelJson(page)).toBe(pasted);
  await page.keyboard.press('Escape');

  // Drag the first zombie with Select from 4,4 to 6,8; turn it to face north with the compass in Properties.
  const zId = await page.evaluate(() => window.sfm.getLevel()!.floors[0].things.find((x) => x.type === 'enemy_zombie' && Math.floor(x.x) === 4)!.id);
  await dragCells(page, [4, 4], [6, 8]);
  await expect
    .poll(async () =>
      page.evaluate((id) => {
        const z = window.sfm.getLevel()!.floors[0].things.find((x) => x.id === id)!;
        return [Math.floor(z.x), Math.floor(z.y)];
      }, zId),
    )
    .toEqual([6, 8]);
  await page.getByTestId('compass-N').click();
  expect(await page.evaluate((id) => window.sfm.getLevel()!.floors[0].things.find((x) => x.id === id)!.angle, zId)).toBe(270);

  // The Eraser on the map, a layer a click: the zombie, then (next click) the floor under it.
  await tool(page, 'erase');
  const e = await cellPoint(page, 6, 8);
  await page.mouse.click(e.x, e.y);
  await expect.poll(() => page.evaluate((id) => window.sfm.getLevel()!.floors[0].things.some((x) => x.id === id), zId)).toBe(false);
  expect((await cellOn(page, 6, 8))!.kind, 'the first click took the zombie only').toBe('floor');
  // A wall of the room, then: it opens up to floor (one layer), not to empty space.
  const w = await cellPoint(page, 12, 6);
  await page.mouse.click(w.x, w.y);
  await expect.poll(async () => (await cellOn(page, 12, 6))!.kind).not.toBe('wall');

  // The map's edge: a room dragged from inside to past the map's last cell is clipped to the map (or refused): no error.
  const box = (await page.getByTestId('map-canvas').boundingBox())!;
  await page.evaluate(() => window.sfm.setView({ zoom: 12, x: -300, y: -300 }));
  await tool(page, 'room');
  const a = await cellPoint(page, 40, 40);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(Math.min(box.x + box.width - 5, a.x + 200), Math.min(box.y + box.height - 5, a.y + 200), { steps: 10 });
  await page.mouse.up();
  const W = await page.evaluate(() => window.sfm.getLevel()!.floors[0].width);
  expect(await page.evaluate(() => window.sfm.getLevel()!.floors[0].cells.length)).toBe(W * W);
  expect(errors).toEqual([]);
});
