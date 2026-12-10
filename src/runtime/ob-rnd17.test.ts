/**
 * RND-17: lamp light went through closed doors ("Doors count as open"). Now a closed door is lit itself, on both
 * faces, and the light stops there; open, it passes as before; with no doors closed nothing changes.
 */
import { describe, expect, it } from 'vitest';
import { createLevel } from '../project/defaults';
import { editFloor } from '../project/maps';
import { createRoom, placeDoor } from '../project/ops';
import { buildSpace, columnIndex } from '../project/space';
import { LightReach, REACH_SIZE, type ReachTile } from './lightReach';
import { UNIT } from './mesh';

const ROOM = { wall: 'w', floor: 'f', ceiling: 'c' };

function lit(t: ReachTile, x: number, y: number, h: number): boolean {
  const cx = x - t.x0;
  const cy = y - t.y0;
  if (cx < 0 || cy < 0 || cx >= REACH_SIZE || cy >= REACH_SIZE) return false;
  const i = (cy * REACH_SIZE + cx) * 2;
  return h >= t.data[i] && h <= t.data[i + 1];
}

/** Two rooms side by side (x 2-7 and x 9-14, y 2-7) sharing the wall at x 8, a door in it at (8, 5). */
function twoRooms() {
  let l = createLevel('t', 18, 10);
  l = editFloor(l, l.floors[0].id, (f) => {
    let g = createRoom(f, { x: 1, y: 1, w: 8, h: 8 }, ROOM);
    g = createRoom(g, { x: 8, y: 1, w: 8, h: 8 }, ROOM);
    return placeDoor(g, { x: 8, y: 5 }, { texture: 'door', key: null });
  });
  return l;
}

describe('RND-17: a closed door stops lamp light', () => {
  const eye = 3 * UNIT;
  const space = buildSpace(twoRooms());
  const door = columnIndex(space, 8, 5);
  const doorSpans = new Set<number>();
  for (let t = space.first[door]; t < space.first[door] + space.count[door]; t++) doorSpans.add(t);

  it('the door cell is open space (the test is about light, not walls)', () => {
    expect(door).toBeGreaterThanOrEqual(0);
    expect(doorSpans.size).toBeGreaterThan(0);
  });

  it('open (or no door logic at all): the light reaches the next room, as before', () => {
    const t = new LightReach(space).at(5.5, 5.5, eye, 9)!;
    expect(lit(t, 10, 5, eye)).toBe(true);
    const open = new LightReach(space, () => false).at(5.5, 5.5, eye, 9)!;
    expect(lit(open, 10, 5, eye)).toBe(true);
    expect(Array.from(open.data)).toEqual(Array.from(t.data));
  });

  it('closed: the door itself is lit, the room behind it is not', () => {
    const t = new LightReach(space, (s) => doorSpans.has(s)).at(5.5, 5.5, eye, 9)!;
    expect(lit(t, 5, 5, eye)).toBe(true);
    expect(lit(t, 8, 5, eye)).toBe(true);
    for (const [x, y] of [
      [9, 5],
      [10, 5],
      [12, 4],
    ])
      expect(lit(t, x, y, eye), `behind the door at ${x}, ${y}`).toBe(false);
  });

  it('invalidate forgets kept windows, so a door that opens lets the light through again', () => {
    let closed = true;
    const reach = new LightReach(space, (s) => closed && doorSpans.has(s));
    expect(lit(reach.at(5.5, 5.5, eye, 9)!, 10, 5, eye)).toBe(false);
    closed = false;
    // Kept until told: the same window comes back.
    expect(lit(reach.at(5.5, 5.5, eye, 9)!, 10, 5, eye)).toBe(false);
    reach.invalidate();
    expect(lit(reach.at(5.5, 5.5, eye, 9)!, 10, 5, eye)).toBe(true);
  });
});
