import { it } from 'vitest';
import { writeFileSync } from 'node:fs';
import { buildOnce, normalizeOptions, DEFAULT_CONTEXT } from './index';
import { ascii } from './zz-debug.test';

it('one', async () => {
  const out: string[] = [];
  const o = normalizeOptions({ theme: 'random', mode: 'coop', setting: 'random', size: 'medium', complexity: 4, difficulty: 'medium', weapons: 'any', boss: true, code: 'ZFS6-DJD2' });
  for (let att = 0; att < 3; att++) {
    const r = buildOnce(o, DEFAULT_CONTEXT, att);
    if (r.check.ok) continue;
    out.push(JSON.stringify({ W: r.plan.W, P: r.plan.P, cols: r.plan.cols, ax: r.plan.ax, ay: r.plan.ay }));
    for (const a of r.plan.areas) out.push(`area ${a.id} ${a.kind} plots=${JSON.stringify(a.plots)} rect=${JSON.stringify(a.rect)} h=${a.floorHeight} role=${a.role} side=${a.side}`);
    for (const l of r.plan.links) out.push(`link ${l.a}-${l.b} ${l.kind} w=${l.width}`);
    out.push(r.check.failures.slice(0, 5).join('\n'));
    out.push(ascii(r.level));
    break;
  }
  writeFileSync('.agents/generator/cave.txt', out.join('\n'));
});
