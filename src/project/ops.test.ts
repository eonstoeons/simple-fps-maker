import { describe, expect, it } from 'vitest';
import { EMPTY_CELL, createLevel as createMap } from './defaults';
import {
  brushFootprint,
  cellAt,
  contentBounds,
  createCorridor,
  createRoom,
  createStairs,
  doorAxis,
  fillArea,
  lineCells,
  paintRoomWalls,
  paintCells,
  placeDoor,
  planStairs,
  playerStart,
  resizeFloor,
  roomRegion,
  setHeights,
  setPlayerStart,
  shiftFloors,
} from './ops';
import { PLAYER_HEIGHT, type Floor as Level } from './types';

const tex = { wall: 'wall_brick', floor: 'floor_tile', ceiling: 'ceil_metal' };
const kinds = (l: Level, y: number, x0: number, x1: number) =>
  Array.from({ length: x1 - x0 + 1 }, (_, i) => cellAt(l, x0 + i, y)!.kind[0]).join('');

/** Floor operations work on one floor grid; tests use the first floor of a new map. */
const createLevel = (name: string, w?: number, h?: number) => createMap(name, w, h).floors[0];

describe('rooms', () => {
  it('builds walls around a floor', () => {
    const l = createRoom(createLevel('t', 16, 16), { x: 2, y: 2, w: 5, h: 4 }, tex);
    expect(kinds(l, 2, 2, 6)).toBe('wwwww');
    expect(kinds(l, 3, 2, 6)).toBe('wfffw');
    expect(kinds(l, 5, 2, 6)).toBe('wwwww');
    expect(cellAt(l, 3, 3)).toMatchObject({ floor: 'floor_tile', ceiling: 'ceil_metal', floorHeight: 0, ceilingHeight: 8 });
    expect(cellAt(l, 2, 2)!.wall).toBe('wall_brick');
  });

  it('ignores rooms smaller than 3 × 3', () => {
    const base = createLevel('t', 16, 16);
    expect(createRoom(base, { x: 1, y: 1, w: 2, h: 5 }, tex)).toBe(base);
  });

  it('joins overlapping rooms into one space', () => {
    let l = createRoom(createLevel('t', 20, 12), { x: 1, y: 1, w: 6, h: 6 }, tex);
    l = createRoom(l, { x: 5, y: 2, w: 6, h: 4 }, tex);
    // Old east wall of room 1 at x=6 is inside room 2 now (rows 3-4), so it became floor.
    expect(cellAt(l, 6, 3)!.kind).toBe('floor');
    expect(cellAt(l, 6, 4)!.kind).toBe('floor');
    // Room 2's west wall at x=5 falls on room 1's floor and stays open.
    expect(cellAt(l, 5, 3)!.kind).toBe('floor');
  });

  it('keeps the player headroom when a low ceiling is asked for', () => {
    const l = createRoom(createLevel('t', 10, 10), { x: 0, y: 0, w: 5, h: 5 }, { ...tex, floorHeight: 4, ceilingHeight: 5 });
    expect(cellAt(l, 2, 2)!.ceilingHeight).toBe(4 + PLAYER_HEIGHT);
  });

  it('never mutates the original level', () => {
    const base = createLevel('t', 10, 10);
    const before = JSON.stringify(base);
    createRoom(base, { x: 0, y: 0, w: 5, h: 5 }, tex);
    expect(JSON.stringify(base)).toBe(before);
  });
});

describe('corridors', () => {
  it('connects two rooms by cutting through their walls', () => {
    let l = createLevel('t', 30, 12);
    l = createRoom(l, { x: 1, y: 2, w: 6, h: 6 }, tex);
    l = createRoom(l, { x: 15, y: 2, w: 6, h: 6 }, tex);
    l = createCorridor(l, { x: 4, y: 4 }, { x: 17, y: 4 }, { ...tex, width: 1, bend: 'horizontal-first' });
    expect(kinds(l, 4, 1, 20)).toBe('wffffffffffffffffffw');
    expect(kinds(l, 3, 7, 14)).toBe('wwwwwwww');
    expect(kinds(l, 5, 7, 14)).toBe('wwwwwwww');
  });

  it('makes L-shaped paths and walls the corner', () => {
    const l = createCorridor(createLevel('t', 12, 12), { x: 2, y: 2 }, { x: 8, y: 8 }, { ...tex, width: 1, bend: 'horizontal-first' });
    expect(cellAt(l, 8, 2)!.kind).toBe('floor');
    expect(cellAt(l, 2, 8)!.kind).toBe('empty');
    expect(cellAt(l, 9, 1)!.kind).toBe('wall');
  });

  it('continues the floor height of the room it starts in', () => {
    let l = createRoom(createLevel('t', 20, 10), { x: 0, y: 0, w: 6, h: 6 }, { ...tex, floorHeight: 3, ceilingHeight: 12 });
    l = createCorridor(l, { x: 3, y: 3 }, { x: 12, y: 3 }, { ...tex, width: 2, bend: 'horizontal-first' });
    expect(cellAt(l, 10, 3)).toMatchObject({ floorHeight: 3, ceilingHeight: 11 }); // standard height above its floor
    expect(cellAt(l, 10, 4)!.kind).toBe('floor'); // width 2
  });
});

