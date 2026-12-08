/**
 * STQA baseline: TODAY's stair tools (before the staircase overhaul), through the real editor path (the shared
 * tool input the map and the 3D Build mode both use), climbed with the real game (headless Game and its Mover).
 * Each test asserts what SHOULD be true; a failing one is a defect logged as an STQ row in tests/BUGS.md.
 */
import { describe, expect, test } from 'vitest';
import { store } from './store';
import { commands } from './commands';
import { editStairs } from './stairsEdit';
import { buildPackage, readPackage } from '../project/package';
import { forGame } from '../project/exporting';
import { parseProjectJson, serializeProject } from '../project/normalize';
import { editFloor } from '../project/maps';
import { updateCells } from '../project/ops';
import { buildSpace, standHeight } from '../project/space';
import { floorStairs } from '../project/stairs';
import { validateLevel } from '../project/validate';
import type { Level } from '../project/types';
import {
  allStairs,
  climbRun,
  click,
  drag,
  feetAt,
  floorIdx,
  gameAt,
  geometryProblems,
  hAt,
  level,
  loadLevel,
  makeLevel,
  project,
  standAt,
  surfaces,
  theStairs,
  walkTo,
} from './stqa-lib.test';

/** One big room (interior x 2..37, y 2..13), the part from x = 27 raised to `high` (ceiling 16 everywhere). */
function platformLevel(high = 8): Level {
  let l = makeLevel(40, 16, [{ x: 1, y: 1, w: 38, h: 14, ch: 16 }], { x: 4, y: 7 });
  const raised: number[] = [];
  for (let y = 2; y <= 13; y++) for (let x = 27; x <= 37; x++) raised.push(y * 40 + x);
  l = editFloor(l, l.floors[0].id, (f) => updateCells(f, raised, (c) => ({ ...c, floorHeight: high })));
  return l;
}

/** Two floors, each one big room (interior x 2..29, y 2..13); Floor 2 is 10 above. */
const twoFloors = () =>
  makeLevel(
    32,
    16,
    [
      { x: 1, y: 1, w: 30, h: 14 },
      { x: 1, y: 1, w: 30, h: 14, f: 1 },
    ],
    { x: 3, y: 7 },
    2,
  );

const DIRS = [
  { name: '+x', a: { x: 8, y: 7 }, b: { x: 10, y: 7 } },
  { name: '-x', a: { x: 20, y: 7 }, b: { x: 18, y: 7 } },
  { name: '+y', a: { x: 12, y: 4 }, b: { x: 12, y: 6 } },
  { name: '-y', a: { x: 12, y: 12 }, b: { x: 12, y: 10 } },
];

describe('STQA baseline: short stairs on flat floor (Stairs tool, Auto)', () => {
  for (const d of DIRS)
    test(`3 stairs dragged ${d.name}: built as dragged, sound, climbable up and down`, () => {
      loadLevel(platformLevel());
      store.setOptions({ stairsDirection: 'auto' });
      const out = drag(d.a, d.b);
      expect(out.changed).toBe(true);
      const run = theStairs(level(), 0, d.b)!;
      expect(run).not.toBeNull();
      expect(run.steps).toBe(3);
      expect(geometryProblems(level(), 0, run)).toEqual([]);
      const climbs = climbRun(level(), 0, run);
      expect(climbs.flatMap((c) => c.problems)).toEqual([]);
    });
});

