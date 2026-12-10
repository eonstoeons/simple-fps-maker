/**
 * SPWN: universal spawn safety. One check and one recovery search for EVERY place a player is put: the map's start,
 * checkpoints (Normal and Persistent World Respawn), quick load, multiplayer starts and comebacks, joining late,
 * teleporter pads, co-op revives; and the generator and the editor check their spawns with the same functions.
 *
 * The real game's collision is the judge: the player's whole body as the game's own Mover (player.ts) sees it
 * (PLAYER_RADIUS round, PLAYER_HEIGHT tall, every cell the body touches, closed doors, lifts where they are now), the
 * solid bodies the game makes (props marked solid, barrels, people, computers, enemies, other players), and a real
 * step out with the game's own movement code. Nothing here is a second, rougher collision model.
 *
 * Pure: it works on a SpawnWorld. spawnWorld(level) makes one from map data alone (doors shut, lifts at rest, things
 * where they are placed) for the generator, the editor and tests; the running game makes one from its live state
 * (game.ts spawnWorldNow). The same map and the same state always give the same answer (no random numbers).
 *
 * Recovery (findSafeSpot) walks the open space the game walks in (space.ts spans, canStepSpans: step up 2, drop, head
 * room), breadth first from the spot asked for, never through a door or a window (so never past a locked door or a
 * door only a switch opens), never into a secret area or through a solid object, and in a team game never onto the
 * other team's side. A bad patch round the spot itself (a floor that hurts, deep water, a ceiling too low to stand
 * under) is walked through to get out of it (SPW-15), never stood on; once out on open floor the walk stays on open
 * floor. Candidates nearer by walking come first; ties go to the nearer in a straight line, then by row and column, so
 * the same question always gets the same answer.
 */
import { appearsOn } from '../project/rules';
import { appearsInMode, type PlayMode } from '../project/multiplayer';
import { navBodies, type BodyKind } from '../project/playable/nav';
import { floorHazard } from '../project/powers';
import { buildSpace, canStepSpans, cellSpan, columnIndex, SPAN_PIT, SPAN_ROOF, spanAt, type Space } from '../project/space';
import { thingInfo } from '../project/things';
import { canTalk } from '../project/conversation';
import { MAX_STEP_UP, OPEN, PLAYER_HEIGHT, type Difficulty, type KeyColor, type Level } from '../project/types';
import { enemyDef } from './enemies';
import { Mover, PHYSICS_TICK, PLAYER_RADIUS, type Blocker, type Body, type PlayerState } from './player';

/** Why a spot is not safe to put a player on. */
export type SpawnReason =
  | 'outside'
  | 'wall'
  | 'ceiling'
  | 'no_floor'
  | 'pit'
  | 'door'
  | 'doorway'
  | 'window'
  | 'prop'
  | 'enemy'
  | 'player'
  | 'hazard'
  | 'deep_water'
  | 'lift'
  | 'stuck'
  | 'cut_off';

/** Each reason in plain words, for the editor and the game. */
export const SPAWN_REASON_TEXT: Record<SpawnReason, string> = {
  outside: 'It is outside the map, where nothing is built.',
  wall: 'The player would be partly inside a wall.',
  ceiling: 'The ceiling is too low for the player to stand.',
  no_floor: 'There is no floor here: the player would drop to the floor below.',
  pit: 'It is over an opening with nothing under it.',
  door: 'A closed door is in the way.',
  doorway: 'It is in a doorway (the door would close on the player).',
  window: 'It is in a window opening.',
  prop: 'A solid object is in the way.',
  enemy: 'An enemy is standing there.',
  player: 'Another player is standing there.',
  hazard: 'The floor here hurts (lava, slime or similar).',
  deep_water: 'It is in deep water.',
  lift: 'It is on a lift that is moving.',
  stuck: 'The player could not move away from here.',
  cut_off: 'It cannot be reached from where the player is meant to be.',
};

/** Something solid a player cannot stand inside, and what it is. */
export interface SpawnBody extends Body {
  kind: BodyKind | 'enemy' | 'boss' | 'player';
  /** The placed thing it comes from, when there is one. */
  id?: string;
}

