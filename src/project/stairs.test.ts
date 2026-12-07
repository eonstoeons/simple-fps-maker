/** Stairs as one thing: found from their shape, removed back to plain floor, turned around, built to the floor above. */
import { describe, expect, it } from 'vitest';
import { createLevel } from './defaults';
import { addFloor, editFloor } from './maps';
import { cellAt, createCorridor, createRoom, createStairs, placeThing, type StairsOptions } from './ops';
import { buildSpace } from './space';
import {
  buildStairs,
  deadEndStairs,
  eraseWithStairs,
  findStairs,
  floorStairs,
  removeStairs,
  stairsAt,
  stairsCrossing,
  stairsEnd,
  stairsJoin,
  stairsUpTo,
  turnStairs,
} from './stairs';
import { createProject } from './defaults';
import { parseProjectJson, serializeProject } from './normalize';
import { paintCells, placeDoor, placeWindow, planStairs, updateCells } from './ops';
import { buildTemplateLevel } from './templates';
import { OPEN, type Floor, type Level } from './types';
import { reachableFromStart, validateLevel } from './validate';
import { setMapPlayerStart } from './maps';

const tex = { wall: 'wall_concrete', floor: 'floor_concrete', ceiling: 'ceil_panels' };
const stairs: StairsOptions = { width: 1, stepHeight: 1, direction: 'up', floor: 'floor_tile', ceiling: 'ceil_panels', wall: 'wall_brick', step: 'trim_step' };
const on = (l: Level, f: number, fn: (fl: Floor) => Floor) => editFloor(l, l.floors[f].id, fn);
const row = (fl: Floor, y: number, x0: number, x1: number) =>
  Array.from({ length: x1 - x0 + 1 }, (_, i) => {
    const c = cellAt(fl, x0 + i, y)!;
    return c.kind === 'floor' ? c.floorHeight : c.kind;
  });
const at = (fl: Floor, i: number) => ({ x: i % fl.width, y: Math.floor(i / fl.width) });

/** A low room (x 1..8) and a room 4 higher (x 15..22), joined by a corridor along y = 5. */
function twoRooms(): Floor {
  let f = createLevel('t', 26, 12).floors[0];
  f = createRoom(f, { x: 0, y: 1, w: 10, h: 9 }, tex);
  f = createRoom(f, { x: 14, y: 1, w: 10, h: 9 }, { ...tex, floorHeight: 4, ceilingHeight: 12 });
  return createCorridor(f, { x: 8, y: 5 }, { x: 15, y: 5 }, { ...tex, width: 1, bend: 'horizontal-first', floorHeight: 0 });
}

