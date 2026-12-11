/**
 * Floors, ceilings and room looks through window.sfm (docs/catalog/requests/floors-ceilings-2026-12-06.md,
 * Parts 10 and 11): sfm.textures() searches the library, sfm.applyRoomStyle restyles rooms that are
 * already built, sfm.replaceTexture swaps a texture or repairs missing ones, and
 * sfm.resetRoomTextures goes back to the defaults. Each is one undo step, refuses what is not
 * there with a clear message, and its result is saved, reloaded and exported.
 */
import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createZip, readZip } from '../../src/project/zip';
import { builtinDataUrl } from '../../tools/vite-webp.mjs';
import { cellPoint, collectErrors } from './helpers';

interface SavedCell {
  kind: string;
  wall?: string;
  floor?: string;
  ceiling?: string;
}

/** The first floor of the first map in a saved project.json (cells are saved as a palette and runs). */
function savedFloor(projectJson: string): { width: number; at: (x: number, y: number) => SavedCell } {
  const p = JSON.parse(projectJson) as { levels: { floors: { width: number; cells: { palette: SavedCell[]; runs: number[] } }[] }[] };
  const f = p.levels[0].floors[0];
  const cells: SavedCell[] = [];
  for (let i = 0; i < f.cells.runs.length; i += 2) for (let n = 0; n < f.cells.runs[i + 1]; n++) cells.push(f.cells.palette[f.cells.runs[i]]);
  return { width: f.width, at: (x, y) => cells[y * f.width + x] };
}

/**
 * Room A (inside x 3..8, y 4..10), a corridor (inside x 10..17, y 6..7) and room C (inside
 * x 19..24, y 4..10), joined by doors at (9, 6) and (18, 6).
 */
async function threeRooms(page: Page, name: string): Promise<string> {
  await page.goto('/');
  await page.waitForFunction(() => !!window.sfm);
  return page.evaluate(async (n) => {
    const sfm = window.sfm;
    await sfm.newProject(n, 'empty');
    sfm.createRoom(2, 3, 8, 9);
    sfm.createRoom(9, 5, 10, 4);
    sfm.createRoom(18, 3, 8, 9);
    sfm.placeDoor(9, 6);
    sfm.placeDoor(18, 6);
    sfm.placePlayerStart(4, 7, 0);
    sfm.placeThing(23, 7, 'exit');
    return sfm.getProject()!.id;
  }, name);
}

test('sfm.textures() searches the library by words, surface, category and pack', async ({ page }) => {
  await page.goto('/');
  await page.waitForFunction(() => !!window.sfm);
  const r = await page.evaluate(() => {
    const sfm = window.sfm;
    const threw = (f: () => unknown) => {
      try {
        f();
        return 'no error';
      } catch (e) {
        return (e as Error).message;
      }
    };
    const cracked = sfm.textures({ surface: 'floor', search: 'cracked concrete' });
    return {
      all: sfm.textures().length,
      cracked: cracked.map((t) => t.id),
      crackedFloors: cracked.every((t) => t.surfaces.includes('floor')),
      first: cracked[0],
      words: sfm.textures('rust').every((t) => [t.id, t.name, ...t.tags, ...t.packs].join(' ').toLowerCase().includes('rust')),
      vaults: sfm.textures({ surface: 'ceiling', pack: 'medieval', search: 'vault' }).map((t) => t.id),
      steps: sfm.textures({ surface: 'step', category: 'trim' }).length > 0,
      none: sfm.textures({ search: 'no such words anywhere' }),
      badSurface: threw(() => sfm.textures({ surface: 'flor' as never })),
      badKey: threw(() => sfm.textures({ serch: 'rust' } as never)),
      badPack: threw(() => sfm.textures({ pack: 'medival' })),
    };
  });
  expect(r.all).toBeGreaterThan(400);
  expect(r.cracked).toContain('floor_concrete_cracked');
  expect(r.crackedFloors).toBe(true);
  expect(Object.keys(r.first).sort()).toEqual(['avg', 'category', 'id', 'name', 'packs', 'surfaces', 'tags']);
  expect(r.words).toBe(true);
  expect(r.vaults).toContain('ceil_vault');
  expect(r.steps).toBe(true);
  expect(r.none).toEqual([]);
  expect(r.badSurface).toMatch(/must be 'wall', 'floor', 'ceiling', 'step' or 'door', not "flor"\. Did you mean 'floor'\?/);
  expect(r.badKey).toMatch(/has no option "serch"\. Did you mean "search"\?/);
  expect(r.badPack).toMatch(/filter\.pack must be one of .*Did you mean 'medieval'/);
});

