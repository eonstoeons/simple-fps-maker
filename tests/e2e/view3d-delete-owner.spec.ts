/**
 * The owner's third report about deleting in 3D (build 2892f05): "the 3d one can place walls but sucks at
 * removing stuff ... you click on it and it still wont delete it and if it does it replaces it with another
 * wall that you cant delete and have to go back to 2d to delete".
 *
 * Done the owner's way: the view buttons, a tool from the tool strip, real clicks, real keys and the
 * right-click menu. sfm only builds the rooms and puts the camera where the test can see what it clicks.
 *
 * Root causes found (each one is checked below):
 *   1. After a change the 3D picture was drawn again only a moment later (200 ms, up to 2 s on a big map). A
 *      second click in that moment met the old wall, now floor, and the Eraser took the floor to empty space.
 *   2. Empty space is drawn as a wall in 3D (the game's player cannot pass it), but the 3D pointer went
 *      straight through it: it could not be hovered, selected or deleted, and the hover went to whatever
 *      was behind it (a click there deleted that instead).
 *   3. Select + Delete and the right-click menu's Erase used the map's rule (a wall becomes empty space), so
 *      in 3D a deleted wall stayed a "wall".
 *   4. In Map + 3D the tools did nothing in the 3D half until a separate Build switch was found.
 * Now: one rule deletes in 3D (build.ts deleteSelection, map/peel.ts view '3d'), the picture is drawn again
 * at once, the edge of the level is met by the pointer and, while building, has a look of its own (never a
 * wall's) and says "Edge of the level: nothing here to delete".
 */
import { expect, test, type Page } from '@playwright/test';
import { collectErrors } from './helpers';

type Cam = { x: number; y: number; z: number; yaw: number; pitch: number };
type Spot = [number, number, number];
type Mode = '3d' | 'split';
type How = 'eraser' | 'select' | 'menu';
const EDGE = 'Edge of the level: nothing here to delete';

let E2 = 12; // Floor 2's height (height steps), read at setup.

async function setup(page: Page, mode: Mode) {
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await page.getByTestId('new-project').click();
  await page.getByTestId('project-name-input').fill('Delete in 3D');
  await page.getByTestId('template-empty').click();
  await page.getByTestId('create-project').click();
  await expect(page.getByTestId('editor')).toBeVisible();
  E2 = await page.evaluate(() => {
    const sfm = window.sfm;
    // Room A (inside x 5..10, y 5..10) and room B open to the sky (x 12..17), sharing the wall at x 11; a door in it.
    sfm.createRoom(4, 4, 8, 8, { wall: 'wall_brick' });
    sfm.createRoom(11, 4, 8, 8, { wall: 'wall_brick', ceiling: 'sky' });
    sfm.placeDoor(11, 6);
    sfm.placePlayerStart(16, 10);
    sfm.placeThing(6, 9, 'enemy_zombie');
    sfm.placeThing(8, 6, 'pickup_medkit');
    sfm.placeThing(15, 7, 'pickup_armor');
    // Floor 2 over room A, split in two by a wall at x 8.
    sfm.addFloor('top');
    sfm.createRoom(4, 4, 8, 8, { wall: 'wall_steel_painted' });
    sfm.paint(
      [5, 6, 7, 8, 9, 10].map((y) => ({ x: 8, y })),
      'wall',
      'wall_steel_painted',
    );
    const e = sfm.floors()[1].elevation;
    sfm.switchFloor(0);
    return e;
  });
  await page.getByTestId(`view-mode-${mode}`).click();
  await expect.poll(() => page.evaluate(() => window.sfm.view.sample()?.builds ?? 0)).toBeGreaterThan(0);
}

const pickTool = (page: Page, id: string) => page.locator(`.tool-btn[data-tool="${id}"]`).click();

/** The camera somewhere (setup), and the mouse on a spot of the map as the 3D view shows it. */
async function pointAt(page: Page, cam: Cam, [x, y, z]: Spot) {
  await page.evaluate((c) => window.sfm.view.setCamera(c), cam);
  const p = await page.evaluate(([x, y, z]) => window.sfm.view.screenPoint(x, y, z), [x, y, z] as const);
  expect(p, `${x}, ${y}, ${z} is in sight`).not.toBeNull();
  await page.mouse.move(p!.x - 3, p!.y);
  await page.mouse.move(p!.x, p!.y);
  return p!;
}

