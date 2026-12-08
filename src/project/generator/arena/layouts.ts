/**
 * ARENA: the arena layouts themselves, drawn on a Board.
 *
 * - Hub arenas (deathmatch and horde): a middle (a hall, a courtyard, a plaza, a pit) with a raised core or a sunken
 *   bowl, galleries along its walls, cover standing in it; round it a belt of rooms or open ground, each part with two
 *   ways in or more; an outer loop; on horde maps, gates at the edges where enemies come in, each joined to the arena by
 *   two passages round a wall (nothing in the arena sees an entry, and no gate is a dead end).
 * - Team arenas: a red base on the left, the contested middle on the centre line, and three ways between them (two
 *   flanks and the middle lane) with rooms that cross between the lanes; the right half is the left half's mirror.
 */
import type { Rng } from '../../../music/rng';
import type { SizeId } from '../rules';
import { Board, CLIMB, FLOOR, MAT, STOREY, type Gate, type P } from './board';
import type { ArenaStyle, Belt, Core, HubShape } from './styles';

export type ArenaMode = 'deathmatch' | 'team' | 'horde';

export interface LayoutInput {
  mode: ArenaMode;
  size: SizeId;
  style: ArenaStyle;
  rng: Rng;
  /** Horde (and a deathmatch map that is a horde map too): how many gates (2 to 6; 0: none), and whether one chamber must be roomy (a boss comes in). */
  gates: number;
  bigGate: boolean;
  /** Ceiling (height steps above the floor) where enemies walk: the theme's biggest enemy fits under it. */
  ceil: number;
}

export interface Layout {
  board: Board;
  /** The region the player starts in, and the middle's region. */
  start: number;
  hub: number;
  /** Raised ground by region (galleries, lookouts, perches): strong items and lookouts. */
  balconies: Map<number, P[]>;
  /** What was drawn, in short words (for the summary and the tests). */
  shape: string;
  /** Horde: where health and ammunition are gathered (a few supply points spread round the arena). */
  supply: P[];
}

export const DM_SIZE: Record<SizeId, number> = { small: 42, medium: 52, large: 64, huge: 78 };
export const HORDE_SIZE: Record<SizeId, number> = { small: 50, medium: 60, large: 72, huge: 86 };
export const TEAM_SIZE: Record<SizeId, [number, number]> = { small: [62, 38], medium: [74, 44], large: [88, 52], huge: [104, 62] };
const BELT: Record<SizeId, number> = { small: 6, medium: 8, large: 10, huge: 12 };
/** Horde supply points by size. */
export const SUPPLY: Record<SizeId, number> = { small: 3, medium: 4, large: 5, huge: 5 };

export type Side = Gate['side'];

/**
 * Gap cells joining region a to region b straight across (a one-cell wall between them), in runs. The floors either
 * side may differ by up to two steps (the doorway then holds a stair); along one run they stay the same.
 */
export function crossings(b: Board, ra: number, rb: number): P[][] {
  const runs: P[][] = [];
  // The two heights across the gap ("lo,hi"), or null when it is no crossing.
  const across = (x: number, y: number, dx: number, dy: number): string | null => {
    if (!b.inside(x, y) || b.k[b.i(x, y)] === FLOOR) return null;
    const p = b.i(x - dx, y - dy);
    const q = b.i(x + dx, y + dy);
    if (!b.isFloor(x - dx, y - dy) || !b.isFloor(x + dx, y + dy)) return null;
    const pair = (b.reg[p] === ra && b.reg[q] === rb) || (b.reg[p] === rb && b.reg[q] === ra);
    if (!pair || b.st[p] || b.st[q] || Math.abs(b.h[p] - b.h[q]) > 2 * CLIMB) return null;
    return `${b.h[p]},${b.h[q]}`;
  };
  const ok = (x: number, y: number, dx: number, dy: number, key?: string) => {
    const k = across(x, y, dx, dy);
    return k !== null && (key === undefined || k === key);
  };
  // Horizontal gaps (a wall row between a above and b below), then vertical ones.
  for (const [dx, dy] of [
    [0, 1],
    [1, 0],
  ] as const) {
    const seen = new Set<number>();
    for (let y = 1; y < b.H - 1; y++)
      for (let x = 1; x < b.W - 1; x++) {
        if (seen.has(b.i(x, y)) || !ok(x, y, dx, dy)) continue;
        const run: P[] = [];
        const key = across(x, y, dx, dy)!;
        let cx = x;
        let cy = y;
        while (ok(cx, cy, dx, dy, key)) {
          run.push({ x: cx, y: cy });
          seen.add(b.i(cx, cy));
          cx += dy;
          cy += dx;
        }
        runs.push(run);
      }
  }
  return runs;
}

/** A doorway `width` wide between two regions through the wall between them (true when one was cut); `keep`: where it may go. */
export function connect(b: Board, ra: number, rb: number, width: number, rng: Rng, keep?: (p: P) => boolean): boolean {
  const all = crossings(b, ra, rb);
  // Only the stretches of each run where a doorway may go.
  const parts = keep
    ? all.flatMap((r) => {
        const out: P[][] = [[]];
        for (const p of r)
          if (keep(p)) out[out.length - 1].push(p);
          else if (out[out.length - 1].length) out.push([]);
        return out.filter((x) => x.length);
      })
    : all;
  const runs = parts.filter((r) => r.length >= Math.min(2, width));
  if (!runs.length) return false;
  const run = rng.pick(runs);
  const w = Math.min(width, run.length);
  // Not right at the end of a wall (a doorway in a corner reads badly): keep a cell either side when there is room.
  const lo = run.length - w >= 2 ? 1 : 0;
  const hi = run.length - w - lo;
  const s = rng.int(lo, Math.max(lo, hi));
  b.doorway(run.slice(s, s + w), ra);
  return true;
}

/** Distinct regions a region joins (walking both ways). */
export function neighbours(b: Board): Map<number, Set<number>> {
  const out = new Map<number, Set<number>>();
  for (const r of b.regions) out.set(r.id, new Set());
  for (const l of b.links()) {
    out.get(l.a)!.add(l.b);
    out.get(l.b)!.add(l.a);
  }
  return out;
}

