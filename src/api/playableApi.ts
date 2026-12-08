/**
 * PROG: sfm.checkMap, sfm.fixMap and sfm.checkCampaign: can a map (or every map of a campaign) be finished, and
 * repair what stops it (src/project/playable). Hand-made maps get the creator's rules: advice stays advice, and
 * jumping counts when the game allows it. sfm.fixMap changes the map in one undo step, and says what it did.
 */
import { replaceLevel, store } from '../editor/store';
import type { Finding } from '../project/playable';
import { checkCampaign as campaignCheck, checkMapIn, modesOf } from '../project/playable/project';
import { repairMap } from '../project/playable/repair';
import type { Level, Project } from '../project/types';
import { bad, didYouMean, failNull, shown } from './errors';

const noProject = () => failNull('no_project', 'No project is open.', 'Open or make one first: await sfm.newProject("My game", "empty").');

const plain = (f: Finding) => ({ code: f.code, message: f.message, ...(f.at ? { at: { floor: f.at.floor, x: f.at.x, y: f.at.y } } : {}) });

/** The map a call is about: the one given by id, or the open one. */
function mapOf(p: Project, mapId: unknown, call: string): Level {
  if (mapId === undefined) {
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

export const playableCalls = {
  /**
   * Can this map be finished? Checks the map (the open one, or mapId) in each mode it is for, on every difficulty:
   * keys, switches, doors, story events, solid objects, drops with no way back. ok false: it can't be finished
   * (failures say why, in plain words, with where); warnings are advice.
   */
  checkMap(mapId?: string) {
    const p = store.getState().project;
    if (!p) return noProject();
    const level = mapOf(p, mapId, 'checkMap');
    const modes = checkMapIn(p, level.id);
    return {
      mapId: level.id,
      name: level.name,
      ok: modes.every((m) => m.ok),
      finishable: modes.every((m) => m.finishable),
      modes: modes.map((m) => ({ mode: m.mode, ok: m.ok, finishable: m.finishable, failures: m.failures.map(plain), warnings: m.warnings.map(plain) })),
    };
  },
  /**
   * Check the map and repair what stops it being finished (one undo step): moves a key to before its door, puts in a
   * switch for a door that has none, takes away a solid object in the way, adds a teleporter out of a pit with no way
   * back… `fixed` says what was done; `left` is what it couldn't fix. Nothing changes when there is nothing to fix.
   */
  fixMap(mapId?: string) {
    const p = store.getState().project;
    if (!p) return noProject();
    const level = mapOf(p, mapId, 'fixMap');
    const mode = modesOf(level).find((m) => m === 'campaign' || m === 'coop') ?? modesOf(level)[0];
    if (!mode) return { mapId: level.id, ok: true, finishable: true, fixed: [], left: [] };
    const r = repairMap(level, { mode, story: p.story, jump: p.settings.allowJump });
    if (r.done.length && !store.edit('Check and fix map', (proj) => replaceLevel(proj, level.id, () => r.level)))
      return failNull('failed', 'The map could not be changed now.', 'Try again in a moment.');
    return { mapId: level.id, ok: r.result.ok, finishable: r.result.finishable, fixed: r.done, left: r.result.failures.map((f) => f.message) };
  },
  /** Every map of a campaign (the first, or campaignId), in order, as it is played: ok false names each map that can't be finished. */
  checkCampaign(campaignId?: string) {
    const p = store.getState().project;
    if (!p) return noProject();
    if (campaignId !== undefined && !p.campaigns.some((c) => c.id === campaignId))
      bad(
        `sfm.checkCampaign: there is no campaign "${shown(campaignId)}".${
          typeof campaignId === 'string'
            ? didYouMean(
                campaignId,
                p.campaigns.map((c) => c.id),
              )
            : ''
        }`,
      );
    const r = campaignCheck(p, campaignId);
    return {
      ok: r.ok,
      maps: r.maps.map((m) => ({ mapId: m.levelId, name: m.name, mode: m.mode, ok: m.ok, failures: m.failures.map(plain) })),
      problems: r.problems,
      unproven: r.unproven,
    };
  },
};
