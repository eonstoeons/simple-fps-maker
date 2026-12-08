/**
 * CKGEN (owner checkpoint spec Block 7): checkpoint numbers follow the player's path. The rule (checkpointOrder) on
 * hand-built fixtures (placed in reverse and scrambled order, a key and its door, a side branch, an unreachable room,
 * no exit, the exit cut off, a loop), the editor's live numbering (pending, flush, undo and redo, numbers set by hand,
 * an old project numbered as it opens), generated maps (the strict gate passes with checkpoints, and the generator's
 * numbers are the rule's), and the game's own bot walking the maps: the order it lights the pads in is the numbers.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { store, type EditorState } from '../../editor/store';
import { automation as sfm } from '../../api/automation';
import { flushCheckpointOrder, orderStatus, startCheckpointOrdering } from '../../editor/checkpointOrder';
import { createLevel, createProject } from '../defaults';
import { normalizeProject } from '../normalize';
import { checkGenerated } from '../playable/gate';
import { playBot } from '../playable/bot';
import { generateMap, type GenOptions } from '../generator';
import { checkpointsOf } from '../checkpoints';
import { checkpointOrder } from './order';
import { placeCheckpoints } from './place';
import { checkCheckpoints } from './check';
import { placeGenerated } from './index';
import type { Level, Project } from '../types';

const inner = () => store as unknown as { state: EditorState; set: (p: Partial<EditorState>) => void };
(store as unknown as { syncArt: () => void }).syncArt = () => {};

function fresh(): void {
  // 80 × 48 cells (the default 48 × 48 is too narrow for the long halls here).
  const p = createProject('Order', createLevel('Map 1', 80, 48));
  inner().state = {
    ...inner().state,
    screen: 'editor',
    project: p,
    savedProject: p,
    levelId: p.levels[0].id,
    floorId: p.levels[0].floors[0].id,
    past: [],
    future: [],
  };
}
const project = (): Project => store.getState().project!;
const level = (): Level => project().levels.find((l) => l.id === store.getState().levelId)!;
const cp = (x: number, y = 5) => sfm.placeThing(x, y, 'checkpoint')!;

/** Stored numbers by cell. */
function nums(l: Level): Record<string, number> {
  const out: Record<string, number> = {};
  for (const c of checkpointsOf(l)) out[`${Math.floor(c.thing.x)},${Math.floor(c.thing.y)}`] = c.n;
  return out;
}
/** The rule applied to the open map: its numbers by cell. */
const byRule = () => nums(checkpointOrder(level(), { mode: 'campaign', story: project().story }).level);

/** A long hall (inside x 3..60, y 3..8): start at the west end facing east, exit at the east end. */
function hall(): void {
  sfm.createRoom(2, 2, 60, 8, { roomHeight: 16 });
  sfm.placePlayerStart(4, 5, 0);
  sfm.placeThing(59, 5, 'exit');
}

/** The game's bot plays the map: checkpoint numbers in the order it lit their pads. */
function botOrder(l: Level, story = project().story): number[] {
  const r = playBot(l, { story, maxSeconds: 400 });
  expect(r.finished, r.reason).toBe(true);
  return r.checkpointOrder;
}

beforeEach(fresh);

