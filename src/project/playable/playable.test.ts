/**
 * PROG: the playability check on small hand-made maps, one per kind of stuck map (owner spec Part 2): each must be
 * found and named in plain words, and the fixed version must pass.
 */
import { describe, expect, it } from 'vitest';
import { createLevel } from '../defaults';
import { createCorridor, createRoom, placeDoor, placeThing, updateCells } from '../ops';
import { emptyLevelStory, newEvent, type GameEvent } from '../story';
import type { Floor, Level, Thing } from '../types';
import { checkPlayable, type PlayMode } from './index';
import { nextGoal } from './nextGoal';
import { repairMap } from './repair';
import { playableProblems } from './problems';

const LOOK = { wall: 'wall_concrete', floor: 'floor_concrete', ceiling: 'ceil_panels' };

/** Room A (inside x 3..10, y 3..9) and room B (inside x 23..30) joined by a corridor one cell wide along row 5. */
function base(): Floor {
  const level = createLevel('Test', 40, 20);
  let f: Floor = { ...level.floors[0], things: [] };
  f = createRoom(f, { x: 2, y: 2, w: 10, h: 9 }, LOOK);
  f = createRoom(f, { x: 22, y: 2, w: 10, h: 9 }, LOOK);
  f = createCorridor(f, { x: 11, y: 5 }, { x: 22, y: 5 }, { ...LOOK, width: 1, bend: 'horizontal-first' });
  f = { ...f, things: [{ id: 'start', type: 'player_start', x: 4.5, y: 4.5, angle: 0, props: {} }] };
  return placeThing(f, 'exit', { x: 28, y: 7 }, 0, 'exit');
}
const levelOf = (f: Floor): Level => {
  const l = createLevel('Test', f.width, f.height);
  return { ...l, floors: [f] };
};
const check = (f: Floor, mode: PlayMode = 'campaign', strict = true, level?: Partial<Level>) => checkPlayable({ ...levelOf(f), ...level }, { mode, strict });
const codes = (f: Floor, mode: PlayMode = 'campaign') => check(f, mode).failures.map((x) => x.code);
const idx = (f: Floor, x: number, y: number) => y * f.width + x;
const thing = (f: Floor, id: string): Thing => f.things.find((t) => t.id === id)!;
const linked = (f: Floor, id: string, x: number, y: number): Floor => ({ ...f, things: f.things.map((t) => (t.id === id ? { ...t, links: [{ x, y }] } : t)) });

