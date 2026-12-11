/**
 * sfm.generator.* and sfm.generateMap / generateRun / randomMap: the built-in map generator for scripts and AI
 * helpers (spec 5 §9, spec 8 §workflow). Reading calls (themes, settings, options, preview, candidates, plan) change
 * nothing; the others add maps in one undo step and open the first. Help text: src/api/generatorHelp.ts.
 */
import { HORDE_STYLES } from '../project/generator/horde';
import { MOODS } from '../music';
import { store } from '../editor/store';
import {
  GEN_MODES,
  MODE_INFO,
  ROUTE_IDS,
  RULES,
  SETTING_IDS,
  SETTING_INFO,
  SIZE_IDS,
  allThemes,
  buildOnce,
  codeFrom,
  generateMap as generate,
  nextCode,
  normalizeOptions,
  type GenOptions,
  type GenResult,
} from '../project/generator';
import { ENCOUNTERS, LAYOUT_IDS, LAYOUTS, PERSONALITIES, ROOM_ARCHETYPES } from '../project/generator/archetypes';
import { describePlan, validatePlan } from '../project/generator/graph';
import { addGenerated, addRun, contextOf, generateRun as makeRun } from '../project/generator/project';
import { LOCK_KEYS, randomOptions, type LockKey } from '../project/generator/randomize';
import { SCORE_NAMES, diagnose } from '../project/generator/score';
import type { EndlessSettings, Project } from '../project/types';
import { SIZES, endlessOf, normalizeEndless } from '../project/endlessSettings';
import { bad, didYouMean, failNull, shown } from './errors';
import { CHECKPOINT_DENSITIES, isDensity } from '../project/checkpointgen/density';
import { ENEMY_DENSITIES, isEnemyDensity } from '../project/generator/rules';
import { isRespawnChoice, withRespawn, type RespawnChoice } from '../project/checkpointgen/respawn';
import { POWER_DURATIONS, isDuration } from '../project/powers';

