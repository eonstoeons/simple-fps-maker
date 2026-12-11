/**
 * QA (Q3D): the owner's own words, tried the owner's way.
 *
 *   "the 3d one can place walls but sucks at removing stuff, you try and select something you're highlighted over
 *    even when you click on it and it still won't delete it, and if it does it replaces it with another wall that
 *    you can't delete and have to go back to 2d to delete"
 *
 * Rooms are drawn with the Room tool on the map, a door with the Door tool; the camera is flown with W A S D and
 * turned with the arrow keys (Jump to map spot puts it in a room first); deleting is the Eraser, Select + Del and
 * right-click → Delete, with the real mouse and keyboard. sfm only places a few objects and reads the map back.
 */
import { expect, test, type Page } from '@playwright/test';
import { cellPoint, collectErrors, dragCells, showCell } from './helpers';

const START = process.env.Q3D_URL ?? '/';
type Mode = '3d' | 'split';
type How = 'eraser' | 'select' | 'menu';

const tool = (page: Page, id: string) => page.locator(`.tool-btn[data-tool="${id}"]`).click();
const level = (page: Page) => page.evaluate(() => window.sfm.getLevel()!.floors.map((f) => ({ cells: f.cells, things: f.things })));
const cellOn = (page: Page, f: number, x: number, y: number) =>
  page.evaluate(([f, x, y]) => window.sfm.getLevel()!.floors[f].cells[y * window.sfm.getLevel()!.floors[f].width + x], [f, x, y] as const);
const hover = (page: Page) =>
  page.evaluate(() => {
    const w = document.querySelector('[data-testid="view3d-wrap"]') as HTMLElement;
    return { aim: w.dataset.aim ?? '', cell: w.dataset.cell ?? '', does: w.dataset.does ?? '', edge: w.dataset.edge === '1' };
  });

/** Which cells and objects changed between two reads of the map. */
function diff(a: Awaited<ReturnType<typeof level>>, b: Awaited<ReturnType<typeof level>>) {
  const cells: string[] = [];
  a.forEach((f, fi) =>
    f.cells.forEach((c, i) => {
      if (JSON.stringify(c) !== JSON.stringify(b[fi]?.cells[i])) cells.push(`${fi}:${i}:${c.kind}->${b[fi]?.cells[i]?.kind}`);
    }),
  );
  const ids = (l: typeof a) => l.flatMap((f) => f.things.map((t) => t.id)).sort();
  const gone = ids(a).filter((id) => !ids(b).includes(id));
  const added = ids(b).filter((id) => !ids(a).includes(id));
  return { cells, gone, added };
}

/** Build the owner's test map on the 2D map: two rooms side by side, a door between them, a few objects. */
async function buildIn2D(page: Page, name: string) {
  await page.goto(START);
  await expect(page.getByTestId('home')).toBeVisible();
  await page.getByTestId('new-project').click();
  await page.getByTestId('project-name-input').fill(name);
  await page.getByTestId('template-empty').click();
  await page.getByTestId('create-project').click();
  await expect(page.getByTestId('editor')).toBeVisible();
  await page.evaluate(() => window.sfm.setView({ zoom: 24, x: 20, y: 20 }));
  await tool(page, 'room');
  await dragCells(page, [4, 4], [11, 11]);
  await dragCells(page, [11, 4], [18, 11]);
  await tool(page, 'door');
  const d = await cellPoint(page, 11, 6);
  await page.mouse.click(d.x, d.y);
  // A few objects (setup only).
  await page.evaluate(() => {
    const sfm = window.sfm;
    sfm.placePlayerStart(16, 10);
    sfm.placeThing(6, 9, 'enemy_zombie');
    sfm.placeThing(8, 6, 'pickup_medkit');
    sfm.placeThing(15, 7, 'pickup_armor');
  });
}

/** Fly: hold a key for a while (the pointer is over the 3D view, so the view has the keys). */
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

/** In a room on the map: click the cell (Map + 3D shows the map), then Jump to map spot. */
async function standIn(page: Page, mode: Mode, x: number, y: number) {
  if (mode === '3d') await page.getByTestId('view-mode-split').click();
  const prev = (await page.locator('.tool-btn.on').first().getAttribute('data-tool')) ?? 'select';
  await tool(page, 'select');
  await showCell(page, x, y);
  const p = await cellPoint(page, x, y);
  await page.mouse.click(p.x, p.y);
  await page.keyboard.press('Escape');
  await page.getByTestId('view3d-jump').click();
  if (mode === '3d') await page.getByTestId('view-mode-3d').click();
  await tool(page, prev);
}

