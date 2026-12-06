import { describe, expect, it } from 'vitest';
import { BUILTIN_DECORATIONS, getTexture } from '../assets/builtin';
import { createLevel } from './defaults';
import { createCorridor, createRoom, placeDoor } from './ops';
import { ROOM_PRESETS, createPresetRoom, furnishRoom } from './presets';
import type { CellPos, Floor } from './types';

const blank = (): Floor => createLevel('Test', 32, 32).floors[0];
const solidAt = (f: Floor) => {
  const s = new Set<number>();
  for (const t of f.things) if (t.type === 'decoration' && t.props.solid === true) s.add(Math.floor(t.y) * f.width + Math.floor(t.x));
  return s;
};

/** Open cells you can walk to from `from`, going round solid furniture. */
function walkable(f: Floor, from: CellPos): Set<number> {
  const solid = solidAt(f);
  const seen = new Set<number>([from.y * f.width + from.x]);
  const todo = [from];
  while (todo.length) {
    const p = todo.pop()!;
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      const q = { x: p.x + dx, y: p.y + dy };
      const i = q.y * f.width + q.x;
      const c = f.cells[i];
      if (!c || c.kind !== 'floor' || solid.has(i) || seen.has(i)) continue;
      seen.add(i);
      todo.push(q);
    }
  }
  return seen;
}

const openCells = (f: Floor) => f.cells.map((c, i) => (c.kind === 'floor' ? i : -1)).filter((i) => i >= 0);

describe('room presets', () => {
  it('use only built-in pictures and textures', () => {
    const decos = new Set(BUILTIN_DECORATIONS.map((d) => d.id));
    for (const p of ROOM_PRESETS) {
      for (const id of [p.wall, p.floor, p.ceiling]) expect(getTexture(id), `${p.id} ${id}`).toBeTruthy();
      for (const d of [...p.corners, ...p.edge, ...(p.middle ? [p.middle] : [])]) expect(decos.has(d), `${p.id} ${d}`).toBe(true);
    }
  });

  for (const p of ROOM_PRESETS) {
    it(`${p.id}: furnished, and every open cell can still be reached`, () => {
      const f = createPresetRoom(blank(), { x: 4, y: 4, w: 12, h: 9 }, p.id);
      const inside = openCells(f);
      expect(inside.length).toBe(10 * 7);
      expect(f.cells[8 * 32 + 9].floor).toBe(p.floor);
      expect(f.cells[4 * 32 + 9].wall).toBe(p.wall);
      if (p.id !== 'corridor') expect(f.things.length, p.id).toBeGreaterThanOrEqual(4);
      // Walk from the middle of the west wall's inside: every open cell without furniture is reachable.
      const solid = solidAt(f);
      const reach = walkable(f, { x: 5, y: 8 });
      for (const i of inside) if (!solid.has(i)) expect(reach.has(i), `${p.id} cell ${i % 32},${Math.floor(i / 32)}`).toBe(true);
      // The middle of each wall is kept clear for a door.
      for (const c of [
        { x: 9, y: 5 },
        { x: 10, y: 11 },
        { x: 5, y: 8 },
        { x: 14, y: 8 },
      ])
        expect(solid.has(c.y * 32 + c.x), `${p.id} wall middle ${c.x},${c.y}`).toBe(false);
    });
  }

  it('keeps the way in clear when a corridor or door is already there', () => {
    let f = blank();
    f = createRoom(f, { x: 2, y: 2, w: 6, h: 6 }, { wall: 'wall_concrete', floor: 'floor_concrete', ceiling: 'ceil_concrete' });
    f = createRoom(f, { x: 12, y: 2, w: 12, h: 10 }, { wall: 'wall_concrete', floor: 'floor_concrete', ceiling: 'ceil_concrete' });
    // A corridor reaching the east room near its top-left corner, and a door low on its west wall.
    f = createCorridor(
      f,
      { x: 6, y: 3 },
      { x: 13, y: 3 },
      { width: 1, bend: 'horizontal-first', wall: 'wall_concrete', floor: 'floor_concrete', ceiling: 'ceil_concrete' },
    );
    f = placeDoor(f, { x: 12, y: 9 }, { texture: 'door_metal', key: null });
    f = furnishRoom(f, { x: 12, y: 2, w: 12, h: 10 }, 'storage');
    const solid = solidAt(f);
    expect(solid.has(3 * 32 + 13)).toBe(false); // in front of the corridor
    expect(solid.has(9 * 32 + 13)).toBe(false); // in front of the door
    expect(f.things.length).toBeGreaterThan(3);
  });

  it('a narrow room gets no furniture in the way, and a tiny or unknown one is left alone', () => {
    const passage = createPresetRoom(blank(), { x: 2, y: 2, w: 10, h: 4 }, 'office');
    expect(solidAt(passage).size).toBe(0);
    const tiny = createPresetRoom(blank(), { x: 2, y: 2, w: 3, h: 3 }, 'storage');
    expect(tiny.things).toHaveLength(0);
    const f = blank();
    expect(createPresetRoom(f, { x: 2, y: 2, w: 8, h: 8 }, 'no-such-room')).toBe(f);
  });
});
