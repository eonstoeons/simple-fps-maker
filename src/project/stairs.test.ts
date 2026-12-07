/** Stairs as one thing: found from their shape, removed back to plain floor, turned around, built to the floor above. */
import { describe, expect, it } from 'vitest';
import { createLevel } from './defaults';
import { addFloor, editFloor } from './maps';
import { cellAt, createCorridor, createRoom, createStairs, placeThing, type StairsOptions } from './ops';
import { buildSpace } from './space';
import { buildStairs, deadEndStairs, eraseWithStairs, findStairs, floorStairs, removeStairs, stairsJoin, stairsUpTo, turnStairs } from './stairs';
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
      expect(run.cells.map((i) => at(f, i).x).sort()).toEqual([11, 12, 13]);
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
    expect(row(once.floors[0], 5, 8, 15)).toEqual([0, 0, 0, 0, 0, 0, 4, 4]);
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
