/**
 * Stairs changed after they are built (the owner's spec 7, §13: turned 90°, moved, made wider or narrower,
 * longer or shorter, or made to go to another height or the floor above). Each change is the old staircase
 * taken away (its heights, the opening it cut in the floor above, its number) and built again with the new
 * values by buildStairs, as one change: nothing of the old staircase is left behind, and the staircase keeps
 * its number. A change that would not fit (a wall, a door, other stairs or floor at another height in the
 * way, off the map, too steep to climb) is refused with a plain reason, and nothing changes.
 */
import { replaceFloor } from './maps';
import { cellAt, updateCells, type StairsOptions } from './ops';
import { buildStairs, capUnderFloorAbove, findStairs, floorStairs, removeStairs, stairCell, stairsTooLow, stairsUpTo, type StairRun } from './stairs';
import { MAX_STEP_UP, OPEN, PLAYER_HEIGHT, type CellPos, type Floor, type Level } from './types';

/** A staircase as the editor changes it: one straight run climbing from its foot. */
export interface StairsShape {
  /** The bottom stair, on the middle lane (where a Stairs drag starts). */
  foot: CellPos;
  axis: 'x' | 'y';
  /** 1: climbs towards +x (+y); -1: towards -x (-y). */
  climb: 1 | -1;
  /** Lanes side by side (1 to 4). */
  width: number;
  /** Stairs, one per cell along the run. */
  length: number;
  /** The floor height they start from, and the height of the top stair. */
  base: number;
  top: number;
}

export type StairsChange =
  | { turn: 1 | -1 | 2 } // 1: a quarter turn clockwise (seen from above, north up), -1: anticlockwise, 2: a half turn (stacked stairs turned around)
  | { width: number }
  | { length: number }
  | { top: number | 'above' }
  | { move: CellPos };

export const MAX_STAIRS_WIDTH = 4;

/** The first lane's offset from the foot, across the run (as planStairs lays lanes out). */
const firstLane = (width: number) => -Math.floor((width - 1) / 2);

/** The staircase's shape, or null when it is not one straight, even run (a crossing, a run of uneven width). */
export function stairsShape(level: Level, f: number, run: StairRun): StairsShape | null {
  const floor = level.floors[f];
  if (!floor || run.rows.length < 1) return null;
  const width = run.rows[0].length;
  if (width < 1 || width > MAX_STAIRS_WIDTH || run.over.length || run.rows.some((r) => r.length !== width)) return null;
  const W = floor.width;
  const across = (i: number) => (run.axis === 'x' ? Math.floor(i / W) : i % W);
  const along = (i: number) => (run.axis === 'x' ? i % W : Math.floor(i / W));
  const low = Math.min(...run.rows[0].map(across));
  const mid = low - firstLane(width);
  const at = along(run.rows[0][0]);
  const foot = run.axis === 'x' ? { x: at, y: mid } : { x: mid, y: at };
  // A top stair level with the floor it leads onto is still one of theirs (in cells, not in rows): counted, or moved
  // and turned stairs would lose it and end a stair short (STAIR-9).
  const inRows = new Set(run.rows.flat());
  const past = along(run.rows[run.rows.length - 1][0]) + run.climb;
  const topRow = run.cells.filter((i) => !inRows.has(i) && along(i) === past);
  const last = topRow.length === width ? topRow[0] : run.rows[run.rows.length - 1][0];
  const top = floor.cells[last].floorHeight;
  const length = run.rows.length + (last === topRow[0] ? 1 : 0);
  return { foot, axis: run.axis, climb: run.climb, width, length, base: run.base, top };
}

/**
 * The stair a staircase stands on when it is stacked on another staircase (the editor's Stairs drag from a stair):
 * the cell before one of its bottom stairs is a stair of another staircase, a step or two lower and higher than the
 * floor the staircase goes back to. Null for every other staircase.
 */
