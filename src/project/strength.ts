/**
 * Strength presets for each enemy and weapon: Weak, Normal (the built-in numbers) and
 * Strong, so nobody has to tune raw numbers to make a zombie tougher or a pistol
 * hit harder. Numbers that match none of them show as "Custom".
 */
import { DEFAULT_ENEMIES, DEFAULT_WEAPONS, LIMITS, packWeaponSettings } from './rules';
import { getPackWeapon } from '../assets/weaponPacks';
import type { EnemyId, EnemySettings, WeaponId, WeaponSettings } from './types';

export type Strength = 'weak' | 'normal' | 'strong';

export const STRENGTHS: readonly { id: Strength; name: string; tip: string }[] = [
  { id: 'weak', name: 'Weak', tip: 'Easier: less health and damage, a little slower.' },
  { id: 'normal', name: 'Normal', tip: 'The built-in numbers.' },
  { id: 'strong', name: 'Strong', tip: 'Harder: more health and damage, a little faster and sharper-eyed.' },
];

const clamp = (v: number, [lo, hi]: readonly [number, number]) => Math.max(lo, Math.min(hi, v));
const r1 = (v: number) => Math.round(v * 10) / 10;

const ENEMY_SCALE: Record<Strength, { health: number; damage: number; speed: number; aggression: number; sight: number }> = {
  weak: { health: 0.6, damage: 0.6, speed: 0.85, aggression: -20, sight: 0.8 },
  normal: { health: 1, damage: 1, speed: 1, aggression: 0, sight: 1 },
  strong: { health: 1.6, damage: 1.4, speed: 1.15, aggression: 15, sight: 1.25 },
};

const WEAPON_SCALE: Record<Strength, { damage: number; shotsPerSecond: number }> = {
  weak: { damage: 0.7, shotsPerSecond: 0.85 },
  normal: { damage: 1, shotsPerSecond: 1 },
  strong: { damage: 1.4, shotsPerSecond: 1.15 },
};

/** An enemy's numbers at a strength (built from its built-in numbers). */
export function enemyAt(id: EnemyId, strength: Strength): EnemySettings {
  const d = DEFAULT_ENEMIES[id];
  if (strength === 'normal') return { ...d };
  const k = ENEMY_SCALE[strength];
  const L = LIMITS.enemy;
  return {
    health: clamp(Math.round(d.health * k.health), L.health),
    damage: clamp(Math.round(d.damage * k.damage), L.damage),
    speed: clamp(r1(d.speed * k.speed), L.speed),
    aggression: clamp(Math.round(d.aggression + k.aggression), L.aggression),
    sight: clamp(Math.round(d.sight * k.sight), L.sight),
  };
}

/** A weapon's numbers at a strength: damage and rate of fire change; magazine, reload, range and the rest stay as they are. Normal: a pack weapon's own numbers. */
export function weaponAt(id: WeaponId, strength: Strength, now: WeaponSettings): WeaponSettings {
  const pack = getPackWeapon(id);
  const d = pack ? packWeaponSettings(pack) : DEFAULT_WEAPONS[id];
  if (strength === 'normal') return { ...now, damage: d.damage, shotsPerSecond: d.shotsPerSecond };
  const k = WEAPON_SCALE[strength];
  const L = LIMITS.weapon;
  return {
    ...now,
    damage: clamp(Math.round(d.damage * k.damage), L.damage),
    shotsPerSecond: clamp(r1(d.shotsPerSecond * k.shotsPerSecond), L.shotsPerSecond),
  };
}

/** Which strength an enemy's numbers are, or 'custom' when they match none. */
export function enemyStrength(id: EnemyId, s: EnemySettings): Strength | 'custom' {
  for (const { id: k } of STRENGTHS) {
    const p = enemyAt(id, k);
    if (p.health === s.health && p.damage === s.damage && p.speed === s.speed && p.aggression === s.aggression && p.sight === s.sight) return k;
  }
  return 'custom';
}

/** Which strength a weapon's damage and rate of fire are, or 'custom'. */
export function weaponStrength(id: WeaponId, s: WeaponSettings): Strength | 'custom' {
  for (const { id: k } of STRENGTHS) {
    const p = weaponAt(id, k, s);
    if (p.damage === s.damage && p.shotsPerSecond === s.shotsPerSecond) return k;
  }
  return 'custom';
}
