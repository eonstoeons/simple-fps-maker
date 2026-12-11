/**
 * QA (Q3D): the owner's QA protocol, §E, step by step, the owner's way.
 *
 *   Build two connected rooms. Add a second floor. Create stairs connecting the floors. Remove the floor above
 *   the staircase. Modify the staircase dimensions. Move the staircase. Rebuild the surrounding floor. Save and
 *   reload. Export and play.
 *   "A staircase that looks correct but cannot be climbed is a failure. A staircase that can be climbed but has an
 *    incorrect floor opening is also a failure."
 *
 * Rooms with the Room tool and the door with the Door tool on the map; Floor 2 with its + button; stairs dragged
 * with the Stairs tool in 3D, changed in Properties and dragged with Select in 3D; floor removed with the Eraser in
 * 3D from Floor 2 and painted back with the Floor tool in 3D; Ctrl+S; the Export window; the exported page opened
 * from disk and walked with the W key. sfm only places the player start and reads the map back.
 */
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { cellPoint, collectErrors, dragCells, showCell } from './helpers';

const START = process.env.Q3D_URL ?? '/';
const tool = (page: Page, id: string) => page.locator(`.tool-btn[data-tool="${id}"]`).click();
const hover = (page: Page) =>
  page.evaluate(() => {
    const w = document.querySelector('[data-testid="view3d-wrap"]') as HTMLElement;
    return { aim: w.dataset.aim ?? '', cell: w.dataset.cell ?? '', does: w.dataset.does ?? '', preview: w.dataset.preview ?? '' };
  });
/** JSON with keys in order (a saved file may list an object's keys in another order: the same value). */
const canon = (v: unknown): string =>
  v && typeof v === 'object' && !Array.isArray(v)
    ? `{${Object.keys(v)
        .sort()
        .map((k) => `${k}:${canon((v as Record<string, unknown>)[k])}`)
        .join(',')}}`
    : JSON.stringify(v);
const floors = (page: Page) => page.evaluate(() => JSON.stringify(window.sfm.getLevel()!.floors.map((f) => f.cells)));

/** The stairs on the ground floor and the openings on Floor 2, and whether they agree. */
const stairs = (page: Page) =>
  page.evaluate(() => {
    const [g, up] = window.sfm.getLevel()!.floors;
    const key = (i: number) => `${i % g.width},${Math.floor(i / g.width)}`;
    const raised = g.cells.flatMap((c, i) => (c.kind === 'floor' && c.floorHeight > 0 ? [key(i)] : []));
    const open = up.cells.flatMap((c, i) => (c.kind === 'floor' && c.floor === 'open' ? [key(i)] : []));
    const emptyUp = up.cells.flatMap((c, i) =>
      c.kind === 'empty' && g.cells[i].kind === 'floor' && i % g.width > 4 && i % g.width < 13 && Math.floor(i / g.width) > 4 && Math.floor(i / g.width) < 13
        ? [key(i)]
        : [],
    );
    const top = Math.max(0, ...g.cells.map((c) => (c.kind === 'floor' ? c.floorHeight : 0)));
    return { raised, open, emptyUp, top, rise: up.elevation - g.elevation, holesOverNothing: open.filter((k) => !raised.includes(k)) };
  });

