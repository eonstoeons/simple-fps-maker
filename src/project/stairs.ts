/**
 * Stairs as one thing: find a staircase from any of its cells, remove it back to plain floor, turn it
 * around, and build stairs that climb to the floor above through a real opening.
 *
 * The map keeps no stairs of its own, only cells with floor heights, so a staircase is read from their
 * shape (stairs in old projects are found the same way): a straight run along x or y whose floor goes
 * up 1 or 2 height steps (MAX_STEP_UP) per cell, one or more cells wide, with at least two stair cells.
 * The floor it starts from is not part of it, nor is level floor it leads onto, so removing stairs
 * never touches the room round them.
 */
import { DEFAULT_TEXTURES } from './defaults';
import { replaceFloor } from './maps';
import { cellAt, createStairs, paintCells, planStairs, updateCells, type StairsOptions, type StairsPlan } from './ops';
import { canStepSpans, cellSpan, columnIndex, type Space } from './space';
import { HEIGHT_STEPS_PER_WALL, MAX_STEP_UP, OPEN, PLAYER_HEIGHT, type Cell, type CellPos, type Floor, type Level } from './types';

export interface StairRun {
  /** Every cell of the staircase (all its lanes), as indices on its floor. */
  cells: number[];
  /** The stair cells across the lanes, one row per stair, from the bottom stair to the top one. */
  rows: number[][];
  axis: 'x' | 'y';
  /** 1: the stairs climb towards +x (or +y); -1: towards -x (-y). */
  climb: 1 | -1;
  /** How many stairs the player climbs. */
  steps: number;
  /** Floor height at the bottom (the floor they start from, or the bottom stair) and at the top. */
  bottom: number;
  top: number;
  /** The plain floor height the stairs go back to when removed: the floor they start from. */
  base: number;
  /** Ceiling height for the cells once they are plain floor again. */
  ceiling: number;
  /** The bottom and top stair cells are stairs (not floor the stairs start from or lead onto). */
  lowIn: boolean;
  highIn: boolean;
  /** The cell past the bottom and past the top, along the stairs (-1 off the map). */
  beforeBottom: number;
  afterTop: number;
  /** Stairs of another staircase these cross (that one's stair stays where they cross, so it is not in `cells`). */
  over: number[];
}

/** A cell stairs can be made of: open floor, not a door, window, lift or opening. */
export const stairCell = (c: Cell | null | undefined): c is Cell => !!c && c.kind === 'floor' && !c.door && !c.window && !c.lift && c.floor !== OPEN;

const MAX_LANES = 16;

/**
 * The staircase along one axis through pos, if there is one. Stairs drawn since staircases were
 * numbered (Cell.stairs) are only ever made of cells with pos's number: a staircase drawn beside,
 * after or across another never joins it. Where another staircase crosses it, its run goes on past
 * the crossing stair (in `over`, not in `cells`). Stairs from before numbering (no number) are read
 * from their shape alone, and never take in numbered cells.
 */
