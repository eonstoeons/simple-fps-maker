/**
 * DEVQA: the owner's foundational editor bugs, reproduced on the current build with the real mouse.
 *
 * Q3D-5: from Floor 2, the cell over the top stair of stairs from the ground floor. The top stair is level with Floor 2's
 * floor. What does the 3D view say is there, and what does the Eraser and Select + Delete do to it?
 * Also: after that, Undo and Redo keep the map and the 3D view in agreement (2D/3D sync).
 *
 * sfm only builds the starting rooms and stairs (as a script would) and reads the map back; the pointing, clicking and
 * keys are real.
 */
import { expect, test, type Page } from '@playwright/test';
import { collectErrors } from './helpers';
import { HEIGHT_STEPS_PER_WALL } from '../../src/project/types';

const tool = (page: Page, id: string) => page.locator(`.tool-btn[data-tool="${id}"]`).click();
const hover = (page: Page) =>
  page.evaluate(() => {
    const w = document.querySelector('[data-testid="view3d-wrap"]') as HTMLElement;
    return { aim: w.dataset.aim ?? '', cell: w.dataset.cell ?? '', does: w.dataset.does ?? '' };
  });

/** Ground-floor stairs (raised floor cells) and Floor 2's cell kinds where they are. */
const read = (page: Page) =>
  page.evaluate(() => {
    const [g, up] = window.sfm.getLevel()!.floors;
    const key = (i: number) => `${i % g.width},${Math.floor(i / g.width)}`;
    const raised = g.cells.flatMap((c, i) => (c.kind === 'floor' && c.floorHeight > 0 ? [{ at: key(i), h: c.floorHeight }] : []));
    const over = raised.map((r) => {
      const [x, y] = r.at.split(',').map(Number);
      const c = up.cells[y * up.width + x];
      return { at: r.at, h: r.h, upKind: c.kind, upFloor: c.kind === 'floor' ? c.floor : null };
    });
    return { over, rise: up.elevation - g.elevation, sig: JSON.stringify([g.cells, up.cells]) };
  });

async function setup(page: Page) {
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await page.getByTestId('new-project').click();
  await page.getByTestId('project-name-input').fill('DEVQA stairs');
  await page.getByTestId('template-empty').click();
  await page.getByTestId('create-project').click();
  await expect(page.getByTestId('editor')).toBeVisible();
  const ok = await page.evaluate(() => {
    const s = window.sfm;
    s.createRoom(2, 2, 14, 10);
    s.placePlayerStart(14, 10);
    const f = s.addFloor('top');
    s.createRoom(2, 2, 14, 10);
    s.switchFloor(0);
    return { f };
  });
  expect(ok.f).toBeTruthy();
}

async function to3dOn(page: Page, floor: number) {
  await page.getByTestId(`floor-${floor}`).click();
  await page.getByTestId('view-mode-3d').click();
  await expect(page.getByTestId('view3d-canvas')).toBeVisible();
}

