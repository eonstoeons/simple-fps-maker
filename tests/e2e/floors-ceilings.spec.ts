/**
 * The floor and ceiling library (docs/catalog/requests/floors-ceilings-2026-12-06.md) in the
 * real app: a new floor and a new ceiling picked from the library and painted on a room
 * stay there after saving and reloading, and the exported web game carries both (in its
 * map and as pictures). The seven room styles made for the list build into safe maps.
 */
import { expect, test } from '@playwright/test';
import { mkdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { readZip } from '../../src/project/zip';
import { cell, clickCell, collectErrors, dragCells, openTab } from './helpers';
import { builtinDataUrl } from '../../tools/vite-webp.mjs';

const OUT = resolve('test-results/exports');
const FLOOR = 'floor_terrazzo';
const CEILING = 'ceil_tin';
const NEW_STYLES = ['abandoned_hospital', 'military_facility', 'space_station', 'abandoned_house', 'alien_facility', 'ruined_building', 'cyberpunk'];

interface SavedCell {
  kind: string;
  floor?: string;
  ceiling?: string;
}

/** Each floor of every map in a saved project.json (cells are saved as a palette and runs). */
function savedFloors(projectJson: string): { width: number; height: number; cells: SavedCell[] }[] {
  const p = JSON.parse(projectJson) as { levels: { floors: { width: number; height: number; cells: { palette: SavedCell[]; runs: number[] } }[] }[] };
  return p.levels.flatMap((l) =>
    l.floors.map((f) => {
      const cells: SavedCell[] = [];
      for (let i = 0; i < f.cells.runs.length; i += 2) for (let n = 0; n < f.cells.runs[i + 1]; n++) cells.push(f.cells.palette[f.cells.runs[i]]);
      return { width: f.width, height: f.height, cells };
    }),
  );
}

test('a new floor and ceiling from the library are painted, kept after a reload, and go into the exported web game', async ({ browser }) => {
  test.setTimeout(240_000);
  mkdirSync(OUT, { recursive: true });
  const ctx = await browser.newContext({ acceptDownloads: true });
  const page = await ctx.newPage();
  const errors = collectErrors(page);
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible({ timeout: 120_000 });
  const id = await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('Floors and ceilings', 'empty');
    sfm.createRoom(4, 4, 12, 8);
    sfm.placePlayerStart(6, 8, 0);
    sfm.placeThing(13, 8, 'exit');
    return sfm.getProject()!.id;
  });
  await expect(page.getByTestId('editor')).toBeVisible();

  // The floor: found by searching the Floors tab, then filled into the room.
  await openTab(page, 'floors');
  await page.getByTestId('tex-search').fill('terrazzo');
  await expect(page.getByTestId(`tex-${FLOOR}`)).toBeVisible();
  await page.getByTestId(`tex-${FLOOR}`).click();
  await page.keyboard.press('g');
  await clickCell(page, 9, 8);
  for (const [x, y] of [
    [5, 5],
    [14, 10],
  ])
    expect((await cell(page, x, y))!.floor).toBe(FLOOR);

  // The ceiling: picked in the Ceilings tab and painted along a row.
  await openTab(page, 'ceilings');
  await page.getByTestId('tex-search').fill('pressed tin');
  await page.getByTestId(`tex-${CEILING}`).click();
  await expect(page.locator('[data-tool=ceiling]')).toHaveAttribute('aria-pressed', 'true');
  await dragCells(page, [5, 7], [14, 7]);
  for (let x = 5; x <= 14; x++) expect((await cell(page, x, 7))!.ceiling).toBe(CEILING);
  expect((await cell(page, 9, 9))!.ceiling).not.toBe(CEILING);
  expect(await page.evaluate(() => window.sfm.problems().filter((p) => /texture/i.test(p.message)))).toEqual([]);

  // Saved and opened again after a reload.
  expect(await page.evaluate(() => window.sfm.save())).toBe(true);
  await page.reload();
  // The app may open the start page or go straight back into the last project.
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible({ timeout: 120_000 });
  if ((await page.evaluate(() => window.sfm.getProject()?.id)) !== id) await page.evaluate((pid) => window.sfm.openProject(pid), id);
  await expect(page.getByTestId('editor')).toBeVisible();
  expect((await cell(page, 5, 5))!.floor).toBe(FLOOR);
  expect((await cell(page, 14, 7))!.ceiling).toBe(CEILING);

  // The game draws them: it starts and fills the screen.
  expect(await page.evaluate(() => window.sfm.play.start(30_000))).toBe(true);
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0)).toBeGreaterThan(2);
  expect((await page.evaluate(() => window.sfm.play.sample())).coverage).toBeGreaterThan(0.5);
  await page.evaluate(() => window.sfm.play.stop());

  // Exported as a web page: the map in it has both, and both pictures are in the file.
  await page.getByTestId('export-button').click();
  await expect(page.getByTestId('export-dialog')).toBeVisible();
  await page.getByTestId('export-platform-html').click();
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByTestId('export-go').click()]);
  const file = resolve(OUT, 'floors-ceilings.html');
  await download.saveAs(file);
  await expect(page.getByTestId('export-done')).toContainText('Saved');
  const html = readFileSync(file, 'latin1');
  const tag = /<script[^>]*id="sfm-game"[^>]*>([^<]*)<\/script>/.exec(html);
  expect(tag, 'the game data').not.toBeNull();
  const zip = await readZip(new Uint8Array(Buffer.from(tag![1], 'base64')));
  const json = new TextDecoder().decode(zip.get('project.json')!);
  const map = savedFloors(json)[0];
  const at = (x: number, y: number) => map.cells[y * map.width + x];
  expect(map.cells.length).toBe(map.width * map.height);
  expect(at(5, 5).floor).toBe(FLOOR);
  expect(at(14, 10).floor).toBe(FLOOR);
  expect(at(9, 7).ceiling).toBe(CEILING);
  // As the build puts each picture in: lossless WebP when that is smaller (tools/vite-webp.mjs), else the PNG.
  for (const t of [FLOOR, CEILING]) {
    const { url } = builtinDataUrl(readFileSync(resolve('src/assets/builtin/textures', `${t}.png`)), resolve('node_modules/.cache/sfm-webp'));
    expect(html.includes(url), `${t}.png inside the exported page`).toBe(true);
  }

  // The exported page plays on its own.
  const game = await ctx.newPage();
  const gameErrors = collectErrors(game);
  await game.goto(pathToFileURL(file).href);
  await expect(game.getByTestId('title-screen')).toBeVisible({ timeout: 60_000 });
  await game.getByTestId('title-new').click();
  await expect.poll(() => game.evaluate(() => window.sfm.play.state()?.frames ?? 0), { timeout: 60_000 }).toBeGreaterThan(2);
  expect((await game.evaluate(() => window.sfm.play.sample())).coverage).toBeGreaterThan(0.5);
  expect(gameErrors).toEqual([]);
  await game.close();
  expect(errors).toEqual([]);
  await ctx.close();
});