function runOn(floor: Floor, pos: CellPos, axis: 'x' | 'y'): StairRun | null {
  const ux = axis === 'x' ? 1 : 0;
  const uy = 1 - ux;
  const W = floor.width;
  const idx = (k: number, o = 0): number => {
    const x = pos.x + k * ux + o * uy;
    const y = pos.y + k * uy + o * ux;
    return x < 0 || y < 0 || x >= W || y >= floor.height ? -1 : y * W + x;
  };
  const h = (k: number, o = 0): number | null => {
    const i = idx(k, o);
    const c = i < 0 ? null : floor.cells[i];
    return stairCell(c) ? c.floorHeight : null;
  };
  const mine = floor.cells[idx(0)]?.stairs ?? 0;
  const num = (k: number, o = 0): number => {
    const i = idx(k, o);
    return i < 0 ? -1 : (floor.cells[i].stairs ?? 0);
  };
  /** A cell of these stairs (or, unnumbered, a cell of old stairs or the plain floor round them). */
  const member = (k: number, o = 0) => h(k, o) !== null && num(k, o) === mine;
  /** The stair numbers of two cells (see Cell.stairs) say they belong to different staircases. */
  const apart = (k: number, o: number): boolean => num(k, o) !== num(k);
  let dir = 0;
  const rises = (from: number | null, to: number | null, most = MAX_STEP_UP): boolean => {
    if (from === null || to === null) return false;
    const d = to - from;
    if (Math.abs(d) < 1 || Math.abs(d) > most || (dir && Math.sign(d) !== dir)) return false;
    dir = Math.sign(d);
    return true;
  };
  /** A stair of another numbered staircase crossing these at k (they go on at k + step). */
  const crossing = (k: number, step: 1 | -1): boolean =>
    mine > 0 && h(k) !== null && num(k) > 0 && num(k) !== mine && member(k + step) && num(k + step) === mine;
  const over = new Set<number>();
  const limit = Math.max(W, floor.height);
  let hi = 0;
  let lo = 0;
  const up = () => {
    for (hi = 0; hi < limit && member(hi); hi++) {
      if (crossing(hi + 1, 1) && rises(h(hi), h(hi + 2), 2 * MAX_STEP_UP)) {
        over.add(hi + 1);
        hi++;
      } else if (!rises(h(hi), h(hi + 1))) break;
    }
  };
  const down = () => {
    for (lo = 0; lo > -limit && member(lo); lo--) {
      if (crossing(lo - 1, -1) && rises(h(lo - 2), h(lo), 2 * MAX_STEP_UP)) {
        over.add(lo - 1);
        lo--;
      } else if (!rises(h(lo - 1), h(lo))) break;
    }
  };
  up();
  down();
  // Seen from a stair at an end, the floor past it (up to 2 lower, as past the top of short stairs) can pass for the
  // stairs going on down that way, and they would not be found from there (STAIR-12): looked at the other way round
  // too, the longer stairs are taken (the first look when as long, as before).
  const first = { hi, lo, dir, over: [...over] };
  dir = 0;
  over.clear();
  down();
  up();
  if (first.hi - first.lo >= hi - lo) {
    ({ hi, lo, dir } = first);
    over.clear();
    for (const k of first.over) over.add(k);
  }
  if (hi - lo < 2) return null;

  // Lanes: rows beside it with the very same stair heights.
  const lane = (o: number) => {
    for (let k = lo + 1; k < hi; k++) if (!over.has(k) && (h(k, o) !== h(k) || apart(k, o))) return false;
    return true;
  };
  let left = 0;
  while (left < MAX_LANES && lane(-(left + 1))) left++;
  let right = 0;
  while (right < MAX_LANES && lane(right + 1)) right++;

  // An end is a stair when it is as narrow as the stairs and level floor does not go on past it.
  // (Never a cell of other stairs, or numbered plain floor: that is where these start from or lead onto.)
  const endIn = (k: number, out: number) => {
    if (!member(k)) return false;
    const v = h(k);
    for (let o = -left; o <= right; o++) if (h(k, o) !== v || apart(k, o)) return false;
    const level = (o: number) => h(k, o) === v && !apart(k, o);
    return !level(-left - 1) && !level(right + 1) && h(k + out) !== v;
  };
  const climb = dir as 1 | -1;
  const lowK = climb > 0 ? lo : hi;
  const highK = climb > 0 ? hi : lo;
  const lowIn = endIn(lowK, -climb);
  const highIn = endIn(highK, climb);
  const rows: number[][] = [];
  const crossed: number[] = [];
  for (let k = lowK; k !== highK + climb; k += climb) {
    if ((k === lowK && !lowIn) || (k === highK && !highIn)) continue;
    const row: number[] = [];
    // Where another staircase crosses: its stairs stay; any lane of these past it is still theirs.
    for (let o = -left; o <= right; o++) (over.has(k) && !member(k, o) ? crossed : row).push(idx(k, o));
    if (row.length) rows.push(row);
  }
  if (rows.length < 2) return null;

  const bottom = h(lowK)!;
  const top = h(highK)!;
  const below = h(lowK - climb);
  // Back to the floor they start from. Stairs that start at a wall (or a window) go back to the floor
  // beside them when that is all one height, else to the floor they lead onto. Stairs drawn with the
  // Stairs tool (numbered) were drawn on the floor beside them when that is all one height (stairs dug
  // down into a pool go back to the room's floor, not the pool's bottom: EDT-46 X4).
  let beside: number | null = null;
  if ((lowIn && below === null) || mine > 0) {
    const seen = new Set<number | null>();
    for (let k = lowK; k !== highK + climb; k += climb)
      for (const o of [-left - 1, right + 1]) if (!mine || num(k, o) === 0) seen.add(h(k, o));
    seen.delete(null);
    if (seen.size === 1) beside = [...seen][0];
  }
  const base = beside ?? (!lowIn || below !== null || highIn ? bottom : top);
  const ref = !lowIn ? floor.cells[idx(lowK)] : below === null && !highIn ? floor.cells[idx(highK)] : null;
  // A drawn stair at an end that is level with the floor past it (the top stair of stairs that meet a room
  // at their height, the bottom one of stairs dug down into a pool) is still these stairs' own cell
  // (not drawn level floor at the height they go back to).
  const ends: number[] = [];
  if (mine > 0)
    for (const [k, isIn] of [
      [lowK, lowIn],
      [highK, highIn],
    ] as const)
      if (!isIn && h(k) !== base) for (let o = -left; o <= right; o++) if (member(k, o)) ends.push(idx(k, o));
  const ceiling = Math.max(base + PLAYER_HEIGHT, ref ? ref.ceilingHeight : base + HEIGHT_STEPS_PER_WALL);
  return {
    cells: [...rows.flat(), ...ends],
    rows,
    axis,
    climb,
    steps: (highK - lowK) * climb + (lowIn ? 1 : 0),
    bottom,
    top,
    base,
    ceiling,
    lowIn,
    highIn,
    beforeBottom: idx(lowK - climb),
    afterTop: idx(highK + climb),
    over: crossed,
  };
}

