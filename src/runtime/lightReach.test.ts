import { describe, expect, it } from 'vitest';
import { createLevel } from '../project/defaults';
import { addFloor, editFloor } from '../project/maps';
import { createRoom } from '../project/ops';
import { buildSpace } from '../project/space';
import { FLOOR_SPACING, type Level } from '../project/types';
import { LightReach, REACH_SIZE, type ReachTile } from './lightReach';
import { UNIT } from './mesh';

const ROOM = { wall: 'w', floor: 'f', ceiling: 'c' };

/** Two rooms side by side sharing the wall at x = 9 (A inside x 3..8, B inside x 10..15), with a doorway at (9, 5) when asked. */
function twoRooms(doorway: boolean): Level {
  let l = createLevel('t', 24, 16);
  l = editFloor(l, l.floors[0].id, (f) => createRoom(createRoom(f, { x: 2, y: 2, w: 8, h: 8 }, ROOM), { x: 9, y: 2, w: 8, h: 8 }, ROOM));
  if (doorway)
    l = editFloor(l, l.floors[0].id, (f) => {
      const cells = f.cells.slice();
      cells[5 * f.width + 9] = { ...cells[5 * f.width + 8] };
      return { ...f, cells };
    });
  return l;
}

/** Is height h (world units) of cell (x, y) lit by the tile? */
function lit(t: ReachTile, x: number, y: number, h: number): boolean {
  const cx = x - t.x0;
  const cy = y - t.y0;
  if (cx < 0 || cy < 0 || cx >= REACH_SIZE || cy >= REACH_SIZE) return false;
  const i = (cy * REACH_SIZE + cx) * 2;
  return h >= t.data[i] && h <= t.data[i + 1];
}

describe('where a lamp light reaches', () => {
  const eye = 4 * UNIT;

  it('lights its own room but not the room behind the wall', () => {
    const r = new LightReach(buildSpace(twoRooms(false)));
    const t = r.at(7.5, 5.5, eye, 6)!;
    expect(t).not.toBeNull();
    expect(lit(t, 7, 5, eye)).toBe(true);
    expect(lit(t, 4, 4, eye)).toBe(true);
    // Room B, just behind the shared wall.
    expect(lit(t, 10, 5, eye)).toBe(false);
    expect(lit(t, 11, 6, eye)).toBe(false);
  });

  it('gets through a doorway', () => {
    const r = new LightReach(buildSpace(twoRooms(true)));
    const t = r.at(7.5, 5.5, eye, 6)!;
    expect(lit(t, 9, 5, eye)).toBe(true);
    expect(lit(t, 10, 5, eye)).toBe(true);
  });

  it('stops where the light does not shine', () => {
    const r = new LightReach(buildSpace(twoRooms(false)));
    const t = r.at(3.5, 3.5, eye, 2)!;
    expect(lit(t, 4, 4, eye)).toBe(true);
    expect(lit(t, 8, 8, eye)).toBe(false);
  });

  it('a lamp hung on a wall lights the room in front of it', () => {
    const r = new LightReach(buildSpace(twoRooms(false)));
    // In the wall cell at x = 9, close to room A's side.
    const t = r.at(9.05, 5.5, eye, 4)!;
    expect(t).not.toBeNull();
    expect(lit(t, 8, 5, eye)).toBe(true);
    expect(lit(t, 10, 5, eye)).toBe(false);
  });

  it('a lamp downstairs does not light the room upstairs, through the floor between them', () => {
    // Two storeys of the same room: the lower one 8 steps high (a solid slab up to the next floor at 10), or 10 (its ceiling is the upper floor).
    for (const ceilingHeight of [8, 10]) {
      let l = createLevel('t', 16, 16);
      l = editFloor(l, l.floors[0].id, (f) => createRoom(f, { x: 2, y: 2, w: 8, h: 8 }, { ...ROOM, ceilingHeight }));
      l = addFloor(l, 'top').level;
      l = editFloor(l, l.floors[1].id, (f) => createRoom(f, { x: 2, y: 2, w: 8, h: 8 }, ROOM));
      const space = buildSpace(l);
      const up = (FLOOR_SPACING + 4) * UNIT;
      const r = new LightReach(space);
      const down = r.at(5.5, 5.5, 6 * UNIT, 6)!;
      expect(lit(down, 5, 5, eye), `ceiling ${ceilingHeight}`).toBe(true);
      expect(lit(down, 5, 5, up), `ceiling ${ceilingHeight}`).toBe(false);
      expect(lit(down, 5, 5, (FLOOR_SPACING + 0.05) * UNIT), `ceiling ${ceilingHeight}: the floor upstairs`).toBe(false);
      // And the other way: a lamp upstairs lights upstairs, not downstairs.
      const top = new LightReach(space).at(5.5, 5.5, up, 6)!;
      expect(lit(top, 5, 5, up)).toBe(true);
      expect(lit(top, 5, 5, eye)).toBe(false);
    }
  });

  it('a big lamp (a Work light at size 4 reaches 20 cells) is stopped by walls like a small one, and so is a bigger light', () => {
    const r = new LightReach(buildSpace(twoRooms(false)));
    for (const radius of [20, 40]) {
      const t = r.at(7.5, 5.5, eye, radius)!;
      expect(t, `radius ${radius}`).not.toBeNull();
      expect(lit(t, 3, 3, eye), `radius ${radius}`).toBe(true);
      expect(lit(t, 10, 5, eye), `radius ${radius}`).toBe(false);
      expect(lit(t, 15, 9, eye), `radius ${radius}`).toBe(false);
    }
  });

  it('a big lamp in a hall 40 steps high lights neither the hall next door nor the storey above', () => {
    // Two halls 40 steps high side by side; on the floor at elevation 40 (touching their ceilings), a room above the first.
    let l = createLevel('t', 24, 16);
    l = editFloor(l, l.floors[0].id, (f) =>
      createRoom(createRoom(f, { x: 2, y: 2, w: 8, h: 8 }, { ...ROOM, ceilingHeight: 40 }), { x: 9, y: 2, w: 8, h: 8 }, { ...ROOM, ceilingHeight: 40 }),
    );
    for (let i = 0; i < 4; i++) l = addFloor(l, 'top').level;
    expect(l.floors[4].elevation).toBe(40);
    l = editFloor(l, l.floors[4].id, (f) => createRoom(f, { x: 2, y: 2, w: 8, h: 8 }, ROOM));
    const t = new LightReach(buildSpace(l)).at(5.5, 5.5, 3.2, 20)!;
    expect(t).not.toBeNull();
    expect(lit(t, 4, 4, 1)).toBe(true);
    expect(lit(t, 4, 4, 4.9)).toBe(true);
    expect(lit(t, 12, 5, 1)).toBe(false);
    expect(lit(t, 12, 5, 3)).toBe(false);
    expect(lit(t, 5, 5, (40 + 4) * UNIT)).toBe(false);
  });

  it('the same light is worked out once', () => {
    const r = new LightReach(buildSpace(twoRooms(false)));
    expect(r.at(7.5, 5.5, eye, 6)).toBe(r.at(7.6, 5.4, eye, 6));
  });
});
