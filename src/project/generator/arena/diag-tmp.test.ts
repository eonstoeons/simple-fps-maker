// ARENA: temporary diagnosis (deleted after use).
import { it } from 'vitest';
import type { Floor } from '../../types';
import { DEFAULT_CONTEXT, buildOnce, generateMap } from '../index';

function draw(f: Floor): string {
  const rows: string[] = [];
  for (let y = 0; y < f.height; y++) {
    let s = '';
    for (let x = 0; x < f.width; x++) {
      const c = f.cells[y * f.width + x];
      const t = f.things.find((t) => Math.floor(t.x) === x && Math.floor(t.y) === y && t.type === 'start_dm');
      s += t ? 'S' : c.kind === 'wall' ? '#' : c.kind === 'empty' ? ' ' : c.door ? 'D' : c.stairs ? '=' : c.floorHeight > 0 ? '^' : c.floorHeight < 0 ? 'v' : '.';
    }
    rows.push(s);
  }
  return rows.join('\n');
}

it('diag', () => {
  const r = generateMap({ theme: 'zombie', mode: 'deathmatch', size: 'medium', code: 'AR1D-ZOM', music: false });
  const b = buildOnce(r.options, DEFAULT_CONTEXT, r.attempt);
  console.log(`attempt ${r.attempt} ${r.level.name} ${JSON.stringify(r.resolved)}\n` + draw(b.built.floor));
  throw new Error('show');
});
