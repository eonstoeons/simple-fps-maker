/**
 * MPH: the hill, control points and flags on generated team and deathmatch maps (objectiveSpots.ts), over 18 codes:
 * each placed, reachable, and fair by walking distance from the red and blue starts; deathmatch maps get a central hill.
 */
import { describe, expect, it } from 'vitest';
import { generateMap } from './index';
import { walkDistance } from './horde';
import type { GenMode, SizeId } from './rules';
import type { Floor, Thing } from '../types';

const THEMES = ['military', 'scifi', 'fantasy', 'industrial', 'urban', 'western', 'hell', 'zombie', 'ancient'];
const CASES = Array.from({ length: 18 }, (_, k) => ({
  mode: (k % 3 === 2 ? 'deathmatch' : 'team') as GenMode,
  size: (['small', 'medium', 'large'] as SizeId[])[k % 3],
  theme: THEMES[k % THEMES.length],
  code: `OB${k.toString(36).toUpperCase().padStart(2, '0')}-${(k * 6151).toString(36).toUpperCase().slice(0, 4)}`,
  complexity: 1 + (k % 5),
  music: false,
}));

/** The walk from the nearest of some starts to a thing (one on the line between two cells: to the nearer of them). */
function walkTo(f: Floor, from: Thing[], to: Thing): number {
  const xs = Number.isInteger(to.x) ? [to.x - 1, to.x] : [Math.floor(to.x)];
  return Math.min(...from.flatMap((s) => xs.map((x) => walkDistance(f, Math.floor(s.x), Math.floor(s.y))[Math.floor(to.y) * f.width + x])));
}

describe('objective markers on generated maps', () => {
  it('team maps: the hill as far from red as from blue, points and flags fair both ways; deathmatch maps: a hill in the middle', () => {
    const rows: string[] = [];
    // (PT2-6) which side the hill is nearer: no lean to either side over the maps.
    const nearer = { red: 0, blue: 0, level: 0 };
    for (const c of CASES) {
      const r = generateMap(c);
      expect(r.ok, `${c.code}: ${r.check.failures.join('; ')}`).toBe(true);
      const f = r.level.floors[0];
      const of = (type: string) => f.things.filter((t) => t.type === type);
      const hill = of('mp_hill');
      expect(hill.length, c.code).toBe(1);
      if (c.mode === 'team') {
        const red = of('start_red');
        const blue = of('start_blue');
        const h = hill[0];
        const [hr, hb] = [walkTo(f, red, h), walkTo(f, blue, h)];
        expect(hr, `${c.code}: the hill is reachable`).toBeLessThan(1e8);
        expect(Math.abs(hr - hb), `${c.code}: hill walks red ${hr}, blue ${hb}`).toBeLessThanOrEqual(2);
        nearer[hr < hb ? 'red' : hr > hb ? 'blue' : 'level']++;
        const pts = of('mp_point');
        expect(pts.length, c.code).toBe(3);
        // The outer points: red's near point is as far from red as blue's is from blue.
        const [a, , b] = pts;
        const nearA = walkTo(f, red, a);
        const nearB = walkTo(f, blue, b);
        expect(Math.abs(nearA - nearB), `${c.code}: near points ${nearA} / ${nearB}`).toBeLessThanOrEqual(3);
        const fr = of('flag_red')[0];
        const fb = of('flag_blue')[0];
        expect(fr && fb, c.code).toBeTruthy();
        // Each team's run to the other's flag is about as long.
        const runRed = walkTo(f, red, fb);
        const runBlue = walkTo(f, blue, fr);
        expect(Math.abs(runRed - runBlue), `${c.code}: flag runs ${runRed} / ${runBlue}`).toBeLessThanOrEqual(3);
        expect(walkTo(f, red, fr)).toBeLessThanOrEqual(6);
        expect(walkTo(f, blue, fb)).toBeLessThanOrEqual(6);
        rows.push(`${c.code} team hill ${hr}/${hb} at x ${h.x} of ${f.width} points ${nearA}/${nearB} flag runs ${runRed}/${runBlue}`);
      } else {
        const dm = of('start_dm');
        const walks = dm.map((s) => walkTo(f, [s], hill[0]));
        expect(Math.min(...walks), c.code).toBeGreaterThanOrEqual(6);
        rows.push(`${c.code} deathmatch hill walks ${Math.min(...walks)}…${Math.max(...walks)}`);
      }
    }
    console.log(rows.join('\n'), nearer);
    expect(Math.abs(nearer.red - nearer.blue), JSON.stringify(nearer)).toBeLessThanOrEqual(2);
  }, 300_000);

  it('the same code makes the same markers', () => {
    const c = CASES[1];
    const pick = () =>
      generateMap(c)
        .level.floors[0].things.filter((t) => /^(mp_|flag_)/.test(t.type))
        .map((t) => [t.type, t.x, t.y]);
    expect(pick()).toEqual(pick());
  });
});