describe('checkpointOrder: the rule', () => {
  it('placed end, start, middle: numbered start 1, middle 2, end 3; ids and places stay; the bot lights them 1, 2, 3', () => {
    hall();
    const a = cp(48);
    const b = cp(14);
    const c = cp(30);
    const r = checkpointOrder(level(), { mode: 'campaign', story: project().story });
    expect(r.ok).toBe(true);
    expect(nums(r.level)).toEqual({ '14,5': 1, '30,5': 2, '48,5': 3 });
    expect(r.order.map((o) => o.id)).toEqual([b, c, a]);
    const where = (l: Level) => l.floors.flatMap((f) => f.things.map((t) => `${t.id}@${t.x},${t.y},${t.angle}`)).sort();
    expect(where(r.level)).toEqual(where(level()));
    expect(botOrder(r.level)).toEqual([1, 2, 3]);
  });

  it('scrambled (6 placed in random order): numbered along the way; the same whatever order they were placed in', () => {
    hall();
    for (const x of [40, 12, 52, 24, 33, 18]) cp(x);
    const first = byRule();
    expect(first).toEqual({ '12,5': 1, '18,5': 2, '24,5': 3, '33,5': 4, '40,5': 5, '52,5': 6 });
    fresh();
    hall();
    for (const x of [18, 52, 12, 40, 24, 33]) cp(x);
    expect(byRule()).toEqual(first);
  });

  it('a locked door and its key decide the order: the checkpoint by the key first, wherever it lies; the bot agrees', () => {
    // Hub (inside 23..36) with the start; east: the key room; west, past a red door at x 18: the exit hall.
    sfm.createRoom(2, 2, 17, 8, { roomHeight: 16 });
    sfm.createRoom(22, 2, 16, 8, { roomHeight: 16 });
    sfm.createRoom(40, 2, 20, 8, { roomHeight: 16 });
    sfm.paint(
      [18, 19, 20, 21, 22].map((x) => ({ x, y: 5 })),
      'floor',
    );
    sfm.paint(
      [37, 38, 39, 40].map((x) => ({ x, y: 5 })),
      'floor',
    );
    sfm.placeDoor(18, 5, { key: 'red' });
    sfm.placePlayerStart(30, 5, 0);
    sfm.placeThing(57, 5, 'key_red');
    sfm.placeThing(4, 5, 'exit');
    cp(10);
    cp(50);
    const r = checkpointOrder(level(), { mode: 'campaign', story: project().story });
    expect(nums(r.level)).toEqual({ '50,5': 1, '10,5': 2 });
    expect(botOrder(r.level)).toEqual([1, 2]);
  });

  /** Hub (inside 23..36 × 13..18) with the start; west room with the blue key, east room with the red key; the exit room
   * north, behind a blue door and then a red door: the keys can be taken in either order. */
  function twoKeys(): void {
    sfm.createRoom(22, 12, 16, 8, { roomHeight: 16 });
    sfm.createRoom(2, 12, 17, 8, { roomHeight: 16 });
    sfm.createRoom(40, 12, 20, 8, { roomHeight: 16 });
    sfm.createRoom(25, 2, 10, 8, { roomHeight: 16 });
    sfm.paint(
      [18, 19, 20, 21, 22].map((x) => ({ x, y: 15 })),
      'floor',
    );
    sfm.paint(
      [37, 38, 39, 40].map((x) => ({ x, y: 15 })),
      'floor',
    );
    sfm.paint(
      [9, 10, 11, 12].map((y) => ({ x: 30, y })),
      'floor',
    );
    sfm.placeDoor(30, 10, { key: 'blue' });
    sfm.placeDoor(30, 11, { key: 'red' });
    sfm.placePlayerStart(30, 16, 0);
    sfm.placeThing(5, 15, 'key_blue');
    sfm.placeThing(56, 15, 'key_red');
    sfm.placeThing(30, 5, 'exit');
  }

  it('two keys that can be got in either order: numbered by the shortest way, and the owner warning (nothing moved)', () => {
    twoKeys();
    cp(50, 15);
    cp(10, 15);
    const r = checkpointOrder(level(), { mode: 'campaign', story: project().story });
    expect(r.ok).toBe(true);
    expect(Object.values(nums(r.level)).sort()).toEqual([1, 2]);
    expect(r.warnings.join(' ')).toMatch(
      /These checkpoints can be reached in either order: 1 and 2 .*A player who goes the other way can lose progress on death\. Put one checkpoint after both\./,
    );
    // Deterministic: the same numbers again.
    expect(nums(checkpointOrder(level(), { mode: 'campaign', story: project().story }).level)).toEqual(nums(r.level));
    // The checker says it too (a warning on a hand-made map), and its fix moves nothing.
    const rep = checkCheckpoints(level(), { mode: 'campaign', story: project().story });
    expect(rep.warnings.some((w) => w.rule === 'order' && /either order/.test(w.message) && w.fix === null)).toBe(true);
  });

  it('placing on that map: no checkpoint where the keys can be taken in either order (generated maps: never)', () => {
    twoKeys();
    for (const density of ['few', 'normal', 'many'] as const) {
      const r = placeCheckpoints(level(), { mode: 'campaign', story: project().story, density, seed: 'TWOKEYS' });
      expect(
        r.placed.filter((p) => p.y >= 12),
        density,
      ).toEqual([]);
      expect(checkpointOrder(r.level, { mode: 'campaign', story: project().story }).warnings.join(' ')).not.toMatch(/either order/);
    }
  });

  it('a checkpoint set to appear only in Deathmatch and Team (CKP-27): numbered last, and the checker says so', () => {
    hall();
    const a = cp(40);
    cp(14);
    sfm.setThingProps(a, { modes: 'deathmatch,team' });
    cp(26);
    const r = checkpointOrder(level(), { mode: 'campaign', story: project().story });
    expect(nums(r.level)).toEqual({ '14,5': 1, '26,5': 2, '40,5': 3 });
    expect(r.order.find((o) => o.x === 40)?.place).toBe('unused');
    expect(r.warnings.join(' ')).toMatch(/only in other modes/);
    const rep = checkCheckpoints(r.level, { mode: 'campaign', story: project().story });
    expect(rep.warnings.find((w) => w.rule === 'mode')?.n).toBe(3);
    expect(checkCheckpoints(r.level, { mode: 'campaign', story: project().story, generated: true }).failed.some((f) => f.rule === 'mode')).toBe(true);
  });

  it('a side room: numbered where its branch leaves the way (not last), with an "on a side branch" warning', () => {
    hall();
    sfm.createRoom(26, 9, 9, 10, { roomHeight: 16 });
    sfm.paint([{ x: 30, y: 9 }], 'floor');
    cp(14);
    cp(48);
    cp(30, 16);
    const r = checkpointOrder(level(), { mode: 'campaign', story: project().story });
    expect(nums(r.level)).toEqual({ '14,5': 1, '30,16': 2, '48,5': 3 });
    expect(r.order.find((o) => o.x === 30)?.place).toBe('branch');
    expect(r.warnings.join(' ')).toMatch(/side branch/);
  });

  it('one that cannot be reached goes last, with a warning', () => {
    hall();
    sfm.createRoom(20, 12, 8, 6, { roomHeight: 16 });
    cp(23, 14);
    cp(40);
    cp(14);
    const r = checkpointOrder(level(), { mode: 'campaign', story: project().story });
    expect(nums(r.level)).toEqual({ '14,5': 1, '40,5': 2, '23,14': 3 });
    expect(r.order.find((o) => o.y === 14)?.place).toBe('unreachable');
    expect(r.warnings.join(' ')).toMatch(/cannot be reached/);
  });

  it('no exit, or the exit cut off: the numbers stay and it says why (never guessed)', () => {
    sfm.createRoom(2, 2, 60, 8, { roomHeight: 16 });
    sfm.placePlayerStart(4, 5, 0);
    cp(48);
    cp(14);
    const r = checkpointOrder(level(), { mode: 'campaign', story: project().story });
    expect(r.ok).toBe(false);
    expect(r.why).toMatch(/no exit/);
    expect(r.level).toBe(level());
    expect(nums(r.level)).toEqual({ '48,5': 1, '14,5': 2 });
    sfm.createRoom(2, 12, 10, 6, { roomHeight: 16 });
    sfm.placeThing(6, 14, 'exit');
    const cut = checkpointOrder(level(), { mode: 'campaign', story: project().story });
    expect(cut.ok).toBe(false);
    expect(cut.why).toMatch(/cannot be reached/);
    expect(cut.changed).toBe(0);
  });

  it('a loop (two ways round a block): one deterministic order, the same however placed', () => {
    // A ring: room 2..40 × 2..20 with a solid block in the middle; start west, exit east.
    sfm.createRoom(2, 2, 40, 20, { roomHeight: 16 });
    sfm.paint(
      Array.from({ length: 20 * 8 }, (_, i) => ({ x: 12 + (i % 20), y: 8 + Math.floor(i / 20) })),
      'wall',
    );
    sfm.placePlayerStart(5, 12, 0);
    sfm.placeThing(38, 12, 'exit');
    for (const [x, y] of [
      [20, 5],
      [20, 18],
      [9, 12],
      [35, 12],
    ] as const)
      cp(x, y);
    const a = byRule();
    fresh();
    sfm.createRoom(2, 2, 40, 20, { roomHeight: 16 });
    sfm.paint(
      Array.from({ length: 20 * 8 }, (_, i) => ({ x: 12 + (i % 20), y: 8 + Math.floor(i / 20) })),
      'wall',
    );
    sfm.placePlayerStart(5, 12, 0);
    sfm.placeThing(38, 12, 'exit');
    for (const [x, y] of [
      [35, 12],
      [20, 18],
      [9, 12],
      [20, 5],
    ] as const)
      cp(x, y);
    expect(byRule()).toEqual(a);
    expect(a['9,12']).toBe(1);
    expect(a['35,12']).toBe(4);
  });

  it('facing: a checkpoint turned back the way the player came is called out, one facing the way on is not (CKQA)', () => {
    hall();
    const back = sfm.placeThing(30, 5, 'checkpoint', { angle: 180 })!;
    sfm.placeThing(46, 5, 'checkpoint', { angle: 0 });
    const r = checkCheckpoints(level(), { mode: 'campaign', story: project().story });
    const facing = [...r.failed, ...r.warnings].filter((f) => f.rule === 'facing');
    expect(facing.map((f) => f.thing)).toEqual([back]);
    expect(facing[0].message).toMatch(/faces back the way the player came [(]180 degrees from the way on[)]/);
    expect(facing[0].fix).toBe('turn');
  });

  it('a loop: one on the longer way round is called that, not a side branch (CKQA); a dead-end room stays a side branch', () => {
    sfm.createRoom(2, 2, 40, 20, { roomHeight: 16 });
    sfm.paint(
      Array.from({ length: 20 * 8 }, (_, i) => ({ x: 12 + (i % 20), y: 8 + Math.floor(i / 20) })),
      'wall',
    );
    sfm.placePlayerStart(5, 12, 0);
    sfm.placeThing(38, 12, 'exit');
    cp(20, 5);
    cp(20, 18);
    const r = checkpointOrder(level(), { mode: 'campaign', story: project().story });
    const w = r.warnings.join(' ');
    expect(r.order.filter((o) => o.place === 'branch')).toHaveLength(1);
    expect(w).toMatch(/is on the longer way round to the exit, and the numbers follow the shorter way/);
    expect(w).not.toMatch(/side branch/);
    // A room with one way in, off the hall: a dead end, so still a side branch.
    fresh();
    hall();
    sfm.createRoom(26, 9, 9, 10, { roomHeight: 16 });
    sfm.paint([{ x: 30, y: 9 }], 'floor');
    cp(30, 16);
    const side = checkpointOrder(level(), { mode: 'campaign', story: project().story }).warnings.join(' ');
    expect(side).toMatch(/side branch/);
    expect(side).not.toMatch(/longer way round/);
  });
});