describe('STQA baseline: long and wide stairs up to a raised floor (meet)', () => {
  for (const width of [1, 2, 3, 4])
    for (const step of [1, 2])
      test(`width ${width}, step ${step}: 15-cell drag to the floor 8 higher`, () => {
        loadLevel(platformLevel(8));
        store.setOptions({ stairsDirection: 'auto', stairsWidth: width, stairsStep: step });
        drag({ x: 12, y: 7 }, { x: 26, y: 7 });
        const run = theStairs(level(), 0, { x: 26, y: 7 })!;
        expect(run).not.toBeNull();
        expect(run.rows[0].length).toBe(width);
        expect(run.top).toBe(8);
        expect(geometryProblems(level(), 0, run)).toEqual([]);
        const climbs = climbRun(level(), 0, run, { run: width === 4 });
        expect(climbs.flatMap((c) => c.problems)).toEqual([]);
      });

  test('diagonal: corner to corner across 4-wide stairs, and onto the first stair from the side', () => {
    loadLevel(platformLevel(8));
    store.setOptions({ stairsDirection: 'auto', stairsWidth: 4, stairsStep: 1 });
    drag({ x: 12, y: 7 }, { x: 26, y: 7 });
    const run = theStairs(level(), 0, { x: 26, y: 7 })!;
    const W = 40;
    const lanes = run.rows[0].map((i) => Math.floor(i / W)).sort((a, b) => a - b);
    const x0 = run.rows[0][0] % W;
    // From the floor before the bottom, lowest lane, to the floor after the top, highest lane.
    const g = gameAt(level(), x0 - 0.5, lanes[0] + 0.5);
    const r = walkTo(g, 27.5, lanes[3] + 0.5);
    expect(r.reached, JSON.stringify(r)).toBe(true);
    expect(r.z).toBe(8);
    // From the side (beside the first stair) straight onto it.
    const g2 = gameAt(level(), x0 + 0.5, lanes[0] - 0.5);
    const r2 = walkTo(g2, x0 + 0.5, lanes[0] + 0.5);
    expect(r2.reached).toBe(true);
    expect(r2.z).toBe(standAt(level(), 0, x0 + 0.5, lanes[0] + 0.5));
  });

  test('jumping on the stairs lands on a stair, never through them', () => {
    loadLevel(platformLevel(8));
    store.setOptions({ stairsDirection: 'auto', stairsWidth: 2, stairsStep: 1 });
    drag({ x: 12, y: 7 }, { x: 26, y: 7 });
    const run = theStairs(level(), 0, { x: 26, y: 7 })!;
    const g = gameAt(level(), 19.5, 7.5);
    const base = g.player.z;
    for (let i = 0; i < 6; i++) {
      g.simulate({ jump: true, forward: 1 }, 0.4);
      g.simulate({}, 0.6);
      // Resting on a real surface under its footprint (near a stair's edge that is the higher stair), never floating or sunk.
      const want = feetAt(g, g.player.x, g.player.y, g.player.z);
      expect(g.player.onGround, `jump ${i} landed`).toBe(true);
      expect(g.player.z, `jump ${i} at x ${g.player.x.toFixed(2)}`).toBeCloseTo(want!, 3);
      const cellH = standAt(level(), 0, g.player.x, g.player.y);
      expect(g.player.z - cellH, `jump ${i}: feet within a step of the stair under the centre`).toBeLessThanOrEqual(2);
      expect(g.player.z).toBeGreaterThanOrEqual(cellH);
    }
    expect(g.player.z).toBeGreaterThan(base);
    expect(run).not.toBeNull();
  });
});

