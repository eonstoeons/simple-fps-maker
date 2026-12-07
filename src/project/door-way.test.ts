import { describe, expect, it } from 'vitest';
import { textureExists } from '../assets/builtin';
import { createLevel } from './defaults';
import { clearNewDoorways, clearedWayMessage } from './door-way';
import { cellAt, createCorridor, createRoom, placeDoor, placeThing } from './ops';
import { type Floor, type Level, type Thing } from './types';
import { validateLevel } from './validate';

const LOOK = { wall: 'wall_concrete', floor: 'floor_concrete', ceiling: 'ceil_panels' };
const solid = (art: string) => ({ art, solid: true });
const put = (f: Floor, id: string, x: number, y: number, art = 'deco_chair') => placeThing(f, 'decoration', { x, y }, 0, id, solid(art));
const cellOf = (t: Thing) => `${Math.floor(t.x)},${Math.floor(t.y)}`;

/** Two rooms (inside x 3..10 and 21..28, y 3..8) joined by a corridor one cell wide at row 5; start in the first, exit in the second. */
function joined(): { level: Level; f: Floor } {
  const level = createLevel('Test', 40, 16);
  let f: Floor = { ...level.floors[0], things: [] };
  f = createRoom(f, { x: 2, y: 2, w: 10, h: 8 }, LOOK);
  f = createRoom(f, { x: 20, y: 2, w: 10, h: 8 }, LOOK);
  f = createCorridor(f, { x: 11, y: 5 }, { x: 20, y: 5 }, { ...LOOK, width: 1, bend: 'horizontal-first' });
  f = { ...f, things: [{ id: 'start', type: 'player_start', x: 4.5, y: 4.5, angle: 0, props: {} }] };
  f = placeThing(f, 'exit', { x: 27, y: 7 });
  return { level, f };
}
const blocked = (level: Level, f: Floor) => validateLevel({ ...level, floors: [f] }, textureExists).find((p) => p.id.startsWith('exit-blocked'));

describe('the map check names the solid objects really in the way (ACC-9)', () => {
  it('two objects side by side in a corner are in no one’s way; the chair in front of the only way out is named', () => {
    const { level, f: base } = joined();
    expect(cellAt(base, 11, 5)?.kind).toBe('floor');
    let f = base;
    // Two pairs side by side in the first room's corners (a tank beside a bench), placed first…
    f = put(f, 'tank1', 3, 8, 'deco_specimen_tank');
    f = put(f, 'bench1', 4, 8, 'deco_table');
    f = put(f, 'tank2', 9, 8, 'deco_specimen_tank');
    f = put(f, 'bench2', 8, 8, 'deco_table');
    // …and the one that blocks: right in front of the corridor's mouth.
    f = put(f, 'chair', 10, 5, 'deco_chair');
    const p = blocked(level, f);
    expect(p?.message).toBe('Solid objects stand in the way: the player cannot get past the office chair at (10, 5) to any exit.');
    expect(p?.id).toBe('exit-blocked:chair');
    expect(p?.at).toEqual({ x: 10, y: 5 });
  });

  it('a row of rocks along a wall: only the one in front of the way through is named', () => {
    const { level, f: base } = joined();
    let f = base;
    for (let y = 3; y <= 8; y++) f = put(f, `rock${y}`, 10, y, 'deco_rock');
    const p = blocked(level, f);
    expect(p?.message).toBe('Solid objects stand in the way: the player cannot get past the boulder at (10, 5) to any exit.');
  });

  it('two barrels one behind the other in a narrow way are both named', () => {
    const { level, f: base } = joined();
    const f = put(put(base, 'b1', 14, 5, 'deco_barrel'), 'b2', 15, 5, 'deco_barrel');
    expect(blocked(level, f)?.message).toBe(
      'Solid objects stand in the way: the player cannot get past the barrel at (14, 5) and the barrel at (15, 5) to any exit.',
    );
    expect(blocked(level, base)).toBeUndefined();
  });
});