/** What each option means, in plain words (sfm.generator.options().explain). */
export const OPTION_HELP: Record<keyof GenOptions, string> = {
  theme: "The look, enemies, weapons and music: a theme id from sfm.generator.themes(), or 'random'.",
  themeByChance:
    "True when the theme was left to chance (randomMap, Endless) rather than picked. With weapons 'theme' (as with theme 'random'), the weapons are then a random mix from any theme.",
  mode: 'What the map is for: campaign (start to exit), coop, horde (waves), deathmatch (everyone for themselves) or team (red against blue, mirrored).',
  setting: "The kind of place: indoor, town, wilderness, caves, fortress, ruins, arena, mixed, or 'random' (one that suits the theme).",
  size: 'small, medium, large or huge: how big the map is and how long it plays.',
  complexity: '1 (simple: one level, clear paths) to 5 (epic: many keys, loops, heights and secrets).',
  difficulty: 'easy, medium, hard or insane: how many and how tough the enemies are, and the supplies for them.',
  weapons: 'theme (fit the theme), game (only weapons your game already uses) or any.',
  mixIn: 'A second theme for one part of the map (its look and enemies), or null.',
  boss: 'Campaign and co-op: a boss fight before the exit.',
  monsters: 'Deathmatch and team: add monsters as well.',
  hybrid: 'Horde and deathmatch: one map for both (deathmatch starts on a horde map, horde entries on a deathmatch map).',
  weather: "A weather kind (storm, snow, mist…) or 'auto' (as the theme likes).",
  mood: 'The light: auto, day, dusk, night or dark.',
  maze: 'Campaign: more corridors and turns.',
  code: 'The map code, like "K7QM-29XA": the same code and options always make the same map.',
  music: 'Add music that fits the map (a built-in tune if one fits, else a new one made from the code).',
  musicMood: "The music's mood (sfm.musicStyles() lists them), or 'auto' (fitted to the theme, mode and weather).",
  chaos: 'Only for randomMap: 0 (random but sensible) to 100 (wild mixes, still playable).',
  layout: `How the areas hang together: ${LAYOUT_IDS.join(', ')}.`,
  personality: `A design personality (${Object.keys(PERSONALITIES).join(', ')}), two joined with "+" ('explorer+labyrinth'), or 'auto'.`,
  sketch:
    "Designer-guided: the major layout as rows of letters, one per area slot: R room, Y yard, C cave, S start, E exit, B boss, '.' nothing. Neighbouring letters are joined; the generator fills in the rest.",
  brief: 'A mission brief from the campaign planner (place, condition, mood, story, enemies); maps without one are unchanged.',
  place:
    "The kind of place the map is of (e.g. 'hospital', 'castle', 'refinery'), or 'auto' for one of the theme's. Deathmatch, team and horde maps rebuild the place as an arena (a hospital's courtyard, a lab hub); 'none' for a plain arena.",
  placeName: "Deathmatch, team and horde: a proper name for the place the arena is made from (a campaign's own name for it), used in the map's name.",
  form: "Campaign and co-op: the place's outline from above ('L', 'T', 'U', 'H', 'comb', 'cross', 'cloister', 'linear', 'compound', 'stepped', 'block', 'scatter'), or 'auto'.",
  route:
    "Campaign and co-op: 'straightforward' (the default: one clear main way, few keys, each near the way on), 'exploring' (more side rooms, still clear) or 'complex' (more keys, loops and backtracking).",
  breadcrumbs: 'Campaign and co-op: a trail of small health vials along the way on (off unless true). The rest of the map stays the same.',
  notes:
    'False: no notes or documents to read on the map (gameplay only; add your own story afterwards). Left out or true: the map is made exactly as before.',
  checkpoints:
    "Campaign and co-op: checkpoints on the way to the exit, numbered in the order the player reaches them: 'off', 'few', 'normal' (the default) or 'many'. Never in deathmatch, team or horde. The rest of the map stays the same.",
  enemyDensity:
    "How many enemies: 'sparse', 'normal' (the default: the balanced amount for the difficulty), 'increased' or 'heavy'. Only how many there are and how they are grouped; never how tough they are (that is the difficulty). The walls stay the same.",
  campaignStep:
    'Campaigns only: where this mission sits in its campaign, 0 (the first) to 1 (the last). The enemy density’s extra fights grow smoothly over the campaign. Leave it out for a single map.',
  hordeStyle:
    "Horde maps: 'arena' (entries all round an open middle), 'laststand' (hold the middle, a fallback on the quiet side), 'barricade' (many entries close in), 'stages' (more entries open in waves 3 and 6), 'boss' (a boss entry in a big open space), or 'auto'.",
  armsEra:
    "Weapons that fit an era: 'old' (no firearms, explosives or energy weapons), 'powder' (early firearms, no explosives or energy weapons) or 'modern' (all). Campaigns set it from the world's era; leave it out for a single map.",
  armsTheme: "With armsEra: the world's own theme (its weapons always fit its own era, and are used when the place's theme has none that fit).",
  armsEraStrict: "With armsEra: true when the era was asked for outright (a description's 'no guns'): the world's own theme's weapons are filtered too.",
  armsTierCap: 'Campaigns whose weapons grow stronger: the strongest weapon power (1 to 5) this map hands out. Leave it out for all.',
  powerups:
    "Power-ups placed where they help (before hard fights and the boss, in battles, off the main way for explorers), each lasting '15', '30' or '60' seconds, 'round' (until the end of the round) or 'game' (the entire game / campaign). Off unless given (false or 'off': off; true: '30'). Placed after the map is made, so the rest of the map stays the same.",
};