/** Every region gets a second way in (no dead ends): another doorway to a region beside it. */
export function noDeadEnds(b: Board, rng: Rng): void {
  for (let pass = 0; pass < 3; pass++) {
    const nb = neighbours(b);
    let changed = false;
    for (const r of b.regions) {
      const mine = nb.get(r.id)!;
      if (mine.size >= 2 || !b.cellsOf(r.id).length) continue;
      const others = b.regions.filter((o) => o.id !== r.id && !mine.has(o.id) && crossings(b, r.id, o.id).length);
      if (others.length && connect(b, r.id, rng.pick(others).id, 3, rng)) changed = true;
    }
    if (!changed) break;
  }
}

/** Cells within `r` of a doorway or a stair (kept clear of cover). */
export function busy(b: Board, r: number): Uint8Array {
  const out = new Uint8Array(b.n);
  const mark = (x: number, y: number) => {
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) if (b.inside(x + dx, y + dy)) out[b.i(x + dx, y + dy)] = 1;
  };
  for (const d of b.doors) for (const p of d) mark(p.x, p.y);
  for (let i = 0; i < b.n; i++) if (b.st[i]) mark(i % b.W, Math.floor(i / b.W));
  return out;
}

/**
 * Solid cover pieces in a region: on a jittered lattice, only on its level ground, away from doorways and stairs, and
 * never cutting the region (or the map) in two. `count`: how many to try for.
 */
export function cover(b: Board, reg: number, count: number, rng: Rng, keepOut: (x: number, y: number) => boolean, from: P): number {
  if (count <= 0) return 0;
  const cells = b.cellsOf(reg);
  // The region's main level: its most common floor height (not a sunken bowl or a raised stand).
  const tally = new Map<number, number>();
  for (const p of cells) tally.set(b.h[b.i(p.x, p.y)], (tally.get(b.h[b.i(p.x, p.y)]) ?? 0) + 1);
  const base = [...tally].sort((p, q) => q[1] - p[1] || p[0] - q[0])[0]?.[0] ?? 0;
  const near = busy(b, 2);
  const ground = (x: number, y: number) => b.isFloor(x, y) && b.reg[b.i(x, y)] === reg && b.h[b.i(x, y)] === base && !b.st[b.i(x, y)] && !near[b.i(x, y)];
  const xs = cells.map((p) => p.x);
  const ys = cells.map((p) => p.y);
  const x0 = Math.min(...xs);
  const y0 = Math.min(...ys);
  const x1 = Math.max(...xs);
  const y1 = Math.max(...ys);
  const area = cells.length;
  const sp = Math.max(4, Math.round(Math.sqrt(area / count)));
  const spots: P[] = [];
  for (let y = y0 + 2; y <= y1 - 2; y += sp) for (let x = x0 + 2; x <= x1 - 2; x += sp) spots.push({ x: x + rng.int(-1, 1), y: y + rng.int(-1, 1) });
  // Shuffle (seeded) so the first pieces do not all sit in one corner.
  for (let k = spots.length - 1; k > 0; k--) {
    const j = rng.int(0, k);
    [spots[k], spots[j]] = [spots[j], spots[k]];
  }
  let placed = 0;
  for (const s of spots) {
    if (placed >= count) break;
    const shape = rng.pick([
      [2, 2],
      [1, 3],
      [3, 1],
      [1, 2],
      [2, 1],
      [2, 3],
      [3, 2],
    ] as const);
    const [w, h] = shape;
    if (keepOut(s.x, s.y)) continue;
    let fits = true;
    for (let y = s.y - 1; y <= s.y + h && fits; y++) for (let x = s.x - 1; x <= s.x + w && fits; x++) if (!ground(x, y)) fits = false;
    if (!fits) continue;
    const saved: { i: number; k: number; reg: number }[] = [];
    for (let y = s.y; y < s.y + h; y++) for (let x = s.x; x < s.x + w; x++) saved.push({ i: b.i(x, y), k: b.k[b.i(x, y)], reg: b.reg[b.i(x, y)] });
    b.block(s.x, s.y, w, h);
    if (b.pieces(reg) !== 1 || b.stranded(from).length) {
      for (const c of saved) {
        b.k[c.i] = c.k;
        b.reg[c.i] = c.reg;
        b.cov[c.i] = 0;
      }
      continue;
    }
    placed++;
  }
  return placed;
}

/**
 * Buttresses along a region's outer walls: 2 by 2 blocks against the wall every few cells, so no one sees straight
 * along the wall from one end of open ground to the other (starts end up by the walls, far from everything). Never
 * cutting the region in two or leaving anything stranded.
 */
export function buttresses(b: Board, reg: number, rng: Rng, from: P): void {
  const cells = b.cellsOf(reg);
  if (!cells.length) return;
  const near = busy(b, 2);
  const ground = (x: number, y: number) => b.isFloor(x, y) && b.reg[b.i(x, y)] === reg && !b.st[b.i(x, y)] && !near[b.i(x, y)] && !b.cov[b.i(x, y)];
  // Any cell that is not floor, the map's border too.
  const wall = (x: number, y: number) => x >= 0 && y >= 0 && x < b.W && y < b.H && b.k[b.i(x, y)] !== FLOOR;
  const x0 = Math.min(...cells.map((p) => p.x));
  const x1 = Math.max(...cells.map((p) => p.x));
  const y0 = Math.min(...cells.map((p) => p.y));
  const y1 = Math.max(...cells.map((p) => p.y));
  const tries: { x: number; y: number; bx: number; by: number }[] = [];
  const sp = rng.int(7, 9);
  for (let x = x0 + 3 + rng.int(0, 2); x <= x1 - 4; x += sp) {
    tries.push({ x, y: y0, bx: x, by: y0 - 1 });
    tries.push({ x, y: y1 - 1, bx: x, by: y1 + 1 });
  }
  for (let y = y0 + 3 + rng.int(0, 2); y <= y1 - 4; y += sp) {
    tries.push({ x: x0, y, bx: x0 - 1, by: y });
    tries.push({ x: x1 - 1, y, bx: x1 + 1, by: y });
  }
  for (const t of tries) {
    let ok = true;
    for (let dy = 0; dy < 2 && ok; dy++) for (let dx = 0; dx < 2 && ok; dx++) if (!ground(t.x + dx, t.y + dy)) ok = false;
    // Against a wall along its whole side.
    const along = t.bx === t.x ? [wall(t.x, t.by), wall(t.x + 1, t.by)] : [wall(t.bx, t.y), wall(t.bx, t.y + 1)];
    if (!ok || !along.every(Boolean)) continue;
    const saved = [0, 1, 2, 3].map((k) => b.i(t.x + (k % 2), t.y + (k >> 1)));
    b.block(t.x, t.y, 2, 2);
    if (b.pieces(reg) !== 1 || b.stranded(from).length)
      for (const i of saved) {
        b.k[i] = FLOOR;
        b.reg[i] = reg;
        b.cov[i] = 0;
      }
  }
}

