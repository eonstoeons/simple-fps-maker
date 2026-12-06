import { describe, expect, it } from 'vitest';
import { EMPTY_CELL, createLevel } from './defaults';
import { addFloor, editFloor } from './maps';
import { updateCells } from './ops';
import { NO_FLOOR, SPAN_PIT, SPAN_ROOF, SPAN_SKY, SPAN_UNDERSIDE, buildSpace, spanAt } from './space';
import { OPEN, SKY, type Cell, type Level } from './types';

const floorCell = (fh: number, ch: number, more: Partial<Cell> = {}): Cell => ({
  ...EMPTY_CELL,
  kind: 'floor',
  floorHeight: fh,
  ceilingHeight: ch,
  ...more,
});
const wallCell: Cell = { ...EMPTY_CELL, kind: 'wall' };

/** A 8×8 map with `n` floors, where column (1, 1) on each floor is set as given. */
function column(cells: (Cell | null)[]): Level {
  let l = createLevel('t', 8, 8);
  for (let i = 1; i < cells.length; i++) l = addFloor(l, 'top').level;
  cells.forEach((c, f) => {
    if (c) l = editFloor(l, l.floors[f].id, (fl) => updateCells(fl, [1 * 8 + 1], () => c));
  });
  return l;
}

function spans(l: Level) {
  const s = buildSpace(l);
  const c = 1 * 8 + 1;
  const out = [];
  for (let i = s.first[c]; i < s.first[c] + s.count[c]; i++)
    out.push({ b: s.bottom[i], t: s.top[i], floor: s.floorOf[i], ceil: s.ceilOf[i], flags: s.flags[i] });
  return out;
}

describe('space model', () => {
  it('treats a column with nothing built as solid', () => {
    expect(spans(column([null, null]))).toEqual([]);
  });

  it('gives a room a span, with outdoor air above the roof', () => {
    expect(spans(column([floorCell(0, 8)]))).toEqual([
      { b: 0, t: 8, floor: 0, ceil: 0, flags: 0 },
      { b: 10, t: Infinity, floor: 0, ceil: NO_FLOOR, flags: SPAN_SKY | SPAN_ROOF },
    ]);
  });

  it('keeps rooms on top of each other apart when they only touch', () => {
    const s = spans(column([floorCell(0, 10), floorCell(0, 8)]));
    expect(s.map((x) => [x.b, x.t])).toEqual([
      [0, 10],
      [10, 18],
      [20, Infinity],
    ]);
  });

  it('joins boxes that overlap: stairs reaching into the floor above', () => {
    const s = spans(column([floorCell(6, 14), floorCell(0, 8)]));
    expect(s[0]).toMatchObject({ b: 6, t: 18, floor: 0, ceil: 1 });
  });

  it('joins an opening with the room below it', () => {
    const s = spans(column([floorCell(0, 8), floorCell(0, 8, { floor: OPEN })]));
    expect(s[0]).toMatchObject({ b: 0, t: 18, floor: 0, ceil: 1 });
  });

  it('marks an opening with nothing below as a pit', () => {
    const s = spans(column([null, floorCell(0, 8, { floor: OPEN })]));
    expect(s[0].flags & SPAN_PIT).toBe(SPAN_PIT);
  });

  it('lets the sky show until something above caps it', () => {
    expect(spans(column([floorCell(0, 8, { ceiling: SKY })]))[0]).toMatchObject({ b: 0, t: Infinity, flags: SPAN_SKY });
    const capped = spans(column([floorCell(0, 8, { ceiling: SKY }), floorCell(2, 8)]));
    expect(capped[0]).toMatchObject({ b: 0, t: 12, ceil: 1, flags: SPAN_UNDERSIDE });
    const byWall = spans(column([floorCell(0, 8, { ceiling: SKY }), wallCell]));
    expect(byWall[0]).toMatchObject({ b: 0, t: 10, ceil: 1, flags: SPAN_UNDERSIDE });
    expect(byWall[1]).toMatchObject({ b: 20, t: Infinity, flags: SPAN_SKY | SPAN_ROOF });
  });

  it('lets a wall on another floor cut into a tall room', () => {
    expect(spans(column([floorCell(0, 14), wallCell]))[0]).toMatchObject({ b: 0, t: 10 });
  });

  it('finds the span a height is in', () => {
    const l = column([floorCell(0, 8), floorCell(0, 8)]);
    const s = buildSpace(l);
    expect(s.bottom[spanAt(s, 1, 1, 0)]).toBe(0);
    expect(s.bottom[spanAt(s, 1, 1, 10)]).toBe(10);
    expect(s.bottom[spanAt(s, 1, 1, 14)]).toBe(10);
    expect(spanAt(s, 3, 3, 0)).toBe(-1);
  });

  it('makes a wall as tall as the tallest ceiling beside it, so no sky shows above the walls', () => {
    const at = (x: number, y: number) => y * 8 + x;
    const set = (l: Level, i: number, c: Cell) => editFloor(l, l.floors[0].id, (fl) => updateCells(fl, [i], () => c));
    const roofOf = (l: Level, x: number, y: number) => {
      const s = buildSpace(l);
      const c = at(x, y);
      return s.bottom[s.first[c] + s.count[c] - 1];
    };
    // A tall room (ceiling 16; the floor's own band is only 10 high) with a wall on its east side.
    let l = createLevel('t', 8, 8);
    l = set(l, at(2, 2), floorCell(0, 16));
    l = set(l, at(3, 2), wallCell);
    expect(roofOf(l, 3, 2)).toBe(16);
    // A wall with only an ordinary room beside it keeps its normal height.
    l = set(l, at(5, 5), floorCell(0, 8));
    l = set(l, at(5, 6), wallCell);
    expect(roofOf(l, 5, 6)).toBe(10);
  });
});
