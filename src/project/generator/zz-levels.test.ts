import { it } from 'vitest';
import { writeFileSync } from 'node:fs';
import { generateMap, codeFrom, GEN_MODES } from './index';
import { allThemes } from './catalog';
it('levels', () => {
  const out: string[] = [];
  const themes = allThemes().map((t) => t.id);
  for (const size of ['small', 'medium', 'large'] as const)
    for (const c of [3, 4, 5]) {
      let flat = 0;
      let n = 0;
      for (let k = 0; k < 24; k++) {
        const r = generateMap({ theme: themes[k % themes.length], mode: GEN_MODES[k % 5], size, complexity: c, code: codeFrom(k * 7919 + c) });
        n++;
        if (r.summary.levels === 1) flat++;
      }
      out.push(`${size} c${c}: ${flat}/${n} flat`);
    }
  writeFileSync('.agents/generator/levels.txt', out.join('\n'));
}, 600000);