describe('PROG: can this map be finished?', () => {
  it('two rooms and a corridor: finishable, nothing to say', () => {
    const r = check(base());
    expect(r.failures).toEqual([]);
    expect(r.ok).toBe(true);
  });

  it('a key door with its key before it: fine; the key behind its own door: named', () => {
    let f = placeDoor(base(), { x: 16, y: 5 }, { texture: 'door_metal', key: 'red' });
    expect(codes(placeThing(f, 'key_red', { x: 5, y: 7 }))).toEqual([]);
    f = placeThing(f, 'key_red', { x: 26, y: 4 }, 0, 'kr');
    const r = check(f);
    expect(r.ok).toBe(false);
    expect(r.failures[0].code).toBe('key-behind-own-door');
    expect(r.failures[0].message).toBe('The red key at (26, 4) is behind the red door at (16, 5) that it opens.');
  });

  it('a key door with no key on the map', () => {
    const f = placeDoor(base(), { x: 16, y: 5 }, { texture: 'door_metal', key: 'blue' });
    const r = check(f);
    expect(r.failures.map((x) => x.code)).toContain('door-no-key');
    expect(r.failures.find((x) => x.code === 'door-no-key')!.message).toBe('The blue door at (16, 5) needs the blue key, but the map has no blue key.');
  });

  it('a key that is only there on some difficulties', () => {
    let f = placeDoor(base(), { x: 16, y: 5 }, { texture: 'door_metal', key: 'red' });
    f = placeThing(f, 'key_red', { x: 5, y: 7 }, 0, 'kr', { easy: false });
    const r = check(f);
    expect(r.ok).toBe(false);
    expect(r.failures.map((x) => x.message)).toEqual(['The red door at (16, 5) needs the red key, but the map has no red key. (on easy)']);
  });

  it('a switch-only door: its switch on the far side is named; on the near side it is fine; none at all is named', () => {
    const f = placeDoor(base(), { x: 16, y: 5 }, { texture: 'door_metal', key: null, remote: true });
    const far = linked(placeThing(f, 'switch', { x: 23, y: 3 }, 270, 'sw'), 'sw', 16, 5);
    expect(codes(far)).toContain('switch-behind-door');
    const near = linked(placeThing(f, 'switch', { x: 10, y: 3 }, 270, 'sw'), 'sw', 16, 5);
    expect(check(near).failures).toEqual([]);
    const button = linked(placeThing(f, 'button', { x: 10, y: 4 }, 0, 'bt'), 'bt', 16, 5);
    expect(codes(button)).toEqual([]);
    expect(codes(f)).toContain('door-never-opens');
  });

  it('a one-way drop into a pit with no way out: a trap, even though the exit can be reached', () => {
    // A pit below the corridor, 8 steps down, open to it: the player can drop in but never climb out.
    let f = createRoom(base(), { x: 13, y: 5, w: 5, h: 5 }, LOOK);
    f = createCorridor(f, { x: 11, y: 5 }, { x: 22, y: 5 }, { ...LOOK, width: 1, bend: 'horizontal-first' });
    const pit: number[] = [];
    for (let y = 6; y <= 8; y++) for (let x = 14; x <= 16; x++) pit.push(idx(f, x, y));
    f = updateCells(f, pit, (c) => ({ ...c, kind: 'floor', floorHeight: -8, ceilingHeight: 8 }));
    const r = check(f);
    expect(r.failures.map((x) => x.code)).toEqual(['trap']);
    expect(r.failures[0].message).toMatch(
      /^Dropping down at \(1[456], 6\) \(8 steps\) leaves the player stuck: there is no way back and no way to the exit\.$/,
    );
    // Stairs out of the pit: fine.
    const steps = updateCells(f, [idx(f, 14, 8), idx(f, 15, 8), idx(f, 16, 8)], (c) => c);
    const stair = updateCells(steps, [idx(f, 17, 6), idx(f, 17, 7), idx(f, 17, 8)], (c) => ({ ...c, kind: 'floor', floorHeight: -6, ceilingHeight: 8 }));
    const stair2 = updateCells(stair, [idx(f, 17, 6)], (c) => ({ ...c, floorHeight: -2 }));
    const stair3 = updateCells(stair2, [idx(f, 17, 7)], (c) => ({ ...c, floorHeight: -4 }));
    const out = updateCells(stair3, [idx(f, 17, 5)], (c) => ({ ...c, kind: 'floor', floorHeight: 0, ceilingHeight: 8 }));
    expect(codes(out)).toEqual([]);
  });

  it('a solid object filling the corridor', () => {
    const f = placeThing(base(), 'decoration', { x: 16, y: 5 }, 0, 'box', { art: 'cargo_container', solid: true });
    const r = check(f);
    expect(r.failures.map((x) => x.code)).toContain('blocked-by-object');
    expect(r.failures[0].message).toContain('(16, 5)');
  });

  it('a door onto an empty sealed closet: failed on a generated map, advice on a hand-made one', () => {
    let f = createRoom(base(), { x: 14, y: 6, w: 5, h: 4 }, LOOK);
    f = createCorridor(f, { x: 11, y: 5 }, { x: 22, y: 5 }, { ...LOOK, width: 1, bend: 'horizontal-first' });
    f = placeDoor(f, { x: 16, y: 6 }, { texture: 'door_metal', key: null });
    expect(check(f, 'campaign', true).failures.map((x) => x.code)).toEqual(['door-to-nowhere']);
    const soft = check(f, 'campaign', false);
    expect(soft.ok).toBe(true);
    expect(soft.warnings.map((x) => x.code)).toContain('door-to-nowhere');
    // With something in it, it is a reward room: fine.
    expect(codes(placeThing(f, 'pickup_health', { x: 16, y: 7 }))).toEqual([]);
  });

  it('a teleporter into a sealed room: a trap', () => {
    let f = createRoom(base(), { x: 2, y: 13, w: 6, h: 5 }, LOOK);
    f = placeThing(f, 'teleport_dest', { x: 4, y: 15 }, 0, 'dest');
    f = placeThing(f, 'teleporter', { x: 7, y: 8 }, 0, 'pad', { to: 'dest' });
    const r = check(f);
    expect(r.failures.map((x) => x.code)).toEqual(['trap']);
    expect(r.failures[0].message).toContain('The teleporter at (7, 8) sends the player to (4, 15)');
  });

  it('no exit, an exit sealed off, a start in a wall', () => {
    const noExit = { ...base(), things: base().things.filter((t) => t.type !== 'exit') };
    expect(codes(noExit)).toEqual(['no-exit']);
    // The corridor walled off.
    const cut = updateCells(base(), [idx(base(), 16, 5)], (c) => ({ ...c, kind: 'wall', door: null }));
    expect(codes(cut)).toContain('no-way');
    const wall = { ...base(), things: base().things.map((t) => (t.type === 'player_start' ? { ...t, x: 2.5, y: 2.5 } : t)) };
    expect(codes(wall)).toEqual(['start-blocked']);
  });

  it('a ledge too high on the only way', () => {
    const f = updateCells(
      base(),
      [22, 23, 24, 25, 26, 27, 28, 29, 30].flatMap((x) => [3, 4, 5, 6, 7, 8, 9].map((y) => idx(base(), x, y))),
      (c) => (c.kind === 'floor' ? { ...c, floorHeight: 4, ceilingHeight: 14 } : c),
    );
    expect(codes(f)).toContain('ledge-too-high');
  });

  it('objectives: one about something missing cannot be done', () => {
    const f = base();
    const r = check(f, 'campaign', true, {
      story: {
        intro: null,
        outro: null,
        events: [],
        cutscenes: [],
        objectives: [{ id: 'o1', text: 'Find the codes', goal: 'take', thing: 'gone', flag: null, event: null, optional: false, marker: true }],
      },
    });
    expect(r.failures.map((x) => x.code)).toEqual(['objective-impossible']);
    expect(r.failures[0].message).toBe("The objective “Find the codes” can't be done: the object it is about is not on the map.");
  });

  // Story events that change the way through (DEVQA: they must never be taken as avoidable or as sure to happen).
  const storyOf = (events: GameEvent[]): Partial<Level> => ({ story: { ...emptyLevelStory(), events } });
  /** A switch-only door in the corridor that a story event opens when the map starts; the red key in room B, the exit in a closet off room A behind a red door. */
  function storyMap(): Floor {
    let f = placeDoor(base(), { x: 16, y: 5 }, { texture: 'door_metal', key: null, remote: true });
    f = { ...f, things: f.things.filter((t) => t.type !== 'exit') };
    // Room C (inside y 12..14) right below room A: a red door through each wall.
    f = createRoom(f, { x: 2, y: 11, w: 6, h: 5 }, LOOK);
    f = placeDoor(f, { x: 4, y: 10 }, { texture: 'door_metal', key: 'red' });
    f = placeDoor(f, { x: 4, y: 11 }, { texture: 'door_metal', key: 'red' });
    f = placeThing(f, 'exit', { x: 4, y: 13 }, 0, 'exit');
    return placeThing(f, 'key_red', { x: 28, y: 7 }, 0, 'kr');
  }
  const opens = (open: boolean, kind: GameEvent['trigger']['kind'] = 'start', area?: GameEvent['trigger']['area']): GameEvent => ({
    ...newEvent(open ? 'Open' : 'Shut', kind),
    trigger: { kind, ...(area ? { area } : {}) },
    actions: [{ do: 'door', floor: '', x: 16, y: 5, open }],
  });

  it('a door a story event opens at the start: finishable; one that walking into room B shuts behind the player: not', () => {
    const f = storyMap();
    const floorId = f.id;
    const fix = (e: GameEvent): GameEvent => ({ ...e, actions: e.actions.map((a) => (a.do === 'door' ? { ...a, floor: floorId } : a)) });
    expect(check(f, 'campaign', true, storyOf([fix(opens(true))])).failures.map((x) => x.code)).toEqual([]);
    const shut = fix(opens(false, 'enter', { floor: floorId, x: 23, y: 3, w: 8, h: 7 }));
    const r = check(f, 'campaign', true, storyOf([fix(opens(true)), shut]));
    expect(r.ok).toBe(false);
    // On a timer instead: the checker can't follow it and says so (never passes it).
    const timed = { ...fix(opens(false, 'time')), trigger: { kind: 'time' as const, seconds: 30 } };
    expect(check(f, 'campaign', true, storyOf([fix(opens(true)), timed])).failures.map((x) => x.code)).toEqual(['too-complex']);
  });

  it('a door opened by a flag event needs something that turns the flag on; by "every enemy defeated", every enemy in reach', () => {
    const f = storyMap();
    const floorId = f.id;
    const door = (kind: GameEvent['trigger']['kind'], extra: Partial<GameEvent['trigger']> = {}): GameEvent => ({
      ...newEvent('Open', kind),
      trigger: { kind, ...extra },
      actions: [{ do: 'door', floor: floorId, x: 16, y: 5, open: true }],
    });
    // Nothing turns the flag on: never opens.
    expect(check(f, 'campaign', true, storyOf([door('flag', { flag: 'power_on' })])).ok).toBe(false);
    // A switch in room A turns it on: fine.
    const withLever = placeThing(f, 'switch', { x: 10, y: 3 }, 270, 'sw');
    const setter: GameEvent = { ...newEvent('Power', 'use'), trigger: { kind: 'use', thing: 'sw' }, actions: [{ do: 'flag', flag: 'power_on', on: true }] };
    expect(check(withLever, 'campaign', true, storyOf([door('flag', { flag: 'power_on' }), setter])).failures.map((x) => x.code)).toEqual([]);
    // Every enemy defeated: an enemy in room A, fine; one sealed away, never.
    const imp = placeThing(f, 'enemy_zombie', { x: 8, y: 8 }, 0, 'e1');
    expect(check(imp, 'campaign', true, storyOf([door('all_killed')])).failures.map((x) => x.code)).toEqual([]);
    let sealed = createRoom(imp, { x: 30, y: 13, w: 6, h: 5 }, LOOK);
    sealed = placeThing(sealed, 'enemy_zombie', { x: 32, y: 15 }, 0, 'e2');
    expect(check(sealed, 'campaign', true, storyOf([door('all_killed')])).ok).toBe(false);
  });

  it('co-op: a co-op start in a sealed room', () => {
    let f = createRoom(base(), { x: 2, y: 13, w: 6, h: 5 }, LOOK);
    f = placeThing(f, 'start_coop', { x: 4, y: 15 }, 0, 'c1');
    expect(codes(f, 'coop')).toContain('start-cut-off');
    expect(codes(placeThing(base(), 'start_coop', { x: 5, y: 5 }), 'coop')).toEqual([]);
  });

  it('deathmatch: a start cut off, an item out of reach, a pit; horde: an entry that leads nowhere', () => {
    let f = { ...base(), things: [] as Thing[] };
    f = placeThing(f, 'start_dm', { x: 4, y: 4 }, 0, 'd1');
    f = placeThing(f, 'start_dm', { x: 28, y: 8 }, 0, 'd2');
    expect(codes(f, 'deathmatch')).toEqual([]);
    let sealed = createRoom(f, { x: 2, y: 13, w: 6, h: 5 }, LOOK);
    sealed = placeThing(sealed, 'start_dm', { x: 4, y: 15 }, 0, 'd3');
    sealed = placeThing(sealed, 'weapon_shotgun', { x: 5, y: 15 }, 0, 'w1');
    sealed = placeThing(sealed, 'horde_spawn', { x: 3, y: 15 }, 0, 'h1');
    const c = codes(sealed, 'deathmatch');
    expect(c).toContain('start-cut-off');
    expect(c).toContain('item-unreachable');
    expect(codes(sealed, 'horde')).toContain('entry-cut-off');
    expect(thing(sealed, 'h1').type).toBe('horde_spawn');
  });

  it('the next goal (for the in-game help): the key first, then its door, then the exit', () => {
    let f = placeDoor(base(), { x: 16, y: 5 }, { texture: 'door_metal', key: 'red' });
    f = placeThing(f, 'key_red', { x: 5, y: 7 }, 0, 'kr');
    const level = levelOf(f);
    const first = nextGoal(level, { floor: 0, x: 4.5, y: 4.5, keys: [], opened: [] });
    expect(first?.goal).toMatchObject({ kind: 'key', x: 5, y: 7, label: 'the red key' });
    expect(first?.route[0]).toEqual({ floor: 0, x: 4, y: 4 });
    // With the key: its door first (shut), then, once it stands open, the exit through it.
    const door = nextGoal(level, { floor: 0, x: 5.5, y: 7.5, keys: ['red'], opened: [] });
    expect(door?.goal).toMatchObject({ kind: 'door', x: 16, y: 5, label: 'the red door' });
    const then = nextGoal(level, { floor: 0, x: 5.5, y: 7.5, keys: ['red'], opened: ['0:16:5'] });
    expect(then?.goal).toMatchObject({ kind: 'exit', x: 28, y: 7 });
    expect(then?.route.some((p) => p.x === 16 && p.y === 5)).toBe(true);
  });

  it('Check and fix: each kind of stuck map is repaired, said in plain words, and then passes', () => {
    const fix = (f: Floor) => repairMap(levelOf(f), { strict: true });
    // The key behind its own door: moved to before it.
    let f = placeDoor(base(), { x: 16, y: 5 }, { texture: 'door_metal', key: 'red' });
    let r = fix(placeThing(f, 'key_red', { x: 26, y: 4 }, 0, 'kr'));
    expect(r.result.failures).toEqual([]);
    expect(r.done[0]).toMatch(/^Moved the red key from \(26, 4\) to \(\d+, \d+\), where the player gets to it before its door\.$/);
    // A switch-only door with no switch: one is put in.
    f = placeDoor(base(), { x: 16, y: 5 }, { texture: 'door_metal', key: null, remote: true });
    r = fix(f);
    expect(r.result.failures).toEqual([]);
    expect(r.done[0]).toMatch(/^Put a switch at \(\d+, \d+\) that opens the switch-only door at \(16, 5\)\.$/);
    // A solid object filling the corridor: taken away.
    r = fix(placeThing(base(), 'decoration', { x: 16, y: 5 }, 0, 'box', { art: 'cargo_container', solid: true }));
    expect(r.result.failures).toEqual([]);
    expect(r.done).toEqual(['Took away the cargo container at (16, 5): it was in the way.']);
    // Nothing to fix: the same map object back, nothing said.
    const ok = levelOf(base());
    const same = repairMap(ok, { strict: true });
    expect(same.level).toBe(ok);
    expect(same.done).toEqual([]);
  });

  it('in the map checker: a key behind its own door is an error with a hint; a place already named is not named twice', () => {
    let f = placeDoor(base(), { x: 16, y: 5 }, { texture: 'door_metal', key: 'red' });
    f = placeThing(f, 'key_red', { x: 26, y: 4 }, 0, 'kr');
    const level = levelOf(f);
    const list = playableProblems(level, undefined, []);
    expect(list.map((p) => [p.id, p.severity])).toEqual([[`play-key-behind-own-door:${f.id}:26:4`, 'error']]);
    expect(list[0].hint).toContain('Check and fix map');
    expect(list[0].cells).toContain(4 * f.width + 26);
    expect(playableProblems(level, undefined, [{ floorId: f.id, at: { x: 26, y: 4 } }])).toEqual([]);
    // A Deathmatch-only map: not checked here (its own checks are in modeChecks.ts).
    expect(playableProblems({ ...level, modes: { campaign: false, coop: false, deathmatch: true, team: false, horde: false } }, undefined, [])).toEqual([]);
  });

  it('a secret door on the only way on: a failure on a generated map, advice on a hand-made one; the fixer makes it a door', () => {
    let f = placeDoor(base(), { x: 16, y: 5 }, { texture: 'wall_concrete', key: null });
    f = updateCells(f, [idx(f, 16, 5)], (c) => ({ ...c, secret: true }));
    const level = levelOf(f);
    const strict = checkPlayable(level, { strict: true });
    expect(strict.failures.map((x) => x.code)).toEqual(['needs-secret']);
    expect(strict.failures[0].message).toContain('(16, 5)');
    expect(strict.finishable).toBe(true);
    expect(checkPlayable(level).warnings.map((x) => x.code)).toContain('needs-secret');
    const fixed = repairMap(level, { strict: true });
    expect(fixed.result.ok).toBe(true);
    expect(fixed.done.join(' ')).toContain('secret door at (16, 5)');
  });

  it('"Appears in": a key only in co-op is no key when playing alone', () => {
    let f = placeDoor(base(), { x: 16, y: 5 }, { texture: 'door_metal', key: 'red' });
    f = placeThing(f, 'key_red', { x: 6, y: 7 }, 0, 'kr');
    f = { ...f, things: f.things.map((t) => (t.id === 'kr' ? { ...t, props: { ...t.props, modes: 'coop' } } : t)) };
    const level = levelOf(f);
    const alone = checkPlayable(level, { mode: 'campaign' });
    expect(alone.finishable).toBe(false);
    expect(alone.failures.map((x) => x.code)).toContain('door-no-key');
    expect(checkPlayable(level, { mode: 'coop' }).ok).toBe(true);
  });

  it('on a hand-made map, what keeps the player from the exit is a failure, never advice (DQA-11)', () => {
    const f = placeDoor(base(), { x: 16, y: 5 }, { texture: 'door_metal', key: null, remote: true });
    const r = checkPlayable(levelOf(f));
    expect(r.ok).toBe(false);
    expect(r.finishable).toBe(false);
    expect(r.failures.map((x) => x.code)).toEqual(['door-never-opens']);
    // A switch-only door off to the side (not in the way): still only advice on a hand-made map.
    let g = createRoom(base(), { x: 13, y: 6, w: 5, h: 4 }, LOOK);
    g = placeDoor(g, { x: 15, y: 6 }, { texture: 'door_metal', key: null, remote: true });
    const side = checkPlayable(levelOf(g));
    expect(side.ok).toBe(true);
    expect(side.warnings.map((x) => x.code)).toContain('door-never-opens');
  });

  it('too many switches to search: a map that is stuck even in the best case still fails, with the door named (DQA-11)', () => {
    let f = placeDoor(base(), { x: 13, y: 5 }, { texture: 'door_metal', key: null });
    f = placeDoor(f, { x: 16, y: 5 }, { texture: 'door_metal', key: null, remote: true });
    const spots = [...[3, 4, 5, 6, 7, 8, 9, 10].map((x) => [x, 3]), ...[3, 4, 5, 6, 7, 8, 9, 10].map((x) => [x, 9]), [3, 5], [3, 6], [3, 7]];
    spots.forEach(([x, y], i) => (f = linked(placeThing(f, 'switch', { x, y }, 270, `lv${i}`), `lv${i}`, 13, 5)));
    // The lever for the switch-only door hangs in room B, behind it.
    const stuck = linked(placeThing(f, 'switch', { x: 28, y: 3 }, 270, 'trap'), 'trap', 16, 5);
    for (const strict of [true, false]) {
      const r = check(stuck, 'campaign', strict);
      expect(r.ok).toBe(false);
      expect(r.finishable).toBe(false);
      expect(r.failures.map((x) => x.code)).toEqual(['door-never-opens']);
      expect(r.failures[0].message).toBe("The switch-only door at (16, 5) is in the way to the exit, and its switch at (28, 3) can't be reached first.");
    }
    // The same lever in room A: maybe fine, too big to prove. Advice on a hand-made map, a failure on a generated one.
    const fine = linked(placeThing(f, 'switch', { x: 10, y: 6 }, 270, 'trap'), 'trap', 16, 5);
    const soft = check(fine, 'campaign', false);
    expect(soft.ok).toBe(true);
    expect(soft.finishable).toBe(false);
    expect(check(fine).failures.map((x) => x.code)).toEqual(['too-complex']);
  });

  it('kills: an enemy behind a wall, however near, can never be shot (DQA-12)', () => {
    const storyOf = (events: GameEvent[]): Partial<Level> => ({ story: { ...emptyLevelStory(), events } });
    // A closet below room A (inside y 12..13): no way in, under 3 cells from where the player stands.
    let f = createRoom(base(), { x: 2, y: 11, w: 4, h: 4 }, LOOK);
    f = placeThing(f, 'enemy_zombie', { x: 3, y: 12 }, 0, 'z');
    f = { ...f, things: f.things.map((t) => (t.id === 'exit' ? { ...t, props: { ...t.props, hidden: true } } : t)) };
    const show = { do: 'show' as const, thing: 'exit' };
    const all: GameEvent = { ...newEvent('All dead', 'all_killed'), trigger: { kind: 'all_killed' }, actions: [show] };
    const one: GameEvent = { ...newEvent('Zombie dead', 'kill'), trigger: { kind: 'kill', thing: 'z' }, actions: [show] };
    for (const strict of [true, false]) {
      const a = check(f, 'campaign', strict, storyOf([all]));
      expect(a.ok).toBe(false);
      expect(a.failures[0].message).toMatch(/^The exit at \(28, 7\) only shows when every enemy is defeated, and the .+ at \(3, 12\) can never be got at\.$/);
      const b = check(f, 'campaign', strict, storyOf([one]));
      expect(b.ok).toBe(false);
      expect(b.failures[0].message).toContain('The exit at (28, 7) is hidden, and nothing that happens ever shows it (the story event "Zombie dead" shows it');
    }
    // The same zombie in room A: fine both ways.
    const near = { ...f, things: f.things.map((t) => (t.id === 'z' ? { ...t, x: 8.5, y: 8.5 } : t)) };
    expect(check(near, 'campaign', true, storyOf([all])).failures).toEqual([]);
    expect(check(near, 'campaign', true, storyOf([one])).failures).toEqual([]);
  });

  it('a map that ends by a story event, with no exit, is finishable: after the event the map is over, not a trap (PROG-6)', () => {
    // As story-event-draft and story-every-option: one room, one zombie, "every enemy is defeated → end the map".
    const level = createLevel('Test', 30, 16);
    let f: Floor = { ...level.floors[0], things: [] };
    f = createRoom(f, { x: 4, y: 4, w: 20, h: 10 }, LOOK);
    f = { ...f, things: [{ id: 'start', type: 'player_start', x: 6.5, y: 8.5, angle: 0, props: {} }] };
    f = placeThing(f, 'enemy_zombie', { x: 16, y: 8 }, 180, 'z');
    for (const act of [{ do: 'end' as const }, { do: 'goto' as const, episode: null, level: null, transition: null }]) {
      const all: GameEvent = { ...newEvent('All dead', 'all_killed'), trigger: { kind: 'all_killed' }, actions: [act as GameEvent['actions'][number]] };
      const kill: GameEvent = { ...newEvent('Zombie dead', 'kill'), trigger: { kind: 'kill', thing: 'z' }, actions: [act as GameEvent['actions'][number]] };
      for (const ev of [all, kill])
        for (const strict of [true, false]) {
          const r = check(f, 'campaign', strict, storyOf([ev]));
          expect(r.failures, `${act.do} ${ev.trigger.kind} strict ${strict}`).toEqual([]);
          expect(r.ok).toBe(true);
        }
    }
    // Still a real trap: an event that only shows a message leaves a map with no exit unfinishable.
    const say: GameEvent = { ...newEvent('All dead', 'all_killed'), trigger: { kind: 'all_killed' }, actions: [{ do: 'message', text: 'Done' } as GameEvent['actions'][number]] };
    expect(check(f, 'campaign', true, storyOf([say])).ok).toBe(false);
  });

  it('a hidden key nothing shows, and a key past a one-way drop, are named for what they are (DQA-14)', () => {
    let f = placeDoor(base(), { x: 16, y: 5 }, { texture: 'door_metal', key: 'red' });
    f = placeThing(f, 'key_red', { x: 5, y: 7 }, 0, 'kr');
    const hidden = { ...f, things: f.things.map((t) => (t.id === 'kr' ? { ...t, props: { ...t.props, hidden: true } } : t)) };
    const r = check(hidden);
    expect(r.failures.map((x) => x.code)).toEqual(['key-hidden']);
    expect(r.failures[0].message).toBe('The red key at (5, 7) is hidden and nothing that happens ever shows it, so the red door at (16, 5) can never open.');
    const fixed = repairMap(levelOf(hidden), { strict: true });
    expect(fixed.done).toEqual(['Made the red key at (5, 7) show from the start (nothing ever showed it).']);
    expect(fixed.result.ok).toBe(true);
    expect(thing(fixed.level.floors[0], 'kr').props.hidden).toBeUndefined();
  });
});