describe('STQA baseline: stairs between two floors', () => {
  const cases = [
    { name: '+x', a: { x: 5, y: 7 }, b: { x: 18, y: 7 }, past: { x: 19.5, y: 7.5 }, from: { x: 4.5, y: 7.5 } },
    { name: '-x', a: { x: 26, y: 7 }, b: { x: 13, y: 7 }, past: { x: 12.5, y: 7.5 }, from: { x: 27.5, y: 7.5 } },
    { name: '+y', a: { x: 15, y: 2 }, b: { x: 15, y: 13 }, past: null, from: { x: 15.5, y: 2.5 } },
  ];
  for (const c of cases)
    test(`Auto, dragged ${c.name} under Floor 2: climbs into Floor 2 through an opening`, () => {
      loadLevel(twoFloors());
      store.setOptions({ stairsDirection: 'auto', stairsWidth: 2, stairsStep: 1 });
      drag(c.a, c.b);
      const l = level();
      const run = theStairs(l, 0, c.b);
      expect(run, 'stairs built').not.toBeNull();
      expect(run!.top).toBe(10);
      expect(l.floors[1].cells.some((x) => x.floor === 'open'), 'opening cut in Floor 2').toBe(true);
      expect(geometryProblems(l, 0, run!)).toEqual([]);
      if (c.past) {
        const g = gameAt(l, c.from.x, c.from.y, 0);
        const r = walkTo(g, c.past.x, c.past.y);
        expect(r.reached, JSON.stringify(r)).toBe(true);
        expect(r.z).toBe(10);
        const back = walkTo(g, c.from.x, c.from.y);
        expect(back.reached, JSON.stringify(back)).toBe(true);
        expect(back.z).toBe(0);
      }
    });

  test('Direction Up (not Auto) climbing under Floor 2: refused with a reason (STAIR-2), or built with headroom', () => {
    loadLevel(twoFloors());
    const had = new Set(validateLevel(level(), () => true).map((p) => p.id));
    store.setOptions({ stairsDirection: 'up', stairsWidth: 1, stairsStep: 1 });
    const out = drag({ x: 5, y: 7 }, { x: 16, y: 7 });
    const l = level();
    const run = theStairs(l, 0, { x: 16, y: 7 });
    // The preview last shown before letting go (letting go clears it: the last call shows nothing).
    const ghost = out.shown.filter((s) => s.ghost).at(-1)?.ghost as { label?: string; tone?: string } | undefined;
    console.log('STQA up-under-floor2', JSON.stringify({ changed: out.changed, ghost, log: store.getState().log.at(-1)?.message }));
    if (!out.changed) {
      expect(ghost?.tone, 'the preview is red').toBe('invalid');
      expect(`${ghost?.label} ${store.getState().log.at(-1)?.message ?? ''}`).toMatch(/headroom/i);
      expect(store.getState().past.length).toBe(0);
    } else if (run) {
      const geo = geometryProblems(l, 0, run);
      const probs = validateLevel(l, () => true).filter((p) => !had.has(p.id));
      expect(geo.length === 0 || probs.length > 0, `geometry: ${geo.join('; ')} | new problems: ${probs.map((p) => p.message).join(' | ')}`).toBe(true);
    }
  });

  test('endsLevelWithAbove: Direction Up stairs ending level with Floor 2 are built; Floor 2 stays whole in the game too (no hidden hole), and erasing it over them opens the way', () => {
    loadLevel(twoFloors());
    store.setOptions({ stairsDirection: 'up', stairsWidth: 1, stairsStep: 1 });
    const out = drag({ x: 5, y: 7 }, { x: 14, y: 7 });
    expect(out.changed, 'built, not refused').toBe(true);
    const l = level();
    const run = theStairs(l, 0, { x: 14, y: 7 })!;
    expect(run).not.toBeNull();
    expect(run.top).toBe(10);
    expect(l.floors[1].cells.some((c) => c.floor === 'open'), 'Floor 2 left whole on the map').toBe(false);
    // What the map shows is what the game has: on Floor 2, standing over each stair, the floor holds.
    const holes: string[] = [];
    for (const i of run.cells) {
      const g = gameAt(l, (i % 32) + 0.5, 7.5, 1);
      g.simulate({}, 0.5);
      if (Math.abs(g.player.z - 10) > 0.01) holes.push(`${i % 32},7 -> z ${g.player.z}`);
    }
    expect(holes, 'Floor 2 has an unseen hole over the stairs').toEqual([]);
  });

  test('STAIR-1: stairs up to a platform under Floor 2 stay under it (no hidden hole upstairs), sound and climbable', () => {
    let l = twoFloors();
    // A platform 4 high at x 20..29 on the ground floor, its ceiling up to Floor 2's floor (a player's room on it).
    const raised: number[] = [];
    for (let y = 2; y <= 13; y++) for (let x = 20; x <= 29; x++) raised.push(y * 32 + x);
    l = editFloor(l, l.floors[0].id, (f) => updateCells(f, raised, (c) => ({ ...c, floorHeight: 4, ceilingHeight: 10 })));
    loadLevel(l);
    store.setOptions({ stairsDirection: 'auto', stairsWidth: 2, stairsStep: 1 });
    drag({ x: 12, y: 7 }, { x: 22, y: 7 });
    const after = level();
    const run = theStairs(after, 0, { x: 19, y: 7 })!;
    expect(run, 'stairs built').not.toBeNull();
    expect(run.top).toBe(4);
    expect(after.floors[1].cells.some((c) => c.floor === 'open'), 'no opening in Floor 2').toBe(false);
    // Floor 2's floor is still a floor (a surface at 10) over every stair.
    for (const i of run.cells) expect(surfaces(after, i % 32, Math.floor(i / 32)), `Floor 2 over ${i % 32},${Math.floor(i / 32)}`).toContain(10);
    expect(geometryProblems(after, 0, run)).toEqual([]);
    expect(climbRun(after, 0, run).flatMap((c) => c.problems)).toEqual([]);
  });

  test('STAIR-3: 2 wide, the extra lane goes to the side the drag leans to; both lanes climbable', () => {
    for (const [lean, lanes] of [
      [1, [7, 8]],
      [-1, [6, 7]],
    ] as const) {
      loadLevel(platformLevel(8));
      store.setOptions({ stairsDirection: 'auto', stairsWidth: 2, stairsStep: 1 });
      drag({ x: 12, y: 7 }, { x: 26, y: 7 + lean });
      const run = theStairs(level(), 0, { x: 26, y: 7 })!;
      expect(run, `lean ${lean}`).not.toBeNull();
      expect([...new Set(run.rows[0].map((i) => Math.floor(i / 40)))].sort(), `lean ${lean}`).toEqual([...lanes]);
      expect(climbRun(level(), 0, run).flatMap((c) => c.problems)).toEqual([]);
    }
  });

  test('Next floor direction: climbs exactly to Floor 2 and is walkable', () => {
    loadLevel(twoFloors());
    store.setOptions({ stairsDirection: 'next-floor', stairsWidth: 1, stairsStep: 1 });
    drag({ x: 5, y: 7 }, { x: 6, y: 7 });
    const l = level();
    const run = theStairs(l, 0, { x: 6, y: 7 })!;
    expect(run).not.toBeNull();
    expect(run.top).toBe(10);
    expect(geometryProblems(l, 0, run)).toEqual([]);
    const top = run.rows[run.rows.length - 1][0];
    const g = gameAt(l, 4.5, 7.5);
    const r = walkTo(g, (top % 32) + 1.5, 7.5);
    expect(r.reached, JSON.stringify(r)).toBe(true);
    expect(r.z).toBe(10);
  });
});

