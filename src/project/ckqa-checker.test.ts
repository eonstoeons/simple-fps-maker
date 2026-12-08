/**
 * CKQA: testing the checkpoint checker itself (owner spec Block 4 Part 10). Hand-built maps, each with ONE known
 * checkpoint defect, and clean controls that must raise nothing. For each defect: is it found, by the right rule,
 * and does the one-click repair (fixCheckpoints with move and remove allowed) clear it without making a new one?
 * The numbers (detection rate, false positives, repair rate, what needs a hand fix) go to .agents/ckqa/checker-fixtures.json.
 *
 * Also placement regressions found by reading src/project/checkpointgen: placing twice with the same seed, and a
 * repair that moves a checkpoint to a spot on another floor.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { checkpointsOf, numberCheckpoints } from './checkpoints';
import { checkCheckpoints, fixCheckpoints, placeCheckpoints, placeGenerated, renumberByPath, type CheckpointRule } from './checkpointgen';
import { createLevel } from './defaults';
import { addFloor, editFloor, setMapPlayerStart } from './maps';
import { createCorridor, createRoom, placeDoor, placeThing, updateCells } from './ops';
import type { Cell, Floor, Level, Thing } from './types';

const LOOK = { wall: 'wall_concrete', floor: 'floor_concrete', ceiling: 'ceil_panels' };

type FloorFn = (f: Floor) => Floor;
const onFloor = (l: Level, i: number, fn: FloorFn): Level => editFloor(l, l.floors[i].id, fn);
const setCells = (f: Floor, list: [number, number][], patch: Partial<Cell>): Floor =>
  updateCells(
    f,
    list.map(([x, y]) => y * f.width + x),
    (c) => ({ ...c, ...patch }),
  );
/** A checkpoint (or anything) added as given: placeThing refuses walls and replaces what shares a cell. */
const push = (f: Floor, t: Partial<Thing> & Pick<Thing, 'id' | 'type' | 'x' | 'y'>): Floor => ({ ...f, things: [...f.things, { angle: 0, props: {}, ...t }] });
const cp = (id: string, x: number, y: number, order: number, angle = 0, more: Thing['props'] = {}): Partial<Thing> & Pick<Thing, 'id' | 'type' | 'x' | 'y'> => ({
  id,
  type: 'checkpoint',
  x: x + 0.5,
  y: y + 0.5,
  angle,
  props: { order, ...more },
});

/**
 * The base map: one long hall (inside x 1..68, y 1..10), the start at (3, 5) facing east, the exit at (66, 5). A side
 * room below (inside x 25..36, y 14..21) joined by a corridor at x 30 (a dead end), and a sealed room (inside x 51..58,
 * y 14..21) joined to nothing.
 */
function base(more: FloorFn = (f) => f): Level {
  let l = createLevel('ckqa-checker', 72, 24);
  l = onFloor(l, 0, (f) => {
    f = createRoom({ ...f, things: [] }, { x: 0, y: 0, w: 70, h: 12 }, { ...LOOK, ceilingHeight: 16 });
    f = createRoom(f, { x: 24, y: 13, w: 14, h: 10 }, LOOK);
    f = createCorridor(f, { x: 30, y: 10 }, { x: 30, y: 14 }, { ...LOOK, width: 1, bend: 'vertical-first' });
    f = createRoom(f, { x: 50, y: 13, w: 10, h: 10 }, LOOK);
    f = placeThing(f, 'exit', { x: 66, y: 5 }, 0, 'exit');
    return more(f);
  });
  return setMapPlayerStart(l, l.floors[0].id, { x: 3, y: 5 }, 0);
}

interface Fixture {
  id: string;
  defect: string;
  /** The rules that count as finding it (any one). */
  rules: CheckpointRule[];
  /** The checkpoint the finding must be about (absent: any). */
  thing?: string;
  /** For 'spot' findings: the words that say it is this defect (not another reason on the same checkpoint). */
  reason?: RegExp;
  /** Repairable by the one-click fix (false: needs the maker). */
  repairable: boolean;
  build(): Level;
}

