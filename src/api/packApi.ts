/**
 * sfm.generatePack, sfm.packs and sfm.checkPack: game packs for scripts (owner spec Part 12, src/project/pack). A
 * pack is added in one undo step, only when every map and the pack as a whole pass their checks (fail closed: owner
 * spec 6.4, never a map that failed). Help text: src/api/packHelp.ts.
 */
import { store } from '../editor/store';
import { GENRE_IDS } from '../project/campaigngen/types';
import { contextOf } from '../project/generator/project';
import { generatePack as makePack, packMaps } from '../project/pack/generate';
import { DEFAULT_PACK_OPTIONS, normalizePackOptions } from '../project/pack/save';
import { PACK_EXPORT_CHOICES, PACK_LAYOUTS, PACK_MAX_CAMPAIGN, PACK_MAX_EACH, PACK_THEME_MODES, type GamePack, type PackOptions } from '../project/pack/types';
import { checkPack as recheck, packMissing, packSummary } from '../project/pack/validate';
import { bad, didYouMean, failNull, isObject, shown } from './errors';
import { CHECKPOINT_DENSITIES } from '../project/checkpointgen/density';
import { isRespawnChoice, withRespawn, type RespawnChoice } from '../project/checkpointgen/respawn';

const THEMES = [...GENRE_IDS, 'random'];
const DIFFS = ['easy', 'medium', 'hard', 'insane'];

const word = (v: unknown, list: readonly string[], what: string) => {
  if (v === undefined) return;
  if (typeof v !== 'string' || !list.includes(v))
    bad(`sfm.generatePack: ${what} must be one of ${list.join(', ')}, not ${shown(v)}.${typeof v === 'string' ? didYouMean(v, list) : ''}`);
};
const count = (v: unknown, max: number, what: string, min = 0) => {
  if (v === undefined) return;
  if (typeof v !== 'number' || !Number.isInteger(v) || v < min || v > max)
    bad(`sfm.generatePack: ${what} must be a whole number from ${min} to ${max}, not ${shown(v)}.`);
};
const flag = (v: unknown, what: string) => {
  if (v !== undefined && typeof v !== 'boolean') bad(`sfm.generatePack: ${what} must be true or false, not ${shown(v)}.`);
};

/** What a script may give: the window's options, plus the short forms horde: { count }, arena: { count, team } and name. */
export interface PackCallOptions extends Partial<Omit<PackOptions, 'campaign' | 'horde'>> {
  name?: string;
  /** CKGEN: the checkpoint behavior for the whole game (with a campaign). */
  checkpointRespawn?: 'normal' | 'persistent';
  campaign?: Partial<PackOptions['campaign']> | boolean;
  horde?: number | { count?: number; difficulty?: string; waves?: number };
  arena?: { count?: number; team?: boolean | number };
}

