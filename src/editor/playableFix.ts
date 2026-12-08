/**
 * PROG: the editor's "Check and fix map", "Check whole campaign" and the Problems panel's "Fix it" for what the
 * playability check finds (src/project/playable). A fix is one undo step and always says what it did, or why it
 * couldn't; a map is never changed unless the creator pressed one of these.
 */
import { checkPlayable } from '../project/playable';
import { checkCampaign, checkMapIn, modesOf } from '../project/playable/project';
import { repairMap, repairOne } from '../project/playable/repair';
import type { Level } from '../project/types';
import type { Problem } from '../project/validate';
import { replaceLevel, store } from './store';

function modeOf(level: Level) {
  return modesOf(level).find((m) => m === 'campaign' || m === 'coop') ?? null;
}

/** Check the open map in each mode it is for and say whether it can be finished (it changes nothing). */
export function checkOpenMap(): string {
  const p = store.getState().project;
  const level = store.level;
  if (!p || !level) return '';
  const modes = checkMapIn(p, level.id);
  if (!modes.length) {
    const said = 'Nothing to check yet: this map has no player start (or starts for another mode). The Problems list says what it needs.';
    store.log('info', said, true);
    return said;
  }
  const bad = modes.filter((m) => !m.ok);
  if (!bad.length && modes.some((m) => !m.finishable)) {
    const said = "The checker couldn't prove this map can be finished: it has too many switches and story steps to follow. Play it through to be sure.";
    store.log('warning', said, true);
    return said;
  }
  if (!bad.length) {
    const advice = modes.reduce((n, m) => n + m.warnings.length, 0);
    const said = `This map can be finished on every difficulty.${advice ? ` ${advice} piece${advice === 1 ? '' : 's'} of advice in the Problems list.` : ''}`;
    store.log('success', said, true);
    return said;
  }
  for (const m of bad) for (const f of m.failures) store.log('warning', `${MODE_NAME[m.mode] ?? m.mode}: ${f.message}`);
  const n = bad.reduce((k, m) => k + m.failures.length, 0);
  const said = `This map can't be finished yet: ${bad[0].failures[0]?.message ?? 'see Activity.'}${n > 1 ? ` (${n} problems, in Activity.)` : ''} "Check and fix map" can repair most of them.`;
  store.log('warning', said, true);
  return said;
}

const MODE_NAME: Record<string, string> = { campaign: 'Campaign', coop: 'Co-op', deathmatch: 'Deathmatch', team: 'Team', horde: 'Horde' };

/** Check the open map and repair what stops it being finished (one undo step). Returns what it said. */
export function checkAndFixMap(): string {
  const p = store.getState().project;
  const level = store.level;
  if (!p || !level) return '';
  const mode = modeOf(level);
  if (!mode) {
    const said = 'This map is only for Deathmatch, Team or Horde: the Problems list checks it for those.';
    store.log('info', said, true);
    return said;
  }
  const r = repairMap(level, { mode, story: p.story, jump: p.settings.allowJump, runSpeed: p.settings.player.runSpeed });
  if (!r.done.length && r.result.ok && !r.result.finishable) {
    const said =
      "Nothing the fixer can repair, but the checker couldn't prove this map can be finished (too many switches and story steps to follow). Play it through to be sure.";
    store.log('warning', said, true);
    return said;
  }
  if (!r.done.length) {
    const said = r.result.ok
      ? `Nothing to fix: this map can be finished on every difficulty.${r.result.warnings.length ? ` ${r.result.warnings.length} piece${r.result.warnings.length === 1 ? '' : 's'} of advice in the Problems list.` : ''}`
      : `This map can't be finished, and it isn't something the fixer can repair: ${r.result.failures[0].message}`;
    store.log(r.result.ok ? 'success' : 'warning', said, true);
    return said;
  }
  if (!store.edit('Check and fix map', (proj) => replaceLevel(proj, level.id, () => r.level))) return '';
  for (const d of r.done) store.log('success', d);
  const left = r.result.failures;
  const said =
    !left.length && !r.result.finishable
      ? `Fixed ${r.done.length} thing${r.done.length === 1 ? '' : 's'} (see Activity), but the checker couldn't prove the map can be finished now: play it through to be sure. Ctrl+Z undoes it.`
      : left.length
        ? `Fixed ${r.done.length} thing${r.done.length === 1 ? '' : 's'}; still to fix by hand: ${left[0].message} Ctrl+Z undoes the fixes.`
        : `Fixed ${r.done.length} thing${r.done.length === 1 ? '' : 's'} (see Activity): the map can be finished now. Ctrl+Z undoes it.`;
  store.log(left.length ? 'warning' : 'success', said, true);
  return said;
}

/** Check every map of the first campaign (or the episodes, or the start map) and say which can't be finished. */
export function checkWholeCampaign(): string {
  const p = store.getState().project;
  if (!p) return '';
  const r = checkCampaign(p, undefined, {});
  const n = r.maps.length;
  if (r.ok && r.unproven.length) {
    for (const line of r.unproven) store.log('warning', line);
    const said = `No campaign map is stuck for sure, but ${r.unproven.length} of ${n} couldn't be proven finishable (see Activity): play ${r.unproven.length === 1 ? 'it' : 'them'} through to be sure.`;
    store.log('warning', said, true);
    return said;
  }
  if (r.ok) {
    const said = `All ${n} campaign map${n === 1 ? '' : 's'} can be finished.`;
    store.log('success', said, true);
    return said;
  }
  for (const line of r.problems) store.log('warning', line);
  const said = `${r.problems.length} of ${n} campaign map${n === 1 ? '' : 's'} can't be finished (see Activity). Open one and press "Check and fix map".`;
  store.log('warning', said, true);
  return said;
}

/** The Problems panel's "Fix it" for a playability problem (id "play-<code>:…"): one undo step, or null and a reason. */
export function fixPlayProblem(prob: Problem): string | null {
  const p = store.getState().project;
  const level = store.level;
  if (!p || !level || prob.levelId !== level.id) return null;
  const mode = modeOf(level);
  if (!mode) return null;
  const opts = { mode, story: p.story, jump: p.settings.allowJump, runSpeed: p.settings.player.runSpeed };
  const r = checkPlayable(level, opts);
  const code = prob.id.slice(5).split(':')[0];
  const floor = level.floors.find((f) => f.id === prob.floorId);
  const fi = floor ? level.floors.indexOf(floor) : -1;
  const f = [...r.failures, ...r.warnings].find(
    (x) => x.code === code && (!prob.at || (x.at && x.at.floor === fi && x.at.x === prob.at.x && x.at.y === prob.at.y)),
  );
  if (!f) {
    store.log('info', 'That problem is not there any more.', true);
    return null;
  }
  const fixed = repairOne(level, f, opts);
  if (!fixed) {
    store.log('info', `This one needs fixing by hand: ${prob.hint ?? f.message}`, true);
    return null;
  }
  if (!store.edit('Fix map problem', (proj) => replaceLevel(proj, level.id, () => fixed.level))) return null;
  store.log('success', `${fixed.said} Ctrl+Z undoes it.`, true);
  return fixed.said;
}
