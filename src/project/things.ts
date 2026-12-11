/**
 * Everything that can be placed on a map besides walls and floors: the player
 * start, weapons, pickups, keys, enemies, switches, the level exit and
 * decorations. The editor's library tabs, the map drawing, validation and the
 * game all read this one list.
 */
import { CREATURE_LIST, getCreature, type Creature } from '../assets/library';
import { LEFT_OUT_WEAPONS, PACK_AMMO, PACK_WEAPON_LIST, onProjectWeapons, type PackWeapon } from '../assets/weaponPacks';
import { POWERS } from './powers';
import { AMMO_NAMES, ENEMY_IDS, WEAPON_AMMO, WEAPON_IDS } from './rules';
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
  /** A pack weapon left out of the weapon library (a mistake in its pack): why. The game leaves it out; the map check says so. */
  broken?: string;
}

/** Advanced mode: where players start in each multiplayer mode, and where horde enemies come in. Not seen in the game. */
export const MARKERS: readonly ThingInfo[] = [
  {
    type: 'start_dm',
    name: 'Deathmatch start',
    tab: 'multiplayer',
    sprite: '',
    facing: true,
    hint: 'Where players start and come back in Deathmatch. Place several, far apart.',
  },
  { type: 'start_red', name: 'Red team start', tab: 'multiplayer', sprite: '', facing: true, hint: 'Where the red team starts and comes back in Team deathmatch.' },
  { type: 'start_blue', name: 'Blue team start', tab: 'multiplayer', sprite: '', facing: true, hint: 'Where the blue team starts and comes back in Team deathmatch.' },
  {
    type: 'start_coop',
    name: 'Co-op start',
    tab: 'multiplayer',
    sprite: '',
    facing: true,
    hint: 'Where the other players start in Co-op and Horde (the first one uses the player start).',
  },
  { type: 'horde_spawn', name: 'Horde entry', tab: 'multiplayer', sprite: '', hint: 'Where Horde enemies come in. Place several, out of sight.' },
  {
    type: 'mp_hill',
    name: 'Hill',
    tab: 'multiplayer',
    sprite: '',
    hint: 'King of the Hill: the zone the teams fight over (3 tiles across each way). Put it as far from the red starts as from the blue. None: the game picks a fair spot.',
  },
  {
    type: 'mp_point',
    name: 'Control point',
    tab: 'multiplayer',
    sprite: '',
    hint: 'Domination: a point to take and hold. Place 2 to 5, one in the middle and one nearer each team. Fewer than 2: the game picks fair spots.',
  },
  {
    type: 'flag_red',
    name: 'Red flag',
    tab: 'multiplayer',
    sprite: '',
    hint: "Capture the Flag: the red team's flag and base, near the red starts. Missing: the game puts it among the red starts.",
  },
  {
    type: 'flag_blue',
    name: 'Blue flag',
    tab: 'multiplayer',
    sprite: '',
    hint: "Capture the Flag: the blue team's flag and base, near the blue starts. Missing: the game puts it among the blue starts.",
  },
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
  { type: 'weapon_axe', name: 'Fire axe', tab: 'weapons', sprite: 'pickup_axe', weapon: 'axe', hint: 'A heavy close-range swing. Never runs out.' },
  {
    type: 'weapon_magnum',
    name: 'Magnum revolver',
    tab: 'weapons',
    sprite: 'pickup_magnum',
    weapon: 'magnum',
    hint: 'Six heavy rounds; slow but powerful. Uses heavy rounds.',
  },
  {
    type: 'weapon_double',
    name: 'Double-barrel shotgun',
    tab: 'weapons',
    sprite: 'pickup_double',
    weapon: 'double',
    hint: 'Both barrels at once: devastating up close. Uses shells.',
  },
  { type: 'weapon_smg', name: 'Submachine gun', tab: 'weapons', sprite: 'pickup_smg', weapon: 'smg', hint: 'Very fast, light bullets. Uses bullets.' },
  {
    type: 'weapon_grenade',
    name: 'Grenade launcher',
    tab: 'weapons',
    sprite: 'pickup_grenade',
    weapon: 'grenade',
    hint: 'Lobbed grenades that bounce, then explode. Uses grenades.',
  },
  {
    type: 'weapon_sniper',
    name: 'Sniper rifle',
    tab: 'weapons',
    sprite: 'pickup_sniper',
    weapon: 'sniper',
    hint: 'Long range and huge damage; aim to look through the scope. Uses heavy rounds.',
  },
  { type: 'weapon_plasma', name: 'Plasma rifle', tab: 'weapons', sprite: 'pickup_plasma', weapon: 'plasma', hint: 'Rapid energy bolts. Uses energy cells.' },
  {
    type: 'weapon_shortbow',
    name: 'Shortbow',
    tab: 'weapons',
    sprite: 'pickup_shortbow',
    weapon: 'shortbow',
    hint: 'A small, quick bow. Hold to draw, release to shoot. Uses arrows.',
  },
  {
    type: 'weapon_longbow',
    name: 'Longbow',
    tab: 'weapons',
    sprite: 'pickup_longbow',
    weapon: 'longbow',
    hint: 'Slow to draw but hits hard and flies far; an arrow can pass through one enemy. Uses arrows.',
  },
  {
    type: 'weapon_recurve',
    name: 'Recurve bow',
    tab: 'weapons',
    sprite: 'pickup_recurve',
    weapon: 'recurve',
    hint: 'A strong, balanced bow. Hold to draw, release to shoot. Uses arrows.',
  },
  {
    type: 'weapon_compound',
    name: 'Compound bow',
    tab: 'weapons',
    sprite: 'pickup_compound',
    weapon: 'compound',
    hint: 'Modern and accurate, with a quick draw. Uses arrows.',
  },
  {
    type: 'weapon_huntbow',
    name: 'Hunting bow',
    tab: 'weapons',
    sprite: 'pickup_huntbow',
    weapon: 'huntbow',
    hint: 'A traditional bow with deadly headshots. Uses arrows.',
  },
  {
    type: 'weapon_fantasybow',
    name: 'Fantasy bow',
    tab: 'weapons',
    sprite: 'pickup_fantasybow',
    weapon: 'fantasybow',
    hint: 'Glowing arrows that barely drop and pierce two enemies. Uses arrows.',
  },
  {
    type: 'weapon_crudebow',
    name: 'Improvised bow',
    tab: 'weapons',
    sprite: 'pickup_crudebow',
    weapon: 'crudebow',
    hint: 'Scrap and cord: weak and wobbly, but arrows are easy to pick up again. Uses arrows.',
  },
  {
    type: 'weapon_crossbow',
    name: 'Crossbow',
    tab: 'weapons',
    sprite: 'pickup_crossbow',
    weapon: 'crossbow',
    hint: 'Fires a heavy bolt, then takes a while to reload. Uses bolts.',
  },
  {
    type: 'weapon_heavyxbow',
    name: 'Heavy crossbow',
    tab: 'weapons',
    sprite: 'pickup_heavyxbow',
    weapon: 'heavyxbow',
    hint: 'Huge damage, bolts pass through two enemies, very slow to reload. Uses bolts.',
  },
  {
    type: 'weapon_repeater',
    name: 'Repeating crossbow',
    tab: 'weapons',
    sprite: 'pickup_repeater',
    weapon: 'repeater',
    hint: 'Eight quick bolts before it needs reloading. Uses bolts.',
  },
  {
    type: 'weapon_handxbow',
    name: 'Compact crossbow',
    tab: 'weapons',
    sprite: 'pickup_handxbow',
    weapon: 'handxbow',
    hint: 'A light one-handed crossbow, quick to reload. Uses bolts.',
  },
  {
    type: 'weapon_medievalxbow',
    name: 'Medieval crossbow',
    tab: 'weapons',
    sprite: 'pickup_medievalxbow',
    weapon: 'medievalxbow',
    hint: 'A powerful old crossbow with a slow stirrup reload. Uses bolts.',
  },
  {
    type: 'weapon_huntxbow',
    name: 'Hunting crossbow',
    tab: 'weapons',
    sprite: 'pickup_huntxbow',
    weapon: 'huntxbow',
    hint: 'A modern crossbow with a scope (aim to look through it). Uses bolts.',
  },
  {
    type: 'weapon_fantasyxbow',
    name: 'Fantasy crossbow',
    tab: 'weapons',
    sprite: 'pickup_fantasyxbow',
    weapon: 'fantasyxbow',
    hint: 'Three glowing bolts a load that barely drop. Uses bolts.',
  },
  {
    type: 'weapon_crudexbow',
    name: 'Improvised crossbow',
    tab: 'weapons',
    sprite: 'pickup_crudexbow',
    weapon: 'crudexbow',
    hint: 'A leaf-spring crossbow from scrap. Bolts are easy to pick up again. Uses bolts.',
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
  {
    type: 'enemy_alien',
    name: 'Stalker',
    tab: 'enemies',
    sprite: 'enemy_alien',
    enemy: 'alien',
    facing: true,
    hint: 'A tall alien that keeps its distance and fires energy bolts.',
  },
  {
    type: 'enemy_gunner',
    name: 'Heavy gunner',
    tab: 'enemies',
    sprite: 'enemy_gunner',
    enemy: 'gunner',
    facing: true,
    hint: 'Slow and tough, with long machine-gun bursts. Drops bullets.',
  },
  { type: 'enemy_hound', name: 'Hellhound', tab: 'enemies', sprite: 'enemy_hound', enemy: 'hound', facing: true, hint: 'A fast beast that bites and pounces.' },
  {
    type: 'enemy_bloater',
    name: 'Bloater',
    tab: 'enemies',
    sprite: 'enemy_bloater',
    enemy: 'bloater',
    facing: true,
    hint: 'A swollen zombie that bursts when killed. Keep your distance.',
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
  { type: 'pickup_vial', name: 'Health vial', tab: 'objects', sprite: 'pickup_vial', hint: 'Gives 10 health, up to 100.' },
  { type: 'pickup_medkit', name: 'Large medkit', tab: 'objects', sprite: 'pickup_medkit', hint: 'Gives 50 health, up to 100.' },
  { type: 'pickup_helmet', name: 'Helmet', tab: 'objects', sprite: 'pickup_helmet', hint: 'Adds 25 armor, up to 100.' },
  {
    type: 'pickup_battery',
    name: 'Battery',
    tab: 'objects',
    sprite: 'pickup_battery',
    hint: 'Fills part of the flashlight battery (when the battery runs down: Game settings → Flashlight).',
  },
  {
    type: 'ammo_heavy',
    name: 'Heavy rounds',
    tab: 'objects',
    sprite: 'ammo_heavy',
    ammo: 'heavy',
    hint: '10 heavy rounds, for the magnum and the sniper rifle.',
  },
  { type: 'ammo_grenades', name: 'Grenades', tab: 'objects', sprite: 'ammo_grenades', ammo: 'grenades', hint: '4 grenades, for the grenade launcher.' },
  { type: 'ammo_cells', name: 'Energy cells', tab: 'objects', sprite: 'ammo_cells', ammo: 'cells', hint: '40 energy cells, for the plasma rifle.' },
  { type: 'ammo_arrows', name: 'Arrows', tab: 'objects', sprite: 'ammo_arrows', ammo: 'arrows', hint: '12 arrows, for every bow.' },
  { type: 'ammo_bolts', name: 'Bolts', tab: 'objects', sprite: 'ammo_bolts', ammo: 'bolts', hint: '8 bolts, for every crossbow.' },
  {
    type: 'ammo_all',
    name: 'Max ammo box',
    tab: 'objects',
    sprite: 'ammo_all',
    hint: 'Fills the ammo for every weapon to the maximum, and reloads the weapons the player carries.',
  },
  // AMMOPACK (owner, 2026-12-11): a general ammo pack for every gun, half way to full.
  {
    type: 'ammo_pack',
    name: 'Ammo pack',
    tab: 'objects',
    sprite: 'ammo_pack',
    hint: 'Refills half of the ammo each weapon is missing (every kind of ammunition, rounded up). Left on the floor when every kind is full.',
  },
  {
    type: 'charger',
    name: 'Recharge station',
    tab: 'objects',
    sprite: 'wall_charger_off',
    wall: true,
    hint: 'Goes on a wall. Players stand at it and press E to fill the flashlight battery.',
  },
  {
    type: 'medic_station',
    name: 'Health station',
    tab: 'objects',
    sprite: 'wall_medic_on',
    wall: true,
    hint: 'Goes on a wall. Press E to heal; it holds 100 health in all, then it is empty.',
  },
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
    type: 'checkpoint',
    name: 'Checkpoint',
    tab: 'objects',
    sprite: '',
    facing: true,
    hint: 'Numbered 1, 2, 3… as you place them. Walking past it saves the game there; after dying the player comes back to the furthest one reached.',
  },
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
  { type: 'decoration', name: 'Decoration', tab: 'decorations', sprite: '', hint: 'A built-in decoration or one of your own sprites, standing on the floor.' },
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
    type: 'npc',
    name: 'Person to talk to',
    tab: 'story',
    sprite: 'npc_person',
    facing: true,
    hint: 'Someone standing in the map. Type what they say in their Properties panel; the player talks to them with the use key (E).',
  },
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
  mp_hill: '#ffffff',
  mp_point: '#f0a030',
  flag_red: '#ff2a6a',
  flag_blue: '#2ad4ff',
};
export const isMarker = (type: ThingType): boolean => type in MARKER_COLORS;