export function stackedOn(floor: Floor, run: StairRun): CellPos | null {
  for (const first of run.rows[0] ?? []) {
    const at = behind(floor, run, first);
    const low = cellAt(floor, at.x, at.y);
    const bottom = floor.cells[first].floorHeight;
    if (!stairCell(low) || low.floorHeight <= run.base || bottom - low.floorHeight < 1 || bottom - low.floorHeight > MAX_STEP_UP) continue;
    const other = findStairs(floor, at);
    if (other && !other.cells.includes(first)) return at;
  }
  return null;
}

/** The cell before the bottom stair `first` of `run`, back along its climb. */
function behind(floor: Floor, run: StairRun, first: number): CellPos {
  return {
    x: (first % floor.width) - (run.axis === 'x' ? run.climb : 0),
    y: Math.floor(first / floor.width) - (run.axis === 'y' ? run.climb : 0),
  };
}

/**
 * Stairs stacked on the cells `cells` of `before` (stairs changed or removed) that `after` leaves with no way onto
 * them: no cell before their bottom stairs a step or two lower any more. Their bottom stairs, for the editor to say so.
 */
export function strandedBy(before: Floor, after: Floor, cells: Iterable<number>): CellPos[] {
  const mine = new Set(cells);
  const out: CellPos[] = [];
  for (const r of floorStairs(before).runs) {
    const on = stackedOn(before, r);
    if (!on || !mine.has(on.y * before.width + on.x)) continue;
    const first = r.rows[0][0];
    const pos = { x: first % before.width, y: Math.floor(first / before.width) };
    const now = findStairs(after, pos);
    const reached = now?.rows[0].some((i) => {
      const at = behind(after, now, i);
      const c = cellAt(after, at.x, at.y);
      return stairCell(c) && after.cells[i].floorHeight - c.floorHeight <= MAX_STEP_UP;
    });
    if (!reached) out.push(pos);
  }
  return out;
}

/** The cells a shape covers, from the bottom stair to the top one, lane by lane. */
export function shapeCells(s: StairsShape): CellPos[] {
  const out: CellPos[] = [];
  for (let r = 0; r < s.length; r++)
    for (let k = 0; k < s.width; k++) {
      const o = firstLane(s.width) + k;
      out.push(s.axis === 'x' ? { x: s.foot.x + r * s.climb, y: s.foot.y + o } : { x: s.foot.x + o, y: s.foot.y + r * s.climb });
    }
  return out;
}

/** The fewest and most stairs for a climb: never steeper than a player can climb, every stair a step up. */
export function lengthRange(climb: number): { least: number; most: number } {
  const rise = Math.max(1, climb);
  return { least: Math.ceil(rise / MAX_STEP_UP), most: rise };
}

const COMPASS: Record<string, string> = { '1,0': 'east', '-1,0': 'west', '0,1': 'south', '0,-1': 'north' };
const dirOf = (s: StairsShape) => (s.axis === 'x' ? { x: s.climb, y: 0 } : { x: 0, y: s.climb });
export const climbsToward = (s: StairsShape): string => COMPASS[`${dirOf(s).x},${dirOf(s).y}`];
/** A direction turned a quarter clockwise (1), anticlockwise (-1) or half (2), seen from above, north up. */
const rotate = (v: CellPos, q: 1 | -1 | 2): CellPos => (q === 2 ? { x: -v.x, y: -v.y } : q > 0 ? { x: -v.y, y: v.x } : { x: v.y, y: -v.x });

/** Stairs stacked on the stair `about` turned about it: their bottom stairs stay beside it, as a drag from it lays them. */
function turnedAbout(s: StairsShape, about: CellPos, q: 1 | -1 | 2): StairsShape {
  const d = rotate(dirOf(s), q);
  const axis = d.x ? 'x' : 'y';
  const row = shapeCells({ ...s, length: 1 }).map((p) => {
    const r = rotate({ x: p.x - about.x, y: p.y - about.y }, q);
    return { x: about.x + r.x, y: about.y + r.y };
  });
  const mid = Math.min(...row.map((p) => (axis === 'x' ? p.y : p.x))) - firstLane(s.width);
  const along = axis === 'x' ? row[0].x : row[0].y;
  return { ...s, axis, climb: (d.x || d.y) as 1 | -1, foot: axis === 'x' ? { x: along, y: mid } : { x: mid, y: along } };
}

