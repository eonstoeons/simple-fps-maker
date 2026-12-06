/**
 * The space model: how a map's stack of floors becomes one 3D place.
 *
 * The editor stores each floor as its own grid. The game, the reachability
 * check and the 3D renderer all need the same answer to "where is there room
 * to stand?", so it is worked out here, once, the same way for everyone.
 *
 * Rules (heights in height steps, measured from the map's ground level):
 *
 * - Each floor cell on floor f is an open box from E+floorHeight up to
 *   E+ceilingHeight, where E is the floor's elevation.
 * - Looking at one map column (x, y) through all floors, boxes that overlap
 *   join into one "span" of open space. Boxes that only touch do not join:
 *   the ceiling of one room is then the floor of the room above.
 *   This is what makes stairs work between floors: the top steps of a
 *   staircase reach into the room above and join with it.
 * - A floor painted with the Opening texture (OPEN) joins the span below it:
 *   a hole in the floor, for stairwells, atriums and drops.
 * - A wall cell on floor f is solid through floor f's whole height band, and
 *   cuts off any box from another floor that reaches into that band. Where a
 *   room beside it has a higher ceiling than that, the wall goes up to it.
 * - A ceiling painted Sky is open upwards, until something built on a higher
 *   floor caps it; then the underside of that floor or wall is the ceiling.
 * - Above the highest built part of a column there is outdoor air (a "roof"
 *   span), so buildings have roofs you can see, and walk on, from outside.
 *   A low ceiling beside a taller indoor room counts as built up to that
 *   room's ceiling, as a wall does.
 * - Everything that is not in a span is solid. A column with nothing built on
 *   any floor is solid all the way up.
 *
 * - A lift cell's box starts at the lower end of its travel; `liftTop` gives
 *   the upper end, and the game raises the floor between the two.
 * - A water cell's span gets `waterTop` (the surface). In deep water a swimmer
 *   floats up to `swimTop`; out of any water, climbing out works like stepping
 *   from a floor at `climbTop` (SWIM_FEET below the surface).
 *
 * Each floor owns a height band, from its elevation up to the next floor's
 * elevation (the top floor's band is FLOOR_SPACING high). The band decides
 * which floor's cell paints a wall face at a given height.
 */
import { FLOOR_SPACING, MAX_STEP_UP, OPEN, PLAYER_HEIGHT, SKY, SWIM_FEET, WADE_DEPTH, type Cell, type Floor, type Level } from './types';

/** Span flag: nothing above, the sky shows. */
export const SPAN_SKY = 1;
/** Span flag: the outdoor air above a column's highest built part. */
export const SPAN_ROOF = 2;
/** Span flag: the ceiling is the underside of a floor above (a capped sky ceiling). */
export const SPAN_UNDERSIDE = 4;
/** Span flag: the bottom is an opening with nothing below it. */
export const SPAN_PIT = 8;

export const NO_FLOOR = 255;

export interface Space {
  readonly level: Level;
  readonly width: number;
  readonly height: number;
  /** Spans of column i = y * width + x are first[i] … first[i] + count[i] - 1, lowest first. */
  readonly first: Int32Array;
  readonly count: Uint8Array;
  readonly spanCount: number;
  readonly bottom: Float64Array;
  /** Top of each span; Infinity when open to the sky. */
  readonly top: Float64Array;
  /** Column index of each span. */
  readonly column: Int32Array;
  /** Floor index whose cell gives the span's floor surface (for a roof span, the highest built floor). */
  readonly floorOf: Uint8Array;
  /** Floor index whose cell gives the ceiling, or NO_FLOOR when the sky shows. */
  readonly ceilOf: Uint8Array;
  readonly flags: Uint8Array;
  /** Spans whose floor is a lift: the top of its travel (its bottom is the lowest point). NaN for other spans. */
  readonly liftTop: Float64Array;
  /** Spans with water: the height of its surface (it can be above the span's top: flooded to the ceiling). NaN without water. */
  readonly waterTop: Float64Array;
  /** Spans with deep water: where a swimmer's feet are when floating at the top. NaN otherwise. */
  readonly swimTop: Float64Array;
  /** Spans with water: the height someone in it climbs out from (floating, or hauling up out of shallow water). NaN otherwise. */
  readonly climbTop: Float64Array;
  /** Lowest and highest finite heights in the map, for the renderer. */
  readonly minHeight: number;
  readonly maxHeight: number;
}

