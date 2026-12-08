/**
 * VQA campaign enemy curve (density spec 11 and the owner's note: "not level one 40 enemies, level two 200, level three
 * 15"; vertical spec 4 and 8 "campaign tests"). The SAME campaign (seed, length, size, difficulty) planned and built at
 * several enemy amounts, every mission's map made the way the campaign builder makes it (planCampaign, writeAll,
 * missionBrief, missionOptions, generateMap), then measured in the real game (vqa-lib) and played by the bot.
 * Per mission: the options the map got (does it carry the campaign's amount?), the enemies the game puts in, per 100
 * walkable cells, supplies against enemy health, storeys, the gate, the bot start to exit.
 * Batch: VQA_CAMP=1 VQA_FROM=i VQA_N=n VQA_OUT=name VQA_BUDGET_S=s [VQA_AMOUNTS=normal,heavy]
 * Campaign i: length [3, 5, 8, 4, 6][i % 5], size [small, medium, large][i % 3], difficulty from i, genre from i.
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { it } from 'vitest';
import { generateMap } from '../generator';
import { planCampaign, writeAll } from '../campaigngen/bible';
import { missionBrief, missionOptions } from '../campaigngen/build';
import { GENRE_IDS, type CampaignSettings } from '../campaigngen/types';
import { playBot } from '../playable/bot';
import type { Story } from '../story';
import type { Difficulty } from '../types';
import { measureMap } from './vqa-lib.test';

const ON = process.env.VQA_CAMP === '1';
const FROM = Number(process.env.VQA_FROM ?? 0);
const N = Number(process.env.VQA_N ?? 0);
const BUDGET = Number(process.env.VQA_BUDGET_S ?? 470) * 1000;
const DIR = process.env.VQA_DIR ?? '.agents/vqa';
const OUT = `${DIR}/${process.env.VQA_OUT ?? 'camp'}.jsonl`;
const AMOUNTS = (process.env.VQA_AMOUNTS ?? 'normal,heavy').split(',');
const DIFFS: Difficulty[] = ['easy', 'medium', 'hard', 'insane'];

export function campaignSettings(i: number): Partial<CampaignSettings> {
  return {
    length: [3, 5, 8, 4, 6][i % 5],
    mapSize: (['small', 'medium', 'large'] as const)[i % 3],
    difficulty: DIFFS[Math.floor(i / 3) % 4],
    genre: GENRE_IDS[(i * 7) % GENRE_IDS.length],
    seed: `VQA-CAMP-${i}`,
  };
}

it.skipIf(!ON || !N)(
  'VQA campaign batch: the enemy curve across missions at each amount',
  () => {
    mkdirSync(DIR, { recursive: true });
    const have = new Set<string>();
    if (existsSync(OUT))
      for (const line of readFileSync(OUT, 'utf8').split('\n'))
        try {
          if (line.trim()) {
            const j = JSON.parse(line);
            have.add(`${j.i}/${j.amount}`);
          }
        } catch {
          /* cut line */
        }
    const t0 = performance.now();
    for (let i = FROM; i < FROM + N; i++)
      for (const amount of AMOUNTS) {
        if (have.has(`${i}/${amount}`)) continue;
        if (performance.now() - t0 > BUDGET) return;
        const settings = { ...campaignSettings(i), ...(amount === 'normal' || amount === 'absent' ? {} : { enemyDensity: amount }) } as Partial<CampaignSettings>;
        const line: Record<string, unknown> = { i, amount, settings };
        try {
          const { bible } = planCampaign(settings);
          const { stories } = writeAll(bible);
          line.missions = bible.outline.map((_, k) => {
            const brief = missionBrief(bible, k, stories[k]);
            const o = missionOptions(bible, k, brief);
            const g0 = performance.now();
            const r = generateMap(o);
            const genMs = Math.round(performance.now() - g0);
            const story = { sequences: r.sequences ?? [], documents: r.documents, speakers: r.speakers ?? [], dialogues: r.dialogues ?? [] } as Story;
            const d = (o.difficulty ?? 'medium') as Difficulty;
            const m = measureMap(r.level, story, d);
            const b = r.ok ? playBot(r.level, { story, difficulty: d, maxSeconds: 900 }) : null;
            return {
              k,
              optAmount: (o as Record<string, unknown>).enemyDensity ?? null,
              difficulty: d,
              boss: !!o.boss,
              complexity: o.complexity,
              ok: r.ok,
              genMs,
              game: m.game,
              per100: m.per100,
              groups: m.groups,
              ratio: m.res.ratio,
              bad: m.badList.length,
              storeys: m.height.storeys,
              floors: m.floors,
              bot: b ? (b.finished ? 'finished' : b.reason) : null,
            };
          });
        } catch (err) {
          line.crash = String((err as Error)?.stack ?? err).slice(0, 800);
        }
        appendFileSync(OUT, JSON.stringify(line) + '\n');
      }
  },
  60 * 60 * 1000,
);
