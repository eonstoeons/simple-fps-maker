/**
 * Pure Boomer Shooter Mode: a whole map from a theme, a seed and a few settings, built on the map generator
 * (generator/index.ts) and then made a boomer shooter map by the passes in passes.ts, reviewed by review.ts, and
 * repaired in place or tried again (a fixed, small number of times).
 *
 * Deterministic: the same settings and seed make the same map on every machine (no clock, no Math.random, no
 * network); the map's name plays no part. The project's history only steers which new seed is picked
 * (pickNovelSeed); a seed typed in is used as it is.
 */
import { Rng, hashString } from '../../music/rng';
import { duplicateMap } from '../maps';
import { isMadeMusic } from '../music';
import { normalizeProject } from '../normalize';
import { checkGenerated } from '../playable/gate';
import { modesOf } from '../playable/project';
import { repairMap } from '../playable/repair';
import { WEAPON_AMMO } from '../rules';
import type { Level, Project, WeaponId } from '../types';
import { DEFAULT_CONTEXT, codeFrom, generateMap, type GenContext, type GenOptions, type GenResult } from '../generator';
import { themeById, themeKit } from '../generator/catalog';
import { placeKindById } from '../generator/places';
import { RULES } from '../generator/rules';
import { addGenerated } from '../generator/project';
import type { SettingId } from '../generator/themes';
import { mapFeatures, mapShape, mostAlike } from './history';
import { GENERATOR_VERSION, HISTORY_LIMIT, sealLevel, type GeneratedMap, type GeneratedWorld, type GenerationHistoryEntry } from './record';
import { reviewMap, type Review } from './review';
import { ammoPass, castPass, economyPass, lookPass, secretCluePass, secretPass, weaponPass } from './passes';
import { BOOMER_DEFAULTS, normalizeBoomerSettings, type BoomerIntensity, type BoomerMix, type BoomerSettings, type BoomerSize } from './settings';
import { BOOMER_THEMES, boomerTheme, type BoomerTheme } from './themes';

export interface ResolvedWorld {
  theme: BoomerTheme;
  partner: BoomerTheme | null;
  place: string;
  setting: SettingId;
  size: BoomerSize;
  intensity: BoomerIntensity;
  mix: BoomerMix;
  /** Design personalities to try, in order (generator/archetypes.ts). */
  personalities: string[];
  complexity: number;
  boss: boolean;
}

const WANT: Record<Exclude<BoomerMix, 'auto'>, SettingId[]> = {
  indoor: ['indoor', 'caves', 'fortress'],
  outdoor: ['wilderness', 'town', 'ruins'],
  mixed: ['mixed', 'town', 'fortress'],
};

/** What the settings and seed turn into: Random theme and Random everything resolved from the seed alone. */
export function resolveWorld(s: BoomerSettings): ResolvedWorld {
  const rng = new Rng(hashString(`pbs|world|${s.seed}|${s.theme}`));
  const everything = s.theme === 'everything';
  const theme = (!everything && boomerTheme(s.theme)) || BOOMER_THEMES[rng.int(0, BOOMER_THEMES.length - 1)];
  const size: BoomerSize = everything ? rng.pick(['small', 'medium', 'medium', 'large'] as const) : s.size;
  const intensity: BoomerIntensity = everything ? rng.pick(['calm', 'normal', 'normal', 'intense'] as const) : s.intensity;
  const mix: BoomerMix = everything ? rng.pick(['auto', 'indoor', 'outdoor', 'mixed'] as const) : s.mix;
  const partnerId = everything && theme.partners?.length && rng.chance(0.4) ? rng.pick(theme.partners) : null;
  const partner = (partnerId && boomerTheme(partnerId)) || null;
  // The place: one of the theme's that suits indoors / outdoors as asked.
  const places = theme.places.map((id) => placeKindById(id)).filter((p): p is NonNullable<typeof p> => !!p);
  const want = mix === 'auto' ? null : WANT[mix];
  const fits = want ? places.filter((p) => p.settings.some((x) => want.includes(x))) : places;
  const place = rng.pick(fits.length ? fits : places);
  const own = want ? place.settings.filter((x) => want.includes(x)) : place.settings;
  const setting = own.length ? rng.pick(own) : want ? want[0] : place.settings[0];
  // Boomer pacing: arenas and loops, more of them the more intense.
  const options: Record<BoomerIntensity, string[]> = {
    calm: ['explorer', 'hybrid', 'expansive', 'explorer+arena'],
    normal: ['hybrid+arena', 'arena+explorer', 'tactical+arena', 'expansive', 'hybrid'],
    intense: ['arena', 'arena+expansive', 'tactical+arena', 'arena+hybrid'],
  };
  const list = options[intensity];
  const first = rng.int(0, list.length - 1);
  const personalities = list.map((_, k) => list[(first + k) % list.length]);
  const complexity = Math.min(5, { calm: 2, normal: 3, intense: 4 }[intensity] + (size === 'large' ? 1 : 0));
  const boss = size !== 'small' || intensity === 'intense';
  return { theme, partner, place: place.id, setting, size, intensity, mix, personalities, complexity, boss };
}

