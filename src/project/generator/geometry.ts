/**
 * The map generator's second step: turn the plan (plan.ts) into a real map with the editor's own operations (createRoom,
 * placeDoor, furnishRoom, updateCells, paintCells). Rooms, outdoor ground and caverns go in their plots, links become
 * corridors (with stairs where heights differ, and a one-step sill where the floor texture changes), tunnels or doors,
 * and rooms get shapes: pillars, a raised or sunken middle, a balcony, a cut corner. Zones keep a small palette each.
 */
import type { Rng } from '../../music/rng';
import { createRoom, placeDoor, updateCells } from '../ops';
import { furnishRoom, solidRadius } from '../presets';
import { MAX_STEP_UP, SKY, type Cell, type CellPos, type Floor, type Rect } from '../types';
import { EMPTY_CELL } from '../defaults';
import type { ThemeKit } from './catalog';
import type { Area, Link, Plan } from './plan';
import { RULES } from './rules';
import { ROOM_ARCHETYPES, type Personality, type Shape } from './archetypes';
import type { StoreyPart } from './storeys';
import type { Space } from '../space';

export interface ZoneLook {
  kit: ThemeKit;
  wall: string;
  accent: string;
  floor: string;
  alt: string;
  corridor: string;
  ceiling: string;
  light: number;
  outdoor: { floor: string; wall: string; preset: string };
  cave: { wall: string; floor: string; ceiling: string; preset: string; tunnel: string };
}

export interface AreaLook {
  preset: string;
  wall: string;
  floor: string;
  ceiling: string;
  light: number;
  ceilingHeight: number;
}

/** A doorway or opening made by a link: where it is, which areas it joins, and its door. */
export interface Opening {
  link: number;
  at: CellPos;
  /** The area whose wall it is in (or the yard side). */
  area: number;
  /** Cells of the corridor (for things placed along the way). */
  corridor: CellPos[];
  door: 'none' | 'plain' | 'key' | 'remote' | 'secret';
}

export interface Built {
  floor: Floor;
  looks: AreaLook[];
  zoneLooks: ZoneLook[];
  openings: Opening[];
  /** Cell → area id (or -1: corridors, walls). */
  owner: Int16Array;
  /** Cells kept free for walking (the corridor bands through rooms). */
  lane: Uint8Array;
  /** Balcony cells by area (for perches and rewards). */
  balconies: Map<number, CellPos[]>;
  /** Windows cut so the player sees an area before reaching it. */
  windows: CellPos[];
  /** Rooms of each area that got a shape (for the summary and the score). */
  shapes: number;
  lookOf: number[];
  /** VERT: the floors above the ground (storeys.ts), bottom to top; absent or empty: none. */
  upper?: Floor[];
  /** VERT: the walkable parts of those floors (where things may go, what to keep clear), for populate. */
  storeys?: StoreyPart[];
  /** VERT: the space of the whole stack as the storey check built it (things do not change it). */
  space?: Space;
  /** VERT: storeys tried and left out, and why, in plain words (absent: none). */
  storeyNotes?: string[];
}

const N4: readonly [number, number][] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];
const N8: readonly [number, number][] = [...N4, [1, 1], [1, -1], [-1, 1], [-1, -1]];

/** Smooth seeded value noise in [-1, 1]: a lattice every `scale` cells, blended. */
export function noiseField(rng: Rng, W: number, H: number, scale: number): Float32Array {
  const gw = Math.ceil(W / scale) + 2;
  const gh = Math.ceil(H / scale) + 2;
  const g = Array.from({ length: gw * gh }, () => rng.range(-1, 1));
  const out = new Float32Array(W * H);
  const s = (t: number) => t * t * (3 - 2 * t);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const fx = x / scale;
      const fy = y / scale;
      const ix = Math.floor(fx);
      const iy = Math.floor(fy);
      const tx = s(fx - ix);
      const ty = s(fy - iy);
      const a = g[iy * gw + ix];
      const b = g[iy * gw + ix + 1];
      const c = g[(iy + 1) * gw + ix];
      const d = g[(iy + 1) * gw + ix + 1];
      out[y * W + x] = a + (b - a) * tx + (c - a) * ty + (a - b - c + d) * tx * ty;
    }
  return out;
}

/** The rectangle covering an area's plots. */
export function plotsRect(plan: Plan, a: Area): Rect {
  const c0 = Math.min(...a.plots.map((p) => p.c));
  const c1 = Math.max(...a.plots.map((p) => p.c));
  const r0 = Math.min(...a.plots.map((p) => p.r));
  const r1 = Math.max(...a.plots.map((p) => p.r));
  return { x: plan.colX[c0], y: plan.rowY[r0], w: plan.colX[c1] + plan.colW[c1] - plan.colX[c0], h: plan.rowY[r1] + plan.rowH[r1] - plan.rowY[r0] };
}

const BAND = 3;

/**
 * Place each area's rectangle in its plots. One anchor room (a two-plot hall, else the hub, the boss room or the
 * best-joined room) takes all its plots; the others are smaller, each side by its own amount, so rooms sit off their
 * corridors' line and their doorways are off-centre. Yards and caverns fill their plots.
 */
export function placeRects(plan: Plan, rng: Rng, roomShare = 0, dense = false, shrink = 0): void {
  const rooms = plan.areas.filter((a) => a.kind === 'room');
  const degree = (a: Area) => plan.links.filter((l) => l.a === a.id || l.b === a.id).length;
  const anchor =
    rooms.find((a) => a.big) ??
    rooms.find((a) => a.role === 'hub') ??
    rooms.find((a) => a.role === 'boss') ??
    [...rooms].filter((a) => a.id !== plan.start).sort((p, q) => degree(q) - degree(p) || p.id - q.id)[0];
  for (const a of plan.areas) {
    const pr = plotsRect(plan, a);
    if (a.kind !== 'room') {
      a.rect = a.kind === 'cave' ? { x: pr.x + 1, y: pr.y + 1, w: pr.w - 2, h: pr.h - 2 } : pr;
      continue;
    }
    const cs = [...new Set(a.plots.map((p) => p.c))];
    const rs = [...new Set(a.plots.map((p) => p.r))];
    const axMin = Math.min(...cs.map((c) => plan.ax[c]));
    const axMax = Math.max(...cs.map((c) => plan.ax[c])) + BAND - 1;
    const ayMin = Math.min(...rs.map((r) => plan.ay[r]));
    const ayMax = Math.max(...rs.map((r) => plan.ay[r])) + BAND - 1;
    // How much of the plot each side takes: the anchor all of it, other halls and the boss room most, side rooms the
    // least; the main path alternates roomier and tighter.
    const open = a.big || a.role === 'hub' || a.role === 'boss' || a.role === 'mid';
    const tight = a.role === 'side' || a.role === 'key';
    // Dense (campaign and co-op places): rooms fill most of their plots, as in a real building, so the ways between
    // them are short passages rather than long tubes, and the map has no hollow middle.
    const base = dense
      ? a === anchor
        ? 1
        : open
          ? rng.range(0.85, 1)
          : tight
            ? rng.range(0.55, 0.9)
            : a.depth % 2 === 0
              ? rng.range(0.75, 1)
              : rng.range(0.6, 0.95)
      : a === anchor
        ? 1
        : open
          ? rng.range(0.6, 0.9)
          : tight
            ? rng.range(0.15, 0.55)
            : a.depth % 2 === 0
              ? rng.range(0.45, 0.85)
              : rng.range(0.2, 0.6);
    const jig = dense ? 0.12 : 0.3;
    const share = () => (a === anchor ? 1 : Math.max(0.05, Math.min(1, base + rng.range(-jig, jig) + (open ? 0 : roomShare) - shrink)));
    const span = (lo: number, hi: number, bandLo: number, bandHi: number) => {
      // The room's walls: from lo…bandLo-2 on one side to bandHi+2…hi on the other.
      const minA = bandLo - 2;
      const maxB = hi;
      const a0 = Math.round(minA - (minA - lo) * share());
      const b0 = Math.round(bandHi + 2 + (maxB - bandHi - 2) * share());
      return { a: Math.max(lo, Math.min(minA, a0)), b: Math.min(hi, Math.max(bandHi + 2, b0)) };
    };
    const sx = span(pr.x + 2, pr.x + pr.w - 3, axMin, axMax);
    const sy = span(pr.y + 2, pr.y + pr.h - 3, ayMin, ayMax);
    a.rect = { x: sx.a, y: sy.a, w: sx.b - sx.a + 1, h: sy.b - sy.a + 1 };
  }
}

/**
 * Walls that show a thing (a chalkboard, shelves, a window, a console): at most RULES.featureRun side by side along a
 * wall, then the zone's plain wall for a stretch; never on a pillar. Also run again on team maps once mirrored.
 */