/** Turn with the arrow keys until the camera faces about `yaw` degrees (0 east, 90 south), and `pitch`. */
async function face(page: Page, yaw: number, pitch = -5) {
  await over3d(page);
  for (let k = 0; k < 40; k++) {
    const c = (await page.evaluate(() => window.sfm.view.camera()))!;
    const dy = ((yaw - c.yaw + 540) % 360) - 180;
    const dp = pitch - c.pitch;
    if (Math.abs(dy) < 6 && Math.abs(dp) < 6) return;
    if (Math.abs(dy) >= 6) await hold(page, dy > 0 ? 'ArrowRight' : 'ArrowLeft', Math.min(400, Math.max(30, Math.abs(dy) * 8)));
    else await hold(page, dp > 0 ? 'ArrowUp' : 'ArrowDown', Math.min(400, Math.max(30, Math.abs(dp) * 8)));
  }
  throw new Error(`could not turn to ${yaw}, ${pitch}`);
}

async function screenOf(page: Page, x: number, y: number, z: number) {
  const p = await page.evaluate(([x, y, z]) => window.sfm.view.screenPoint(x, y, z), [x, y, z] as const);
  if (!p) await page.screenshot({ path: test.info().outputPath('not-in-sight.png') });
  expect(p, `${x},${y},${z} in sight from ${JSON.stringify(await page.evaluate(() => window.sfm.view.camera()))}`).not.toBeNull();
  await page.mouse.move(p!.x - 4, p!.y);
  await page.mouse.move(p!.x, p!.y);
  return p!;
}

/** Delete what is at p, the way asked; then the pointer goes off the 3D view (to the toolbar) as a person's would. */
async function del(page: Page, how: How, p: { x: number; y: number }, item: RegExp, pointerAway = false) {
  if (how === 'eraser') {
    await tool(page, 'erase');
    await page.mouse.move(p.x + 1, p.y);
    await page.mouse.move(p.x, p.y);
    await page.mouse.click(p.x, p.y);
    return;
  }
  await tool(page, 'select');
  await page.mouse.move(p.x + 1, p.y);
  await page.mouse.move(p.x, p.y);
  if (how === 'select') {
    await page.mouse.click(p.x, p.y);
    if (pointerAway) {
      // Off the view: over the map (Map + 3D) or the tool strip (3D), then Delete on the keyboard.
      const map = page.getByTestId('map-canvas');
      const away = (await map.isVisible()) ? (await map.boundingBox())! : (await page.locator('.tool-btn[data-tool="select"]').boundingBox())!;
      await page.mouse.move(away.x + away.width / 2, away.y + away.height / 2, { steps: 4 });
    }
    await page.keyboard.press('Delete');
    return;
  }
  await page.mouse.click(p.x, p.y, { button: 'right' });
  const menu = page.locator('.context-menu');
  await expect(menu).toBeVisible();
  await menu.getByRole('menuitem', { name: item }).click();
  await expect(menu).toHaveCount(0);
}

