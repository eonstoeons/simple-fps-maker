/**
 * ERA: weapons that fit the world's era. A campaign set in an old world (stone, bronze or iron age: fantasy, ancient,
 * prehistoric) hands out no firearms, explosives or energy weapons, even on a map whose place belongs to a modern
 * theme (a crypt is a horror place). A black-powder world keeps its early firearms but no explosives or energy
 * weapons. Modern and later worlds are not filtered. What fits is read from the ammunition each weapon uses
 * (no ammunition: a melee weapon, which always fits).
 *
 * Nothing is removed for good: the filter only applies when a campaign asks for an era, and when it would leave a map
 * with no ranged weapon, the era's own theme's ranged weapons are used instead (so balance and progression keep a
 * weapon of every power).
 */
import type { AmmoType } from '../types';
import type { Arm } from './catalog';

/** The eras weapons are filtered for ('modern': nothing is filtered). */
export type ArmsEra = 'old' | 'powder' | 'modern';

const MODERN_ONLY = new Set<string>(['bullets', 'shells', 'heavy', 'rockets', 'grenades', 'cells']);
const POWDER_NOT = new Set<string>(['rockets', 'grenades', 'cells']);

/** Whether a weapon (by its ammunition) belongs in an era. */
export function fitsEra(ammo: AmmoType | string | null | undefined, era: ArmsEra | undefined): boolean {
  if (!era || era === 'modern' || !ammo) return true;
  return era === 'old' ? !MODERN_ONLY.has(ammo) : !POWDER_NOT.has(ammo);
}

/** The world's technology level as a weapons era. */
export function eraOfTech(level: string | undefined): ArmsEra {
  if (level === 'stone' || level === 'bronze' || level === 'iron') return 'old';
  if (level === 'black-powder' || level === 'steam') return 'powder';
  return 'modern';
}

/**
 * A map's weapons for an era: those that fit; if none of them shoots, the fallback's (the world's own theme) that fit
 * are added, so the map still has ranged weapons of rising power.
 */
export function armsForEra(arms: readonly Arm[], era: ArmsEra | undefined, fallback: readonly Arm[] = [], own?: ReadonlySet<string>): Arm[] {
  if (!era || era === 'modern') return [...arms];
  // A world's own theme's weapons belong to its own era (a gothic hell keeps its rockets). A borrowed one (from a place
  // of another theme) must fit the era and shoot ammunition the world's own weapons use: a late-medieval world with
  // no guns of its own gets no sporting rifle from a hunting lodge.
  const ownAmmo = own ? new Set(fallback.filter((a) => own.has(a.id)).map((a) => a.ammo)) : null;
  const borrowedFits = (a: Arm) => fitsEra(a.ammo, era) && (!a.ammo || !ownAmmo || ownAmmo.has(a.ammo));
  const kept = arms.filter((a) => own?.has(a.id) || borrowedFits(a));
  if (kept.some((a) => !!a.ammo)) return kept;
  const add = fallback.filter((a) => (own?.has(a.id) || fitsEra(a.ammo, era)) && !kept.some((b) => b.id === a.id));
  return [...kept, ...add];
}

/** A start loadout for an era: the weapons that fit, else a melee weapon and the first ranged one of the map's arms. */
export function loadoutForEra(loadout: readonly string[], arms: readonly Arm[], era: ArmsEra | undefined): string[] {
  if (!era || era === 'modern') return [...loadout];
  const byId = new Map(arms.map((a) => [a.id, a]));
  const kept = loadout.filter((id) => byId.has(id));
  const out = kept.length ? kept : [];
  if (!out.some((id) => byId.get(id)?.tier === 0 || !byId.get(id)?.ammo)) {
    const melee = arms.find((a) => !a.ammo);
    if (melee) out.unshift(melee.id);
  }
  if (!out.some((id) => !!byId.get(id)?.ammo)) {
    const shoots = [...arms].filter((a) => !!a.ammo).sort((a, b) => a.tier - b.tier)[0];
    if (shoots) out.push(shoots.id);
  }
  return out;
}
