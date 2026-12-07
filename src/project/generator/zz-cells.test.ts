import { it } from 'vitest';
import { appendFileSync, writeFileSync } from 'node:fs';
import { generateMap } from './index';
it('cells', () => {
  const r = generateMap({ theme: 'wilderness', mode: 'campaign', size: 'large', complexity: 4, personality: 'explorer', code: 'XPLR-0002' });
  const f = r.level.floors[0];
  const out = '.agents/generator/cells.txt';
  writeFileSync(out, '');
  const show = (x: number, y: number) => {
    const c = f.cells[y * f.width + x];
    const things = f.things
      .filter((t) => Math.hypot(t.x - (x + 0.5), t.y - (y + 0.5)) < 2.2)
      .map((t) => `${t.type}:${JSON.stringify(t.props).slice(0, 80)}@${t.x.toFixed(1)},${t.y.toFixed(1)}`);
    appendFileSync(out, `${x} ${y} ${JSON.stringify(c)} ${things.join(' | ')}\n`);
  };
  for (const [x, y] of [[9, 60], [9, 61], [2, 64], [2, 65], [40, 10], [39, 10], [66, 33], [67, 33], [66, 17], [65, 17]]) show(x, y);
});