describe('STQA baseline: preview, cancel, undo and redo', () => {
  test('the last preview shows exactly what is built; a cancelled drag changes nothing', () => {
    loadLevel(platformLevel(8));
    const before = project();
    const out = drag({ x: 12, y: 7 }, { x: 26, y: 7 }, { done: false });
    expect(out.shown.length).toBeGreaterThan(0);
    expect(project()).toBe(before);
    expect(store.getState().past.length).toBe(0);
    const done = drag({ x: 12, y: 7 }, { x: 26, y: 7 });
    const preview = done.shown.filter((s) => s.floor).at(-1)!.floor!;
    expect(preview.cells).toEqual(level().floors[0].cells);
  });

  test('preview over an opening in Floor 2 matches the stairs built', () => {
    let l = twoFloors();
    // An opening already in Floor 2 at x 14..17, y 7..8.
    const hole: number[] = [];
    for (const y of [7, 8]) for (let x = 14; x <= 17; x++) hole.push(y * 32 + x);
    l = editFloor(l, l.floors[1].id, (f) => updateCells(f, hole, (c) => ({ ...c, floor: 'open' })));
    loadLevel(l);
    store.setOptions({ stairsDirection: 'auto', stairsWidth: 1, stairsStep: 1 });
    const out = drag({ x: 4, y: 7 }, { x: 15, y: 7 });
    const preview = out.shown.filter((s) => s.floor).at(-1)?.floor;
    expect(out.changed).toBe(true);
    expect(preview?.cells).toEqual(level().floors[0].cells);
    // Climbed with the real game: from the start of the drag up through the opening onto Floor 2.
    const run = theStairs(level(), 0, { x: 15, y: 7 })!;
    expect(run, 'stairs built').not.toBeNull();
    expect(geometryProblems(level(), 0, run)).toEqual([]);
    expect(climbRun(level(), 0, run).flatMap((c) => c.problems)).toEqual([]);
    const top = run.rows[run.rows.length - 1][0] % 32;
    const g = gameAt(level(), 3.5, 7.5);
    const r = walkTo(g, top + 1.5, 7.5);
    expect(r.reached && r.z === 10, `onto Floor 2 past the top: ${JSON.stringify(r)}`).toBe(true);
  });

  test('build, undo, redo: one step each, exactly back and forth (both floors)', () => {
    loadLevel(twoFloors());
    store.setOptions({ stairsDirection: 'auto', stairsWidth: 2, stairsStep: 1 });
    const l0 = level();
    drag({ x: 5, y: 7 }, { x: 18, y: 7 });
    const l1 = level();
    expect(store.getState().past.length).toBe(1);
    store.undo();
    expect(level().floors).toEqual(l0.floors);
    store.redo();
    expect(level().floors).toEqual(l1.floors);
  });
});