const FIXTURES: Fixture[] = [
  {
    id: 'duplicate-numbers',
    defect: 'two checkpoints stored with the same number (2 and 2), the one listed first further along the way',
    rules: ['order'],
    repairable: true,
    build: () => base((f) => push(push(push(f, cp('a', 20, 5, 1)), cp('c', 50, 5, 2)), cp('b', 35, 5, 2))),
  },
  {
    id: 'wrong-order',
    defect: 'numbers 2, 1, 3 along the way',
    rules: ['order'],
    repairable: true,
    build: () => base((f) => push(push(push(f, cp('a', 20, 5, 2)), cp('b', 35, 5, 1)), cp('c', 50, 5, 3))),
  },
  {
    id: 'unreachable',
    defect: 'a checkpoint in a sealed room',
    rules: ['unreachable'],
    thing: 'u',
    repairable: true,
    build: () => base((f) => push(push(f, cp('a', 30, 5, 1)), cp('u', 54, 17, 2))),
  },
  {
    id: 'dead-end',
    defect: 'a checkpoint at the far end of a dead-end side room',
    rules: ['side'],
    thing: 's',
    repairable: true,
    build: () => base((f) => push(f, cp('s', 30, 20, 1))),
  },
  {
    id: 'hazard',
    reason: /hurts/,
    defect: 'a checkpoint on lava',
    rules: ['spot'],
    thing: 'h',
    repairable: true,
    build: () =>
      base((f) =>
        push(
          setCells(
            f,
            [
              [34, 5],
              [35, 5],
              [34, 6],
              [35, 6],
            ],
            { hazard: 'lava' } as Partial<Cell>,
          ),
          cp('h', 34, 5, 1),
        ),
      ),
  },
  {
    id: 'enemy-spawn',
    reason: /enem/,
    defect: 'a checkpoint on top of an enemy',
    rules: ['spot'],
    thing: 'e',
    repairable: true,
    build: () => base((f) => push(push(f, { id: 'z', type: 'enemy_zombie', x: 35.5, y: 5.5, angle: 0, props: {} }), cp('e', 35, 5, 1))),
  },
  {
    id: 'hidden-spawn',
    reason: /enem/,
    defect: 'a checkpoint where hidden enemies appear',
    rules: ['spot'],
    thing: 'e',
    repairable: true,
    build: () => base((f) => push(push(f, { id: 'z', type: 'enemy_zombie', x: 37.5, y: 3.5, angle: 0, props: { hidden: true } }), cp('e', 35, 5, 1))),
  },
  {
    id: 'doorway',
    reason: /doorway/,
    defect: 'a checkpoint in a doorway',
    rules: ['spot'],
    thing: 'd',
    repairable: true,
    build: () =>
      base((f) => {
        const wall: [number, number][] = [];
        for (let y = 1; y <= 10; y++) if (y !== 5) wall.push([40, y]);
        f = setCells(f, wall, { kind: 'wall' } as Partial<Cell>);
        f = placeDoor(f, { x: 40, y: 5 }, { texture: 'door_metal', key: null });
        return push(f, cp('d', 39, 5, 1));
      }),
  },
  {
    id: 'lift',
    reason: /lift/,
    defect: 'a checkpoint on a lift',
    rules: ['spot'],
    thing: 'l',
    repairable: true,
    build: () => base((f) => push(setCells(f, [[35, 5]], { lift: { to: 4, wait: 3, speed: 8, touch: true } } as Partial<Cell>), cp('l', 35, 5, 1))),
  },
  {
    id: 'next-to-start',
    reason: /start/,
    defect: 'a checkpoint beside the player start',
    rules: ['spot'],
    thing: 'p',
    repairable: true,
    build: () => base((f) => push(f, cp('p', 4, 5, 1))),
  },
  {
    id: 'next-to-exit',
    reason: /exit/,
    defect: 'a checkpoint beside the exit',
    rules: ['spot'],
    thing: 'x',
    repairable: true,
    build: () => base((f) => push(f, cp('x', 64, 5, 1))),
  },
  {
    id: 'facing-wall',
    defect: 'a checkpoint facing straight into the hall wall (north, one cell from it)',
    rules: ['facing'],
    thing: 'w',
    repairable: true,
    build: () => base((f) => push(f, cp('w', 35, 1, 1, 270))),
  },
  {
    id: 'too-close',
    defect: 'two checkpoints side by side',
    rules: ['close'],
    repairable: true,
    build: () => base((f) => push(push(f, cp('a', 34, 5, 1)), cp('b', 36, 5, 2))),
  },
  {
    id: 'wrong-mode',
    reason: /mode|never|appear/,
    defect: 'a checkpoint set to appear only in deathmatch and team games (it never works anywhere)',
    rules: ['mode', 'spot', 'unreachable', 'side'],
    thing: 'm',
    repairable: false,
    build: () => base((f) => push(f, cp('m', 35, 5, 1, 0, { modes: 'deathmatch,team' }))),
  },
  {
    id: 'softlock-drop',
    defect: 'a checkpoint below a one-way drop, before a red door whose key is above the drop',
    rules: ['softlock', 'backwards'],
    thing: 'k',
    repairable: true,
    build: () =>
      base((f) => {
        const high: [number, number][] = [];
        for (let y = 1; y <= 10; y++) for (let x = 1; x <= 39; x++) high.push([x, y]);
        f = setCells(f, high, { floorHeight: 4 } as Partial<Cell>);
        f = setCells(f, [[30, 11], [30, 12], [30, 13]], { kind: 'wall' } as Partial<Cell>);
        const wall: [number, number][] = [];
        for (let y = 1; y <= 10; y++) if (y !== 5) wall.push([55, y]);
        f = setCells(f, wall, { kind: 'wall' } as Partial<Cell>);
        f = placeDoor(f, { x: 55, y: 5 }, { texture: 'door_metal', key: 'red' });
        f = placeThing(f, 'key_red', { x: 10, y: 5 }, 0, 'key');
        return push(f, cp('k', 47, 5, 1));
      }),
  },
  {
    id: 'ambush',
    reason: /ambush|trap/,
    defect: 'a checkpoint inside an ambush area (walking in shows hidden enemies)',
    rules: ['spot'],
    thing: 'a',
    repairable: true,
    build: () => {
      const l = base((f) => push(push(f, { id: 'amb', type: 'enemy_zombie', x: 33.5, y: 9.5, angle: 0, props: { hidden: true } }), cp('a', 33, 5, 1)));
      l.story = {
        ...l.story,
        events: [
          {
            id: 'evt_amb',
            name: 'ambush',
            trigger: { kind: 'enter', area: { floor: l.floors[0].id, x: 31, y: 3, w: 5, h: 5 } },
            actions: [{ do: 'show', thing: 'amb' }],
            once: true,
          },
        ],
      };
      return l;
    },
  },
];

