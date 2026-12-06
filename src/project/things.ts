/**
 * Everything that can be placed on a map besides walls and floors: the player
 * start, weapons and pickups. The editor's Weapons and Objects tabs, the map
 * drawing, validation and the game all read this one list.
 */
import type { ThingType } from './types';

export type WeaponId = 'knife' | 'pistol' | 'shotgun' | 'rifle' | 'minigun' | 'rocket';

/** Weapons in slot order: key 1 is the knife, key 6 the rocket launcher. */
export const WEAPON_IDS: readonly WeaponId[] = ['knife', 'pistol', 'shotgun', 'rifle', 'minigun', 'rocket'];

export interface ThingInfo {
  type: ThingType;
  name: string;
  /** Which library tab it is listed in. */
  tab: 'weapons' | 'objects' | null;
  /** World sprite (64 × 64) used in the game and on the map. */
  sprite: string;
  /** One line for the library card and tooltips. */
  hint: string;
  weapon?: WeaponId;
}

export const THINGS: readonly ThingInfo[] = [
  { type: 'player_start', name: 'Player start', tab: null, sprite: '', hint: 'Where the player begins.' },
  { type: 'weapon_knife', name: 'Knife', tab: 'weapons', sprite: 'pickup_knife', weapon: 'knife', hint: 'Close-range stab. Never runs out.' },
  { type: 'weapon_pistol', name: 'Pistol', tab: 'weapons', sprite: 'pickup_pistol', weapon: 'pistol', hint: 'Accurate, 12 shots, quick to reload.' },
  { type: 'weapon_shotgun', name: 'Shotgun', tab: 'weapons', sprite: 'pickup_shotgun', weapon: 'shotgun', hint: 'A spread of pellets. Strong up close.' },
  { type: 'weapon_rifle', name: 'Assault rifle', tab: 'weapons', sprite: 'pickup_rifle', weapon: 'rifle', hint: 'Fully automatic, 30 rounds.' },
  { type: 'weapon_minigun', name: 'Minigun', tab: 'weapons', sprite: 'pickup_minigun', weapon: 'minigun', hint: 'Spins up, then fires very fast.' },
  { type: 'weapon_rocket', name: 'Rocket launcher', tab: 'weapons', sprite: 'pickup_rocket', weapon: 'rocket', hint: 'Slow rockets that explode. Mind the blast.' },
  { type: 'pickup_health', name: 'Health pack', tab: 'objects', sprite: 'pickup_health', hint: 'Gives 25 health, up to 100.' },
  { type: 'pickup_armor', name: 'Armor', tab: 'objects', sprite: 'pickup_armor', hint: 'Sets armor to 100. Armor takes a third of the damage.' },
];

const byType = new Map(THINGS.map((t) => [t.type, t]));

export function thingInfo(type: ThingType): ThingInfo {
  return byType.get(type)!;
}

export function isThingType(v: unknown): v is ThingType {
  return typeof v === 'string' && byType.has(v as ThingType);
}

/** Things the Place Object tool can put down (everything but the player start). */
export const PLACEABLE: readonly ThingInfo[] = THINGS.filter((t) => t.tab !== null);

export function weaponThing(weapon: WeaponId): ThingInfo {
  return THINGS.find((t) => t.weapon === weapon)!;
}
