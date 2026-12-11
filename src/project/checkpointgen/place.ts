/**
 * CKGEN: placing checkpoints on the main way (owner spec Part 5), the same rules for generated maps and for the
 * editor's "Place checkpoints for me".
 *
 * 1. The main way and its progress points come from analyse.ts (PROG's solver on the final map).
 * 2. A spot is any open cell within two cells of the main way that breaks none of the rules (analyse.ts BAD: no
 *    doorway, hazard, water, lift, secret, teleporter, object, cramped spot, enemy or hidden spawn, ambush area,
 *    boss arena, start or exit), that a player can never stand on and be trapped (in any state; co-op: in any later
 *    state), and that is forward only: wherever a player stands there they always have exactly the progress the main
 *    way has made by then (so it is never reached before a key, door, switch or story step it comes after).
 * 3. How many: Off/Few/Normal/Many by the map's size and expected play time (density.ts), never past the map's thing
 *    budget. Spaced evenly in play time; each pulled towards just after a progress point (a key, a locked door, a
 *    switch, a story step, a drop, a lift, a teleporter, a new floor or zone); at least one before the boss.
 * 4. Never two in the same room or close together. Each faces the way on (towards the main way a few cells ahead),
 *    never a wall. Numbered 1, 2, 3… in the order the main way passes them.
 * Ties are broken by the map's own seed, from its own random stream: checkpoints never move a wall or another object.
 */
import { hashString, Rng } from '../../music/rng';
import { makeId } from '../ids';
import { BRANCH, checkpointOrder, eitherOrderSections } from './order';
import type { SizeId } from '../generator/rules';
import { storedOrder } from '../checkpoints';
import type { Level, Thing } from '../types';
import { analyse, areaGrid, BAD, badWords, foeCrowds, nodeOfSpot, ON_WAY, phaseIndex, type AnalyseOptions, type Analysis, type MilestoneKind } from './analyse';
import { nodeCell } from '../playable/nav';
import { canEnter, stateGraph } from '../playable/solve';
import { isFoe } from '../rules';
import { DEFAULT_DENSITY, sizeOfMap, targetCount, type CheckpointDensity } from './density';

export interface PlaceOptions extends AnalyseOptions {
  density?: CheckpointDensity;
  /** The map's size (generated maps); default: from its floors. */
  size?: SizeId;
  /** Generated maps: stable ids and tie breaks from this (the map code); absent: fresh ids. */
  seed?: string;
  /** The most things the map may hold (the generator's frame-rate budget); absent: no limit. */
  budget?: number;
  /** A worked-out analysis of this same map, to save working it out again. */
  analysis?: Analysis;
  /**
   * Diagnostics only: false places as before the chokepoint ruling (a spot every way crosses was only a small
   * preference), to compare the two on the same maps. Default true: such a spot wins (coordinator, 2026-12-08).
   */
  chokepointsFirst?: boolean;
  /**
   * Generated maps (DQA-30): when fewer are placed than aimed for (or none before the boss), or (QA2-6) a long stretch
   * is left with none that a spot only enemies rule out would clearly shorten, also say where one was wanted and the
   * only thing against the best spot there is enemies standing too near it (PlaceResult.crowded), found by the very
   * windows, spacing and liking the placer uses. Nothing is moved here; default false (no change to any result).
   */
  room?: boolean;
}

/** DQA-30: a spot on the main way where a checkpoint is wanted and that breaks only the enemy rule. */
export interface CrowdedSpot {
  floor: number;
  x: number;
  y: number;
  /** Its place on the main way (route index). */
  routeIndex: number;
  /** The enemies that make it "too close to enemies" (foeCrowds), by thing id and the floor they stand on. */
  foes: { floor: number; id: string }[];
  /** Wanted just before the boss (the spec's "at least one before any boss"). */
  beforeBoss: boolean;
  /** Which checkpoint still wanted it is for (0, 1, …, in the order asked): the spots of one group are choices, best first. */
  group: number;
}

export interface PlacedCheckpoint {
  id: string;
  /** Its number on the map. */
  n: number;
  floor: number;
  x: number;
  y: number;
  /** Facing, degrees (0 east, 90 south). */
  angle: number;
  /** Where it is on the main way (route index). */
  routeIndex: number;
  /** Plain words: why here. */
  reason: string;
}

export interface PlaceResult {
  level: Level;
  /** The checkpoints added. */
  placed: PlacedCheckpoint[];
  /** Places a checkpoint was wanted but none could safely go, and why. */
  skipped: { reason: string; routeIndex?: number }[];
  warnings: string[];
  /** How many were aimed for (existing ones included). */
  target: number;
  /** Existing checkpoints whose numbers changed (renumbered in path order). */
  renumbered: number;
  /** With `room` on: spots only enemies crowd where one is still wanted, best first (see PlaceOptions.room). */
  crowded?: CrowdedSpot[];
}

/** Where a spot is judged from: its cell. */
export interface Spot {
  floor: number;
  x: number;
  y: number;
  node: number;
  angle: number;
  score: number;
}

/**
 * Why a cell is no checkpoint spot (empty: it is a good one), judged for route step i (or its nearest). `ignore`: BAD
 * bits left out of the judgement (DQA-30: BAD.enemy, to find a spot only enemies crowd; default none, the full rules).
 */
