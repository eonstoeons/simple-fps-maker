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
import { bodyReaches, solidRadius } from '../presets';
import { buildSpace, canStepSpans, cellSpan, columnIndex, reachableSpans, spanAt, SPAN_PIT, SPAN_ROOF, type Space } from '../space';
import { buildStairs, deadEndStairs } from '../stairs';
import { FLOOR_SPACING, HEIGHT_STEPS_PER_WALL, OPEN, PLAYER_HEIGHT, SKY, type Cell, type CellPos, type Floor, type Level, type Thing } from '../types';
import { decorationSize } from '../../assets/builtin';
import { getProp } from '../../assets/library';
import type { AreaLook, Built } from './geometry';
import type { Area, Plan } from './plan';
import type { GenMode, SizeId } from './rules';
import type { SettingId } from './themes';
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
  /**
   * The flight of stairs that reaches it (none for a floor reached by a bridge): cells (y * width + x) on the floor
   * below it, along the flight's wall side, from the cell at its foot over its five steps to the landing on this part.
   */
  flight?: number[];
}

export interface StoreyInput {
  /** The map so far: width, height and its ground floor (other fields are not read). */
  level: Level;
  built: Built;
  plan: Plan;
  mode: GenMode;
  size: SizeId;
  complexity: number;
  /** V5: the map's setting (buildings get floors above more often than caves or the wilds). Absent: as indoors. */
  setting?: SettingId;
  rng: Rng;
  /** Tests only: why storeys were or were not built, line by line (never read by the build; draws nothing from rng). */
  trace?: string[];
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
 * VERT: storeys are built (V2: on since its checks passed; a test may turn it off for itself, or a test run with
 * SFM_STOREYS=0 for the whole run; never set in the app or an export). The parts below are still off until theirs pass.
 */
export const STOREY_SWITCH = {
  on: !(typeof process !== 'undefined' && process.env?.SFM_STOREYS === '0'),
  /** V4's roofs (off until their stage's checks pass; SFM_ROOFS=1 for a test run). */
  roofs: typeof process !== 'undefined' && process.env?.SFM_ROOFS === '1',
  /** V4's bridges (as roofs; SFM_BRIDGES=1). */
  bridges: typeof process !== 'undefined' && process.env?.SFM_BRIDGES === '1',
  /** S1: buildings of 3 floors and more (on: coordinator 2026-12-08 after VQA's 200-map run; SFM_STACK=0 turns it off). */
  stack: !(typeof process !== 'undefined' && process.env?.SFM_STACK === '0'),
};

/** The chance that a map gets any storey, by size (complexity 3; each step of complexity adds 0.1). */
const CHANCE: Record<SizeId, number> = { small: 0.3, medium: 0.55, large: 0.8, huge: 0.9 };
/**
 * S2 (with stacking: the owner's priority, most medium and large maps of buildings with a building of two floors or
 * more): likelier, and the stairs may cross the rooms' walking lanes away from their doorways (the checks keep every
 * place reachable as before).
 */
const CHANCE_S2: Record<SizeId, number> = { small: 0.3, medium: 0.85, large: 0.92, huge: 0.95 };
/**
 * V5 (owner spec 4: a mix of single-floor, multi-floor, underground and indoor/outdoor missions): how often a setting
 * gets floors above, against buildings. Caves and the wilds mostly stay on one floor (their height is the sunken and
 * raised ground they already have).
 */
const SETTING_SHARE: Record<SettingId, number> = { indoor: 1, fortress: 1, town: 0.9, mixed: 0.9, ruins: 0.6, wilderness: 0.35, caves: 0.3, arena: 0 };
/** The most rooms with a storey, by size. */
const MOST: Record<SizeId, number> = { small: 1, medium: 2, large: 3, huge: 4 };
/** Rooms more likely to get a storey first (a key room's key can go upstairs; the start room last). */
const ROLE_ORDER: Record<string, number> = { key: 0, hub: 1, exit: 1, side: 2, path: 2, mid: 2, base: 3, boss: 3, start: 4 };
/**
 * S1: the floor-count mix for a building with a whole floor above: [floors, share]. The owner's mix for buildings with
 * floors above is 35 / 30 / 15 / 5 (two, three, four, more); galleries are always two, and a floor that does not fit is
 * left out, so these lean taller to come out near it over a map's buildings (measured over 100 campaign maps).
 */
const HEIGHT_MIX: readonly [number, number][] = [
  [2, 25],
  [3, 35],
  [4, 20],
  [5, 8],
];
/**
 * LVX (owner's floors brief: the complexity sets how tall the buildings are; targets, not rules: Normal two or three
 * floors, Complex three or four, Very Complex four or five, Simple at most two): the mix by complexity. The size and
 * setting caps below still hold (a small map, the caves, the wilds stay low), and a floor that does not fit is left out.
 */
const HEIGHT_BY_COMPLEXITY: Record<number, readonly [number, number][]> = {
  2: [[2, 1]],
  3: [
    [2, 50],
    [3, 40],
    [4, 10],
  ],
  4: [
    [2, 10],
    [3, 45],
    [4, 35],
    [5, 10],
  ],
  5: [
    [3, 20],
    [4, 45],
    [5, 35],
  ],
};
/** LVX: Standard (complexity 2): now and then one room with a floor above on a medium map or bigger, never on a small one. */
const CHANCE_SIMPLE: Record<SizeId, number> = { small: 0, medium: 0.35, large: 0.5, huge: 0.6 };
/** S1: the most floors a building gets, by map size and by setting (caves and the wilds stay low). */
const MOST_FLOORS: Record<SizeId, number> = { small: 3, medium: 4, large: 5, huge: 5 };
const SETTING_FLOORS: Record<SettingId, number> = { indoor: 5, fortress: 5, town: 4, mixed: 4, ruins: 3, wilderness: 2, caves: 2, arena: 1 };
/** The chance that a floor above gets a roof on top (maps with outdoor parts only), by size. */
const ROOF_CHANCE: Record<SizeId, number> = { small: 0, medium: 0.25, large: 0.4, huge: 0.5 };
/** The chance that a map with a floor above gets a bridge from it to a new floor above another room, by size. */
const BRIDGE_CHANCE: Record<SizeId, number> = { small: 0, medium: 0.3, large: 0.5, huge: 0.6 };
/** The longest bridge (cells between the two rooms' walls). */
const MAX_BRIDGE = 10;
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
 * Storeys for a generated map (campaign and co-op; complexity 3 and up, and now and then one on complexity 2: LVX; more
 * and likelier on bigger maps, taller with the complexity). Returns the
 * ground unchanged and no floors above when the map gets none.
 */
export function buildStoreys(i: StoreyInput): StoreyResult {
  const { plan, built, rng } = i;
  const none: StoreyResult = { ground: built.floor, upper: [], parts: [], space: null, notes: [], lane: built.lane };
  const tr = i.trace;
  if (!STOREY_SWITCH.on || (i.mode !== 'campaign' && i.mode !== 'coop') || plan.mirrored || i.complexity < 2) {
    tr?.push('not this map (switch, mode, mirrored or complexity)');
    return none;
  }
  const simple = i.complexity < 3;
  const chance = simple ? CHANCE_SIMPLE[i.size] : Math.min(0.97, (STOREY_SWITCH.stack ? CHANCE_S2 : CHANCE)[i.size] + 0.1 * (i.complexity - 3));
  if (!rng.chance(chance * SETTING_SHARE[i.setting ?? 'indoor'])) {
    tr?.push('chance said no');
    return none;
  }
  const want = simple ? 1 : rng.int(1, Math.max(1, MOST[i.size] - (i.complexity < 4 ? 1 : 0)));
  const W = built.floor.width;
  const H = built.floor.height;
  const startCell = cellOfArea(built, plan.start, built.floor);
  if (startCell < 0) return none;
  const shell = { ...i.level, width: W, height: H };
  // S2: the cells round every doorway (the stairs keep off them; with stacking off, off every walking lane instead).
  let doors: Set<number> | null = null;
  if (STOREY_SWITCH.stack) {
    doors = new Set<number>();
    for (const o of built.openings) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) doors.add((o.at.y + dy) * W + o.at.x + dx);
  }

