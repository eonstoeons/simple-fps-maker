/** Stairs that meet the area they end at, and textures dropped on one room. */
import { describe, expect, it } from 'vitest';
import { createLevel as createMap } from './defaults';
import { cellAt, createCorridor, createRoom, createStairs, paintRoom, paintRoomWalls, placeDoor, planStairs, roomArea } from './ops';
import type { Floor } from './types';

const tex = { wall: 'wall_brick', floor: 'floor_tile', ceiling: 'ceil_metal' };
const stairs = { width: 1, stepHeight: 1, direction: 'up' as const, floor: 'f', ceiling: 'c', wall: 'w', step: 's' };
const createLevel = (w: number, h: number) => createMap('t', w, h).floors[0];
const heights = (l: Floor, y: number, x0: number, x1: number) => Array.from({ length: x1 - x0 + 1 }, (_, i) => cellAt(l, x0 + i, y)!.floorHeight);

/** A low room (height 0) on the left, a corridor, and a room at `high` on the right starting at x = 12. */
function twoHeights(high: number): Floor {
  let l = createRoom(createLevel(24, 10), { x: 0, y: 2, w: 6, h: 6 }, tex);
  l = createRoom(l, { x: 11, y: 2, w: 8, h: 6 }, { ...tex, floorHeight: high, ceilingHeight: high + 8 });
  return createCorridor(l, { x: 4, y: 4 }, { x: 11, y: 4 }, { ...tex, width: 1, bend: 'horizontal-first', floorHeight: 0 });
}

describe('stairs that meet', () => {
  it('climb exactly to the room they end at, with level floor first when the drag is long', () => {
    const l0 = twoHeights(4);
    // The corridor runs x = 4..11 (11 was the wall); the high room's floor starts at x = 12.
    const plan = planStairs(l0, { x: 6, y: 4 }, { x: 11, y: 4 }, { ...stairs, meet: true });
    expect(plan).toMatchObject({ meets: true, needs: 0, startHeight: 0, endHeight: 4, steps: 4 });
    const l = createStairs(l0, { x: 6, y: 4 }, { x: 11, y: 4 }, { ...stairs, meet: true });
    expect(heights(l, 4, 6, 12)).toEqual([0, 0, 1, 2, 3, 4, 4]);
  });

  it('stop where the room starts when the drag ends inside it', () => {
    const l0 = twoHeights(4);
    const l = createStairs(l0, { x: 8, y: 4 }, { x: 15, y: 4 }, { ...stairs, meet: true });
    expect(heights(l, 4, 8, 13)).toEqual([1, 2, 3, 4, 4, 4]);
    expect(cellAt(l, 13, 4)).toEqual(cellAt(l0, 13, 4)); // the room itself is untouched
  });

  it('get steeper when there is little room, never more than a player can climb', () => {
    const l = createStairs(twoHeights(6), { x: 8, y: 4 }, { x: 11, y: 4 }, { ...stairs, meet: true });
    const h = heights(l, 4, 7, 12);
    expect(h[h.length - 2]).toBe(6);
    for (let i = 1; i < h.length; i++) expect(Math.abs(h[i] - h[i - 1])).toBeLessThanOrEqual(2);
  });

  it('go down to a lower room', () => {
    let l = createRoom(createLevel(24, 10), { x: 0, y: 2, w: 6, h: 6 }, { ...tex, floorHeight: 4, ceilingHeight: 14 });
    l = createRoom(l, { x: 11, y: 2, w: 8, h: 6 }, tex);
    l = createCorridor(l, { x: 4, y: 4 }, { x: 11, y: 4 }, { ...tex, width: 1, bend: 'horizontal-first', floorHeight: 4 });
    const plan = planStairs(l, { x: 8, y: 4 }, { x: 11, y: 4 }, { ...stairs, meet: true });
    expect(plan).toMatchObject({ meets: true, startHeight: 4, endHeight: 0 });
    expect(heights(createStairs(l, { x: 8, y: 4 }, { x: 11, y: 4 }, { ...stairs, meet: true }), 4, 8, 12)).toEqual([3, 2, 1, 0, 0]);
  });

  it('say how many stairs it takes when the drag is too short, and build nothing', () => {
    const l0 = twoHeights(8);
    const plan = planStairs(l0, { x: 10, y: 4 }, { x: 11, y: 4 }, { ...stairs, meet: true });
    expect(plan).toMatchObject({ meets: false, needs: 4, endHeight: 8, cells: [] });
    expect(createStairs(l0, { x: 10, y: 4 }, { x: 11, y: 4 }, { ...stairs, meet: true })).toBe(l0);
  });

  it('are built as dragged when there is nothing at another height, or without meet', () => {
    const l0 = twoHeights(4);
    expect(heights(createStairs(l0, { x: 6, y: 4 }, { x: 9, y: 4 }, { ...stairs, meet: true }), 4, 6, 9)).toEqual([1, 2, 3, 4]);
    expect(heights(createStairs(l0, { x: 6, y: 4 }, { x: 11, y: 4 }, stairs), 4, 6, 11)).toEqual([1, 2, 3, 4, 5, 6]);
  });
});

describe('painting one room', () => {
  /** Two rooms joined by a doorway at x = 6. */
  function rooms(): Floor {
    let l = createRoom(createLevel(20, 10), { x: 0, y: 0, w: 7, h: 6 }, tex);
    l = createRoom(l, { x: 6, y: 0, w: 7, h: 6 }, tex);
    l = createCorridor(l, { x: 5, y: 3 }, { x: 7, y: 3 }, { ...tex, width: 1, bend: 'horizontal-first' });
    return placeDoor(l, { x: 6, y: 3 }, { texture: 'door_metal', key: null });
  }

  it('a floor texture paints the room under it, not the room behind the door', () => {
    const l = paintRoom(rooms(), { x: 2, y: 2 }, 'floor', 'floor_wood');
    expect(cellAt(l, 1, 1)!.floor).toBe('floor_wood');
    expect(cellAt(l, 5, 4)!.floor).toBe('floor_wood');
    expect(cellAt(l, 9, 2)!.floor).toBe('floor_tile');
  });

  it('a ceiling texture does the same, and the area matches the walls a wall texture paints', () => {
    const l0 = rooms();
    const l = paintRoom(l0, { x: 9, y: 2 }, 'ceiling', 'ceil_wood');
    expect(cellAt(l, 9, 2)!.ceiling).toBe('ceil_wood');
    expect(cellAt(l, 2, 2)!.ceiling).toBe('ceil_metal');
    expect(roomArea(l0, { x: 2, y: 2 })).toHaveLength(5 * 4);
    const walls = paintRoomWalls(l0, { x: 2, y: 2 }, 'wall_hospital');
    expect(cellAt(walls, 0, 0)!.wall).toBe('wall_hospital');
    expect(cellAt(walls, 12, 0)!.wall).toBe('wall_brick');
  });
});
