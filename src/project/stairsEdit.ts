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
import { buildStairs, capUnderFloorAbove, findStairs, removeStairs, stairCell, stairsTooLow, stairsUpTo, type StairRun } from './stairs';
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
  | { turn: 1 | -1 } // 1: a quarter turn clockwise (seen from above, north up), -1: anticlockwise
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
 * its bottom stair is more than a step above the floor it goes back to, and the cell before it is a stair of another
 * staircase a step or two lower. Null for every other staircase.
 */
export function stackedOn(floor: Floor, run: StairRun): CellPos | null {
  const first = run.rows[0]?.[0];
  if (first === undefined) return null;
  const at = {
    x: (first % floor.width) - (run.axis === 'x' ? run.climb : 0),
    y: Math.floor(first / floor.width) - (run.axis === 'y' ? run.climb : 0),
  };
  const low = cellAt(floor, at.x, at.y);
  const bottom = floor.cells[first].floorHeight;
  if (!stairCell(low) || bottom - run.base <= MAX_STEP_UP || bottom - low.floorHeight < 1 || bottom - low.floorHeight > MAX_STEP_UP) return null;
  const other = findStairs(floor, at);
  return other && !other.cells.includes(first) ? at : null;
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
  // Stacked on other stairs (STAIRS): built again from here they would start from the floor round them and leave the
  // stair they stand on. Refused, saying how to do it.
  const under = stackedOn(level.floors[f], run);
  if (under)
    return {
      ok: false,
      why: `These stairs are stacked on the stairs at ${under.x}, ${under.y}: to turn, move or resize them, delete them and drag them again from a stair.`,
      shape: was,
      cells: [],
    };
  const floor = level.floors[f];
  const above = level.floors[f + 1];
  const rise = above ? above.elevation - floor.elevation : null;
  // Taken away first: the new stairs may use the old ones' cells.
  const cleared = clearStairs(level, f, run);
  let s: StairsShape = { ...was };
  let text = '';
  if ('turn' in change) {
    const d = dirOf(was);
    const n = change.turn > 0 ? { x: -d.y, y: d.x } : { x: d.y, y: -d.x };
    s = { ...s, axis: n.x ? 'x' : 'y', climb: (n.x || n.y) as 1 | -1 };
    text = `Turn stairs ${change.turn > 0 ? 'right' : 'left'}`;
  } else if ('width' in change) {
    if (change.width < 1) return refuse('Stairs are at least one cell wide.', s);
    if (change.width > MAX_STAIRS_WIDTH) return refuse(`Stairs are at most ${MAX_STAIRS_WIDTH} cells wide.`, s);
    s = { ...s, width: change.width };
    text = change.width > was.width ? 'Widen stairs' : 'Narrow stairs';
  } else if ('length' in change) {
    const { least, most } = lengthRange(was.top - was.base);
    if (change.length < least) return refuse(`Shorter would be too steep to climb: a climb of ${was.top - was.base} needs at least ${least} stairs.`, s);
    if (change.length > most) return refuse(`Longer would leave stairs with no step up: a climb of ${was.top - was.base} has at most ${most} stairs.`, s);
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
    if (top <= was.base) return refuse(`The top must be higher than where the stairs start (height ${was.base}).`, s);
    const { least, most } = lengthRange(top - was.base);
    s = { ...s, top, length: Math.max(least, Math.min(most, was.length)) };
    text = 'Change where stairs go';
  } else {
    s = { ...s, foot: { x: was.foot.x + change.move.x, y: was.foot.y + change.move.y } };
    text = 'Move stairs';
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
  };
  const end = cells[(s.length - 1) * s.width - firstLane(s.width)];
  const built = buildStairs(cleared, f, s.foot, end, opts);
  const plan = built.plan;
  if (plan.startHeight !== was.base)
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
