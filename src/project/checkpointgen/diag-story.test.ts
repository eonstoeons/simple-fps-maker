/**
 * CKGEN diagnostic (temporary, off unless SFM_CK_DIAG=1): why the CKQA-ST-2 story campaign's maps get no checkpoint.
 * Writes .agents/ckgen/diag-story.txt. Remove after use.
 */
import { writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { planCampaign } from '../campaigngen/bible';
import { buildCampaign } from '../campaigngen/build';
import { createProjectFromTemplate } from '../templates';
import { analyse, BAD, CK_NECK, CK_UPPER } from './analyse';
import { placeCheckpoints } from './place';
import { checkpointsOf } from '../checkpoints';

describe.skipIf(!process.env.SFM_CK_DIAG)('CKGEN diag: story campaign checkpoints', () => {
  it('CKQA-ST-1 and CKQA-ST-2: placement with each rule switched off', () => {
    const out: string[] = [];
    for (const c of [
      { genre: 'horror', seed: 'CKQA-ST-1' },
      { genre: 'zombie', seed: 'CKQA-ST-2' },
    ] as const) {
      const plan = planCampaign({ length: 2, genre: c.genre, seed: c.seed, mapSize: 'small', checkpoints: 'many' }).bible;
      const r = buildCampaign(createProjectFromTemplate('CKGEN diag', 'starter-room'), plan);
      for (const x of r.record.built) {
        const level = r.project.levels.find((l) => l.id === x.levelId);
        if (!level) continue;
        const story = r.project.story;
        out.push(
          `${c.seed} ${level.name}: ${checkpointsOf(level).length} pads kept; floors ${level.floors.length}; settings.checkpoints ${String(r.project.settings.checkpoints)}`,
        );
        const bare = { ...level, floors: level.floors.map((f) => ({ ...f, things: f.things.filter((t) => t.type !== 'checkpoint') })) };
        for (const v of [
          { name: 'default', o: {} },
          { name: 'no start space', o: { startSpace: false } },
          { name: 'no upper', o: { upperFloors: false } },
          { name: 'loose neck', o: {}, loose: true },
          { name: 'none of the three', o: { startSpace: false, upperFloors: false }, loose: true },
        ] as { name: string; o: { startSpace?: boolean; upperFloors?: boolean }; loose?: boolean }[]) {
          CK_NECK.strict = !v.loose;
          const an = analyse(bare, { mode: 'campaign', story, ...v.o });
          const counts: Record<string, number> = {};
          let free = 0;
          for (const s of an.route) {
            const w = bare.floors[s.floor].width;
            const b = an.bad[s.floor][s.y * w + s.x];
            if (!b) free++;
            for (const [k, bit] of Object.entries(BAD)) if (b & bit) counts[k] = (counts[k] ?? 0) + 1;
          }
          const p = placeCheckpoints(bare, { mode: 'campaign', story, density: 'many', ...v.o });
          out.push(
            `  ${v.name}: ok ${an.ok} upper ${an.upper} route ${an.route.length} free ${free}; placed ${p.placed.length}; bits ${JSON.stringify(counts)}`,
          );
          for (const s of p.skipped.slice(0, 3)) out.push(`    skipped: ${s.reason}`);
          for (const w of p.warnings.slice(0, 3)) out.push(`    warning: ${w}`);
          CK_NECK.strict = true;
        }
      }
    }
    out.push(`CK_UPPER.on ${CK_UPPER.on}`);
    writeFileSync('.agents/ckgen/diag-story.txt', out.join('\n') + '\n');
    expect(out.length).toBeGreaterThan(0);
  }, 300_000);
});
