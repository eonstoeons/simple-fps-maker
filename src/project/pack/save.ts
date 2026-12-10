/**
 * Game packs in a project (Project.packs): the default options, and reading packs back from a file. Light (no
 * generator code), so normalize.ts can use it. A pack whose parts are broken is dropped; maps, episodes and the
 * campaign that are gone are forgotten (the rest of the pack stays).
 */
import type { Difficulty } from '../types';
import { MAP_TYPES, type MapType } from '../mapTypes';
import { isDensity } from '../checkpointgen/density';
import { normalizeBrief } from '../request/types';
import {
  PACK_EXPORT_CHOICES,
  PACK_LAYOUTS,
  PACK_MAX_CAMPAIGN,
  PACK_MAX_EACH,
  PACK_THEME_MODES,
  type GamePack,
  type PackMap,
  type PackMapCheck,
  type PackOptions,
  type PackValidation,
  PACK_TUNE_NUMBERS,
  PACK_TUNE_WORDS,
  type PackTune,
} from './types';

const DIFFS: readonly Difficulty[] = ['easy', 'medium', 'hard', 'insane'];
const SIZES = ['small', 'medium', 'large'] as const;
const MAX_PACKS = 20;

export const DEFAULT_PACK_OPTIONS: PackOptions = {
  title: 'My Game',
  description: '',
  cover: null,
  seed: 'PACK',
  theme: 'zombie',
  theme2: null,
  themeMode: 'one',
  campaign: { enabled: true, count: 5, story: true, layout: 'straightforward', difficulty: 'medium', coop: true },
  size: 'small',
  horde: 2,
  hordeDifficulty: 'medium',
  hordeWaves: 10,
  deathmatch: 2,
  team: 0,
  music: true,
  export: 'full',
  selected: [],
};

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown, max = 200, d = '') => (typeof v === 'string' ? v.slice(0, max) : d);
const oneOf = <T extends string>(v: unknown, list: readonly T[], d: T): T => (list.includes(v as T) ? (v as T) : d);
const count = (v: unknown, max: number, d: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(max, Math.round(v))) : d);
const bool = (v: unknown, d: boolean) => (typeof v === 'boolean' ? v : d);
const ids = (v: unknown, max = 500) =>
  Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === 'string' && x.length > 0 && x.length <= 80))].slice(0, max) : [];
const text = (v: unknown, max = 300) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').map((x) => x.slice(0, max)) : []);

/** Options from anywhere (the window, a script, a file): every field there and in range. */
export function normalizePackOptions(raw: unknown): PackOptions {
  const r = isObj(raw) ? raw : {};
  const d = DEFAULT_PACK_OPTIONS;
  const c = isObj(r.campaign) ? r.campaign : {};
  return {
    title: str(r.title, 80).trim() || d.title,
    description: str(r.description, 300),
    cover: typeof r.cover === 'string' && r.cover ? r.cover.slice(0, 80) : null,
    seed: str(r.seed, 40).trim() || d.seed,
    theme: str(r.theme, 40) || d.theme,
    theme2: typeof r.theme2 === 'string' && r.theme2 ? r.theme2.slice(0, 40) : null,
    themeMode: oneOf(r.themeMode, PACK_THEME_MODES, d.themeMode),
    campaign: {
      enabled: bool(c.enabled, d.campaign.enabled),
      count: Math.max(1, count(c.count, PACK_MAX_CAMPAIGN, d.campaign.count)),
      story: bool(c.story, d.campaign.story),
      layout: oneOf(c.layout, PACK_LAYOUTS, d.campaign.layout),
      // CKGEN: only written when not Normal, so packs saved before read back the same.
      ...(isDensity(c.checkpoints) && c.checkpoints !== 'normal' ? { checkpoints: c.checkpoints } : {}),
      difficulty: oneOf(c.difficulty, DIFFS, d.campaign.difficulty),
      coop: bool(c.coop, d.campaign.coop),
    },
    size: oneOf(r.size, SIZES, d.size),
    horde: count(r.horde, PACK_MAX_EACH, d.horde),
    hordeDifficulty: oneOf(r.hordeDifficulty, DIFFS, d.hordeDifficulty),
    hordeWaves: count(r.hordeWaves, 99, d.hordeWaves),
    deathmatch: count(r.deathmatch, PACK_MAX_EACH, d.deathmatch),
    team: count(r.team, PACK_MAX_EACH, d.team),
    music: bool(r.music, d.music),
    export: oneOf(r.export, PACK_EXPORT_CHOICES, d.export),
    selected: ids(r.selected),
    // DESC: only written when a description asked for something, so packs saved before read back the same.
    ...(() => {
      const brief = normalizeBrief(r.brief);
      return brief ? { brief } : {};
    })(),
    ...(() => {
      const t = isObj(r.tune) ? r.tune : {};
      const tune: PackTune = {};
      for (const k of PACK_TUNE_NUMBERS) if (typeof t[k] === 'number' && Number.isFinite(t[k])) tune[k] = Math.max(0, Math.min(1, t[k] as number));
      for (const k of PACK_TUNE_WORDS) if (typeof t[k] === 'string' && t[k]) tune[k] = (t[k] as string).slice(0, 30);
      return Object.keys(tune).length ? { tune } : {};
    })(),
  };
}

