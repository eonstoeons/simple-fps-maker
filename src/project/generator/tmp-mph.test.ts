import { it } from 'vitest';
import { generateMap } from './index';
import { walkDistance } from './horde';
it('debug', () => {
  for (const code of ['OB00-0']) {
    const r = generateMap({ mode: 'team', size: 'small', theme: 'military', complexity: 1, code, music: false } as never);
    const f = r.level.floors[0];
    const W = f.width;
    const red = f.things.filter((t) => t.type === 'start_red');
    const blue = f.things.filter((t) => t.type === 'start_blue');
    const multi = (l: typeof red) => {
      const ds = l.map((s) => walkDistance(f, Math.floor(s.x), Math.floor(s.y)));
      return (c: number) => Math.min(...ds.map((d) => d[c]));
    };
    const dR = multi(red);
    const dB = multi(blue);
    console.log('size', W, f.height, 'red', red.map((t) => `${t.x},${t.y}`).join(' '), 'blue', blue.map((t) => `${t.x},${t.y}`).join(' '));
    const hill = f.things.find((t) => t.type === 'mp_hill')!;
    console.log('hill', hill.x, hill.y);
    let eq = 0, eqFar = 0;
    for (let c = 0; c < f.cells.length; c++) {
      if (f.cells[c].kind !== 'floor' || dR(c) > 1e8 || dB(c) > 1e8) continue;
      if (Math.abs(dR(c) - dB(c)) <= 2) { eq++; if (dR(c) >= 8 && dB(c) >= 8) eqFar++; }
    }
    console.log('equal cells', eq, 'far', eqFar);
    const rows: string[] = [];
    for (let y = 0; y < f.height; y++) {
      let row = '';
      for (let x = 0; x < W; x++) {
        const c = y * W + x;
        const t = f.things.find((q) => Math.floor(q.x) === x && Math.floor(q.y) === y);
        row += t ? (t.type === 'start_red' ? 'R' : t.type === 'start_blue' ? 'B' : t.type === 'mp_hill' ? 'H' : t.type === 'mp_point' ? 'P' : t.type.startsWith('flag') ? 'F' : 't') : f.cells[c].kind !== 'floor' ? '#' : f.cells[c].door ? 'D' : Math.abs(dR(c) - dB(c)) <= 2 ? '=' : '.';
      }
      rows.push(row);
    }
    console.log(rows.join('\n'));
  }
  throw new Error('show');
});
