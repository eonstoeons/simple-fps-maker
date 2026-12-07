/** Checkpoints: numbered 1..N per map, in placement order, across floors; only a higher number takes over in the game. */
import { describe, expect, it } from 'vitest';
import { checkpointWins, checkpointsOf, numberCheckpoints, storedOrder } from './checkpoints';
import { copyArea, pasteArea } from './clip';
import { createLevel, createProject } from './defaults';
import { addFloor, duplicateFloor, editFloor, setMapPlayerStart } from './maps';
import { normalizeProject } from './normalize';
import { createRoom, placeThing, removeThings, setThingProps } from './ops';
import type { Floor, Level } from './types';
import { validateLevel } from './validate';

const tex = { wall: 'wall_concrete', floor: 'floor_concrete', ceiling: 'ceil_panels' };

/** An edit as the editor makes it: the change, then the numbering (store.ts replaceLevel). */
const edit = (l: Level, fn: (l: Level) => Level) => numberCheckpoints(fn(l), l);
const onFloor = (l: Level, i: number, fn: (f: Floor) => Floor) => edit(l, (m) => editFloor(m, m.floors[i].id, fn));
const place = (l: Level, x: number, y: number, floor = 0, id?: string) => onFloor(l, floor, (f) => placeThing(f, 'checkpoint', { x, y }, 0, id));
/** Number of each checkpoint by its x (all on different columns in these tests). */
const byX = (l: Level) => Object.fromEntries(checkpointsOf(l).map((c) => [Math.floor(c.thing.x), storedOrder(c.thing)]));

/** A 20 × 8 map with one room (inside x 1..10, y 1..6) and the player start at 1, 1. */
function room(): Level {
  const base = createLevel('t', 20, 8);
  const l = editFloor(base, base.floors[0].id, (f) => createRoom(f, { x: 0, y: 0, w: 12, h: 8 }, tex));
  return setMapPlayerStart(l, l.floors[0].id, { x: 1, y: 1 });
}