/** What the checks need: the map's open space, the game's own Mover (doors and lifts as they are), and solid bodies. */
export interface SpawnWorld {
  readonly level: Level;
  readonly space: Space;
  /** The game's own collision (player.ts): its probe and its move. Its blockers are the doors as they are now. */
  readonly mover: Mover;
  /** Every solid body now (props, barrels, people, enemies alive, other players). */
  bodies(): readonly SpawnBody[];
  /** Is this lift span moving now (its floor not where it is going)? Runtime only. */
  liftMoving?(span: number): boolean;
}

export interface SpawnAt {
  floor: number;
  x: number;
  y: number;
  /** Feet height, when known (a saved position). Absent: the floor surface of `floor` there. */
  z?: number;
}

export interface SpawnCheckOptions {
  /** The body being placed (not in its own way). */
  self?: Body | null;
  /** The spawn's own placed thing (a start marker): not in its own way. */
  ignoreThingId?: string;
  /** Teleporter landings crush enemies standing there: enemies do not make them unsafe. */
  ignoreEnemies?: boolean;
  /** Spans the player is allowed to be in (walkRegion); outside them: 'cut_off'. */
  region?: Uint8Array | null;
  /** Skip the real step-out test (faster). */
  noMoveTest?: boolean;
  /** Reasons that do not count here (a quick load: a saved spot in a doorway, on a floor that hurts or in deep water is the player's own). */
  ignore?: readonly SpawnReason[];
}

export interface SpawnVerdict {
  ok: boolean;
  floor: number;
  x: number;
  y: number;
  /** Where the feet go: the floor surface the player stands on (lifts where they are now). */
  z: number;
  reasons: { code: SpawnReason; text: string }[];
}

export interface SpawnSearchOptions extends SpawnCheckOptions {
  /** How far to walk, in cells (default 12; -1: only the spot itself). */
  maxSteps?: number;
  /** Never into a secret area (default true). */
  avoidSecrets?: boolean;
  /** Team games: the spot must be nearer this team's starts than the other team's (the fair-start rule). */
  team?: { own: readonly { x: number; y: number }[]; other: readonly { x: number; y: number }[] } | null;
  /** Never further than this from the spot asked for, in a straight line (online comebacks: the host's trust). */
  maxDistance?: number;
  /** Extra rule for each candidate (e.g. in sight of a checkpoint). */
  accept?: (x: number, y: number, z: number) => boolean;
  /**
   * SPW-18, a last resort only: a cell beside the spot (or the spot's own) that a solid thing stands in is walked through
   * like a bad patch, so a spot buried with all 8 cells round it can still be walked out of. Cells further off keep the
   * rule (the walk goes round solid things), so it never goes through a barricade into another part of the map.
   */
  outOfPile?: { x: number; y: number };
}

export interface SpawnFound extends SpawnVerdict {
  /** Cells walked from the spot asked for (0: the spot itself was safe). */
  steps: number;
  /** Spots tried. */
  tried: number;
  moved: boolean;
}

const EPS = 1e-4;
/** Two players closer than this are inside each other (the game's own "taken" distance). */
const PLAYER_GAP = 0.6;
/** How far the step-out test walks (map units), and the least that counts as moving. */
const STEP_OUT = 0.3;
const STEP_MIN = 0.12;
const DIRS8: readonly (readonly [number, number])[] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [0.7071, 0.7071],
  [-0.7071, 0.7071],
  [0.7071, -0.7071],
  [-0.7071, -0.7071],
];
const N4: readonly (readonly [number, number])[] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

/** The cell of the floor whose surface span `s` is, or null (a rooftop, a wall). */
function surfaceCell(space: Space, s: number) {
  if (space.flags[s] & SPAN_ROOF) return null;
  const fl = space.level.floors[space.floorOf[s]];
  const c = fl?.cells[space.column[s]];
  return c && c.kind === 'floor' ? c : null;
}

