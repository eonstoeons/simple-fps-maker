/**
 * QA (Q3D): the owner's QA protocol §D (2D ↔ 3D) and §C (the 3D view), with the real mouse and keyboard.
 * Made on the map → there in 3D; made in 3D → there on the map; moved either way; undone and redone; on another
 * floor; views switched over and over: nothing doubled, lost or shifted. A click that wobbles a little never
 * moves what it selects. Stairs and their opening looked at from below and from above.
 */
import { expect, test, type Page } from '@playwright/test';
import { cellPoint, collectErrors, dragCells } from './helpers';

const START = process.env.Q3D_URL ?? '/';
const tool = (page: Page, id: string) => page.locator(`.tool-btn[data-tool="${id}"]`).click();
const hover = (page: Page) =>
  page.evaluate(() => {
    const w = document.querySelector('[data-testid="view3d-wrap"]') as HTMLElement;
    return { aim: w.dataset.aim ?? '', cell: w.dataset.cell ?? '', does: w.dataset.does ?? '', edge: w.dataset.edge === '1' };
  });
const cellOn = (page: Page, f: number, x: number, y: number) =>
  page.evaluate(([f, x, y]) => window.sfm.getLevel()!.floors[f].cells[y * window.sfm.getLevel()!.floors[f].width + x], [f, x, y] as const);
const things = (page: Page) =>
  page.evaluate(() =>
    window.sfm
      .getLevel()!
      .floors.map((f, i) => f.things.map((t) => ({ f: i, id: t.id, type: t.type, x: t.x, y: t.y, angle: t.angle })))
      .flat(),
  );
const levelJson = (page: Page) => page.evaluate(() => JSON.stringify(window.sfm.getLevel()!.floors.map((f) => ({ cells: f.cells, things: f.things }))));

const cyan = (page: Page) =>
  page.evaluate(() => {
    const c = document.querySelector('[data-testid="view3d-overlay"]') as HTMLCanvasElement;
    const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
    let n = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 200 && d[i] < 110 && d[i + 1] > 170 && d[i + 2] > 220) n++;
    return n;
  });

async function hold(page: Page, key: string, ms: number) {
  await page.keyboard.down(key);
  await page.waitForTimeout(ms);
  await page.keyboard.up(key);
}
async function over3d(page: Page) {
  const b = (await page.getByTestId('view3d-canvas').boundingBox())!;
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  return b;
}
async function standIn(page: Page, floor: number, x: number, y: number) {
  const mode = (await page.getByTestId('view-mode-3d').getAttribute('aria-pressed')) === 'true' ? '3d' : 'split';
  if (mode === '3d') await page.getByTestId('view-mode-split').click();
  await page.getByTestId(`floor-${floor}`).click();
  const prev = (await page.locator('.tool-btn.on').first().getAttribute('data-tool')) ?? 'select';
  await tool(page, 'select');
  const p = await cellPoint(page, x, y);
  await page.mouse.click(p.x, p.y);
  await page.keyboard.press('Escape');
  await page.getByTestId('view3d-jump').click();
  if (mode === '3d') await page.getByTestId('view-mode-3d').click();
  await tool(page, prev);
}
async function face(page: Page, yaw: number, pitch: number) {
  await over3d(page);
  for (let k = 0; k < 40; k++) {
    const c = (await page.evaluate(() => window.sfm.view.camera()))!;
    const dy = ((yaw - c.yaw + 540) % 360) - 180;
    const dp = pitch - c.pitch;
    if (Math.abs(dy) < 5 && Math.abs(dp) < 5) return;
    if (Math.abs(dy) >= 5) await hold(page, dy > 0 ? 'ArrowRight' : 'ArrowLeft', Math.min(400, Math.max(25, Math.abs(dy) * 8)));
    else await hold(page, dp > 0 ? 'ArrowUp' : 'ArrowDown', Math.min(400, Math.max(25, Math.abs(dp) * 8)));
  }
  throw new Error(`could not turn to ${yaw}, ${pitch}`);
}
async function at(page: Page, x: number, y: number, z: number) {
  const p = await page.evaluate(([x, y, z]) => window.sfm.view.screenPoint(x, y, z), [x, y, z] as const);
  if (!p) await page.screenshot({ path: test.info().outputPath('not-in-sight.png') });
  expect(p, `${x},${y},${z} in sight from ${JSON.stringify(await page.evaluate(() => window.sfm.view.camera()))}`).not.toBeNull();
  await page.mouse.move(p!.x - 3, p!.y);
  await page.mouse.move(p!.x, p!.y);
  return p!;
}

