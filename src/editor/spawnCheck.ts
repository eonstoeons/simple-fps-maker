/**
 * SPWN-ED (owner spawn spec Phase 9, editor controls): the Problems panel's spawn buttons and the sfm calls behind them.
 *
 *   Check spawn points   every place a player can appear on the open map (the player start, co-op, deathmatch and
 *                        team starts, checkpoints, teleporter landing spots), checked with the game's own collision
 *                        (spawnGate.ts on runtime/spawnSafety.ts); the unsafe ones ringed red on the map, each said in
 *                        Activity with why and the nearest safe spot, and a Show button. It changes nothing.
 *   Fix spawn points     moves each unsafe one to its nearest safe spot, only after asking (the moves are listed
 *                        first), as one undo step; each move is said in Activity, and the moved ones ringed amber.
 *   Undo spawn fix       takes the last spawn fix back (the same as Ctrl+Z right after it).
 *
 * A spawn point placed by hand is never moved without the creator seeing it and being able to undo it.
 */
import { onFloorText, repairSpawns, safeSpotText, type SpawnCheck, type SpawnMove, type SpawnVerdict } from '../project/playable/spawnGate';
import type { Level } from '../project/types';
import type { Problem } from '../project/validate';
import { movedStill, noteSpawnsMoved, spawnCheckOf } from './spawnWatch';
import { setSpawnMarks } from './spawnMarks';
import { replaceLevel, store } from './store';

/** The undo step a spawn fix makes (Undo spawn fix looks for it). */
export const SPAWN_FIX_LABEL = 'Fix spawn points';

const cell = (x: number, y: number) => `(${Math.floor(x)}, ${Math.floor(y)})`;

const areaOf = (level: Level, v: { floor: number; x: number; y: number }) => ({
  levelId: level.id,
  floorId: level.floors[v.floor]?.id ?? level.floors[0].id,
  rect: { x: Math.floor(v.x), y: Math.floor(v.y), w: 1, h: 1 },
});

/** "The player start at (5, 3) is not safe. … Nearest safe spot: (6, 3), 1 step away." */
export function spawnAdvice(level: Level, v: SpawnVerdict): string {
  return `${v.why} ${safeSpotText(level, v, v.safe)}`;
}

/** How serious: a start that could trap is an error; a floor that hurts, deep water, a checkpoint or a landing spot is advice. */
export function spawnSeverity(v: SpawnVerdict): 'error' | 'warning' {
  if (v.kind === 'checkpoint' || v.kind === 'landing') return 'warning';
  return v.reasons.every((r) => r.code === 'hazard' || r.code === 'deep_water') ? 'warning' : 'error';
}

/**
 * The unsafe spawn points of a map as Problems panel entries (id "spawn-unsafe:<thing id>"), for problems.ts and
 * sfm.problems(). `taken`: problems already found; a place another check already names is not named again.
 */
export function spawnProblems(level: Level, taken: readonly Problem[]): Problem[] {
  const check = spawnCheckOf(level);
  const named = new Set(
    taken
      .filter((p) => p.at && p.severity !== 'info' && /^(start-in-wall|start-low|thing-in-wall|play-start-blocked|play-spawn-blocked)/.test(p.id))
      .map((p) => `${p.floorId}:${p.at!.x}:${p.at!.y}`),
  );
  const out: Problem[] = [];
  for (const v of check.bad) {
    const fl = level.floors[v.floor];
    if (!fl) continue;
    const at = { x: Math.floor(v.x), y: Math.floor(v.y) };
    if (named.has(`${fl.id}:${at.x}:${at.y}`)) continue;
    out.push({
      id: `spawn-unsafe:${v.id}`,
      levelId: level.id,
      floorId: fl.id,
      severity: spawnSeverity(v),
      message: v.why,
      hint: `${safeSpotText(level, v, v.safe)} "Fix it" moves it there (Ctrl+Z undoes it).`,
      at,
      cells: [at.y * fl.width + at.x],
    });
  }
  return out;
}

/** What a check said, as plain sentences in Activity (each with a Show button). */
function logBad(level: Level, bad: readonly SpawnVerdict[]): void {
  for (const v of bad) store.log(spawnSeverity(v), spawnAdvice(level, v), false, areaOf(level, v));
}

function summary(check: SpawnCheck): string {
  const n = check.checked;
  if (!n) return 'This map has no spawn points to check yet: place a player start (P) first.';
  if (check.ok)
    return `All ${n} spawn point${n === 1 ? ' is' : 's are'} safe: room to stand, solid floor, head room and a way to walk off, by the game's own collision.`;
  const b = check.bad.length;
  return `${b} of ${n} spawn point${n === 1 ? ' is' : 's are'} not safe (red rings on the map; see Activity). ${check.bad[0].why} "Fix spawn points" can move ${b === 1 ? 'it' : 'them'} to the nearest safe spot.`;
}

/** "Check spawn points": check every spawn point of the open map. It changes nothing. Returns what it said. */
export function checkSpawnPoints(): string {
  const level = store.level;
  if (!level) return '';
  const check = spawnCheckOf(level);
  setSpawnMarks(level.id, new Map(check.bad.map((b) => [b.id, b.why] as const)), movedStill(level));
  logBad(level, check.bad);
  const said = summary(check);
  store.log(check.ok ? 'success' : 'warning', said, true);
  return said;
}

function moveWords(level: Level, m: SpawnMove): string {
  const label = m.label.charAt(0).toUpperCase() + m.label.slice(1);
  return `${label}: from ${cell(m.from.x, m.from.y)}${onFloorText(level, m.from.floor)} to ${cell(m.to.x, m.to.y)}${m.to.floor !== m.from.floor ? onFloorText(level, m.to.floor) : ''} (${m.steps} step${m.steps === 1 ? '' : 's'})`;
}