/** The generator's options for one variation of a world. */
function optionsFor(s: BoomerSettings, w: ResolvedWorld, variation: number): Partial<GenOptions> {
  const atmosphere = ({ calm: 'tense', normal: 'action', intense: 'siege' } as const)[w.intensity];
  return {
    theme: w.theme.base,
    mode: 'campaign',
    setting: w.setting,
    size: w.size,
    complexity: Math.max(1, w.complexity - (variation >= 2 ? 1 : 0)),
    difficulty: s.difficulty,
    weapons: 'theme',
    mixIn: w.partner && w.partner.base !== w.theme.base ? w.partner.base : null,
    boss: w.boss,
    monsters: false,
    hybrid: false,
    weather: 'auto',
    mood: 'auto',
    maze: false,
    code: s.seed,
    music: true,
    musicMood: 'auto',
    chaos: 20,
    layout: 'auto',
    personality: w.personalities[variation % w.personalities.length],
    sketch: null,
    brief: {
      missionId: 'pbs',
      title: '',
      place: '',
      placeKind: w.place,
      condition: w.theme.condition ?? 'damaged',
      atmosphere,
      combat: { calm: 0.35, normal: 0.6, intense: 0.85 }[w.intensity],
      exploration: { calm: 0.85, normal: 0.65, intense: 0.5 }[w.intensity],
    },
  };
}

export interface BoomerResult {
  settings: BoomerSettings;
  world: ResolvedWorld;
  /** The generator's result (its map replaced by the finished one). */
  gen: GenResult;
  /** The finished map, with its record (sealed when it is put in a project). */
  level: Level;
  review: Review;
  /** What the passes did, in plain words. */
  notes: string[];
  /** Its entry for the project's history. */
  entry: GenerationHistoryEntry;
  /** Which variation was used (0 = the first; 100 and up: the simpler fallback). */
  variation: number;
  /**
   * Passed every fatal check, PROG's strict playability gate included (owner spec Part 6). A map that is not ok is
   * never put in a project (boomerIntoProject refuses it; the editor says why).
   */
  ok: boolean;
  /** Made by the simpler fallback layout (the preferred ones could not be proved playable). */
  fallback: boolean;
}

/** Why a map was held back, in plain words (empty when it is ok). */
export function heldBackNote(r: BoomerResult): string {
  if (r.ok) return '';
  const p = r.review.passes.find((x) => !x.ok && x.notes.length && (x.n === 3 || x.n === 2 || x.n === 8 || x.n === 1));
  const why = p?.notes[0].replace(/^cannot be finished properly: /, '');
  return `This map was held back because it can't be finished properly${why ? `: ${why}` : ''}. Try another seed or other settings.`;
}

/** The simpler fallback (owner spec 6.3): one storey, few or no keys, one clear way forward, no maze, no boss. */
function simpleOptions(s: BoomerSettings, w: ResolvedWorld, variation: number): Partial<GenOptions> {
  return {
    ...optionsFor(s, w, variation),
    complexity: 1,
    maze: false,
    mixIn: null,
    route: 'straightforward',
    form: 'linear',
    layout: 'line',
    boss: false,
  };
}

/** Weapons that fit a world: the base kit's, the start weapons, a partner kit's. */
function armsOf(w: ResolvedWorld, level: Level): Set<string> {
  const ids = new Set<string>();
  for (const t of [w.theme, ...(w.partner ? [w.partner] : [])]) {
    const base = themeById(t.base);
    if (base) for (const a of themeKit(base).arms) ids.add(a.id);
  }
  for (const id of level.startWeapons ?? []) ids.add(id);
  return ids;
}

function tierLookup(w: ResolvedWorld): (id: string) => number {
  const base = themeById(w.theme.base);
  const arms = base ? themeKit(base).arms : [];
  return (id) => arms.find((a) => a.id === id)?.tier ?? 2;
}

const MAX_VARIATIONS = 3;
const MAX_REPAIRS = 3;
/** Fallback tries (simpler layouts), after the variations. Bounded: never an endless loop. */
const MAX_FALLBACKS = 4;