/** A raised platform (a tower or a dais) in a region, with stairs down on the sides asked for. Returns its cells. */
export function platform(b: Board, reg: number, x: number, y: number, w: number, h: number, height: number, sides: Side[], sw: number, base = 0): P[] {
  b.raise(x, y, w, h, base + height, reg);
  const run = height / CLIMB - 1;
  for (const s of sides) {
    // Stairs centred on the side, climbing towards the platform.
    if (s === 'north' || s === 'south') {
      const sx = x + Math.floor((w - sw) / 2);
      const sy = s === 'north' ? y - run : y + h + run - 1;
      b.stairs(sx, sy, 0, s === 'north' ? 1 : -1, base, base + height, sw, reg);
    } else {
      const sy = y + Math.floor((h - sw) / 2);
      const sx = s === 'west' ? x - run : x + w + run - 1;
      b.stairs(sx, sy, s === 'west' ? 1 : -1, 0, base, base + height, sw, reg);
    }
  }
  const out: P[] = [];
  for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) out.push({ x: xx, y: yy });
  return out;
}

/** A sunken bowl in a region (a skate-park pit), with a ramp of one step on each side. */
export function bowl(b: Board, reg: number, x: number, y: number, w: number, h: number, depth: number): void {
  for (let yy = y; yy < y + h; yy++)
    for (let xx = x; xx < x + w; xx++)
      if (b.isFloor(xx, yy)) {
        b.h[b.i(xx, yy)] = -depth;
        b.mat[b.i(xx, yy)] = MAT.alt;
      }
  const mx = x + Math.floor(w / 2) - 1;
  const my = y + Math.floor(h / 2) - 1;
  b.stairs(mx, y, 0, 1, 0, -depth, 3, reg);
  b.stairs(mx, y + h - 1, 0, -1, 0, -depth, 3, reg);
  b.stairs(x, my, 1, 0, 0, -depth, 3, reg);
  b.stairs(x + w - 1, my, -1, 0, 0, -depth, 3, reg);
}

/** A raised walkway two cells deep along one wall of a rectangular region, with stairs down at both ends. */
export function gallery(b: Board, reg: number, x0: number, y0: number, x1: number, y1: number, side: Side): P[] {
  const run = STOREY / CLIMB - 1;
  const cells: P[] = [];
  if (side === 'north' || side === 'south') {
    const y = side === 'north' ? y0 : y1 - 1;
    const a = x0 + run + 1;
    const z = x1 - run - 1;
    if (z - a < 4) return [];
    b.raise(a, y, z - a, 2, STOREY, reg);
    b.stairs(x0 + 1, y, 1, 0, 0, STOREY, 2, reg);
    b.stairs(x1 - 2, y, -1, 0, 0, STOREY, 2, reg);
    for (let x = a; x < z; x++) cells.push({ x, y }, { x, y: y + 1 });
  } else {
    const x = side === 'west' ? x0 : x1 - 1;
    const a = y0 + run + 1;
    const z = y1 - run - 1;
    if (z - a < 4) return [];
    b.raise(x, a, 2, z - a, STOREY, reg);
    b.stairs(x, y0 + 1, 0, 1, 0, STOREY, 2, reg);
    b.stairs(x, y1 - 2, 0, -1, 0, STOREY, 2, reg);
    for (let y = a; y < z; y++) cells.push({ x, y }, { x: x + 1, y });
  }
  return cells;
}

/**
 * A horde gate on one edge: a chamber seven cells wide, and either side of it a passage that leaves it at the edge end
 * (through a two-cell gap in its side wall) and runs inward to the arena. No straight line runs from the chamber into
 * the arena (the way out turns twice), so nothing in the arena sees an entry. Takes 15 cells of the edge (at - 7 to
 * at + 7). Returns the chamber's and the passages' regions.
 */
export function gate(b: Board, side: Side, at: number, depth: number, ceil: number, sky: boolean): number[] {
  // Drawn as if on the north edge, then turned: local (u along the edge, v inwards).
  const put = (u: number, v: number): P => {
    switch (side) {
      case 'north':
        return { x: u, y: v };
      case 'south':
        return { x: u, y: b.H - 1 - v };
      case 'west':
        return { x: v, y: u };
      default:
        return { x: b.W - 1 - v, y: u };
    }
  };
  const kind = sky ? 'yard' : 'room';
  const ch = b.region({ role: 'side', kind, label: `${side} gate`, ceil, gate: true });
  const pa = b.region({ role: 'path', kind, label: `${side} gate passage`, ceil });
  const pb = b.region({ role: 'path', kind, label: `${side} gate passage`, ceil });
  for (let v = 1; v <= depth; v++)
    for (let u = at - 3; u <= at + 3; u++) {
      const p = put(u, v);
      b.carve(p.x, p.y, ch, 0, MAT.gate);
    }
  for (const [pr, dir] of [
    [pa, -1],
    [pb, 1],
  ] as const) {
    for (let v = 1; v <= depth + 3; v++)
      for (let k = 5; k <= 7; k++) {
        const p = put(at + dir * k, v);
        b.carve(p.x, p.y, pr, 0, MAT.gate);
      }
    for (let v = 1; v <= 2; v++) {
      const p = put(at + dir * 4, v);
      b.carve(p.x, p.y, pr, 0, MAT.gate);
    }
  }
  const e = put(at, 1 + Math.floor(depth / 2));
  b.gates.push({ x: e.x, y: e.y, side, region: ch, width: 3, clear: sky ? 99 : ceil });
  return [ch, pa, pb];
}

/** How many gates an edge of `len` cells holds (15 cells each, a few apart at least, clear of the corners). */
export const gateRoom = (len: number, margin: number) => Math.max(1, 1 + Math.floor((len - 2 * margin - 19) / 19));

/**
 * Which edges get the gates: one an edge first (two gates: opposite edges; three: three edges, a different one quiet
 * each time), then seconds, within what each edge holds. Enemies come from every side, never all from one.
 */
