/**
 * DEVQA/ADV: hand-built nasty maps for the "can this map be finished?" checks. Each fixture says whether a player can
 * really finish it ('stuck' covers both "the start can never reach an exit" and "the player can walk into a place
 * from which the map can no longer be finished", a softlock), why, and the facts that make it so (`claims`, checked by
 * devqa-adv-maps.test.ts so a fixture cannot quietly be something else).
 *
 * Built the way the unit tests build maps (createLevel, createRoom, createCorridor, placeDoor, placeThing…). Walking
 * is on medium difficulty and without jumping, as the map checks assume.
 */
import { solidRadius } from './presets';
import { createLevel, defaultSettings } from './defaults';
import { JUMP_HEIGHT } from '../runtime/player';
import { newDialogue, newLine } from './dialogue';
import { addFloor, editFloor, setMapPlayerStart } from './maps';
import { cellAt, createCorridor, createRoom, createStairs, placeDoor, placeThing, placeWindow, updateCells } from './ops';
import { buildSpace, cellSpan, reachableSpans } from './space';
import { emptyStory, newEvent, type EventAction, type GameEvent, type Story } from './story';
import { MAX_STEP_UP, PLAYER_HEIGHT, type Cell, type Floor, type KeyColor, type Level, type Thing, type ThingType } from './types';
import { teleportLinks } from './validate';

export type Verdict = 'stuck' | 'finishable';

export interface Built {
  level: Level;
  story?: Story;
}

export interface AdvFixture {
  id: string;
  title: string;
  expect: Verdict;
  why: string;
  build(): Built;
  /** Facts that must hold for the fixture to be what it says (label, true when it holds). */
  claims(b: Built): [string, boolean][];
}

/** The game's pickup reach (runtime/game.ts PICKUP_REACH, not exported): how near the player's middle must come to a key. */
export const PICKUP_REACH = 0.55;
/** The player's radius (runtime/player.ts PLAYER_RADIUS, also LIMITS.radius in playable/nav.ts). */
export const PLAYER_R = 0.24;

const LOOK = { wall: 'wall_concrete', floor: 'floor_concrete', ceiling: 'ceil_panels' };
const DOOR = 'door_metal';

// ------------------------------------------------------------------ building helpers

type FloorFn = (f: Floor) => Floor;
const onFloor = (l: Level, i: number, fn: FloorFn): Level => editFloor(l, l.floors[i].id, fn);
const room = (f: Floor, x: number, y: number, w: number, h: number, more: { floorHeight?: number; ceilingHeight?: number } = {}) =>
  createRoom(f, { x, y, w, h }, { ...LOOK, ...more });
const hall = (
  f: Floor,
  a: [number, number],
  b: [number, number],
  more: { width?: number; floorHeight?: number; ceilingHeight?: number; bend?: 'horizontal-first' | 'vertical-first' } = {},
) => createCorridor(f, { x: a[0], y: a[1] }, { x: b[0], y: b[1] }, { ...LOOK, width: 1, bend: 'horizontal-first', ...more });
const door = (f: Floor, x: number, y: number, key: KeyColor | null = null, remote = false) => placeDoor(f, { x, y }, { texture: DOOR, key, remote });
const put = (f: Floor, type: Exclude<ThingType, 'player_start'>, x: number, y: number, id: string, props: Thing['props'] = {}) =>
  placeThing(f, type, { x, y }, 0, id, props);
/** Add a thing as it is (placeThing refuses walls and replaces what shares a cell). */
const push = (f: Floor, type: ThingType, x: number, y: number, id: string, props: Thing['props'] = {}): Floor => ({
  ...f,
  things: [...f.things, { id, type, x, y, angle: 0, props }],
});
const link = (f: Floor, id: string, x: number, y: number): Floor => ({
  ...f,
  things: f.things.map((t) => (t.id === id ? { ...t, links: [...(t.links ?? []), { x, y }] } : t)),
});
/** Set cells as given, with no clamping (so a ceiling can be too low, a stair too high). */
const setCells = (f: Floor, list: [number, number][], patch: Partial<Cell>): Floor =>
  updateCells(
    f,
    list.map(([x, y]) => y * f.width + x),
    (c) => ({ ...c, ...patch }),
  );
const startAt = (l: Level, x: number, y: number, floor = 0) => setMapPlayerStart(l, l.floors[floor].id, { x, y });
const event = (name: string, kind: GameEvent['trigger']['kind'], trigger: Partial<GameEvent['trigger']>, actions: EventAction[]): GameEvent => ({
  ...newEvent(name, kind),
  trigger: { kind, ...trigger },
  actions,
});

/**
 * The base layout: room A (inside x 1..6, y 1..6, the start at (2, 2)) and room B (inside x 14..19, y 1..6), joined
 * by a corridor one cell wide along y = 4 (x 7..13). `doorAt` puts a door in the middle of it at (10, 4). Room S
 * (inside x 1..6, y 10..14) is built below A, sealed, unless a fixture joins it.
 */
function twoRooms(o: { w?: number; h?: number; sealed?: boolean; aMore?: { floorHeight?: number; ceilingHeight?: number }; corridor?: boolean } = {}): Level {
  let l = createLevel('ADV', o.w ?? 40, o.h ?? 16);
  l = onFloor(l, 0, (f) => {
    f = room(f, 0, 0, 8, 8, o.aMore);
    f = room(f, 13, 0, 8, 8, o.aMore);
    if (o.corridor !== false) f = hall(f, [7, 4], [13, 4], o.aMore);
    if (o.sealed) f = room(f, 0, 9, 8, 7);
    return f;
  });
  return startAt(l, 2, 2);
}

// ------------------------------------------------------------------ facts helpers

type DoorRule = 'locked-shut' | 'all-shut' | 'all-open';

/** Spans the player reaches by walking (and teleporters) from a point, with doors as the rule says. */
export function walkFrom(
  level: Level,
  from: { floor: number; x: number; y: number },
  rule: DoorRule = 'locked-shut',
): (f: number, x: number, y: number) => boolean {
  const space = buildSpace(level);
  const blocked = new Uint8Array(space.spanCount);
  level.floors.forEach((fl, f) =>
    fl.cells.forEach((c, i) => {
      if (c.kind !== 'floor' || !c.door || rule === 'all-open') return;
      if (rule === 'locked-shut' && !c.door.key && !c.door.remote) return;
      const sp = cellSpan(space, f, i % fl.width, Math.floor(i / fl.width));
      if (sp >= 0) blocked[sp] = 1;
    }),
  );
  const start = cellSpan(space, from.floor, from.x, from.y);
  const tele = teleportLinks(level, space);
  const starts = [start];
  let reach = reachableSpans(space, starts, blocked);
  for (;;) {
    const more = tele.filter((t) => reach[t.from] && !reach[t.to]);
    if (!more.length) break;
    starts.push(...more.map((t) => t.to));
    reach = reachableSpans(space, starts, blocked);
  }
  return (f, x, y) => {
    const sp = cellSpan(space, f, x, y);
    return sp >= 0 && !!reach[sp];
  };
}

