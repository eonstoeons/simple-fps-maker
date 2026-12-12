/**
 * Music that fits a generated map: a mood from the theme, the mode, the weather and the setting; a built-in library
 * track when one fits that genre and mood, else a tune made from a recipe seeded by the map code (so the same code
 * always gets the same music). Runs pass the tracks they already used, so two maps in a row never share one.
 */
import { MUSIC_LIBRARY } from '../../music/library';
import { Rng, hashString } from '../../music/rng';
import type { GenreId, MoodId, MusicRecipe } from '../../music/types';
import type { WeatherKind } from '../types';
import type { SkyId } from '../skies';
import type { GenMode } from './rules';
import type { SettingId, ThemeProfile } from './themes';

export interface MusicPick {
  /** 'library': a built-in track; 'made': a new tune from a recipe. */
  source: 'library' | 'made';
  /** The library track's id, when it is one. */
  track: string | null;
  name: string;
  mood: MoodId;
  genre: GenreId;
  recipe: MusicRecipe;
}

export interface MusicInput {
  theme: ThemeProfile;
  mix: ThemeProfile | null;
  mode: GenMode;
  setting: SettingId;
  weather: WeatherKind;
  sky: SkyId;
  mood: MoodId | 'auto';
  chaos: number;
  code: string;
  /** Library tracks (and made tune names) to avoid: the run's earlier maps. */
  avoid: string[];
}

/** How fast and hard the music is for each mode. */
const MODE_INTENSITY: Record<GenMode, number> = { campaign: 0.45, coop: 0.55, horde: 0.85, deathmatch: 0.8, team: 0.75 };
/** Moods each mode leans towards. */
const MODE_MOODS: Record<GenMode, MoodId[]> = {
  campaign: [],
  coop: ['heroic'],
  horde: ['frantic', 'driving'],
  deathmatch: ['driving', 'frantic'],
  team: ['driving', 'heroic'],
};
/** Moods the place and weather lean towards. */
const PLACE_MOODS: Partial<Record<SettingId | WeatherKind | SkyId, MoodId[]>> = {
  caves: ['eerie', 'mysterious'],
  ruins: ['sad', 'mysterious'],
  wilderness: ['calm', 'tense'],
  fortress: ['heroic', 'tense'],
  storm: ['tense'],
  snow: ['eerie'],
  ash: ['dread'],
  embers: ['dread'],
  night: ['eerie', 'tense'],
  dusk: ['sad', 'mysterious'],
};
/** Library tags that suit a setting. */
const PLACE_TAGS: Partial<Record<SettingId, string[]>> = {
  indoor: ['base', 'hospital', 'factory', 'station', 'house'],
  caves: ['sewer', 'crypt', 'dungeon'],
  ruins: ['ruins', 'church'],
  fortress: ['castle', 'keep', 'military base', 'bunker'],
  wilderness: ['wildlife', 'nature', 'jungle', 'survival', 'snow'],
  arena: ['arena', 'combat'],
  town: ['explore'],
};

/** The mood a map's music gets ("auto": from the theme, the mode and the place). */
export function musicMood(i: Omit<MusicInput, 'avoid' | 'chaos'>, rng: Rng): MoodId {
  if (i.mood !== 'auto') return i.mood;
  const weights = new Map<MoodId, number>();
  const add = (list: readonly MoodId[] | undefined, w: number) => list?.forEach((m) => weights.set(m, (weights.get(m) ?? 0) + w));
  add(i.theme.music.moods, 3);
  add(i.mix?.music.moods, 1);
  add(MODE_MOODS[i.mode], i.mode === 'campaign' ? 0 : 4);
  add(PLACE_MOODS[i.setting], 1);
  add(PLACE_MOODS[i.weather], 1);
  add(PLACE_MOODS[i.sky], 0.5);
  const moods = [...weights.keys()].sort();
  return rng.weighted(
    moods,
    moods.map((m) => weights.get(m)!),
  );
}

/** Pick the music for a map. */
export function pickMusic(i: MusicInput): MusicPick {
  const rng = new Rng(hashString(`music|${i.code}|${i.theme.id}|${i.mode}|${i.setting}`));
  const mood = musicMood(i, rng);
  const genres = [...i.theme.music.genres, ...(i.mix?.music.genres ?? [])];
  if (i.mode !== 'campaign' && i.mode !== 'coop' && !genres.includes('action')) genres.push('action');
  const intensity = MODE_INTENSITY[i.mode];
  const tags = new Set([i.theme.id, ...(PLACE_TAGS[i.setting] ?? [])]);
  const avoid = new Set(i.avoid);
  // Library first: the best fit by genre, mood, place and intensity; a little chaos lets a looser fit win now and then.
  const scored = MUSIC_LIBRARY.filter((t) => t.recipe.genre !== 'menu' && !avoid.has(t.id)).map((t) => {
    const g = genres.indexOf(t.recipe.genre);
    const s =
      (g === 0 ? 3 : g > 0 ? 2 : 0) +
      (t.recipe.mood === mood ? 3 : 0) +
      t.tags.filter((x) => tags.has(x)).length * 0.5 -
      Math.abs(t.recipe.intensity - intensity) * 2 +
      rng.range(0, 0.3 + i.chaos / 100);
    return { t, s };
  });
  scored.sort((a, b) => b.s - a.s || a.t.id.localeCompare(b.t.id));
  const best = scored[0];
  const fits = best && genres.includes(best.t.recipe.genre) && best.t.recipe.mood === mood;
  if (best && fits) return { source: 'library', track: best.t.id, name: best.t.name, mood, genre: best.t.recipe.genre, recipe: best.t.recipe };
  // Else a new tune, seeded by the map code: a loop in the theme's first genre and the chosen mood.
  // "Change music" past the library: the next made tune is a new one (a different seed and name).
  const made = i.avoid.filter((x) => !MUSIC_LIBRARY.some((t) => t.id === x)).length;
  const genre = made ? (genres[made % genres.length] ?? 'retro') : (genres[0] ?? 'retro');
  const name = `${i.theme.name} ${i.code.slice(0, 4)}${made ? ` ${made + 1}` : ''}`;
  const recipe: MusicRecipe = {
    v: 1,
    name,
    seed: hashString(`tune|${i.code}|${i.theme.id}${made ? `|${made}` : ''}`) % 1000000,
    mood,
    genre,
    intensity: Math.round(Math.max(0.1, Math.min(0.95, intensity + rng.range(-0.1, 0.1))) * 100) / 100,
    bars: 16,
    // VARY (owner, 2026-12-11): each map's own tune is its own piece (form, chords, groove, instruments), not only a
    // new melody; still the same tune every time from the same map code.
    vary: 1,
  };
  return { source: 'made', track: null, name, mood, genre, recipe };
}
