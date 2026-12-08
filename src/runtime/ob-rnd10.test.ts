/**
 * RND-10 (OLDBUG): a lamp's light counts the way it went. Two storeys of one room joined by a hole (or a lift shaft)
 * 8 cells from the lamp: the light gets up there near the hole, not through the slab right over the lamp.
 */
import { describe, expect, it } from 'vitest';
import { createLevel } from '../project/defaults';
import { addFloor, editFloor } from '../project/maps';
import { createRoom } from '../project/ops';
import { buildSpace } from '../project/space';
import { FLOOR_SPACING, OPEN, type Level } from '../project/types';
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

/** critic5-rcw HO1: a room (2, 2, 14 × 10) on two storeys, joined at (13, 6) by a hole in the upper floor or a lift shaft. */
function joined(join: 'hole' | 'lift'): Level {
  let l = createLevel('t', 24, 16);
  l = editFloor(l, l.floors[0].id, (f) => {
    const r = createRoom(f, { x: 2, y: 2, w: 14, h: 10 }, ROOM);
    if (join === 'hole') return r;
    const cells = r.cells.slice();
    const i = 6 * r.width + 13;
    if (cells[i].kind === 'floor') cells[i] = { ...cells[i], ceilingHeight: 16, lift: { to: 10, wait: 2, speed: 16 } };
    return { ...r, cells };
  });
  l = addFloor(l, 'top').level;
  l = editFloor(l, l.floors[1].id, (f) => {
    const r = createRoom(f, { x: 2, y: 2, w: 14, h: 10 }, ROOM);
    if (join === 'lift') return r;
    const cells = r.cells.slice();
    const i = 6 * r.width + 13;
    if (cells[i].kind === 'floor') cells[i] = { ...cells[i], floor: OPEN };
    return { ...r, cells };
  });
  return l;
}

describe('RND-10: a lamp lights by the way the light goes', () => {
  const eye = 4 * UNIT;
  const up = (FLOOR_SPACING + 4) * UNIT;

  for (const join of ['hole', 'lift'] as const) {
    it(`storeys joined by a ${join} 8 cells off: not through the slab over or under the lamp`, () => {
      const space = buildSpace(joined(join));
      const down = new LightReach(space).at(5.5, 6.5, eye, 10)!;
      expect(lit(down, 5, 6, eye)).toBe(true);
      expect(lit(down, 5, 9, eye)).toBe(true);
      // Upstairs, over the lamp and round it: dark.
      for (const [x, y] of [
        [5, 6],
        [5, 9],
        [4, 4],
      ])
        expect(lit(down, x, y, (FLOOR_SPACING + 0.05) * UNIT), `upstairs floor at ${x}, ${y}`).toBe(false);
      const top = new LightReach(space).at(5.5, 6.5, up, 10)!;
      expect(lit(top, 5, 9, up)).toBe(true);
      for (const [x, y] of [
        [5, 6],
        [5, 9],
      ])
        expect(lit(top, x, y, 7.9 * UNIT), `downstairs ceiling at ${x}, ${y}`).toBe(false);
    });
  }

  it('in an open room, every cell the flat reach covers is still lit', () => {
    let l = createLevel('t', 48, 48);
    l = editFloor(l, l.floors[0].id, (f) => createRoom(f, { x: 1, y: 1, w: 46, h: 46 }, ROOM));
    const t = new LightReach(buildSpace(l)).at(20.3, 22.7, eye, 12)!;
    const reach = 12.5;
    let checked = 0;
    for (let y = 2; y < 46; y++)
      for (let x = 2; x < 46; x++) {
        const dx = Math.max(x - 20.3, 0, 20.3 - (x + 1));
        const dy = Math.max(y - 22.7, 0, 22.7 - (y + 1));
        if (dx * dx + dy * dy > reach * reach) continue;
        checked++;
        expect(lit(t, x, y, eye), `${x}, ${y}`).toBe(true);
      }
    expect(checked).toBeGreaterThan(400);
  });
});
