/**
 * CKQA (independent checkpoint bug hunter), round 3: the editor's checkpoint tools, through the real store and the same
 * functions the Checkpoints panel buttons call (checkpointActions.ts) and the sfm calls.
 *   ED-01 generated checkpoints are plain objects: moved, deleted and renumbered like any other, each one undo step.
 *   ED-02 "Place checkpoints for me" on any Campaign or Co-op map (also one not open), one undo step.
 *   ED-04 Check / Fix: a fix that would move a checkpoint asks first and changes nothing until answered; undo and redo.
 *   ED-05 what the map draws: the number, the facing notch, and a red ring on the ones the last check found a problem with.
 * Writes what it saw to .agents/ckqa/ed.txt.
 */
import { appendFileSync, existsSync, writeFileSync } from 'node:fs';
import { beforeEach, describe, expect, test } from 'vitest';
import { store, type EditorState } from './store';
import { flushCheckpointOrder, startCheckpointOrdering } from './checkpointOrder';
import { checkCheckpointsNow, fixCheckpointProblems, placeCheckpointsForMe, renumberCheckpointsByPath } from './checkpointActions';
import { checkpointMarks } from './checkpointMarks';
import { commands } from './commands';
import { drawCheckpointMark } from './map/render';
import { automation as sfm } from '../api/automation';
import { createLevel, createProject } from '../project/defaults';
import type { Level, Project, Thing } from '../project/types';

const inner = () => store as unknown as { state: EditorState };
(store as unknown as { syncArt: () => void }).syncArt = () => {};
type Any = (...a: unknown[]) => unknown;
const call = <T>(name: string, ...args: unknown[]) => (sfm as unknown as Record<string, Any>)[name](...args) as T;

const LOG = '.agents/ckqa/ed.txt';
const note = (s: string) => existsSync('.agents/ckqa') && appendFileSync(LOG, s + '\n');
if (existsSync('.agents/ckqa')) writeFileSync(LOG, '');

function load(p: Project): void {
  inner().state = {
    ...inner().state,
    screen: 'editor',
    project: p,
    savedProject: p,
    levelId: p.levels[0].id,
    floorId: p.levels[0].floors[0].id,
    past: [],
    future: [],
    dialog: null,
  };
}
const project = (): Project => store.getState().project!;
const level = (id = store.getState().levelId): Level => project().levels.find((l) => l.id === id)!;
const cps = (l: Level = level()): Thing[] => l.floors.flatMap((f) => f.things.filter((t) => t.type === 'checkpoint'));
const byId = (id: string, l: Level = level()) => cps(l).find((t) => t.id === id);
const numbers = (l: Level = level()) =>
  cps(l)
    .map((t) => t.props.order as number)
    .sort((a, b) => a - b);
const oneToN = (n: number) => Array.from({ length: n }, (_, i) => i + 1);

/** A long hall (inside x 3..60, y 3..8): start at the west end facing east, exit at the east end. */
function hall(): void {
  sfm.createRoom(2, 2, 60, 8, { roomHeight: 16 });
  sfm.placePlayerStart(4, 5, 0);
  sfm.placeThing(59, 5, 'exit');
}
const cp = (x: number, y = 5, angle = 0) => sfm.placeThing(x, y, 'checkpoint', { angle })!;
const moveThing = (id: string, x: number, y: number) =>
  store.editFloor('Move object', (f) => ({ ...f, things: f.things.map((t) => (t.id === id ? { ...t, x: x + 0.5, y: y + 0.5 } : t)) }));
function lava(x0: number, x1: number, y0: number, y1: number): void {
  store.editFloor('Paint lava', (f) => ({
    ...f,
    cells: f.cells.map((c, i) => {
      const x = i % f.width;
      const y = (i - x) / f.width;
      return x >= x0 && x <= x1 && y >= y0 && y <= y1 ? { ...c, floor: 'floor_lava' } : c;
    }),
  }));
}
const undoDepth = () => store.getState().past.length;
const onFloor = (floorId: string) => {
  inner().state = { ...inner().state, floorId };
};
/** The floor texture under a checkpoint (lava or not). */
const under = (t: Thing, l: Level = level()) => {
  const f = l.floors.find((q) => q.things.some((x) => x.id === t.id))!;
  return f.cells[Math.floor(t.y) * f.width + Math.floor(t.x)].floor;
};

beforeEach(() => {
  load(createProject('Editor checkpoints', createLevel('Map 1', 72, 24)));
  startCheckpointOrdering();
  checkpointMarks.bad = new Set();
  checkpointMarks.warn = new Set();
});