describe('finding stairs', () => {
  it('finds stairs between two rooms from any stair, and not the rooms round them', () => {
    const f = createStairs(twoRooms(), { x: 9, y: 5 }, { x: 14, y: 5 }, { ...stairs, meet: true });
    expect(row(f, 5, 8, 15)).toEqual([0, 0, 0, 1, 2, 3, 4, 4]);
    for (const x of [11, 12, 13]) {
      const run = findStairs(f, { x, y: 5 })!;
      // The top stair (level with the high room) was drawn too, so it is part of them (GEO-1).
      expect(run.cells.map((i) => at(f, i).x).sort()).toEqual([11, 12, 13, 14]);
      expect(run).toMatchObject({ base: 0, bottom: 0, top: 4, steps: 4, climb: 1, axis: 'x' });
    }
    expect(findStairs(f, { x: 5, y: 5 })).toBeNull();
    expect(findStairs(f, { x: 18, y: 5 })).toBeNull();
    expect(findStairs(f, { x: 10, y: 5 })).toBeNull();
  });

  it('finds stairs inside a room, two wide, and stairs going down', () => {
    let f = createRoom(createLevel('t', 20, 14).floors[0], { x: 0, y: 0, w: 16, h: 12 }, tex);
    f = createStairs(f, { x: 3, y: 5 }, { x: 8, y: 5 }, { ...stairs, width: 2 });
    const run = findStairs(f, { x: 6, y: 6 })!;
    expect(run.cells).toHaveLength(12);
    expect(run.rows).toHaveLength(6);
    expect(run).toMatchObject({ base: 0, top: 6, steps: 6 });
    // Down from a high room into empty space: they go back level with the room they come from.
    let g = createRoom(createLevel('t', 20, 14).floors[0], { x: 0, y: 0, w: 8, h: 8 }, { ...tex, floorHeight: 8, ceilingHeight: 16 });
    g = createStairs(g, { x: 7, y: 4 }, { x: 11, y: 4 }, { ...stairs, direction: 'down' });
    expect(row(g, 4, 6, 12)).toEqual([8, 7, 6, 5, 4, 3, 'wall']);
    expect(findStairs(g, { x: 9, y: 4 })).toMatchObject({ base: 8, bottom: 3, top: 8, climb: -1 });
  });

  it('does not take a single step, a dais edge or a flat room for stairs', () => {
    let f = createRoom(createLevel('t', 20, 14).floors[0], { x: 0, y: 0, w: 16, h: 12 }, tex);
    expect(floorStairs(f).runs).toEqual([]);
    f = createRoom(f, { x: 4, y: 3, w: 6, h: 5 }, { ...tex, floorHeight: 1, ceilingHeight: 9 });
    expect(floorStairs(f).runs).toEqual([]);
  });
});

describe('removing stairs', () => {
  it('leaves plain floor at the height of the room they start from, textures and objects kept', () => {
    let f = createRoom(createLevel('t', 20, 14).floors[0], { x: 0, y: 0, w: 16, h: 12 }, tex);
    f = createStairs(f, { x: 3, y: 5 }, { x: 8, y: 5 }, stairs);
    f = placeThing(f, 'pickup_health', { x: 6, y: 5 });
    const level: Level = { ...createLevel('t', 20, 14), floors: [f] };
    const run = findStairs(f, { x: 5, y: 5 })!;
    const out = removeStairs(level, 0, run).floors[0];
    expect(row(out, 5, 2, 9)).toEqual([0, 0, 0, 0, 0, 0, 0, 0]);
    for (let x = 3; x <= 8; x++) expect(cellAt(out, x, 5)).toMatchObject({ kind: 'floor', floor: 'floor_tile', wall: 'trim_step', ceilingHeight: 8 });
    expect(out.things.map((t) => t.type)).toEqual(['pickup_health']);
    expect(findStairs(out, { x: 5, y: 5 })).toBeNull();
  });

  it('the eraser takes stairs back to plain floor first; erased again they are empty space', () => {
    const f = createStairs(twoRooms(), { x: 9, y: 5 }, { x: 14, y: 5 }, { ...stairs, meet: true });
    const level: Level = { ...createLevel('t', 26, 12), floors: [f] };
    const once = eraseWithStairs(level, 0, [{ x: 12, y: 5 }], []);
    // The corridor goes back to how it was before the stairs, up to the high room's edge.
    expect(row(once.floors[0], 5, 8, 15)).toEqual([0, 0, 0, 0, 0, 0, 0, 4]);
    const twice = eraseWithStairs(once, 0, [], [{ x: 12, y: 5 }]);
    expect(cellAt(twice.floors[0], 12, 5)!.kind).toBe('empty');
  });

  it('finds and removes the stairs of an old project (the two-storey template), closing the hole they came up through', () => {
    const level = buildTemplateLevel('courtyard-house');
    const ground = level.floors[0];
    const run = findStairs(ground, { x: 11, y: 28 })!;
    expect(run.cells.map((i) => at(ground, i).x).sort((a, b) => a - b)).toEqual([9, 10, 11, 12, 13]);
    expect(stairsJoin(level, 0, run)).toBe(true);
    const out = removeStairs(level, 0, run);
    expect(row(out.floors[0], 28, 8, 14)).toEqual([0, 0, 0, 0, 0, 0, 0]);
    for (let x = 9; x <= 12; x++) expect(cellAt(out.floors[1], x, 28)!.floor).toBe('floor_tile');
    // Nothing left joins the ground to the plain floor above, and the hole is gone.
    expect(cellAt(out.floors[0], 12, 28)!.ceilingHeight).toBe(8);
    expect(validateLevel(out, () => true).some((p) => p.id.startsWith('open-pit'))).toBe(false);
  });
});