/** What the 3D view says the pointer is on. */
const hover = (page: Page) =>
  page.evaluate(() => {
    const w = document.querySelector('[data-testid="view3d-wrap"]') as HTMLElement;
    return { aim: w.dataset.aim ?? '', cell: w.dataset.cell ?? '', does: w.dataset.does ?? '', edge: w.dataset.edge === '1' };
  });
const level = (page: Page) => page.evaluate(() => JSON.stringify(window.sfm.getLevel()!.floors.map((f) => ({ cells: f.cells, things: f.things }))));
const thingIds = (page: Page) => page.evaluate(() => window.sfm.getLevel()!.floors.flatMap((f) => f.things.map((t) => t.type)));
const cellOn = (page: Page, f: number, x: number, y: number) =>
  page.evaluate(
    ([f, x, y]) => {
      const fl = window.sfm.getLevel()!.floors[f];
      return fl.cells[y * fl.width + x];
    },
    [f, x, y] as const,
  );

/**
 * Nothing that looks solid and cannot be selected: what the pointer is on at that pixel is a real wall
 * (deletable), a door, a floor, an object, or the edge of the level (its own look, and its words).
 */
async function noStuckWall(page: Page, at: { x: number; y: number }) {
  await page.mouse.move(at.x + 2, at.y);
  await page.mouse.move(at.x, at.y);
  // The picture is drawn again as the pointer moves: wait for what it says now to be a real thing.
  const verdict = async () => {
    const h = await hover(page);
    if (!h.aim) return 'nothing yet';
    if (h.aim !== 'wall' || h.edge) return 'ok';
    const [f, xy] = h.cell.split(':');
    const [x, y] = xy.split(',').map(Number);
    const c = await cellOn(page, Number(f), x, y);
    return c.kind === 'wall' || !!c.door || !!(c as { window?: unknown }).window ? 'ok' : `the face at ${h.cell} is ${c.kind}, drawn as a wall`;
  };
  await expect.poll(verdict, { message: 'what the pointer is on is a real wall, a door, a floor, an object or the edge of the level' }).toBe('ok');
  return hover(page);
}

/** Delete what is at p the way asked, from the tool strip and the keyboard or the menu. */
async function del(page: Page, how: How, p: { x: number; y: number }, menuItem: RegExp) {
  if (how === 'eraser') {
    await pickTool(page, 'erase');
    await page.mouse.move(p.x + 1, p.y);
    await page.mouse.move(p.x, p.y);
    await page.mouse.click(p.x, p.y);
  } else if (how === 'select') {
    await pickTool(page, 'select');
    await page.mouse.move(p.x + 1, p.y);
    await page.mouse.move(p.x, p.y);
    await page.mouse.click(p.x, p.y);
    await page.keyboard.press('Delete');
  } else {
    await pickTool(page, 'select');
    await page.mouse.move(p.x + 1, p.y);
    await page.mouse.move(p.x, p.y);
    await page.mouse.click(p.x, p.y, { button: 'right' });
    const menu = page.locator('.context-menu');
    await expect(menu).toBeVisible();
    await menu.getByRole('menuitem', { name: menuItem }).click();
    await expect(menu).toHaveCount(0);
  }
}

/** Ctrl+Z puts back exactly what was there (one step), and Ctrl+Y takes it away again. */
async function undoRedo(page: Page, before: string, after: string) {
  await page.keyboard.press('Control+z');
  await expect.poll(() => level(page)).toBe(before);
  await page.keyboard.press('Control+y');
  await expect.poll(() => level(page)).toBe(after);
}

const NORTH = 270;
const deg = (a: number) => a;