/** Make a Pure Boomer Shooter map. `history`: the project's (only to report how alike it is to maps made before). */
export function generateBoomer(raw: Partial<BoomerSettings>, ctx: GenContext = DEFAULT_CONTEXT, history: readonly GenerationHistoryEntry[] = []): BoomerResult {
  const s = normalizeBoomerSettings({ ...BOOMER_DEFAULTS, ...raw });
  const w = resolveWorld(s);
  let best: BoomerResult | null = null;
  // How good, leaving out Originality (9): which variation is kept must not depend on the project's history, so a
  // seed always makes the same map.
  const good = (r: BoomerResult) => r.review.passes.filter((p) => p.ok && p.n !== 9).length;
  const keep = (r: BoomerResult) => {
    if (!best || r.review.fatal.length < best.review.fatal.length || (r.review.fatal.length === best.review.fatal.length && good(r) > good(best))) best = r;
  };
  for (let v = 0; v < MAX_VARIATIONS; v++) {
    const r = buildVariation(s, w, ctx, v, history);
    if (r.ok) return r;
    keep(r);
  }
  // None proved playable: the simpler fallback, still from the same seed (every other try without the added secret
  // closets, in case one of them is what fails).
  for (let k = 0; k < MAX_FALLBACKS; k++) {
    const r = buildVariation(s, w, ctx, 100 + k, history);
    if (r.ok) return r;
    keep(r);
  }
  return best!;
}

/** One variation by number (0, 1, 2: the preferred layouts; 100 and up: the simpler fallback), for tests. */
export function boomerVariation(raw: Partial<BoomerSettings>, v: number, ctx: GenContext = DEFAULT_CONTEXT): BoomerResult {
  const s = normalizeBoomerSettings({ ...BOOMER_DEFAULTS, ...raw });
  return buildVariation(s, resolveWorld(s), ctx, v, []);
}

