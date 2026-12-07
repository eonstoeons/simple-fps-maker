/**
 * Releases from one project (spec 1, §8.1–8.4): choose what an exported game includes, keep that choice as a named
 * export preset, and count what is in it.
 *
 * A choice ("selection") is made of stable ids and two groups, never of editor objects:
 * - campaigns, episodes and maps ticked by id;
 * - `horde`: every Horde map, and `arena`: every Deathmatch or Team map (as the project is when exporting).
 *
 * How ticks combine (the "Choose What to Include" tree works the same way):
 * - Ticking something brings what it belongs to: a map in an episode brings that episode, and the episode's campaign,
 *   with only what is ticked inside them (the campaign's title screen, intro and ending come; its other episodes do not).
 * - Ticking inside something narrows it: a ticked campaign with one of its maps ticked keeps only that map (and the
 *   episode it is in). A ticked campaign with nothing ticked inside keeps everything in it.
 * - A map in no episode comes when it is ticked, or through a group.
 *
 * `trimProject` makes the project with only that: what it keeps keeps working (the story, dialogues, documents,
 * pictures and sounds it uses come with it; a "go to" into what was left out finishes the map instead), and nothing
 * refers to what was left out. Exporting with no selection (one click) includes everything, as it always did.
 */
import { makeId } from './ids';
import { parseTarget, targetKey, type Campaign, type Episode, type PlayTarget } from './campaign';
import { usedAssets, usedStory } from './deps';
import { mapTypesOf, MAP_TYPES, type MapType } from './mapTypes';
import { storyActions } from './story';
import type { Level, Project } from './types';

export interface ExportSelection {
  campaigns: string[];
  episodes: string[];
  maps: string[];
  /** Every Horde map. */
  horde: boolean;
  /** Every Deathmatch or Team map. */
  arena: boolean;
}

/** A named export preset, saved in the project (settings.export.presets). */
export interface ExportPreset extends ExportSelection {
  /** Stable id ("pre_…"), kept when the preset is renamed or changed. */
  id: string;
  name: string;
}

export const EMPTY_SELECTION: ExportSelection = { campaigns: [], episodes: [], maps: [], horde: false, arena: false };

export function newPreset(name: string, sel: Partial<ExportSelection> = {}): ExportPreset {
  return { id: makeId('pre'), name, ...EMPTY_SELECTION, ...cleanSelection(sel) };
}

const ids = (v: unknown, max = 500): string[] =>
  Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === 'string' && x.length > 0 && x.length <= 80))].slice(0, max) : [];

