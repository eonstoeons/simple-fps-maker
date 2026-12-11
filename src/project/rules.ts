/**
 * The creator's game rules: difficulty levels, weapon and enemy numbers, and
 * the player's starting ammunition. These are the defaults every new project
 * starts with, plus the code that repairs settings loaded from a file and
 * works out what applies on one difficulty. The game (src/runtime) reads the
 * result; the Game settings dialog edits the stored values.
 */
import { isLookId, isSoundId } from './media';
import { BARREL_LIMITS, DEFAULT_BARRELS, DEFAULT_HAZARDS, DEFAULT_POWERS, HAZARD_LIMIT, POWERS, isTimed } from './powers';
import { DEFAULT_MULTIPLAYER, normalizeMultiplayer } from './multiplayer';
import { DEFAULT_FLASHLIGHT, normalizeFlashlight } from './flashlight';
import { DEFAULT_HANDS, normalizeHands } from './hands';
import { DEFAULT_AIM, defaultWeaponAim, normalizeAim, normalizeWeaponAim } from './aiming';
import { normalizeFeel } from './feel';
import { normalizeSoundTweak } from './audioSettings';
import { CREATURE_LIST, getCreature } from '../assets/library';
import { LEFT_OUT_WEAPONS, PACK_WEAPON_LIST, getPackWeapon, onProjectWeapons, weaponBase, type PackWeapon } from '../assets/weaponPacks';
import type { AimStyle, WeaponAim } from './aiming';
import type {
  AmmoType,
  ArcherySettings,
  ClassicEnemyId,
  Difficulty,
  DifficultyRules,
  DifficultySettings,
  EnemyId,
  EnemySettings,
  GameRules,
  GameSettings,
  HazardKind,
  Level,
  PlayerSettings,
  PowerSettings,
  Thing,
  WeaponId,
  WeaponRef,
  WeaponSettings,
} from './types';
import type { Story } from './story';

export const DIFFICULTIES: readonly Difficulty[] = ['easy', 'medium', 'hard', 'insane'];
/** Every weapon, in the order of their number keys (two weapons can share a key: pressing it again switches between them). */
export const WEAPON_IDS: readonly WeaponId[] = [
  'knife',
  'axe',
  'pistol',
  'magnum',
  'shotgun',
  'double',
  'rifle',
  'smg',
  'minigun',
  'rocket',
  'grenade',
  'sniper',
  'plasma',
  'shortbow',
  'longbow',
  'recurve',
  'compound',
  'huntbow',
  'fantasybow',
  'crudebow',
  'crossbow',
  'heavyxbow',
  'repeater',
  'handxbow',
  'medievalxbow',
  'huntxbow',
  'fantasyxbow',
  'crudexbow',
];
/** Bows (hold fire to draw, let go to shoot; they use arrows) and crossbows (they use bolts). */
export const BOWS: readonly WeaponId[] = ['shortbow', 'longbow', 'recurve', 'compound', 'huntbow', 'fantasybow', 'crudebow'];
export const CROSSBOWS: readonly WeaponId[] = ['crossbow', 'heavyxbow', 'repeater', 'handxbow', 'medievalxbow', 'huntxbow', 'fantasyxbow', 'crudexbow'];
/** A bow or crossbow (a pack weapon: one built on a bow or crossbow, thrown weapons too). */
export const isArchery = (w: WeaponRef): boolean => BOWS.includes(weaponBase(w) as WeaponId) || CROSSBOWS.includes(weaponBase(w) as WeaponId);
/** Drawn like a bow: hold fire to draw, let go to shoot (a pack weapon built on a bow too). */
export const isBow = (w: WeaponRef): boolean => BOWS.includes(weaponBase(w) as WeaponId);
/** The weapons of the first versions (0.3–0.8), whose number keys were 1 to 6. */
export const CLASSIC_WEAPONS: readonly WeaponId[] = ['knife', 'pistol', 'shotgun', 'rifle', 'minigun', 'rocket'];
/** Weapons that hit up close and need no ammunition. */
export const MELEE_WEAPONS: readonly WeaponId[] = ['knife', 'axe'];
export const isMelee = (w: WeaponRef): boolean => MELEE_WEAPONS.includes(weaponBase(w) as WeaponId);
/** Every weapon: the game's own, then the pack weapons of the weapon library (their ids carried as WeaponId). */
export const ALL_WEAPON_IDS: readonly WeaponId[] = [...WEAPON_IDS, ...PACK_WEAPON_LIST.map((p) => p.id as WeaponId)];
/** One of the game's own weapons (not a pack weapon). */
export const isClassicWeapon = (w: string): w is WeaponId => (WEAPON_IDS as readonly string[]).includes(w);
/** A weapon the game knows: one of its own or a pack weapon. */
export const isWeapon = (w: unknown): w is WeaponId => typeof w === 'string' && (isClassicWeapon(w) || !!getPackWeapon(w));
/** The game's own nine enemies. Creatures from the built-in library are in src/assets/library.ts. */
export const ENEMY_IDS: readonly ClassicEnemyId[] = ['soldier', 'zombie', 'demon', 'skitter', 'boss', 'alien', 'gunner', 'hound', 'bloater'];
export const isClassicEnemy = (id: string): id is ClassicEnemyId => (ENEMY_IDS as readonly string[]).includes(id);
/** The game's own ammunition, then what thrown weapons (from the weapon library) use up. */
export const AMMO_TYPES: readonly AmmoType[] = [
  'bullets',
  'shells',
  'rockets',
  'heavy',
  'grenades',
  'cells',
  'arrows',
  'bolts',
  'rocks',
  'javelins',
  'stars',
  'darts',
  'blowdarts',
  'harpoons',
];
/** What thrown weapons use up: their own pickups give it (picking up the weapon again, or the blowgun's darts). */
export const THROWN_AMMO: readonly AmmoType[] = ['rocks', 'javelins', 'stars', 'darts', 'blowdarts', 'harpoons'];