for (const mode of ['split', '3d'] as const)
  for (const how of ['select', 'eraser', 'menu'] as const)
    for (const away of how === 'select' ? [false, true] : [false])
      test(`owner's complaint, ${mode === '3d' ? '3D' : 'Map + 3D'}, ${how}${away ? ' (pointer moved off the view before Delete)' : ''}: flown with keys, exactly the highlighted thing goes`, async ({
        page,
      }) => {
        test.setTimeout(180_000);
        const errors = collectErrors(page);
        await buildIn2D(page, `Owner ${mode} ${how}`);
        // The map as drawn: the door went in, the rooms share the wall at x 11.
        expect((await cellOn(page, 0, 11, 6)).door).toBeTruthy();
        expect((await cellOn(page, 0, 11, 9)).kind).toBe('wall');
        expect((await cellOn(page, 0, 7, 7)).kind).toBe('floor');
        await page.getByTestId(`view-mode-${mode}`).click();
        await expect.poll(() => page.evaluate(() => window.sfm.view.sample()?.builds ?? 0)).toBeGreaterThan(0);
        const shot = (n: string) => page.screenshot({ path: test.info().outputPath(`${n}.png`) });

        // Into room A, then a bit back with S and to the side with D, turned with the arrows.
        await standIn(page, mode, 7, 7);
        await over3d(page);
        await hold(page, 's', 150);
        await hold(page, 'd', 120);

        const steps: {
          name: string;
          at: [number, number, number];
          yaw: number;
          pitch: number;
          stand?: [number, number];
          expectCell?: string;
          item: RegExp;
          check: () => Promise<void>;
        }[] = [
          {
            name: 'inner wall',
            stand: [8, 9],
            at: [11.01, 9.5, 3],
            yaw: 0,
            pitch: -5,
            expectCell: '0:11,9',
            item: /^Delete this wall/,
            check: async () => expect((await cellOn(page, 0, 11, 9)).kind).toBe('floor'),
          },
          {
            name: 'door',
            stand: [8, 6],
            at: [11.01, 6.5, 3],
            yaw: 0,
            pitch: -5,
            expectCell: '0:11,6',
            item: /^Delete this door/,
            check: async () => {
              const c = await cellOn(page, 0, 11, 6);
              expect(c.door ?? null).toBeNull();
              expect(c.kind).toBe('floor');
            },
          },
          {
            name: 'zombie',
            stand: [9, 6],
            at: [6.5, 9.5, 3],
            yaw: 135,
            pitch: -10,
            item: /^Delete zombie/,
            check: async () => expect(await page.evaluate(() => window.sfm.getLevel()!.floors[0].things.map((t) => t.type))).not.toContain('enemy_zombie'),
          },
          {
            name: 'outer wall',
            stand: [8, 7],
            at: [3.99, 7.5, 3],
            yaw: 180,
            pitch: -5,
            expectCell: '0:4,7',
            item: /^Delete this outer wall/,
            check: async () => expect((await cellOn(page, 0, 4, 7)).kind).toBe('empty'),
          },
          {
            name: 'floor',
            stand: [8, 7],
            at: [6.5, 5.5, 0],
            yaw: 225,
            pitch: -35,
            expectCell: '0:6,5',
            item: /^Delete/,
            check: async () => expect((await cellOn(page, 0, 6, 5)).kind).not.toBe('wall'),
          },
        ];
        for (const s of steps) {
          if (s.stand) await standIn(page, mode, s.stand[0], s.stand[1]);
          await face(page, s.yaw, s.pitch);
          await tool(page, how === 'eraser' ? 'erase' : 'select');
          const before = await level(page);
          const p = await screenOf(page, ...s.at);
          if (s.expectCell) await expect.poll(async () => (await hover(page)).cell, { message: `${s.name}: the hover is on it` }).toBe(s.expectCell);
          else await expect.poll(async () => (await hover(page)).aim, { message: `${s.name}: the hover is on it` }).toBe('object');
          await del(page, how, p, s.item, away);
          await expect.poll(async () => diff(before, await level(page)).cells.length + diff(before, await level(page)).gone.length).toBeGreaterThan(0);
          await s.check();
          const d = diff(before, await level(page));
          // Exactly one thing went: one cell (or one object), nothing added, nothing turned into a wall.
          expect(d.added, `${s.name}: nothing new`).toEqual([]);
          expect(d.cells.length + d.gone.length, `${s.name}: exactly one change ${JSON.stringify(d)}`).toBe(1);
          expect(
            d.cells.filter((c) => c.endsWith('->wall')),
            `${s.name}: no wall made`,
          ).toEqual([]);
          await shot(`${mode}-${how}${away ? '-away' : ''}-${s.name.replace(/ /g, '-')}`);
          // Hover the same pixel again: whatever is there now is real and deletable (no stuck "wall").
          await page.mouse.move(p.x + 2, p.y);
          await page.mouse.move(p.x, p.y);
          await expect
            .poll(async () => {
              const h = await hover(page);
              if (h.aim !== 'wall' || h.edge) return 'ok';
              const [f, xy] = h.cell.split(':');
              const [x, y] = xy.split(',').map(Number);
              const c = await cellOn(page, Number(f), x, y);
              return c.kind === 'wall' || c.door ? 'ok' : `${h.cell} drawn as a wall but is ${c.kind}`;
            })
            .toBe('ok');
        }
        // The 2D map agrees: back to Map, the same cells.
        await page.getByTestId('view-mode-map').click();
        expect((await cellOn(page, 0, 11, 9)).kind).toBe('floor');
        expect(errors).toEqual([]);
      });