/** The support span and feet height for `at`, or the reason there is none. */
function support(world: SpawnWorld, at: SpawnAt): { span: number; z: number; reasons: SpawnReason[] } {
  const { space, level } = world;
  const cx = Math.floor(at.x);
  const cy = Math.floor(at.y);
  const col = Number.isFinite(at.x) && Number.isFinite(at.y) ? columnIndex(space, cx, cy) : -1;
  if (col < 0) return { span: -1, z: NaN, reasons: ['outside'] };
  const reasons: SpawnReason[] = [];
  let span: number;
  if (at.z !== undefined && Number.isFinite(at.z)) {
    span = spanAt(space, cx, cy, at.z + 0.01);
    // Feet inside a floor or a ceiling (a saved spot on a map changed since).
    if (span >= 0 && at.z >= space.top[span] - EPS) reasons.push('wall');
  } else {
    const fl = level.floors[at.floor];
    const cell = fl?.cells[col];
    if (!fl || !cell || cell.kind === 'empty') return { span: -1, z: NaN, reasons: [space.count[col] ? 'wall' : 'outside'] };
    if (cell.kind !== 'floor') return { span: -1, z: NaN, reasons: ['wall'] };
    if (cell.floor === OPEN) reasons.push('no_floor');
    span = cellSpan(space, at.floor, cx, cy);
  }
  if (span < 0) return { span: -1, z: NaN, reasons: [space.count[col] ? 'wall' : 'outside'] };
  let z = space.bottom[span];
  // On a lift: on its floor wherever it is now.
  const lift = world.mover.liftNow?.[span];
  if (lift !== undefined && lift > z) z = lift;
  return { span, z, reasons };
}

/** The reasons a body standing at (x, y, z) is in the way, added to `out`. */
function bodyReasons(bodies: readonly SpawnBody[], x: number, y: number, z: number, o: SpawnCheckOptions, out: Set<SpawnReason>): void {
  for (const b of bodies) {
    if (!b.solid || b === o.self || (o.ignoreThingId && b.id === o.ignoreThingId)) continue;
    if (b.z >= z + PLAYER_HEIGHT - EPS || b.z + b.h <= z + EPS) continue;
    const enemy = b.kind === 'enemy' || b.kind === 'boss';
    if (enemy && o.ignoreEnemies) continue;
    const reach = b.kind === 'player' ? Math.max(PLAYER_GAP, b.r + PLAYER_RADIUS) : Math.max(b.r, b.full ?? 0) + PLAYER_RADIUS - 0.02;
    if (Math.abs(b.x - x) >= reach || Math.abs(b.y - y) >= reach || Math.hypot(b.x - x, b.y - y) >= reach) continue;
    out.add(enemy ? 'enemy' : b.kind === 'player' ? 'player' : 'prop');
  }
}

/** Can the player take a real step away from (x, y, z), with the game's own movement code? */
function canStepOut(world: SpawnWorld, x: number, y: number, z: number, self: Body | null): boolean {
  for (const [dx, dy] of DIRS8) {
    const p = { x, y, z, vz: 0, onGround: true } as PlayerState;
    world.mover.move(p, dx * STEP_OUT, dy * STEP_OUT, PHYSICS_TICK, self ?? { x, y, z, r: PLAYER_RADIUS, h: PLAYER_HEIGHT, solid: true, fighter: true });
    if (Math.hypot(p.x - x, p.y - y) >= STEP_MIN) return true;
  }
  return false;
}

/** Is span s shut in on every side (no neighbouring span the player can walk into, doors counted as open)? */
function shutIn(space: Space, s: number): boolean {
  const c = space.column[s];
  const x = c % space.width;
  const y = (c - x) / space.width;
  for (const [dx, dy] of N4) {
    const nc = columnIndex(space, x + dx, y + dy);
    if (nc < 0) continue;
    for (let t = space.first[nc]; t < space.first[nc] + space.count[nc]; t++) if (canStepSpans(space, s, t)) return false;
  }
  return true;
}

function verdict(at: SpawnAt, floor: number, z: number, reasons: Iterable<SpawnReason>): SpawnVerdict {
  const list = [...reasons].map((code) => ({ code, text: SPAWN_REASON_TEXT[code] }));
  return { ok: list.length === 0, floor, x: at.x, y: at.y, z, reasons: list };
}