const TEMPER_HINTS: Record<Creature['temper'], string> = {
  hostile: 'Attacks on sight.',
  defensive: 'Leaves you alone until hurt or crowded.',
  skittish: 'Runs from the player.',
  passive: 'Wanders and grazes; runs when hurt.',
  friendly: 'Never attacks; keeps out of fights.',
};
const MOVES_HINTS: Record<Creature['moves'], string> = { walk: '', fly: ' Flies.', swim: ' Swims (deep water only).', static: ' Never moves.' };

/** One line about a library creature, for its card and tooltip. */
export const creatureHint = (c: Creature): string =>
  `${c.temper === 'passive' && !c.graze ? 'Wanders about; runs when hurt.' : TEMPER_HINTS[c.temper]}${MOVES_HINTS[c.moves]}${c.boss ? ' A boss, with a health bar.' : ''}`;

/** Creatures from the built-in library (src/assets/library.ts), placed as enemy_<id>. The Creatures tab lists them after the nine classic enemies. */
export const CREATURE_THINGS: readonly ThingInfo[] = CREATURE_LIST.map((c) => ({
  type: `enemy_${c.id}` as ThingType,
  name: c.name,
  tab: 'enemies' as const,
  sprite: `enemy_${c.id}`,
  enemy: c.id,
  facing: true,
  hint: creatureHint(c),
}));

