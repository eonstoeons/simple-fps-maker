/**
 * VQA baseline / stress batch (env-gated, deterministic, resumable). One JSON line per item in .agents/vqa/<OUT>.jsonl;
 * the counts reported are the lines actually written.
 *   VQA_GEN=1            run it
 *   VQA_FROM=i VQA_N=n   items i .. i+n-1 (each item's settings come from its index only)
 *   VQA_OUT=name         output file name (default base)
 *   VQA_BUDGET_S=s       stop starting new items after s seconds (default 480: one heavy slot)
 *   VQA_DIFFS=easy,hard  difficulties per item (default all four)
 *   VQA_MODES=campaign   restrict the modes (default all five, in turn by index)
 *   VQA_BOT=0            skip the bot
 *   VQA_EXTRA={...}      JSON merged into every item's options (e.g. a density setting once DENS adds one)
 * Item i: mode = MODES[i % modes], size = SIZES[floor(i / modes) % 4], the rest of the settings from Rng(i); the SAME map
 * code and settings are generated once per difficulty, so the difficulty columns compare like with like.
 * Per variant: generation time, the gate result, measureMap (vqa-lib), and on campaign / co-op maps the bot (the real
 * game, start to exit, walking and jumping as the game allows).
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { it } from 'vitest';
import { Rng } from '../../music/rng';
import { codeFrom, generateMap, SETTING_IDS, type GenOptions } from '../generator';
import { allThemes } from '../generator/catalog';
import { LAYOUT_IDS } from '../generator/archetypes';
import { playBot } from '../playable/bot';
import type { Story } from '../story';
import type { Difficulty } from '../types';
import { fingerprints, measureMap } from './vqa-lib.test';

const ON = process.env.VQA_GEN === '1';
const FROM = Number(process.env.VQA_FROM ?? 0);
const N = Number(process.env.VQA_N ?? 0);
const BUDGET = Number(process.env.VQA_BUDGET_S ?? 480) * 1000;
// VQA_DIR: where the results go (absolute when the probe runs from the frozen baseline copy in .agents/vqa/base).
const DIR = process.env.VQA_DIR ?? '.agents/vqa';
const OUT = `${DIR}/${process.env.VQA_OUT ?? 'base'}.jsonl`;
const ALL_DIFFS: Difficulty[] = ['easy', 'medium', 'hard', 'insane'];
const DIFFS = (process.env.VQA_DIFFS ? process.env.VQA_DIFFS.split(',') : ALL_DIFFS) as Difficulty[];
const MODES = (process.env.VQA_MODES ? process.env.VQA_MODES.split(',') : ['campaign', 'coop', 'horde', 'deathmatch', 'team']) as GenOptions['mode'][];
const SIZES = ['small', 'medium', 'large', 'huge'] as const;
const BOT = process.env.VQA_BOT !== '0';
// VQA_FP_ONLY=1: generate and fingerprint only (the byte-identical check), no game measure, no bot.
const FP_ONLY = process.env.VQA_FP_ONLY === '1';
const EXTRA = process.env.VQA_EXTRA ? (JSON.parse(process.env.VQA_EXTRA) as Partial<GenOptions>) : {};

function done(): Set<number> {
  const s = new Set<number>();
  if (!existsSync(OUT)) return s;
  for (const line of readFileSync(OUT, 'utf8').split('\n'))
    if (line.trim())
      try {
        s.add(JSON.parse(line).i);
      } catch {
        /* a line cut off by a killed run: that item runs again */
      }
  return s;
}

export function itemOptions(i: number): Partial<GenOptions> {
  const rng = new Rng(7001 + i * 7919);
  const themes = allThemes().map((t) => t.id);
  const mode = MODES[i % MODES.length];
  const size = SIZES[Math.floor(i / MODES.length) % SIZES.length];
  return {
    theme: rng.chance(0.1) ? 'random' : rng.pick(themes),
    mode,
    setting: rng.chance(0.3) ? 'random' : rng.pick(SETTING_IDS),
    size,
    complexity: rng.int(1, 5),
    boss: rng.chance(0.3),
    maze: rng.chance(0.08),
    hybrid: mode === 'horde' || mode === 'deathmatch' ? rng.chance(0.15) : false,
    monsters: mode === 'deathmatch' || mode === 'team' ? rng.chance(0.5) : false,
    layout: rng.chance(0.5) ? 'auto' : rng.pick(LAYOUT_IDS),
    code: codeFrom(rng.u32()),
    ...EXTRA,
  };
}

it.skipIf(!ON || !N)(
  'VQA baseline batch: enemies, height and traversal per map',
  () => {
    mkdirSync(DIR, { recursive: true });
    const have = done();
    const t0 = performance.now();
    for (let i = FROM; i < FROM + N; i++) {
      if (have.has(i)) continue;
      if (performance.now() - t0 > BUDGET) break;
      const base = itemOptions(i);
      const variants = DIFFS.map((difficulty) => {
        const o = { ...base, difficulty };
        const g0 = performance.now();
        let r: ReturnType<typeof generateMap>;
        try {
          r = generateMap(o);
        } catch (err) {
          return { difficulty, crash: String((err as Error)?.stack ?? err).slice(0, 600) };
        }
        const genMs = Math.round(performance.now() - g0);
        const story = { sequences: r.sequences ?? [], documents: r.documents, speakers: r.speakers ?? [], dialogues: r.dialogues ?? [] } as Story;
        if (FP_ONLY) return { difficulty, ok: r.ok, attempt: r.attempt, genMs, summaryEnemies: r.summary.enemies, fp: fingerprints(r.level) };
        let m: ReturnType<typeof measureMap> | { error: string };
        try {
          m = measureMap(r.level, story, difficulty);
        } catch (err) {
          m = { error: String((err as Error)?.stack ?? err).slice(0, 600) };
        }
        let bot: Record<string, unknown> | null = null;
        if (BOT && r.ok && (o.mode === 'campaign' || o.mode === 'coop')) {
          const b0 = performance.now();
          try {
            const b = playBot(r.level, { story, difficulty, maxSeconds: 900, coop: o.mode === 'coop' });
            bot = {
              finished: b.finished,
              reason: b.finished ? undefined : b.reason,
              seconds: Math.round(b.seconds),
              jumps: b.jumps,
              detours: b.detours.length,
              explored: b.explored,
              stuckAt: b.stuckAt,
              ms: Math.round(performance.now() - b0),
            };
          } catch (err) {
            bot = { crash: String((err as Error)?.stack ?? err).slice(0, 600) };
          }
        }
        return {
          difficulty,
          ok: r.ok,
          attempt: r.attempt,
          simplified: !!r.simplified,
          repaired: r.repaired?.length ?? 0,
          genMs,
          summaryLevels: r.summary.levels,
          summaryEnemies: r.summary.enemies,
          resolved: r.resolved,
          fp: fingerprints(r.level),
          m,
          bot,
        };
      });
      appendFileSync(OUT, JSON.stringify({ i, opts: base, variants }) + '\n');
    }
  },
  60 * 60 * 1000,
);
