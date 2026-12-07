import { it } from 'vitest';
import { writeFileSync } from 'node:fs';
import { generateMap, GEN_MODES } from './index';
import { LAYOUT_IDS, PERSONALITY_IDS } from './archetypes';

export function ascii(level: any): string {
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
      else r += c.ceiling === 'sky' ? ',' : '.';
    }
    rows.push(r);
  }
  return rows.join('\n');
}

it('debug', () => {
  const out: string[] = [];
  let n = 0;
  const fails: string[] = [];
  for (const layout of LAYOUT_IDS)
    for (const personality of PERSONALITY_IDS)
      for (const mode of GEN_MODES) {
        const r = generateMap({ theme: 'industrial', mode, size: 'medium', layout, personality, code: `LAY-${n++}`, complexity: 3 });
        const line = `${layout}/${personality}/${mode}: ok=${r.ok} att=${r.attempt} score=${r.score.total} → ${r.resolved.layout}/${r.resolved.personality} :: ${r.summary.line}`;
        out.push(line);
        if (!r.ok) fails.push(`${line}\n  ${r.check.failures.slice(0, 4).join(' | ')}`);
      }
  for (const layout of ['hub', 'ring', 'horseshoe', 'lanes', 'line'] as const) {
    const r = generateMap({ theme: 'scifi', mode: layout === 'lanes' ? 'team' : 'campaign', size: 'medium', layout, setting: 'indoor', code: `SHOW-${layout}`, complexity: 3 });
    out.push(`=== ${layout} ok=${r.ok} ${r.summary.line}`);
    out.push(ascii(r.level));
  }
  writeFileSync('.agents/generator/debug.txt', [...fails, '----', ...out].join('\n'));
}, 600000);