test('a corridor restyled as an abandoned hospital and missing textures repaired, each one undo step, are saved, reloaded and exported', async ({
  browser,
}, testInfo) => {
  test.setTimeout(300_000);
  const ctx = await browser.newContext({ acceptDownloads: true });
  const page = await ctx.newPage();
  const errors = collectErrors(page);
  await threeRooms(page, 'Hospital corridor');

  // The corridor, named by its rectangle, becomes an abandoned hospital: floor, ceiling, walls, light.
  const styled = await page.evaluate(() => {
    const sfm = window.sfm;
    const steps = sfm.history().undo.length;
    const r = sfm.applyRoomStyle({ x: 9, y: 5, w: 10, h: 4 }, 'abandoned_hospital');
    const after = sfm.history().undo.length - steps;
    const look = (x: number, y: number) => {
      const c = sfm.getCell(x, y)!;
      return { wall: c.wall, floor: c.floor, ceiling: c.ceiling, light: c.light, lightFx: c.lightFx ?? null };
    };
    const styledCell = look(13, 7);
    const wall = look(13, 5).wall;
    const roomA = look(5, 7);
    const door = sfm.getCell(9, 6)!.door;
    sfm.undo();
    const undone = look(13, 7);
    sfm.redo();
    return { r, after, styledCell, wall, roomA, door, undone, redone: look(13, 7), things: sfm.things().length };
  });
  expect(styled.r).toEqual({ style: 'abandoned_hospital', rooms: 1, cells: 16, walls: 22, furniture: 0 });
  expect(styled.after).toBe(1);
  expect(styled.styledCell).toEqual({ wall: styled.styledCell.wall, floor: 'floor_tile_cracked', ceiling: 'ceil_grid_exposed', light: 40, lightFx: 'flicker' });
  expect(styled.wall).toBe('wall_mold');
  expect([styled.roomA.floor, styled.roomA.ceiling]).toEqual(['floor_concrete', 'ceil_panels']);
  expect(styled.door).toBeTruthy();
  expect(styled.undone.floor).toBe('floor_concrete');
  expect(styled.redone.floor).toBe('floor_tile_cracked');
  expect(styled.things).toBe(2); // no furniture unless asked

  // Room C's floor only becomes terrazzo; then every wall_concrete on the map becomes brick.
  const replaced = await page.evaluate(() => {
    const sfm = window.sfm;
    const steps = sfm.history().undo.length;
    const floorC = sfm.replaceTexture('floor_concrete', 'floor_terrazzo', { surface: 'floor', rooms: { x: 21, y: 7 } })!;
    const ceilingOnly = sfm.replaceTexture('wall_concrete', 'wall_brick', { surface: 'ceiling' })!;
    const walls = sfm.replaceTexture('wall_concrete', 'wall_brick')!;
    return {
      floorC,
      ceilingOnly: ceilingOnly.replaced,
      walls: walls.surfaces,
      steps: sfm.history().undo.length - steps,
      c: sfm.getCell(21, 7)!.floor,
      a: sfm.getCell(5, 7)!.floor,
      aWall: sfm.getCell(2, 7)!.wall,
      corridorWall: sfm.getCell(13, 5)!.wall,
    };
  });
  expect(replaced.floorC.surfaces).toMatchObject({ wall: 0, ceiling: 0, step: 0, door: 0 });
  expect(replaced.floorC.surfaces.floor).toBeGreaterThanOrEqual(42);
  expect(replaced.floorC.maps).toHaveLength(1);
  expect(replaced.ceilingOnly).toBe(0);
  expect(replaced.walls.wall).toBeGreaterThan(30);
  expect(replaced.walls.floor).toBe(0);
  expect(replaced.steps).toBe(2); // the ceiling-only one changed nothing, so it is no step
  expect([replaced.c, replaced.a, replaced.aWall, replaced.corridorWall]).toEqual(['floor_terrazzo', 'floor_concrete', 'wall_brick', 'wall_mold']);

  // Room A gets a look of its own, then its floor and ceiling go back to the defaults.
  const reset = await page.evaluate(() => {
    const sfm = window.sfm;
    const own = sfm.applyRoomStyle({ x: 5, y: 7 }, { floor: 'floor_grate', ceiling: 'ceil_metal', light: 30 });
    const grate = sfm.getCell(5, 7)!.floor;
    const back = sfm.resetRoomTextures({ x: 5, y: 7 }, { surfaces: ['floor', 'ceiling'] });
    const c = sfm.getCell(5, 7)!;
    return { own, grate, back, floor: c.floor, ceiling: c.ceiling, light: c.light, wall: sfm.getCell(2, 7)!.wall };
  });
  expect(reset.own).toMatchObject({ style: null, rooms: 1, cells: 42, walls: 0 });
  expect(reset.grate).toBe('floor_grate');
  expect(reset.back).toEqual({ rooms: 1, cells: 42, walls: 0 });
  expect([reset.floor, reset.ceiling, reset.light, reset.wall]).toEqual(['floor_concrete', 'ceil_panels', 30, 'wall_brick']);

  // Broken references: a backup whose terrazzo and brick are gone (as from an older or edited file).
  await page.evaluate(() => window.sfm.save());
  const backup = await page.evaluate(async () => (await window.sfm.backupFile()).base64);
  const entries = await readZip(new Uint8Array(Buffer.from(backup, 'base64')));
  const json = new TextDecoder()
    .decode(entries.get('project.json')!)
    .replaceAll('"floor_terrazzo"', '"floor_terrazzo_gone"')
    .replaceAll('"wall_brick"', '"wall_brick_gone"');
  entries.set('project.json', new TextEncoder().encode(json));
  const broken = Buffer.from(await createZip([...entries].map(([name, data]) => ({ name, data })))).toString('base64');
  const repaired = await page.evaluate(async (b64) => {
    const sfm = window.sfm;
    const id = await sfm.importBackup(b64);
    const missing = () => sfm.problems().filter((p) => p.id.startsWith('missing-texture')).length;
    const before = missing();
    const steps = sfm.history().undo.length;
    const floors = sfm.replaceTexture(null, 'floor_terrazzo', { surface: 'floor' })!;
    const rest = sfm.replaceTexture(null)!;
    return {
      id,
      before,
      after: missing(),
      steps: sfm.history().undo.length - steps,
      floors: floors.surfaces,
      rest: rest.surfaces,
      c: sfm.getCell(21, 7)!.floor,
      aWall: sfm.getCell(2, 7)!.wall,
      corridor: sfm.getCell(13, 7)!.floor,
    };
  }, broken);
  expect(repaired.id).toBeTruthy();
  expect(repaired.before).toBeGreaterThan(0);
  expect(repaired.after).toBe(0);
  expect(repaired.steps).toBe(2);
  expect(repaired.floors.floor).toBeGreaterThanOrEqual(42);
  expect(repaired.floors.wall).toBe(0);
  expect(repaired.rest.wall).toBeGreaterThan(30);
  expect([repaired.c, repaired.aWall, repaired.corridor]).toEqual(['floor_terrazzo', 'wall_concrete', 'floor_tile_cracked']);

  // Saved, and opened again after a reload.
  expect(await page.evaluate(() => window.sfm.save())).toBe(true);
  await page.reload();
  await page.waitForFunction(() => !!window.sfm);
  await page.evaluate((pid) => window.sfm.openProject(pid), repaired.id!);
  const reloaded = await page.evaluate(() => {
    const c = window.sfm.getCell(13, 7)!;
    return { floor: c.floor, ceiling: c.ceiling, wall: window.sfm.getCell(13, 5)!.wall, c: window.sfm.getCell(21, 7)!.floor };
  });
  expect(reloaded).toEqual({ floor: 'floor_tile_cracked', ceiling: 'ceil_grid_exposed', wall: 'wall_mold', c: 'floor_terrazzo' });

  // Exported as a web page: its map has the new textures, and their pictures are in the file.
  await expect(page.getByTestId('editor')).toBeVisible();
  await page.getByTestId('export-button').click();
  await expect(page.getByTestId('export-dialog')).toBeVisible();
  await page.getByTestId('export-platform-html').click();
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByTestId('export-go').click()]);
  const file = testInfo.outputPath('surfaces.html');
  await download.saveAs(file);
  await expect(page.getByTestId('export-done')).toContainText('Saved');
  const html = readFileSync(file, 'latin1');
  const tag = /<script[^>]*id="sfm-game"[^>]*>([^<]*)<\/script>/.exec(html);
  expect(tag, 'the game data').not.toBeNull();
  const zip = await readZip(new Uint8Array(Buffer.from(tag![1], 'base64')));
  const map = savedFloor(new TextDecoder().decode(zip.get('project.json')!));
  expect([map.at(13, 7).floor, map.at(13, 7).ceiling, map.at(13, 5).wall, map.at(21, 7).floor]).toEqual([
    'floor_tile_cracked',
    'ceil_grid_exposed',
    'wall_mold',
    'floor_terrazzo',
  ]);
  for (const t of ['floor_tile_cracked', 'ceil_grid_exposed', 'wall_mold', 'floor_terrazzo']) {
    // As the build puts each picture in: lossless WebP when that is smaller (tools/vite-webp.mjs), else the PNG.
    const { url } = builtinDataUrl(readFileSync(resolve('src/assets/builtin/textures', `${t}.png`)), resolve('node_modules/.cache/sfm-webp'));
    expect(html.includes(url), `${t}.png inside the exported page`).toBe(true);
  }
  expect(errors).toEqual([]);
  await ctx.close();
});