const options = (raw: unknown, call: string): Partial<GenOptions> => {
  if (raw === undefined) return {};
  let o = raw as Partial<GenOptions>;
  // The owner spec's layout: 'straightforward' | 'exploring' | 'complex' is the way round (route); an explicit route wins.
  const said = (o as { layout?: unknown }).layout;
  if ((ROUTE_IDS as readonly unknown[]).includes(said)) {
    const { layout: _spoken, ...rest } = o;
    o = { ...rest, route: o.route ?? (said as GenOptions['route']) };
  }
  const themes = allThemes().map((t) => t.id);
  if (o.theme !== undefined && o.theme !== 'random' && !themes.includes(o.theme))
    bad(`${call}: there is no theme ${shown(o.theme)}.${didYouMean(String(o.theme), themes)} sfm.generator.themes() lists them.`);
  if (o.mixIn != null && !themes.includes(o.mixIn)) bad(`${call}: mixIn ${shown(o.mixIn)} is not a theme.${didYouMean(String(o.mixIn), themes)}`);
  if (o.musicMood !== undefined && o.musicMood !== 'auto' && !MOODS.some((m) => m.id === o.musicMood))
    bad(
      `${call}: musicMood ${shown(o.musicMood)} is not a mood.${didYouMean(
        String(o.musicMood),
        MOODS.map((m) => m.id),
      )}`,
    );
  if (o.hordeStyle !== undefined && o.hordeStyle !== 'auto' && !(HORDE_STYLES as readonly string[]).includes(o.hordeStyle))
    bad(`${call}: hordeStyle ${shown(o.hordeStyle)} is not one: ${HORDE_STYLES.join(', ')} or 'auto'.`);
  if (o.route !== undefined && !(ROUTE_IDS as readonly string[]).includes(o.route))
    bad(`${call}: route ${shown(o.route)} is not one: ${ROUTE_IDS.join(', ')}.`);
  if (o.checkpoints !== undefined && !isDensity(o.checkpoints))
    bad(`${call}: checkpoints ${shown(o.checkpoints)} is not one: ${CHECKPOINT_DENSITIES.join(', ')}.`, "Use checkpoints: 'normal' (or 'off', 'few', 'many').");
  // PWR: the Power-ups option: one of the five durations (15, 30, 60 as numbers too; true: 30 seconds), or off.
  const pw = (o as { powerups?: unknown }).powerups;
  if (pw !== undefined) {
    const d = pw === true ? '30' : typeof pw === 'number' ? String(pw) : pw;
    if (pw === false || pw === null || pw === 'off') {
      const { powerups: _off, ...rest } = o;
      o = rest;
    } else if (isDuration(d)) o = { ...o, powerups: d };
    else bad(`${call}: powerups ${shown(pw)} is not one: ${POWER_DURATIONS.join(', ')} (or false for off).`, "Use powerups: '30' (or '15', '60', 'round', 'game').");
  }
  // DENS: the enemy density.
  if (o.enemyDensity !== undefined && !isEnemyDensity(o.enemyDensity))
    bad(`${call}: enemyDensity ${shown(o.enemyDensity)} is not one: ${ENEMY_DENSITIES.join(', ')}.`, "Use enemyDensity: 'normal' (or 'sparse', 'increased', 'heavy').");
  if (o.personality !== undefined && o.personality !== 'auto')
    for (const p of String(o.personality).split('+'))
      if (!(p in PERSONALITIES)) bad(`${call}: personality ${shown(p)} is not one.${didYouMean(p, Object.keys(PERSONALITIES))}`);
  return o;
};

/** What scripts get back about a map. */
function report(r: GenResult) {
  return {
    ok: r.ok,
    simplified: r.simplified ?? null,
    summary: r.summary,
    score: { total: r.score.total, parts: r.score.parts },
    notes: diagnose(r.score, r.options.mode),
    failures: r.check.failures,
    warnings: r.check.problems.map((p) => p.message),
    resolved: r.resolved,
    music: r.music ? { name: r.music.name, mood: r.music.mood, genre: r.music.genre, from: r.music.source } : null,
    options: r.options,
    // PWR: the power-ups the Power-ups option placed (absent: off or none).
    ...(r.powerups ? { powerups: r.powerups.map((p) => ({ ...p })) } : {}),
    ...(r.powerupNotes ? { powerupNotes: [...r.powerupNotes] } : {}),
    ms: Math.round(r.ms),
  };
}

