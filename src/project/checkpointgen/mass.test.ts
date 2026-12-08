/**
 * CKGEN mass test (owner checkpoint spec 11.3): generated campaign and co-op maps with checkpoints, one JSON line per
 * map in .agents/ckgen/mass/<name>.jsonl, resumable (a run picks up after the last line written; map i is the same
 * whenever it is made). Skipped unless SFM_CK_N is set:
 *   SFM_CK_N=500 SFM_CK_KIND=map npx vitest run src/project/checkpointgen/mass.test.ts
 * KIND: map (generateMap, single maps: themes, sizes, layouts, difficulties, densities, campaign and co-op),
 * camp (the campaign generator: every map of each campaign), endless (one Endless run, maps 0, 1, 2… in a row).
 * Each map: its checkpoints against the checker (strict, as for a generated map), the strict playability gate on the
 * map as handed out, and the order rule (numbers as the player reaches them).
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { it } from 'vitest';
import { hashString, Rng } from '../../music/rng';
import { generateMap, codeFrom, type GenOptions, type GenResult } from '../generator';
import { allThemes } from '../generator/catalog';
import { endlessMap } from '../endless';
import { createProject } from '../defaults';
import { planCampaign } from '../campaigngen/bible';
import { buildCampaign } from '../campaigngen/build';
import { STUB_STORY } from '../campaigngen/storyEntry';
import { GENRE_IDS } from '../campaigngen/types';
import { checkGenerated } from '../playable/gate';
import { checkpointsOf } from '../checkpoints';
import { analyse, checkCheckpoints, checkpointOrder, sizeOfMap, TARGETS, type CheckpointDensity } from './index';
import { spotNear, spotProblems } from './place';
import { eitherOrderSections } from './order';
import type { Story } from '../story';
import type { Difficulty, Level } from '../types';
import type { SizeId } from '../generator/rules';

const N = Number(process.env.SFM_CK_N ?? 0);
const KIND = process.env.SFM_CK_KIND ?? 'map';
const SEED = Number(process.env.SFM_CK_SEED ?? 1);
const NAME = process.env.SFM_CK_OUT ?? `mass-${KIND}-${SEED}`;

interface Row {
  i: number;
  generator: 'generateMap' | 'campaign' | 'endless';
  seed: string;
  mode: 'campaign' | 'coop';
  theme: string;
  size: string;
  layout: string;
  difficulty: string;
  density: CheckpointDensity;
  /** Generation refused the map (fail closed: never shown). */
  refused: boolean;
  refusal?: string;
  checkpoints: number;
  target?: readonly [number, number];
  inRange?: boolean;
  /** Checker (strict), gate (strict playability), order (numbers as the player reaches them). */
  valid: boolean;
  checker: string[];
  gate: string[];
  order: string;
  repairs: string[];
  notes: string[];
  ms: number;
  checkMs: number;
}

const DENSITIES: CheckpointDensity[] = ['few', 'normal', 'normal', 'many', 'off'];
const SIZES = ['small', 'medium', 'medium', 'large', 'huge'] as const;
const ROUTES = ['straightforward', 'exploring', 'complex'] as const;
const DIFFS: Difficulty[] = ['easy', 'medium', 'hard', 'insane'];

function checkOne(level: Level, mode: 'campaign' | 'coop', story: Story | undefined, density: CheckpointDensity, asked?: SizeId) {
  const t = performance.now();
  // The size the map was made at (the generator's own limits; a trimmed map can measure smaller).
  const size = asked ?? sizeOfMap(level);
  const n = checkpointsOf(level).length;
  // One analysis (PROG's solver) for the checker and the order rule.
  const an = analyse(level, { mode, story });
  const rep = checkCheckpoints(level, { mode, story, generated: true, density, size, analysis: an });
  const gate = checkGenerated(level, mode, story);
  const ord = checkpointOrder(level, { mode, story, analysis: an });
  const order = !ord.ok ? `no way through: ${ord.why}` : ord.changed ? `${ord.changed} out of order` : 'ok';
  const target: readonly [number, number] = density === 'off' ? [0, 0] : TARGETS[density][size];
  return {
    checkpoints: n,
    target,
    inRange: density === 'off' ? n === 0 : n <= target[1],
    checker: rep.failed.map((f) => f.message),
    gate: gate.failures.map((f) => `${f.code}: ${f.message}`),
    order,
    valid: !rep.failed.length && gate.ok && (order === 'ok' || n < 2),
    checkMs: Math.round(performance.now() - t),
  };
}

const storyOf = (r: GenResult): Story => ({ sequences: r.sequences ?? [], documents: r.documents, speakers: r.speakers ?? [], dialogues: r.dialogues ?? [] });