export function capFeatures(f: Floor, zoneLooks: ZoneLook[], rng: Rng): Floor {
  const W = f.width;
  const plainFor = new Map<string, string>();
  for (const z of zoneLooks) for (const t of zoneWalls(z)) if (RULES.features.test(t) && !plainFor.has(t)) plainFor.set(t, plainWall(z, t));
  if (plainFor.size) {
    const H = f.height;
    const cells = f.cells.slice();
    const feat = (x: number, y: number) => {
      const c = x >= 0 && y >= 0 && x < W && y < H ? cells[y * W + x] : null;
      return c && c.kind === 'wall' && plainFor.has(c.wall) ? c.wall : '';
    };
    const open = (x: number, y: number) => x >= 0 && y >= 0 && x < W && y < H && cells[y * W + x].kind === 'floor';
    const plainAt = (x: number, y: number) => {
      const c = cells[y * W + x];
      cells[y * W + x] = { ...c, wall: plainFor.get(c.wall)! };
    };
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) if (feat(x, y) && ((open(x - 1, y) && open(x + 1, y)) || (open(x, y - 1) && open(x, y + 1)))) plainAt(x, y);
    const thin = (run: CellPos[]) => {
      if (run.length <= RULES.featureRun) return;
      let k = rng.int(0, 2);
      const keep = new Set<number>();
      while (k < run.length) {
        const g = rng.int(1, RULES.featureRun);
        for (let j = 0; j < g && k + j < run.length; j++) keep.add(k + j);
        k += g + rng.int(2, 4);
      }
      run.forEach((p, j) => keep.has(j) || plainAt(p.x, p.y));
    };
    for (const horiz of [true, false]) {
      const outer = horiz ? H : W;
      const inner = horiz ? W : H;
      for (let a = 0; a < outer; a++) {
        let run: CellPos[] = [];
        let tex = '';
        for (let b = 0; b <= inner; b++) {
          const x = horiz ? b : a;
          const y = horiz ? a : b;
          const t = b < inner ? feat(x, y) : '';
          if (t && t === tex) run.push({ x, y });
          else {
            thin(run);
            run = t ? [{ x, y }] : [];
            tex = t;
          }
        }
      }
    }
    f = { ...f, cells };
  }
  return f;
}

/** Every wall texture a zone's look can use. */
function zoneWalls(z: ZoneLook): string[] {
  const p = z.kit.presets;
  return [z.wall, z.accent, ...[...p.halls, ...p.rooms, ...p.small, ...p.boss].map((x) => x.wall)];
}

/** A wall texture, or the zone's plain wall in place of one that shows a thing (a chalkboard, shelves, a window…). */
export function plainWall(z: ZoneLook, tex: string): string {
  return RULES.features.test(tex) ? (zoneWalls(z).find((t) => !RULES.features.test(t)) ?? z.cave.wall) : tex;
}

/** Two areas' plots that touch: which pair, and whether side by side (horizontal) or one above the other. */
function touching(a: Area, b: Area): { pa: { c: number; r: number }; pb: { c: number; r: number }; horizontal: boolean } {
  for (const pa of a.plots)
    for (const pb of b.plots) {
      if (pa.r === pb.r && Math.abs(pa.c - pb.c) === 1) return { pa, pb, horizontal: true };
      if (pa.c === pb.c && Math.abs(pa.r - pb.r) === 1) return { pa, pb, horizontal: false };
    }
  return { pa: a.plots[0], pb: b.plots[0], horizontal: a.plots[0].r === b.plots[0].r };
}

/** How far apart (in cells, wall to wall) two linked areas are along their link: how much height a ramp can climb. */
function linkSpan(plan: Plan, a: Area, b: Area): number {
  if (a.kind === 'yard' && b.kind === 'yard') return 0;
  if (a.kind === 'cave' || b.kind === 'cave') return 5;
  const t = touching(a, b);
  const [lo, hi] = t.horizontal ? (t.pa.c < t.pb.c ? [a, b] : [b, a]) : t.pa.r < t.pb.r ? [a, b] : [b, a];
  const end = (x: Area, far: boolean) => {
    const pr = plotsRect(plan, x);
    if (x.kind === 'yard') return t.horizontal ? (far ? pr.x : pr.x + pr.w - 1) : far ? pr.y : pr.y + pr.h - 1;
    return t.horizontal ? (far ? x.rect.x : x.rect.x + x.rect.w - 1) : far ? x.rect.y : x.rect.y + x.rect.h - 1;
  };
  return end(hi, true) - end(lo, false);
}

/**
 * LVL (owner spec 7.2): no identical rooms side by side. A room near one of the same size and shape (a corridor away,
 * 12 cells at most) is made a cell narrower or shorter from its far side, never past the corridor band it must keep
 * (the rule stretchLink keeps). Run after the heights, whose stairs move walls back.
 */
export function untwinRooms(plan: Plan): void {
  const near = (a: Area, b: Area) =>
    Math.max(a.rect.x - (b.rect.x + b.rect.w), b.rect.x - (a.rect.x + a.rect.w), a.rect.y - (b.rect.y + b.rect.h), b.rect.y - (a.rect.y + a.rect.h)) <= 12;
  const same = (a: Area, b: Area) => (a.rect.w === b.rect.w && a.rect.h === b.rect.h) || (a.rect.w === b.rect.h && a.rect.h === b.rect.w);
  const rooms = plan.areas.filter((a) => a.kind === 'room');
  const shrink = (x: Area): boolean => {
    const r = x.rect;
    const hiX = Math.max(...x.plots.map((p) => plan.ax[p.c])) + BAND + 1;
    const hiY = Math.max(...x.plots.map((p) => plan.ay[p.r])) + BAND + 1;
    const loX = Math.min(...x.plots.map((p) => plan.ax[p.c])) - 2;
    const loY = Math.min(...x.plots.map((p) => plan.ay[p.r])) - 2;
    const moves: (() => void)[] = [];
    const w = () => r.w--;
    const h = () => r.h--;
    if (r.w > 6 && r.x + r.w - 1 > hiX) moves.push(w);
    if (r.h > 6 && r.y + r.h - 1 > hiY) moves[r.h > r.w ? 'unshift' : 'push'](h);
    // (Else from the near side, as far as its band allows.)
    if (r.w > 6 && r.x < loX) moves.push(() => (r.x++, r.w--));
    if (r.h > 6 && r.y < loY) moves.push(() => (r.y++, r.h--));
    const was = { ...r };
    // The first that makes no new twin with another room nearby.
    for (const m of moves) {
      m();
      if (!rooms.some((o) => o !== x && near(o, x) && same(o, x))) return true;
      Object.assign(r, was);
    }
    return false;
  };
  for (let round = 0; round < 3; round++)
    for (let i = 0; i < rooms.length; i++)
      for (let j = i + 1; j < rooms.length; j++) {
        const [a, b] = [rooms[i], rooms[j]];
        if (!near(a, b) || !same(a, b)) continue;
        if (!shrink(b.id > a.id ? b : a)) shrink(b.id > a.id ? a : b);
      }
}

/**
 * Make room for stairs between two rooms: their facing walls move back (never past the corridor band the room must
 * keep) until the gap between them is `want` cells long, or as long as it can be.
 */
function stretchLink(plan: Plan, l: Link, want: number): void {
  const a = plan.areas[l.a];
  const b = plan.areas[l.b];
  const movable = (x: Area) => x.kind === 'room' && !x.big;
  if (!movable(a) && !movable(b)) return;
  if (a.kind === 'cave' || b.kind === 'cave') return;
  const t = touching(a, b);
  const [lo, hi] = t.horizontal ? (t.pa.c < t.pb.c ? [a, b] : [b, a]) : t.pa.r < t.pb.r ? [a, b] : [b, a];
  const bands = (x: Area) => {
    const ids = t.horizontal ? x.plots.map((p) => plan.ax[p.c]) : x.plots.map((p) => plan.ay[p.r]);
    return { lo: Math.min(...ids) - 2, hi: Math.max(...ids) + BAND + 1 };
  };
  for (let k = 0; k < 8 && linkSpan(plan, a, b) < want; k++) {
    const moveLo = movable(lo) && movable(hi) ? k % 2 === 0 : movable(lo);
    const r = (moveLo ? lo : hi).rect;
    if (t.horizontal) {
      if (moveLo && r.x + r.w - 1 > bands(lo).hi && r.w > 6) r.w--;
      else if (!moveLo && r.x < bands(hi).lo && r.w > 6) {
        r.x++;
        r.w--;
      }
    } else if (moveLo && r.y + r.h - 1 > bands(lo).hi && r.h > 6) r.h--;
    else if (!moveLo && r.y < bands(hi).lo && r.h > 6) {
      r.y++;
      r.h--;
    }
  }
}

