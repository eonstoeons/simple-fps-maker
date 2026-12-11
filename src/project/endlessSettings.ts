/** Endless mode's settings (Game settings → Endless): defaults and tidying, with nothing else imported (normalize.ts uses it). */
import type { EndlessSettings, GameSettings } from './types';
import { isDuration } from './powers';

export const ENDLESS_DEFAULTS: EndlessSettings = {
  on: false,
  randomMap: false,
  themes: [],
  size: 'small',
  complexity: 2,
  climb: 1,
  keepWeapons: true,
  music: true,
};

export const SIZES: EndlessSettings['size'][] = ['small', 'medium', 'large', 'huge'];

/** A project's Endless settings (the defaults when it has none). */
export function endlessOf(s: Pick<GameSettings, 'endless'>): EndlessSettings {
  return s.endless ?? ENDLESS_DEFAULTS;
}

/** Tidy Endless settings from a saved project. */
export function normalizeEndless(raw: unknown): EndlessSettings {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<Record<keyof EndlessSettings, unknown>>;
  const d = ENDLESS_DEFAULTS;
  const num = (v: unknown, lo: number, hi: number, def: number) =>
    typeof v === 'number' && Number.isFinite(v) ? Math.max(lo, Math.min(hi, Math.round(v))) : def;
  return {
    on: r.on === true,
    randomMap: r.randomMap === true,
    themes: Array.isArray(r.themes)
      ? [...new Set(r.themes.filter((t): t is string => typeof t === 'string' && t.length > 0 && t.length < 40))].slice(0, 30)
      : [],
    size: SIZES.includes(r.size as EndlessSettings['size']) ? (r.size as EndlessSettings['size']) : d.size,
    complexity: num(r.complexity, 1, 5, d.complexity),
    climb: num(r.climb, 0, 2, d.climb),
    keepWeapons: r.keepWeapons !== false,
    music: r.music !== false,
    // Only written when not the default, so older projects read back unchanged.
    ...(r.route === 'exploring' || r.route === 'complex' ? { route: r.route } : {}),
    ...(r.checkpoints === 'off' || r.checkpoints === 'few' || r.checkpoints === 'many' ? { checkpoints: r.checkpoints } : {}),
    ...(r.enemyDensity === 'sparse' || r.enemyDensity === 'increased' || r.enemyDensity === 'heavy' ? { enemyDensity: r.enemyDensity } : {}),
    // PWR: power-ups on each map and how long each lasts (only when on).
    ...(isDuration(r.powerups) ? { powerups: r.powerups } : {}),
  };
}