async function hold(page: Page, key: string, ms: number) {
  await page.keyboard.down(key);
  await page.waitForTimeout(ms);
  await page.keyboard.up(key);
}
async function over3d(page: Page) {
  const b = (await page.getByTestId('view3d-canvas').boundingBox())!;
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
}
/** Stand in a cell of a floor: click it on the map (Map + 3D), Jump to map spot, back to the full 3D view. */
async function standIn(page: Page, floor: number, x: number, y: number) {
  await page.getByTestId('view-mode-split').click();
  await page.getByTestId(`floor-${floor}`).click();
  const prev = (await page.locator('.tool-btn.on').first().getAttribute('data-tool')) ?? 'select';
  await tool(page, 'select');
  await showCell(page, x, y);
  const p = await cellPoint(page, x, y);
  await page.mouse.click(p.x, p.y);
  await page.keyboard.press('Escape');
  await page.getByTestId('view3d-jump').click();
  await page.getByTestId('view-mode-3d').click();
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
/** Walk with the W key held, from a spot facing a way (the spot and the facing are set up; the walking is real keys). */
async function walk(game: Page, from: [number, number] | null, floor: number, angle: number, ms: number) {
  await game.evaluate(
    ([x, y, f, a]) => {
      if (x !== null && y !== null) window.sfm.play.teleport(x, y, f);
      window.sfm.play.face(a);
    },
    [from?.[0] ?? null, from?.[1] ?? null, floor, angle] as const,
  );
  await game.waitForTimeout(150);
  await hold(game, 'w', ms);
  await game.waitForTimeout(300);
  return game.evaluate(() => {
    const s = window.sfm.play.state()!;
    return { x: Math.round(s.x * 10) / 10, y: Math.round(s.y * 10) / 10, floor: s.floor, z: s.z };
  });
}

test('§E: two rooms, a second floor, stairs made in 3D, the floor above removed, stairs resized and moved, the floor rebuilt, saved, exported and walked', async ({
  page,
  browser,
}) => {
  test.setTimeout(300_000);
  const errors = collectErrors(page);
  const shot = (n: string) => page.screenshot({ path: test.info().outputPath(`${n}.png`) });
  await page.goto(START);
  await expect(page.getByTestId('home')).toBeVisible();
  await page.getByTestId('new-project').click();
  await page.getByTestId('project-name-input').fill('Section E');
  await page.getByTestId('template-empty').click();
  await page.getByTestId('create-project').click();
  await expect(page.getByTestId('editor')).toBeVisible();
  await page.evaluate(() => window.sfm.setView({ zoom: 24, x: 20, y: 20 }));

  // 1. Two connected rooms (the door between them), drawn on the map.
  await tool(page, 'room');
  await dragCells(page, [4, 4], [13, 13]);
  await dragCells(page, [13, 4], [20, 13]);
  await tool(page, 'door');
  const d = await cellPoint(page, 13, 8);
  await page.mouse.click(d.x, d.y);
  expect(await page.evaluate(() => window.sfm.getCell(13, 8)?.door)).toBeTruthy();
  await page.evaluate(() => window.sfm.placePlayerStart(17, 11));

  // 2. A second floor (its + button), and a room on it over room A.
  await page.getByTestId('floor-add-top').click();
  await expect.poll(() => page.evaluate(() => window.sfm.getLevel()!.floors.length)).toBe(2);
  await page.getByTestId('floor-1').click();
  await tool(page, 'room');
  await dragCells(page, [4, 4], [13, 13]);
  expect(await page.evaluate(() => window.sfm.getLevel()!.floors[1].cells[8 * 48 + 8].kind)).toBe('floor');

  // 3. Stairs from the ground floor up to Floor 2, dragged with the Stairs tool in 3D.
  await page.getByTestId('view-mode-3d').click();
  await expect.poll(() => page.evaluate(() => window.sfm.view.sample()?.builds ?? 0)).toBeGreaterThan(0);
  await standIn(page, 0, 11, 12);
  await over3d(page);
  await hold(page, 'e', 40);
  await face(page, 207, -25);
  await tool(page, 'stairs');
  await at(page, 6.5, 12.5, 0);
  await expect.poll(async () => (await hover(page)).cell).toBe('0:6,12');
  await page.mouse.down();
  const b = await page.evaluate(() => window.sfm.view.screenPoint(6.5, 5.5, 0));
  expect(b).not.toBeNull();
  await page.mouse.move(b!.x, b!.y, { steps: 14 });
  await expect.poll(async () => (await hover(page)).preview).toMatch(/steps up to Floor 2/);
  const said = (await hover(page)).preview;
  await shot('03-stairs-preview');
  await page.mouse.up();
  let s = await stairs(page);
  expect(s.raised.length, `stairs built (${said})`).toBeGreaterThan(3);
  expect(s.open.length, 'an opening above').toBeGreaterThan(0);
  expect(s.holesOverNothing, 'every opening is over the stairs').toEqual([]);
  const built = s;

  // 4. Remove the floor above the staircase: from Floor 2, the Eraser on the floor over the lower stairs.
  // (The top stair is level with Floor 2 and shares its floor: from above, pointing there means the stairs. The
  // floor over the lowest stairs is what is still in the way.)
  const covered = built.raised.filter((k) => !built.open.includes(k)).sort((p, q) => Number(q.split(',')[1]) - Number(p.split(',')[1]));
  expect(covered.length, 'some stairs still have Floor 2 over them').toBeGreaterThan(0);
  const [cx, cy] = covered[0].split(',').map(Number);
  await standIn(page, 1, 9, 9);
  await face(page, ((Math.atan2(cy + 0.5 - 9.5, cx + 0.5 - 9.5) * 180) / Math.PI + 360) % 360, -40);
  await tool(page, 'erase');
  const e = await at(page, cx + 0.5, cy + 0.5, s.rise);
  await expect.poll(async () => (await hover(page)).cell).toBe(`1:${cx},${cy}`);
  expect((await hover(page)).does).toMatch(/floor over the stairs below/);
  await page.mouse.click(e.x, e.y);
  await expect.poll(async () => (await stairs(page)).open).toContain(`${cx},${cy}`);
  await shot('04-floor-above-removed');

  // 5. Change the stair size: select a step in 3D, one lane wider in Properties.
  await standIn(page, 0, 11, 12);
  await over3d(page);
  await hold(page, 'e', 40);
  await face(page, 207, -25);
  await tool(page, 'select');
  const h9 = await page.evaluate(() => window.sfm.getLevel()!.floors[0].cells[9 * 48 + 6].floorHeight);
  const st = await at(page, 6.5, 9.5, h9);
  await expect.poll(async () => (await hover(page)).cell).toBe('0:6,9');
  await page.mouse.click(st.x, st.y);
  await expect(page.getByTestId('stairs-edit')).toContainText('1 wide');
  await page.getByTestId('stairs-width-more').click();
  await expect(page.getByTestId('stairs-edit')).toContainText('2 wide');
  s = await stairs(page);
  expect(s.raised.length).toBe(built.raised.length * 2);
  expect(s.holesOverNothing, 'after widening, every opening is over the stairs').toEqual([]);
  expect(s.open.length, 'the opening is as wide as the stairs').toBeGreaterThanOrEqual(built.open.length * 2);

  // 6. Move the staircase: dragged with Select in 3D, two cells east.
  const hFoot = await page.evaluate(() => window.sfm.getLevel()!.floors[0].cells[12 * 48 + 6].floorHeight);
  await at(page, 6.5, 12.5, hFoot);
  await expect.poll(async () => (await hover(page)).cell).toBe('0:6,12');
  await page.mouse.down();
  const to = await page.evaluate(([h]) => window.sfm.view.screenPoint(8.5, 12.5, h), [hFoot] as const);
  await page.mouse.move(to!.x, to!.y, { steps: 10 });
  await expect.poll(async () => (await hover(page)).preview).toMatch(/^Move stairs 2 east/);
  await page.mouse.up();
  await expect.poll(async () => (await stairs(page)).raised.every((k) => Number(k.split(',')[0]) >= 8)).toBe(true);
  s = await stairs(page);
  expect(s.holesOverNothing, 'after moving, no opening is left over where they were').toEqual([]);
  expect(s.open.length).toBeGreaterThan(0);
  await shot('06-moved');

  // 7. Rebuild the floor around them: a cell of Floor 2 beside the opening erased by mistake, then painted back
  //    with the Floor tool in 3D; then the whole room's floor painted over with a drag.
  await standIn(page, 1, 6, 9);
  await face(page, 0, -45);
  const besideX = 7;
  const by = 8;
  await tool(page, 'erase');
  let q = await at(page, besideX + 0.5, by + 0.5, s.rise);
  await expect.poll(async () => (await hover(page)).cell).toBe(`1:${besideX},${by}`);
  await page.mouse.click(q.x, q.y);
  await expect.poll(() => page.evaluate(([x, y]) => window.sfm.getLevel()!.floors[1].cells[y * 48 + x].kind, [besideX, by] as const)).toBe('empty');
  await tool(page, 'floor');
  q = await at(page, besideX + 0.5, by + 0.5, s.rise);
  await page.mouse.click(q.x, q.y);
  await expect.poll(() => page.evaluate(([x, y]) => window.sfm.getLevel()!.floors[1].cells[y * 48 + x].kind, [besideX, by] as const)).toBe('floor');
  const beforePaint = await stairs(page);
  expect(beforePaint.open, 'painting one cell back left the opening alone').toEqual(s.open);
  await shot('07-floor-rebuilt');

  // 8. Save and reload: the same map.
  const final = await floors(page);
  await page.keyboard.press('Control+s');
  await expect(page.getByTestId('save-status')).toHaveText('All changes saved', { timeout: 30_000 });
  await page.reload();
  await expect(page.getByTestId('editor')).toBeVisible({ timeout: 30_000 });
  const reread = await floors(page);
  const A = JSON.parse(final) as Record<string, unknown>[][];
  const B = JSON.parse(reread) as Record<string, unknown>[][];
  const changed: string[] = [];
  A.forEach((cells, f) =>
    cells.forEach((c, i) => {
      for (const k of new Set([...Object.keys(c), ...Object.keys(B[f][i])]))
        if (canon(c[k]) !== canon(B[f][i][k])) changed.push(`${f}:${i % 48},${Math.floor(i / 48)} ${k} ${JSON.stringify(c[k])}→${JSON.stringify(B[f][i][k])}`);
    }),
  );
  expect(changed, 'saved and opened again: the same map').toEqual([]);

  // 9. Export (the Export window) and play the page on its own, from disk: walk up the stairs and back down.
  const st2 = await stairs(page);
  const xs = st2.raised.map((k) => Number(k.split(',')[0]));
  const ys = st2.raised.map((k) => Number(k.split(',')[1]));
  // They run wall to wall (y 12 up to y 5): start on the bottom stair, and come down from the top one.
  const foot = { x: Math.min(...xs) + 0.5, y: Math.max(...ys) + 0.5 };
  const topY = Math.min(...ys) + 0.5;
  const besideTop = Math.max(...xs) + 1;
  await page.evaluate(() => window.sfm.placeThing(19, 5, 'exit'));
  await page.getByTestId('export-button').click();
  await expect(page.getByTestId('export-dialog')).toBeVisible();
  await page.getByTestId('export-platform-html').click();
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByTestId('export-go').click()]);
  const dir = resolve('.agents/q3d/exports');
  mkdirSync(dir, { recursive: true });
  const file = resolve(dir, `section-e-${Date.now()}.html`);
  await download.saveAs(file);
  const ctx = await browser.newContext();
  const game = await ctx.newPage();
  const gameErrors = collectErrors(game);
  await game.goto(pathToFileURL(file).href);
  await expect(game.getByTestId('title-screen')).toBeVisible({ timeout: 30_000 });
  await game.getByTestId('title-new').click();
  await expect.poll(() => game.evaluate(() => window.sfm.play.state()?.frames ?? 0), { timeout: 30_000 }).toBeGreaterThan(5);
  const up = await walk(game, [foot.x, foot.y], 0, 270, 3500);
  expect(up.y, `walked up the stairs with W (${JSON.stringify(up)})`).toBeLessThan(topY + 0.6);
  // Off the top stair to the east: onto Floor 2's floor beside the opening.
  const off = await walk(game, null, 0, 0, 900);
  await game.screenshot({ path: test.info().outputPath('09-exported-walked-up.png') });
  expect(off, `stepped off the top onto Floor 2 (${JSON.stringify(off)})`).toMatchObject({ floor: 1 });
  expect(off.x).toBeGreaterThanOrEqual(besideTop);
  const down = await walk(game, [foot.x, topY], 1, 90, 3500);
  expect(down.floor, `walked back down with W (${JSON.stringify(down)})`).toBe(0);
  expect(down.y, 'down at the foot').toBeGreaterThan(foot.y - 1.5);
  expect(gameErrors).toEqual([]);
  await ctx.close();
  expect(errors).toEqual([]);
});