describe('STQA baseline: select, delete, move, turn, resize', () => {
  const build = () => {
    loadLevel(platformLevel(8));
    store.setOptions({ stairsDirection: 'auto', stairsWidth: 2, stairsStep: 1 });
    drag({ x: 12, y: 7 }, { x: 26, y: 7 });
    return theStairs(level(), 0, { x: 26, y: 7 })!;
  };

  test('a click with Select on any stair selects the whole staircase, and only it', () => {
    const run = build();
    for (const i of run.cells) {
      store.setSelection({ cells: [] });
      click({ x: i % 40, y: Math.floor(i / 40) }, 'select');
      expect([...store.getState().selection.cells].sort((a, b) => a - b)).toEqual([...run.cells].sort((a, b) => a - b));
    }
    // A click on the floor beside them selects that one cell, not the stairs.
    click({ x: 15, y: 10 }, 'select');
    expect(store.getState().selection.cells).toEqual([10 * 40 + 15]);
  });

  test('Delete on the selected stairs: flat floor, no collision left, one undo step back, redo again', () => {
    const run = build();
    const withStairs = level();
    click({ x: 24, y: 7 }, 'select');
    expect(commands.eraseSelection()).toBe(true);
    const l = level();
    expect(floorStairs(l.floors[0]).runs.length).toBe(0);
    for (const i of run.cells) expect(hAt(l.floors[0], i % 40, Math.floor(i / 40))).toBe(0);
    // No stair numbers left behind (the level floor drawn with them carries the number too).
    expect(l.floors[0].cells.flatMap((c, i) => (c.stairs ? [`${i % 40},${Math.floor(i / 40)}`] : [])), 'orphan stair numbers').toEqual([]);
    // Walk straight along where the stairs were: flat the whole way, then up is blocked by the 8-high platform.
    const g = gameAt(l, 11.5, 7.5);
    const r = walkTo(g, 26.5, 7.5);
    expect(r.reached).toBe(true);
    expect(r.maxZ).toBe(0);
    store.undo();
    expect(level().floors).toEqual(withStairs.floors);
    store.redo();
    expect(level().floors).toEqual(l.floors);
  });

  test('moving the selected stairs 3 cells sideways: old place flat, new place climbable, one undo step', () => {
    const run = build();
    const withStairs = level();
    click({ x: 24, y: 7 }, 'select');
    expect(editStairs({ move: { x: 0, y: 3 } })).toBe(true);
    const l = level();
    const moved = theStairs(l, 0, { x: 26, y: 10 });
    expect(moved).not.toBeNull();
    for (const i of run.cells) expect(hAt(l.floors[0], i % 40, Math.floor(i / 40)), `old cell ${i % 40},${Math.floor(i / 40)}`).toBe(0);
    expect(geometryProblems(l, 0, moved!)).toEqual([]);
    expect(climbRun(l, 0, moved!).flatMap((c) => c.problems)).toEqual([]);
    // Moved, they still climb all the way onto the raised floor (8 high from x = 27).
    expect(moved!.top, 'top of the moved stairs').toBe(8);
    const g = gameAt(l, 11.5, 10.5);
    const r = walkTo(g, 28.5, 10.5);
    expect(r.reached && r.z === 8, `walk onto the raised floor along the moved stairs: ${JSON.stringify(r)}`).toBe(true);
    expect(store.getState().past.length).toBe(2);
    store.undo();
    expect(level().floors).toEqual(withStairs.floors);
  });

  test('turning 90 degrees, wider, narrower: each one undo step and still sound', () => {
    build();
    click({ x: 24, y: 7 }, 'select');
    for (const change of [{ width: 3 }, { width: 1 }, { turn: 1 as const }]) {
      const n = store.getState().past.length;
      const ok = editStairs(change);
      const runs = allStairs(level());
      if (ok) {
        expect(store.getState().past.length, JSON.stringify(change)).toBe(n + 1);
        expect(runs.length, JSON.stringify(change)).toBe(1);
        expect(geometryProblems(level(), runs[0].f, runs[0].run), JSON.stringify(change)).toEqual([]);
      }
    }
  });
});

