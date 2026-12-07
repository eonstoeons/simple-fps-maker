import { it } from 'vitest';
import { writeFileSync } from 'node:fs';
import { generateMap } from './index';

it('perf', () => {
  const out: string[] = [];
  for (const size of ['small', 'medium', 'large', 'huge'] as const)
    for (const complexity of [1, 3, 5]) {
      const t = performance.now();
      const r = generateMap({ theme: 'scifi', mode: 'campaign', size, complexity, code: `PERF-${size}${complexity}` });
      out.push(`${size} c${complexity}: ${Math.round(performance.now() - t)}ms ok=${r.ok} attempt=${r.attempt} score=${r.score.total} things=${r.level.floors[0].things.length} :: ${r.summary.line} :: ${r.check.failures.slice(0, 3).join(' | ')}`);
    }
  writeFileSync('.agents/generator/perf.txt', out.join('\n'));
}, 600000);
