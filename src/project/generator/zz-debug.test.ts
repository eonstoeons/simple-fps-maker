import { it } from 'vitest';
import { writeFileSync } from 'node:fs';
import { generateMap, GEN_MODES } from './index';

function ascii(level: any): string {
  const f = level.floors[0];
  const rows: string[] = [];
  for (let y = 0; y < f.height; y++) {
    let r = '';
    for (let x = 0; x < f.width; x++) {
      const c = f.cells[y * f.width + x];
      const t = f.things.find((t: any) => Math.floor(t.x) === x && Math.floor(t.y) === y);
      if (t) r += t.type === 'player_start' ? '@' : t.type.startsWith('enemy_') ? 'e' : t.type.startsWith('key_') ? 'K' : t.type === 'exit' ? 'X' : t.type.startsWith('weapon_') ? 'W' : t.type.startsWith('ammo_') ? 'a' : t.type.startsWith('pickup_') ? '+' : t.type === 'decoration' ? 'd' : t.type.startsWith('start_') ? 'S' : t.type === 'horde_spawn' ? 'H' : '?';
      else if (c.kind === 'empty') r += ' ';
      else if (c.kind === 'wall') r += '#';
      else if (c.door) r += c.door.key ? 'D' : c.secret ? 's' : 'd';
      else if (c.window) r += 'w';
      else if (c.water) r += '~';
      else if (c.stairs !== undefined) r += '/';
      else r += c.ceiling === 'sky' ? ',' : String.fromCharCode(97 + 14 + Math.max(-14, Math.min(11, Math.round(c.floorHeight / 2)))).replace(/./, (ch) => ch) ;
    }
    rows.push(r);
  }
  return rows.join('\n');
}

it('debug', () => {
  const out: string[] = [];
  const t0 = performance.now();
  const n0 = 0; let n = n0; void n;
  for (const theme of ['scifi', 'horror', 'prehistoric']) {
    for (const mode of GEN_MODES) {
      for (const size of ['small', 'medium'] as const) {
        const t = performance.now();
        const r = generateMap({ theme, mode, size, code: `PERF-${size}1`, complexity: 1, setting: 'caves' });
        out.push(`${theme} ${mode} ${size}: ok=${r.ok} attempt=${r.attempt} score=${r.score.total} ${Math.round(performance.now() - t)}ms :: ${r.summary.line}\n  fail: ${r.check.failures.slice(0, 6).join(' | ')}\n  parts: ${JSON.stringify(r.score.parts)}`);
        if (!r.ok) out.push(ascii(r.level));
      }
    }
  }
  out.push(`total ${Math.round(performance.now() - t0)}ms`);
  writeFileSync('.agents/generator/debug.txt', out.join('\n'));
}, 300000);