export const AMMO_NAMES: Record<AmmoType, string> = {
  bullets: 'Bullets',
  shells: 'Shells',
  rockets: 'Rockets',
  heavy: 'Heavy rounds',
  grenades: 'Grenades',
  cells: 'Energy cells',
  arrows: 'Arrows',
  bolts: 'Bolts',
  rocks: 'Rocks',
  javelins: 'Javelins',
  stars: 'Throwing stars',
  darts: 'Darts',
  blowdarts: 'Blowgun darts',
  harpoons: 'Harpoons',
};
/** The most spare ammunition the player can carry. */
export const AMMO_MAX: Record<AmmoType, number> = {
  bullets: 300,
  shells: 60,
  rockets: 30,
  heavy: 60,
  grenades: 30,
  cells: 300,
  arrows: 60,
  bolts: 40,
  rocks: 30,
  javelins: 8,
  stars: 30,
  darts: 30,
  blowdarts: 30,
  harpoons: 10,
};
/** What one ammo pickup gives on Medium. */
export const AMMO_PICKUP: Record<AmmoType, number> = {
  bullets: 30,
  shells: 8,
  rockets: 3,
  heavy: 10,
  grenades: 4,
  cells: 40,
  arrows: 12,
  bolts: 8,
  rocks: 6,
  javelins: 2,
  stars: 6,
  darts: 6,
  blowdarts: 8,
  harpoons: 3,
};
/** Which ammunition each weapon uses (melee weapons need none). */
export const WEAPON_AMMO: Record<WeaponId, AmmoType | null> = {
  knife: null,
  axe: null,
  pistol: 'bullets',
  magnum: 'heavy',
  shotgun: 'shells',
  double: 'shells',
  rifle: 'bullets',
  smg: 'bullets',
  minigun: 'bullets',
  rocket: 'rockets',
  grenade: 'grenades',
  sniper: 'heavy',
  plasma: 'cells',
  shortbow: 'arrows',
  longbow: 'arrows',
  recurve: 'arrows',
  compound: 'arrows',
  huntbow: 'arrows',
  fantasybow: 'arrows',
  crudebow: 'arrows',
  crossbow: 'bolts',
  heavyxbow: 'bolts',
  repeater: 'bolts',
  handxbow: 'bolts',
  medievalxbow: 'bolts',
  huntxbow: 'bolts',
  fantasyxbow: 'bolts',
  crudexbow: 'bolts',
};
/** Spare ammunition that comes with a weapon pickup, on Medium. */
export const WEAPON_PICKUP_AMMO: Record<WeaponId, number> = {
  knife: 0,
  axe: 0,
  pistol: 12,
  magnum: 6,
  shotgun: 8,
  double: 8,
  rifle: 30,
  smg: 40,
  minigun: 60,
  rocket: 3,
  grenade: 4,
  sniper: 5,
  plasma: 40,
  shortbow: 8,
  longbow: 8,
  recurve: 8,
  compound: 8,
  huntbow: 8,
  fantasybow: 8,
  crudebow: 8,
  crossbow: 5,
  heavyxbow: 5,
  repeater: 8,
  handxbow: 5,
  medievalxbow: 5,
  huntxbow: 5,
  fantasyxbow: 5,
  crudexbow: 5,
};
// Pack weapons use their base's ammunition (thrown weapons their own), and come with as much.
for (const p of PACK_WEAPON_LIST) {
  const base = p.base as WeaponId;
  const thrown = p.ammo && THROWN_AMMO.includes(p.ammo as AmmoType) ? (p.ammo as AmmoType) : null;
  WEAPON_AMMO[p.id as WeaponId] = thrown ?? WEAPON_AMMO[base];
  WEAPON_PICKUP_AMMO[p.id as WeaponId] = thrown ? AMMO_PICKUP[thrown] : WEAPON_PICKUP_AMMO[base];
}
/** A health pack gives this much on Medium. */
export const HEALTH_PACK = 25;

/** Easy as it was built in before the owner asked for a much easier Easy: an Easy never changed from it is brought up to date. */
const OLD_EASY = { description: 'For exploring. Enemies are weaker and slower, and supplies are generous.', enemyDamage: 60, enemyAggression: 70 };

/** Horde: Easy's enemy damage and aggression sit this far from Easy towards Medium. */
export const HORDE_EASY_TOWARD_MEDIUM = 0.35;

/**
 * The game settings a mode plays with. The owner asked for a much easier Easy in the campaign, an Easy "in the middle"
 * for horde, and deathmatch kept the same. Horde: Easy's enemies hit and attack between Easy and Medium (about 55% of
 * Medium's damage with the built-in numbers). Deathmatch and team: their monsters keep Easy's old built-in damage and
 * aggression (a creator's own numbers stay as they are). Players' own damage and pickups are the same in every mode.
 */
export function settingsForMode(settings: GameSettings, mode: string): GameSettings {
  if (mode !== 'horde' && mode !== 'deathmatch' && mode !== 'team') return settings;
  const { easy, medium } = settings.difficulty.levels;
  const built = DEFAULT_DIFFICULTY_LEVELS.easy;
  const pick = (k: 'enemyDamage' | 'enemyAggression') =>
    mode === 'horde' ? Math.round(easy[k] + (medium[k] - easy[k]) * HORDE_EASY_TOWARD_MEDIUM) : easy[k] === built[k] ? OLD_EASY[k] : easy[k];
  const levels = { ...settings.difficulty.levels, easy: { ...easy, enemyDamage: pick('enemyDamage'), enemyAggression: pick('enemyAggression') } };
  return { ...settings, difficulty: { ...settings.difficulty, levels } };
}

/**
 * Enemy lethality balance (owner request 2026-12-08): one table of numbers behind one switch.
 * On: the built-in difficulties scale enemy health 55 / 80 / 100 / 120 % (Easy / Medium / Hard / Insane), a difficulty
 * row still holding the old built-in number (80 / 100 / 120 / 150) is read as the new one (read time only: nothing saved
 * is rewritten, a creator's own number stays), and built-in library creatures' health follows `libraryHealth`.
 */
export const BALANCE_ON = true;
export const BALANCE = { on: BALANCE_ON };
const LEGACY_ENEMY_HEALTH: Record<Difficulty, number> = { easy: 80, medium: 100, hard: 120, insane: 150 };
const BALANCED_ENEMY_HEALTH: Record<Difficulty, number> = { easy: 55, medium: 80, hard: 100, insane: 120 };
/** The built-in enemy health percent of a difficulty, with the balance on or off. */
export const builtInEnemyHealth = (d: Difficulty): number => (BALANCE.on ? BALANCED_ENEMY_HEALTH : LEGACY_ENEMY_HEALTH)[d];
/** A built-in library creature's health under the balance: unchanged to 60, x0.85 of the part to 250, x0.65 above; bosses (1000+) x0.85 overall. */
export function libraryHealth(h: number): number {
  if (h <= 60) return h;
  if (h >= 1000) return Math.round(h * 0.85);
  if (h <= 250) return Math.round(60 + (h - 60) * 0.85);
  return Math.round(60 + 190 * 0.85 + (h - 250) * 0.65);
}