/** The staircase cell i is a stair of, by its own number (or shape, unnumbered), or null. */
function ownStairs(floor: Floor, i: number): StairRun | null {
  const x = i % floor.width;
  const pos = { x, y: (i - x) / floor.width };
  if (!stairCell(cellAt(floor, pos.x, pos.y))) return null;
  let best: StairRun | null = null;
  for (const axis of ['x', 'y'] as const) {
    const run = runOn(floor, pos, axis);
    if (run && run.cells.includes(i) && (!best || run.steps > best.steps)) best = run;
  }
  return best ?? oneStep(floor, i);
}

/**
 * A staircase of one stair (STAIR S3): numbered stair cells (Cell.stairs) in one straight row, 1 to MAX_LANES
 * wide, all at one height, with no other cell of that number next to them, standing 1..MAX_STEP_UP above (or
 * below) the floor round them. A Stairs click makes one, as does the first step of the one-step-at-a-time tool.
 * Before, it was not stairs at all: Select took the one cell, and the Eraser removed the floor under it. Only
 * numbered cells: a raised cell from an old project without numbers is not taken for stairs.
 */
function oneStep(floor: Floor, i: number): StairRun | null {
  const c = floor.cells[i];
  const mine = c?.stairs ?? 0;
  if (!mine || !stairCell(c)) return null;
  const W = floor.width;
  const H = floor.height;
  const xy = (j: number) => ({ x: j % W, y: Math.floor(j / W) });
  // Every cell of that number joined to it (4-way): they must be its own row and nothing more.
  const row: number[] = [];
  const seen = new Set([i]);
  for (const q = [i]; q.length; ) {
    const j = q.pop()!;
    row.push(j);
    if (row.length > MAX_LANES) return null;
    const p = xy(j);
    for (const [dx, dy] of N4) {
      const x = p.x + dx;
      const y = p.y + dy;
      if (x < 0 || y < 0 || x >= W || y >= H) continue;
      const k = y * W + x;
      if (!seen.has(k) && floor.cells[k].stairs === mine) {
        seen.add(k);
        q.push(k);
      }
    }
  }
  if (row.some((j) => !stairCell(floor.cells[j]) || floor.cells[j].floorHeight !== c.floorHeight)) return null;
  const ps = row.map(xy);
  const alongY = ps.every((p) => p.x === ps[0].x);
  const alongX = ps.every((p) => p.y === ps[0].y);
  if (!alongX && !alongY) return null;
  // The row runs across the stairs: one cell wide, it climbs along x (until a second stair says which way).
  const axis: 'x' | 'y' = row.length > 1 && alongX ? 'y' : 'x';
  row.sort((a, b) => a - b);
  // The floor round it (not other stairs): the height it goes back to, and the room's ceiling there.
  const round = new Map<number, number>();
  let ref: Cell | null = null;
  for (const j of row) {
    const p = xy(j);
    for (const [dx, dy] of N4) {
      const n = cellAt(floor, p.x + dx, p.y + dy);
      if (!stairCell(n) || n.stairs === mine || n.stairs) continue;
      round.set(n.floorHeight, (round.get(n.floorHeight) ?? 0) + 1);
      ref ??= n;
    }
  }
  const base = [...round].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0]?.[0];
  const rise = base === undefined ? 0 : Math.abs(c.floorHeight - base);
  if (base === undefined || rise < 1 || rise > MAX_STEP_UP) return null;
  const climb: 1 | -1 = c.floorHeight >= base ? 1 : -1;
  const first = xy(row[0]);
  const ux = axis === 'x' ? climb : 0;
  const uy = axis === 'y' ? climb : 0;
  const at = (dx: number, dy: number) => {
    const x = first.x + dx;
    const y = first.y + dy;
    return x < 0 || y < 0 || x >= W || y >= H ? -1 : y * W + x;
  };
  return {
    cells: row,
    rows: [row],
    axis,
    climb,
    steps: 1,
    bottom: Math.min(base, c.floorHeight),
    top: Math.max(base, c.floorHeight),
    base,
    ceiling: Math.max(base + PLAYER_HEIGHT, ref ? ref.ceilingHeight : base + HEIGHT_STEPS_PER_WALL),
    lowIn: true,
    highIn: true,
    beforeBottom: at(-ux, -uy),
    afterTop: at(ux, uy),
    over: [],
  };
}