/**
 * Is `at` a safe place to put a player? Checks the whole body with the game's own collision: something under the feet
 * (the right floor on a map with floors over floors, a lift where it is now), head room, no wall, closed door or
 * window, no solid object, enemy or other player in the way, not on a floor that hurts, in deep water or over an
 * opening, and a real step away from it possible.
 */
export function validateSpawn(world: SpawnWorld, at: SpawnAt, o: SpawnCheckOptions = {}, bodies?: readonly SpawnBody[]): SpawnVerdict {
  const { space } = world;
  const sup = support(world, at);
  if (sup.span < 0) return verdict(at, at.floor, Number.isFinite(at.z ?? NaN) ? at.z! : NaN, sup.reasons);
  const s = sup.span;
  const reasons = new Set<SpawnReason>(sup.reasons);
  const floor = at.z !== undefined && Number.isFinite(at.z) ? space.floorOf[s] : at.floor;
  let z = sup.z;
  const cell = surfaceCell(space, s);
  if (cell) {
    if (cell.door) reasons.add('doorway');
    if (cell.window) reasons.add('window');
    if (!cell.lift && floorHazard(cell)) reasons.add('hazard');
    if (cell.water?.hazard) reasons.add('hazard');
  }
  if (!Number.isNaN(space.swimTop[s])) reasons.add('deep_water');
  if (space.flags[s] & SPAN_PIT) reasons.add('pit');
  if (world.liftMoving?.(s)) reasons.add('lift');
  if (o.region && !o.region[s]) reasons.add('cut_off');
  // The whole body, as the game's Mover sees it.
  const pr = world.mover.probe(at.x, at.y, z);
  if (!pr) {
    if (space.top[s] - z < PLAYER_HEIGHT - EPS) reasons.add('ceiling');
    else {
      // A closed door the body reaches into, else a wall (or a ceiling lower where the body reaches).
      const free = new Mover(
        space,
        () => [],
        () => [],
      );
      free.liftNow = world.mover.liftNow;
      const open = free.probe(at.x, at.y, z);
      reasons.add(open ? 'door' : 'wall');
    }
  } else if (pr.floor > z + EPS) {
    // Part of the body over a step: the game stands the player on it (its fall()), so the check does too.
    z = pr.floor;
    if (!world.mover.probe(at.x, at.y, z)) reasons.add('ceiling');
  }
  bodyReasons(bodies ?? world.bodies(), at.x, at.y, z, o, reasons);
  for (const r of o.ignore ?? []) reasons.delete(r);
  if (!reasons.size && shutIn(space, s)) reasons.add('stuck');
  if (!reasons.size && !o.noMoveTest && !canStepOut(world, at.x, at.y, z, o.self ?? null)) reasons.add('stuck');
  return verdict(at, floor, z, reasons);
}

/** The walk in findSafeSpot: span t is not walked at all. */
const WALK_NO = 0;
/** Walked through only, to get out of a bad patch round the spot asked for (a floor that hurts, deep water, too low). */
const WALK_THROUGH = 1;
/** Open floor: walked on, and a place to stand when validateSpawn agrees. */
const WALK_OPEN = 2;
/** Head room a bad patch needs to be walked through (a crawl space lower than the player is, not a slot under a wall). */
const THROUGH_ROOM = 2;

