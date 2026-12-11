/**
 * Endless mode: generated maps one after another, from a running code (the same starting code plays the same run),
 * harder as it goes. Pure: the title screen (src/player/EndlessRun.tsx) asks for each map in turn. Its settings are
 * Game settings → Endless (settings.endless; missing in older projects: off).
 */
import { hashString } from '../music/rng';
import { allThemes } from './generator/catalog';
import { generateMap, nextCode, repickMusic, withMusic, type GenResult } from './generator';
import { contextOf } from './generator/project';
import type { LayoutSignature } from './generator/signature';
import type { Difficulty, EndlessSettings, Project } from './types';
import { SIZES, endlessOf } from './endlessSettings';

const LADDER: Difficulty[] = ['easy', 'medium', 'hard', 'insane'];

export { ENDLESS_DEFAULTS, endlessOf, normalizeEndless } from './endlessSettings';

/** What the n-th map of a run (from 0) is like: its theme, size, complexity and difficulty. */
export function endlessStep(e: EndlessSettings, start: string, n: number) {
  const known = allThemes().map((t) => t.id);
  const themes = e.themes.filter((t) => known.includes(t));
  const pool = themes.length ? themes : known;
  const code = nextCode(start, n);
  // Every few maps one step harder: complexity first, then difficulty, then size.
  const every = [5, 3, 2][e.climb] ?? 3;
  const up = Math.floor(n / every);
  const complexity = Math.min(5, e.complexity + Math.floor(up / 2));
  const difficulty = LADDER[Math.min(3, Math.floor((up + 1) / 2))];
  const size = SIZES[Math.min(3, SIZES.indexOf(e.size) + Math.floor(up / 3))];
  const theme = pool[(hashString(`${start}|${n}`) >>> 0) % pool.length];
  // GF: no themes chosen: the theme is left to chance, so the weapons are a random mix from any theme.
  return { code, theme, complexity, difficulty, size, themeByChance: !themes.length };
}

/**
 * The layouts of the maps a run has made (by project, start code, settings and map number), so each next map can
 * avoid the two before it without making them again: a run asks for its maps in order, so each is made once. A map
 * asked for out of order makes the ones before it first (the same start code always plays the same run).
 */
const made = new Map<string, LayoutSignature | null>();
const MADE_MAX = 96;

/** The n-th map of a run (from 0), never twice the same track in a row. */
export function endlessMap(project: Project, start: string, n: number, lastTrack: string | null = null): GenResult {
  const r = endlessMade(project, start, n);
  // The same tune as the map before: the next best one.
  if (r.music && lastTrack && (r.music.track ?? r.music.name) === lastTrack) return withMusic(r, repickMusic(r, [lastTrack]));
  return r;
}

/** The n-th map of a run, laid out unlike the two before it (their layouts from `made`, made first when missing). */
function endlessMade(project: Project, start: string, n: number): GenResult {
  const e = endlessOf(project.settings);
  const key = (k: number) => `${project.id}|${start}|${JSON.stringify(e)}|${k}`;
  const layoutOf = (k: number): LayoutSignature | null => {
    if (k < 0) return null;
    if (!made.has(key(k))) endlessMade(project, start, k);
    return made.get(key(k)) ?? null;
  };
  const avoid = [layoutOf(n - 1), layoutOf(n - 2)].filter((x): x is LayoutSignature => !!x);
  const opts = { ...endlessStep(e, start, n), mode: 'campaign' as const, music: e.music, boss: n % 4 === 3, setting: 'random' as const, route: e.route ?? ('straightforward' as const), checkpoints: e.checkpoints ?? ('normal' as const), ...(e.enemyDensity ? { enemyDensity: e.enemyDensity } : {}), ...(e.powerups ? { powerups: e.powerups } : {}) };
  let r = generateMap(opts, { ...contextOf(project), ...(avoid.length ? { avoid } : {}) });
  // Fail closed: a map that did not pass is never played; the next codes are tried instead (the same each time).
  for (let k = 1; !r.ok && k <= 6; k++) r = generateMap({ ...opts, code: nextCode(opts.code, 1000 + k) }, { ...contextOf(project), ...(avoid.length ? { avoid } : {}) });
  made.delete(key(n));
  made.set(key(n), r.signature ?? null);
  while (made.size > MADE_MAX) made.delete(made.keys().next().value!);
  return r;
}