/** The call's options as the pack's own, refusing anything wrong with a plain reason. */
export function packOptionsOf(raw: unknown): { options: Partial<PackOptions> } {
  if (raw === undefined) return { options: {} };
  if (!isObject(raw)) bad(`sfm.generatePack needs an options object like { campaign: { count: 5 }, horde: 2 }, not ${shown(raw)}.`);
  const r = raw as PackCallOptions;
  word(r.theme, THEMES, 'theme');
  if (r.theme2 !== undefined && r.theme2 !== null) word(r.theme2, GENRE_IDS, 'theme2');
  word(r.themeMode, PACK_THEME_MODES, 'themeMode');
  word(r.size, ['small', 'medium', 'large'], 'size');
  word(r.export, PACK_EXPORT_CHOICES, 'export');
  word(r.hordeDifficulty, DIFFS, 'hordeDifficulty');
  count(r.hordeWaves, 99, 'hordeWaves');
  count(r.deathmatch, PACK_MAX_EACH, 'deathmatch');
  count(r.team, PACK_MAX_EACH, 'team');
  flag(r.music, 'music');
  for (const k of ['title', 'name', 'description', 'seed'] as const)
    if (r[k] !== undefined && typeof r[k] !== 'string') bad(`sfm.generatePack: ${k} must be a string, not ${shown(r[k])}.`);
  if (r.cover !== undefined && r.cover !== null) {
    if (typeof r.cover !== 'string') bad(`sfm.generatePack: cover must be a picture's asset id or null, not ${shown(r.cover)}.`);
    const a = store.getState().project?.assets.find((x) => x.id === r.cover);
    if (!a || (a.kind !== 'texture' && a.kind !== 'sprite'))
      bad(`sfm.generatePack: cover ${shown(r.cover)} is not a picture of this project. sfm.assets() lists them.`);
  }
  const out: Partial<PackOptions> = {};
  for (const k of [
    'title',
    'description',
    'seed',
    'theme',
    'theme2',
    'themeMode',
    'size',
    'export',
    'hordeDifficulty',
    'hordeWaves',
    'deathmatch',
    'team',
    'music',
    'cover',
    'selected',
  ] as const)
    if (r[k] !== undefined) (out as Record<string, unknown>)[k] = r[k];
  if (r.name !== undefined && r.title === undefined) out.title = r.name;
  if (r.selected !== undefined && !(Array.isArray(r.selected) && r.selected.every((x) => typeof x === 'string')))
    bad(`sfm.generatePack: selected must be a list of map ids, not ${shown(r.selected)}.`);
  // The campaign: true/false, or its options.
  if (typeof r.campaign === 'boolean') out.campaign = { ...DEFAULT_PACK_OPTIONS.campaign, enabled: r.campaign };
  else if (r.campaign !== undefined) {
    if (!isObject(r.campaign))
      bad(`sfm.generatePack: campaign must be true, false or { count, story, layout, checkpoints, difficulty, coop }, not ${shown(r.campaign)}.`);
    const c = r.campaign as Record<string, unknown>;
    for (const k of Object.keys(c))
      if (!['enabled', 'count', 'story', 'layout', 'checkpoints', 'difficulty', 'coop'].includes(k))
        bad(`sfm.generatePack: campaign has no option "${k}". Options: enabled, count, story, layout, checkpoints, difficulty, coop.`);
    count(c.count, PACK_MAX_CAMPAIGN, 'campaign.count', 1);
    flag(c.enabled, 'campaign.enabled');
    flag(c.story, 'campaign.story');
    flag(c.coop, 'campaign.coop');
    word(c.layout, PACK_LAYOUTS, 'campaign.layout');
    word(c.checkpoints, CHECKPOINT_DENSITIES, 'campaign.checkpoints');
    word(c.difficulty, DIFFS, 'campaign.difficulty');
    out.campaign = { ...DEFAULT_PACK_OPTIONS.campaign, ...(c as Partial<PackOptions['campaign']>) };
  }
  // Horde: a number, or { count, difficulty, waves }.
  if (typeof r.horde === 'number') {
    count(r.horde, PACK_MAX_EACH, 'horde');
    out.horde = r.horde;
  } else if (r.horde !== undefined) {
    if (!isObject(r.horde)) bad(`sfm.generatePack: horde must be a number or { count, difficulty, waves }, not ${shown(r.horde)}.`);
    const h = r.horde as Record<string, unknown>;
    for (const k of Object.keys(h))
      if (!['count', 'difficulty', 'waves'].includes(k)) bad(`sfm.generatePack: horde has no option "${k}". Options: count, difficulty, waves.`);
    count(h.count, PACK_MAX_EACH, 'horde.count');
    word(h.difficulty, DIFFS, 'horde.difficulty');
    count(h.waves, 99, 'horde.waves');
    if (h.count !== undefined) out.horde = h.count as number;
    if (h.difficulty !== undefined) out.hordeDifficulty = h.difficulty as PackOptions['hordeDifficulty'];
    if (h.waves !== undefined) out.hordeWaves = h.waves as number;
  }
  // Arena: { count, team }: deathmatch maps, and team maps (true: as many; a number: that many).
  if (r.arena !== undefined) {
    if (!isObject(r.arena)) bad(`sfm.generatePack: arena must be { count, team }, not ${shown(r.arena)}.`);
    const a = r.arena as Record<string, unknown>;
    for (const k of Object.keys(a)) if (!['count', 'team'].includes(k)) bad(`sfm.generatePack: arena has no option "${k}". Options: count, team.`);
    count(a.count, PACK_MAX_EACH, 'arena.count');
    if (a.team !== undefined && typeof a.team !== 'boolean') count(a.team, PACK_MAX_EACH, 'arena.team');
    const n = (a.count as number | undefined) ?? DEFAULT_PACK_OPTIONS.deathmatch;
    if (r.deathmatch === undefined) out.deathmatch = n;
    if (r.team === undefined && a.team !== undefined) out.team = a.team === true ? n : a.team === false ? 0 : (a.team as number);
  }
  return { options: out };
}