export const DEFAULT_DIFFICULTY_LEVELS: Record<Difficulty, DifficultyRules> = {
  // The owner found Easy far too hard ("two hits and I died"): enemies hit for under a third of Medium and attack less often.
  easy: {
    name: 'Easy',
    description: 'For learning and exploring. Enemies hit much softer, attack less often, and are weaker and slower. Supplies are generous.',
    enemyHealth: 80,
    enemyDamage: 30,
    enemySpeed: 90,
    enemyAggression: 50,
    enemySight: 80,
    enemyCount: 75,
    playerDamage: 100,
    startHealth: 100,
    startAmmo: 150,
    healthPickups: 150,
    ammoPickups: 150,
    pickupCount: 100,
    enemyAmmoDrops: 35,
  },
  medium: {
    name: 'Medium',
    description: 'The game as it was designed.',
    enemyHealth: 100,
    enemyDamage: 100,
    enemySpeed: 100,
    enemyAggression: 100,
    enemySight: 100,
    enemyCount: 100,
    playerDamage: 100,
    startHealth: 100,
    startAmmo: 100,
    healthPickups: 100,
    ammoPickups: 100,
    pickupCount: 100,
    enemyAmmoDrops: 25,
  },
  hard: {
    name: 'Hard',
    description: 'Tougher, faster, more aggressive enemies and fewer supplies.',
    enemyHealth: 120,
    enemyDamage: 135,
    enemySpeed: 110,
    enemyAggression: 130,
    enemySight: 120,
    enemyCount: 100,
    playerDamage: 100,
    startHealth: 100,
    startAmmo: 100,
    healthPickups: 85,
    ammoPickups: 85,
    pickupCount: 90,
    enemyAmmoDrops: 20,
  },
  insane: {
    name: 'Insane',
    description: 'Deadly enemies that never let up, and scarce supplies. Every shot counts.',
    enemyHealth: 150,
    enemyDamage: 200,
    enemySpeed: 125,
    enemyAggression: 170,
    enemySight: 150,
    enemyCount: 100,
    playerDamage: 100,
    startHealth: 100,
    startAmmo: 70,
    healthPickups: 60,
    ammoPickups: 60,
    pickupCount: 75,
    enemyAmmoDrops: 15,
  },
};

/** Switch the balance on or off (the game's switch is BALANCE_ON; tests flip it). */
export function setBalance(on: boolean): void {
  BALANCE.on = on;
  for (const d of DIFFICULTIES) DEFAULT_DIFFICULTY_LEVELS[d].enemyHealth = builtInEnemyHealth(d);
}
setBalance(BALANCE_ON);

