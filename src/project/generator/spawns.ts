/**
 * MPH: fair starts on generated deathmatch and team maps. After the things are placed (and team maps mirrored), every
 * start is checked the way a level designer would walk the map:
 *
 *   in sight      a foe's start within SIGHT cells with a clear line, eye to eye: a player could be shot as they come in
 *   dead end      a start in an area with one way out: a player coming in there can be pinned (a spawn trap)
 *   power weapon  a strong weapon (tier 3+) within POWER cells: whoever comes in there gets it free
 *   crowded       another start closer than CLOSE cells
 *
 * A start with any of these is moved to the best open floor nearby that has none (team maps: the red start and its
 * mirrored blue twin move together, so the map stays fair both ways). Deterministic: no random numbers at all.
 */
import { allThemes, themeKit } from './catalog';
import type { Plan } from './plan';
import { floorHazard } from '../powers';
import type { Floor, Level, Thing } from '../types';
import { buildSpace, cellSpan } from '../space';
import { progressReach } from '../validate';
import { OBJECTIVE_PASS, placeObjectives } from './objectiveSpots';

/** A foe's start this close with a clear line sees a player come in. */
export const SIGHT = 20;
/** The sight range on a floor: smaller maps are seen across less far (fog and size), and their starts cannot all be 20 apart. */
export const sightOn = (f: Pick<Floor, 'width' | 'height'>) => Math.min(SIGHT, Math.round(Math.max(f.width, f.height) * 0.36));
/** Tests turn the repair off to measure the starts as placed (before and after). */
export const START_REPAIR = { on: true };
/** Fewest starts kept when an unfair one cannot be moved: deathmatch (all 8 the generator places), and each team. */
const KEEP = { start_dm: 8, start_red: 3, start_blue: 3 } as Record<string, number>;
/** A strong weapon this close to a start is too easy to get. */
export const POWER = 6;
/** Starts closer than this are crowded. */
export const CLOSE = 6;
const EYE = 5;

export interface StartReport {
  id: string;
  type: string;
  x: number;
  y: number;
  /** Foes' starts that can see this one (ids). */
  seenBy: string[];
  /** The area it is in has one way out (or none). */
  deadEnd: boolean;
  /** Cells to the nearest strong weapon (Infinity: none). */
  power: number;
  /** Cells to the nearest other deathmatch start (Infinity for team starts: team mates may come in together). */
  nearest: number;
}

let tiers: Map<string, number> | null = null;
/** A weapon pickup's tier (0 melee … 5), from the theme kits. */
export function weaponTier(type: string): number {
  if (!type.startsWith('weapon_')) return -1;
  if (!tiers) {
    tiers = new Map();
    for (const t of allThemes()) for (const a of themeKit(t).arms) tiers.set(a.id, Math.max(tiers.get(a.id) ?? 0, a.tier));
  }
  return tiers.get(type.slice(7)) ?? 2;
}

const START_TYPES = new Set(['start_dm', 'start_red', 'start_blue']);
/** A strong weapon (tier 3+) or a power-up: never handed to whoever comes in beside it. */
export const isStrong = (t: Pick<Thing, 'type'>) => weaponTier(t.type) >= 3 || t.type.startsWith('power_');

/** Team bases (red and blue) must never see each other, at any range; deathmatch starts within the floor's sight range. */
const reachOf = (a: Pick<Thing, 'type'>, b: Pick<Thing, 'type'>, sight: number) => (a.type === 'start_dm' || b.type === 'start_dm' ? sight : 1e9);
/** Red and blue starts in one area (one shared yard): never. */
function sameArea(plan: Plan | null, a: Pick<Thing, 'type' | 'x' | 'y'>, b: Pick<Thing, 'type' | 'x' | 'y'>): boolean {
  if (a.type === 'start_dm' || b.type === 'start_dm') return false;
  const k = areaAt(plan, Math.floor(a.x), Math.floor(a.y));
  return k >= 0 && k === areaAt(plan, Math.floor(b.x), Math.floor(b.y));
}

