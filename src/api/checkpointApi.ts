/**
 * CKGEN: sfm.placeCheckpoints, sfm.checkCheckpoints, sfm.renumberCheckpoints and sfm.fixCheckpoints (owner checkpoint
 * spec Part 9), on src/project/checkpointgen. Changes are one undo step each; a hand-made map is changed only by
 * these calls (never by a check), and fixCheckpoints moves or removes one only when asked to.
 */
import { replaceLevel, store } from '../editor/store';
import { modesOf } from '../project/playable/project';
import { flushCheckpointOrder } from '../editor/checkpointOrder';
import {
  CHECKPOINT_DENSITIES,
  checkpointOrder,
  checkCheckpoints as runCheck,
  fixCheckpoints as runFix,
  isDensity,
  placeCheckpoints as runPlace,
  type CheckpointFinding,
  type CheckpointMode,
} from '../project/checkpointgen';
import { checkpointsOf } from '../project/checkpoints';
import type { Level, Project } from '../project/types';
import { bad, didYouMean, failNull, isObject, shown } from './errors';

/** A map without the "numbers as I set them" mark: numbered by the player's path (Block 7). */
const byPath = (l: Level): Level => {
  const { checkpointNumbers: _m, ...rest } = l;
  void _m;
  return rest;
};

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

/** The mode a map's checkpoints are for: Campaign (or Co-op when only that); null for deathmatch, team or horde maps. */
function modeOf(level: Level): CheckpointMode | null {
  const m = modesOf(level);
  return m.includes('campaign') ? 'campaign' : m.includes('coop') ? 'coop' : null;
}

function options(raw: unknown, call: string, keys: readonly string[]): Record<string, unknown> {
  if (raw === undefined) return {};
  if (!isObject(raw)) bad(`sfm.${call}: the options must be an object like { ${keys[0]}: … }, not ${shown(raw)}.`);
  const o = raw as Record<string, unknown>;
  for (const k of Object.keys(o)) if (!keys.includes(k)) bad(`sfm.${call}: there is no option "${k}".${didYouMean(k, [...keys])} Options: ${keys.join(', ')}.`);
  return o;
}

const plain = (level: Level, f: CheckpointFinding) => ({
  rule: f.rule,
  severity: f.severity,
  message: f.message,
  ...(f.thing ? { id: f.thing, n: f.n } : {}),
  ...(f.x !== undefined ? { at: { floor: level.floors[f.floor ?? 0]?.id ?? '', x: f.x, y: f.y } } : {}),
  fix: f.fix,
  ...(f.suggestion ? { suggestion: f.suggestion } : {}),
});

const listOf = (level: Level) =>
  checkpointsOf(level).map((c) => ({
    id: c.thing.id,
    n: c.n,
    floor: level.floors[c.floor].id,
    x: Math.floor(c.thing.x),
    y: Math.floor(c.thing.y),
    angle: c.thing.angle,
  }));