test('the room styles made for the floor and ceiling list build safe maps', async ({ page }) => {
  test.setTimeout(300_000);
  const errors = collectErrors(page);
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible({ timeout: 120_000 });
  const r = await page.evaluate(async (ids) => {
    const sfm = window.sfm;
    await sfm.newProject('New room styles', 'empty');
    const known = new Set(sfm.roomPresets().map((p) => p.id));
    const bad: string[] = [];
    for (const id of ids) {
      if (!known.has(id)) {
        bad.push(`${id}: not a room style`);
        continue;
      }
      const built = sfm.buildLevel({
        name: id,
        rooms: [
          { id: 'a', x: 2, y: 2, w: 14, h: 11, preset: id },
          { id: 'b', x: 19, y: 2, w: 6, h: 6 },
        ],
        links: [{ from: 'a', to: 'b', door: true, key: 'red' }],
        start: 'a',
        exit: 'a',
      });
      const wrong = built.problems.filter((q) => q.severity === 'error' || /hurts|deep water|texture/i.test(q.message));
      if (wrong.length) bad.push(`${id}: ${wrong.map((q) => q.message).join(' ')}`);
      if (!(await sfm.play.start(30_000))) {
        bad.push(`${id}: did not start`);
        continue;
      }
      sfm.play.holdTime(true);
      const s = sfm.play.simulate({}, 10);
      if (s.health < 100) bad.push(`${id}: health ${s.health} after 10 s`);
      if (s.water?.under) bad.push(`${id}: under water after 10 s`);
      sfm.play.stop();
    }
    return bad;
  }, NEW_STYLES);
  expect(r).toEqual([]);
  expect(errors).toEqual([]);
});

