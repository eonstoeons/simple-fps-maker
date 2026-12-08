/**
 * DEVQA (spec agent 13, owner-spec-vertical.md): "same maps" check for builder stages that must not change generator
 * output (VERT's V1 plumbing, DENS's stage A at Normal). Opt-in: DQA_SAME=<label> generates a fixed set of 52 maps
 * (13 themes x campaign, co-op, deathmatch and Horde, sizes and complexities spread) and writes each map, whole and
 * serialized without its generated ids' timestamps, to .agents/devqa/same/<label>.jsonl. Compare two labels with
 * `node .agents/devqa/same-compare.mjs <before> <after>`. It asserts nothing about content: it only fails if a map is
 * refused, so a stage that changes output shows in the comparison, not as a red test here.
 */
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { generateMap } from './generator';

const LABEL = process.env.DQA_SAME ?? '';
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
const MODES = ['campaign', 'coop', 'deathmatch', 'horde'];
const SIZES = ['small', 'medium', 'large'];
const OUT = path.resolve(__dirname, '../../.agents/devqa/same', `${LABEL}.jsonl`);

describe.skipIf(!LABEL)(`DEVQA same maps (${LABEL})`, () => {
  it('52 fixed codes: each map written whole for a before/after comparison', async () => {
    // DQA_STOREYS_OFF=1: every switch of VERT's storeys (floors above, roofs, bridges) off for this run, so the maps
    // can be compared with the tag's ("Normal maps without storeys unchanged"). A tree without storeys.ts ignores it.
    if (process.env.DQA_STOREYS_OFF === '1') {
      const st = (await import('./generator/storeys').catch(() => null)) as { STOREY_SWITCH?: Record<string, unknown> } | null;
      const sw = st?.STOREY_SWITCH;
      if (sw) for (const k of Object.keys(sw)) if (typeof sw[k] === 'boolean') sw[k] = false;
      console.log(`[DQA] storeys off: ${JSON.stringify(sw ?? null)}`);
    }
    // DQA_OFF=generator/populate:PLACE_SAFETY,...: other builders' { on } switches off for this run (module under
    // src/project, then the export), to tell one stage's changes from another's. A missing module or export is reported.
    for (const pair of (process.env.DQA_OFF ?? '').split(',').filter(Boolean)) {
      const [mod, name] = pair.split(':');
      const m = (await import(/* @vite-ignore */ `./${mod}`).catch(() => null)) as Record<string, { on?: unknown }> | null;
      const sw = m?.[name];
      if (sw && typeof sw.on === 'boolean') sw.on = false;
      console.log(`[DQA] ${pair} off: ${JSON.stringify(sw ?? 'not found')}`);
    }
    fs.mkdirSync(path.dirname(OUT), { recursive: true });
    fs.writeFileSync(OUT, '');
    let n = 0;
    let refused = 0;
    for (const theme of THEMES)
      for (const mode of MODES) {
        n++;
        const size = SIZES[n % 3];
        const complexity = (n % 5) + 1;
        const code = `DQSM-${String(n).padStart(4, '0')}`;
        const t0 = performance.now();
        const g = generateMap({ theme, mode, size, complexity, code, music: false } as never) as unknown as { ok: boolean; level?: unknown; attempt?: number };
        const ms = Math.round(performance.now() - t0);
        if (!g.ok || !g.level) {
          refused++;
          fs.appendFileSync(OUT, `${JSON.stringify({ code, theme, mode, size, complexity, ok: false, ms })}\n`);
          continue;
        }
        const text = JSON.stringify(g.level);
        const hash = createHash('sha256').update(text).digest('hex').slice(0, 16);
        // (attempt: which try the map is; a stage that changes a map can also change how many tries it needs.)
        fs.appendFileSync(OUT, `${JSON.stringify({ code, theme, mode, size, complexity, ok: true, ms, hash, attempt: g.attempt ?? null, level: g.level })}\n`);
      }
    expect(n).toBe(52);
    expect(refused).toBe(0);
  }, 300_000);
});