describe('the editor numbers checkpoints by the path, live', () => {
  beforeEach(() => startCheckpointOrdering());

  it('says the order is updating until the numbers are in; then they follow the path', () => {
    hall();
    cp(48);
    cp(14);
    cp(30);
    expect(orderStatus(level().id)?.state).toBe('pending');
    flushCheckpointOrder();
    expect(orderStatus(level().id)?.state).toBe('ok');
    expect(nums(level())).toEqual({ '14,5': 1, '30,5': 2, '48,5': 3 });
  });

  it('a move renumbers; one undo takes back the move and its numbers, redo brings both back', () => {
    hall();
    cp(14);
    cp(30);
    const c = cp(48);
    flushCheckpointOrder();
    const steps = store.getState().past.length;
    store.editFloor('Move object', (f) => ({ ...f, things: f.things.map((t) => (t.id === c ? { ...t, x: 9.5, y: 5.5 } : t)) }));
    flushCheckpointOrder();
    expect(nums(level())).toEqual({ '9,5': 1, '14,5': 2, '30,5': 3 });
    expect(store.getState().past.length).toBe(steps + 1);
    sfm.undo();
    flushCheckpointOrder();
    expect(nums(level())).toEqual({ '14,5': 1, '30,5': 2, '48,5': 3 });
    sfm.redo();
    flushCheckpointOrder();
    expect(nums(level())).toEqual({ '9,5': 1, '14,5': 2, '30,5': 3 });
  });

  it('deleting one and copying one: no gaps, the copy numbered where it lands', () => {
    hall();
    cp(14);
    const mid = cp(30);
    cp(48);
    flushCheckpointOrder();
    sfm.removeThing(mid);
    flushCheckpointOrder();
    expect(nums(level())).toEqual({ '14,5': 1, '48,5': 2 });
    sfm.copyArea({ x: 47, y: 4, w: 3, h: 3 });
    sfm.pasteArea(8, 4);
    flushCheckpointOrder();
    expect(nums(level())).toEqual({ '9,5': 1, '14,5': 2, '48,5': 3 });
  });

  it('a number typed by hand: the map keeps numbers as set until "Number by the player\'s path again"', () => {
    hall();
    cp(14);
    cp(30);
    const c = cp(48);
    flushCheckpointOrder();
    sfm.setThingProps(c, { order: 1 });
    expect(level().checkpointNumbers).toBe('manual');
    flushCheckpointOrder();
    expect(nums(level())).toEqual({ '48,5': 1, '14,5': 2, '30,5': 3 });
    expect(orderStatus(level().id)?.state).toBe('manual');
    // Saved and opened again, it stays as set.
    const again = normalizeProject(JSON.parse(JSON.stringify(project()))).project.levels[0];
    expect(again.checkpointNumbers).toBe('manual');
    expect(nums(again)).toEqual({ '48,5': 1, '14,5': 2, '30,5': 3 });
    const r = sfm.renumberCheckpoints()!;
    expect(r.changed).toBe(3);
    expect(level().checkpointNumbers).toBeUndefined();
    expect(nums(level())).toEqual({ '14,5': 1, '30,5': 2, '48,5': 3 });
  });

  it('an old project opens numbered by the path, and stays "saved"', () => {
    hall();
    cp(14);
    cp(30);
    cp(48);
    flushCheckpointOrder();
    // As an older version saved it: numbered in the order placed (here: east to west), no numbering mark.
    const raw = JSON.parse(JSON.stringify(project())) as Project;
    raw.id = `${raw.id}-old`;
    const order: Record<number, number> = { 14: 3, 30: 1, 48: 2 };
    for (const f of raw.levels[0].floors) for (const t of f.things) if (t.type === 'checkpoint') t.props.order = order[Math.floor(t.x)];
    const old = normalizeProject(raw).project;
    expect(nums(old.levels[0])).toEqual({ '30,5': 1, '48,5': 2, '14,5': 3 });
    inner().set({ project: old, savedProject: old, levelId: old.levels[0].id, floorId: old.levels[0].floors[0].id, past: [], future: [] });
    flushCheckpointOrder();
    expect(nums(level())).toEqual({ '14,5': 1, '30,5': 2, '48,5': 3 });
    expect(store.dirty).toBe(false);
    expect(store.getState().past.length).toBe(0);
  });
});