describe('STQA baseline: save, reopen, export, old projects', () => {
  const build = () => {
    loadLevel(twoFloors());
    store.setOptions({ stairsDirection: 'auto', stairsWidth: 3, stairsStep: 1 });
    drag({ x: 5, y: 7 }, { x: 18, y: 7 });
    return level();
  };

  test('saved and opened again: every cell, stair number and opening the same, still climbable', () => {
    const l = build();
    const back = parseProjectJson(serializeProject(project())).project.levels[0];
    expect(back.floors.map((f) => f.cells)).toEqual(l.floors.map((f) => f.cells));
    const run = theStairs(back, 0, { x: 18, y: 7 })!;
    expect(run).not.toBeNull();
    const g = gameAt(back, 4.5, 7.5);
    const r = walkTo(g, 19.5, 7.5);
    expect(r.reached && r.z === 10, JSON.stringify(r)).toBe(true);
  });

  test('exported game package: the same stairs and climbable', async () => {
    const l = build();
    const pkg = await buildPackage(forGame(project()));
    const back = (await readPackage(pkg)).project.levels[0];
    expect(back.floors.map((f) => f.cells)).toEqual(l.floors.map((f) => f.cells));
    const g = gameAt(back, 4.5, 7.5);
    const r = walkTo(g, 19.5, 7.5);
    expect(r.reached && r.z === 10, JSON.stringify(r)).toBe(true);
  });

  test('an old project (stairs with no stair numbers) opens with the same staircase found and removable', () => {
    const l = build();
    const raw = JSON.parse(serializeProject(project()));
    // Old files: no `stairs` number on cells (packed cells: palette entries).
    const strip = (o: unknown): void => {
      if (Array.isArray(o)) o.forEach(strip);
      else if (o && typeof o === 'object') {
        delete (o as Record<string, unknown>).stairs;
        Object.values(o).forEach(strip);
      }
    };
    strip(raw);
    const old = parseProjectJson(JSON.stringify(raw)).project;
    const ol = old.levels[0];
    const run = theStairs(ol, 0, { x: 18, y: 7 });
    const now = theStairs(l, 0, { x: 18, y: 7 })!;
    expect(run?.cells.sort()).toEqual(now.cells.sort());
    loadLevel(ol);
    click({ x: 16, y: 7 }, 'select');
    expect(commands.eraseSelection()).toBe(true);
    expect(floorStairs(level().floors[0]).runs.length).toBe(0);
    expect(level().floors[1].cells.some((c) => c.floor === 'open'), 'the opening closed with them').toBe(false);
  });
});

