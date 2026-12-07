/** Built stairs changed: turned, moved, wider, longer, to another height; nothing of the old ones is left. */
import { describe, expect, it } from 'vitest';
import { createLevel } from './defaults';
import { addFloor, editFloor, setMapPlayerStart } from './maps';
import { cellAt, createRoom, placeDoor, type StairsOptions } from './ops';
import { buildSpace } from './space';
import { buildStairs, deadEndStairs, findStairs, stairsUpTo } from './stairs';
import { changeStairs, shapeCells, stairsShape, type StairsChange } from './stairsEdit';
import { OPEN, type Floor, type Level } from './types';

const tex = { wall: 'wall_concrete', floor: 'floor_concrete', ceiling: 'ceil_panels' };
const opts: StairsOptions = {
  width: 1,
  stepHeight: 1,
  direction: 'up',
  floor: 'floor_concrete',
  ceiling: 'ceil_panels',
  wall: 'wall_concrete',
  step: 'trim_step',
};
const on = (l: Level, f: number, fn: (fl: Floor) => Floor) => editFloor(l, l.floors[f].id, fn);

/** The same room (inside x 1..20, y 1..12) on the ground and on Floor 2 (10 up), stairs from (3, 11) north to Floor 2. */
function withStairs(): Level {
  let l = addFloor(createLevel('t', 24, 16), 'top', 'Floor 2').level;
  l = on(l, 0, (f) => createRoom(f, { x: 0, y: 0, w: 22, h: 14 }, tex));
  l = on(l, 1, (f) => createRoom(f, { x: 0, y: 0, w: 22, h: 14 }, tex));
  l = setMapPlayerStart(l, l.floors[0].id, { x: 18, y: 11 }, 0);
  const upTo = stairsUpTo(l, 0, { x: 3, y: 11 }, { x: 3, y: 2 });
  return buildStairs(l, 0, { x: 3, y: 11 }, { x: 3, y: 2 }, { ...opts, meet: true, upTo }).level;
}

/** Every trace of stairs on the map: raised cells and numbers on the ground, openings on Floor 2. */
function traces(l: Level) {
  const [g, up] = l.floors;
  const key = (i: number) => `${i % g.width},${Math.floor(i / g.width)}`;
  return {
    raised: g.cells.flatMap((c, i) => (c.kind === 'floor' && c.floorHeight !== 0 ? [key(i)] : [])).sort(),
    numbered: g.cells.flatMap((c, i) => (c.stairs ? [`${key(i)}#${c.stairs}`] : [])).sort(),
    risers: g.cells.flatMap((c, i) => (c.kind === 'floor' && c.wall === 'trim_step' ? [key(i)] : [])).sort(),
    open: up.cells.flatMap((c, i) => (c.kind === 'floor' && c.floor === OPEN ? [key(i)] : [])).sort(),
  };
}
const run = (l: Level, x: number, y: number) => findStairs(l.floors[0], { x, y })!;
function change(l: Level, x: number, y: number, c: StairsChange) {
  const r = changeStairs(l, 0, run(l, x, y), c, 'wall_concrete');
  if (!r.ok) throw new Error(r.why);
  return r;
}

describe('changing built stairs', () => {
  it('reads the shape of stairs built to the floor above', () => {
    const l = withStairs();
    expect(stairsShape(l, 0, run(l, 3, 6))).toEqual({ foot: { x: 3, y: 11 }, axis: 'y', climb: -1, width: 1, length: 10, base: 0, top: 10 });
    expect(traces(l).open.length).toBeGreaterThan(5);
  });

  it('turns them a quarter turn about their foot: only the new stairs and their opening are left, with the same number', () => {
    const l = withStairs();
    const number = cellAt(l.floors[0], 3, 6)!.stairs;
    const r = change(l, 3, 6, { turn: 1 });
    expect(r.shape).toMatchObject({ foot: { x: 3, y: 11 }, axis: 'x', climb: 1, length: 10, top: 10 });
    const t = traces(r.level);
    const want = shapeCells(r.shape).map((p) => `${p.x},${p.y}`);
    expect(t.raised).toEqual([...want].sort());
    expect(t.numbered).toEqual(want.map((k) => `${k}#${number}`).sort());
    expect(t.risers).toEqual([...want].sort());
    // The opening on Floor 2 is over the new stairs only.
    for (const k of t.open) expect(want).toContain(k);
    expect(cellAt(r.level.floors[1], 3, 5)!.floor).toBe('floor_concrete');
    expect(deadEndStairs(r.level, buildSpace(r.level))).toEqual([]);
  });

  it('moves them, makes them wider and narrower, shorter and longer, and sends them to another height and back up', () => {
    let l = withStairs();
    l = change(l, 3, 6, { move: { x: 4, y: 0 } }).level;
    expect(traces(l).raised.every((k) => k.startsWith('7,'))).toBe(true);
    let r = change(l, 7, 6, { width: 3 });
    expect(r.shape.width).toBe(3);
    expect(traces(r.level).raised.length).toBe(30);
    l = change(r.level, 7, 6, { width: 2 }).level;
    expect(traces(l).raised.length).toBe(20);
    r = change(l, 7, 6, { length: 7 });
    expect(r.shape).toMatchObject({ length: 7, top: 10 });
    // Steeper, never more than a player can climb.
    const hs = Array.from({ length: 7 }, (_, k) => cellAt(r.level.floors[0], 7, 11 - k)!.floorHeight);
    expect(hs.at(-1)).toBe(10);
    hs.forEach((h, k) => expect(h - (k ? hs[k - 1] : 0)).toBeLessThanOrEqual(2));
    r = change(r.level, 7, 8, { top: 4 });
    expect(r.shape).toMatchObject({ top: 4, length: 4 });
    // Low stairs no longer open Floor 2.
    expect(traces(r.level).open).toEqual([]);
    r = change(r.level, 7, 9, { top: 'above' });
    expect(r.shape).toMatchObject({ top: 10, length: 5 });
    expect(traces(r.level).open.length).toBeGreaterThan(0);
  });

  it('refuses, with a plain reason, what would not fit, and changes nothing', () => {
    const l = withStairs();
    const why = (c: StairsChange, x = 3, y = 6) => {
      const r = changeStairs(l, 0, run(l, x, y), c, 'wall_concrete');
      return r.ok ? 'changed' : r.why;
    };
    expect(why({ turn: -1 })).toMatch(/^A wall is in the way at 0, 11\.$/);
    expect(why({ move: { x: 0, y: 2 } })).toMatch(/^A wall is in the way at 3, 13\.$/);
    expect(why({ width: 5 })).toMatch(/at most 4 cells wide/);
    expect(why({ width: 0 })).toMatch(/at least one cell wide/);
    expect(why({ length: 4 })).toMatch(/too steep to climb/);
    expect(why({ length: 11 })).toMatch(/no step up/);
    expect(why({ top: 0 })).toMatch(/must be higher/);
    // A door in the way.
    const d = on(l, 0, (f) => placeDoor(f, { x: 6, y: 11 }, { texture: 'door_wood', key: null }));
    expect(changeStairs(d, 0, run(d, 3, 6), { turn: 1 }, 'wall_concrete')).toMatchObject({ ok: false, why: 'A door is in the way at 6, 11.' });
  });
});
