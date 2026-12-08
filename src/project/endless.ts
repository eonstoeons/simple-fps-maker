/**
 * Endless mode: generated maps one after another, from a running code (the same starting code plays the same run),
 * harder as it goes. Pure: the title screen (src/player/EndlessRun.tsx) asks for each map in turn. Its settings are
 * Game settings → Endless (settings.endless; missing in older projects: off).
 */
import { hashString } from '../music/rng';
import { allThemes } from './generator/catalog';
import { generateMap, nextCode, repickMusic, withMusic, type GenResult } from './generator';
import { contextOf } from './generator/project';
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

/** The n-th map of a run (from 0), never twice the same track in a row. */
export function endlessMap(project: Project, start: string, n: number, lastTrack: string | null = null): GenResult {
  const e = endlessOf(project.settings);
  const opts = (k: number) => ({ ...endlessStep(e, start, k), mode: 'campaign' as const, music: e.music, boss: k % 4 === 3, setting: 'random' as const });
  // Not the layout of the two maps before (made again without music: the same walls, so the same run from the same code).
  const avoid = [n - 1, n - 2]
    .filter((k) => k >= 0)
    .map((k) => generateMap({ ...opts(k), music: false }, contextOf(project)).signature)
    .filter((x): x is NonNullable<typeof x> => !!x);
  const r = generateMap(opts(n), { ...contextOf(project), ...(avoid.length ? { avoid } : {}) });
  // The same tune as the map before: the next best one.
  if (r.music && lastTrack && (r.music.track ?? r.music.name) === lastTrack) return withMusic(r, repickMusic(r, [lastTrack]));
  return r;
}