const ctx = () => contextOf(store.getState().project);
const now = () => performance.now();

/**
 * CKGEN (checkpoint spec Blocks 5-6): the checkpoint behavior a call asks for ('normal' | 'persistent'), for the whole
 * game; undefined: left as it is. Refused for deathmatch, team and horde maps (no checkpoints there).
 */
function respawnAsked(raw: unknown, mode: unknown, call: string): RespawnChoice | undefined {
  if (raw === undefined) return undefined;
  if (!isRespawnChoice(raw))
    bad(
      `${call}: checkpointRespawn must be 'normal' or 'persistent', not ${shown(raw)}.`,
      "Use checkpointRespawn: 'normal' (Normal Checkpoints) or 'persistent' (Persistent World Respawn).",
    );
  if (mode === 'deathmatch' || mode === 'team' || mode === 'horde')
    bad(`${call}: checkpointRespawn is for campaign and co-op maps; a ${mode} map has no checkpoints.`, 'Leave checkpointRespawn out for this mode.');
  return raw;
}

function apply(label: string, fn: (p: Project) => { project: Project; first: string }, respawn?: RespawnChoice): string | null {
  const p = store.getState().project;
  if (!p) return failNull('no_project', 'No project is open.', 'Open or make one first: await sfm.newProject("My game", "empty").');
  const out = fn(p);
  if (!store.edit(label, () => withRespawn(out.project, respawn), out.first)) return failNull('failed', 'The map could not be added now.', 'Try again in a moment.');
  store.switchLevel(out.first);
  return out.first;
}

function addOne(r: GenResult, label: string, respawn?: RespawnChoice) {
  if (!r.ok)
    return failNull(
      'failed',
      `No map passed the checks for these options (${r.check.failures[0] ?? 'unknown'}).`,
      'Try another code or simpler options (a lower complexity).',
    );
  let id = '';
  const mapId = apply(label, (p) => {
    const a = addGenerated(p, r);
    id = a.levelId;
    return { project: a.project, first: a.levelId };
  }, respawn);
  return mapId ? { mapId: id, ...report(r) } : null;
}

export const generatorApi = {
  themes() {
    return allThemes().map((t) => ({ id: t.id, name: t.name, description: t.description, settings: [...t.settings] }));
  },
  settings() {
    return (['random', ...SETTING_IDS] as const).map((id) => ({ id, ...SETTING_INFO[id] }));
  },
  options() {
    return {
      defaults: normalizeOptions({}),
      explain: OPTION_HELP,
      modes: GEN_MODES.map((id) => ({ id, ...MODE_INFO[id] })),
      sizes: SIZE_IDS.map((id) => ({ id, name: RULES.sizes[id].name, minutes: RULES.sizes[id].minutes })),
      complexity: RULES.complexity.map((c, i) => ({ level: i + 1, name: c.name, hint: c.hint })),
      layouts: LAYOUT_IDS.map((id) => ({ id, name: LAYOUTS[id].name, hint: LAYOUTS[id].hint, modes: LAYOUTS[id].modes })),
      personalities: Object.entries(PERSONALITIES).map(([id, p]) => ({ id, name: p.name, hint: p.hint })),
      encounters: Object.entries(ENCOUNTERS).map(([id, e]) => ({ id, name: e.name, note: e.note })),
      rooms: Object.entries(ROOM_ARCHETYPES).map(([id, r]) => ({ id, name: r.name, family: r.family })),
      locks: [...LOCK_KEYS],
      score: SCORE_NAMES,
    };
  },
  /** The map these options make, checked and scored, without adding it. */
  preview(opts?: Partial<GenOptions>) {
    return report(generate(options(opts, 'sfm.generator.preview'), ctx(), now));
  },
  /** Several maps (codes one after another from opts.code), best score first, none added. */
  candidates(opts?: Partial<GenOptions>, count = 4) {
    const o = normalizeOptions(options(opts, 'sfm.generator.candidates'));
    const n = Math.max(1, Math.min(12, Math.round(count)));
    const out = Array.from({ length: n }, (_, k) => generate({ ...o, code: nextCode(o.code, k) }, ctx(), now));
    return out
      .map((r) => ({ code: r.options.code, ok: r.ok, score: r.score.total, line: r.summary.line, notes: diagnose(r.score, r.options.mode) }))
      .sort((a, b) => Number(b.ok) - Number(a.ok) || b.score - a.score);
  },
  /** The plan behind a map: its areas (with their jobs and archetypes), links, zones and keys, and any plan problems. */
  plan(opts?: Partial<GenOptions>) {
    const r = generate(options(opts, 'sfm.generator.plan'), ctx());
    const b = buildOnce(r.options, ctx(), r.attempt);
    return { ...describePlan(b.plan), problems: validatePlan(b.plan, r.options.mode).map((p) => p.message) };
  },
};

