/**
 * Where a lamp's light can get to: the open space round it, not through walls or floors.
 *
 * The world shader lights a spot from a lamp only when the spot's cell is in the lamp's window
 * here, and its height is between the lowest and highest open space the light reached in that
 * cell. The light spreads from the lamp's own open space (its span, see project/space.ts) to the
 * spans of the cells beside it that overlap it in height, as far as it shines. So a wall (no open
 * space) or the floor between two storeys (spans that only touch) stops it, while a doorway, a
 * window, a stairwell or the open sky lets it through. A closed door (RND-17) is lit itself, on both faces, but the
 * light goes no further: `blocked` says which spans a closed door fills, and `invalidate` forgets the kept windows
 * when a door opens or closes.
 *
 * As far as it shines counts the way the light went (RND-10): the shortest way from the lamp's
 * own space (steps across and diagonally), plus the height between the lamp and the space it gets to. So a storey joined to the
 * lamp's by a shaft or a hole far off is lit near that shaft, not right over (or under) the lamp
 * through the slab. In an open room every cell the flat reach covers is still lit.
 */
import { SPAN_ROOF, columnIndex, spanAt, type Space } from '../project/space';
import { UNIT } from './mesh';

/**
 * Cells across a lamp's window. The biggest lamp (a Work light at size 4) reaches 20 cells; a light
 * that would reach further than MAX_REACH is stopped by walls and floors as far as that, and goes no further.
 */
export const REACH_SIZE = 64;
const HALF = REACH_SIZE / 2 - 1;
const MAX_REACH = HALF - 1;
/** Kept windows; more than this and the cache starts again (moving lights make a new one for each cell they pass). */
const CACHE = 256;
const FAR = 1e6;
/** The 8 ways out of a cell: across, then diagonally. */
const DIRS = [1, 0, -1, 0, 0, 1, 0, -1, 1, 1, 1, -1, -1, 1, -1, -1];

export interface ReachTile {
  /** The window's first cell (map x, y). */
  x0: number;
  y0: number;
  /** For each cell of the window, row by row: the lowest and highest height (world units) the light reaches there; none: lowest > highest. */
  data: Float32Array;
}

export class LightReach {
  private cache = new Map<number | string, ReachTile | null>();
  private seen: Int32Array;
  /** How far the light went to each space reached (cells, see spread). */
  private dist = new Float64Array(0);
  /** The height (steps) of the light being spread. */
  private z = 0;
  private stamp = 0;

  constructor(
    private readonly space: Space,
    /** RND-17: whether a closed door fills this span (the light reaches it, but does not spread on from it). */
    private readonly blocked?: (span: number) => boolean,
  ) {
    this.seen = new Int32Array(space.spanCount);
  }

  /** RND-17: forget every kept window (a door opened or closed). */
  invalidate(): void {
    this.cache.clear();
  }

  /**
   * The window for a light at map (x, y) and height h (world units) shining `radius` map units.
   * Null when it cannot be worked out (inside solid rock with no open space beside it): it then
   * lights everything in reach.
   */
  at(x: number, y: number, h: number, radius: number): ReachTile | null {
    const R = Math.min(Math.ceil(radius), MAX_REACH);
    if (!(R >= 0) || !Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(h)) return null;
    const cx = Math.floor(x);
    const cy = Math.floor(y);
    const z = h / UNIT;
    const seeds = this.seeds(x, y, z);
    if (!seeds.length) return null;
    const own = columnIndex(this.space, cx, cy);
    // The lamp's height, in whole steps, counts too (how far the light climbs to another storey, see spread).
    const zq = Math.round(z);
    const key = seeds.length === 1 && this.space.column[seeds[0]] === own ? `${seeds[0]},${R},${zq}` : `${cx},${cy},${R},${zq},${seeds.join(',')}`;
    const had = this.cache.get(key);
    if (had !== undefined) return had;
    if (this.cache.size >= CACHE) this.cache.clear();
    this.z = zq;
    const tile = this.spread(x, y, cx - HALF, cy - HALF, Math.min(radius, MAX_REACH), seeds);
    this.cache.set(key, tile);
    return tile;
  }

  /** The open space the light starts in: its own, or (in a wall: a lamp hung on it, a shot hitting it) that of the nearest open cell beside it. */
  private seeds(x: number, y: number, z: number): number[] {
    const sp = this.space;
    const cx = Math.floor(x);
    const cy = Math.floor(y);
    if (columnIndex(sp, cx, cy) >= 0) {
      const s = spanAt(sp, cx, cy, z);
      if (s >= 0) return [s];
    }
    const fx = x - cx;
    const fy = y - cy;
    const sides: [number, number, number][] = [
      [-1, 0, fx],
      [1, 0, 1 - fx],
      [0, -1, fy],
      [0, 1, 1 - fy],
    ];
    sides.sort((a, b) => a[2] - b[2]);
    const out: number[] = [];
    for (const [dx, dy, d] of sides) {
      if (out.length && d > sides[0][2] + 0.15) break;
      if (columnIndex(sp, cx + dx, cy + dy) < 0) continue;
      const s = spanAt(sp, cx + dx, cy + dy, z);
      if (s >= 0) out.push(s);
    }
    return out;
  }

