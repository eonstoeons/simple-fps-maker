/**
 * The six weapons and how each one behaves. Damage, fire rate, magazine,
 * reload time and range come from the project's Game settings (weaponDefs in
 * game.ts applies them over these); the rest (spread, pellets, rockets) is fixed.
 * Spare ammunition is shared by type (bullets, shells, rockets): see rules.ts.
 */
import type { WeaponId } from '../project/things';

export interface WeaponDef {
  id: WeaponId;
  name: string;
  /** Number key that selects it. */
  slot: number;
  /** Seconds between shots. Holding fire keeps shooting at this rate. */
  rate: number;
  /** Rounds per magazine; 0 means it needs no ammunition (the knife). */
  magazine: number;
  /** Seconds to reload. */
  reload: number;
  pellets: number;
  /** Random spread of each pellet, in radians. */
  spread: number;
  /** How far a shot reaches, in map units. */
  range: number;
  /** Damage per pellet. */
  damage: number;
  /** Rockets fly instead of hitting at once. */
  projectile?: { speed: number; radius: number };
  /** Seconds the barrels need to spin before the first shot. */
  spinUp?: number;
  /** Firing animation: picture names and how long each shows, after which it is back to idle. */
  frames: readonly [string, number][];
  /** How much the muzzle flash lights up the room (0 = none). */
  flash: number;
  /** Size of the weapon picture on screen (1 = as drawn). */
  viewScale?: number;
}

export const WEAPONS: Record<WeaponId, WeaponDef> = {
  knife: {
    id: 'knife', name: 'Knife', slot: 1, rate: 0.42, magazine: 0, reload: 0, pellets: 1, spread: 0, range: 1.25, damage: 25,
    frames: [['fire1', 0.07], ['fire2', 0.14], ['fire1', 0.08]], flash: 0, viewScale: 0.92,
  },
  pistol: {
    id: 'pistol', name: 'Pistol', slot: 2, rate: 0.3, magazine: 12, reload: 1.1, pellets: 1, spread: 0.012, range: 40, damage: 14,
    frames: [['fire1', 0.06], ['fire2', 0.08]], flash: 0.7, viewScale: 0.74,
  },
  shotgun: {
    id: 'shotgun', name: 'Shotgun', slot: 3, rate: 0.95, magazine: 8, reload: 1.8, pellets: 7, spread: 0.085, range: 24, damage: 9,
    frames: [['fire1', 0.08], ['fire2', 0.26], ['fire3', 0.26]], flash: 1,
  },
  rifle: {
    id: 'rifle', name: 'Assault rifle', slot: 4, rate: 0.1, magazine: 30, reload: 1.6, pellets: 1, spread: 0.03, range: 40, damage: 11,
    frames: [['fire1', 0.045], ['fire2', 0.045]], flash: 0.7,
  },
  minigun: {
    id: 'minigun', name: 'Minigun', slot: 5, rate: 0.055, magazine: 120, reload: 2.6, pellets: 1, spread: 0.05, range: 36, damage: 9,
    spinUp: 0.4, frames: [['fire1', 0.028], ['fire2', 0.027]], flash: 0.8,
  },
  rocket: {
    id: 'rocket', name: 'Rocket launcher', slot: 6, rate: 1.0, magazine: 1, reload: 1.2, pellets: 1, spread: 0, range: 60, damage: 90,
    projectile: { speed: 13, radius: 1.8 }, frames: [['fire1', 0.1], ['fire2', 0.2]], flash: 1.2,
  },
};

/** Seconds to lower one weapon and raise the next. */
export const SWITCH_TIME = 0.16;
