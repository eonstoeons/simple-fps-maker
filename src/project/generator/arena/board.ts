/**
 * ARENA: the arena layouts' drawing board. A grid of cells (nothing, wall, floor); each floor cell has a height, the
 * region it belongs to and a material. Regions are carved with a one-cell gap between them (the gap becomes wall when
 * the board is closed) and joined by doorways cut through the gaps; raised parts get stairs. Pure data and every choice
 * from the seeded generator: build.ts turns a board into the map's cells.
 */
import type { AreaKind, Role } from '../plan';

export const VOID = 0;
export const WALL = 1;
export const FLOOR = 2;

/** Floor materials: the region's own floor, its accent, a walkway, raised ground, a gate's floor. */
export const MAT = { main: 0, alt: 1, path: 2, high: 3, gate: 4 } as const;

/** Most a player climbs in one go (types.ts MAX_STEP_UP); drops are any height. */
export const CLIMB = 2;
/** One storey: a raised gallery or tower stands this high. */
export const STOREY = 8;

export interface P {
  x: number;
  y: number;
}

export interface Region {
  id: number;
  role: Role;
  kind: AreaKind;
  /** What it is, in plain words ("the middle", "north gallery"). */
  label: string;
  /** Team maps: 0 red, 1 blue, 2 the middle. */
  side?: number;
  /** Height steps from the region's ground to its ceiling (indoor regions). */
  ceil: number;
  /** A horde gate: a chamber at the map's edge where enemies come in. */
  gate?: boolean;
  /** Raised ground (a gallery, a tower top): strong items and lookouts. */
  high?: boolean;
  /** A way through only (a deathmatch loop): nothing is put there, no start, no item, no cover. */
  pass?: boolean;
}

export interface Gate {
  /** The entry spot (the chamber's middle). */
  x: number;
  y: number;
  /** Which edge: north, east, south or west. */
  side: 'north' | 'east' | 'south' | 'west';
  region: number;
  /** Narrowest passage width (cells) and the ceiling height above the floor (steps; 99 = open sky). */
  width: number;
  clear: number;
}

const N4: readonly [number, number][] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

export class Board {
  readonly n: number;
  k: Uint8Array;
  h: Int16Array;
  reg: Int16Array;
  mat: Uint8Array;
  /** Stairs: the staircase number (0: none). */
  st: Int16Array;
  /** Wall cells that are cover pieces standing in a space (drawn in the accent). */
  cov: Uint8Array;
  regions: Region[] = [];
  gates: Gate[] = [];
  /** The marked middle (the hill, the main control point, the risk-reward spot). */
  middle: P | null = null;
  /** Team maps: the red base's heart (flags, starts). */
  base: P | null = null;
  /** Risk-reward spots: exposed places worth fighting over. */
  power: P[] = [];
  /** Doorways cut through gaps (for openings and lanes). */
  doors: P[][] = [];
  private stairsN = 0;

  constructor(
    readonly W: number,
    readonly H: number,
  ) {
    this.n = W * H;
    this.k = new Uint8Array(this.n);
    this.h = new Int16Array(this.n);
    this.reg = new Int16Array(this.n).fill(-1);
    this.mat = new Uint8Array(this.n);
    this.st = new Int16Array(this.n);
    this.cov = new Uint8Array(this.n);
  }

  /** Inside the frame (the outermost ring of cells always stays wall). */
  inside(x: number, y: number): boolean {
    return x >= 1 && y >= 1 && x < this.W - 1 && y < this.H - 1;
  }
  i(x: number, y: number): number {
    return y * this.W + x;
  }
  isFloor(x: number, y: number): boolean {
    return x >= 0 && y >= 0 && x < this.W && y < this.H && this.k[this.i(x, y)] === FLOOR;
  }

  region(r: Omit<Region, 'id'>): number {
    this.regions.push({ ...r, id: this.regions.length });
    return this.regions.length - 1;
  }