/** Another numbered staircase running along `axis` goes over numbered stair i (i is where they cross): that staircase. */
function crossedBy(floor: Floor, i: number, axis: 'x' | 'y'): StairRun | null {
  const W = floor.width;
  const x = i % W;
  const y = (i - x) / W;
  const n = floor.cells[i].stairs ?? 0;
  for (const p of axis === 'x' ? [{ x: x - 1, y }, { x: x + 1, y }] : [{ x, y: y - 1 }, { x, y: y + 1 }]) {
    const c = cellAt(floor, p.x, p.y);
    if (!stairCell(c) || !c.stairs || c.stairs === n) continue;
    const run = runOn(floor, p, axis);
    if (run && run.over.includes(i)) return run;
  }
  return null;
}

/**
 * The staircase a cell is part of, or null. A stair where two staircases cross is the later one's; once
 * that one is gone, the stair left where they crossed is part of the staircase that goes over it.
 */
export function findStairs(floor: Floor, pos: CellPos): StairRun | null {
  const c = cellAt(floor, pos.x, pos.y);
  if (!stairCell(c)) return null;
  const i = pos.y * floor.width + pos.x;
  return ownStairs(floor, i) ?? (c.stairs ? (crossedBy(floor, i, 'x') ?? crossedBy(floor, i, 'y')) : null);
}

const found = new WeakMap<Cell[], { runs: StairRun[]; of: Int32Array }>();

/** Every staircase on a floor, and which one each cell belongs to (-1: none). Kept per cells array. */
export function floorStairs(floor: Floor): { runs: StairRun[]; of: Int32Array } {
  const known = found.get(floor.cells);
  if (known && known.of.length === floor.cells.length) return known;
  const { width: W, height: H, cells } = floor;
  const of = new Int32Array(cells.length).fill(-1);
  const runs: StairRun[] = [];
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      const c = cells[i];
      if (of[i] >= 0 || !stairCell(c)) continue;
      // Only where the floor steps up or down to a neighbour.
      let steps = false;
      for (const [dx, dy] of N4) {
        const n = x + dx >= 0 && y + dy >= 0 && x + dx < W && y + dy < H ? cells[i + dy * W + dx] : null;
        const d = stairCell(n) ? Math.abs(n.floorHeight - c.floorHeight) : 0;
        if (d >= 1 && d <= MAX_STEP_UP) steps = true;
      }
      if (!steps) continue;
      const run = findStairs(floor, { x, y });
      if (!run || run.cells.some((j) => of[j] >= 0)) continue;
      for (const j of run.cells) of[j] = runs.length;
      runs.push(run);
    }
  const out = { runs, of };
  found.set(floor.cells, out);
  return out;
}

const N4 = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
] as const;

/**
 * The staircases at a cell, as seen from floor f: one on this floor, and one on the floor below that
 * comes up under it. Each with the index of the floor it is on.
 */
export function stairsAt(level: Level, f: number, pos: CellPos): { floor: number; run: StairRun }[] {
  const out: { floor: number; run: StairRun }[] = [];
  for (const g of [f, f - 1]) {
    const floor = level.floors[g];
    if (!floor) continue;
    const run = findStairs(floor, pos);
    if (run && (g === f || reachesUp(level, g, run))) out.push({ floor: g, run });
  }
  return out;
}

/**
 * Stairs on floor g come up into the floor above: it has an opening over them, or their top is less
 * than a player's height under it. Stairs that stay in a room below do not.
 */
export function reachesUp(level: Level, g: number, run: StairRun): boolean {
  const above = level.floors[g + 1];
  return !!above && comesUpInto(level.floors[g], above, run);
}

/** reachesUp for a staircase on floor `below` and the floor right above it. */
export function comesUpInto(below: Floor, above: Floor, run: StairRun): boolean {
  if (run.top + PLAYER_HEIGHT > above.elevation - below.elevation) return true;
  return run.cells.some((i) => above.cells[i]?.kind === 'floor' && above.cells[i].floor === OPEN);
}

/** Height of floor f+1's floor above floor f, in floor f's heights. */
function riseTo(level: Level, f: number): number | null {
  const up = level.floors[f + 1];
  return up ? up.elevation - level.floors[f].elevation : null;
}

/**
 * The staircase's number taken off the cells it is still on once its stairs are gone (STAIR-8): the level floor
 * drawn with them (a drag longer than the climb) carries it too, and left behind it is an orphan number. Only
 * cells no longer part of any staircase lose it (a stair left where another staircase crosses keeps it: `keep`, and
 * findStairs still gives it to that staircase), and only the number: heights and textures stay.
 */