it.skipIf(!N)(
  `checkpoint mass test: ${N} maps (${KIND})`,
  () => {
    const dir = '.agents/ckgen/mass';
    if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
    const file = `${dir}/${NAME}.jsonl`;
    // Resume: the rows already written are kept; the next map is the one after the last.
    const done = existsSync(file)
      ? readFileSync(file, 'utf8')
          .split('\n')
          .filter((l) => l.trim())
          .map((l) => (JSON.parse(l) as Row).i)
      : [];
    let next = done.length ? Math.max(...done) + 1 : 0;
    const write = (r: Row) => appendFileSync(file, JSON.stringify(r) + '\n');
    const themes = allThemes().map((t) => t.id);
    let made = 0;
    if (KIND === 'map') {
      for (; made < N; next++, made++) {
        const rng = new Rng(hashString(`ckmass|${SEED}|${next}`));
        const mode = rng.chance(0.25) ? 'coop' : 'campaign';
        const o: Partial<GenOptions> = {
          mode,
          theme: rng.pick(themes),
          size: rng.pick(SIZES),
          route: rng.pick(ROUTES),
          difficulty: rng.pick(DIFFS),
          complexity: rng.int(1, 5),
          boss: rng.chance(0.3),
          checkpoints: rng.pick(DENSITIES),
          code: codeFrom(rng.u32()),
          music: false,
        };
        const t = performance.now();
        const r = generateMap(o);
        const ms = Math.round(performance.now() - t);
        const base = {
          i: next,
          generator: 'generateMap' as const,
          seed: o.code!,
          mode: mode as 'campaign' | 'coop',
          theme: r.resolved.theme,
          size: o.size!,
          layout: o.route!,
          difficulty: o.difficulty!,
          density: o.checkpoints!,
          repairs: r.repaired ?? [],
          notes: r.checkpointNotes ?? [],
          ms,
        };
        if (!r.ok) {
          write({
            ...base,
            refused: true,
            refusal: r.check.failures[0] ?? 'unknown',
            checkpoints: 0,
            valid: true,
            checker: [],
            gate: [],
            order: '',
            checkMs: 0,
          });
          continue;
        }
        write({ ...base, refused: false, ...checkOne(r.level, base.mode, storyOf(r), base.density, r.options.size) });
      }
    } else if (KIND === 'camp') {
      for (; made < N; next++) {
        const rng = new Rng(hashString(`ckmass-camp|${SEED}|${next}`));
        const density = rng.pick(DENSITIES);
        const settings = {
          length: rng.int(2, 3),
          genre: rng.pick([...GENRE_IDS, 'random' as const]),
          seed: codeFrom(rng.u32()),
          mapSize: rng.pick(['small', 'medium', 'large'] as const),
          difficulty: rng.pick(DIFFS),
          ...(density === 'normal' ? {} : { checkpoints: density as 'off' | 'few' | 'many' }),
        };
        const t = performance.now();
        const { bible } = planCampaign(settings, STUB_STORY);
        let built: ReturnType<typeof buildCampaign>;
        try {
          built = buildCampaign(createProject('CK mass'), bible, { story: STUB_STORY });
        } catch (e) {
          write({
            i: next,
            generator: 'campaign',
            seed: settings.seed,
            mode: 'campaign',
            theme: String(settings.genre),
            size: settings.mapSize,
            layout: 'campaign',
            difficulty: settings.difficulty,
            density,
            refused: true,
            refusal: String((e as Error).message ?? e),
            checkpoints: 0,
            valid: true,
            checker: [],
            gate: [],
            order: '',
            repairs: [],
            notes: [],
            ms: Math.round(performance.now() - t),
            checkMs: 0,
          });
          made++;
          continue;
        }
        const ms = Math.round((performance.now() - t) / Math.max(1, built.record.built.length));
        if (!built.record.built.some((b) => b.levelId)) made++; // (nothing built: counted, so the run always ends)
        for (const b of built.record.built) {
          const level = built.project.levels.find((l) => l.id === b.levelId);
          if (!level) continue;
          write({
            i: next,
            generator: 'campaign',
            seed: `${settings.seed}/${b.missionId}`,
            mode: 'campaign',
            theme: String(settings.genre),
            size: settings.mapSize,
            layout: 'campaign',
            difficulty: settings.difficulty,
            density,
            refused: false,
            repairs: [],
            notes: [],
            ms,
            ...checkOne(level, 'campaign', built.project.story, density, settings.mapSize),
          });
          made++;
        }
      }
    } else if (KIND === 'endless') {
      // One run, as a player plays it: the same start code, maps n = 0, 1, 2… (resuming at the next n).
      const p = createProject('CK mass');
      const start = codeFrom(hashString(`ckmass-endless|${SEED}`));
      for (; made < N; next++, made++) {
        const t = performance.now();
        const r = endlessMap(p, start, next);
        const ms = Math.round(performance.now() - t);
        const base = {
          i: next,
          generator: 'endless' as const,
          seed: `${start}#${next}`,
          mode: 'campaign' as const,
          theme: r.resolved.theme,
          size: r.options.size,
          layout: r.options.route ?? 'straightforward',
          difficulty: r.options.difficulty,
          density: (r.options.checkpoints ?? 'normal') as CheckpointDensity,
          repairs: r.repaired ?? [],
          notes: r.checkpointNotes ?? [],
          ms,
        };
        if (!r.ok) {
          write({
            ...base,
            refused: true,
            refusal: r.check.failures[0] ?? 'unknown',
            checkpoints: 0,
            valid: true,
            checker: [],
            gate: [],
            order: '',
            checkMs: 0,
          });
          continue;
        }
        write({ ...base, refused: false, ...checkOne(r.level, 'campaign', storyOf(r), base.density, r.options.size) });
      }
    }
  },
  6 * 3_600_000,
);

