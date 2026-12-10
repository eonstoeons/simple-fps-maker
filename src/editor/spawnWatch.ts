/**
 * SPWN-ED (owner spawn spec Phase 9, "Recheck spawns after geometry changes"): the editor checks the open map's spawn
 * points again about 0.4 s after a change that could make one unsafe (walls, floors, heights, doors, windows, lifts,
 * water, floors that hurt, objects and where they stand), never on every frame, and never for a change that only changes
 * looks (a texture, the light). A spawn that was safe and is not any more after an edit is said at once in Activity
 * (with a Show button), and the map rings it red (spawnMarks.ts, render.ts) until it is fixed.
 *
 * One result per map and shape (spawnCheckOf), shared by the Problems panel (problems.ts), the spawn buttons
 * (spawnCheck.ts) and sfm.checkSpawns, so a map is checked once per change whoever asks.
 */
import { checkSpawns, type SpawnCheck } from '../project/playable/spawnGate';
import type { Floor, Level } from '../project/types';
import { setSpawnMarks, spawnMarks } from './spawnMarks';
import { store } from './store';

/** How long after the last change the spawns are checked again. */
export const SPAWN_RECHECK_DELAY = 400;

// ---------------------------------------------------------------- what a spawn's safety depends on

const floorKeys = new WeakMap<Floor, number>();

function mix(h: number, v: number): number {
  return Math.imul(h ^ (v | 0), 16777619) >>> 0;
}

function mixText(h: number, s: string): number {
  for (let i = 0; i < s.length; i++) h = mix(h, s.charCodeAt(i));
  return mix(h, 0x1f);
}

/** A floor's walking shape and objects: not its textures (except the floor's, which can hurt), light or looks. */
function floorKey(f: Floor): number {
  let h = floorKeys.get(f);
  if (h !== undefined) return h;
  h = mixText(2166136261, `${f.id}|${f.elevation}|${f.width}|${f.height}`);
  for (const c of f.cells) {
    h = mixText(h, c.kind);
    if (c.kind !== 'floor') continue;
    h = mixText(h, c.floor);
    h = mix(h, Math.round(c.floorHeight * 64));
    h = mix(h, Math.round(c.ceilingHeight * 64));
    if (c.ceiling) h = mixText(h, c.ceiling);
    if (c.door) h = mixText(h, JSON.stringify(c.door));
    if (c.window) h = mix(h, 1);
    if (c.lift) h = mixText(h, JSON.stringify(c.lift));
    if (c.secret) h = mix(h, 2);
    if (c.hazard) h = mixText(h, c.hazard);
    if (c.water) h = mixText(h, JSON.stringify(c.water));
  }
  for (const t of f.things) h = mixText(h, `${t.id}|${t.type}|${t.x}|${t.y}|${JSON.stringify(t.props)}`);
  floorKeys.set(f, h);
  return h;
}

/** Everything a map's spawn check reads. */
export function spawnKey(level: Level): string {
  return `${level.width}x${level.height}|${JSON.stringify(level.modes ?? null)}|${level.floors.map(floorKey).join(',')}`;
}

const cache = new Map<string, { key: string; check: SpawnCheck }>();

/** The spawn check of a map (with the nearest safe spot of each unsafe one), worked out once per shape. */
export function spawnCheckOf(level: Level): SpawnCheck {
  const key = spawnKey(level);
  const hit = cache.get(level.id);
  if (hit && hit.key === key) return hit.check;
  let check: SpawnCheck;
  try {
    check = checkSpawns(level, { suggest: true });
  } catch (e) {
    // Never silent: the Problems panel says the check could not run (problems.ts), the map is left as it is.
    console.error('Spawn check', e);
    check = { ok: true, checked: 0, all: [], bad: [], ms: 0 };
  }
  cache.set(level.id, { key, check });
  return check;
}

// ---------------------------------------------------------------- watching the open map

/** The unsafe spawns already said, per map (a spawn is said once each time it becomes unsafe). */
const said = new Map<string, Set<string>>();
/** Spawns a fix just moved stay amber until the map changes shape again. */
let movedKey: { levelId: string; key: string } | null = null;
let seen: Level | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;
let started = false;

function schedule(ms = SPAWN_RECHECK_DELAY): void {
  if (timer) clearTimeout(timer);
  timer = setTimeout(run, ms);
}

function onChange(): void {
  const level = store.level;
  if (level === seen) return;
  seen = level;
  // SPWED-2: a map seen for the first time is checked at once, so its spawns as it opens are the baseline. Taken at the
  // first recheck instead (after the delay), an edit made sooner (a quick creator, a script) became part of "as it
  // opens" and a spawn it made unsafe was never said.
  if (level && !said.has(level.id)) said.set(level.id, new Set(spawnCheckOf(level).bad.map((b) => b.id)));
  schedule();
}

/** Check the open map's spawns now: ring the unsafe ones, and say those an edit just made unsafe. */
function run(): void {
  timer = null;
  const level = store.level;
  if (!level) {
    setSpawnMarks(null, new Map(), new Set());
    return;
  }
  const check = spawnCheckOf(level);
  const now = new Set(check.bad.map((b) => b.id));
  const before = said.get(level.id);
  // Only after an edit to this map (not as it opens): a spawn that became unsafe is said once.
  if (before)
    for (const b of check.bad)
      if (!before.has(b.id)) {
        const fl = level.floors[b.floor];
        store.log('warning', `${b.why} This changed with your last edit. "Fix spawn points" (Problems) can move it to a safe spot.`, true, {
          levelId: level.id,
          floorId: fl.id,
          rect: { x: Math.floor(b.x), y: Math.floor(b.y), w: 1, h: 1 },
        });
      }
  said.set(level.id, now);
  const keepMoved = movedKey && movedKey.levelId === level.id && movedKey.key === spawnKey(level);
  if (!keepMoved) movedKey = null;
  setSpawnMarks(level.id, new Map(check.bad.map((b) => [b.id, b.why] as const)), keepMoved ? spawnMarks.moved : new Set());
}

/**
 * SPWED-3: the spawns a fix moved that are still amber (the map has not changed shape since), for a check that
 * re-rings the map: a check changes nothing, so it keeps them amber rather than wiping them.
 */
export function movedStill(level: Level): Set<string> {
  return movedKey && movedKey.levelId === level.id && movedKey.key === spawnKey(level) && spawnMarks.levelId === level.id
    ? new Set(spawnMarks.moved)
    : new Set();
}

/** The spawn buttons: these spawns were just moved (amber rings until the map changes shape). */
export function noteSpawnsMoved(level: Level, ids: readonly string[]): void {
  movedKey = { levelId: level.id, key: spawnKey(level) };
  const check = spawnCheckOf(level);
  said.set(level.id, new Set(check.bad.map((b) => b.id)));
  setSpawnMarks(level.id, new Map(check.bad.map((b) => [b.id, b.why] as const)), new Set(ids));
}

/** Start watching (the editor does at start; tests may). Safe to call again. */
export function startSpawnWatch(): void {
  if (started) return;
  started = true;
  store.subscribe(onChange);
  onChange();
}

/** Check the open map's spawns now rather than after the delay (a button, a script). */
export function flushSpawnWatch(): void {
  if (!started) return;
  seen = store.level;
  if (timer) clearTimeout(timer);
  run();
}
