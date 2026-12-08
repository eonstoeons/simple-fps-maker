/**
 * SPWN-ED (owner spawn spec Phases 4, 9 and 14): every place a player can appear on a map, checked with the ONE spawn
 * validator (runtime/spawnSafety.ts, SPWN-RT's pure core: the game's own space, Mover and solid bodies), for the
 * generator's gate (gate.ts) and the editor (editor/spawnCheck.ts, sfm.checkSpawns and sfm.fixSpawns).
 *
 *   spawnPointsOf(level, modes)   the spawns each mode uses, as the game picks them (game.ts collectStarts): the first
 *                                 player start, co-op starts, deathmatch and team starts (with the game's fallbacks),
 *                                 checkpoints (campaign and co-op) and teleporter landing spots
 *   checkSpawns(level, o)         each one validated, with the reasons in plain words and, when asked, the nearest safe
 *                                 spot (findSafeSpot: a walk over open floor, never through a wall, a door, a window,
 *                                 a secret or a floor that hurts; team starts stay on their own side)
 *   repairSpawns(level, o)        each unsafe one moved to its nearest safe spot, then everything checked again; a move
 *                                 that does not make it safe is taken back (never a spawn moved somewhere unsafe)
 *   spawnFindings(level, mode)    the unsafe ones as the gate's failures (code 'spawn-unsafe')
 *
 * Pure: never changes the level it is given and keeps no state. The same map gives the same answer, and repairs pick
 * their spots in the same order every time.
 */
import { findSafeSpot, spawnWorld, validateSpawn, type SpawnWorld } from '../../runtime/spawnSafety';
import { storedOrder } from '../checkpoints';
import { appearsInMode } from '../multiplayer';
import { DIFFICULTIES } from '../rules';
import type { Space } from '../space';
import type { Difficulty, Floor, Level, Thing, ThingType } from '../types';
import type { Finding, PlayMode } from './index';
import { modesOf } from './project';

export type SpawnKind = 'start' | 'coop' | 'dm' | 'red' | 'blue' | 'checkpoint' | 'landing';
export const SPAWN_KINDS: readonly SpawnKind[] = ['start', 'coop', 'dm', 'red', 'blue', 'checkpoint', 'landing'];

const KIND: Partial<Record<ThingType, SpawnKind>> = {
  player_start: 'start',
  start_coop: 'coop',
  start_dm: 'dm',
  start_red: 'red',
  start_blue: 'blue',
  checkpoint: 'checkpoint',
  teleport_dest: 'landing',
};

const NAME: Record<SpawnKind, string> = {
  start: 'The player start',
  coop: 'A co-op start',
  dm: 'A deathmatch start',
  red: 'A red team start',
  blue: 'A blue team start',
  checkpoint: 'A checkpoint',
  landing: 'A teleporter landing spot',
};

export interface SpawnPoint {
  /** The thing's id. */
  id: string;
  type: ThingType;
  kind: SpawnKind;
  /** Index of its floor in level.floors. */
  floor: number;
  x: number;
  y: number;
  /** Plain words: "The player start", "Checkpoint 2", "A red team start". */
  label: string;
  /** The modes it is used in. */
  modes: PlayMode[];
}

export interface SafeSpot {
  floor: number;
  x: number;
  y: number;
  /** Cells walked from the spawn to it. */
  steps: number;
}

export interface SpawnVerdict extends SpawnPoint {
  ok: boolean;
  /** Feet height the player would stand at (the floor under them). */
  z: number;
  reasons: { code: string; text: string }[];
  /** For a person: what is wrong and where ("The player start at (5, 3) is not safe. The player would be…"). Empty when ok. */
  why: string;
  /** checkSpawns with suggest: the nearest safe spot, or null when there is none near. */
  safe?: SafeSpot | null;
}

export interface SpawnCheck {
  ok: boolean;
  checked: number;
  all: SpawnVerdict[];
  bad: SpawnVerdict[];
  /** Milliseconds it took (for the performance report). */
  ms: number;
}

export interface SpawnCheckOptions {
  /** The modes to check (default: the modes the map is for, modesOf). */
  modes?: readonly PlayMode[];
  /** Also find the nearest safe spot of each unsafe one. */
  suggest?: boolean;
  /** Only these spawns (thing ids). */
  only?: readonly string[];
  /** A space already built for this level (the gate has one): its cells only, so any mode's will do. */
  space?: Space;
}

const worldMode = (m: PlayMode) => (m === 'campaign' ? 'single' : m);
const clock = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

/** Does the game have this thing in this mode (its "Appears in")? */
const inMode = (t: Thing, m: PlayMode) => appearsInMode(t, worldMode(m));

