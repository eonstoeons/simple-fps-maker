/**
 * CKGEN: the editor's checkpoint buttons (owner checkpoint spec Part 8 and Block 7): "Place checkpoints for me",
 * "Renumber checkpoints by player progression", "Check checkpoint order" and "Fix checkpoint problems". Each change is
 * one undo step and says what it did; checking changes nothing; fixing asks before it moves or removes a checkpoint.
 * The last check's problem checkpoints are kept (by id) so the map can ring them (render.ts).
 */
import { checkCheckpoints, checkpointOrder, fixCheckpoints, placeCheckpoints, type CheckpointDensity, type CheckpointFinding } from '../project/checkpointgen';
import { flushCheckpointOrder } from './checkpointOrder';
import { checkpointMarks } from './checkpointMarks';
import { checkpointsOf } from '../project/checkpoints';
import { modesOf } from '../project/playable/project';
import type { Level } from '../project/types';
import { replaceLevel, store } from './store';

function modeOf(level: Level): 'campaign' | 'coop' | null {
  const m = modesOf(level);
  return m.includes('campaign') ? 'campaign' : m.includes('coop') ? 'coop' : null;
}

const VERSUS = 'Checkpoints are only for Campaign and Co-op maps: this map is for Deathmatch, Team or Horde, which bring players back their own way.';

function ready(): { level: Level; mode: 'campaign' | 'coop'; story: NonNullable<ReturnType<typeof store.getState>['project']>['story'] } | null {
  flushCheckpointOrder();
  const p = store.getState().project;
  const level = store.level;
  if (!p || !level) return null;
  const mode = modeOf(level);
  if (!mode) {
    store.log('info', VERSUS, true);
    return null;
  }
  return { level, mode, story: p.story };
}

function mark(failed: CheckpointFinding[], warnings: CheckpointFinding[]): void {
  checkpointMarks.bad = new Set(failed.map((f) => f.thing).filter((x): x is string => !!x));
  checkpointMarks.warn = new Set(warnings.map((f) => f.thing).filter((x): x is string => !!x));
}

/** Place checkpoints on the open map between the start and the exit, along the way through. Returns what it said. */
export function placeCheckpointsForMe(density: CheckpointDensity = 'normal'): string {
  const r0 = ready();
  if (!r0) return '';
  const { level, mode, story } = r0;
  const r = placeCheckpoints(level, { mode, story, density });
  if (!r.placed.length && !r.renumbered) {
    const said =
      r.warnings[0] ??
      r.skipped[0]?.reason ??
      (density === 'off' ? 'Checkpoints are set to Off: nothing placed.' : 'No new checkpoints were needed: the map has enough for its size.');
    store.log(r.warnings.length || r.skipped.length ? 'warning' : 'info', said, true);
    return said;
  }
  // Placed and numbered by the player's path: a map whose numbers were typed goes back to path order.
  const { checkpointNumbers: _manual, ...byPath } = r.level;
  void _manual;
  if (!store.edit('Place checkpoints for me', (proj) => replaceLevel(proj, level.id, () => byPath))) return '';
  for (const c of r.placed) store.log('success', `Checkpoint ${c.n} at (${c.x}, ${c.y}): ${c.reason}.`);
  for (const w of [...r.warnings, ...r.skipped.map((s) => s.reason)]) store.log('warning', w);
  mark([], []);
  const said = `Placed ${r.placed.length} checkpoint${r.placed.length === 1 ? '' : 's'} on the way to the exit${r.renumbered ? ` and renumbered ${r.renumbered}` : ''} (see Activity). Ctrl+Z undoes it.`;
  store.log('success', said, true);
  return said;
}

/**
 * "Renumber checkpoints by player progression" (and "Number by the player's path again"): the numbers the player meets
 * them in, by checkpointOrder, the rule the live numbering uses; a map whose numbers were typed goes back to path order.
 * Nothing moves. One undo step.
 */
export function renumberCheckpointsByPath(): string {
  const r0 = ready();
  if (!r0) return '';
  const { level, mode, story } = r0;
  const manual = level.checkpointNumbers === 'manual';
  if (checkpointsOf(level).length < 2 && !manual) {
    const said = 'Renumbering needs two or more checkpoints on this map.';
    store.log('info', said, true);
    return said;
  }
  const r = checkpointOrder(level, { mode, story });
  for (const w of r.warnings) store.log('warning', w);
  const { checkpointNumbers: _m, ...auto } = r.ok ? r.level : level;
  void _m;
  if (!r.changed && !manual) {
    const said = r.ok ? 'The checkpoints are already numbered in the order the player reaches them.' : `Checkpoint order needs fixing: ${r.why}`;
    store.log(r.ok ? 'success' : 'warning', said, true);
    return said;
  }
  if (!store.edit('Renumber checkpoints by player progression', (proj) => replaceLevel(proj, level.id, () => auto))) return '';
  const said = !r.ok
    ? `The numbers now follow the player's path again, once the map has one: checkpoint order needs fixing: ${r.why}`
    : r.changed
      ? `Renumbered ${r.changed} checkpoint${r.changed === 1 ? '' : 's'} so the numbers go up in the order the player reaches them. Ctrl+Z undoes it.`
      : "The numbers follow the player's path again (they already did).";
  store.log(r.ok ? 'success' : 'warning', said, true);
  return said;
}