test('the room calls refuse what is not there, name the nearest, add furniture only when asked, and wait while the owner draws', async ({ page }) => {
  await threeRooms(page, 'Refusals');
  const r = await page.evaluate(() => {
    const sfm = window.sfm;
    const threw = (f: () => unknown) => {
      try {
        f();
        return 'no error';
      } catch (e) {
        return (e as Error).message;
      }
    };
    const refused = (f: () => unknown) => ({ answer: f(), code: sfm.lastError()?.code ?? null });
    const steps = sfm.history().undo.length;
    const out = {
      style: threw(() => sfm.applyRoomStyle({ x: 5, y: 7 }, 'abandoned_hospitl')),
      surfaces: threw(() => sfm.applyRoomStyle({ x: 5, y: 7 }, 'lab', { surfaces: ['flor' as never] })),
      option: threw(() => sfm.applyRoomStyle({ x: 5, y: 7 }, 'lab', { furnture: true } as never)),
      roomKey: threw(() => sfm.applyRoomStyle({ x: 5, yy: 7 } as never, 'lab')),
      ownLook: threw(() => sfm.applyRoomStyle({ x: 5, y: 7 }, { floor: 'floor_grat' })),
      from: threw(() => sfm.replaceTexture('floor_concrte', 'floor_grate')),
      to: threw(() => sfm.replaceTexture('floor_concrete', 'floor_grat')),
      sky: threw(() => sfm.replaceTexture('ceil_panels', 'sky')),
      map: threw(() => sfm.replaceTexture('floor_concrete', 'floor_grate', { map: 'no-such-map' })),
      noTo: threw(() => sfm.replaceTexture('floor_concrete')),
      surface: threw(() => sfm.replaceTexture('floor_concrete', 'floor_grate', { surface: 'flor' as never })),
      wall: refused(() => sfm.applyRoomStyle({ x: 2, y: 7 }, 'lab')),
      offMap: refused(() => sfm.applyRoomStyle({ x: 999, y: 7 }, 'lab')),
      empty: refused(() => sfm.applyRoomStyle([], 'lab')),
      noSelection: refused(() => sfm.resetRoomTextures('selection')),
      inList: refused(() =>
        sfm.replaceTexture('floor_concrete', 'floor_grate', {
          rooms: [
            { x: 5, y: 7 },
            { x: 9, y: 6 },
          ],
        }),
      ),
      unused: sfm.replaceTexture('floor_grate', 'floor_lab'),
      steps: sfm.history().undo.length - steps,
      things: sfm.things().length,
    };
    // Furniture comes only when asked, and stays inside the rooms named.
    const lab = sfm.applyRoomStyle(
      [
        { x: 5, y: 7 },
        { x: 21, y: 7 },
      ],
      'lab',
      { furniture: true },
    )!;
    const inside = sfm.things().filter((t) => t.type !== 'player_start' && t.type !== 'exit');
    return {
      ...out,
      lab,
      added: sfm.things().length - out.things,
      allInside: inside.every((t) => (t.x >= 3 && t.x < 9 && t.y >= 4 && t.y < 11) || (t.x >= 19 && t.x < 25 && t.y >= 4 && t.y < 11)),
      labFloor: [sfm.getCell(5, 7)!.floor, sfm.getCell(21, 7)!.floor, sfm.getCell(13, 7)!.floor],
    };
  });
  expect(r.style).toMatch(/no room style "abandoned_hospitl"\. Did you mean 'abandoned_hospital'/);
  expect(r.surfaces).toMatch(/opts\.surfaces\[0\] must be one of 'floor', 'ceiling', 'walls', not "flor"\. Did you mean 'floor'/);
  expect(r.option).toMatch(/has no option "furnture"\. Did you mean "furniture"\?/);
  expect(r.roomKey).toMatch(/yy/);
  expect(r.ownLook).toMatch(/"floor_grat" is not a texture\. Did you mean .*'floor_grate'/);
  expect(r.from).toMatch(/"floor_concrte" is not a texture, and nothing uses it\. Did you mean .*'floor_concrete'/);
  expect(r.to).toMatch(/"floor_grat" is not a texture\. Did you mean .*'floor_grate'/);
  expect(r.sky).toMatch(/'sky' is only for ceilings/);
  expect(r.map).toMatch(/"no-such-map" is not a map of this project/);
  expect(r.noTo).toMatch(/give the texture to put in place of "floor_concrete"/);
  expect(r.surface).toMatch(/not "flor"\. Did you mean 'floor'\?/);
  expect(r.wall).toEqual({ answer: null, code: 'not_open_floor' });
  expect(r.offMap).toEqual({ answer: null, code: 'off_map' });
  expect(r.empty).toEqual({ answer: null, code: 'nothing_given' });
  expect(r.noSelection).toEqual({ answer: null, code: 'nothing_selected' });
  expect(r.inList).toEqual({ answer: null, code: 'not_open_floor' }); // (9, 6) is a door
  expect(r.unused).toMatchObject({ replaced: 0 });
  expect(r.steps).toBe(0); // nothing refused changed anything
  expect(r.lab).toMatchObject({ style: 'lab', rooms: 2, cells: 84 });
  expect(r.lab.furniture).toBeGreaterThan(0);
  expect(r.added).toBe(r.lab.furniture);
  expect(r.allInside).toBe(true);
  expect(r.labFloor).toEqual(['floor_lab', 'floor_lab', 'floor_concrete']);

  // While the owner holds the mouse down, the three calls that change rooms answer busy; a search still works.
  await page.evaluate(() => window.sfm.setTool('wall'));
  const p = await cellPoint(page, 30, 30);
  const q = await cellPoint(page, 33, 30);
  await page.mouse.move(p.x, p.y);
  await page.mouse.down();
  await page.mouse.move(q.x, q.y, { steps: 4 });
  const during = await page.evaluate(() => {
    const sfm = window.sfm;
    const busy = (f: () => unknown) => ({ answer: f(), code: sfm.lastError()?.code ?? null });
    return {
      style: busy(() => sfm.applyRoomStyle({ x: 5, y: 7 }, 'abandoned_hospital')),
      replace: busy(() => sfm.replaceTexture('floor_lab', 'floor_grate')),
      reset: busy(() => sfm.resetRoomTextures({ x: 5, y: 7 })),
      search: sfm.textures({ surface: 'floor', search: 'grate' }).length > 0,
      floor: sfm.getCell(5, 7)!.floor,
    };
  });
  await page.mouse.up();
  expect(during).toEqual({
    style: { answer: null, code: 'busy' },
    replace: { answer: null, code: 'busy' },
    reset: { answer: null, code: 'busy' },
    search: true,
    floor: 'floor_lab',
  });
});