/** The spawns each mode uses, the way the game picks them (runtime/game.ts collectStarts, checkpoints, teleporters). */
export function spawnPointsOf(level: Level, modes: readonly PlayMode[] = modesOf(level)): SpawnPoint[] {
  const all: { t: Thing; f: number }[] = [];
  level.floors.forEach((fl, f) => fl.things.forEach((t) => KIND[t.type] && all.push({ t, f })));
  const byId = new Map<string, SpawnPoint>();
  const add = (x: { t: Thing; f: number }, m: PlayMode) => {
    const had = byId.get(x.t.id);
    if (had) {
      if (!had.modes.includes(m)) had.modes.push(m);
      return;
    }
    const kind = KIND[x.t.type]!;
    byId.set(x.t.id, { id: x.t.id, type: x.t.type, kind, floor: x.f, x: x.t.x, y: x.t.y, label: labelOf(x.t, kind), modes: [m] });
  };
  for (const m of modes) {
    const here = all.filter((x) => inMode(x.t, m));
    const of = (...types: ThingType[]) => here.filter((x) => types.includes(x.t.type));
    // Only the first player start is used (validate.ts "many-starts").
    const main = here.find((x) => x.t.type === 'player_start');
    let starts: { t: Thing; f: number }[] = [];
    if (m === 'campaign') starts = main ? [main] : [];
    else if (m === 'coop' || m === 'horde') starts = [...(main ? [main] : []), ...of('start_coop')];
    else if (m === 'deathmatch') starts = of('start_dm');
    else if (m === 'team') starts = of('start_red', 'start_blue').length ? of('start_red', 'start_blue') : of('start_dm');
    // Deathmatch and team with no starts of their own: the game uses any start there is.
    if ((m === 'deathmatch' || m === 'team') && !starts.length) starts = [...of('start_coop', 'start_red', 'start_blue'), ...(main ? [main] : [])];
    for (const s of starts) add(s, m);
    if (m === 'campaign' || m === 'coop') for (const c of of('checkpoint')) add(c, m);
    for (const d of of('teleport_dest')) add(d, m);
  }
  return [...byId.values()];
}

function labelOf(t: Thing, kind: SpawnKind): string {
  if (kind === 'checkpoint') {
    const n = storedOrder(t);
    return n ? `Checkpoint ${n}` : NAME.checkpoint;
  }
  return NAME[kind];
}

/** " on Floor 2" when the map has more than one floor. */
export const onFloorText = (level: Level, f: number) => (level.floors.length > 1 ? ` on ${level.floors[f]?.name ?? `floor ${f + 1}`}` : '');
const cellText = (x: number, y: number) => `(${Math.floor(x)}, ${Math.floor(y)})`;

/** The difficulties whose things differ (each checked once), as playable/index.ts does. */
function difficultyGroups(level: Level): Difficulty[] {
  const seen = new Set<string>();
  const out: Difficulty[] = [];
  for (const d of DIFFICULTIES) {
    const sig = level.floors
      .map((fl) =>
        fl.things
          .filter((t) => t.props[d] !== false)
          .map((t) => t.id)
          .join(','),
      )
      .join('|');
    if (seen.has(sig)) continue;
    seen.add(sig);
    out.push(d);
  }
  return out;
}

/** The worlds to check in: one per group of modes whose things are the same, and per difficulty whose things differ. */
function worldsFor(level: Level, modes: readonly PlayMode[], space?: Space): { modes: PlayMode[]; world: SpawnWorld }[] {
  const groups = new Map<string, PlayMode[]>();
  for (const m of modes) {
    // Enemies count in the modes the game has them at the start (alone, co-op): a different world from deathmatch.
    const sig = `${m === 'campaign' || m === 'coop'}|${level.floors
      .map((fl) =>
        fl.things
          .filter((t) => inMode(t, m))
          .map((t) => t.id)
          .join(','),
      )
      .join('|')}`;
    groups.set(sig, [...(groups.get(sig) ?? []), m]);
  }
  const diffs = difficultyGroups(level);
  const built = space ?? null;
  const out: { modes: PlayMode[]; world: SpawnWorld }[] = [];
  let shared: Space | null = built;
  for (const ms of groups.values())
    for (const difficulty of diffs) {
      const world = spawnWorld(level, { mode: worldMode(ms[0]), difficulty, ...(shared ? { space: shared } : {}) });
      shared = world.space;
      out.push({ modes: ms, world });
    }
  return out;
}

