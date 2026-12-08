/**
 * DEVQA/ADV: every nasty map of devqa-adv-fixtures.ts through every "can this map be finished?" check there is:
 *  - validateLevel (the editor's map check) and validateAll (with the story checks): "says stuck" when it reports a
 *    progress problem (no exit, exit unreachable or blocked, a key door or switch door that never opens…), at any
 *    severity; error-level ones are counted apart;
 *  - the generator's checkMap (campaign mode): "says stuck" when it fails the map (its reasons are listed);
 *  - PROG's checkPlayable (src/project/playable), when that module has it: "says stuck" when ok is false.
 * A stuck map judged finishable is a MISSED DEFECT; a finishable map judged stuck is a FALSE POSITIVE. The tests on the
 * fixtures themselves are hard; the ones on the checks are soft, so the whole matrix is seen. The matrix is written to
 * .agents/devqa/adv-results.txt (and .json).
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { textureExists } from '../assets/builtin';
import { checkMap } from './generator/check';
import type { Placed } from './generator/populate';
import { validateAll, validateLevel, type Problem } from './validate';
import type { Story } from './story';
import type { Level } from './types';
import { ADV_FIXTURES, type AdvFixture, type Built, type Verdict } from './devqa-adv-fixtures';

/** validateLevel problem kinds that say the map cannot be finished (or that the way on never opens). */
const STUCK_KINDS = new Set([
  'exit-unreachable',
  'exit-blocked',
  'locked-no-key',
  'remote-no-switch',
  'remote-unlinked',
  'no-exit',
  'no-start',
  'start-in-wall',
  'start-low',
]);
/** Kinds that point near the trouble without saying the map is stuck (recorded, not counted). */
const HINT_KINDS = new Set(['unreachable', 'thing-in-wall', 'thing-unreachable', 'low-ceiling', 'teleport-nowhere', 'stairs-dead-end', 'hidden-never-shown']);
/** Generator failure prefixes about progress (the rest: textures, budgets, open walls…). */
const GEN_PROGRESS =
  /^(exit-unreachable|exit-blocked|locked-no-key|remote-no-switch|remote-unlinked|unreachable|thing-unreachable|thing-in-wall|low-ceiling|stairs-dead-end|hidden-never-shown|cannot reach|no exit)/;

/** What a clear message about each stuck map must name (the thing, the colour, the place). */
const MUST_NAME: Record<string, RegExp> = {
  'key-behind-own-door': /red/i,
  'circular-keys': /(red|blue)/i,
  'door-key-missing': /yellow/i,
  'key-in-solid-prop': /(red key|key).*(tank|solid|object)|(tank|solid|object).*key/i,
  'key-in-wall': /key.*wall|wall.*key/i,
  'key-on-high-ledge': /(key|ledge|high|climb)/i,
  'drop-into-sealed-room': /(drop|fall|back|trap|stuck)/i,
  'remote-door-no-switch': /switch/i,
  'switch-behind-its-door': /switch/i,
  'exit-after-kill-all-sealed-enemy': /(enem|zombie|kill|defeat)/i,
  'exit-after-event-in-sealed-room': /(event|enter|area)/i,
  'exit-after-kill-behind-wall': /(zombie|enem|kill|defeat)/i,
  'no-exit': /exit/i,
  'exit-walled-off': /exit/i,
  'stairs-too-steep': /(stair|step|climb|high)/i,
  'doorway-blocked-by-prop': /boulder|rock/i,
  'ceiling-too-low': /(ceiling|low)/i,
  'teleport-trap': /teleport/i,
  'teleport-to-nowhere-only-route': /teleport/i,
  'story-key-never-given': /(red|event)/i,
  'key-hidden-never-shown': /(hidden|never (shows|appears))/i,
  'key-not-on-medium': /(medium|difficult)/i,
  'key-upstairs-no-way-up': /(red|floor 2)/i,
  'window-only-route': /(window|exit)/i,
  'key-at-bottom-of-drop': /(drop|red key|back|trap)/i,
  'door-locked-behind-by-event': /(shut|clos|lock|event|trap)/i,
  'exit-after-flag-never-set': /flag/i,
  'twenty-levers-trap-last': /(too many|complex|switch|lever)/i,
};

