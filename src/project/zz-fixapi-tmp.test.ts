import { it } from 'vitest';
import { getTexture } from '../assets/builtin';
import { buildGenreLevel } from './genres';
import { validateLevel } from './validate';
import { solidRadius } from './presets';

it('map', () => {
  const level = buildGenreLevel('fantasy');
  const f = level.floors[0];
  const solid = new Map<string, string>();
  for (const t of f.things) solid.set(`${Math.floor(t.x)},${Math.floor(t.y)}`, t.type === 'decoration' ? (t.props.solid === true ? `S${solidRadius(t).toFixed(2)}` : 'd') : t.type.slice(0, 4));
  const rows: string[] = [];
  for (let y = 13; y < 34; y++) {
    let r = `${String(y).padStart(2)} `;
    for (let x = 0; x < 48; x++) {
      const c = f.cells[y * f.width + x];
      const k = solid.get(`${x},${y}`);
      r += k ? (k.startsWith('S') ? '#' : k === 'd' ? 'd' : k[0].toLowerCase()) : c.kind === 'wall' ? 'W' : c.kind === 'empty' ? ' ' : c.door ? 'D' : '.';
    }
    rows.push(r);
  }
  console.log(rows.join('\n'));
  console.log([...solid].filter(([, v]) => v.startsWith('S')).map(([k, v]) => `${k}:${v}`).join(' '));
  console.log(validateLevel(level, (id) => !!getTexture(id)).map((p) => p.message).join('\n'));
  console.log(f.things.filter((t) => t.type === 'exit' || t.type === 'player_start').map((t) => `${t.type} ${t.x},${t.y}`));
});
