/**
 * DEVQA/BOTQA: does the shared checker's verdict (checkPlayable strict) agree with what PROG's bot achieves by playing
 * the real game (playable/bot.ts)? Owner spec Part 4 / Part 20: "representative maps pass independent playthroughs".
 *
 * Opt-in (slow): BOTQA=1. A fixed, spread-out sample of campaign maps (themes, sizes, complexity 1-5, the three routes,
 * the four difficulties). Each map: the generator's own verdict, the checker's strict verdict, and the bot playing it on
 * every difficulty. One JSON line per map is appended to .agents/devqa/botqa/<BOTQA_OUT or sample>.jsonl as soon as it
 * is done (a killed run loses nothing). Classes: AGREE-FINISHED, CHECKER-OK-BOT-FAILED, CHECKER-FAIL (both stuck:
 * CHECKER-FAIL+BOT-FAILED), GEN-NOT-OK (the generator itself refused: counted, not played).
 *
 *   BOTQA_SLICE=a:b      only sample entries a..b-1 (default all)
 *   BOTQA_DIFFS=medium   the bot's difficulties (default easy,medium,hard,insane)
 *   BOTQA_MAX=900        bot game-seconds limit per run
 *   BOTQA_CODE=XXXX      play only the sample entries with this code (re-runs)
 *   BOTQA_EXTRA=N        N more maps after the 24 (seeded: themes incl. random, huge too, boss, maze, settings)
 *   BOTQA_NEG=0          skip the negative control (on maps with a key door: take that colour's key away; both the
 *                        checker and the bot must then say stuck, or the agreement means nothing)
 */
import { appendFileSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { codeFrom, generateMap, SETTING_IDS, type GenOptions, type RouteId } from './generator';
import { Rng } from '../music/rng';
import { checkPlayable } from './playable';
import { playBot, type BotResult } from './playable/bot';
import { thingInfo } from './things';
import type { Story } from './story';
import type { Difficulty, Level } from './types';

const ON = process.env.BOTQA === '1';
const OUT = resolve(process.cwd(), '.agents/devqa/botqa', `${process.env.BOTQA_OUT ?? 'sample'}.jsonl`);
const DIFFS = (process.env.BOTQA_DIFFS ?? 'easy,medium,hard,insane').split(',') as Difficulty[];
const MAX = Number(process.env.BOTQA_MAX ?? 900);

const THEMES = [
  'horror',
  'zombie',
  'military',
  'scifi',
  'fantasy',
  'ancient',
  'prehistoric',
  'industrial',
  'postapoc',
  'urban',
  'western',
  'hell',
  'wilderness',
];
const SIZES = ['small', 'medium', 'large'] as const;
const ROUTES: RouteId[] = ['straightforward', 'exploring', 'complex'];
const DIFF4: Difficulty[] = ['easy', 'medium', 'hard', 'insane'];

/** The sample: 24 maps, every theme, size, complexity, route and difficulty spread across them (no two alike). */
const SAMPLE: (Partial<GenOptions> & { mode: 'campaign' })[] = Array.from({ length: 24 }, (_, i) => ({
  theme: THEMES[(i * 5) % THEMES.length],
  size: SIZES[i % 3],
  complexity: 1 + ((i * 2 + Math.floor(i / 5)) % 5),
  route: ROUTES[(i + Math.floor(i / 3)) % 3],
  difficulty: DIFF4[(i + Math.floor(i / 4)) % 4],
  code: `BQA-${String(i + 1).padStart(4, '0')}`,
  mode: 'campaign' as const,
  music: false,
}));
const EXTRA = Number(process.env.BOTQA_EXTRA ?? 0);
const NEG = process.env.BOTQA_NEG !== '0';
{
  const rng = new Rng(9091);
  for (let k = 0; k < EXTRA; k++)
    SAMPLE.push({
      theme: rng.chance(0.15) ? 'random' : rng.pick(THEMES),
      setting: rng.chance(0.3) ? 'random' : rng.pick(SETTING_IDS),
      size: rng.pick(['small', 'medium', 'medium', 'large', 'large', 'huge'] as const),
      complexity: rng.pick([1, 2, 3, 4, 4, 5, 5, 5]),
      route: rng.pick(ROUTES),
      difficulty: rng.pick(DIFF4),
      boss: rng.chance(0.3),
      maze: rng.chance(0.1),
      code: codeFrom(rng.u32()),
      mode: 'campaign' as const,
      music: false,
    });
}

/** The cells round a point as text: # wall, . floor, D door, r/b/y key door, S switch door, w window, L lift, ~ hazard;
 * things: K key, s switch, E exit, o solid thing, @ the point. With the floor heights of the same cells. */
function around(level: Level, cx: number, cy: number, r = 6): { chars: string[]; heights: string[] } {
  const f = level.floors[0];
  const thingAt = new Map<number, string>();
  for (const t of f.things) {
    const k = Math.floor(t.y) * f.width + Math.floor(t.x);
    const info = thingInfo(t.type);
    const ch = info?.key
      ? 'K'
      : t.type === 'exit'
        ? 'E'
        : t.type === 'switch' || t.type === 'button'
          ? t.props.exit === true
            ? 'E'
            : 's'
          : (t.type === 'decoration' && t.props.solid === true) || t.type === 'barrel' || t.type === 'computer' || t.type === 'npc'
            ? 'o'
            : '';
    if (ch && !(thingAt.get(k) === 'K' || thingAt.get(k) === 'E')) thingAt.set(k, ch);
  }
  const chars: string[] = [];
  const heights: string[] = [];
  for (let y = cy - r; y <= cy + r; y++) {
    let a = '';
    const h: string[] = [];
    for (let x = cx - r; x <= cx + r; x++) {
      if (x < 0 || y < 0 || x >= f.width || y >= f.height) {
        a += ' ';
        h.push('  ');
        continue;
      }
      const c = f.cells[y * f.width + x];
      let ch =
        c.kind !== 'floor'
          ? '#'
          : c.window
            ? 'w'
            : c.door
              ? c.door.remote
                ? 'S'
                : c.door.key
                  ? c.door.key[0]
                  : 'D'
              : c.lift
                ? 'L'
                : c.hazard && c.hazard !== 'none'
                  ? '~'
                  : '.';
      const t = thingAt.get(y * f.width + x);
      if (t) ch = t;
      if (x === cx && y === cy) ch = '@';
      a += ch;
      h.push(c.kind === 'floor' ? `${c.floorHeight}/${c.ceilingHeight}`.padStart(5) : '    #');
    }
    chars.push(`${String(y).padStart(3)} ${a}`);
    heights.push(`${String(y).padStart(3)} ${h.join(' ')}`);
  }
  return { chars, heights };
}

function facts(level: Level) {
  const f = level.floors[0];
  let doors = 0;
  let keyDoors = 0;
  let remoteDoors = 0;
  let lifts = 0;
  const heights = new Set<number>();
  for (const c of f.cells) {
    if (c.kind !== 'floor') continue;
    heights.add(c.floorHeight);
    if (c.lift) lifts++;
    if (!c.door) continue;
    doors++;
    if (c.door.remote) remoteDoors++;
    else if (c.door.key) keyDoors++;
  }
  const keys = f.things.filter((t) => thingInfo(t.type)?.key).map((t) => thingInfo(t.type)!.key);
  return {
    w: f.width,
    h: f.height,
    floors: level.floors.length,
    floorHeights: heights.size,
    doors,
    keyDoors,
    remoteDoors,
    lifts,
    keys,
    switches: f.things.filter((t) => t.type === 'switch' || t.type === 'button').length,
    exits: f.things.filter((t) => t.type === 'exit' || ((t.type === 'switch' || t.type === 'button') && t.props.exit === true)).length,
    teleporters: f.things.filter((t) => /teleport/.test(t.type)).length,
    things: f.things.length,
  };
}

const slice = (process.env.BOTQA_SLICE ?? `0:${SAMPLE.length}`).split(':').map(Number);
const ONLY = process.env.BOTQA_CODE;
const picked = SAMPLE.map((o, i) => ({ o, i })).filter(({ o, i }) => (ONLY ? o.code === ONLY : i >= slice[0] && i < slice[1]));

describe.skipIf(!ON)('DEVQA/BOTQA: checker verdict vs the bot playing the real game', () => {
  mkdirSync(resolve(process.cwd(), '.agents/devqa/botqa'), { recursive: true });
  for (const { o, i } of picked) {
    it(`#${i} ${o.code} ${o.theme} ${o.size} c${o.complexity} ${o.route} ${o.difficulty}`, { timeout: 600_000 }, () => {
      const t0 = performance.now();
      const r = generateMap(o);
      const genMs = Math.round(performance.now() - t0);
      const row: Record<string, unknown> = { i, opts: o, genOk: r.ok, genMs, attempt: r.attempt, simplified: r.simplified ?? null, resolved: r.resolved };
      if (!r.ok) {
        row.cls = 'GEN-NOT-OK';
        row.genFailures = r.check.failures.slice(0, 6);
        appendFileSync(OUT, JSON.stringify(row) + '\n');
        return;
      }
      const story = { sequences: r.sequences ?? [], documents: r.documents, speakers: r.speakers ?? [], dialogues: r.dialogues ?? [] } as Story;
      row.facts = { ...facts(r.level), summaryKeys: r.summary.keys, summaryLevels: r.summary.levels, line: r.summary.line };
      const t1 = performance.now();
      const c = checkPlayable(r.level, { mode: 'campaign', story, strict: true });
      row.checkMs = Math.round(performance.now() - t1);
      row.checker = {
        ok: c.ok,
        finishable: c.finishable,
        failures: c.failures.map((x) => `${x.code}: ${x.message}`),
        warnings: c.warnings.map((x) => x.code),
        stats: c.stats,
      };
      const bots: (Pick<BotResult, 'finished' | 'reason' | 'seconds' | 'keys' | 'doorsOpened' | 'switchesUsed' | 'walked' | 'explored' | 'stuckAt'> & {
        d: Difficulty;
        ms: number;
        near?: { chars: string[]; heights: string[] };
      })[] = [];
      for (const d of DIFFS) {
        const t2 = performance.now();
        const b = playBot(r.level, { story, difficulty: d, maxSeconds: MAX });
        const one: (typeof bots)[number] = {
          d,
          finished: b.finished,
          reason: b.reason,
          seconds: b.seconds,
          keys: b.keys,
          doorsOpened: b.doorsOpened,
          switchesUsed: b.switchesUsed,
          walked: b.walked,
          explored: b.explored,
          stuckAt: b.stuckAt,
          ms: Math.round(performance.now() - t2),
        };
        if (!b.finished && b.stuckAt) one.near = around(r.level, b.stuckAt.x, b.stuckAt.y);
        bots.push(one);
      }
      row.bots = bots;
      const botAll = bots.every((b) => b.finished);
      const botNone = bots.every((b) => !b.finished);
      row.cls = c.ok
        ? botAll
          ? 'AGREE-FINISHED'
          : 'CHECKER-OK-BOT-FAILED'
        : c.finishable
          ? botAll
            ? 'CHECKER-FAIL(finishable)+BOT-FINISHED'
            : 'CHECKER-FAIL(finishable)+BOT-FAILED'
          : botNone
            ? 'CHECKER-FAIL+BOT-FAILED'
            : 'CHECKER-FAIL+BOT-FINISHED';
      // Negative control: the key of the first key door's colour taken away.
      const kd = r.level.floors[0].cells.find((q) => q.kind === 'floor' && q.door?.key && !q.door.remote);
      if (NEG && kd?.door?.key) {
        const color = kd.door.key;
        const f0 = r.level.floors[0];
        const broken: Level = {
          ...r.level,
          floors: [{ ...f0, things: f0.things.filter((q) => thingInfo(q.type)?.key !== color) }, ...r.level.floors.slice(1)],
        };
        const nc = checkPlayable(broken, { mode: 'campaign', story, strict: true });
        const nb = playBot(broken, { story, difficulty: 'medium', maxSeconds: MAX });
        row.neg = {
          removed: color,
          checkerOk: nc.ok,
          finishable: nc.finishable,
          checkerSaid: nc.failures.map((x) => x.code).slice(0, 4),
          botFinished: nb.finished,
          botReason: nb.reason,
          agree: nc.finishable === nb.finished,
        };
      }
      row.totalMs = Math.round(performance.now() - t0);
      appendFileSync(OUT, JSON.stringify(row) + '\n');
      expect(row.cls).toBeTypeOf('string');
    });
  }
});