/** Lanes moved across so that the stair `on` stays before one of the bottom stairs (stacked stairs made narrower). */
function keepOn(s: StairsShape, on: CellPos): StairsShape {
  const low = firstLane(s.width);
  const across = s.axis === 'x' ? 'y' : 'x';
  const mid = Math.min(Math.max(s.foot[across], on[across] - low - s.width + 1), on[across] - low);
  return { ...s, foot: { ...s.foot, [across]: mid } };
}

/**
 * What a shape's bottom stairs would stand on in `floor` (the stairs being changed already taken away): a stair of
 * other stairs (or raised floor) right before them, higher than the floor under them; `prefer` (the stair they stood
 * on, moved with them) first, else the highest. Null where nothing raised is there: they start from the floor.
 */
function standsOn(floor: Floor, s: StairsShape, prefer: CellPos): { at: CellPos; height: number } | null {
  const d = dirOf(s);
  let best: { at: CellPos; height: number } | null = null;
  for (const p of shapeCells({ ...s, length: 1 })) {
    const at = { x: p.x - d.x, y: p.y - d.y };
    const c = cellAt(floor, at.x, at.y);
    if (!stairCell(c) || c.floorHeight <= s.base) continue;
    if (at.x === prefer.x && at.y === prefer.y) return { at, height: c.floorHeight };
    if (!best || c.floorHeight > best.height) best = { at, height: c.floorHeight };
  }
  return best;
}

export type StairsResult =
  { ok: true; level: Level; shape: StairsShape; cells: CellPos[]; text: string } | { ok: false; why: string; shape: StairsShape | null; cells: CellPos[] };

/**
 * The staircase `run` on floor f changed as asked. `wall`: the texture for any wall built beside the new
 * stairs (as the Stairs tool builds them).
 */