type Col = 'validateLevel' | 'validateAll' | 'gen.checkMap' | 'prog.checkPlayable' | 'prog.strict' | 'prog.bot';
/** The bot plays each map in the real game: slow, so only with ADV_BOT=1 in the environment. */
const BOT = process.env.ADV_BOT === '1';
const COLS: Col[] = ['validateLevel', 'validateAll', 'gen.checkMap', 'prog.checkPlayable', 'prog.strict', ...(BOT ? (['prog.bot'] as Col[]) : [])];

interface Cell {
  verdict: Verdict | 'skipped' | 'error';
  /** Messages that said stuck (or, for a finishable map, every complaint). */
  said: string[];
  /** Hints that point near the trouble without saying stuck. */
  hints: string[];
  /** validateLevel / validateAll: the stuck report was error-level. */
  errorLevel?: boolean;
  /** checkMap: failed only for reasons that are not about progress. */
  otherOnly?: boolean;
  /** checkMap: failed only because some area (or thing) cannot be reached, not for the key, door or exit trouble itself. */
  incidental?: boolean;
}

interface ProgFinding {
  code: string;
  message: string;
}
type ProgFn = (level: Level, opts: { mode?: string; story?: Story; strict?: boolean }) => { ok: boolean; failures: ProgFinding[]; warnings: ProgFinding[] };
type BotFn = (level: Level, o: { story?: Story; difficulty?: string; maxSeconds?: number }) => { finished: boolean; reason: string; seconds: number };

const progModules = import.meta.glob('./playable/index.ts');
const botModules = import.meta.glob('./playable/bot.ts');
let prog: ProgFn | null = null;
let bot: BotFn | null = null;
let botNote = BOT ? 'src/project/playable/bot.ts has no playBot' : 'off (set ADV_BOT=1)';
let progNote = 'src/project/playable/index.ts not there';

beforeAll(async () => {
  const load = Object.values(progModules)[0];
  if (!load) return;
  const mod = (await load()) as Record<string, unknown>;
  const fn = mod.checkPlayable ?? mod.checkLevel ?? mod.checkMap;
  if (typeof fn === 'function') {
    prog = fn as ProgFn;
    progNote = 'checkPlayable(level, { mode: "campaign", story })';
  } else progNote = `src/project/playable/index.ts has no checkPlayable/checkLevel/checkMap (exports: ${Object.keys(mod).join(', ')})`;
  const loadBot = Object.values(botModules)[0];
  if (BOT && loadBot) {
    const b = (await loadBot()) as Record<string, unknown>;
    if (typeof b.playBot === 'function') {
      bot = b.playBot as BotFn;
      botNote = 'playBot(level, { story, difficulty: "medium", maxSeconds: 120 })';
    }
  }
});

const kind = (p: Problem) => p.id.split(':')[0];
const fmt = (p: Problem) => `[${p.severity}] ${kind(p)}: ${p.message}`;

function editorCheck(problems: Problem[]): Cell {
  const stuck = problems.filter((p) => STUCK_KINDS.has(kind(p)));
  const hints = problems.filter((p) => HINT_KINDS.has(kind(p))).map(fmt);
  return { verdict: stuck.length ? 'stuck' : 'finishable', said: stuck.map(fmt), hints, errorLevel: stuck.some((p) => p.severity === 'error') };
}

