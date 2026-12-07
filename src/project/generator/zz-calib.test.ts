import { it } from 'vitest';
import { writeFileSync } from 'node:fs';
import { scoreLevel } from './score';
import { GENRES, buildGenreLevel } from '../genres';
import { TEMPLATES, buildTemplateLevel } from '../templates';

it('calibrate', () => {
  const out: string[] = [];
  for (const g of GENRES) {
    const s = scoreLevel(buildGenreLevel(g.id));
    out.push(`genre ${g.id}: ${s.total} ${JSON.stringify(s.parts)}`);
  }
  for (const t of TEMPLATES) {
    try {
      const l = buildTemplateLevel(t.id);
      const s = scoreLevel(l);
      out.push(`template ${t.id} (${l.width}x${l.height}, ${l.floors.length} floors): ${s.total} ${JSON.stringify(s.parts)}`);
    } catch (e) {
      out.push(`template ${t.id}: ${e}`);
    }
  }
  writeFileSync('.agents/generator/calib.txt', out.join('\n'));
});
