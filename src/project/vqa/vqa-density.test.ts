/**
 * VQA enemy amount (spec 2.C, 8 "enemy population"): the SAME map settings and code made at every enemy amount
 * (Sparse, Normal, Increased, Heavy), measured in the real game (vqa-lib measureMap) and checked for:
 *   - more enemies as the amount goes up (per map and on average), within the size's caps;
 *   - the stats the game gives each enemy type (health, damage, speed, aggression, sight: rules.ts enemyStats, with
 *     the map's own per-enemy numbers) are the same at every amount: the amount never changes difficulty;
 *   - spacing (groups, gaps, enemies near the start) and placement problems (in walls, in each other, on doors,
 *     unreachable) at each amount;
 *   - the load with everything awake (vqa-enav, at the start only) and the generation time.
 * Batch: VQA_DENS=1 VQA_FROM=i VQA_N=n VQA_OUT=name VQA_BUDGET_S=s [VQA_ENAV_S=20]
 * Maps from vqa-baseline's itemOptions(i) (all five modes in turn, sizes in turn), on one difficulty picked from i.
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { it } from 'vitest';
import { generateMap, type GenOptions } from '../generator';
import { headlessGame } from '../playable/headless';
import type { Story } from '../story';
import type { Difficulty } from '../types';
import { itemOptions } from './vqa-baseline.test';
import { fingerprints, measureGame } from './vqa-lib.test';
import { enemyNavRun } from './vqa-enav.test';

// 'absent': no setting at all (an old project's options); it must give exactly the Normal map.
const AMOUNTS = ['absent', 'sparse', 'normal', 'increased', 'heavy'] as const;
const DIFFS: Difficulty[] = ['easy', 'medium', 'hard', 'insane'];
const STAT_KEYS = ['health', 'damage', 'speed', 'aggression', 'sight'] as const;

interface StatsIn {
  enemies: { id: string; def: { id: string }; stats: Record<(typeof STAT_KEYS)[number], number> }[];
}

const ON = process.env.VQA_DENS === '1';
const FROM = Number(process.env.VQA_FROM ?? 0);
const N = Number(process.env.VQA_N ?? 0);
const BUDGET = Number(process.env.VQA_BUDGET_S ?? 470) * 1000;
const ENAV_S = Number(process.env.VQA_ENAV_S ?? 20);
const DIR = process.env.VQA_DIR ?? '.agents/vqa';
const OUT = `${DIR}/${process.env.VQA_OUT ?? 'dens'}.jsonl`;

it.skipIf(!ON || !N)(
  'VQA enemy amount batch: the same map at every amount',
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
      const difficulty = DIFFS[Math.floor(i / 20) % 4];
      const base = { ...itemOptions(i), difficulty };
      const variants = AMOUNTS.map((amount) => {
        const o = (amount === 'absent' ? { ...base } : { ...base, enemyDensity: amount }) as Partial<GenOptions>;
        const g0 = performance.now();
        try {
          const r = generateMap(o);
          const genMs = Math.round(performance.now() - g0);
          const story = { sequences: r.sequences ?? [], documents: r.documents, speakers: r.speakers ?? [], dialogues: r.dialogues ?? [] } as Story;
          const g = headlessGame(r.level, { story, difficulty });
          const m = measureGame(r.level, g, difficulty);
          // Stats per enemy type as the game made them: distinct tuples.
          const byType: Record<string, string[]> = {};
          for (const e of (g as unknown as StatsIn).enemies) {
            const k = STAT_KEYS.map((s) => Math.round(e.stats[s] * 100) / 100).join('/');
            const l = (byType[e.def.id] ??= []);
            if (!l.includes(k)) l.push(k);
          }
          let overrides = 0;
          for (const fl of r.level.floors) for (const t of fl.things) if (t.type.startsWith('enemy_') && STAT_KEYS.some((s) => typeof t.props[s] === 'number')) overrides++;
          try {
            g.stop();
          } catch {
            /* headless */
          }
          const load = r.ok && amount !== 'absent' && amount !== 'sparse' && (o.mode === 'campaign' || o.mode === 'coop') ? enemyNavRun(r.level, story, difficulty, null, ENAV_S) : null;
          return {
            amount,
            ok: r.ok,
            attempt: r.attempt,
            genMs,
            summaryEnemies: r.summary.enemies,
            game: m.game,
            per100: m.per100,
            groups: m.groups,
            groupMax: m.groupMax,
            groupMean: m.groupMean,
            gapP10: m.gaps.length ? m.gaps[Math.floor(m.gaps.length / 10)] : null,
            near6: m.near6,
            near10: m.near10,
            bad: m.bad,
            badList: m.badList.slice(0, 5),
            elevated: m.height.elevatedFoes,
            bosses: m.bosses,
            ambush: m.ambush,
            byType,
            overrides,
            res: m.res,
            outdoor: m.outdoor,
            crowd: m.crowd,
            mix: m.mix,
            quiet: m.quiet,
            floors: m.floors,
            storeys: m.height.storeys,
            fp: fingerprints(r.level),
            load: load && { ms: load.msPerGameSecond, movers: load.movers, stuck: load.stuck, progressed: load.progressed, reachable: load.reachable },
          };
        } catch (err) {
          return { amount, crash: String((err as Error)?.stack ?? err).slice(0, 800) };
        }
      });
      appendFileSync(OUT, JSON.stringify({ i, opts: base, variants }) + '\n');
    }
  },
  60 * 60 * 1000,
);
