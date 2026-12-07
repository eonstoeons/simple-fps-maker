/**
 * Fuzz: 1,000 maps from random settings (every theme, mode, setting, size and complexity). Every one must pass the
 * editor's map checks and the generator's own; the times and scores are written to .agents/generator/fuzz.txt when
 * that folder exists.
 */
import { expect, it } from 'vitest';
import { existsSync, writeFileSync } from 'node:fs';
import { Rng } from '../../music/rng';
import { generateMap, codeFrom, GEN_MODES, SETTING_IDS, type GenOptions } from './index';
import { allThemes } from './catalog';
import type { Difficulty } from '../types';

const COUNT = Number(process.env.SFM_FUZZ ?? 1000);

it(`generates ${COUNT} maps that all pass their checks`, () => {
  const rng = new Rng(20261207);
  const themes = allThemes().map((t) => t.id);
  const sizes = ['small', 'small', 'medium', 'medium', 'large', 'huge'] as const;
  const fails: string[] = [];
  const bySize: Record<string, number[]> = {};
  const scores: number[] = [];
  let fallbacks = 0;
  for (let k = 0; k < COUNT; k++) {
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
    const t = performance.now();
    const r = generateMap(o);
    const ms = performance.now() - t;
    (bySize[o.size!] ??= []).push(ms);
    scores.push(r.score.total);
    if (r.attempt >= 100) fallbacks++;
    if (!r.ok) fails.push(`${JSON.stringify(o)} → ${r.check.failures.slice(0, 3).join(' | ')}`);
  }
  const avg = (a: number[]) => a.reduce((x, y) => x + y, 0) / Math.max(1, a.length);
  const lines = [
    `maps ${COUNT}, failures ${fails.length}, simpler fallbacks ${fallbacks}`,
    `average score ${avg(scores).toFixed(2)}, lowest ${Math.min(...scores)}`,
    ...Object.entries(bySize).map(([s, a]) => `${s}: ${a.length} maps, average ${avg(a).toFixed(0)} ms, slowest ${Math.max(...a).toFixed(0)} ms`),
    ...fails,
  ];
  if (existsSync('.agents/generator')) writeFileSync('.agents/generator/fuzz.txt', lines.join('\n'));
  expect(fails).toEqual([]);
  // Fewer than 1% need the simpler variation (still themed and mode-correct: the same generator at lower complexity).
  expect(fallbacks).toBeLessThan(Math.max(1, COUNT * 0.01));
}, 1800000);
