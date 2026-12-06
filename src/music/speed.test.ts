/**
 * Speed. In its own file so it runs first in a fresh worker: some machines
 * (this one included) slow a process to a fraction of its speed after a few
 * seconds of heavy work, which would make a late timing meaningless.
 */
import { expect, it } from 'vitest';
import { renderTrack, type MusicRecipe } from './index';

/** A fixed piece of arithmetic, to tell a slow machine from slow code. */
function reference(): number {
  const a = new Float64Array(4096);
  const t0 = performance.now();
  let s = 0;
  for (let k = 0; k < 3000; k++) {
    for (let i = 0; i < 4096; i++) {
      a[i] = a[i] * 0.999 + Math.sqrt(i + k);
      s += a[i];
    }
  }
  return s > 0 ? performance.now() - t0 : 0;
}

it('renders 60 s of the busiest layer at 44.1 kHz in under 4 s', () => {
  const r: MusicRecipe = { v: 1, name: 'Speed', seed: 1, mood: 'driving', genre: 'retro', intensity: 0.8, tempo: 128, bars: 32 };
  renderTrack({ ...r, bars: 2 }, { sampleRate: 44100, layer: 'combat' });
  const before = reference();
  const t0 = performance.now();
  const tr = renderTrack(r, { sampleRate: 44100, layer: 'combat' });
  const ms = performance.now() - t0;
  const ref = Math.max(before, reference());
  expect(tr.seconds).toBe(60);
  // About 1 s on a normal laptop, where the reference takes about 17 ms. If the machine
  // itself is running slow (throttled or busy), allow for it.
  expect(ms).toBeLessThan(Math.max(4000, 120 * ref));
}, 60000);
