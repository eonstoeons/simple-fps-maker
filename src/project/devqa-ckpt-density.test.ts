/**
 * DEVQA (DQA-29): how often a generated campaign or co-op map comes out with fewer checkpoints than its density asks,
 * or none. Every theme × size × mode at Normal (the default) and Many; counts per map and the generator's own notes.
 * Writes .agents/devqa/ckd.jsonl and asserts nothing about rates (a measurement); it fails only if a generated map is
 * refused. Opt-in: DQA_CKD=1.
 */
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { checkpointsOf } from './checkpoints';
import { generateMap } from './generator';

const RUN = process.env.DQA_CKD === '1';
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
const OUT = '.agents/devqa/ckd.jsonl';

describe.skipIf(!RUN)('DEVQA: checkpoints on generated campaign and co-op maps', () => {
  // (Only when it runs: a skipped collection must not empty the last results.)
  beforeAll(() => {
    mkdirSync('.agents/devqa', { recursive: true });
    writeFileSync(OUT, '');
  });
  let n = 0;
  for (const density of ['normal', 'many'] as const)
    for (const mode of ['campaign', 'coop'] as const)
      for (const size of ['small', 'medium', 'large'] as const)
        it(`${density} ${mode} ${size}`, () => {
          for (const theme of THEMES) {
            const code = `DQCD-${String(9000 + n++).padStart(4, '0')}`;
            const r = generateMap({ theme, size, complexity: 3, code, mode, music: false, checkpoints: density });
            expect(r.ok, `${code} ${theme}`).toBe(true);
            const count = checkpointsOf(r.level).length;
            appendFileSync(OUT, JSON.stringify({ code, theme, size, mode, density, count, notes: r.checkpointNotes ?? [] }) + String.fromCharCode(10));
          }
        }, 120_000);
});