/** Clean maps: well placed checkpoints. The checker must raise nothing (hand-made rules) on these. */
const CONTROLS: { id: string; build(): Level }[] = [
  { id: 'one-good', build: () => base((f) => push(f, cp('g', 33, 5, 1))) },
  { id: 'three-good', build: () => base((f) => push(push(push(f, cp('a', 20, 5, 1)), cp('b', 35, 5, 2)), cp('c', 50, 5, 3))) },
  {
    id: 'after-key-door',
    build: () =>
      base((f) => {
        const wall: [number, number][] = [];
        for (let y = 1; y <= 10; y++) if (y !== 5) wall.push([30, y]);
        f = setCells(f, wall, { kind: 'wall' } as Partial<Cell>);
        f = setCells(f, [[30, 11], [30, 12], [30, 13]], { kind: 'wall' } as Partial<Cell>);
        f = placeDoor(f, { x: 30, y: 5 }, { texture: 'door_metal', key: 'red' });
        f = placeThing(f, 'key_red', { x: 12, y: 8 }, 0, 'key');
        return push(f, cp('g', 40, 5, 1));
      }),
  },
];

const rulesFor = (r: ReturnType<typeof checkCheckpoints>, thing?: string) =>
  [...r.failed, ...r.warnings].filter((f) => !thing || f.thing === thing || !f.thing).map((f) => f.rule);

const results: Record<string, unknown>[] = [];