function run(col: Col, b: Built): Cell {
  try {
    if (col === 'validateLevel') return editorCheck(validateLevel(b.level, textureExists, b.story));
    if (col === 'validateAll') return editorCheck(validateAll(b.level, textureExists, b.story));
    if (col === 'gen.checkMap') {
      const stats = { enemyHealth: 0, ammoDamage: 0 } as unknown as Placed['stats'];
      const r = checkMap(b.level, 'campaign', stats, b.story?.documents ?? [], 'huge', false, 'medium', {
        dialogues: b.story?.dialogues,
        speakers: b.story?.speakers,
        sequences: b.story?.sequences,
      });
      const progress = r.failures.filter((m) => GEN_PROGRESS.test(m));
      const incidental = !!progress.length && progress.every((m) => /^(unreachable|thing-unreachable):/.test(m));
      return { verdict: r.ok ? 'finishable' : 'stuck', said: r.failures, hints: [], otherOnly: !r.ok && !progress.length, incidental };
    }
    if (col === 'prog.bot') {
      if (!bot) return { verdict: 'skipped', said: [botNote], hints: [] };
      if (b.level.floors.length > 1) return { verdict: 'skipped', said: ['the bot plays single-floor maps only'], hints: [] };
      const r = bot(b.level, { story: b.story, difficulty: 'medium', maxSeconds: 120 });
      return {
        verdict: r.finished ? 'finishable' : 'stuck',
        said: [`${r.finished ? 'finished' : 'did not finish'} in ${Math.round(r.seconds)} s: ${r.reason}`],
        hints: [],
      };
    }
    if (!prog) return { verdict: 'skipped', said: [progNote], hints: [] };
    const r = prog(b.level, { mode: 'campaign', story: b.story, strict: col === 'prog.strict' });
    return {
      verdict: r.ok ? 'finishable' : 'stuck',
      said: r.failures.map((f) => `${f.code}: ${f.message}`),
      hints: r.warnings.map((f) => `(warning) ${f.code}: ${f.message}`),
    };
  } catch (e) {
    return { verdict: 'error', said: [`threw: ${(e as Error).message}`], hints: [] };
  }
}

type Grade = 'CAUGHT' | 'CLEAR' | 'MISSED DEFECT' | 'FALSE POSITIVE' | 'SKIPPED' | 'ERROR';
const grade = (f: AdvFixture, c: Cell): Grade =>
  c.verdict === 'skipped'
    ? 'SKIPPED'
    : c.verdict === 'error'
      ? 'ERROR'
      : f.expect === 'stuck'
        ? c.verdict === 'stuck'
          ? 'CAUGHT'
          : 'MISSED DEFECT'
        : c.verdict === 'stuck'
          ? 'FALSE POSITIVE'
          : 'CLEAR';

const rows: { fixture: AdvFixture; col: Col; cell: Cell; grade: Grade; vague: boolean }[] = [];

describe('ADV fixtures are what they claim', () => {
  it('ids are unique, each has a player start, and both kinds are there', () => {
    const ids = ADV_FIXTURES.map((f) => f.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const f of ADV_FIXTURES)
      expect(
        f.build().level.floors.some((fl) => fl.things.some((t) => t.type === 'player_start')),
        f.id,
      ).toBe(true);
    expect(ADV_FIXTURES.filter((f) => f.expect === 'stuck').length).toBeGreaterThanOrEqual(15);
    expect(ADV_FIXTURES.filter((f) => f.expect === 'finishable').length).toBeGreaterThanOrEqual(8);
  });

  for (const f of ADV_FIXTURES)
    it(`${f.id} (${f.expect}): ${f.title}`, () => {
      const b = f.build();
      const failed = f.claims(b).filter(([, ok]) => !ok);
      expect(failed.map(([label]) => label)).toEqual([]);
    });
});

describe('ADV: each check on each fixture (soft: the whole matrix is written out)', () => {
  for (const f of ADV_FIXTURES)
    it(`${f.id} (${f.expect})`, { timeout: BOT ? 300_000 : 60_000 }, () => {
      const b = f.build();
      for (const col of COLS) {
        const cell = run(col, b);
        const g = grade(f, cell);
        const re = MUST_NAME[f.id];
        const vague = g === 'CAUGHT' && !!re && !cell.said.some((m) => re.test(m));
        rows.push({ fixture: f, col, cell, grade: g, vague });
        if (g === 'SKIPPED') continue;
        expect.soft(g, `${col} on ${f.id}: ${g}${cell.said.length ? ` (${cell.said.join(' | ')})` : ''}`).toMatch(/^(CAUGHT|CLEAR)$/);
        if (g === 'CAUGHT' && re) expect.soft(cell.said.join(' | '), `${col} on ${f.id}: the message should name ${re}`).toMatch(re);
      }
    });
});