/** One line about a pack weapon, for its card and tooltip. */
export const packWeaponHint = (p: PackWeapon): string => {
  const a = WEAPON_AMMO[p.id as WeaponId];
  const like = THINGS.find((t) => t.weapon === p.base)?.name.toLowerCase() ?? p.base;
  return `${p.group}. Works like the ${like}. ${a ? `Uses ${AMMO_NAMES[a].toLowerCase()}.` : 'Never runs out.'}`;
};

/** Pack weapons from the weapon library (src/assets/weaponPacks.ts), placed as weapon_<id>. */
export const PACK_WEAPON_THINGS: readonly ThingInfo[] = PACK_WEAPON_LIST.map((p) => ({
  type: `weapon_${p.id}` as ThingType,
  name: p.name,
  tab: 'weapons' as const,
  sprite: `weapon_${p.id}`,
  weapon: p.id as WeaponId,
  hint: packWeaponHint(p),
}));

/** Ammunition pickups from the weapon library (ammo_revolver…), and thrown weapons' own (the blowgun's darts). */
export const PACK_AMMO_THINGS: readonly ThingInfo[] = [
  ...[...PACK_AMMO.values()].map((a) => ({
    type: a.id as ThingType,
    name: a.name,
    tab: 'objects' as const,
    sprite: a.id,
    ammo: a.refills as AmmoType,
    hint: `${AMMO_NAMES[a.refills as AmmoType] ?? a.refills}, for ${a.for.length > 1 ? 'these weapons' : 'this weapon'}.`,
  })),
  // Thrown weapons' own ammunition (rocks, javelins…): a pickup of it alone.
  ...[...new Set(PACK_WEAPON_LIST.flatMap((p) => (p.ammo ? [WEAPON_AMMO[p.id as WeaponId]] : [])))].flatMap((a) => {
    if (!a) return [];
    const users = PACK_WEAPON_LIST.filter((p) => WEAPON_AMMO[p.id as WeaponId] === a).map((p) => p.name.toLowerCase());
    return [
      {
        type: `ammo_${a}` as ThingType,
        name: AMMO_NAMES[a],
        tab: 'objects' as const,
        sprite: `ammo_${a}`,
        ammo: a,
        hint: `${AMMO_NAMES[a]}, for the ${users.slice(0, 3).join(', ')}${users.length > 3 ? '…' : ''}.`,
      },
    ];
  }),
].filter((t, i, all) => all.findIndex((x) => x.type === t.type) === i && !THINGS.some((x) => x.type === t.type));