/** How the walk in findSafeSpot treats span t (WALK_NO, WALK_THROUGH or WALK_OPEN). */
function walkKind(world: SpawnWorld, t: number, o: SpawnSearchOptions, statics: readonly SpawnBody[], roofOk: boolean): number {
  const { space } = world;
  if (o.region && !o.region[t]) return WALK_NO;
  if (space.flags[t] & SPAN_ROOF && !roofOk) return WALK_NO;
  const cell = surfaceCell(space, t);
  if (cell && (cell.door || cell.window)) return WALK_NO;
  if (cell && (o.avoidSecrets ?? true) && cell.secret) return WALK_NO;
  const c = space.column[t];
  const x = (c % space.width) + 0.5;
  const y = Math.floor(c / space.width) + 0.5;
  const z = space.bottom[t];
  // A solid object that never moves standing in the middle of the cell: the walk goes round it (it may be a barricade).
  const pile = !!o.outOfPile && Math.abs(Math.floor(x) - Math.floor(o.outOfPile.x)) <= 1 && Math.abs(Math.floor(y) - Math.floor(o.outOfPile.y)) <= 1;
  for (const b of statics)
    if (b.z < z + PLAYER_HEIGHT && b.z + b.h > z && Math.hypot(b.x - x, b.y - y) < b.r + PLAYER_RADIUS && !(o.ignoreThingId && b.id === o.ignoreThingId))
      return pile && space.top[t] - z >= THROUGH_ROOM ? WALK_THROUGH : WALK_NO;
  if (cell && ((!cell.lift && floorHazard(cell)) || cell.water?.hazard)) return WALK_THROUGH;
  if (!Number.isNaN(space.swimTop[t])) return WALK_THROUGH;
  if (!world.mover.probe(x, y, z)) return space.top[t] - z >= THROUGH_ROOM ? WALK_THROUGH : WALK_NO;
  return WALK_OPEN;
}

/** From a span walked through only (a bad patch), the next one: a step up of 2 at most, with some room between them. */
function throughStep(space: Space, s: number, t: number): boolean {
  if (canStepSpans(space, s, t)) return true;
  return space.bottom[t] - space.bottom[s] <= MAX_STEP_UP && Math.min(space.top[s], space.top[t]) - Math.max(space.bottom[s], space.bottom[t]) >= THROUGH_ROOM;
}

/**
 * The safe spot nearest `at` by walking: `at` itself when it is safe, else the middle of the nearest cell (by cells
 * walked, then straight-line distance, then row and column) that passes validateSpawn, walking only through open
 * floor (see the file comment). Null: nothing safe within `maxSteps` cells.
 */
