/**
 * Music made in the app, in the game. A tune's recipe becomes sound when a map
 * starts (a fraction of a second, without holding up the page), in three layers
 * that line up beat for beat: calm, tension and fight. The game crossfades
 * between them as the action changes. Short stings in the tune's own key and
 * tempo mark a secret, a key, a boss, the exit and death.
 *
 * Rendered tracks are kept, so playing the map again starts at once.
 */
import { renderStinger, renderTrackAsync, type MusicLayer, type MusicRecipe, type MusicTrack, type StingerId } from '../music';

/** Tunes are rendered at this rate: plenty for game music, and a third of the memory of 44.1 kHz. */
export const TUNE_RATE = 22050;

const tracks = new Map<string, Promise<MusicTrack>>();
const stings = new Map<string, MusicTrack>();
/** Two tunes' worth of layers (about 10 MB each a minute). */
const KEEP_TRACKS = 7;
const KEEP_STINGS = 16;

function remember<T>(map: Map<string, T>, key: string, value: T, keep: number): void {
  map.delete(key);
  map.set(key, value);
  while (map.size > keep) map.delete(map.keys().next().value!);
}

/** One layer of a tune ('full' picks the layer from the tune's intensity). */
export function renderLayer(recipe: MusicRecipe, layer: MusicLayer): Promise<MusicTrack> {
  const key = `${layer}|${JSON.stringify(recipe)}`;
  const had = tracks.get(key);
  if (had) {
    remember(tracks, key, had, KEEP_TRACKS);
    return had;
  }
  const job = renderTrackAsync(recipe, { sampleRate: TUNE_RATE, layer });
  remember(tracks, key, job, KEEP_TRACKS);
  job.catch(() => tracks.delete(key));
  return job;
}

/** A sting in the tune's key and tempo (rendered on first use, then kept). */
export function renderSting(recipe: MusicRecipe, id: StingerId): MusicTrack {
  const key = `${id}|${JSON.stringify(recipe)}`;
  let t = stings.get(key);
  if (!t) t = renderStinger(id, recipe, { sampleRate: TUNE_RATE });
  remember(stings, key, t, KEEP_STINGS);
  return t;
}

/** A track as a Web Audio buffer. */
export function toBuffer(ctx: BaseAudioContext, t: MusicTrack): AudioBuffer {
  const b = ctx.createBuffer(2, Math.max(1, t.left.length), t.sampleRate);
  b.copyToChannel(t.left as Float32Array<ArrayBuffer>, 0);
  b.copyToChannel(t.right as Float32Array<ArrayBuffer>, 1);
  return b;
}