export function bandBottom(level: Level, f: number): number {
  return f === 0 ? -Infinity : level.floors[f].elevation;
}

export function bandTop(level: Level, f: number): number {
  const floors = level.floors;
  return f >= floors.length - 1 ? floors[floors.length - 1].elevation + FLOOR_SPACING : floors[f + 1].elevation;
}

/** The floor whose height band contains z. */
export function bandAt(level: Level, z: number): number {
  const floors = level.floors;
  let f = 0;
  while (f + 1 < floors.length && floors[f + 1].elevation <= z) f++;
  return f;
}

interface Box {
  b: number;
  t: number;
  f: number;
  sky: boolean;
  open: boolean;
  /** Floor whose cell gives the ceiling, NO_FLOOR for sky. */
  ceilF: number;
  capped: boolean;
}

class Grow {
  bottom = new Float64Array(1024);
  top = new Float64Array(1024);
  column = new Int32Array(1024);
  floorOf = new Uint8Array(1024);
  ceilOf = new Uint8Array(1024);
  flags = new Uint8Array(1024);
  n = 0;
  push(b: number, t: number, col: number, floorOf: number, ceilOf: number, flags: number): void {
    if (this.n === this.bottom.length) {
      const size = this.n * 2;
      const grow = <T extends Float64Array | Int32Array | Uint8Array>(a: T): T => {
        const next = new (a.constructor as new (n: number) => T)(size);
        next.set(a);
        return next;
      };
      this.bottom = grow(this.bottom);
      this.top = grow(this.top);
      this.column = grow(this.column);
      this.floorOf = grow(this.floorOf);
      this.ceilOf = grow(this.ceilOf);
      this.flags = grow(this.flags);
    }
    const i = this.n++;
    this.bottom[i] = b;
    this.top[i] = t;
    this.column[i] = col;
    this.floorOf[i] = floorOf;
    this.ceilOf[i] = ceilOf;
    this.flags[i] = flags;
  }
}

/**
 * The highest ceiling of the open cells next to column i on one floor, or
 * -Infinity. `indoor`: only ceilings that are not sky.
 */
function tallestBeside(floor: Floor, i: number, indoor = false): number {
  const { width, height, cells } = floor;
  const x = i % width;
  const y = (i - x) / width;
  let top = -Infinity;
  const look = (n: number) => {
    const c = cells[n];
    if (c.kind === 'floor' && c.ceilingHeight > top && !(indoor && c.ceiling === SKY)) top = c.ceilingHeight;
  };
  if (x > 0) look(i - 1);
  if (x < width - 1) look(i + 1);
  if (y > 0) look(i - width);
  if (y < height - 1) look(i + width);
  return top;
}

