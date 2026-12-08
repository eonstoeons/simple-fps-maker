/**
 * DENS (owner spec 2.D, 5.D; density spec 4, 10, 14; S2): where generated enemies stand, at every density. The
 * safety pass moves only an enemy that fails a rule (on a door, stairs or lift; its body in a wall, a ledge or a prop;
 * too close to another; by the start; by a quiet patch), to the nearest spot of its own area that passes: every other
 * enemy stays exactly where it was and the count never changes. After it, none of the generated maps here has an
 * enemy that touches or crowds another, stands on a door, stairs or lift, in a wall or a prop, or by the start.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { DEFAULT_CONTEXT, buildOnce, generateMap, normalizeOptions, type GenOptions } from './index';
import { PLACE_SAFETY } from './populate';
import { ENEMY_DENSITIES } from './rules';
import { enemyFindings } from './enemyCheck';
import { isFoe } from '../rules';
import type { Level } from '../types';

const MAPS: Partial<GenOptions>[] = [
  { mode: 'campaign', theme: 'military', size: 'small', code: 'DENB-0001' },
  { mode: 'campaign', theme: 'horror', size: 'medium', code: 'DENB-0002' },
  { mode: 'coop', theme: 'scifi', size: 'medium', code: 'DENB-0003' },
  { mode: 'campaign', theme: 'fantasy', size: 'large', code: 'DENB-0004', boss: true },
  { mode: 'campaign', theme: 'prehistoric', size: 'medium', code: 'DENB-0005' },
  { mode: 'campaign', theme: 'zombie', size: 'small', code: 'DENB-0006', difficulty: 'insane' },
];
const base: Partial<GenOptions> = { complexity: 3, difficulty: 'medium', music: false };
const foesOf = (l: Level) => new Map(l.floors.flatMap((f) => f.things.filter((t) => isFoe(t)).map((t) => [t.id, `${t.type}@${t.x},${t.y}`] as const)));

afterEach(() => {
  PLACE_SAFETY.on = true;
});

describe('where generated enemies stand', () => {
  it('Normal: only an enemy that fails a rule moves, every other stays where it was, and the count is the same', () => {
    let same = 0;
    for (const o of MAPS) {
      const opts = normalizeOptions({ ...base, ...o });
      PLACE_SAFETY.on = false;
      const before = generateMap(opts);
      PLACE_SAFETY.on = true;
      const after = generateMap(opts);
      expect(after.ok, `${o.code}: ${after.check.failures.join(' | ')}`).toBe(true);
      // (A map the checks sent to another variation is another map: compared only when both are the same variation.)
      if (before.attempt !== after.attempt || after.attempt >= 100) continue;
      same++;
      const a = foesOf(before.level);
      const b = foesOf(after.level);
      expect([...b.keys()].sort(), `${o.code}: the same enemies`).toEqual([...a.keys()].sort());
      const differ = [...b].filter(([id, at]) => a.get(id) !== at).length;
      const why = buildOnce(after.options, DEFAULT_CONTEXT, after.attempt).placed.stats.moved ?? [];
      expect(differ, `${o.code}: moved ${why.join(', ')}`).toBeLessThanOrEqual(why.length);
    }
    expect(same, 'maps compared').toBeGreaterThanOrEqual(4);
  }, 300000);

  for (const d of ENEMY_DENSITIES)
    it(`${d}: none touching or crowding another, on a door, stairs or lift, in a wall or a prop, or by the start`, () => {
      for (const o of MAPS) {
        const r = generateMap({ ...base, ...o, enemyDensity: d });
        expect(r.ok, `${o.code}: ${r.check.failures.join(' | ')}`).toBe(true);
        const e = enemyFindings(r.level);
        expect({ code: o.code, close: e.close, touch: e.touch, badCell: e.badCell, inProp: e.inProp, wall: e.wall, nearStart: e.nearStart }).toEqual({
          code: o.code,
          close: 0,
          touch: 0,
          badCell: 0,
          inProp: 0,
          wall: 0,
          nearStart: 0,
        });
      }
    }, 300000);
});
