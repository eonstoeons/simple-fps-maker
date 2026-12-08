/**
 * CKQA stability: checkpoints on Huge generated maps (the size ckqa-gen leaves out). The strict check passes, numbers
 * are 1..N, the editor's ordering would renumber nothing, and the check and the ordering stay quick on the biggest maps.
 * Timings go to .agents/ckqa/huge.json.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { checkpointsOf } from './checkpoints';
import { checkCheckpoints, checkpointOrder } from './checkpointgen';
import { generateMap, type GenResult } from './generator';
import { emptyStory, type Story } from './story';

const storyOf = (r: GenResult): Story => ({
  ...emptyStory(),
  documents: r.documents,
  dialogues: r.dialogues ?? [],
  speakers: r.speakers ?? [],
  sequences: r.sequences ?? [],
});

describe('CKQA stability: Huge generated maps', () => {
  it('3 Huge campaign maps (Many, complex) and 1 Huge co-op map: checks pass, numbers 1..N, check and ordering under 1.5 s each', { timeout: 240_000 }, () => {
    const rows: Record<string, unknown>[] = [];
    const problems: string[] = [];
    const runs = [
      { code: 'CKQH-1001', mode: 'campaign', route: 'complex', theme: 'military' },
      { code: 'CKQH-1002', mode: 'campaign', route: 'exploring', theme: 'horror' },
      { code: 'CKQH-1003', mode: 'campaign', route: 'straightforward', theme: 'scifi' },
      { code: 'CKQH-1004', mode: 'coop', route: 'complex', theme: 'industrial' },
    ] as const;
    for (const o of runs) {
      const t0 = performance.now();
      const r = generateMap({ music: false, size: 'huge', complexity: 5, checkpoints: 'many', ...o });
      const t1 = performance.now();
      const level = r.level;
      const list = checkpointsOf(level);
      const t2 = performance.now();
      const rep = checkCheckpoints(level, { mode: o.mode, story: storyOf(r), generated: true, density: 'many', size: 'huge' });
      const t3 = performance.now();
      const ord = checkpointOrder(level, { mode: o.mode, story: storyOf(r) });
      const t4 = performance.now();
      const cells = level.floors.reduce((n, f) => n + f.width * f.height, 0);
      rows.push({
        ...o,
        ok: r.ok,
        floors: level.floors.length,
        cells,
        checkpoints: list.length,
        genMs: Math.round(t1 - t0),
        checkMs: Math.round(t3 - t2),
        orderMs: Math.round(t4 - t3),
      });
      if (!r.ok) problems.push(`${o.code}: the map did not pass the generator's own checks`);
      if (list.length && !rep.ok) problems.push(...rep.failed.map((f) => `${o.code}: check ${f.rule}: ${f.message}`));
      if (list.length > 1 && !ord.ok) problems.push(`${o.code}: no way through: ${ord.why}`);
      if (list.length > 1 && ord.ok && ord.changed) problems.push(`${o.code}: the editor would renumber ${ord.changed}`);
      const stored = list.map((c) => c.thing.props.order);
      if (stored.some((n, i) => n !== i + 1)) problems.push(`${o.code}: stored numbers ${stored.join(',')}`);
      if (t3 - t2 > 1500) problems.push(`${o.code}: check took ${Math.round(t3 - t2)} ms`);
      if (t4 - t3 > 1500) problems.push(`${o.code}: ordering took ${Math.round(t4 - t3)} ms`);
    }
    mkdirSync('.agents/ckqa', { recursive: true });
    writeFileSync('.agents/ckqa/huge.json', JSON.stringify({ rows, problems }, null, 2));
    expect(problems).toEqual([]);
  });
});
