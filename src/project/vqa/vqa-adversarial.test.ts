/**
 * VQA adversarial generator cases (spec agent 11, spec 8 "100 adversarial edge-case tests"). Env-gated, resumable:
 *   VQA_ADV=1 VQA_FROM=i VQA_N=n VQA_OUT=name VQA_BUDGET_S=s [VQA_EXTRA={...}]
 * Case i is advCase(i): the first ADV_FIXED are hand-picked extremes and nonsense (bad sizes, modes, codes, sketches,
 * personalities, forms, the biggest and most complex settings), the rest random mixes of extreme values.
 * Per case: crash or not, time, the gate result, the SAME settings made twice give the same map (small and medium),
 * the enemy placement judge (vqa-lib) and, on campaign / co-op maps the gate passed, the bot start to exit.
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { it } from 'vitest';
import { Rng } from '../../music/rng';
import { codeFrom, generateMap, SETTING_IDS, type GenOptions } from '../generator';
import { allThemes } from '../generator/catalog';
import { LAYOUT_IDS, PERSONALITY_IDS } from '../generator/archetypes';
import { FORM_IDS } from '../generator/plan';
import { playBot } from '../playable/bot';
import type { Story } from '../story';
import type { Difficulty } from '../types';
import { measureMap } from './vqa-lib.test';

type Raw = Partial<GenOptions> & Record<string, unknown>;
const any = <T>(v: unknown) => v as T;

const FIXED: Raw[] = [
  { size: any('gigantic') },
  { difficulty: any('nightmare') },
  { mode: any('battle-royale') },
  { theme: 'no-such-theme' },
  { complexity: 0 },
  { complexity: 6 },
  { complexity: -3 },
  { complexity: 2.5 },
  { complexity: NaN },
  { complexity: any('5') },
  { code: '' },
  { code: '!!!!-????' },
  { code: 'aaaa-bbbb' },
  { code: 'X'.repeat(200) },
  { code: 'ÄÖÜ-漢字-🙂' },
  { setting: any('moon') },
  { personality: 'tactical+explorer' },
  { personality: 'tactical+tactical' },
  { personality: 'nonsense' },
  { personality: 'arena+labyrinth+hybrid' },
  { mixIn: 'horror', theme: 'horror' },
  { mixIn: 'no-such-theme' },
  { route: 'complex', maze: true, size: 'huge', complexity: 5, boss: true, difficulty: 'insane' },
  { mode: 'coop', route: 'complex', size: 'huge', complexity: 5, boss: true, difficulty: 'insane', checkpoints: 'many' },
  { checkpoints: 'many', size: 'small', complexity: 1 },
  { checkpoints: 'off', size: 'large' },
  { checkpoints: any('lots') },
  { chaos: 100, size: 'large' },
  { chaos: -5 },
  { chaos: 1000 },
  { weather: any('meteors') },
  { mood: any('neon') },
  { mode: 'deathmatch', monsters: true, size: 'huge', difficulty: 'insane' },
  { mode: 'team', monsters: true, size: 'huge', difficulty: 'insane' },
  { mode: 'horde', hybrid: true, size: 'huge', difficulty: 'insane', boss: true },
  { mode: 'deathmatch', hybrid: true, size: 'small' },
  { breadcrumbs: true, size: 'large', route: 'exploring' },
  { sketch: [''] },
  { sketch: ['R'.repeat(40)] },
  { sketch: ['S', 'E'] },
  { sketch: ['SEB'] },
  { sketch: Array.from({ length: 12 }, () => 'R'.repeat(12)) },
  { sketch: ['EEEE', 'EEEE'] },
  { sketch: ['s..r', '..re', 'b...'] },
  { sketch: any([1, 2, 3]) },
  { place: 'no-such-place' },
  { form: 'no-such-form' },
  { hordeStyle: 'no-such-style', mode: 'horde' },
  { layout: any('spiral') },
  { size: 'huge', complexity: 1, route: 'straightforward' },
  { size: 'small', complexity: 5, route: 'complex', maze: true },
  ...FORM_IDS.map((form) => ({ form, size: 'medium' as const, complexity: 4 })),
  ...LAYOUT_IDS.map((layout) => ({ layout, size: 'large' as const, mode: 'coop' as const })),
  ...PERSONALITY_IDS.map((personality) => ({ personality, size: 'large' as const, difficulty: 'insane' as const })),
];
export const ADV_FIXED = FIXED.length;
const DIFFS: Difficulty[] = ['easy', 'medium', 'hard', 'insane'];
const MODES = ['campaign', 'coop', 'horde', 'deathmatch', 'team'] as const;

export function advCase(i: number): Raw {
  const base: Raw = { theme: 'horror', mode: 'campaign', size: 'medium', difficulty: 'medium', code: codeFrom(0x5eed + i * 2654435761) };
  if (i < FIXED.length) return { ...base, ...FIXED[i] };
  const rng = new Rng(9091 + i * 31337);
  const themes = allThemes().map((t) => t.id);
  return {
    ...base,
    theme: rng.chance(0.2) ? 'random' : rng.pick(themes),
    mixIn: rng.chance(0.3) ? rng.pick(themes) : null,
    mode: rng.pick(MODES),
    setting: rng.chance(0.3) ? 'random' : rng.pick(SETTING_IDS),
    size: rng.pick(['small', 'huge', 'huge', 'large'] as const),
    complexity: rng.pick([1, 5, 5]),
    difficulty: rng.pick(DIFFS),
    boss: rng.chance(0.6),
    maze: rng.chance(0.4),
    hybrid: rng.chance(0.3),
    monsters: rng.chance(0.5),
    chaos: rng.pick([0, 100]),
    layout: rng.pick(LAYOUT_IDS),
    personality: rng.pick(PERSONALITY_IDS),
    form: rng.chance(0.5) ? rng.pick(FORM_IDS) : 'auto',
    route: rng.pick(['straightforward', 'exploring', 'complex'] as const),
    checkpoints: rng.pick(['off', 'few', 'normal', 'many'] as const),
    breadcrumbs: rng.chance(0.3),
    weather: rng.pick(['auto', 'storm', 'blizzard'] as const),
    mood: rng.pick(['auto', 'dark', 'day'] as const),
  };
}

/** A short fingerprint of a map (FNV-1a over its JSON). */
function hash(v: unknown): string {
  const s = JSON.stringify(v);
  let h = 2166136261;
  for (let k = 0; k < s.length; k++) {
    h ^= s.charCodeAt(k);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16);
}