export const generatorCalls = {
  /** Generate a map and add it (one undo step), then open it. */
  generateMap(opts?: Partial<GenOptions> & { checkpointRespawn?: RespawnChoice }) {
    const { checkpointRespawn, ...rest } = opts ?? {};
    const respawn = respawnAsked(checkpointRespawn, rest.mode ?? 'campaign', 'sfm.generateMap');
    return addOne(generate(options(rest, 'sfm.generateMap'), ctx(), now), 'Generate map', respawn);
  },
  /** Generate a run of maps as a new episode, harder as it goes. */
  generateRun(opts?: Partial<GenOptions> & { count?: number; varyThemes?: boolean; sameMusic?: boolean; name?: string; checkpointRespawn?: RespawnChoice }) {
    const { count = 4, varyThemes = false, sameMusic = true, name, checkpointRespawn, ...rest } = opts ?? {};
    // CKGEN (CKP-30): a run is an episode, so its maps are Campaign or Co-op maps; other modes are refused, not changed.
    if (rest.mode !== undefined && rest.mode !== 'campaign' && rest.mode !== 'coop')
      bad(
        `sfm.generateRun: a run is an episode of Campaign or Co-op maps, so mode ${shown(rest.mode)} cannot be used.`,
        "Use mode: 'campaign' or 'coop'. For Horde, Deathmatch or Team maps use sfm.generateMap or sfm.generatePack.",
      );
    const respawn = respawnAsked(checkpointRespawn, rest.mode ?? 'campaign', 'sfm.generateRun');
    const maps = makeRun(options(rest, 'sfm.generateRun'), { count, varyThemes, sameMusic }, ctx());
    if (maps.some((m) => !m.ok)) return failNull('failed', 'A map of the run did not pass the checks.', 'Try another code.');
    const title = name?.trim() || `Generated run ${maps[0].options.code}`;
    let ids: string[] = [];
    let episodeId = '';
    const first = apply('Generate a run', (p) => {
      const a = addRun(p, maps, title);
      ids = a.levelIds;
      episodeId = a.episodeId;
      return { project: a.project, first: a.levelIds[0] };
    }, respawn);
    return first ? { episodeId, mapIds: ids, summaries: maps.map((m) => m.summary) } : null;
  },
  /** A random map (always right for the mode), with any options locked to the values given. */
  randomMap(opts?: {
    mode?: GenOptions['mode'];
    locks?: Partial<GenOptions>;
    chaos?: number;
    code?: string;
    music?: boolean;
    route?: GenOptions['route'];
    layout?: string;
    checkpoints?: GenOptions['checkpoints'];
    /** DENS: the enemy density, kept as given (left out: Normal; never left to chance). */
    enemyDensity?: GenOptions['enemyDensity'] | 'normal';
    /** PWR: power-ups and how long each lasts, kept as given (left out or false: off; never left to chance). */
    powerups?: GenOptions['powerups'] | false;
    checkpointRespawn?: RespawnChoice;
  }) {
    const { checkpointRespawn, ...given } = opts ?? {};
    const wantRespawn = respawnAsked(checkpointRespawn, given.mode, 'sfm.randomMap');
    // layout: 'straightforward' | 'exploring' | 'complex' (the owner spec's word) is the route.
    const o = given.route === undefined && (ROUTE_IDS as readonly unknown[]).includes(given.layout) ? { ...given, route: given.layout as GenOptions['route'] } : given;
    const locks = options(o.locks ?? {}, 'sfm.randomMap: locks');
    for (const k of Object.keys(locks))
      if (!(LOCK_KEYS as readonly string[]).includes(k))
        bad(`sfm.randomMap: locks.${k} cannot be locked.${didYouMean(k, [...LOCK_KEYS])} Locks: ${LOCK_KEYS.join(', ')}.`);
    const keys = Object.keys(locks) as LockKey[];
    if (o.mode) keys.push('mode');
    if (o.music !== undefined) keys.push('music');
    if (o.checkpoints !== undefined) {
      if (!isDensity(o.checkpoints)) bad(`sfm.randomMap: checkpoints ${shown(o.checkpoints)} is not one: ${CHECKPOINT_DENSITIES.join(', ')}.`);
      keys.push('checkpoints');
    }
    if (o.route !== undefined && !(ROUTE_IDS as readonly string[]).includes(o.route)) bad(`sfm.randomMap: route ${shown(o.route)} is not one: ${ROUTE_IDS.join(', ')}.`);
    if (o.enemyDensity !== undefined && !isEnemyDensity(o.enemyDensity))
      bad(`sfm.randomMap: enemyDensity ${shown(o.enemyDensity)} is not one: ${ENEMY_DENSITIES.join(', ')}.`);
    if (o.powerups !== undefined && o.powerups !== false && !isDuration(o.powerups))
      bad(`sfm.randomMap: powerups ${shown(o.powerups)} is not one: ${POWER_DURATIONS.join(', ')} (or false for off).`);
    // The way round is never left to chance: straightforward unless asked for (owner spec Part 13).
    const base = { ...locks, ...(o.mode ? { mode: o.mode } : {}), ...(o.music !== undefined ? { music: o.music } : {}), ...(o.code ? { code: o.code } : {}), ...(o.route ? { route: o.route } : {}), ...(o.checkpoints ? { checkpoints: o.checkpoints } : {}), ...(o.enemyDensity ? { enemyDensity: o.enemyDensity } : {}), ...(o.powerups ? { powerups: o.powerups } : {}) };
    if (!o.code) base.code = codeFrom(crypto.getRandomValues(new Uint32Array(1))[0]);
    const r = randomOptions(base, keys, o.chaos ?? 30);
    // Fail closed: a map that did not pass is never added; the next codes are tried first (same options).
    let m = generate(r, ctx(), now);
    for (let k = 1; !m.ok && k <= 6; k++) m = generate({ ...r, code: nextCode(r.code, 1000 + k) }, ctx(), now);
    // The checkpoint behavior is never left to chance: only as given (Blocks 5-6), and only for campaign and co-op.
    const versus = m.options.mode === 'deathmatch' || m.options.mode === 'team' || m.options.mode === 'horde';
    return addOne(m, 'Random map', versus ? undefined : wantRespawn);
  },
  /** Endless mode and Random map on the title screen (Game settings → Endless). Only what is given changes; returns the settings now. */
  setEndless(patch: Partial<EndlessSettings>): EndlessSettings | null {
    const p = store.getState().project;
    if (!p) return failNull('no_project', 'No project is open.', 'Open or make one first: await sfm.newProject("My game", "empty").');
    if (!patch || typeof patch !== 'object' || Array.isArray(patch)) bad(`sfm.setEndless needs an object like { on: true }, not ${shown(patch)}.`);
    for (const k of ['on', 'randomMap', 'keepWeapons', 'music'] as const)
      if (patch[k] !== undefined && typeof patch[k] !== 'boolean') bad(`sfm.setEndless: ${k} must be true or false, not ${shown(patch[k])}.`);
    if (patch.size !== undefined && !SIZES.includes(patch.size)) bad(`sfm.setEndless: size must be one of ${SIZES.join(', ')}, not ${shown(patch.size)}.`);
    if (patch.complexity !== undefined && !(Number.isInteger(patch.complexity) && patch.complexity >= 1 && patch.complexity <= 5))
      bad(`sfm.setEndless: complexity must be a whole number from 1 to 5, not ${shown(patch.complexity)}.`);
    // layout: 'straightforward' | 'exploring' | 'complex' (the owner spec's word) is the route.
    const said = (patch as { layout?: unknown }).layout;
    if (said !== undefined && !(ROUTE_IDS as readonly unknown[]).includes(said))
      bad(`sfm.setEndless: layout must be one of ${ROUTE_IDS.join(', ')}, not ${shown(said)}.`);
    if (said !== undefined) {
      const { layout: _spoken, ...rest } = patch as Partial<EndlessSettings> & { layout?: unknown };
      patch = { ...rest, ...((patch as { route?: unknown }).route === undefined ? { route: said as EndlessSettings['route'] } : {}) };
    }
    const route = (patch as { route?: unknown }).route;
    if (route !== undefined && !(ROUTE_IDS as readonly unknown[]).includes(route))
      bad(`sfm.setEndless: route must be one of ${ROUTE_IDS.join(', ')}, not ${shown(route)}.`);
    if (patch.climb !== undefined && ![0, 1, 2].includes(patch.climb))
      bad(`sfm.setEndless: climb must be 0 (slowly), 1 or 2 (fast), not ${shown(patch.climb)}.`);
    // CKGEN: checkpoints on Endless (and title-screen Random map) maps; 'normal' is the default (not stored).
    const cps = (patch as { checkpoints?: unknown }).checkpoints;
    if (cps !== undefined && !isDensity(cps)) bad(`sfm.setEndless: checkpoints must be one of ${CHECKPOINT_DENSITIES.join(', ')}, not ${shown(cps)}.`);
    // DENS: the enemy density on Endless maps; 'normal' is the default (not stored).
    const dens = (patch as { enemyDensity?: unknown }).enemyDensity;
    if (dens !== undefined && !isEnemyDensity(dens)) bad(`sfm.setEndless: enemyDensity must be one of ${ENEMY_DENSITIES.join(', ')}, not ${shown(dens)}.`);
    // PWR: power-ups on Endless maps: one of the five durations, or false / 'off' for none (the default).
    const pw = (patch as { powerups?: unknown }).powerups;
    const pwOff = pw === false || pw === null || pw === 'off';
    if (pw !== undefined && !pwOff && !isDuration(pw)) bad(`sfm.setEndless: powerups must be one of ${POWER_DURATIONS.join(', ')} or false, not ${shown(pw)}.`);
    if (patch.themes !== undefined) {
      if (!Array.isArray(patch.themes)) bad(`sfm.setEndless: themes must be a list of theme ids, not ${shown(patch.themes)}.`);
      const ids = allThemes().map((t) => t.id);
      for (const t of patch.themes)
        if (!ids.includes(t)) bad(`sfm.setEndless: there is no theme ${shown(t)}.${didYouMean(String(t), ids)} Themes: ${ids.join(', ')}.`);
    }
    store.updateGameSettings('Endless settings', (s) => {
      const next: Record<string, unknown> = { ...endlessOf(s), ...patch };
      if (route === 'straightforward') delete next.route;
      if (cps === 'normal') delete next.checkpoints;
      if (dens === 'normal') delete next.enemyDensity;
      if (pwOff) delete next.powerups;
      return { ...s, endless: normalizeEndless(next) };
    });
    return endlessOf(store.getState().project!.settings);
  },
};
