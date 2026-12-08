/**
 * SPWN-ED measure (env-gated, resumable, writes .agents/spwned/measure-<name>.jsonl): generated maps across modes,
 * themes, settings and sizes, every spawn each mode uses checked with the shared spawn validator (spawnGate.ts
 * checkSpawns, on runtime/spawnSafety.ts). Each map is made twice: as before the spawn step (SPAWN_GATE off) and as now
 * (on). One line per map: its options, how many spawns, the unsafe ones before (kind, reasons, nearest safe spot),
 * whether the repair makes them safe, whether the map made now is the same map when its spawns were already safe, any
 * spawn still unsafe now, and the times.
 *   SFM_SPWNED_MEASURE=N   maps in this slice     SFM_SPWNED_FROM=K   first map index (resume)
 *   SFM_SPWNED_OUT=name    file name              SFM_SPWNED_MODES=campaign,coop,…  modes to cycle through
 */
import { appendFileSync, mkdirSync } from 'node:fs';
import { it } from 'vitest';
import { Rng } from '../../music/rng';
import { codeFrom, generateMap, SETTING_IDS, type GenOptions } from '../generator';
import { allThemes } from '../generator/catalog';
import type { PlayMode } from './index';
import { buildSpace } from '../space';
import { checkSpawns, repairGeneratedSpawns, SPAWN_GATE, spawnFindings } from './spawnGate';

const N = Number(process.env.SFM_SPWNED_MEASURE ?? 0);
const FROM = Number(process.env.SFM_SPWNED_FROM ?? 0);
const NAME = process.env.SFM_SPWNED_OUT ?? 'measure';
const MODES = (process.env.SFM_SPWNED_MODES ?? 'campaign,coop,deathmatch,team,horde').split(',') as PlayMode[];

it.skipIf(!N)(
  'SPWN-ED: generated maps, every spawn validated',
  () => {
    mkdirSync('.agents/spwned', { recursive: true });
    const out = `.agents/spwned/measure-${NAME}.jsonl`;
    const themes = allThemes().map((t) => t.id);
    try {
      for (let i = FROM; i < FROM + N; i++) {
        // Map i is the same map whatever slice it is in (its own seed).
        const rng = new Rng(7700 + i * 977);
        const mode = MODES[i % MODES.length];
        const o: Partial<GenOptions> = {
          theme: rng.pick(themes),
          mode: mode as GenOptions['mode'],
          setting: rng.chance(0.3) ? ('random' as const) : rng.pick(SETTING_IDS),
          size: rng.pick(['small', 'medium', 'medium', 'large'] as const),
          complexity: rng.int(1, 5),
          difficulty: rng.pick(['easy', 'medium', 'hard', 'insane'] as const),
          code: codeFrom(rng.u32()),
        };
        SPAWN_GATE.on = false;
        let t0 = performance.now();
        const r = generateMap(o);
        const genMs = performance.now() - t0;
        SPAWN_GATE.on = true;
        const c = checkSpawns(r.level, { modes: [mode], suggest: true });
        // LVL's timing (DQA-31): what the two generator steps add to each map: the repair step on the map as made, and
        // the gate's check on the space the gate already built (own.space).
        let t1 = performance.now();
        const fix0 = repairGeneratedSpawns(r.level, mode);
        const repairMs = performance.now() - t1;
        const fix = c.ok ? null : fix0;
        const space = buildSpace(fix0.level);
        t1 = performance.now();
        spawnFindings(fix0.level, mode, space);
        const findMs = performance.now() - t1;
        t0 = performance.now();
        const now = generateMap(o);
        const nowMs = performance.now() - t0;
        const after = checkSpawns(now.level, { modes: [mode] });
        appendFileSync(
          out,
          JSON.stringify({
            i,
            mode,
            code: o.code,
            theme: o.theme,
            size: o.size,
            ok: r.ok,
            genMs: Math.round(genMs),
            nowOk: now.ok,
            nowMs: Math.round(nowMs),
            same: JSON.stringify(now.level) === JSON.stringify(r.level),
            spawns: c.checked,
            checkMs: +c.ms.toFixed(2),
            repairMs: +repairMs.toFixed(2),
            findMs: +findMs.toFixed(2),
            bad: c.bad.map((b) => ({ kind: b.kind, x: b.x, y: b.y, floor: b.floor, reasons: b.reasons.map((x) => x.code), safe: b.safe ?? null })),
            ...(fix ? { repaired: fix.moved.length, left: fix.left.map((b) => ({ kind: b.kind, reasons: b.reasons.map((x) => x.code) })) } : {}),
            afterBad: after.bad.map((b) => ({ kind: b.kind, reasons: b.reasons.map((x) => x.code) })),
          }) + '\n',
        );
      }
    } finally {
      SPAWN_GATE.on = true;
    }
  },
  600_000,
);