test('sfm.story.addDocument without text starts with one empty page, as the editor does', async ({ page }) => {
  await page.goto('/');
  await page.waitForFunction(() => !!window.sfm);
  const r = await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('Pages', 'empty');
    const blank = sfm.story.addDocument('Blank');
    const given = sfm.story.addDocument('Given', { text: 'Run.' });
    const docs = sfm.getProject()!.story.documents;
    return { blank: docs.find((d) => d.id === blank)!.pages, given: docs.find((d) => d.id === given)!.pages };
  });
  expect(r.blank).toEqual([{ text: '', image: null }]);
  expect(r.given).toEqual([{ text: 'Run.', image: null }]);
});

test('unsaved changes left when a script opened another project are offered back with that reason, and after a reload with the page as the reason', async ({
  page,
}) => {
  await page.goto('/');
  await page.waitForFunction(() => !!window.sfm);
  const first = await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('Left here', 'empty');
    const id = sfm.getProject()!.id;
    await sfm.save();
    sfm.createRoom(2, 2, 8, 8);
    await sfm.newProject('Elsewhere', 'empty');
    await sfm.openProject(id);
    return id;
  });
  const dialog = page.getByTestId('recover-dialog');
  await expect(dialog).toContainText('because another project was opened here before they were saved');
  await expect(dialog).not.toContainText('closed or refreshed');
  await page.reload();
  await page.waitForFunction(() => !!window.sfm);
  await page.evaluate((id) => window.sfm.openProject(id), first);
  await expect(dialog).toContainText('probably because the page was closed or refreshed');
});

