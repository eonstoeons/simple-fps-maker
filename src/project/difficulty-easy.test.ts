/**
 * The owner: "make easy difficulty a lot easier, I took like two hits and died at least in campaign, somewhere in the
 * middle health-wise for horde, and keep deathmatch the same".
 */
import { describe, expect, it } from 'vitest';
import { DEFAULT_DIFFICULTY_LEVELS, DIFFICULTIES, defaultRules, enemyStats, normalizeRules, settingsForMode } from './rules';
import { defaultSettings } from './defaults';
import { CREATURE_LIST } from '../assets/library';

const settings = () => defaultSettings('', 'map1');

describe('a much easier Easy', () => {
  it('Easy enemies hit for under a third of Medium and attack less often', () => {
    const s = settings();
    const easy = enemyStats(s, 'demon', null, 'easy');
    const medium = enemyStats(s, 'demon', null, 'medium');
    expect(easy.damage / medium.damage).toBeLessThanOrEqual(0.35);
    expect(easy.aggression).toBeLessThan(medium.aggression * 0.6);
  });

  it('no enemy hit on Easy takes much more than 15% of a full 100 health; about 7 hits from the strongest', () => {
    const s = settings();
    // A hit deals 60–120% of the enemy's damage (melee 80–120%). The strongest creature that attacks on its own.
    const strongest = CREATURE_LIST.filter((c) => c.temper === 'hostile').sort((a, b) => b.stats.damage - a.stats.damage)[0];
    const d = enemyStats(s, strongest.id, null, 'easy').damage;
    expect(d * 1.2, strongest.id).toBeLessThanOrEqual(18);
    expect(100 / d, strongest.id).toBeGreaterThanOrEqual(6.5);
    // The classic enemies: far more.
    for (const id of ['soldier', 'zombie', 'demon', 'bloater'] as const) expect(100 / enemyStats(s, id, null, 'easy').damage, id).toBeGreaterThanOrEqual(15);
  });

  it('horde is in the middle; deathmatch and team keep their old numbers; the campaign and co-op use Easy as set', () => {
    const s = settings();
    expect(settingsForMode(s, 'single')).toBe(s);
    expect(settingsForMode(s, 'coop')).toBe(s);
    const horde = settingsForMode(s, 'horde').difficulty.levels.easy;
    expect(horde.enemyDamage).toBeGreaterThan(s.difficulty.levels.easy.enemyDamage);
    expect(horde.enemyDamage).toBeLessThan(s.difficulty.levels.medium.enemyDamage * 0.65);
    expect(horde.enemyDamage).toBe(55);
    for (const mode of ['deathmatch', 'team']) {
      const easy = settingsForMode(s, mode).difficulty.levels.easy;
      expect([easy.enemyDamage, easy.enemyAggression], mode).toEqual([60, 70]);
      // Players' own damage and pickups: unchanged.
      expect({ ...easy, enemyDamage: 0, enemyAggression: 0 }).toEqual({ ...s.difficulty.levels.easy, enemyDamage: 0, enemyAggression: 0 });
    }
    // Medium, Hard and Insane are the same in every mode.
    for (const mode of ['single', 'coop', 'horde', 'deathmatch', 'team'])
      for (const d of DIFFICULTIES.filter((x) => x !== 'easy')) expect(settingsForMode(s, mode).difficulty.levels[d]).toEqual(s.difficulty.levels[d]);
    // A creator's own Easy is kept in deathmatch.
    const own = { ...s, difficulty: { ...s.difficulty, levels: { ...s.difficulty.levels, easy: { ...s.difficulty.levels.easy, enemyDamage: 45 } } } };
    expect(settingsForMode(own, 'deathmatch').difficulty.levels.easy.enemyDamage).toBe(45);
  });

  it('projects saved with the old built-in Easy get the new one; an Easy the creator changed is kept', () => {
    const old = {
      ...DEFAULT_DIFFICULTY_LEVELS.easy,
      description: 'For exploring. Enemies are weaker and slower, and supplies are generous.',
      enemyDamage: 60,
      enemyAggression: 70,
    };
    const up = normalizeRules({ difficulty: { levels: { easy: old } } }).difficulty.levels.easy;
    expect(up).toEqual(defaultRules().difficulty.levels.easy);
    const custom = normalizeRules({ difficulty: { levels: { easy: { ...old, enemyDamage: 50 } } } }).difficulty.levels.easy;
    expect([custom.enemyDamage, custom.enemyAggression, custom.description]).toEqual([50, 70, old.description]);
    // Set on purpose after the change (the description is the new one): kept.
    const again = normalizeRules({ difficulty: { levels: { easy: { ...defaultRules().difficulty.levels.easy, enemyDamage: 60, enemyAggression: 70 } } } });
    expect(again.difficulty.levels.easy.enemyDamage).toBe(60);
  });
});