function packMaps(raw: unknown): PackMap[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter(isObj)
    .filter((m) => typeof m.levelId === 'string' && m.levelId)
    .slice(0, PACK_MAX_EACH * 2)
    .map((m) => ({ levelId: str(m.levelId, 80), theme: str(m.theme, 40), place: str(m.place, 120), code: str(m.code, 20) }));
}

function validation(raw: unknown): PackValidation {
  const r = isObj(raw) ? raw : {};
  const maps: PackMapCheck[] = Array.isArray(r.maps)
    ? r.maps
        .filter(isObj)
        .filter((m) => typeof m.levelId === 'string')
        .slice(0, 200)
        .map((m) => ({ levelId: str(m.levelId, 80), mode: oneOf(m.mode, MAP_TYPES, 'campaign'), ok: m.ok === true, problems: text(m.problems).slice(0, 40) }))
    : [];
  return {
    ok: r.ok === true,
    at: typeof r.at === 'number' && Number.isFinite(r.at) ? r.at : 0,
    summary: str(r.summary, 300),
    maps,
    problems: text(r.problems).slice(0, 60),
    leftOut: text(r.leftOut).slice(0, 60),
  };
}

function modes(raw: unknown): Record<MapType, boolean> {
  const r = isObj(raw) ? raw : {};
  return Object.fromEntries(MAP_TYPES.map((t) => [t, r[t] === true])) as Record<MapType, boolean>;
}

/** Packs read back from a file; undefined when there are none (as in older projects). */
export function normalizePacks(raw: unknown): GamePack[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: GamePack[] = [];
  const seen = new Set<string>();
  for (const r of raw) {
    if (!isObj(r)) continue;
    const id = str(r.id, 80);
    if (!id || seen.has(id)) continue;
    const options = normalizePackOptions(r.options);
    const th = isObj(r.theme) ? r.theme : {};
    const c = isObj(r.campaign) ? r.campaign : null;
    const music: Record<string, string | null> = {};
    if (isObj(r.music))
      for (const [k, v] of Object.entries(r.music).slice(0, 200)) if (k.length <= 80) music[k] = typeof v === 'string' && v ? v.slice(0, 80) : null;
    const ex = isObj(r.export) ? r.export : {};
    out.push({
      id,
      version: 1,
      title: str(r.title, 80) || options.title,
      description: str(r.description, 300),
      cover: typeof r.cover === 'string' && r.cover ? r.cover.slice(0, 80) : null,
      seed: str(r.seed, 40) || options.seed,
      createdAt: typeof r.createdAt === 'number' && Number.isFinite(r.createdAt) ? r.createdAt : 0,
      theme: {
        mode: oneOf(th.mode, PACK_THEME_MODES, options.themeMode),
        primary: str(th.primary, 40) || options.theme,
        secondary: typeof th.secondary === 'string' ? th.secondary.slice(0, 40) : null,
      },
      campaign:
        c && typeof c.campaignId === 'string'
          ? {
              campaignId: str(c.campaignId, 80),
              planId: str(c.planId, 80),
              episodes: ids(c.episodes),
              levels: ids(c.levels),
              story: bool(c.story, true),
              layout: oneOf(c.layout, PACK_LAYOUTS, 'straightforward'),
              ...(isDensity(c.checkpoints) && c.checkpoints !== 'normal' ? { checkpoints: c.checkpoints } : {}),
              difficulty: oneOf(c.difficulty, DIFFS, 'medium'),
              coop: bool(c.coop, false),
            }
          : null,
      horde: packMaps(r.horde),
      deathmatch: packMaps(r.deathmatch),
      team: packMaps(r.team),
      music,
      assets: ids(r.assets),
      modes: modes(r.modes),
      export: { choice: oneOf(ex.choice, PACK_EXPORT_CHOICES, options.export), presets: ids(ex.presets, 20) },
      validation: validation(r.validation),
      options,
    });
    seen.add(id);
    if (out.length >= MAX_PACKS) break;
  }
  return out.length ? out : undefined;
}

/**
 * After the rest of the project is read. A pack keeps the ids of its maps, episodes, campaign and cover even when
 * they were deleted: it is the record of what was made, so its check can say what is gone ("Campaign map 2 of 2 was
 * deleted") instead of reading as complete (DQA-18). Only what it merely mentions is tidied: music no project
 * asset has any more, and the choice of maps for a "selected maps" export.
 */
export function dropMissingPackRefs(
  packs: GamePack[],
  have: { levels: ReadonlySet<string>; episodes: ReadonlySet<string>; campaigns: ReadonlySet<string>; assets: ReadonlySet<string> },
): void {
  for (const p of packs) {
    for (const [k, v] of Object.entries(p.music)) if (v && !have.assets.has(v)) p.music[k] = null;
    p.assets = p.assets.filter((a) => have.assets.has(a));
    p.options.selected = p.options.selected.filter((x) => have.levels.has(x));
  }
}
