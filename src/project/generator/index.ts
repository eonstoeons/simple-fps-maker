/**
 * The built-in map generator: a map code plus settings in, a normal map out, the same on every machine and in exported
 * games. No AI, no network, no Math.random or clock: every choice comes from a generator seeded by the code and the
 * settings. Each map is planned as a graph (plan.ts), built with the editor's own operations (geometry.ts), filled by
 * its mode's rules (populate.ts), then checked with the editor's own map checks (check.ts). A map that fails is tried
 * again with the next variation, up to a limit.
 */
import { Rng, hashString } from '../../music/rng';
import { createLevel } from '../defaults';
import { setMapTypes, type MapType } from '../mapTypes';
import { SKY, type Difficulty, type Environment, type Level, type WeaponId, type WeatherKind } from '../types';
import type { StoryDocument } from '../story';
import type { MoodId } from '../../music/types';
import { allThemes, mixedArms, themeById, themeKit, themeLoadout, type ThemeKit } from './catalog';
import { assignHeights, buildGeometry, capFeatures, mirrorFloor, placeRects, type AreaLook, type Built, type ZoneLook } from './geometry';
import { planMap, type Plan } from './plan';
import { populate, type Placed } from './populate';
import { RULES, type GenMode, type SizeId } from './rules';
import { LAYOUT_IDS, LAYOUTS, ROOM_ARCHETYPES, personalityOf, type LayoutId, type Personality } from './archetypes';
import { assignArchetypes, validatePlan } from './graph';
import { SETTING_IDS, type SettingId, type ThemeProfile } from './themes';
import { checkMap, type CheckResult } from './check';
import { scoreLevel, type Score } from './score';
import { pickMusic, type MusicPick } from './music';

export type { GenMode, SizeId, SettingId };
export type WeaponChoice = 'theme' | 'game' | 'any';
export type LightMood = 'auto' | 'day' | 'dusk' | 'night' | 'dark';

export interface GenOptions {
  /** A theme id (themes()), or 'random'. */
  theme: string;
  mode: GenMode;
  setting: SettingId | 'random';
  size: SizeId;
  /** 1 (simple) … 5 (epic). */
  complexity: number;
  difficulty: Difficulty;
  weapons: WeaponChoice;
  /** A second theme mixed into one zone, or null. */
  mixIn: string | null;
  boss: boolean;
  /** Deathmatch and team: add monsters too. */
  monsters: boolean;
  /** Horde and deathmatch: one map for both (deathmatch starts on a horde map, horde entries on a deathmatch map). */
  hybrid: boolean;
  weather: WeatherKind | 'auto';
  mood: LightMood;
  maze: boolean;
  /** The map code. */
  code: string;
  music: boolean;
  musicMood: MoodId | 'auto';
  /** 0 (sensible) … 100 (wild): only the randomizer uses it. */
  chaos: number;
  /** How the areas hang together: a layout pattern, or 'auto'. */
  layout: LayoutId;
  /** A design personality ('tactical', 'explorer'…), two joined with '+', or 'auto'. */
  personality: string;
  /** Designer-guided: the major layout drawn as rows of letters (see PlanInput.sketch), or null. */
  sketch: string[] | null;
  /**
   * The theme was left to chance (Surprise me, Random map, Endless with any theme) rather than picked; theme 'random'
   * counts too. With Weapons = Theme the weapons are then a random mix from every theme (mixedArms).
   */
  themeByChance?: boolean;
}

export const DEFAULT_OPTIONS: GenOptions = {
  theme: 'horror',
  mode: 'campaign',
  setting: 'random',
  size: 'medium',
  complexity: 3,
  difficulty: 'medium',
  weapons: 'theme',
  mixIn: null,
  boss: false,
  monsters: false,
  hybrid: false,
  weather: 'auto',
  mood: 'auto',
  maze: false,
  code: 'AAAA-AAAA',
  music: true,
  musicMood: 'auto',
  chaos: 20,
  layout: 'auto',
  personality: 'auto',
  sketch: null,
};

/** What the generator needs from the project (so the core never reads the editor). */
export interface GenContext {
  /** Weapons the player starts with. */
  startArms: string[];
  /** "My game's weapons": what the game already uses. */
  gameArms: string[];
}

