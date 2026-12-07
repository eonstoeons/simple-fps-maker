import { describe, expect, it } from 'vitest';
import { createLevel } from './defaults';
import { addFloor, editFloor, setMapPlayerStart } from './maps';
import { createCorridor, createRoom, createStairs, paintCells, placeDoor, placeThing, setThingProps, toggleLink, updateCells } from './ops';
import { newEvent } from './story';
import { buildTemplateLevel } from './templates';
import { MAX_FLOORS, OPEN, type Floor, type Level } from './types';
import { canStep, reachableFromStart, validateLevel } from './validate';

const tex = { wall: 'wall_concrete', floor: 'floor_concrete', ceiling: 'ceil_panels' };
const stairsTex = { floor: 'floor_concrete', ceiling: 'ceil_panels', wall: 'wall_concrete', step: 'trim_step' };
const known = (id: string) => !id.startsWith('missing');
const ids = (l: Level) => validateLevel(l, known).map((p) => p.id.split(':')[0]);
/** Edit floor number f of a map. */
const on = (l: Level, f: number, fn: (fl: Floor) => Floor) => editFloor(l, l.floors[f].id, fn);
const start = (l: Level, f: number, x: number, y: number) => setMapPlayerStart(l, l.floors[f].id, { x, y });

describe('validateLevel', () => {
  it('asks for floor and a player start on an empty map', () => {
    expect(ids(createLevel('t', 10, 10))).toEqual(['no-start', 'no-floor']);
  });

  it('is happy with the starter templates', () => {
    for (const t of ['starter-room', 'two-rooms', 'courtyard-house'] as const) {
      const problems = validateLevel(buildTemplateLevel(t), () => true);
      expect(
        problems.filter((p) => p.severity !== 'info'),
        t,
      ).toEqual([]);
    }
  });

  it('flags a start inside a wall', () => {
    let l = on(createLevel('t', 10, 10), 0, (f) => createRoom(f, { x: 0, y: 0, w: 5, h: 5 }, tex));
    l = start(l, 0, 0, 0);
    expect(ids(l)).toContain('start-in-wall');
  });

  it('finds rooms that are not connected', () => {
    let l = createLevel('t', 30, 10);
    l = on(l, 0, (f) => createRoom(createRoom(f, { x: 0, y: 0, w: 6, h: 6 }, tex), { x: 10, y: 0, w: 6, h: 6 }, tex));
    l = start(l, 0, 2, 2);
    const p = validateLevel(l, known).find((q) => q.id.startsWith('unreachable'))!;
    expect(p.cells).toHaveLength(16);
    expect(p.at).toEqual({ x: 11, y: 1 });
    expect(p.floorId).toBe(l.floors[0].id);
    l = on(l, 0, (f) => createCorridor(f, { x: 3, y: 3 }, { x: 12, y: 3 }, { ...tex, width: 1, bend: 'horizontal-first' }));
    expect(ids(l)).not.toContain('unreachable');
  });

  it('treats a ledge higher than 2 steps as unreachable but stairs as fine', () => {
    let l = createLevel('t', 30, 10);
    l = on(l, 0, (f) => {
      f = createRoom(f, { x: 0, y: 0, w: 6, h: 7 }, tex);
      f = createRoom(f, { x: 9, y: 0, w: 6, h: 7 }, { ...tex, floorHeight: 4, ceilingHeight: 12 });
      return createCorridor(f, { x: 3, y: 3 }, { x: 11, y: 3 }, { ...tex, width: 1, bend: 'horizontal-first', floorHeight: 0 });
    });
    l = start(l, 0, 2, 2);
    expect(ids(l)).toContain('unreachable');
    l = on(l, 0, (f) => createStairs(f, { x: 6, y: 3 }, { x: 9, y: 3 }, { width: 1, stepHeight: 1, direction: 'up', ...stairsTex }));
    expect(ids(l)).not.toContain('unreachable');
  });

  it('can drop down but not climb back up a high ledge', () => {
    const lowCell = { kind: 'floor', floorHeight: 0, ceilingHeight: 16 } as never;
    const highCell = { kind: 'floor', floorHeight: 5, ceilingHeight: 13 } as never;
    expect(canStep(highCell, lowCell)).toBe(true);
    expect(canStep(lowCell, highCell)).toBe(false);
  });

  it('warns about missing textures, low ceilings and doors outside walls', () => {
    let l = on(createLevel('t', 12, 12), 0, (f) => createRoom(f, { x: 0, y: 0, w: 8, h: 8 }, { ...tex, floor: 'missing_floor' }));
    l = start(l, 0, 2, 2);
    l = on(l, 0, (f) => placeDoor(f, { x: 4, y: 4 }, { texture: 'door_metal', key: null }));
    l = on(l, 0, (f) => updateCells(f, [5 * 12 + 5], (c) => ({ ...c, ceilingHeight: c.floorHeight + 2 })));
    const found = ids(l);
    expect(found).toContain('missing-texture');
    expect(found).toContain('low-ceiling');
    expect(found).toContain('door-frame');
  });

  it('notes floor that touches empty space', () => {
    let l = on(createLevel('t', 8, 8), 0, (f) => paintCells(f, [{ x: 3, y: 3 }], { mode: 'floor', texture: 'floor_concrete', ceiling: 'ceil_panels' }));
    l = start(l, 0, 3, 3);
    expect(ids(l)).toEqual(['no-exit', 'open-to-void']);
    expect(reachableFromStart(l)![0][3 * 8 + 3]).toBe(1);
  });
});