describe('stairs', () => {
  const stairs = { width: 1, stepHeight: 1, direction: 'up' as const, floor: 'f', ceiling: 'c', wall: 'w', step: 's' };

  it('climbs one height step per cell from the room behind them', () => {
    let l = createRoom(createLevel('t', 20, 10), { x: 0, y: 2, w: 6, h: 5 }, tex);
    l = createCorridor(l, { x: 3, y: 4 }, { x: 7, y: 4 }, { ...tex, width: 1, bend: 'horizontal-first' });
    l = createStairs(l, { x: 8, y: 4 }, { x: 11, y: 4 }, stairs);
    expect([8, 9, 10, 11].map((x) => cellAt(l, x, 4)!.floorHeight)).toEqual([1, 2, 3, 4]);
    expect(cellAt(l, 11, 4)!.ceilingHeight).toBeGreaterThanOrEqual(4 + 8);
    expect(cellAt(l, 9, 4)!.wall).toBe('s'); // riser texture
    expect(cellAt(l, 9, 3)!.kind).toBe('wall');
  });

  it('goes down and runs in the drag direction', () => {
    const l = createStairs(createLevel('t', 10, 10), { x: 5, y: 8 }, { x: 5, y: 5 }, { ...stairs, direction: 'down', stepHeight: 2 });
    expect([8, 7, 6, 5].map((y) => cellAt(l, 5, y)!.floorHeight)).toEqual([-2, -4, -6, -8]);
  });

  it('plans width across the run', () => {
    const plan = planStairs(createLevel('t', 10, 10), { x: 1, y: 4 }, { x: 4, y: 5 }, { ...stairs, width: 3 });
    expect(plan.axis).toBe('x');
    expect(plan.steps).toBe(4);
    expect(plan.cells.length).toBe(12);
    expect(plan.endHeight).toBe(4);
  });
});

describe('painting and fill', () => {
  it('paints walls, floors and ceilings', () => {
    let l = createLevel('t', 8, 8);
    l = paintCells(l, [{ x: 1, y: 1 }], { mode: 'floor', texture: 'a', ceiling: 'c' });
    expect(cellAt(l, 1, 1)).toMatchObject({ kind: 'floor', floor: 'a', ceiling: 'c' });
    l = paintCells(l, [{ x: 1, y: 1 }], { mode: 'ceiling', texture: 'sky' });
    expect(cellAt(l, 1, 1)!.ceiling).toBe('sky');
    l = paintCells(l, [{ x: 1, y: 1 }], { mode: 'wall', texture: 'b' });
    expect(cellAt(l, 1, 1)).toMatchObject({ kind: 'wall', wall: 'b' });
    l = paintCells(l, [{ x: 1, y: 1 }], { mode: 'erase' });
    expect(cellAt(l, 1, 1)).toBe(EMPTY_CELL);
  });

  it('new floor continues the heights of the floor next to it', () => {
    let l = createRoom(createLevel('t', 12, 12), { x: 0, y: 0, w: 5, h: 5 }, { ...tex, floorHeight: 2, ceilingHeight: 14 });
    l = paintCells(l, [{ x: 4, y: 2 }], { mode: 'floor', texture: 'x', ceiling: 'c' });
    expect(cellAt(l, 4, 2)).toMatchObject({ floorHeight: 2, ceilingHeight: 14 });
  });

  it('returns the same level when nothing changes', () => {
    const l = createRoom(createLevel('t', 8, 8), { x: 0, y: 0, w: 4, h: 4 }, tex);
    expect(paintCells(l, [{ x: 1, y: 1 }], { mode: 'floor', texture: 'floor_tile', ceiling: 'x' })).toBe(l);
    expect(paintCells(l, [{ x: 50, y: 50 }], { mode: 'wall', texture: 'x' })).toBe(l);
  });

  it('fills an area enclosed by walls with floor', () => {
    let l = createLevel('t', 10, 10);
    const ring = [];
    for (let i = 2; i <= 7; i++) ring.push({ x: i, y: 2 }, { x: i, y: 7 }, { x: 2, y: i }, { x: 7, y: i });
    l = paintCells(l, ring, { mode: 'wall', texture: 'w' });
    l = fillArea(l, { x: 4, y: 4 }, 'floor', 'f', 'c');
    expect(cellAt(l, 3, 3)!.kind).toBe('floor');
    expect(cellAt(l, 6, 6)!.kind).toBe('floor');
    expect(cellAt(l, 1, 1)!.kind).toBe('empty');
  });

  it('fills only same-texture walls when repainting walls', () => {
    let l = createRoom(createLevel('t', 10, 10), { x: 0, y: 0, w: 6, h: 6 }, tex);
    l = paintCells(l, [{ x: 0, y: 3 }], { mode: 'wall', texture: 'other' });
    l = fillArea(l, { x: 0, y: 0 }, 'wall', 'new', 'c');
    expect(cellAt(l, 5, 5)!.wall).toBe('new');
    expect(cellAt(l, 0, 3)!.wall).toBe('other');
  });

  it('repaints the walls around a room from a floor cell', () => {
    let l = createRoom(createLevel('t', 20, 10), { x: 0, y: 0, w: 6, h: 6 }, tex);
    l = createRoom(l, { x: 10, y: 0, w: 6, h: 6 }, tex);
    l = paintRoomWalls(l, { x: 2, y: 2 }, 'brick');
    expect(cellAt(l, 0, 0)!.wall).toBe('brick');
    expect(cellAt(l, 5, 5)!.wall).toBe('brick');
    expect(cellAt(l, 10, 0)!.wall).toBe('wall_brick'); // the other room is untouched
    expect(cellAt(l, 2, 2)!.kind).toBe('floor');
  });

  it('brush footprints and lines', () => {
    expect(brushFootprint({ x: 5, y: 5 }, 3)).toHaveLength(9);
    expect(brushFootprint({ x: 5, y: 5 }, 1)).toEqual([{ x: 5, y: 5 }]);
    expect(lineCells({ x: 0, y: 0 }, { x: 3, y: 0 })).toHaveLength(4);
    expect(lineCells({ x: 0, y: 0 }, { x: 3, y: 3 })).toHaveLength(4);
  });
});