test('a restyle with surfaces changes only those; furniture keeps off lifts, water, holes and stairs; open and sky stay where they belong', async ({
  page,
}) => {
  await threeRooms(page, 'Only the floor');
  const r = await page.evaluate(() => {
    const sfm = window.sfm;
    const threw = (f: () => unknown) => {
      try {
        f();
        return 'no error';
      } catch (e) {
        return (e as Error).message;
      }
    };
    const look = (x: number, y: number) => {
      const c = sfm.getCell(x, y)!;
      return { floor: c.floor, ceiling: c.ceiling, light: c.light, lightFx: c.lightFx ?? null };
    };
    const before = look(5, 7);
    sfm.applyRoomStyle({ x: 5, y: 7 }, 'abandoned_hospital', { surfaces: ['floor'] });
    const floorOnly = look(5, 7);
    sfm.applyRoomStyle({ x: 5, y: 7 }, 'abandoned_hospital', { surfaces: ['ceiling'], light: true });
    const withLight = look(5, 7);
    // Room C gets a lift, water, a hole and a step; the lab's furniture keeps off all of them.
    sfm.setLift([{ x: 24, y: 4 }], { to: 8 });
    sfm.setWater({ x: 19, y: 9, w: 2, h: 2 }, { depth: 'shallow' });
    sfm.paint([{ x: 24, y: 10 }], 'floor', 'open');
    sfm.select([{ x: 19, y: 4 }]);
    sfm.setHeights({ floorHeight: 2 });
    const res = sfm.applyRoomStyle({ x: 21, y: 7 }, 'lab', { furniture: true })!;
    const bad = sfm
      .things()
      .filter((t) => t.type === 'decoration')
      .map((t) => sfm.getCell(Math.floor(t.x), Math.floor(t.y))!)
      .filter((c) => c.lift || c.water || c.floor === 'open' || c.floorHeight !== 0);
    return {
      before,
      floorOnly,
      withLight,
      furniture: res.furniture,
      bad: bad.length,
      openWall: threw(() => sfm.applyRoomStyle({ x: 5, y: 7 }, { wall: 'open' })),
      openCeiling: threw(() => sfm.paint([{ x: 5, y: 7 }], 'ceiling', 'open')),
      skyWall: threw(() => sfm.paint([{ x: 2, y: 7 }], 'wall', 'sky')),
      skyFloor: threw(() => sfm.fill(5, 7, 'floor', 'sky')),
    };
  });
  expect(r.floorOnly).toEqual({ ...r.before, floor: 'floor_tile_cracked' });
  expect(r.withLight).toEqual({ floor: 'floor_tile_cracked', ceiling: 'ceil_grid_exposed', light: 40, lightFx: 'flicker' });
  expect(r.furniture).toBeGreaterThan(0);
  expect(r.bad).toBe(0);
  expect(r.openWall).toMatch(/'open' \(a hole\) is only for floors/);
  expect(r.openCeiling).toMatch(/'open' \(a hole\) is only for floors, not ceilings/);
  expect(r.skyWall).toMatch(/'sky' is only for ceilings, not walls/);
  expect(r.skyFloor).toMatch(/'sky' is only for ceilings, not floors/);
});