test('a ceiling clicked from below with Select: its cyan box is on the ceiling (what Delete takes), not on the floor under it', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  await buildIn2D(page, 'Ceiling');
  await page.getByTestId('view-mode-3d').click();
  await expect.poll(() => page.evaluate(() => window.sfm.view.sample()?.builds ?? 0)).toBeGreaterThan(0);
  await standIn(page, '3d', 6, 7);
  await face(page, 0, 0);
  await tool(page, 'select');
  const p = await screenOf(page, 8.5, 7.5, 8);
  await expect.poll(async () => (await hover(page)).aim).toBe('ceiling');
  await page.mouse.click(p.x, p.y);
  // The pointer off the view: only the selection is drawn. Where is the cyan: above the middle (the ceiling) or below (the floor)?
  const strip = (await page.locator('.tool-btn[data-tool="select"]').boundingBox())!;
  await page.mouse.move(strip.x + strip.width / 2, strip.y + strip.height / 2);
  const where = () =>
    page.evaluate(() => {
      const c = document.querySelector('[data-testid="view3d-overlay"]') as HTMLCanvasElement;
      const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
      let up = 0;
      let down = 0;
      for (let i = 0; i < d.length; i += 4)
        if (d[i + 3] > 200 && d[i] < 110 && d[i + 1] > 170 && d[i + 2] > 220) {
          if (Math.floor(i / 4 / c.width) < c.height / 2) up++;
          else down++;
        }
      return { up, down };
    });
  await expect.poll(async () => (await where()).up + (await where()).down).toBeGreaterThan(40);
  await page.screenshot({ path: test.info().outputPath('ceiling-selected.png') });
  const w = await where();
  expect(w.up, `the cyan box is on the ceiling (${JSON.stringify(w)})`).toBeGreaterThan(w.down);
  // Delete: the ceiling goes (open to the sky), the floor stays.
  await page.keyboard.press('Delete');
  await expect.poll(async () => (await cellOn(page, 0, 8, 7)).ceiling).toBe('sky');
  expect((await cellOn(page, 0, 8, 7)).kind).toBe('floor');
  expect(errors).toEqual([]);
});

test('a big map: a wall erased on the map, then at once Select-clicked in the 3D half (still drawn) and Delete: the floor there never becomes the edge of the level', async ({
  page,
}) => {
  test.setTimeout(180_000);
  const errors = collectErrors(page);
  await page.goto(START);
  await expect(page.getByTestId('home')).toBeVisible();
  await page.getByTestId('new-project').click();
  await page.getByTestId('project-name-input').fill('Big stale');
  await page.getByTestId('template-empty').click();
  await page.getByTestId('create-project').click();
  await expect(page.getByTestId('editor')).toBeVisible();
  // A 512 × 512 map (the New map window), so the 3D picture takes a while to draw again.
  await page.getByTestId('tab-maps').click();
  await page.getByTestId('add-map').click();
  await page.getByTestId('template-empty').click();
  await page.getByTestId('new-map-size').getByRole('radio', { name: '512 × 512' }).click();
  await page.getByTestId('create-map').click();
  await expect(page.getByTestId('map-row')).toHaveCount(2);
  await page.evaluate(() => {
    const sfm = window.sfm;
    for (let k = 0; k < 6; k++) for (let j = 0; j < 6; j++) sfm.createRoom(30 + k * 12, 30 + j * 12, 10, 10);
    sfm.createRoom(4, 4, 8, 8);
    sfm.createRoom(11, 4, 8, 8);
    sfm.placePlayerStart(16, 10);
  });
  await page.getByTestId('view-mode-split').click();
  await page.evaluate(() => window.sfm.setView({ zoom: 20, x: 10, y: 20 }));
  await expect.poll(() => page.evaluate(() => window.sfm.view.sample()?.builds ?? 0)).toBeGreaterThan(0);
  await tool(page, 'select');
  await page.evaluate(() => window.sfm.view.setCamera({ x: 8.5, y: 9.5, z: 5, yaw: 0, pitch: -5 }));
  const p = await screenOf(page, 11.01, 9.5, 3);
  await expect.poll(async () => (await hover(page)).cell).toBe('0:11,9');
  // Wait for a slow picture (a quick one is drawn at once and cannot be behind).
  const ms = await page.evaluate(() => window.sfm.view.sample()?.buildMs ?? 0);
  test.skip(ms < 40, `the 3D picture is drawn in ${ms} ms here: never behind`);
  // On the map, the Eraser opens the wall up; at once, in 3D, Select on where it was drawn, and Delete.
  await tool(page, 'erase');
  const m = await cellPoint(page, 11, 9);
  await page.mouse.click(m.x, m.y);
  await page.keyboard.press('v');
  await page.mouse.click(p.x, p.y);
  await page.keyboard.press('Delete');
  const said = await page.evaluate(() => document.body.innerText.includes('still showing the last change'));
  console.log(`Q3D big map: picture drawn in ${ms} ms; "still showing" said: ${said}`);
  await page.waitForTimeout(300);
  expect((await cellOn(page, 0, 11, 9)).kind, 'the opened wall is still open floor, not empty space').toBe('floor');
  expect(errors).toEqual([]);
});