/** Heights: each area gets a level; linked areas never differ by more than their link's stairs can climb. */
export function assignHeights(plan: Plan, levels: readonly number[], rng: Rng, yardNoise: number, dense = false): void {
  // Maps with height: some links get room for a full storey of stairs (more of them the more levels it uses; more
  // again on dense places, whose rooms otherwise leave too little room between them for stairs).
  if (levels.length > 1) for (const l of plan.links) if (rng.chance(0.3 + 0.1 * levels.length + (dense ? 0.2 : 0))) stretchLink(plan, l, 7);
  const allowed = (l: Link) => {
    const a = plan.areas[l.a];
    const b = plan.areas[l.b];
    if (a.kind === 'yard' && b.kind === 'yard') return l.kind === 'open' ? 0 : 0;
    const span = linkSpan(plan, a, b);
    const yard = a.kind === 'yard' || b.kind === 'yard' ? yardNoise : 0;
    return Math.max(0, Math.min(8, 2 * (span - 3) - yard));
  };
  const h = new Map<number, number>([[plan.start, 0]]);
  plan.areas[plan.start].floorHeight = 0;
  const q = [plan.start];
  while (q.length) {
    const x = q.shift()!;
    for (const l of plan.links.filter((k) => k.a === x || k.b === x)) {
      const y = l.a === x ? l.b : l.a;
      if (h.has(y)) continue;
      let lo = -Infinity;
      let hi = Infinity;
      for (const m of plan.links)
        if ((m.a === y || m.b === y) && h.has(m.a === y ? m.b : m.a)) {
          const n = h.get(m.a === y ? m.b : m.a)!;
          lo = Math.max(lo, n - allowed(m));
          hi = Math.min(hi, n + allowed(m));
        }
      const base = h.get(x)!;
      const want = levels.length > 1 ? rng.pick(levels) : levels[0];
      let v = lo <= hi ? Math.max(lo, Math.min(hi, want)) : base;
      // Snap to an even step so stairs stay regular.
      v = Math.round(v / 2) * 2;
      if (v < lo || v > hi) v = base;
      h.set(y, v);
      plan.areas[y].floorHeight = v;
      q.push(y);
    }
  }
  // Links whose two ends ended up too far apart in height (a loop closing on itself): the higher end comes down until
  // every link can be climbed. Heights only ever go down, so this always settles; no link is ever given up.
  for (let pass = 0; pass < 400; pass++) {
    let moved = false;
    for (const l of plan.links) {
      const a = plan.areas[l.a];
      const b = plan.areas[l.b];
      const al = Math.floor(allowed(l) / 2) * 2;
      if (Math.abs(a.floorHeight - b.floorHeight) <= al) continue;
      const [high, low] = a.floorHeight > b.floorHeight ? [a, b] : [b, a];
      high.floorHeight = low.floorHeight + al;
      moved = true;
    }
    if (!moved) break;
  }
}

const cellOf = (f: Floor, x: number, y: number) => f.cells[y * f.width + x];

/** A mutable copy of a floor's cells, for bulk work; `done` gives the floor back. */
class Cells {
  cells: Cell[];
  constructor(readonly f: Floor) {
    this.cells = f.cells.slice();
  }
  get W() {
    return this.f.width;
  }
  get H() {
    return this.f.height;
  }
  in(x: number, y: number) {
    return x >= 0 && y >= 0 && x < this.f.width && y < this.f.height;
  }
  at(x: number, y: number): Cell | null {
    return this.in(x, y) ? this.cells[y * this.f.width + x] : null;
  }
  set(x: number, y: number, c: Cell) {
    if (this.in(x, y)) this.cells[y * this.f.width + x] = c;
  }
  done(): Floor {
    return { ...this.f, cells: this.cells };
  }
}

const ground = (wall: string, floor: string, ceiling: string, floorHeight: number, ceilingHeight: number, light: number): Cell => ({
  ...EMPTY_CELL,
  kind: 'floor',
  wall,
  floor,
  ceiling,
  floorHeight,
  ceilingHeight,
  light,
  door: null,
});

export interface BuildInput {
  plan: Plan;
  zoneLooks: ZoneLook[];
  looks: AreaLook[];
  complexity: number;
  versus: boolean;
  rng: Rng;
  /** Area → which zone look it uses (a mixed-in theme's look is one more). */
  lookOf: number[];
  personality: Personality;
  /** The most props the furnishing may leave (the rest of the size's budget is for what the filler places). */
  propCap: number;
  /** Campaign and co-op places: rooms get outlines (cut, chamfered and stepped corners), fewer random jogs in corridors. */
  outline?: boolean;
  /**
   * LVL (owner spec 7: the locked door is seen before its key): Straightforward and exploring campaign maps: a key door
   * at the end of a corridor goes in the earlier room's wall, where the player sees it from the room before it.
   */
  doorFirst?: boolean;
  /**
   * LVL (owner spec 7: the way on is brighter): Straightforward campaign maps: how much brighter a corridor on the way on
   * is, and darker a side one; doors light up only on the way on (and key doors).
   */
  guide?: number;
}