describe('several floors', () => {
  /** Ground room, and an upstairs room straight above it. */
  function twoStoreys(withStairs: boolean): Level {
    let l = addFloor(createLevel('t', 20, 12), 'top').level;
    l = on(l, 0, (f) => createRoom(f, { x: 0, y: 0, w: 14, h: 10 }, tex));
    l = on(l, 1, (f) => createRoom(f, { x: 0, y: 0, w: 14, h: 10 }, tex));
    if (withStairs)
      l = on(l, 0, (f) => createStairs(f, { x: 2, y: 8 }, { x: 3, y: 8 }, { width: 1, stepHeight: 2, direction: 'up', ...stairsTex, targetHeight: 10 }));
    return start(l, 0, 3, 3);
  }

  it('reports an upstairs nobody can reach, on the right floor', () => {
    const l = twoStoreys(false);
    const p = validateLevel(l, known).filter((q) => q.id.startsWith('unreachable'));
    expect(p).toHaveLength(1);
    expect(p[0].floorId).toBe(l.floors[1].id);
    expect(p[0].message).toMatch(/on Floor 2/);
  });

  it('lets stairs that reach the next floor connect the two', () => {
    const l = twoStoreys(true);
    expect(ids(l)).not.toContain('unreachable');
    const reach = reachableFromStart(l)!;
    expect(reach[1][5 * 20 + 5]).toBe(1);
  });

  it('warns about an opening with nothing under it', () => {
    let l = twoStoreys(true);
    // Remove the ground room under part of floor 2, then cut a hole there.
    l = on(l, 0, (f) => paintCells(f, [{ x: 11, y: 2 }], { mode: 'erase' }));
    l = on(l, 1, (f) => updateCells(f, [2 * 20 + 11], (c) => ({ ...c, floor: OPEN })));
    expect(ids(l)).toContain('open-pit');
  });

  it(`walks from the bottom to the top of a ${MAX_FLOORS}-floor tower`, () => {
    let l = createLevel('tower', 16, 16);
    for (let i = 1; i < MAX_FLOORS; i++) l = addFloor(l, 'top').level;
    expect(l.floors).toHaveLength(MAX_FLOORS);
    for (let f = 0; f < MAX_FLOORS; f++) {
      const row = f % 2 ? 10 : 4;
      l = on(l, f, (fl) => {
        fl = createRoom(fl, { x: 0, y: 0, w: 16, h: 16 }, tex);
        if (f === MAX_FLOORS - 1) return fl;
        return createStairs(
          fl,
          { x: 3, y: row },
          { x: 7, y: row },
          {
            width: 1,
            stepHeight: 2,
            direction: 'up',
            ...stairsTex,
            targetHeight: 10,
          },
        );
      });
    }
    l = start(l, 0, 10, 7);
    const problems = validateLevel(l, known);
    expect(problems.filter((p) => p.severity !== 'info')).toEqual([]);
    const reach = reachableFromStart(l)!;
    expect(reach[MAX_FLOORS - 1][7 * 16 + 10]).toBe(1);
  });
});