export function buildSpace(level: Level): Space {
  const { width, height, floors } = level;
  const nf = floors.length;
  const cols = width * height;
  const first = new Int32Array(cols);
  const count = new Uint8Array(cols);
  const out = new Grow();
  const tops = floors.map((_, f) => bandTop(level, f));
  const pool: Box[] = Array.from({ length: nf }, () => ({ b: 0, t: 0, f: 0, sky: false, open: false, ceilF: 0, capped: false }));
  const boxes: Box[] = [];
  const walls: number[] = []; // floor indices of wall cells in the column
  let minH = Infinity;
  let maxH = -Infinity;

  for (let i = 0; i < cols; i++) {
    boxes.length = 0;
    walls.length = 0;
    let roof = -Infinity;
    let roofF = NO_FLOOR;
    for (let f = 0; f < nf; f++) {
      const c = floors[f].cells[i];
      if (c.kind === 'empty') continue;
      const e = floors[f].elevation;
      roof = Math.max(roof, tops[f]);
      roofF = f;
      if (c.kind !== 'floor') {
        walls.push(f);
        // A wall is at least as tall as the tallest room beside it, so a high ceiling never leaves a gap of sky above the walls.
        roof = Math.max(roof, e + tallestBeside(floors[f], i));
        continue;
      }
      const box = pool[boxes.length];
      box.b = e + (c.lift ? Math.min(c.floorHeight, c.lift.to) : c.floorHeight);
      box.sky = c.ceiling === SKY;
      box.t = box.sky ? Infinity : e + c.ceilingHeight;
      // A low ceiling beside a taller room is solid up to that room's ceiling (no gap of sky above it), like a wall.
      if (!box.sky) roof = Math.max(roof, box.t, e + tallestBeside(floors[f], i, true));
      box.f = f;
      box.open = c.floor === OPEN;
      box.ceilF = box.sky ? NO_FLOOR : f;
      box.capped = false;
      boxes.push(box);
    }
    first[i] = out.n;
    if (roofF === NO_FLOOR) continue; // nothing built: solid

    // A sky ceiling is capped by the next thing built above it on a higher floor.
    for (const k of boxes) {
      if (!k.sky) continue;
      let cap = Infinity;
      let capF = NO_FLOOR;
      for (const j of boxes)
        if (j.f > k.f && j.b > k.b && j.b < cap) {
          cap = j.b;
          capF = j.f;
        }
      for (const f of walls)
        if (f > k.f && floors[f].elevation > k.b && floors[f].elevation < cap) {
          cap = floors[f].elevation;
          capF = f;
        }
      if (capF !== NO_FLOOR) {
        k.t = cap;
        k.sky = false;
        k.capped = true;
        k.ceilF = capF;
      }
    }
    // Walls on other floors cut boxes that reach into their band.
    if (walls.length)
      for (let k = boxes.length - 1; k >= 0; k--) {
        const box = boxes[k];
        for (const f of walls) {
          if (f > box.f) {
            const wb = floors[f].elevation;
            if (box.t > wb) box.t = wb;
          } else if (f < box.f) {
            const wt = tops[f];
            if (box.b < wt) box.b = wt;
          }
        }
        if (box.t <= box.b) boxes.splice(k, 1);
      }
    if (boxes.length > 1) boxes.sort((p, q) => p.b - q.b || p.f - q.f);

    let gB = 0;
    let gT = 0;
    let gFloor = 0;
    let gCeil = 0;
    let gFlags = 0;
    let have = false;
    const flush = () => {
      out.push(gB, gT, i, gFloor, gCeil, gFlags);
      if (Number.isFinite(gB)) minH = Math.min(minH, gB);
      maxH = Math.max(maxH, gB, Number.isFinite(gT) ? gT : gB);
    };
    for (const box of boxes) {
      if (have && (box.b < gT || box.open)) {
        if (box.t >= gT) {
          gT = box.t;
          gCeil = box.ceilF;
          gFlags = (gFlags & ~(SPAN_SKY | SPAN_UNDERSIDE)) | (box.sky ? SPAN_SKY : 0) | (box.capped ? SPAN_UNDERSIDE : 0);
        }
        continue;
      }
      if (have) flush();
      have = true;
      gB = box.b;
      gT = box.t;
      gFloor = box.f;
      gCeil = box.ceilF;
      gFlags = (box.sky ? SPAN_SKY : 0) | (box.capped ? SPAN_UNDERSIDE : 0) | (box.open ? SPAN_PIT : 0);
    }
    if (have) flush();
    // Outdoor air above the highest built part.
    if (!have || Number.isFinite(gT)) {
      const b = have ? Math.max(roof, gT) : roof;
      out.push(b, Infinity, i, roofF, NO_FLOOR, SPAN_SKY | SPAN_ROOF);
      maxH = Math.max(maxH, b);
      minH = Math.min(minH, b);
    }
    count[i] = out.n - first[i];
  }
  if (!Number.isFinite(minH)) minH = 0;
  if (!Number.isFinite(maxH)) maxH = 0;
  const n = out.n;
  // Lifts: the span their floor belongs to rises up to the top of their travel.
  const liftTop = new Float64Array(n).fill(NaN);
  for (let f = 0; f < nf; f++) {
    const fl = floors[f];
    for (let i = 0; i < cols; i++) {
      const c = fl.cells[i];
      if (c.kind !== 'floor' || !c.lift) continue;
      const low = fl.elevation + Math.min(c.floorHeight, c.lift.to);
      for (let k = first[i]; k < first[i] + count[i]; k++)
        if (Math.abs(out.bottom[k] - low) < 1e-6) {
          liftTop[k] = fl.elevation + Math.max(c.floorHeight, c.lift.to);
          maxH = Math.max(maxH, liftTop[k]);
          break;
        }
    }
  }
  // Water: the span its floor belongs to has a surface, and a swimmer can float up to near it.
  const waterTop = new Float64Array(n).fill(NaN);
  const swimTop = new Float64Array(n).fill(NaN);
  const climbTop = new Float64Array(n).fill(NaN);
  for (let f = 0; f < nf; f++) {
    const fl = floors[f];
    for (let i = 0; i < cols; i++) {
      const c = fl.cells[i];
      if (c.kind !== 'floor' || !c.water || c.lift) continue;
      const low = fl.elevation + c.floorHeight;
      for (let k = first[i]; k < first[i] + count[i]; k++)
        if (Math.abs(out.bottom[k] - low) < 1e-6) {
          waterTop[k] = low + c.water.depth;
          const up = Math.min(waterTop[k] - SWIM_FEET, out.top[k] - PLAYER_HEIGHT);
          if (up > low) {
            climbTop[k] = up;
            if (c.water.depth > WADE_DEPTH) swimTop[k] = up;
          }
          break;
        }
    }
  }
  return {
    level,
    width,
    height,
    first,
    count,
    spanCount: n,
    liftTop,
    waterTop,
    swimTop,
    climbTop,
    bottom: out.bottom.subarray(0, n),
    top: out.top.subarray(0, n),
    column: out.column.subarray(0, n),
    floorOf: out.floorOf.subarray(0, n),
    ceilOf: out.ceilOf.subarray(0, n),
    flags: out.flags.subarray(0, n),
    minHeight: minH,
    maxHeight: maxH,
  };
}