describe('CKQA: the checkpoint checker against maps with one known defect (Block 4 Part 10)', () => {
  for (const fx of FIXTURES)
    it(`finds ${fx.id}: ${fx.defect}`, () => {
      const level = fx.build();
      const hand = checkCheckpoints(level, { mode: 'campaign' });
      const gen = checkCheckpoints(level, { mode: 'campaign', generated: true });
      const found = rulesFor(hand, fx.thing);
      const hit = [...hand.failed, ...hand.warnings].some(
        (f) => (!fx.thing || f.thing === fx.thing || !f.thing) && fx.rules.includes(f.rule) && (!fx.reason || fx.reason.test(f.message)),
      );
      let repaired: boolean | null = null;
      let after: string[] = [];
      let done: string[] = [];
      if (hit) {
        const fix = fixCheckpoints(level, { mode: 'campaign', move: true, remove: true });
        done = fix.done;
        const again = checkCheckpoints(fix.level, { mode: 'campaign' });
        after = [...again.failed, ...again.warnings].map((f) => `${f.rule}: ${f.message}`);
        repaired = again.failed.length === 0 && again.warnings.length === 0;
      }
      results.push({
        id: fx.id,
        defect: fx.defect,
        expected: fx.rules,
        found: [...hand.failed, ...hand.warnings].map((f) => `${f.severity} ${f.rule}${f.thing ? ` (${f.thing})` : ''}: ${f.message}`),
        generatedOk: gen.ok,
        detected: hit,
        repairable: fx.repairable,
        repaired,
        // How: moved to a safe spot (the checkpoint kept), or removed (the map has fewer).
        how: done.some((d) => d.startsWith('Removed')) ? 'removed' : done.some((d) => d.startsWith('Moved')) ? 'moved' : done.length ? 'turned/renumbered' : 'nothing',
        fixDone: done,
        leftAfterFix: after,
      });
      expect({ fixture: fx.id, detected: hit, found }).toMatchObject({ fixture: fx.id, detected: true });
      // A generated map with this defect is never handed out.
      expect(gen.ok).toBe(false);
    });

  for (const fx of FIXTURES.filter((f) => f.repairable))
    it(`the one-click fix clears ${fx.id} and leaves nothing new`, () => {
      const level = fx.build();
      const fix = fixCheckpoints(level, { mode: 'campaign', move: true, remove: true });
      const again = checkCheckpoints(fix.level, { mode: 'campaign' });
      expect([...again.failed, ...again.warnings].map((f) => `${f.rule}: ${f.message}`)).toEqual([]);
      // Every checkpoint left stands on open floor of its own floor.
      for (const c of checkpointsOf(fix.level)) {
        const fl = fix.level.floors[c.floor];
        expect(fl.cells[Math.floor(c.thing.y) * fl.width + Math.floor(c.thing.x)].kind).toBe('floor');
      }
    });

  for (const c of CONTROLS)
    it(`raises nothing on a clean map: ${c.id}`, () => {
      const r = checkCheckpoints(c.build(), { mode: 'campaign' });
      results.push({ id: `control:${c.id}`, falsePositives: [...r.failed, ...r.warnings].map((f) => `${f.rule}: ${f.message}`) });
      expect([...r.failed, ...r.warnings].map((f) => `${f.rule}: ${f.message}`)).toEqual([]);
    });

  it('writes the measurements', () => {
    const fx = results.filter((r) => !String(r.id).startsWith('control:'));
    const controls = results.filter((r) => String(r.id).startsWith('control:'));
    const summary = {
      fixtures: fx.length,
      detected: fx.filter((r) => r.detected).length,
      generatedRejected: fx.filter((r) => r.generatedOk === false).length,
      repairable: fx.filter((r) => r.repairable).length,
      repaired: fx.filter((r) => r.repairable && r.repaired).length,
      repairedByMove: fx.filter((r) => r.repaired && r.how === 'moved').length,
      repairedByRemoval: fx.filter((r) => r.repaired && r.how === 'removed').length,
      controls: controls.length,
      falsePositives: controls.reduce((n, r) => n + (r.falsePositives as string[]).length, 0),
    };
    mkdirSync('.agents/ckqa', { recursive: true });
    writeFileSync('.agents/ckqa/checker-fixtures.json', JSON.stringify({ summary, results }, null, 2));
  });
});

describe('CKQA: stored numbers with gaps or repeats (Block 3 Part 5)', () => {
  it('a project opened with numbers 1, 3, 4 or 1, 2, 2 plays and checks as 1, 2, 3 (tidied on open, the game numbers the same)', () => {
    for (const orders of [
      [1, 3, 4],
      [1, 2, 2],
      [5, 5, 5],
    ]) {
      const level = base((f) => push(push(push(f, cp('a', 20, 5, orders[0])), cp('b', 35, 5, orders[1])), cp('c', 50, 5, orders[2])));
      const tidy = numberCheckpoints(level);
      const stored = tidy.floors[0].things.filter((t) => t.type === 'checkpoint').map((t) => [t.id, t.props.order]);
      expect(stored).toEqual([
        ['a', 1],
        ['b', 2],
        ['c', 3],
      ]);
      expect(checkpointsOf(level).map((c) => [c.thing.id, c.n])).toEqual([
        ['a', 1],
        ['b', 2],
        ['c', 3],
      ]);
      const r = checkCheckpoints(level, { mode: 'campaign' });
      expect([...r.failed, ...r.warnings].map((f) => f.rule)).toEqual([]);
    }
  });
});

