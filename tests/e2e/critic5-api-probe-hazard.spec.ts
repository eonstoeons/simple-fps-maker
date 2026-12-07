/**
 * Critic 5 (API) probe for API-39: a floor that hurts is never left looking harmless without a word.
 * Every hazard kind, made every way (setHazard with and without its picture, the picture alone, a
 * picture of one kind with the hurt of another), then every restyle, reset and replace there is.
 * Oracle: each cell that hurts either shows a floor that looks like it hurts, or is named by a checker
 * problem. Water that hurts keeps its water and its hurt.
 */
import { expect, test, type Page } from '@playwright/test';
import * as fs from 'node:fs';

const HURT_WORDS = ['lava', 'magma', 'acid', 'slime', 'toxic', 'poison', 'hazard', 'contaminated', 'ooze', 'sludge', 'molten'];

async function open(page: Page): Promise<void> {
  await page.goto('/');
  await page.waitForFunction(() => !!window.sfm);
}

test('H1 restyle, reset and replace on lava, acid and slime made every way: visible or warned', async ({ page }) => {
  test.setTimeout(300_000);
  await open(page);
  const r = await page.evaluate(async (words) => {
    const sfm = window.sfm;
    const tex = sfm.textures({ surface: 'floor' });
    const looks = new Set(tex.filter((t) => [...t.id.split('_'), ...((t as { tags?: string[] }).tags ?? [])].some((w) => words.includes(w))).map((t) => t.id));
    const PIC: Record<string, string> = { lava: 'floor_lava', acid: 'floor_acid', slime: 'floor_slime' };
    const hurts = (c: { kind: string; hazard?: string; floor: string }) =>
      c.kind === 'floor' && c.hazard !== 'none' && !!(c.hazard ?? Object.entries(PIC).find(([, v]) => v === c.floor)?.[0]);
    const kinds = ['lava', 'acid', 'slime'] as const;
    const origins = ['setHazard', 'hazard, picture kept', 'picture only', 'picture of another kind'] as const;
    const ops: [string, () => unknown][] = [
      ['applyRoomStyle lab', () => sfm.applyRoomStyle({ x: 4, y: 4 }, 'lab')],
      ['applyRoomStyle lab furniture', () => sfm.applyRoomStyle({ x: 4, y: 4 }, 'lab', { furniture: true })],
      ['applyRoomStyle own floor', () => sfm.applyRoomStyle({ x: 4, y: 4 }, { floor: 'floor_tile' })],
      ["applyRoomStyle surfaces floor", () => sfm.applyRoomStyle({ x: 4, y: 4 }, 'office', { surfaces: ['floor'] })],
      ['applyRoomStyle rectangle', () => sfm.applyRoomStyle({ x: 2, y: 2, w: 12, h: 10 }, 'cave')],
      ['applyRoomStyle selection', () => (sfm.selectRoom(4, 4), sfm.applyRoomStyle('selection', 'ward'))],
      ['resetRoomTextures', () => sfm.resetRoomTextures({ x: 4, y: 4 })],
      ['resetRoomTextures floor', () => sfm.resetRoomTextures({ x: 4, y: 4 }, { surfaces: ['floor'] })],
      ['replace lava->concrete', () => sfm.replaceTexture('floor_lava', 'floor_concrete')],
      ['replace acid->concrete floor only', () => sfm.replaceTexture('floor_acid', 'floor_concrete', { surface: 'floor' })],
      ['replace slime->tile in room', () => sfm.replaceTexture('floor_slime', 'floor_tile', { rooms: { x: 4, y: 4 } })],
      ['replace lava->acid', () => sfm.replaceTexture('floor_lava', 'floor_acid')],
      ['replace acid->slime all maps', () => sfm.replaceTexture('floor_acid', 'floor_slime', { map: 'all' })],
      ['replace concrete->tile', () => sfm.replaceTexture('floor_concrete', 'floor_tile')],
      ['setTexture floor on the pool', () => (sfm.select([{ x: 6, y: 8 }, { x: 7, y: 8 }]), sfm.setTexture('floor', 'floor_tile'))],
      ['paint floor on the pool', () => sfm.paint([{ x: 6, y: 8 }, { x: 7, y: 8 }], 'floor', 'floor_tile')],
      ['fill from the pool', () => sfm.fill(6, 8, 'floor', 'floor_tile')],
    ];
    const out: unknown[] = [];
    let checked = 0;
    for (const kind of kinds)
      for (const origin of origins) {
        await sfm.newProject(`H1 ${kind} ${origin}`, 'empty');
        sfm.createRoom(2, 2, 12, 10);
        sfm.placePlayerStart(4, 4, 0);
        const pool = [{ x: 6, y: 8 }, { x: 7, y: 8 }, { x: 8, y: 8 }];
        if (origin === 'setHazard') sfm.setHazard(pool, kind);
        else if (origin === 'hazard, picture kept') sfm.setHazard(pool, kind, false);
        else if (origin === 'picture only') sfm.paint(pool, 'floor', PIC[kind]);
        else {
          const other = kind === 'lava' ? 'acid' : 'lava';
          sfm.paint(pool, 'floor', PIC[other]);
          sfm.setHazard(pool, kind, false);
        }
        for (const [name, op] of ops) {
          checked++;
          const steps = sfm.history().undo.length;
          let threw = '';
          try {
            op();
          } catch (e) {
            threw = String((e as Error).message).slice(0, 80);
          }
          const f = sfm.getLevel()!.floors[0];
          const warned = new Set(sfm.problems().filter((p) => p.id.startsWith('hidden-hazard')).flatMap((p) => (p as { cells?: number[] }).cells ?? []));
          const lies: string[] = [];
          for (let y = 3; y <= 10; y++)
            for (let x = 3; x <= 12; x++) {
              const i = y * f.width + x;
              const c = f.cells[i];
              if (hurts(c) && !looks.has(c.floor) && !warned.has(i)) lies.push(`(${x}, ${y}) ${c.floor} hurts (${c.hazard ?? 'picture'})`);
            }
          if (lies.length) out.push({ kind, origin, op: name, threw, lies });
          if (sfm.history().undo.length > steps) sfm.undo();
          // The hazard set up for this room is still there for the next one.
          if (!sfm.getLevel()!.floors[0].cells.some((c) => hurts(c))) out.push({ kind, origin, op: name, note: 'setup lost' });
        }
      }
    return { checked, out };
  }, HURT_WORDS);
  fs.writeFileSync('.agents/critic5-api/probe-hazard-h1.json', JSON.stringify(r, null, 1));
  expect(r.out).toEqual([]);
});