/** Validate every spawn the map's modes use, as the game would put a player there. */
export function checkSpawns(level: Level, o: SpawnCheckOptions = {}): SpawnCheck {
  const t0 = clock();
  const modes = o.modes ?? modesOf(level);
  let points = spawnPointsOf(level, modes);
  if (o.only) points = points.filter((p) => o.only!.includes(p.id));
  const worlds = points.length ? worldsFor(level, modes, o.space) : [];
  const all: SpawnVerdict[] = [];
  for (const p of points) {
    let verdict: SpawnVerdict | null = null;
    for (const w of worlds) {
      if (!w.modes.some((m) => p.modes.includes(m))) continue;
      const v = verdictIn(level, w.world, p, !!o.suggest);
      verdict = v;
      // The first world it is unsafe in is the one said.
      if (!v.ok) break;
    }
    all.push(verdict ?? { ...p, ok: true, z: 0, reasons: [], why: '' });
  }
  const bad = all.filter((v) => !v.ok);
  return { ok: !bad.length, checked: all.length, all, bad, ms: clock() - t0 };
}

function verdictIn(level: Level, world: SpawnWorld, p: SpawnPoint, suggest: boolean): SpawnVerdict {
  // Enemies move once play starts: they count only for the starts players are on as the map begins, and a teleporter
  // landing crushes whatever stands on it (the game's rule).
  const startsHere = p.kind !== 'checkpoint' && p.kind !== 'landing';
  const r = validateSpawn(world, { floor: p.floor, x: p.x, y: p.y }, { ignoreThingId: p.id, ignoreEnemies: !startsHere });
  const reasons = r.reasons.map((x) => ({ code: x.code as string, text: x.text }));
  const why = r.ok ? '' : `${p.label} at ${cellText(p.x, p.y)}${onFloorText(level, p.floor)} is not safe. ${reasons.map((x) => x.text).join(' ')}`;
  const v: SpawnVerdict = { ...p, ok: r.ok, z: r.z, reasons, why };
  if (!r.ok && suggest) v.safe = safeSpotIn(level, world, p);
  return v;
}

/** Team starts: a new spot must stay nearer its own team's starts than the other team's (the fair-start rule). */
function teamOf(level: Level, p: SpawnPoint): { own: { x: number; y: number }[]; other: { x: number; y: number }[] } | null {
  if (p.kind !== 'red' && p.kind !== 'blue') return null;
  const own: { x: number; y: number }[] = [];
  const other: { x: number; y: number }[] = [];
  for (const fl of level.floors)
    for (const t of fl.things) {
      if (t.id === p.id || (t.type !== 'start_red' && t.type !== 'start_blue')) continue;
      (KIND[t.type] === p.kind ? own : other).push({ x: t.x, y: t.y });
    }
  // Its own place counts for its side (a lone red start still stays nearer where it was than the blue starts).
  own.push({ x: p.x, y: p.y });
  return { own, other };
}

function safeSpotIn(level: Level, world: SpawnWorld, p: SpawnPoint): SafeSpot | null {
  const startsHere = p.kind !== 'checkpoint' && p.kind !== 'landing';
  const s = findSafeSpot(world, { floor: p.floor, x: p.x, y: p.y }, { ignoreThingId: p.id, ignoreEnemies: !startsHere, team: teamOf(level, p) });
  return s ? { floor: s.floor, x: s.x, y: s.y, steps: s.steps } : null;
}

/** Plain words for a suggestion: "Nearest safe spot: (6, 3), 1 step away." */
export function safeSpotText(level: Level, from: { floor: number }, s: SafeSpot | null | undefined): string {
  if (!s) return 'There is no safe spot near it: move it by hand onto open floor with room around it.';
  return `Nearest safe spot: ${cellText(s.x, s.y)}${s.floor !== from.floor ? onFloorText(level, s.floor) : ''}, ${s.steps} step${s.steps === 1 ? '' : 's'} away.`;
}

/** A spawn moved by repairSpawns: from, to, and why (plain words). */
export interface SpawnMove {
  id: string;
  label: string;
  kind: SpawnKind;
  from: { floor: number; x: number; y: number };
  to: { floor: number; x: number; y: number };
  steps: number;
  why: string;
}

export interface SpawnRepair {
  /** The map with the moves (the very same object when nothing moved). */
  level: Level;
  moved: SpawnMove[];
  /** Unsafe spawns still unsafe after: no safe spot near, or not to be moved (kinds). */
  left: SpawnVerdict[];
  /** The check of the map after the moves. */
  after: SpawnCheck;
}

/**
 * Move each unsafe spawn to its nearest safe spot (never onto another spawn's cell), then check the map again. A move
 * that did not make the spawn safe is taken back. Deterministic. `kinds`: only these kinds move.
 */
