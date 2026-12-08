/**
 * CKGEN: placement on generated campaign maps (the generator's own checkpoints switched off here, so this tests the
 * placer by itself): every placed checkpoint passes the checker, numbers go up along the main way, counts stay in
 * the density's range, and placing never moves or removes anything else.
 */
import { describe, expect, it } from 'vitest';
import { generateMap, type GenOptions } from '../generator';
import { checkpointsOf } from '../checkpoints';
import { analyse, checkCheckpoints, placeCheckpoints, TARGETS, type CheckpointDensity } from './index';
import type { Level } from '../types';

const DEBUG = process.env.SFM_CK_DEBUG === '1';

function gen(o: Partial<GenOptions>): Level {
  return generateMap({ mode: 'campaign', music: false, ...o, checkpoints: 'off' } as Partial<GenOptions>).level;
}

const others = (l: Level) => l.floors.flatMap((f) => f.things.filter((t) => t.type !== 'checkpoint').map((t) => `${t.id}@${t.x},${t.y}`));

describe('placeCheckpoints on generated maps', () => {
  const cases: [Partial<GenOptions>, CheckpointDensity][] = [
    [{ theme: 'horror', size: 'small', code: 'CKPT-0001' }, 'normal'],
    [{ theme: 'military', size: 'medium', code: 'CKPT-0002', route: 'exploring' }, 'normal'],
    [{ theme: 'scifi', size: 'large', code: 'CKPT-0003', route: 'complex' }, 'normal'],
    [{ theme: 'fantasy', size: 'medium', code: 'CKPT-0004', boss: true }, 'many'],
    [{ theme: 'zombie', size: 'large', code: 'CKPT-0005', mode: 'coop' }, 'few'],
  ];
  for (const [o, density] of cases)
    it(`${o.theme} ${o.size} ${o.route ?? 'straightforward'} ${o.mode ?? 'campaign'}: ${density}`, () => {
      const level = gen(o);
      const mode = o.mode === 'coop' ? 'coop' : 'campaign';
      const t0 = performance.now();
      const an = analyse(level, { mode });
      const t1 = performance.now();
      const r = placeCheckpoints(level, { mode, density, size: o.size, seed: o.code, analysis: an });
      const t2 = performance.now();
      const rep = checkCheckpoints(r.level, { mode, generated: true, density, size: o.size });
      if (DEBUG)
        console.log(
          JSON.stringify({
            o,
            ok: an.ok,
            why: an.why,
            route: an.route.length,
            seconds: Math.round(an.seconds),
            milestones: an.milestones.map((m) => `${m.kind}@${m.index}`),
            target: r.target,
            placed: r.placed.map((p) => `${p.n}@${p.routeIndex}:${p.x},${p.y}/${p.angle} ${p.reason}`),
            skipped: r.skipped,
            analyseMs: Math.round(t1 - t0),
            placeMs: Math.round(t2 - t1),
            failed: rep.failed.map((f) => f.message),
          }),
        );
      expect(an.ok).toBe(true);
      expect(rep.failed).toEqual([]);
      const [lo, hi] = TARGETS[density as Exclude<CheckpointDensity, 'off'>][o.size!];
      expect(r.placed.length).toBeLessThanOrEqual(hi);
      if (!r.skipped.length) expect(r.placed.length).toBeGreaterThanOrEqual(lo);
      expect(r.placed.length).toBeGreaterThan(0);
      // Numbered 1..N in route order.
      const list = checkpointsOf(r.level);
      expect(list.map((c) => c.n)).toEqual(list.map((_, i) => i + 1));
      const idx = r.placed.map((p) => p.routeIndex);
      expect([...idx].sort((a, b) => a - b)).toEqual(idx);
      // Nothing else moved.
      expect(others(r.level)).toEqual(others(level));
    });
});