// The six example instructions of the owner's list (part 11), done with existing sfm calls
// and real library ids. Each look is checked cell by cell afterwards.
test('the six example instructions of the list can be done with sfm calls and library ids', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible({ timeout: 120_000 });
  const r = await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('Part 11 examples', 'empty');
    const ids = new Set(sfm.textures().map((t) => t.id));
    const art = new Set(sfm.props().map((p) => p.id));
    const bad: string[] = [];
    const known = (t: string) => ids.has(t) || !!bad.push(`${t} is not a library texture`);
    /** Restyle the room around (x, y): the floor and ceiling of every cell in it, and its light. */
    const restyle = (x: number, y: number, floor: string, ceiling: string, light?: number) => {
      if (!known(floor) || !known(ceiling)) return;
      if (!sfm.selectRoom(x, y)) bad.push(`no room at (${x}, ${y})`);
      sfm.setTexture('floor', floor);
      sfm.setTexture('ceiling', ceiling);
      if (light !== undefined) sfm.setLight(light);
    };
    /** Repaint the walls round a room drawn at x, y, w, h. */
    const walls = (x: number, y: number, w: number, h: number, wall: string) => {
      if (!known(wall)) return;
      const ring = [];
      for (let i = 0; i < w; i++) ring.push({ x: x + i, y }, { x: x + i, y: y + h - 1 });
      for (let j = 1; j < h - 1; j++) ring.push({ x, y: y + j }, { x: x + w - 1, y: y + j });
      sfm.paint(ring, 'wall', wall);
    };
    const check = (what: string, x: number, y: number, floor: string, ceiling: string, wall?: [number, number, string]) => {
      const c = sfm.getCell(x, y)!;
      if (c.floor !== floor || c.ceiling !== ceiling) bad.push(`${what}: (${x}, ${y}) has ${c.floor} / ${c.ceiling}`);
      if (wall && sfm.getCell(wall[0], wall[1])!.wall !== wall[2]) bad.push(`${what}: wall not ${wall[2]}`);
    };
    const place = (x: number, y: number, id: string) => {
      if (!art.has(id)) bad.push(`${id} is not a library prop`);
      else sfm.placeThing(x, y, 'decoration', { props: { art: id } });
    };

    // 1. "Make this corridor look like an abandoned hospital." (the Abandoned hospital style's look)
    sfm.createRoom(2, 2, 16, 5);
    const hospital = sfm.roomPresets().find((q) => q.id === 'abandoned_hospital')!;
    restyle(9, 4, hospital.floor, hospital.ceiling, 40);
    walls(2, 2, 16, 5, hospital.wall);
    sfm.setLightEffect(
      Array.from({ length: 14 }, (_, i) => ({ x: 3 + i, y: 4 })),
      'flicker',
    );
    place(6, 4, 'hanging_wires');
    place(12, 3, 'medical_waste_bin');
    check('hospital corridor', 9, 4, 'floor_tile_cracked', 'ceil_grid_exposed', [9, 2, 'wall_mold']);
    // 2. "Give this room cracked concrete floors and a stained suspended ceiling."
    sfm.createRoom(2, 9, 8, 7);
    restyle(5, 12, 'floor_concrete_cracked', 'ceil_panels');
    check('cracked concrete room', 5, 12, 'floor_concrete_cracked', 'ceil_panels');
    // 3. "Make the laboratory floor sterile white epoxy and use illuminated modular ceiling panels."
    sfm.addRoomPreset(12, 9, 9, 7, 'lab');
    restyle(14, 10, 'floor_epoxy_white', 'ceil_light_panel');
    check('laboratory', 14, 10, 'floor_epoxy_white', 'ceil_light_panel');
    // 4. "Make the basement dark, damp and abandoned with a damaged concrete floor and exposed concrete ceiling."
    sfm.createRoom(23, 9, 9, 7);
    restyle(27, 12, 'floor_concrete_damp', 'ceil_concrete', 25);
    walls(23, 9, 9, 7, 'wall_concrete_cracked');
    place(25, 11, 'cobweb_hanging');
    place(29, 13, 'puddle');
    check('basement', 27, 12, 'floor_concrete_damp', 'ceil_concrete', [23, 12, 'wall_concrete_cracked']);
    if (sfm.getCell(27, 12)!.light > 30) bad.push('basement: still bright');
    // 5. "Create a medieval dungeon using stone flooring and vaulted stone ceilings."
    if (!sfm.addRoomPreset(2, 18, 10, 8, 'dungeon_cell', { floor: 'floor_dungeon', ceiling: 'ceil_vault' })) bad.push('dungeon not drawn');
    check('dungeon', 4, 20, 'floor_dungeon', 'ceil_vault');
    // 6. "Use metal grating floors and industrial steel ceiling panels for this factory."
    sfm.addRoomPreset(14, 18, 12, 9, 'factory');
    restyle(16, 20, 'floor_grate', 'ceil_metal');
    check('factory', 16, 20, 'floor_grate', 'ceil_metal');
    return {
      bad,
      problems: sfm
        .problems()
        .filter((p) => /texture/i.test(p.message))
        .map((p) => p.message),
    };
  });
  expect(r.bad).toEqual([]);
  expect(r.problems).toEqual([]);
  expect(errors).toEqual([]);
});