describe('CKQA: placement and repair edge cases (checkpointgen)', () => {
  it('placing again with the same seed (more checkpoints between the old ones) never makes two things with one id', () => {
    // One checkpoint first (Few on a small map), then Many on the same map with the same seed: new ones go before it.
    const level = base();
    const first = placeCheckpoints(level, { mode: 'campaign', density: 'few', size: 'small', seed: 'SEED-1' });
    expect(first.placed.length).toBe(1);
    const second = placeCheckpoints(first.level, { mode: 'campaign', density: 'many', size: 'huge', seed: 'SEED-1' });
    expect(second.placed.length).toBeGreaterThan(0);
    const ids = second.level.floors.flatMap((f) => f.things.map((t) => t.id));
    const twice = ids.filter((id, i) => ids.indexOf(id) !== i);
    expect({ placed: second.placed.map((p) => [p.id, p.n]), twice }).toEqual({ placed: second.placed.map((p) => [p.id, p.n]), twice: [] });
  });

  it('a repair that moves a checkpoint to a spot on another floor puts it on that floor', () => {
    // Floor 1 (ground): a small room, the start, and a teleporter to Floor 2 (the only way on). Every spot down here is
    // beside the start or the teleporter. Floor 2: a long hall to the exit, with nothing under most of it.
    let l = addFloor(createLevel('ckqa-floors', 44, 10), 'top').level;
    l = onFloor(l, 0, (f) => {
      f = createRoom({ ...f, things: [] }, { x: 0, y: 0, w: 12, h: 8 }, LOOK);
      f = placeThing(f, 'teleporter', { x: 9, y: 3 }, 0, 'pad', { to: 'dest' });
      return push(f, cp('bad', 5, 3, 1));
    });
    l = onFloor(l, 1, (f) => {
      f = createRoom({ ...f, things: [] }, { x: 0, y: 0, w: 42, h: 8 }, LOOK);
      f = placeThing(f, 'teleport_dest', { x: 3, y: 3 }, 0, 'dest');
      return placeThing(f, 'exit', { x: 39, y: 3 }, 0, 'exit');
    });
    l = setMapPlayerStart(l, l.floors[0].id, { x: 2, y: 3 }, 0);
    const before = checkCheckpoints(l, { mode: 'campaign' });
    expect([...before.failed, ...before.warnings].length).toBeGreaterThan(0);
    const fix = fixCheckpoints(l, { mode: 'campaign', move: true });
    const moved = fix.done.some((d) => d.startsWith('Moved'));
    for (const c of checkpointsOf(fix.level)) {
      const fl = fix.level.floors[c.floor];
      const cell = fl.cells[Math.floor(c.thing.y) * fl.width + Math.floor(c.thing.x)];
      expect({ moved, floor: c.floor, cell: cell.kind }).toEqual({ moved, floor: c.floor, cell: 'floor' });
    }
    const after = checkCheckpoints(fix.level, { mode: 'campaign' });
    expect(after.failed.map((f) => f.rule)).not.toContain('unreachable');
  });

  it('the generator path on the trap map (key above a one-way drop) never places a checkpoint a player can reach without the key', () => {
    const level = FIXTURES.find((f) => f.id === 'softlock-drop')!.build();
    const clean: Level = { ...level, floors: level.floors.map((f) => ({ ...f, things: f.things.filter((t) => t.type !== 'checkpoint') })) };
    const g = placeGenerated(clean, { mode: 'campaign', density: 'many', size: 'medium', seed: 'TRAP' });
    for (const c of checkpointsOf(g.level)) expect(Math.floor(c.thing.x) < 40 || Math.floor(c.thing.x) > 55).toBe(true);
    expect(g.ok).toBe(true);
  });

  it('renumber by path on three checkpoints numbered backwards gives 1, 2, 3 along the way and moves nothing', () => {
    const level = base((f) => push(push(push(f, cp('a', 20, 5, 3)), cp('b', 35, 5, 2)), cp('c', 50, 5, 1)));
    const r = renumberByPath(level, { mode: 'campaign' });
    const byId = Object.fromEntries(checkpointsOf(r.level).map((c) => [c.thing.id, [c.n, c.thing.x, c.thing.y]]));
    expect(byId).toEqual({ a: [1, 20.5, 5.5], b: [2, 35.5, 5.5], c: [3, 50.5, 5.5] });
  });
});