describe('STQA baseline: deleting stairs that climb to Floor 2', () => {
  test('Delete closes the opening, leaves no collision; undo brings back both floors', () => {
    loadLevel(twoFloors());
    store.setOptions({ stairsDirection: 'auto', stairsWidth: 2, stairsStep: 1 });
    drag({ x: 5, y: 7 }, { x: 18, y: 7 });
    const withStairs = level();
    click({ x: 12, y: 7 }, 'select');
    expect(commands.eraseSelection()).toBe(true);
    const l = level();
    expect(l.floors[1].cells.some((c) => c.floor === 'open')).toBe(false);
    const space = buildSpace(l);
    for (let x = 5; x <= 18; x++) expect(standHeight(space, 0, x + 0.5, 7.5), `x ${x}`).toBe(0);
    store.undo();
    expect(level().floors).toEqual(withStairs.floors);
    expect(floorIdx()).toBe(0);
  });

  test('Erase tool on Floor 2 over the opening: the stairs below go and the opening closes', () => {
    loadLevel(twoFloors());
    store.setOptions({ stairsDirection: 'auto', stairsWidth: 1, stairsStep: 1 });
    drag({ x: 5, y: 7 }, { x: 18, y: 7 });
    const up = level().floors[1];
    const hole = up.cells.findIndex((c) => c.floor === 'open');
    expect(hole).toBeGreaterThanOrEqual(0);
    store.switchFloor(up.id);
    click({ x: hole % 32, y: Math.floor(hole / 32) }, 'erase');
    const l = level();
    // Whatever is left: stairs that stay still have their headroom (never stairs poking into solid floor).
    for (const { f, run } of allStairs(l)) expect(geometryProblems(l, f, run)).toEqual([]);
    expect(store.getState().past.length).toBe(2);
  });
});

