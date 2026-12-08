/**
 * VQA-4: the same map code makes the same map, byte for byte, when made twice in one run (spec: "the same code makes
 * the same map on any machine"). TNLK-H7B2 and M2ZY-2AC2 need a playability repair (repair.ts), whose new thing ids
 * come from the clock and a module counter: red until those ids come from the map itself. VQAS-AME1 (no repair) is
 * the control. Off by default (red now): VQA_REPEAT=1 vitest run src/project/vqa/vqa-repeat.test.ts
 */
import { describe, expect, it } from 'vitest';
import { generateMap } from '../generator';
import { levelsFingerprint } from '../normalize';

const base = { mode: 'campaign', boss: false, maze: false, route: 'straightforward' } as const;
const MAPS = [
  { ...base, theme: 'hell', setting: 'random', size: 'small', complexity: 5, difficulty: 'medium', layout: 'auto', code: 'TNLK-H7B2' },
  { ...base, theme: 'hell', setting: 'fortress', size: 'huge', complexity: 2, difficulty: 'insane', layout: 'grid', code: 'M2ZY-2AC2' },
  { ...base, theme: 'military', setting: 'random', size: 'small', complexity: 3, difficulty: 'medium', layout: 'auto', code: 'VQAS-AME1' },
];

describe.skipIf(process.env.VQA_REPEAT !== '1')('VQA-4: a map code makes the same map twice', () => {
  for (const o of MAPS)
    it(`${o.code}: two runs, the same level`, () => {
      const a = generateMap(o as never);
      const b = generateMap(o as never);
      const ids = (l: typeof a.level) => l.floors.flatMap((f) => f.things.map((t) => t.id));
      expect(ids(b.level)).toEqual(ids(a.level));
      expect(levelsFingerprint([b.level])).toBe(levelsFingerprint([a.level]));
    }, 120_000);
});