describe('checkpoint numbers', () => {
  it('go 1, 2, 3 in the order they are placed', () => {
    let l = room();
    l = place(l, 8, 3);
    l = place(l, 3, 3);
    l = place(l, 5, 3);
    expect(byX(l)).toEqual({ 8: 1, 3: 2, 5: 3 });
  });

  it('close the gap when one is deleted, in the same change', () => {
    let l = room();
    for (const x of [2, 4, 6, 8]) l = place(l, x, 3);
    const second = checkpointsOf(l)[1].thing.id;
    l = onFloor(l, 0, (f) => removeThings(f, [second]));
    expect(byX(l)).toEqual({ 2: 1, 6: 2, 8: 3 });
    // A new one after that is the next number.
    l = place(l, 10, 3);
    expect(byX(l)[10]).toBe(4);
  });

  it('move the others to make room when one is given another number', () => {
    let l = room();
    for (const x of [2, 4, 6, 8]) l = place(l, x, 3);
    const fourth = checkpointsOf(l)[3].thing.id;
    l = onFloor(l, 0, (f) => setThingProps(f, fourth, { order: 2 }));
    expect(byX(l)).toEqual({ 2: 1, 8: 2, 4: 3, 6: 4 });
    // Back down to the end; a number past the end means the end.
    const first = checkpointsOf(l)[0].thing.id;
    l = onFloor(l, 0, (f) => setThingProps(f, first, { order: 99 }));
    expect(byX(l)).toEqual({ 8: 1, 4: 2, 6: 3, 2: 4 });
  });

  it('give a pasted copy the next free number', () => {
    let l = room();
    l = place(l, 2, 3);
    l = place(l, 4, 3);
    const f = l.floors[0];
    const first = f.things.find((t) => t.type === 'checkpoint' && t.x === 2.5)!;
    const clip = copyArea(f, [], [first.id])!;
    expect(clip).not.toBeNull();
    l = onFloor(l, 0, (fl) => pasteArea(fl, clip, { x: 9, y: 5 }).floor);
    expect(checkpointsOf(l)).toHaveLength(3);
    expect(byX(l)).toEqual({ 2: 1, 4: 2, 9: 3 });
  });

  it('count across all the floors of the map, and a duplicated floor brings the next numbers', () => {
    let l = room();
    l = place(l, 2, 3);
    const up = addFloor(l, 'top');
    l = edit(l, () => up.level);
    l = editFloor(l, l.floors[1].id, (f) => createRoom(f, { x: 0, y: 0, w: 12, h: 8 }, tex));
    l = place(l, 6, 3, 1);
    l = place(l, 4, 3, 0);
    expect(checkpointsOf(l).map((c) => [c.floor, storedOrder(c.thing)])).toEqual([
      [0, 1],
      [1, 2],
      [0, 3],
    ]);
    l = edit(l, (m) => duplicateFloor(m, m.floors[1].id).level);
    expect(checkpointsOf(l).map((c) => storedOrder(c.thing))).toEqual([1, 2, 3, 4]);
  });

  it('stay the same object when nothing about them changed', () => {
    let l = room();
    l = place(l, 2, 3);
    expect(numberCheckpoints(l, l)).toBe(l);
    expect(numberCheckpoints(l)).toBe(l);
    const noCheckpoints = room();
    expect(numberCheckpoints(noCheckpoints)).toBe(noCheckpoints);
  });

  it('placing one again on its own spot keeps its number', () => {
    let l = room();
    for (const x of [2, 4, 6]) l = place(l, x, 3);
    // placeThing with other settings replaces it and keeps its id, without its number.
    l = onFloor(l, 0, (f) => placeThing(f, 'checkpoint', { x: 4, y: 3 }, 90, undefined, { hidden: true }));
    expect(byX(l)).toEqual({ 2: 1, 4: 2, 6: 3 });
  });

  it('old projects: none stay none; numbers missing or repeated in a file are tidied on opening', () => {
    const p = createProject('Old');
    const plain = normalizeProject(JSON.parse(JSON.stringify(p)));
    expect(plain.project.levels[0].floors.every((f) => f.things.every((t) => t.type !== 'checkpoint'))).toBe(true);

    let l = room();
    for (const x of [2, 4, 6]) l = place(l, x, 3);
    const raw = JSON.parse(JSON.stringify({ ...p, levels: [l] }));
    const things = raw.levels[0].floors[0].things as { type: string; x: number; props: Record<string, unknown> }[];
    const cps = things.filter((t) => t.type === 'checkpoint');
    cps[0].props.order = 5;
    cps[1].props.order = 5;
    delete cps[2].props.order;
    const opened = normalizeProject(raw).project.levels[0];
    expect(byX(opened)).toEqual({ 2: 1, 4: 2, 6: 3 });
  });
});

describe('reaching checkpoints in the game', () => {
  it('only a higher number takes over: going back past an earlier one changes nothing', () => {
    let current = 0;
    for (const n of [1, 2, 1, 3, 2, 3]) if (checkpointWins(n, current)) current = n;
    expect(current).toBe(3);
    expect(checkpointWins(1, 0)).toBe(true);
    expect(checkpointWins(2, 2)).toBe(false);
    expect(checkpointWins(1, 2)).toBe(false);
    // Skipping one is fine: 3 after 1.
    expect(checkpointWins(3, 1)).toBe(true);
  });
});

describe('map check', () => {
  const ids = (l: Level) => validateLevel(l, () => true).map((p) => p.id.split(':')[0]);
  it('warns about a checkpoint on the player start and one that cannot be reached', () => {
    let l = room();
    l = place(l, 1, 1);
    expect(ids(l)).toContain('checkpoint-at-start');
    // A closed-off room the player cannot walk to.
    l = editFloor(l, l.floors[0].id, (f) => createRoom(f, { x: 14, y: 0, w: 6, h: 8 }, tex));
    l = place(l, 16, 4);
    expect(ids(l)).toContain('checkpoint-unreachable');
    const fine = place(room(), 5, 3);
    expect(ids(fine)).not.toContain('checkpoint-unreachable');
    expect(ids(fine)).not.toContain('checkpoint-at-start');
  });
});