/** "Check checkpoint order": the order and every checkpoint rule, in plain words (it changes nothing). */
export function checkCheckpointsNow(): string {
  const r0 = ready();
  if (!r0) return '';
  const { level, mode, story } = r0;
  if (!checkpointsOf(level).length) {
    const said = 'This map has no checkpoints. "Place checkpoints for me" puts some on the way to the exit.';
    store.log('info', said, true);
    return said;
  }
  const r = checkCheckpoints(level, { mode, story });
  mark(r.failed, r.warnings);
  // The order (Block 7): no way through to number them by, side branches, unreachable ones, numbers typed by hand.
  const path = checkpointOrder(level, { mode, story });
  const notes = [
    ...(path.ok ? path.warnings : [`Checkpoint order needs fixing: ${path.why}`]),
    ...(level.checkpointNumbers === 'manual'
      ? ['This map keeps checkpoint numbers as you set them: "Renumber checkpoints by player progression" numbers them by the way through again.']
      : []),
  ];
  for (const w of notes) store.log('warning', w);
  for (const f of r.failed) store.log('error', f.message);
  for (const f of r.warnings) store.log('warning', f.message);
  const n = r.failed.length + r.warnings.length;
  if (!n && notes.length) {
    const said = `${notes[0]}${notes.length > 1 ? ` (${notes.length} notes, in Activity.)` : ''}`;
    store.log('warning', said, true);
    return said;
  }
  const said = !n
    ? `All ${r.checked} checkpoint${r.checked === 1 ? '' : 's'} passed: reachable, in order, safe to come back to, and facing the way on.`
    : `${r.failed.length ? `${r.failed[0].message}` : r.warnings[0].message}${n > 1 ? ` (${n} problems, in Activity; problem checkpoints have a red ring.)` : ''} "Fix checkpoint problems" can fix most of them.`;
  store.log(r.failed.length ? 'error' : n ? 'warning' : 'success', said, true);
  return said;
}

/**
 * Fix the open map's checkpoint problems: turning and renumbering at once; moving or removing a checkpoint only
 * after asking (`sure`: already asked, as a script or test does).
 */
export function fixCheckpointProblems(sure = false): string {
  const r0 = ready();
  if (!r0) return '';
  const { level, mode, story } = r0;
  const first = checkCheckpoints(level, { mode, story });
  const all = [...first.failed, ...first.warnings];
  if (!all.length) return checkCheckpointsNow();
  const destructive = all.some((f) => f.fix === 'move' || f.fix === 'remove');
  if (destructive && !sure) {
    store.openDialog({
      kind: 'confirm',
      title: 'Move checkpoints?',
      message: `${all.length === 1 ? 'A checkpoint is' : 'Some checkpoints are'} in a bad spot (${all.find((f) => f.fix === 'move' || f.fix === 'remove')!.message}) Move ${all.length === 1 ? 'it' : 'them'} to the nearest safe spot? One that has no safe spot nearby is removed. Ctrl+Z undoes it.`,
      confirmLabel: 'Move them',
      onConfirm: () => {
        store.closeDialog();
        fixCheckpointProblems(true);
      },
      altLabel: 'Only turn and renumber',
      onAlt: () => {
        store.closeDialog();
        apply(level, fixCheckpoints(level, { mode, story }));
      },
    });
    return 'asked';
  }
  return apply(level, fixCheckpoints(level, { mode, story, move: true, remove: true }));
}

function apply(level: Level, r: ReturnType<typeof fixCheckpoints>): string {
  if (!r.done.length) {
    const said = `Nothing could be fixed by itself: ${[...r.report.failed, ...r.report.warnings][0]?.message ?? 'see Activity.'}`;
    store.log('warning', said, true);
    return said;
  }
  if (!store.edit('Fix checkpoint problems', (proj) => replaceLevel(proj, level.id, () => r.level))) return '';
  for (const d of r.done) store.log('success', d);
  mark(r.report.failed, r.report.warnings);
  const left = r.report.failed.length + r.report.warnings.length;
  const said = `Fixed ${r.done.length} thing${r.done.length === 1 ? '' : 's'} (see Activity).${left ? ` ${left} left: ${[...r.report.failed, ...r.report.warnings][0].message}` : ''} Ctrl+Z undoes it.`;
  store.log(left ? 'warning' : 'success', said, true);
  return said;
}

/**
 * "Check map" and "Check and fix map" (owner checkpoint spec Part 7): the map's checkpoint findings too, in Activity,
 * as advice (a hand-made map's checkpoints are only reported there, never changed). Returns how many there were.
 */
export function logCheckpointFindings(): number {
  flushCheckpointOrder();
  const p = store.getState().project;
  const level = store.level;
  if (!p || !level || !checkpointsOf(level).length) return 0;
  const mode = modeOf(level);
  if (!mode) return 0;
  const r = checkCheckpoints(level, { mode, story: p.story });
  const path = checkpointOrder(level, { mode, story: p.story });
  const lines = [...(path.ok ? path.warnings : [`Checkpoint order needs fixing: ${path.why}`]), ...[...r.failed, ...r.warnings].map((f) => f.message)];
  mark(r.failed, r.warnings);
  for (const l of lines) store.log('warning', l);
  if (lines.length)
    store.log(
      'warning',
      `${lines.length} checkpoint note${lines.length === 1 ? '' : 's'} (see Activity). "Fix checkpoint problems" (a checkpoint's Properties) can fix most.`,
    );
  return lines.length;
}