function dropLeftNumber(was: Floor, now: Floor, run: StairRun, keep: ReadonlySet<number>): Floor {
  const count = new Map<number, number>();
  for (const i of run.cells) {
    const n = was.cells[i].stairs;
    if (n) count.set(n, (count.get(n) ?? 0) + 1);
  }
  const number = [...count].sort((a, b) => b[1] - a[1])[0]?.[0];
  if (!number) return now;
  const W = now.width;
  const gone = (i: number) => !keep.has(i) && !findStairs(now, { x: i % W, y: Math.floor(i / W) });
  const left = now.cells.flatMap((c, i) => (c.stairs === number && gone(i) ? [i] : []));
  return left.length ? updateCells(now, left, ({ stairs: _s, ...c }) => c) : now;
}

/**
 * Stairs stacked on other stairs (STAIRS: the cell before their bottom stair is a stair of another staircase, higher
 * than the floor round them): the ceiling of that floor round them (the most common one beside them), which their cells
 * go back to when they are removed, not the high ceiling over the stair they stood on. Null for every other staircase.
 */
function stackedCeiling(floor: Floor, run: StairRun): number | null {
  const W = floor.width;
  const on = (run.rows[0] ?? []).some((first) => {
    const low = cellAt(floor, (first % W) - (run.axis === 'x' ? run.climb : 0), Math.floor(first / W) - (run.axis === 'y' ? run.climb : 0));
    return stairCell(low) && !!low.stairs && low.stairs !== floor.cells[first].stairs && low.floorHeight > run.base;
  });
  if (!on) return null;
  const mine = new Set(run.cells);
  const count = new Map<number, number>();
  for (const i of run.cells)
    for (const [dx, dy] of N4) {
      const x = (i % W) + dx;
      const y = Math.floor(i / W) + dy;
      const n = cellAt(floor, x, y);
      if (!n || n.kind !== 'floor' || n.stairs || n.floorHeight !== run.base || mine.has(y * W + x)) continue;
      count.set(n.ceilingHeight, (count.get(n.ceilingHeight) ?? 0) + 1);
    }
  const best = [...count].sort((a, b) => b[1] - a[1])[0]?.[0];
  return best === undefined ? null : Math.max(best, run.base + PLAYER_HEIGHT);
}

/**
 * Remove a staircase on floor f: its cells become plain floor at the height of the floor the stairs start
 * from. Textures, the rooms round them and objects on them stay. An opening in the floor above that is
 * there only for these stairs (it lies over them and nowhere else, and they climb up into it) is closed
 * again with the floor round it.
 */
export function removeStairs(level: Level, f: number, run: StairRun): Level {
  const floor = level.floors[f];
  // Where another staircase crosses these, its stair stays (no hole in it). A stair these cross whose own
  // staircase is gone (only that one stair of it is left) goes with these.
  const W0 = floor.width;
  const other = run.axis === 'x' ? 'y' : 'x';
  const keep = new Set<number>();
  for (const i of run.cells) {
    const x = i % W0;
    const y = (i - x) / W0;
    if (floor.cells[i].stairs) {
      if (crossedBy(floor, i, other)) keep.add(i);
      continue;
    }
    const cross = runOn(floor, { x, y }, other);
    if (cross && cross.cells.includes(i)) keep.add(i);
  }
  const orphans = run.over.filter((i) => !ownStairs(floor, i));
  const flat = [...run.cells.filter((i) => !keep.has(i)), ...orphans];
  const ceilingHeight = stackedCeiling(floor, run) ?? run.ceiling;
  const flatFloor = updateCells(floor, flat, ({ stairs: _s, ...c }) => ({ ...c, floorHeight: run.base, ceilingHeight }));
  let next = replaceFloor(level, dropLeftNumber(floor, flatFloor, run, keep));
  const above = level.floors[f + 1];
  const rise = riseTo(level, f);
  if (!above || rise === null || run.top + PLAYER_HEIGHT <= rise) return next;
  const under = new Set(run.cells);
  const hole = (c: Cell | undefined) => !!c && c.kind === 'floor' && c.floor === OPEN;
  const seen = new Uint8Array(above.cells.length);
  const W = above.width;
  const close = new Map<string, number[]>();
  for (const start of run.cells) {
    if (seen[start] || !hole(above.cells[start])) continue;
    const area: number[] = [];
    const round = new Map<string, number>();
    seen[start] = 1;
    for (let q = [start]; q.length;) {
      const i = q.pop()!;
      area.push(i);
      const x = i % W;
      const y = (i - x) / W;
      for (const [dx, dy] of N4) {
        if (x + dx < 0 || y + dy < 0 || x + dx >= W || y + dy >= above.height) continue;
        const j = i + dy * W + dx;
        const n = above.cells[j];
        if (hole(n)) {
          if (!seen[j]) {
            seen[j] = 1;
            q.push(j);
          }
        } else if (n.kind === 'floor') round.set(n.floor, (round.get(n.floor) ?? 0) + 1);
      }
    }
    if (!area.every((i) => under.has(i))) continue;
    const floorTex =
      [...round].sort((a, b) => b[1] - a[1])[0]?.[0] ?? run.cells.map((i) => floor.cells[i].floor).find((t) => t !== OPEN) ?? DEFAULT_TEXTURES.floor;
    close.set(floorTex, [...(close.get(floorTex) ?? []), ...area]);
  }
  let up = above;
  for (const [tex, area] of close) up = updateCells(up, area, (c) => ({ ...c, floor: tex }));
  return up === above ? next : replaceFloor(next, up);
}