export function changeStairs(level: Level, f: number, run: StairRun, change: StairsChange, wall: string): StairsResult {
  const was = stairsShape(level, f, run);
  if (!was)
    return {
      ok: false,
      why: 'These stairs are not one straight staircase (they cross other stairs, or their lanes differ): remove them and draw them again to change them.',
      shape: null,
      cells: [],
    };
  const floor = level.floors[f];
  const above = level.floors[f + 1];
  const rise = above ? above.elevation - floor.elevation : null;
  // Stacked on other stairs (STAIRS-2): they start from the stair they stand on (`start`), not from the floor round
  // them (was.base, still the floor under them). Turned, they turn about that stair; changed, they stand on the stair
  // before their bottom stairs as a Stairs drag from it lays them, or start from the floor where none is (below).
  // Stairs high over the floor round them with no stair under them (left with no way onto them when the stair they stood
  // on was changed or removed, or built from raised floor) count as standing on the cell before their bottom stair.
  const stacked = stackedOn(floor, run);
  const bottom = floor.cells[run.rows[0][0]].floorHeight;
  const lost = !stacked && bottom - was.base > MAX_STEP_UP;
  const under = stacked ?? (lost ? { x: was.foot.x - dirOf(was).x, y: was.foot.y - dirOf(was).y } : null);
  const back = under && cellAt(floor, under.x, under.y);
  const start =
    back && (stacked || (stairCell(back) && bottom - back.floorHeight >= 1 && bottom - back.floorHeight <= MAX_STEP_UP))
      ? back.floorHeight
      : lost
        ? bottom - 1
        : was.base;
  // Taken away first: the new stairs may use the old ones' cells.
  const cleared = clearStairs(level, f, run);
  let s: StairsShape = { ...was };
  let text = '';
  if ('turn' in change) {
    const n = rotate(dirOf(was), change.turn);
    s = under ? turnedAbout(was, under, change.turn) : { ...s, axis: n.x ? 'x' : 'y', climb: (n.x || n.y) as 1 | -1 };
    text = change.turn === 2 ? 'Turn stairs around' : `Turn stairs ${change.turn > 0 ? 'right' : 'left'}`;
  } else if ('width' in change) {
    if (change.width < 1) return refuse('Stairs are at least one cell wide.', s);
    if (change.width > MAX_STAIRS_WIDTH) return refuse(`Stairs are at most ${MAX_STAIRS_WIDTH} cells wide.`, s);
    s = { ...s, width: change.width };
    if (under) s = keepOn(s, under);
    text = change.width > was.width ? 'Widen stairs' : 'Narrow stairs';
  } else if ('length' in change) {
    const { least, most } = lengthRange(was.top - start);
    if (change.length < least) return refuse(`Shorter would be too steep to climb: a climb of ${was.top - start} needs at least ${least} stairs.`, s);
    if (change.length > most) return refuse(`Longer would leave stairs with no step up: a climb of ${was.top - start} has at most ${most} stairs.`, s);
    s = { ...s, length: change.length };
    text = change.length > was.length ? 'Lengthen stairs' : 'Shorten stairs';
  } else if ('top' in change) {
    let top: number;
    if (change.top === 'above') {
      const b = shapeCells({ ...s, width: 1 }).at(-1)!;
      const up = above ? stairsUpTo(cleared, f, s.foot, b) : undefined;
      if (up === undefined)
        return refuse(above ? `${above.name} has no floor over the top of these stairs to step onto.` : 'There is no floor above this one.', s);
      top = up;
    } else top = change.top;
    if (top <= start) return refuse(`The top must be higher than where the stairs start (height ${start}).`, s);
    const { least, most } = lengthRange(top - start);
    s = { ...s, top, length: Math.max(least, Math.min(most, was.length)) };
    text = 'Change where stairs go';
  } else {
    s = { ...s, foot: { x: was.foot.x + change.move.x, y: was.foot.y + change.move.y } };
    text = 'Move stairs';
  }
  let from: number | undefined;
  if (under) {
    // What they stand on now (moved, the stair beside the one they stood on, or another): the same top, reached in as
    // many stairs as they have where that still climbs evenly, else in the fewest or most that do. Nothing there: moved,
    // they start from the floor; left with no way onto them and changed where they are, they stay as high as they were.
    const moved = 'move' in change ? { x: under.x + change.move.x, y: under.y + change.move.y } : under;
    const on = standsOn(cleared.floors[f], s, moved);
    if (on && s.top <= on.height)
      return refuse(`The stairs at ${on.at.x}, ${on.at.y} they would stand on are at height ${on.height}, as high as their top (${s.top}).`, s);
    from = on ? on.height : lost && !('move' in change) ? start : undefined;
    const { least, most } = lengthRange(s.top - (from ?? s.base));
    s = { ...s, length: Math.max(least, Math.min(most, s.length)) };
  }
  const cells = shapeCells(s);
  const target = cleared.floors[f];
  for (const p of cells) {
    const c = cellAt(target, p.x, p.y);
    const at = `${p.x}, ${p.y}`;
    if (!c) return refuse('That would run off the map.', s, cells);
    if (c.kind === 'wall') return refuse(`A wall is in the way at ${at}.`, s, cells);
    if (c.kind !== 'floor') return refuse(`That would run out of the room, into empty space at ${at}.`, s, cells);
    if (c.door) return refuse(`A door is in the way at ${at}.`, s, cells);
    if (c.window) return refuse(`A window is in the way at ${at}.`, s, cells);
    if (c.lift) return refuse(`A lift is in the way at ${at}.`, s, cells);
    if (c.floor === OPEN) return refuse(`An opening in the floor is in the way at ${at}.`, s, cells);
    if (c.stairs || !stairCell(c)) return refuse(`Other stairs are in the way at ${at}.`, s, cells);
    if (c.floorHeight !== was.base) return refuse(`The floor at ${at} is at height ${c.floorHeight}, not ${was.base} where the stairs start.`, s, cells);
  }
  const first = floor.cells[run.rows[0][0]];
  const opts: StairsOptions = {
    width: s.width,
    stepHeight: 1,
    direction: 'up',
    floor: first.floor,
    ceiling: first.ceiling,
    wall,
    step: first.wall,
    meet: true,
    upTo: s.top,
    ...(from === undefined ? {} : { from }),
  };
  const end = cells[(s.length - 1) * s.width - firstLane(s.width)];
  const built = buildStairs(cleared, f, s.foot, end, opts);
  const plan = built.plan;
  if (plan.startHeight !== (from ?? was.base))
    return refuse(`The floor behind the bottom stair is at height ${plan.startHeight}: the stairs would start from there.`, s, cells);
  if (plan.endHeight !== s.top)
    return refuse(`Past the top stair the floor is at height ${plan.endHeight}: stairs there have to end at that height.`, s, cells);
  if (plan.needs || plan.cells.length !== cells.length) return refuse('The stairs would not fit there.', s, cells);
  let next = built.level;
  // The floor above is opened only for stairs that climb up into it (as a drag up to it does).
  if (above && rise !== null && s.top + PLAYER_HEIGHT <= rise) {
    next = replaceFloor(next, cleared.floors[f + 1]);
    // Under its solid floor the stairs' ceilings stop at it (as stairs dragged there do), and a player has to fit.
    const low = stairsTooLow(cleared, f, plan);
    if (low.length) return refuse(`Not enough headroom under ${above.name} at ${low[0].x}, ${low[0].y}: a player would not fit there.`, s, cells);
    next = capUnderFloorAbove(cleared, next, f, plan.cells);
  }
  // The staircase keeps its number.
  const number = floor.cells[run.rows[0][0]].stairs ?? 0;
  const made = next.floors[f];
  const mark = cellAt(made, s.foot.x, s.foot.y)?.stairs ?? 0;
  if (number && mark && mark !== number) {
    const own = made.cells.flatMap((c, i) => (c.stairs === mark ? [i] : []));
    next = replaceFloor(
      next,
      updateCells(made, own, (c) => ({ ...c, stairs: number })),
    );
  }
  return { ok: true, level: next, shape: s, cells, text };

  function refuse(why: string, shape: StairsShape, at: CellPos[] = shapeCells(shape)): StairsResult {
    return { ok: false, why, shape, cells: at };
  }
}