export const DEFAULT_WEAPONS: Record<WeaponId, WeaponSettings> = {
  knife: { damage: 25, shotsPerSecond: 2.4, magazine: 0, reload: 0, range: 1.25, start: true },
  pistol: { damage: 14, shotsPerSecond: 3.3, magazine: 12, reload: 1.1, range: 40, start: true },
  shotgun: { damage: 9, shotsPerSecond: 1.05, magazine: 8, reload: 1.8, range: 24, start: false },
  rifle: { damage: 11, shotsPerSecond: 10, magazine: 30, reload: 1.6, range: 40, start: false },
  minigun: { damage: 9, shotsPerSecond: 18, magazine: 120, reload: 2.6, range: 36, start: false },
  rocket: { damage: 90, shotsPerSecond: 1, magazine: 1, reload: 1.2, range: 60, start: false },
  axe: { damage: 55, shotsPerSecond: 1.33, magazine: 0, reload: 0, range: 1.5, start: false },
  magnum: { damage: 45, shotsPerSecond: 1.67, magazine: 6, reload: 1.9, range: 50, start: false },
  double: { damage: 9, shotsPerSecond: 0.7, magazine: 2, reload: 1.6, range: 20, start: false },
  smg: { damage: 8, shotsPerSecond: 13, magazine: 40, reload: 1.4, range: 30, start: false },
  grenade: { damage: 80, shotsPerSecond: 1.33, magazine: 6, reload: 2.2, range: 40, start: false },
  sniper: { damage: 110, shotsPerSecond: 0.77, magazine: 5, reload: 2.4, range: 120, start: false },
  plasma: { damage: 16, shotsPerSecond: 9, magazine: 50, reload: 2, range: 60, start: false },
  shortbow: {
    damage: 35,
    shotsPerSecond: 1.6,
    magazine: 1,
    reload: 0.3,
    range: 60,
    start: false,
    archery: { draw: 0.5, minPower: 30, speed: 30, drop: 100, spread: 1.0, headshot: 2, crit: 5, critMult: 2, pierce: 0, recover: 50 },
  },
  longbow: {
    damage: 70,
    shotsPerSecond: 0.9,
    magazine: 1,
    reload: 0.45,
    range: 90,
    start: false,
    archery: { draw: 1.1, minPower: 25, speed: 42, drop: 70, spread: 0.6, headshot: 2.5, crit: 8, critMult: 2, pierce: 1, recover: 50 },
  },
  recurve: {
    damage: 50,
    shotsPerSecond: 1.2,
    magazine: 1,
    reload: 0.35,
    range: 75,
    start: false,
    archery: { draw: 0.75, minPower: 30, speed: 38, drop: 85, spread: 0.8, headshot: 2.2, crit: 6, critMult: 2, pierce: 0, recover: 50 },
  },
  compound: {
    damage: 60,
    shotsPerSecond: 1.3,
    magazine: 1,
    reload: 0.35,
    range: 90,
    start: false,
    archery: { draw: 0.6, minPower: 40, speed: 50, drop: 55, spread: 0.4, headshot: 2.5, crit: 10, critMult: 2, pierce: 1, recover: 60 },
  },
  huntbow: {
    damage: 55,
    shotsPerSecond: 1.1,
    magazine: 1,
    reload: 0.4,
    range: 80,
    start: false,
    archery: { draw: 0.8, minPower: 30, speed: 40, drop: 75, spread: 0.7, headshot: 3, crit: 5, critMult: 2, pierce: 0, recover: 60 },
  },
  fantasybow: {
    damage: 50,
    shotsPerSecond: 1.5,
    magazine: 1,
    reload: 0.3,
    range: 90,
    start: false,
    archery: { draw: 0.6, minPower: 50, speed: 48, drop: 30, spread: 0.5, headshot: 2, crit: 15, critMult: 2.5, pierce: 2, recover: 0 },
  },
  crudebow: {
    damage: 30,
    shotsPerSecond: 1.2,
    magazine: 1,
    reload: 0.5,
    range: 45,
    start: false,
    archery: { draw: 0.8, minPower: 25, speed: 26, drop: 120, spread: 1.8, headshot: 2, crit: 3, critMult: 2, pierce: 0, recover: 70 },
  },
  crossbow: {
    damage: 75,
    shotsPerSecond: 1,
    magazine: 1,
    reload: 1.8,
    range: 90,
    start: false,
    archery: { draw: 0, minPower: 100, speed: 55, drop: 50, spread: 0.4, headshot: 2.5, crit: 5, critMult: 2, pierce: 1, recover: 50 },
  },
  heavyxbow: {
    damage: 130,
    shotsPerSecond: 0.8,
    magazine: 1,
    reload: 3.2,
    range: 110,
    start: false,
    archery: { draw: 0, minPower: 100, speed: 60, drop: 45, spread: 0.3, headshot: 2.5, crit: 5, critMult: 2, pierce: 2, recover: 50 },
  },
  repeater: {
    damage: 35,
    shotsPerSecond: 3,
    magazine: 8,
    reload: 2.6,
    range: 60,
    start: false,
    archery: { draw: 0, minPower: 100, speed: 45, drop: 70, spread: 1.2, headshot: 2, crit: 3, critMult: 2, pierce: 0, recover: 30 },
  },
  handxbow: {
    damage: 40,
    shotsPerSecond: 1.6,
    magazine: 1,
    reload: 1.1,
    range: 50,
    start: false,
    archery: { draw: 0, minPower: 100, speed: 40, drop: 80, spread: 0.9, headshot: 2, crit: 4, critMult: 2, pierce: 0, recover: 50 },
  },
  medievalxbow: {
    damage: 90,
    shotsPerSecond: 0.9,
    magazine: 1,
    reload: 2.6,
    range: 100,
    start: false,
    archery: { draw: 0, minPower: 100, speed: 52, drop: 55, spread: 0.5, headshot: 2.5, crit: 5, critMult: 2, pierce: 1, recover: 50 },
  },
  huntxbow: {
    damage: 85,
    shotsPerSecond: 1,
    magazine: 1,
    reload: 2,
    range: 120,
    start: false,
    archery: { draw: 0, minPower: 100, speed: 65, drop: 40, spread: 0.25, headshot: 3, crit: 6, critMult: 2, pierce: 1, recover: 60 },
  },
  fantasyxbow: {
    damage: 70,
    shotsPerSecond: 1.4,
    magazine: 3,
    reload: 1.8,
    range: 110,
    start: false,
    archery: { draw: 0, minPower: 100, speed: 70, drop: 20, spread: 0.3, headshot: 2, crit: 12, critMult: 2.5, pierce: 2, recover: 0 },
  },
  crudexbow: {
    damage: 55,
    shotsPerSecond: 0.8,
    magazine: 1,
    reload: 2.4,
    range: 60,
    start: false,
    archery: { draw: 0, minPower: 100, speed: 38, drop: 90, spread: 1.4, headshot: 2, crit: 3, critMult: 2, pierce: 0, recover: 70 },
  },
};
for (const w of Object.keys(DEFAULT_WEAPONS) as WeaponId[]) DEFAULT_WEAPONS[w].aim = defaultWeaponAim(w);

/** A pack weapon's aiming as it comes: through its scope, along its sights (a rifle with iron sights), or as its base aims. */
function packWeaponAim(p: PackWeapon): WeaponAim {
  const base = defaultWeaponAim(p.base as WeaponId);
  if (p.kind === 'melee') return base;
  const scope = p.stats.scope;
  if (scope !== undefined && scope > 0) return { on: true, style: 'scope', zoom: Math.max(1.1, Math.min(10, scope)) };
  // A rifle built on the sniper rifle with its own aim pictures (or scope 0) looks along its sights, not through a scope.
  if (scope === 0 || (base.style === 'scope' && p.frames.aim)) return { on: true, style: 'iron', zoom: 1.5 };
  return base;
}

const packDefaults = new Map<string, WeaponSettings>();
/**
 * A pack weapon's Game settings as it comes: its pack's numbers, its base's arrows or bolts (bows,
 * crossbows and thrown weapons; a thrown weapon with nothing to pick up again cannot be recovered).
 * Shared: never change the object returned.
 */
export function packWeaponSettings(p: PackWeapon): WeaponSettings {
  const known = packDefaults.get(p.id);
  if (known) return known;
  const base = DEFAULT_WEAPONS[p.base as WeaponId];
  const melee = isMelee(p.base);
  const st = p.studio;
  const s: WeaponSettings = {
    damage: clampNum(p.stats.damage, LIMITS.weapon.damage, base.damage),
    shotsPerSecond: clampNum(p.stats.shotsPerSecond, LIMITS.weapon.shotsPerSecond, base.shotsPerSecond),
    magazine: melee ? 0 : Math.round(clampNum(p.stats.magazine, LIMITS.weapon.magazine, base.magazine)),
    reload: melee ? 0 : clampNum(p.stats.reload, LIMITS.weapon.reload, base.reload),
    range: clampNum(p.stats.range, LIMITS.weapon.range, base.range),
    // A Weapon Studio weapon: started with and aimed as its design says.
    start: !!st?.start,
    aim: st ? { on: st.aim.on, style: st.aim.style as AimStyle, zoom: Math.max(1.1, Math.min(10, st.aim.zoom)) } : packWeaponAim(p),
  };
  if (st?.archery) s.archery = { ...st.archery };
  else if (base.archery) s.archery = { ...base.archery, ...(p.projectile && !p.projectile.rest && !p.projectile.stuck ? { recover: 0 } : {}) };
  packDefaults.set(p.id, s);
  return s;
}

