/**
 * Everything that can be placed on a map besides walls and floors: the player
 * start, weapons, pickups, keys, enemies, switches, the level exit and
 * decorations. The editor's library tabs, the map drawing, validation and the
 * game all read this one list.
 */
import { POWERS } from './powers';
import { ENEMY_IDS, WEAPON_IDS } from './rules';
import type { AmmoType, EnemyId, KeyColor, ThingType, WeaponId } from './types';

export type { EnemyId, WeaponId } from './types';
export { ENEMY_IDS, WEAPON_IDS };

export type LibraryTab = 'weapons' | 'objects' | 'powerups' | 'enemies' | 'decorations' | 'story' | 'multiplayer';

export interface ThingInfo {
  type: ThingType;
  name: string;
  /** Which library tab it is listed in (null: placed with its own tool). */
  tab: LibraryTab | null;
  /** World sprite (64 × 64) used in the game and on the map. */
  sprite: string;
  /** One line for the library card and tooltips. */
  hint: string;
  weapon?: WeaponId;
  enemy?: EnemyId;
  ammo?: AmmoType;
  key?: KeyColor;
  /** Hangs on a wall: it goes in an open cell next to a wall and faces it. */
  wall?: boolean;
  /** Its angle matters (enemies face a direction). */
  facing?: boolean;
}