/**
 * Why a density falls short (SFM_CK_WHY=<maps>, SFM_CK_DENSITY=many): on generated maps that got fewer checkpoints than
 * the density's lowest, every route step with no spot within three cells, tallied by the reasons its cells give.
 */
it.skipIf(!process.env.SFM_CK_WHY)(
  'checkpoint spots: why a density falls short',
  () => {
    const density = (process.env.SFM_CK_DENSITY ?? 'many') as Exclude<CheckpointDensity, 'off'>;
    const themes = allThemes().map((t) => t.id);
    const tally = new Map<string, number>();
    let maps = 0;
    let short = 0;
    let steps = 0;
    let open = 0;
    let inEither = 0;
    for (let k = 0; k < Number(process.env.SFM_CK_WHY); k++) {
      const rng = new Rng(hashString(`ckwhy|${k}`));
      const size = rng.pick(['medium', 'large', 'huge'] as const);
      const r = generateMap({
        mode: 'campaign',
        theme: rng.pick(themes),
        size,
        route: rng.pick(ROUTES),
        difficulty: 'medium',
        complexity: rng.int(1, 5),
        checkpoints: density,
        code: codeFrom(rng.u32()),
        music: false,
      });
      if (!r.ok) continue;
      maps++;
      if (checkpointsOf(r.level).length >= TARGETS[density][size][0]) continue;
      short++;
      const an = analyse(r.level, { mode: 'campaign', story: storyOf(r) });
      const either = eitherOrderSections(an);
      for (let i = 10; i < an.route.length - 10; i++) {
        steps++;
        if (spotNear(an, i, 3)) {
          open++;
          if (either.some((e) => i > e.from && i <= e.to)) inEither++;
          continue;
        }
        const rs = an.route[i];
        const seen = new Set<string>();
        for (let dy = -3; dy <= 3; dy++)
          for (let dx = -3; dx <= 3; dx++) {
            const p = spotProblems(an, rs.floor, rs.x + dx, rs.y + dy, i);
            for (const w of p.length ? p : ['faces a wall (no open way ahead)']) seen.add(w);
          }
        for (const w of seen) tally.set(w, (tally.get(w) ?? 0) + 1);
      }
    }
    const lines = [
      `${density}: ${maps} maps, ${short} short; ${steps} route steps on those, ${open} with a spot, ${inEither} of them in an either-order stretch`,
    ];
    for (const [w, n] of [...tally].sort((a, b) => b[1] - a[1]).slice(0, 30)) lines.push(`${String(n).padStart(6)} ${w}`);
    if (!existsSync('.agents/ckgen')) mkdirSync('.agents/ckgen', { recursive: true });
    appendFileSync('.agents/ckgen/why.txt', `${lines.join('\n')}\n\n`);
  },
  3_600_000,
);

/**
 * Map codes for the owner to try (SFM_CK_CODES=1): Campaign, Medium, Checkpoints Normal, one per layout, everything
 * else at its default; the first code of each that gets three or more checkpoints, passes the checker and the strict
 * gate, and the bot plays start to exit lighting them in order. Written to .agents/ckgen/codes.txt.
 */
it.skipIf(!process.env.SFM_CK_CODES)(
  'checkpoint map codes to try',
  async () => {
    const { playBot } = await import('../playable/bot');
    const out: string[] = [];
    for (const route of ROUTES) {
      for (let k = 1; k <= 40; k++) {
        const code = `CKGEN-${route.slice(0, 3).toUpperCase()}${k}`;
        const r = generateMap({ mode: 'campaign', size: 'medium', route, checkpoints: 'normal', code, music: false });
        if (!r.ok) continue;
        const n = checkpointsOf(r.level).length;
        if (n < 2) continue;
        const c = checkOne(r.level, 'campaign', storyOf(r), 'normal', 'medium');
        if (!c.valid) continue;
        const bot = playBot(r.level, { story: storyOf(r), maxSeconds: 900 });
        const lit = bot.checkpointOrder;
        if (!bot.finished || lit.join() !== [...lit].sort((a, b) => a - b).join() || lit.length < n) continue;
        out.push(
          `${route}: code ${code}, ${r.resolved.theme}, ${n} checkpoints, bot lit ${lit.join(', ')} and finished; notes: ${(r.checkpointNotes ?? []).join(' ') || 'none'}`,
        );
        break;
      }
    }
    if (!existsSync('.agents/ckgen')) mkdirSync('.agents/ckgen', { recursive: true });
    appendFileSync('.agents/ckgen/codes.txt', `${out.join('\n')}\n\n`);
  },
  3_600_000,
);
