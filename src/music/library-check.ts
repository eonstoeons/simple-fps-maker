/**
 * Shared checks for the library tests (split over several files so they run
 * in parallel): every built-in track, every layer, at 22.05 kHz.
 */
import { describe, expect, it } from 'vitest';
import { analyse, MUSIC_LIBRARY, renderTrack } from './index';

export function checkLibrary(part: number, parts: number): void {
  const size = Math.ceil(MUSIC_LIBRARY.length / parts);
  const tracks = MUSIC_LIBRARY.slice(part * size, (part + 1) * size);
  describe(`library tracks ${part * size + 1} to ${part * size + tracks.length}`, () => {
    for (const t of tracks) {
      it(`${t.id}: loops cleanly in every layer, at a sensible loudness`, () => {
        const layers = (['base', 'tension', 'combat'] as const).map((layer) => renderTrack(t.recipe, { sampleRate: 22050, layer }));
        const stats = layers.map((tr) => analyse(tr));
        for (let i = 0; i < 3; i++) {
          const a = stats[i];
          expect(layers[i].left.length).toBe(layers[0].left.length);
          expect(a.bad).toBe(false);
          expect(a.loopJump).toBeLessThan(5);
          expect(a.rmsDb).toBeGreaterThan(-19);
          expect(a.rmsDb).toBeLessThan(-13);
          expect(a.peak).toBeLessThanOrEqual(0.95);
          expect(Math.abs(a.dc)).toBeLessThan(0.01);
        }
        expect(stats[2].rms).toBeGreaterThan(stats[0].rms);
        expect(layers[0].seconds).toBeGreaterThan(8);
        expect(layers[0].seconds).toBeLessThan(80);
      }, 180000);
    }
  });
}