test('old open walls are found by the checker and repaired; names, lifts and quick saves refuse or explain plainly', async ({ page }) => {
  test.setTimeout(180_000);
  await threeRooms(page, 'Old file');
  // An older file can hold a wall of 'open' (a hole): the checker finds it and replaceTexture(null) mends it.
  const b64 = await page.evaluate(async () => {
    window.sfm.paint([{ x: 2, y: 7 }], 'wall', 'wall_brick');
    window.sfm.paint([{ x: 5, y: 7 }], 'ceiling', 'ceil_metal');
    return (await window.sfm.backupFile()).base64;
  });
  const entries = await readZip(new Uint8Array(Buffer.from(b64, 'base64')));
  const json = new TextDecoder().decode(entries.get('project.json')!).replaceAll('"wall_brick"', '"open"').replaceAll('"ceil_metal"', '"open"');
  entries.set('project.json', new TextEncoder().encode(json));
  const old = Buffer.from(await createZip([...entries].map(([name, data]) => ({ name, data })))).toString('base64');
  const mended = await page.evaluate(async (b) => {
    const sfm = window.sfm;
    await sfm.importBackup(b);
    const found = sfm.problems().filter((p) => p.id.startsWith('missing-texture'));
    const r = sfm.replaceTexture(null)!;
    return {
      found: found.map((p) => p.message),
      surfaces: r.surfaces,
      left: sfm.problems().filter((p) => p.id.startsWith('missing-texture')).length,
      wall: sfm.getCell(2, 7)!.wall,
      ceiling: sfm.getCell(5, 7)!.ceiling,
    };
  }, old);
  expect(mended.found).toEqual([expect.stringMatching(/"open" is used where it is no texture \(a hole only goes in a floor\)/)]);
  expect(mended.surfaces).toMatchObject({ wall: 1, ceiling: 1 });
  expect([mended.left, mended.wall, mended.ceiling]).toEqual([0, 'wall_concrete', 'ceil_panels']);

  const r = await page.evaluate(async () => {
    const sfm = window.sfm;
    const threw = async (f: () => unknown) => {
      try {
        await f();
        return 'no error';
      } catch (e) {
        return (e as Error).message;
      }
    };
    const long = 'N'.repeat(100_000);
    const out = {
      art: await threw(() => sfm.addArt(long, 'texture', [['#ffffff']])),
      art80: typeof (await sfm.addArt('A'.repeat(80), 'texture', [['#ffffff']])),
      project: await threw(() => sfm.newProject(long, 'empty')),
      map: await threw(() => sfm.addMap('empty', 'M'.repeat(81))),
      speaker: await threw(() => sfm.addSpeaker('S'.repeat(61))),
      liftHigh: await threw(() => sfm.setLift([{ x: 5, y: 7 }], { to: 500 })),
      liftHalf: await threw(() => sfm.setLift([{ x: 5, y: 7 }], { to: 2.5 })),
      projects: sfm.listProjects().filter((p) => p.name.length > 80).length,
    };
    // A line shown once something is killed names a real object (an enemy placed on a map).
    const boss = sfm.placeThing(4, 4, 'enemy_zombie')!;
    const talk = sfm.addDialogue('After the fight');
    const killed = {
      boss,
      real: typeof sfm.addLine(talk, 'The boss is down.', { when: { if: 'killed', thing: boss } }),
      typo: await threw(() => sfm.addLine(talk, 'Gone?', { when: { if: 'killed', thing: `${boss}x` } })),
      made: await threw(() => sfm.addLine(talk, 'Gone?', { when: { if: 'killed', thing: 'the boss' } })),
    };
    const helpPlay = sfm.help('play');
    // A lift whose floor is raised to its top stops being a lift at once, as it would when the project is opened again.
    sfm.setLift([{ x: 6, y: 7 }], { to: 8 });
    sfm.select([{ x: 6, y: 7 }]);
    sfm.setHeights({ floorHeight: 8 });
    const lift = sfm.getCell(6, 7)!.lift ?? null;
    // Quick save and quick load that cannot work say why.
    await sfm.play.start();
    sfm.play.holdTime(true);
    const load = [sfm.play.quickLoad(), sfm.lastError()?.code ?? null];
    // A game is running but nothing on screen can be skipped.
    const skipPlaying = [sfm.shell.skipStory(), sfm.lastError()?.code ?? null];
    sfm.play.damage(1000);
    const save = [sfm.play.quickSave(), sfm.lastError()?.code ?? null];
    sfm.play.stop();
    // API-46: stop closes the game and its screens at once (QGN-4), so afterwards there is no game to skip in.
    const skip = [sfm.shell.skipStory(), sfm.lastError()?.code ?? null];
    return { ...out, lift, load, save, skip, skipPlaying, killed, helpPlay };
  });
  expect(r.killed.real).toBe('string');
  expect(r.killed.typo).toContain(`when.thing: there is no object "${r.killed.boss}x" on this project's maps. Did you mean '${r.killed.boss}'`);
  expect(r.killed.made).toMatch(/there is no object "the boss".*Give the id placeThing answered/);
  expect(r.helpPlay).toMatch(/^sfm\.play: \d+ calls\./);
  expect(r.helpPlay).toContain('play.quickSave()');
  expect(r.art).toMatch(/addArt: name is 100000 letters long; a name can have up to 80/);
  expect(r.art80).toBe('string');
  expect(r.project).toMatch(/newProject: name is 100000 letters long/);
  expect(r.map).toMatch(/addMap: name is 81 letters long/);
  expect(r.speaker).toMatch(/addSpeaker: name is 61 letters long; a name can have up to 60/);
  expect(r.liftHigh).toMatch(/lift\.to must be a whole number of steps from -64 to 128, not 500/);
  expect(r.liftHalf).toMatch(/not 2\.5/);
  expect(r.projects).toBe(0);
  expect(r.lift).toBeNull();
  expect(r.load).toEqual([null, 'no_quick_save']);
  expect(r.save).toEqual([false, 'cannot_save']);
  expect(r.skipPlaying).toEqual([false, 'nothing_to_skip']);
  expect(r.skip).toEqual([false, 'not_here']);
});

