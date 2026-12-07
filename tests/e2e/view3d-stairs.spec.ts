/**
 * The owner's spec 7, §13: stairs built in the 3D view. A drag with the Stairs tool in 3D shows what it will
 * make as it goes (how many steps, to which floor, and the opening it cuts in the floor above); let go, the
 * stairs join the two floors. Selected with one click and deleted, they leave nothing behind (the opening above
 * closes); Ctrl+Z brings them back exactly; saved and opened again they are the same; and in Playtest the
 * player walks up them and back down. Real mouse and keys; sfm only lays out the rooms and the camera.
 *
 * Then §13A/F: built stairs changed in 3D (turned 90°, moved by dragging them, made wider, sent to another
 * height and back up to Floor 2): after each change nothing of the old staircase is left (heights, the
 * opening above, its number, its risers), one Ctrl+Z puts it back, and it all survives save and reload.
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
    return { cell: w.dataset.cell ?? '', preview: w.dataset.preview ?? '', aim: w.dataset.aim ?? '', ok: w.dataset.previewOk !== '0' };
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

/** Every trace of stairs: raised cells, stair numbers and riser paint on the ground floor, openings on Floor 2. */
const traces = (page: Page) =>
  page.evaluate(() => {
    const [g, up] = window.sfm.getLevel()!.floors;
    const key = (i: number) => `${i % g.width},${Math.floor(i / g.width)}`;
    const on = (fl: typeof g, test: (c: (typeof g.cells)[number]) => boolean) => fl.cells.flatMap((c, i) => (test(c) ? [key(i)] : [])).sort();
    return {
      raised: on(g, (c) => c.kind === 'floor' && c.floorHeight !== 0),
      numbered: on(g, (c) => !!c.stairs),
      numbers: [...new Set(g.cells.map((c) => c.stairs ?? 0).filter((n) => n > 0))],
      risers: on(g, (c) => c.kind === 'floor' && c.wall === 'trim_step'),
      open: on(up, (c) => c.kind === 'floor' && c.floor === 'open'),
      heights: g.cells.map((c) => c.floorHeight),
    };
  });
/** The cells x0..x1 × y0..y1, as traces() names them. */
const box = (x0: number, x1: number, y0: number, y1: number) => {
  const out: string[] = [];
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) out.push(`${x},${y}`);
  return out.sort();
};
/** Only the staircase at `cells` is on the map, with its number; Floor 2 is opened over it only (when it goes up). */
async function onlyStairsAt(page: Page, cells: string[], number: number, opens: boolean) {
  await expect.poll(async () => (await traces(page)).raised).toEqual(cells);
  const t = await traces(page);
  expect(t.numbered, 'no old stair numbers left').toEqual(cells);
  expect(t.numbers, 'the staircase keeps its number').toEqual([number]);
  expect(t.risers, 'no old riser paint left').toEqual(cells);
  for (const k of t.open) expect(cells, 'no opening left over the old stairs').toContain(k);
  expect(t.open.length > 0).toBe(opens);
  return t;
}
/** One Ctrl+Z puts the map back as it was before the change; Ctrl+Y does the change again. */
async function undoRedo(page: Page, before: string) {
  const after = await floors(page);
  expect(after).not.toBe(before);
  await page.keyboard.press('Control+z');
  await expect.poll(() => floors(page)).toBe(before);
  await page.keyboard.press('Control+y');
  await expect.poll(() => floors(page)).toBe(after);
}

