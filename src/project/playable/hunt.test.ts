/**
 * PROG hunt (env-gated, writes .agents/prog/hunt-<name>.jsonl): what could strand a player who is not the solver?
 * The checker's verdict next to the bot playing the same map in the real game, on every difficulty, alone and in
 * co-op. Sources:
 *   SFM_PROG_HUNT_FILE=x.jsonl   maps saved as projects by another build ({ source, opts, ok, project } per line)
 *   SFM_PROG_HUNT_DIR=dir        saved projects (dir/<any>/project.json), checked as hand-made maps
 *   SFM_PROG_HUNT_GEN=N          N maps from today's generators (campaign and co-op)
 *   SFM_PROG_HUNT_MIX=N          N maps from the other ways a map is made: Endless runs, a run of maps, Pure Boomer
 *                                Shooter, and missions of a planned campaign, in turn
 * SFM_PROG_HUNT_BOT=K: the bot plays the first K maps (default 30) and every map the checker says can't be finished.
 */
import { appendFileSync, existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { it } from 'vitest';
import { Rng } from '../../music/rng';
import { codeFrom, generateMap, SETTING_IDS, type GenOptions } from '../generator';
import { allThemes } from '../generator/catalog';
import { generateRun } from '../generator/project';
import { endlessMap } from '../endless';
import { createProject } from '../defaults';
import { planCampaign } from '../campaigngen/bible';
import { buildCampaign } from '../campaigngen/build';
import { STUB_STORY } from '../campaigngen/storyEntry';
import { GENRE_IDS } from '../campaigngen/types';
import { generateBoomer } from '../boomer/generate';
import { parseProjectJson } from '../normalize';
import type { Difficulty, Level, Project } from '../types';
import type { Story } from '../story';
import { checkPlayable, type PlayMode } from './index';
import { playBot } from './bot';

const FILE = process.env.SFM_PROG_HUNT_FILE;
const DIR = process.env.SFM_PROG_HUNT_DIR;
const GEN = Number(process.env.SFM_PROG_HUNT_GEN ?? 0);
const MIX = Number(process.env.SFM_PROG_HUNT_MIX ?? 0);
const BOTK = Number(process.env.SFM_PROG_HUNT_BOT ?? 30);
const NAME = process.env.SFM_PROG_OUT ?? 'hunt';
const DIFFS: Difficulty[] = ['easy', 'medium', 'hard', 'insane'];

it.skipIf(!FILE && !DIR && !GEN && !MIX)(
  'PROG hunt: checker and bot side by side',
  () => {
    const out = `.agents/prog/hunt-${NAME}.jsonl`;
    writeFileSync(out, '');
    let n = 0;
    const one = (
      source: string,
      opts: unknown,
      level: Level,
      story: Story | undefined,
      mode: PlayMode,
      strict: boolean,
      extra: Record<string, unknown> = {},
    ) => {
      const t = performance.now();
      const r = checkPlayable(level, { mode, story, strict });
      const checkMs = Math.round(performance.now() - t);
      const bots: { d: Difficulty; coop: boolean; finished: boolean; reason: string; seconds: number }[] = [];
      if (n < BOTK || !r.finishable) {
        for (const d of DIFFS) {
          const b = playBot(level, { story, difficulty: d, maxSeconds: 600 });
          bots.push({ d, coop: false, finished: b.finished, reason: b.reason, seconds: Math.round(b.seconds) });
        }
        if (mode === 'coop' || mode === 'campaign') {
          const b = playBot(level, { story, difficulty: 'medium', coop: true, maxSeconds: 600 });
          bots.push({ d: 'medium', coop: true, finished: b.finished, reason: b.reason, seconds: Math.round(b.seconds) });
        }
      }
      appendFileSync(
        out,
        JSON.stringify({
          source,
          opts,
          mode,
          floors: level.floors.length,
          ...extra,
          ok: r.ok,
          finishable: r.finishable,
          failures: r.failures.map((f) => ({ code: f.code, message: f.message })),
          bots,
          checkMs,
        }) + '\n',
      );
      n++;
    };
    const storyOf = (p: Project): Story => p.story;
    if (FILE)
      for (const line of readFileSync(FILE, 'utf8').split('\n')) {
        if (!line.trim()) continue;
        const row = JSON.parse(line) as { source: string; opts: { mode?: string }; ok: boolean; genFailures?: string[]; project: string };
        let parsed: ReturnType<typeof parseProjectJson>;
        try {
          parsed = parseProjectJson(row.project);
        } catch (e) {
          appendFileSync(out, JSON.stringify({ source: row.source, opts: row.opts, loadError: String(e).slice(0, 200) }) + '\n');
          continue;
        }
        const p = parsed.project;
        const mode: PlayMode = row.opts?.mode === 'coop' ? 'coop' : 'campaign';
        one(row.source, row.opts, p.levels[0], storyOf(p), mode, true, {
          oldOk: row.ok,
          oldFailures: row.genFailures ?? [],
          repairs: parsed.repairs.slice(0, 4),
        });
      }
    if (DIR && existsSync(DIR))
      for (const d of readdirSync(DIR)) {
        const f = `${DIR}/${d}/project.json`;
        if (!existsSync(f)) continue;
        const parsed = parseProjectJson(readFileSync(f, 'utf8'));
        for (const level of parsed.project.levels)
          one(`${d}:${level.name}`, {}, level, storyOf(parsed.project), 'campaign', false, { repairs: parsed.repairs.slice(0, 4) });
      }
    if (GEN) {
      const rng = new Rng(4242 + Number(process.env.SFM_PROG_SEED ?? 1) * 131);
      const themes = allThemes().map((t) => t.id);
      for (let k = 0; k < GEN; k++) {
        const o: Partial<GenOptions> & { mode: 'campaign' | 'coop' } = {
          theme: rng.chance(0.1) ? 'random' : rng.pick(themes),
          mode: rng.chance(0.25) ? ('coop' as const) : ('campaign' as const),
          setting: rng.chance(0.3) ? ('random' as const) : rng.pick(SETTING_IDS),
          size: rng.pick(['small', 'small', 'medium', 'medium', 'large'] as const),
          complexity: rng.int(1, 5),
          difficulty: rng.pick(DIFFS),
          boss: rng.chance(0.3),
          maze: rng.chance(0.1),
          hybrid: rng.chance(0.15),
          code: codeFrom(rng.u32()),
        };
        const r = generateMap(o);
        const story = { sequences: r.sequences ?? [], documents: r.documents, speakers: r.speakers ?? [], dialogues: r.dialogues ?? [] } as Story;
        one('generateMap', o, r.level, story, o.mode, true, { genOk: r.ok });
      }
    }
    if (MIX) {
      const rng = new Rng(777 + Number(process.env.SFM_PROG_SEED ?? 1) * 131);
      const storyOfGen = (r: { sequences?: Story['sequences']; documents: Story['documents']; speakers?: Story['speakers']; dialogues?: Story['dialogues'] }) =>
        ({ sequences: r.sequences ?? [], documents: r.documents, speakers: r.speakers ?? [], dialogues: r.dialogues ?? [] }) as Story;
      for (let k = 0, made = 0; made < MIX && k < MIX * 3; k++) {
        const kind = k % 4;
        if (kind === 0) {
          const start = codeFrom(rng.u32());
          const at = rng.int(0, 40);
          const r = endlessMap(createProject('Hunt'), start, at);
          one(`endless#${at}`, { start, n: at }, r.level, storyOfGen(r), 'campaign', true, { genOk: r.ok });
          made++;
        } else if (kind === 1) {
          const o = { theme: rng.pick(allThemes().map((t) => t.id)), mode: 'campaign' as const, size: rng.pick(['small', 'medium'] as const), code: codeFrom(rng.u32()) };
          const maps = generateRun(o, { count: 2, varyThemes: rng.chance(0.5), sameMusic: true });
          maps.forEach((r, i) => one(`generateRun#${i}`, r.options, r.level, storyOfGen(r), 'campaign', true, { genOk: r.ok }));
          made += maps.length;
        } else if (kind === 2) {
          const s = {
            theme: rng.chance(0.2) ? 'everything' : 'random',
            seed: codeFrom(rng.u32()),
            size: rng.pick(['small', 'medium', 'large'] as const),
            difficulty: rng.pick(DIFFS),
            intensity: rng.pick(['calm', 'normal', 'intense'] as const),
          };
          one('boomer', s, generateBoomer(s).level, undefined, 'campaign', true);
          made++;
        } else {
          const settings = {
            length: 2,
            genre: rng.pick([...GENRE_IDS, 'random' as const]),
            seed: codeFrom(rng.u32()),
            mapSize: rng.pick(['small', 'medium'] as const),
            difficulty: rng.pick(DIFFS),
          };
          let built: ReturnType<typeof buildCampaign>;
          try {
            built = buildCampaign(createProject('Hunt'), planCampaign(settings, STUB_STORY).bible, { story: STUB_STORY });
          } catch {
            continue; // refused: nothing is added (the creator is told to try another seed)
          }
          for (const b of built.record.built) {
            const level = built.project.levels.find((l) => l.id === b.levelId)!;
            one(`campaign:${b.missionId}`, settings, level, built.project.story, 'campaign', true);
            made++;
          }
        }
      }
    }
  },
  3_600_000,
);
