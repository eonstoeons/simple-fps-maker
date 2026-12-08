/**
 * VERT (owner spec "multi-level", sections 3, 5 and 6): real storeys over the ground floor's rooms.
 *
 * The ground floor (floors[0]) is built from the plan as always. Some rooms then get a storey on a second floor layer
 * one FLOOR_SPACING up (the "Upper floor"):
 * - upper: the whole room has a floor above it, reached by a real stairwell inside the room (the editor's own
 *   buildStairs, so generated and hand-built stairs follow one rule), walled round on the floor above and open at its
 *   top; a long upper floor may be split into two rooms by a wall with a doorway.
 * - gallery: a tall room gets a mezzanine along one wall, reached by stairs that climb towards it; the rest of the
 *   room stays tall, so the gallery overlooks it.
 * A storey belongs to the room under it (the same zone, reached once the room is), so keys, doors and the plan's way
 * stay as they were.
 *
 * Every storey is checked with the game's own space (space.ts) before it is kept: the ground under and round it keeps
 * its floors and headroom and its reach; every walkable cell of the storey is reached from the start and leads back to
 * it; its stairs lead somewhere; and nothing on it steps or drops anywhere but into its own room. A storey that fails is
 * tried once more elsewhere in the room, then left out, with a plain note. Hand-built maps never come here.
 */
import type { Rng } from '../../music/rng';
import { createFloor, EMPTY_CELL } from '../defaults';
import { buildSpace, canStepSpans, cellSpan, columnIndex, reachableSpans, SPAN_ROOF, type Space } from '../space';
import { buildStairs, deadEndStairs } from '../stairs';
import { FLOOR_SPACING, OPEN, PLAYER_HEIGHT, SKY, type Cell, type CellPos, type Floor, type Level } from '../types';
import type { Built } from './geometry';
import type { Area, Plan } from './plan';
import type { GenMode, SizeId } from './rules';
import type { AreaHint } from '../checkpointgen/analyse';

/** What a storey part is: a whole floor over a room, a mezzanine overlooking one, a roof, a bridge, a tower floor. */
export type StoreyKind = 'upper' | 'gallery' | 'roof' | 'bridge' | 'tower';

/** One walkable part of a floor above the ground, for populate (DENS) and the summary. */
export interface StoreyPart {
  /** Index of its floor in level.floors (the ground is 0). */
  floor: number;
  /** The plan area it belongs to (the room it stands over, reached through it). */
  area: number;
  /** The area it looks down on (galleries), or null. */
  over: number | null;
  kind: StoreyKind;
  /** Walkable cells (y * width + x) on that floor where things may go. */
  cells: number[];
  /** Cells on that floor to keep clear: the landing at the top of the stairs and the cells round the stairwell. */
  keep: number[];
  /** Feet height of its floor above the map's ground level (height steps). */
  z: number;
}

export interface StoreyInput {
  /** The map so far: width, height and its ground floor (other fields are not read). */
  level: Level;
  built: Built;
  plan: Plan;
  mode: GenMode;
  size: SizeId;
  complexity: number;
  rng: Rng;
}

export interface StoreyResult {
  /** The ground floor with the storeys' stairs and lowered ceilings (the same object when nothing was built). */
  ground: Floor;
  /** The floors above the ground, bottom to top (none when nothing was built). */
  upper: Floor[];
  parts: StoreyPart[];
  /** The space of the whole stack as checked (null when nothing was built). */
  space: Space | null;
  /** The walking lanes with the foot of every stairwell added (kept clear of solid decoration, as lanes are). */
  lane: Uint8Array;
  /** Plain notes: storeys that were tried and left out, and why. */
  notes: string[];
}

const N4: readonly [number, number][] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

/**
 * VERT: storeys are built (V2's switch: off until the stage's checks pass, so a push mid-stage changes no map; a test
 * may turn it on for itself).
 */
export const STOREY_SWITCH = { on: false };

