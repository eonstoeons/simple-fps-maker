/**
 * Critic 3 (API) probes: exploratory runs that log what the app does. Not held-out tests: the
 * findings that matter are written up in critic3-api-heldout.spec.ts.
 */
import { expect, test, type Page } from '@playwright/test';
import { cellPoint } from './helpers';

async function open(page: Page, name: string, template: 'empty' | 'starter-room' = 'empty'): Promise<void> {
  await page.goto('/');
  await page.waitForFunction(() => !!window.sfm);
  await page.evaluate(([n, t]) => window.sfm.newProject(n, t), [name, template] as const);
  await expect(page.getByTestId('editor')).toBeVisible();
}

test('P1 new room calls: light with surfaces, repeats, furniture twice, duplicates, sky, holes, lifts, water', async ({ page }) => {
  await open(page, 'P1');
  const r = await page.evaluate(() => {
    const sfm = window.sfm;
    const out: Record<string, unknown> = {};
    sfm.createRoom(2, 2, 10, 8); // A inside 3..10, 3..8
    sfm.createRoom(11, 2, 10, 8); // B inside 12..19, 3..8 (wall x=11 shared)
    sfm.placeDoor(11, 5);
    sfm.placePlayerStart(4, 5, 0);
    sfm.placeThing(19, 5, 'exit');
    const look = (x: number, y: number) => {
      const c = sfm.getCell(x, y)!;
      return { floor: c.floor, ceiling: c.ceiling, wall: c.wall, light: c.light, lightFx: c.lightFx ?? null };
    };
    out.before = look(5, 5);
    let s = sfm.history().undo.length;
    out.floorOnly = sfm.applyRoomStyle({ x: 5, y: 5 }, 'abandoned_hospital', { surfaces: ['floor'] });
    out.afterFloorOnly = { cell: look(5, 5), wall: look(2, 5).wall, steps: sfm.history().undo.length - s };
    s = sfm.history().undo.length;
    out.again = sfm.applyRoomStyle({ x: 5, y: 5 }, 'abandoned_hospital', { surfaces: ['floor'] });
    out.againSteps = sfm.history().undo.length - s;
    s = sfm.history().undo.length;
    out.resetSame = sfm.resetRoomTextures({ x: 15, y: 5 });
    out.resetSameSteps = sfm.history().undo.length - s;
    s = sfm.history().undo.length;
    out.replaceSame = sfm.replaceTexture('floor_concrete', 'floor_concrete');
    out.replaceSameSteps = sfm.history().undo.length - s;
    const t0 = sfm.things().length;
    out.furn1 = sfm.applyRoomStyle({ x: 15, y: 5 }, 'lab', { furniture: true });
    const t1 = sfm.things().length;
    s = sfm.history().undo.length;
    out.furn2 = sfm.applyRoomStyle({ x: 15, y: 5 }, 'lab', { furniture: true });
    out.furn2Steps = sfm.history().undo.length - s;
    const t2 = sfm.things().length;
    out.dup = sfm.applyRoomStyle([{ x: 15, y: 5 }, { x: 16, y: 6 }], 'office', { furniture: true });
    const t3 = sfm.things().length;
    out.furnCounts = [t1 - t0, t2 - t1, t3 - t2];
    const pos = sfm.things().map((t) => `${Math.floor(t.x)},${Math.floor(t.y)}`);
    out.stacked = pos.length - new Set(pos).size;
    out.problems = sfm.problems().map((p) => `${p.severity} ${p.id}: ${p.message}`);
    return out;
  });
  console.log(JSON.stringify(r, null, 1));
});

