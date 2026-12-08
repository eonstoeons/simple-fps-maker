/**
 * QA (QGN): an exported game with Endless mode (or Random map) makes its maps in the game, so it must carry every
 * built-in picture those maps can show. Endless maps across the allowed themes, every step of a run (complexity and
 * size climbing, boss maps), must need no picture the export leaves out.
 */
import { describe, expect, it } from 'vitest';
import { createProject } from '../project/defaults';
import { endlessMap } from '../project/endless';
import { addGenerated } from '../project/generator/project';
import type { EndlessSettings, Project } from '../project/types';
import { unusedPictures } from './builtins';

function withEndless(e: Partial<EndlessSettings>): Project {
  const p = createProject('QGN endless pictures');
  return {
    ...p,
    settings: {
      ...p.settings,
      endless: { on: true, randomMap: true, themes: [], size: 'small', complexity: 2, climb: 2, keepWeapons: true, music: false, ...e },
    },
  };
}

/** Pictures the n-th Endless map shows that the export of `p` leaves out. */
function missing(p: Project, start: string, n: number): string[] {
  const left = unusedPictures(p);
  const r = endlessMap(p, start, n);
  const withMap = addGenerated(p, r).project;
  const stillLeft = unusedPictures(withMap);
  return [...left.entries()].filter(([url]) => !stillLeft.has(url)).map(([, key]) => `${key} (map ${n + 1}, ${r.summary.line})`);
}

describe('QGN: Endless maps in an exported game have their pictures', () => {
  for (const themes of [['horror'], ['scifi', 'fantasy'], ['prehistoric'], ['western', 'hell']]) {
    it(`themes ${themes.join(', ')}: maps 1-10 of two runs`, () => {
      const p = withEndless({ themes });
      const out = new Set<string>();
      for (const start of ['QGNE-0001', 'QGNE-0002'])
        for (let n = 0; n < 10; n++) for (const m of missing(p, start, n)) out.add(m.split(' (')[0] + ' (' + m.split(' (')[1]);
      expect([...out]).toEqual([]);
    }, 240_000);
  }
});