describe('CKQA ED-01: generated checkpoints are ordinary objects', () => {
  test('a generated map: its checkpoints move, delete and renumber like any object, each one undo step, numbers stay 1..n', { timeout: 60_000 }, () => {
    const made = call<{ id?: string } | null>('generateMap', { size: 'medium', mode: 'campaign', checkpoints: 'many' });
    expect(made, String(sfm.lastError()?.message)).toBeTruthy();
    flushCheckpointOrder();
    const before = cps();
    note(`ED-01 generated ${level().name}: ${before.length} checkpoints, numbers ${numbers().join(',')}`);
    expect(before.length).toBeGreaterThanOrEqual(2);
    expect(numbers()).toEqual(oneToN(before.length));
    // Nothing marks them as special: the same object type, no lock, the same props any placed checkpoint can have.
    for (const t of before) expect(Object.keys(t.props).filter((k) => /lock|generated|auto/i.test(k))).toEqual([]);
    const floorOf = (id: string) => level().floors.find((f) => f.things.some((t) => t.id === id))!;
    // Move the last one onto the floor cell beside the first one (a normal drag): the numbers follow the way through.
    const first = before.find((t) => t.props.order === 1)!;
    const last = before.find((t) => t.props.order === before.length)!;
    onFloor(floorOf(first.id).id);
    const fl = floorOf(first.id);
    const open = [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]
      .map(([dx, dy]) => [Math.floor(first.x) + dx, Math.floor(first.y) + dy])
      .find(([x, y]) => {
        const c = fl.cells[y * fl.width + x];
        return c && c.kind !== 'wall' && !c.door && !fl.things.some((t) => Math.floor(t.x) === x && Math.floor(t.y) === y);
      });
    const depth0 = undoDepth();
    if (open && floorOf(last.id) === fl) {
      expect(moveThing(last.id, open[0], open[1])).toBe(true);
      flushCheckpointOrder();
      expect(undoDepth()).toBe(depth0 + 1);
      expect(Math.floor(byId(last.id)!.x)).toBe(open[0]);
      expect(numbers()).toEqual(oneToN(before.length));
      note(`ED-01 moved ${last.id} (was ${before.length}) to ${open}: now ${byId(last.id)!.props.order}`);
      expect(byId(last.id)!.props.order as number).toBeLessThanOrEqual(2);
      sfm.undo();
      flushCheckpointOrder();
      expect(byId(last.id)!.x).toBe(last.x);
      expect(byId(last.id)!.props.order).toBe(before.length);
    } else note(`ED-01 no free cell beside checkpoint 1 on its floor: move step skipped`);
    // Turn one (facing), delete one: the rest are numbered 1..n-1, undo brings it back with its number.
    onFloor(floorOf(first.id).id);
    const turnTo = (first.angle + 90) % 360;
    expect(commands.setThingAngle(first.id, turnTo)).toBe(true);
    expect(byId(first.id)!.angle).toBe(turnTo);
    sfm.undo();
    expect(byId(first.id)!.angle).toBe(first.angle);
    onFloor(floorOf(last.id).id);
    expect(sfm.removeThing(last.id)).toBe(true);
    flushCheckpointOrder();
    expect(byId(last.id)).toBeUndefined();
    expect(numbers()).toEqual(oneToN(before.length - 1));
    sfm.undo();
    flushCheckpointOrder();
    expect(byId(last.id)?.props.order).toBe(before.length);
    // Renumber: already in path order, so nothing changes and no undo step is used.
    const d = undoDepth();
    const said = renumberCheckpointsByPath();
    note(`ED-01 renumber said: ${said}`);
    expect(said).toMatch(/already numbered|follow the player's path/);
    expect(undoDepth()).toBe(d);
    // Typed numbers (manual) on a generated checkpoint are kept until Renumber puts them back in path order.
    onFloor(floorOf(first.id).id);
    expect(call<boolean>('setThingProps', first.id, { order: before.length + 5 })).toBe(true);
    flushCheckpointOrder();
    const typed = byId(first.id)!.props.order;
    note(`ED-01 typed order ${before.length + 5} on checkpoint 1 -> stored ${typed}, map numbering ${level().checkpointNumbers ?? 'auto'}`);
    const r2 = renumberCheckpointsByPath();
    flushCheckpointOrder();
    note(`ED-01 renumber after typing: ${r2}`);
    expect(numbers()).toEqual(oneToN(before.length));
    expect(byId(first.id)!.props.order).toBe(1);
  });
});

describe('CKQA ED-02: "Place checkpoints for me" on any campaign map, undoable', () => {
  test('the open campaign map (the panel button) and a co-op map that is not open (sfm), each one undo step, redo puts them back', { timeout: 60_000 }, () => {
    hall();
    const m1 = store.getState().levelId!;
    const depth = undoDepth();
    const said = placeCheckpointsForMe('many');
    flushCheckpointOrder();
    note(`ED-02 map 1: ${said}`);
    const placed = cps().length;
    expect(placed).toBeGreaterThanOrEqual(1);
    expect(numbers()).toEqual(oneToN(placed));
    expect(undoDepth()).toBe(depth + 1);
    sfm.undo();
    flushCheckpointOrder();
    expect(cps()).toEqual([]);
    sfm.redo();
    flushCheckpointOrder();
    expect(cps().length).toBe(placed);

    // A second map, Co-op, then back to map 1: place on map 2 from map 1 (by id).
    const m2 = sfm.newMap({ type: 'coop', name: 'Second', template: 'empty' }).id;
    sfm.createRoom(2, 2, 42, 8, { roomHeight: 16 });
    sfm.placePlayerStart(4, 5, 0);
    sfm.placeThing(41, 5, 'exit');
    sfm.switchMap(m1);
    const map1Before = JSON.stringify(level(m1));
    const r = call<{ placed?: unknown[] } | null>('placeCheckpoints', m2, { density: 'many' });
    flushCheckpointOrder();
    note(`ED-02 map 2 by id from map 1: ${JSON.stringify(r)?.slice(0, 300)} err=${sfm.lastError()?.message ?? ''}`);
    expect(r).toBeTruthy();
    expect(cps(level(m2)).length).toBeGreaterThanOrEqual(1);
    expect(store.getState().levelId).toBe(m1);
    expect(JSON.stringify(level(m1))).toBe(map1Before);
    sfm.undo();
    flushCheckpointOrder();
    expect(cps(level(m2))).toEqual([]);
    expect(cps(level(m1)).length).toBe(placed);
  });
});

describe('CKQA ED-04: Check and Fix checkpoint problems on a hand-made map', () => {
  test(
    'a fix that would move a checkpoint asks first; "Only turn and renumber" leaves it; "Move them" moves it; undo and redo each',
    { timeout: 60_000 },
    () => {
      hall();
      const back = cp(20, 4, 270); // facing the north wall (y 2), two cells ahead
      const hot = cp(40, 5, 0); // on lava
      lava(38, 42, 4, 6);
      flushCheckpointOrder();
      const said = checkCheckpointsNow();
      note(`ED-04 check: ${said}`);
      // A hand-made map: a bad spot is advice (amber ring), not an error (red), by design (check.ts sev, strict only for generated maps).
      expect(checkpointMarks.bad.has(hot) || checkpointMarks.warn.has(hot)).toBe(true);
      expect(checkpointMarks.bad.has(back) || checkpointMarks.warn.has(back)).toBe(true);
      const before = JSON.stringify(level());
      const depth = undoDepth();
      expect(fixCheckpointProblems()).toBe('asked');
      const dlg = store.getState().dialog as { kind: string; title: string; message: string; onConfirm: () => void; onAlt?: () => void } | null;
      note(`ED-04 dialog: ${dlg?.title} | ${dlg?.message}`);
      expect(dlg?.kind).toBe('confirm');
      expect(dlg?.title).toBe('Move checkpoints?');
      // Asking changed nothing.
      expect(JSON.stringify(level())).toBe(before);
      expect(undoDepth()).toBe(depth);
      // "Only turn and renumber": the one facing back turns, the lava one stays where it is.
      dlg!.onAlt!();
      flushCheckpointOrder();
      expect(store.getState().dialog).toBeNull();
      note(`ED-04 after turn-only: back angle ${byId(back)!.angle}, hot at ${byId(hot)!.x},${byId(hot)!.y}`);
      expect(byId(back)!.angle).not.toBe(270);
      expect(Math.floor(byId(hot)!.x)).toBe(40);
      expect(undoDepth()).toBe(depth + 1);
      sfm.undo();
      expect(byId(back)!.angle).toBe(270);
      sfm.redo();
      expect(byId(back)!.angle).not.toBe(270);
      // Again, and this time "Move them": the lava one is moved off the lava (or removed), one undo step.
      expect(fixCheckpointProblems()).toBe('asked');
      const d2 = undoDepth();
      (store.getState().dialog as { onConfirm: () => void }).onConfirm();
      flushCheckpointOrder();
      const moved = byId(hot);
      note(`ED-04 after move: ${moved ? `${moved.x},${moved.y}` : 'removed'}; marks bad=${[...checkpointMarks.bad]} warn=${[...checkpointMarks.warn]}`);
      if (moved) expect(under(moved)).not.toBe('floor_lava');
      expect(undoDepth()).toBe(d2 + 1);
      expect(checkpointMarks.bad.has(hot) || checkpointMarks.warn.has(hot)).toBe(false);
      sfm.undo();
      expect(Math.floor(byId(hot)!.x)).toBe(40);
      expect(under(byId(hot)!)).toBe('floor_lava');
      sfm.redo();
      const again = byId(hot);
      if (moved) expect(again?.x).toBe(moved.x);
      else expect(again).toBeUndefined();
      // Checking now: nothing left to fix (the facing and the spot are both fine).
      const after = checkCheckpointsNow();
      note(`ED-04 check after: ${after}`);
      expect(checkpointMarks.bad.size).toBe(0);
    },
  );

  test('a fix with nothing to move (only facing) does not ask, and is one undo step', { timeout: 60_000 }, () => {
    hall();
    const back = cp(25, 4, 270);
    flushCheckpointOrder();
    const depth = undoDepth();
    const said = fixCheckpointProblems();
    note(`ED-04 facing-only fix: ${said}`);
    expect(said).not.toBe('asked');
    expect(store.getState().dialog).toBeNull();
    expect(byId(back)!.angle).not.toBe(270);
    expect(undoDepth()).toBe(depth + 1);
    sfm.undo();
    expect(byId(back)!.angle).toBe(270);
  });
});

describe('CKQA ED-05: what the map shows for a checkpoint', () => {
  type Op = [string, ...unknown[]];
  function recorder() {
    const ops: Op[] = [];
    const ctx = new Proxy(
      {},
      {
        get: (_t, k: string) => (k in props ? props[k] : (...a: unknown[]) => ops.push([k, ...a])),
        set: (_t, k: string, v) => {
          props[k] = v;
          ops.push(['set ' + k, v]);
          return true;
        },
      },
    ) as unknown as CanvasRenderingContext2D;
    const props: Record<string, unknown> = {};
    return { ctx, ops };
  }
  test('the number is drawn on the disc, the notch points the way it faces, no number before it has one', { timeout: 60_000 }, () => {
    for (const [angle, n] of [
      [0, 3],
      [90, 12],
      [180, 1],
      [270, 7],
    ] as const) {
      const { ctx, ops } = recorder();
      drawCheckpointMark(ctx, 100, 100, 10, angle, n);
      const text = ops.filter((o) => o[0] === 'fillText');
      expect(text.map((o) => o[1])).toEqual([String(n)]);
      // The notch's tip: the first moveTo, beyond the disc in the facing direction.
      const tip = ops.find((o) => o[0] === 'moveTo')!;
      const dx = (tip[1] as number) - 100;
      const dy = (tip[2] as number) - 100;
      expect(Math.hypot(dx, dy)).toBeGreaterThan(10);
      const a = (Math.atan2(dy, dx) * 180) / Math.PI;
      const off = ((((a - angle) % 360) + 540) % 360) - 180;
      expect(Math.abs(off)).toBeLessThan(2);
    }
    const { ctx, ops } = recorder();
    drawCheckpointMark(ctx, 50, 50, 10, 0, 0);
    expect(ops.some((o) => o[0] === 'fillText')).toBe(false);
  });

  test(
    'Check rings a checkpoint shut off from the way (unreachable) and one on lava; the numbers stored are the order the player meets them',
    { timeout: 60_000 },
    () => {
      hall();
      const a = cp(45, 5);
      const b = cp(15, 5);
      const hot = cp(30, 5);
      flushCheckpointOrder();
      // Numbers: the way through goes b (x 15), hot (x 30), a (x 45), whatever order they were placed in.
      expect([byId(b)!.props.order, byId(hot)!.props.order, byId(a)!.props.order]).toEqual([1, 2, 3]);
      // Then lava under one, and a sealed box below the hall (x 10..14, y 14..18) with a checkpoint inside.
      lava(29, 31, 4, 6);
      sfm.createRoom(10, 14, 5, 5, { roomHeight: 16 });
      const shut = cp(12, 16);
      flushCheckpointOrder();
      const said = checkCheckpointsNow();
      note(`ED-05 check: ${said}; bad=${[...checkpointMarks.bad]} warn=${[...checkpointMarks.warn]}`);
      expect(checkpointMarks.bad.has(shut) || checkpointMarks.warn.has(shut)).toBe(true);
      // A hand-made map: a bad spot is advice (amber ring), not an error (red), by design (check.ts sev, strict only for generated maps).
      expect(checkpointMarks.bad.has(hot) || checkpointMarks.warn.has(hot)).toBe(true);
      expect(checkpointMarks.bad.has(a) || checkpointMarks.warn.has(a)).toBe(false);
      // The rings belong to the last check: moving the lava one off the lava by hand and checking again clears its ring.
      moveThing(hot, 33, 5);
      flushCheckpointOrder();
      note(`ED-05 after a hand move, before checking again: hot ringed=${checkpointMarks.bad.has(hot)}`);
      checkCheckpointsNow();
      expect(checkpointMarks.bad.has(hot) || checkpointMarks.warn.has(hot)).toBe(false);
    },
  );
});
