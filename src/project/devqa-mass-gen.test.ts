// DEVQA / GENSTRESS: mass map generation against an independent finishability oracle (devqa-oracle.ts).
// Each generated map becomes one JSON line in .agents/devqa/mass/run-<DQA_RUN>.jsonl, written as it goes.
// The grid comes from environment variables (defaults: a tiny smoke run):
//   DQA_RUN=1 DQA_THEMES=horror,zombie DQA_SIZES=small,medium DQA_CX=1,2,3,4,5 DQA_MODES=campaign,coop DQA_CODES=1
//   DQA_BASE=0 (code numbers start after it) DQA_ROUTE=straightforward DQA_DIFF=medium
// Codes are DQAM-0001, DQAM-0002… in grid order (so any line can be made again from its options).
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { generateMap } from './generator';
import { validateLevel } from './validate';
import { getTexture } from '../assets/builtin';
import { oracle } from './devqa-oracle';

type CheckFn = (l: unknown, o: unknown) => { ok: boolean; failures: { code: string; message: string }[] };
const env = (k: string, d: string) => (process.env[k] ?? '').trim() || d;
const list = (k: string, d: string) =>
  env(k, d)
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean);

const RUN = env('DQA_RUN', 'smoke');
const THEMES = list('DQA_THEMES', 'horror');
const SIZES = list('DQA_SIZES', 'small');
const CX = list('DQA_CX', '1,3').map(Number);
const MODES = list('DQA_MODES', 'campaign');
const CODES = Number(env('DQA_CODES', '1'));
const BASE = Number(env('DQA_BASE', '0'));
const ROUTE = env('DQA_ROUTE', 'straightforward');
const DIFF = env('DQA_DIFF', 'medium');
const VALIDATE = env('DQA_VALIDATE', '1') === '1';
const OUT = path.resolve(__dirname, '../../.agents/devqa/mass', `run-${RUN}.jsonl`);

// Only when asked (DQA_RUN set): a plain `npm test` skips it.
describe.skipIf(!process.env.DQA_RUN)(`GENSTRESS mass generation (run ${RUN})`, () => {
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  let n = BASE;
  for (const theme of THEMES)
    it(
      `${theme}: ${SIZES.join('/')} × complexity ${CX.join(',')} × ${MODES.join('/')} × ${CODES} code(s)`,
      async () => {
        // PROG's shared checker, as one more column (never used for the oracle's verdict). Loaded softly: it is being built.
        let checkPlayable: CheckFn | null = null;
        try {
          checkPlayable = (await import('./playable')).checkPlayable as unknown as CheckFn;
        } catch (e) {
          console.log('[GENSTRESS] playable checker not loaded: ' + String(e).slice(0, 200));
        }
        let made = 0;
        for (const mode of MODES)
          for (const size of SIZES)
            for (const complexity of CX)
              for (let k = 0; k < CODES; k++) {
                n++;
                const code = `DQAM-${String(n).padStart(4, '0')}`;
                const options = { theme, mode, size, complexity, code, route: ROUTE, difficulty: DIFF, music: false };
                const line: Record<string, unknown> = { run: RUN, n, options };
                try {
                  const t0 = performance.now();
                  const g = generateMap(options as never);
                  const genMs = performance.now() - t0;
                  const level = g.level;
                  let validateErrors = -1;
                  let validateMs = 0;
                  if (VALIDATE) {
                    const t1 = performance.now();
                    validateErrors = validateLevel(level, (id) => !!getTexture(id)).filter((p) => p.severity === 'error').length;
                    validateMs = performance.now() - t1;
                  }
                  const t2 = performance.now();
                  const o = oracle(level, mode);
                  const oracleMs = performance.now() - t2;
                  let prog: Record<string, unknown> = { progOk: null };
                  if (checkPlayable)
                    try {
                      const t3 = performance.now();
                      const pr = checkPlayable(level, { mode, strict: true });
                      prog = {
                        progOk: pr.ok,
                        progCodes: pr.failures.map((x) => x.code),
                        progFirst: pr.failures[0]?.message?.slice(0, 200) ?? null,
                        progMs: Math.round(performance.now() - t3),
                      };
                    } catch (e) {
                      prog = { progOk: null, progError: String(e).slice(0, 200) };
                    }
                  const things = level.floors.flatMap((f) => f.things);
                  Object.assign(line, {
                    at: new Date().toISOString(),
                    ok: g.ok,
                    attempt: g.attempt,
                    simplified: !!g.simplified,
                    failures: g.check.failures.slice(0, 8).map((s) => s.slice(0, 200)),
                    failureCount: g.check.failures.length,
                    validateErrors,
                    verdict: o.verdict,
                    kind: o.kind,
                    reason: o.reason,
                    details: o.details.slice(0, 6),
                    unknowns: o.unknowns,
                    warnings: o.warnings.slice(0, 8).map((w) => w.slice(0, 160)),
                    warnCount: o.warnings.length,
                    ostats: o.stats,
                    keys: things.filter((t) => t.type.startsWith('key_')).map((t) => t.type.slice(4)),
                    W: level.width,
                    H: level.height,
                    resolved: g.resolved,
                    genMs: Math.round(genMs),
                    validateMs: Math.round(validateMs),
                    oracleMs: Math.round(oracleMs),
                    ...prog,
                  });
                } catch (e) {
                  line.error = String((e as Error)?.stack ?? e).slice(0, 600);
                }
                fs.appendFileSync(OUT, JSON.stringify(line) + '\n');
                made++;
              }
        expect(made).toBeGreaterThan(0);
      },
      30 * 60 * 1000,
    );
});