test('Q3D-5: from Floor 2, the cell over the top stair: what the 3D view says, and what Eraser and Delete do', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  await setup(page);
  // Stairs on the ground floor, climbing to Floor 2 (west to east along row 6), opening Floor 2 over them.
  await page.getByTestId('floor-0').click();
  const built = await page.evaluate(() => window.sfm.createStairs({ x: 4, y: 6 }, { x: 12, y: 6 }, { direction: 'next-floor' }));
  expect(built, await page.evaluate(() => window.sfm.lastError()?.message ?? '')).toBe(true);
  const before = await read(page);
  const top = before.over.reduce((a, b) => (b.h > a.h ? b : a));
  const [tx, ty] = top.at.split(',').map(Number);
  test.info().annotations.push({ type: 'stairs', description: JSON.stringify(before.over) });
  test.info().annotations.push({ type: 'top stair', description: `${top.at} h=${top.h} rise=${before.rise}; Floor 2 there: ${top.upKind}/${top.upFloor}` });

  // From Floor 2, standing beyond the stairs' top and looking down at that cell.
  await to3dOn(page, 1);
  // DQA-40: aimed at the cell, so it is in the middle of the picture whatever the canvas's shape. At pitch -50 it sat about
  // 38 degrees above the middle (5 height steps up over 3 cells), in sight only on a canvas about as tall as it is wide.
  const pitch = (-Math.atan2(5 / HEIGHT_STEPS_PER_WALL, 3) * 180) / Math.PI;
  await page.evaluate(([x, y, z, pitch]) => window.sfm.view.setCamera({ x: x + 0.5, y: y + 3.5, z: z + 5, yaw: 270, pitch }), [tx, ty, before.rise, pitch] as const);
  await tool(page, 'erase');
  const p = (await page.evaluate(([x, y, z]) => window.sfm.view.screenPoint(x, y, z), [tx + 0.5, ty + 0.5, before.rise] as const))!;
  expect(p, 'the top stair cell is in sight').not.toBeNull();
  await page.mouse.move(p.x - 3, p.y);
  await page.mouse.move(p.x, p.y);
  await expect.poll(async () => (await hover(page)).cell).not.toBe('');
  const hv = await hover(page);
  test.info().annotations.push({ type: 'eraser hover', description: JSON.stringify(hv) });
  await page.screenshot({ path: test.info().outputPath('q3d5-hover.png') });

  // What one Eraser click there does.
  await page.mouse.click(p.x, p.y);
  await page.waitForTimeout(300);
  const after = await read(page);
  const stairsLeft = after.over.length;
  test
    .info()
    .annotations.push({
      type: 'after one eraser click',
      description: `stairs cells ${before.over.length} -> ${stairsLeft}; Floor 2 there: ${JSON.stringify(after.over.find((o) => o.at === top.at) ?? null)}`,
    });

  // Undo brings it all back, and the 3D view agrees (hovering the same spot says the same as before).
  await page.keyboard.press('Control+z');
  await expect.poll(async () => (await read(page)).sig).toBe(before.sig);
  await page.mouse.move(p.x - 3, p.y);
  await page.mouse.move(p.x, p.y);
  await expect.poll(async () => (await hover(page)).does).toBe(hv.does);
  // Redo: the same change again, and the 3D view follows.
  await page.keyboard.press('Control+y');
  await expect.poll(async () => (await read(page)).sig).toBe(after.sig);
  await page.keyboard.press('Control+z');
  await expect.poll(async () => (await read(page)).sig).toBe(before.sig);

  // Select + Delete at the same spot.
  await tool(page, 'select');
  await page.mouse.move(p.x - 3, p.y);
  await page.mouse.move(p.x, p.y);
  await page.mouse.click(p.x, p.y);
  await page.waitForTimeout(200);
  const sel = await hover(page);
  await page.keyboard.press('Delete');
  await page.waitForTimeout(300);
  const afterDel = await read(page);
  test.info().annotations.push({
    type: 'select + delete',
    description: `hover ${JSON.stringify(sel)}; stairs cells ${before.over.length} -> ${afterDel.over.length}; Floor 2 there: ${JSON.stringify(afterDel.over.find((o) => o.at === top.at) ?? null)}`,
  });
  expect(errors, 'no page errors').toEqual([]);

  // The owner's expectation (spec 7, bug A): pointing at Floor 2's own floor from Floor 2 means Floor 2's floor, not the
  // staircase on the floor below. This is the bug's check: it fails while Q3D-5 is open.
  const floor2Solid = top.upKind === 'floor' && top.upFloor !== 'open';
  test.info().annotations.push({ type: 'Floor 2 solid over top stair', description: String(floor2Solid) });
  for (const a of test.info().annotations) console.log(`[DQA] ${a.type}: ${a.description}`);
  if (floor2Solid) {
    expect(hv.cell, 'from Floor 2, the solid floor over the top stair is Floor 2s').toBe(`1:${tx},${ty}`);
    expect(stairsLeft, 'one Eraser click on Floor 2s floor leaves the staircase').toBe(before.over.length);
  } else {
    expect(hv.does, 'Floor 2 is open over the top stair: the stairs are what is seen').toMatch(/stairs/i);
  }
});
