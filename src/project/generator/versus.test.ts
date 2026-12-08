/**
 * MPH: cover on versus and horde maps (versus.ts). Over 20 deathmatch/team maps and 6 horde maps: how much of the map
 * the best-placed spot sees (a spot that sees most of the map is held all match), measured without and with the pass.
 * Some long sight lines must stay (mixed ranges), every map still passes every check, and the same code gives the same map.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { generateMap } from './index';
import { COVER_PASS } from './versus';
import { cellSight } from './spawns';
import type { Floor } from '../types';
import type { GenMode, SizeId } from './rules';

const THEMES = ['scifi', 'fantasy', 'military', 'urban', 'industrial', 'hell', 'western', 'ancient', 'zombie', 'horror'];
const CASES = Array.from({ length: 26 }, (_, k) => ({
  mode: (k >= 20 ? 'horde' : k % 3 === 1 ? 'team' : 'deathmatch') as GenMode,
  theme: THEMES[k % THEMES.length],
  size: (['small', 'medium', 'small', 'large'] as SizeId[])[k % 4],
  complexity: 1 + ((k * 2) % 5),
  code: `CV${k.toString(36).toUpperCase().padStart(2, '0')}-${(k * 6151).toString(36).toUpperCase().slice(0, 4)}`,
  music: false,
}));

/** From the best spot: the share of the map it sees; and the share of sight lines that are long (12+ cells). */
function sightOf(f: Floor) {
  const pts: { x: number; y: number }[] = [];
  for (let y = 1; y < f.height - 1; y += 3)
    for (let x = 1; x < f.width - 1; x += 3) if (f.cells[y * f.width + x].kind === 'floor') pts.push({ x: x + 0.5, y: y + 0.5 });
  let top = 0;
  let lines = 0;
  let long = 0;
  const seen = new Int32Array(pts.length);
  for (let i = 0; i < pts.length; i++)
    for (let j = i + 1; j < pts.length; j++)
      if (cellSight(f, pts[i].x, pts[i].y, pts[j].x, pts[j].y)) {
        seen[i]++;
        seen[j]++;
        lines++;
        if (Math.hypot(pts[i].x - pts[j].x, pts[i].y - pts[j].y) >= 12) long++;
      }
  for (const n of seen) top = Math.max(top, n / Math.max(1, pts.length - 1));
  return { top, long: lines ? long / lines : 0 };
}

afterEach(() => {
  COVER_PASS.on = true;
});

describe('cover on versus and horde maps', () => {
  it('26 maps: the best spot sees less of the map, long lanes remain, every map passes', () => {
    COVER_PASS.on = false;
    const before = CASES.map((c) => sightOf(generateMap(c).level.floors[0]));
    COVER_PASS.on = true;
    const results = CASES.map((c) => generateMap(c));
    const after = results.map((r) => sightOf(r.level.floors[0]));
    const mean = (l: number[]) => Math.round((100 * l.reduce((a, b) => a + b, 0)) / l.length);
    console.log(
      `best spot sees (mean %): ${mean(before.map((s) => s.top))} -> ${mean(after.map((s) => s.top))}; ` +
        `worst map: ${Math.round(100 * Math.max(...before.map((s) => s.top)))} -> ${Math.round(100 * Math.max(...after.map((s) => s.top)))}; ` +
        `long lines (%): ${mean(before.map((s) => s.long))} -> ${mean(after.map((s) => s.long))}`,
    );
    for (const [k, r] of results.entries()) expect(r.ok, `${JSON.stringify(CASES[k])}: ${r.check.failures.join('; ')}`).toBe(true);
    expect(mean(after.map((s) => s.top))).toBeLessThan(mean(before.map((s) => s.top)));
    // Long sight lines stay for long-range weapons (not every lane is blocked).
    for (const s of after) expect(s.long).toBeGreaterThan(0.05);
  }, 300_000);

  it('the same code makes the same cover', () => {
    const c = CASES[4];
    expect(JSON.stringify(generateMap(c).level.floors[0].cells)).toBe(JSON.stringify(generateMap(c).level.floors[0].cells));
  }, 60_000);
});