const startOf = (level: Level): { floor: number; x: number; y: number } => {
  for (let f = 0; f < level.floors.length; f++) {
    const t = level.floors[f].things.find((q) => q.type === 'player_start');
    if (t) return { floor: f, x: Math.floor(t.x), y: Math.floor(t.y) };
  }
  return { floor: 0, x: -1, y: -1 };
};
export const fromStart = (level: Level, rule: DoorRule = 'locked-shut') => walkFrom(level, startOf(level), rule);
export const thingOf = (level: Level, id: string): { floor: number; t: Thing } | null => {
  for (let f = 0; f < level.floors.length; f++) {
    const t = level.floors[f].things.find((q) => q.id === id);
    if (t) return { floor: f, t };
  }
  return null;
};
const cellOf = (level: Level, id: string) => {
  const h = thingOf(level, id);
  return h ? { floor: h.floor, x: Math.floor(h.t.x), y: Math.floor(h.t.y) } : { floor: 0, x: -1, y: -1 };
};
const reachesThing = (level: Level, id: string, rule: DoorRule = 'locked-shut') => {
  const c = cellOf(level, id);
  return fromStart(level, rule)(c.floor, c.x, c.y);
};
const typesOn = (level: Level) => level.floors.flatMap((f) => f.things.map((t) => t.type));
const exitsOf = (level: Level) => level.floors.flatMap((f) => f.things.filter((t) => t.type === 'exit'));
const exitReached = (level: Level, rule: DoorRule) => exitsOf(level).some((t) => reachesThing(level, t.id, rule));
const giveActions = (b: Built) => [
  ...b.level.story.events.flatMap((e) => e.actions),
  ...(b.story?.dialogues ?? []).flatMap((d) => d.lines.flatMap((l) => [...l.actions, ...l.choices.flatMap((c) => c.actions ?? [])])),
];

// ------------------------------------------------------------------ the fixtures

const giveRed: EventAction = { do: 'give', item: 'key_red' };