describe('turning stairs around', () => {
  it('climbs the other way between the same heights', () => {
    let f = createRoom(createLevel('t', 20, 14).floors[0], { x: 0, y: 0, w: 16, h: 12 }, tex);
    f = createStairs(f, { x: 3, y: 5 }, { x: 6, y: 5 }, stairs);
    const level: Level = { ...createLevel('t', 20, 14), floors: [f] };
    const run = findStairs(f, { x: 4, y: 5 })!;
    expect(stairsJoin(level, 0, run)).toBe(false);
    expect(row(turnStairs(f, run), 5, 2, 7)).toEqual([0, 4, 3, 2, 1, 0]);
    // Stairs that join two rooms would reach neither turned around.
    const g = createStairs(twoRooms(), { x: 9, y: 5 }, { x: 14, y: 5 }, { ...stairs, meet: true });
    expect(stairsJoin({ ...level, floors: [g] }, 0, findStairs(g, { x: 12, y: 5 })!)).toBe(true);
  });
});

describe('stairs to the floor above', () => {
  /** A ground room and a room straight above it on Floor 2 (10 height steps up). */
  function twoStoreys(): Level {
    let l = addFloor(createLevel('t', 24, 14), 'top', 'Floor 2').level;
    l = on(l, 0, (f) => createRoom(f, { x: 0, y: 0, w: 22, h: 12 }, tex));
    l = on(l, 1, (f) => createRoom(f, { x: 0, y: 0, w: 22, h: 12 }, tex));
    return setMapPlayerStart(l, l.floors[0].id, { x: 3, y: 3 }, 0);
  }

  it('climb by themselves to floor over the end of the drag, through an opening cut for them, and can be walked both ways', () => {
    const l0 = twoStoreys();
    const upTo = stairsUpTo(l0, 0, { x: 3, y: 8 }, { x: 14, y: 8 });
    expect(upTo).toBe(10);
    const { level, plan } = buildStairs(l0, 0, { x: 3, y: 8 }, { x: 14, y: 8 }, { ...stairs, meet: true, upTo });
    expect(plan).toMatchObject({ above: true, meets: true, needs: 0, endHeight: 10, steps: 10 });
    expect(row(level.floors[0], 8, 3, 14)).toEqual([0, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    // The floor above has a real opening over the stairs, and the landing over the top stair stays.
    const up = level.floors[1];
    expect(cellAt(up, 14, 8)!.floor).toBe('floor_concrete');
    expect(cellAt(up, 13, 8)!.floor).toBe(OPEN);
    expect(cellAt(up, 5, 8)!.floor).toBe('floor_concrete');
    // Every stair has headroom, the top is flush, upstairs is reached and nothing leads nowhere.
    const space = buildSpace(level);
    expect(deadEndStairs(level, space)).toEqual([]);
    const reach = reachableFromStart(level, space)!;
    expect(reach[1][3 * 24 + 18]).toBe(1);
    const serious = validateLevel(level, () => true).filter((p) => p.severity !== 'info');
    expect(serious).toEqual([]);
    // Removing them closes the opening again.
    const out = removeStairs(level, 0, findStairs(level.floors[0], { x: 9, y: 8 })!);
    expect(cellAt(out.floors[1], 13, 8)!.floor).toBe('floor_concrete');
    expect(row(out.floors[0], 8, 3, 14)).toEqual(Array(12).fill(0));
  });

  it('a drag too short says how many more cells it needs, and walls upstairs over the stairs are opened', () => {
    let l0 = twoStoreys();
    const short = buildStairs(l0, 0, { x: 3, y: 8 }, { x: 5, y: 8 }, { ...stairs, meet: true, upTo: stairsUpTo(l0, 0, { x: 3, y: 8 }, { x: 5, y: 8 }) });
    expect(short.plan).toMatchObject({ needs: 5, short: 2, above: true });
    expect(short.level).toBe(l0);
    // A wall upstairs over the high stairs would leave no headroom: it becomes part of the opening.
    l0 = on(l0, 1, (f) => createRoom(f, { x: 8, y: 6, w: 5, h: 5 }, tex));
    const { level } = buildStairs(l0, 0, { x: 3, y: 8 }, { x: 14, y: 8 }, { ...stairs, meet: true, upTo: 10 });
    expect(cellAt(level.floors[1], 12, 8)).toMatchObject({ kind: 'floor', floor: OPEN });
    expect(deadEndStairs(level, buildSpace(level))).toEqual([]);
  });
});

describe('stairs that lead nowhere', () => {
  it('are found by the map check, and stairs between rooms are not', () => {
    let f = createRoom(createLevel('t', 24, 14).floors[0], { x: 0, y: 0, w: 8, h: 10 }, tex);
    f = createStairs(f, { x: 7, y: 4 }, { x: 11, y: 4 }, stairs);
    let level: Level = setMapPlayerStart({ ...createLevel('t', 24, 14), floors: [f] }, f.id, { x: 3, y: 3 }, 0);
    expect(deadEndStairs(level, buildSpace(level))).toEqual([{ floor: 0, at: { x: 11, y: 4 }, end: 'top' }]);
    expect(validateLevel(level, () => true).map((p) => p.id)).toContain('stairs-dead-end:11,4');
    level = { ...createLevel('t', 26, 12), floors: [createStairs(twoRooms(), { x: 9, y: 5 }, { x: 14, y: 5 }, { ...stairs, meet: true })] };
    expect(deadEndStairs(level, buildSpace(level))).toEqual([]);
  });
});

describe('the floor brush on an opening', () => {
  it('never makes stairs out of holes: they take the floor they are built on, or the room they start from', () => {
    const f = createStairs(twoRooms(), { x: 9, y: 5 }, { x: 14, y: 5 }, { ...stairs, floor: OPEN, meet: true });
    for (let x = 9; x <= 14; x++) expect(cellAt(f, x, 5)!.floor).not.toBe(OPEN);
    let g = createRoom(createLevel('t', 20, 14).floors[0], { x: 0, y: 0, w: 6, h: 10 }, tex);
    g = createStairs(g, { x: 5, y: 4 }, { x: 9, y: 4 }, { ...stairs, floor: OPEN });
    for (let x = 5; x <= 9; x++) expect(cellAt(g, x, 4)!.floor).toBe('floor_concrete');
  });
});

describe('stairs: the harder cases', () => {
  const lift = { to: 6, wait: 2, speed: 8 };
  it('never counts a door, window or lift cell as a stair (they split stairs, they are not steps)', () => {
    let f = createRoom(createLevel('t', 20, 14).floors[0], { x: 0, y: 0, w: 16, h: 12 }, tex);
    f = createStairs(f, { x: 3, y: 5 }, { x: 8, y: 5 }, stairs);
    expect(row(f, 5, 2, 9)).toEqual([0, 1, 2, 3, 4, 5, 6, 0]);
    const i = 5 * f.width + 5;
    const kinds: [string, (c: Floor['cells'][number]) => Floor['cells'][number]][] = [
      ['door', (c) => ({ ...c, door: { key: null, texture: 'door_metal' } })],
      ['window', (c) => ({ ...c, window: true })],
      ['lift', (c) => ({ ...c, lift })],
    ];
    for (const [name, change] of kinds) {
      const g = updateCells(f, [i], change);
      expect(findStairs(g, { x: 5, y: 5 }), name).toBeNull();
      expect(floorStairs(g).of[i], name).toBe(-1);
      for (const run of floorStairs(g).runs) expect(run.cells, name).not.toContain(i);
      // The stairs before it stop short of it.
      expect(
        findStairs(g, { x: 3, y: 5 })?.cells.map((j) => at(g, j).x),
        name,
      ).toEqual([3, 4]);
    }
  });

  it('dragged down from the higher room into the corridor: the same stairs as dragged up, never dug into the higher room', () => {
    const f = twoRooms();
    const up = planStairs(f, { x: 9, y: 5 }, { x: 15, y: 5 }, { ...stairs, meet: true });
    const down = planStairs(f, { x: 15, y: 5 }, { x: 9, y: 5 }, { ...stairs, meet: true });
    expect(down).toMatchObject({ turned: true, needs: 0, startHeight: 4, endHeight: 0 });
    expect(down.cells.map((c) => [c.x, c.floorHeight])).toEqual(up.cells.map((c) => [c.x, c.floorHeight]));
    const built = createStairs(f, { x: 15, y: 5 }, { x: 9, y: 5 }, { ...stairs, meet: true });
    expect(row(built, 5, 15, 18)).toEqual([4, 4, 4, 4]);
    // Too short down: drag further, which gives more room (never "start further back" into the higher room).
    const short = planStairs(f, { x: 15, y: 5 }, { x: 14, y: 5 }, { ...stairs, meet: true });
    expect(short).toMatchObject({ turned: true, needs: 2, short: 1 });
    // Too short up with a wall right behind the start: starting further back is no fix.
    const walled = planStairs(f, { x: 13, y: 5 }, { x: 15, y: 5 }, { ...stairs, meet: true, stepHeight: 2 });
    expect(walled.needs).toBe(0);
    const tight = planStairs(f, { x: 1, y: 5 }, { x: 2, y: 5 }, { ...stairs, meet: true });
    expect(tight.room ?? 0).toBe(0);
  });

  it('stairs dragged inside an opening in the floor above come up through it onto the floor past it', () => {
    let l = createLevel('t', 26, 16);
    l = on(l, 0, (fl) => createRoom(fl, { x: 2, y: 2, w: 22, h: 12 }, tex));
    l = addFloor(l, 'top').level;
    l = on(l, 1, (fl) => createRoom(fl, { x: 2, y: 2, w: 22, h: 12 }, tex));
    l = on(l, 1, (fl) =>
      paintCells(
        fl,
        [10, 11, 12, 13, 14].map((x) => ({ x, y: 8 })),
        { mode: 'floor', texture: OPEN, ceiling: tex.ceiling },
      ),
    );
    const a = { x: 10, y: 8 };
    expect(stairsEnd(l, 0, a, { x: 14, y: 8 })).toEqual({ x: 14, y: 8 });
    // Ending in the middle of it: they run on to its far edge.
    expect(stairsEnd(l, 0, a, { x: 12, y: 8 })).toEqual({ x: 14, y: 8 });
    const upTo = stairsUpTo(l, 0, a, { x: 14, y: 8 });
    expect(upTo).toBe(10);
    const { level } = buildStairs(l, 0, a, { x: 14, y: 8 }, { ...stairs, meet: true, upTo });
    expect(row(level.floors[0], 8, 9, 15)).toEqual([0, 2, 4, 6, 8, 10, 0]);
    const reach = reachableFromStart(setMapPlayerStart(level, level.floors[0].id, { x: 4, y: 4 }))!;
    expect(reach[1][8 * level.floors[1].width + 18]).toBe(1);
  });

  it('a window on the way stays (no stairs cut through it), a lift stops being one, a door is taken away; each is reported', () => {
    let f = createRoom(createLevel('t', 24, 14).floors[0], { x: 2, y: 2, w: 10, h: 10 }, tex);
    f = createRoom(f, { x: 11, y: 2, w: 10, h: 10 }, tex);
    f = placeWindow(f, { x: 11, y: 6 }, 'small') as Floor;
    const sill = cellAt(f, 11, 6)!;
    const plan = planStairs(f, { x: 7, y: 6 }, { x: 15, y: 6 }, { ...stairs, meet: true });
    expect(stairsCrossing(f, plan)).toEqual({ doors: [], lifts: [], windows: [{ x: 11, y: 6 }] });
    const g = createStairs(f, { x: 7, y: 6 }, { x: 15, y: 6 }, { ...stairs, meet: true });
    expect(cellAt(g, 11, 6)).toEqual(sill);
    // Removing each half takes it back to the floor round it, not a platform.
    let l = { ...createLevel('t', 24, 14) };
    l = { ...l, floors: [g] };
    for (const x of [9, 14]) l = removeStairs(l, 0, findStairs(l.floors[0], { x, y: 6 })!);
    expect(row(l.floors[0], 6, 6, 16).filter((h) => typeof h === 'number' && h > 0)).toEqual([cellAt(f, 11, 6)!.floorHeight].filter((h) => h > 0));
    expect(row(l.floors[0], 6, 12, 15)).toEqual([0, 0, 0, 0]);
    // A lift and a door.
    let m = createRoom(createLevel('t', 24, 14).floors[0], { x: 2, y: 2, w: 12, h: 10 }, tex);
    m = updateCells(m, [8 * m.width + 7, 8 * m.width + 8], (c) => ({ ...c, lift }));
    m = createRoom(m, { x: 13, y: 2, w: 10, h: 10 }, tex);
    m = placeDoor(m, { x: 13, y: 5 }, { texture: 'door_metal', key: null });
    expect(stairsCrossing(m, planStairs(m, { x: 4, y: 8 }, { x: 11, y: 8 }, stairs)).lifts).toEqual([
      { x: 7, y: 8 },
      { x: 8, y: 8 },
    ]);
    expect(stairsCrossing(m, planStairs(m, { x: 10, y: 5 }, { x: 17, y: 5 }, stairs)).doors).toEqual([{ x: 13, y: 5 }]);
    const n = createStairs(m, { x: 4, y: 8 }, { x: 11, y: 8 }, stairs);
    expect([cellAt(n, 7, 8)!.lift, cellAt(n, 8, 8)!.lift]).toEqual([undefined, undefined]);
  });

  it('two staircases built side by side stay two (removing one keeps the other), also after saving', () => {
    let f = createRoom(createLevel('t', 26, 16).floors[0], { x: 2, y: 2, w: 24, h: 14 }, tex);
    f = createStairs(f, { x: 6, y: 6 }, { x: 12, y: 6 }, stairs);
    f = createStairs(f, { x: 6, y: 7 }, { x: 12, y: 7 }, stairs);
    let l: Level = { ...createLevel('t', 26, 16), floors: [f] };
    const saved = parseProjectJson(serializeProject(createProject('p', l))).project.levels[0];
    for (const level of [l, saved]) {
      expect(findStairs(level.floors[0], { x: 9, y: 6 })!.cells).toHaveLength(7);
      const after = removeStairs(level, 0, findStairs(level.floors[0], { x: 9, y: 6 })!);
      expect(row(after.floors[0], 6, 6, 12)).toEqual([0, 0, 0, 0, 0, 0, 0]);
      expect(row(after.floors[0], 7, 6, 12)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    }
    // Built two wide in one drag: one staircase.
    l = {
      ...l,
      floors: [
        createStairs(
          createRoom(createLevel('t', 26, 16).floors[0], { x: 2, y: 2, w: 24, h: 14 }, tex),
          { x: 6, y: 6 },
          { x: 12, y: 6 },
          { ...stairs, width: 2 },
        ),
      ],
    };
    expect(findStairs(l.floors[0], { x: 9, y: 6 })!.cells).toHaveLength(14);
  });

  it('crossing staircases: removing one leaves the other whole', () => {
    let f = createRoom(createLevel('t', 26, 20).floors[0], { x: 1, y: 1, w: 24, h: 18 }, tex);
    f = createStairs(f, { x: 6, y: 8 }, { x: 10, y: 8 }, stairs);
    f = createStairs(f, { x: 8, y: 5 }, { x: 8, y: 11 }, stairs);
    const l: Level = { ...createLevel('t', 26, 20), floors: [f] };
    const col = (fl: Floor) => Array.from({ length: 7 }, (_, k) => cellAt(fl, 8, 5 + k)!.floorHeight);
    const before = col(f);
    const after = removeStairs(l, 0, findStairs(f, { x: 6, y: 8 })!);
    expect(col(after.floors[0])).toEqual(before);
  });

  // EDT-43 / GEO-1: staircases are told apart by their number, never by shape alone.
  it('side by side, the second one cell later: removing either takes all of it and none of the other', () => {
    let f = createRoom(createLevel('t', 30, 20).floors[0], { x: 2, y: 2, w: 28, h: 18 }, tex);
    f = createStairs(f, { x: 5, y: 6 }, { x: 12, y: 6 }, stairs);
    f = createStairs(f, { x: 6, y: 7 }, { x: 13, y: 7 }, stairs);
    const l: Level = { ...createLevel('t', 30, 20), floors: [f] };
    const r6 = row(f, 6, 4, 14);
    const r7 = row(f, 7, 4, 14);
    const a = removeStairs(l, 0, findStairs(f, { x: 9, y: 7 })!).floors[0];
    expect(row(a, 6, 4, 14)).toEqual(r6);
    expect(row(a, 7, 4, 14).every((h) => h === 0)).toBe(true);
    const b = removeStairs(l, 0, findStairs(f, { x: 9, y: 6 })!).floors[0];
    expect(row(b, 7, 4, 14)).toEqual(r7);
    expect(row(b, 6, 4, 14).every((h) => h === 0)).toBe(true);
  });

  it('crossing staircases drawn one after the other: either removed whole, the other left whole', () => {
    let f = createRoom(createLevel('t', 30, 26).floors[0], { x: 2, y: 2, w: 28, h: 22 }, tex);
    f = createStairs(f, { x: 4, y: 15 }, { x: 14, y: 15 }, stairs);
    f = createStairs(f, { x: 9, y: 11 }, { x: 9, y: 21 }, stairs);
    const l: Level = { ...createLevel('t', 30, 26), floors: [f] };
    const rx = row(f, 15, 3, 15);
    const col = (fl: Floor) => Array.from({ length: 13 }, (_, k) => cellAt(fl, 9, 10 + k)!.floorHeight);
    const cy = col(f);
    // The first one: found whole past the crossing; removed, only the crossing stair (the second one's) stays.
    expect(findStairs(f, { x: 6, y: 15 })!.cells).toHaveLength(10);
    expect(findStairs(f, { x: 12, y: 15 })!.cells).toHaveLength(10);
    const a = removeStairs(l, 0, findStairs(f, { x: 6, y: 15 })!).floors[0];
    expect(row(a, 15, 3, 15).filter((_, i) => i !== 6)).toEqual(Array(12).fill(0));
    expect(col(a)).toEqual(cy);
    // The second one: the first stays whole, its crossing stair back in it.
    const b = removeStairs(l, 0, findStairs(f, { x: 9, y: 13 })!).floors[0];
    expect(row(b, 15, 3, 15)).toEqual(rx);
    expect(findStairs(b, { x: 6, y: 15 })!.cells).toHaveLength(10);
    expect(findStairs(b, { x: 9, y: 15 })!.axis).toBe('x');
    // Then the first one too: the stair left where they crossed goes with it (no bump left).
    const c = removeStairs({ ...l, floors: [b] }, 0, findStairs(b, { x: 6, y: 15 })!).floors[0];
    expect(row(c, 15, 3, 15)).toEqual(Array(13).fill(0));
  });

  it('stairs drawn down into a pool go back to the room floor when removed, not to the pool bottom (EDT-46 X4)', () => {
    let f = createRoom(createLevel('t', 30, 20).floors[0], { x: 2, y: 2, w: 24, h: 14 }, tex);
    const pool: number[] = [];
    for (let y = 5; y <= 10; y++) for (let x = 14; x <= 20; x++) pool.push(y * f.width + x);
    f = updateCells(f, pool, (c) => ({ ...c, floorHeight: -3, water: { depth: 3, color: 'clear' } }));
    f = createStairs(f, { x: 6, y: 7 }, { x: 13, y: 7 }, { ...stairs, meet: true });
    expect(row(f, 7, 5, 15)).toEqual([0, 0, 0, 0, 0, 0, -1, -2, -3, -3, -3]);
    const l: Level = { ...createLevel('t', 30, 20), floors: [f] };
    const a = removeStairs(l, 0, findStairs(f, { x: 12, y: 7 })!).floors[0];
    expect(row(a, 7, 5, 15)).toEqual([0, 0, 0, 0, 0, 0, 0, 0, 0, -3, -3]);
    expect(cellAt(a, 14, 7)!.water?.depth).toBe(3);
  });

  it('stairs drawn beside stairs from before they were numbered are removed on their own', () => {
    let f = createRoom(createLevel('t', 30, 20).floors[0], { x: 2, y: 2, w: 28, h: 18 }, tex);
    f = createStairs(f, { x: 5, y: 6 }, { x: 12, y: 6 }, stairs);
    f = createStairs(f, { x: 5, y: 7 }, { x: 12, y: 7 }, stairs);
    // An old project: no numbers.
    f = { ...f, cells: f.cells.map(({ stairs: _s, ...c }) => c) };
    f = createStairs(f, { x: 5, y: 8 }, { x: 12, y: 8 }, stairs);
    const l: Level = { ...createLevel('t', 30, 20), floors: [f] };
    expect(findStairs(f, { x: 8, y: 8 })!.cells).toHaveLength(8);
    expect(findStairs(f, { x: 8, y: 6 })!.cells).toHaveLength(16);
    const a = removeStairs(l, 0, findStairs(f, { x: 8, y: 8 })!).floors[0];
    expect([row(a, 6, 4, 13), row(a, 7, 4, 13)]).toEqual([row(f, 6, 4, 13), row(f, 7, 4, 13)]);
    expect(row(a, 8, 4, 13).every((h) => h === 0)).toBe(true);
  });

  it('from the floor above: only stairs that come up to it are offered, and the eraser over their opening removes them', () => {
    let l = createLevel('t', 26, 16);
    l = on(l, 0, (fl) => createRoom(fl, { x: 2, y: 2, w: 22, h: 12 }, tex));
    l = addFloor(l, 'top').level;
    l = on(l, 1, (fl) => createRoom(fl, { x: 2, y: 2, w: 22, h: 12 }, tex));
    // Low stairs staying in the room below: not offered from above.
    const low = on(l, 0, (fl) => createStairs(fl, { x: 5, y: 5 }, { x: 7, y: 5 }, stairs));
    expect(stairsAt(low, 1, { x: 6, y: 5 })).toEqual([]);
    // Stairs up to Floor 2.
    const { level } = buildStairs(l, 0, { x: 4, y: 8 }, { x: 15, y: 8 }, { ...stairs, meet: true, upTo: stairsUpTo(l, 0, { x: 4, y: 8 }, { x: 15, y: 8 }) });
    expect(stairsAt(level, 1, { x: 10, y: 8 }).map((s) => s.floor)).toEqual([0]);
    expect(cellAt(level.floors[1], 10, 8)!.floor).toBe(OPEN);
    const erased = eraseWithStairs(level, 1, [], [], [{ x: 10, y: 8 }]);
    expect(row(erased.floors[0], 8, 4, 15).every((h) => h === 0)).toBe(true);
    expect(row(erased.floors[1], 8, 8, 15).every((h) => h === 0)).toBe(true);
    expect(cellAt(erased.floors[1], 10, 8)!.floor).not.toBe(OPEN);
  });
});