describe('STQA baseline: adversarial drags', () => {
  /** Two rooms side by side (interiors x 2..13 and 16..29, y 2..13), a wall between them at x 14..15. */
  const twoRooms = () =>
    makeLevel(
      32,
      16,
      [
        { x: 1, y: 1, w: 14, h: 14 },
        { x: 15, y: 1, w: 16, h: 14 },
      ],
      { x: 3, y: 7 },
    );

  test('a drag through the wall between two rooms: what happens is sound and one undo step', () => {
    loadLevel(twoRooms());
    store.setOptions({ stairsDirection: 'auto', stairsWidth: 1, stairsStep: 1 });
    const before = level();
    const out = drag({ x: 10, y: 7 }, { x: 19, y: 7 });
    // The preview last shown before letting go (letting go clears it).
    const label = (out.shown.filter((s) => s.ghost).at(-1)?.ghost as { label?: string } | undefined)?.label ?? '';
    // STAIR-4: the preview says the wall is cut.
    if (out.changed && [14, 15].some((x) => hAt(before.floors[0], x, 7) === 'wall')) expect(label).toMatch(/cuts through the wall at 1[45], 7/);
    const l = level();
    const walls = [14, 15].map((x) => hAt(l.floors[0], x, 7));
    console.log('STQA through-wall', JSON.stringify({ row: Array.from({ length: 14 }, (_, k) => hAt(l.floors[0], 8 + k, 7)), walls, log: store.getState().log.at(-1)?.message }));
    for (const { f, run } of allStairs(l)) expect(geometryProblems(l, f, run)).toEqual([]);
    if (l !== before) expect(store.getState().past.length).toBe(1);
  });

  test('a drag starting outside the map builds nothing and says why', () => {
    loadLevel(platformLevel(8));
    const out = drag({ x: -3, y: 7 }, { x: 5, y: 7 });
    expect(out.changed).toBe(false);
    expect(store.getState().log.at(-1)?.message ?? '').toMatch(/outside the map/i);
  });

  test('a click (no drag) with the Stairs tool: one stair or nothing, never a broken shape', () => {
    loadLevel(platformLevel(8));
    const out = drag({ x: 12, y: 7 }, { x: 12, y: 7 });
    const l = level();
    console.log('STQA click-stairs', JSON.stringify({ changed: out.changed, h: hAt(l.floors[0], 12, 7), log: store.getState().log.at(-1)?.message }));
    for (const { f, run } of allStairs(l)) expect(geometryProblems(l, f, run)).toEqual([]);
  });

  test('stairs dragged across an existing staircase: both stay sound and climbable', () => {
    loadLevel(platformLevel(8));
    store.setOptions({ stairsDirection: 'up', stairsWidth: 1, stairsStep: 1 });
    drag({ x: 10, y: 7 }, { x: 14, y: 7 });
    drag({ x: 12, y: 4 }, { x: 12, y: 10 });
    const l = level();
    const all = allStairs(l);
    console.log('STQA crossing', JSON.stringify({ count: all.length, row7: Array.from({ length: 8 }, (_, k) => hAt(l.floors[0], 9 + k, 7)), col12: Array.from({ length: 9 }, (_, k) => hAt(l.floors[0], 12, 3 + k)) }));
    for (const { f, run } of all) expect(geometryProblems(l, f, run), `staircase ${run.axis}`).toEqual([]);
  });

  test('very long stairs (30 cells, tall steps) in a flat room: sound, climbable, ceilings above the heads', () => {
    loadLevel(makeLevel(40, 12, [{ x: 1, y: 1, w: 38, h: 10 }], { x: 3, y: 5 }));
    store.setOptions({ stairsDirection: 'up', stairsWidth: 1, stairsStep: 2 });
    drag({ x: 4, y: 5 }, { x: 33, y: 5 });
    const run = theStairs(level(), 0, { x: 33, y: 5 })!;
    expect(run).not.toBeNull();
    expect(run.top).toBe(60);
    expect(geometryProblems(level(), 0, run)).toEqual([]);
    expect(climbRun(level(), 0, run, { run: true }).flatMap((c) => c.problems)).toEqual([]);
  });

  test('stairs over a door: the door goes, the owner is told, one undo step', () => {
    let l = makeLevel(
      32,
      16,
      [
        { x: 1, y: 1, w: 14, h: 14 },
        { x: 15, y: 1, w: 16, h: 14, fh: 4, ch: 12 },
      ],
      { x: 3, y: 7 },
    );
    loadLevel(l);
    commands.corridor({ x: 13, y: 7 }, { x: 16, y: 7 });
    commands.door({ x: 14, y: 7 });
    l = level();
    const n = store.getState().past.length;
    drag({ x: 11, y: 7 }, { x: 16, y: 7 });
    const after = level();
    console.log('STQA over-door', JSON.stringify({ row: Array.from({ length: 8 }, (_, k) => hAt(after.floors[0], 10 + k, 7)), door: after.floors[0].cells[7 * 32 + 14].door ?? null, log: store.getState().log.at(-1)?.message }));
    for (const { f, run } of allStairs(after)) expect(geometryProblems(after, f, run)).toEqual([]);
    expect(store.getState().past.length).toBe(n + 1);
    expect(l).not.toBe(after);
  });
});