function buildVariation(s: BoomerSettings, w: ResolvedWorld, ctx: GenContext, v: number, history: readonly GenerationHistoryEntry[]): BoomerResult {
  const simple = v >= 100;
  const gen = generateMap(simple ? simpleOptions(s, w, v) : optionsFor(s, w, v), ctx);
  const rng = new Rng(hashString(`pbs|passes|${s.seed}|${s.theme}|${v}`));
  const notes: string[] = [];
  // No story notes: this mode is all play.
  let level: Level = { ...gen.level, floors: gen.level.floors.map((f) => ({ ...f, things: f.things.filter((t) => t.type !== 'document') })) };
  level = lookPass(level, w.theme, rng.fork('look'));
  const cast = castPass(level, w.theme, w.partner, rng.fork('cast'));
  level = cast.level;
  notes.push(
    `${cast.swapped} creatures cast for the ${w.theme.name} theme${cast.removed ? `, ${cast.removed} left out (nothing of the theme fits there)` : ''}`,
  );
  const sizeRule = RULES.sizes[w.size];
  const budget = sizeRule.props + sizeRule.enemies * 2;
  // The ammunition follows the cast (more for tougher creatures, less for weaker).
  const castRatio = cast.healthBefore ? cast.healthAfter / cast.healthBefore : 1;
  const ammo = ammoPass(level, castRatio, budget);
  level = ammo.level;
  if (ammo.ammoRatio !== 1) notes.push(`ammunition ×${ammo.ammoRatio.toFixed(2)} for creatures ×${castRatio.toFixed(2)} as tough`);
  const weap = weaponPass(level, tierLookup(w));
  level = weap.level;
  if (weap.moved) notes.push(`the ${weap.moved} moved away from the start, to be earned`);
  const eco = economyPass(level, w.theme, { size: w.size, difficulty: s.difficulty, intensity: w.intensity, budget }, rng.fork('economy'));
  level = eco.level;
  notes.push(...eco.added);
  // Secrets: one on Medium maps, two on Large, if the generator made fewer (none added on odd fallback tries).
  const sec = secretPass(
    level,
    simple && v % 2 === 1 ? 0 : { small: 0, medium: 1, large: 2 }[w.size],
    ['pickup_armor', 'power_mega', 'power_backpack', 'pickup_medkit'],
    rng.fork('secrets'),
  );
  level = sec.level;
  if (sec.made) notes.push(`${sec.made} secret closet${sec.made === 1 ? '' : 's'} added`);
  const clues = secretCluePass(level, budget);
  level = clues.level;
  if (clues.clues) notes.push(`${clues.clues} secret door${clues.clues === 1 ? '' : 's'} given a clue`);

  const arms = armsOf(w, level);
  const healthRatio = castRatio / ammo.ammoRatio;
  const sizeName = sizeRule.name;
  const place = placeKindById(w.place);
  const foes = () => level.floors[0].things.filter((t) => t.type.startsWith('enemy_')).length;
  const secrets = () => level.floors[0].cells.filter((c) => c.secret && c.door).length;
  const world: GeneratedWorld = {
    theme: w.theme.id,
    themeName: w.theme.name,
    place: w.place,
    placeName: place?.name ?? w.place,
    setting: w.setting,
    layout: gen.resolved.layout,
    size: w.size,
    intensity: w.intensity,
    mix: w.mix,
    partner: w.partner?.id ?? '',
  };
  const entryOf = (l: Level): GenerationHistoryEntry => ({
    seed: s.seed,
    theme: w.theme.id,
    place: w.place,
    layout: gen.resolved.layout,
    setting: w.setting,
    size: w.size,
    // As a file opened again keeps them (record.ts normalizeHistory).
    features: mapFeatures(l, { theme: w.theme.id, place: w.place, layout: gen.resolved.layout, setting: w.setting, size: w.size })
      .map((f) => f.slice(0, 40))
      .slice(0, 80),
    shape: mapShape(l),
  });
  // PROG's strict gate on the map as it is now (after every pass), once per version of it, in every mode it can be
  // played in (co-op, when it has co-op starts, covers playing it alone too). Gated on ok, not just finishable.
  let gated: { level: Level; result: { ok: boolean; failures: string[] } } | null = null;
  const gate = () => {
    if (gated?.level !== level) {
      const modes = modesOf(level).filter((m) => m === 'campaign' || m === 'coop');
      const results = (modes.length ? modes : (['campaign'] as const)).map((m) => checkGenerated(level, m));
      gated = { level, result: { ok: results.every((r) => r.ok), failures: results.flatMap((r) => r.failures.map((f) => f.message)) } };
    }
    return gated.result;
  };
  const run = () =>
    reviewMap({
      level,
      theme: w.theme,
      partner: w.partner,
      arms,
      size: w.size,
      difficulty: s.difficulty,
      budget,
      healthRatio,
      alike: mostAlike(entryOf(level), history),
      boss: w.boss,
      playable: gate(),
    });
  let review = run();
  // Not proved playable: PROG's targeted repairs first (a key moved, a door's lock put right…), then check again.
  if (review.fatal.includes('playable')) {
    const fixed = repairMap(level, { mode: modesOf(level).includes('coop') ? 'coop' : 'campaign', strict: true }, 6);
    if (fixed.result.ok && fixed.level !== level) {
      level = fixed.level;
      notes.push(...fixed.done.map((x) => `playability repair: ${x}`));
      review = run();
    }
  }
  // Repairs in place (bounded): what cannot be reached goes, and decorations over the budget go.
  for (let k = 0; k < MAX_REPAIRS && review.fatal.length; k++) {
    const tech = review.passes.find((p) => p.n === 8)!;
    if (tech.ok) break;
    const f = level.floors[0];
    const bad = new Set(tech.notes.filter((n) => n.startsWith('cannot reach')).map((n) => n.replace(/.* at \((\d+), (\d+)\)$/, '$1,$2')));
    let things = f.things.filter((t) => !(/^(pickup_|ammo_|power_)/.test(t.type) && bad.has(`${Math.floor(t.x)},${Math.floor(t.y)}`)));
    const over = things.length - budget;
    if (over > 0) {
      const decos = things.filter((t) => t.type === 'decoration' && t.props.solid !== true).slice(-over);
      things = things.filter((t) => !decos.includes(t));
    }
    if (things.length === f.things.length) break;
    notes.push(`repair: ${f.things.length - things.length} unreachable or extra things taken out`);
    level = { ...level, floors: [{ ...f, things }, ...level.floors.slice(1)] };
    review = run();
  }
  const summary = `${sizeName} ${w.theme.name.toLowerCase()}: ${(place?.name ?? w.place).toLowerCase()}, ${foes()} creatures, ${secrets()} secret${secrets() === 1 ? '' : 's'}`;
  const record: GeneratedMap = { kind: 'boomer', locked: true, settings: s, world, summary, version: GENERATOR_VERSION, seal: '' };
  level = { ...level, description: summary, generated: record };
  return {
    settings: s,
    world: w,
    gen: { ...gen, level, documents: [] },
    level,
    review,
    notes,
    entry: entryOf(level),
    variation: v,
    ok: !review.fatal.length,
    fallback: simple,
  };
}

