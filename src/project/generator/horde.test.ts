/**
 * MPH: horde maps (horde.ts) over 25 codes, themes, sizes, difficulties and every style: entries spread round the map,
 * never all watched from one spot, no supplies left in rooms with one way in, the map still passes every check, and the
 * same code makes the same map. Measured as populate left them (pass off) and after the pass.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { buildOnce, generateMap, normalizeOptions, DEFAULT_CONTEXT } from './index';
import { HORDE_PASS, HORDE_STYLES, walkDistance } from './horde';
import { areaAt, cellSight, degree } from './spawns';
import type { Difficulty } from '../types';
import type { SizeId } from './rules';

const THEMES = ['zombie', 'military', 'scifi', 'fantasy', 'industrial', 'hell', 'western', 'ancient', 'horror', 'urban'];
const SIZES: SizeId[] = ['small', 'medium', 'small', 'large', 'medium'];
const DIFFS: Difficulty[] = ['easy', 'medium', 'hard', 'insane'];
const CASES = Array.from({ length: 25 }, (_, k) => ({
  mode: 'horde' as const,
  theme: THEMES[k % THEMES.length],
  size: SIZES[k % SIZES.length],
  difficulty: DIFFS[k % DIFFS.length],
  complexity: 1 + ((k * 3) % 5),
  hordeStyle: HORDE_STYLES[k % HORDE_STYLES.length],
  code: `HD${k.toString(36).toUpperCase().padStart(2, '0')}-${(k * 104729).toString(36).toUpperCase().slice(0, 4)}`,
  music: false,
}));

/** QA-style numbers from the map alone: entries, the most one spot sees, the biggest empty angle, supplies in dead ends. */
function measure(c: (typeof CASES)[number]) {
  const r = generateMap(c);
  const f = r.level.floors[0];
  const plan = buildOnce(normalizeOptions(c), DEFAULT_CONTEXT, r.attempt).plan;
  const entries = f.things.filter((t) => t.type === 'horde_spawn' && !t.props.boss);
  let cx = 0;
  let cy = 0;
  let n = 0;
  for (let i = 0; i < f.cells.length; i++) if (f.cells[i].kind === 'floor') ((cx += i % f.width), (cy += Math.floor(i / f.width)), n++);
  cx /= n;
  cy /= n;
  const angs = entries.map((e) => Math.atan2(e.y - cy, e.x - cx)).sort((a, b) => a - b);
  let gap = angs.length ? 2 * Math.PI - (angs[angs.length - 1] - angs[0]) : 2 * Math.PI;
  for (let k = 1; k < angs.length; k++) gap = Math.max(gap, angs[k] - angs[k - 1]);
  let watched = 0;
  for (let y = 1; y < f.height - 1; y += 2)
    for (let x = 1; x < f.width - 1; x += 2) {
      if (f.cells[y * f.width + x].kind !== 'floor') continue;
      let k = 0;
      for (const e of entries) if (Math.hypot(e.x - x - 0.5, e.y - y - 0.5) <= 25 && cellSight(f, x + 0.5, y + 0.5, e.x, e.y)) k++;
      watched = Math.max(watched, k);
    }
  const turtle = f.things.filter(
    (t) => /^(pickup_|ammo_|weapon_|power_)/.test(t.type) && degree(plan, areaAt(plan, Math.floor(t.x), Math.floor(t.y))) <= 1,
  ).length;
  // QA2: the nearest entry's walk from the player start, and entries in a straight line of sight of a start.
  const start = f.things.find((t) => t.type === 'player_start')!;
  const walk = walkDistance(f, Math.floor(start.x), Math.floor(start.y));
  const nearest = Math.min(...entries.map((e) => walk[Math.floor(e.y) * f.width + Math.floor(e.x)]));
  const starts = f.things.filter((t) => t.type === 'player_start' || t.type === 'start_coop');
  const inSight = entries.filter((e) => starts.some((t) => cellSight(f, t.x, t.y, e.x, e.y))).length;
  // ARENA: a horde arena's entry chambers (areas with archetype 'gate'), and entries outside them.
  const gateIds = new Set(plan.areas.filter((a) => a.archetype === 'gate').map((a) => a.id));
  const outside = gateIds.size ? entries.filter((e) => !gateIds.has(areaAt(plan, Math.floor(e.x), Math.floor(e.y)))).length : 0;
  return {
    r,
    entries: entries.length,
    watched,
    gap: (gap * 180) / Math.PI,
    turtle,
    boss: f.things.some((t) => t.props.boss === true),
    nearest,
    inSight,
    gates: gateIds.size,
    outside,
  };
}