// Marks laid flat on the ceiling (mount ceiling_flat): looking up, they are drawn on the
// ceiling over the room and change the picture.
test('stains, cracks and other marks lie flat on the ceiling', async ({ page }) => {
  test.setTimeout(180_000);
  const errors = collectErrors(page);
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible({ timeout: 120_000 });
  await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('Ceiling marks', 'empty');
    // A plaster ceiling two walls up, so looking up shows the ceiling over the room ahead.
    sfm.createRoom(4, 2, 14, 13, { ceiling: 'ceil_plaster', roomHeight: 16 });
    sfm.select(Array.from({ length: 12 * 11 }, (_, i) => ({ x: 5 + (i % 12), y: 3 + Math.floor(i / 12) })));
    sfm.setLight(90);
    sfm.placePlayerStart(5, 8, 0);
  });
  const MARKS = ['water_stain_ceiling', 'crack_ceiling', 'scorch_ceiling', 'mold_ceiling', 'blood_ceiling', 'inscription_ceiling'];
  const lookUp = async (shot: string) => {
    expect(await page.evaluate(() => window.sfm.play.start(30_000))).toBe(true);
    const r = await page.evaluate(() => {
      window.sfm.play.holdTime(true);
      window.sfm.play.face(0, 0.6);
      window.sfm.play.simulate({}, 0.1);
      return { brightness: window.sfm.play.sample().brightness, props: window.sfm.play.state()!.props };
    });
    const png = await page.screenshot({ path: `.agents/textures/pw-out/${shot}.png` });
    await page.evaluate(() => window.sfm.play.stop());
    return { ...r, png: png.toString('base64') };
  };
  const plain = await lookUp('ceiling-plain');
  await page.evaluate((marks) => {
    // Two rows ahead of the player, kept clear of the gun at the bottom of the picture.
    const at = [
      [7, 6],
      [7, 8],
      [7, 10],
      [9, 5],
      [9, 7],
      [9, 11],
    ];
    marks.forEach((art, i) => window.sfm.placeThing(at[i][0], at[i][1], 'decoration', { props: { art } }));
  }, MARKS);
  const marked = await lookUp('ceiling-marks');
  const drawn = marked.props.filter((p) => MARKS.includes(p.art));
  expect(drawn.map((p) => p.art).sort()).toEqual([...MARKS].sort());
  for (const p of drawn) {
    expect(p.mount, p.art).toBe('ceiling_flat');
    expect(p.loaded, p.art).toBe(true);
  }
  // The marks change a good part of the picture (some are darker than the ceiling, some lighter).
  const changed = await page.evaluate(
    async ([a, b]) => {
      const px = async (b64: string) => {
        const img = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob());
        const c = new OffscreenCanvas(img.width, img.height).getContext('2d')!;
        c.drawImage(img, 0, 0);
        return c.getImageData(0, 0, img.width, img.height).data;
      };
      const [p, q] = [await px(a), await px(b)];
      let n = 0;
      for (let i = 0; i < p.length; i += 4) if (Math.max(Math.abs(p[i] - q[i]), Math.abs(p[i + 1] - q[i + 1]), Math.abs(p[i + 2] - q[i + 2])) > 24) n++;
      return n / (p.length / 4);
    },
    [plain.png, marked.png],
  );
  expect(changed).toBeGreaterThan(0.04);
  expect(errors).toEqual([]);
});