export function spotProblems(an: Analysis, floor: number, x: number, y: number, i?: number, ignore = 0): string[] {
  const out: string[] = [];
  const fl = an.level.floors[floor];
  if (!fl || x < 0 || y < 0 || x >= fl.width || y >= fl.height) return ['off the map'];
  const bits = an.bad[floor][y * fl.width + x] & ~ignore;
  if (bits) out.push(...badWords(bits));
  const node = nodeOfSpot(an.nav, floor, x, y);
  if (node < 0) return out.length ? out : ['not on open floor'];
  if (!an.reached[node]) out.push('a place the player can never get to');
  else {
    if (an.unsafe[node]) out.push('a place a player could come back to and then be unable to finish');
    else if (an.mode === 'coop' && an.coopUnsafe[node]) out.push('a place a co-op player could come back to later and be shut in');
  }
  const hint = an.hint;
  const grid = areaGrid(an, floor);
  if (hint && grid) {
    const ar = grid[y * hint.width + x];
    const a = ar >= 0 ? hint.areas[ar] : undefined;
    if (a && !a.main) out.push('in a side room off the main way');
    if (a && (a.role === 'boss' || bossAreas(an).has(ar))) out.push("inside the boss's arena");
    // Never in the start room (the spec: never at the player start; QA2-4).
    if (a && (a.role === 'start' || startAreas(an).has(ar))) out.push('in the start room');
  }
  if (an.ok) {
    const at = i ?? an.nearIdx[node];
    if (an.nearIdx[node] < 0 || an.nearDist[node] > BRANCH) out.push('off the main way (in a side room or dead end)');
    else if (at >= 0 && an.reached[node] && an.need[node] !== (an.route[at].state & an.monoMask))
      out.push('a place a player can reach before the progress it comes after, so they could save there without it');
  }
  return [...new Set(out)];
}

/**
 * A chokepoint (PROG's plain-path count, QA2-5, the coordinator's ruling): with the cells within the game's reach of the
 * spot (1.5 cells) taken away, the way from a little before route step `i` to well after it (in that step's state: doors
 * as they are then) is cut, so every player on the way passes it, whichever way round a room they walk (a doorway's
 * throat, a corridor, a one-wide neck). A bounded search: false when it gives up.
 */
export function crossedByEveryWay(an: Analysis, s: { floor: number; x: number; y: number }, i: number): boolean {
  const route = an.route;
  const L = route.length;
  let got: boolean;
  const c = route[i].state;
  let a = i;
  while (a > 0 && i - a < 15 && route[a - 1].state === c) a--;
  let b = i;
  while (b + 1 < L && b - i < 40 && route[b + 1].state === c) b++;
  got = false;
  if (b - i >= 4 && i - a >= 2) {
    const g = an.solved.graphs.get(c) ?? stateGraph(an.model, c, an.solved.inn);
    const nav = an.nav;
    const near = (n: number) => {
      const w = nodeCell(nav, n);
      return w.floor === s.floor && Math.hypot(w.x - s.x, w.y - s.y) <= 1.5;
    };
    const from = route[a].node;
    const to = route[b].node;
    const seen = new Set<number>([from]);
    const q = [from];
    let reached = false;
    for (let h = 0; h < q.length && !reached && q.length < 8000; h++) {
      const x = q[h];
      for (let e = nav.outStart[x]; e < nav.outStart[x + 1]; e++) {
        const y = nav.outTo[e];
        if (seen.has(y) || !canEnter(g, x, y) || near(y)) continue;
        if (y === to) {
          reached = true;
          break;
        }
        seen.add(y);
        q.push(y);
      }
    }
    // Cut only when the search ended without reaching it (not when it gave up).
    got = !reached && q.length < 8000 && !near(from) && !near(to);
  }
  return got;
}

const areaCache = new WeakMap<Analysis, { boss: Set<number>; start: Set<number> }>();
/** The generator's areas a boss or a player start stands in (floor 0; every floor with upper floors on). */
function areasWith(an: Analysis): { boss: Set<number>; start: Set<number> } {
  let got = areaCache.get(an);
  if (!got) {
    const sets = { boss: new Set<number>(), start: new Set<number>() };
    got = sets;
    const h = an.hint;
    if (h)
      an.level.floors.forEach((fl, f) => {
        const grid = areaGrid(an, f);
        if (grid)
          for (const t of fl.things) {
            const ar = grid[Math.floor(t.y) * h.width + Math.floor(t.x)];
            if (ar < 0) continue;
            if (isFoe(t) && (t.type === 'enemy_boss' || t.props.boss === true)) sets.boss.add(ar);
            if (t.type === 'player_start' || t.type === 'start_coop') sets.start.add(ar);
          }
      });
    areaCache.set(an, got);
  }
  return got;
}
const bossAreas = (an: Analysis) => areasWith(an).boss;
const startAreas = (an: Analysis) => areasWith(an).start;

/** The way on from a spot by route step `i`, as an angle (degrees: 0 east, 90 south): towards the route a few cells on. */
export function wayOnAngle(an: Analysis, floor: number, x: number, y: number, i: number): number | null {
  const r = an.route;
  if (i < 0 || i >= r.length) return null;
  let tx = NaN;
  let ty = NaN;
  for (let j = i + 1; j < r.length && j <= i + 30; j++) {
    if (r[j].floor !== floor) break;
    tx = r[j].x + 0.5;
    ty = r[j].y + 0.5;
    if (Math.hypot(tx - x - 0.5, ty - y - 0.5) >= 4) break;
  }
  if (Number.isNaN(tx)) {
    // The way on leaves this floor at once: face along the last step.
    const p = r[Math.max(0, i - 1)];
    tx = x + 0.5 + (r[i].x - p.x);
    ty = y + 0.5 + (r[i].y - p.y);
  }
  return (Math.atan2(ty - y - 0.5, tx - x - 0.5) * 180) / Math.PI;
}

