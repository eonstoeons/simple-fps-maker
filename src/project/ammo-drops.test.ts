/**
 * ADROP (owner, 2026-12-11): "Enemies that drop ammo", a difficulty rule. Projects saved before it get each
 * difficulty's default (the owner asked for it in every game); a number out of range is held to 0..100.
 */
import { describe, expect, it } from 'vitest';
import { DEFAULT_DIFFICULTY_LEVELS, normalizeRules } from './rules';

describe('ADROP: the difficulty rule', () => {
  it('has a default on each difficulty, more on the easier ones', () => {
    expect([DEFAULT_DIFFICULTY_LEVELS.easy, DEFAULT_DIFFICULTY_LEVELS.medium, DEFAULT_DIFFICULTY_LEVELS.hard, DEFAULT_DIFFICULTY_LEVELS.insane].map((l) => l.enemyAmmoDrops)).toEqual([
      35, 25, 20, 15,
    ]);
  });

  it('a project saved before it gets the defaults; its other numbers are kept; out of range is held to 0..100', () => {
    const old = { difficulty: { default: 'hard', levels: { medium: { ammoPickups: 120 }, hard: { enemyAmmoDrops: 150 }, insane: { enemyAmmoDrops: -5 } } } };
    const r = normalizeRules(old as Record<string, unknown>);
    expect(r.difficulty.levels.easy.enemyAmmoDrops).toBe(35);
    expect([r.difficulty.levels.medium.enemyAmmoDrops, r.difficulty.levels.medium.ammoPickups]).toEqual([25, 120]);
    expect(r.difficulty.levels.hard.enemyAmmoDrops).toBe(100);
    expect(r.difficulty.levels.insane.enemyAmmoDrops).toBe(0);
  });
});