/** Advanced mode: where players start in each multiplayer mode, and where horde enemies come in. Not seen in the game. */
export const MARKERS: readonly ThingInfo[] = [
  {
    type: 'start_dm',
    name: 'Deathmatch start',
    tab: 'multiplayer',
    sprite: '',
    facing: true,
    hint: 'Where players come in, and come back after dying, in deathmatch. Place several, far apart.',
  },
  { type: 'start_red', name: 'Red team start', tab: 'multiplayer', sprite: '', facing: true, hint: 'Where the red team starts in team deathmatch.' },
  { type: 'start_blue', name: 'Blue team start', tab: 'multiplayer', sprite: '', facing: true, hint: 'Where the blue team starts in team deathmatch.' },
  {
    type: 'start_coop',
    name: 'Co-op start',
    tab: 'multiplayer',
    sprite: '',
    facing: true,
    hint: 'Where the other players start in co-op and horde. The first player uses the player start.',
  },
  { type: 'horde_spawn', name: 'Horde entry', tab: 'multiplayer', sprite: '', hint: 'Where horde enemies come in. Place several, out of sight.' },
];
export const THINGS: readonly ThingInfo[] = [
  { type: 'player_start', name: 'Player start', tab: null, sprite: '', hint: 'Where the player begins.', facing: true },
  { type: 'weapon_knife', name: 'Knife', tab: 'weapons', sprite: 'pickup_knife', weapon: 'knife', hint: 'Close-range stab. Never runs out.' },
  {
    type: 'weapon_pistol',
    name: 'Pistol',
    tab: 'weapons',
    sprite: 'pickup_pistol',
    weapon: 'pistol',
    hint: 'Accurate, 12 shots, quick to reload. Uses bullets.',
  },
  {
    type: 'weapon_shotgun',
    name: 'Shotgun',
    tab: 'weapons',
    sprite: 'pickup_shotgun',
    weapon: 'shotgun',
    hint: 'A spread of pellets. Strong up close. Uses shells.',
  },
  { type: 'weapon_rifle', name: 'Assault rifle', tab: 'weapons', sprite: 'pickup_rifle', weapon: 'rifle', hint: 'Fully automatic, 30 rounds. Uses bullets.' },
  {
    type: 'weapon_minigun',
    name: 'Minigun',
    tab: 'weapons',
    sprite: 'pickup_minigun',
    weapon: 'minigun',
    hint: 'Spins up, then fires very fast. Uses bullets.',
  },
  {
    type: 'weapon_rocket',
    name: 'Rocket launcher',
    tab: 'weapons',
    sprite: 'pickup_rocket',
    weapon: 'rocket',
    hint: 'Slow rockets that explode. Mind the blast. Uses rockets.',
  },
  {
    type: 'enemy_soldier',
    name: 'Soldier',
    tab: 'enemies',
    sprite: 'enemy_soldier',
    enemy: 'soldier',
    facing: true,
    hint: 'Fires short bursts from a distance. Drops bullets.',
  },
  { type: 'enemy_zombie', name: 'Zombie', tab: 'enemies', sprite: 'enemy_zombie', enemy: 'zombie', facing: true, hint: 'Slow and tough. Hits hard up close.' },
  {
    type: 'enemy_demon',
    name: 'Fire demon',
    tab: 'enemies',
    sprite: 'enemy_demon',
    enemy: 'demon',
    facing: true,
    hint: 'Throws fireballs you can dodge, and claws up close.',
  },
  {
    type: 'enemy_skitter',
    name: 'Skitter',
    tab: 'enemies',
    sprite: 'enemy_skitter',
    enemy: 'skitter',
    facing: true,
    hint: 'Fast and fragile. Leaps at the player.',
  },
  {
    type: 'enemy_boss',
    name: 'Warlord (boss)',
    tab: 'enemies',
    sprite: 'enemy_boss',
    enemy: 'boss',
    facing: true,
    hint: 'A huge boss. Fires volleys of rockets and stomps up close. Shows a health bar.',
  },
  { type: 'pickup_health', name: 'Health pack', tab: 'objects', sprite: 'pickup_health', hint: 'Gives 25 health, up to 100.' },
  { type: 'pickup_armor', name: 'Armor', tab: 'objects', sprite: 'pickup_armor', hint: 'Sets armor to 100. Armor takes a third of the damage.' },
  {
    type: 'ammo_bullets',
    name: 'Bullets',
    tab: 'objects',
    sprite: 'ammo_bullets',
    ammo: 'bullets',
    hint: '30 bullets, for the pistol, assault rifle and minigun.',
  },
  { type: 'ammo_shells', name: 'Shells', tab: 'objects', sprite: 'ammo_shells', ammo: 'shells', hint: '8 shells, for the shotgun.' },
  { type: 'ammo_rockets', name: 'Rockets', tab: 'objects', sprite: 'ammo_rockets', ammo: 'rockets', hint: '3 rockets, for the rocket launcher.' },
  { type: 'key_red', name: 'Red key', tab: 'objects', sprite: 'key_red', key: 'red', hint: 'Opens doors locked with the red key.' },
  { type: 'key_blue', name: 'Blue key', tab: 'objects', sprite: 'key_blue', key: 'blue', hint: 'Opens doors locked with the blue key.' },
  { type: 'key_yellow', name: 'Yellow key', tab: 'objects', sprite: 'key_yellow', key: 'yellow', hint: 'Opens doors locked with the yellow key.' },
  {
    type: 'switch',
    name: 'Switch',
    tab: 'objects',
    sprite: 'wall_switch_off',
    wall: true,
    hint: 'Goes on a wall. Flip it to open its doors and keep them open; flip it back to close them.',
  },
  {
    type: 'button',
    name: 'Button',
    tab: 'objects',
    sprite: 'wall_button_off',
    wall: true,
    hint: 'Goes on a wall. Press it to open its doors for a few seconds.',
  },
  { type: 'exit', name: 'Level exit', tab: 'objects', sprite: 'floor_exit', hint: 'Walking onto it finishes the map.' },
  {
    type: 'barrel',
    name: 'Exploding barrel',
    tab: 'objects',
    sprite: 'barrel',
    hint: 'Shoot it and it explodes, hurting everything nearby. Barrels set each other off.',
  },
  {
    type: 'teleporter',
    name: 'Teleporter',
    tab: 'objects',
    sprite: 'floor_teleport',
    hint: 'Step on it to appear at its destination. Select it to choose where it goes.',
  },
  {
    type: 'teleport_dest',
    name: 'Teleport destination',
    tab: 'objects',
    sprite: 'floor_teleport',
    facing: true,
    hint: 'Where a teleporter sends the player, facing the way it points. Players do not see it.',
  },
  ...POWERS.map((p) => ({ type: p.thing, name: p.name, tab: 'powerups' as const, sprite: p.sprite, hint: p.hint })),
  { type: 'decoration', name: 'Decoration', tab: 'decorations', sprite: '', hint: 'One of your own pixel-art sprites, standing on the floor.' },
  { type: 'sign', name: 'Wall sign', tab: 'story', sprite: '', wall: true, hint: 'A sign on a wall: EXIT, WARNING, a floor number, or your own words.' },
  { type: 'sign_post', name: 'Sign on a post', tab: 'story', sprite: '', hint: 'A free-standing sign for big rooms and open ground.' },
  { type: 'document', name: 'Document', tab: 'story', sprite: 'doc_paper', hint: 'A note, journal, letter or report the player can read.' },
  {
    type: 'terminal',
    name: 'Wall computer',
    tab: 'story',
    sprite: 'wall_terminal',
    wall: true,
    hint: 'A screen on a wall. Using it shows one of your documents.',
  },
  { type: 'computer', name: 'Computer console', tab: 'story', sprite: 'terminal_console', hint: 'A standing computer. Using it shows one of your documents.' },
  {
    type: 'artifact',
    name: 'Artifact',
    tab: 'story',
    sprite: 'artifact_idol',
    hint: 'A special object to look at closely and take. It can open doors like a key.',
  },
  ...MARKERS,
];

