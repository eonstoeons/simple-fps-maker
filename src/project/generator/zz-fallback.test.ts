import { it } from 'vitest';
import { writeFileSync } from 'node:fs';
import { Rng } from '../../music/rng';
import { generateMap, buildOnce, normalizeOptions, DEFAULT_CONTEXT, codeFrom, GEN_MODES, SETTING_IDS, type GenOptions } from './index';
import { allThemes } from './catalog';
import type { Difficulty } from '../types';

it('fallbacks', () => {
  const rng = new Rng(20261207);
  const themes = allThemes().map((t) => t.id);
  const sizes = ['small', 'small', 'medium', 'medium', 'large', 'huge'] as const;
  const out: string[] = [];
  const reasons = new Map<string, number>();
  let fb = 0;
  for (let k = 0; k < 400; k++) {
    const o: Partial<GenOptions> = {
      theme: rng.chance(0.1) ? 'random' : rng.pick(themes),
      mode: rng.pick(GEN_MODES),
      setting: rng.chance(0.3) ? 'random' : rng.pick(SETTING_IDS),
      size: rng.pick(sizes),
      complexity: rng.int(1, 5),
      difficulty: rng.pick(['easy', 'medium', 'hard', 'insane'] as Difficulty[]),
      weapons: rng.pick(['theme', 'game', 'any'] as const),
      mixIn: rng.chance(0.2) ? rng.pick(themes) : null,
      boss: rng.chance(0.3),
      monsters: rng.chance(0.3),
      maze: rng.chance(0.1),
      code: codeFrom(rng.u32()),
    };
    const r = generateMap(o);
    if (r.attempt < 100) continue;
    fb++;
    const n = normalizeOptions(o);
    out.push(`FALLBACK ${JSON.stringify(o)} → ${JSON.stringify(r.resolved)}`);
    for (let a = 0; a < 6; a++) {
      const b = buildOnce(n, DEFAULT_CONTEXT, a);
      const why = b.check.failures.length ? b.check.failures.slice(0, 3).join(' | ') : `score ${b.score.total} ${JSON.stringify(b.score.parts)}`;
      out.push(`  att ${a}: ${why}`);
      for (const f of b.check.failures.length ? b.check.failures : [`low score`]) {
        const key = f.replace(/[0-9]+/g, 'N').replace(/\(.*\)/, '').slice(0, 70);
        reasons.set(key, (reasons.get(key) ?? 0) + 1);
      }
    }
  }
  writeFileSync('.agents/generator/fallbacks.txt', [`fallbacks ${fb}`, ...[...reasons].sort((a, b) => b[1] - a[1]).map(([k, v]) => `${v} ${k}`), ...out].join('\n'));
}, 900000);