function cleanSelection(raw: Partial<Record<keyof ExportSelection, unknown>>): ExportSelection {
  return { campaigns: ids(raw.campaigns), episodes: ids(raw.episodes), maps: ids(raw.maps), horde: raw.horde === true, arena: raw.arena === true };
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Export presets as read from a file (ids that point at deleted content are kept: the preset says so, see presetProblems). */
export function normalizePresets(raw: unknown): ExportPreset[] {
  if (!Array.isArray(raw)) return [];
  const out: ExportPreset[] = [];
  const seen = new Set<string>();
  for (const r of raw.slice(0, 50)) {
    if (!isObj(r)) continue;
    let id = typeof r.id === 'string' && /^[A-Za-z0-9_-]{1,40}$/.test(r.id) ? r.id : makeId('pre');
    if (seen.has(id)) id = makeId('pre');
    seen.add(id);
    const name = typeof r.name === 'string' && r.name.trim() ? r.name.trim().slice(0, 60) : `Preset ${out.length + 1}`;
    out.push({ id, name, ...cleanSelection(r) });
  }
  return out;
}

/** Nothing ticked at all. */
export const selectsNothing = (s: ExportSelection): boolean => !s.campaigns.length && !s.episodes.length && !s.maps.length && !s.horde && !s.arena;

// ---------------------------------------------------------------- groups of maps

export const isHordeMap = (l: Pick<Level, 'modes'>): boolean => mapTypesOf(l).horde;
export const isArenaMap = (l: Pick<Level, 'modes'>): boolean => {
  const t = mapTypesOf(l);
  return t.deathmatch || t.team;
};

// ---------------------------------------------------------------- what a selection includes

export interface Included {
  /** Map ids kept. */
  levels: Set<string>;
  /** Episode id → its maps kept, in order. */
  episodes: Map<string, string[]>;
  /** Campaign id → its episodes kept, in order. */
  campaigns: Map<string, string[]>;
  /** Maps kept only through the Horde or Arena group: the types they keep. */
  groupOnly: Map<string, MapType[]>;
}

export function included(project: Project, sel: ExportSelection): Included {
  const known = new Set(project.levels.map((l) => l.id));
  const epById = new Map(project.episodes.map((e) => [e.id, e]));
  const pickC = new Set(sel.campaigns);
  const pickE = new Set(sel.episodes);
  const pickM = new Set(sel.maps.filter((id) => known.has(id)));
  const levels = new Set<string>();
  const episodes = new Map<string, string[]>();
  const campaigns = new Map<string, string[]>();
  const mapsOf = (e: Episode) => e.levels.filter((id) => known.has(id));
  /** An episode's kept maps: the ticked ones, or all when none of its maps is ticked. */
  const narrowEpisode = (e: Episode): string[] => {
    const ticked = mapsOf(e).filter((id) => pickM.has(id));
    return ticked.length ? ticked : mapsOf(e);
  };
  const keepEpisode = (e: Episode, maps: string[]) => {
    if (!maps.length) return;
    const had = episodes.get(e.id) ?? [];
    const set = new Set([...had, ...maps]);
    episodes.set(
      e.id,
      mapsOf(e).filter((id) => set.has(id)),
    );
    for (const id of maps) levels.add(id);
  };
  const touched = (e: Episode) => pickE.has(e.id) || mapsOf(e).some((id) => pickM.has(id));
  const inCampaign = new Set<string>();
  for (const c of project.campaigns) {
    const eps = c.episodes.map((id) => epById.get(id)).filter((e): e is Episode => !!e);
    eps.forEach((e) => inCampaign.add(e.id));
    const inside = eps.filter(touched);
    if (!pickC.has(c.id) && !inside.length) continue;
    const kept = (inside.length ? inside : eps).filter((e) => narrowEpisode(e).length);
    for (const e of kept) keepEpisode(e, narrowEpisode(e));
    if (kept.length)
      campaigns.set(
        c.id,
        kept.map((e) => e.id),
      );
  }
  // Episodes in no campaign.
  for (const e of project.episodes) if (!inCampaign.has(e.id) && touched(e)) keepEpisode(e, narrowEpisode(e));
  // Maps ticked on their own (in no episode).
  for (const id of pickM) levels.add(id);
  // The groups.
  const groupOnly = new Map<string, MapType[]>();
  for (const l of project.levels) {
    const viaHorde = sel.horde && isHordeMap(l);
    const viaArena = sel.arena && isArenaMap(l);
    if (!viaHorde && !viaArena) continue;
    if (!levels.has(l.id)) {
      const t = mapTypesOf(l);
      groupOnly.set(
        l.id,
        MAP_TYPES.filter((x) => t[x] && ((viaHorde && x === 'horde') || (viaArena && (x === 'deathmatch' || x === 'team')))),
      );
    }
    levels.add(l.id);
  }
  return { levels, episodes, campaigns, groupOnly };
}

// ---------------------------------------------------------------- the trimmed project

export interface Trimmed {
  project: Project;
  /** How much was left out. */
  left: { maps: number; episodes: number; campaigns: number; assets: number; story: number };
}

/** Where the exported game starts (what it plays) in a project trimmed from one whose export played `play`. */
function playIn(p: Project, play: string): string {
  const t = parseTarget(play);
  const ok =
    (t.kind === 'maps' && !p.campaigns.length) ||
    (t.kind === 'campaign' && p.campaigns.some((c) => c.id === t.id)) ||
    (t.kind === 'episode' && p.episodes.some((e) => e.id === t.id) && !p.campaigns.length) ||
    (t.kind === 'map' && p.levels.some((l) => l.id === t.id) && !p.campaigns.length && !p.episodes.length);
  if (ok) return play;
  const next: PlayTarget = p.campaigns.length
    ? { kind: 'campaign', id: p.campaigns[0].id }
    : p.episodes.length
      ? { kind: 'episode', id: p.episodes[0].id }
      : { kind: 'maps' };
  return targetKey(next);
}

/** The project with only what the selection includes (see the top of this file). Everything when nothing is selected. */
export function trimProject(project: Project, sel: ExportSelection | null): Trimmed {
  if (!sel || selectsNothing(sel)) return { project, left: { maps: 0, episodes: 0, campaigns: 0, assets: 0, story: 0 } };
  const inc = included(project, sel);
  const levels = project.levels
    .filter((l) => inc.levels.has(l.id))
    .map((l): Level => {
      const only = inc.groupOnly.get(l.id);
      if (!only) return structuredClone(l);
      // Kept only for Horde or Arena: it is only that in this game (so the other menus stay hidden when they are empty).
      const modes = Object.fromEntries(MAP_TYPES.map((t) => [t, only.includes(t)])) as Level['modes'];
      return { ...structuredClone(l), modes };
    });
  const episodes = project.episodes.filter((e) => inc.episodes.has(e.id)).map((e): Episode => ({ ...structuredClone(e), levels: inc.episodes.get(e.id)! }));
  const campaigns = project.campaigns
    .filter((c) => inc.campaigns.has(c.id))
    .map((c): Campaign => ({ ...structuredClone(c), episodes: inc.campaigns.get(c.id)! }));
  const levelIds = new Set(levels.map((l) => l.id));
  const episodeIds = new Set(episodes.map((e) => e.id));

  // What is kept uses: story items (through dialogues), then pictures and sounds. Game settings refer to some too.
  const settings = structuredClone(project.settings);
  const roots = JSON.stringify([levels, episodes, campaigns, settings]);
  const used = usedStory(project.story, roots);
  const story = {
    sequences: structuredClone(used.sequences),
    documents: structuredClone(used.documents),
    dialogues: structuredClone(used.dialogues),
    speakers: structuredClone(used.speakers),
  };
  // A story item for one episode only that is left out is shared again.
  for (const x of [...story.dialogues, ...story.documents, ...story.sequences]) if (x.scope && !episodeIds.has(x.scope.episode)) delete x.scope;
  // A "go to" into what is left out finishes the map instead (the game goes on to what comes next, or ends).
  const holders = [...levels, ...episodes.flatMap((e) => (e.story ? [{ story: e.story }] : []))];
  for (const a of storyActions(holders, story as Project['story'])) {
    if (a.do !== 'goto') continue;
    const goneEpisode = !!a.episode && !episodeIds.has(a.episode);
    const goneMap = !!a.level && !levelIds.has(a.level);
    if (goneEpisode || (!a.episode && goneMap)) {
      const step = a as unknown as Record<string, unknown>;
      for (const k of Object.keys(step)) delete step[k];
      step.do = 'end';
    } else if (goneMap) a.level = null; // the episode's first map instead
  }
  const assetsText = JSON.stringify([levels, episodes, campaigns, settings, story]);
  const assets = usedAssets(project.assets, assetsText).map((a) => structuredClone(a));

  // Where the game starts.
  if (!levelIds.has(settings.startLevelId)) {
    const first = campaigns[0] ? episodes.find((e) => e.id === campaigns[0].episodes[0])?.levels[0] : undefined;
    settings.startLevelId = first ?? episodes[0]?.levels[0] ?? levels[0]?.id ?? settings.startLevelId;
  }
  const trimmed: Project = { ...project, levels, episodes, campaigns, story, assets, settings };
  trimmed.settings.export = { ...settings.export, play: playIn(trimmed, settings.export.play) };
  // The icon is kept only when it is still one of the pictures (usedAssets keeps it: the settings refer to it).
  const before = project.story;
  return {
    project: trimmed,
    left: {
      maps: project.levels.length - levels.length,
      episodes: project.episodes.length - episodes.length,
      campaigns: project.campaigns.length - campaigns.length,
      assets: project.assets.length - assets.length,
      story:
        before.sequences.length +
        before.documents.length +
        before.dialogues.length -
        (story.sequences.length + story.documents.length + story.dialogues.length),
    },
  };
}

// ---------------------------------------------------------------- presets that point at deleted content

/** What a preset ticks that is no longer in the project, in plain words (empty: nothing). */
export function presetProblems(project: Project, preset: ExportSelection & { name?: string }): string[] {
  const out: string[] = [];
  const name = preset.name ? `The export preset "${preset.name}"` : 'This choice';
  const gone = (list: string[], have: { id: string }[]) => list.filter((id) => !have.some((x) => x.id === id)).length;
  const c = gone(preset.campaigns, project.campaigns);
  const e = gone(preset.episodes, project.episodes);
  const m = gone(preset.maps, project.levels);
  const n = (k: number, one: string) => `${k} ${one}${k === 1 ? '' : 's'}`;
  const parts = [c && n(c, 'campaign'), e && n(e, 'episode'), m && n(m, 'map')].filter((x): x is string => !!x);
  if (parts.length)
    out.push(
      `${name} includes ${parts.join(', ')} that ${c + e + m === 1 ? 'was' : 'were'} deleted, so it may now include more or less than you meant. Choose it under Export, check what it includes, and save it again.`,
    );
  else if (!selectsNothing(preset) && !included(project, preset).levels.size)
    out.push(`${name} includes no maps any more, so there is nothing to export with it.`);
  return out;
}

/** The preset without the ids of deleted content. */
export function withoutDeleted<T extends ExportSelection>(project: Project, preset: T): T {
  const keep = (list: string[], have: { id: string }[]) => list.filter((id) => have.some((x) => x.id === id));
  return {
    ...preset,
    campaigns: keep(preset.campaigns, project.campaigns),
    episodes: keep(preset.episodes, project.episodes),
    maps: keep(preset.maps, project.levels),
  };
}

// ---------------------------------------------------------------- the export summary

export interface ExportSummary {
  campaigns: number;
  episodes: number;
  /** Maps by what they are for (a map of two types counts in both). */
  campaignMaps: number;
  coopMaps: number;
  hordeMaps: number;
  deathmatchMaps: number;
  teamMaps: number;
  /** Every map, each once whatever its types. */
  uniqueMaps: number;
  /** Own pictures and sounds. */
  assets: number;
}

/**
 * What an exported game holds. Campaign maps are the maps the single-player game plays: those in the campaigns'
 * episodes, or (with no episodes) every Campaign map; co-op maps are the Campaign or Co-op maps the co-op menus offer.
 */
export function exportSummary(project: Project): ExportSummary {
  const t = project.levels.map((l) => ({ l, t: mapTypesOf(l) }));
  const inEpisode = new Set(project.episodes.flatMap((e) => e.levels));
  const campaignMaps = project.episodes.length ? t.filter((x) => inEpisode.has(x.l.id)).length : t.filter((x) => x.t.campaign).length;
  return {
    campaigns: project.campaigns.length,
    episodes: project.episodes.length,
    campaignMaps,
    coopMaps: t.filter((x) => x.t.coop).length,
    hordeMaps: t.filter((x) => x.t.horde).length,
    deathmatchMaps: t.filter((x) => x.t.deathmatch).length,
    teamMaps: t.filter((x) => x.t.team).length,
    uniqueMaps: project.levels.length,
    assets: project.assets.length,
  };
}