  // Rooms that can take one, likeliest first (ties broken by the seed).
  const rooms = plan.areas
    .filter((a) => a.kind === 'room' && a.floorHeight === 0 && !built.balconies.has(a.id) && built.looks[a.id]?.ceiling !== SKY)
    .map((a) => ({ a, r: rng.next() }))
    .sort((p, q) => (ROLE_ORDER[p.a.role] ?? 2) - (ROLE_ORDER[q.a.role] ?? 2) || p.r - q.r)
    .map((p) => p.a);
  if (tr) {
    const kinds = new Map<string, number>();
    for (const a of plan.areas) {
      const why =
        a.kind !== 'room'
          ? a.kind
          : a.floorHeight !== 0
            ? 'raised'
            : built.balconies.has(a.id)
              ? 'balcony'
              : built.looks[a.id]?.ceiling === SKY
                ? 'sky'
                : 'room';
      kinds.set(why, (kinds.get(why) ?? 0) + 1);
    }
    tr.push(`want ${want}; areas ${[...kinds].map(([k, n]) => `${k} ${n}`).join(', ')}`);
  }

  // The stack: the ground, then one floor per storey level, each made when a building first reaches it (so no floor
  // is ever empty), at FLOOR_SPACING steps.
  const stack: Floor[] = [built.floor];
  const parts: StoreyPart[] = [];
  const notes: string[] = [];
  const lane = built.lane.slice();
  // (The stack as it stands, built once for every storey tried on it.)
  let base: Base | null = null;
  // Roofs (V4): only on maps with outdoor parts (a roof looks like the outdoors there), more on bigger maps.
  const yard = STOREY_SWITCH.roofs ? plan.areas.find((x) => built.looks[x.id]?.ceiling === SKY) : undefined;
  const outdoor = yard ? { floor: built.looks[yard.id].floor, light: built.looks[yard.id].light } : null;
  const roofChance = Math.min(0.8, ROOF_CHANCE[i.size] + (i.complexity >= 5 ? 0.1 : 0));
  for (const a of rooms) {
    if (parts.filter((p) => p.floor === 1).length >= want) break;
    const designs = designsFor(a, stack[0], built, rng, doors).slice(0, 2);
    if (tr) {
      const r = insideOf(a);
      tr.push(
        `room ${a.id} (${a.role}) inside ${r.x1 - r.x0 + 1}x${r.y1 - r.y0 + 1}: ${designs.map((d) => d.kind).join(', ') || `no design (${whyNoDesign(a, stack[0], built)})`}`,
      );
    }
    if (!designs.length) continue;
    for (const d of designs) {
      const made = makeStorey(shell, stack[0], stack[1] ?? createFloor(W, H, FLOOR_SPACING, floorName(1)), a, d, built, rng);
      if (!made) continue;
      base ??= baseOf(shell, [stack[0]], startCell);
      const after = [made.ground, made.upper, ...stack.slice(2)];
      const v = verify(shell, base, after, 1, ownOf([a], W), made.stairs, 0, built, startCell);
      if (typeof v === 'string') {
        notes.push(`A ${d.kind === 'gallery' ? 'gallery' : 'floor above'} over room ${a.id} was left out: ${v}.`);
        continue;
      }
      stack.splice(0, stack.length, ...after);
      base = v;
      parts.push(made.part);
      for (const k of made.foot) lane[k] = 1;
      // More storeys on top, one flight each (S1: the building's height, drawn per building), the top one open to the
      // sky now and then (V4: maps with outdoor parts). The first that fails ends the building, with a note.
      if (d.kind === 'upper') {
        let under: Base = v;
        const sky = outdoor && rng.chance(roofChance) ? outdoor : null;
        const height = Math.max(STOREY_SWITCH.stack ? buildingHeight(i, rng) : 2, sky ? 3 : 2);
        let prev = d;
        let pi = parts.length - 1;
        for (let k = 2; k < height; k++) {
          const floors = stack.length > k ? stack : [...stack, createFloor(W, H, k * FLOOR_SPACING, floorName(k))];
          const lm = makeLevel(shell, floors, k, a, prev, parts[pi], built, rng, k === height - 1 ? sky : null);
          const vl: Base | string = lm ? verify(shell, under, lm.floors, k, ownOf([a], W), lm.stairs, k - 1, built, startCell) : 'no room for its stairs';
          if (typeof vl === 'string' || !lm) {
            notes.push(`Storey ${k + 1} over room ${a.id} was left out: ${typeof vl === 'string' ? vl : 'no room'}.`);
            break;
          }
          stack.splice(0, stack.length, ...lm.floors);
          base = under = vl;
          parts[pi] = lm.below;
          parts.push(lm.part);
          pi = parts.length - 1;
          prev = lm.design;
        }
      }
      break;
    }
  }
  // Bridges (V4): from a floor above to a new floor above a room of the same zone (no lock is ever skipped), which the
  // bridge is the only way into.
  if (STOREY_SWITCH.bridges && base && rng.chance(Math.min(0.8, BRIDGE_CHANCE[i.size] + (i.complexity >= 5 ? 0.1 : 0)))) {
    const has = new Set(parts.map((p) => p.area));
    const pairs: [number, Area][] = [];
    parts.forEach((p, n) => {
      if (p.floor !== 1 || p.kind !== 'upper') return;
      const a = plan.areas[p.area];
      for (const b of rooms) if (b.id !== a.id && !has.has(b.id) && b.zone === a.zone && b.role !== 'boss') pairs.push([n, b]);
    });
    for (let k = pairs.length - 1; k > 0; k--) {
      const j = rng.int(0, k);
      [pairs[k], pairs[j]] = [pairs[j], pairs[k]];
    }
    for (const [n, b] of pairs.slice(0, 4)) {
      const a = plan.areas[parts[n].area];
      const bm = makeBridge(stack[0], stack[1], stack.slice(2), a, parts[n], b, built, rng);
      if (!bm) continue;
      const vb = verify(shell, base, [bm.ground, bm.upper, ...stack.slice(2)], 1, bm.own, new Set(), 0, built, startCell);
      if (typeof vb === 'string') {
        notes.push(`A bridge from room ${a.id} to room ${b.id} was left out: ${vb}.`);
        continue;
      }
      stack.splice(0, 2, bm.ground, bm.upper);
      base = vb;
      parts[n] = bm.partA;
      parts.push(bm.partB, bm.walk);
      break;
    }
  }
  if (!parts.length || !base) return { ...none, notes };
  // A floor that holds only open-air roofs is "Roof" (the first such; the editor's own names otherwise).
  let roofNamed = false;
  const upper = stack.slice(1).map((f, n) => {
    const on = parts.filter((p) => p.floor === n + 1);
    if (roofNamed || !on.length || on.some((p) => p.kind !== 'roof')) return f;
    roofNamed = true;
    return { ...f, name: 'Roof' };
  });
  return { ground: stack[0], upper, parts, space: base.space, notes, lane };
}

