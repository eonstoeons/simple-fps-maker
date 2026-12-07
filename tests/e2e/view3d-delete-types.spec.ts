/**
 * The owner's spec (3D select and delete, §8): every kind of object and every part of a map can be selected,
 * deselected and deleted in the 3D view with the mouse and the Delete key, and deleting never builds anything
 * in its place. sfm only lays the map out and puts the camera where the test can see; the clicks and keys are real.
 */
import { expect, test, type Page } from '@playwright/test';
import { collectErrors } from './helpers';

type Cam = { x: number; y: number; z: number; yaw: number; pitch: number };

async function newMap(page: Page) {
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await page.getByTestId('new-project').click();
  await page.getByTestId('project-name-input').fill('Every kind');
  await page.getByTestId('template-empty').click();
  await page.getByTestId('create-project').click();
  await expect(page.getByTestId('editor')).toBeVisible();
}

async function to3d(page: Page) {
  await page.getByTestId('view-mode-3d').click();
  await expect.poll(() => page.evaluate(() => window.sfm.view.sample()?.builds ?? 0)).toBeGreaterThan(0);
  await page.locator('.tool-btn[data-tool="select"]').click();
}

const hover = (page: Page) =>
  page.evaluate(() => {
    const w = document.querySelector('[data-testid="view3d-wrap"]') as HTMLElement;
    return { aim: w.dataset.aim ?? '', cell: w.dataset.cell ?? '', edge: w.dataset.edge === '1' };
  });

/** Look from cam, and find the object in cell (x, y) on the screen with the mouse (round where it should show). */
async function findObject(page: Page, cam: Cam, x: number, y: number, z: number): Promise<{ x: number; y: number } | null> {
  await page.evaluate((c) => window.sfm.view.setCamera(c), cam);
  const p = await page.evaluate(([x, y, z]) => window.sfm.view.screenPoint(x, y, z), [x + 0.5, y + 0.5, z] as const);
  if (!p) return null;
  for (const [dx, dy] of [
    [0, 0],
    [0, -8],
    [0, 8],
    [-8, 0],
    [8, 0],
    [0, -18],
    [0, 18],
    [0, -30],
  ]) {
    const q = { x: p.x + dx, y: p.y + dy };
    await page.mouse.move(q.x + 1, q.y);
    await page.mouse.move(q.x, q.y);
    try {
      await expect.poll(async () => (await hover(page)).aim, { timeout: 600 }).toBe('object');
    } catch {
      continue;
    }
    if ((await hover(page)).cell === `0:${x},${y}`) return q;
  }
  return null;
}

const things = (page: Page) => page.evaluate(() => window.sfm.getLevel()!.floors[0].things.map((t) => ({ id: t.id, type: t.type })));