export function columnIndex(space: Space, x: number, y: number): number {
  return x >= 0 && y >= 0 && x < space.width && y < space.height ? y * space.width + x : -1;
}

/**
 * The span a point at height z (feet height) is in: the one with
 * bottom <= z < top, otherwise the highest span starting below z.
 * Returns -1 for a solid column or when every span starts above z.
 */
export function spanAt(space: Space, x: number, y: number, z: number): number {
  const c = columnIndex(space, x, y);
  if (c < 0) return -1;
  const s0 = space.first[c];
  let best = -1;
  for (let s = s0; s < s0 + space.count[c]; s++) {
    if (space.bottom[s] <= z + 1e-6) {
      best = s;
      if (z < space.top[s]) return s;
    }
  }
  return best;
}

/** The span a floor cell's floor surface belongs to, or -1 if the cell is not floor. */
export function cellSpan(space: Space, f: number, x: number, y: number): number {
  const floor = space.level.floors[f];
  const c = columnIndex(space, x, y);
  if (!floor || c < 0) return -1;
  const cell = floor.cells[c];
  if (cell.kind !== 'floor') return -1;
  return spanAt(space, x, y, floor.elevation + cell.floorHeight);
}

/** Height of the floor surface a thing on floor f at (x, y) stands on. */
export function standHeight(space: Space, f: number, x: number, y: number): number {
  const floor = space.level.floors[f];
  const cx = Math.floor(x);
  const cy = Math.floor(y);
  const c = columnIndex(space, cx, cy);
  if (!floor || c < 0) return 0;
  const cell = floor.cells[c];
  const z = floor.elevation + (cell.kind === 'floor' ? cell.floorHeight : 0);
  const s = spanAt(space, cx, cy, z);
  // On a lift: where it rests.
  if (s >= 0 && cell.kind === 'floor' && cell.lift && !Number.isNaN(space.liftTop[s])) return z;
  return s >= 0 ? space.bottom[s] : z;
}