afterAll(() => {
  const dir = resolve(process.cwd(), '.agents/devqa');
  mkdirSync(dir, { recursive: true });
  const lines: string[] = [];
  lines.push(`ADV progression / softlock matrix — ${new Date().toISOString()}`);
  lines.push(`PROG columns: ${progNote} (prog.strict: the same with strict: true); bot: ${botNote}`);
  lines.push(
    'Grades: CAUGHT (stuck map, said stuck), CLEAR (finishable map, said finishable), MISSED DEFECT, FALSE POSITIVE. VAGUE: caught, but the message does not name the thing.',
  );
  lines.push('');
  for (const r of rows) {
    const extra = [
      r.cell.errorLevel === false && r.cell.verdict === 'stuck' && r.col.startsWith('validate') ? 'not error-level' : '',
      r.cell.errorLevel ? 'error-level' : '',
      r.cell.otherOnly ? 'failed only for non-progress reasons' : '',
      r.cell.incidental ? 'INCIDENTAL: only an unreachable area/thing, not the real trouble' : '',
      r.vague ? 'VAGUE' : '',
    ]
      .filter(Boolean)
      .join(', ');
    const said = r.cell.said.length ? ` | said: ${r.cell.said.join(' || ')}` : '';
    const hints = r.cell.hints.length ? ` | hints: ${r.cell.hints.join(' || ')}` : '';
    lines.push(
      `${r.fixture.id.padEnd(34)} ${r.fixture.expect.padEnd(10)} ${r.col.padEnd(18)} ${r.grade.padEnd(14)}${extra ? ` (${extra})` : ''}${said}${hints}`,
    );
  }
  lines.push('');
  lines.push('Summary per check:');
  for (const col of COLS) {
    const mine = rows.filter((r) => r.col === col);
    const ids = (g: Grade) => mine.filter((r) => r.grade === g).map((r) => r.fixture.id);
    const caught = ids('CAUGHT');
    const errLevel = mine.filter((r) => r.grade === 'CAUGHT' && r.cell.errorLevel).map((r) => r.fixture.id);
    lines.push(
      `${col}: caught ${caught.length}/${ADV_FIXTURES.filter((f) => f.expect === 'stuck').length}` +
        (col.startsWith('validate') ? ` (error-level ${errLevel.length})` : '') +
        `; MISSED [${ids('MISSED DEFECT').join(', ')}]; FALSE POSITIVE [${ids('FALSE POSITIVE').join(', ')}]; VAGUE [${mine
          .filter((r) => r.vague)
          .map((r) => r.fixture.id)
          .join(', ')}]; SKIPPED ${ids('SKIPPED').length}; ERROR [${ids('ERROR').join(', ')}]`,
    );
  }
  const incidental = rows.filter((r) => r.cell.incidental && r.grade === 'CAUGHT').map((r) => r.fixture.id);
  lines.push(`gen.checkMap caught only incidentally (an unreachable area or thing, not the trouble itself): [${incidental.join(', ')}]`);
  writeFileSync(resolve(dir, BOT ? 'adv-results-bot.txt' : 'adv-results.txt'), lines.join('\n') + '\n');
  writeFileSync(
    resolve(dir, BOT ? 'adv-results-bot.json' : 'adv-results.json'),
    JSON.stringify(
      rows.map((r) => ({ id: r.fixture.id, expect: r.fixture.expect, check: r.col, grade: r.grade, vague: r.vague, ...r.cell })),
      null,
      1,
    ),
  );
});