/** Facing for a checkpoint at (x, y) by route step i: towards the main way a few cells on, never at a wall. */
export function faceForward(an: Analysis, floor: number, x: number, y: number, i: number): number | null {
  const want = wayOnAngle(an, floor, x, y, i);
  if (want === null) return null;
  const angles = [0, 45, 90, 135, 180, 225, 270, 315].sort((a, b) => angleGap(a, want) - angleGap(b, want));
  for (const a of angles) {
    if (angleGap(a, want) > 90) return null;
    if (opensAhead(an, floor, x, y, a)) return a;
  }
  return null;
}

/** Degrees between two angles, 0 to 180. */
export const angleGap = (a: number, b: number) => {
  const d = Math.abs(((((a - b) % 360) + 540) % 360) - 180);
  return d;
};

/** The two cells ahead of a spot, facing `angle`, are open floor (it does not face a wall). */
export function opensAhead(an: Analysis, floor: number, x: number, y: number, angle: number): boolean {
  const fl = an.level.floors[floor];
  const dx = Math.round(Math.cos((angle * Math.PI) / 180));
  const dy = Math.round(Math.sin((angle * Math.PI) / 180));
  for (let d = 1; d <= 2; d++) {
    const cx = x + dx * d;
    const cy = y + dy * d;
    if (cx < 0 || cy < 0 || cx >= fl.width || cy >= fl.height) return false;
    const c = fl.cells[cy * fl.width + cx];
    if (c.kind !== 'floor' || c.window) return false;
    if (an.bad[floor][cy * fl.width + cx] & BAD.wall) return false;
  }
  return true;
}

const SUPPLY = /^(pickup_|ammo_|power_health|power_armor|charger|medic_station)/;

/** How good a (rule-abiding) spot is: lit, where the way narrows, a supply close by, right on the way. */
function spotScore(an: Analysis, floor: number, x: number, y: number, i: number): number {
  const fl = an.level.floors[floor];
  const c = fl.cells[y * fl.width + x];
  let s = c.light >= 50 ? 1 : c.light >= 30 ? 0.5 : 0;
  // Where the way narrows (a corridor, a room's way in): the player cannot walk round it there (coordinator, QA2-5).
  const r0 = an.route[Math.max(0, i - 2)];
  const r1 = an.route[Math.min(an.route.length - 1, i + 2)];
  const ax = Math.sign(r1.x - r0.x);
  const ay = Math.sign(r1.y - r0.y);
  if (ax || ay) {
    // Across the way: (-ay, ax).
    let width = 1;
    for (const sgn of [1, -1])
      for (let k = 1; k <= 4; k++) {
        const xx = x - ay * k * sgn;
        const yy = y + ax * k * sgn;
        if (xx < 0 || yy < 0 || xx >= fl.width || yy >= fl.height) break;
        const d = fl.cells[yy * fl.width + xx];
        if (d.kind !== 'floor' || d.window || an.bad[floor][yy * fl.width + xx] & BAD.wall) break;
        width++;
      }
    s += width <= 3 ? 0.6 : width <= 5 ? 0.3 : 0;
  }
  if (fl.things.some((t) => SUPPLY.test(t.type) && Math.hypot(t.x - x - 0.5, t.y - y - 0.5) <= 3.5)) s += 0.7;
  const r = an.route[i];
  s -= 3 * Math.max(Math.abs(r.x - x), Math.abs(r.y - y));
  return s;
}

/**
 * The best spot by route step i (within `reach` cells of it; default: the way's own cell), or null. `ignore`: BAD bits
 * left out (see spotProblems; default none).
 */
export function spotNear(an: Analysis, i: number, reach = ON_WAY, ignore = 0): Spot | null {
  const r = an.route[i];
  const fl = an.level.floors[r.floor];
  let best: Spot | null = null;
  for (let dy = -reach; dy <= reach; dy++)
    for (let dx = -reach; dx <= reach; dx++) {
      const x = r.x + dx;
      const y = r.y + dy;
      if (x < 0 || y < 0 || x >= fl.width || y >= fl.height) continue;
      if (an.bad[r.floor][y * fl.width + x] & ~ignore) continue;
      // Judged by this route step and by where the checker places it (its nearest step), so the two always agree.
      if (spotProblems(an, r.floor, x, y, i, ignore).length || spotProblems(an, r.floor, x, y, undefined, ignore).length) continue;
      const node = nodeOfSpot(an.nav, r.floor, x, y);
      // On the way itself: the player walks over it (the generated-map gate's own test).
      if (node < 0 || an.nearDist[node] < 0 || an.nearDist[node] > ON_WAY) continue;
      const angle = faceForward(an, r.floor, x, y, i);
      if (angle === null) continue;
      const score = spotScore(an, r.floor, x, y, i);
      if (!best || score > best.score) best = { floor: r.floor, x, y, node, angle, score };
    }
  return best;
}

/** Progress points a checkpoint is good just after (spec 5.3). */
const AFTER: ReadonlySet<MilestoneKind> = new Set(['key', 'lever', 'event', 'door', 'drop', 'teleport', 'lift', 'floor', 'zone']);
/** Route steps kept clear after the start and before the exit. */
const END_GAP = 10;
/**
 * Play time (seconds) between a checkpoint and the start or the exit that makes one nearer to it than the spacing worth
 * having: fights, not a short walk (a checkpoint before the last room's fight, say). It may then be as near as END_GAP.
 */