test('P2 sky, holes, lifts, water, hazard floors under applyRoomStyle and replaceTexture', async ({ page }) => {
  await open(page, 'P2');
  const r = await page.evaluate(() => {
    const sfm = window.sfm;
    const out: Record<string, unknown> = {};
    sfm.createRoom(2, 2, 12, 10); // inside 3..12, 3..10
    sfm.placePlayerStart(4, 4, 0);
    sfm.paint([{ x: 10, y: 9 }], 'ceiling', 'sky');
    sfm.paint([{ x: 6, y: 9 }], 'floor', 'open');
    sfm.setLift([{ x: 12, y: 3 }], { to: 8 });
    sfm.setWater({ x: 3, y: 9, w: 2, h: 2 }, { depth: 'shallow' });
    out.style = sfm.applyRoomStyle({ x: 5, y: 5 }, 'lab', { furniture: true });
    out.sky = sfm.getCell(10, 9)!.ceiling;
    out.hole = sfm.getCell(6, 9)!.floor;
    out.lift = sfm.getCell(12, 3)!.lift ?? null;
    out.water = sfm.getCell(3, 9)!.water ?? null;
    out.thingsOn = sfm.things().map((t) => ({ type: t.type, x: Math.floor(t.x), y: Math.floor(t.y) }));
    // lava everywhere a concrete floor was
    out.lava = sfm.replaceTexture(sfm.getCell(5, 5)!.floor, 'floor_lava', { surface: 'floor' });
    out.lavaProblems = sfm.problems().map((p) => `${p.severity} ${p.id}: ${p.message}`);
    out.ownLava = sfm.applyRoomStyle({ x: 5, y: 5 }, { floor: 'floor_lava' });
    // repair: sky and holes alone
    out.repair = sfm.replaceTexture(null);
    out.afterRepair = [sfm.getCell(10, 9)!.ceiling, sfm.getCell(6, 9)!.floor];
    // to 'open' over a whole map with a door and lift
    sfm.createRoom(14, 2, 8, 8);
    sfm.placeDoor(14, 6);
    out.open = sfm.replaceTexture('floor_lava', 'open', { surface: 'floor' });
    out.startCell = sfm.getCell(4, 4)!.floor;
    out.openProblems = sfm.problems().map((p) => `${p.severity} ${p.id}: ${p.message}`);
    return out;
  });
  console.log(JSON.stringify(r, null, 1));
});