export function gateEdges(n: number, room: (s: Side) => number, rng: Rng): Side[] {
  const sides: Side[] = ['north', 'east', 'south', 'west'];
  const spin = rng.int(0, 3);
  const order = sides.map((_, k) => sides[(k + spin) % 4]);
  const first = n === 2 ? [order[0], order[2]] : order.slice(0, Math.min(4, n));
  const out: Side[] = [];
  for (const list of [first, order])
    for (let k = 0; out.length < n && k < 4 * n; k++) {
      const s = list[k % list.length];
      if (out.filter((x) => x === s).length < room(s)) out.push(s);
    }
  return out;
}

/** Where along an edge (between lo and hi) its k gates go: one anywhere in the middle half, more spread to the ends. */
export function gateSpots(k: number, lo: number, hi: number, rng: Rng): number[] {
  if (k === 1) return [Math.round(lo + (hi - lo) * (0.25 + 0.5 * rng.next()))];
  return Array.from({ length: k }, (_, j) =>
    Math.max(lo, Math.min(hi, Math.round(lo + ((hi - lo) * j) / (k - 1)) + rng.int(-2, 2) * (j === 0 ? 0 : j === k - 1 ? 0 : 1))),
  );
}

/**
 * A lookout on open ground: a raised stand a storey up with stairs, part of the ground it stands on (at the ground's
 * own level), never cutting anything off. Its top, or nothing.
 */
export function lookout(b: Board, r: number, rng: Rng, horiz: boolean): P[] {
  const cells = b.cellsOf(r);
  const near = busy(b, 2);
  // The ground's own level (its most common height: not a doorway's stair).
  const tally = new Map<number, number>();
  for (const c of cells) tally.set(b.h[b.i(c.x, c.y)], (tally.get(b.h[b.i(c.x, c.y)]) ?? 0) + 1);
  const g = [...tally].sort((p, q) => q[1] - p[1] || p[0] - q[0])[0][0];
  const fits = (x: number, y: number, w: number, h: number) => {
    for (let yy = y - 1; yy <= y + h; yy++)
      for (let xx = x - 1; xx <= x + w; xx++) if (!b.isFloor(xx, yy) || b.reg[b.i(xx, yy)] !== r || b.h[b.i(xx, yy)] !== g || near[b.i(xx, yy)]) return false;
    return true;
  };
  const [w, h] = horiz ? [4, 3] : [3, 4];
  const run = STOREY / CLIMB - 1;
  const cand = cells.filter((p) => fits(p.x - (horiz ? run : 0), p.y - (horiz ? 0 : run), w + (horiz ? 2 * run : 0), h + (horiz ? 0 : 2 * run)));
  if (!cand.length) return [];
  const p = cand[rng.int(0, cand.length - 1)];
  const top = platform(b, r, p.x, p.y, w, h, STOREY, horiz ? ['west', 'east'] : ['north', 'south'], 2, g);
  if (b.middle && b.stranded(b.middle).length) {
    // Undo: never leave anything cut off.
    for (let yy = p.y - run; yy < p.y + h + run; yy++)
      for (let xx = p.x - run; xx < p.x + w + run; xx++)
        if (b.isFloor(xx, yy) && b.reg[b.i(xx, yy)] === r) {
          b.h[b.i(xx, yy)] = g;
          b.st[b.i(xx, yy)] = 0;
          b.mat[b.i(xx, yy)] = MAT.main;
        }
    return [];
  }
  return top;
}

/**
 * Horde supply points: `n` spots on level ground in different regions, spread round the map's middle (never all on
 * one side), away from the gates. Not in gates, passages or the middle's raised core.
 */
export function supplyPoints(b: Board, n: number, skip: Set<number>, rng: Rng): P[] {
  const cx = b.W / 2;
  const cy = b.H / 2;
  const near = busy(b, 1);
  const cand: { reg: number; p: P; a: number }[] = [];
  for (const r of b.regions) {
    if (skip.has(r.id) || r.gate || r.pass) continue;
    const cells = b.cellsOf(r.id);
    if (cells.length < 20) continue;
    const mx = cells.reduce((t, p) => t + p.x, 0) / cells.length;
    const my = cells.reduce((t, p) => t + p.y, 0) / cells.length;
    const level = cells.filter((p) => !b.st[b.i(p.x, p.y)] && !near[b.i(p.x, p.y)] && b.gates.every((g) => Math.hypot(g.x - p.x, g.y - p.y) >= 12));
    if (!level.length) continue;
    const p = level.sort((u, v) => Math.hypot(u.x - mx, u.y - my) - Math.hypot(v.x - mx, v.y - my) || u.y - v.y || u.x - v.x)[0];
    cand.push({ reg: r.id, p, a: Math.atan2(p.y - cy, p.x - cx) });
  }
  if (!cand.length) return [];
  cand.sort((u, v) => u.a - v.a || u.reg - v.reg);
  const k = Math.min(n, cand.length);
  const off = rng.next() * (cand.length / k);
  return Array.from({ length: k }, (_, j) => cand[Math.floor(off + (j * cand.length) / k) % cand.length].p);
}