describe('doors', () => {
  it('turns a wall into a doorway that matches the floor beside it', () => {
    let l = createRoom(createLevel('t', 20, 10), { x: 0, y: 0, w: 6, h: 6 }, { ...tex, floorHeight: 2, ceilingHeight: 20 });
    l = createCorridor(l, { x: 6, y: 3 }, { x: 10, y: 3 }, { ...tex, width: 1, bend: 'horizontal-first', floorHeight: 2 });
    l = placeDoor(l, { x: 5, y: 3 }, { texture: 'door_metal', key: 'red' });
    const d = cellAt(l, 5, 3)!;
    expect(d.kind).toBe('floor');
    expect(d.door).toEqual({ texture: 'door_metal', key: 'red' });
    expect(d.floorHeight).toBe(2);
    expect(d.ceilingHeight).toBe(10); // at most one standard wall tall
    expect(doorAxis(l, { x: 5, y: 3 })).toBe('x');
  });
});

describe('selection helpers and heights', () => {
  it('selects a room but not the corridor at another height', () => {
    let l = createRoom(createLevel('t', 20, 10), { x: 0, y: 0, w: 6, h: 6 }, tex);
    l = createCorridor(l, { x: 3, y: 3 }, { x: 10, y: 3 }, { ...tex, width: 1, bend: 'horizontal-first', floorHeight: 1 });
    expect(roomRegion(l, { x: 2, y: 2 })).toHaveLength(16);
  });

  it('raises floors and pushes ceilings up to keep headroom', () => {
    let l = createRoom(createLevel('t', 10, 10), { x: 0, y: 0, w: 4, h: 4 }, tex);
    const i = 1 * 10 + 1;
    l = shiftFloors(l, [i], 5);
    expect(l.cells[i]).toMatchObject({ floorHeight: 5, ceilingHeight: 11 });
    l = setHeights(l, [i], { ceilingHeight: 2 });
    expect(l.cells[i].ceilingHeight).toBe(11);
  });
});

describe('things and map size', () => {
  it('keeps one player start and its id', () => {
    let l = setPlayerStart(createLevel('t', 10, 10), { x: 2, y: 3 }, 90);
    const id = playerStart(l)!.id;
    l = setPlayerStart(l, { x: 5, y: 5 });
    expect(l.things).toHaveLength(1);
    expect(playerStart(l)).toMatchObject({ id, x: 5.5, y: 5.5, angle: 90 });
  });

  it('resizes and shifts content', () => {
    let l = createRoom(createLevel('t', 10, 10), { x: 0, y: 0, w: 4, h: 4 }, tex);
    l = setPlayerStart(l, { x: 1, y: 1 });
    const r = resizeFloor(l, 20, 12, 3, 2);
    expect(r.cells).toHaveLength(240);
    expect(cellAt(r, 4, 3)!.kind).toBe('floor');
    expect(playerStart(r)).toMatchObject({ x: 4.5, y: 3.5 });
    expect(contentBounds(r)).toEqual({ x: 3, y: 2, w: 4, h: 4 });
  });
});