test.skip('P3 huge room lists and rectangles', async ({ page }) => {
  await open(page, 'P3');
  const r = await page.evaluate(() => {
    const sfm = window.sfm;
    const out: Record<string, string> = {};
    sfm.createRoom(1, 1, 44, 44); out.room = String(sfm.getCell(5, 5)?.kind);
    const time = (name: string, f: () => unknown) => {
      const t = performance.now();
      let res = '';
      try {
        const v = f();
        res = v === null ? `null ${sfm.lastError()?.code}` : JSON.stringify(v).slice(0, 120);
      } catch (e) {
        res = `threw ${(e as Error).message.slice(0, 160)}`;
      }
      out[name] = `${Math.round(performance.now() - t)} ms ${res}`;
    };
    time('style 2000 same room', () => sfm.applyRoomStyle(Array.from({ length: 2000 }, () => ({ x: 5, y: 5 })), 'lab'));
    time('style 20000 same room', () => sfm.applyRoomStyle(Array.from({ length: 20000 }, () => ({ x: 6, y: 5 })), 'office'));
    time('replace rooms 20000', () => sfm.replaceTexture('floor_lab', 'floor_grate', { rooms: Array.from({ length: 20000 }, () => ({ x: 5, y: 5 })) }));
    time('reset 20000', () => sfm.resetRoomTextures(Array.from({ length: 20000 }, () => ({ x: 5, y: 5 }))));
    time('furniture 300 same', () => sfm.applyRoomStyle(Array.from({ length: 300 }, () => ({ x: 5, y: 5 })), 'lab', { furniture: true }));
    out.things = String(sfm.things().length);
    time('rect huge', () => sfm.applyRoomStyle({ x: -1e9, y: -1e9, w: 2e9, h: 2e9 }, 'lab'));
    time('rect 1e308', () => sfm.applyRoomStyle({ x: 0, y: 0, w: 1e308, h: 1e308 }, 'lab'));
    time('rect fraction', () => sfm.applyRoomStyle({ x: 0.5, y: 0, w: 3, h: 3 }, 'lab'));
    time('rect zero', () => sfm.applyRoomStyle({ x: 0, y: 0, w: 0, h: 3 }, 'lab'));
    time('rect off map', () => sfm.applyRoomStyle({ x: 500, y: 500, w: 3, h: 3 }, 'lab'));
    time('cell NaN', () => sfm.applyRoomStyle({ x: NaN, y: 0 }, 'lab'));
    time('null in list', () => sfm.applyRoomStyle([{ x: 5, y: 5 }, null as never], 'lab'));
    time('string style list', () => sfm.applyRoomStyle({ x: 5, y: 5 }, ['lab'] as never));
    time('style null', () => sfm.applyRoomStyle({ x: 5, y: 5 }, null as never));
    time('own look empty', () => sfm.applyRoomStyle({ x: 5, y: 5 }, {}));
    time('own look light 150', () => sfm.applyRoomStyle({ x: 5, y: 5 }, { light: 150 }));
    time('own look lightFx bad', () => sfm.applyRoomStyle({ x: 5, y: 5 }, { lightFx: 'flcker' as never }));
    time('own look sky floor', () => sfm.applyRoomStyle({ x: 5, y: 5 }, { floor: 'sky' }));
    time('own look open floor', () => sfm.applyRoomStyle({ x: 5, y: 5 }, { floor: 'open' }));
    time('own look sky wall', () => sfm.applyRoomStyle({ x: 5, y: 5 }, { wall: 'sky' }));
    time('own look open ceiling', () => sfm.applyRoomStyle({ x: 5, y: 5 }, { ceiling: 'open' }));
    time('own look open wall', () => sfm.applyRoomStyle({ x: 5, y: 5 }, { wall: 'open' }));
    out.openCells = JSON.stringify([sfm.getCell(5, 5), sfm.getCell(1, 5), sfm.problems().map((p) => p.id)]);
    time('repair after open', () => sfm.replaceTexture(null));
    sfm.undo(); sfm.undo();
    time('own look furniture', () => sfm.applyRoomStyle({ x: 5, y: 5 }, { floor: 'floor_grate' }, { furniture: true }));
    time('surfaces empty', () => sfm.applyRoomStyle({ x: 5, y: 5 }, 'lab', { surfaces: [] }));
    time('surfaces string', () => sfm.applyRoomStyle({ x: 5, y: 5 }, 'lab', { surfaces: 'floor' as never }));
    time('surfaces wall singular', () => sfm.applyRoomStyle({ x: 5, y: 5 }, 'lab', { surfaces: ['wall' as never] }));
    time('surface key (singular)', () => sfm.applyRoomStyle({ x: 5, y: 5 }, 'lab', { surface: ['floor'] } as never));
    time('replace surfaces key', () => sfm.replaceTexture('floor_lab', 'floor_grate', { surfaces: ['floor'] } as never));
    time('replace surface walls', () => sfm.replaceTexture('floor_lab', 'floor_grate', { surface: 'walls' as never }));
    time('reset surface key', () => sfm.resetRoomTextures({ x: 5, y: 5 }, { surface: 'floor' } as never));
    time('reset with style', () => sfm.resetRoomTextures({ x: 5, y: 5 }, 'lab' as never));
    time('replace to open no surface', () => sfm.replaceTexture('floor_lab', 'open'));
    time('replace from sky', () => sfm.replaceTexture('sky', 'ceil_panels'));
    time('replace from open', () => sfm.replaceTexture('open', 'floor_grate'));
    time('replace from empty', () => sfm.replaceTexture('', 'floor_grate'));
    time('replace from number', () => sfm.replaceTexture(5 as never, 'floor_grate'));
    time('replace null to sky', () => sfm.replaceTexture(null, 'sky'));
    time('replace map + rooms', () => sfm.replaceTexture('floor_lab', 'floor_grate', { map: 'all', rooms: { x: 5, y: 5 } }));
    time('replace map typo', () => sfm.replaceTexture('floor_lab', 'floor_grate', { map: 'al' }));
    time('textures number', () => sfm.textures(5 as never).length);
    time('textures category typo', () => sfm.textures({ category: 'flor' } as never).length);
    time('textures search number', () => sfm.textures({ search: 5 } as never).length);
    time('textures empty string', () => sfm.textures('').length);
    time('textures null', () => sfm.textures(null as never).length);
    time('roomPresets', () => sfm.roomPresets().length);
    return out;
  });
  console.log(JSON.stringify(r, null, 1));
});