/** A floor level's name: the editor's own (floors[1] is "Floor 2"). */
const floorName = (k: number) => `Floor ${k + 1}`;

/**
 * S1: how many floors a building gets, the ground counted (2 at least: it already has one above). The owner's mix for
 * buildings that can hold it (15% one floor, 35% two, 30% three, 15% four, 5% more), given that it has two, capped by
 * the map's size and setting. A floor that does not fit is left out when it is built.
 */
function buildingHeight(i: StoreyInput, rng: Rng): number {
  const cap = Math.min(MOST_FLOORS[i.size], SETTING_FLOORS[i.setting ?? 'indoor']);
  const own = HEIGHT_BY_COMPLEXITY[Math.max(2, Math.min(5, Math.round(i.complexity)))] ?? HEIGHT_MIX;
  // (A cap below the complexity's whole mix: its lowest height that fits, else the cap itself.)
  const fits = own.filter(([h]) => h <= cap);
  const mix = fits.length ? fits : ([[Math.max(2, cap), 1]] as [number, number][]);
  let t = rng.next() * mix.reduce((s, [, w]) => s + w, 0);
  for (const [h, w] of mix) if ((t -= w) < 0) return h;
  return 2;
}

/** A floor cell of area `id` on the ground (its first one), or -1. */
function cellOfArea(built: Built, id: number, f: Floor): number {
  for (let k = 0; k < built.owner.length; k++) if (built.owner[k] === id && f.cells[k]?.kind === 'floor' && !f.cells[k].door) return k;
  return -1;
}