for (const mode of ['3d', 'split'] as const)
  for (const how of ['eraser', 'select', 'menu'] as const)
    test(`${mode === '3d' ? '3D' : 'Map + 3D'}, ${how === 'eraser' ? 'the Eraser' : how === 'select' ? 'Select + Delete' : 'right-click → Delete'}: a zombie, a medkit, a door, an inner wall, an outer wall, a wall on Floor 2, and something far off seen steeply`, async ({
      page,
    }) => {
      test.setTimeout(150_000);
      const errors = collectErrors(page);
      await setup(page, mode);
      // A tool picked in the strip works in the 3D half at once (no Build switch to find).
      await pickTool(page, how === 'eraser' ? 'erase' : 'select');
      await expect(page.getByTestId('view3d-build')).toHaveAttribute('aria-pressed', 'true');
      const shot = (name: string) => page.screenshot({ path: test.info().outputPath(`${mode}-${how}-${name}.png`) });

      // 1. The zombie.
      let before = await level(page);
      let p = await pointAt(page, { x: 9.5, y: 6.5, z: 5, yaw: deg(135), pitch: -10 }, [6.5, 9.5, 3]);
      await expect.poll(async () => (await hover(page)).aim).toBe('object');
      await del(page, how, p, /^Delete zombie/);
      await expect.poll(() => thingIds(page)).not.toContain('enemy_zombie');
      let after = await level(page);
      await noStuckWall(page, p);
      await undoRedo(page, before, after);

      // 2. The medkit.
      before = after;
      p = await pointAt(page, { x: 5.5, y: 5.5, z: 6, yaw: deg(18), pitch: -20 }, [8.5, 6.5, 0.6]);
      await expect.poll(async () => (await hover(page)).aim).toBe('object');
      await del(page, how, p, /^Delete large medkit/);
      await expect.poll(() => thingIds(page)).not.toContain('pickup_medkit');
      after = await level(page);
      await noStuckWall(page, p);
      await undoRedo(page, before, after);

      // 3. The door in the wall between the rooms: a doorway is left (open floor), nothing else changes.
      before = after;
      p = await pointAt(page, { x: 8.5, y: 6.5, z: 5, yaw: 0, pitch: -5 }, [11.01, 6.5, 3]);
      await expect.poll(async () => (await hover(page)).cell).toBe('0:11,6');
      await del(page, how, p, /^Delete this door/);
      await expect.poll(async () => (await cellOn(page, 0, 11, 6)).door ?? null).toBeNull();
      expect((await cellOn(page, 0, 11, 6)).kind).toBe('floor');
      after = await level(page);
      await noStuckWall(page, p);
      await undoRedo(page, before, after);

      // 4. A wall between the two rooms: it opens up to floor, and room B shows through it.
      before = after;
      p = await pointAt(page, { x: 8.5, y: 9.5, z: 5, yaw: 0, pitch: -5 }, [11.01, 9.5, 3]);
      await expect.poll(async () => (await hover(page)).cell).toBe('0:11,9');
      await del(page, how, p, /^Delete this wall \(it opens up to floor\)/);
      await expect.poll(async () => (await cellOn(page, 0, 11, 9)).kind).toBe('floor');
      after = await level(page);
      const seen = await noStuckWall(page, p);
      expect(seen.cell, 'the pointer goes through the opening').not.toBe('0:11,9');
      await shot('inner-wall-opened');
      await undoRedo(page, before, after);

      // 5. An outer wall (empty space behind it): it becomes empty space too, nothing is built; the edge of the
      //    level shows there with its own look and words, and a click on it does nothing (and says so).
      before = after;
      p = await pointAt(page, { x: 8.5, y: 7.5, z: 5, yaw: 180, pitch: -5 }, [4.99, 7.5, 3]);
      await expect.poll(async () => (await hover(page)).cell).toBe('0:4,7');
      await del(page, how, p, /^Delete this outer wall/);
      await expect.poll(async () => (await cellOn(page, 0, 4, 7)).kind).toBe('empty');
      after = await level(page);
      expect(JSON.parse(after)[0].cells.filter((c: unknown, i: number) => JSON.stringify(c) !== JSON.stringify(JSON.parse(before)[0].cells[i])).length).toBe(1);
      const edge = await noStuckWall(page, p);
      expect(edge).toMatchObject({ aim: 'wall', edge: true });
      if (how !== 'menu') expect(edge.does).toBe(EDGE);
      await shot('outer-wall-edge');
      // A click on the edge: nothing changes, and it says why.
      if (how === 'eraser') await page.mouse.click(p.x, p.y);
      else {
        await page.mouse.click(p.x, p.y);
        await page.keyboard.press('Delete');
      }
      await expect(page.getByText(how === 'eraser' ? EDGE : /Nothing is selected/).first()).toBeVisible();
      expect(await level(page)).toBe(after);
      await undoRedo(page, before, after);

      // 6. A wall on Floor 2 (between its two rooms): it opens up, on Floor 2 only.
      before = after;
      p = await pointAt(page, { x: 6.5, y: 7.5, z: E2 + 5, yaw: 0, pitch: -5 }, [8.01, 7.5, E2 + 3]);
      await expect.poll(async () => (await hover(page)).cell).toBe('1:8,7');
      await del(page, how, p, /^Delete this wall \(it opens up to floor\)/);
      await expect.poll(async () => (await cellOn(page, 1, 8, 7)).kind).toBe('floor');
      expect((await cellOn(page, 0, 8, 7)).kind).toBe('floor');
      after = await level(page);
      await noStuckWall(page, p);
      await undoRedo(page, before, after);

      // 7. Far off and steep: the armour in room B (open to the sky), from high above and away to the south.
      before = after;
      p = await pointAt(page, { x: 15.5, y: 24, z: 70, yaw: NORTH, pitch: -55 }, [15.5, 7.5, 0.6]);
      await expect.poll(async () => (await hover(page)).aim).toBe('object');
      await del(page, how, p, /^Delete armor/);
      await expect.poll(() => thingIds(page)).not.toContain('pickup_armor');
      after = await level(page);
      await noStuckWall(page, p);
      await undoRedo(page, before, after);

      // Nothing else went: the player start and the other things are still there.
      expect(await thingIds(page)).toContain('player_start');
      expect(errors).toEqual([]);
    });