test('H2 water that burns keeps its water and its burn through restyle, reset and replace', async ({ page }) => {
  await open(page);
  const r = await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('H2', 'empty');
    sfm.createRoom(2, 2, 12, 10);
    sfm.placePlayerStart(4, 4, 0);
    sfm.setWater({ x: 6, y: 6, w: 3, h: 2 }, { depth: 'shallow', colour: 'sewer', hazard: 'acid' });
    const water = () => JSON.stringify(sfm.getCell(7, 7)!.water ?? null) + ' ' + sfm.getCell(7, 7)!.floorHeight;
    const before = water();
    const after: Record<string, string> = {};
    for (const [name, op] of [
      ['restyle', () => sfm.applyRoomStyle({ x: 4, y: 4 }, 'sewer', { furniture: true })],
      ['reset', () => sfm.resetRoomTextures({ x: 4, y: 4 })],
      ['replace', () => sfm.replaceTexture('floor_concrete', 'floor_tile')],
    ] as const) {
      const steps = sfm.history().undo.length;
      op();
      after[name] = water();
      if (sfm.history().undo.length > steps) sfm.undo();
    }
    return { before, after };
  });
  for (const [k, v] of Object.entries(r.after)) expect(v, k).toBe(r.before);
});

test('H3 the Classic template: its lava hall restyled, reset and replaced, in the editor and in play', async ({ page }) => {
  test.setTimeout(180_000);
  await open(page);
  const r = await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('H3', 'classic' as never);
    const lavaCells = () => {
      const f = sfm.getLevel()!.floors[0];
      return f.cells.map((c, i) => (c.kind === 'floor' && (c.floor === 'floor_lava' || c.hazard === 'lava') ? `${i % f.width},${Math.floor(i / f.width)}:${c.floor}:${c.hazard ?? '-'}` : '')).filter(Boolean);
    };
    const base = lavaCells();
    const out: Record<string, { lava: string[]; warned: string[] }> = {};
    for (const [name, op] of [
      ['restyle hall', () => sfm.applyRoomStyle({ x: 24, y: 20 }, 'office', { furniture: true })],
      ['reset hall', () => sfm.resetRoomTextures({ x: 24, y: 20 })],
      ['replace lava', () => sfm.replaceTexture('floor_lava', 'floor_concrete')],
    ] as const) {
      op();
      out[name] = { lava: lavaCells(), warned: sfm.problems().filter((p) => p.id.startsWith('hidden-hazard')).map((p) => p.message) };
      if (name !== 'reset hall') sfm.undo();
    }
    // In play, after the reset: stand on a lava cell and look down. It hurts, and shows lava.
    const cell = base[0].split(':')[0].split(',').map(Number);
    await sfm.play.start();
    sfm.play.holdTime(true);
    sfm.play.setCondition(100);
    sfm.play.teleport(cell[0] + 0.5, cell[1] + 0.5);
    sfm.play.face(0, -1.1);
    const s = sfm.play.simulate({}, 2);
    return { base, out, cell, health: s.health, floorThere: sfm.getCell(cell[0], cell[1])!.floor };
  });
  await page.screenshot({ path: '.agents/critic5-api/shots/h3-classic-reset-lava-in-play.png' });
  await page.evaluate(() => window.sfm.play.stop());
  fs.writeFileSync('.agents/critic5-api/probe-hazard-h3.json', JSON.stringify(r, null, 1));
  expect(r.base.length).toBeGreaterThan(0);
  expect(r.out['restyle hall'].lava).toEqual(r.base);
  expect(r.out['reset hall'].lava).toEqual(r.base);
  expect(r.out['replace lava'].lava).toEqual([]);
  expect(r.floorThere).toBe('floor_lava');
  expect(r.health).toBeLessThan(100);
});