/**
 * A new seed for these settings that makes a map unlike those made before in the project: a few candidates from
 * `start` (a random number from the window), the first unlike enough, else the least alike. Returns its map too.
 */
export function pickNovelSeed(
  raw: Partial<BoomerSettings>,
  start: number,
  ctx: GenContext = DEFAULT_CONTEXT,
  history: readonly GenerationHistoryEntry[] = [],
  tries = 3,
): { result: BoomerResult; alike: number; tried: number } {
  let best: { result: BoomerResult; alike: number } | null = null;
  let held: BoomerResult | null = null;
  let k = 0;
  // A seed whose map is held back (not proved playable) is skipped: a few more tries then (bounded).
  for (; k < tries + 3 && !(k >= tries && best); k++) {
    const seed = codeFrom(hashString(`${start}#${k}`) ^ start);
    const result = generateBoomer({ ...raw, seed }, ctx, history);
    if (!result.ok) {
      held ??= result;
      continue;
    }
    const alike = mostAlike(result.entry, history);
    if (!best || alike < best.alike) best = { result, alike };
    if (alike < 0.7 || !history.length) return { ...best, tried: k + 1 };
  }
  return best ? { ...best, tried: k } : { result: held!, alike: mostAlike(held!.entry, history), tried: k };
}

/**
 * Put a generated map in a project: a new map (named `name`), or in place of map `replaceId` (Regenerate, New seed,
 * new settings: the same map id, name and place in the list, so the start map and episodes still point at it). The
 * map is sealed (lock.ts accepts it) and its entry added to the project's history.
 */
export function boomerIntoProject(
  project: Project,
  r: BoomerResult,
  o: { name?: string; replaceId?: string; episode?: string | null } = {},
): { project: Project; levelId: string } {
  // Never a map that was not proved playable (owner spec Part 6): the editor shows why instead.
  if (!r.ok) throw new Error(heldBackNote(r));
  const old = o.replaceId ? project.levels.find((l) => l.id === o.replaceId) : undefined;
  const name = (o.name?.trim() || old?.name || r.world.theme.name).slice(0, 80);
  const added = addGenerated(project, { ...r.gen, level: r.level }, { name, episode: old ? null : o.episode });
  const fresh = added.project.levels.find((l) => l.id === added.levelId)!;
  // A tune made for this map now (not one the project had already, unless it was this map's own) is the map's own.
  const tune = added.musicId && (!project.assets.some((a) => a.id === added.musicId) || added.musicId === old?.generated?.music) ? added.musicId : null;
  let level = sealLevel({ ...fresh, generated: { ...r.level.generated!, ...(tune ? { music: tune } : {}) } });
  let levels = added.project.levels.filter((l) => l.id !== added.levelId);
  if (old) level = { ...level, id: old.id, name, ...(old.picture !== undefined ? { picture: old.picture } : {}) };
  // As a saved file opened again gives it back (the same text through save and reopen), sealed.
  level = sealLevel(normalizeProject({ levels: [level], assets: added.project.assets }).project.levels[0] ?? level);
  if (old) levels = levels.map((l) => (l.id === old.id ? level : l));
  else levels = [...levels, level];
  const history = [...(project.generationHistory ?? []), r.entry].slice(-HISTORY_LIMIT);
  let out: Project = { ...added.project, levels, generationHistory: history };
  // The replaced map's own tune goes with it, when nothing else in the project uses it (Undo brings both back).
  const own = old?.generated?.music;
  if (own && own !== level.environment.music && isMadeMusic(out.assets.find((a) => a.id === own))) {
    const rest = JSON.stringify({ ...out, assets: out.assets.filter((a) => a.id !== own) });
    if (!rest.includes(`"${own}"`)) out = { ...out, assets: out.assets.filter((a) => a.id !== own) };
  }
  return { project: out, levelId: level.id };
}

/** "Make an editable copy": an ordinary map with the locked map's content, next to it. The locked map stays as it is. */
export function editableCopy(project: Project, levelId: string): { project: Project; levelId: string } | null {
  const src = project.levels.find((l) => l.id === levelId);
  if (!src) return null;
  const copy = duplicateMap(src, `${src.name} (editable)`.slice(0, 80));
  delete copy.generated;
  const i = project.levels.findIndex((l) => l.id === levelId);
  const levels = [...project.levels];
  levels.splice(i + 1, 0, copy);
  return { project: { ...project, levels }, levelId: copy.id };
}

/** The ammunition a weapon uses (for tests and the panel). */
export const ammoOf = (id: string) => WEAPON_AMMO[id as WeaponId] ?? null;
