/**
 * CKGEN: generated checkpoints (owner spec Parts 5-9). One module, used by every generator path, the editor and the
 * script API; it extends the existing Checkpoint object (checkpoints.ts numbering, the game's own activation and
 * respawn) and never adds a second checkpoint system.
 *
 *   placeCheckpoints(level, { mode, story, density })   place them on the main way (place.ts)
 *   checkCheckpoints(level, { mode, story })            the checkpoint rules (check.ts)
 *   fixCheckpoints / renumberByPath                      the editor's fixes
 *   placeGenerated(level, …)                             generator paths: place, check, fix, report
 *   settleCheckpoints(level, …)                          generator paths that change a map after generateMap (story)
 *   checkpointRoute(level, …)                            the main way and what each checkpoint saves (bot tests)
 */
import { checkpointsOf } from '../checkpoints';
import { doorState, KEY_COLORS } from '../playable/solve';
import type { Level } from '../types';
import { analyse, nodeOfSpot, within, type AnalyseOptions, type AreaHint, type MilestoneKind } from './analyse';
import { checkCheckpoints, settleCheckpoints, type CheckpointReport } from './check';
import { placeCheckpoints, type CrowdedSpot, type PlaceOptions, type PlacedCheckpoint } from './place';
import type { CheckpointDensity } from './density';

export * from './density';
export { analyse, foeCrowds, type AreaHint, type CheckpointMode } from './analyse';
export { clearlyEvener, placeCheckpoints, type CrowdedSpot, type PlaceOptions, type PlaceResult, type PlacedCheckpoint } from './place';
export { BRANCH, checkpointOrder, type CheckpointOrder, type OrderedCheckpoint, type OrderOptions } from './order';
export {
  checkCheckpoints,
  fixCheckpoints,
  renumberByPath,
  settleCheckpoints,
  RULE_WORDS,
  type CheckpointFinding,
  type CheckpointReport,
  type CheckpointRule,
  type FixResult,
} from './check';

export interface GeneratedCheckpoints {
  level: Level;
  placed: PlacedCheckpoint[];
  /** Checks passed with no checkpoint problem left (false: the map must not be handed out). */
  ok: boolean;
  report: CheckpointReport;
  /** Plain notes: fewer than aimed for and why, fixes made. */
  notes: string[];
  /**
   * The spec's "at least one before any boss": true when the handed-out map has a checkpoint on the way to its boss
   * (within 60 steps before it, outside the arena), false when it has a boss and none, null when it has no boss (or
   * checkpoints are off). The generator may try another variation on false.
   */
  beforeBoss: boolean | null;
  /** How many were aimed for (DQA-30). */
  target?: number;
  /**
   * The gaps along the main way, in route steps: from the start to the first checkpoint, between each two, and from the
   * last to the exit (QA2-6's measure; absent when the way cannot be followed).
   */
  gaps?: number[];
  /** With `room` on (PlaceOptions.room): spots on the main way only enemies crowd, where one is still wanted (DQA-30). */
  crowded?: CrowdedSpot[];
}

/** Whether the map has a checkpoint just before its first boss on the main way (null: no boss, or no route). */
export function checkpointBeforeBoss(an: ReturnType<typeof analyse>, level: Level): boolean | null {
  const boss = an.ok ? an.milestones.find((m) => m.kind === 'boss') : undefined;
  if (!boss) return null;
  return checkpointsOf(level).some((c) => {
    const node = nodeOfSpot(an.nav, c.floor, c.thing.x, c.thing.y);
    const i = node >= 0 && an.reached[node] ? an.nearIdx[node] : -1;
    return i >= boss.index - 60 && i < boss.index;
  });
}

/**
 * Generator paths: checkpoints for a finished campaign or co-op map (after the final layout, before the final gate).
 * Deathmatch, team and horde never get any (the caller passes only campaign and co-op). Adds only checkpoint things:
 * no wall or other object moves, and the walking graph is the same (checkpoints are not solid).
 */
export function placeGenerated(level: Level, o: PlaceOptions & { density: CheckpointDensity }): GeneratedCheckpoints {
  if (o.density === 'off') return { level, placed: [], ok: true, report: checkCheckpoints(level, { ...o, generated: true }), notes: [], beforeBoss: null };
  const an = analyse(level, o);
  const res = placeCheckpoints(level, { ...o, analysis: an });
  const notes = [...res.warnings, ...res.skipped.map((s) => s.reason)];
  // (DQA-30: what was aimed for, the gaps, and with `room` on the spots only enemies crowd.)
  const extra = (lv: Level) => ({ target: res.target, ...(an.ok ? { gaps: routeGaps(an, lv) } : {}), ...(res.crowded ? { crowded: res.crowded } : {}) });
  const first = checkCheckpoints(res.level, { ...o, generated: true, analysis: an });
  if (first.ok)
    return { level: res.level, placed: res.placed, ok: true, report: first, notes, beforeBoss: checkpointBeforeBoss(an, res.level), ...extra(res.level) };
  const fixed = settleCheckpoints(res.level, { ...o, generated: true });
  const ids = new Set(checkpointsOf(fixed.level).map((c) => c.thing.id));
  return {
    level: fixed.level,
    placed: res.placed.filter((p) => ids.has(p.id)),
    ok: fixed.ok,
    report: fixed.report,
    notes: [...notes, ...fixed.done],
    beforeBoss: checkpointBeforeBoss(an, fixed.level),
    ...extra(fixed.level),
  };
}