// The open project's Weapon Studio weapons: their base's ammunition, after every other weapon in project order
// (online games send a weapon as its place in ALL_WEAPON_IDS: every computer registers the same project's).
onProjectWeapons((now, gone) => {
  const ammo = WEAPON_AMMO as Record<string, AmmoType | null>;
  const pickup = WEAPON_PICKUP_AMMO as Record<string, number>;
  for (const id of gone) {
    delete ammo[id];
    delete pickup[id];
    packDefaults.delete(id);
  }
  const all = ALL_WEAPON_IDS as WeaponId[];
  const keep = all.filter((w) => !w.startsWith('ws_'));
  all.length = 0;
  all.push(...keep, ...now.map((p) => p.id as WeaponId));
  for (const p of now) {
    ammo[p.id] = WEAPON_AMMO[p.base as WeaponId];
    pickup[p.id] = WEAPON_PICKUP_AMMO[p.base as WeaponId];
    packDefaults.delete(p.id);
  }
});

/** A weapon's Game settings: the creator's, or (a pack weapon nobody changed) its pack's numbers. Never change the object returned. */
export function weaponSettingsOf(settings: Pick<GameSettings, 'weapons'>, w: WeaponRef): WeaponSettings {
  // A Weapon Studio weapon's numbers are its design's alone (changed in the studio, never kept twice).
  if (w.startsWith('ws_')) {
    const p = getPackWeapon(w);
    if (p?.studio) return packWeaponSettings(p);
  }
  const own = settings.weapons[w];
  if (own) return own;
  const p = getPackWeapon(w);
  return p ? packWeaponSettings(p) : DEFAULT_WEAPONS[isClassicWeapon(w) ? w : 'pistol'];
}

/** Settings' weapons with one weapon's settings changed (a pack weapon back as it comes is not stored). */
export function withWeaponSettings(weapons: GameSettings['weapons'], w: WeaponRef, value: WeaponSettings): GameSettings['weapons'] {
  if (w.startsWith('ws_')) {
    // Weapon Studio weapons keep their numbers in their design (see weaponSettingsOf).
    const rest = { ...weapons };
    delete rest[w];
    return rest;
  }
  // Feel changes are kept only while there are some (none: the weapon's own feel, as it comes).
  const feel = normalizeFeel(value.feel);
  // Its sound tweak (environmental audio) likewise: kept only while it changes something.
  const sound = normalizeSoundTweak(value.sound);
  const { feel: _was, sound: _sound, ...rest } = value;
  void _was;
  void _sound;
  const out = { ...weapons, [w]: { ...rest, ...(feel ? { feel } : {}), ...(sound ? { sound } : {}) } };
  const p = isClassicWeapon(w) ? undefined : getPackWeapon(w);
  if (p && JSON.stringify(out[w]) === JSON.stringify(packWeaponSettings(p))) delete out[w];
  return out;
}

/**
 * The weapons a game starts with (Game settings → Weapons → Start with): the game's own and pack weapons, and the
 * starting weapon (STARTW: always carried, even when its own box is not ticked).
 */
export function startWeapons(settings: Pick<GameSettings, 'weapons'> & { player?: Pick<PlayerSettings, 'startWeapon'> }): WeaponId[] {
  const out = ALL_WEAPON_IDS.filter((w) => weaponSettingsOf(settings, w).start);
  const pick = settings.player?.startWeapon;
  if (pick && isWeapon(pick) && !out.includes(pick)) out.push(pick);
  return out;
}

/** STARTW: the weapon in hand at the start, from what the player carries: the chosen one, else the pistol, else the first gun. */
export function handWeapon(owned: readonly WeaponId[], pick?: WeaponId): WeaponId {
  if (pick && owned.includes(pick)) return pick;
  return owned.includes('pistol') ? 'pistol' : (owned.find((w) => !isMelee(w)) ?? owned[0] ?? 'knife');
}

/** A weapon that holds one round at a time (Magazine 1, or a bow, which always holds one arrow): it reloads after every shot. */
export const holdsOneRound = (w: WeaponId, ws: WeaponSettings): boolean => !isMelee(w) && ((ws.archery?.draw ?? 0) > 0 || ws.magazine <= 1);

/**
 * How many shots a second a weapon really fires with the trigger held, reloads included (a bow drawn fully
 * each time). It fires Shots / s while its magazine has rounds; after the last one, the reload takes its
 * Reload time on top. So with Magazine 1 it fires once every 1 ÷ Shots/s + Reload seconds, and a bow also
 * takes its draw time. Knives and axes never reload. Held fire always empties the magazine, so a Weapon Studio weapon
 * with its own reload-from-empty time takes that one.
 */
export function shotsWithReloads(w: WeaponId, ws: WeaponSettings): number {
  if (isMelee(w)) return ws.shotsPerSecond;
  const draw = ws.archery?.draw ?? 0;
  const rounds = draw > 0 ? 1 : Math.max(1, ws.magazine);
  const empty = w.startsWith('ws_') ? getPackWeapon(w)?.studio?.reloadEmpty : undefined;
  return rounds / (rounds / ws.shotsPerSecond + (empty ?? ws.reload) + rounds * draw);
}

/** The nine classic enemies' built-in numbers: every project's Game settings start with these. */
export const CLASSIC_ENEMY_DEFAULTS: Record<ClassicEnemyId, EnemySettings> = {
  soldier: { health: 30, damage: 7, speed: 2.0, aggression: 60, sight: 16 },
  zombie: { health: 60, damage: 15, speed: 1.3, aggression: 70, sight: 12 },
  demon: { health: 100, damage: 18, speed: 1.8, aggression: 50, sight: 20 },
  skitter: { health: 25, damage: 7, speed: 4.2, aggression: 85, sight: 14 },
  boss: { health: 1500, damage: 20, speed: 1.5, aggression: 60, sight: 40 },
  alien: { health: 70, damage: 12, speed: 2.6, aggression: 65, sight: 22 },
  gunner: { health: 160, damage: 6, speed: 1.4, aggression: 55, sight: 20 },
  hound: { health: 55, damage: 14, speed: 5, aggression: 90, sight: 16 },
  bloater: { health: 90, damage: 20, speed: 1, aggression: 60, sight: 12 },
};

