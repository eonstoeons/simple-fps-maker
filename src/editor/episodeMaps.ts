/**
 * Putting maps in episodes from the editor (the Maps panel and the episode window), with the rule of spec 1 §4.3:
 * only Campaign maps go into episodes. Adding another map asks first, with a button that also makes it a Campaign
 * map and then adds it; nothing changes a map's types without that click.
 */
import { mapTypesOf, setMapTypes } from '../project/mapTypes';
import type { Project } from '../project/types';
import { store } from './store';

/** The words of the question, as the spec gives them. */
export const NOT_CAMPAIGN = 'This map is not currently marked as a Campaign map.';
export const ALSO_CAMPAIGN = 'Also make this a Campaign map';

/** The project with an episode's maps set to `ids`, and every map in `makeCampaign` made a Campaign map too. */
export function withEpisodeMaps(p: Project, episodeId: string, ids: string[], makeCampaign: string[] = []): Project {
  const camp = new Set(makeCampaign);
  return {
    ...p,
    levels: camp.size ? p.levels.map((l) => (camp.has(l.id) ? setMapTypes(l, { campaign: true }) : l)) : p.levels,
    episodes: p.episodes.map((e) => (e.id === episodeId ? { ...e, levels: ids } : e)),
  };
}

/**
 * Set an episode's maps (an add, a reorder, a removal). When it adds maps that are not Campaign maps, the owner is
 * asked first; "Also make this a Campaign map" does both in one undo step. Returns true when it changed at once.
 */
export function setEpisodeMaps(episodeId: string, ids: string[], label = 'Change the maps of the episode'): boolean {
  const p = store.getState().project;
  const ep = p?.episodes.find((e) => e.id === episodeId);
  if (!p || !ep) return false;
  const added = ids.filter((id) => !ep.levels.includes(id));
  const notCampaign = added.filter((id) => {
    const l = p.levels.find((x) => x.id === id);
    return l && !mapTypesOf(l).campaign;
  });
  if (!notCampaign.length) return store.edit(label, (q) => withEpisodeMaps(q, episodeId, ids));
  const names = notCampaign.map((id) => `"${p.levels.find((l) => l.id === id)!.name}"`).join(', ');
  store.openDialog({
    kind: 'confirm',
    title: `Add ${names} to ${ep.name}?`,
    message: `${notCampaign.length === 1 ? NOT_CAMPAIGN : NOT_CAMPAIGN.replace('This map is', `${names} are`).replace('a Campaign map', 'Campaign maps')} Only Campaign maps can be in an episode.`,
    confirmLabel: ALSO_CAMPAIGN,
    onConfirm: () => {
      store.closeDialog();
      store.edit(`${ALSO_CAMPAIGN} and add it`, (q) => withEpisodeMaps(q, episodeId, ids, notCampaign));
    },
  });
  return false;
}

/** Add one map to an episode (at the end, or at `at`). */
export function addMapToEpisode(episodeId: string, levelId: string, at?: number): boolean {
  const ep = store.getState().project?.episodes.find((e) => e.id === episodeId);
  if (!ep || ep.levels.includes(levelId)) return false;
  const ids = [...ep.levels];
  ids.splice(at ?? ids.length, 0, levelId);
  return setEpisodeMaps(episodeId, ids, 'Add map to episode');
}

/** Take a map out of an episode (the map itself stays). */
export function removeMapFromEpisode(episodeId: string, levelId: string): boolean {
  const ep = store.getState().project?.episodes.find((e) => e.id === episodeId);
  if (!ep || !ep.levels.includes(levelId)) return false;
  return setEpisodeMaps(
    episodeId,
    ep.levels.filter((x) => x !== levelId),
    'Take map out of episode',
  );
}

/** Move a map up (-1) or down (1) in an episode's play order. */
export function moveMapInEpisode(episodeId: string, levelId: string, delta: number): boolean {
  const ep = store.getState().project?.episodes.find((e) => e.id === episodeId);
  const i = ep?.levels.indexOf(levelId) ?? -1;
  const j = i + delta;
  if (!ep || i < 0 || j < 0 || j >= ep.levels.length) return false;
  const ids = [...ep.levels];
  [ids[i], ids[j]] = [ids[j], ids[i]];
  return setEpisodeMaps(episodeId, ids, 'Change the order of the episode');
}