/**
 * The staircase taken away (removeStairs: plain floor at the height they start from, the opening above
 * closed), and its cells given back the wall texture of the floor round them (the stairs' risers had their own).
 */
function clearStairs(level: Level, f: number, run: StairRun): Level {
  const floor = level.floors[f];
  const W = floor.width;
  const mine = new Set([...run.cells, ...run.over]);
  const round = new Map<string, number>();
  for (const i of run.cells) {
    const x = i % W;
    const y = (i - x) / W;
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      const n = cellAt(floor, x + dx, y + dy);
      if (!n || n.kind !== 'floor' || n.stairs || mine.has((y + dy) * W + x + dx)) continue;
      round.set(n.wall, (round.get(n.wall) ?? 0) + 1);
    }
  }
  const out = removeStairs(level, f, run);
  const plain = [...round].sort((a, b) => b[1] - a[1])[0]?.[0];
  const flat = plain ? updateCells(out.floors[f], run.cells, (c) => (c.stairs ? c : { ...c, wall: plain })) : out.floors[f];
  // Level floor drawn with them (a drag longer than the climb) still carries their number: it goes too.
  const number = floor.cells[run.rows[0][0]].stairs ?? 0;
  const left = number ? flat.cells.flatMap((c, i) => (c.stairs === number ? [i] : [])) : [];
  const done = left.length ? updateCells(flat, left, ({ stairs: _s, ...c }) => c) : flat;
  return done === out.floors[f] ? out : replaceFloor(out, done);
}