/** Where in room `a` a storey can go: up to four designs that fit, in the seed's order. */
function designsFor(a: Area, ground: Floor, built: Built, rng: Rng, doors: Set<number> | null): Design[] {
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
      (doors ? !doors.has(k) : !built.lane[k])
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

/** Tests only (the trace): why a room got no design. Draws nothing from the seed. */
function whyNoDesign(a: Area, ground: Floor, built: Built): string {
  const r = insideOf(a);
  const iw = r.x1 - r.x0 + 1;
  const ih = r.y1 - r.y0 + 1;
  if (Math.min(iw, ih) < 5 || Math.max(iw, ih) < 7) return 'too small';
  const W = ground.width;
  const count = (lanes: boolean, walls: boolean) => {
    let n = 0;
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
        (lanes || !built.lane[k])
      );
    };
    for (let side = 0; side < 4; side++) {
      const [lo, hi] = alongRange(r, side);
      for (const dir of [1, -1] as const)
        for (let u = lo; u <= hi; u++) {
          if (u + dir * 6 < lo || u + dir * 6 > hi) continue;
          let ok = true;
          for (let k = 0; k < 7 && ok; k++) {
            for (let q = 0; q < 2; q++) if (!plain(runCell(r, side, u + dir * k, q))) ok = false;
            const w = wallBeside(r, side, u + dir * k);
            if (!walls && ground.cells[w.y * W + w.x]?.kind !== 'wall') ok = false;
          }
          if (ok) n++;
        }
    }
    return n;
  };
  const tall = a.role === 'boss' ? ' boss' : '';
  return `${tall} runs: as built 0, over lanes ${count(true, false)}, without a plain wall ${count(false, true)}, both ${count(true, true)}`.trim();
}

/** A flight's cells along its wall side: the foot, the five steps and the landing (y * width + x). */
function flightOf(r: Inside, d: Design, W: number): number[] {
  const out: number[] = [];
  for (let k = 0; k <= 6; k++) {
    const p = runCell(r, d.side, d.foot + d.dir * k, 0);
    out.push(p.y * W + p.x);
  }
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
  /** The foot of the stairs (both lanes) and the way to it: nothing solid goes there. */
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
        // gallery's edge looks out over the room, not onto empty space). A pillar or cut corner of the room (a wall
        // below) goes on up instead: an opening over it would have nothing underneath (the map check's open pit).
        const g = gCells[k];
        if (g.kind !== 'floor') {
          uCells[k] = wall;
          continue;
        }
        if (g.ceilingHeight < FLOOR_SPACING + GALLERY_ROOM) gCells[k] = { ...g, ceilingHeight: FLOOR_SPACING + GALLERY_ROOM };
        uCells[k] = hole;
      }
    }
  // 2. Nothing stands on the stairs, at their foot or where they land, and nothing solid reaches into them or the way
  // to their foot (VQA-1: a prop standing on the foot of a flight).
  const run: number[] = [];
  for (let k = 0; k < 7; k++)
    for (let q = 0; q < 2; q++) {
      const p = runCell(r, d.side, d.foot + d.dir * k, q);
      run.push(p.y * W + p.x);
    }
  const runSet = new Set(run);
  const approach = approachOf(r, d, inRoom, W);
  const things = ground0.things.filter((t) => !runSet.has(Math.floor(t.y) * W + Math.floor(t.x)) && !blocks(t, [...run, ...approach], W));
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
    part: {
      floor: 1,
      area: a.id,
      over: d.kind === 'gallery' ? a.id : null,
      kind: d.kind === 'gallery' ? 'gallery' : 'upper',
      cells,
      keep,
      z: FLOOR_SPACING,
      flight: flightOf(r, d, W),
    },
    stairs,
    foot: [...run.slice(0, 2), ...approach],
  };
}

/**
 * The way to a flight's foot: the cells in front of it and the cell beside it and the first stair (those in the room).
 * Kept clear of anything solid, as the foot is, so the flight is never fenced off by a prop.
 */
function approachOf(r: Inside, d: Design, inRoom: (x: number, y: number) => boolean, W: number): number[] {
  const out: number[] = [];
  for (const [k, q] of [
    [-1, 0],
    [-1, 1],
    [0, 2],
    [1, 2],
  ] as const) {
    const p = runCell(r, d.side, d.foot + d.dir * k, q);
    if (inRoom(p.x, p.y)) out.push(p.y * W + p.x);
  }
  return out;
}

/** Does a solid thing (a standing prop or a barrel) reach into any of these cells? */
function blocks(t: { type: string; x: number; y: number; props: Record<string, unknown> }, cells: readonly number[], W: number): boolean {
  const r = t.type === 'barrel' ? 0.22 : solidRadius(t as Parameters<typeof solidRadius>[0]);
  return r > 0 && cells.some((k) => bodyReaches(t.x, t.y, r, { x: k % W, y: Math.floor(k / W) }));
}

interface LevelMade {
  /** The whole stack with the new level: its flight built on the floor below it, the level on its own floor. */
  floors: Floor[];
  /** The new level's walkable part. */
  part: StoreyPart;
  /** The level below's part with the new flight taken out of its cells (their foot kept clear). */
  below: StoreyPart;
  /** The new flight's stair cells (on the floor below the level). */
  stairs: Set<number>;
  /** Where the new flight runs (the next flight up keeps clear of it). */
  design: Design;
}