/** The colour of each multiplayer marker on the map and in the library. */
export const MARKER_COLORS: Partial<Record<ThingType, string>> = {
  start_dm: '#ffd23d',
  start_red: '#ff4d4d',
  start_blue: '#3d8bff',
  start_coop: '#46d98a',
  horde_spawn: '#c46bff',
};
export const isMarker = (type: ThingType): boolean => type in MARKER_COLORS;

const byType = new Map(THINGS.map((t) => [t.type, t]));

export function thingInfo(type: ThingType): ThingInfo {
  return byType.get(type)!;
}

export function isThingType(v: unknown): v is ThingType {
  return typeof v === 'string' && byType.has(v as ThingType);
}

/** Things the Place Object tool can put down from the library (decorations come from your own art). */
export const PLACEABLE: readonly ThingInfo[] = THINGS.filter((t) => t.tab !== null && t.type !== 'decoration');

export function weaponThing(weapon: WeaponId): ThingInfo {
  return THINGS.find((t) => t.weapon === weapon)!;
}

export function enemyThing(enemy: EnemyId): ThingInfo {
  return THINGS.find((t) => t.enemy === enemy)!;
}

export const isEnemy = (type: ThingType): boolean => type.startsWith('enemy_');
export const isWallThing = (type: ThingType): boolean => !!byType.get(type)?.wall;
/** Switches and buttons: wall things that work doors. */
export const isSwitch = (type: ThingType): boolean => type === 'switch' || type === 'button';
/** Story objects (signs, documents, computers, artifacts). */
export const isStoryThing = (type: ThingType): boolean => byType.get(type)?.tab === 'story';
/** Things that count as items for the end-of-map score (health, armor, ammo, weapons, keys, power-ups). */
export const isItem = (type: ThingType): boolean =>
  type.startsWith('weapon_') || type.startsWith('pickup_') || type.startsWith('ammo_') || type.startsWith('key_') || type.startsWith('power_');
export const isPower = (type: ThingType): boolean => type.startsWith('power_');

/** Direction (dx, dy) of a facing angle: 0 east, 90 south, 180 west, 270 north. */
export function angleDir(angle: number): { dx: number; dy: number } {
  const a = ((Math.round(angle / 90) % 4) + 4) % 4;
  return [
    { dx: 1, dy: 0 },
    { dx: 0, dy: 1 },
    { dx: -1, dy: 0 },
    { dx: 0, dy: -1 },
  ][a];
}

export const DIFFICULTY_PROPS = ['easy', 'medium', 'hard', 'insane'] as const;
