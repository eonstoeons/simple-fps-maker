/**
 * Pure Boomer Shooter Mode: the settings a generated map is made from, and tidying them (normalize.ts uses this, so it
 * imports nothing heavy). The map's name is not a setting: the same settings and seed make the same map whatever it is
 * called.
 */
import type { Difficulty } from '../types';

/** A theme id (themes.ts), or 'random' (a theme from the seed), or 'everything' (theme, size, mix and pace from the seed). */
export type BoomerThemeChoice = string;
export type BoomerSize = 'small' | 'medium' | 'large';
/** How much fighting: calm (more exploring), normal, intense (waves and arenas). */
export type BoomerIntensity = 'calm' | 'normal' | 'intense';
/** Indoors, outdoors, both, or let the theme decide. */
export type BoomerMix = 'auto' | 'indoor' | 'outdoor' | 'mixed';

export interface BoomerSettings {
  theme: BoomerThemeChoice;
  /** The seed: a map code such as "K7QM-29XA" (any letters and digits). */
  seed: string;
  size: BoomerSize;
  difficulty: Difficulty;
  intensity: BoomerIntensity;
  mix: BoomerMix;
}

export const BOOMER_SIZES: readonly BoomerSize[] = ['small', 'medium', 'large'];
export const BOOMER_INTENSITIES: readonly BoomerIntensity[] = ['calm', 'normal', 'intense'];
export const BOOMER_MIXES: readonly BoomerMix[] = ['auto', 'indoor', 'outdoor', 'mixed'];
const DIFFICULTIES: readonly Difficulty[] = ['easy', 'medium', 'hard', 'insane'];

export const BOOMER_DEFAULTS: BoomerSettings = { theme: 'random', seed: 'AAAA-AAAA', size: 'medium', difficulty: 'medium', intensity: 'normal', mix: 'auto' };

/** A tidy seed: upper case letters, digits and dashes (the generator's map code). */
export function cleanSeed(v: unknown): string {
  const s = String(v ?? '')
    .toUpperCase()
    .replace(/[^A-Z0-9-]/g, '')
    .slice(0, 24);
  return s || 'AAAA-AAAA';
}

/** Tidy settings from anywhere (a saved file, a script, the window). Unknown values become the defaults. */
export function normalizeBoomerSettings(raw: unknown): BoomerSettings {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const pick = <T extends string>(v: unknown, list: readonly T[], def: T): T => (list.includes(v as T) ? (v as T) : def);
  const theme = typeof r.theme === 'string' && /^[a-z0-9_]{1,40}$/.test(r.theme) ? r.theme : BOOMER_DEFAULTS.theme;
  return {
    theme,
    seed: cleanSeed(r.seed),
    size: pick(r.size, BOOMER_SIZES, BOOMER_DEFAULTS.size),
    difficulty: pick(r.difficulty, DIFFICULTIES, BOOMER_DEFAULTS.difficulty),
    intensity: pick(r.intensity, BOOMER_INTENSITIES, BOOMER_DEFAULTS.intensity),
    mix: pick(r.mix, BOOMER_MIXES, BOOMER_DEFAULTS.mix),
  };
}

/** The settings in a fixed order (for seeds and records; never depends on key order). */
export function settingsKey(s: BoomerSettings): string {
  return [s.theme, s.seed, s.size, s.difficulty, s.intensity, s.mix].join('|');
}