/** Pack weapons left out of the library (a mistake in their pack): kept on maps that place them, with a problem in the map check. */
const BROKEN_THINGS: readonly ThingInfo[] = [...LEFT_OUT_WEAPONS].map(([id, l]) => ({
  type: `weapon_${id}` as ThingType,
  name: l.name,
  tab: null,
  sprite: '',
  hint: `Left out of the weapon library: ${l.message}.`,
  broken: `${l.pack}: ${l.message}`,
}));

const byType = new Map([...THINGS, ...CREATURE_THINGS, ...PACK_WEAPON_THINGS, ...PACK_AMMO_THINGS, ...BROKEN_THINGS].map((t) => [t.type, t]));

// The open project's Weapon Studio weapons, placed as weapon_<id>. One no longer in the project stays known (a map that
// places it gets a problem in the map check), as a weapon left out of the library does.
onProjectWeapons((now, gone) => {
  for (const id of gone) {
    const type = `weapon_${id}` as ThingType;
    byType.set(type, { type, name: 'Weapon not in this project', tab: null, sprite: '', hint: 'A Weapon Studio weapon that is not in this project (deleted, or from another project).', broken: 'Weapon Studio: this weapon is not in this project' });
  }
  for (const p of now) {
    const type = `weapon_${p.id}` as ThingType;
    const base = weaponThing(p.base as WeaponId);
    byType.set(type, { type, name: p.name, tab: 'weapons', sprite: p.pickupUrl ? type : (base?.sprite ?? ''), weapon: p.id as WeaponId, hint: `Made in the Weapon Studio. ${packWeaponHint(p)}` });
  }
});