export const ADV_FIXTURES: AdvFixture[] = [
  // ======================================================== must be STUCK
  {
    id: 'key-behind-own-door',
    title: 'Red key behind the red door',
    expect: 'stuck',
    why: 'The only red key is in room B, and the only way into room B is the red door.',
    build: () => ({
      level: onFloor(twoRooms(), 0, (f) => put(put(door(f, 10, 4, 'red'), 'key_red', 17, 2, 'key'), 'exit', 18, 5, 'exit')),
    }),
    claims: ({ level }) => [
      ['the door at (10, 4) needs the red key', cellAt(level.floors[0], 10, 4)?.door?.key === 'red'],
      ['the red key cannot be reached with the red door shut', !reachesThing(level, 'key')],
      ['the red key can be reached once the door is open (it is really behind it)', reachesThing(level, 'key', 'all-open')],
      ['it is the only red key', typesOn(level).filter((t) => t === 'key_red').length === 1],
    ],
  },
  {
    id: 'circular-keys',
    title: 'Blue key behind the red door, red key behind the blue door',
    expect: 'stuck',
    why: 'Each key is locked behind the other colour, so neither door can ever be opened.',
    build: () => {
      let l = createLevel('ADV', 40, 10);
      l = onFloor(l, 0, (f) => {
        f = room(f, 0, 0, 8, 8); // B: inside 1..6
        f = room(f, 13, 0, 8, 8); // A: inside 14..19 (start)
        f = room(f, 26, 0, 8, 8); // C: inside 27..32
        f = hall(f, [7, 4], [13, 4]);
        f = hall(f, [20, 4], [26, 4]);
        f = door(f, 10, 4, 'red');
        f = door(f, 23, 4, 'blue');
        f = put(f, 'key_blue', 3, 3, 'key-blue');
        f = put(f, 'key_red', 29, 3, 'key-red');
        return put(f, 'exit', 31, 5, 'exit');
      });
      return { level: startAt(l, 16, 2) };
    },
    claims: ({ level }) => [
      ['the blue key cannot be reached with the locked doors shut', !reachesThing(level, 'key-blue')],
      ['the red key cannot be reached with the locked doors shut', !reachesThing(level, 'key-red')],
      ['the blue key is behind the red door', cellAt(level.floors[0], 10, 4)?.door?.key === 'red'],
      ['the red key is behind the blue door', cellAt(level.floors[0], 23, 4)?.door?.key === 'blue'],
    ],
  },
  {
    id: 'door-key-missing',
    title: 'Yellow door with no yellow key anywhere',
    expect: 'stuck',
    why: 'The exit is behind a yellow-key door and the map has no yellow key, and nothing gives one.',
    build: () => ({ level: onFloor(twoRooms(), 0, (f) => put(door(f, 10, 4, 'yellow'), 'exit', 18, 5, 'exit')) }),
    claims: (b) => [
      ['no yellow key on the map', !typesOn(b.level).includes('key_yellow')],
      ['nothing gives a yellow key', !giveActions(b).some((a) => a.do === 'give' && a.item === 'key_yellow')],
      ['the exit cannot be reached with the door shut', !exitReached(b.level, 'locked-shut')],
    ],
  },
  {
    id: 'key-in-solid-prop',
    title: 'Red key inside a solid specimen tank',
    expect: 'stuck',
    why: 'The key stands at the middle of a solid tank: the player is pushed away further than the pickup reach.',
    build: () => ({
      level: onFloor(twoRooms(), 0, (f) => {
        f = door(f, 10, 4, 'red');
        f = push(f, 'decoration', 4.5, 4.5, 'tank', { art: 'deco_specimen_tank', solid: true, size: 2 });
        f = push(f, 'key_red', 4.5, 4.5, 'key');
        return put(f, 'exit', 18, 5, 'exit');
      }),
    }),
    claims: ({ level }) => {
      const tank = thingOf(level, 'tank')!.t;
      const key = thingOf(level, 'key')!.t;
      return [
        ['the key is at the tank’s middle', tank.x === key.x && tank.y === key.y],
        [
          `the tank keeps the player further away (${(solidRadius(tank) + PLAYER_R).toFixed(2)}) than the pickup reach (${PICKUP_REACH})`,
          solidRadius(tank) + PLAYER_R > PICKUP_REACH,
        ],
        ['the exit is behind the red door', !exitReached(level, 'locked-shut')],
      ];
    },
  },
  {
    id: 'key-in-wall',
    title: 'Red key inside a solid wall cell',
    expect: 'stuck',
    why: 'The only red key sits inside the wall between room A and the corridor.',
    build: () => ({
      level: onFloor(twoRooms(), 0, (f) => put(push(door(f, 10, 4, 'red'), 'key_red', 7.5, 2.5, 'key'), 'exit', 18, 5, 'exit')),
    }),
    claims: ({ level }) => [
      ['the key’s cell is a wall', cellAt(level.floors[0], 7, 2)?.kind === 'wall'],
      ['the exit is behind the red door', !exitReached(level, 'locked-shut')],
    ],
  },
  {
    id: 'key-on-high-ledge',
    title: 'Red key on a ledge too high to climb',
    expect: 'stuck',
    why: 'The key is on a 2×2 ledge 8 height steps up (the player climbs 2 at a time, jumps about 3), with no stairs.',
    build: () => ({
      level: onFloor(twoRooms({ aMore: { ceilingHeight: 16 } }), 0, (f) => {
        f = setCells(
          f,
          [
            [5, 1],
            [6, 1],
            [5, 2],
            [6, 2],
          ],
          { floorHeight: 8, ceilingHeight: 16 },
        );
        f = put(f, 'key_red', 6, 1, 'key');
        f = door(f, 10, 4, 'red');
        return put(f, 'exit', 18, 5, 'exit');
      }),
    }),
    claims: ({ level }) => [
      [`the ledge (8) is higher than the step-up limit (${MAX_STEP_UP})`, (cellAt(level.floors[0], 6, 1)?.floorHeight ?? 0) - 0 > MAX_STEP_UP],
      ['the ledge has headroom (so only its height stops the player)', (cellAt(level.floors[0], 6, 1)?.ceilingHeight ?? 0) - 8 >= PLAYER_HEIGHT],
      ['the key cannot be reached even with every door open', !reachesThing(level, 'key', 'all-open')],
    ],
  },
  {
    id: 'drop-into-sealed-room',
    title: 'One-way drop into a sealed pit room (exit elsewhere)',
    expect: 'stuck',
    why: 'Softlock: from room A a short corridor drops 4 steps into room S, which has no other way out; the exit is in room B.',
    build: () => {
      const high = { floorHeight: 4, ceilingHeight: 12 };
      let l = createLevel('ADV', 40, 16);
      l = onFloor(l, 0, (f) => {
        f = room(f, 0, 0, 8, 8, high);
        f = room(f, 13, 0, 8, 8, high);
        f = hall(f, [7, 4], [13, 4], high);
        f = room(f, 0, 9, 8, 7, { floorHeight: 0, ceilingHeight: 12 });
        f = hall(f, [3, 7], [3, 9], { ...high, bend: 'vertical-first' });
        return put(f, 'exit', 18, 5, 'exit');
      });
      return { level: startAt(l, 2, 2) };
    },
    claims: ({ level }) => [
      ['the start reaches the pit room', fromStart(level)(0, 3, 12)],
      ['from the pit room the start cannot be reached again', !walkFrom(level, { floor: 0, x: 3, y: 12 })(0, 2, 2)],
      ['from the pit room the exit cannot be reached', !walkFrom(level, { floor: 0, x: 3, y: 12 }, 'all-open')(0, 18, 5)],
      ['the exit can be reached from the start (the map looks fine)', exitReached(level, 'locked-shut')],
    ],
  },
  {
    id: 'remote-door-no-switch',
    title: 'Switch-only door with no switch wired to it',
    expect: 'stuck',
    why: 'The exit is behind a door that opens only from a switch, and no switch, button or event opens it.',
    build: () => ({ level: onFloor(twoRooms(), 0, (f) => put(door(f, 10, 4, null, true), 'exit', 18, 5, 'exit')) }),
    claims: ({ level }) => [
      ['the door is switch-only', !!cellAt(level.floors[0], 10, 4)?.door?.remote],
      ['no switch or button is linked to it', !level.floors[0].things.some((t) => (t.links ?? []).some((p) => p.x === 10 && p.y === 4))],
      ['no event opens it', !level.story.events.some((e) => e.actions.some((a) => a.do === 'door'))],
    ],
  },
  {
    id: 'switch-behind-its-door',
    title: 'The switch that opens a door is behind that door',
    expect: 'stuck',
    why: 'The only switch linked to the switch-only door hangs on a wall of room B, behind that door.',
    build: () => ({
      level: onFloor(twoRooms(), 0, (f) => put(link(put(door(f, 10, 4, null, true), 'switch', 19, 1, 'lever'), 'lever', 10, 4), 'exit', 18, 5, 'exit')),
    }),
    claims: ({ level }) => [
      ['the switch is linked to the door', !!thingOf(level, 'lever')?.t.links?.some((p) => p.x === 10 && p.y === 4)],
      ['the switch cannot be reached with the door shut', !reachesThing(level, 'lever')],
      ['the switch is behind that door', reachesThing(level, 'lever', 'all-open')],
    ],
  },
  {
    id: 'exit-after-kill-all-sealed-enemy',
    title: 'Exit appears when every enemy is dead; one enemy is sealed in a closed room',
    expect: 'stuck',
    why: 'The exit is hidden until "every enemy is defeated", and a zombie stands in room S, which has no way in.',
    build: () => {
      const level = onFloor(twoRooms({ sealed: true }), 0, (f) => put(put(f, 'exit', 18, 5, 'exit', { hidden: true }), 'enemy_zombie', 3, 12, 'zombie'));
      level.story.events = [event('All dead', 'all_killed', {}, [{ do: 'show', thing: 'exit' }])];
      return { level };
    },
    claims: ({ level }) => [
      ['the exit is hidden at the start', thingOf(level, 'exit')?.t.props.hidden === true],
      ['the zombie cannot be reached even with every door open', !reachesThing(level, 'zombie', 'all-open')],
      ['only the all-enemies-dead event shows the exit', level.story.events.length === 1 && level.story.events[0].trigger.kind === 'all_killed'],
    ],
  },
  {
    id: 'exit-after-event-in-sealed-room',
    title: 'Exit appears on entering a room nobody can enter',
    expect: 'stuck',
    why: 'The exit is hidden until the player walks into room S, and room S has no way in.',
    build: () => {
      let level = onFloor(twoRooms({ sealed: true }), 0, (f) => put(f, 'exit', 18, 5, 'exit', { hidden: true }));
      level = {
        ...level,
        story: {
          ...level.story,
          events: [event('Enter S', 'enter', { area: { floor: level.floors[0].id, x: 1, y: 10, w: 6, h: 5 } }, [{ do: 'show', thing: 'exit' }])],
        },
      };
      return { level };
    },
    claims: ({ level }) => [
      ['the exit is hidden at the start', thingOf(level, 'exit')?.t.props.hidden === true],
      [
        'no cell of the trigger area can be reached',
        ![...Array(6).keys()].some((dx) => [...Array(5).keys()].some((dy) => fromStart(level, 'all-open')(0, 1 + dx, 10 + dy))),
      ],
    ],
  },
  {
    id: 'exit-after-kill-behind-wall',
    title: 'Exit appears when a zombie sealed behind room A’s wall dies',
    expect: 'stuck',
    why: 'The zombie is in a closed closet just behind room A’s east wall (under 3 cells away, but no line of sight and no way in).',
    build: () => {
      const level = onFloor(twoRooms(), 0, (f) => {
        f = room(f, 8, 0, 4, 4); // closet: inside (9..10, 1..2), walled off from A and the corridor
        f = put(f, 'enemy_zombie', 9, 1, 'zombie');
        return put(f, 'exit', 18, 5, 'exit', { hidden: true });
      });
      level.story.events = [event('Zombie dead', 'kill', { thing: 'zombie' }, [{ do: 'show', thing: 'exit' }])];
      return { level };
    },
    claims: ({ level }) => {
      const z = thingOf(level, 'zombie')!.t;
      return [
        ['the zombie cannot be reached even with every door open', !reachesThing(level, 'zombie', 'all-open')],
        ['the zombie is within 3 map units of a cell the player reaches (a near-miss for a range test)', Math.hypot(z.x - 6.76, z.y - 1.5) < 3],
        [
          'the closet is walled off: (7, 1) and (8, 1) are walls',
          cellAt(level.floors[0], 7, 1)?.kind === 'wall' && cellAt(level.floors[0], 8, 1)?.kind === 'wall',
        ],
      ];
    },
  },
  {
    id: 'no-exit',
    title: 'No exit at all',
    expect: 'stuck',
    why: 'Two rooms and a corridor, no exit, no exit switch, no event that ends the map.',
    build: () => ({ level: twoRooms() }),
    claims: ({ level }) => [
      ['no exit', exitsOf(level).length === 0],
      ['no exit switch', !level.floors[0].things.some((t) => t.props.exit === true)],
      ['no event ends the map', !level.story.events.some((e) => e.actions.some((a) => a.do === 'end' || a.do === 'goto'))],
    ],
  },
  {
    id: 'exit-walled-off',
    title: 'Exit in a room with no way in',
    expect: 'stuck',
    why: 'The exit stands in room S, closed on every side.',
    build: () => ({ level: onFloor(twoRooms({ sealed: true }), 0, (f) => put(f, 'exit', 3, 12, 'exit')) }),
    claims: ({ level }) => [['the exit cannot be reached even with every door open', !exitReached(level, 'all-open')]],
  },
  {
    id: 'stairs-too-steep',
    title: 'Stairs whose steps are 4 high',
    expect: 'stuck',
    why: 'The only way to room B (8 steps up) is a flight of stairs rising 4 per step; the player climbs at most 2 (and jumps about 3.2).',
    build: () => {
      let l = createLevel('ADV', 40, 16);
      l = onFloor(l, 0, (f) => {
        f = room(f, 0, 0, 8, 8, { ceilingHeight: 16 });
        f = room(f, 13, 0, 8, 8, { floorHeight: 8, ceilingHeight: 16 });
        f = hall(f, [7, 4], [13, 4], { floorHeight: 0, ceilingHeight: 16 });
        f = setCells(f, [[8, 4]], { floorHeight: 4 });
        f = setCells(
          f,
          [
            [9, 4],
            [10, 4],
            [11, 4],
            [12, 4],
            [13, 4],
          ],
          { floorHeight: 8 },
        );
        return put(f, 'exit', 18, 5, 'exit');
      });
      return { level: startAt(l, 2, 2) };
    },
    claims: ({ level }) => {
      const hs = [7, 8, 9].map((x) => cellAt(level.floors[0], x, 4)!.floorHeight);
      const rise = Math.max(...hs.slice(1).map((h, i) => h - hs[i]));
      return [
        [`the steepest step (${rise}) is higher than the step-up limit (${MAX_STEP_UP})`, rise > MAX_STEP_UP],
        ['the exit cannot be reached', !exitReached(level, 'all-open')],
      ];
    },
  },
  {
    id: 'doorway-blocked-by-prop',
    title: 'A solid boulder fills the one-cell corridor',
    expect: 'stuck',
    why: 'The only way to the exit is a corridor one cell wide, and a solid boulder stands in it.',
    build: () => ({ level: onFloor(twoRooms(), 0, (f) => put(put(f, 'decoration', 11, 4, 'rock', { art: 'deco_rock', solid: true }), 'exit', 18, 5, 'exit')) }),
    claims: ({ level }) => {
      const r = solidRadius(thingOf(level, 'rock')!.t);
      return [
        [`the boulder plus the player (${(r + PLAYER_R).toFixed(2)}) is wider than half the corridor (0.5)`, r + PLAYER_R > 0.5],
        ['the corridor is one cell wide there', cellAt(level.floors[0], 11, 3)?.kind === 'wall' && cellAt(level.floors[0], 11, 5)?.kind === 'wall'],
      ];
    },
  },
  {
    id: 'ceiling-too-low',
    title: 'Corridor with a ceiling too low to pass',
    expect: 'stuck',
    why: 'One corridor cell has only 4 height steps of room; the player needs 6.',
    build: () => ({ level: onFloor(twoRooms(), 0, (f) => put(setCells(f, [[10, 4]], { ceilingHeight: 4 }), 'exit', 18, 5, 'exit')) }),
    claims: ({ level }) => {
      const c = cellAt(level.floors[0], 10, 4)!;
      return [
        [
          `the room there (${c.ceilingHeight - c.floorHeight}) is less than the player's height (${PLAYER_HEIGHT})`,
          c.ceilingHeight - c.floorHeight < PLAYER_HEIGHT,
        ],
      ];
    },
  },
  {
    id: 'teleport-trap',
    title: 'A teleporter into a sealed room (exit elsewhere)',
    expect: 'stuck',
    why: 'Softlock: a teleporter in room A sends the player into room S, which has no way out and no teleporter back.',
    build: () => ({
      level: onFloor(twoRooms({ sealed: true }), 0, (f) => {
        f = put(f, 'teleporter', 2, 5, 'pad', { to: 'dest' });
        f = put(f, 'teleport_dest', 3, 12, 'dest');
        return put(f, 'exit', 18, 5, 'exit');
      }),
    }),
    claims: ({ level }) => [
      ['the teleporter can be reached', reachesThing(level, 'pad')],
      ['from the destination the start cannot be reached', !walkFrom(level, { floor: 0, x: 3, y: 12 }, 'all-open')(0, 2, 2)],
      ['the exit can be reached from the start (the map looks fine)', exitReached(level, 'locked-shut')],
    ],
  },
  {
    id: 'teleport-to-nowhere-only-route',
    title: 'The only way on is a teleporter whose destination is gone',
    expect: 'stuck',
    why: 'Rooms A and B are not joined; the teleporter in A points at a destination that no longer exists.',
    build: () => ({
      level: onFloor(twoRooms({ corridor: false }), 0, (f) => put(put(f, 'teleporter', 3, 3, 'pad', { to: 'deleted-dest' }), 'exit', 18, 5, 'exit')),
    }),
    claims: ({ level }) => [
      ['the destination does not exist', !thingOf(level, 'deleted-dest')],
      ['the exit cannot be reached', !exitReached(level, 'all-open')],
    ],
  },
  {
    id: 'story-key-never-given',
    title: 'The red key is given by an event that can never happen',
    expect: 'stuck',
    why: 'No red key is placed; an event gives it when the player enters room S, which has no way in.',
    build: () => {
      let level = onFloor(twoRooms({ sealed: true }), 0, (f) => put(door(f, 10, 4, 'red'), 'exit', 18, 5, 'exit'));
      level = {
        ...level,
        story: { ...level.story, events: [event('Gift', 'enter', { area: { floor: level.floors[0].id, x: 1, y: 10, w: 6, h: 5 } }, [giveRed])] },
      };
      return { level };
    },
    claims: (b) => [
      ['no red key placed', !typesOn(b.level).includes('key_red')],
      ['the giving event’s area cannot be reached', !fromStart(b.level, 'all-open')(0, 3, 12)],
    ],
  },
  {
    id: 'key-hidden-never-shown',
    title: 'The red key is hidden and nothing ever shows it',
    expect: 'stuck',
    why: 'The only red key is marked hidden (appears only when an event shows it), and no event shows it.',
    build: () => ({ level: onFloor(twoRooms(), 0, (f) => put(put(door(f, 10, 4, 'red'), 'key_red', 4, 4, 'key', { hidden: true }), 'exit', 18, 5, 'exit')) }),
    claims: ({ level }) => [
      ['the key is hidden', thingOf(level, 'key')?.t.props.hidden === true],
      ['no event shows it', !level.story.events.some((e) => e.actions.some((a) => a.do === 'show'))],
    ],
  },
  {
    id: 'key-not-on-medium',
    title: 'The red key is left out on Medium difficulty',
    expect: 'stuck',
    why: 'Stuck on Medium (the default difficulty): the only red key is switched off for Medium.',
    build: () => ({ level: onFloor(twoRooms(), 0, (f) => put(put(door(f, 10, 4, 'red'), 'key_red', 4, 4, 'key', { medium: false }), 'exit', 18, 5, 'exit')) }),
    claims: ({ level }) => [['the key is off on Medium', thingOf(level, 'key')?.t.props.medium === false]],
  },
  {
    id: 'key-upstairs-no-way-up',
    title: 'The red key is on Floor 2, with no stairs up',
    expect: 'stuck',
    why: 'Two floors; the red key is in the room upstairs, and nothing joins the floors.',
    build: () => {
      let l = addFloor(twoRooms({ w: 24, h: 10 }), 'top').level;
      l = onFloor(l, 0, (f) => put(door(f, 10, 4, 'red'), 'exit', 18, 5, 'exit'));
      l = onFloor(l, 1, (f) => put(room(f, 0, 0, 8, 8), 'key_red', 3, 3, 'key'));
      return { level: l };
    },
    claims: ({ level }) => [
      ['the key is on Floor 2', thingOf(level, 'key')?.floor === 1],
      ['the key cannot be reached even with every door open', !reachesThing(level, 'key', 'all-open')],
    ],
  },
  {
    id: 'window-only-route',
    title: 'Room B is only joined by a window',
    expect: 'stuck',
    why: 'Rooms A and B share a wall with a window in it (seen and shot through, never walked through), and nothing else.',
    build: () => {
      let l = createLevel('ADV', 24, 10);
      l = onFloor(l, 0, (f) => {
        f = room(f, 0, 0, 8, 8);
        f = room(f, 7, 0, 8, 8);
        const w = placeWindow(f, { x: 7, y: 4 }, 'small');
        if (typeof w === 'string') throw new Error(`window: ${w}`);
        return put(w, 'exit', 12, 4, 'exit');
      });
      return { level: startAt(l, 2, 2) };
    },
    claims: ({ level }) => [
      ['(7, 4) is a window', !!cellAt(level.floors[0], 7, 4)?.window],
      ['the exit cannot be reached', !exitReached(level, 'all-open')],
    ],
  },

  {
    id: 'key-at-bottom-of-drop',
    title: 'The red key at the bottom of a one-way drop',
    expect: 'stuck',
    why: 'The only red key is in pit room S, reached by a 4-step drop with no way back up; the red door to the exit is up in the corridor. Taking the key traps the player.',
    build: () => {
      const high = { floorHeight: 4, ceilingHeight: 12 };
      let l = createLevel('ADV', 40, 16);
      l = onFloor(l, 0, (f) => {
        f = room(f, 0, 0, 8, 8, high);
        f = room(f, 13, 0, 8, 8, high);
        f = hall(f, [7, 4], [13, 4], high);
        f = door(f, 10, 4, 'red');
        f = room(f, 0, 9, 8, 7, { floorHeight: 0, ceilingHeight: 12 });
        f = hall(f, [3, 7], [3, 9], { ...high, bend: 'vertical-first' });
        f = put(f, 'key_red', 4, 12, 'key');
        return put(f, 'exit', 18, 5, 'exit');
      });
      return { level: startAt(l, 2, 2) };
    },
    claims: ({ level }) => [
      ['the key can be reached from the start (by the drop)', reachesThing(level, 'key')],
      ['from the pit room the red door cannot be reached', !walkFrom(level, { floor: 0, x: 4, y: 12 }, 'all-open')(0, 10, 4)],
      ['the exit is behind the red door', cellAt(level.floors[0], 10, 4)?.door?.key === 'red' && !exitReached(level, 'locked-shut')],
    ],
  },

  {
    id: 'door-locked-behind-by-event',
    title: 'Entering a side room shuts its switch-only door behind the player',
    expect: 'stuck',
    why: 'Softlock: room S is opened at the start by an event; walking into S runs another event that shuts its switch-only door, and no switch opens it again. The exit is in room B.',
    build: () => {
      let level = onFloor(twoRooms({ sealed: true }), 0, (f) => {
        f = hall(f, [3, 7], [3, 9], { bend: 'vertical-first' });
        f = door(f, 3, 8, null, true);
        f = put(f, 'pickup_medkit', 3, 12, 'medkit');
        return put(f, 'exit', 18, 5, 'exit');
      });
      const fid = level.floors[0].id;
      level = {
        ...level,
        story: {
          ...level.story,
          events: [
            event('Open S', 'start', {}, [{ do: 'door', floor: fid, x: 3, y: 8, open: true }]),
            event('Shut S', 'enter', { area: { floor: fid, x: 1, y: 11, w: 6, h: 4 } }, [{ do: 'door', floor: fid, x: 3, y: 8, open: false }]),
          ],
        },
      };
      return { level };
    },
    claims: ({ level }) => [
      ['the side door is switch-only', !!cellAt(level.floors[0], 3, 8)?.door?.remote],
      ['no switch or button is linked to it', !level.floors[0].things.some((t) => (t.links ?? []).length)],
      [
        'an event shuts it when the player is inside',
        level.story.events.some((e) => e.trigger.kind === 'enter' && e.actions.some((a) => a.do === 'door' && !a.open)),
      ],
      ['with it shut, the start cannot be reached from inside', !walkFrom(level, { floor: 0, x: 3, y: 12 })(0, 2, 2)],
    ],
  },
  {
    id: 'exit-after-flag-never-set',
    title: 'Exit appears when a flag turns on, and nothing ever turns it on',
    expect: 'stuck',
    why: 'The exit is hidden until the flag "escape" is turned on; no event and no dialogue sets that flag.',
    build: () => {
      const level = onFloor(twoRooms(), 0, (f) => put(f, 'exit', 18, 5, 'exit', { hidden: true }));
      level.story.events = [event('Escape', 'flag', { flag: 'escape' }, [{ do: 'show', thing: 'exit' }])];
      return { level, story: emptyStory() };
    },
    claims: (b) => [
      ['the exit is hidden', thingOf(b.level, 'exit')?.t.props.hidden === true],
      ['nothing sets the flag', !giveActions(b).some((a) => a.do === 'flag')],
    ],
  },
  {
    id: 'twenty-levers-trap-last',
    title: '20 levers; the last one placed is behind the door it opens',
    expect: 'stuck',
    why: 'Room A has 19 levers, each opening its own switch-only door into a side hall; the 20th lever, placed last, hangs in room B behind the switch-only door it opens, the only way to the exit.',
    build: () => {
      let l = createLevel('ADV', 56, 14);
      l = onFloor(l, 0, (f) => {
        f = room(f, 0, 0, 42, 8); // A: inside x 1..40, y 1..6
        f = room(f, 0, 7, 42, 6); // side hall: inside y 8..11
        for (let i = 0; i < 19; i++) {
          const x = 2 + 2 * i;
          f = door(f, x, 7, null, true);
          f = link(put(f, 'switch', x, 1, `lever${i + 1}`), `lever${i + 1}`, x, 7);
        }
        f = room(f, 45, 0, 8, 8); // B: inside x 46..51
        f = hall(f, [41, 4], [45, 4]);
        f = door(f, 43, 4, null, true);
        f = link(put(f, 'switch', 51, 1, 'trap'), 'trap', 43, 4);
        return put(f, 'exit', 50, 5, 'exit');
      });
      return { level: startAt(l, 3, 4) };
    },
    claims: ({ level }) => {
      const levers = level.floors[0].things.filter((t) => t.type === 'switch');
      return [
        ['20 levers, each linked to a door', levers.length === 20 && levers.every((t) => (t.links ?? []).length === 1)],
        ['the trap lever is the last one placed', levers[levers.length - 1].id === 'trap'],
        ['the trap lever cannot be reached with switch-only doors shut', !reachesThing(level, 'trap')],
        ['the 19 others can be reached', levers.slice(0, 19).every((t) => reachesThing(level, t.id))],
      ];
    },
  },

  // ======================================================== must be FINISHABLE (false-positive traps)
  {
    id: 'optional-dead-end-room',
    title: 'An optional dead-end room with a reward',
    expect: 'finishable',
    why: 'Room S below A is a dead end with a medkit, through an ordinary door; the exit is in room B.',
    build: () => ({
      level: onFloor(twoRooms({ sealed: true }), 0, (f) => {
        f = hall(f, [3, 7], [3, 9], { bend: 'vertical-first' });
        f = door(f, 3, 8);
        f = put(f, 'pickup_medkit', 3, 12, 'medkit');
        f = door(f, 10, 4);
        return put(f, 'exit', 18, 5, 'exit');
      }),
    }),
    claims: ({ level }) => [
      ['the reward can be reached', reachesThing(level, 'medkit', 'all-open')],
      ['the start can be reached back from the reward room', walkFrom(level, { floor: 0, x: 3, y: 12 }, 'all-open')(0, 2, 2)],
    ],
  },
  {
    id: 'secret-room-with-way-back',
    title: 'A secret room with the way back through its secret door',
    expect: 'finishable',
    why: 'Room S is a secret area behind a secret door; it opens from both sides. The exit is in room B.',
    build: () => {
      let level = onFloor(twoRooms({ sealed: true }), 0, (f) => {
        f = hall(f, [3, 7], [3, 9], { bend: 'vertical-first' });
        f = door(f, 3, 8);
        const secret: [number, number][] = [[3, 8]];
        for (let y = 10; y <= 14; y++) for (let x = 1; x <= 6; x++) secret.push([x, y]);
        f = setCells(f, secret, { secret: true });
        f = put(f, 'pickup_armor', 3, 12, 'armor');
        return put(f, 'exit', 18, 5, 'exit');
      });
      return { level };
    },
    claims: ({ level }) => [
      ['the door is a secret', !!cellAt(level.floors[0], 3, 8)?.secret],
      ['the start can be reached back from the secret room', walkFrom(level, { floor: 0, x: 3, y: 12 }, 'all-open')(0, 2, 2)],
    ],
  },
  {
    id: 'drop-with-stairs-back',
    title: 'A one-way drop into a pit room with stairs back up',
    expect: 'finishable',
    why: 'From room A (height 4) a corridor drops into room S (height 0); stairs of 2 lead back up. The exit is in room B.',
    build: () => {
      const high = { floorHeight: 4, ceilingHeight: 12 };
      let l = createLevel('ADV', 40, 16);
      l = onFloor(l, 0, (f) => {
        f = room(f, 0, 0, 8, 8, high);
        f = room(f, 13, 0, 8, 8, high);
        f = hall(f, [7, 4], [13, 4], high);
        f = room(f, 0, 9, 8, 7, { floorHeight: 0, ceilingHeight: 12 });
        f = hall(f, [2, 7], [2, 9], { ...high, bend: 'vertical-first' });
        f = hall(f, [5, 7], [5, 9], { ...high, bend: 'vertical-first' });
        f = setCells(f, [[5, 9]], { floorHeight: 2 });
        f = put(f, 'pickup_health', 4, 12, 'health');
        return put(f, 'exit', 18, 5, 'exit');
      });
      return { level: startAt(l, 2, 2) };
    },
    claims: ({ level }) => [
      [
        `the drop (4) is higher than the step-up limit (${MAX_STEP_UP})`,
        cellAt(level.floors[0], 2, 9)!.floorHeight - cellAt(level.floors[0], 2, 10)!.floorHeight > MAX_STEP_UP,
      ],
      ['the stairs back rise 2 at a time', cellAt(level.floors[0], 5, 9)!.floorHeight === 2 && cellAt(level.floors[0], 5, 8)!.floorHeight === 4],
      ['from the pit the start can be reached again', walkFrom(level, { floor: 0, x: 3, y: 12 })(0, 2, 2)],
    ],
  },
  {
    id: 'key-in-side-room',
    title: 'The red key in a side room before its door',
    expect: 'finishable',
    why: 'Room S (through an ordinary door below room A) holds the red key; the red door leads to the exit in room B.',
    build: () => ({
      level: onFloor(twoRooms({ sealed: true }), 0, (f) => {
        f = hall(f, [3, 7], [3, 9], { bend: 'vertical-first' });
        f = door(f, 3, 8);
        f = put(f, 'key_red', 3, 12, 'key');
        f = door(f, 10, 4, 'red');
        return put(f, 'exit', 18, 5, 'exit');
      }),
    }),
    claims: ({ level }) => [
      ['the key can be reached with the locked doors shut', reachesThing(level, 'key')],
      ['the exit is behind the red door', !exitReached(level, 'locked-shut') && exitReached(level, 'all-open')],
    ],
  },
  {
    id: 'multi-floor-stairs-key-upstairs',
    title: 'Two floors joined by stairs; the red key upstairs, its door downstairs',
    expect: 'finishable',
    why: 'Stairs (2 per step) climb from the ground room to Floor 2, where the red key is; the red door downstairs leads to the exit.',
    build: () => {
      let l = addFloor(createLevel('ADV', 30, 12), 'top').level;
      l = onFloor(l, 0, (f) => {
        f = room(f, 0, 0, 14, 10);
        f = room(f, 19, 0, 8, 10);
        f = hall(f, [13, 4], [19, 4]);
        f = door(f, 16, 4, 'red');
        f = createStairs(f, { x: 2, y: 8 }, { x: 3, y: 8 }, { width: 1, stepHeight: 2, direction: 'up', ...LOOK, step: 'wall_concrete', targetHeight: 10 });
        return put(f, 'exit', 23, 5, 'exit');
      });
      l = onFloor(l, 1, (f) => put(room(f, 0, 0, 14, 10), 'key_red', 10, 3, 'key'));
      return { level: startAt(l, 3, 3) };
    },
    claims: ({ level }) => [
      ['the key is on Floor 2', thingOf(level, 'key')?.floor === 1],
      ['the key can be reached by the stairs', reachesThing(level, 'key')],
      [
        'every stair rises at most 2',
        [2, 3, 4, 5, 6].every((x, i) => cellAt(level.floors[0], x, 8)!.floorHeight - (i ? cellAt(level.floors[0], x - 1, 8)!.floorHeight : 0) <= MAX_STEP_UP),
      ],
    ],
  },
  {
    id: 'lever-opens-exit-door',
    title: 'A lever in room A opens the switch-only door to the exit',
    expect: 'finishable',
    why: 'A lever in room A is linked to the switch-only door in the corridor; the exit is in room B.',
    build: () => ({
      level: onFloor(twoRooms(), 0, (f) => put(link(put(door(f, 10, 4, null, true), 'switch', 6, 1, 'lever'), 'lever', 10, 4), 'exit', 18, 5, 'exit')),
    }),
    claims: ({ level }) => [
      ['the lever can be reached', reachesThing(level, 'lever')],
      ['the lever is linked to the door', !!thingOf(level, 'lever')?.t.links?.some((p) => p.x === 10 && p.y === 4)],
    ],
  },
  {
    id: 'person-gives-key',
    title: 'A person in room A gives the red key when talked to',
    expect: 'finishable',
    why: 'No red key is placed: a person in room A hands it over in their first line; the red door leads to the exit.',
    build: () => {
      const talk = newDialogue('Guard', { lines: [newLine({ text: 'Take my key.', actions: [giveRed] })] });
      const story = { ...emptyStory(), dialogues: [talk] };
      const level = onFloor(twoRooms(), 0, (f) =>
        put(put(door(f, 10, 4, 'red'), 'npc', 4, 4, 'guard', { dialogue: talk.id, name: 'Guard' }), 'exit', 18, 5, 'exit'),
      );
      return { level, story };
    },
    claims: (b) => [
      ['no red key placed', !typesOn(b.level).includes('key_red')],
      ['the person can be reached', reachesThing(b.level, 'guard')],
      ['their dialogue gives the red key', giveActions(b).some((a) => a.do === 'give' && a.item === 'key_red')],
    ],
  },
  {
    id: 'guard-behind-his-own-door',
    title: 'STY-57: the guard who gives the red key stands behind the red door',
    expect: 'stuck',
    why: 'No red key is placed; the only person who gives it stands in room B, behind the red door it opens: never reached.',
    build: () => {
      const talk = newDialogue('Guard', { lines: [newLine({ text: 'Take my key.', actions: [giveRed] })] });
      const story = { ...emptyStory(), dialogues: [talk] };
      const level = onFloor(twoRooms(), 0, (f) =>
        put(put(door(f, 10, 4, 'red'), 'npc', 14, 4, 'guard', { dialogue: talk.id, name: 'Guard' }), 'exit', 18, 5, 'exit'),
      );
      return { level, story };
    },
    claims: (b) => [
      ['no red key placed', !typesOn(b.level).includes('key_red')],
      ['the guard cannot be reached without the red key', !reachesThing(b.level, 'guard')],
      ['their dialogue gives the red key', giveActions(b).some((a) => a.do === 'give' && a.item === 'key_red')],
    ],
  },
  {
    id: 'lift-up-to-exit',
    title: 'A lift up to a high ledge with the exit',
    expect: 'finishable',
    why: 'The exit is on a ledge 8 steps up; a lift beside it (started by stepping on it) goes up to the ledge.',
    build: () => {
      let l = createLevel('ADV', 16, 10);
      l = onFloor(l, 0, (f) => {
        f = room(f, 0, 0, 10, 8, { ceilingHeight: 20 });
        const ledge: [number, number][] = [];
        for (let y = 1; y <= 6; y++) ledge.push([7, y], [8, y]);
        f = setCells(f, ledge, { floorHeight: 8 });
        f = setCells(f, [[6, 3]], { lift: { to: 8, wait: 3, speed: 16, touch: true } });
        return put(f, 'exit', 8, 3, 'exit');
      });
      return { level: startAt(l, 2, 2) };
    },
    claims: ({ level }) => [
      [`the ledge (8) is higher than the step-up limit`, cellAt(level.floors[0], 7, 3)!.floorHeight > MAX_STEP_UP],
      ['the lift goes up to the ledge', cellAt(level.floors[0], 6, 3)?.lift?.to === 8],
    ],
  },
  {
    id: 'teleport-there-and-back',
    title: 'Rooms joined only by teleporters both ways',
    expect: 'finishable',
    why: 'Rooms A and B are not joined on foot; a teleporter in each sends the player to the other. The exit is in B.',
    build: () => ({
      level: onFloor(twoRooms({ corridor: false }), 0, (f) => {
        f = put(f, 'teleporter', 3, 3, 'padA', { to: 'destB' });
        f = put(f, 'teleport_dest', 16, 3, 'destB');
        f = put(f, 'teleporter', 18, 2, 'padB', { to: 'destA' });
        f = put(f, 'teleport_dest', 5, 5, 'destA');
        return put(f, 'exit', 18, 5, 'exit');
      }),
    }),
    claims: ({ level }) => [
      ['the exit can be reached', exitReached(level, 'locked-shut')],
      ['room A can be reached back from room B', walkFrom(level, { floor: 0, x: 16, y: 3 })(0, 2, 2)],
    ],
  },
  {
    id: 'button-beside-its-door',
    title: 'A button right beside the switch-only door it opens',
    expect: 'finishable',
    why: 'A button on the corridor wall, one cell before the switch-only door, opens it; the exit is in room B.',
    build: () => ({
      level: onFloor(twoRooms(), 0, (f) => put(link(put(door(f, 10, 4, null, true), 'button', 9, 4, 'button'), 'button', 10, 4), 'exit', 18, 5, 'exit')),
    }),
    claims: ({ level }) => [
      ['the button can be reached', reachesThing(level, 'button')],
      ['the button is linked to the door', !!thingOf(level, 'button')?.t.links?.some((p) => p.x === 10 && p.y === 4)],
    ],
  },
  {
    id: 'secret-door-only-route',
    title: 'A secret door is the only way to the exit',
    expect: 'finishable',
    why: 'The corridor door is marked secret: hard to find, but it opens by hand like any door. A check may advise, not say stuck.',
    build: () => ({ level: onFloor(twoRooms(), 0, (f) => put(setCells(door(f, 10, 4), [[10, 4]], { secret: true }), 'exit', 18, 5, 'exit')) }),
    claims: ({ level }) => [
      ['the door is secret', !!cellAt(level.floors[0], 10, 4)?.secret],
      ['it needs no key and no switch', !cellAt(level.floors[0], 10, 4)?.door?.key && !cellAt(level.floors[0], 10, 4)?.door?.remote],
    ],
  },
  {
    id: 'wide-hall-with-prop',
    title: 'A solid boulder in the middle of a corridor three cells wide',
    expect: 'finishable',
    why: 'The boulder fills the middle lane only; the player walks round it on either side.',
    build: () => ({
      level: onFloor(twoRooms({ corridor: false }), 0, (f) =>
        put(put(hall(f, [7, 4], [13, 4], { width: 3 }), 'decoration', 10, 4, 'rock', { art: 'deco_rock', solid: true }), 'exit', 18, 5, 'exit'),
      ),
    }),
    claims: ({ level }) => [
      ['the lanes beside the boulder are open floor', cellAt(level.floors[0], 10, 3)?.kind === 'floor' && cellAt(level.floors[0], 10, 5)?.kind === 'floor'],
    ],
  },
  {
    id: 'event-opens-remote-door',
    title: 'A switch-only door opened by an event when the player enters room A',
    expect: 'finishable',
    why: 'No switch is linked: entering room A runs an event that opens the door; the exit is in room B.',
    build: () => {
      let level = onFloor(twoRooms(), 0, (f) => put(door(f, 10, 4, null, true), 'exit', 18, 5, 'exit'));
      const fid = level.floors[0].id;
      level = {
        ...level,
        story: {
          ...level.story,
          events: [event('Open', 'enter', { area: { floor: fid, x: 1, y: 1, w: 6, h: 6 } }, [{ do: 'door', floor: fid, x: 10, y: 4, open: true }])],
        },
      };
      return { level };
    },
    claims: ({ level }) => [
      ['the event opens the door at (10, 4)', level.story.events[0].actions.some((a) => a.do === 'door' && a.x === 10 && a.y === 4 && a.open)],
    ],
  },
  {
    id: 'two-step-stairs',
    title: 'Stairs rising exactly 2 per step',
    expect: 'finishable',
    why: 'Room B is 6 steps up; the stairs rise 2 at a time, exactly what the player can climb.',
    build: () => {
      let l = createLevel('ADV', 40, 16);
      l = onFloor(l, 0, (f) => {
        f = room(f, 0, 0, 8, 8, { ceilingHeight: 14 });
        f = room(f, 13, 0, 8, 8, { floorHeight: 6, ceilingHeight: 14 });
        f = hall(f, [7, 4], [13, 4], { floorHeight: 0, ceilingHeight: 14 });
        f = setCells(f, [[8, 4]], { floorHeight: 2 });
        f = setCells(f, [[9, 4]], { floorHeight: 4 });
        f = setCells(
          f,
          [
            [10, 4],
            [11, 4],
            [12, 4],
            [13, 4],
          ],
          { floorHeight: 6 },
        );
        return put(f, 'exit', 18, 5, 'exit');
      });
      return { level: startAt(l, 2, 2) };
    },
    claims: ({ level }) => {
      const hs = [7, 8, 9, 10].map((x) => cellAt(level.floors[0], x, 4)!.floorHeight);
      return [['the steepest step is exactly the limit', Math.max(...hs.slice(1).map((h, i) => h - hs[i])) === MAX_STEP_UP]];
    },
  },
  {
    id: 'exit-after-kill-all-reachable',
    title: 'Exit appears when every enemy is dead; the only enemy is in room A',
    expect: 'finishable',
    why: 'The exit is hidden until every enemy is defeated; the one zombie is in reach in room A.',
    build: () => {
      const level = onFloor(twoRooms(), 0, (f) => put(put(f, 'exit', 18, 5, 'exit', { hidden: true }), 'enemy_zombie', 5, 5, 'zombie'));
      level.story.events = [event('All dead', 'all_killed', {}, [{ do: 'show', thing: 'exit' }])];
      return { level };
    },
    claims: ({ level }) => [['the zombie can be reached', reachesThing(level, 'zombie')]],
  },
  {
    id: 'key-beside-solid-prop',
    title: 'The red key right beside (not inside) a solid tank',
    expect: 'finishable',
    why: 'The key is one cell east of a solid tank in an open room: the player picks it up from the east side.',
    build: () => ({
      level: onFloor(twoRooms(), 0, (f) => {
        f = door(f, 10, 4, 'red');
        f = put(f, 'decoration', 3, 4, 'tank', { art: 'deco_specimen_tank', solid: true, size: 2 });
        f = put(f, 'key_red', 4, 4, 'key');
        return put(f, 'exit', 18, 5, 'exit');
      }),
    }),
    claims: ({ level }) => {
      const tank = thingOf(level, 'tank')!.t;
      const key = thingOf(level, 'key')!.t;
      // The player can stand east of the key (x + 0.5) and still be clear of the tank.
      return [['a spot within pickup reach of the key is clear of the tank', Math.hypot(key.x + 0.3 - tank.x, key.y - tank.y) >= solidRadius(tank) + PLAYER_R]];
    },
  },
  {
    id: 'sealed-empty-room',
    title: 'A sealed, empty room nobody needs (scenery)',
    expect: 'finishable',
    why: 'Room S below A is closed on every side and holds nothing; the exit in room B is reached through an ordinary door.',
    build: () => ({ level: onFloor(twoRooms({ sealed: true }), 0, (f) => put(door(f, 10, 4), 'exit', 18, 5, 'exit')) }),
    claims: ({ level }) => [
      ['the sealed room cannot be reached', !fromStart(level, 'all-open')(0, 3, 12)],
      ['nothing stands in it', !level.floors[0].things.some((t) => t.y >= 9)],
      ['the exit can be reached', exitReached(level, 'all-open')],
    ],
  },
  {
    id: 'jump-needed-ledge',
    title: 'Room B is 3 steps up with no stairs: only a jump gets there',
    expect: 'finishable',
    why: 'Finishable with jumping on (the default for new games): the ledge is 3 steps up, the jump reaches 3.2. Walking alone cannot climb it, so a walking-only check says stuck. Not play-tested.',
    build: () => {
      let l = createLevel('ADV', 40, 16);
      l = onFloor(l, 0, (f) => {
        f = room(f, 0, 0, 8, 8, { ceilingHeight: 12 });
        f = room(f, 13, 0, 8, 8, { floorHeight: 3, ceilingHeight: 12 });
        f = hall(f, [7, 4], [13, 4], { floorHeight: 3, ceilingHeight: 12 });
        f = setCells(f, [[7, 4]], { floorHeight: 0 });
        return put(f, 'exit', 18, 5, 'exit');
      });
      return { level: startAt(l, 2, 2) };
    },
    claims: ({ level }) => [
      [
        `the ledge (3) is above the step-up limit (${MAX_STEP_UP}) and below the jump height (${JUMP_HEIGHT})`,
        cellAt(level.floors[0], 8, 4)!.floorHeight > MAX_STEP_UP && cellAt(level.floors[0], 8, 4)!.floorHeight < JUMP_HEIGHT,
      ],
      ['jumping is on for new games', defaultSettings('t', level.id).allowJump === true],
    ],
  },
];