/** The result of a spawn fix, for sfm.fixSpawns. */
export interface SpawnFixDone {
  said: string;
  moved: SpawnMove[];
  left: SpawnVerdict[];
  /** The map changed (one undo step). */
  changed: boolean;
}

/**
 * "Fix spawn points": move each unsafe spawn point of a map (the open one, or `levelId`) to its nearest safe spot, as
 * one undo step, after asking (`sure`: already asked, as a script or a problem's "Fix it" does). `only`: just these
 * spawns. Every move is said in Activity (with a Show button) and the summary on screen, scripts included.
 */
export function fixSpawnsOf(sure: boolean, only?: readonly string[], levelId?: string): SpawnFixDone {
  const level = levelId ? (store.getState().project?.levels.find((l) => l.id === levelId) ?? null) : store.level;
  if (!level) return { said: '', moved: [], left: [], changed: false };
  const rep = repairSpawns(level, { suggest: true, ...(only ? { only } : {}) });
  if (!rep.moved.length) {
    const said = rep.left.length
      ? `No spawn point could be moved by itself: ${rep.left[0].why} ${safeSpotText(level, rep.left[0], null)}`
      : only
        ? 'That spawn point is safe now: nothing to move.'
        : 'All spawn points are already safe: nothing to move.';
    store.log(rep.left.length ? 'warning' : 'success', said, true);
    return { said, moved: [], left: rep.left, changed: false };
  }
  const n = rep.moved.length;
  if (!sure) {
    const list = rep.moved.slice(0, 4).map((m) => moveWords(level, m));
    const more = n > 4 ? ` And ${n - 4} more.` : '';
    store.openDialog({
      kind: 'confirm',
      title: n === 1 ? 'Move a spawn point?' : `Move ${n} spawn points?`,
      message: `${n === 1 ? 'This spawn point is' : 'These spawn points are'} not safe, so a player could be stuck or hurt there. Move ${n === 1 ? 'it' : 'them'} to the nearest safe spot? ${list.join('. ')}.${more} Ctrl+Z (or "Undo spawn fix") puts ${n === 1 ? 'it' : 'them'} back.`,
      confirmLabel: n === 1 ? 'Move it' : 'Move them',
      onConfirm: () => {
        store.closeDialog();
        fixSpawnsOf(true, only, levelId);
      },
    });
    return { said: 'asked', moved: [], left: rep.left, changed: false };
  }
  if (!store.edit(SPAWN_FIX_LABEL, (proj) => replaceLevel(proj, level.id, () => rep.level), level.id)) {
    const said = 'The spawn points could not be moved right now (another change is in progress). Try again in a moment.';
    store.log('warning', said, true);
    return { said, moved: [], left: rep.left, changed: false };
  }
  for (const m of rep.moved) {
    const was = m.why.replace(/^.*? is not safe\. (.)/, (_x: string, c: string) => `It was not safe: ${c.toLowerCase()}`);
    store.log('success', `Moved ${moveWords(level, m).replace(/^./, (c) => c.toLowerCase())}. ${was}`, false, areaOf(level, m.to));
  }
  for (const v of rep.left) store.log(spawnSeverity(v), spawnAdvice(level, v), false, areaOf(level, v));
  const after = store.getState().project?.levels.find((l) => l.id === level.id);
  if (after && after.id === store.getState().levelId)
    noteSpawnsMoved(
      after,
      rep.moved.map((m) => m.id),
    );
  const said = `Moved ${n} spawn point${n === 1 ? '' : 's'} to safe spots (amber rings; see Activity): ${moveWords(level, rep.moved[0])}${n > 1 ? ', and more' : ''}.${rep.left.length ? ` ${rep.left.length} still need moving by hand: ${rep.left[0].why}` : ''} Ctrl+Z or "Undo spawn fix" puts ${n === 1 ? 'it' : 'them'} back.`;
  // Said on screen even when a script did it (store.announce is never hushed): a spawn point is never moved silently.
  store.announce(rep.left.length ? 'warning' : 'success', said);
  return { said, moved: rep.moved, left: rep.left, changed: true };
}

/** The "Fix spawn points" button: asks first. Returns what it said ('asked' while the question is open). */
export function fixSpawnPoints(sure = false, only?: readonly string[]): string {
  return fixSpawnsOf(sure, only).said;
}

/** A spawn problem's "Fix it" (fixes.ts): that one spawn point moved to the safe spot its problem names. Null: nothing moved (said why). */
export function fixSpawnProblem(id: string): string | null {
  const r = fixSpawnsOf(true, [id]);
  return r.changed ? r.said : null;
}

/** Is the last change on the undo list a spawn fix (so "Undo spawn fix" can take it back)? */
export function canUndoSpawnFix(): boolean {
  return store.getState().past.at(-1)?.label === SPAWN_FIX_LABEL;
}

/** "Undo spawn fix": take the last spawn fix back, when it is the last change. Returns what it said. */
export function undoSpawnFix(): string {
  if (!canUndoSpawnFix()) {
    const said = 'The last change was not a spawn fix, so there is no spawn fix to undo here. Ctrl+Z undoes changes one at a time.';
    store.log('info', said, true);
    return said;
  }
  store.undo();
  const level = store.level;
  if (level) setSpawnMarks(level.id, new Map(spawnCheckOf(level).bad.map((b) => [b.id, b.why] as const)), new Set());
  const said = 'Put the spawn points back where they were before the fix.';
  store.log('success', said, true);
  return said;
}
