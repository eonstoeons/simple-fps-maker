/**
 * DENS (owner spec 2.C, 8): the enemy density setting (Sparse, Normal, Increased, Heavy). It changes how many enemies a
 * generated map gets and how they are grouped, never their health, damage, speed, sight or the difficulty; Normal is
 * the map as it always was; every density keeps inside the enemy cap and the things budget, and passes the checks.
 */
import { describe, expect, it } from 'vitest';
import { generateMap, type GenOptions, type GenResult } from './index';
import { ENEMY_DENSITIES, ENEMY_DENSITY, cleanEnemyDensity, enemyCapFor, thingBudget, type EnemyDensity } from './rules';
import { isFoe } from '../rules';
import { normalizeSettings } from '../campaigngen/settings';
import { normalizeEndless } from '../endlessSettings';
import type { Thing } from '../types';

const CODES = ['DENS-0001', 'K7QM-29XA', 'BCDE-2345'];
const STAT_KEYS = ['health', 'damage', 'speed', 'aggression', 'sight'];

const foes = (r: GenResult): Thing[] => r.level.floors.flatMap((f) => f.things.filter((t) => isFoe(t)));
const make = (o: Partial<GenOptions>, d?: EnemyDensity) =>
  generateMap({
    mode: 'campaign',
    theme: 'military',
    size: 'small',
    complexity: 3,
    difficulty: 'medium',
    music: false,
    ...o,
    ...(d ? { enemyDensity: d } : {}),
  });

describe('enemy density', () => {
  it('reads only the four densities, and keeps Normal out of the options', () => {
    expect(ENEMY_DENSITIES).toEqual(['sparse', 'normal', 'increased', 'heavy']);
    expect(cleanEnemyDensity('heavy')).toBe('heavy');
    expect(cleanEnemyDensity('normal')).toBeUndefined();
    expect(cleanEnemyDensity('lots')).toBeUndefined();
    expect(cleanEnemyDensity(undefined)).toBeUndefined();
    expect(ENEMY_DENSITY.normal).toMatchObject({ count: 1, cap: 1 });
    // More enemies, never more than half again the size's cap.
    expect(ENEMY_DENSITY.sparse.count).toBeLessThan(1);
    expect(ENEMY_DENSITY.increased.count).toBeGreaterThan(1);
    expect(ENEMY_DENSITY.heavy.count).toBeGreaterThan(ENEMY_DENSITY.increased.count);
    expect(enemyCapFor('huge', 'campaign', 'heavy')).toBeLessThanOrEqual(150);
    expect(thingBudget('medium', 'campaign')).toBe(180 + 36 * 2);
  });

  it('Normal gives the very same map as no choice at all (old map codes keep their maps)', () => {
    for (const code of CODES.slice(0, 2)) {
      const a = make({ code });
      const b = make({ code }, 'normal');
      expect(b.options.enemyDensity).toBeUndefined();
      expect(JSON.stringify(b.level)).toBe(JSON.stringify(a.level));
    }
  }, 60000);

  for (const size of ['small', 'medium'] as const)
    it(`${size}: Sparse < Normal < Increased < Heavy, inside the cap and the budget, and every map passes`, () => {
      const total: Record<EnemyDensity, number> = { sparse: 0, normal: 0, increased: 0, heavy: 0 };
      for (const code of CODES)
        for (const d of ENEMY_DENSITIES) {
          const r = make({ code, size }, d);
          expect(r.ok, `${size} ${d} ${code}: ${r.check.failures.join(' | ')}`).toBe(true);
          const n = foes(r).length;
          total[d] += n;
          expect(n, `${size} ${d} ${code}`).toBeLessThanOrEqual(enemyCapFor(size, 'campaign', d) + 1);
          expect(r.level.floors.reduce((s, f) => s + f.things.length, 0)).toBeLessThanOrEqual(thingBudget(size, 'campaign', d));
        }
      expect(total.sparse).toBeLessThan(total.normal);
      expect(total.normal).toBeLessThan(total.increased);
      expect(total.increased).toBeLessThan(total.heavy);
    }, 240000);

  it('never changes the difficulty or any enemy’s own numbers (health, damage, speed, aggression, sight)', () => {
    for (const d of ENEMY_DENSITIES) {
      const r = make({ code: CODES[0], difficulty: 'hard' }, d);
      expect(r.options.difficulty).toBe('hard');
      for (const t of foes(r)) for (const k of STAT_KEYS) expect(t.props[k], `${d} ${t.type} ${k}`).toBeUndefined();
    }
  }, 60000);

  it('old campaigns and Endless settings read back unchanged (no density written for Normal)', () => {
    expect('enemyDensity' in normalizeSettings({})).toBe(false);
    expect('enemyDensity' in normalizeSettings({ enemyDensity: 'normal' })).toBe(false);
    expect('enemyDensity' in normalizeSettings({ enemyDensity: 'lots' })).toBe(false);
    expect(normalizeSettings({ enemyDensity: 'heavy' }).enemyDensity).toBe('heavy');
    expect('enemyDensity' in normalizeEndless({})).toBe(false);
    expect('enemyDensity' in normalizeEndless({ enemyDensity: 'normal' })).toBe(false);
    expect(normalizeEndless({ enemyDensity: 'sparse' }).enemyDensity).toBe('sparse');
  });
});