describe('generated maps: numbered by the rule, and the strict gate passes with checkpoints', () => {
  const cases: Partial<GenOptions>[] = [
    { theme: 'horror', size: 'medium', code: 'CKORD-001' },
    { theme: 'military', size: 'large', code: 'CKORD-002', route: 'exploring' },
    { theme: 'scifi', size: 'medium', code: 'CKORD-003', route: 'complex' },
    { theme: 'zombie', size: 'medium', code: 'CKORD-004', mode: 'coop' },
  ];
  for (const o of cases)
    it(`${o.theme} ${o.size} ${o.route ?? 'straightforward'} ${o.mode ?? 'campaign'}`, () => {
      const r = generateMap({ mode: 'campaign', music: false, checkpoints: 'normal', ...o } as Partial<GenOptions>);
      const mode = r.options.mode as 'campaign' | 'coop';
      const story = { sequences: r.sequences ?? [], documents: r.documents, speakers: r.speakers ?? [], dialogues: r.dialogues ?? [] };
      const n = checkpointsOf(r.level).length;
      expect(n, (r.checkpointNotes ?? []).join(' ')).toBeGreaterThan(0);
      // The map handed out, checkpoints and all, passes the strict gate.
      expect(checkGenerated(r.level, mode, story).failures.map((f) => f.message)).toEqual([]);
      // The generator's numbers are the rule's.
      const ord = checkpointOrder(r.level, { mode, story });
      expect(ord.ok).toBe(true);
      expect(ord.changed).toBe(0);
      // The bot lights them in rising order (it may pass one by off its own way, never go back down).
      const lit = playBot(r.level, { story, coop: mode === 'coop', maxSeconds: 900 });
      expect(lit.finished, lit.reason).toBe(true);
      expect([...lit.checkpointOrder].sort((a, b) => a - b)).toEqual(lit.checkpointOrder);
    }, 180000);

  it('placing again on a map that has seeded checkpoints never reuses an id', () => {
    const r = generateMap({ mode: 'campaign', music: false, checkpoints: 'normal', theme: 'horror', size: 'large', code: 'CKORD-005' });
    const before = checkpointsOf(r.level).map((c) => c.thing.id);
    const again = placeCheckpoints(r.level, { mode: 'campaign', density: 'many', size: 'large', seed: 'CKORD-005' });
    const ids = again.level.floors.flatMap((f) => f.things.map((t) => t.id));
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of before) expect(ids).toContain(id);
  }, 120000);
});