/** The chance that a map gets any storey, by size (complexity 3; each step of complexity adds 0.1). */
const CHANCE: Record<SizeId, number> = { small: 0.3, medium: 0.55, large: 0.8, huge: 0.9 };
/** The most rooms with a storey, by size. */
const MOST: Record<SizeId, number> = { small: 1, medium: 2, large: 3, huge: 4 };
/** Rooms more likely to get a storey first (a key room's key can go upstairs; the start room last). */
const ROLE_ORDER: Record<string, number> = { key: 0, hub: 1, exit: 1, side: 2, path: 2, mid: 2, base: 3, boss: 3, start: 4 };
/** Height of an upper floor's room (floor to ceiling, height steps). */
const UPPER_ROOM = 8;
/** A gallery's room is this tall, and the room it overlooks at least this tall. */
const GALLERY_ROOM = 10;

interface Design {
  kind: 'upper' | 'gallery';
  /** The wall the stairs run along: 0 north, 1 south, 2 west, 3 east. */
  side: number;
  /** Which way along that wall they climb (+1 or -1). */
  dir: 1 | -1;
  /** Along-axis position of the foot (the floor cell before the first stair). */
  foot: number;
  /** Gallery: how deep the mezzanine is (cells from its wall). */
  depth: number;
  /** Upper: split the floor above into two rooms (the along-axis or across-axis position of the dividing wall, or -1). */
  split: number;
}