async function twoRooms(page: Page, name: string) {
  await page.goto(START);
  await expect(page.getByTestId('home')).toBeVisible();
  await page.getByTestId('new-project').click();
  await page.getByTestId('project-name-input').fill(name);
  await page.getByTestId('template-empty').click();
  await page.getByTestId('create-project').click();
  await expect(page.getByTestId('editor')).toBeVisible();
  await page.getByTestId('view-mode-split').click();
  await page.evaluate(() => window.sfm.setView({ zoom: 20, x: 10, y: 20 }));
  await tool(page, 'room');
  await dragCells(page, [4, 4], [11, 11]);
  await dragCells(page, [11, 4], [18, 11]);
  await tool(page, 'door');
  const d = await cellPoint(page, 11, 6);
  await page.mouse.click(d.x, d.y);
  await page.evaluate(() => window.sfm.placePlayerStart(16, 10));
  await expect.poll(() => page.evaluate(() => window.sfm.view.sample()?.builds ?? 0)).toBeGreaterThan(0);
}

test('§D: made on the map is in 3D, made in 3D is on the map; moved both ways; undo and redo; another floor; views switched: nothing doubled, lost or shifted', async ({
  page,
}) => {
  test.setTimeout(240_000);
  const errors = collectErrors(page);
  await twoRooms(page, 'Sync');

  // 1. A pillar painted with the Wall tool on the map: the 3D view meets it.
  await tool(page, 'wall');
  const m = await cellPoint(page, 8, 8);
  await page.mouse.click(m.x, m.y);
  expect((await cellOn(page, 0, 8, 8)).kind).toBe('wall');
  await standIn(page, 0, 8, 10);
  await face(page, 270, -5);
  await tool(page, 'select');
  await at(page, 8.5, 8.99, 3);
  await expect.poll(async () => (await hover(page)).cell, { message: 'the pillar made on the map is in 3D' }).toBe('0:8,8');

  // 2. A wall made in 3D with the Wall tool (on the floor at 6, 9): on the map, one wall cell, nothing else.
  let before = await levelJson(page);
  await standIn(page, 0, 9, 10);
  await face(page, 218, -20);
  await tool(page, 'wall');
  let p = await at(page, 6.5, 9.5, 0);
  await expect.poll(async () => (await hover(page)).cell).toBe('0:6,9');
  await page.mouse.click(p.x, p.y);
  await expect.poll(async () => (await cellOn(page, 0, 6, 9)).kind, { message: 'the wall made in 3D is on the map' }).toBe('wall');
  const afterWall = JSON.parse(await levelJson(page));
  const was = JSON.parse(before);
  const changedCells = afterWall[0].cells.filter((c: unknown, i: number) => JSON.stringify(c) !== JSON.stringify(was[0].cells[i])).length;
  expect(changedCells, 'one cell changed').toBe(1);

  // 3. An object put down in 3D with Place Object: on the map, one object more, where it was put.
  const t0 = await things(page);
  await tool(page, 'thing');
  p = await at(page, 6.5, 8.5, 0);
  await expect.poll(async () => (await hover(page)).cell).toBe('0:6,8');
  await page.mouse.click(p.x, p.y);
  await expect.poll(async () => (await things(page)).length).toBe(t0.length + 1);
  const placed = (await things(page)).find((t) => !t0.some((u) => u.id === t.id))!;
  expect([Math.floor(placed.x), Math.floor(placed.y)]).toEqual([6, 8]);

  // 4. Moved in 3D (picked up with a click, put down with a click): the same object, somewhere else, on the map too.
  p = await at(page, placed.x, placed.y, 1);
  await expect.poll(async () => (await hover(page)).aim).toBe('object');
  await page.mouse.click(p.x, p.y);
  await expect(page.getByTestId('view3d-hand-name')).toContainText('Holding');
  // Turned with the arrow keys while holding it.
  await face(page, 185, -25);
  p = await at(page, 7.5, 10.5, 0);
  await page.mouse.click(p.x, p.y);
  await expect.poll(async () => (await things(page)).find((t) => t.id === placed.id)?.y).toBe(10.5);
  expect((await things(page)).length, 'moved, not copied').toBe(t0.length + 1);

  // 5. Moved on the map with Select (dragged from 7,10 to 10,7): the 3D view meets it there.
  await tool(page, 'select');
  await dragCells(page, [7, 10], [10, 7]);
  await expect.poll(async () => Math.floor((await things(page)).find((t) => t.id === placed.id)!.x)).toBe(10);
  expect((await things(page)).length, 'dragged on the map, not copied').toBe(t0.length + 1);
  await standIn(page, 0, 9, 9);
  await face(page, 295, -30);
  const moved = (await things(page)).find((t) => t.id === placed.id)!;
  await at(page, moved.x, moved.y, 1);
  await expect.poll(async () => (await hover(page)).aim, { message: 'moved on the map, met there in 3D' }).toBe('object');

  // 6. Deleted in 3D with the Eraser, then Ctrl+Z and Ctrl+Y with the pointer still over the 3D view: the picture follows.
  await standIn(page, 0, 9, 9);
  await face(page, 180, -35);
  await tool(page, 'erase');
  p = await at(page, 6.5, 9.99, 3);
  await expect.poll(async () => (await hover(page)).cell).toBe('0:6,9');
  before = await levelJson(page);
  await page.mouse.click(p.x, p.y);
  await expect.poll(async () => (await cellOn(page, 0, 6, 9)).kind).toBe('floor');
  const after = await levelJson(page);
  await page.keyboard.press('Control+z');
  await expect.poll(() => levelJson(page)).toBe(before);
  await page.mouse.move(p.x + 2, p.y);
  await page.mouse.move(p.x, p.y);
  await expect.poll(async () => (await hover(page)).cell, { message: 'undone: the wall is back in 3D' }).toBe('0:6,9');
  // A click right after the undo takes that wall (never what was behind it).
  await page.mouse.click(p.x, p.y);
  await expect.poll(() => levelJson(page)).toBe(after);
  await page.keyboard.press('Control+z');
  await expect.poll(() => levelJson(page)).toBe(before);
  await page.keyboard.press('Control+y');
  await expect.poll(() => levelJson(page)).toBe(after);

  // 7. Another floor: Floor 2 (its + button), a room on it on the map, a zombie up there; back to editing the
  //    ground floor; in 3D, select the zombie on Floor 2 and press Delete: it goes, nothing on the ground floor does.
  await page.getByTestId('floor-add-top').click();
  await page.getByTestId('floor-1').click();
  await tool(page, 'room');
  await dragCells(page, [4, 4], [11, 11]);
  await page.evaluate(() => window.sfm.placeThing(9, 9, 'enemy_zombie'));
  const up = (await things(page)).find((t) => t.f === 1)!;
  const ground = (await things(page)).filter((t) => t.f === 0);
  await standIn(page, 1, 6, 6);
  await page.getByTestId('floor-0').click();
  await face(page, 45, -20);
  await tool(page, 'select');
  p = await at(page, 9.5, 9.5, (await page.evaluate(() => window.sfm.floors()[1].elevation)) + 3);
  await expect.poll(async () => (await hover(page)).aim).toBe('object');
  await page.mouse.click(p.x, p.y);
  await page.keyboard.press('Delete');
  await expect.poll(async () => (await things(page)).some((t) => t.id === up.id), { message: 'the zombie on Floor 2 went' }).toBe(false);
  expect(
    (await things(page)).filter((t) => t.f === 0),
    'nothing on the ground floor went',
  ).toEqual(ground);

  // 8. Views switched over and over (buttons and the 3 key): the map is the same, nothing doubled or lost.
  const settled = await levelJson(page);
  for (let k = 0; k < 4; k++) {
    for (const v of ['map', 'split', '3d'] as const) await page.getByTestId(`view-mode-${v}`).click();
    await page.mouse.move(5, 300);
    await page.keyboard.press('3');
  }
  expect(await levelJson(page)).toBe(settled);
  expect(errors).toEqual([]);
});

