import { it } from 'vitest';
import { writeFileSync } from 'node:fs';
import { generateMap } from './index';
it('exit', () => {
  const r = generateMap({ theme: 'industrial', mode: 'campaign', size: 'medium', complexity: 5, personality: 'labyrinth', code: 'INDL-0006' } as never);
  const out: string[] = [`attempt ${r.attempt} floors ${r.level.floors.length} score ${r.score.total}`];
  r.level.floors.forEach((f, fi) => {
    const W = f.width;
    for (const t of f.things.filter((t) => t.type === 'exit' || t.type === 'player_start' || (t.type === 'switch' && t.props.exit))) {
      out.push(`floor ${fi} ${t.type} at ${t.x},${t.y} props ${JSON.stringify(t.props)}`);
      const X = Math.floor(t.x), Y = Math.floor(t.y);
      for (let y = Y - 3; y <= Y + 3; y++) {
        let row = '';
        for (let x = X - 4; x <= X + 4; x++) {
          const c = f.cells[y * W + x];
          const th = f.things.find((q) => Math.floor(q.x) === x && Math.floor(q.y) === y);
          row += !c ? '  ?   ' : c.kind === 'wall' ? '  #   ' : c.kind === 'empty' ? '  .   ' : `${c.door ? 'D' : c.stairs !== undefined ? 's' : c.secret ? 'x' : c.lift ? 'L' : 'f'}${String(c.floorHeight).padStart(2)}${th ? th.type[0] : ' '}${c.ceilingHeight - c.floorHeight < 6 ? '!' : ' '} `;
        }
        out.push(row);
      }
    }
  });
  writeFileSync('.agents/generator/dbg/exit.txt', out.join('\n'));
});
