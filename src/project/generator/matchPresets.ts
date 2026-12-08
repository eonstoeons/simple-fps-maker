/**
 * MPH: ready-made choices for multiplayer and horde maps on the Generate screen. Each one sets the choices that make
 * that kind of match (mode, size for its number of players, how complex, the layout, the design personality, the horde
 * style, the light and the difficulty), not just a name. The player can change anything after picking one.
 */
import { hashString } from '../../music/rng';
import type { GenOptions } from './index';
import { HORDE_STYLES } from './horde';

export interface MatchPreset {
  id: string;
  name: string;
  /** Plain words: what it makes and for how many. */
  hint: string;
  patch: Partial<GenOptions>;
}

export const MATCH_PRESETS: readonly MatchPreset[] = [
  {
    id: 'classic',
    name: 'Classic arena',
    hint: 'Deathmatch for 4 to 6 players: a medium ring of rooms, loops everywhere, strong weapons fought over.',
    patch: { mode: 'deathmatch', size: 'medium', complexity: 3, layout: 'ring', personality: 'arena', monsters: false, hybrid: false },
  },
  {
    id: 'tactical',
    name: 'Tactical',
    hint: 'Team play for 4 to 6: three lanes with crossings, cover and height, careful fights.',
    patch: { mode: 'team', size: 'medium', complexity: 4, layout: 'lanes', personality: 'tactical', monsters: false },
  },
  {
    id: 'fast',
    name: 'Fast deathmatch',
    hint: 'For 2 to 4 players: a small, simple map that is fought across all the time.',
    patch: { mode: 'deathmatch', size: 'small', complexity: 2, layout: 'grid', personality: 'arena', monsters: false, hybrid: false },
  },
  {
    id: 'bigteam',
    name: 'Large team battle',
    hint: 'Team play for 6 to 8: a large map, three lanes, two levels, a fought-over middle.',
    patch: { mode: 'team', size: 'large', complexity: 4, layout: 'lanes', personality: 'expansive', monsters: false },
  },
  {
    id: 'laststand',
    name: 'Last stand',
    hint: 'Horde: hold the middle; enemies come from three sides, with a fallback spot on the quiet one.',
    patch: { mode: 'horde', size: 'medium', complexity: 3, hordeStyle: 'laststand', personality: 'tactical', hybrid: false },
  },
  {
    id: 'endless',
    name: 'Endless horde',
    hint: 'Horde on a large map where more ways in open as the waves go on. Choose Waves: Endless when you start it.',
    patch: { mode: 'horde', size: 'large', complexity: 3, hordeStyle: 'stages', personality: 'arena', hybrid: false },
  },
  {
    id: 'horror',
    name: 'Survival horror',
    hint: 'Horde in the dark: many ways in close to the middle, fewer supplies (Hard).',
    patch: { mode: 'horde', size: 'medium', complexity: 4, hordeStyle: 'barricade', mood: 'dark', difficulty: 'hard', personality: 'tactical', hybrid: false },
  },
  {
    id: 'boss',
    name: 'Boss survival',
    hint: 'Horde on a large map with a big open space where the bosses come in.',
    patch: { mode: 'horde', size: 'large', complexity: 3, hordeStyle: 'boss', personality: 'arena', hybrid: false },
  },
  {
    id: 'random',
    name: 'Random challenge',
    hint: 'A random deathmatch, team or horde map on Hard, picked by the map code.',
    patch: {},
  },
];

/** The choices a preset makes; Random challenge picks them from the map code (the same code, the same pick). */
export function presetOptions(id: string, code: string): Partial<GenOptions> {
  const p = MATCH_PRESETS.find((x) => x.id === id);
  if (!p) return {};
  if (id !== 'random') return { ...p.patch, layout: p.patch.layout ?? 'auto' };
  const h = hashString(`challenge|${code}`);
  const modes = ['deathmatch', 'team', 'horde'] as const;
  const sizes = ['small', 'medium', 'large'] as const;
  const mode = modes[h % 3];
  return {
    mode,
    size: sizes[(h >>> 3) % 3],
    complexity: 2 + ((h >>> 6) % 4),
    difficulty: 'hard',
    layout: 'auto',
    personality: 'auto',
    hybrid: false,
    ...(mode === 'horde' ? { hordeStyle: HORDE_STYLES[(h >>> 9) % HORDE_STYLES.length] } : {}),
  };
}
