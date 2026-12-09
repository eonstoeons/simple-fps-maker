/**
 * ARCH-4 (the owner's architectural editor brief, 2026-12-09): where a door put down by hand can go (doorSpot), and the
 * cell behind a door in a wall two cells thick (openBehindDoor). placeDoor itself (scripts, generators) is unchanged.
 */
import { describe, expect, it } from 'vitest';
import { createLevel } from './defaults';
import { createCorridor, createRoom, doorSpot, openBehindDoor, placeDoor } from './ops';
import type { Floor } from './types';

const tex = { wall: 'wall_concrete', floor: 'floor_concrete', ceiling: 'ceil_panels' };
const door = { texture: 'door_metal', key: null };

/** A (x 0..7) and B (7..14) share the wall at x 7; C (15..22) stands against B: a wall two cells thick (14, 15). */
function map(): Floor {
  let f = createLevel('t', 30, 12).floors[0];
  f = createRoom(f, { x: 0, y: 0, w: 8, h: 8 }, tex);
  f = createRoom(f, { x: 7, y: 0, w: 8, h: 8 }, tex);
  f = createRoom(f, { x: 15, y: 0, w: 8, h: 8 }, tex);
  return f;
}

describe('ARCH-4: doorSpot', () => {
  it('a wall between two rooms: ok; an existing door: changed', () => {
    const f = map();
    expect(doorSpot(f, { x: 7, y: 3 })).toEqual({ ok: true, through: null, change: false });
    const d = placeDoor(f, { x: 7, y: 3 }, door);
    expect(doorSpot(d, { x: 7, y: 3 })).toEqual({ ok: true, through: null, change: true });
  });

  it('a wall two cells thick: ok, and the cell behind is opened to the doorway`s floor (any of the four ways)', () => {
    const f = map();
    const west = doorSpot(f, { x: 14, y: 3 });
    expect(west).toEqual({ ok: true, through: { x: 15, y: 3 }, change: false });
    expect(doorSpot(f, { x: 15, y: 3 })).toEqual({ ok: true, through: { x: 14, y: 3 }, change: false });
    const g = openBehindDoor(placeDoor(f, { x: 14, y: 3 }, door), { x: 14, y: 3 }, { x: 15, y: 3 });
    const at = (x: number, y: number) => g.cells[y * g.width + x];
    expect(at(14, 3).door).toEqual(door);
    expect(at(15, 3)).toMatchObject({ kind: 'floor', door: null, floorHeight: at(14, 3).floorHeight, ceilingHeight: at(14, 3).ceilingHeight });
    // North-south: rooms stacked with a double wall between them.
    let h = createLevel('t', 12, 20).floors[0];
    h = createRoom(h, { x: 0, y: 0, w: 8, h: 6 }, tex);
    h = createRoom(h, { x: 0, y: 6, w: 8, h: 6 }, tex);
    expect(doorSpot(h, { x: 3, y: 5 })).toEqual({ ok: true, through: { x: 3, y: 6 }, change: false });
  });

  it('an outer wall: ok as always, with a note that it leads nowhere yet', () => {
    const s = doorSpot(map(), { x: 0, y: 3 });
    expect(s).toMatchObject({ ok: true, through: null, change: false });
    expect(s.ok && s.note).toMatch(/one side only/);
  });

  it('refused with why: the middle of a room, empty space, a wall with no floor beside it, outside the map', () => {
    const f = map();
    expect(doorSpot(f, { x: 3, y: 3 })).toEqual({ ok: false, why: expect.stringMatching(/middle of a room/) });
    expect(doorSpot(f, { x: 26, y: 10 })).toEqual({ ok: false, why: expect.stringMatching(/Nothing is built there/) });
    expect(doorSpot(f, { x: 40, y: 3 })).toEqual({ ok: false, why: expect.stringMatching(/outside the map/) });
    // A corner of a room is wall with no open floor beside it.
    expect(doorSpot(f, { x: 0, y: 0 })).toEqual({ ok: false, why: expect.stringMatching(/none beside this one/) });
  });

  it('a gap: a corridor cell between walls is ok', () => {
    let f = createLevel('t', 30, 12).floors[0];
    f = createRoom(f, { x: 0, y: 0, w: 8, h: 8 }, tex);
    f = createRoom(f, { x: 16, y: 0, w: 8, h: 8 }, tex);
    f = createCorridor(f, { x: 6, y: 3 }, { x: 17, y: 3 }, { ...tex, width: 1, bend: 'horizontal-first' });
    const c = f.cells[3 * f.width + 11];
    expect(c.kind).toBe('floor');
    expect(doorSpot(f, { x: 11, y: 3 })).toMatchObject({ ok: true });
  });
});