test('a click on a wall that was just opened meets what is there now (no second layer taken by a quick second click)', async ({ page }) => {
  const errors = collectErrors(page);
  await setup(page, '3d');
  await pickTool(page, 'erase');
  const p = await pointAt(page, { x: 8.5, y: 9.5, z: 5, yaw: 0, pitch: -5 }, [11.01, 9.5, 3]);
  await page.mouse.click(p.x, p.y);
  await page.waitForTimeout(60);
  await page.mouse.click(p.x, p.y);
  // The wall opened; the second click went through the opening to room B's far wall (a real wall), never to this cell's floor.
  await expect.poll(async () => (await cellOn(page, 0, 11, 9)).kind).toBe('floor');
  expect((await cellOn(page, 0, 11, 9)).kind).toBe('floor');
  expect(errors).toEqual([]);
});

test('Select in 3D: the selection stays shown when the pointer moves away, a click on nothing clears it, Esc clears it, Delete with nothing selected says how', async ({
  page,
}) => {
  const errors = collectErrors(page);
  await setup(page, '3d');
  await pickTool(page, 'select');
  const cyan = () =>
    page.evaluate(() => {
      const c = document.querySelector('[data-testid="view3d-overlay"]') as HTMLCanvasElement;
      const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
      let n = 0;
      for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 200 && d[i] < 110 && d[i + 1] > 170 && d[i + 2] > 220) n++;
      return n;
    });
  const p = await pointAt(page, { x: 9.5, y: 6.5, z: 5, yaw: 135, pitch: -10 }, [6.5, 9.5, 3]);
  await page.mouse.click(p.x, p.y);
  // Off the view: the zombie stays selected, shown in cyan.
  const strip = (await page.locator('.tool-btn[data-tool="select"]').boundingBox())!;
  await page.mouse.move(strip.x + strip.width / 2, strip.y + strip.height / 2);
  await expect.poll(cyan).toBeGreaterThan(40);
  // A click on the sky (nothing): the selection goes.
  await page.evaluate(() => window.sfm.view.setCamera({ x: 14.5, y: 7.5, z: 5, yaw: 0, pitch: 80 }));
  const box = (await page.getByTestId('view3d-canvas').boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + 40);
  await expect.poll(cyan).toBe(0);
  // Delete with nothing selected: nothing changes, and it says how.
  const before = await level(page);
  await page.keyboard.press('Delete');
  await expect(page.getByText(/Nothing is selected/).first()).toBeVisible();
  expect(await level(page)).toBe(before);
  // A wall selected shows as a block; Esc clears it.
  const q = await pointAt(page, { x: 8.5, y: 9.5, z: 5, yaw: 0, pitch: -5 }, [11.01, 9.5, 3]);
  await page.mouse.click(q.x, q.y);
  await page.mouse.move(strip.x + strip.width / 2, strip.y + strip.height / 2);
  await expect.poll(cyan).toBeGreaterThan(40);
  await page.mouse.move(q.x, q.y);
  await page.keyboard.press('Escape');
  await expect.poll(cyan).toBe(0);
  expect(errors).toEqual([]);
});