describe('keys, switches and exits', () => {
  /** Two rooms joined by a corridor with a door at (10, 4); the start is in the left room. */
  const twoRooms = (door: { key?: 'red' | null; remote?: boolean } = {}) => {
    let l = on(createLevel('t', 24, 10), 0, (f) => {
      f = createRoom(f, { x: 0, y: 0, w: 8, h: 8 }, tex);
      f = createRoom(f, { x: 13, y: 0, w: 8, h: 8 }, tex);
      f = createCorridor(f, { x: 7, y: 4 }, { x: 13, y: 4 }, { width: 1, bend: 'horizontal-first', ...tex });
      return placeDoor(f, { x: 10, y: 4 }, { texture: 'door_metal', key: door.key ?? null, remote: door.remote });
    });
    l = start(l, 0, 2, 2);
    return on(l, 0, (f) => placeThing(f, 'exit', { x: 17, y: 4 }));
  };

  it('is happy with a plain door and a reachable exit', () => {
    const found = ids(twoRooms());
    expect(found).not.toContain('no-exit');
    expect(found).not.toContain('exit-unreachable');
  });

  it('notes a map without an exit', () => {
    let l = twoRooms();
    l = on(l, 0, (f) => ({ ...f, things: f.things.filter((t) => t.type !== 'exit') }));
    expect(ids(l)).toContain('no-exit');
    // A story event that ends the map finishes it too.
    const ends = { ...newEvent('Out', 'time'), actions: [{ do: 'end' as const }] };
    expect(ids({ ...l, story: { ...l.story, events: [ends] } })).not.toContain('no-exit');
  });

  it('warns when an exit is where the player starts (the map would end at once)', () => {
    const l = twoRooms();
    const start = l.floors[0].things.find((t) => t.type === 'player_start')!;
    const moved = on(l, 0, (f) => ({ ...f, things: f.things.map((t) => (t.type === 'exit' ? { ...t, x: start.x, y: start.y } : t)) }));
    expect(ids(moved)).toContain('exit-at-start');
    expect(ids(l)).not.toContain('exit-at-start');
  });

  it('warns when a locked door has no key before it', () => {
    const l = twoRooms({ key: 'red' });
    expect(ids(l)).toContain('locked-no-key');
    expect(ids(l)).toContain('exit-unreachable');
  });

  it('is happy once the key is on the near side, but not behind its own door', () => {
    const near = on(twoRooms({ key: 'red' }), 0, (f) => placeThing(f, 'key_red', { x: 3, y: 5 }));
    expect(ids(near)).not.toContain('locked-no-key');
    expect(ids(near)).not.toContain('exit-unreachable');
    const behind = on(twoRooms({ key: 'red' }), 0, (f) => placeThing(f, 'key_red', { x: 16, y: 2 }));
    expect(ids(behind)).toContain('locked-no-key');
  });

  it('needs a reachable switch for a switch-only door', () => {
    const l = twoRooms({ remote: true });
    expect(ids(l)).toContain('remote-unlinked');
    let w = on(l, 0, (f) => placeThing(f, 'switch', { x: 1, y: 3 }, 180, 'sw'));
    expect(ids(w)).toContain('remote-unlinked');
    w = on(w, 0, (f) => toggleLink(f, 'sw', { x: 10, y: 4 }));
    const found = ids(w);
    expect(found).not.toContain('remote-unlinked');
    expect(found).not.toContain('remote-no-switch');
    expect(found).not.toContain('exit-unreachable');
  });

  it('counts a switch-only door that an event opens (after a dialogue sets a flag) as opened', () => {
    const l = twoRooms({ remote: true });
    const floor = l.floors[0].id;
    const withEvent = {
      ...l,
      story: {
        ...l.story,
        events: [
          {
            id: 'evt_open',
            name: 'Open',
            trigger: { kind: 'flag' as const, flag: 'door_open' },
            actions: [{ do: 'door' as const, floor, x: 10, y: 4, open: true }],
            once: true,
          },
        ],
      },
    };
    const found = ids(withEvent);
    expect(found).not.toContain('remote-unlinked');
    expect(found).not.toContain('exit-unreachable');
  });

  it('reports a switch that is behind the door it opens', () => {
    let l = twoRooms({ remote: true });
    l = on(l, 0, (f) => toggleLink(placeThing(f, 'switch', { x: 19, y: 3 }, 0, 'sw'), 'sw', { x: 10, y: 4 }));
    expect(ids(l)).toContain('remote-no-switch');
  });

  it('flags switches away from walls, with nothing linked, or linked to a lost door', () => {
    let l = twoRooms();
    // Placed by script in the middle of the room (the editor would refuse).
    l = on(l, 0, (f) => ({ ...f, things: [...f.things, { id: 'mid', type: 'button', x: 3.5, y: 3.5, angle: 0, props: {} }] }));
    l = on(l, 0, (f) => toggleLink(f, 'mid', { x: 10, y: 4 }));
    l = on(l, 0, (f) => updateCells(f, [4 * 24 + 10], (c) => ({ ...c, door: null })));
    l = on(l, 0, (f) => placeThing(f, 'switch', { x: 1, y: 5 }, 180, 'idle'));
    const found = ids(l);
    expect(found).toContain('switch-no-wall');
    expect(found).toContain('switch-bad-link');
    expect(found).toContain('switch-unlinked');
  });

  it('counts an exit switch as an exit', () => {
    let l = on(twoRooms(), 0, (f) => ({ ...f, things: f.things.filter((t) => t.type !== 'exit') }));
    l = on(l, 0, (f) => setThingProps(placeThing(f, 'switch', { x: 1, y: 3 }, 180, 'sw'), 'sw', { exit: true }));
    const found = ids(l);
    expect(found).not.toContain('no-exit');
    expect(found).not.toContain('switch-unlinked');
  });

  it('warns about an object left out of every difficulty', () => {
    let l = on(twoRooms(), 0, (f) => placeThing(f, 'enemy_zombie', { x: 4, y: 4 }, 0, 'z'));
    l = on(l, 0, (f) => setThingProps(f, 'z', { easy: false, medium: false, hard: false, insane: false }));
    expect(ids(l)).toContain('thing-no-difficulty');
    l = on(l, 0, (f) => setThingProps(f, 'z', { hard: undefined }));
    expect(ids(l)).not.toContain('thing-no-difficulty');
  });
});

describe('deathmatch starts', () => {
  /** A small room with the start and one deathmatch start, and a big room behind a door at (4, 2). */
  const rooms = (door: { remote?: boolean }) => {
    const l = on(createLevel('t', 16, 10), 0, (f) => {
      f = createRoom(f, { x: 0, y: 0, w: 4, h: 4 }, tex);
      f = createRoom(f, { x: 5, y: 0, w: 8, h: 8 }, tex);
      f = createCorridor(f, { x: 3, y: 2 }, { x: 5, y: 2 }, { width: 1, bend: 'horizontal-first', ...tex });
      f = placeDoor(f, { x: 4, y: 2 }, { texture: 'door_metal', key: null, remote: door.remote });
      return placeThing(f, 'start_dm', { x: 1, y: 1 });
    });
    return start(l, 0, 2, 2);
  };

  it('warns when the starts the game adds would be shut behind a door only a switch opens', () => {
    expect(ids(rooms({ remote: true }))).toContain('dm-starts-shut');
    expect(ids(rooms({}))).not.toContain('dm-starts-shut');
  });
});