/** A room's inside (without its walls). */
interface Inside {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

const insideOf = (a: Area): Inside => ({ x0: a.rect.x + 1, y0: a.rect.y + 1, x1: a.rect.x + a.rect.w - 2, y1: a.rect.y + a.rect.h - 2 });

/** Cell (x, y) for along-axis position u and lane q (0 next to the wall) of a run along wall `side`. */
function runCell(r: Inside, side: number, u: number, q: number): CellPos {
  if (side === 0) return { x: u, y: r.y0 + q };
  if (side === 1) return { x: u, y: r.y1 - q };
  if (side === 2) return { x: r.x0 + q, y: u };
  return { x: r.x1 - q, y: u };
}

/** The wall cell beside lane 0 at along-axis position u. */
function wallBeside(r: Inside, side: number, u: number): CellPos {
  if (side === 0) return { x: u, y: r.y0 - 1 };
  if (side === 1) return { x: u, y: r.y1 + 1 };
  if (side === 2) return { x: r.x0 - 1, y: u };
  return { x: r.x1 + 1, y: u };
}

/** The along-axis range of a wall's runs. */
const alongRange = (r: Inside, side: number): [number, number] => (side < 2 ? [r.x0, r.x1] : [r.y0, r.y1]);

/**
 * Storeys for a generated map (campaign and co-op; complexity 3 and up; more and likelier on bigger maps). Returns the
 * ground unchanged and no floors above when the map gets none.
 */
export function buildStoreys(i: StoreyInput): StoreyResult {
  const { plan, built, rng } = i;
  const none: StoreyResult = { ground: built.floor, upper: [], parts: [], space: null, notes: [], lane: built.lane };
  if (!STOREY_SWITCH.on || (i.mode !== 'campaign' && i.mode !== 'coop') || plan.mirrored || i.complexity < 3) return none;
  if (!rng.chance(Math.min(0.97, CHANCE[i.size] + 0.1 * (i.complexity - 3)))) return none;
  const want = rng.int(1, Math.max(1, MOST[i.size] - (i.complexity < 4 ? 1 : 0)));
  const W = built.floor.width;
  const H = built.floor.height;
  const startCell = cellOfArea(built, plan.start, built.floor);
  if (startCell < 0) return none;
  const shell = { ...i.level, width: W, height: H };

  // Rooms that can take one, likeliest first (ties broken by the seed).
  const rooms = plan.areas
    .filter((a) => a.kind === 'room' && a.floorHeight === 0 && !built.balconies.has(a.id) && built.looks[a.id]?.ceiling !== SKY)
    .map((a) => ({ a, r: rng.next() }))
    .sort((p, q) => (ROLE_ORDER[p.a.role] ?? 2) - (ROLE_ORDER[q.a.role] ?? 2) || p.r - q.r)
    .map((p) => p.a);

  let ground = built.floor;
  let upper = createFloor(W, H, FLOOR_SPACING, 'Upper floor');
  const parts: StoreyPart[] = [];
  const notes: string[] = [];
  let space: Space | null = null;
  const lane = built.lane.slice();
  // (The ground's own space, built once for every storey tried on it.)
  let base: Base | null = null;
  for (const a of rooms) {
    if (parts.length >= want) break;
    const designs = designsFor(a, ground, built, rng).slice(0, 2);
    if (!designs.length) continue;
    for (const d of designs) {
      const made = makeStorey(shell, ground, upper, a, d, built, rng);
      if (!made) continue;
      if (!base || base.floor !== ground) base = groundOf(shell, ground, startCell);
      const v = verify(shell, base, made.ground, made.upper, a, made.stairs, built, startCell);
      if (typeof v === 'string') {
        notes.push(`A ${d.kind === 'gallery' ? 'gallery' : 'floor above'} over room ${a.id} was left out: ${v}.`);
        continue;
      }
      ground = made.ground;
      upper = made.upper;
      parts.push(made.part);
      for (const k of made.foot) lane[k] = 1;
      space = v;
      break;
    }
  }
  if (!parts.length) return { ...none, notes };
  return { ground, upper: [upper], parts, space, notes, lane };
}

/** A floor cell of area `id` on the ground (its first one), or -1. */
function cellOfArea(built: Built, id: number, f: Floor): number {
  for (let k = 0; k < built.owner.length; k++) if (built.owner[k] === id && f.cells[k]?.kind === 'floor' && !f.cells[k].door) return k;
  return -1;
}

/** Where in room `a` a storey can go: up to four designs that fit, in the seed's order. */
function designsFor(a: Area, ground: Floor, built: Built, rng: Rng): Design[] {
  const r = insideOf(a);
  const iw = r.x1 - r.x0 + 1;
  const ih = r.y1 - r.y0 + 1;
  if (Math.min(iw, ih) < 5 || Math.max(iw, ih) < 7) return [];
  const W = ground.width;
  const at = (p: CellPos) => ground.cells[p.y * W + p.x];
  // How tall the room is (its tallest inside ceiling): tall rooms get a gallery, the rest a floor above.
  let tall = 0;
  for (let y = r.y0; y <= r.y1; y++) for (let x = r.x0; x <= r.x1; x++) if (built.owner[y * W + x] === a.id) tall = Math.max(tall, at({ x, y }).ceilingHeight);
  const gallery = tall >= 16 || (a.role === 'boss' && tall >= 12);
  // A boss arena keeps its height: only a gallery over it.
  if (!gallery && a.role === 'boss') return [];
  const out: Design[] = [];
  // A stair cell, its foot or the cell past its top: plain floor of this room at its height, off the walking lanes.
  const plain = (p: CellPos) => {
    if (p.x < r.x0 || p.x > r.x1 || p.y < r.y0 || p.y > r.y1) return false;
    const k = p.y * W + p.x;
    const c = ground.cells[k];
    return (
      built.owner[k] === a.id &&
      c.kind === 'floor' &&
      c.floorHeight === 0 &&
      !c.door &&
      !c.window &&
      !c.lift &&
      !c.water &&
      c.stairs === undefined &&
      !c.secret &&
      c.floor !== OPEN &&
      !built.lane[k]
    );
  };
  for (let side = 0; side < 4; side++) {
    const [lo, hi] = alongRange(r, side);
    for (const dir of [1, -1] as const) {
      // Gallery: the mezzanine runs along the wall the stairs climb towards; they end at its edge.
      if (gallery) {
        const across = side < 2 ? ih : iw;
        const len = hi - lo + 1;
        for (const depth of [3, 2]) {
          if (len < depth + 6 || across < 4) continue;
          // The top stair is the first cell past the mezzanine; the foot is six cells back.
          const top = dir === 1 ? hi - depth : lo + depth;
          const foot = top - dir * 5;
          if (!runFits(r, side, foot, dir, plain, ground, 6)) continue;
          out.push({ kind: 'gallery', side, dir, foot, depth, split: -1 });
          break;
        }
        continue;
      }
      // A floor above: the stairs anywhere along the wall, with a cell past the top to land on.
      const feet: number[] = [];
      for (let u = lo; u <= hi; u++) {
        const end = u + dir * 6;
        if (end < lo || end > hi) continue;
        if (runFits(r, side, u, dir, plain, ground, 7)) feet.push(u);
      }
      if (feet.length) out.push({ kind: 'upper', side, dir, foot: rng.pick(feet), depth: 0, split: -1 });
    }
  }
  // Shuffle (by the seed), then a long floor above may be split in two.
  for (let k = out.length - 1; k > 0; k--) {
    const j = rng.int(0, k);
    [out[k], out[j]] = [out[j], out[k]];
  }
  for (const d of out) if (d.kind === 'upper' && Math.max(iw, ih) >= 11 && rng.chance(0.6)) d.split = 1;
  return out;
}

/** Do the run's cells (both lanes, `cells` long from the foot) fit, with a plain wall beside them? */
function runFits(r: Inside, side: number, foot: number, dir: 1 | -1, plain: (p: CellPos) => boolean, ground: Floor, cells: number): boolean {
  const W = ground.width;
  for (let k = 0; k < cells; k++) {
    const u = foot + dir * k;
    for (let q = 0; q < 2; q++) if (!plain(runCell(r, side, u, q))) return false;
    const w = wallBeside(r, side, u);
    if (ground.cells[w.y * W + w.x]?.kind !== 'wall') return false;
  }
  return true;
}

interface Made {
  ground: Floor;
  upper: Floor;
  part: StoreyPart;
  /** The stair cells built on the ground (indices). */
  stairs: Set<number>;
  /** The foot of the stairs (both lanes): nothing solid goes there. */
  foot: number[];
}

/** Build one storey over room `a` (on copies of the floors). Null when the stairs could not be built as planned. */
function makeStorey(shell: Level, ground0: Floor, upper0: Floor, a: Area, d: Design, built: Built, rng: Rng): Made | null {
  const r = insideOf(a);
  const W = ground0.width;
  const look = built.looks[a.id];
  const zl = built.zoneLooks[built.lookOf[a.id]] ?? built.zoneLooks[0];
  const gCells = ground0.cells.slice();
  const uCells = upper0.cells.slice();
  const inRoom = (x: number, y: number) => x >= r.x0 && x <= r.x1 && y >= r.y0 && y <= r.y1 && built.owner[y * W + x] === a.id;
  const along = (p: CellPos) => (d.side < 2 ? p.x : p.y);
  // The mezzanine: cells within `depth` of the far wall the stairs climb towards. A floor above: the whole room.
  const onDeck = (x: number, y: number) => {
    if (!inRoom(x, y)) return false;
    if (d.kind === 'upper') return true;
    const u = along({ x, y });
    const [lo, hi] = alongRange(r, d.side);
    return d.dir === 1 ? u > hi - d.depth : u < lo + d.depth;
  };
  const deckTop = d.kind === 'gallery' ? GALLERY_ROOM : UPPER_ROOM;
  const deck: Cell = {
    ...EMPTY_CELL,
    kind: 'floor',
    wall: look.wall,
    floor: look.floor,
    ceiling: look.ceiling,
    floorHeight: 0,
    ceilingHeight: deckTop,
    light: look.light,
    door: null,
  };
  const wall: Cell = { ...EMPTY_CELL, kind: 'wall', wall: look.wall };
  const hole: Cell = { ...deck, floor: OPEN };
  // 1. The room's walls go up a storey; its floor above (or mezzanine); the ground under it a storey high at most.
  for (let y = a.rect.y; y < a.rect.y + a.rect.h; y++)
    for (let x = a.rect.x; x < a.rect.x + a.rect.w; x++) {
      const k = y * W + x;
      if (onDeck(x, y)) {
        uCells[k] = deck;
        const g = gCells[k];
        if (g.kind === 'floor' && g.ceilingHeight > FLOOR_SPACING) gCells[k] = { ...g, ceilingHeight: FLOOR_SPACING };
      } else if (d.kind === 'upper' || !inRoom(x, y)) {
        // (A gallery's room keeps its walls a storey up round its open part too.)
        uCells[k] = wall;
      } else {
        // A gallery's open part: the room as tall as the gallery's top, and an opening in the floor above it (so the
        // gallery's edge looks out over the room, not onto empty space).
        const g = gCells[k];
        if (g.kind === 'floor' && g.ceilingHeight < FLOOR_SPACING + GALLERY_ROOM) gCells[k] = { ...g, ceilingHeight: FLOOR_SPACING + GALLERY_ROOM };
        uCells[k] = hole;
      }
    }
  // 2. Nothing stands on the stairs, at their foot or where they land.
  const run: number[] = [];
  for (let k = 0; k < 7; k++)
    for (let q = 0; q < 2; q++) {
      const p = runCell(r, d.side, d.foot + d.dir * k, q);
      run.push(p.y * W + p.x);
    }
  const runSet = new Set(run);
  const things = ground0.things.filter((t) => !runSet.has(Math.floor(t.y) * W + Math.floor(t.x)));
  // 3. The stairs: 5 steps of 2 from the foot up to the floor above, two cells wide, with the opening cut over them.
  const first = runCell(r, d.side, d.foot + d.dir, 0);
  const second = runCell(r, d.side, d.foot + d.dir, 1);
  const last = runCell(r, d.side, d.foot + d.dir * 5, 0);
  // (buildStairs lays its second lane at +1 across the run: start from the lane with the lower coordinate.)
  const a0 = d.side < 2 ? (first.y <= second.y ? first : second) : first.x <= second.x ? first : second;
  const b0 = d.side < 2 ? { x: last.x, y: a0.y } : { x: a0.x, y: last.y };
  const level0: Level = {
    ...shell,
    floors: [
      { ...ground0, cells: gCells, things },
      { ...upper0, cells: uCells },
    ],
  };
  const made = buildStairs(level0, 0, a0, b0, {
    width: 2,
    stepHeight: 2,
    direction: 'up',
    floor: OPEN,
    ceiling: look.ceiling,
    wall: look.wall,
    step: zl.kit.step,
    targetHeight: FLOOR_SPACING,
  });
  if (made.plan.cells.length !== 10 || made.plan.endHeight !== FLOOR_SPACING) return null;
  const g1 = made.level.floors[0];
  let u1 = made.level.floors[1].cells.slice();
  const stairs = new Set(made.plan.cells.map((c) => c.y * W + c.x));
  // 4. A floor above: the stairwell walled round on it (the wall side, the far side and over the foot and first stair),
  // open only at the top, so nobody walks into the opening by accident.
  const keep: number[] = [];
  if (d.kind === 'upper') {
    for (let k = 0; k <= 4; k++) {
      const p = runCell(r, d.side, d.foot + d.dir * k, 2);
      if (inRoom(p.x, p.y)) u1[p.y * W + p.x] = wall;
    }
    for (let k = 0; k <= 1; k++)
      for (let q = 0; q < 2; q++) {
        const p = runCell(r, d.side, d.foot + d.dir * k, q);
        u1[p.y * W + p.x] = wall;
      }
    // A long floor above: split into two rooms by a wall across the middle with a doorway, away from the stairwell.
    if (d.split > 0) u1 = splitDeck(u1, r, d, wall, inRoom, W, rng) ?? u1;
  }
  // Where the stairs land (and the cell past it): kept clear.
  for (let k = 5; k <= 6; k++)
    for (let q = 0; q < 2; q++) {
      const p = runCell(r, d.side, d.foot + d.dir * k, q);
      keep.push(p.y * W + p.x);
    }
  const cells: number[] = [];
  const keepSet = new Set(keep);
  for (let y = r.y0; y <= r.y1; y++)
    for (let x = r.x0; x <= r.x1; x++) {
      const k = y * W + x;
      const c = u1[k];
      if (c.kind === 'floor' && c.floor !== OPEN && !keepSet.has(k)) cells.push(k);
    }
  return {
    ground: g1,
    upper: { ...upper0, cells: u1 },
    part: { floor: 1, area: a.id, over: d.kind === 'gallery' ? a.id : null, kind: d.kind === 'gallery' ? 'gallery' : 'upper', cells, keep, z: FLOOR_SPACING },
    stairs,
    foot: run.slice(0, 2),
  };
}

/** A wall across a long floor above, with a two-cell doorway, clear of the stairwell; null when there is no room. */
function splitDeck(u: Cell[], r: Inside, d: Design, wall: Cell, inRoom: (x: number, y: number) => boolean, W: number, rng: Rng): Cell[] | null {
  const iw = r.x1 - r.x0 + 1;
  const ih = r.y1 - r.y0 + 1;
  // The wall runs across the room's long way, at its middle (give or take a cell).
  const acrossX = iw >= ih; // a wall at one x, running along y
  const mid = acrossX ? r.x0 + Math.floor(iw / 2) + rng.int(-1, 1) : r.y0 + Math.floor(ih / 2) + rng.int(-1, 1);
  const line: CellPos[] = [];
  if (acrossX) for (let y = r.y0; y <= r.y1; y++) line.push({ x: mid, y });
  else for (let x = r.x0; x <= r.x1; x++) line.push({ x, y: mid });
  // Clear of the stairwell (its cells, its walls and the landing) by a cell.
  const near = new Set<number>();
  for (let k = -1; k <= 7; k++)
    for (let q = 0; q <= 3; q++) {
      const p = runCell(r, d.side, d.foot + d.dir * k, q);
      near.add(p.y * W + p.x);
    }
  if (line.some((p) => near.has(p.y * W + p.x))) return null;
  if (line.length < 6) return null;
  const door = rng.int(1, line.length - 3);
  const out = u.slice();
  line.forEach((p, k) => {
    if (k === door || k === door + 1 || !inRoom(p.x, p.y)) return;
    out[p.y * W + p.x] = wall;
  });
  return out;
}

/**
 * Check one storey with the game's own space. Returns the space of the whole stack when it passes, else what is wrong
 * in plain words.
 */
/** The ground before a storey: its space and where the player can walk on it. */
interface Base {
  floor: Floor;
  space: Space;
  reach: Uint8Array;
}

function groundOf(shell: Level, floor: Floor, startCell: number): Base {
  const space = buildSpace({ ...shell, floors: [floor] });
  const sx = startCell % floor.width;
  const st = cellSpan(space, 0, sx, (startCell - sx) / floor.width);
  return { floor, space, reach: st < 0 ? new Uint8Array(space.spanCount) : reachableSpans(space, st) };
}

function verify(shell: Level, base: Base, ground: Floor, upper: Floor, a: Area, stairs: Set<number>, built: Built, startCell: number): Space | string {
  const W = ground.width;
  const H = ground.height;
  // (The ground as it was before this storey, against the ground and the floor above with it.)
  const before = base.floor;
  const s0 = base.space;
  const s1 = buildSpace({ ...shell, floors: [ground, upper] });
  const sx = startCell % W;
  const sy = (startCell - sx) / W;
  const st0 = cellSpan(s0, 0, sx, sy);
  const st1 = cellSpan(s1, 0, sx, sy);
  if (st0 < 0 || st1 < 0) return 'the start has no floor';
  // (a) The ground keeps its floors (but where the stairs now are) and good headroom (8: room for tall enemies too),
  // and the player can walk to the same places on it.
  const fwd0 = base.reach;
  const fwd1 = reachableSpans(s1, st1);
  for (let k = 0; k < W * H; k++) {
    const c = before.cells[k];
    if (c.kind !== 'floor') continue;
    const x = k % W;
    const y = (k - x) / W;
    const p = cellSpan(s0, 0, x, y);
    if (p < 0) continue;
    const q = cellSpan(s1, 0, x, y);
    if (q < 0) return `the ground at (${x}, ${y}) lost its floor`;
    if (stairs.has(k)) {
      if (!!fwd0[p] !== !!fwd1[q]) return `the stairs at (${x}, ${y}) cannot be reached`;
      continue;
    }
    if (s1.bottom[q] !== s0.bottom[p]) return `the ground at (${x}, ${y}) lost its floor`;
    if (s1.top[q] < Math.min(s0.top[p], s0.bottom[p] + PLAYER_HEIGHT + 2)) return `the ceiling at (${x}, ${y}) came down too low`;
    if (!!fwd0[p] !== !!fwd1[q]) return `it changed where the player can walk on the ground (at ${x}, ${y})`;
  }
  // (b) Every walkable cell of every storey is reached from the start and leads back to it.
  const back = reachBack(s1, st1);
  for (let k = 0; k < W * H; k++) {
    const c = upper.cells[k];
    if (c.kind !== 'floor' || c.floor === OPEN) continue;
    const x = k % W;
    const y = (k - x) / W;
    const s = cellSpan(s1, 1, x, y);
    if (s < 0 || s1.top[s] - s1.bottom[s] < PLAYER_HEIGHT) return `the floor above at (${x}, ${y}) has no room to stand`;
    if (!fwd1[s]) return `the floor above at (${x}, ${y}) cannot be reached`;
    if (!back[s]) return `there is no way back down from (${x}, ${y})`;
  }
  // (c) Its stairs lead somewhere at both ends.
  for (const e of deadEndStairs({ ...shell, floors: [ground, upper] }, s1))
    if (e.floor === 0 && stairs.has(e.at.y * W + e.at.x)) return `its stairs lead nowhere at the ${e.end}`;
  // (d) From this storey, every step or drop goes onto the storey itself or into its own room (never another zone).
  const mine = new Set<number>();
  for (let y = a.rect.y; y < a.rect.y + a.rect.h; y++) for (let x = a.rect.x; x < a.rect.x + a.rect.w; x++) mine.add(y * W + x);
  for (const k of mine) {
    const c = upper.cells[k];
    // (An opening is the room's own space below: only the storey's own floor is checked.)
    if (c.kind !== 'floor' || c.floor === OPEN) continue;
    const x = k % W;
    const y = (k - x) / W;
    const s = cellSpan(s1, 1, x, y);
    if (s < 0) continue;
    for (const [dx, dy] of N4) {
      const nc = columnIndex(s1, x + dx, y + dy);
      if (nc < 0) continue;
      for (let t = s1.first[nc]; t < s1.first[nc] + s1.count[nc]; t++) {
        if (!canStepSpans(s1, s, t)) continue;
        if (s1.flags[t] & SPAN_ROOF) return `from (${x}, ${y}) the player can step out onto a roof`;
        if (!mine.has(nc) || (s1.floorOf[t] === 0 && built.owner[nc] !== a.id && !stairs.has(nc)))
          return `from (${x}, ${y}) the player can drop out of the room`;
      }
    }
  }
  return s1;
}

/** Every span from which the player can walk to span `target` (1 = can). */
function reachBack(space: Space, target: number): Uint8Array {
  const seen = new Uint8Array(space.spanCount);
  if (target < 0) return seen;
  seen[target] = 1;
  const stack = [target];
  while (stack.length) {
    const t = stack.pop()!;
    const c = space.column[t];
    const x = c % space.width;
    const y = (c - x) / space.width;
    for (const [dx, dy] of N4) {
      const nc = columnIndex(space, x + dx, y + dy);
      if (nc < 0) continue;
      for (let s = space.first[nc]; s < space.first[nc] + space.count[nc]; s++) {
        if (seen[s] || !canStepSpans(space, s, t)) continue;
        seen[s] = 1;
        stack.push(s);
      }
    }
  }
  return seen;
}

/**
 * CKGEN's area hint with the storeys added (its upper-floor step reads these): an area map for every floor (each
 * storey part an area of its own, appended like a room, with its room's zone and way; 'key' when a key lies on it),
 * and the cells to keep clear (stair tops and landings). The hint itself when the map has no storeys.
 */
export function storeyHint(hint: AreaHint, level: Level, plan: Plan, parts: readonly StoreyPart[]): AreaHint {
  if (!parts.length) return hint;
  const W = level.width;
  const N = W * level.height;
  const owners = level.floors.map((_, f) => (f === 0 ? hint.owner : new Int16Array(N).fill(-1)));
  const areas = hint.areas.slice();
  const keep: { floor: number; x: number; y: number }[] = [];
  for (const p of parts) {
    const id = areas.length;
    const a = plan.areas[p.area];
    const cells = new Set(p.cells);
    const key = (level.floors[p.floor]?.things ?? []).some((t) => t.type.startsWith('key_') && cells.has(Math.floor(t.y) * W + Math.floor(t.x)));
    areas.push({ role: key ? 'key' : a.role, main: a.main, zone: a.zone });
    const grid = owners[p.floor];
    if (!grid) continue;
    for (const k of p.cells) grid[k] = id;
    for (const k of p.keep) {
      grid[k] = id;
      keep.push({ floor: p.floor, x: k % W, y: Math.floor(k / W) });
    }
  }
  return { ...hint, owners, areas, keep };
}

/** The floor levels a map's storeys add (whole storeys of 8 steps, as the summary counts them). */
export function storeyLevels(parts: readonly StoreyPart[]): number[] {
  return [...new Set(parts.map((p) => Math.round(p.z / 8)))];
}