/** Are two starts foes? Deathmatch starts: every other one. Team: red and blue. */
function foes(a: Thing, b: Thing): boolean {
  if (a.type === 'start_dm' && b.type === 'start_dm') return true;
  return (a.type === 'start_red' && b.type === 'start_blue') || (a.type === 'start_blue' && b.type === 'start_red');
}

/** A clear line between two eyes over the cells: walls, closed doors, floors higher than the line or ceilings lower block it. */
export function cellSight(f: Floor, ax: number, ay: number, bx: number, by: number): boolean {
  const W = f.width;
  const at = (x: number, y: number) => f.cells[Math.floor(y) * W + Math.floor(x)];
  const a = at(ax, ay);
  const b = at(bx, by);
  if (!a || !b) return false;
  const za = a.floorHeight + EYE;
  const zb = b.floorHeight + EYE;
  const d = Math.hypot(bx - ax, by - ay);
  const n = Math.max(1, Math.ceil(d * 3));
  for (let k = 1; k < n; k++) {
    const t = k / n;
    const c = at(ax + (bx - ax) * t, ay + (by - ay) * t);
    if (!c) return false;
    if (c.window) continue;
    if (c.kind !== 'floor' || c.door) return false;
    const z = za + (zb - za) * t;
    if (c.floorHeight > z - 0.5 || c.ceilingHeight < z) return false;
  }
  return true;
}

/** The plan area a cell is in (rect), or -1. */
export function areaAt(plan: Plan | null, x: number, y: number): number {
  if (!plan) return -1;
  for (const a of plan.areas) if (x >= a.rect.x && y >= a.rect.y && x < a.rect.x + a.rect.w && y < a.rect.y + a.rect.h) return a.id;
  return -1;
}

export function degree(plan: Plan | null, id: number): number {
  if (!plan || id < 0) return 2;
  return plan.links.filter((l) => l.a === id || l.b === id).length;
}

/** Every start's safety on a floor (deathmatch and team starts). */
export function startReport(f: Floor, plan: Plan | null): StartReport[] {
  const starts = f.things.filter((t) => START_TYPES.has(t.type));
  const power = f.things.filter(isStrong);
  const sight = sightOn(f);
  return starts.map((s) => {
    const seenBy = starts
      .filter(
        (o) =>
          o !== s && foes(s, o) && (sameArea(plan, s, o) || (Math.hypot(o.x - s.x, o.y - s.y) <= reachOf(s, o, sight) && cellSight(f, o.x, o.y, s.x, s.y))),
      )
      .map((o) => o.id);
    const same = starts.filter((o) => o !== s && o.type === s.type && s.type === 'start_dm');
    return {
      id: s.id,
      type: s.type,
      x: s.x,
      y: s.y,
      seenBy,
      deadEnd: degree(plan, areaAt(plan, Math.floor(s.x), Math.floor(s.y))) <= 1,
      power: power.reduce((m, w) => Math.min(m, Math.hypot(w.x - s.x, w.y - s.y)), Infinity),
      nearest: same.reduce((m, o) => Math.min(m, Math.hypot(o.x - s.x, o.y - s.y)), Infinity),
    };
  });
}

/** What is wrong with a start, as a number (0: nothing). */
function badness(r: Pick<StartReport, 'seenBy' | 'deadEnd' | 'power' | 'nearest'>): number {
  return r.seenBy.length * 3 + (r.deadEnd ? 2 : 0) + (r.power < POWER ? 1 : 0) + (r.nearest < CLOSE ? 1 : 0);
}

export interface RepairResult {
  floor: Floor;
  /** Starts moved. */
  moved: number;
  /** Starts still with a problem after the repair (ids and why, in plain words). */
  left: string[];
}

/**
 * Move unfair starts to fair open floor. `reach`: is a cell somewhere players can walk to (the generator's own reach
 * test). Team maps (`mirrored`): only red starts and left-half deathmatch starts are moved, each with its mirrored twin.
 */