/** Hub arenas: deathmatch and horde. */
export function hubArena(i: LayoutInput): Layout {
  const { rng, style } = i;
  const horde = i.mode === 'horde';
  const gated = horde || i.gates > 0;
  const S = (horde ? HORDE_SIZE : DM_SIZE)[i.size];
  const W = S + 2 * rng.int(-2, 2);
  const H = S + 2 * rng.int(-2, 2);
  const b = new Board(W, H);
  const balconies = new Map<number, P[]>();
  const addBalcony = (reg: number, cells: P[]) => cells.length && balconies.set(reg, [...(balconies.get(reg) ?? []), ...cells]);

  // Horde gates: which edges, how many on each.
  const cd = i.bigGate ? 5 : 3;
  const G = cd + 4;
  const sides: Side[] = ['north', 'east', 'south', 'west'];
  const gateSides: Side[] = gated ? gateEdges(Math.max(2, Math.min(6, i.gates)), (s) => gateRoom(s === 'north' || s === 'south' ? W : H, G), rng) : [];
  const m = (s: Side) => (gateSides.includes(s) ? G : 1);
  const mN = m('north');
  const mS = m('south');
  const mW = m('west');
  const mE = m('east');

  const belt: Belt = rng.pick(style.belts);
  const yardBelt = belt === 'yard';
  const ring = !yardBelt && (horde || rng.chance(style.ring));
  const rw = 3;
  const kindOf = (sky: boolean) => (sky ? ('yard' as const) : ('room' as const));
  const ceilFor = (base: number) => Math.max(base, i.ceil);

  // The middle first (region 0), so populate puts its first strong item and its power-up there.
  const hub = b.region({ role: 'hub', kind: kindOf(style.hubSky), label: 'the middle', ceil: ceilFor(20) });

  // The outer loop: four sides, corners on the north and south ones.
  const ringReg: Partial<Record<Side, number>> = {};
  if (ring) {
    // On deathmatch maps the loop is for running round: no one comes in there (its long straight sides would put
    // starts in sight of each other).
    for (const s of sides)
      ringReg[s] = b.region({ role: 'path', kind: kindOf(style.ringSky), label: `${s} loop`, ceil: ceilFor(10), ...(horde ? {} : { pass: true }) });
    b.carveRect(mW, mN, W - mW - mE, rw, ringReg.north!, 0, MAT.path);
    b.carveRect(mW, H - mS - rw, W - mW - mE, rw, ringReg.south!, 0, MAT.path);
    b.carveRect(mW, mN + rw, rw, H - mN - mS - 2 * rw, ringReg.west!, 0, MAT.path);
    b.carveRect(W - mE - rw, mN + rw, rw, H - mN - mS - 2 * rw, ringReg.east!, 0, MAT.path);
  }
  const off = ring ? rw + 1 : 0;
  const oN = mN + off;
  const oS = mS + off;
  const oW = mW + off;
  const oE = mE + off;
  // Belt depths, a little different on each side (the middle sits off-centre).
  const bd = BELT[i.size];
  const d = { north: bd + rng.int(-2, 2), south: bd + rng.int(-2, 2), west: bd + rng.int(-2, 2), east: bd + rng.int(-2, 2) };
  // Often the middle leans towards a corner: deep rooms on two sides, shallow ones on the others.
  if (rng.chance(0.5)) {
    const ns = rng.chance(0.5) ? 'north' : 'south';
    const we = rng.chance(0.5) ? 'west' : 'east';
    const more = Math.round(bd * 0.6);
    d[ns] += more;
    d[we] += more;
    d[ns === 'north' ? 'south' : 'north'] -= Math.round(more / 2);
    d[we === 'west' ? 'east' : 'west'] -= Math.round(more / 2);
  }
  for (const s of sides) d[s] = Math.max(5, d[s]);
  const shrink = () => {
    for (const s of sides) d[s] = Math.max(5, d[s] - 1);
  };
  for (let k = 0; k < 6 && (W - oW - oE - d.west - d.east - 2 < 14 || H - oN - oS - d.north - d.south - 2 < 14); k++) shrink();
  const hx0 = oW + d.west + 1;
  const hx1 = W - oE - d.east - 1;
  const hy0 = oN + d.north + 1;
  const hy1 = H - oS - d.south - 1;
  const hw = hx1 - hx0;
  const hh = hy1 - hy0;

  // The middle's outline.
  const shape: HubShape = rng.pick(style.shapes);
  const ccx = (hx0 + hx1 - 1) / 2;
  const ccy = (hy0 + hy1 - 1) / 2;
  const cut = Math.floor(Math.min(hw, hh) / 4);
  const armX = Math.floor(hw * 0.3);
  const armY = Math.floor(hh * 0.3);
  for (let y = hy0; y < hy1; y++)
    for (let x = hx0; x < hx1; x++) {
      const ex = Math.min(x - hx0, hx1 - 1 - x);
      const ey = Math.min(y - hy0, hy1 - 1 - y);
      let inside = true;
      if (shape === 'octagon') inside = ex + ey >= cut;
      else if (shape === 'round') inside = ((x - ccx) / (hw / 2)) ** 2 + ((y - ccy) / (hh / 2)) ** 2 <= 1.04;
      else if (shape === 'cross') inside = ex >= armX || ey >= armY;
      if (inside) b.carve(x, y, hub, 0, MAT.main);
    }

  // The belt round the middle.
  const beltRegs: number[] = [];
  const sideRooms: Record<Side, number[]> = { north: [], south: [], west: [], east: [] };
  const roomsOn = (s: Side) => belt === 'rooms' || (belt === 'split' && (s === 'north' || s === 'south'));
  const corner: number[] = [];
  const beltSky = style.beltSky;
  // Corners: rooms when a side beside them has rooms, else part of the open ground.
  const cornerRect = (s1: 'north' | 'south', s2: 'west' | 'east') => ({
    x: s2 === 'west' ? oW : W - oE - d.east,
    y: s1 === 'north' ? oN : H - oS - d.south,
    w: s2 === 'west' ? d.west : d.east,
    h: s1 === 'north' ? d.north : d.south,
  });
  for (const s1 of ['north', 'south'] as const)
    for (const s2 of ['west', 'east'] as const) {
      if (!roomsOn(s1) && !roomsOn(s2)) continue;
      const r = cornerRect(s1, s2);
      const id = b.region({ role: 'side', kind: kindOf(beltSky && !roomsOn(s1)), label: `${s1}-${s2} corner`, ceil: ceilFor(10) });
      b.carveRect(r.x, r.y, r.w, r.h, id);
      corner.push(id);
      beltRegs.push(id);
    }
  for (const s of sides) {
    const horiz = s === 'north' || s === 'south';
    // The strip beside the middle (yards on a yard side also take the corners).
    let x0 = horiz ? hx0 : s === 'west' ? oW : W - oE - d.east;
    let x1 = horiz ? hx1 : s === 'west' ? oW + d.west : W - oE;
    let y0 = horiz ? (s === 'north' ? oN : H - oS - d.south) : hy0;
    let y1 = horiz ? (s === 'north' ? oN + d.north : H - oS) : hy1;
    if (!roomsOn(s)) {
      // Open ground: one region per side. North and south take the corners when no rooms stand there; east and west
      // run between them (joined straight on), or between the corner rooms (joined by doorways).
      if (horiz) {
        if (!roomsOn('west')) x0 = oW;
        if (!roomsOn('east')) x1 = W - oE;
      } else if (!roomsOn('north')) {
        y0 = oN + d.north;
        y1 = H - oS - d.south;
      } else {
        y0 = oN + d.north + 1;
        y1 = H - oS - d.south - 1;
      }
      const id = b.region({ role: 'path', kind: kindOf(beltSky), label: `${s} ${beltSky ? 'yard' : 'hall'}`, ceil: ceilFor(12) });
      b.carveRect(x0, y0, x1 - x0, y1 - y0, id);
      beltRegs.push(id);
      sideRooms[s].push(id);
      continue;
    }
    // Rooms: the strip cut into one to three rooms by walls.
    const len = horiz ? x1 - x0 : y1 - y0;
    const n = len >= 40 ? 3 : len >= 24 ? 2 : 1;
    const cuts: number[] = [];
    for (let k = 1; k < n; k++) cuts.push(Math.round((len * k) / n) + rng.int(-2, 2));
    let a = 0;
    for (let k = 0; k <= cuts.length; k++) {
      const z = k < cuts.length ? cuts[k] : len;
      const id = b.region({ role: 'path', kind: 'room', label: `${s} room`, ceil: ceilFor(10) });
      if (horiz) b.carveRect(x0 + a, y0, z - a - (k < cuts.length ? 1 : 0), y1 - y0, id);
      else b.carveRect(x0, y0 + a, x1 - x0, z - a - (k < cuts.length ? 1 : 0), id);
      a = z;
      beltRegs.push(id);
      sideRooms[s].push(id);
    }
  }

  // Horde gates on their edges, spread along each.
  if (gated) {
    const per = new Map<Side, number>();
    for (const s of gateSides) per.set(s, (per.get(s) ?? 0) + 1);
    for (const [s, k] of per) {
      const horiz = s === 'north' || s === 'south';
      const lo = (horiz ? mW : mN) + 9;
      const hi = (horiz ? W - mE : H - mS) - 10;
      for (const at of gateSpots(k, lo, hi, rng)) gate(b, s, at, cd, i.ceil, style.ringSky);
    }
  }

  // Levels: belt rooms a step up or down from the middle and the loop (doorways between them hold a stair); open ground
  // that runs on round the middle stays at one level all round.
  // Each side's rooms or ground share one level (the rooms of a side join each other), corners stay level with the
  // loop, so no two neighbours are more than two steps apart.
  // Without the loop, a gate's passages run straight into the side's ground: that side stays level with them.
  const groundLift = rng.pick([0, 4, -4]);
  for (const s of sides) {
    const dh = yardBelt ? (gateSides.length && !ring ? 0 : groundLift) : gateSides.includes(s) && !ring ? 0 : rng.pick([0, 0, 4, -4]);
    if (dh) for (const r of sideRooms[s]) b.lift(r, dh);
  }

  // Raised and sunken parts of the middle, before the doorways.
  const core: Core = rng.pick(style.cores);
  const small = Math.min(hw, hh);
  const middle: P = { x: Math.round(ccx), y: Math.round(ccy) };
  let coreTop: P[] = [];
  if (core === 'tower' && small >= 14) {
    const t = Math.max(3, Math.min(6, Math.round(small / 4)));
    const tx = Math.round(ccx - t / 2 + 0.5);
    const ty = Math.round(ccy - t / 2 + 0.5);
    const axis: Side[] = rng.chance(0.5) ? ['north', 'south'] : ['west', 'east'];
    const more: Side[] = small >= 22 ? (axis[0] === 'north' ? ['west', 'east'] : ['north', 'south']) : [];
    coreTop = platform(b, hub, tx, ty, t, t, STOREY, [...axis, ...more], 2);
  } else if (core === 'dais' || (core === 'tower' && small < 14)) {
    const dd = Math.max(4, Math.min(8, Math.round(small / 3)));
    coreTop = platform(b, hub, Math.round(ccx - dd / 2 + 0.5), Math.round(ccy - dd / 2 + 0.5), dd, dd, 4, sides, 3);
  } else if (core === 'bowl') {
    const dd = Math.max(5, Math.min(10, Math.round(small / 2.5)));
    bowl(b, hub, Math.round(ccx - dd / 2 + 0.5), Math.round(ccy - dd / 2 + 0.5), dd, dd, 4);
  } else {
    // Pillars: four round a low dais in the middle, each at a corner of a square, so no one stands in the open from every side.
    coreTop = platform(b, hub, Math.round(ccx - 1.5), Math.round(ccy - 1.5), 4, 4, 4, ['north', 'south', 'west', 'east'], 2);
    const r = Math.max(4, Math.round(small / 5));
    for (const [sx, sy] of [
      [-1, -1],
      [1, -1],
      [-1, 1],
      [1, 1],
    ])
      b.block(Math.round(ccx + sx * r - 0.5), Math.round(ccy + sy * r - 0.5), 2, 2);
  }
  b.middle = coreTop.length ? coreTop[Math.floor(coreTop.length / 2)] : middle;
  b.power.push(b.middle);

  // Doorways: which walls of the middle open into the belt, which carry a gallery instead.
  // One at most, and only with the outer loop (the side behind it is still reached three ways: both corners and the loop).
  const galleries = ring && shape === 'rect' && small >= 18 ? sides.filter(() => rng.chance(style.gallery)).slice(0, 1) : [];
  const doorSides = sides.filter((s) => !galleries.includes(s));
  for (const s of galleries) {
    const cells = gallery(b, hub, hx0, hy0, hx1, hy1, s);
    addBalcony(hub, cells);
  }
  // Belt rooms: to the loop, to each other, to the middle.
  for (const s of sides) {
    const list = sideRooms[s];
    for (let k = 0; k < list.length; k++) {
      const r = list[k];
      if (ring) connect(b, r, ringReg[s]!, 3, rng);
      // Without the loop the belt itself is the way round: every room joins the next.
      if (k > 0 && (!ring || rng.chance(0.6) || !doorSides.includes(s))) connect(b, list[k - 1], r, 3, rng);
      if (doorSides.includes(s)) {
        connect(b, r, hub, 3, rng);
        // Long walls get a second doorway (more ways into the middle).
        if (crossings(b, r, hub).some((run) => run.length >= 14)) connect(b, r, hub, 2, rng);
      }
    }
  }
  for (const c of corner) {
    for (const s of sides) if (crossings(b, c, ringReg[s] ?? -1).length && ring) connect(b, c, ringReg[s]!, 3, rng);
    for (const s of sides) for (const r of sideRooms[s]) if (crossings(b, c, r).length) connect(b, c, r, 3, rng);
  }
  // Open ground beside the middle: the wall between them broken into short pieces (many ways in).
  for (const s of sides) {
    if (roomsOn(s)) continue;
    for (const r of sideRooms[s])
      for (const run of crossings(b, r, hub)) {
        let k = rng.int(0, 2);
        while (k < run.length) {
          const open = rng.int(2, 3);
          b.doorway(run.slice(k, k + open), hub);
          k += open + rng.int(4, 7);
        }
      }
  }
  noDeadEnds(b, rng);

  // Lookouts on open ground: a raised stand with stairs, part of the ground it stands on.
  for (const s of sides) {
    if (roomsOn(s)) continue;
    for (const r of sideRooms[s]) {
      if (!rng.chance(0.7)) continue;
      addBalcony(r, lookout(b, r, rng, s === 'north' || s === 'south'));
    }
  }

  // Cover: in the middle, and on open ground.
  const keepCore = (x: number, y: number) => Math.hypot(x - ccx, y - ccy) < Math.min(hw, hh) / 4 + 2;
  const hubCells = b.cellsOf(hub).length;
  cover(b, hub, Math.round((style.cover * hubCells) / 100), rng, keepCore, b.middle);
  for (const s of sides)
    if (!roomsOn(s)) for (const r of sideRooms[s]) cover(b, r, Math.round((style.cover * b.cellsOf(r).length) / 100), rng, () => false, b.middle);
  for (const s of sides) if (!roomsOn(s)) for (const r of sideRooms[s]) buttresses(b, r, rng, b.middle);
  // Big rooms get a pillar or two (no straight view from doorway to doorway).
  for (const r of beltRegs)
    if (roomsOn(sideOf(b, r)) && b.cellsOf(r).length >= 70) cover(b, r, 1 + (b.cellsOf(r).length >= 120 ? 1 : 0), rng, () => false, b.middle);

  // The start: a belt room on a side with doorways into the middle (two ways in at least).
  const startPool = doorSides.flatMap((s) => sideRooms[s]).filter((r) => b.cellsOf(r).length >= 12);
  // With gates: the room furthest from every gate (enemies never come in beside the player's way in).
  const far = (r: number) => {
    const c = b.cellsOf(r);
    const x = c.reduce((t, p) => t + p.x, 0) / c.length;
    const y = c.reduce((t, p) => t + p.y, 0) / c.length;
    return Math.min(...b.gates.map((g) => Math.hypot(g.x - x, g.y - y)));
  };
  const start = !startPool.length ? (beltRegs[0] ?? hub) : b.gates.length ? [...startPool].sort((p, q) => far(q) - far(p) || p - q)[0] : rng.pick(startPool);
  if (start !== hub) b.regions[start].role = 'start';
  const supply = horde ? supplyPoints(b, SUPPLY[i.size], new Set([start]), rng) : [];
  b.close();
  return {
    board: b,
    start,
    hub,
    balconies,
    supply,
    shape: `${style.id}/${shape}/${belt}/${core}${ring ? '/loop' : ''}${galleries.length ? `/gallery${galleries.length}` : ''}`,
  };
}