/**
 * The eraser on floor f: the staircases at `stairs` (one cell of each) go back to plain floor first,
 * like taking away the top thing; the `plain` cells are erased to empty space.
 */
export function eraseWithStairs(level: Level, f: number, stairs: readonly CellPos[], plain: readonly CellPos[], below: readonly CellPos[] = []): Level {
  if (f < 0) return level;
  let next = level;
  for (const p of stairs) {
    const run = findStairs(next.floors[f], p);
    if (run) next = removeStairs(next, f, run);
  }
  // Over stairs that come up from the floor below (the opening they climb through): those stairs go.
  for (const p of below) {
    const run = f > 0 ? findStairs(next.floors[f - 1], p) : null;
    if (run && reachesUp(next, f - 1, run)) next = removeStairs(next, f - 1, run);
  }
  return plain.length ? replaceFloor(next, paintCells(next.floors[f], plain, { mode: 'erase' })) : next;
}

/** Turn a staircase around: it climbs the other way, between the same heights. */
export function turnStairs(floor: Floor, run: StairRun): Floor {
  const n = run.rows.length;
  const hs = run.rows.map((r) => floor.cells[r[0]].floorHeight);
  const cs = run.rows.map((r) => floor.cells[r[0]].ceilingHeight);
  let out = floor;
  run.rows.forEach((row, i) => {
    out = updateCells(out, row, (c) => ({ ...c, floorHeight: hs[n - 1 - i], ceilingHeight: Math.max(cs[n - 1 - i], hs[n - 1 - i] + PLAYER_HEIGHT) }));
  });
  return out;
}

/**
 * The stairs join two places: floor at both ends (or the floor above at the top). Turned around
 * they would no longer reach either, so the editor does not offer it.
 */
export function stairsJoin(level: Level, f: number, run: StairRun): boolean {
  if (!run.lowIn && !run.highIn) return true;
  if (run.lowIn) return false;
  const above = level.floors[f + 1];
  const rise = riseTo(level, f);
  if (!above || rise === null) return false;
  return run.rows[run.rows.length - 1].some((i) => {
    const u = above.cells[i];
    return stairCell(u) && Math.abs(rise + u.floorHeight - run.top) <= MAX_STEP_UP;
  });
}

/** The cell a stairs drag ends at, along the line the stairs run on (as planStairs works it out). */
function dragEnd(a: CellPos, b: CellPos): CellPos {
  return Math.abs(b.x - a.x) >= Math.abs(b.y - a.y) ? { x: b.x, y: a.y } : { x: a.x, y: b.y };
}

/**
 * Where stairs drawn on floor f from a to b climb to the floor above: the height (in floor f's
 * heights) of walkable floor on the floor above over the end of the drag, or undefined.
 */
export function stairsUpTo(level: Level, f: number, a: CellPos, b: CellPos): number | undefined {
  const above = level.floors[f + 1];
  if (!above) return undefined;
  const end = stairsEnd(level, f, a, b);
  const step = dragStep(a, end);
  let u = cellAt(above, end.x, end.y);
  // Ending under an opening: they come up through it onto the floor just past it.
  if (hole(u)) u = cellAt(above, end.x + step.x, end.y + step.y);
  return stairCell(u) ? above.elevation - level.floors[f].elevation + u.floorHeight : undefined;
}

const hole = (c: Cell | null | undefined): boolean => !!c && c.kind === 'floor' && c.floor === OPEN;

/** One cell along a stairs drag, the way it goes. */
function dragStep(a: CellPos, end: CellPos): CellPos {
  return end.x !== a.x ? { x: Math.sign(end.x - a.x), y: 0 } : { x: 0, y: Math.sign(end.y - a.y) || 1 };
}

/**
 * Where stairs dragged on floor f from a to b end: where the drag ends (along the line the stairs run
 * on), or, dragged into an opening in the floor above, at its far edge when there is floor past it to
 * step onto, so they come up through the opening.
 */
export function stairsEnd(level: Level, f: number, a: CellPos, b: CellPos): CellPos {
  const end = dragEnd(a, b);
  const above = level.floors[f + 1];
  if (!above || !hole(cellAt(above, end.x, end.y))) return end;
  const step = dragStep(a, end);
  let e = end;
  while (hole(cellAt(above, e.x + step.x, e.y + step.y))) e = { x: e.x + step.x, y: e.y + step.y };
  return stairCell(cellAt(above, e.x + step.x, e.y + step.y)) ? e : end;
}