export function findSafeSpot(world: SpawnWorld, at: SpawnAt, o: SpawnSearchOptions = {}): SpawnFound | null {
  const { space } = world;
  const bodies = world.bodies();
  const statics = bodies.filter((b) => b.kind !== 'enemy' && b.kind !== 'boss' && b.kind !== 'player');
  let tried = 1;
  const first = validateSpawn(world, at, o, bodies);
  const teamOk = (x: number, y: number) => {
    const t = o.team;
    if (!t || !t.own.length || !t.other.length) return true;
    const near = (l: readonly { x: number; y: number }[]) => l.reduce((m, q) => Math.min(m, Math.hypot(q.x - x, q.y - y)), Infinity);
    return near(t.own) < near(t.other);
  };
  // (The team rule is for spots found nearby: the spot asked for is the game's own choice.)
  if (first.ok && (!o.accept || o.accept(at.x, at.y, first.z))) return { ...first, steps: 0, tried, moved: false };
  const maxSteps = o.maxSteps ?? 12;
  const cx = Math.floor(at.x);
  const cy = Math.floor(at.y);
  // Where the walk starts: the span under the spot, else (inside a wall, say) the open spans touching it at about its height.
  const sup = support(world, at);
  const h0 = Number.isFinite(sup.z)
    ? sup.z
    : (at.z ?? (world.level.floors[at.floor]?.elevation ?? 0) + (world.level.floors[at.floor]?.cells[cy * space.width + cx]?.floorHeight ?? 0));
  const roofOk = sup.span >= 0 && (space.flags[sup.span] & SPAN_ROOF) !== 0;
  // Each span's walk kind, worked out once (0 not yet: kind + 1 stored).
  const kinds = new Uint8Array(space.spanCount);
  const kindOf = (t: number) => (kinds[t] || (kinds[t] = walkKind(world, t, o, statics, roofOk) + 1)) - 1;
  const seen = new Uint8Array(space.spanCount);
  let frontier: number[] = [];
  // Cells walked to the first ring: 0 from the spot's own span, 1 from the spans beside it.
  let base = 0;
  if (sup.span >= 0 && kindOf(sup.span) !== WALK_NO) {
    frontier.push(sup.span);
    seen[sup.span] = 1;
  } else {
    const around: { s: number; d: number; x: number; y: number }[] = [];
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        const nc = columnIndex(space, cx + dx, cy + dy);
        if (nc < 0) continue;
        for (let t = space.first[nc]; t < space.first[nc] + space.count[nc]; t++) {
          if (Math.abs(space.bottom[t] - h0) > MAX_STEP_UP + 0.5 || kindOf(t) === WALK_NO) continue;
          around.push({ s: t, d: Math.hypot(cx + dx + 0.5 - at.x, cy + dy + 0.5 - at.y), x: cx + dx, y: cy + dy });
        }
      }
    around.sort((a, b) => a.d - b.d || a.y - b.y || a.x - b.x);
    base = 1;
    for (const a of around)
      if (!seen[a.s]) {
        seen[a.s] = 1;
        frontier.push(a.s);
      }
  }
  for (let step = 0; step <= maxSteps && frontier.length; step++) {
    // This ring's candidates, nearest first.
    const ring = frontier
      .map((s) => {
        const c = space.column[s];
        const x = (c % space.width) + 0.5;
        const y = Math.floor(c / space.width) + 0.5;
        return { s, x, y, d: Math.hypot(x - at.x, y - at.y) };
      })
      .sort((a, b) => a.d - b.d || a.y - b.y || a.x - b.x);
    for (const c of ring) {
      if (kindOf(c.s) !== WALK_OPEN) continue;
      if (o.maxDistance !== undefined && c.d > o.maxDistance) continue;
      if (!teamOk(c.x, c.y)) continue;
      const spot = { floor: space.floorOf[c.s], x: c.x, y: c.y, z: space.bottom[c.s] };
      tried++;
      const v = validateSpawn(world, spot, o, bodies);
      if (!v.ok || (o.accept && !o.accept(v.x, v.y, v.z))) continue;
      return { ...v, steps: step + base, tried, moved: true };
    }
    const next: number[] = [];
    for (const c of ring) {
      const col = space.column[c.s];
      const x = col % space.width;
      const y = (col - x) / space.width;
      // Out of a bad patch: on into anything walkable; on open floor: open floor only (never back into a bad patch).
      const through = kindOf(c.s) === WALK_THROUGH;
      for (const [dx, dy] of N4) {
        const nc = columnIndex(space, x + dx, y + dy);
        if (nc < 0) continue;
        for (let t = space.first[nc]; t < space.first[nc] + space.count[nc]; t++) {
          if (seen[t]) continue;
          const k = kindOf(t);
          if (k === WALK_NO || (!through && k !== WALK_OPEN) || !(through ? throughStep(space, c.s, t) : canStepSpans(space, c.s, t))) continue;
          seen[t] = 1;
          next.push(t);
        }
      }
    }
    frontier = next;
  }
  return null;
}

/**
 * Spans a player can walk to from `from`, with ordinary doors opened by hand: not past a locked door they have no key
 * for, nor a door only a switch opens (unless `open` says it is open now). `lift`: where a lift's floor can be for the
 * player now (a lift a switch holds, or one only a switch sends: not where they can call it themselves); null for a
 * span that is not such a lift.
 */
export function walkRegion(
  world: SpawnWorld,
  from: readonly SpawnAt[],
  o: {
    keys?: ReadonlySet<KeyColor>;
    open?: (floor: number, x: number, y: number) => boolean;
    lift?: (span: number) => readonly number[] | null;
  } = {},
): Uint8Array {
  const { space, level } = world;
  const blocked = new Uint8Array(space.spanCount);
  level.floors.forEach((fl, f) => {
    for (let i = 0; i < fl.cells.length; i++) {
      const c = fl.cells[i];
      if (c.kind !== 'floor' || !c.door) continue;
      const x = i % fl.width;
      const y = (i - x) / fl.width;
      const shut = (c.door.remote || (c.door.key && !o.keys?.has(c.door.key))) && !o.open?.(f, x, y);
      if (!shut) continue;
      const s = cellSpan(space, f, x, y);
      if (s >= 0) blocked[s] = 1;
    }
  });
  const starts = from.map((a) => support(world, a).span).filter((s) => s >= 0);
  const out = new Uint8Array(space.spanCount);
  // A step with a lift where it is now: up 2 at most, head room over both floors.
  const step = (s: number, t: number) => {
    const ls = o.lift?.(s) ?? null;
    const lt = o.lift?.(t) ?? null;
    if (!ls && !lt) return canStepSpans(space, s, t);
    const room = Math.min(space.top[s], space.top[t]);
    for (const a of ls ?? [space.bottom[s]])
      for (const b of lt ?? [space.bottom[t]]) if (b - a <= MAX_STEP_UP && room - Math.max(a, b) >= PLAYER_HEIGHT) return true;
    return false;
  };
  if (!starts.length) return out;
  const stack = [...starts];
  for (const s of starts) out[s] = 1;
  while (stack.length) {
    const s = stack.pop()!;
    const c = space.column[s];
    const x = c % space.width;
    const y = (c - x) / space.width;
    for (const [dx, dy] of N4) {
      const nc = columnIndex(space, x + dx, y + dy);
      if (nc < 0) continue;
      for (let t = space.first[nc]; t < space.first[nc] + space.count[nc]; t++) {
        if (out[t] || blocked[t] || !step(s, t)) continue;
        out[t] = 1;
        stack.push(t);
      }
    }
  }
  return out;
}