test('built stairs changed in 3D: turned 90°, dragged to a new place (red where they would not fit), made wider, sent to height 6 and back up; nothing of the old stairs left, one undo each, saved and walked', async ({
  page,
}) => {
  test.setTimeout(240_000);
  const errors = collectErrors(page);
  await setup(page);
  await page.locator('.tool-btn[data-tool="stairs"]').click();
  await page.evaluate((c) => window.sfm.view.setCamera(c), LOOK);
  const a = await screen(page, 6.5, 16.5);
  const b = await screen(page, 6.5, 7.5);
  await page.mouse.move(a.x, a.y);
  await expect.poll(async () => (await wrapData(page)).cell).toBe('0:6,16');
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 14 });
  await expect.poll(async () => (await wrapData(page)).preview).toMatch(/^10 steps up to Floor 2/);
  await page.mouse.up();
  const number = (await traces(page)).numbers[0];
  await onlyStairsAt(page, box(6, 6, 7, 16), number, true);

  // Selected with one click on a step: Properties has the stair controls.
  await page.locator('.tool-btn[data-tool="select"]').click();
  let p = await screen(page, 6.5, 12.5, 4);
  await page.mouse.move(p.x + 2, p.y);
  await page.mouse.move(p.x, p.y);
  await expect.poll(async () => (await wrapData(page)).cell).toBe('0:6,12');
  await page.mouse.click(p.x, p.y);
  const edit = page.getByTestId('stairs-edit');
  await expect(edit).toContainText('1 wide, 10 long, climbing north');

  // ---- Turn 90° right: about the bottom stair, now climbing east along y 16.
  let before = await floors(page);
  await page.getByTestId('stairs-turn-right').click();
  await onlyStairsAt(page, box(6, 15, 16, 16), number, true);
  await expect(edit).toContainText('1 wide, 10 long, climbing east');
  await undoRedo(page, before);

  // ---- Wider is refused here (the room's wall is beside them), and says so before anything is clicked.
  await expect(page.getByTestId('stairs-width-more')).toBeDisabled();
  await expect(page.getByTestId('stairs-width-more')).toHaveAttribute('data-tip', 'A wall is in the way at 6, 17.');

  // ---- Moved by dragging them in 3D with Select: red over the wall, green two cells north; let go there.
  // From inside the room (camera heights are in height steps: the room is 8 high), looking south at them;
  // pressed on their second stair, the drag follows that stair's height.
  await page.evaluate(() => window.sfm.view.setCamera({ x: 7.5, y: 10.5, z: 6.5, yaw: 90, pitch: -15 }));
  const h = (await traces(page)).heights[16 * 48 + 7];
  p = await screen(page, 7.5, 16.5, h);
  await page.mouse.move(p.x + 2, p.y);
  await page.mouse.move(p.x, p.y);
  await expect.poll(async () => (await wrapData(page)).cell).toBe('0:7,16');
  before = await floors(page);
  await page.mouse.down();
  const south = await screen(page, 7.5, 17.5, h);
  await page.mouse.move(south.x, south.y, { steps: 6 });
  await expect.poll(async () => wrapData(page)).toMatchObject({ preview: "Can't move them there: A wall is in the way at 6, 17.", ok: false });
  await page.screenshot({ path: test.info().outputPath('move-refused.png') });
  const north = await screen(page, 7.5, 14.5, h);
  await page.mouse.move(north.x, north.y, { steps: 10 });
  await expect.poll(async () => wrapData(page)).toMatchObject({ preview: 'Move stairs 2 north (still climbing east)', ok: true });
  await page.screenshot({ path: test.info().outputPath('move-preview.png') });
  await page.mouse.up();
  await onlyStairsAt(page, box(6, 15, 14, 14), number, true);
  await undoRedo(page, before);

  // ---- Wider now: two lanes (y 14 and 15).
  await expect(edit).toContainText('1 wide, 10 long, climbing east');
  before = await floors(page);
  await page.getByTestId('stairs-width-more').click();
  await onlyStairsAt(page, box(6, 15, 14, 15), number, true);
  await expect(edit).toContainText('2 wide, 10 long, climbing east');
  await undoRedo(page, before);

  // ---- Goes to height 6: six stairs; then back up to Floor 2 on those six (steeper, still climbable).
  before = await floors(page);
  await page.getByTestId('stairs-goes').selectOption('6');
  await onlyStairsAt(page, box(6, 11, 14, 15), number, true);
  expect((await traces(page)).heights[14 * 48 + 11]).toBe(6);
  await undoRedo(page, before);
  before = await floors(page);
  await page.getByTestId('stairs-goes').selectOption('above');
  await onlyStairsAt(page, box(6, 11, 14, 15), number, true);
  const hs = (await traces(page)).heights;
  const climb = [5, 6, 7, 8, 9, 10, 11].map((x) => hs[14 * 48 + x]);
  expect(climb.at(-1)).toBe(10);
  for (let k = 1; k < climb.length; k++) expect(climb[k] - climb[k - 1]).toBeGreaterThanOrEqual(1);
  for (let k = 1; k < climb.length; k++) expect(climb[k] - climb[k - 1]).toBeLessThanOrEqual(2);
  await expect(edit).toContainText('2 wide, 6 long, climbing east');
  await undoRedo(page, before);

  // ---- The right-click menu on a step: Turn stairs 90° left (now climbing north); one Ctrl+Z turns them back.
  await page.evaluate(() => window.sfm.view.setCamera({ x: 7.5, y: 10.5, z: 6.5, yaw: 90, pitch: -15 }));
  const hm = (await traces(page)).heights[14 * 48 + 7];
  const m = await screen(page, 7.5, 14.5, hm);
  await page.mouse.move(m.x + 2, m.y);
  await page.mouse.move(m.x, m.y);
  await expect.poll(async () => (await wrapData(page)).cell).toBe('0:7,14');
  before = await floors(page);
  await page.mouse.click(m.x, m.y, { button: 'right' });
  await page.locator('.context-menu').getByRole('menuitem', { name: 'Turn stairs 90° left' }).click();
  await onlyStairsAt(page, box(6, 7, 9, 14), number, true);
  await page.keyboard.press('Control+z');
  await expect.poll(() => floors(page)).toBe(before);
  await page.mouse.move(5, 5);
  await page.evaluate(() => window.sfm.view.setCamera({ x: 13.5, y: 16.6, z: 0.7, yaw: 200, pitch: 12 }));
  await page.waitForTimeout(400);
  await page.screenshot({ path: test.info().outputPath('changed-stairs.png') });

  // ---- Saved and opened again: the same.
  const final = await floors(page);
  await page.keyboard.press('Control+s');
  await expect(page.getByTestId('save-status')).toHaveText('All changes saved', { timeout: 30_000 });
  await page.reload();
  await expect(page.getByTestId('editor')).toBeVisible({ timeout: 30_000 });
  expect(await floors(page)).toBe(final);

  // ---- Playtest: up them onto Floor 2, and back down.
  await page.getByTestId('play-button').click();
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0), { timeout: 30_000 }).toBeGreaterThan(5);
  const up = await walk(page, [5, 14], 0, 0, 5);
  expect(up.floor, `walked up onto Floor 2 (${JSON.stringify(up)})`).toBe(1);
  const down = await walk(page, [13, 15], 1, 180, 5);
  expect(down.floor, `walked back down (${JSON.stringify(down)})`).toBe(0);
  await page.evaluate(() => window.sfm.play.stop());
  await expect(page.getByTestId('editor')).toBeVisible();
  expect(errors).toEqual([]);
});
