import { describe, expect, it } from 'vitest';
import { createLevel, createProject } from '../project/defaults';
import { normalizeProject, serializeProject } from '../project/normalize';
import { editFloor } from '../project/maps';
import { createRoom, placeDoor } from '../project/ops';
import { buildSpace } from '../project/space';
import type { KeyColor, Level } from '../project/types';
import { nextGoal, type StuckWorld } from './stuckHelp';

const ROOM = { wall: 'w', floor: 'f', ceiling: 'c' };

/** Room A (inside x 3..8) and room B (inside x 10..15), with a door in the wall between them at (9, 5). */
function twoRooms(door: { key: KeyColor | null; remote?: boolean }): Level {
  let l = createLevel('t', 24, 16);
  l = editFloor(l, l.floors[0].id, (f) =>
    placeDoor(createRoom(createRoom(f, { x: 2, y: 2, w: 8, h: 8 }, ROOM), { x: 9, y: 2, w: 8, h: 8 }, ROOM), { x: 9, y: 5 }, { texture: 'd', ...door }),
  );
  return l;
}

function world(level: Level, o: Partial<StuckWorld> & { doorOpen?: boolean } = {}): StuckWorld {
  const f = level.floors[0];
  const doors = f.cells.flatMap((c, i) =>
    c.kind === 'floor' && c.door
      ? [
          {
            x: i % f.width,
            y: Math.floor(i / f.width),
            floor: 0,
            key: c.door.key,
            remote: !!c.door.remote,
            open: o.doorOpen ? 1 : 0,
            target: (o.doorOpen ? 1 : 0) as 0 | 1,
          },
        ]
      : [],
  );
  return {
    space: buildSpace(level),
    player: { x: 4.5, y: 4.5, z: 0 },
    keys: new Set(),
    doors,
    keyPickups: [{ id: 'key', color: 'red', x: 6.5, y: 7.5, z: 0 }],
    switches: [],
    exits: [{ x: 14.5, y: 5.5, z: 0 }],
    teleports: [],
    ...o,
  };
}

const ends = (r: ReturnType<typeof nextGoal>) => r && { kind: r.goal.kind, label: r.goal.label, last: r.route.at(-1), first: r.route[0] };

describe('help for a player who is stuck: the next goal and the way there', () => {
  it('the key first, while its door is shut', () => {
    const r = nextGoal(world(twoRooms({ key: 'red' })));
    expect(ends(r)).toEqual({ kind: 'key', label: 'the red key', last: { floor: 0, x: 6, y: 7 }, first: { floor: 0, x: 4, y: 4 } });
    // Every step goes to a cell next to the one before.
    for (let i = 1; i < r!.route.length; i++) expect(Math.abs(r!.route[i].x - r!.route[i - 1].x) + Math.abs(r!.route[i].y - r!.route[i - 1].y)).toBe(1);
  });

  it('with the key: the door on the way to the exit; once it is open, the exit', () => {
    const level = twoRooms({ key: 'red' });
    expect(ends(nextGoal(world(level, { keys: new Set(['red']), keyPickups: [] })))).toMatchObject({
      kind: 'door',
      label: 'the red door',
      last: { x: 9, y: 5 },
    });
    expect(ends(nextGoal(world(level, { keys: new Set(['red']), keyPickups: [], doorOpen: true })))).toMatchObject({
      kind: 'exit',
      label: 'the exit',
      last: { x: 14, y: 5 },
    });
  });

  it('a door only a switch opens: the switch', () => {
    const level = twoRooms({ key: null, remote: true });
    const w = world(level, { keyPickups: [], switches: [{ id: 'sw', x: 3, y: 8, z: 0, on: false, exit: false, opens: [{ floor: 0, x: 9, y: 5 }] }] });
    expect(ends(nextGoal(w))).toMatchObject({ kind: 'switch', label: 'the switch', last: { x: 3, y: 8 } });
  });

  it('the key out of reach (behind its own door): the way leads to that door', () => {
    const level = twoRooms({ key: 'red' });
    const r = nextGoal(world(level, { keyPickups: [{ id: 'key', color: 'red', x: 12.5, y: 4.5, z: 0 }] }));
    expect(ends(r)).toMatchObject({ kind: 'door', label: 'the red door', last: { x: 9, y: 5 } });
  });

  it('nothing to go to (no exit, no key, no switch): no help to give', () => {
    expect(nextGoal(world(twoRooms({ key: null }), { keyPickups: [], exits: [] }))).toBeNull();
  });

  it('works from where each player is (co-op: the second player in room B goes straight to the exit)', () => {
    const level = twoRooms({ key: 'red' });
    expect(ends(nextGoal(world(level, { player: { x: 11.5, y: 7.5, z: 0 } })))).toMatchObject({ kind: 'exit', first: { x: 11, y: 7 } });
  });
});

describe('the switch in Game settings (stuckHelp)', () => {
  it('is on unless turned off, and off is kept when the project is saved and opened again', () => {
    const p = createProject('Help');
    expect(p.settings.stuckHelp).toBeUndefined();
    expect(normalizeProject(JSON.parse(serializeProject(p))).project.settings.stuckHelp).toBeUndefined();
    const off = { ...p, settings: { ...p.settings, stuckHelp: false } };
    expect(normalizeProject(JSON.parse(serializeProject(off))).project.settings.stuckHelp).toBe(false);
  });
});