const ON = process.env.VQA_ADV === '1';
const FROM = Number(process.env.VQA_FROM ?? 0);
const N = Number(process.env.VQA_N ?? 0);
const BUDGET = Number(process.env.VQA_BUDGET_S ?? 470) * 1000;
const DIR = process.env.VQA_DIR ?? '.agents/vqa';
const OUT = `${DIR}/${process.env.VQA_OUT ?? 'adv'}.jsonl`;
const EXTRA = process.env.VQA_EXTRA ? (JSON.parse(process.env.VQA_EXTRA) as Raw) : {};

it.skipIf(!ON || !N)(
  'VQA adversarial generator cases',
  () => {
    mkdirSync(DIR, { recursive: true });
    const have = new Set<number>();
    if (existsSync(OUT))
      for (const line of readFileSync(OUT, 'utf8').split('\n'))
        try {
          if (line.trim()) have.add(JSON.parse(line).i);
        } catch {
          /* cut line */
        }
    const t0 = performance.now();
    for (let i = FROM; i < FROM + N; i++) {
      if (have.has(i)) continue;
      if (performance.now() - t0 > BUDGET) break;
      const raw = { ...advCase(i), ...EXTRA };
      const line: Record<string, unknown> = { i, raw: JSON.parse(JSON.stringify(raw)) };
      const g0 = performance.now();
      try {
        const r = generateMap(raw as Partial<GenOptions>);
        line.ms = Math.round(performance.now() - g0);
        line.ok = r.ok;
        line.attempt = r.attempt;
        line.simplified = !!r.simplified;
        line.size = `${r.level.width}x${r.level.height}x${r.level.floors.length}`;
        line.resolved = r.resolved;
        line.firstFailure = r.ok ? undefined : r.check.failures[0];
        line.enemies = r.summary.enemies;
        const small = r.options.size === 'small' || r.options.size === 'medium';
        if (small) {
          const again = generateMap(raw as Partial<GenOptions>);
          line.sameTwice = hash(again.level) === hash(r.level);
        }
        const story = { sequences: r.sequences ?? [], documents: r.documents, speakers: r.speakers ?? [], dialogues: r.dialogues ?? [] } as Story;
        const d = DIFFS.includes(r.options.difficulty) ? r.options.difficulty : 'medium';
        const m = measureMap(r.level, story, d);
        line.badEnemies = m.badList.length;
        line.badKinds = [...new Set(m.badList.flatMap((b) => b.why))];
        if (r.ok && (r.options.mode === 'campaign' || r.options.mode === 'coop')) {
          const b = playBot(r.level, { story, difficulty: d, maxSeconds: 900, coop: r.options.mode === 'coop' });
          line.bot = b.finished ? 'finished' : b.reason;
        }
      } catch (err) {
        line.ms = Math.round(performance.now() - g0);
        line.crash = String((err as Error)?.stack ?? err).slice(0, 800);
      }
      line.heapMB = Math.round(process.memoryUsage().heapUsed / 1e6);
      appendFileSync(OUT, JSON.stringify(line) + '\n');
    }
  },
  60 * 60 * 1000,
);