test('§C: a click that wobbles selects without moving; a select-drag moves without copying; stairs and their opening seen from below and above', async ({
  page,
}) => {
  test.setTimeout(180_000);
  const errors = collectErrors(page);
  await twoRooms(page, 'Look');
  await page.evaluate(() => window.sfm.placeThing(7, 7, 'enemy_zombie'));
  await page.getByTestId('view-mode-3d').click();
  await standIn(page, 0, 9, 9);
  await face(page, 205, -25);
  await tool(page, 'select');
  const z0 = (await things(page)).find((t) => t.type === 'enemy_zombie')!;

  // A click with a 3-pixel wobble between press and release: selected, not moved.
  const p = await at(page, z0.x, z0.y, 3);
  await expect.poll(async () => (await hover(page)).aim).toBe('object');
  await page.mouse.down();
  await page.mouse.move(p.x + 2, p.y + 2);
  await page.mouse.move(p.x + 3, p.y + 1);
  await page.mouse.up();
  const z1 = (await things(page)).find((t) => t.id === z0.id)!;
  expect({ x: z1.x, y: z1.y }, 'a wobbly click does not move it').toEqual({ x: z0.x, y: z0.y });
  // Selected: its cyan box stays with the pointer off the view.
  const strip = (await page.locator('.tool-btn[data-tool="select"]').boundingBox())!;
  await page.mouse.move(strip.x + strip.width / 2, strip.y + strip.height / 2);
  await expect.poll(() => cyan(page), { message: 'selected (cyan)' }).toBeGreaterThan(40);

  // A real drag with Select: moved, one zombie still.
  const q = await at(page, z0.x, z0.y, 3);
  const to = await page.evaluate(() => window.sfm.view.screenPoint(6.5, 9.5, 0));
  await page.mouse.move(q.x, q.y);
  await page.mouse.down();
  await page.mouse.move(to!.x, to!.y, { steps: 12 });
  await page.mouse.up();
  const zs = (await things(page)).filter((t) => t.type === 'enemy_zombie');
  expect(zs.length, 'moved, not copied').toBe(1);
  expect(zs[0].x === z0.x && zs[0].y === z0.y, `dragged somewhere (${JSON.stringify(zs[0])})`).toBe(false);

  // Stairs to Floor 2, then looked at from below (under the opening) and from above (into it).
  await page.evaluate(() => {
    const sfm = window.sfm;
    sfm.addFloor('top');
    sfm.createRoom(4, 4, 8, 8);
    sfm.switchFloor(0);
    sfm.createStairs({ x: 5, y: 10 }, { x: 5, y: 5 }, { direction: 'next-floor' });
  });
  const st = await page.evaluate(() => {
    const [g, u] = window.sfm.getLevel()!.floors;
    const k = (i: number) => [i % g.width, Math.floor(i / g.width)];
    return {
      raised: g.cells.flatMap((c, i) => (c.floorHeight > 0 && c.kind === 'floor' ? [k(i)] : [])),
      open: u.cells.flatMap((c, i) => (c.kind === 'floor' && c.floor === 'open' ? [k(i)] : [])),
      e: u.elevation,
    };
  });
  expect(st.raised.length).toBeGreaterThan(2);
  expect(st.open.length).toBeGreaterThan(0);
  // From below, at the foot of the stairs looking up into the opening: the pointer passes through it to Floor 2
  // (its ceiling), never to a ceiling that is not there.
  await standIn(page, 0, 7, 10);
  const [ox, oy] = st.open[Math.floor(st.open.length / 2)];
  await face(page, 225, 35);
  await at(page, ox + 0.5, oy + 0.5, st.e + 0.01);
  await page.waitForTimeout(200);
  const below = await hover(page);
  await page.screenshot({ path: test.info().outputPath('opening-from-below.png') });
  expect(below.cell, `from below, through the opening (${JSON.stringify(below)})`).not.toBe(`0:${ox},${oy}`);
  // From above, on Floor 2 beside the opening, looking down into it: the stairs below are met (floor 0).
  await standIn(page, 1, 7, 7);
  await face(page, 205, -25);
  await at(page, ox + 0.5, oy + 0.5, st.e);
  await page.waitForTimeout(200);
  const above = await hover(page);
  await page.screenshot({ path: test.info().outputPath('opening-from-above.png') });
  expect(above.cell.startsWith('0:'), `from above, into the opening, the stairs below (${JSON.stringify(above)})`).toBe(true);
  expect(errors).toEqual([]);
});