export const DEFAULT_CONTEXT: GenContext = { startArms: ['knife', 'pistol'], gameArms: ['knife', 'pistol', 'shotgun', 'rifle', 'minigun', 'rocket'] };

export interface GenSummary {
  /** "Medium haunted hospital, 2 floor levels, 3 keys, 46 enemies". */
  line: string;
  code: string;
  theme: string;
  themeName: string;
  setting: SettingId;
  settingName: string;
  mode: GenMode;
  size: SizeId;
  complexity: number;
  minutes: string;
  enemies: number;
  keys: number;
  secrets: number;
  levels: number;
  music: string | null;
}

export interface GenResult {
  level: Level;
  /** Story documents for the notes placed on the map (added to the project with it). */
  documents: StoryDocument[];
  music: MusicPick | null;
  summary: GenSummary;
  check: CheckResult;
  score: Score;
  /** The settings asked for (these and the code make the same map again). */
  options: GenOptions;
  /** What Random and Auto turned into. */
  resolved: { theme: string; setting: SettingId; layout: Exclude<LayoutId, 'auto'>; personality: string };
  /** Which variation passed (0 = the first). */
  attempt: number;
  ok: boolean;
  /** Milliseconds it took. */
  ms: number;
}

const CODE_LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/** A map code from a 32-bit number: eight letters and digits, easy to read out ("K7QM-29XA"). */
export function codeFrom(n: number): string {
  let s = '';
  let v = n >>> 0;
  for (let k = 0; k < 8; k++) {
    s += CODE_LETTERS[v % CODE_LETTERS.length];
    v = Math.floor(v / CODE_LETTERS.length) ^ (Math.imul(k + 1, 0x9e3779b1) >>> 7);
  }
  return `${s.slice(0, 4)}-${s.slice(4)}`;
}

/** A tidy map code: upper case, only letters and digits (and one dash); any text works. */
export function cleanCode(code: string): string {
  const c = String(code ?? '')
    .toUpperCase()
    .replace(/[^A-Z0-9-]/g, '')
    .slice(0, 24);
  return c || 'AAAA-AAAA';
}