test('every kind of object can be selected (and shows so), deselected with Esc, and deleted with Delete in 3D; nothing else changes', async ({ page }) => {
  test.setTimeout(400_000);
  const errors = collectErrors(page);
  await newMap(page);
  const placed = await page.evaluate(() => {
    const sfm = window.sfm;
    sfm.createRoom(1, 1, 46, 46, { ceiling: 'sky' });
    sfm.placePlayerStart(2, 44);
    const art = sfm.props()[0]?.id;
    const out: { id: string; type: string; x: number; y: number; wall: boolean }[] = [];
    const types = sfm
      .thingTypes()
      .map((t) => t.type as string)
      .filter((t) => t !== 'player_start');
    const creature = sfm.creatures()[0]?.id;
    if (creature && !types.includes(`enemy_${creature}`)) types.push(`enemy_${creature}`);
    // Wall objects along the north wall (y 2), the rest on a grid three cells apart.
    let wx = 3;
    let gx = 4;
    let gy = 6;
    for (const type of types) {
      const opts = type === 'decoration' ? { props: { art } } : {};
      let id = sfm.placeThing(wx, 2, type as never, { ...opts, angle: 270 });
      if (id && sfm.getLevel()!.floors[0].things.find((t) => t.id === id)!.y < 2.3) {
        out.push({ id, type, x: wx, y: 2, wall: true });
        wx += 3;
        continue;
      }
      if (id) sfm.removeThing(id);
      id = sfm.placeThing(gx, gy, type as never, opts);
      if (id) out.push({ id, type, x: gx, y: gy, wall: false });
      gx += 3;
      if (gx > 43) {
        gx = 4;
        gy += 3;
      }
    }
    return out;
  });
  expect(placed.length).toBeGreaterThan(30);
  await to3d(page);
  const strip = (await page.locator('.tool-btn[data-tool="select"]').boundingBox())!;
  const cyan = () =>
    page.evaluate(() => {
      const c = document.querySelector('[data-testid="view3d-overlay"]') as HTMLCanvasElement;
      const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
      let n = 0;
      for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 200 && d[i] < 110 && d[i + 1] > 170 && d[i + 2] > 220) n++;
      return n;
    });
  const failed: string[] = [];
  for (const t of placed) {
    const cam: Cam = t.wall ? { x: t.x + 0.5, y: 5.5, z: 5, yaw: 270, pitch: -5 } : { x: t.x + 0.5, y: t.y + 2.6, z: 7, yaw: 270, pitch: -40 };
    // Looking at it from the south, or else from the east (a big neighbour may stand in the way).
    const p =
      (await findObject(page, cam, t.x, t.y, t.wall ? 4 : 1)) ??
      (t.wall ? null : await findObject(page, { x: t.x + 2.7, y: t.y + 0.5, z: 7, yaw: 180, pitch: -40 }, t.x, t.y, 1));
    if (!p) {
      failed.push(`${t.type}: not found under the pointer`);
      continue;
    }
    const before = await things(page);
    await page.mouse.click(p.x, p.y);
    // Selected: shown in cyan, also with the pointer off the view; Esc deselects; a click selects again.
    await page.mouse.move(strip.x + strip.width / 2, strip.y + strip.height / 2);
    if ((await cyan()) < 20) failed.push(`${t.type}: no selection shown`);
    await page.keyboard.press('Escape');
    await expect.poll(cyan).toBe(0);
    await page.mouse.move(p.x + 1, p.y);
    await page.mouse.click(p.x, p.y);
    await page.keyboard.press('Delete');
    await expect.poll(async () => (await things(page)).length).toBe(before.length - 1);
    const after = await things(page);
    if (after.some((x) => x.id === t.id)) failed.push(`${t.type}: still there`);
    if (after.length !== before.length - 1 || before.filter((x) => x.id !== t.id).some((x) => !after.find((y) => y.id === x.id)))
      failed.push(`${t.type}: something else changed`);
  }
  expect(failed).toEqual([]);
  // Deleting the last object leaves the player start, which is never deleted (it says so).
  expect((await things(page)).map((t) => t.type)).toEqual(['player_start']);
  const p = await findObject(page, { x: 2.5, y: 44 + 2.6, z: 7, yaw: 270, pitch: -40 }, 2, 44, 0.3);
  expect(p).not.toBeNull();
  await page.mouse.click(p!.x, p!.y);
  await page.keyboard.press('Delete');
  await expect(page.getByText(/The map needs its player start/).first()).toBeVisible();
  expect((await things(page)).map((t) => t.type)).toEqual(['player_start']);
  expect(errors).toEqual([]);
});