test('a picture with a very long name (from an old file) shows cut short and the page does not freeze', async ({ page }) => {
  test.setTimeout(180_000);
  await threeRooms(page, 'Long name');
  const b64 = await page.evaluate(async () => {
    await window.sfm.addArt('Long', 'texture', [['#ffffff']]);
    return (await window.sfm.backupFile()).base64;
  });
  const entries = await readZip(new Uint8Array(Buffer.from(b64, 'base64')));
  const json = new TextDecoder().decode(entries.get('project.json')!).replace(/"name":\s*"Long"/, `"name":"${'N'.repeat(100_000)}"`);
  expect(json).toContain('N'.repeat(1000));
  entries.set('project.json', new TextEncoder().encode(json));
  const old = Buffer.from(await createZip([...entries].map(([name, data]) => ({ name, data })))).toString('base64');
  const r = await page.evaluate(async (b) => {
    const sfm = window.sfm;
    await sfm.importBackup(b);
    // The longest the page stands still over the next two seconds (the Walls list shows the picture's card).
    let worst = 0;
    let last = performance.now();
    const beat = setInterval(() => {
      const now = performance.now();
      worst = Math.max(worst, now - last);
      last = now;
    }, 10);
    await new Promise((done) => setTimeout(done, 2000));
    clearInterval(beat);
    const card = [...document.querySelectorAll('.tex-card-name')].map((e) => e.textContent ?? '').find((t) => t.startsWith('NNNN'));
    return { worst: Math.round(worst), card: card?.length ?? -1, kept: sfm.art().find((a) => a.name.startsWith('NNNN'))?.name.length };
  }, old);
  console.log(JSON.stringify(r));
  expect(r.worst).toBeLessThan(1000);
  expect(r.kept).toBe(100_000);
  if (r.card >= 0) expect(r.card).toBeLessThanOrEqual(48);
});