/** Which edge of the map a region mostly lies towards (for the belt's side). */
function sideOf(b: Board, reg: number): Side {
  const c = b.cellsOf(reg);
  const x = c.reduce((s, p) => s + p.x, 0) / Math.max(1, c.length) - b.W / 2;
  const y = c.reduce((s, p) => s + p.y, 0) / Math.max(1, c.length) - b.H / 2;
  return Math.abs(x) > Math.abs(y) ? (x < 0 ? 'west' : 'east') : y < 0 ? 'north' : 'south';
}

/** Team arenas: built on the left half (red), mirrored. */
export function teamArena(i: LayoutInput): Layout {
  const { rng, style } = i;
  const [W0, H0] = TEAM_SIZE[i.size];
  const W = W0 + 2 * rng.int(-1, 1);
  const H = H0 + 2 * rng.int(-1, 1);
  const b = new Board(W, H);
  const M = W / 2;
  const balconies = new Map<number, P[]>();
  const kindOf = (sky: boolean) => (sky ? ('yard' as const) : ('room' as const));
  const fw = rng.int(5, 6);
  const cy = Math.floor(H / 2);
  // Middle first (region 0): the contested centre, on the centre line.
  const mid = b.region({ role: 'hub', kind: kindOf(style.hubSky), label: 'the middle', side: 2, ceil: 20 });
  const base = b.region({ role: 'base', kind: 'room', label: 'red base', side: 0, ceil: 16 });
  const north = b.region({ role: 'path', kind: kindOf(style.ringSky), label: 'north flank', ceil: 10 });
  const south = b.region({ role: 'path', kind: kindOf(style.ringSky), label: 'south flank', ceil: 10 });

  const inner0 = 1 + fw + 1;
  const inner1 = H - 1 - fw - 1;
  // Flanks run the whole width (they cross the centre line: one region each).
  b.carveRect(1, 1, M - 1, fw, north, 0, MAT.path);
  b.carveRect(1, H - 1 - fw, M - 1, fw, south, 0, MAT.path);
  // The base: against the left wall, between the flanks.
  const bw = Math.max(8, Math.min(14, Math.round(W * 0.14))) + rng.int(-1, 1);
  const by0 = inner0;
  const by1 = inner1;
  b.carveRect(1, by0, bw, by1 - by0, base);
  b.base = { x: 1 + Math.floor(bw / 2), y: cy };
  // The middle: on the centre line, between the flanks.
  const mh = rng.int(5, 8);
  const my0 = inner0;
  const my1 = inner1;
  b.carveRect(M - mh, my0, mh, my1 - my0, mid);
  // The field between the base and the middle: one lane with crossing rooms either side of it, two lanes round a keep,
  // or one open field. Outdoor styles lean to the open field.
  const kinds: ('lanes' | 'twin' | 'field')[] = style.hubSky ? ['field', 'lanes', 'twin'] : ['lanes', 'twin', 'twin', 'field'];
  const fieldKind = rng.pick(kinds);
  const lx0 = 1 + bw + 1;
  const lx1 = M - mh - 1;
  const fieldW = lx1 - lx0;
  const lanes: number[] = [];
  const blocks: { id: number; joins: number[] }[] = [];
  // Rooms across the band between a flank and a lane (rows y0 to y1), each joining both.
  const crossRooms = (y0: number, y1: number, up: boolean, lane: number) => {
    if (y1 - y0 < 3) return;
    const n = fieldW >= 22 ? 2 : 1;
    for (let k = 0; k < n; k++) {
      const w = Math.max(5, Math.min(9, Math.floor(fieldW / n) - 3)) + rng.int(-1, 1);
      const slot = Math.floor(fieldW / n);
      const x0 = lx0 + k * slot + rng.int(0, Math.max(0, slot - w - 1));
      const id = b.region({ role: 'side', kind: 'room', label: `${up ? 'north' : 'south'} crossing`, ceil: 10 });
      b.carveRect(x0, y0, Math.min(w, lx1 - x0), y1 - y0, id);
      blocks.push({ id, joins: [lane, up ? north : south] });
    }
  };
  let mw = 0;
  if (fieldKind === 'field') {
    const id = b.region({ role: 'path', kind: kindOf(style.beltSky || style.hubSky), label: 'west field', ceil: 16 });
    b.carveRect(lx0, inner0, fieldW, inner1 - inner0, id);
    lanes.push(id);
  } else if (fieldKind === 'twin') {
    const lw = rng.int(4, 5);
    const off = Math.max(lw + 2, Math.floor((inner1 - inner0) / 4));
    const yN = cy - off - Math.floor(lw / 2);
    const yS = cy + off - Math.floor(lw / 2);
    for (const y0 of [yN, yS]) {
      const id = b.region({ role: 'path', kind: kindOf(style.beltSky), label: `west ${y0 === yN ? 'north' : 'south'} lane`, ceil: 12 });
      b.carveRect(lx0, y0, fieldW, lw, id);
      lanes.push(id);
    }
    // The keep between the two lanes.
    if (yS - 1 - (yN + lw + 1) >= 3) {
      const kw = Math.max(5, Math.min(fieldW - 4, Math.round(fieldW * 0.5)));
      const kx = lx0 + Math.max(0, Math.floor((fieldW - kw) / 2) + rng.int(-1, 1));
      const id = b.region({ role: 'side', kind: 'room', label: 'west keep', ceil: 12 });
      b.carveRect(kx, yN + lw + 1, Math.min(kw, lx1 - kx), yS - 1 - (yN + lw + 1), id);
      blocks.push({ id, joins: [lanes[0], lanes[1]] });
    }
    crossRooms(inner0, yN - 1, true, lanes[0]);
    crossRooms(yS + lw + 1, inner1, false, lanes[1]);
  } else {
    // One lane from the base to the middle, crossing rooms above and below it.
    mw = rng.int(7, 10);
    const id = b.region({ role: 'path', kind: kindOf(style.beltSky), label: 'west lane', ceil: 12 });
    b.carveRect(lx0, cy - Math.floor(mw / 2), fieldW, mw, id);
    lanes.push(id);
    crossRooms(inner0, cy - Math.floor(mw / 2) - 1, true, id);
    crossRooms(cy - Math.floor(mw / 2) + mw + 1, inner1, false, id);
  }
  // Levels: the rooms between the lanes and the flanks a step up or down (their doorways hold a stair).
  for (const r of blocks) {
    const dh = rng.pick([0, 4, -4]);
    if (dh) b.lift(r.id, dh);
  }
  // Raised parts: the middle's platform on the centre line (+4, its stairs face the lanes), the base's perch (+8).
  const th = Math.max(4, Math.min(8, Math.floor((my1 - my0) / 3)));
  const tw = Math.min(3, mh - 3);
  const top = platform(b, mid, M - tw, cy - Math.floor(th / 2), tw, th, 4, ['west', 'north', 'south'], 2);
  b.middle = { x: M - 1, y: cy };
  b.power.push(b.middle);
  // The base's perch along its back wall, stairs at both ends.
  // (Not a balcony: a strong weapon there would lie beside the team's starts; MPH-14.)
  gallery(b, base, 1, by0, 1 + bw, by1, 'west');
  balconies.set(mid, top);
  // Doorways.
  // Doorways three wide at most: each team's base stays its own room, never one space with the middle.
  for (const l of lanes) {
    connect(b, base, l, 3, rng);
    connect(b, l, mid, 3, rng);
  }
  if (fieldKind === 'field') {
    // An open field: doorways to both flanks too.
    connect(b, lanes[0], north, 3, rng);
    connect(b, lanes[0], south, 3, rng);
  }
  connect(b, base, north, 3, rng);
  connect(b, base, south, 3, rng);
  // Flank to middle off the centre line: with its mirror beside it, a doorway there would open the middle and the flank
  // into one space.
  const offCentre = (p: P) => p.x <= M - 4;
  connect(b, north, mid, 3, rng, offCentre);
  connect(b, south, mid, 3, rng, offCentre);
  for (const r of blocks) for (const j of r.joins) connect(b, r.id, j, 3, rng);
  noDeadEnds(b, rng);
  // An open field gets a raised stand in it (a second level to fight over), off the line from the base to the middle.
  if (fieldKind === 'field' && fieldW >= 14) {
    const sx = lx0 + Math.floor(fieldW / 2) - 2;
    const sy = rng.chance(0.5) ? inner0 + 3 : inner1 - 7;
    balconies.set(lanes[0], platform(b, lanes[0], sx, sy, 4, 4, 4, ['west', 'east'], 2));
  }
  // The flanks zig-zag: blocks against one wall then the other (each leaves three cells to pass), so no one sees from
  // one end of a flank to the other (on a team map played as deathmatch, its starts there neither).
  for (const [f, top] of [
    [north, 1],
    [south, H - 1 - fw],
  ] as const) {
    const depth = fw - 3;
    const near = busy(b, 2);
    let side = rng.chance(0.5);
    for (let x = bw + 3 + rng.int(0, 3); x + 1 <= M - 4; x += rng.int(7, 9)) {
      const y = side ? top : top + fw - depth;
      let ok = true;
      for (let yy = y; yy < y + depth && ok; yy++)
        for (let xx = x; xx < x + 2 && ok; xx++) if (!b.isFloor(xx, yy) || b.reg[b.i(xx, yy)] !== f || near[b.i(xx, yy)]) ok = false;
      if (!ok) continue;
      b.block(x, y, 2, depth);
      side = !side;
    }
  }
  // Cover in the lanes and the middle (the middle's on its open floor, off the platform).
  for (const l of lanes)
    cover(b, l, Math.max(1, Math.round((style.cover * b.cellsOf(l).length) / (fieldKind === 'field' ? 70 : 100))), rng, () => false, b.base);
  cover(b, mid, Math.round((style.cover * b.cellsOf(mid).length) / 140), rng, (x) => x >= M - tw - 3, b.base);
  b.mirror();
  b.close();
  return { board: b, start: base, hub: mid, balconies, supply: [], shape: `${style.id}/team/${fieldKind}/fw${fw}${mw ? `/mw${mw}` : ''}` };
}