for (const where of ['bar', 'properties'] as const)
  test(`3D: a wall selected with Select, then the ${where === 'bar' ? "Select bar's Erase button" : "Properties' Erase selection button"}: it opens up as Delete would, never to the edge of the level`, async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const errors = collectErrors(page);
    await buildIn2D(page, `Erase button ${where}`);
    await page.getByTestId('view-mode-3d').click();
    await expect.poll(() => page.evaluate(() => window.sfm.view.sample()?.builds ?? 0)).toBeGreaterThan(0);
    await standIn(page, '3d', 8, 9);
    await face(page, 0, -5);
    await tool(page, 'select');
    const p = await screenOf(page, 11.01, 9.5, 3);
    await expect.poll(async () => (await hover(page)).cell).toBe('0:11,9');
    await page.mouse.click(p.x, p.y);
    if (where === 'bar') await page.locator('.tool-options').getByRole('button', { name: 'Erase' }).click();
    else await page.getByRole('button', { name: 'Erase selection' }).click();
    await expect.poll(async () => (await cellOn(page, 0, 11, 9)).kind, { message: 'the wall opened up to floor (as Delete does in 3D)' }).toBe('floor');
    // The pointer back on the same spot: through the opening (no stuck "wall").
    await page.mouse.move(p.x + 2, p.y);
    await page.mouse.move(p.x, p.y);
    await expect.poll(async () => (await hover(page)).cell).not.toBe('0:11,9');
    expect(errors).toEqual([]);
  });

test('3D, Select: quick clicks between objects end on the last one; turned with the compass and deleted with Backspace; Delete again does nothing; the last object goes too', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  await buildIn2D(page, 'Quick clicks');
  await page.getByTestId('view-mode-3d').click();
  await expect.poll(() => page.evaluate(() => window.sfm.view.sample()?.builds ?? 0)).toBeGreaterThan(0);
  await standIn(page, '3d', 10, 10);
  await face(page, 218, -10);
  await tool(page, 'select');
  const all = () =>
    page.evaluate(() =>
      window.sfm
        .getLevel()!
        .floors[0].things.filter((t) => t.type !== 'player_start')
        .map((t) => ({ id: t.id, type: t.type, x: t.x, y: t.y, angle: t.angle })),
    );
  const start = await all();
  const zombie = start.find((t) => t.type === 'enemy_zombie')!;
  const medkit = start.find((t) => t.type === 'pickup_medkit')!;
  const pz = await screenOf(page, zombie.x, zombie.y, 3);
  const pm = await screenOf(page, medkit.x, medkit.y, 0.6);
  // Quick clicks, back and forth: the zombie is selected at the end (Properties shows it), nothing moved.
  for (const q of [pz, pm, pz, pm, pz]) await page.mouse.click(q.x, q.y);
  await expect(page.getByTestId('compass')).toBeVisible();
  expect(await all(), 'quick clicks moved nothing').toEqual(start);
  // Turned to face north in Properties, then Backspace with the pointer over the view: the zombie goes, one step.
  await page.getByTestId('compass-N').click();
  await expect.poll(async () => (await all()).find((t) => t.id === zombie.id)?.angle).toBe(270);
  await page.mouse.move(pz.x, pz.y);
  await page.keyboard.press('Backspace');
  await expect.poll(async () => (await all()).map((t) => t.id)).not.toContain(zombie.id);
  // Delete again: nothing is selected, nothing else goes.
  const left = await all();
  await page.keyboard.press('Delete');
  await expect(page.getByText(/Nothing is selected/).first()).toBeVisible();
  expect(await all()).toEqual(left);
  // Each object left, one by one, to the last.
  for (const t of left) {
    const p = await page.evaluate(([x, y]) => window.sfm.view.screenPoint(x, y, 0.6), [t.x, t.y] as const);
    if (!p) {
      // Out of sight from here: stand by it.
      await standIn(page, '3d', Math.floor(t.x) - 2 < 5 ? Math.floor(t.x) + 2 : Math.floor(t.x) - 2, Math.floor(t.y));
      await face(page, Math.floor(t.x) - 2 < 5 ? 180 : 0, -30);
      await tool(page, 'select');
    }
    const q = await screenOf(page, t.x, t.y, 0.6);
    await expect.poll(async () => (await hover(page)).aim).toBe('object');
    await page.mouse.click(q.x, q.y);
    await page.keyboard.press('Delete');
    await expect.poll(async () => (await all()).map((u) => u.id)).not.toContain(t.id);
  }
  expect(await all()).toEqual([]);
  expect(await page.evaluate(() => window.sfm.getLevel()!.floors[0].things.some((t) => t.type === 'player_start'))).toBe(true);
  expect(errors).toEqual([]);
});