/**
 * One more storey of a building (S1: 3- and 4-floor buildings; V4: the open-air roof): level `k` over level `k − 1` of
 * room `a`, its walls carried up once more, reached by a flight of stairs on level `k − 1` along a wall, clear of the
 * flight that arrives there (`prev`). Open to the sky when `sky` is given (a roof), else a room like the one below.
 * `floors` must hold floors 0 to k (floor k created empty by the caller when the map has none yet). Null when there
 * is no room for the stairs.
 */
function makeLevel(
  shell: Level,
  floors: Floor[],
  k: number,
  a: Area,
  prev: Design,
  part: StoreyPart,
  built: Built,
  rng: Rng,
  sky: { floor: string; light: number } | null,
): LevelMade | null {
  const r = insideOf(a);
  const W = floors[0].width;
  const below = floors[k - 1];
  const look = built.looks[a.id];
  const zl = built.zoneLooks[built.lookOf[a.id]] ?? built.zoneLooks[0];
  const inRoom = (x: number, y: number) => x >= r.x0 && x <= r.x1 && y >= r.y0 && y <= r.y1 && built.owner[y * W + x] === a.id;
  // The arriving flight's stairwell, its walls and landing (and a cell round them): never part of the new one.
  const near = new Set<number>(part.keep);
  for (let n = -1; n <= 7; n++)
    for (let q = 0; q <= 3; q++) {
      const p = runCell(r, prev.side, prev.foot + prev.dir * n, q);
      near.add(p.y * W + p.x);
    }
  const plain = (p: CellPos) => {
    if (!inRoom(p.x, p.y)) return false;
    const n = p.y * W + p.x;
    const c = below.cells[n];
    return c.kind === 'floor' && c.floor !== OPEN && c.floorHeight === 0 && c.stairs === undefined && !near.has(n);
  };
  const feet: Design[] = [];
  for (let side = 0; side < 4; side++) {
    const [lo, hi] = alongRange(r, side);
    for (const dir of [1, -1] as const)
      for (let u = lo; u <= hi; u++) {
        const end = u + dir * 6;
        if (end < lo || end > hi) continue;
        // (runFits: the wall beside the stairs is the room's wall carried up on the level below.)
        if (runFits(r, side, u, dir, plain, below, 7)) feet.push({ kind: 'upper', side, dir, foot: u, depth: 0, split: -1 });
      }
  }
  if (!feet.length) return null;
  const d = rng.pick(feet);
  // The level: a room like the one below (or open to the sky, walled round a storey high: nobody climbs or jumps over).
  const deck: Cell = sky
    ? {
        ...EMPTY_CELL,
        kind: 'floor',
        wall: look.wall,
        floor: sky.floor,
        ceiling: SKY,
        floorHeight: 0,
        ceilingHeight: FLOOR_SPACING,
        light: sky.light,
        door: null,
      }
    : {
        ...EMPTY_CELL,
        kind: 'floor',
        wall: look.wall,
        floor: look.floor,
        ceiling: look.ceiling,
        floorHeight: 0,
        ceilingHeight: UPPER_ROOM,
        light: look.light,
        door: null,
      };
  const wall: Cell = { ...EMPTY_CELL, kind: 'wall', wall: look.wall };
  const lCells = floors[k].cells.slice();
  for (let y = a.rect.y; y < a.rect.y + a.rect.h; y++) for (let x = a.rect.x; x < a.rect.x + a.rect.w; x++) lCells[y * W + x] = inRoom(x, y) ? deck : wall;
  // The flight: 5 steps of 2 on the level below, up to this one, with the opening cut over them.
  const firstStep = runCell(r, d.side, d.foot + d.dir, 0);
  const second = runCell(r, d.side, d.foot + d.dir, 1);
  const last = runCell(r, d.side, d.foot + d.dir * 5, 0);
  const a0 = d.side < 2 ? (firstStep.y <= second.y ? firstStep : second) : firstStep.x <= second.x ? firstStep : second;
  const b0 = d.side < 2 ? { x: last.x, y: a0.y } : { x: a0.x, y: last.y };
  const level0: Level = { ...shell, floors: floors.map((f, n) => (n === k ? { ...f, cells: lCells } : f)) };
  const made = buildStairs(level0, k - 1, a0, b0, {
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
  const stairs = new Set(made.plan.cells.map((c) => c.y * W + c.x));
  const lf = made.level.floors[k].cells.slice();
  // Walled round on this level but at its top, as the flight below it is.
  for (let n = 0; n <= 4; n++) {
    const p = runCell(r, d.side, d.foot + d.dir * n, 2);
    if (inRoom(p.x, p.y)) lf[p.y * W + p.x] = wall;
  }
  for (let n = 0; n <= 1; n++)
    for (let q = 0; q < 2; q++) {
      const p = runCell(r, d.side, d.foot + d.dir * n, q);
      lf[p.y * W + p.x] = wall;
    }
  const keep: number[] = [];
  for (let n = 5; n <= 6; n++)
    for (let q = 0; q < 2; q++) {
      const p = runCell(r, d.side, d.foot + d.dir * n, q);
      keep.push(p.y * W + p.x);
    }
  const keepSet = new Set(keep);
  const cells: number[] = [];
  for (let y = r.y0; y <= r.y1; y++)
    for (let x = r.x0; x <= r.x1; x++) {
      const n = y * W + x;
      if (lf[n].kind === 'floor' && lf[n].floor !== OPEN && !keepSet.has(n)) cells.push(n);
    }
  // The level below loses the flight's cells (and their foot) as places for things.
  const foot: number[] = [];
  for (let q = 0; q < 2; q++) {
    const p = runCell(r, d.side, d.foot, q);
    foot.push(p.y * W + p.x);
  }
  const taken = new Set([...stairs, ...foot]);
  // (And the way to the foot: kept clear of anything solid there, VQA-1.)
  const lower = made.level.floors[k - 1].cells;
  const way = approachOf(r, d, inRoom, W).filter((n) => lower[n].kind === 'floor' && !taken.has(n));
  return {
    floors: made.level.floors.map((f, n) => (n === k ? { ...f, cells: lf } : f)),
    part: { floor: k, area: a.id, over: null, kind: sky ? 'roof' : 'upper', cells, keep, z: k * FLOOR_SPACING, flight: flightOf(r, d, W) },
    below: { ...part, cells: part.cells.filter((n) => !taken.has(n)), keep: [...part.keep, ...foot, ...way] },
    stairs,
    design: d,
  };
}

/** Where a storey may lead: the cells of its rooms' rects (and a bridge between them), and those rooms. */
interface Own {
  mine: Set<number>;
  areas: Set<number>;
}

function ownOf(areas: Area[], W: number, extra: readonly number[] = []): Own {
  const mine = new Set<number>(extra);
  for (const a of areas) for (let y = a.rect.y; y < a.rect.y + a.rect.h; y++) for (let x = a.rect.x; x < a.rect.x + a.rect.w; x++) mine.add(y * W + x);
  return { mine, areas: new Set(areas.map((a) => a.id)) };
}

interface BridgeMade {
  ground: Floor;
  upper: Floor;
  /** Room a's part, the bridge's ends kept clear. */
  partA: StoreyPart;
  /** The new floor above room b. */
  partB: StoreyPart;
  /** The bridge itself (kept clear: nothing stands on it). */
  walk: StoreyPart;
  own: Own;
}

/**
 * V4: a bridge from room `a`'s floor above to a new floor above room `b`, which has no stairs of its own: the bridge is
 * its only way in, so crossing it is required to get there. Two cells wide, walled both sides, straight across whatever
 * lies between (a corridor, a yard, the rooms' shared wall), at most MAX_BRIDGE cells. Null when no crossing fits.
 */
function makeBridge(ground0: Floor, upper0: Floor, higher: readonly Floor[], a: Area, partA: StoreyPart, b: Area, built: Built, rng: Rng): BridgeMade | null {
  const W = ground0.width;
  const ra = insideOf(a);
  const rb = insideOf(b);
  const deckA = new Set(partA.cells);
  const emptyAbove = (k: number) => upper0.cells[k].kind === 'empty' && higher.every((f) => f.cells[k].kind === 'empty');
  const groundOk = (k: number) => {
    const c = ground0.cells[k];
    return c.kind !== 'floor' || (c.floorHeight === 0 && c.stairs === undefined && !c.lift);
  };
  type Way = { run: number[]; sides: number[]; endA: number[]; endB: number[] };
  const ways: Way[] = [];
  for (const horiz of [true, false]) {
    const aFirst = horiz ? a.rect.x < b.rect.x : a.rect.y < b.rect.y;
    const [p, q] = aFirst ? [a, b] : [b, a];
    const [rp, rq] = aFirst ? [ra, rb] : [rb, ra];
    const pEnd = horiz ? p.rect.x + p.rect.w - 1 : p.rect.y + p.rect.h - 1;
    const qStart = horiz ? q.rect.x : q.rect.y;
    if (qStart < pEnd || qStart - pEnd - 1 > MAX_BRIDGE) continue;
    const lo = Math.max(horiz ? rp.y0 : rp.x0, horiz ? rq.y0 : rq.x0);
    const hi = Math.min(horiz ? rp.y1 : rp.x1, horiz ? rq.y1 : rq.x1);
    const at = (u: number, v: number) => (horiz ? v * W + u : u * W + v);
    for (let c = lo; c + 1 <= hi; c++) {
      const run: number[] = [];
      for (let u = pEnd; u <= qStart; u++) run.push(at(u, c), at(u, c + 1));
      const gap = run.filter((k) => {
        const u = horiz ? k % W : Math.floor(k / W);
        return u > pEnd && u < qStart;
      });
      const sides: number[] = [];
      for (let u = pEnd + 1; u <= qStart - 1; u++) sides.push(at(u, c - 1), at(u, c + 2));
      const endP = [at(pEnd - 1, c), at(pEnd - 1, c + 1)];
      const endQ = [at(qStart + 1, c), at(qStart + 1, c + 1)];
      const [endA, endB] = aFirst ? [endP, endQ] : [endQ, endP];
      // A's end on its own floor above (not its stairwell, walls or landing); the way across clear above and flat below.
      if (!endA.every((k) => deckA.has(k))) continue;
      if (!endB.every((k) => built.owner[k] === b.id && ground0.cells[k].kind === 'floor')) continue;
      if (!gap.every((k) => emptyAbove(k) && groundOk(k))) continue;
      if (!sides.every((k) => (emptyAbove(k) || upper0.cells[k].kind === 'wall') && groundOk(k))) continue;
      ways.push({ run, sides, endA, endB });
    }
  }
  if (!ways.length) return null;
  const w = rng.pick(ways);
  const lookA = built.looks[a.id];
  const lookB = built.looks[b.id];
  const deckOf = (look: AreaLook): Cell => ({
    ...EMPTY_CELL,
    kind: 'floor',
    wall: look.wall,
    floor: look.floor,
    ceiling: look.ceiling,
    floorHeight: 0,
    ceilingHeight: UPPER_ROOM,
    light: look.light,
    door: null,
  });
  const walkDeck = deckOf(lookA);
  const deckB = deckOf(lookB);
  const wallA: Cell = { ...EMPTY_CELL, kind: 'wall', wall: lookA.wall };
  const wallB: Cell = { ...EMPTY_CELL, kind: 'wall', wall: lookB.wall };
  const gCells = ground0.cells.slice();
  const uCells = upper0.cells.slice();
  const low = (k: number) => {
    const g = gCells[k];
    if (g.kind === 'floor' && g.ceiling !== SKY && g.ceilingHeight > FLOOR_SPACING) gCells[k] = { ...g, ceilingHeight: FLOOR_SPACING };
  };
  // Room b's floor above (walled round where nothing stands on the floor above yet), the ground under it a storey high.
  const cellsB: number[] = [];
  const keepB = new Set(w.endB);
  for (let y = b.rect.y; y < b.rect.y + b.rect.h; y++)
    for (let x = b.rect.x; x < b.rect.x + b.rect.w; x++) {
      const k = y * W + x;
      const inside = x >= rb.x0 && x <= rb.x1 && y >= rb.y0 && y <= rb.y1 && built.owner[k] === b.id;
      if (inside) {
        uCells[k] = deckB;
        low(k);
        if (!keepB.has(k)) cellsB.push(k);
      } else if (uCells[k].kind === 'empty') uCells[k] = wallB;
    }
  // The bridge: through both rooms' walls, walled both sides, the ground under it a storey high.
  for (const k of w.run) {
    uCells[k] = walkDeck;
    low(k);
  }
  for (const k of w.sides) uCells[k] = wallA;
  const endA = new Set(w.endA);
  return {
    ground: { ...ground0, cells: gCells },
    upper: { ...upper0, cells: uCells },
    partA: { ...partA, cells: partA.cells.filter((k) => !endA.has(k)), keep: [...partA.keep, ...w.endA] },
    partB: { floor: 1, area: b.id, over: null, kind: 'upper', cells: cellsB, keep: w.endB, z: FLOOR_SPACING },
    walk: { floor: 1, area: a.id, over: null, kind: 'bridge', cells: [], keep: w.run, z: FLOOR_SPACING },
    own: ownOf([a, b], W, [...w.run, ...w.sides]),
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

/** The stack before a storey: its floors, its space and where the player can walk in it. */
interface Base {
  floors: Floor[];
  space: Space;
  reach: Uint8Array;
}

function baseOf(shell: Level, floors: Floor[], startCell: number): Base {
  const space = buildSpace({ ...shell, floors });
  const W = floors[0].width;
  const sx = startCell % W;
  const st = cellSpan(space, 0, sx, (startCell - sx) / W);
  return { floors, space, reach: st < 0 ? new Uint8Array(space.spanCount) : reachableSpans(space, st) };
}

/**
 * Check one storey (or roof) with the game's own space: `after` is the whole stack with it, `top` the floor it is on,
 * `stairs` the stair cells that reach it (on floor `stairFloor`). Returns the stack with it when it passes, else what
 * is wrong in plain words.
 */
function verify(
  shell: Level,
  base: Base,
  after: Floor[],
  top: number,
  own: Own,
  stairs: Set<number>,
  stairFloor: number,
  built: Built,
  startCell: number,
): Base | string {
  const W = after[0].width;
  const H = after[0].height;
  const s0 = base.space;
  const s1 = buildSpace({ ...shell, floors: after });
  const sx = startCell % W;
  const sy = (startCell - sx) / W;
  const st0 = cellSpan(s0, 0, sx, sy);
  const st1 = cellSpan(s1, 0, sx, sy);
  if (st0 < 0 || st1 < 0) return 'the start has no floor';
  // (a) The floors below keep their floors (but where the stairs now are) and good headroom (8: room for tall enemies
  // too), and the player can walk to the same places on them.
  const fwd0 = base.reach;
  const fwd1 = reachableSpans(s1, st1);
  for (let f = 0; f < base.floors.length; f++) {
    const where = f === 0 ? 'the ground' : 'the floor above';
    for (let k = 0; k < W * H; k++) {
      const c = base.floors[f].cells[k];
      // (An opening above the ground is the space below it, checked there.)
      if (c.kind !== 'floor' || (f > 0 && c.floor === OPEN)) continue;
      const x = k % W;
      const y = (k - x) / W;
      const p = cellSpan(s0, f, x, y);
      if (p < 0) continue;
      const q = cellSpan(s1, f, x, y);
      if (q < 0) return `${where} at (${x}, ${y}) lost its floor`;
      if (f === stairFloor && stairs.has(k)) {
        if (!!fwd0[p] !== !!fwd1[q]) return `the stairs at (${x}, ${y}) cannot be reached`;
        continue;
      }
      if (s1.bottom[q] !== s0.bottom[p]) return `${where} at (${x}, ${y}) lost its floor`;
      if (s1.top[q] < Math.min(s0.top[p], s0.bottom[p] + PLAYER_HEIGHT + 2)) return `the ceiling at (${x}, ${y}) came down too low`;
      if (!!fwd0[p] !== !!fwd1[q]) return `it changed where the player can walk on ${where} (at ${x}, ${y})`;
    }
  }
  // (b) Every walkable cell of its floor is reached from the start and leads back to it.
  const back = reachBack(s1, st1);
  const upper = after[top];
  for (let k = 0; k < W * H; k++) {
    const c = upper.cells[k];
    if (c.kind !== 'floor' || c.floor === OPEN) continue;
    const x = k % W;
    const y = (k - x) / W;
    const s = cellSpan(s1, top, x, y);
    if (s < 0 || s1.top[s] - s1.bottom[s] < PLAYER_HEIGHT) return `the floor above at (${x}, ${y}) has no room to stand`;
    if (!fwd1[s]) return `the floor above at (${x}, ${y}) cannot be reached`;
    if (!back[s]) return `there is no way back down from (${x}, ${y})`;
  }
  // (b2) No opening in a floor above has nothing under it (the map check's open pit).
  for (let f = 1; f < after.length; f++) {
    const fl = after[f];
    for (let k = 0; k < W * H; k++) {
      const c = fl.cells[k];
      if (c.kind !== 'floor' || c.floor !== OPEN) continue;
      const x = k % W;
      const y = (k - x) / W;
      const s = spanAt(s1, x, y, fl.elevation + c.floorHeight);
      if (s >= 0 && s1.flags[s] & SPAN_PIT) return `the opening at (${x}, ${y}) has nothing under it`;
    }
  }
  // (c) Its stairs lead somewhere at both ends.
  for (const e of deadEndStairs({ ...shell, floors: after }, s1))
    if (e.floor === stairFloor && stairs.has(e.at.y * W + e.at.x)) return `its stairs lead nowhere at the ${e.end}`;
  // (d) From it, every step or drop goes onto it or into its own room (never another zone).
  const mine = own.mine;
  for (const k of mine) {
    const c = upper.cells[k];
    // (An opening is the room's own space below: only the storey's own floor is checked.)
    if (c.kind !== 'floor' || c.floor === OPEN) continue;
    const x = k % W;
    const y = (k - x) / W;
    const s = cellSpan(s1, top, x, y);
    if (s < 0) continue;
    for (const [dx, dy] of N4) {
      const nc = columnIndex(s1, x + dx, y + dy);
      if (nc < 0) continue;
      for (let t = s1.first[nc]; t < s1.first[nc] + s1.count[nc]; t++) {
        if (!canStepSpans(s1, s, t)) continue;
        if (s1.flags[t] & SPAN_ROOF) return `from (${x}, ${y}) the player can step out onto a roof`;
        if (!mine.has(nc) || (s1.floorOf[t] < top && !own.areas.has(built.owner[nc]) && !stairs.has(nc)))
          return `from (${x}, ${y}) the player can drop out of the room`;
      }
    }
  }
  return { floors: after, space: s1, reach: fwd1 };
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

/**
 * VQA (tall props through a floor above): a standing decoration on the ground under a floor above is no taller than the
 * room under it, so neither its picture nor its body (the game's: as tall as its size, 8 height steps a unit) reaches
 * through that floor, where a player upstairs would meet an unseen blocker. Made smaller where it can be, taken away
 * where it would be tiny. Only cells under a floor above are touched (a map without storeys: the same floor).
 */
export function fitUnderStoreys(ground: Floor, upper: readonly Floor[]): Floor {
  if (!upper.length) return ground;
  const W = ground.width;
  const H = ground.height;
  /** The lowest thing built above a ground cell (a floor or a wall on a floor above), or Infinity. */
  const ceilingAt = (k: number): number => {
    for (const f of upper) {
      const c = f.cells[k];
      if (!c || c.kind === 'empty') continue;
      if (c.kind === 'wall') return f.elevation;
      if (c.floor !== OPEN) return f.elevation + c.floorHeight;
    }
    return Infinity;
  };
  let changed = false;
  const things: Thing[] = [];
  for (const t of ground.things) {
    const art = t.type === 'decoration' && typeof t.props.art === 'string' ? t.props.art : '';
    const prop = art ? getProp(art) : undefined;
    if (!art || (prop && prop.mount !== 'stand')) {
      things.push(t);
      continue;
    }
    const tx = Math.floor(t.x);
    const ty = Math.floor(t.y);
    const own = ground.cells[ty * W + tx];
    const z = ground.elevation + (own?.kind === 'floor' ? own.floorHeight : 0);
    const size = typeof t.props.size === 'number' ? Math.max(0.1, Math.min(prop ? 8 : 4, t.props.size)) : decorationSize(art);
    // Its own cell, and every cell its body reaches (a solid one).
    const r = solidRadius(t);
    let room = ceilingAt(ty * W + tx) - z;
    for (let y = ty - 1; y <= ty + 1; y++)
      for (let x = tx - 1; x <= tx + 1; x++)
        if (x >= 0 && y >= 0 && x < W && y < H && (x !== tx || y !== ty) && bodyReaches(t.x, t.y, r, { x, y })) room = Math.min(room, ceilingAt(y * W + x) - z);
    if (size * HEIGHT_STEPS_PER_WALL <= room) {
      things.push(t);
      continue;
    }
    changed = true;
    const fit = Math.floor((room / HEIGHT_STEPS_PER_WALL) * 100) / 100;
    if (fit >= 0.5) things.push({ ...t, props: { ...t.props, size: fit } });
  }
  return changed ? { ...ground, things } : ground;
}

/** The floor levels a map's storeys add, in the summary's 8-step units. */
export function storeyLevels(parts: readonly StoreyPart[]): number[] {
  // (A storey's height is not a whole number of 8-step levels: it counts as a level of its own.)
  return [...new Set(parts.map((p) => p.z / 8))];
}