  carve(x: number, y: number, reg: number, h = 0, mat: number = MAT.main): void {
    if (!this.inside(x, y)) return;
    const i = this.i(x, y);
    this.k[i] = FLOOR;
    this.h[i] = h;
    this.reg[i] = reg;
    this.mat[i] = mat;
    this.st[i] = 0;
    this.cov[i] = 0;
  }

  carveRect(x0: number, y0: number, w: number, h: number, reg: number, ht = 0, mat: number = MAT.main): void {
    for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) this.carve(x, y, reg, ht, mat);
  }

  /** Floor cells back to nothing (they become wall when the board is closed, if next to floor). */
  clear(x: number, y: number): void {
    if (x < 0 || y < 0 || x >= this.W || y >= this.H) return;
    const i = this.i(x, y);
    this.k[i] = VOID;
    this.reg[i] = -1;
    this.st[i] = 0;
  }

  /** A solid piece standing in a space (a pillar, a crate stack, a rock): wall cells drawn in the accent. */
  block(x0: number, y0: number, w: number, h: number): void {
    for (let y = y0; y < y0 + h; y++)
      for (let x = x0; x < x0 + w; x++) {
        if (!this.inside(x, y)) continue;
        const i = this.i(x, y);
        this.k[i] = WALL;
        this.reg[i] = -1;
        this.st[i] = 0;
        this.cov[i] = 1;
      }
  }

  /** Raise floor cells already carved (a gallery, a tower). */
  raise(x0: number, y0: number, w: number, h: number, height: number, reg?: number): void {
    for (let y = y0; y < y0 + h; y++)
      for (let x = x0; x < x0 + w; x++) {
        if (!this.isFloor(x, y)) continue;
        const i = this.i(x, y);
        this.h[i] = height;
        this.mat[i] = MAT.high;
        if (reg !== undefined) this.reg[i] = reg;
      }
  }

  /**
   * Stairs: a run of cells from (x, y) heading (dx, dy), climbing from `from` (the floor behind the first cell) to `to`
   * (the floor after the last), two height steps a cell; `width` cells across. Returns the cells laid.
   */
  stairs(x: number, y: number, dx: number, dy: number, from: number, to: number, width: number, reg: number): P[] {
    const steps = Math.abs(to - from) / CLIMB - 1;
    const dir = Math.sign(to - from);
    const [px, py] = dx !== 0 ? [0, 1] : [1, 0];
    const id = ++this.stairsN;
    const out: P[] = [];
    for (let s = 0; s < steps; s++)
      for (let w = 0; w < width; w++) {
        const cx = x + dx * s + px * w;
        const cy = y + dy * s + py * w;
        if (!this.inside(cx, cy)) continue;
        this.carve(cx, cy, reg, from + dir * CLIMB * (s + 1), MAT.path);
        this.st[this.i(cx, cy)] = id;
        out.push({ x: cx, y: cy });
      }
    return out;
  }

  /** Cut a doorway: floor cells through a gap, at the height of what is either side (`step`: a stair between two levels). */
  door(cells: P[], reg: number, h = 0, step = false): void {
    const got: P[] = [];
    const id = step ? ++this.stairsN : 0;
    for (const p of cells) {
      if (!this.inside(p.x, p.y)) continue;
      if (this.k[this.i(p.x, p.y)] === FLOOR) continue;
      this.carve(p.x, p.y, reg, h, MAT.path);
      if (id) this.st[this.i(p.x, p.y)] = id;
      got.push(p);
    }
    if (got.length) this.doors.push(got);
  }

  /** A doorway through a gap between two floors: level with them, one step up when they differ by a step, a stair cell between when they differ by two. */
  doorway(cells: P[], reg: number): void {
    if (!cells.length) return;
    const p0 = cells[0];
    // The two sides of the gap: across the run (for one cell, the way with floor on both sides).
    const [sx, sy] =
      cells.length > 1
        ? [Math.abs(cells[1].y - p0.y), Math.abs(cells[1].x - p0.x)]
        : this.isFloor(p0.x - 1, p0.y) && this.isFloor(p0.x + 1, p0.y)
          ? [1, 0]
          : [0, 1];
    const hs: number[] = [];
    for (const p of cells)
      for (const k of [-1, 1]) {
        const x = p.x + sx * k;
        const y = p.y + sy * k;
        if (this.isFloor(x, y) && !this.st[this.i(x, y)]) hs.push(this.h[this.i(x, y)]);
      }
    if (!hs.length) return;
    const lo = Math.min(...hs);
    const hi = Math.max(...hs);
    if (hi - lo > CLIMB) this.door(cells, reg, (lo + hi) / 2, true);
    else this.door(cells, reg, hi);
  }

  /** A whole region up or down (its floor, raised parts and stairs alike). */
  lift(reg: number, dh: number): void {
    for (let i = 0; i < this.n; i++) if (this.k[i] === FLOOR && this.reg[i] === reg) this.h[i] += dh;
  }

  /** Every empty cell touching floor (8 ways) becomes wall: the arena is closed. */
  close(): void {
    for (let y = 0; y < this.H; y++)
      for (let x = 0; x < this.W; x++) {
        const i = this.i(x, y);
        if (this.k[i] !== VOID) continue;
        let near = false;
        for (let dy = -1; dy <= 1 && !near; dy++) for (let dx = -1; dx <= 1 && !near; dx++) if (this.isFloor(x + dx, y + dy)) near = true;
        if (near) this.k[i] = WALL;
      }
    for (let x = 0; x < this.W; x++)
      for (const y of [0, this.H - 1]) {
        const i = this.i(x, y);
        if (this.k[i] === FLOOR) this.k[i] = WALL;
      }
    for (let y = 0; y < this.H; y++)
      for (const x of [0, this.W - 1]) {
        const i = this.i(x, y);
        if (this.k[i] === FLOOR) this.k[i] = WALL;
      }
  }

  /** Floor cells made one stair step (height h, a staircase of their own): a step between two levels. */
  ramp(cells: P[], h: number): void {
    const id = ++this.stairsN;
    for (const p of cells)
      if (this.isFloor(p.x, p.y)) {
        this.h[this.i(p.x, p.y)] = h;
        this.st[this.i(p.x, p.y)] = id;
      }
  }

  /** Can a player step from cell a to its neighbour b (climb at most CLIMB, drop any height)? */
  step(a: number, b: number): boolean {
    return this.k[a] === FLOOR && this.k[b] === FLOOR && this.h[b] - this.h[a] <= CLIMB;
  }

  /** Walking distance (cells, 4 ways) from some cells, following the climb rule; -1 where not reachable. */
  walk(from: P[], reverse = false): Int32Array {
    const d = new Int32Array(this.n).fill(-1);
    const q = new Int32Array(this.n);
    let h = 0;
    let t = 0;
    for (const p of from) {
      const i = this.i(p.x, p.y);
      if (this.k[i] === FLOOR && d[i] < 0) ((d[i] = 0), (q[t++] = i));
    }
    while (h < t) {
      const i = q[h++];
      const x = i % this.W;
      const y = (i - x) / this.W;
      for (const [dx, dy] of N4) {
        const X = x + dx;
        const Y = y + dy;
        if (X < 0 || Y < 0 || X >= this.W || Y >= this.H) continue;
        const j = Y * this.W + X;
        if (d[j] >= 0 || !(reverse ? this.step(j, i) : this.step(i, j))) continue;
        d[j] = d[i] + 1;
        q[t++] = j;
      }
    }
    return d;
  }

  /** Floor cells that cannot be walked to from `from`, or cannot walk back to it. */
  stranded(from: P): number[] {
    const out = this.walk([from]);
    const back = this.walk([from], true);
    const bad: number[] = [];
    for (let i = 0; i < this.n; i++) if (this.k[i] === FLOOR && (out[i] < 0 || back[i] < 0)) bad.push(i);
    return bad;
  }

  /** Cells of a region. */
  cellsOf(reg: number): P[] {
    const out: P[] = [];
    for (let i = 0; i < this.n; i++) if (this.k[i] === FLOOR && this.reg[i] === reg) out.push({ x: i % this.W, y: Math.floor(i / this.W) });
    return out;
  }

  /** Floor cells the region's walkable part splits into (pieces of one region that do not join up by themselves). */
  pieces(reg: number): number {
    const seen = new Uint8Array(this.n);
    let n = 0;
    for (let s = 0; s < this.n; s++) {
      if (seen[s] || this.k[s] !== FLOOR || this.reg[s] !== reg) continue;
      n++;
      const q = [s];
      seen[s] = 1;
      while (q.length) {
        const i = q.pop()!;
        const x = i % this.W;
        const y = (i - x) / this.W;
        for (const [dx, dy] of N4) {
          const X = x + dx;
          const Y = y + dy;
          if (X < 0 || Y < 0 || X >= this.W || Y >= this.H) continue;
          const j = Y * this.W + X;
          if (!seen[j] && this.k[j] === FLOOR && this.reg[j] === reg) ((seen[j] = 1), q.push(j));
        }
      }
    }
    return n;
  }

  /** Links between regions: pairs with a crossing a player can walk both ways, and the crossing cells. */
  links(): { a: number; b: number; cells: P[] }[] {
    const map = new Map<string, { a: number; b: number; cells: P[] }>();
    for (let y = 1; y < this.H - 1; y++)
      for (let x = 1; x < this.W - 1; x++) {
        const i = this.i(x, y);
        if (this.k[i] !== FLOOR) continue;
        for (const [dx, dy] of [
          [1, 0],
          [0, 1],
        ] as const) {
          const j = this.i(x + dx, y + dy);
          if (this.k[j] !== FLOOR || this.reg[j] === this.reg[i] || this.reg[i] < 0 || this.reg[j] < 0) continue;
          if (!this.step(i, j) || !this.step(j, i)) continue;
          const a = Math.min(this.reg[i], this.reg[j]);
          const b = Math.max(this.reg[i], this.reg[j]);
          const key = `${a},${b}`;
          if (!map.has(key)) map.set(key, { a, b, cells: [] });
          map.get(key)!.cells.push({ x, y });
        }
      }
    return [...map.values()];
  }

  /**
   * Mirror the left half onto the right (team maps are fair by construction). Regions that reach the centre line stay
   * one region across it (the middle, the flanks' crossing); the others get a twin on the right, of the other side.
   */
  mirror(): void {
    const W = this.W;
    const mid = Math.ceil(W / 2);
    const crosses = new Set<number>();
    for (let y = 0; y < this.H; y++) {
      const r = this.reg[this.i(mid - 1, y)];
      if (this.k[this.i(mid - 1, y)] === FLOOR && r >= 0) crosses.add(r);
    }
    const twin = new Map<number, number>();
    for (const r of [...this.regions]) {
      if (crosses.has(r.id)) continue;
      const side = r.side === 0 ? 1 : r.side === 1 ? 0 : r.side;
      twin.set(r.id, this.region({ ...r, side, label: r.label.replace(/\bred\b/g, 'blue').replace(/\bwest\b/g, 'east') }));
    }
    for (let y = 0; y < this.H; y++)
      for (let x = mid; x < W; x++) {
        const s = this.i(W - 1 - x, y);
        const d = this.i(x, y);
        this.k[d] = this.k[s];
        this.h[d] = this.h[s];
        this.reg[d] = this.reg[s] >= 0 ? (twin.get(this.reg[s]) ?? this.reg[s]) : -1;
        this.mat[d] = this.mat[s];
        this.st[d] = this.st[s] ? this.st[s] + 500 : 0;
        this.cov[d] = this.cov[s];
      }
    this.doors.push(...this.doors.map((c) => c.map((p) => ({ x: W - 1 - p.x, y: p.y }))));
  }
}