test('every texture call keeps open and sky in their place; long names, texts and searches are refused with their limit; step uses count only faces that show', async ({
  page,
}) => {
  await page.goto('/');
  await page.waitForFunction(() => !!window.sfm);
  const r = await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('Limits', 'empty');
    sfm.createRoom(2, 2, 12, 10);
    sfm.createRoom(20, 2, 10, 8);
    const threw = async (f: () => unknown) => {
      try {
        await f();
        return 'no error';
      } catch (e) {
        return (e as Error).message;
      }
    };
    sfm.select([{ x: 5, y: 5 }]);
    const out = {
      connect: await threw(() => sfm.connect({ x: 13, y: 5 }, { x: 20, y: 5 }, { wall: 'open' })),
      door: await threw(() => sfm.placeDoor(13, 6, { texture: 'sky' })),
      ceiling: await threw(() => sfm.setTexture('ceiling', 'open')),
      plan: await threw(() => sfm.buildLevel({ rooms: [{ id: 'a', x: 2, y: 2, w: 8, h: 8, floor: 'sky' }], start: 'a' })),
      search: await threw(() => sfm.textures({ search: 'a '.repeat(50_000) })),
      words: await threw(() => sfm.textures({ search: Array.from({ length: 21 }, (_, i) => `w${i}`).join(' ') })),
      emoji: await threw(() => sfm.addArt('😀'.repeat(41), 'texture', [['#ffffff']])),
      boss: await threw(() => sfm.setThingProps(sfm.placeThing(8, 8, 'enemy_zombie')!, { name: 'N'.repeat(41) })),
      boss40: sfm.setThingProps(sfm.things().find((t) => t.type === 'enemy_zombie')!.id, { name: 'N'.repeat(40) }),
      music: await threw(() => sfm.makeMusic({ name: 'm'.repeat(81) })),
      steps: sfm.replaceTexture('wall_concrete', 'wall_brick')!.surfaces.step,
    };
    // A floor made to hurt without its picture is pointed out.
    sfm.setHazard([{ x: 5, y: 8 }], 'acid', false);
    return { ...out, problems: sfm.problems().map((p) => p.message) };
  });
  expect(r.connect).toMatch(/wall: 'open' \(a hole\) is only for floors, not for a wall\./);
  expect(r.door).toMatch(/placeDoor: 'sky' is only for ceilings, not doors\./);
  expect(r.ceiling).toMatch(/setTexture: 'open' \(a hole\) is only for floors, not ceilings\./);
  expect(r.plan).toMatch(/sfm\.buildLevel: rooms\[0\]\.floor: 'sky' is only for ceilings, not for a floor\./);
  expect(r.search).toMatch(/filter\.search is 100000 letters long; give a few words \(up to 200 letters\)/);
  expect(r.words).toMatch(/filter\.search has 21 different words; give up to 20\./);
  expect(r.emoji).toMatch(/addArt: name is 82 letters long \(an emoji counts as 2\); a name can have up to 80\./);
  expect(r.boss).toMatch(/name is 41 letters long; a name shown in the game can have up to 40\./);
  expect(r.boss40).toBe(true);
  expect(r.music).toMatch(/makeMusic: name is 81 letters long; the game keeps up to 80\./);
  expect(r.steps).toBe(0);
  expect(r.problems).toContain('1 floor cell hurts (lava, acid or slime) but looks like ordinary floor.');
});