export function repairStarts(f: Floor, plan: Plan | null, mirrored: boolean, reach: (x: number, y: number) => boolean): RepairResult {
  const W = f.width;
  const H = f.height;
  let things = f.things.map((t) => ({ ...t }));
  const twin = (t: Thing) =>
    mirrored ? things.find((o) => o !== t && Math.abs(o.x - (W - t.x)) < 0.01 && Math.abs(o.y - t.y) < 0.01 && START_TYPES.has(o.type)) : undefined;
  const busy = new Uint8Array(W * H);
  const mark = (x: number, y: number, v: number) => {
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        const cx = Math.floor(x) + dx;
        const cy = Math.floor(y) + dy;
        if (cx >= 0 && cy >= 0 && cx < W && cy < H) busy[cy * W + cx] = Math.max(0, busy[cy * W + cx] + v);
      }
  };
  for (const t of things) mark(t.x, t.y, 1);
  // Open floor a start may go on: plain, walkable, reachable, no thing within a cell, not by a door or the map's edge.
  const open: { x: number; y: number }[] = [];
  for (let y = 1; y < H - 1; y++)
    for (let x = 1; x < W - 1; x++) {
      if (mirrored && x >= Math.floor(W / 2) - 1) continue;
      const c = f.cells[y * W + x];
      if (c.kind !== 'floor' || c.door || c.window || c.lift || c.water || c.stairs || floorHazard(c)) continue;
      let walled = 0;
      for (const [dx, dy] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]) {
        const n = f.cells[(y + dy) * W + x + dx];
        if (n.kind !== 'floor' || n.door || Math.abs(n.floorHeight - c.floorHeight) > 2) walled++;
      }
      if (walled > 1 || !reach(x, y)) continue;
      if (mirrored && !reach(W - 1 - x, y)) continue;
      open.push({ x: x + 0.5, y: y + 0.5 });
    }
  // Strong weapons and power-ups by a start: moved to floor that is fought over, away from every start and from each
  // other, towards the middle (team maps: each with its mirrored twin, so both sides still have the same).
  const startsNow = () => things.filter((o) => START_TYPES.has(o.type));
  const nearStart = (x: number, y: number) => startsNow().reduce((m, s) => Math.min(m, Math.hypot(s.x - x, s.y - y)), Infinity);
  const itemTwin = (t: Thing) =>
    mirrored ? things.find((o) => o !== t && o.type === t.type && Math.abs(o.x - (W - t.x)) < 0.01 && Math.abs(o.y - t.y) < 0.01) : undefined;
  for (const t of things.filter(isStrong)) {
    const pair = itemTwin(t);
    if (mirrored && (!pair || t.x >= W / 2)) continue;
    if (nearStart(t.x, t.y) >= POWER && (!pair || nearStart(pair.x, pair.y) >= POWER)) continue;
    mark(t.x, t.y, -1);
    if (pair) mark(pair.x, pair.y, -1);
    const rest = things.filter((o) => isStrong(o) && o !== t && o !== pair);
    let best: { x: number; y: number; score: number } | null = null;
    // MPH-B: when no floor is far enough from every start (small maps), the furthest there is.
    const now = Math.min(nearStart(t.x, t.y), pair ? nearStart(pair.x, pair.y) : Infinity);
    for (const p of open) {
      if (busy[Math.floor(p.y) * W + Math.floor(p.x)] || (pair && busy[Math.floor(p.y) * W + Math.floor(W - p.x)])) continue;
      const d = Math.min(nearStart(p.x, p.y), pair ? nearStart(W - p.x, p.y) : Infinity);
      if (d <= now) continue;
      const apart = rest.reduce((m, o) => Math.min(m, Math.hypot(o.x - p.x, o.y - p.y)), Infinity);
      const middle = mirrored ? Math.abs(W / 2 - p.x) : Math.hypot(W / 2 - p.x, H / 2 - p.y);
      const score = Math.min(d, 14) + Math.min(apart, 10) * 0.5 - middle * 0.3 - (d < POWER ? 60 + (POWER - d) * 10 : 0);
      if (!best || score > best.score) best = { x: p.x, y: p.y, score };
    }
    const at = best ?? t;
    things = things.map((o) => (o === t ? { ...o, x: at.x, y: at.y } : pair && o === pair ? { ...o, x: W - at.x, y: at.y } : o));
    mark(at.x, at.y, 1);
    if (pair) mark(W - at.x, at.y, 1);
  }
  let moved = 0;
  const sight = sightOn(f);
  const floorNow = () => ({ ...f, things });
  for (let pass = 0; pass < 2; pass++) {
    const report = startReport(floorNow(), plan);
    const worst = report.filter((r) => badness(r) > 0).sort((a, b) => badness(b) - badness(a) || a.id.localeCompare(b.id));
    for (const r of worst) {
      const t = things.find((o) => o.id === r.id)!;
      if (mirrored && (t.type === 'start_blue' || t.x >= W / 2)) continue;
      const pair = twin(t);
      const now = badness(startReport(floorNow(), plan).find((q) => q.id === t.id)!);
      if (now === 0) continue;
      mark(t.x, t.y, -1);
      if (pair) mark(pair.x, pair.y, -1);
      let best: { x: number; y: number; score: number } | null = null;
      // Cheap tests first (crowding, strong weapons, dead ends), the sight lines only for the most promising spots.
      const others = things.filter((o) => START_TYPES.has(o.type) && o !== t && o !== pair);
      const strong = things.filter(isStrong);
      const cheap: { x: number; y: number; nearest: number; power: number; deadEnd: boolean; rank: number }[] = [];
      for (const p of open) {
        if (busy[Math.floor(p.y) * W + Math.floor(p.x)]) continue;
        if (pair && busy[Math.floor(p.y) * W + Math.floor(W - p.x)]) continue;
        let nearest = Infinity;
        for (const o of others) if (o.type === t.type && t.type === 'start_dm') nearest = Math.min(nearest, Math.hypot(o.x - p.x, o.y - p.y));
        if (pair && pair.type === t.type && t.type === 'start_dm') nearest = Math.min(nearest, Math.abs(W - 2 * p.x));
        const power = strong.reduce((m, w) => Math.min(m, Math.hypot(w.x - p.x, w.y - p.y)), Infinity);
        const deadEnd = degree(plan, areaAt(plan, Math.floor(p.x), Math.floor(p.y))) <= 1;
        const rank =
          Math.min(nearest, 18) - (power < POWER ? 50 : 0) - (deadEnd ? 80 : 0) - (nearest < CLOSE ? 40 : 0) - Math.hypot(p.x - t.x, p.y - t.y) * 0.05;
        cheap.push({ ...p, nearest, power, deadEnd, rank });
      }
      cheap.sort((a, b) => b.rank - a.rank || a.y - b.y || a.x - b.x);
      for (const c of cheap.slice(0, 400)) {
        const seen: string[] = [];
        const twinX = W - c.x;
        const here = { type: t.type, x: c.x, y: c.y };
        for (const o of others) {
          if (!foes(t, o)) continue;
          if (sameArea(plan, here, o) || (Math.hypot(o.x - c.x, o.y - c.y) <= reachOf(t, o, sight) && cellSight(f, o.x, o.y, c.x, c.y))) seen.push(o.id);
          // The twin moves too: nothing the twin can see should see it (and the start must not see its own twin).
        }
        if (
          pair &&
          foes(t, pair) &&
          (sameArea(plan, here, { ...pair, x: twinX, y: c.y }) || (Math.abs(twinX - c.x) <= reachOf(t, pair, sight) && cellSight(f, twinX, c.y, c.x, c.y)))
        )
          seen.push(pair.id);
        const trial = { seenBy: seen, nearest: c.nearest, power: c.power, deadEnd: c.deadEnd };
        const bad = badness(trial);
        const score = -bad * 100 + c.rank;
        if (bad < now && (!best || score > best.score)) best = { x: c.x, y: c.y, score };
        if (best && bad === 0) break;
      }
      if (best) {
        const angle = faceMiddle(best.x, best.y, W, H);
        things = things.map((o) =>
          o === t
            ? { ...o, x: best!.x, y: best!.y, angle }
            : pair && o === pair
              ? { ...o, x: W - best!.x, y: best!.y, angle: (((180 - angle) % 360) + 360) % 360 }
              : o,
        );
        moved++;
        mark(best.x, best.y, 1);
        if (pair) mark(W - best.x, best.y, 1);
      } else {
        mark(t.x, t.y, 1);
        if (pair) mark(pair.x, pair.y, 1);
      }
    }
  }
  // Still unfair and more than enough of its kind: taken out (with its twin), the worst first.
  for (const r of startReport(floorNow(), plan)
    .filter((q) => badness(q) > 0)
    .sort((a, b) => badness(b) - badness(a) || a.id.localeCompare(b.id))) {
    const t = things.find((o) => o.id === r.id);
    if (!t || (mirrored && (t.type === 'start_blue' || t.x >= W / 2))) continue;
    // Team maps keep fewer deathmatch starts (6): deathmatch is their second use, and half the map is mirrored.
    const keep = mirrored && t.type === 'start_dm' ? 6 : (KEEP[t.type] ?? 0);
    if (things.filter((o) => o.type === t.type).length - (mirrored ? 2 : 1) < keep) continue;
    const now = startReport(floorNow(), plan).find((q) => q.id === t.id);
    if (!now || badness(now) === 0) continue;
    const pair = twin(t);
    things = things.filter((o) => o !== t && o !== pair);
  }
  const left = startReport(floorNow(), plan)
    .filter((r) => badness(r) > 0)
    .map((r) => `${r.type} at (${Math.floor(r.x)}, ${Math.floor(r.y)}): ${whyText(r)}`);
  return { floor: floorNow(), moved, left };
}