/** Every creature's built-in numbers: the nine classic enemies' and the library creatures' (from their packs). */
export const DEFAULT_ENEMIES: Readonly<Record<ClassicEnemyId, EnemySettings>> & Readonly<Record<string, EnemySettings>> = {
  ...Object.fromEntries(CREATURE_LIST.map((c) => [c.id, { ...c.stats }])),
  ...CLASSIC_ENEMY_DEFAULTS,
};

export const DEFAULT_PLAYER: PlayerSettings = {
  startAmmo: {
    bullets: 50,
    shells: 0,
    rockets: 0,
    heavy: 0,
    grenades: 0,
    cells: 0,
    arrows: 0,
    bolts: 0,
    rocks: 0,
    javelins: 0,
    stars: 0,
    darts: 0,
    blowdarts: 0,
    harpoons: 0,
  },
  walkSpeed: 4.4,
  runSpeed: 7.2,
  viewBob: 35,
};

/** Limits for every number a creator can type, so a game can never break. */
export const LIMITS = {
  percent: [0, 500],
  enemyCount: [0, 100],
  pickupCount: [0, 100],
  startHealth: [1, 200],
  weapon: {
    damage: [0, 1000],
    shotsPerSecond: [0.2, 30],
    magazine: [1, 500],
    reload: [0, 10],
    range: [0.5, 200],
  },
  enemy: {
    health: [1, 10000],
    damage: [0, 500],
    speed: [0, 12],
    aggression: [0, 100],
    sight: [1, 100],
  },
  startAmmo: [0, 999],
  archery: {
    draw: [0, 5],
    minPower: [5, 100],
    speed: [5, 150],
    drop: [0, 300],
    spread: [0, 15],
    headshot: [1, 10],
    crit: [0, 100],
    critMult: [1, 10],
    pierce: [0, 10],
    recover: [0, 100],
  },
  speed: [1, 16],
  viewBob: [0, 100],
} as const;