/** What scripts get back about a pack: the ids of everything in it, and how it was checked. */
export function packReport(pack: GamePack, project = store.getState().project) {
  const presets = (project?.settings.export.presets ?? []).filter((p) => pack.export.presets.includes(p.id));
  // As it is now: a pack whose maps were deleted since it was checked is not complete (DQA-21).
  const missing = project ? packMissing(project, pack) : [];
  const ok = pack.validation.ok && !missing.length;
  return {
    packId: pack.id,
    title: pack.title,
    campaignId: pack.campaign?.campaignId ?? null,
    episodeIds: pack.campaign?.episodes ?? [],
    campaignMapIds: pack.campaign?.levels ?? [],
    hordeMapIds: pack.horde.map((m) => m.levelId),
    deathmatchMapIds: pack.deathmatch.map((m) => m.levelId),
    teamMapIds: pack.team.map((m) => m.levelId),
    music: { ...pack.music },
    presets: presets.map((p) => ({ id: p.id, name: p.name })),
    theme: { ...pack.theme },
    modes: { ...pack.modes },
    ok,
    summary: missing.length ? packSummary(pack, false, missing.length + pack.validation.problems.length) : pack.validation.summary,
    problems: [...missing, ...pack.validation.problems],
    leftOut: [...pack.validation.leftOut],
  };
}

const noProject = () => failNull('no_project', 'No project is open.', 'Open or make one first: await sfm.newProject("My game", "empty").');

export const packCalls = {
  /** Generate a whole game pack and add it (one undo step) when it passes its checks. */
  generatePack(opts?: PackCallOptions) {
    const p = store.getState().project;
    if (!p) return noProject();
    const { options } = packOptionsOf(opts);
    const o = normalizePackOptions(options);
    const asked = (opts as { checkpointRespawn?: unknown } | undefined)?.checkpointRespawn;
    if (asked !== undefined && !isRespawnChoice(asked))
      bad(`sfm.generatePack: checkpointRespawn must be 'normal' or 'persistent', not ${shown(asked)}.`, "Use checkpointRespawn: 'normal' or 'persistent'.");
    if (asked !== undefined && !o.campaign.enabled) bad('sfm.generatePack: checkpointRespawn is for a pack with a campaign; this one has none.');
    const respawn = asked as RespawnChoice | undefined;
    if (!o.campaign.enabled && o.horde + o.deathmatch + o.team === 0)
      return failNull(
        'nothing_to_make',
        'Nothing to make: the campaign is off and there are no horde, deathmatch or team maps.',
        'Turn the campaign on or ask for at least one map, e.g. { horde: 1 }.',
      );
    let r: ReturnType<typeof makePack>;
    try {
      r = makePack(p, options, { ctx: contextOf(p), createdAt: Date.now(), now: () => performance.now() });
    } catch (e) {
      // A campaign map that could not be made to pass stops the build (nothing is added).
      return failNull('failed', (e as Error).message, 'Try another seed or fewer maps.');
    }
    if (!r.pack.validation.ok)
      return failNull(
        'failed',
        `The pack did not pass its checks, so nothing was added: ${r.pack.validation.problems[0] ?? r.pack.validation.summary}`,
        'Try another seed or fewer maps.',
      );
    const first = packMaps(r.pack)[0]?.levelId;
    // CKGEN (Blocks 5-6): the checkpoint behavior asked for, for the whole game (with a campaign only).
    const made = o.campaign.enabled ? withRespawn(r.project, respawn) : r.project;
    if (!store.edit('Generate game pack', (now) => ({ ...made, updatedAt: now.updatedAt }), first))
      return failNull('failed', 'The pack could not be added now.', 'Try again in a moment.');
    if (first) store.switchLevel(first);
    return packReport(r.pack);
  },
  /** The game packs in the project, newest last. */
  packs() {
    const p = store.getState().project;
    if (!p) return noProject();
    return (p.packs ?? []).map((x) => packReport(x, p));
  },
  /** Check a pack again as it is now (after changes): every map and the pack as a whole. Changes nothing. */
  checkPack(packId: string) {
    const p = store.getState().project;
    if (!p) return noProject();
    const pack = (p.packs ?? []).find((x) => x.id === packId);
    if (!pack) {
      const ids = (p.packs ?? []).map((x) => x.id);
      return failNull('not_found', `There is no pack ${shown(packId)}.${didYouMean(String(packId), ids)}`, 'sfm.packs() lists them.');
    }
    const v = recheck(p, pack);
    return {
      ok: v.ok,
      summary: v.summary,
      problems: v.problems,
      maps: v.maps.map((m) => ({ ...m, name: p.levels.find((l) => l.id === m.levelId)?.name ?? '' })),
    };
  },
};
