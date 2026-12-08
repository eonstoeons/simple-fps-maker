/**
 * CKGEN diagnostic (not part of the normal run, SFM_CK_ONWAY=<cells>): DEVQA's density matrix (DQA-30) with the
 * checkpoint allowed that many cells from the main way instead of on its own cell, to weigh the rule's cost.
 * Totals in .agents/ckgen/ckd-onway<cells>.txt.
 */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { it, vi } from 'vitest';
import { generateMap } from '../generator';
import { checkpointsOf } from '../checkpoints';
import { TARGETS } from './density';

vi.mock('./analyse', async (original) => {
  const m = await original<typeof import('./analyse')>();
  return process.env.SFM_CK_ONWAY ? { ...m, ON_WAY: Number(process.env.SFM_CK_ONWAY) } : m;
});

it.skipIf(!process.env.SFM_CK_ONWAY)(
  'checkpoint density with a wider on-the-way rule',
  () => {
    const THEMES = [
      'horror',
      'zombie',
      'military',
      'scifi',
      'fantasy',
      'ancient',
      'prehistoric',
      'industrial',
      'postapoc',
      'urban',
      'western',
      'hell',
      'wilderness',
    ];
    const tally = new Map<string, { maps: number; below: number; zero: number; sum: number }>();
    let n = 0;
    for (const density of ['normal', 'many'] as const)
      for (const mode of ['campaign', 'coop'] as const)
        for (const size of ['small', 'medium', 'large'] as const)
          for (const theme of THEMES) {
            const code = `DQCD-${String(9000 + n++).padStart(4, '0')}`;
            const r = generateMap({ theme, size, complexity: 3, code, mode, music: false, checkpoints: density });
            const c = checkpointsOf(r.level).length;
            const k = `${density} ${size}`;
            const t = tally.get(k) ?? { maps: 0, below: 0, zero: 0, sum: 0 };
            t.maps++;
            t.sum += c;
            if (c < TARGETS[density][size][0]) t.below++;
            if (!c) t.zero++;
            tally.set(k, t);
          }
    if (!existsSync('.agents/ckgen')) mkdirSync('.agents/ckgen', { recursive: true });
    writeFileSync(
      `.agents/ckgen/ckd-onway${process.env.SFM_CK_ONWAY}.txt`,
      [...tally].map(([k, t]) => `${k.padEnd(14)} maps ${t.maps}  below range ${t.below}  none ${t.zero}  avg ${(t.sum / t.maps).toFixed(2)}`).join('\n') +
        '\n',
    );
  },
  3_600_000,
);