export function thingInfo(type: ThingType): ThingInfo {
  return byType.get(type)!;
}

/** A person from the creature library (group "people") that an NPC can look like: its npc `art` is "creature:<id>". */
export const npcCreature = (art: unknown): Creature | undefined => {
  const c = typeof art === 'string' && art.startsWith('creature:') ? getCreature(art.slice(9)) : undefined;
  return c?.group === 'people' ? c : undefined;
};
/** The people an NPC can look like. */
export const NPC_CREATURES: readonly Creature[] = CREATURE_LIST.filter((c) => c.group === 'people');

/** A library creature's pack data, for an enemy_<id> type (undefined for the nine classic enemies and everything else). */
export const creatureOf = (type: string): Creature | undefined => (type.startsWith('enemy_') ? getCreature(type.slice(6)) : undefined);

export function isThingType(v: unknown): v is ThingType {
  return typeof v === 'string' && byType.has(v as ThingType);
}

/** Things the Place Object tool can put down from the library (decorations come from your own art). */
export const PLACEABLE: readonly ThingInfo[] = THINGS.filter((t) => t.tab !== null && t.type !== 'decoration');

export function weaponThing(weapon: WeaponId): ThingInfo {
  return byType.get(`weapon_${weapon}` as ThingType) ?? THINGS.find((t) => t.weapon === weapon)!;
}

export function enemyThing(enemy: EnemyId): ThingInfo {
  return byType.get(`enemy_${enemy}` as ThingType)!;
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