function faceMiddle(x: number, y: number, W: number, H: number): number {
  const a = (Math.atan2(H / 2 - y, W / 2 - x) * 180) / Math.PI;
  return Math.round(((a % 360) + 360) % 360);
}

/** Plain words for what is wrong with a start. */
export function whyText(r: Pick<StartReport, 'seenBy' | 'deadEnd' | 'power' | 'nearest'>): string {
  const out: string[] = [];
  if (r.seenBy.length) out.push(`in sight of ${r.seenBy.length} other start${r.seenBy.length === 1 ? '' : 's'}`);
  if (r.deadEnd) out.push('in a dead end');
  if (r.power < POWER) out.push('right by a strong weapon');
  if (r.nearest < CLOSE) out.push('too close to another start');
  return out.join(', ');
}

/** Repair the starts on a generated floor (the first floor of `level`): reach is worked out from the player start. */
export function fairStartsOn(level: Level, floor: Floor, plan: Plan | null): RepairResult {
  const lv = { ...level, floors: [floor, ...level.floors.slice(1)] };
  const space = buildSpace(lv);
  const start = floor.things.find((t) => t.type === 'player_start');
  let reach: (x: number, y: number) => boolean = () => true;
  if (start) {
    const s = cellSpan(space, 0, Math.floor(start.x), Math.floor(start.y));
    if (s >= 0) {
      const got = progressReach(lv, space, s).reach;
      reach = (x, y) => {
        const sp = cellSpan(space, 0, x, y);
        return sp >= 0 && !!got[sp];
      };
    }
  }
  const r = repairStarts(floor, plan, !!plan?.mirrored, reach);
  // MPH: the hill, control points and flags for team matches, fair from the starts as they now are.
  return OBJECTIVE_PASS.on ? { ...r, floor: placeObjectives(r.floor, !!plan?.mirrored, reach).floor } : r;
}
