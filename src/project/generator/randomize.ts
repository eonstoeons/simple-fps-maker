/**
 * The randomizer ("Surprise me", Random map, Endless): options picked from a code, with any of them locked. Chaos 0 is
 * random but sensible (the theme's own settings, weapons and weather); 100 is wild (a second theme mixed in, weapons
 * from anywhere, any weather). Whatever it picks, the map still goes through the same mode and navigation rules.
 */
import { MOODS, type MoodId } from '../../music';
import { hashString, Rng } from '../../music/rng';
import { WEATHER_KINDS, type Difficulty } from '../types';
import { allThemes } from './catalog';
import { normalizeOptions, type GenOptions, type LightMood, type WeaponChoice } from './index';
import { GEN_MODES, SIZE_IDS, type SizeId } from './rules';
import { SETTING_IDS } from './themes';

/** Settings the randomizer can be told to leave alone. */
export type LockKey =
  | 'theme'
  | 'mode'
  | 'setting'
  | 'size'
  | 'complexity'
  | 'difficulty'
  | 'weapons'
  | 'mixIn'
  | 'boss'
  | 'weather'
  | 'mood'
  | 'music'
  | 'musicMood'
  /** CKGEN: campaign and co-op checkpoints (Off/Few/Normal/Many). */
  | 'checkpoints';
export const LOCK_KEYS: readonly LockKey[] = [
  'theme',
  'mode',
  'setting',
  'size',
  'complexity',
  'difficulty',
  'weapons',
  'mixIn',
  'boss',
  'weather',
  'mood',
  'music',
  'musicMood',
  'checkpoints',
];

/** Random options from `base` (the locked ones are kept), seeded by `base.code`. */
export function randomOptions(base: Partial<GenOptions>, locks: readonly LockKey[] = [], chaos = 20): GenOptions {
  const b = normalizeOptions({ ...base, chaos });
  const rng = new Rng(hashString(`random|${b.code}|${chaos}`));
  const wild = chaos / 100;
  const lock = new Set(locks);
  const keep = <K extends keyof GenOptions>(k: K & LockKey, v: () => GenOptions[K]): GenOptions[K] => (lock.has(k) ? b[k] : v());
  const themes = allThemes();
  const mode = keep('mode', () => rng.pick(GEN_MODES));
  const theme = keep('theme', () => rng.pick(themes).id);
  // GF: a theme picked here is left to chance (Weapons = Theme then mixes weapons from any theme); a locked one stays as it was.
  const themeByChance = lock.has('theme') ? !!b.themeByChance : true;
  const profile = themes.find((t) => t.id === theme) ?? themes[0];
  const versus = mode !== 'campaign' && mode !== 'coop';
  const sizes: SizeId[] = wild > 0.6 ? [...SIZE_IDS] : ['small', 'medium', 'medium', 'large'];
  return normalizeOptions({
    ...b,
    mode,
    theme,
    themeByChance,
    // Sensible: one of the theme's own settings. Wild: any.
    setting: keep('setting', () => (rng.chance(wild) ? rng.pick(SETTING_IDS) : rng.chance(0.5) ? rng.pick(profile.settings) : 'random')),
    size: keep('size', () => rng.pick(sizes)),
    complexity: keep('complexity', () => (wild > 0.5 ? rng.int(1, 5) : rng.int(2, 4))),
    difficulty: keep('difficulty', () => rng.pick<Difficulty>(['easy', 'medium', 'medium', 'hard'])),
    weapons: keep('weapons', () => (rng.chance(wild * 0.8) ? 'any' : rng.chance(0.3) ? 'game' : 'theme') as WeaponChoice),
    mixIn: keep('mixIn', () => (rng.chance(0.1 + wild * 0.6) ? rng.pick(themes.filter((t) => t.id !== theme)).id : null)),
    boss: keep('boss', () => !versus && rng.chance(0.35 + wild * 0.3)),
    monsters: versus && mode !== 'horde' ? rng.chance(wild * 0.5) : b.monsters,
    weather: keep('weather', () => (rng.chance(wild * 0.7) ? rng.pick(WEATHER_KINDS) : 'auto')),
    mood: keep('mood', () => (rng.chance(0.3 + wild * 0.5) ? rng.pick<LightMood>(['day', 'dusk', 'night', 'dark']) : 'auto')),
    maze: rng.chance(wild * 0.15) && !versus,
    music: b.music,
    musicMood: keep('musicMood', () => (rng.chance(wild * 0.5) ? rng.pick(MOODS).id : ('auto' as MoodId | 'auto'))),
    layout: 'auto',
    personality: 'auto',
    sketch: null,
    // CKGEN: from its own stream (so every other pick for a code stays as it was): mostly Normal, never Off unless locked.
    checkpoints: keep('checkpoints', () => new Rng(hashString(`random|${b.code}|checkpoints`)).pick(['few', 'normal', 'normal', 'normal', 'many'] as const)),
  });
}
