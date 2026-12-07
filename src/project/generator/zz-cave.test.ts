import { it } from 'vitest';
import { writeFileSync } from 'node:fs';
import { buildOnce, normalizeOptions, DEFAULT_CONTEXT } from './index';

it('cave', () => {
  const o = normalizeOptions({ theme: 'scifi', mode: 'campaign', size: 'small', code: 'PERF-small1', complexity: 1, setting: 'caves' });
  const r = buildOnce(o, DEFAULT_CONTEXT, 0);
  const out: string[] = [];
  out.push(JSON.stringify({ W: r.plan.W, P: r.plan.P, ax: r.plan.ax, ay: r.plan.ay }));
  for (const a of r.plan.areas) out.push(`area ${a.id} ${a.kind} plots=${JSON.stringify(a.plots)} rect=${JSON.stringify(a.rect)} h=${a.floorHeight} role=${a.role}`);
  for (const l of r.plan.links) out.push(`link ${l.a}-${l.b} ${l.kind} w=${l.width}`);
  out.push(r.check.failures.join('\n'));
  const f = r.level.floors[0];
  for (let y = 0; y < f.height; y++) {
    let s = '';
    for (let x = 0; x < f.width; x++) {
      const c = f.cells[y * f.width + x];
      s += c.kind === 'wall' ? '#' : c.kind === 'empty' ? ' ' : String(Math.abs(c.floorHeight) % 10);
    }
    out.push(s);
  }
  writeFileSync('.agents/generator/cave.txt', out.join('\n'));
});
