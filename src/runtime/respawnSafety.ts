/**
 * "Prevent resource softlocks" (Game settings → Difficulty; owner checkpoint spec 4.3). A player who reached a
 * checkpoint nearly dead and out of ammunition would come back that way every time: a death loop. With the
 * setting on, coming back after dying (at a checkpoint, or at the start of the map) tops the player up to a
 * small floor:
 *
 *   health   at least RESPAWN_SAFETY.healthShare (50%) of the map's start health
 *   ammo     each weapon the player started the map with, and still has, has at least one weapon pickup's worth of
 *            spare rounds plus one magazine of its kind (a pistol: 12 + 12 = 24 bullets), never above what can be
 *            carried
 *   melee    a knife when the player has no melee weapon
 *
 * It is a floor, never a gift: what the player has above it is untouched, and dying again starts from the
 * checkpoint's own save again, so dying on purpose never builds anything up. Solo campaign play only: deathmatch,
 * team and horde have no checkpoints, and co-op players already come back with the start kit.
 * Projects saved before the setting existed keep their old behavior (off) until it is switched on.
 */
import { AMMO_TYPES, WEAPON_AMMO, WEAPON_PICKUP_AMMO, isMelee } from '../project/rules';
import type { AmmoType, WeaponId } from '../project/types';

export const RESPAWN_SAFETY = {
  /** Health comes back to at least this share of the map's start health. */
  healthShare: 0.5,
  /** Spare rounds of a starting weapon's kind: at least this many weapon pickups' worth… */
  pickups: 1,
  /** …plus this many of its magazines (so a weapon whose pickup gives none still gets a magazine to fire). */
  magazines: 1,
  /** The melee weapon given when the player has none. */
  melee: 'knife' as WeaponId,
} as const;

export interface RespawnKit {
  health: number;
  owned: WeaponId[];
  mags: Record<WeaponId, number>;
  reserve: Record<AmmoType, number>;
}

export interface RespawnRules {
  /** The map's start health (the difficulty's, or what the player brought). */
  startHealth: number;
  /** The weapons the player started the map with. */
  startWeapons: readonly WeaponId[];
  /** A weapon's magazine as the game has it (0 for melee). */
  magazine: (w: WeaponId) => number;
  /** The most spare ammunition of a kind the player can carry now. */
  maxAmmo: (a: AmmoType) => number;
  /** Is this weapon in the game (the knife always is)? */
  exists?: (w: WeaponId) => boolean;
}

/** What topping up changed, for tests and the HUD message (empty: nothing was below the floor). */
export interface RespawnTopUp {
  kit: RespawnKit;
  health: number;
  ammo: Partial<Record<AmmoType, number>>;
  melee: WeaponId | null;
}

/** The kit topped up to the safety floor (a new object; `kit` is not changed). */
export function respawnTopUp(kit: RespawnKit, rules: RespawnRules): RespawnTopUp {
  const out: RespawnKit = { health: kit.health, owned: [...kit.owned], mags: { ...kit.mags }, reserve: { ...kit.reserve } };
  const floorHealth = Math.max(1, Math.ceil(rules.startHealth * RESPAWN_SAFETY.healthShare));
  const health = Math.max(0, floorHealth - out.health);
  out.health = Math.max(out.health, floorHealth);
  // Ammunition: the floor of each kind is the largest any starting weapon of that kind asks for.
  const want = new Map<AmmoType, number>();
  for (const w of rules.startWeapons) {
    if (isMelee(w) || !out.owned.includes(w)) continue;
    const a = WEAPON_AMMO[w];
    if (!a) continue;
    const n = (WEAPON_PICKUP_AMMO[w] ?? 0) * RESPAWN_SAFETY.pickups + Math.max(1, rules.magazine(w)) * RESPAWN_SAFETY.magazines;
    want.set(a, Math.max(want.get(a) ?? 0, n));
  }
  const ammo: Partial<Record<AmmoType, number>> = {};
  for (const a of AMMO_TYPES) {
    const floor = want.get(a);
    if (!floor) continue;
    // What the player has of this kind: spare rounds and the rounds in each owned weapon that uses it.
    const loaded = out.owned.filter((w) => WEAPON_AMMO[w] === a).reduce((n, w) => n + Math.max(0, out.mags[w] ?? 0), 0);
    const have = Math.max(0, out.reserve[a] ?? 0) + loaded;
    if (have >= floor) continue;
    const next = Math.min(rules.maxAmmo(a), Math.max(0, out.reserve[a] ?? 0) + (floor - have));
    if (next > (out.reserve[a] ?? 0)) {
      ammo[a] = next - (out.reserve[a] ?? 0);
      out.reserve[a] = next;
    }
  }
  let melee: WeaponId | null = null;
  if (!out.owned.some((w) => isMelee(w)) && (rules.exists?.(RESPAWN_SAFETY.melee) ?? true)) {
    melee = RESPAWN_SAFETY.melee;
    out.owned.push(melee);
    out.mags[melee] = 0;
  }
  return { kit: out, health, ammo, melee };
}