export const checkpointCalls = {
  /**
   * Place checkpoints on a campaign or co-op map's way to the exit (the open map, or mapId), by the same rules as
   * the generator: after keys, locked doors, switches, drops and fights, before the boss, never in fights, doorways,
   * hazards, side rooms or next to the start or exit, each facing the way on, numbered in the order they are reached.
   * Checkpoints already there stay where they are; new ones fill the gaps, and all are numbered along the way. One
   * undo step.
   */
  placeCheckpoints(mapId?: string, opts?: { density?: 'off' | 'few' | 'normal' | 'many' }) {
    flushCheckpointOrder();
    const p = store.getState().project;
    if (!p) return noProject();
    const o = options(opts, 'placeCheckpoints', ['density']);
    if (o.density !== undefined && !isDensity(o.density))
      bad(
        `sfm.placeCheckpoints: density ${shown(o.density)} is not one: ${CHECKPOINT_DENSITIES.join(', ')}.`,
        "Use { density: 'normal' } (or 'off', 'few', 'many').",
      );
    const level = mapOf(p, mapId, 'placeCheckpoints');
    const mode = modeOf(level);
    if (!mode)
      return failNull(
        'not_here',
        'Checkpoints are only for Campaign and Co-op maps; this map is for Deathmatch, Team or Horde.',
        'sfm.setMapTypes(mapId, { campaign: true }) makes it a Campaign map.',
      );
    const r = runPlace(level, { mode, story: p.story, density: (o.density as 'off' | 'few' | 'normal' | 'many' | undefined) ?? 'normal' });
    if (
      (r.placed.length || r.renumbered || level.checkpointNumbers) &&
      !store.edit('Place checkpoints', (proj) => replaceLevel(proj, level.id, () => byPath(r.level)))
    )
      return failNull('failed', 'The map could not be changed now.', 'Try again in a moment.');
    return {
      mapId: level.id,
      placed: r.placed.map((c) => ({ id: c.id, n: c.n, floor: level.floors[c.floor].id, x: c.x, y: c.y, angle: c.angle, reason: c.reason })),
      order: listOf(r.level).map((c) => ({ id: c.id, n: c.n })),
      target: r.target,
      skipped: r.skipped.map((s) => s.reason),
      warnings: r.warnings,
    };
  },
  /**
   * Check a map's checkpoints (the open map, or mapId): reachable, the exit still reachable after coming back to each,
   * numbered along the way, not reachable before the progress they come after, on the main way, in safe spots,
   * facing the way on, not bunched up. It changes nothing.
   */
  checkCheckpoints(mapId?: string) {
    flushCheckpointOrder();
    const p = store.getState().project;
    if (!p) return noProject();
    const level = mapOf(p, mapId, 'checkCheckpoints');
    const mode = modeOf(level);
    const n = checkpointsOf(level).length;
    if (!mode)
      return {
        mapId: level.id,
        ok: true,
        safe: true,
        checked: n,
        passed: [],
        failed: [],
        warnings: n
          ? [{ rule: 'mode', severity: 'warning', message: 'This map is for Deathmatch, Team or Horde: its checkpoints are never used there.', fix: null }]
          : [],
        suggestions: [],
      };
    const r = runCheck(level, { mode, story: p.story });
    const all = [...r.failed, ...r.warnings];
    const path = checkpointOrder(level, { mode, story: p.story });
    return {
      mapId: level.id,
      ok: r.ok && !r.warnings.length && path.ok && !path.warnings.length,
      numbering: {
        byPath: level.checkpointNumbers !== 'manual',
        ok: path.ok,
        ...(path.ok ? {} : { why: `Checkpoint order needs fixing: ${path.why}` }),
        order: path.order.map((c) => ({ id: c.id, n: c.n, was: c.was, place: c.place })),
        warnings: path.warnings,
      },
      safe: r.safe,
      checked: r.checked,
      passed: r.passed,
      failed: r.failed.map((f) => plain(level, f)),
      warnings: r.warnings.map((f) => plain(level, f)),
      suggestions: [...new Set(all.map((f) => f.suggestion).filter((s): s is string => !!s))],
    };
  },
  /**
   * Number a map's checkpoints in the order the player reaches them (nothing moves; the rule the editor numbers by
   * live). A map whose numbers were set by hand goes back to path order. One undo step.
   */
  renumberCheckpoints(mapId?: string) {
    flushCheckpointOrder();
    const p = store.getState().project;
    if (!p) return noProject();
    const level = mapOf(p, mapId, 'renumberCheckpoints');
    const mode = modeOf(level);
    if (!mode)
      return failNull('not_here', 'Checkpoints are only for Campaign and Co-op maps.', 'sfm.setMapTypes(mapId, { campaign: true }) makes it a Campaign map.');
    const r = checkpointOrder(level, { mode, story: p.story });
    if (
      (r.changed || level.checkpointNumbers) &&
      !store.edit('Renumber checkpoints by player progression', (proj) => replaceLevel(proj, level.id, () => byPath(r.level)))
    )
      return failNull('failed', 'The map could not be changed now.', 'Try again in a moment.');
    return {
      mapId: level.id,
      ok: r.ok,
      changed: r.changed,
      order: listOf(r.level).map((c) => ({ id: c.id, n: c.n })),
      notes: r.ok ? r.warnings : [`Checkpoint order needs fixing: ${r.why}`],
    };
  },
  /**
   * Fix a map's checkpoint problems (one undo step): turns one facing a wall, renumbers along the way; with
   * { move: true } moves one in a bad spot to the nearest safe one, with { remove: true } removes one with no safe spot
   * left. Hand-made checkpoints are only moved or removed when asked.
   */
  fixCheckpoints(mapId?: string, opts?: { move?: boolean; remove?: boolean }) {
    flushCheckpointOrder();
    const p = store.getState().project;
    if (!p) return noProject();
    const o = options(opts, 'fixCheckpoints', ['move', 'remove']);
    for (const k of ['move', 'remove'] as const)
      if (o[k] !== undefined && typeof o[k] !== 'boolean') bad(`sfm.fixCheckpoints: ${k} must be true or false, not ${shown(o[k])}.`);
    const level = mapOf(p, mapId, 'fixCheckpoints');
    const mode = modeOf(level);
    if (!mode)
      return failNull('not_here', 'Checkpoints are only for Campaign and Co-op maps.', 'sfm.setMapTypes(mapId, { campaign: true }) makes it a Campaign map.');
    const r = runFix(level, { mode, story: p.story, move: o.move === true, remove: o.remove === true });
    if (r.done.length && !store.edit('Fix checkpoint problems', (proj) => replaceLevel(proj, level.id, () => r.level)))
      return failNull('failed', 'The map could not be changed now.', 'Try again in a moment.');
    return {
      mapId: level.id,
      fixed: r.done,
      left: [...r.report.failed, ...r.report.warnings].map((f) => f.message),
      safe: r.report.safe,
    };
  },
};