/** The gaps along the main way in route steps: start, each checkpoint on it (by its nearest step), exit (QA2-6). */
export function routeGaps(an: ReturnType<typeof analyse>, level: Level): number[] {
  const L = an.route.length;
  if (!an.ok || !L) return [];
  const at = checkpointsOf(level)
    .map((c) => {
      const node = nodeOfSpot(an.nav, c.floor, c.thing.x, c.thing.y);
      return node >= 0 ? an.nearIdx[node] : -1;
    })
    .filter((i) => i >= 0);
  const marks = [0, ...at, L - 1].sort((a, b) => a - b);
  return marks.slice(1).map((m, k) => m - marks[k]);
}

/** The generator's areas as a hint (plan.areas and built.owner), for floor 0. */
export function areaHint(owner: Int16Array, width: number, areas: readonly { role: string; main: boolean; zone: number }[]): AreaHint {
  return { owner, width, areas: areas.map((a) => ({ role: a.role, main: a.main, zone: a.zone })) };
}

/** What a checkpoint saves, in the game's terms (Game.state()): keys held, doors open "floor:x:y", levers on, story events done. */
export interface SavedState {
  keys: string[];
  doors: string[];
  levers: string[];
  events: string[];
}

export interface CheckpointRoute {
  /** The main way, cell by cell. */
  route: { floor: number; x: number; y: number }[];
  checkpoints: {
    id: string;
    n: number;
    floor: number;
    x: number;
    y: number;
    /** Its place on the main way (-1: off it). */
    routeIndex: number;
    /** What playing the main way has when it gets there. */
    saves: SavedState;
    /** The least a player can have on arriving there by any way (what a respawn is checked against). */
    least: { keys: string[]; events: string[] };
  }[];
  /** Progress points on the main way, in order. */
  progress: { routeIndex: number; kind: MilestoneKind; label: string }[];
}

/**
 * The main way and each checkpoint's saved progress, for the bot death test. Null (with the reason) when the map
 * cannot be followed (no start, not finishable, or too complex for the solver: unproven).
 */
export function checkpointRoute(level: Level, o: AnalyseOptions = {}): CheckpointRoute | { route: null; reason: string } {
  const an = analyse(level, o);
  if (!an.ok) return { route: null, reason: an.why };
  const m = an.model;
  const stateWords = (c: number, upTo: number): SavedState => {
    const doors = new Set<string>();
    for (let i = 0; i <= upTo && i < an.route.length; i++) {
      const k = m.doorOfNode[an.route[i].node];
      if (k >= 0 && doorState(m, an.route[i].state, k) === 'open') doors.add(m.doors[k].id);
    }
    return {
      keys: KEY_COLORS.filter((_, i) => c & (1 << i)),
      doors: [...doors],
      levers: m.switches.filter((s) => s.bit >= 0 && c & (1 << s.bit)).map((s) => s.thing.id),
      events: m.events.filter((e) => e.bit >= 0 && c & (1 << e.bit)).map((e) => e.id),
    };
  };
  const list = checkpointsOf(level).map((c) => {
    const x = Math.floor(c.thing.x);
    const y = Math.floor(c.thing.y);
    const node = nodeOfSpot(an.nav, c.floor, x, y);
    const i = node >= 0 ? an.nearIdx[node] : -1;
    const need = node >= 0 && an.reached[node] ? an.need[node] : 0;
    return {
      id: c.thing.id,
      n: c.n,
      floor: c.floor,
      x,
      y,
      routeIndex: i,
      saves: i >= 0 ? stateWords(an.route[i].state, i) : { keys: [], doors: [], levers: [], events: [] },
      least: { keys: KEY_COLORS.filter((_, b) => need & (1 << b)), events: m.events.filter((e) => e.bit >= 0 && within(1 << e.bit, need)).map((e) => e.id) },
    };
  });
  return {
    route: an.route.map((s) => ({ floor: s.floor, x: s.x, y: s.y })),
    checkpoints: list,
    progress: an.milestones.map((x) => ({ routeIndex: x.index, kind: x.kind, label: x.label })),
  };
}