/** Stairs dragged on floor f end under an opening in the floor above with no floor past it to step onto. */
export function stairsUnderHole(level: Level, f: number, a: CellPos, b: CellPos): boolean {
  const above = level.floors[f + 1];
  const end = stairsEnd(level, f, a, b);
  const step = dragStep(a, end);
  return !!above && hole(cellAt(above, end.x, end.y)) && !stairCell(cellAt(above, end.x + step.x, end.y + step.y));
}

/**
 * What stairs about to be built go through: doors they take away, lifts that stop being lifts, and
 * windows they leave in place (a window cannot be walked through, so the stairs are cut there).
 */
export function stairsCrossing(floor: Floor, plan: StairsPlan): { doors: CellPos[]; lifts: CellPos[]; windows: CellPos[] } {
  const out = { doors: [] as CellPos[], lifts: [] as CellPos[], windows: [] as CellPos[] };
  for (const p of plan.cells) {
    const c = cellAt(floor, p.x, p.y);
    if (!c || c.kind !== 'floor') continue;
    if (c.window) out.windows.push({ x: p.x, y: p.y });
    else if (c.door) out.doors.push({ x: p.x, y: p.y });
    else if (c.lift) out.lifts.push({ x: p.x, y: p.y });
  }
  return out;
}

/**
 * What is built over cell i of floor f on the floor above, as a lid, in floor f's heights: a solid floor's own
 * floor (a lift's lowest point), or the floor above's level under a wall. Infinity where nothing is built there,
 * over an opening, or with no floor above. A room below whose ceiling goes past a solid floor's lid joins the room
 * upstairs (space.ts): that floor then has a hole the map does not show.
 */
export function lidOver(level: Level, f: number, i: number): { at: number; solid: boolean } {
  const above = level.floors[f + 1];
  const rise = riseTo(level, f);
  const u = above?.cells[i];
  if (!u || rise === null || u.kind === 'empty') return { at: Infinity, solid: false };
  if (u.kind === 'wall') return { at: rise, solid: false };
  if (u.floor === OPEN) return { at: Infinity, solid: false };
  return { at: rise + (u.lift ? Math.min(u.floorHeight, u.lift.to) : u.floorHeight), solid: true };
}

/**
 * Stairs planned on floor f with options o come up into the floor above (buildStairs cuts their opening): dragged
 * there (Direction Auto), or built to climb exactly to it (Next floor, the generator's stairwells).
 */
export function climbsUp(level: Level, f: number, plan: StairsPlan, o: StairsOptions): boolean {
  const rise = riseTo(level, f);
  return !!plan.above || (o.targetHeight !== undefined && rise !== null && plan.endHeight === rise);
}

/**
 * Stairs that end level with the floor above (their top stair at its height) and are not built to climb into it
 * (Direction Up, not Auto or Next floor). The owner's stairs spec E–G: they are built (not refused for headroom) and
 * the floor above stays whole over them, for the owner to open by hand (the Eraser there makes it their opening).
 * Their ceilings stop at that floor as other stairs under it do, so it holds in the game until it is opened (no unseen
 * hole); opened over them, the way up is clear (a ceiling up to the floor above joins the opening over it).
 */
export function endsLevelWithAbove(level: Level, f: number, plan: Pick<StairsPlan, 'cells'>): boolean {
  const rise = riseTo(level, f);
  return rise !== null && plan.cells.length > 0 && Math.max(...plan.cells.map((c) => c.floorHeight)) === rise;
}

/**
 * Stairs that stay on their floor (they do not come up into the floor above): the stairs of `plan` that would
 * have less than a player's headroom under what is built over them upstairs (a solid floor, or a wall's foot).
 */
export function stairsTooLow(level: Level, f: number, plan: Pick<StairsPlan, 'cells'>): CellPos[] {
  const floor = level.floors[f];
  if (!floor || !level.floors[f + 1]) return [];
  return plan.cells
    .filter((c) => Math.min(c.ceilingHeight, lidOver(level, f, c.y * floor.width + c.x).at) - c.floorHeight < PLAYER_HEIGHT)
    .map((c) => ({ x: c.x, y: c.y }));
}

/**
 * Stairs built on floor f that stay on it, under a solid floor above: each stair's ceiling stops at that floor
 * (the stairs raise ceilings to give headroom; past a solid floor upstairs they would join its room and leave an
 * unseen hole in it, there in 3D and in the game, not on the map). A ceiling that already went past it before the
 * stairs were built stays where it was. `before` is the map before the stairs, `after` with them.
 */
