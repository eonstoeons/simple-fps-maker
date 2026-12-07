/**
 * Where a lamp's light can get to: the open space round it, not through walls or floors.
 *
 * The world shader lights a spot from a lamp only when the spot's cell is in the lamp's window
 * here, and its height is between the lowest and highest open space the light reached in that
 * cell. The light spreads from the lamp's own open space (its span, see project/space.ts) to the
 * spans of the cells beside it that overlap it in height, as far as it shines. So a wall (no open
 * space) or the floor between two storeys (spans that only touch) stops it, while a doorway, a
 * window, a stairwell or the open sky lets it through. Doors count as open.
 */
import { SPAN_ROOF, columnIndex, spanAt, type Space } from '../project/space';
import { UNIT } from './mesh';

/**
 * Cells across a lamp's window. The biggest lamp (a Work light at size 4) reaches 20 cells; a light
 * that would reach further than MAX_REACH is stopped by walls and floors as far as that, and goes no further.
 */
export const REACH_SIZE = 64;
const HALF = REACH_SIZE / 2 - 1;
export const MAX_REACH = HALF - 1;
/** Kept windows; more than this and the cache starts again (moving lights make a new one for each cell they pass). */
const CACHE = 256;
const FAR = 1e6;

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
  private stamp = 0;

  constructor(private readonly space: Space) {
    this.seen = new Int32Array(space.spanCount);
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
    const key = seeds.length === 1 && this.space.column[seeds[0]] === own ? seeds[0] * 32 + R : `${cx},${cy},${R},${seeds.join(',')}`;
    const had = this.cache.get(key);
    if (had !== undefined) return had;
    if (this.cache.size >= CACHE) this.cache.clear();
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
    const reach = radius + 0.5;
    const stack: number[] = [];
    const take = (s: number) => {
      this.seen[s] = mark;
      stack.push(s);
      const c = sp.column[s];
      const cx = c % sp.width;
      const cy = (c - cx) / sp.width;
      const i = ((cy - y0) * REACH_SIZE + (cx - x0)) * 2;
      const b = sp.bottom[s];
      const t = sp.top[s];
      data[i] = Math.min(data[i], Number.isFinite(b) ? b * UNIT : -FAR);
      data[i + 1] = Math.max(data[i + 1], Number.isFinite(t) ? t * UNIT : FAR);
    };
    for (const s of seeds) if (this.seen[s] !== mark) take(s);
    while (stack.length) {
      const s = stack.pop()!;
      const c = sp.column[s];
      const cx = c % sp.width;
      const cy = (c - cx) / sp.width;
      for (let k = 0; k < 4; k++) {
        const nx = cx + (k === 0 ? 1 : k === 1 ? -1 : 0);
        const ny = cy + (k === 2 ? 1 : k === 3 ? -1 : 0);
        if (nx < x0 || ny < y0 || nx >= x0 + REACH_SIZE || ny >= y0 + REACH_SIZE) continue;
        const nc = columnIndex(sp, nx, ny);
        if (nc < 0) continue;
        // Only as far as the light shines (from the lamp to the nearest point of that cell).
        const dx = Math.max(nx - x, 0, x - (nx + 1));
        const dy = Math.max(ny - y, 0, y - (ny + 1));
        if (dx * dx + dy * dy > reach * reach) continue;
        const t0 = sp.first[nc];
        for (let t = t0; t < t0 + sp.count[nc]; t++) {
          if (this.seen[t] === mark) continue;
          // The air above a wall or a roof lights what is up there, but does not carry the light down
          // the other side (a lamp beside a wall in the open does not light the ground behind it).
          if (sp.flags[s] & SPAN_ROOF && sp.bottom[t] < sp.bottom[s] - 1e-6) continue;
          // Open space beside it at an overlapping height: the light gets through.
          if (Math.min(sp.top[s], sp.top[t]) - Math.max(sp.bottom[s], sp.bottom[t]) > 1e-6) take(t);
        }
      }
    }
    return { x0, y0, data };
  }
}