export interface SpawnWorldOptions {
  mode?: PlayMode;
  difficulty?: Difficulty;
  /** Enemies where they are placed count (default: in the modes that have them: alone and co-op). */
  enemies?: boolean;
  /** A space already built for this level (the generator's gate has one): not built again. */
  space?: Space;
}

/**
 * A world from map data alone, for the generator, the editor and tests: every door shut (as at the start), lifts at
 * rest, solid things and enemies where they are placed for this difficulty and mode. Does not change the level and
 * keeps no state outside the object it returns.
 */
export function spawnWorld(level: Level, o: SpawnWorldOptions = {}): SpawnWorld {
  const space = o.space ?? buildSpace(level);
  const mode = o.mode ?? 'single';
  const difficulty = o.difficulty ?? 'medium';
  const blockers: Blocker[] = [];
  const liftNow = new Float64Array(space.spanCount).fill(NaN);
  level.floors.forEach((fl, f) => {
    for (let i = 0; i < fl.cells.length; i++) {
      const c = fl.cells[i];
      if (c.kind !== 'floor') continue;
      const x = i % fl.width;
      const y = (i - x) / fl.width;
      if (c.door) {
        const s = cellSpan(space, f, x, y);
        if (s >= 0) blockers.push({ column: space.column[s], bottom: space.bottom[s], top: space.top[s] });
      }
      if (c.lift) {
        const low = fl.elevation + Math.min(c.floorHeight, c.lift.to);
        for (let k = space.first[i]; k < space.first[i] + space.count[i]; k++)
          if (Math.abs(space.bottom[k] - low) < 1e-6) liftNow[k] = fl.elevation + c.floorHeight;
      }
    }
  });
  const bodies: SpawnBody[] = navBodies(level, space, difficulty)
    .filter((b) => appearsInMode(b.thing, mode))
    .map((b) => ({ x: b.x, y: b.y, z: b.z, r: b.r, h: b.h, solid: true, kind: b.kind, id: b.thing.id }));
  const withEnemies = o.enemies ?? (mode === 'single' || mode === 'coop');
  if (withEnemies)
    level.floors.forEach((fl, f) => {
      for (const t of fl.things) {
        const info = thingInfo(t.type);
        if (!info?.enemy || canTalk(t) || t.props.hidden === true || !appearsOn(t, difficulty) || !appearsInMode(t, mode)) continue;
        const def = enemyDef(info.enemy);
        if (!def) continue;
        const z = space.bottom[Math.max(0, cellSpan(space, f, Math.floor(t.x), Math.floor(t.y)))] ?? 0;
        const boss = info.enemy === 'boss' || def.boss || t.props.boss === true;
        bodies.push({ x: t.x, y: t.y, z, r: def.radius, h: def.height, solid: true, full: def.radius, kind: boss ? 'boss' : 'enemy', id: t.id });
      }
    });
  const mover = new Mover(
    space,
    () => blockers,
    () => bodies,
  );
  mover.liftNow = liftNow;
  return { level, space, mover, bodies: () => bodies };
}