export function capUnderFloorAbove(before: Level, after: Level, f: number, cells: readonly CellPos[]): Level {
  const floor = after.floors[f];
  const was = before.floors[f];
  if (!floor || !was || !after.floors[f + 1]) return after;
  const W = floor.width;
  const fix: { i: number; to: number }[] = [];
  for (const p of cells) {
    const i = p.y * W + p.x;
    const c = floor.cells[i];
    const lid = lidOver(after, f, i);
    if (!c || c.kind !== 'floor' || !lid.solid || c.ceilingHeight <= lid.at) continue;
    const old = was.cells[i];
    const keep = old && old.kind === 'floor' ? old.ceilingHeight : -Infinity;
    const to = Math.max(c.floorHeight, Math.min(c.ceilingHeight, Math.max(lid.at, keep)));
    if (to !== c.ceilingHeight) fix.push({ i, to });
  }
  if (!fix.length) return after;
  let out = floor;
  for (const h of new Set(fix.map((q) => q.to)))
    out = updateCells(
      out,
      fix.filter((q) => q.to === h).map((q) => q.i),
      (c) => ({ ...c, ceilingHeight: h }),
    );
  return replaceFloor(after, out);
}

/**
 * Build stairs on floor f (createStairs), and when they climb to the floor above (`upTo`, see
 * stairsUpTo) cut a real opening in it where the stairs need the room: its floor over the stairs
 * becomes an opening, and walls there that leave too little headroom become openings too. The floor
 * over the top stair stays: the stairs land on it.
 */
export function buildStairs(level: Level, f: number, a: CellPos, b: CellPos, o: StairsOptions): { level: Level; plan: StairsPlan } {
  const floor = level.floors[f];
  const plan = planStairs(floor, a, b, o);
  let next = replaceFloor(level, createStairs(floor, a, b, o));
  const above = next.floors[f + 1];
  const rise = riseTo(level, f);
  // Up to the floor above: dragged there (Direction Auto), or built to climb exactly to it ("next floor").
  const toAbove = climbsUp(level, f, plan, o);
  // Stairs that stay on this floor: their ceilings stop under a solid floor above (no unseen hole upstairs).
  if (!toAbove) return { level: capUnderFloorAbove(level, next, f, plan.cells), plan };
  if (!plan.cells.length || !above || rise === null) return { level: next, plan };
  const last = plan.cells.reduce((m, c) => Math.max(m, c.stepIndex), 0);
  const floors: number[] = [];
  const walls: number[] = [];
  for (const c of plan.cells) {
    const i = c.y * above.width + c.x;
    const u = above.cells[i];
    if (u.kind === 'floor' && u.floor !== OPEN && !u.door && !u.window) {
      if (c.stepIndex < last && c.ceilingHeight > rise + u.floorHeight) floors.push(i);
    } else if (u.kind === 'wall' && c.floorHeight + PLAYER_HEIGHT > rise) walls.push(i);
  }
  let up = updateCells(above, floors, ({ water: _w, lift: _l, ...c }) => ({ ...c, floor: OPEN }));
  up = updateCells(up, walls, (c) => ({
    ...c,
    kind: 'floor',
    floor: OPEN,
    ceiling: o.ceiling,
    floorHeight: 0,
    ceilingHeight: HEIGHT_STEPS_PER_WALL,
    door: null,
  }));
  if (up !== above) next = replaceFloor(next, up);
  return { level: next, plan };
}

/**
 * Stairs that lead nowhere: a bottom or top stair from which the player can go nowhere but back along
 * the stairs (it ends at a wall or empty space, and not in the floor above). Per floor, with the cell.
 */
export function deadEndStairs(level: Level, space: Space): { floor: number; at: CellPos; end: 'top' | 'bottom' }[] {
  const out: { floor: number; at: CellPos; end: 'top' | 'bottom' }[] = [];
  level.floors.forEach((floor, f) => {
    const W = floor.width;
    for (const run of floorStairs(floor).runs) {
      const mine = new Set(run.cells);
      const ends: ['bottom' | 'top', number[]][] = [];
      if (run.lowIn) ends.push(['bottom', run.rows[0]]);
      if (run.highIn) ends.push(['top', run.rows[run.rows.length - 1]]);
      for (const [end, row] of ends) {
        const leads = row.some((i) => {
          const x = i % W;
          const y = (i - x) / W;
          const s = cellSpan(space, f, x, y);
          if (s < 0) return true;
          return N4.some(([dx, dy]) => {
            const col = columnIndex(space, x + dx, y + dy);
            if (col < 0 || mine.has(col)) return false;
            for (let t = space.first[col]; t < space.first[col] + space.count[col]; t++) if (canStepSpans(space, s, t)) return true;
            return false;
          });
        });
        const mid = row[Math.floor(row.length / 2)];
        if (!leads) out.push({ floor: f, at: { x: mid % W, y: Math.floor(mid / W) }, end });
      }
    }
  });
  return out;
}
