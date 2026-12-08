/**
 * PROG mass audit: maps from every generation path, each final map (as the game loads it) through the strict
 * playability check, streamed one line per map to .agents/prog/<name>.jsonl. Skipped unless SFM_PROG_N is set:
 *   SFM_PROG_N=200 SFM_PROG_KIND=gen SFM_PROG_SEED=1 npx vitest run src/project/playable/audit.test.ts
 * KIND: gen (generateMap, random options), run (generateRun), endless (Endless runs), camp (campaign planner with its
 * story), boomer (Pure Boomer Shooter), all (a share of each).
 */
import { appendFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { it } from 'vitest';
import { Rng } from '../../music/rng';
import { generateMap, codeFrom, GEN_MODES, SETTING_IDS, SIZE_IDS, type GenOptions, type GenResult } from '../generator';
import { allThemes } from '../generator/catalog';
import { generateRun } from '../generator/project';
import { endlessMap } from '../endless';
import { createProject } from '../defaults';
import { planCampaign } from '../campaigngen/bible';
import { buildCampaign } from '../campaigngen/build';
import { STUB_STORY } from '../campaigngen/storyEntry';
import { GENRE_IDS } from '../campaigngen/types';
import { generateBoomer } from '../boomer/generate';
import { checkPlayable, type PlayMode } from './index';
import { jumpBypasses } from './bypass';
import type { Difficulty, Level, Project } from '../types';

const N = Number(process.env.SFM_PROG_N ?? 0);
const KIND = process.env.SFM_PROG_KIND ?? 'all';
const SEED = Number(process.env.SFM_PROG_SEED ?? 1);
const NAME = process.env.SFM_PROG_OUT ?? `audit-${KIND}-${SEED}`;
/** SFM_PROG_JUMP=1: campaign and co-op maps also checked as a jumping player plays them (traps, locks got round). */
const JUMP = process.env.SFM_PROG_JUMP === '1';

interface Row {
  source: string;
  opts: unknown;
  mode: PlayMode;
  genOk: boolean;
  genFailures: string[];
  ok: boolean;
  failures: { code: string; message: string }[];
  warnings: { code: string; message: string }[];
  ms: number;
  checkMs: number;
  attempt?: number;
  /** As a jumping player plays it (SFM_PROG_JUMP=1). */
  jump?: Record<string, unknown>;
}

it.skipIf(!N)(
  `audit ${N} maps (${KIND})`,
  () => {
    if (!existsSync('.agents/prog')) mkdirSync('.agents/prog', { recursive: true });
    const file = `.agents/prog/${NAME}.jsonl`;
    writeFileSync(file, '');
    const rng = new Rng(20261208 + SEED * 7919);
    const themes = allThemes().map((t) => t.id);
    const sizes = ['small', 'small', 'medium', 'medium', 'large', 'huge'] as const;
    const diffs: Difficulty[] = ['easy', 'medium', 'hard', 'insane'];
    let made = 0;
    const write = (r: Row) => {
      appendFileSync(file, JSON.stringify(r) + '\n');
      made++;
    };
    const check = (source: string, opts: unknown, mode: PlayMode, level: Level, project: Project | null, gen: GenResult | null, ms: number) => {
      const t = performance.now();
      const story = project
        ? project.story
        : gen
          ? { sequences: gen.sequences ?? [], documents: gen.documents, speakers: gen.speakers ?? [], dialogues: gen.dialogues ?? [] }
          : undefined;
      const res = checkPlayable(level, { mode, story, strict: true });
      let jump: Record<string, unknown> | undefined;
      if (JUMP && (mode === 'campaign' || mode === 'coop')) {
        const j = checkPlayable(level, { mode, story, jump: true });
        const codes = [...j.failures, ...j.warnings].map((f) => f.code);
        const by = jumpBypasses(level, { mode, story });
        jump = {
          finishable: j.finishable,
          trap: codes.includes('trap'),
          codes: [...new Set(codes)].slice(0, 8),
          bypass: by.filter((b) => !b.walkAround).map((b) => ({ lock: b.lock, jumps: b.jumps.slice(0, 2) })),
          guardsNothing: by.filter((b) => b.walkAround).length,
        };
      }
      write({
        ...(jump ? { jump } : {}),
        source,
        opts,
        mode,
        genOk: gen ? gen.ok : true,
        genFailures: gen ? gen.check.failures.slice(0, 4) : [],
        ok: res.ok,
        failures: res.failures.map((f) => ({ code: f.code, message: f.message })),
        warnings: res.warnings.slice(0, 6).map((f) => ({ code: f.code, message: f.message })),
        ms: Math.round(ms),
        checkMs: Math.round(performance.now() - t),
        ...(gen ? { attempt: gen.attempt } : {}),
      });
    };
    const randomOpts = (): Partial<GenOptions> => ({
      theme: rng.chance(0.1) ? 'random' : rng.pick(themes),
      mode: rng.pick(GEN_MODES),
      setting: rng.chance(0.3) ? 'random' : rng.pick(SETTING_IDS),
      size: rng.pick(sizes),
      complexity: rng.int(1, 5),
      difficulty: rng.pick(diffs),
      weapons: rng.pick(['theme', 'game', 'any'] as const),
      mixIn: rng.chance(0.2) ? rng.pick(themes) : null,
      boss: rng.chance(0.3),
      monsters: rng.chance(0.3),
      hybrid: rng.chance(0.15),
      maze: rng.chance(0.1),
      code: codeFrom(rng.u32()),
    });
    const kinds = KIND === 'all' ? ['gen', 'gen', 'gen', 'run', 'endless', 'camp', 'boomer'] : [KIND];
    // grid: every theme × mode × size × complexity in turn (the rest random), so no combination is left out.
    const grid =
      KIND === 'grid'
        ? themes.flatMap((theme) =>
            GEN_MODES.flatMap((mode) => SIZE_IDS.flatMap((size) => [1, 2, 3, 4, 5].map((complexity) => ({ theme, mode, size, complexity })))),
          )
        : [];
    let k = 0;
    while (made < N) {
      if (KIND === 'grid') {
        const o = { ...randomOpts(), ...grid[(Number(process.env.SFM_PROG_GRID_FROM ?? 0) + k++) % grid.length] };
        const t = performance.now();
        const r = generateMap(o);
        check('grid', o, r.options.mode, r.level, null, r, performance.now() - t);
        continue;
      }
      const kind = kinds[k++ % kinds.length];
      if (kind === 'gen') {
        const o = randomOpts();
        const t = performance.now();
        const r = generateMap(o);
        check('generateMap', o, r.options.mode, r.level, null, r, performance.now() - t);
      } else if (kind === 'run') {
        const o = { ...randomOpts(), mode: rng.chance(0.3) ? ('coop' as const) : ('campaign' as const), size: rng.pick(['small', 'medium'] as const) };
        const t = performance.now();
        const maps = generateRun(o, { count: 3, varyThemes: rng.chance(0.5), sameMusic: true });
        const ms = (performance.now() - t) / maps.length;
        maps.forEach((r, i) => check(`generateRun#${i}`, r.options, r.options.mode, r.level, null, r, ms));
      } else if (kind === 'endless') {
        const p = createProject('Audit');
        const start = codeFrom(rng.u32());
        for (let n = 0; n < 4 && made < N; n++) {
          const t = performance.now();
          const r = endlessMap(p, start, n);
          check(`endless#${n}`, { start, n, ...r.options, brief: undefined }, 'campaign', r.level, null, r, performance.now() - t);
        }
      } else if (kind === 'endrun') {
        // Endless, as a player plays it: one start code, maps 0, 1, 2… in a row (200 by default).
        const p = createProject('Audit');
        const start = codeFrom(rng.u32());
        const run = Number(process.env.SFM_PROG_RUN ?? 200);
        for (let n = 0; n < run && made < N; n++) {
          const t = performance.now();
          const r = endlessMap(p, start, n);
          check(`endless-run#${n}`, { start, n, ...r.options, brief: undefined }, 'campaign', r.level, null, r, performance.now() - t);
        }
      } else if (kind === 'camp') {
        const settings = {
          length: rng.int(2, 3),
          genre: rng.pick([...GENRE_IDS, 'random' as const]),
          seed: codeFrom(rng.u32()),
          mapSize: rng.pick(['small', 'medium'] as const),
          difficulty: rng.pick(diffs),
        };
        const t = performance.now();
        const { bible } = planCampaign(settings, STUB_STORY);
        let built: ReturnType<typeof buildCampaign>;
        try {
          built = buildCampaign(createProject('Audit'), bible, { story: STUB_STORY });
        } catch (e) {
          // Refused (fail-closed: nothing is added, the creator is told to try another seed). Counted apart.
          appendFileSync(`.agents/prog/${NAME}-refused.jsonl`, JSON.stringify({ source: 'campaign', settings, error: String((e as Error).message ?? e) }) + '\n');
          continue;
        }
        const ms = (performance.now() - t) / Math.max(1, built.record.built.length);
        for (const b of built.record.built) {
          const level = built.project.levels.find((l) => l.id === b.levelId)!;
          check(`campaign:${b.missionId}`, settings, 'campaign', level, built.project, null, ms);
        }
      } else if (kind === 'boomer') {
        const s = {
          theme: rng.chance(0.2) ? 'everything' : 'random',
          seed: codeFrom(rng.u32()),
          size: rng.pick(['small', 'medium', 'large'] as const),
          difficulty: rng.pick(diffs),
          intensity: rng.pick(['calm', 'normal', 'intense'] as const),
        };
        const t = performance.now();
        const r = generateBoomer(s);
        check('boomer', s, 'campaign', r.level, null, null, performance.now() - t);
      }
    }
  },
  3_600_000,
);