const END_FIGHT_SECONDS = 9;
/** Fewest route steps between two checkpoints, and fewest cells apart (the checker's limit; Many places at it). */
const MIN_STEPS = 10;
const MIN_CELLS = 6;
/** Two in the same room (generated maps: the same area) closer than this are too close; a big hall or cave can hold two. */
const SAME_AREA_CELLS = 14;
/** How much further apart than the least the placer keeps them, by density, so Few, Normal and Many differ. */
const SPREAD: Record<Exclude<CheckpointDensity, 'off'>, number> = { few: 1.6, normal: 1.4, many: 1 };
/** How far from the main way (cells) the placer looks for a spot, by density. */
// On a cell the main way runs through (QA2: the game lights a pad within 0.6 cells, so one beside the way can be
// walked past); the gate allows one cell either side.
const REACH: Record<Exclude<CheckpointDensity, 'off'>, number> = { few: ON_WAY, normal: ON_WAY, many: ON_WAY };

/** DQA-30: how many spots that only enemies crowd are offered for each checkpoint still wanted. */
const ROOM_OPTIONS = 8;

/**
 * QA2-6: the longest stretch of the main way with no checkpoint (route steps: start, checkpoints, exit) is clearly
 * shorter: by a tenth, and 15 steps at least. Room is asked and made only for that, when the count is not the reason.
 */
export const clearlyEvener = (before: number, after: number): boolean => after <= Math.min(0.9 * before, before - 15);

/** How strongly each kind of progress point anchors a checkpoint just after it (a door opened on the way on most). */
const ANCHOR: Partial<Record<MilestoneKind, number>> = {
  door: 1.6,
  key: 0.9,
  lever: 0.9,
  event: 0.8,
  drop: 0.9,
  lift: 0.9,
  teleport: 0.8,
  floor: 0.8,
  zone: 0.7,
};

const WHY: Record<string, string> = {
  key: 'just after taking',
  lever: 'just after pulling',
  event: 'just after',
  door: 'just past',
  drop: 'just after',
  teleport: 'just after',
  lift: 'just after',
  floor: 'at the start of',
  zone: 'at the start of',
};

/**
 * Two spots too close to share a map: near on the way, near in cells, or in the same room (generated maps: the same
 * area) and not far apart. `scale` widens every distance (the placer's spacing by density; the checker uses 1).
 */
export function tooClose(
  an: Analysis,
  a: { floor: number; x: number; y: number; i: number },
  b: { floor: number; x: number; y: number; i: number },
  scale = 1,
): boolean {
  const steps = MIN_STEPS * scale;
  if (a.floor !== b.floor) return Math.abs(a.i - b.i) < steps;
  if (Math.abs(a.i - b.i) < steps) return true;
  const d = Math.hypot(a.x - b.x, a.y - b.y);
  if (d < MIN_CELLS * scale) return true;
  const h = an.hint;
  const grid = areaGrid(an, a.floor);
  if (h && grid) {
    const p = grid[a.y * h.width + a.x];
    if (p >= 0 && p === grid[b.y * h.width + b.x] && d < SAME_AREA_CELLS * scale) return true;
  }
  return false;
}

/** The checkpoints already on the map, by route index (for keeping them and filling the gaps). */
function existing(an: Analysis, level: Level): { thing: Thing; floor: number; x: number; y: number; i: number }[] {
  const out: { thing: Thing; floor: number; x: number; y: number; i: number }[] = [];
  level.floors.forEach((fl, f) =>
    fl.things.forEach((t) => {
      if (t.type !== 'checkpoint') return;
      const node = nodeOfSpot(an.nav, f, t.x, t.y);
      const i = node >= 0 ? an.nearIdx[node] : -1;
      out.push({ thing: t, floor: f, x: Math.floor(t.x), y: Math.floor(t.y), i });
    }),
  );
  return out;
}

/**
 * Place checkpoints on a campaign or co-op map. Existing checkpoints stay where they are (new ones fill the gaps
 * between them) and every checkpoint is then numbered in main-way order. The map comes back unchanged with a
 * warning when it cannot be followed (no start, cannot be finished, too complex to check).
 */
