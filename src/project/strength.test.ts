import { describe, expect, it } from 'vitest';
import { DEFAULT_ENEMIES, DEFAULT_WEAPONS, packWeaponSettings } from './rules';
import { PACK_WEAPON_LIST } from '../assets/weaponPacks';
import { enemyAt, enemyStrength, weaponAt, weaponStrength } from './strength';
import type { EnemyId, WeaponId } from './types';

const ENEMIES = Object.keys(DEFAULT_ENEMIES) as EnemyId[];
const WEAPONS = Object.keys(DEFAULT_WEAPONS) as WeaponId[];

describe('strength presets', () => {
  it('Normal is exactly the built-in numbers, so a new game shows Normal everywhere', () => {
    for (const e of ENEMIES) {
      expect(enemyAt(e, 'normal')).toEqual(DEFAULT_ENEMIES[e]);
      expect(enemyStrength(e, DEFAULT_ENEMIES[e])).toBe('normal');
    }
    for (const w of WEAPONS) expect(weaponStrength(w, DEFAULT_WEAPONS[w])).toBe('normal');
  });

  it('Weak is weaker and Strong is stronger, and each is recognised again', () => {
    for (const e of ENEMIES) {
      const weak = enemyAt(e, 'weak');
      const strong = enemyAt(e, 'strong');
      expect(weak.health).toBeLessThan(DEFAULT_ENEMIES[e].health);
      expect(strong.health).toBeGreaterThan(DEFAULT_ENEMIES[e].health);
      expect(strong.speed).toBeGreaterThanOrEqual(DEFAULT_ENEMIES[e].speed);
      expect(enemyStrength(e, weak)).toBe('weak');
      expect(enemyStrength(e, strong)).toBe('strong');
    }
    for (const w of WEAPONS) {
      const now = DEFAULT_WEAPONS[w];
      const strong = weaponAt(w, 'strong', now);
      if (now.damage > 0) expect(strong.damage).toBeGreaterThan(now.damage);
      expect(strong.magazine).toBe(now.magazine);
      expect(weaponStrength(w, strong)).toBe(now.damage > 0 ? 'strong' : 'normal');
      expect(weaponStrength(w, weaponAt(w, 'weak', now))).toBe(now.damage > 1 ? 'weak' : expect.any(String));
    }
  });

  it('numbers changed by hand show as Custom', () => {
    expect(enemyStrength('zombie', { ...DEFAULT_ENEMIES.zombie, health: 61 })).toBe('custom');
    expect(weaponStrength('pistol', { ...DEFAULT_WEAPONS.pistol, damage: DEFAULT_WEAPONS.pistol.damage + 3 })).toBe('custom');
    // A weapon's magazine or reload does not make it Custom: only damage and rate of fire count.
    expect(weaponStrength('pistol', { ...DEFAULT_WEAPONS.pistol, magazine: 99 })).toBe('normal');
  });

  it("a library weapon's Normal is its own pack numbers, and Strong is stronger than them", () => {
    for (const p of PACK_WEAPON_LIST.slice(0, 40)) {
      const own = packWeaponSettings(p);
      const id = p.id as WeaponId;
      expect(weaponAt(id, 'normal', own), p.id).toEqual(own);
      expect(weaponStrength(id, own), p.id).toBe('normal');
      expect(weaponAt(id, 'strong', own).damage, p.id).toBeGreaterThanOrEqual(own.damage);
    }
  });
});
