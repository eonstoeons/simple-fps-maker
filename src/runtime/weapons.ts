/**
 * The weapons and how each one behaves. Damage, fire rate, magazine,
 * reload time and range come from the project's Game settings (weaponDefs in
 * game.ts applies them over these); the rest (spread, pellets, rockets) is fixed.
 * Spare ammunition is shared by type (bullets, shells, rockets): see rules.ts.
 */
import type { WeaponId } from '../project/things';
import type { ArcherySettings } from '../project/types';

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
  /**
   * Shots that fly instead of hitting at once: rockets (explode on impact),
   * grenades (arc, bounce, explode after a moment or on hitting someone) and
   * plasma bolts (no blast; `radius` 0), and arrows and crossbow bolts
   * (quarrels: they drop in flight, can pierce and can be picked up again).
   */
  projectile?: { speed: number; radius: number; kind?: 'rocket' | 'grenade' | 'plasma' | 'arrow' | 'quarrel' };
  /** Bows and crossbows: the creator's settings for how they shoot (from Game settings). */
  archery?: ArcherySettings;
  /** A sniper scope: aiming looks through it, this many times closer. */
  scope?: number;
  /** Aiming down the sights is possible (it has an aim picture, or a scope). */
  aims?: boolean;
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
    projectile: { speed: 13, radius: 1.8 }, frames: [['fire1', 0.1], ['fire2', 0.2]], flash: 1.2, aims: true,
  },
  axe: {
    id: 'axe', name: 'Fire axe', slot: 1, rate: 0.75, magazine: 0, reload: 0, pellets: 1, spread: 0, range: 1.5, damage: 55,
    frames: [['fire1', 0.12], ['fire2', 0.1], ['fire3', 0.2]], flash: 0, viewScale: 0.85,
  },
  magnum: {
    id: 'magnum', name: 'Magnum revolver', slot: 2, rate: 0.6, magazine: 6, reload: 1.9, pellets: 1, spread: 0.006, range: 50, damage: 45,
    frames: [['fire1', 0.07], ['fire2', 0.22]], flash: 0.9, aims: true, viewScale: 0.78,
  },
  double: {
    id: 'double', name: 'Double-barrel shotgun', slot: 3, rate: 1.4, magazine: 2, reload: 1.6, pellets: 16, spread: 0.12, range: 20, damage: 9,
    frames: [['fire1', 0.08], ['fire2', 0.3], ['fire3', 0.4]], flash: 1.3, aims: true,
  },
  smg: {
    id: 'smg', name: 'Submachine gun', slot: 4, rate: 0.075, magazine: 40, reload: 1.4, pellets: 1, spread: 0.045, range: 30, damage: 8,
    frames: [['fire1', 0.035], ['fire2', 0.035]], flash: 0.6, aims: true,
  },
  grenade: {
    id: 'grenade', name: 'Grenade launcher', slot: 6, rate: 0.75, magazine: 6, reload: 2.2, pellets: 1, spread: 0, range: 40, damage: 80,
    projectile: { speed: 11, radius: 2.2, kind: 'grenade' }, frames: [['fire1', 0.1], ['fire2', 0.22]], flash: 0.6, aims: true,
  },
  sniper: {
    id: 'sniper', name: 'Sniper rifle', slot: 7, rate: 1.3, magazine: 5, reload: 2.4, pellets: 1, spread: 0.035, range: 120, damage: 110,
    frames: [['fire1', 0.07], ['fire2', 0.25], ['fire3', 0.45]], flash: 1.1, scope: 4, aims: true,
  },
  plasma: {
    id: 'plasma', name: 'Plasma rifle', slot: 8, rate: 0.11, magazine: 50, reload: 2, pellets: 1, spread: 0.02, range: 60, damage: 16,
    projectile: { speed: 26, radius: 0, kind: 'plasma' }, frames: [['fire1', 0.05], ['fire2', 0.05]], flash: 0.6, aims: true,
  },
  shortbow: {
    id: 'shortbow', name: 'Shortbow', slot: 9, rate: 0.625, magazine: 1, reload: 0.3, pellets: 1, spread: 0.0175, range: 60, damage: 35,
    projectile: { speed: 30, radius: 0, kind: 'arrow' }, frames: [['fire1', 0.16], ['idle', 0.05]], flash: 0, aims: true,
  },
  longbow: {
    id: 'longbow', name: 'Longbow', slot: 9, rate: 1.111, magazine: 1, reload: 0.45, pellets: 1, spread: 0.0105, range: 90, damage: 70,
    projectile: { speed: 42, radius: 0, kind: 'arrow' }, frames: [['fire1', 0.16], ['idle', 0.05]], flash: 0, aims: true,
  },
  recurve: {
    id: 'recurve', name: 'Recurve bow', slot: 9, rate: 0.833, magazine: 1, reload: 0.35, pellets: 1, spread: 0.014, range: 75, damage: 50,
    projectile: { speed: 38, radius: 0, kind: 'arrow' }, frames: [['fire1', 0.16], ['idle', 0.05]], flash: 0, aims: true,
  },
  compound: {
    id: 'compound', name: 'Compound bow', slot: 9, rate: 0.769, magazine: 1, reload: 0.35, pellets: 1, spread: 0.007, range: 90, damage: 60,
    projectile: { speed: 50, radius: 0, kind: 'arrow' }, frames: [['fire1', 0.16], ['idle', 0.05]], flash: 0, aims: true,
  },
  huntbow: {
    id: 'huntbow', name: 'Hunting bow', slot: 9, rate: 0.909, magazine: 1, reload: 0.4, pellets: 1, spread: 0.0122, range: 80, damage: 55,
    projectile: { speed: 40, radius: 0, kind: 'arrow' }, frames: [['fire1', 0.16], ['idle', 0.05]], flash: 0, aims: true,
  },
  fantasybow: {
    id: 'fantasybow', name: 'Fantasy bow', slot: 9, rate: 0.667, magazine: 1, reload: 0.3, pellets: 1, spread: 0.0087, range: 90, damage: 50,
    projectile: { speed: 48, radius: 0, kind: 'arrow' }, frames: [['fire1', 0.16], ['idle', 0.05]], flash: 0, aims: true,
  },
  crudebow: {
    id: 'crudebow', name: 'Improvised bow', slot: 9, rate: 0.833, magazine: 1, reload: 0.5, pellets: 1, spread: 0.0314, range: 45, damage: 30,
    projectile: { speed: 26, radius: 0, kind: 'arrow' }, frames: [['fire1', 0.16], ['idle', 0.05]], flash: 0, aims: true,
  },
  crossbow: {
    id: 'crossbow', name: 'Crossbow', slot: 10, rate: 1.0, magazine: 1, reload: 1.8, pellets: 1, spread: 0.007, range: 90, damage: 75,
    projectile: { speed: 55, radius: 0, kind: 'quarrel' }, frames: [['fire1', 0.14]], flash: 0, aims: true,
  },
  heavyxbow: {
    id: 'heavyxbow', name: 'Heavy crossbow', slot: 10, rate: 1.25, magazine: 1, reload: 3.2, pellets: 1, spread: 0.0052, range: 110, damage: 130,
    projectile: { speed: 60, radius: 0, kind: 'quarrel' }, frames: [['fire1', 0.14]], flash: 0, aims: true,
  },
  repeater: {
    id: 'repeater', name: 'Repeating crossbow', slot: 10, rate: 0.333, magazine: 8, reload: 2.6, pellets: 1, spread: 0.0209, range: 60, damage: 35,
    projectile: { speed: 45, radius: 0, kind: 'quarrel' }, frames: [['fire1', 0.14]], flash: 0, aims: true,
  },
  handxbow: {
    id: 'handxbow', name: 'Compact crossbow', slot: 10, rate: 0.625, magazine: 1, reload: 1.1, pellets: 1, spread: 0.0157, range: 50, damage: 40,
    projectile: { speed: 40, radius: 0, kind: 'quarrel' }, frames: [['fire1', 0.14]], flash: 0, aims: true,
  },
  medievalxbow: {
    id: 'medievalxbow', name: 'Medieval crossbow', slot: 10, rate: 1.111, magazine: 1, reload: 2.6, pellets: 1, spread: 0.0087, range: 100, damage: 90,
    projectile: { speed: 52, radius: 0, kind: 'quarrel' }, frames: [['fire1', 0.14]], flash: 0, aims: true,
  },
  huntxbow: {
    id: 'huntxbow', name: 'Hunting crossbow', slot: 10, rate: 1.0, magazine: 1, reload: 2, pellets: 1, spread: 0.0044, range: 120, damage: 85,
    projectile: { speed: 65, radius: 0, kind: 'quarrel' }, frames: [['fire1', 0.14]], flash: 0, aims: true, scope: 3,
  },
  fantasyxbow: {
    id: 'fantasyxbow', name: 'Fantasy crossbow', slot: 10, rate: 0.714, magazine: 3, reload: 1.8, pellets: 1, spread: 0.0052, range: 110, damage: 70,
    projectile: { speed: 70, radius: 0, kind: 'quarrel' }, frames: [['fire1', 0.14]], flash: 0, aims: true,
  },
  crudexbow: {
    id: 'crudexbow', name: 'Improvised crossbow', slot: 10, rate: 1.25, magazine: 1, reload: 2.4, pellets: 1, spread: 0.0244, range: 60, damage: 55,
    projectile: { speed: 38, radius: 0, kind: 'quarrel' }, frames: [['fire1', 0.14]], flash: 0, aims: true,
  },
};
for (const w of ['pistol', 'shotgun', 'rifle'] as const) WEAPONS[w].aims = true;

/** Seconds to lower one weapon and raise the next. */
export const SWITCH_TIME = 0.16;