/**
 * Can the player walk from span s into span t of a neighbouring column?
 * They can climb up to MAX_STEP_UP, drop down any distance, and need
 * PLAYER_HEIGHT of room through the gap.
 */
export function canStepSpans(space: Space, s: number, t: number): boolean {
  if (stepBetween(space, space.bottom[s], space.bottom[t], s, t)) return true;
  // Water: a swimmer floats up near the surface, and someone wading hauls themselves up; they climb out from there.
  const ws = space.climbTop[s];
  const wt = space.climbTop[t];
  if (!Number.isNaN(ws) && stepBetween(space, ws, space.bottom[t], s, t)) return true;
  if (!Number.isNaN(wt) && stepBetween(space, space.bottom[s], wt, s, t)) return true;
  if (!Number.isNaN(ws) && !Number.isNaN(wt) && stepBetween(space, ws, wt, s, t)) return true;
  // A lift's floor can also be at the top of its travel.
  const ls = space.liftTop[s];
  const lt = space.liftTop[t];
  if (Number.isNaN(ls) && Number.isNaN(lt)) return false;
  if (!Number.isNaN(ls) && stepBetween(space, ls, space.bottom[t], s, t)) return true;
  if (!Number.isNaN(lt) && stepBetween(space, space.bottom[s], lt, s, t)) return true;
  return !Number.isNaN(ls) && !Number.isNaN(lt) && stepBetween(space, ls, lt, s, t);
}

function stepBetween(space: Space, from: number, to: number, s: number, t: number): boolean {
  if (to - from > MAX_STEP_UP) return false;
  return Math.min(space.top[s], space.top[t]) - Math.max(from, to) >= PLAYER_HEIGHT;
}

const N4 = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
] as const;

/** Every span the player can walk to from span `start` (1 = reachable). Doors count as open. */
export function reachableSpans(space: Space, start: number | readonly number[], blocked?: Uint8Array): Uint8Array {
  const seen = new Uint8Array(space.spanCount);
  const starts = (typeof start === 'number' ? [start] : start).filter((s) => s >= 0);
  if (!starts.length) return seen;
  const stack = [...starts];
  for (const s of starts) seen[s] = 1;
  while (stack.length) {
    const s = stack.pop()!;
    const c = space.column[s];
    const x = c % space.width;
    const y = (c - x) / space.width;
    for (const [dx, dy] of N4) {
      const nc = columnIndex(space, x + dx, y + dy);
      if (nc < 0) continue;
      const t0 = space.first[nc];
      for (let t = t0; t < t0 + space.count[nc]; t++) {
        if (seen[t] || (blocked && blocked[t]) || !canStepSpans(space, s, t)) continue;
        seen[t] = 1;
        stack.push(t);
      }
    }
  }
  return seen;
}

/** The cell of floor f at column c, or null. */
export function cellOn(level: Level, f: number, c: number): Cell | null {
  const floor: Floor | undefined = level.floors[f];
  return floor ? floor.cells[c] : null;
}
