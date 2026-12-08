/**
 * PROG checkpoint death test (env-gated, writes .agents/prog/death-<name>.jsonl): owner checkpoint spec 11.4, block 4
 * part 7 and block 5. On generated campaign and co-op maps with checkpoints, the bot (bot.ts) plays the map in the real
 * game and dies on purpose a second after each checkpoint the game saves, comes back the game's own way and plays on to
 * the exit. Per map: alone with Normal Checkpoints, alone starved (25 health, every weapon empty), co-op on co-op maps,
 * and alone with Persistent World Respawn, normal and starved (SFM_PROG_PWR=0: not). Also per map: the expected checkpoint order (the
 * main way, checkpointgen's checkpointRoute) next to the order the bot stepped on them, and checkpointgen's own check
 * (the solver: the exit reachable from each checkpoint's respawn state).
 *   SFM_PROG_DEATH=N   N maps (SFM_PROG_SEED picks the set; SFM_PROG_OUT names the file)
 * What is simulated: the death (the game's own damage, from nothing in the world: hostile enemies are left out of every
 * bot run) and the press of "Back to checkpoint" (the call the button makes). The rest is the game's own code.
 */
import { appendFileSync, writeFileSync } from 'node:fs';
import { it } from 'vitest';
import { Rng } from '../../music/rng';
import { codeFrom, generateMap, SETTING_IDS, type GenOptions } from '../generator';
import { allThemes } from '../generator/catalog';
import { checkCheckpoints, checkpointRoute, type CheckpointDensity } from '../checkpointgen';
import { defaultSettings } from '../defaults';
import type { Difficulty, GameSettings } from '../types';
import type { Story } from '../story';
import { playBot, type BotOptions } from './bot';

const N = Number(process.env.SFM_PROG_DEATH ?? 0);
const PWR = process.env.SFM_PROG_PWR !== '0';
// SFM_PROG_PLAIN=1: also a run with no deaths and no walking to checkpoints (the plain way: keys, then the exit), whose
// `missed` says which checkpoints a player going straight on walks past.
const PLAIN = process.env.SFM_PROG_PLAIN === '1';
const NAME = process.env.SFM_PROG_OUT ?? 'death';
const DIFFS: Difficulty[] = ['easy', 'medium', 'hard', 'insane'];

it.skipIf(!N)(
  'PROG death test: die after every checkpoint and still finish',
  () => {
    const out = `.agents/prog/death-${NAME}.jsonl`;
    writeFileSync(out, '');
    const rng = new Rng(9001 + Number(process.env.SFM_PROG_SEED ?? 1) * 131);
    const themes = allThemes().map((t) => t.id);
    for (let made = 0, k = 0; made < N && k < N * 4; k++) {
      const o: Partial<GenOptions> & { mode: 'campaign' | 'coop' } = {
        theme: rng.chance(0.1) ? 'random' : rng.pick(themes),
        mode: rng.chance(0.25) ? ('coop' as const) : ('campaign' as const),
        setting: rng.chance(0.3) ? ('random' as const) : rng.pick(SETTING_IDS),
        size: rng.pick(['small', 'medium', 'medium', 'large'] as const),
        complexity: rng.int(1, 5),
        difficulty: rng.pick(DIFFS),
        boss: rng.chance(0.3),
        maze: rng.chance(0.1),
        hybrid: rng.chance(0.15),
        checkpoints: rng.pick(['few', 'normal', 'normal', 'many'] as CheckpointDensity[]),
        code: codeFrom(rng.u32()),
      };
      const r = generateMap(o);
      const level = r.level;
      const story = { sequences: r.sequences ?? [], documents: r.documents, speakers: r.speakers ?? [], dialogues: r.dialogues ?? [] } as Story;
      const pads = level.floors.flatMap((f) => f.things.filter((t) => t.type === 'checkpoint'));
      if (!r.ok || !pads.length) continue;
      made++;
      const d = o.difficulty!;
      const cmode = o.mode === 'coop' ? 'coop' : 'campaign';
      const route = checkpointRoute(level, { mode: cmode, story, difficulty: d });
      const expected = route.route
        ? route.checkpoints
            .filter((c) => c.routeIndex >= 0)
            .sort((a, b) => a.routeIndex - b.routeIndex)
            .map((c) => c.n)
        : null;
      const report = checkCheckpoints(level, { mode: cmode, story, difficulty: d, generated: true });
      const settings = (extra: Partial<GameSettings> = {}): GameSettings => ({ ...defaultSettings('', level.id), ...extra });
      const runs: { name: string; opts: BotOptions }[] = [
        { name: 'normal', opts: { deaths: 'normal', settings: settings() } },
        { name: 'starved', opts: { deaths: 'starved', settings: settings() } },
      ];
      if (PWR) runs.push({ name: 'pwr', opts: { deaths: 'normal', settings: settings({ checkpointRespawn: 'persistent' }) } });
      if (PWR) runs.push({ name: 'pwr-starved', opts: { deaths: 'starved', settings: settings({ checkpointRespawn: 'persistent' }) } });
      if (o.mode === 'coop') runs.push({ name: 'coop', opts: { deaths: 'normal', coop: true } });
      if (PLAIN) runs.push({ name: 'plain', opts: { settings: settings() } });
      const results = runs.map(({ name, opts }) => {
        const t0 = performance.now();
        const b = playBot(level, { story, difficulty: d, maxSeconds: 900, ...opts });
        return {
          name,
          finished: b.finished,
          reason: b.reason,
          seconds: Math.round(b.seconds),
          order: b.checkpointOrder,
          saved: b.checkpointSaved,
          deaths: b.respawns.length,
          // Checkpoints on the main way the game never took (its own record: CHECKPOINT_NEAR with a clear line).
          missed: (expected ?? []).filter((n) => !b.checkpointsTaken.includes(n)),
          // The bot's own stepping-on record (within 0.6 of the middle): an extra column, not the measure.
          notSteppedOn: (expected ?? []).filter((n) => !b.checkpointOrder.includes(n)),
          taken: b.checkpointsTaken,
          problems: b.respawns.filter((x) => x.problems.length).map((x) => ({ n: x.n, problems: x.problems, lit: x.lit, died: x.died, back: x.back })),
          // The deaths before it stopped (when it did not finish): the last checkpoint it came back to.
          lastDeath: b.respawns.length ? b.respawns[b.respawns.length - 1].n : 0,
          ms: Math.round(performance.now() - t0),
        };
      });
      const kinds = route.route ? [...new Set(route.progress.map((p) => p.kind))] : [];
      appendFileSync(
        out,
        JSON.stringify({
          code: o.code,
          opts: o,
          floors: level.floors.length,
          checkpoints: pads.length,
          kinds,
          events: story.sequences.length,
          expected,
          routeWhy: route.route ? null : route.reason,
          check: { ok: report.ok, failed: report.failed.map((f) => `${f.rule}: ${f.message}`), warnings: report.warnings.length },
          runs: results,
        }) + '\n',
      );
    }
  },
  6 * 60 * 60 * 1000,
);