describe('honest notes (DQA-29): a map with no safe spot says so, and the boss rule is measured', () => {
  /**
   * The long hall with enemies every 7 cells along it (no cell clear of them). With a boss: the exit is in a boss room
   * below the hall's east end, through a one-wide passage, so the boss (sight 40) cannot see the hall; crowded, the
   * passage has an enemy too. Quiet: only the first two enemies, so the hall's east half is clear.
   */
  function crowded(boss: boolean, quiet = false): Level {
    sfm.createRoom(2, 2, 60, 8, { roomHeight: 16 });
    sfm.placePlayerStart(4, 5, 0);
    for (let x = 10; x <= 52; x += 7) if (!quiet || x < 20) sfm.placeThing(x, 5, 'enemy_zombie');
    if (!boss) {
      sfm.placeThing(59, 5, 'exit');
      return level();
    }
    sfm.createRoom(50, 14, 12, 10, { roomHeight: 16 });
    sfm.paint(
      [9, 10, 11, 12, 13, 14].map((y) => ({ x: 58, y })),
      'floor',
    );
    sfm.placeThing(53, 20, 'enemy_boss');
    sfm.placeThing(59, 21, 'exit');
    if (!quiet) sfm.placeThing(58, 12, 'enemy_zombie');
    return level();
  }

  it('no safe spot on the main way: nothing placed, the map is still fine, and the note says why', () => {
    const r = placeGenerated(crowded(false), { mode: 'campaign', density: 'normal', size: 'medium', story: project().story });
    expect(r.ok).toBe(true);
    expect(r.placed).toEqual([]);
    expect(checkpointsOf(r.level)).toEqual([]);
    expect(
      r.notes.some((n) => /^Only 0 safe spots on the main way \(the rest are too close to enemies/.test(n)),
      r.notes.join(' | '),
    ).toBe(true);
    expect(r.beforeBoss).toBe(null);
  });

  it('a boss with no safe spot before it: beforeBoss is false and the note names the boss', () => {
    const r = placeGenerated(crowded(true), { mode: 'campaign', density: 'normal', size: 'medium', story: project().story });
    expect(r.ok).toBe(true);
    expect(r.placed).toEqual([]);
    expect(
      r.notes.some((n) => /^No safe spot just before the boss/.test(n)),
      r.notes.join(' | '),
    ).toBe(true);
    expect(r.beforeBoss).toBe(false);
  });

  it('a quiet stretch before the boss: one checkpoint goes there and beforeBoss is true', () => {
    const r = placeGenerated(crowded(true, true), { mode: 'campaign', density: 'normal', size: 'medium', story: project().story });
    expect(r.ok).toBe(true);
    expect(r.placed.length).toBeGreaterThan(0);
    expect(r.beforeBoss).toBe(true);
    const boss = r.placed.find((p) => /before the boss/.test(p.reason));
    expect(boss, JSON.stringify(r.placed)).toBeDefined();
    // In the hall or the passage, never in the boss room, and on the way itself.
    expect(boss!.y).toBeLessThan(14);
    expect(r.report.failed).toEqual([]);
  });
});