afterEach(() => {
  HORDE_PASS.on = true;
});

describe('horde maps', () => {
  it('25 horde maps: entries all round, never all watched from one spot, no supplied dead ends; every map passes', () => {
    HORDE_PASS.on = false;
    const before = CASES.map(measure);
    HORDE_PASS.on = true;
    const after = CASES.map(measure);
    const sum = (l: typeof before) => ({
      allWatched: l.filter((m) => m.entries > 1 && m.watched >= m.entries).length,
      bunched: l.filter((m) => m.gap > 180).length,
      turtle: l.reduce((a, m) => a + m.turtle, 0),
      gapMean: Math.round(l.reduce((a, m) => a + m.gap, 0) / l.length),
      watchShare: Math.round((100 * l.reduce((a, m) => a + m.watched / Math.max(1, m.entries), 0)) / l.length),
      nearestMin: Math.min(...l.map((m) => m.nearest)),
      inSight: l.reduce((a, m) => a + m.inSight, 0),
      entriesAll: l.reduce((a, m) => a + m.entries, 0),
    });
    console.log('as populated:', JSON.stringify(sum(before)), '\nhorde pass:  ', JSON.stringify(sum(after)));
    for (const [k, m] of after.entries())
      if (m.gap > 180 || m.watched >= m.entries)
        console.log(
          'weak:',
          CASES[k].hordeStyle,
          CASES[k].size,
          CASES[k].code,
          'gap',
          Math.round(m.gap),
          'watched',
          m.watched,
          '/',
          m.entries,
          'before gap',
          Math.round(before[k].gap),
        );
    for (const [k, m] of after.entries()) {
      const c = CASES[k];
      expect(m.r.ok, `${JSON.stringify(c)}: ${m.r.check.failures.join('; ')}`).toBe(true);
      expect(m.r.resolved.hordeStyle).toBe(c.hordeStyle);
      expect(m.entries, JSON.stringify(c)).toBeGreaterThanOrEqual(3);
      // A horde arena (3+ gate chambers, out of the arena's sight by its own build): every entry in a gate. Other maps:
      // no spot sees every entry; no half of the map is left without one.
      if (m.gates >= 3) expect(m.outside, `${JSON.stringify(c)}: ${m.outside} entries outside the ${m.gates} gates`).toBe(0);
      else {
        expect(m.watched, `${JSON.stringify(c)}: one spot sees ${m.watched}/${m.entries}`).toBeLessThan(m.entries);
        expect(m.gap, `${JSON.stringify(c)}: empty angle ${Math.round(m.gap)}`).toBeLessThanOrEqual(180);
      }
      expect(m.turtle, JSON.stringify(c)).toBe(0);
      // QA2: no entry beside the start or in its sight.
      // (small maps may come down to 6 cells, out of sight, rather than all entries watched from one spot)
      expect(m.nearest, `${JSON.stringify(c)}: nearest entry ${m.nearest} cells from the start`).toBeGreaterThanOrEqual(c.size === 'small' ? 6 : 8);
      expect(m.inSight, `${JSON.stringify(c)}: ${m.inSight} entries in sight of a start`).toBe(0);
      if (c.hordeStyle === 'boss') expect(m.boss, JSON.stringify(c)).toBe(true);
    }
    // Multi-stage maps open entries in later waves.
    const staged = after.filter((_, k) => CASES[k].hordeStyle === 'stages');
    for (const m of staged) expect(m.r.level.floors[0].things.some((t) => t.type === 'horde_spawn' && Number(t.props.wave) > 1)).toBe(true);
  }, 300_000);

  it('the same code and style make the same map; Auto picks a style from the code', () => {
    const c = { ...CASES[3] };
    expect(JSON.stringify(generateMap(c).level)).toBe(JSON.stringify(generateMap(c).level));
    const auto = generateMap({ ...c, hordeStyle: 'auto' });
    expect(HORDE_STYLES).toContain(auto.resolved.hordeStyle);
    expect(generateMap({ ...c, hordeStyle: 'auto' }).resolved.hordeStyle).toBe(auto.resolved.hordeStyle);
  }, 60_000);
});
