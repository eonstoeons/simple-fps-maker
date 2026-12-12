/**
 * Simple FPS Maker - Retro's music generator: a small JSON recipe becomes a seamless
 * looping stereo track, the same every time for the same recipe. Everything
 * is synthesised in code: no samples, no audio files, no music libraries.
 *
 *   const track = renderTrack(MUSIC_LIBRARY[0].recipe, { sampleRate: 32000, layer: 'base' });
 *   // track.left / track.right: Float32Array, ready for AudioBuffer.copyToChannel.
 *
 * Adaptive layers: 'base' (explore), 'tension' (adds pulses and percussion)
 * and 'combat' (full drums, bass and lead) come from the same recipe, have the
 * same length and line up beat for beat, so a game can crossfade between them.
 */
import { cleanRecipe, compose } from './composer';
import { mixSeed } from './rng';
import { renderGen, runAsync, runSync, type RenderOptions } from './render';
import { GENRE_DEFS, MOOD_DEFS } from './styles';
import type { GenreId, MoodId, MusicChoice, MusicRecipe, MusicTrack } from './types';

export type { GenreId, InstrumentId, MoodId, MusicLayer, MusicRecipe, MusicTrack, NoteEvent, PartRole, ScaleId, Score, ScorePart } from './types';
export type { RenderOptions } from './render';
export { analyse, encodeWav, type TrackAnalysis } from './wav';
export { MUSIC_LIBRARY, type LibraryTrack } from './library';
export { STINGERS, renderStinger, type StingerId } from './stingers';
export { INSTRUMENT_NAMES } from './synth';
export { SCALE_NAMES, KEY_NAMES } from './theory';
export { fingerprint, freshSeed, recentPrints, rememberPrint, similarity, TOO_ALIKE, type MusicPrint } from './variety';
export { compose };

/** The moods a recipe can have. */
export const MOODS: readonly MusicChoice<MoodId>[] = Object.values(MOOD_DEFS).map((m) => ({ id: m.id, name: m.name, description: m.description }));

/** The genres a recipe can have, with honest notes on how each sounds. */
export const MUSIC_GENRES: readonly MusicChoice<GenreId>[] = Object.values(GENRE_DEFS).map((g) => ({ id: g.id, name: g.name, description: g.description }));

/** Render a recipe to a looping stereo track. Same recipe and options → the same samples. */
export function renderTrack(recipe: MusicRecipe, opts: RenderOptions = {}): MusicTrack {
  return runSync(renderGen(recipe, opts));
}

/** The same as renderTrack, but hands the thread back every `yieldMs` (default 12 ms) so a page stays responsive. */
export function renderTrackAsync(recipe: MusicRecipe, opts: RenderOptions & { yieldMs?: number } = {}): Promise<MusicTrack> {
  return runAsync(renderGen(recipe, opts), opts.yieldMs ?? 12);
}

/** Same style (mood, genre, instruments), different seed and details. `n` picks which variation. */
export function variation(recipe: MusicRecipe, n: number): MusicRecipe {
  const r = cleanRecipe(recipe);
  const seed = mixSeed(r.seed, (Math.floor(n) | 0) + 0x51ed) % 2147483647;
  const out: MusicRecipe = { ...r, seed, name: `${r.name.replace(/ \(variation \d+\)$/, '')} (variation ${Math.floor(n)})` };
  // A set tempo moves a little (up to ±4%); everything else comes from the new seed.
  if (r.tempo !== undefined) out.tempo = Math.round(Math.min(220, Math.max(40, r.tempo * (0.96 + 0.08 * ((seed % 1000) / 1000)))));
  return out;
}

/** A recipe with every field checked and in range (missing optional fields stay missing). */
export { cleanRecipe };