export function clampNum(v: unknown, [lo, hi]: readonly [number, number], fallback: number): number {
  const n = typeof v === 'number' && Number.isFinite(v) ? v : fallback;
  return Math.max(lo, Math.min(hi, n));
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

export function defaultRules(): GameRules {
  return structuredClone({
    difficulty: { default: 'medium' as Difficulty, playerChooses: true, levels: DEFAULT_DIFFICULTY_LEVELS },
    weapons: DEFAULT_WEAPONS,
    enemies: CLASSIC_ENEMY_DEFAULTS,
    player: DEFAULT_PLAYER,
    sounds: {},
    looks: {},
    powerups: DEFAULT_POWERS,
    hazards: DEFAULT_HAZARDS,
    hazardEnemies: true,
    hands: DEFAULT_HANDS,
    barrels: DEFAULT_BARRELS,
    multiplayer: DEFAULT_MULTIPLAYER,
    flashlight: DEFAULT_FLASHLIGHT,
    aim: DEFAULT_AIM,
  });
}

/** Repair game rules read from a file: anything missing or out of range gets its default. */
export function normalizeRules(raw: Record<string, unknown>): GameRules {
  const d = defaultRules();
  const dr = isObj(raw.difficulty) ? raw.difficulty : {};
  const difficulty: DifficultySettings = {
    default: DIFFICULTIES.includes(dr.default as Difficulty) ? (dr.default as Difficulty) : 'medium',
    playerChooses: dr.playerChooses !== false,
    levels: d.difficulty.levels,
  };
  const levelsRaw = isObj(dr.levels) ? dr.levels : {};
  for (const k of DIFFICULTIES) {
    const r = isObj(levelsRaw[k]) ? levelsRaw[k] : {};
    const base = d.difficulty.levels[k];
    const out = { ...base };
    if (typeof r.name === 'string' && r.name.trim()) out.name = r.name.trim().slice(0, 40);
    if (typeof r.description === 'string') out.description = r.description.slice(0, 300);
    for (const key of Object.keys(base) as (keyof DifficultyRules)[]) {
      if (key === 'name' || key === 'description') continue;
      const lim =
        key === 'enemyCount' || key === 'pickupCount' || key === 'enemyAmmoDrops' ? LIMITS.enemyCount : key === 'startHealth' ? LIMITS.startHealth : LIMITS.percent;
      (out as Record<string, number | string>)[key] = Math.round(clampNum(r[key], lim, base[key] as number));
    }
    // Balance on: a row still holding the old built-in enemy health was never changed by its creator.
    if (BALANCE.on && Math.round(clampNum(r.enemyHealth, LIMITS.percent, -1)) === LEGACY_ENEMY_HEALTH[k]) out.enemyHealth = base.enemyHealth;
    // An Easy never changed from the old built-in one gets the new, much easier numbers (the owner's request).
    if (
      k === 'easy' &&
      out.description === OLD_EASY.description &&
      out.enemyDamage === OLD_EASY.enemyDamage &&
      out.enemyAggression === OLD_EASY.enemyAggression
    )
      Object.assign(out, { description: base.description, enemyDamage: base.enemyDamage, enemyAggression: base.enemyAggression });
    difficulty.levels[k] = out;
  }
  const weapons = d.weapons;
  const wr = isObj(raw.weapons) ? raw.weapons : {};
  // `base`: what is missing gets (the weapon's own numbers); `like`: the game's own weapon it works like.
  const readWeapon = (r: Record<string, unknown>, base: WeaponSettings, like: WeaponId): WeaponSettings => {
    const out: WeaponSettings = {
      damage: clampNum(r.damage, LIMITS.weapon.damage, base.damage),
      shotsPerSecond: clampNum(r.shotsPerSecond, LIMITS.weapon.shotsPerSecond, base.shotsPerSecond),
      magazine: isMelee(like) ? 0 : Math.round(clampNum(r.magazine, LIMITS.weapon.magazine, base.magazine)),
      reload: isMelee(like) ? 0 : clampNum(r.reload, LIMITS.weapon.reload, base.reload),
      range: clampNum(r.range, LIMITS.weapon.range, base.range),
      start: typeof r.start === 'boolean' ? r.start : base.start,
    };
    if (base.archery) {
      const ar = isObj(r.archery) ? r.archery : {};
      const arch = { ...base.archery };
      for (const k of Object.keys(arch) as (keyof ArcherySettings)[]) arch[k] = clampNum(ar[k], LIMITS.archery[k], base.archery[k]);
      out.archery = arch;
    }
    out.aim = normalizeWeaponAim(r.aim, like, base.aim);
    // Recoil, cases and handling: only what the creator changed (missing in older projects: as each weapon comes).
    const feel = normalizeFeel(r.feel);
    if (feel) out.feel = feel;
    // How its shots sound (environmental audio): kept only when set.
    const sound = normalizeSoundTweak(r.sound);
    if (sound) out.sound = sound;
    return out;
  };
  // A game saved before aiming existed (no aim settings) keeps its minigun as it came then: it did not aim
  // (it aims in games made now). Aiming stays off for such a game anyway (normalizeAim). (SAV-28, FXB)
  const preAim = !isObj(raw.aim);
  for (const w of WEAPON_IDS) {
    const base = preAim && w === 'minigun' ? { ...weapons[w], aim: { on: false, style: 'zoom' as const, zoom: 1.3 } } : weapons[w];
    weapons[w] = readWeapon(isObj(wr[w]) ? wr[w] : {}, base, w);
  }
  // Pack weapons: only those the creator changed are stored (and kept for one left out of this version's library).
  for (const [id, r] of Object.entries(wr)) {
    if (isClassicWeapon(id) || !isObj(r)) continue;
    const p = getPackWeapon(id);
    if (p) weapons[id] = readWeapon(r, packWeaponSettings(p), p.base as WeaponId);
    else if (LEFT_OUT_WEAPONS.has(id)) weapons[id] = readWeapon(r, { ...DEFAULT_WEAPONS.pistol, start: false }, 'pistol');
  }
  const enemies = d.enemies;
  const er = isObj(raw.enemies) ? raw.enemies : {};
  const enemyNumbers = (r: Record<string, unknown>, base: EnemySettings): EnemySettings => ({
    health: Math.round(clampNum(r.health, LIMITS.enemy.health, base.health)),
    damage: clampNum(r.damage, LIMITS.enemy.damage, base.damage),
    speed: clampNum(r.speed, LIMITS.enemy.speed, base.speed),
    aggression: Math.round(clampNum(r.aggression, LIMITS.enemy.aggression, base.aggression)),
    sight: clampNum(r.sight, LIMITS.enemy.sight, base.sight),
  });
  for (const e of ENEMY_IDS) enemies[e] = enemyNumbers(isObj(er[e]) ? er[e] : {}, enemies[e]);
  // Library creatures: only the ones the creator changed are stored. A creature whose pack is
  // missing keeps its numbers (the pack may come back); one back at its pack's numbers is dropped.
  for (const [id, r] of Object.entries(er)) {
    if (isClassicEnemy(id) || !isObj(r) || !/^[a-z][a-z0-9_]*$/.test(id)) continue;
    const next = enemyNumbers(r, enemyDefaults(id));
    if (getCreature(id) && sameNumbers(next, enemyDefaults(id))) continue;
    enemies[id] = next;
  }
  const pr = isObj(raw.player) ? raw.player : {};
  const ar = isObj(pr.startAmmo) ? pr.startAmmo : {};
  const player: PlayerSettings = {
    startAmmo: { ...d.player.startAmmo },
    walkSpeed: Math.round(clampNum(pr.walkSpeed, LIMITS.speed, d.player.walkSpeed) * 10) / 10,
    runSpeed: Math.round(clampNum(pr.runSpeed, LIMITS.speed, d.player.runSpeed) * 10) / 10,
    viewBob: Math.round(clampNum(pr.viewBob, LIMITS.viewBob, d.player.viewBob)),
    // STARTW: kept as written (a weapon id); a weapon the game no longer has is skipped when it starts.
    ...(typeof pr.startWeapon === 'string' && /^[a-z][a-z0-9_]{0,63}$/.test(pr.startWeapon) ? { startWeapon: pr.startWeapon as WeaponId } : {}),
  };
  for (const a of AMMO_TYPES) player.startAmmo[a] = Math.round(clampNum(ar[a], LIMITS.startAmmo, d.player.startAmmo[a]));
  // Own sounds and looks: only known names, pointing at an asset id (checked against the assets by the caller).
  const sounds: GameRules['sounds'] = {};
  if (isObj(raw.sounds)) for (const [k, v] of Object.entries(raw.sounds)) if (isSoundId(k) && typeof v === 'string' && v) sounds[k] = v;
  const looks: GameRules['looks'] = {};
  if (isObj(raw.looks)) for (const [k, v] of Object.entries(raw.looks)) if (isLookId(k) && typeof v === 'string' && v) looks[k] = v;
  // Power-ups: each field within the range the Game settings window allows.
  const powerups = d.powerups;
  const pwr = isObj(raw.powerups) ? raw.powerups : {};
  for (const info of POWERS) {
    const r: Record<string, unknown> = isObj(pwr[info.id]) ? (pwr[info.id] as Record<string, unknown>) : {};
    const out: PowerSettings = { ...powerups[info.id] };
    for (const f of info.fields) out[f.key] = clampNum(r[f.key], [f.min, f.max], out[f.key]);
    // PWR: timed ones may last until the end of the round or the entire game (anything else: their seconds).
    delete out.lasts;
    if (isTimed(info.id) && (r.lasts === 'round' || r.lasts === 'game')) out.lasts = r.lasts;
    powerups[info.id] = out;
  }
  const hazards = d.hazards;
  const hr = isObj(raw.hazards) ? raw.hazards : {};
  for (const k of Object.keys(hazards) as HazardKind[]) hazards[k] = clampNum(hr[k], HAZARD_LIMIT, hazards[k]);
  const br = isObj(raw.barrels) ? raw.barrels : {};
  const barrels = d.barrels;
  for (const k of Object.keys(barrels) as (keyof typeof barrels)[]) barrels[k] = clampNum(br[k], BARREL_LIMITS[k], barrels[k]);
  return {
    difficulty,
    weapons,
    enemies,
    player,
    sounds,
    looks,
    powerups,
    hazards,
    hazardEnemies: raw.hazardEnemies !== false,
    hands: normalizeHands(raw.hands),
    barrels,
    multiplayer: normalizeMultiplayer(raw.multiplayer),
    flashlight: normalizeFlashlight(raw.flashlight),
    aim: normalizeAim(raw.aim),
  };
}

/** Does a placed thing appear on this difficulty (its own tick boxes)? */
export function appearsOn(thing: Thing, d: Difficulty): boolean {
  return thing.props[d] !== false;
}

/**
 * The "enemy count" and "pickup count" percentages thin out what is placed
 * on a map. Which ones are left out is fixed by each thing's id, so the same
 * map always plays the same way on the same difficulty.
 */
export function keptByCount(thing: Thing, percent: number): boolean {
  if (percent >= 100) return true;
  if (percent <= 0) return false;
  let h = 2166136261;
  for (let i = 0; i < thing.id.length; i++) {
    h ^= thing.id.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 1000) / 10 < percent;
}

/** Every word in the map's story and the project's (events, cutscenes, objectives, dialogues, sequences): the objects they name are among them. */
export function storyWords(level: Level, story?: Story | null): Set<string> {
  const out = new Set<string>();
  const walk = (v: unknown): void => {
    if (typeof v === 'string') out.add(v);
    else if (Array.isArray(v)) for (const x of v) walk(x);
    else if (v && typeof v === 'object') for (const x of Object.values(v)) walk(x);
  };
  walk(level.story);
  if (story) walk(story);
  return out;
}

/**
 * An enemy or creature made friendly in its Properties ("Friendly"): it does not fight, does not count as an enemy,
 * and can be talked to. (A friendly creature from the library is friendly by nature: see canTalk.)
 */
export const isFriendly = (t: Pick<Thing, 'type' | 'props'>): boolean => t.type.startsWith('enemy_') && t.props.friendly === true;

/**
 * Counts as an enemy: kill counts, "Every enemy is defeated", the difficulty's enemy count. A classic enemy, or a
 * hostile or defensive creature from the library, unless made friendly; animals and friends do not. Every check of
 * this kind goes through here (the running game: countsAsFoe on the creature it made from the object).
 */
export function isFoe(t: Pick<Thing, 'type' | 'props'>): boolean {
  if (!t.type.startsWith('enemy_') || isFriendly(t)) return false;
  const id = t.type.slice(6);
  return isClassicEnemy(id) || getCreature(id)?.counts === true;
}

/** A boss: the Warlord, a library boss, or any enemy marked as one (never one made friendly). */
export function isBossThing(t: Thing): boolean {
  if (isFriendly(t)) return false;
  return t.type === 'enemy_boss' || t.props.boss === true || (t.type.startsWith('enemy_') && getCreature(t.type.slice(6))?.boss === true);
}

/**
 * The enemies the difficulty's enemy count leaves out of a map (their ids). It
 * never leaves out a boss or an enemy the story names (an event, a cutscene, an
 * objective, a dialogue line), and never every enemy of a map whose story
 * waits for every enemy to be defeated: the first one placed stays.
 * Hidden enemies (an event shows them) are never left out, nor anything that is not an enemy (animals and friends,
 * an enemy made friendly too: see isFoe).
 */
export function thinnedEnemies(level: Level, story: Story | null | undefined, d: Difficulty, percent: number): Set<string> {
  const out = new Set<string>();
  if (percent >= 100) return out;
  const named = storyWords(level, story);
  let left = 0;
  let first: Thing | null = null;
  for (const f of level.floors)
    for (const t of f.things) {
      if (!isFoe(t) || t.props[d] === false) continue;
      if (t.props.hidden === true || keptByCount(t, percent) || isBossThing(t) || named.has(t.id)) {
        left++;
        continue;
      }
      out.add(t.id);
      if (!first) first = t;
    }
  const ls = level.story;
  const waits = !!ls && (ls.events.some((e) => e.trigger.kind === 'all_killed') || (ls.objectives ?? []).some((o) => o.goal === 'kill_all'));
  if (waits && !left && first) out.delete(first.id);
  return out;
}

const sameNumbers = (a: EnemySettings, b: EnemySettings) =>
  a.health === b.health && a.damage === b.damage && a.speed === b.speed && a.aggression === b.aggression && a.sight === b.sight;

/** A creature's built-in numbers: a classic enemy's defaults, or the numbers in its pack (a zombie's when it is unknown). */
export function enemyDefaults(id: EnemyId): EnemySettings {
  return { ...(DEFAULT_ENEMIES[id] ?? DEFAULT_ENEMIES.zombie) };
}

/** A creature's numbers in this game: what the creator set in Game settings, or its built-in numbers. */
export function enemySettingsOf(settings: Pick<GameSettings, 'enemies'>, id: EnemyId): EnemySettings {
  return settings.enemies[id] ?? enemyDefaults(id);
}

/**
 * Game settings' enemy numbers with one creature's numbers changed. A library creature
 * set back to its pack's numbers is taken out, so the settings never fill up with copies.
 */
export function withEnemySettings(enemies: GameSettings['enemies'], id: EnemyId, value: EnemySettings): GameSettings['enemies'] {
  const out = { ...enemies };
  if (!isClassicEnemy(id) && sameNumbers(value, enemyDefaults(id))) delete out[id];
  else out[id] = { ...value };
  return out;
}

/** An enemy's numbers for one placed enemy on one difficulty. */
export function enemyStats(settings: GameSettings, id: EnemyId, thing: Thing | null, d: Difficulty): EnemySettings {
  const base = enemySettingsOf(settings, id);
  const rules = settings.difficulty.levels[d];
  const own = (k: keyof EnemySettings) => {
    const v = thing?.props[k];
    return typeof v === 'number' && Number.isFinite(v) ? clampNum(v, LIMITS.enemy[k], base[k]) : base[k];
  };
  // Balance on: a built-in library creature nobody changed (no number in Game settings, none on the placed enemy) follows the health curve.
  const mine = settings.enemies[id] as EnemySettings | undefined;
  const curved =
    BALANCE.on &&
    !isClassicEnemy(id) &&
    !(mine !== undefined && !sameNumbers(mine, enemyDefaults(id))) &&
    typeof thing?.props.health !== 'number';
  const health = curved ? libraryHealth(own('health')) : own('health');
  return {
    health: Math.max(1, Math.round((health * rules.enemyHealth) / 100)),
    damage: (own('damage') * rules.enemyDamage) / 100,
    speed: (own('speed') * rules.enemySpeed) / 100,
    aggression: Math.min(100, (own('aggression') * rules.enemyAggression) / 100),
    sight: (own('sight') * rules.enemySight) / 100,
  };
}
