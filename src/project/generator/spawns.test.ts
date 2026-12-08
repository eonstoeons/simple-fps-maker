/**
 * MPH: fair starts on generated deathmatch and team maps (spawns.ts). Over 24 codes, themes, sizes and complexities the
 * starts are measured as placed (repair off) and as handed out (repair on): starts in a foe's start's sight, in dead
 * ends, by strong weapons or crowded together.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { buildOnce, generateMap, normalizeOptions, DEFAULT_CONTEXT } from './index';
import { START_REPAIR, startReport, whyText } from './spawns';
import type { GenMode, SizeId } from './rules';

const THEMES = ['military', 'scifi', 'fantasy', 'industrial', 'urban', 'western', 'hell', 'zombie', 'ancient', 'horror'];
const CASES: { mode: GenMode; size: SizeId; theme: string; code: string; complexity: number }[] = [];
for (let k = 0; k < 24; k++)
  CASES.push({
    mode: k % 3 === 2 ? 'team' : 'deathmatch',
    size: (['small', 'medium', 'small', 'large'] as const)[k % 4],
    theme: THEMES[k % THEMES.length],
    code: `SP${k.toString(36).toUpperCase().padStart(2, '0')}-${(k * 7919).toString(36).toUpperCase().slice(0, 4)}`,
    complexity: 1 + (k % 5),
  });

function survey() {
  const out = { starts: 0, seen: 0, deadEnd: 0, power: 0, crowded: 0, problems: [] as string[], failed: [] as string[] };
  for (const c of CASES) {
    const r = generateMap({ ...c, music: false });
    if (!r.ok) out.failed.push(`${JSON.stringify(c)} ${r.check.failures.join('; ')}`);
    const plan = buildOnce(normalizeOptions({ ...c, music: false }), DEFAULT_CONTEXT, r.attempt).plan;
    for (const s of startReport(r.level.floors[0], plan)) {
      out.starts++;
      if (s.seenBy.length) out.seen++;
      if (s.deadEnd) out.deadEnd++;
      if (s.power < 6) out.power++;
      if (s.nearest < 6) out.crowded++;
      const why = whyText(s);
      if (why) out.problems.push(`${c.mode} ${c.size} ${c.theme} ${c.code}: ${s.type} (${Math.floor(s.x)},${Math.floor(s.y)}) ${why}`);
    }
  }
  return out;
}

afterEach(() => {
  START_REPAIR.on = true;
});

describe('fair starts on generated versus maps', () => {
  it('24 deathmatch and team maps: the repair leaves almost no start in a foe’s sight, in a dead end or by a strong weapon', () => {
    START_REPAIR.on = false;
    const before = survey();
    START_REPAIR.on = true;
    const after = survey();
    const line = (o: typeof before) => `${o.starts} starts: ${o.seen} in sight, ${o.deadEnd} dead end, ${o.power} by a strong weapon, ${o.crowded} crowded`;
    console.log(`as placed: ${line(before)}\nrepaired:  ${line(after)}`);
    expect(after.failed, after.failed.join('\n')).toEqual([]);
    expect(after.starts).toBeGreaterThan(200);
    // In sight of a foe's start: the one that gets people shot as they come in. Almost none left.
    expect(after.seen, after.problems.join('\n')).toBeLessThanOrEqual(Math.ceil(after.starts * 0.03));
    expect(after.deadEnd).toBe(0);
    // Everything together: well under half of what was there, and under 15% of the starts (small maps are tight).
    expect(after.problems.length).toBeLessThan(before.problems.length / 2);
    expect(after.problems.length, after.problems.join('\n')).toBeLessThanOrEqual(Math.floor(after.starts * 0.15));
  }, 300_000);

  it('the same code makes the same starts', () => {
    const c = { ...CASES[2], music: false };
    const a = generateMap(c).level.floors[0].things.filter((t) => t.type.startsWith('start_'));
    const b = generateMap(c).level.floors[0].things.filter((t) => t.type.startsWith('start_'));
    expect(JSON.stringify(b)).toBe(JSON.stringify(a));
  });
});