test('every part of a map in 3D: a window, a lift, stairs, a ceiling and a floor, each selected and deleted by itself; Delete again does nothing; saved and opened again it stays so', async ({
  page,
}) => {
  test.setTimeout(200_000);
  const errors = collectErrors(page);
  await newMap(page);
  await page.evaluate(() => {
    const sfm = window.sfm;
    sfm.createRoom(4, 4, 14, 12);
    sfm.createRoom(4, 15, 14, 6);
    sfm.placePlayerStart(5, 14);
    // A window in the wall between the two rooms (y 15).
    if (sfm.placeWindow(10, 15, 'large') !== true) throw new Error(`no window: ${JSON.stringify(sfm.lastError())}`);
    sfm.setLift([{ x: 14, y: 12 }]);
    sfm.createStairs({ x: 6, y: 8 }, { x: 9, y: 8 }, { direction: 'up', width: 2 });
  });
  await to3d(page);
  const cell = (x: number, y: number) => page.evaluate(([x, y]) => window.sfm.getCell(x, y)!, [x, y] as const);
  const level = () => page.evaluate(() => JSON.stringify(window.sfm.getLevel()!.floors[0].cells));
  async function selectAt(cam: Cam, spot: [number, number, number], expectCell: string) {
    await page.evaluate((c) => window.sfm.view.setCamera(c), cam);
    const p = (await page.evaluate(([x, y, z]) => window.sfm.view.screenPoint(x, y, z), [spot[0], spot[1], spot[2]] as const))!;
    expect(p, `${spot.join(', ')} is in sight`).not.toBeNull();
    await page.mouse.move(p.x + 2, p.y);
    await page.mouse.move(p.x, p.y);
    await expect.poll(async () => (await hover(page)).cell).toBe(expectCell);
    await page.mouse.click(p.x, p.y);
    return p;
  }
  const changedCells = (a: string, b: string) => {
    const x = JSON.parse(a) as unknown[];
    const y = JSON.parse(b) as unknown[];
    return x.map((c, i) => (JSON.stringify(c) !== JSON.stringify(y[i]) ? i : -1)).filter((i) => i >= 0);
  };

  // The window: an opening is left, the wall cells beside it stay.
  let before = await level();
  await selectAt({ x: 10.5, y: 11.5, z: 5, yaw: 90, pitch: 0 }, [10.5, 14.99, 4], '0:10,15');
  await page.keyboard.press('Delete');
  await expect.poll(async () => !!(await cell(10, 15)).window).toBe(false);
  expect((await cell(10, 15)).kind).toBe('floor');
  expect(changedCells(before, await level())).toEqual([15 * 48 + 10]);

  // The lift: plain floor is left.
  before = await level();
  await selectAt({ x: 14.5, y: 14.2, z: 6.5, yaw: 270, pitch: -45 }, [14.5, 12.5, 0], '0:14,12');
  await page.keyboard.press('Delete');
  await expect.poll(async () => !!(await cell(14, 12)).lift).toBe(false);
  expect((await cell(14, 12)).kind).toBe('floor');
  expect(changedCells(before, await level())).toEqual([12 * 48 + 14]);

  // The stairs: one click selects the whole staircase; Delete flattens all of it, nothing else.
  before = await level();
  await selectAt({ x: 7.5, y: 12.5, z: 6.5, yaw: 270, pitch: -35 }, [7.5, 8.5, 2], '0:7,8');
  await page.keyboard.press('Delete');
  await expect.poll(async () => (await cell(7, 8)).floorHeight).toBe(0);
  for (const x of [6, 7, 8, 9]) for (const y of [8, 9]) expect((await cell(x, y)).floorHeight).toBe(0);

  // A ceiling (from below): the room opens to the sky there; its floor stays.
  before = await level();
  await selectAt({ x: 12.5, y: 11.5, z: 4, yaw: 270, pitch: 25 }, [12.5, 9.5, 8], '0:12,9');
  await page.keyboard.press('Delete');
  await expect.poll(async () => (await cell(12, 9)).ceiling).toBe('sky');
  expect((await cell(12, 9)).kind).toBe('floor');
  expect(changedCells(before, await level())).toEqual([9 * 48 + 12]);

  // A floor: it becomes empty space (the edge of the level), as on the map; nothing is built round it.
  before = await level();
  await selectAt({ x: 15.5, y: 9.5, z: 6.5, yaw: 270, pitch: -50 }, [15.5, 7.5, 0], '0:15,7');
  await page.keyboard.press('Delete');
  await expect.poll(async () => (await cell(15, 7)).kind).toBe('empty');
  expect(changedCells(before, await level())).toEqual([7 * 48 + 15]);
  // Pointing there now: the edge of the level, which a click cannot select.
  await page.evaluate(() => window.sfm.view.setCamera({ x: 15.5, y: 11.5, z: 5, yaw: 270, pitch: -10 }));
  const p = (await page.evaluate(() => window.sfm.view.screenPoint(15.5, 7.99, 3)))!;
  await page.mouse.move(p.x + 2, p.y);
  await page.mouse.move(p.x, p.y);
  await expect.poll(async () => (await hover(page)).edge).toBe(true);

  // Delete again with nothing selected: nothing changes, it says how.
  before = await level();
  await page.keyboard.press('Delete');
  await expect(page.getByText(/Nothing is selected/).first()).toBeVisible();
  expect(await level()).toBe(before);

  // Saved and opened again: all of it stays deleted.
  await page.keyboard.press('Control+s');
  await expect(page.getByTestId('save-status')).toHaveText('All changes saved', { timeout: 30_000 });
  await page.reload();
  await expect(page.getByTestId('editor')).toBeVisible({ timeout: 30_000 });
  expect(await level()).toBe(before);
  expect(errors).toEqual([]);
});