  private spread(x: number, y: number, x0: number, y0: number, radius: number, seeds: number[]): ReachTile {
    const sp = this.space;
    const data = new Float32Array(REACH_SIZE * REACH_SIZE * 2);
    for (let i = 0; i < data.length; i += 2) {
      data[i] = FAR;
      data[i + 1] = -FAR;
    }
    const mark = ++this.stamp;
    if (this.seen.length < sp.spanCount) this.seen = new Int32Array(sp.spanCount);
    if (this.dist.length < sp.spanCount) this.dist = new Float64Array(sp.spanCount);
    const seen = this.seen;
    const dist = this.dist;
    const reach = radius + 0.5;
    // How long the light's way may be (cells: steps across and diagonally, plus the height between the lamp and the space
    // reached). Such steps are at most 1.083 times the straight line, and the lamp may sit anywhere in its cell (1.6 more),
    // so every cell the flat reach covers in an open room is still reached; a storey reached only by a shaft far off is not.
    const way = 1.083 * reach + 1.6;
    const z = this.z;
    const climb = (t: number) => Math.max(0, sp.bottom[t] - z, z - sp.top[t]) * UNIT;
    const meet = (a: number, b: number) => Math.min(sp.top[a], sp.top[b]) - Math.max(sp.bottom[a], sp.bottom[b]) > 1e-6;
    // A diagonal step only past open space on both sides at that height (never round the corner of a wall).
    const past = (col: number, s: number, t: number) => {
      for (let u = sp.first[col]; u < sp.first[col] + sp.count[col]; u++)
        if (Math.min(sp.top[s], sp.top[t], sp.top[u]) - Math.max(sp.bottom[s], sp.bottom[t], sp.bottom[u]) > 1e-6) return true;
      return false;
    };
    // The shortest way first (a heap of spans by how far the light went).
    const heapS: number[] = [];
    const heapD: number[] = [];
    const push = (s: number, dd: number) => {
      let i = heapS.length;
      heapS.push(s);
      heapD.push(dd);
      while (i > 0) {
        const up = (i - 1) >> 1;
        if (heapD[up] <= dd) break;
        heapS[i] = heapS[up];
        heapD[i] = heapD[up];
        i = up;
      }
      heapS[i] = s;
      heapD[i] = dd;
    };
    const pop = (): number => {
      const top = heapS[0];
      const ls = heapS.pop()!;
      const ld = heapD.pop()!;
      if (heapS.length) {
        let i = 0;
        for (;;) {
          let c = 2 * i + 1;
          if (c >= heapS.length) break;
          if (c + 1 < heapS.length && heapD[c + 1] < heapD[c]) c++;
          if (heapD[c] >= ld) break;
          heapS[i] = heapS[c];
          heapD[i] = heapD[c];
          i = c;
        }
        heapS[i] = ls;
        heapD[i] = ld;
      }
      return top;
    };
    const take = (s: number, dd: number) => {
      if (seen[s] === mark && dist[s] <= dd) return;
      seen[s] = mark;
      dist[s] = dd;
      push(s, dd);
      const c = sp.column[s];
      const cx = c % sp.width;
      const cy = (c - cx) / sp.width;
      const i = ((cy - y0) * REACH_SIZE + (cx - x0)) * 2;
      const b = sp.bottom[s];
      const t = sp.top[s];
      data[i] = Math.min(data[i], Number.isFinite(b) ? b * UNIT : -FAR);
      data[i + 1] = Math.max(data[i + 1], Number.isFinite(t) ? t * UNIT : FAR);
    };
    for (const s of seeds) take(s, 0);
    while (heapS.length) {
      const d0 = heapD[0];
      const s = pop();
      if (d0 > dist[s]) continue; // a longer way to it, already bettered
      // RND-17: a closed door is lit, but the light stops there (unless the lamp is in the doorway itself).
      if (d0 > 0 && this.blocked?.(s)) continue;
      const c = sp.column[s];
      const cx = c % sp.width;
      const cy = (c - cx) / sp.width;
      for (let k = 0; k < 8; k++) {
        const ddx = DIRS[k * 2];
        const ddy = DIRS[k * 2 + 1];
        const nx = cx + ddx;
        const ny = cy + ddy;
        if (nx < x0 || ny < y0 || nx >= x0 + REACH_SIZE || ny >= y0 + REACH_SIZE) continue;
        const nc = columnIndex(sp, nx, ny);
        if (nc < 0) continue;
        // Only as far as the light shines (from the lamp to the nearest point of that cell).
        const dx = Math.max(nx - x, 0, x - (nx + 1));
        const dy = Math.max(ny - y, 0, y - (ny + 1));
        if (dx * dx + dy * dy > reach * reach) continue;
        const diagonal = ddx !== 0 && ddy !== 0;
        const ca = diagonal ? columnIndex(sp, nx, cy) : -1;
        const cb = diagonal ? columnIndex(sp, cx, ny) : -1;
        if (diagonal && (ca < 0 || cb < 0)) continue;
        const dd = dist[s] + (diagonal ? Math.SQRT2 : 1);
        const t0 = sp.first[nc];
        for (let t = t0; t < t0 + sp.count[nc]; t++) {
          if (seen[t] === mark && dist[t] <= dd) continue;
          // The air above a wall or a roof lights what is up there, but does not carry the light down
          // the other side (a lamp beside a wall in the open does not light the ground behind it).
          if (sp.flags[s] & SPAN_ROOF && sp.bottom[t] < sp.bottom[s] - 1e-6) continue;
          // Open space beside it at an overlapping height: the light gets through, if its way there is not too long.
          if (!meet(s, t) || dd + climb(t) > way) continue;
          if (diagonal && !(past(ca, s, t) && past(cb, s, t))) continue;
          take(t, dd);
        }
      }
    }
    return { x0, y0, data };
  }
}
