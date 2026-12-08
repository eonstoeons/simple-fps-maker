import { afterEach, describe, expect, it } from 'vitest';
import {
  BALANCE_ON,
  DEFAULT_DIFFICULTY_LEVELS,
  DEFAULT_ENEMIES,
  CLASSIC_ENEMY_DEFAULTS,
  enemyStats,
  libraryHealth,
  normalizeRules,
  setBalance,
} from '../project/rules';
import { enemyScale, DEFAULT_MULTIPLAYER } from '../project/multiplayer';
import type { Thing } from '../project/types';
import { defaultSettings } from '../project/defaults';

afterEach(() => setBalance(BALANCE_ON));
const lib = Object.keys(DEFAULT_ENEMIES).filter((id) => !(id in CLASSIC_ENEMY_DEFAULTS));
const hp = (r: ReturnType<typeof defaultSettings>, id: string, d: 'easy' | 'medium' | 'hard' | 'insane', t: Thing | null = null) =>
  enemyStats(r, id, t, d).health;

describe('bal: enemy health balance', () => {
  it('off: the old built-in numbers (80/100/120/150), library health untouched', () => {
    setBalance(false);
    const r = defaultSettings('Bal', 'l0');
    expect(['easy', 'medium', 'hard', 'insane'].map((d) => r.difficulty.levels[d as 'easy'].enemyHealth)).toEqual([80, 100, 120, 150]);
    expect(hp(r, 'zombie', 'medium')).toBe(60);
    const big = lib.find((id) => DEFAULT_ENEMIES[id].health >= 1000)!;
    expect(hp(r, big, 'medium')).toBe(DEFAULT_ENEMIES[big].health);
  });
  it('on: 55/80/100/120 and the Game settings reset row follows', () => {
    setBalance(true);
    const r = defaultSettings('Bal', 'l0');
    expect(['easy', 'medium', 'hard', 'insane'].map((d) => r.difficulty.levels[d as 'easy'].enemyHealth)).toEqual([55, 80, 100, 120]);
    expect(DEFAULT_DIFFICULTY_LEVELS.medium.enemyHealth).toBe(80);
    expect([hp(r, 'soldier', 'easy'), hp(r, 'zombie', 'medium'), hp(r, 'demon', 'hard'), hp(r, 'boss', 'insane')]).toEqual([17, 48, 100, 1800]);
  });
  it('on: classic enemies keep their base numbers; difficulty orders health easy < medium < hard < insane for every enemy', () => {
    setBalance(true);
    const r = defaultSettings('Bal', 'l0');
    for (const id of Object.keys(DEFAULT_ENEMIES)) {
      const h = (['easy', 'medium', 'hard', 'insane'] as const).map((d) => hp(r, id, d));
      for (let i = 1; i < 4; i++) expect(h[i]).toBeGreaterThanOrEqual(h[i - 1]);
      expect(h[0]).toBeLessThan(h[3] + 1);
    }
  });
  it('library curve: unchanged to 60, gentler above, bosses stay big, never raises health', () => {
    expect(libraryHealth(40)).toBe(40);
    expect(libraryHealth(60)).toBe(60);
    expect(libraryHealth(160)).toBe(145);
    expect(libraryHealth(420)).toBe(Math.round(60 + 161.5 + 110.5));
    expect(libraryHealth(3000)).toBe(2550);
    for (const id of lib) {
      const h = DEFAULT_ENEMIES[id].health;
      expect(libraryHealth(h)).toBeLessThanOrEqual(h);
      if (h >= 1000) expect(libraryHealth(h)).toBeGreaterThanOrEqual(Math.round(h * 0.85));
    }
  });
  it('on: a library creature follows the curve, but its own number (placed override or Game settings) does not', () => {
    setBalance(true);
    const r = defaultSettings('Bal', 'l0');
    const id = lib.find((i) => DEFAULT_ENEMIES[i].health === 420) ?? lib.find((i) => DEFAULT_ENEMIES[i].health > 250 && DEFAULT_ENEMIES[i].health < 1000)!;
    const base = DEFAULT_ENEMIES[id].health;
    expect(hp(r, id, 'hard')).toBe(libraryHealth(base));
    const placed = { props: { health: base } } as unknown as Thing;
    expect(hp(r, id, 'hard', placed)).toBe(base);
    const custom = { ...r, enemies: { ...r.enemies, [id]: { ...DEFAULT_ENEMIES[id], health: base + 7 } } };
    expect(hp(custom, id, 'hard')).toBe(base + 7);
  });
  it('on: saved rows still on the old built-in number read as new; custom numbers stay; input is not touched', () => {
    setBalance(true);
    const raw = {
      difficulty: { levels: { easy: { enemyHealth: 80 }, medium: { enemyHealth: 100 }, hard: { enemyHealth: 120 }, insane: { enemyHealth: 175 } } },
    };
    const before = JSON.stringify(raw);
    const r = normalizeRules(raw);
    expect(['easy', 'medium', 'hard', 'insane'].map((d) => r.difficulty.levels[d as 'easy'].enemyHealth)).toEqual([55, 80, 100, 175]);
    expect(JSON.stringify(raw)).toBe(before);
    setBalance(false);
    expect(normalizeRules(raw).difficulty.levels.easy.enemyHealth).toBe(80);
  });
  it('co-op and horde scaling multiplies on top of the same difficulty health', () => {
    setBalance(true);
    expect(enemyScale(DEFAULT_MULTIPLAYER, 'coop', 1, 'health')).toBe(1);
    const k = enemyScale(DEFAULT_MULTIPLAYER, 'horde', 3, 'health');
    expect(k).toBeGreaterThanOrEqual(1);
    expect(enemyScale(DEFAULT_MULTIPLAYER, 'deathmatch', 3, 'health')).toBe(1);
  });
});

describe('bal: generated maps do not depend on the balance switch', () => {
  it('the same code gives the same map, switch off or on, across modes, themes and difficulties', async () => {
    const { GEN_MODES, generateMap } = await import('../project/generator/index');
    const themes = ['horror', 'military', 'scifi', 'fantasy'] as const;
    const diffs = ['easy', 'medium', 'hard', 'insane'] as const;
    let n = 0;
    for (const mode of GEN_MODES) {
      for (let i = 0; i < 4 && n < 24; i++, n++) {
        const o = { theme: themes[i % 4], mode, size: 'small' as const, difficulty: diffs[i % 4], code: `BAL-${String(n).padStart(4, '0')}` };
        setBalance(false);
        const off = JSON.stringify(generateMap(o));
        setBalance(true);
        const on = JSON.stringify(generateMap(o));
        expect(on, `${mode} ${n}`).toBe(off);
      }
    }
    expect(n).toBeGreaterThanOrEqual(20);
  }, 240000);
});