describe('a door cut after the room was furnished: solid furniture in front of it moves aside (ACC-10)', () => {
  /** Two rooms sharing the wall x = 10 (inside 3..9 and 11..16, y 3..6), not yet joined; furniture on both sides of (10, 4). */
  function furnished(): Floor {
    let f = createLevel('Test', 24, 12).floors[0];
    f = { ...f, things: [{ id: 'start', type: 'player_start', x: 4.5, y: 4.5, angle: 0, props: {} }] };
    f = createRoom(f, { x: 2, y: 2, w: 9, h: 6 }, LOOK);
    f = createRoom(f, { x: 10, y: 2, w: 8, h: 6 }, LOOK);
    f = put(f, 'chair', 9, 4, 'deco_chair');
    f = put(f, 'rock', 11, 4, 'deco_rock');
    f = put(f, 'plant', 5, 6, 'deco_plant');
    f = placeThing(f, 'decoration', { x: 11, y: 5 }, 0, 'skull', { art: 'deco_chair' }); // not solid: stays
    return f;
  }

  it('moves each one to a free spot by a wall nearby, not beside the door; the rest stays', () => {
    const before = furnished();
    const after = placeDoor(before, { x: 10, y: 4 }, { texture: 'door_metal', key: null });
    const r = clearNewDoorways(before, after);
    const where = Object.fromEntries(r.floor.things.map((t) => [t.id, cellOf(t)]));
    expect(where.chair).not.toBe('9,4');
    expect(where.rock).not.toBe('11,4');
    expect(where.plant).toBe('5,6');
    expect(where.skull).toBe('11,5');
    expect(where.start).toBe('4,4');
    for (const id of ['chair', 'rock']) {
      const [x, y] = where[id].split(',').map(Number);
      const c = cellAt(r.floor, x, y)!;
      expect(c.kind, id).toBe('floor');
      expect(c.door ?? null, id).toBeNull();
      expect(Math.abs(x - 10) + Math.abs(y - 4), `${id} at ${where[id]}`).toBeGreaterThan(1);
      expect(Math.abs(x - 10) + Math.abs(y - 4), `${id} at ${where[id]}`).toBeLessThanOrEqual(7);
      // By a wall.
      expect(
        [cellAt(r.floor, x + 1, y), cellAt(r.floor, x - 1, y), cellAt(r.floor, x, y + 1), cellAt(r.floor, x, y - 1)].some((n) => n?.kind !== 'floor'),
        id,
      ).toBe(true);
    }
    expect(r.moved.map((m) => m.name).sort()).toEqual(['boulder', 'office chair']);
    expect(r.removed).toEqual([]);
    // Nothing else changed: the cells are placeDoor's.
    expect(r.floor.cells).toBe(after.cells);
    expect(clearedWayMessage(r)).toMatch(/^The (office chair|boulder) in front of the new way through moved aside to \(\d+, \d+\)\. .* Undo puts them back\.$/);
  });

  it('nothing to move: the floor comes back as it is', () => {
    let before = furnished();
    before = { ...before, things: before.things.filter((t) => t.id !== 'chair' && t.id !== 'rock') };
    const after = placeDoor(before, { x: 10, y: 4 }, { texture: 'door_metal', key: null });
    const r = clearNewDoorways(before, after);
    expect(r.floor).toBe(after);
    expect(clearedWayMessage(r)).toBeNull();
  });

  it('with no room beside the door, the piece is taken away', () => {
    let f = createLevel('Test', 12, 8).floors[0];
    f = createRoom(f, { x: 2, y: 2, w: 3, h: 3 }, LOOK); // inside: the one cell (3, 3)
    f = createRoom(f, { x: 4, y: 2, w: 5, h: 3 }, LOOK);
    f = put(f, 'crate', 3, 3, 'deco_crate');
    const after = placeDoor(f, { x: 4, y: 3 }, { texture: 'door_metal', key: null });
    const r = clearNewDoorways(f, after);
    expect(r.floor.things.some((t) => t.id === 'crate')).toBe(false);
    expect(r.removed).toEqual([{ name: 'wooden crate', at: [3, 3] }]);
    expect(clearedWayMessage(r)).toBe('The wooden crate in front of the new way through at (3, 3) was taken away (no room beside it). Undo puts it back.');
  });

  it('a corridor cut through a wall clears its mouth too, and never parks a piece in a narrow way', () => {
    const level = createLevel('Test', 40, 16);
    let f: Floor = { ...level.floors[0], things: [] };
    f = createRoom(f, { x: 2, y: 2, w: 10, h: 8 }, LOOK);
    f = createRoom(f, { x: 20, y: 2, w: 10, h: 8 }, LOOK);
    f = put(f, 'rock', 10, 5, 'deco_rock');
    f = put(f, 'tank', 21, 5, 'deco_specimen_tank');
    const after = createCorridor(f, { x: 11, y: 5 }, { x: 20, y: 5 }, { ...LOOK, width: 1, bend: 'horizontal-first' });
    const r = clearNewDoorways(f, after);
    const moved = r.floor.things.map(cellOf);
    expect(moved).not.toContain('10,5');
    expect(moved).not.toContain('21,5');
    for (const m of moved) expect(Number(m.split(',')[1]) === 5 && Number(m.split(',')[0]) > 10 && Number(m.split(',')[0]) < 21).toBe(false);
    expect(r.moved.length).toBe(2);
  });
});

describe('a switch that starts an event does something (ACC-14)', () => {
  it('is not listed as "does not do anything yet"', () => {
    const { level, f: base } = joined();
    const f = placeThing(base, 'switch', { x: 10, y: 3 }, 0, 'lever');
    const unlinked = (l: Level) => validateLevel(l, textureExists).some((p) => p.id === 'switch-unlinked:lever');
    expect(unlinked({ ...level, floors: [f] })).toBe(true);
    const story = {
      ...level.story,
      events: [
        {
          id: 'ev',
          name: 'Power',
          trigger: { kind: 'use' as const, thing: 'lever' },
          actions: [{ do: 'message' as const, text: 'POWER RESTORED.' }],
          once: true,
        },
      ],
    };
    expect(unlinked({ ...level, floors: [f], story })).toBe(false);
  });
});