export function repairSpawns(level: Level, o: SpawnCheckOptions & { kinds?: readonly SpawnKind[] } = {}): SpawnRepair {
  const before = checkSpawns(level, { ...o, suggest: true });
  const todo = before.bad.filter((v) => !o.kinds || o.kinds.includes(v.kind));
  if (!todo.length) return { level, moved: [], left: before.bad, after: before };
  const cellKey = (f: number, x: number, y: number) => `${f}:${Math.floor(x)}:${Math.floor(y)}`;
  // The cell each spawn stands in: a spawn may move to the middle of its own cell (off a wall it overlaps), never onto
  // another spawn's cell.
  const taken = new Map<string, string>();
  for (const v of before.all) if (!taken.has(cellKey(v.floor, v.x, v.y))) taken.set(cellKey(v.floor, v.x, v.y), v.id);
  let next = level;
  const moved: SpawnMove[] = [];
  for (const v of todo) {
    const s = v.safe;
    if (!s) continue;
    const to = cellKey(s.floor, s.x, s.y);
    const there = taken.get(to);
    if (there !== undefined && there !== v.id) continue;
    if (taken.get(cellKey(v.floor, v.x, v.y)) === v.id) taken.delete(cellKey(v.floor, v.x, v.y));
    taken.set(to, v.id);
    next = moveThing(next, v.id, v.floor, s.floor, s.x, s.y);
    moved.push({
      id: v.id,
      label: v.label,
      kind: v.kind,
      from: { floor: v.floor, x: v.x, y: v.y },
      to: { floor: s.floor, x: s.x, y: s.y },
      steps: s.steps,
      why: v.why,
    });
  }
  if (!moved.length) return { level, moved: [], left: before.bad, after: before };
  const opts = { modes: o.modes, only: o.only, space: o.space ?? undefined };
  let after = checkSpawns(next, opts);
  // Revalidate: a move that did not make it safe is taken back.
  const still = new Set(after.bad.map((b) => b.id));
  const back = moved.filter((m) => still.has(m.id));
  if (back.length) {
    for (const m of back) next = moveThing(next, m.id, m.to.floor, m.from.floor, m.from.x, m.from.y);
    after = checkSpawns(next, opts);
  }
  const kept = moved.filter((m) => !still.has(m.id));
  return { level: kept.length ? next : level, moved: kept, left: after.bad, after };
}

/** The level with one thing moved (to another floor too), keeping its id, angle and properties. */
export function moveThing(level: Level, id: string, from: number, to: number, x: number, y: number): Level {
  const thing = level.floors[from]?.things.find((t) => t.id === id);
  if (!thing || !level.floors[to]) return level;
  const moved: Thing = { ...thing, x, y };
  const floors = level.floors.map((fl: Floor, f) => {
    if (f === from && f === to) return { ...fl, things: fl.things.map((t) => (t.id === id ? moved : t)) };
    if (f === from) return { ...fl, things: fl.things.filter((t) => t.id !== id) };
    if (f === to) return { ...fl, things: [...fl.things, moved] };
    return fl;
  });
  return { ...level, floors };
}

/** The gate's check (gate.ts checkGenerated): every spawn this mode uses, unsafe ones as failures. */
export function spawnFindings(level: Level, mode: PlayMode, space?: Space): Finding[] {
  return checkSpawns(level, { modes: [mode], ...(space ? { space } : {}) }).bad.map((v) => ({
    code: 'spawn-unsafe',
    message: v.why,
    at: { floor: v.floor, x: Math.floor(v.x), y: Math.floor(v.y) },
    things: [v.id],
  }));
}

/** The generator's spawn step and the gate's spawn check are on (tests turn them off to measure maps as made before). */
export const SPAWN_GATE = { on: true };

/** The kinds the generator moves itself: checkpoints keep the checkpoint placer's own rules (numbering, spacing). */
export const GENERATOR_MOVES: readonly SpawnKind[] = ['start', 'coop', 'dm', 'red', 'blue', 'landing'];

/**
 * The generator's repair step, before its gate: unsafe starts and landing spots of a generated map moved to safe spots
 * and checked again. A map whose spawns are all safe comes back as the very same object (so the same map code still
 * makes the same map).
 */
export function repairGeneratedSpawns(level: Level, mode: PlayMode): SpawnRepair {
  if (!SPAWN_GATE.on) return { level, moved: [], left: [], after: { ok: true, checked: 0, all: [], bad: [], ms: 0 } };
  return repairSpawns(level, { modes: [mode], kinds: GENERATOR_MOVES });
}