/** Build the map's ground floor from the plan. */
export function buildGeometry(floor: Floor, i: BuildInput): Built {
  const { plan, looks, zoneLooks, rng, lookOf } = i;
  const W = floor.width;
  const owner = new Int16Array(W * floor.height).fill(-1);
  const lane = new Uint8Array(W * floor.height);
  const openings: Opening[] = [];
  const balconies = new Map<number, CellPos[]>();
  const windows: CellPos[] = [];
  let shapes = 0;
  const cx = RULES.complexity[i.complexity - 1];

  // 1. Outdoor ground: every yard plot, gently rolling; walls between yards that are not joined.
  const hills = noiseField(rng.fork('hills'), W, floor.height, 9);
  // (Places: the ground rolls twice as much, up to a storey's half either way: terrain, not a flat yard.)
  const yardH = (a: Area, x: number, y: number) => a.floorHeight + Math.round(hills[y * W + x] * (i.outline ? 4 : i.complexity >= 2 ? 2 : 0));
  let g = new Cells(floor);
  for (const a of plan.areas) {
    if (a.kind !== 'yard') continue;
    const z = zoneLooks[lookOf[a.id]];
    const look = looks[a.id];
    for (let y = a.rect.y; y < a.rect.y + a.rect.h; y++)
      for (let x = a.rect.x; x < a.rect.x + a.rect.w; x++) {
        const h = yardH(a, x, y);
        g.set(x, y, ground(z.outdoor.wall, look.floor, SKY, h, h + RULES.ceilings.yard, look.light));
        owner[y * W + x] = a.id;
      }
  }
  // Yards next to each other but not joined (different zones, or no link): a wall on the later one's edge.
  const linkOf = (a: number, b: number) => plan.links.findIndex((l) => (l.a === a && l.b === b) || (l.a === b && l.b === a));
  for (const a of plan.areas)
    for (const b of plan.areas) {
      if (a.kind !== 'yard' || b.kind !== 'yard' || a.id >= b.id) continue;
      const t = touching(a, b);
      if (Math.abs(t.pa.c - t.pb.c) + Math.abs(t.pa.r - t.pb.r) !== 1) continue;
      const li = linkOf(a.id, b.id);
      const l = li >= 0 ? plan.links[li] : null;
      if (l && l.kind === 'open' && a.zone === b.zone) continue;
      // The wall goes on the edge of the later zone's plot (the higher id if the same zone).
      const late = b.zone > a.zone || (b.zone === a.zone && b.id > a.id) ? b : a;
      const early = late === a ? b : a;
      const tl = touching(late, early);
      const pr = plotsRect(plan, late);
      const cells: CellPos[] = [];
      if (tl.horizontal) {
        const x = tl.pa.c < tl.pb.c ? pr.x + pr.w - 1 : pr.x;
        const y0 = plan.rowY[tl.pa.r];
        for (let y = y0; y < y0 + plan.rowH[tl.pa.r]; y++) cells.push({ x, y });
      } else {
        const y = tl.pa.r < tl.pb.r ? pr.y + pr.h - 1 : pr.y;
        const x0 = plan.colX[tl.pa.c];
        for (let x = x0; x < x0 + plan.colW[tl.pa.c]; x++) cells.push({ x, y });
      }
      const wall = zoneLooks[lookOf[late.id]].outdoor.wall;
      for (const p of cells) {
        g.set(p.x, p.y, { ...EMPTY_CELL, kind: 'wall', wall });
        owner[p.y * W + p.x] = -1;
      }
      if (l) {
        // A doorway in that wall at the link's axis (a gate, or a shortcut).
        const at = tl.horizontal ? { x: cells[0].x, y: plan.ay[tl.pa.r] + 1 } : { x: plan.ax[tl.pa.c] + 1, y: cells[0].y };
        const n1 = tl.horizontal ? [g.at(at.x - 1, at.y), g.at(at.x + 1, at.y)] : [g.at(at.x, at.y - 1), g.at(at.x, at.y + 1)];
        const h = Math.max(...n1.map((c) => (c && c.kind === 'floor' ? c.floorHeight : 0)));
        g.set(at.x, at.y, ground(wall, looks[late.id].floor, SKY, h, h + 8, looks[late.id].light));
        openings.push({ link: li, at, area: late.id, corridor: [], door: l.kind === 'gate' ? 'key' : l.kind === 'shortcut' ? 'remote' : 'none' });
      }
    }
  let f = g.done();

  // 2. Rooms (walls and inside), and caverns.
  for (const a of plan.areas) {
    if (a.kind !== 'room') continue;
    const look = looks[a.id];
    f = createRoom(f, a.rect, {
      wall: look.wall,
      floor: look.floor,
      ceiling: look.ceiling,
      light: look.light,
      floorHeight: a.floorHeight,
      ceilingHeight: a.floorHeight + look.ceilingHeight,
    });
    for (let y = a.rect.y + 1; y < a.rect.y + a.rect.h - 1; y++) for (let x = a.rect.x + 1; x < a.rect.x + a.rect.w - 1; x++) owner[y * W + x] = a.id;
  }
  g = new Cells(f);
  const caveNoise = noiseField(rng.fork('caves'), W, floor.height, 5);
  const caveFloor = (a: Area, x: number, y: number) => a.floorHeight + Math.round(caveNoise[y * W + x]);
  const caveCeil = (x: number, y: number, fh: number) =>
    fh + Math.round(RULES.ceilings.cave[0] + (caveNoise[((y * 7) % floor.height) * W + x] * 0.5 + 0.5) * (RULES.ceilings.cave[1] - RULES.ceilings.cave[0]));
  const carveCave = (a: Area, x: number, y: number) => {
    const c = g.at(x, y);
    if (!c || c.kind === 'floor') return;
    const look = looks[a.id];
    const fh = caveFloor(a, x, y);
    g.set(x, y, ground(look.wall, look.floor, look.ceiling, fh, caveCeil(x, y, fh), look.light));
    owner[y * W + x] = a.id;
  };
  for (const a of plan.areas) {
    if (a.kind !== 'cave') continue;
    // A cavern: blobs round the middle of its plot (where its tunnels meet), never touching the plot's edge.
    const r = a.rect;
    const cxm = plan.ax[a.plots[0].c] + 1;
    const cym = plan.ay[a.plots[0].r] + 1;
    const blobs = 3 + rng.int(0, 2) + (a.big ? 3 : 0);
    const pts: { x: number; y: number; rad: number }[] = [{ x: cxm, y: cym, rad: rng.range(2.5, 3.8) }];
    for (let k = 1; k < blobs; k++) {
      const prev = rng.pick(pts);
      pts.push({ x: prev.x + rng.range(-3.5, 3.5), y: prev.y + rng.range(-3.5, 3.5), rad: rng.range(1.8, 3.4) });
    }
    if (a.big)
      for (const p of a.plots.slice(1)) {
        // A big cavern's plots are joined by a broad passage of overlapping blobs from middle to middle.
        const tx = plan.ax[p.c] + 1;
        const ty = plan.ay[p.r] + 1;
        const steps = Math.ceil(Math.hypot(tx - cxm, ty - cym) / 2);
        for (let k = 0; k <= steps; k++) pts.push({ x: cxm + ((tx - cxm) * k) / steps, y: cym + ((ty - cym) * k) / steps, rad: k === steps ? 3.5 : 2 });
      }
    for (let y = r.y + 1; y < r.y + r.h - 1; y++)
      for (let x = r.x + 1; x < r.x + r.w - 1; x++) if (pts.some((p) => Math.hypot(x - p.x, y - p.y) <= p.rad)) carveCave(a, x, y);
  }
  f = g.done();

  // 3. Links: corridors between rooms, paths from rooms to outdoor ground, tunnels between caverns.
  const doorChance = i.versus ? 0 : i.complexity >= 2 ? 0.35 : 0.15;
  plan.links.forEach((l, li) => {
    const a = plan.areas[l.a];
    const b = plan.areas[l.b];
    if (a.kind === 'yard' && b.kind === 'yard') return; // joined ground or a doorway in a wall, done above
    if (a.kind === 'cave' || b.kind === 'cave') {
      f = tunnel(f, plan, l, li, a, b);
      return;
    }
    f = corridor(f, plan, l, li, a, b);
  });

  function corridor(fl: Floor, pl: Plan, l: Link, li: number, a: Area, b: Area): Floor {
    const t = touching(a, b);
    const [lo, hi] = t.horizontal ? (t.pa.c < t.pb.c ? [a, b] : [b, a]) : t.pa.r < t.pb.r ? [a, b] : [b, a];
    const pLo = lo === a ? t.pa : t.pb;
    const band0 = t.horizontal ? pl.ay[pLo.r] : pl.ax[pLo.c];
    const w = l.width;
    const start = (x: Area) => {
      const pr = plotsRect(pl, x);
      return x.kind === 'yard' ? (t.horizontal ? pr.x + pr.w - 1 : pr.y + pr.h - 1) : t.horizontal ? x.rect.x + x.rect.w - 1 : x.rect.y + x.rect.h - 1;
    };
    const end = (x: Area) => {
      const pr = plotsRect(pl, x);
      return x.kind === 'yard' ? (t.horizontal ? pr.x : pr.y) : t.horizontal ? x.rect.x : x.rect.y;
    };
    const s0 = start(lo);
    const s1 = end(hi);
    const n = s1 - s0 + 1;
    const cg = new Cells(fl);
    const at = (k: number, q: number): CellPos => (t.horizontal ? { x: s0 + k, y: band0 + q } : { x: band0 + q, y: s0 + k });
    // Where the way runs across the band: straight, or with a dogleg or two (out of the band and back) on long flat
    // stretches. Its ends stay in the band, where the rooms' walls are opened for it.
    const room = BAND - w;
    const e0 = rng.int(0, room);
    // Between two rooms the far end may sit elsewhere in the band (a jog); at outdoor ground it stays put.
    // (Campaign and co-op places: short passages run straight through.)
    const jog = lo.kind === 'room' && hi.kind === 'room' ? rng.int(0, room) : e0;
    const e1 = i.outline && n < 6 ? e0 : jog;
    let lat: (k: number) => number = () => e0;
    let bridge: (k: number) => [number, number] | null = () => null;
    const pos = (k: number, j: number): CellPos => at(k, lat(k) + j);
    const heightAt = (x: Area, p: CellPos) => {
      const c = cg.at(p.x, p.y);
      return x.kind === 'yard' && c && c.kind === 'floor' ? c.floorHeight : x.floorHeight;
    };
    const hA = Math.max(...Array.from({ length: w }, (_, j) => heightAt(lo, pos(0, j))));
    const hB = Math.max(...Array.from({ length: w }, (_, j) => heightAt(hi, pos(n - 1, j))));
    const dh = hB - hA;
    const steps = Math.ceil(Math.abs(dh) / 2);
    const inner = n - 2;
    const rampAt = 1 + Math.max(0, Math.floor((inner - steps) / 2));
    {
      // Bends only where the floor is flat (never on the stairs), never right at a room, and not on gated ways.
      const flat = (k: number) => k >= 2 && k <= n - 3 && (dh === 0 || k < rampAt - 1 || k > rampAt + steps);
      const ks = Array.from({ length: n }, (_, k) => k).filter(flat);
      // A bend has a reason on long ways (to break a sightline); short passages between rooms run straight.
      if (l.kind === 'open' && ks.length >= 2 && rng.chance(i.outline ? (n >= 8 ? 0.55 : 0.1) : 0.9)) {
        const two = ks.length >= 4 && rng.chance(0.5);
        const k1 = ks[rng.int(0, ks.length - (two ? 3 : 1))];
        const later = ks.filter((k) => k > k1 + (two ? 1 : 0));
        const k2 = two && later.length ? later[rng.int(0, later.length - 1)] : n;
        // The middle stretch: up to two cells out of the band either side.
        let m = rng.int(-2, room + 2);
        if (m === e0) m = m + (m > -2 ? -1 : 1);
        const mid = k2 < n ? m : e1;
        const latOf = (k: number) => (k < k1 ? e0 : k < k2 ? mid : e1);
        const bridgeOf = (k: number): [number, number] | null => {
          if (k !== k1 && k !== k2) return null;
          const a0 = k === k1 ? e0 : mid;
          const b0 = k === k1 ? mid : e1;
          return [Math.min(a0, b0), Math.max(a0, b0) + w - 1];
        };
        // Only through empty ground: anything already there keeps the way straight.
        let clear = true;
        for (let k = 1; k < n - 1 && clear; k++) {
          const sp = bridgeOf(k) ?? [latOf(k), latOf(k) + w - 1];
          for (let q = sp[0] - 1; q <= sp[1] + 1 && clear; q++) {
            if (q >= 0 && q < BAND) continue;
            const c = cg.at(at(k, q).x, at(k, q).y);
            if (!c || c.kind !== 'empty') clear = false;
          }
        }
        if (clear) {
          lat = latOf;
          bridge = bridgeOf;
        }
      }
    }
    const zl = zoneLooks[lookOf[(b.zone > a.zone ? b : a).id]];
    const sill = dh === 0 && n >= 4 ? 1 : 0;
    const lean = i.guide ? (a.main && b.main ? i.guide : -i.guide) : 0;
    const light = Math.max(8, zl.light + RULES.light.corridor + (a.main && b.main ? RULES.light.mainBoost : 0) + lean);
    // Stairs share a number per staircase (one corridor, one staircase).
    let mark = 1;
    for (const c of fl.cells) if (c.stairs && c.stairs >= mark) mark = c.stairs + 1;
    const cells: CellPos[] = [];
    for (let k = 0; k < n; k++) {
      const taken = Math.max(0, Math.min(steps, k - rampAt + 1));
      const h = k === 0 ? hA : k === n - 1 ? hB : hA + Math.sign(dh) * Math.min(Math.abs(dh), 2 * taken) + sill;
      // Steps only where the floor climbs; flat landings either side.
      const ramp = dh !== 0 && k > 0 && k < n - 1 && k >= rampAt && k < rampAt + steps;
      const sp = bridge(k) ?? [lat(k), lat(k) + w - 1];
      for (let q = sp[0]; q <= sp[1]; q++) {
        const p = at(k, q);
        const cur = cg.at(p.x, p.y);
        if (!cur) continue;
        const endCell = k === 0 || k === n - 1;
        const side = k === 0 ? lo : k === n - 1 ? hi : null;
        if (endCell && cur.kind === 'floor' && side?.kind === 'yard') {
          lane[p.y * W + p.x] = 1;
          continue; // outdoor ground already there
        }
        const room = side ? looks[side.id] : null;
        const ceil = room && side!.kind === 'room' ? Math.min(side!.floorHeight + room.ceilingHeight, h + 8) : h + RULES.ceilings.corridor;
        const cell: Cell = {
          ...EMPTY_CELL,
          kind: 'floor',
          wall: ramp ? zl.kit.step : zl.kit.trim,
          floor: room ? room.floor : zl.corridor,
          ceiling: side?.kind === 'yard' ? SKY : room ? room.ceiling : zl.ceiling,
          floorHeight: h,
          ceilingHeight: Math.max(h + 6, ceil),
          light: room ? room.light : light,
          door: null,
          ...(ramp ? { stairs: mark } : {}),
        };
        cg.set(p.x, p.y, cell);
        lane[p.y * W + p.x] = 1;
        cells.push(p);
      }
    }
    // The band continues into each room, so nothing solid is put in the way.
    for (const x of [lo, hi])
      if (x.kind === 'room')
        for (let k = 1; k < (t.horizontal ? x.rect.w : x.rect.h) - 1; k++)
          for (let j = 0; j < w; j++) {
            const q = lat(x === lo ? 0 : n - 1) + j;
            const p = t.horizontal ? { x: x.rect.x + k, y: band0 + q } : { x: band0 + q, y: x.rect.y + k };
            lane[p.y * W + p.x] = 1;
          }
    // Walls along the corridor.
    for (const p of cells)
      for (const [dx, dy] of N8) {
        const c = cg.at(p.x + dx, p.y + dy);
        if (c && c.kind === 'empty') cg.set(p.x + dx, p.y + dy, { ...EMPTY_CELL, kind: 'wall', wall: zl.wall });
      }
    let out = cg.done();
    // Doors: a gate's key door on the later zone's side, a shortcut's switch door on the earlier side, plain doors now and then.
    const sideOf = (x: Area) => (x === lo ? 0 : n - 1);
    const mid = Math.floor(w / 2);
    const later = b.zone > a.zone ? b : b.zone < a.zone ? a : hi;
    const earlier = later === a ? b : a;
    let doorArea: Area | null = null;
    let door: Opening['door'] = 'none';
    if (l.kind === 'gate') {
      doorArea = (i.doorFirst ? [earlier, later] : [later, earlier]).find((x) => x.kind === 'room') ?? null;
      door = 'key';
    } else if (l.kind === 'shortcut') {
      doorArea = earlier.kind === 'room' ? earlier : later.kind === 'room' ? later : null;
      door = 'remote';
    } else if (rng.chance(doorChance) && (hi.kind === 'room' || lo.kind === 'room') && w === 1) {
      doorArea = hi.kind === 'room' ? hi : lo;
      door = 'plain';
    }
    if (door !== 'none' && !doorArea) {
      // Room to outdoor ground with a gate: the door goes in the middle of the corridor.
      const k = Math.floor(n / 2);
      const at = pos(k, mid);
      openings.push({ link: li, at, area: later.id, corridor: cells, door });
    } else if (doorArea) {
      const at = pos(sideOf(doorArea), mid);
      openings.push({ link: li, at, area: doorArea.id, corridor: cells, door });
    } else {
      openings.push({ link: li, at: pos(sideOf(hi), mid), area: hi.id, corridor: cells, door: 'none' });
    }
    // A door needs walls on both sides: a wider way is narrowed to one cell there.
    const o = openings[openings.length - 1];
    if (o.door !== 'none' && w > 1) {
      const k = t.horizontal ? o.at.x - s0 : o.at.y - s0;
      for (let j = 0; j < w; j++)
        if (j !== mid) {
          const p = pos(k, j);
          out = updateCells(out, [p.y * W + p.x], () => ({ ...EMPTY_CELL, kind: 'wall', wall: zl.wall }));
        }
    }
    return out;
  }

  function tunnel(fl: Floor, pl: Plan, l: Link, li: number, a: Area, b: Area): Floor {
    const t = touching(a, b);
    const ca = { x: pl.ax[t.pa.c] + 1, y: pl.ay[t.pa.r] + 1 };
    const cb = { x: pl.ax[t.pb.c] + 1, y: pl.ay[t.pb.r] + 1 };
    // A winding line from one middle to the other (straight for a gate, so its door sits in a neck).
    const path: CellPos[] = [];
    const straight = l.kind !== 'open';
    let x = ca.x;
    let y = ca.y;
    let wob = 0;
    path.push({ x, y });
    while (x !== cb.x || y !== cb.y) {
      if (t.horizontal) {
        x += Math.sign(cb.x - x);
        path.push({ x, y });
        if (!straight && rng.chance(0.3)) wob = Math.max(-2, Math.min(2, wob + rng.int(-1, 1)));
        const remaining = Math.abs(cb.x - x);
        const targetY = remaining < 3 ? cb.y : ca.y + wob;
        while (y !== targetY) {
          y += Math.sign(targetY - y);
          path.push({ x, y });
        }
      } else {
        y += Math.sign(cb.y - y);
        path.push({ x, y });
        if (!straight && rng.chance(0.3)) wob = Math.max(-2, Math.min(2, wob + rng.int(-1, 1)));
        const remaining = Math.abs(cb.y - y);
        const targetX = remaining < 3 ? cb.x : ca.x + wob;
        while (x !== targetX) {
          x += Math.sign(targetX - x);
          path.push({ x, y });
        }
      }
    }
    const cg = new Cells(fl);
    const zl = zoneLooks[lookOf[(b.zone > a.zone ? b : a).id]];
    const len = path.length;
    const cave = (ar: Area) => (ar.kind === 'cave' ? looks[ar.id] : null);
    const lookA = cave(a) ?? cave(b)!;
    // The slope runs only over the part dug now, from the floor where it leaves one area to the floor where it meets the other.
    const owned = (p: CellPos) => cg.at(p.x, p.y)?.kind === 'floor' && owner[p.y * W + p.x] >= 0;
    const kFirst = Math.max(
      0,
      path.findIndex((p) => !owned(p)),
    );
    const kLast =
      len -
      1 -
      Math.max(
        0,
        [...path].reverse().findIndex((p) => !owned(p)),
      );
    const hOf = (k: number, fallback: number) => {
      const c = k >= 0 && k < len ? cg.at(path[k].x, path[k].y) : null;
      return c && c.kind === 'floor' ? c.floorHeight : fallback;
    };
    const h0 = hOf(kFirst - 1, a.floorHeight);
    const h1 = hOf(kLast + 1, b.floorHeight);
    const hAt = (k: number) => Math.round(h0 + ((h1 - h0) * Math.max(0, Math.min(kLast - kFirst + 2, k - kFirst + 1))) / Math.max(1, kLast - kFirst + 2));
    const w = straight ? 1 : l.width;
    const cells: CellPos[] = [];
    path.forEach((p, k) => {
      const h = hAt(k);
      for (let dy = 0; dy < w; dy++)
        for (let dx = 0; dx < w; dx++) {
          const q = { x: p.x + dx, y: p.y + dy };
          const c = cg.at(q.x, q.y);
          if (!c) continue;
          if (c.kind === 'floor' && owner[q.y * W + q.x] >= 0) {
            lane[q.y * W + q.x] = 1;
            continue;
          }
          if (c.kind === 'floor' && c.floorHeight === h) continue;
          cg.set(q.x, q.y, ground(lookA.wall, zl.cave.tunnel, lookA.ceiling, h, h + 10, Math.max(10, zl.light - 10)));
          lane[q.y * W + q.x] = 1;
          cells.push(q);
        }
    });
    for (const p of cells)
      for (const [dx, dy] of N8) {
        const c = cg.at(p.x + dx, p.y + dy);
        if (c && c.kind === 'empty') cg.set(p.x + dx, p.y + dy, { ...EMPTY_CELL, kind: 'wall', wall: lookA.wall });
      }
    // A gate's door: in the middle of the tunnel, where it is one cell wide with rock either side.
    if (l.kind !== 'open') {
      const mids = cells.filter((_p, k) => k > 2 && k < cells.length - 3);
      const ok = mids.find((p) => {
        const side = t.horizontal ? [cg.at(p.x, p.y - 1), cg.at(p.x, p.y + 1)] : [cg.at(p.x - 1, p.y), cg.at(p.x + 1, p.y)];
        return side.every((c) => c && c.kind === 'wall');
      });
      // None (a short or wide tunnel, QA2-2: keys with no door): the tunnel is narrowed to one cell for the door, at
      // the straight stretch nearest its middle, walling the rest of the tunnel across (never an area's own floor).
      const narrowed = (): CellPos | null => {
        const byMid = cells.map((_p, k) => k).sort((i, j) => Math.abs(i - cells.length / 2) - Math.abs(j - cells.length / 2) || i - j);
        for (const k of byMid) {
          const p = cells[k];
          const along = t.horizontal ? [cg.at(p.x - 1, p.y), cg.at(p.x + 1, p.y)] : [cg.at(p.x, p.y - 1), cg.at(p.x, p.y + 1)];
          if (!along.every((c) => c && c.kind === 'floor') || owner[p.y * W + p.x] >= 0) continue;
          const span: CellPos[] = [];
          let fits = true;
          for (const dir of [-1, 1])
            for (let d = 1; d <= 6 && fits; d++) {
              const q = t.horizontal ? { x: p.x, y: p.y + d * dir } : { x: p.x + d * dir, y: p.y };
              const c = cg.at(q.x, q.y);
              if (!c || c.kind !== 'floor') break;
              if (owner[q.y * W + q.x] >= 0) fits = false;
              else span.push(q);
            }
          if (!fits) continue;
          for (const q of span) cg.set(q.x, q.y, { ...EMPTY_CELL, kind: 'wall', wall: lookA.wall });
          return p;
        }
        return null;
      };
      const at = ok ?? narrowed();
      if (at) openings.push({ link: li, at, area: b.zone > a.zone ? b.id : a.id, corridor: cells, door: l.kind === 'gate' ? 'key' : 'remote' });
      else openings.push({ link: li, at: cells[Math.floor(cells.length / 2)] ?? path[0], area: b.id, corridor: cells, door: 'none' });
    } else openings.push({ link: li, at: path[Math.floor(len / 2)], area: b.id, corridor: cells, door: 'none' });
    return cg.done();
  }

  // 4. Room shapes: a cut corner, pillars, a raised or sunken middle, a balcony. Never on the walking lanes.
  for (const a of plan.areas) {
    if (a.kind !== 'room') continue;
    const r = a.rect;
    const x0 = r.x + 1;
    const y0 = r.y + 1;
    const x1 = r.x + r.w - 2;
    const y1 = r.y + r.h - 2;
    const iw = x1 - x0 + 1;
    const ih = y1 - y0 + 1;
    const look = looks[a.id];
    const z = zoneLooks[lookOf[a.id]];
    const free = (x: number, y: number) => !lane[y * W + x] && cellOf(f, x, y)?.kind === 'floor' && !cellOf(f, x, y)?.door;
    const nearOpening = (x: number, y: number) => N8.some(([dx, dy]) => openings.some((o) => o.at.x === x + dx && o.at.y === y + dy));
    if (!rng.chance(Math.min(1, cx.shapes * i.personality.shapes)) && a.role !== 'hub' && a.role !== 'boss') continue;
    const edits = new Map<number, Cell>();
    // The room's job decides which shapes it gets (an atrium a balcony, a hall pillars, a ruin a sunken floor…).
    const arch = a.archetype ? ROOM_ARCHETYPES[a.archetype] : undefined;
    const likes = (sh: Shape) => !arch || arch.shapes.includes(sh);
    // Pillars in big rooms.
    if (likes('pillars') && iw >= 8 && ih >= 8 && rng.chance(arch?.shapes[0] === 'pillars' ? 0.9 : 0.6)) {
      const step = rng.pick([3, 4]);
      for (let y = y0 + 2; y <= y1 - 2; y += step)
        for (let x = x0 + 2; x <= x1 - 2; x += step)
          if (free(x, y) && !nearOpening(x, y) && N4.every(([dx, dy]) => !lane[(y + dy) * W + x + dx]))
            edits.set(y * W + x, { ...EMPTY_CELL, kind: 'wall', wall: z.kit.trim !== z.kit.step ? z.accent : z.accent });
      shapes++;
    } else if ((likes('dais') || likes('pit')) && iw >= 5 && ih >= 5) {
      // A raised dais or a sunken pit in the middle, in another floor texture: a height change at the texture's edge.
      const up = (likes('dais') && (!likes('pit') || rng.chance(0.55))) || a.role === 'boss';
      const d = up ? 2 : -2;
      for (let y = y0 + 1; y <= y1 - 1; y++)
        for (let x = x0 + 1; x <= x1 - 1; x++) {
          const c = cellOf(f, x, y);
          if (!c || c.kind !== 'floor' || c.door) continue;
          edits.set(y * W + x, { ...c, floor: z.alt, floorHeight: c.floorHeight + d, wall: z.kit.trim, ceilingHeight: c.ceilingHeight + Math.max(0, d) });
        }
      shapes++;
    }
    // A cut corner (an L-shaped room), where no lane or opening is.
    if (likes('cut') && iw >= 7 && ih >= 7 && rng.chance(arch?.shapes[0] === 'cut' ? 0.7 : 0.4)) {
      const cw = Math.floor(iw / 3);
      const ch = Math.floor(ih / 3);
      const corners = [
        [x0, y0],
        [x1 - cw + 1, y0],
        [x0, y1 - ch + 1],
        [x1 - cw + 1, y1 - ch + 1],
      ];
      const [qx, qy] = rng.pick(corners);
      let ok = true;
      for (let y = qy - 1; y <= qy + ch && ok; y++) for (let x = qx - 1; x <= qx + cw && ok; x++) if (lane[y * W + x] || nearOpening(x, y)) ok = false;
      if (ok) {
        for (let y = qy; y < qy + ch; y++) for (let x = qx; x < qx + cw; x++) edits.set(y * W + x, { ...EMPTY_CELL, kind: 'wall', wall: look.wall });
        shapes++;
      }
    }
    // A balcony along a wall with no opening, reached by stairs at one end (tall rooms only).
    if (
      (likes('balcony') || a.role === 'boss') &&
      (balconies.size < cx.balconies || a.role === 'boss') &&
      cx.balconies > 0 &&
      look.ceilingHeight >= 16 &&
      iw >= 6 &&
      ih >= 6
    ) {
      const sides = (['n', 's', 'w', 'e'] as const).filter((s) => {
        const cells2 =
          s === 'n' || s === 's'
            ? Array.from({ length: iw }, (_, k) => ({ x: x0 + k, y: s === 'n' ? y0 : y1 }))
            : Array.from({ length: ih }, (_, k) => ({ x: s === 'w' ? x0 : x1, y: y0 + k }));
        return cells2.every((p) => !lane[p.y * W + p.x] && !nearOpening(p.x, p.y) && !edits.has(p.y * W + p.x));
      });
      if (sides.length) {
        const s = rng.pick(sides);
        const horiz = s === 'n' || s === 's';
        const len = horiz ? iw : ih;
        const strip: CellPos[] = [];
        for (let k = 0; k < len; k++)
          for (let dpt = 0; dpt < 2; dpt++) {
            const p = horiz ? { x: x0 + k, y: s === 'n' ? y0 + dpt : y1 - dpt } : { x: s === 'w' ? x0 + dpt : x1 - dpt, y: y0 + k };
            strip.push(p);
          }
        const top = a.floorHeight + 8;
        const out: CellPos[] = [];
        for (const p of strip) {
          const k = horiz ? p.x - x0 : p.y - y0;
          const c = cellOf(f, p.x, p.y);
          if (!c || c.kind !== 'floor' || lane[p.y * W + p.x]) continue;
          // Stairs up at the start of the strip (4 steps of 2), then the balcony.
          const h = k < 4 ? a.floorHeight + 2 * (k + 1) : top;
          edits.set(p.y * W + p.x, { ...c, floorHeight: h, wall: z.kit.step, floor: k < 4 ? c.floor : z.alt, ...(k < 4 ? { stairs: 9000 + a.id } : {}) });
          if (k >= 4) out.push(p);
        }
        // VQA-5: the cell beside the lowest step, the only way onto these stairs, is kept clear like a lane (populate puts
        // nothing solid in or reaching into it, as at the foot of any other stairs).
        const foot = horiz ? { x: x0, y: s === 'n' ? y0 + 2 : y1 - 2 } : { x: s === 'w' ? x0 + 2 : x1 - 2, y: y0 };
        const low = horiz ? { x: x0, y: s === 'n' ? y0 + 1 : y1 - 1 } : { x: s === 'w' ? x0 + 1 : x1 - 1, y: y0 };
        if (edits.get(low.y * W + low.x)?.stairs !== undefined && !edits.has(foot.y * W + foot.x) && cellOf(f, foot.x, foot.y)?.kind === 'floor')
          lane[foot.y * W + foot.x] = 1;
        balconies.set(a.id, out);
        shapes++;
      }
    }
    f = writeCellsAt(f, edits);
  }

  // 4a. Outlines (campaign and co-op places): few rooms stay plain rectangles. Halls and big rooms get chamfered
  // corners (an approximation of angled walls on the grid), others an L, a T or stepped corners; never over a way
  // through, a doorway, a balcony or a corner already cut.
  if (i.outline) {
    const orng = rng.fork('outline');
    for (const a of plan.areas) {
      if (a.kind !== 'room' || balconies.has(a.id)) continue;
      const r = a.rect;
      const x0 = r.x + 1;
      const y0 = r.y + 1;
      const x1 = r.x + r.w - 2;
      const y1 = r.y + r.h - 2;
      const iw = x1 - x0 + 1;
      const ih = y1 - y0 + 1;
      if (iw < 6 || ih < 6) continue;
      const arch = a.archetype ? ROOM_ARCHETYPES[a.archetype] : undefined;
      const grand = a.big || a.role === 'hub' || a.role === 'boss' || arch?.height === 'tall';
      const kind = grand
        ? orng.weighted(['chamfer', 'T', 'plain'] as const, [5, 2, 1])
        : orng.weighted(['L', 'T', 'chamfer', 'step', 'plain'] as const, [3, 2, 2, 2, 2]);
      if (kind === 'plain') continue;
      const look = looks[a.id];
      const corner = (cx2: number, cy2: number, sx: number, sy: number): CellPos[] => {
        const out: CellPos[] = [];
        if (kind === 'chamfer') {
          const k = Math.max(2, Math.min(4, Math.floor(Math.min(iw, ih) / 4)));
          for (let dy = 0; dy < k; dy++) for (let dx = 0; dx < k - dy; dx++) out.push({ x: cx2 + dx * sx, y: cy2 + dy * sy });
        } else if (kind === 'step') {
          // A stepped corner: a 2 × 2 notch and a cell either side of it.
          for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) out.push({ x: cx2 + dx * sx, y: cy2 + dy * sy });
          out.push({ x: cx2 + 2 * sx, y: cy2 }, { x: cx2, y: cy2 + 2 * sy });
        } else {
          const cw = Math.max(2, Math.floor(iw / (kind === 'T' ? 4 : 3)));
          const ch = Math.max(2, Math.floor(ih / 3));
          for (let dy = 0; dy < ch; dy++) for (let dx = 0; dx < cw; dx++) out.push({ x: cx2 + dx * sx, y: cy2 + dy * sy });
        }
        return out;
      };
      const corners = [
        [x0, y0, 1, 1],
        [x1, y0, -1, 1],
        [x1, y1, -1, -1],
        [x0, y1, 1, -1],
      ] as const;
      const pickN = kind === 'L' ? 1 : kind === 'T' ? 2 : 4;
      const first = orng.int(0, 3);
      const which = kind === 'T' ? [first, (first + 1) % 4] : kind === 'L' ? [first] : [0, 1, 2, 3];
      const safe = (p: CellPos) => {
        const c = cellOf(f, p.x, p.y);
        if (!c || c.kind !== 'floor' || c.door || c.stairs !== undefined || c.water) return false;
        for (const [dx, dy] of [[0, 0], ...N8]) {
          const q = { x: p.x + dx, y: p.y + dy };
          if (lane[q.y * W + q.x] || openings.some((o) => o.at.x === q.x && o.at.y === q.y)) return false;
          const n = cellOf(f, q.x, q.y);
          if (n && n.kind === 'floor' && n.stairs !== undefined) return false;
        }
        return true;
      };
      const edits = new Map<number, Cell>();
      let done = 0;
      for (const k of which.slice(0, pickN)) {
        const [cx2, cy2, sx, sy] = corners[k];
        const cells = corner(cx2, cy2, sx, sy);
        if (!cells.every(safe)) continue;
        for (const p of cells) edits.set(p.y * W + p.x, { ...EMPTY_CELL, kind: 'wall', wall: look.wall });
        done++;
      }
      if (done) {
        f = writeCellsAt(f, edits);
        shapes++;
      }
    }
  }

  // 4b. Outdoor ground gets cover and shape: low walls, rocks or crates in clusters, and raised mounds, off the crossing
  // ways (each plot's middle bands stay clear), never closer than a cell to each other or to a wall.
  for (const a of plan.areas) {
    if (a.kind !== 'yard') continue;
    for (const pl of a.plots) {
      const bx = plan.ax[pl.c];
      const by = plan.ay[pl.r];
      for (let y = plan.rowY[pl.r]; y < plan.rowY[pl.r] + plan.rowH[pl.r]; y++) for (let x = bx; x < bx + BAND; x++) lane[y * W + x] = 1;
      for (let x = plan.colX[pl.c]; x < plan.colX[pl.c] + plan.colW[pl.c]; x++) for (let y = by; y < by + BAND; y++) lane[y * W + x] = 1;
    }
  }
  {
    const yr = rng.fork('yard');
    const edits = new Map<number, Cell>();
    const clear = (x: number, y: number) => {
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const k = (y + dy) * W + x + dx;
          const c = f.cells[k];
          if (!c || c.kind !== 'floor' || c.door || lane[k] || edits.has(k) || owner[k] !== owner[y * W + x]) return false;
        }
      return !N8.some(([dx, dy]) => openings.some((o) => o.at.x === x + dx * 2 && o.at.y === y + dy * 2));
    };
    for (const a of plan.areas) {
      if (a.kind !== 'yard') continue;
      const z = zoneLooks[lookOf[a.id]];
      const r = a.rect;
      const n = Math.round(a.plots.length * (1 + Math.min(4, i.complexity)) * i.personality.shapes);
      let placed = 0;
      for (let k = 0; k < n * 4 && placed < n; k++) {
        const w = yr.int(1, 3);
        // (Places: bigger raised ground more often, the lie of the land rather than flat yards.)
        const h = w === 1 ? yr.int(2, 3) : yr.int(1, w === 3 ? (i.outline ? 3 : 1) : 2);
        const x0 = yr.int(r.x + 2, r.x + r.w - 3 - w);
        const y0 = yr.int(r.y + 2, r.y + r.h - 3 - h);
        const cells2: [number, number][] = [];
        for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) cells2.push([x, y]);
        if (!cells2.every(([x, y]) => clear(x, y))) continue;
        const mound = (i.complexity >= 2 || i.outline) && yr.chance(i.outline ? 0.6 : 0.35) && w >= 2 && h >= 2;
        for (const [x, y] of cells2) {
          const c = f.cells[y * W + x];
          edits.set(
            y * W + x,
            mound
              ? { ...c, floorHeight: c.floorHeight + 2, ceilingHeight: c.ceilingHeight + 2, floor: z.alt, wall: z.kit.step }
              : { ...EMPTY_CELL, kind: 'wall', wall: yr.chance(0.5) ? z.accent : z.outdoor.wall },
          );
        }
        placed++;
      }
    }
    f = writeCellsAt(f, edits);
  }

  // 5. Furniture, from each area's preset (rooms, outdoor ground, caverns), then anything solid in a lane or a doorway goes.
  for (const a of plan.areas) {
    if (a.role === 'boss') continue;
    f = furnishRoom(f, a.rect, looks[a.id].preset);
  }
  const blocked = (t: Floor['things'][number]) => {
    const r = solidRadius(t);
    if (r <= 0) return false;
    const x = Math.floor(t.x);
    const y = Math.floor(t.y);
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) if (lane[(y + dy) * W + x + dx] || openings.some((o) => o.at.x === x + dx && o.at.y === y + dy)) return true;
    const c = cellOf(f, x, y);
    return !c || c.kind !== 'floor' || c.stairs !== undefined;
  };
  f = { ...f, things: f.things.filter((t) => !blocked(t)) };
  // Keep within the size's budget of props (frame rate): a seeded choice of which to keep, in their own order.
  if (f.things.length > i.propCap) {
    const order = f.things.map((t, k) => ({ k, r: rng.next() + (solidRadius(t) > 0 ? 0 : 0.35) }));
    const keep = new Set(
      order
        .sort((p, q) => p.r - q.r || p.k - q.k)
        .slice(0, i.propCap)
        .map((o) => o.k),
    );
    f = { ...f, things: f.things.filter((_, k) => keep.has(k)) };
  }

  // 6. Doors.
  for (const o of openings) {
    if (o.door === 'none') continue;
    const z = zoneLooks[lookOf[o.area]];
    const tex = o.door === 'key' ? z.kit.doors.key : z.kit.doors.plain;
    const link = plan.links[o.link];
    f = placeDoor(f, o.at, { key: o.door === 'key' ? (link?.key ?? null) : null, texture: tex, remote: o.door === 'remote' });
    const onWay = !i.guide || o.door === 'key' || (!!link && plan.areas[link.a]?.main && plan.areas[link.b]?.main);
    f = updateCells(f, [o.at.y * W + o.at.x], (c) => ({ ...c, wall: z.kit.trim, light: Math.min(100, c.light + (onWay ? RULES.light.pool : 0)) }));
  }

  // 7. Water: shallow pools and a river in outdoor ground, pools in caverns, away from the lanes.
  const wet = rng.fork('water');
  const waterEdits = new Map<number, Cell>();
  for (const a of plan.areas) {
    if (a.kind === 'room' || a.role === 'start' || a.role === 'exit') continue;
    if (!wet.chance(a.kind === 'cave' ? 0.35 : plan.setting === 'wilderness' ? 0.45 : 0.15)) continue;
    const color = wet.pick(zoneLooks[lookOf[a.id]].kit.theme.water.length ? zoneLooks[lookOf[a.id]].kit.theme.water : ['clear' as const]);
    const r = a.rect;
    const ccx = r.x + wet.int(3, Math.max(3, r.w - 4));
    const ccy = r.y + wet.int(3, Math.max(3, r.h - 4));
    const rx = wet.range(1.6, 3.4);
    const ry = wet.range(1.6, 3.4);
    for (let y = Math.floor(ccy - ry); y <= ccy + ry; y++)
      for (let x = Math.floor(ccx - rx); x <= ccx + rx; x++) {
        if (((x - ccx) / rx) ** 2 + ((y - ccy) / ry) ** 2 > 1) continue;
        const i2 = y * W + x;
        const c = cellOf(f, x, y);
        if (!c || c.kind !== 'floor' || c.door || lane[i2] || owner[i2] !== a.id || f.things.some((t) => Math.floor(t.x) === x && Math.floor(t.y) === y))
          continue;
        // Every neighbour must be open ground of the same area (no water against walls or doorways).
        if (N8.some(([dx, dy]) => owner[(y + dy) * W + x + dx] !== a.id || cellOf(f, x + dx, y + dy)?.kind !== 'floor')) continue;
        const depth = 2;
        waterEdits.set(i2, { ...c, floorHeight: c.floorHeight - depth, water: { depth, color }, wall: c.wall });
      }
  }
  f = writeCellsAt(f, waterEdits);

  // 8. Seal: every empty cell beside open ground becomes wall, in the look of the ground beside it.
  const sg = new Cells(f);
  for (let y = 0; y < f.height; y++)
    for (let x = 0; x < W; x++) {
      const c = sg.at(x, y)!;
      if (c.kind !== 'empty') continue;
      let wall: string | null = null;
      for (const [dx, dy] of N8) {
        const n = sg.at(x + dx, y + dy);
        if (n && n.kind === 'floor') {
          const ow = owner[(y + dy) * W + x + dx];
          wall = ow >= 0 && plan.areas[ow].kind === 'yard' ? zoneLooks[lookOf[ow]].outdoor.wall : ow >= 0 ? looks[ow].wall : n.wall;
          break;
        }
      }
      if (wall) sg.set(x, y, { ...EMPTY_CELL, kind: 'wall', wall });
    }
  f = sg.done();

  // 9. "See it before you reach it": a window from an earlier zone into the exit zone (or any later one).
  if (!i.versus && plan.zones > 1) f = cutWindow(f);

  function cutWindow(fl: Floor): Floor {
    for (let y = 1; y < fl.height - 1; y++)
      for (let x = 1; x < W - 1; x++) {
        const c = cellOf(fl, x, y);
        if (!c || c.kind !== 'wall') continue;
        for (const [dx, dy] of [
          [1, 0],
          [0, 1],
        ]) {
          const a1 = owner[(y - dy) * W + x - dx];
          const b1 = owner[(y + dy) * W + x + dx];
          if (a1 < 0 || b1 < 0 || a1 === b1) continue;
          const za = plan.areas[a1].zone;
          const zb = plan.areas[b1].zone;
          if (za === zb || Math.max(za, zb) !== plan.zones - 1) continue;
          const ca = cellOf(fl, x - dx, y - dy);
          const cb = cellOf(fl, x + dx, y + dy);
          if (!ca || !cb || ca.kind !== 'floor' || cb.kind !== 'floor' || ca.door || cb.door) continue;
          const sill = Math.max(ca.floorHeight, cb.floorHeight) + 3;
          const top = Math.min(ca.ceilingHeight, cb.ceilingHeight, sill + 3);
          if (top - sill < 2) continue;
          windows.push({ x, y });
          return updateCells(fl, [y * W + x], (cell) => ({
            ...cell,
            kind: 'floor',
            floor: ca.floor,
            // (Never Sky: an open top is no lintel, and the sill is a jump up, round the locked door between the zones. DQA-25.)
            ceiling: ca.ceiling !== SKY ? ca.ceiling : cb.ceiling !== SKY ? cb.ceiling : cell.wall,
            floorHeight: sill,
            ceilingHeight: top,
            door: null,
            window: true,
          }));
        }
      }
    return fl;
  }

  // 8. Never all on one level: a map whose floor is all at one height gets a dais or a pit in its biggest rooms.
  {
    const half = plan.mirrored ? Math.floor(W / 2) : W;
    const held = () => {
      const bands = new Map<number, number>();
      let open = 0;
      for (let k = 0; k < f.cells.length; k++) {
        const c = f.cells[k];
        if (k % W < half && c.kind === 'floor' && !c.window && c.floor !== 'open') {
          open++;
          const b = Math.round(c.floorHeight / 4) + 0;
          bands.set(b, (bands.get(b) ?? 0) + 1);
        }
      }
      return [...bands.values()].filter((n) => n >= open * 0.04).length;
    };
    if (held() < 2) {
      // Team maps: on the half that is kept (the other is its mirror).
      const kept = (a: Area) => !plan.mirrored || a.rect.x + a.rect.w <= Math.floor(W / 2) - 1;
      const rooms = plan.areas
        .filter((a) => a.kind === 'room' && a.rect.w >= 7 && a.rect.h >= 7 && kept(a) && (a.id !== plan.exit || a.rect.w * a.rect.h >= 120))
        .sort((p, q) => q.rect.w * q.rect.h - p.rect.w * p.rect.h || p.id - q.id);
      for (const a of rooms) {
        if (held() >= 2) break;
        const base = a.floorHeight;
        const d = [2, -2].find((v) => Math.round((base + v) / 4) !== Math.round(base / 4)) ?? 2;
        const z = zoneLooks[lookOf[a.id]];
        const edits = new Map<number, Cell>();
        for (let y = a.rect.y + 2; y <= a.rect.y + a.rect.h - 3; y++)
          for (let x = a.rect.x + 2; x <= a.rect.x + a.rect.w - 3; x++) {
            const c = cellOf(f, x, y);
            if (!c || c.kind !== 'floor' || c.door || c.window || c.water || c.stairs !== undefined || c.floorHeight !== base || owner[y * W + x] !== a.id)
              continue;
            edits.set(y * W + x, { ...c, floor: z.alt, floorHeight: base + d, wall: z.kit.trim, ceilingHeight: c.ceilingHeight + Math.max(0, d) });
          }
        f = writeCellsAt(f, edits);
        shapes++;
      }
      // Outdoor ground: raised terraces (one step up), clear of the crossing ways, on level ground only.
      const yards = plan.areas.filter((a) => a.kind === 'yard' && kept(a)).sort((p, q) => q.rect.w * q.rect.h - p.rect.w * p.rect.h || p.id - q.id);
      const tr = rng.fork('terraces');
      for (let k = 0; k < 150 && yards.length && held() < 2; k++) {
        const a = yards[k % yards.length];
        const base = a.floorHeight;
        const tw = tr.int(3, 8);
        const th = tr.int(3, 8);
        const x0 = tr.int(a.rect.x + 2, Math.max(a.rect.x + 2, a.rect.x + a.rect.w - tw - 3));
        const y0 = tr.int(a.rect.y + 2, Math.max(a.rect.y + 2, a.rect.y + a.rect.h - th - 3));
        let ok = true;
        for (let y = y0 - 1; y <= y0 + th && ok; y++)
          for (let x = x0 - 1; x <= x0 + tw && ok; x++) {
            const c = cellOf(f, x, y);
            // Level yard ground all round, and nothing else beside it (a corridor's end, a doorway): one step up from
            // every side, so the ways across stay walkable.
            if (!c || c.kind !== 'floor' || c.door || c.water || c.stairs !== undefined || c.floorHeight !== base || owner[y * W + x] !== a.id) ok = false;
            else if (N4.some(([dx, dy]) => cellOf(f, x + dx, y + dy)?.kind === 'floor' && owner[(y + dy) * W + x + dx] !== a.id)) ok = false;
          }
        if (!ok) continue;
        const z = zoneLooks[lookOf[a.id]];
        const edits = new Map<number, Cell>();
        for (let y = y0; y < y0 + th; y++)
          for (let x = x0; x < x0 + tw; x++) {
            const c = cellOf(f, x, y)!;
            edits.set(y * W + x, { ...c, floorHeight: base + 2, ceilingHeight: c.ceilingHeight + 2, wall: z.cave.wall });
          }
        f = writeCellsAt(f, edits);
        shapes++;
      }
    }
  }

  // 10. LVL (DQA-25): no ledge a jump climbs but a walk cannot. Rolling outdoor ground and cavern floors could rise 3
  // or 4 steps from one cell to the next: a wall to the walking check, a way round a locked door to a jumping player.
  // Such a cell is brought to within a step-up of its neighbour (stairs, doors, lifts and water stay as they are).
  // (Not in deathmatch and team arenas: they have no locks.)
  if (!i.versus) {
    const cells = f.cells.slice();
    const H = f.height;
    const soft = (k: number) => {
      const a = owner[k];
      const c = cells[k];
      return a >= 0 && (plan.areas[a].kind === 'yard' || plan.areas[a].kind === 'cave') && c.kind === 'floor' && !c.door && !c.window && !c.lift && c.stairs === undefined && !c.water;
    };
    for (let pass = 0, moved = 1; pass < 12 && moved; pass++) {
      moved = 0;
      for (let y = 0; y < H; y++)
        for (let x = 0; x < W; x++) {
          const k = y * W + x;
          if (!soft(k)) continue;
          for (const [dx, dy] of N4) {
            const nx = x + dx;
            const ny = y + dy;
            if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
            const n = cells[ny * W + nx];
            if (n.kind !== 'floor' || n.window) continue;
            const c = cells[k];
            const diff = n.floorHeight - c.floorHeight;
            if (Math.abs(diff) <= MAX_STEP_UP || Math.abs(diff) > MAX_STEP_UP + 2) continue;
            const shift = diff > 0 ? diff - MAX_STEP_UP : diff + MAX_STEP_UP;
            cells[k] = { ...c, floorHeight: c.floorHeight + shift, ceilingHeight: c.ceilingHeight + shift };
            moved++;
          }
        }
    }
    f = { ...f, cells };
  }

  // 9. Walls that show a thing (a chalkboard, shelves, a window, a console): at most two side by side.
  f = capFeatures(f, zoneLooks, rng.fork('features'));

  return { floor: f, looks, zoneLooks, openings, owner, lane, balconies, windows, shapes, lookOf };
}

/** Write cells by index (one copy). */
function writeCellsAt(f: Floor, edits: Map<number, Cell>): Floor {
  if (!edits.size) return f;
  const cells = f.cells.slice();
  for (const [i, c] of edits) cells[i] = c;
  return { ...f, cells };
}

/** Copy the left half of a floor onto the right half, mirrored (team maps). Things on the right are dropped; the caller mirrors its own. */
export function mirrorFloor(f: Floor): Floor {
  const W = f.width;
  const cells = f.cells.slice();
  for (let y = 0; y < f.height; y++) for (let x = Math.ceil(W / 2); x < W; x++) cells[y * W + x] = f.cells[y * W + (W - 1 - x)];
  const things = f.things.filter((t) => t.x < W / 2);
  return { ...f, cells, things };
}