export function placeCheckpoints(level: Level, o: PlaceOptions = {}): PlaceResult {
  const density = o.density ?? DEFAULT_DENSITY;
  const size = o.size ?? sizeOfMap(level);
  if (density === 'off') return { level, placed: [], skipped: [], warnings: [], target: 0, renumbered: 0 };
  const an = o.analysis ?? analyse(level, o);
  if (!an.ok) return { level, placed: [], skipped: [{ reason: an.why }], warnings: [an.why], target: 0, renumbered: 0 };
  const warnings: string[] = [];
  const skipped: PlaceResult['skipped'] = [];
  const route = an.route;
  const L = route.length;
  const have = existing(an, level);
  let target = targetCount(density, size, an.seconds);
  const things = level.floors.reduce((s, f) => s + f.things.length, 0);
  if (o.budget !== undefined && things + Math.max(0, target - have.length) > o.budget) {
    const room = Math.max(0, o.budget - things);
    warnings.push(`The map is near its object limit, so it has ${have.length + room} checkpoint${have.length + room === 1 ? '' : 's'} instead of ${target}.`);
    target = have.length + room;
  }
  if (level.story.events.some((e) => e.trigger.kind === 'checkpoint' && !e.trigger.thing))
    warnings.push('An event on this map happens at any checkpoint: new checkpoints set it off too.');
  const want = Math.max(0, target - have.length);
  const rng = new Rng(hashString(`${o.seed ?? level.id}|checkpoints`));
  const spread = SPREAD[density];
  const minSteps = Math.round(MIN_STEPS * spread);
  // How far along the way a step is, 0 to 1: half by play time (the spec: walking and fights), half by steps (QA2-6:
  // even along the way the player walks), so neither long fights nor long walks leave a stretch with none.
  const tEnd = Math.max(1e-6, route[L - 1]?.t ?? 1);
  const along = (i: number) => 0.5 * (i / Math.max(1, L - 1)) + 0.5 * (route[i].t / tEnd);
  // Even gaps (QA2-6): no two checkpoints closer along the way than half the even spacing for this many. (The blended
  // guard, half by steps and half by play time, was reverted after batch 12 by the coordinator's gate: CKGEN, 2026-12-08.)
  const minGap = Math.max(minSteps, Math.round((0.5 * L) / (target + 1)));
  // No checkpoint where steps of progress can be done in either order (one goes after them): coordinator ruling.
  const either = eitherOrderSections(an);
  const inEither = (i: number) => either.some((e) => i > e.from && i <= e.to);
  // The best spot by each route step (cached; null: none there).
  const spots = new Map<number, Spot | null>();
  const spotAt = (i: number) => {
    if (!spots.has(i)) spots.set(i, i >= END_GAP && i < L - END_GAP && !inEither(i) ? spotNear(an, i, REACH[density]) : null);
    return spots.get(i)!;
  };
  // Just after a progress point: how much a step is wanted (1 at the point, fading over 20 steps), and why.
  // Progress points first (spec 5.3, coordinator after QA2-6): a checkpoint is anchored just past a key or switch door,
  // after a long fight, after a key, switch, drop, lift or new part of the map; even spacing only fills long gaps
  // between them. How much each step is wanted, strongest a few steps past the point, gone 16 steps on.
  const after = new Float64Array(L);
  const because: string[] = new Array(L).fill('');
  const anchor = (i0: number, weight: number, why: string) => {
    for (let i = i0 + 1; i < Math.min(L, i0 + 16); i++) {
      const k = i - i0;
      const w = weight * (k < 2 ? 0.6 : k <= 6 ? 1 : 1 - (k - 6) / 10);
      if (w > after[i]) {
        after[i] = w;
        because[i] = why;
      }
    }
  };
  for (const m of an.milestones) if (AFTER.has(m.kind)) anchor(m.index, ANCHOR[m.kind] ?? 0.7, `${WHY[m.kind] ?? 'after'} ${m.label}`);
  // A long fight: three or more enemies met within 25 steps, and none in the next 8.
  const fight = new Float64Array(L);
  for (let i = 1; i < L; i++) fight[i] = Math.max(0, route[i].t - route[i - 1].t - 0.31);
  for (let i = 1; i < L; i++) {
    let met = 0;
    for (let j = Math.max(1, i - 25); j <= i; j++) met += fight[j];
    let later = 0;
    for (let j = i + 1; j < Math.min(L, i + 9); j++) later += fight[j];
    if (met >= 9 && later === 0 && fight[i] > 0) anchor(i, 1.2, 'after a long fight');
  }
  const boss = an.milestones.find((m) => m.kind === 'boss');
  // Where the checker puts a spot on the way (its nearest step, or later if it needs progress made later): spacing is
  // judged by this, as the checker judges it, so a placed checkpoint is never then too close by the checker's count.
  const checkAt = (floor: number, x: number, y: number, i: number) => {
    const node = nodeOfSpot(an.nav, floor, x, y);
    const near = node >= 0 && an.reached[node] ? an.nearIdx[node] : -1;
    return near < 0 ? i : Math.max(near, phaseIndex(an, an.need[node]));
  };
  // A chokepoint every way crosses (crossedByEveryWay), cached by step. The coordinator's ruling (2026-12-08, after
  // plain3): in a gap, a safe, well-spaced chokepoint wins over any open-room spot; the open-room spot on the line the
  // player walks only when the gap has none. (chokepointsFirst false: the older small preference, for comparing.)
  const CHOKE = o.chokepointsFirst === false ? 1.5 : 1000;
  const cut = new Map<number, boolean>();
  const unavoidable = (s: Spot, i: number): boolean => {
    let got = cut.get(i);
    if (got === undefined) cut.set(i, (got = crossedByEveryWay(an, s, i)));
    return got;
  };
  type Pick = { floor: number; x: number; y: number; i: number; spot?: Spot; reason: string; keep?: Thing; crowded?: boolean };
  const picks: Pick[] = have.map((h) => ({ floor: h.floor, x: h.x, y: h.y, i: h.i, reason: 'already on the map', keep: h.thing }));
  // (`but`: as if that pick were not there, for a spot that would take its place: QA2-6.)
  const fits = (s: Spot, i: number, but?: Pick) =>
    picks.every(
      (p) =>
        p === but || !tooClose(an, { floor: s.floor, x: s.x, y: s.y, i: checkAt(s.floor, s.x, s.y, i) }, { ...p, i: checkAt(p.floor, p.x, p.y, p.i) }, spread),
    );
  type Got = { i: number; s: Spot };
  type Chooser<T extends Got> = (lo: number, hi: number, ideal: number, spacing: number) => T | null;
  /** How much the placer likes step i's spot for a window, less the walk-round bonus and the tie-breaking jitter. */
  const liking = (i: number, s: Spot, ideal: number, spacing: number) =>
    -Math.abs(along(i) - ideal) / Math.max(1e-6, spacing) + 1.2 * after[i] + 0.25 * s.score;
  const choose: Chooser<Got & { v: number }> = (lo, hi, ideal, spacing) => {
    let best: { i: number; s: Spot; v: number } | null = null;
    for (let i = Math.max(END_GAP, lo); i <= Math.min(L - END_GAP - 1, hi); i++) {
      const s = spotAt(i);
      // The half-spacing guard keeps fill-in pads apart; a pad just past a door or a long fight (an anchor) needs only
      // the plain minimum (coordinator: progress points win over even spacing).
      const gapHere = after[i] >= 1 ? minSteps : minGap;
      if (!s || !fits(s, i) || picks.some((p) => p.i >= 0 && Math.abs(p.i - i) < gapHere)) continue;
      const base = liking(i, s, ideal, spacing) + rng.next() * 0.01;
      // The walk round (unavoidable) only when it could make this one the best (the same pick, far fewer walks: DQA-31).
      if (best && base + CHOKE <= best.v) continue;
      const v = base + (unavoidable(s, i) ? CHOKE : 0);
      if (!best || v > best.v) best = { i, s, v };
    }
    return best;
  };
  // Before the boss first (spec: at least one before any boss), outside its arena.
  // (Just before it; failing that, anywhere in the 60 steps before it: what "before the boss" is measured by.)
  const beforeBoss = <T extends Got>(pick: Chooser<T>): T | null =>
    boss
      ? (pick(Math.max(END_GAP, boss.index - 45), boss.index - 3, along(Math.max(0, boss.index - 8)), 20 / Math.max(1, L)) ??
        pick(Math.max(END_GAP, boss.index - 60), boss.index - 3, along(Math.max(0, boss.index - 8)), 20 / Math.max(1, L)))
      : null;
  let bossMissing = false;
  if (boss && want > 0 && !picks.some((p) => p.i < boss.index && p.i >= boss.index - 60)) {
    const got = beforeBoss(choose);
    if (got) picks.push({ floor: got.s.floor, x: got.s.x, y: got.s.y, i: got.i, spot: got.s, reason: 'just before the boss, out of its sight' });
    else {
      bossMissing = true;
      skipped.push({ reason: 'No safe spot just before the boss (every place near its arena is in its sight or too cramped).', routeIndex: boss.index });
    }
  }
  // The start and the exit keep the checkpoints' spacing from them, unless a fight lies between (CKORD-004, DQA-29: on
  // a short way the only safe spot can be just before the last room's fight, near the exit).
  let lead = END_GAP;
  while (lead < minSteps && lead < L - 1 && route[lead].t - route[0].t < END_FIGHT_SECONDS) lead++;
  let tail = L - 1 - END_GAP;
  while (tail > L - 1 - minSteps && tail > 0 && route[L - 1].t - route[tail].t < END_FIGHT_SECONDS) tail--;
  const from = (m: number) => (m === 0 ? lead : m + minSteps);
  const upTo = (m: number) => (m === L - 1 ? tail : m - minSteps);
  /**
   * The next spot evenly in play time: in the biggest gap (how far along the way) between the start, the checkpoints so
   * far and the exit; nowhere there, in any other gap. 'none': no gap at all; null: no spot in any gap. `missed`: told
   * of a biggest gap with no spot (QA2-6: where the spacing goes uneven).
   */
  const nextGap = <T extends Got>(pick: Chooser<T>, missed?: (a: number, b: number) => void): T | null | 'none' => {
    const marks = [0, ...picks.map((p) => p.i).filter((i) => i >= 0), L - 1].sort((a, b) => a - b);
    let gapAt = -1;
    let gap = 0;
    for (let j = 0; j + 1 < marks.length; j++) {
      const g = along(marks[j + 1]) - along(marks[j]);
      if (g > gap) {
        gap = g;
        gapAt = j;
      }
    }
    if (gapAt < 0) return 'none';
    const a = marks[gapAt];
    const b = marks[gapAt + 1];
    const ideal = (along(a) + along(b)) / 2;
    const got = pick(from(a), upTo(b), ideal, Math.max(10 / L, gap / 2));
    if (got) return got;
    missed?.(a, b);
    // Nowhere in the biggest gap: try every gap before giving up.
    let any: T | null = null;
    for (let j = 0; j + 1 < marks.length && !any; j++) {
      if (j === gapAt) continue;
      const a2 = marks[j];
      const b2 = marks[j + 1];
      any = pick(from(a2), upTo(b2), (along(a2) + along(b2)) / 2, Math.max(10 / L, (along(b2) - along(a2)) / 2));
    }
    return any;
  };
  // Then evenly in play time.
  const need = target - picks.length;
  const missedGaps: [number, number][] = [];
  const miss = (a: number, b: number) => {
    if (!missedGaps.some(([p, q]) => p === a && q === b)) missedGaps.push([a, b]);
  };
  // (QA2-6, `room`: each window a spot was chosen in, and how much it was liked; nothing else changes.)
  const windows: { lo: number; hi: number; ideal: number; spacing: number; got: Got & { v: number } }[] = [];
  const chooseSeen: Chooser<Got & { v: number }> = (lo, hi, ideal, spacing) => {
    const got = choose(lo, hi, ideal, spacing);
    if (got && o.room) windows.push({ lo, hi, ideal, spacing, got });
    return got;
  };
  for (let k = 0; k < need; k++) {
    const got = nextGap(chooseSeen, miss);
    if (got === 'none') break;
    if (!got) {
      skipped.push({
        reason: `Only ${picks.length} safe spot${picks.length === 1 ? '' : 's'} on the main way (the rest are too close to enemies, doorways, the start or the exit, or to another checkpoint${either.length ? ', or where keys or switches can be taken in either order' : ''}).`,
      });
      break;
    }
    picks.push({ floor: got.s.floor, x: got.s.x, y: got.s.y, i: got.i, spot: got.s, reason: because[got.i] || 'on a long stretch' });
  }
  // DQA-30 (generated maps, `room`): where one is still wanted (before the boss, then the gaps, by the same windows and
  // spacing; QA2-6: and a biggest gap that had no spot, or a gap whose spot is one the placer liked less than a spot
  // only enemies ruled out, where the spacing went uneven), the spots that break only the enemy rule, those crowded by
  // the fewest enemies first, and the enemies that crowd each: a few to choose from for each checkpoint wanted. The
  // first of each is held as a pick only while the next is chosen (so two are never asked for too close together),
  // then taken out again: nothing is placed here.
  const crowded: CrowdedSpot[] = [];
  if (o.room && (bossMissing || picks.length < target || missedGaps.length || windows.length)) {
    const crowdSpots = new Map<number, Spot | null>();
    const crowdAt = (i: number) => {
      if (!crowdSpots.has(i)) {
        const s = i >= END_GAP && i < L - END_GAP && !inEither(i) ? spotNear(an, i, REACH[density], BAD.enemy) : null;
        // (Only a spot the enemy rule rules out: any other is one the placer could already use.)
        crowdSpots.set(i, s && an.bad[s.floor][s.y * an.level.floors[s.floor].width + s.x] & BAD.enemy ? s : null);
      }
      return crowdSpots.get(i)!;
    };
    const foesAt = (s: Spot) => {
      const out: { floor: number; id: string }[] = [];
      an.level.floors.forEach((fl, g) => {
        for (const t of fl.things) if (foeCrowds(an.level, !!an.upper, s.floor, s.x, s.y, g, t)) out.push({ floor: g, id: t.id });
      });
      return out;
    };
    type Crowd = Got & { options: (Got & { foes: CrowdedSpot['foes'] })[] };
    // As `choose` (the same window, spacing and liking, less the walk-round bonus), but every spot, fewest enemies first.
    const crowdIn: Chooser<Crowd> = (lo, hi, ideal, spacing) => {
      const list: (Got & { foes: CrowdedSpot['foes']; v: number })[] = [];
      for (let i = Math.max(END_GAP, lo); i <= Math.min(L - END_GAP - 1, hi); i++) {
        const s = crowdAt(i);
        const gapHere = after[i] >= 1 ? minSteps : minGap;
        if (!s || !fits(s, i) || picks.some((p) => p.i >= 0 && Math.abs(p.i - i) < gapHere)) continue;
        list.push({ i, s, foes: foesAt(s), v: liking(i, s, ideal, spacing) });
      }
      list.sort((p, q) => p.foes.length - q.foes.length || q.v - p.v || p.i - q.i);
      return list.length ? { i: list[0].i, s: list[0].s, options: list.slice(0, ROOM_OPTIONS) } : null;
    };
    let group = 0;
    const ask = (got: Crowd, nearBoss: boolean) => {
      picks.push({ floor: got.s.floor, x: got.s.x, y: got.s.y, i: got.i, spot: got.s, reason: '', crowded: true });
      for (const c of got.options) crowded.push({ floor: c.s.floor, x: c.s.x, y: c.s.y, routeIndex: c.i, foes: c.foes, beforeBoss: nearBoss, group });
      group++;
    };
    if (bossMissing) {
      const got = beforeBoss(crowdIn);
      if (got) ask(got, true);
    }
    while (picks.length < target) {
      const got = nextGap(crowdIn);
      if (!got || got === 'none') break;
      ask(got, false);
    }
    // The longest stretch with none, with the checkpoints placed (one taken out, one put in).
    const longestWith = (out: Pick | null, add: number) => {
      const marks = [0, ...picks.filter((p) => !p.crowded && p !== out && p.i >= 0).map((p) => p.i), add, L - 1].sort((a, b) => a - b);
      let most = 0;
      for (let j = 0; j + 1 < marks.length; j++) most = Math.max(most, marks[j + 1] - marks[j]);
      return most;
    };
    const longestNow = longestWith(null, 0);
    // (A gap with no spot that is still a gap: nothing placed or asked for in it since; only spots that make it clearly
    // shorter.)
    for (const [a, b] of missedGaps) {
      if (picks.some((p) => p.i > a && p.i < b)) continue;
      const got = crowdIn(from(a), upTo(b), (along(a) + along(b)) / 2, Math.max(10 / L, (along(b) - along(a)) / 2));
      const options = got ? got.options.filter((c) => clearlyEvener(longestNow, longestWith(null, c.i))) : [];
      if (options.length) ask({ i: options[0].i, s: options[0].s, options }, false);
    }
    for (let k = picks.length - 1; k >= 0; k--) if (picks[k].crowded) picks.splice(k, 1);
    // (A spot chosen where one only enemies ruled out is liked better, by the very same liking and walk-round bonus:
    // that one in its place, so placing again picks it by itself. Asked for only; the map is judged after.)
    const crowdCut = new Map<number, boolean>();
    for (const w of windows) {
      const mine = picks.find((p) => p.i === w.got.i && !p.keep);
      if (!mine) continue;
      const better: (Got & { foes: CrowdedSpot['foes']; v: number })[] = [];
      for (let i = Math.max(END_GAP, w.lo); i <= Math.min(L - END_GAP - 1, w.hi); i++) {
        const s = crowdAt(i);
        const gapHere = after[i] >= 1 ? minSteps : minGap;
        if (!s || !fits(s, i, mine) || picks.some((p) => p !== mine && p.i >= 0 && Math.abs(p.i - i) < gapHere)) continue;
        if (!clearlyEvener(longestNow, longestWith(mine, i))) continue;
        const base = liking(i, s, w.ideal, w.spacing);
        // (Clearly better: more than the jitter the placer breaks ties with.)
        if (base + CHOKE <= w.got.v + 0.02) continue;
        let cut = false;
        if (base <= w.got.v + 0.02) {
          if (!crowdCut.has(i)) crowdCut.set(i, crossedByEveryWay(an, s, i));
          cut = crowdCut.get(i)!;
          if (!cut) continue;
        }
        better.push({ i, s, foes: foesAt(s), v: base + (cut ? CHOKE : 0) });
      }
      if (!better.length) continue;
      better.sort((p, q) => p.foes.length - q.foes.length || q.v - p.v || p.i - q.i);
      for (const c of better.slice(0, ROOM_OPTIONS))
        crowded.push({ floor: c.s.floor, x: c.s.x, y: c.s.y, routeIndex: c.i, foes: c.foes, beforeBoss: false, group });
      group++;
    }
  }
  // Number everything in main-way order (existing ones with no place on the way keep their order, after).
  const ordered = [...picks].sort(
    (p, q) => (p.i < 0 ? 1e9 : p.i) - (q.i < 0 ? 1e9 : q.i) || (p.keep ? storedOrder(p.keep) : 0) - (q.keep ? storedOrder(q.keep) : 0),
  );
  const placed: PlacedCheckpoint[] = [];
  const numberOf = new Map<Thing, number>();
  const added: { f: number; t: Thing }[] = [];
  const used = new Set(level.floors.flatMap((fl) => fl.things.map((t) => t.id)));
  let renumbered = 0;
  ordered.forEach((p, k) => {
    const n = k + 1;
    if (p.keep) {
      if (storedOrder(p.keep) !== n) renumbered++;
      numberOf.set(p.keep, n);
      return;
    }
    const s = p.spot!;
    // A seeded id, never one the map has already (placing again on a map with seeded checkpoints: CKQA (b)).
    let id = o.seed ? `thg_cp${(hashString(`${o.seed}#cp${n}`) >>> 0).toString(36).padStart(7, '0').slice(0, 7)}${n}` : makeId('thg');
    for (let k = 2; used.has(id); k++) id = o.seed ? `${id.replace(/_\d+$/, '')}_${k}` : makeId('thg');
    used.add(id);
    const t: Thing = { id, type: 'checkpoint', x: s.x + 0.5, y: s.y + 0.5, angle: s.angle, props: { order: n } };
    added.push({ f: s.floor, t });
    placed.push({ id, n, floor: s.floor, x: s.x, y: s.y, angle: s.angle, routeIndex: p.i, reason: p.reason });
  });
  if (renumbered) warnings.push(`${renumbered} checkpoint${renumbered === 1 ? ' was' : 's were'} renumbered so the numbers go up along the way to the exit.`);
  const room = crowded.length ? { crowded } : {};
  if (!placed.length && !renumbered) return { level, placed, skipped, warnings, target, renumbered, ...room };
  const out: Level = {
    ...level,
    floors: level.floors.map((fl, f) => {
      const mine = added.filter((a) => a.f === f).map((a) => a.t);
      const touched = fl.things.some((t) => numberOf.has(t) && storedOrder(t) !== numberOf.get(t));
      if (!mine.length && !touched) return fl;
      return {
        ...fl,
        things: [
          ...fl.things.map((t) => (numberOf.has(t) && storedOrder(t) !== numberOf.get(t) ? { ...t, props: { ...t.props, order: numberOf.get(t)! } } : t)),
          ...mine,
        ],
      };
    }),
  };
  // The numbers are the one path order (Block 7: checkpointOrder), the same the editor, checker and game use.
  let fin = checkpointOrder(out, { ...o, analysis: an });
  // Where the order puts a new one inside an either-order stretch (it can be met there in another order), it goes.
  const stray = new Set(fin.ok ? fin.order.filter((r) => placed.some((c) => c.id === r.id) && inEither(r.routeIndex)).map((r) => r.id) : []);
  if (stray.size) {
    for (const id of stray) {
      const k = placed.findIndex((c) => c.id === id);
      skipped.push({
        reason: `No checkpoint at (${placed[k].x}, ${placed[k].y}): keys or switches there can be taken in either order.`,
        routeIndex: placed[k].routeIndex,
      });
      placed.splice(k, 1);
    }
    const kept = {
      ...out,
      floors: out.floors.map((fl) => (fl.things.some((t) => stray.has(t.id)) ? { ...fl, things: fl.things.filter((t) => !stray.has(t.id)) } : fl)),
    };
    fin = checkpointOrder(kept, { ...o, analysis: an });
    if (!fin.ok) return { level, placed: [], skipped, warnings, target, renumbered: 0, ...room };
  }
  if (fin.ok && fin.changed) {
    const nOf = new Map(fin.order.map((r) => [r.id, r.n]));
    for (const c of placed) c.n = nOf.get(c.id) ?? c.n;
    placed.sort((a, b) => a.n - b.n);
  }
  // Reported, not guessed: checkpoints a player may reach in either order (numbered by the shortest way).
  if (fin.ok) warnings.push(...fin.warnings.filter((w) => w.includes('either order')));
  return { level: fin.ok ? fin.level : out, placed, skipped, warnings, target, renumbered, ...room };
}
