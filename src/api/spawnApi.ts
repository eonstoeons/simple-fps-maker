/**
 * SPWN-ED: sfm.checkSpawns, sfm.fixSpawns and sfm.undoSpawnFix (owner spawn spec Phase 9), on the editor's spawn
 * buttons (src/editor/spawnCheck.ts) and the shared spawn validator (src/project/playable/spawnGate.ts on
 * src/runtime/spawnSafety.ts). Checking changes nothing; a fix is one undo step, every move said in Activity and on
 * screen; nothing is moved by a check.
 */
import { flushCheckpointOrder } from '../editor/checkpointOrder';
import { canUndoSpawnFix, fixSpawnsOf, undoSpawnFix as undoFix } from '../editor/spawnCheck';
import { setSpawnMarks } from '../editor/spawnMarks';
import { movedStill, spawnCheckOf } from '../editor/spawnWatch';
import { store } from '../editor/store';
import type { SpawnMove, SpawnVerdict } from '../project/playable/spawnGate';
import type { Level, Project } from '../project/types';
import { bad, didYouMean, failNull, isObject, shown } from './errors';

const noProject = () => failNull('no_project', 'No project is open.', 'Open or make one first: await sfm.newProject("My game", "empty").');

function mapOf(p: Project, mapId: unknown, call: string): Level {
  if (mapId === undefined || mapId === null) {
    const open = p.levels.find((l) => l.id === store.getState().levelId);
    return open ?? bad(`sfm.${call}: no map is open; give a map id from sfm.maps().`);
  }
  if (typeof mapId !== 'string') bad(`sfm.${call}: the map id must be text from sfm.maps(), not ${shown(mapId)}.`);
  return (
    p.levels.find((l) => l.id === mapId) ??
    bad(
      `sfm.${call}: there is no map "${mapId}".${didYouMean(
        mapId as string,
        p.levels.map((l) => l.id),
      )}`,
      'sfm.maps() lists them.',
    )
  );
}

const floorId = (level: Level, f: number) => level.floors[f]?.id ?? '';
const spot = (level: Level, a: { floor: number; x: number; y: number }) => ({ floor: floorId(level, a.floor), x: a.x, y: a.y });

const verdictOut = (level: Level, v: SpawnVerdict) => ({
  id: v.id,
  type: v.type,
  kind: v.kind,
  label: v.label,
  ...spot(level, v),
  modes: [...v.modes],
  ok: v.ok,
  reasons: v.reasons.map((r) => ({ code: r.code, text: r.text })),
  why: v.why,
  safe: v.ok ? null : v.safe ? { ...spot(level, v.safe), steps: v.safe.steps } : null,
});

const moveOut = (level: Level, m: SpawnMove) => ({
  id: m.id,
  label: m.label,
  kind: m.kind,
  from: spot(level, m.from),
  to: spot(level, m.to),
  steps: m.steps,
  why: m.why,
});

export const spawnCalls = {
  /**
   * Check every spawn point of a map (the open map, or mapId) with the game's own collision: the player start, co-op,
   * deathmatch and team starts, checkpoints and teleporter landing spots, in every mode the map is for. Each unsafe one
   * says why in plain words and where the nearest safe spot is. It changes nothing (on the open map, unsafe ones get a
   * red ring).
   */
  checkSpawns(mapId?: string) {
    flushCheckpointOrder();
    const p = store.getState().project;
    if (!p) return noProject();
    const level = mapOf(p, mapId, 'checkSpawns');
    const c = spawnCheckOf(level);
    if (level.id === store.getState().levelId) setSpawnMarks(level.id, new Map(c.bad.map((b) => [b.id, b.why] as const)), movedStill(level));
    return {
      mapId: level.id,
      ok: c.ok,
      checked: c.checked,
      unsafe: c.bad.length,
      ms: +c.ms.toFixed(2),
      spawns: c.all.map((v) => verdictOut(level, v)),
    };
  },
  /**
   * Move each unsafe spawn point of a map (the open map, or mapId) to its nearest safe spot, found by walking over open
   * floor (never through a wall, a door, a window, a secret area or a floor that hurts; team starts stay on their side).
   * One undo step ("Fix spawn points"); every move is said in Activity and on screen. { only: [ids] }: just those.
   */
  fixSpawns(mapId?: string, opts?: { only?: string[] }) {
    flushCheckpointOrder();
    const p = store.getState().project;
    if (!p) return noProject();
    const level = mapOf(p, mapId, 'fixSpawns');
    let only: string[] | undefined;
    if (opts !== undefined) {
      if (!isObject(opts)) bad(`sfm.fixSpawns: the options must be an object like { only: ['thing id'] }, not ${shown(opts)}.`);
      for (const k of Object.keys(opts)) if (k !== 'only') bad(`sfm.fixSpawns: there is no option "${k}". Options: only.`);
      if (opts.only !== undefined) {
        if (!Array.isArray(opts.only) || opts.only.some((x) => typeof x !== 'string'))
          bad(`sfm.fixSpawns: opts.only must be a list of thing ids (text), not ${shown(opts.only)}.`, 'sfm.checkSpawns().spawns gives their ids.');
        only = opts.only;
      }
    }
    const r = fixSpawnsOf(true, only, level.id);
    const after = store.getState().project?.levels.find((l) => l.id === level.id) ?? level;
    if (!r.changed && r.left.length && !r.moved.length)
      return failNull('no_safe_spot', r.said || 'No spawn point could be moved to a safe spot.', 'Move it by hand onto open floor with room around it.');
    return {
      mapId: level.id,
      moved: r.moved.map((m) => moveOut(level, m)),
      left: r.left.map((v) => verdictOut(after, v)),
      said: r.said,
    };
  },
  /** Take the last spawn fix back, when it is the last change (the "Undo spawn fix" button). */
  undoSpawnFix() {
    if (!store.getState().project) return noProject();
    if (!canUndoSpawnFix()) return failNull('not_last', 'The last change was not a spawn fix.', 'sfm.undo() undoes changes one at a time.');
    return undoFix();
  },
};