/** The next code in a run or an Endless chain (a running code). */
export function nextCode(code: string, n = 1): string {
  return codeFrom(hashString(`${cleanCode(code)}#${n}`));
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/** Fill in and tidy options. */
export function normalizeOptions(raw: Partial<GenOptions>): GenOptions {
  const o = { ...DEFAULT_OPTIONS, ...raw };
  return {
    ...o,
    complexity: clamp(Math.round(Number(o.complexity) || 3), 1, 5),
    chaos: clamp(Math.round(Number(o.chaos) || 0), 0, 100),
    code: cleanCode(o.code),
    mixIn: o.mixIn && o.mixIn !== o.theme ? o.mixIn : null,
    layout: LAYOUT_IDS.includes(o.layout) ? o.layout : 'auto',
    personality: String(o.personality || 'auto'),
    sketch: Array.isArray(o.sketch) && o.sketch.some((r) => /[RSEBYC]/i.test(String(r))) ? o.sketch.map((r) => String(r).slice(0, 12)).slice(0, 12) : null,
  };
}

/** The settings that change the map, in a fixed order (so the seed never depends on key order). */
function canonical(o: GenOptions): string {
  return [
    o.theme,
    o.mode,
    o.setting,
    o.size,
    o.complexity,
    o.difficulty,
    o.weapons,
    o.mixIn ?? '-',
    o.boss,
    o.monsters,
    o.weather,
    o.mood,
    o.maze,
    o.layout,
    ...(o.hybrid && (o.mode === 'horde' || o.mode === 'deathmatch') ? ['hybrid'] : []),
    o.personality,
    (o.sketch ?? []).join('/'),
  ].join('|');
}

/** Which theme and setting a run of options really uses (Random resolved from the code). */
export function resolve(o: GenOptions): {
  theme: ThemeProfile;
  setting: SettingId;
  layout: Exclude<LayoutId, 'auto'>;
  personality: Personality;
  personalityId: string;
} {
  const rng = new Rng(hashString(`resolve|${o.code}|${o.mode}|${o.theme}|${o.setting}`));
  const themes = allThemes();
  const theme = themeById(o.theme) ?? themes[rng.int(0, Math.min(themes.length, 13) - 1)];
  const versus = o.mode !== 'campaign' && o.mode !== 'coop';
  let setting: SettingId;
  if (o.setting !== 'random' && SETTING_IDS.includes(o.setting)) setting = o.setting;
  else {
    const fits = versus ? [...theme.settings.filter((s) => s !== 'wilderness'), 'arena' as const] : theme.settings;
    setting = rng.pick(fits);
  }
  // The personality: as asked, else one that suits the mode (and the theme, for machine-filled ones).
  const industrial = ['industrial', 'scifi', 'military'].includes(theme.id);
  const byMode: Record<GenMode, string[]> = {
    campaign: ['hybrid', 'hybrid', 'explorer', 'tactical', 'expansive', ...(industrial ? ['labyrinth'] : [])],
    coop: ['hybrid', 'expansive', 'explorer'],
    horde: ['arena', 'expansive', 'tactical'],
    deathmatch: ['tactical', 'arena', 'expansive'],
    team: ['tactical', 'expansive'],
  };
  const personalityId = o.personality === 'auto' ? rng.pick(byMode[o.mode]) : o.personality;
  const personality = personalityOf(personalityId);
  // The layout: as asked, else one the personality likes that suits the mode.
  const suits = (l: LayoutId) => LAYOUTS[l].modes.includes(o.mode);
  const liked = personality.layouts.filter((l): l is Exclude<LayoutId, 'auto'> => l !== 'auto' && suits(l));
  const layout: Exclude<LayoutId, 'auto'> =
    o.layout !== 'auto' ? o.layout : rng.pick(liked.length ? liked : (LAYOUT_IDS.filter((l) => l !== 'auto' && suits(l)) as Exclude<LayoutId, 'auto'>[]));
  return { theme, setting, layout, personality, personalityId };
}

function zoneLook(kit: ThemeKit, rng: Rng, light: number): ZoneLook {
  const p = kit.presets;
  const anchor = rng.pick(p.rooms);
  const others = p.rooms.filter((x) => x.wall !== anchor.wall);
  const other = others.length ? rng.pick(others) : anchor;
  const hall = rng.pick(p.halls);
  const outdoor = rng.pick(p.outdoor);
  const cave = rng.pick(p.caves);
  const indoorCeil = (x: string, alt: string) => (x === SKY ? (alt === SKY ? 'ceil_concrete' : alt) : x);
  return {
    kit,
    wall: anchor.wall,
    accent: other.wall !== anchor.wall ? other.wall : hall.wall,
    floor: anchor.floor,
    alt: other.floor !== anchor.floor ? other.floor : hall.floor,
    corridor: hall.floor !== anchor.floor ? hall.floor : other.floor,
    ceiling: indoorCeil(anchor.ceiling, hall.ceiling),
    light,
    outdoor: { floor: outdoor.floor, wall: kit.theme.outdoorWall || outdoor.wall, preset: outdoor.id },
    cave: {
      wall: cave.wall,
      floor: cave.floor,
      ceiling: indoorCeil(cave.ceiling, 'ceil_cave'),
      preset: cave.id,
      tunnel: p.caves.find((x) => x.floor !== cave.floor)?.floor ?? (outdoor.floor !== cave.floor ? outdoor.floor : hall.floor),
    },
  };
}

function areaLooks(plan: Plan, zl: ZoneLook[], lookOf: number[], rng: Rng, dark: number): AreaLook[] {
  const out: AreaLook[] = [];
  const used = new Map<number, string>();
  for (const a of plan.areas) {
    const z = zl[lookOf[a.id]];
    const kit = z.kit;
    const role = a.role;
    const arch = a.archetype ? ROOM_ARCHETYPES[a.archetype] : undefined;
    const base =
      kit.theme.light.base + (RULES.light[role] ?? 0) + (arch?.light ?? 0) + (a.main ? RULES.light.mainBoost : 0) + (a.depth % 2 === 0 ? 5 : -5) + dark;
    const light = clamp(Math.round(base), a.main ? 22 : 14, 95);
    if (a.kind === 'yard') {
      out.push({
        preset: z.outdoor.preset,
        wall: z.outdoor.wall,
        floor: z.outdoor.floor,
        ceiling: SKY,
        light: clamp(light + 20, 30, 100),
        ceilingHeight: RULES.ceilings.yard,
      });
      continue;
    }
    if (a.kind === 'cave') {
      out.push({ preset: z.cave.preset, wall: z.cave.wall, floor: z.cave.floor, ceiling: z.cave.ceiling, light: clamp(light - 8, 14, 80), ceilingHeight: 12 });
      continue;
    }
    const list =
      role === 'boss'
        ? kit.presets.boss
        : role === 'hub' || a.big || role === 'mid'
          ? kit.presets.halls
          : role === 'side' || role === 'key'
            ? kit.presets.small
            : kit.presets.rooms;
    // No two linked rooms alike.
    const near = new Set(plan.links.filter((l) => l.a === a.id || l.b === a.id).map((l) => used.get(l.a === a.id ? l.b : l.a)));
    const choices = list.filter((p) => !near.has(p.id));
    const preset = rng.pick(choices.length ? choices : list);
    used.set(a.id, preset.id);
    const special = role === 'hub' || role === 'boss' || role === 'exit' || role === 'key';
    const byJob = arch?.height === 'tall' ? RULES.ceilings.big : arch?.height === 'low' ? RULES.ceilings.small : RULES.ceilings.room;
    const tall =
      role === 'boss'
        ? RULES.ceilings.hall + 4
        : a.big || role === 'hub' || role === 'mid'
          ? Math.max(RULES.ceilings.big, byJob)
          : role === 'side'
            ? Math.min(byJob, RULES.ceilings.room)
            : byJob;
    // Each room its own ceiling height round its kind's (never under a wall's height).
    const vary = role === 'boss' ? 0 : rng.pick(RULES.roomVary);
    out.push({
      preset: preset.id,
      wall: special ? z.accent : z.wall,
      floor: special ? z.alt : z.floor,
      ceiling: (role === 'hub' || role === 'mid') && preset.ceiling === SKY ? SKY : z.ceiling,
      light,
      ceilingHeight: Math.max(RULES.ceilings.small, tall + vary),
    });
  }
  return out;
}

function environmentFor(theme: ThemeProfile, o: GenOptions, rng: Rng): Environment {
  const e = theme.env;
  const sky = o.mood === 'day' ? 'sunny' : o.mood === 'dusk' ? 'dusk' : o.mood === 'night' || o.mood === 'dark' ? 'night' : rng.pick(e.skies);
  const weather = o.weather !== 'auto' ? o.weather : rng.pick(e.weather.length ? e.weather : ['none' as const]);
  return {
    sky,
    fogColor: e.fog,
    fogDensity: o.mood === 'dark' ? Math.min(100, e.fogDensity + 15) : e.fogDensity,
    ambientLight: o.mood === 'dark' ? Math.max(2, theme.light.ambient - 6) : o.mood === 'day' ? theme.light.ambient + 8 : theme.light.ambient,
    lightTint: theme.light.tint,
    music: null,
    rain: weather === 'storm' || (weather === 'none' && rng.chance(e.rain ?? 0)),
    ...(weather !== 'none' ? { weather, weatherStrength: rng.int(35, 70) } : {}),
  };
}

const MODE_TYPES: Record<GenMode, MapType[]> = {
  campaign: ['campaign', 'coop'],
  coop: ['coop', 'campaign'],
  horde: ['horde'],
  deathmatch: ['deathmatch'],
  team: ['team', 'deathmatch'],
};

/** Ids made from the code (the same every time), looking like the editor's own. */
function stableIds(level: Level, docs: StoryDocument[], seed: string): { level: Level; docs: StoryDocument[] } {
  const remap = new Map<string, string>();
  let n = 0;
  const id = (prefix: string) => {
    const h = hashString(`${seed}#${n++}`).toString(36).padStart(7, '0');
    const g = hashString(`${seed}@${n}`).toString(36).padStart(3, '0');
    return `${prefix}_${(h + g).slice(0, 10)}`;
  };
  remap.set(level.id, id('lvl'));
  for (const f of level.floors) {
    remap.set(f.id, id('flr'));
    for (const t of f.things) remap.set(t.id, id('thg'));
  }
  for (const d of docs) remap.set(d.id, id('doc'));
  for (const e of level.story.events) remap.set(e.id, id('evt'));
  const text = JSON.stringify({ level, docs }).replace(/"([A-Za-z0-9_-]+)"/g, (m, k: string) => (remap.has(k) ? `"${remap.get(k)}"` : m));
  return JSON.parse(text);
}

/** Build one map for one variation. Exported for tests. */
export function buildOnce(
  o: GenOptions,
  ctx: GenContext,
  attempt: number,
): Omit<GenResult, 'ms' | 'attempt' | 'ok'> & { placed: Placed; plan: Plan; built: Built } {
  const { theme, setting, layout, personality, personalityId } = resolve(o);
  const seedText = `${o.code}|${canonical(o)}|${attempt}`;
  const rng = new Rng(hashString(seedText));
  const kit = themeKit(theme);
  const mix = o.mixIn ? themeById(o.mixIn) : undefined;
  const mixKit = mix ? themeKit(mix) : null;
  const versus = o.mode !== 'campaign' && o.mode !== 'coop';
  const cx = RULES.complexity[o.complexity - 1];

  const plan = planMap(
    { mode: o.mode, setting, size: o.size, complexity: o.complexity, maze: o.maze, layout, personality, sketch: o.sketch ?? undefined },
    rng.fork('plan'),
  );
  placeRects(plan, rng.fork('rects'), personality.roomShare);
  assignHeights(plan, cx.heights, rng.fork('heights'), o.complexity >= 2 ? 2 : 0);
  assignArchetypes(plan, rng.fork('jobs'), personality, theme.id);
  const planProblems = validatePlan(plan, o.mode);

  // Zone looks: one per zone, and the mixed-in theme's (its zone: the last one, or side rooms on one-zone maps).
  const dark = o.mood === 'dark' ? -15 : o.mood === 'day' ? 6 : 0;
  const lr = rng.fork('looks');
  const zl: ZoneLook[] = Array.from({ length: plan.zones }, () => zoneLook(kit, lr, theme.light.base + dark));
  const lookOf = plan.areas.map((a) => a.zone);
  if (mixKit) {
    zl.push(zoneLook(mixKit, lr, mixKit.theme.light.base + dark));
    const mixIdx = zl.length - 1;
    for (const a of plan.areas)
      if ((plan.zones > 1 && a.zone === plan.zones - 1) || (plan.zones === 1 && (a.role === 'side' || a.role === 'boss') && a.id !== plan.start))
        lookOf[a.id] = mixIdx;
  }
  const looks = areaLooks(plan, zl, lookOf, lr, dark);

  let level = createLevel(`${theme.name} ${o.code}`, plan.W, plan.H);
  const built = buildGeometry(level.floors[0], {
    plan,
    zoneLooks: zl,
    looks,
    complexity: o.complexity,
    versus,
    rng: rng.fork('geometry'),
    lookOf,
    personality,
    propCap: Math.round(RULES.sizes[o.size].props * 0.6),
  });

  // GF: the theme left to chance: a mix of weapons from any theme, from the code alone (the same on every variation).
  const mixed = o.weapons === 'theme' && (o.themeByChance || !themeById(o.theme)) ? mixedArms(allArms(), new Rng(hashString(`arms|${o.code}|${o.mode}`))) : null;
  const arms = mixed ? mixed.arms : o.weapons === 'theme' ? kit.arms : o.weapons === 'any' ? allArms() : gameArms(ctx);
  // Theme weapons: the player starts with the theme's too (a sword and a bow on an ancient map, not a pistol), and a
  // mixed-in theme's strong weapon comes only when it shoots what the theme's weapons shoot.
  const loadout = mixed ? mixed.loadout : o.weapons === 'theme' ? themeLoadout(kit, ctx.startArms) : ctx.startArms;
  const kitAmmo = new Set(kit.arms.map((a) => a.ammo));
  const mixArms = mixKit ? mixKit.arms.filter((a) => a.tier >= 3 && kitAmmo.has(a.ammo)).slice(0, 1) : [];
  const placed = populate({
    plan,
    built,
    mode: o.mode,
    difficulty: o.difficulty,
    complexity: o.complexity,
    size: o.size,
    arms: o.weapons === 'theme' && !mixed ? [...arms, ...mixArms.filter((a) => !arms.some((b) => b.id === a.id))] : arms,
    startArms: loadout,
    boss: o.boss,
    monsters: o.monsters,
    hybrid: o.hybrid,
    rng: rng.fork('things'),
    personality,
  });
  let floor = placed.floor;
  if (plan.mirrored) floor = capFeatures(mirrorTeam(floor), built.zoneLooks, rng.fork('features-mirrored'));

  const env = environmentFor(theme, o, rng.fork('environment'));
  level = { ...level, floors: [floor], environment: env, story: { ...level.story, events: placed.events } };
  // The map's own start weapons, when the theme's differ from the game's.
  const sameStart = loadout.length === ctx.startArms.length && loadout.every((w) => ctx.startArms.includes(w));
  if (!sameStart) level = { ...level, startWeapons: loadout as WeaponId[] };
  const types = [
    ...MODE_TYPES[o.mode],
    ...(o.hybrid && o.mode === 'horde' ? ['deathmatch' as const] : o.hybrid && o.mode === 'deathmatch' ? ['horde' as const] : []),
  ];
  level = setMapTypes(level, {
    campaign: false,
    coop: false,
    deathmatch: false,
    team: false,
    horde: false,
    ...Object.fromEntries(types.map((t) => [t, true])),
  });
  level = { ...level, description: '' };
  const docs: StoryDocument[] = placed.notes.map((n, k) => ({
    id: `doc_gen${k}`,
    name: n.title,
    kind: 'note',
    title: n.title,
    author: '',
    date: '',
    pages: [{ text: n.text, image: null }],
    style: 'paper',
    background: null,
    audio: null,
  }));
  // Notes point at their documents.
  level = {
    ...level,
    floors: level.floors.map((fl) => ({
      ...fl,
      things: fl.things.map((t) => {
        const k = placed.notes.findIndex((n) => n.thing === t.id);
        return k >= 0 ? { ...t, props: { ...t.props, doc: docs[k].id } } : t;
      }),
    })),
  };
  const ids = stableIds(level, docs, seedText);
  level = ids.level;

  const music = o.music
    ? pickMusic({
        theme,
        mix: mix ?? null,
        mode: o.mode,
        setting,
        weather: env.weather ?? 'none',
        sky: env.sky,
        mood: o.musicMood,
        chaos: o.chaos,
        code: o.code,
        avoid: [],
      })
    : null;
  const check = checkMap(level, o.mode, placed.stats, ids.docs, o.size, o.hybrid, o.difficulty);
  if (planProblems.length) check.failures.unshift(...planProblems.map((p) => `plan: ${p.message}`));
  check.ok = check.failures.length === 0;
  const score = scoreLevel(level, o.mode, o.difficulty);
  // Floor levels: whole storeys (8 steps) the areas and balconies stand on.
  const storeys = new Set(plan.areas.map((a) => Math.round(a.floorHeight / 8)));
  for (const id of built.balconies.keys()) storeys.add(Math.round((plan.areas[id].floorHeight + 8) / 8));
  const levelsUsed = storeys.size;
  const sizeName = RULES.sizes[o.size].name;
  const summary: GenSummary = {
    line: `${sizeName} ${theme.name.toLowerCase()} ${settingWord(setting)}, ${levelsUsed} floor level${levelsUsed === 1 ? '' : 's'}${placed.stats.keys ? `, ${placed.stats.keys} key${placed.stats.keys === 1 ? '' : 's'}` : ''}, ${placed.stats.enemies} enemies${placed.stats.secrets ? `, ${placed.stats.secrets} secret${placed.stats.secrets === 1 ? '' : 's'}` : ''}`,
    code: o.code,
    theme: theme.id,
    themeName: theme.name,
    setting,
    settingName: settingWord(setting),
    mode: o.mode,
    size: o.size,
    complexity: o.complexity,
    minutes: RULES.sizes[o.size].minutes,
    enemies: placed.stats.enemies,
    keys: placed.stats.keys,
    secrets: placed.stats.secrets,
    levels: levelsUsed,
    music: music ? `${music.name} (${music.mood})` : null,
  };
  level = { ...level, description: summary.line };
  return {
    level,
    documents: ids.docs,
    music,
    summary,
    check,
    score,
    options: o,
    resolved: { theme: theme.id, setting, layout, personality: personalityId },
    placed,
    plan,
    built,
  };
}

function settingWord(s: SettingId): string {
  return { indoor: 'complex', town: 'town', wilderness: 'wilderness', caves: 'caves', fortress: 'fortress', ruins: 'ruins', arena: 'arena', mixed: 'outpost' }[
    s
  ];
}

function allArms() {
  const seen = new Set<string>();
  return allThemes()
    .flatMap((t) => themeKit(t).arms)
    .filter((a) => !seen.has(a.id) && (seen.add(a.id), true));
}

function gameArms(ctx: GenContext) {
  const all = allArms();
  const list = ctx.gameArms.map((id) => all.find((a) => a.id === id) ?? { id, tier: 2, ammo: null }).filter((a) => a.id);
  return list.length ? list : all.filter((a) => ['knife', 'pistol', 'shotgun', 'rifle', 'minigun', 'rocket'].includes(a.id));
}

/** Team maps: mirror the left half's things onto the right, red starts becoming blue ones. */
function mirrorTeam(f: Level['floors'][number]): Level['floors'][number] {
  const m = mirrorFloor(f);
  const W = f.width;
  const left = m.things.filter((t) => t.type !== 'player_start');
  const start = f.things.find((t) => t.type === 'player_start');
  const flip = (a: number) => (((180 - a) % 360) + 360) % 360;
  const right = left
    .filter((t) => t.x < W / 2 - 0.5 || Math.floor(t.x) !== W - 1 - Math.floor(t.x))
    .map((t) => ({
      ...t,
      id: `${t.id}_m`,
      x: W - t.x,
      y: t.y,
      angle: flip(t.angle),
      type: t.type === 'start_red' ? ('start_blue' as const) : t.type,
      ...(t.links ? { links: t.links.map((p) => ({ x: W - 1 - p.x, y: p.y })) } : {}),
    }));
  return { ...m, things: [...left, ...right, ...(start ? [start] : [])] };
}

/** Make a map. Tries the next variation (up to a limit) until one passes every check; the best one if none does. */
export function generateMap(raw: Partial<GenOptions>, ctx: GenContext = DEFAULT_CONTEXT, now: () => number = () => 0): GenResult {
  const o = normalizeOptions(raw);
  const t0 = now();
  let best: (ReturnType<typeof buildOnce> & { attempt: number }) | null = null;
  for (let attempt = 0; attempt < RULES.tries; attempt++) {
    const r = buildOnce(o, ctx, attempt);
    const good = r.check.ok && r.score.total >= RULES.bar;
    if (good) return finish(r, attempt, true);
    if (!best || (r.check.ok && !best.check.ok) || (r.check.ok === best.check.ok && r.score.total > best.score.total)) best = { ...r, attempt };
  }
  // None passed: simpler variations (fewer levels and keys, no maze), still from the same code, until one does.
  for (let k = 0; !best!.check.ok && k < 4; k++) {
    const simpler = { ...o, complexity: Math.max(1, o.complexity - 1 - k), maze: false, mixIn: k >= 2 ? null : o.mixIn };
    const r = buildOnce(simpler, ctx, 100 + k);
    if (r.check.ok) best = { ...r, attempt: 100 + k };
  }
  return finish(best!, best!.attempt, best!.check.ok);
  function finish(r: ReturnType<typeof buildOnce>, attempt: number, ok: boolean): GenResult {
    const { placed: _p, plan: _pl, built: _b, ...rest } = r;
    return { ...rest, attempt, ok, ms: Math.max(0, now() - t0) };
  }
}

/** A generated map's music again, avoiding some tracks ("Change music", a run's earlier maps), or in another mood. */
export function repickMusic(r: GenResult, avoid: string[], musicMood: MoodId | 'auto' = r.options.musicMood): MusicPick {
  const o = r.options;
  const theme = themeById(r.resolved.theme) ?? allThemes()[0];
  return pickMusic({
    theme,
    mix: o.mixIn ? (themeById(o.mixIn) ?? null) : null,
    mode: o.mode,
    setting: r.resolved.setting,
    weather: r.level.environment.weather ?? 'none',
    sky: r.level.environment.sky,
    mood: musicMood,
    chaos: o.chaos,
    code: o.code,
    avoid,
  });
}

/** The same map with other music (or none). */
export function withMusic(r: GenResult, m: MusicPick | null): GenResult {
  return { ...r, music: m, summary: { ...r.summary, music: m ? `${m.name} (${m.mood})` : null } };
}

export { allThemes, themeById } from './catalog';
export { SETTING_IDS, SETTING_INFO, THEMES } from './themes';
export { GEN_MODES, MODE_INFO, RULES, SIZE_IDS } from './rules';
