/**
 * The Weapon Studio's weapon: what the creator designed, kept in the project (versioned, repaired on load). It works
 * like one of the game's own weapons (its `base`: how it fires, what ammunition it uses, what it shoots) with its own
 * name, numbers, pictures, sounds and effects.
 *
 * Only settings the game really applies are offered (see ENGINE_READS): a number here that the game ignored would be
 * a lie, so a field is listed there only once the game reads it.
 */
import { AIM_STYLES, type AimStyle } from '../project/aiming';
import { normalizeFeel, type FeelOverrides } from '../project/feel';
import type { WeaponId } from '../project/types';

export const DESIGN_VERSION = 1;

export type WeaponFamily = 'firearm' | 'shotgun' | 'launcher' | 'energy' | 'melee' | 'bow' | 'crossbow';
export type FireMode = 'semi' | 'auto' | 'burst';
export type ReloadStyle = 'magazine' | 'shells' | 'single';
export type Rarity = 'common' | 'uncommon' | 'rare' | 'epic' | 'legendary';
export const RARITIES: readonly Rarity[] = ['common', 'uncommon', 'rare', 'epic', 'legendary'];
export type DotKind = 'fire' | 'poison' | 'shock';

export interface AdsDesign {
  on: boolean;
  /** How it aims: along its own sights, a red dot, through a scope… (src/project/aiming.ts AIM_STYLES). */
  style: AimStyle;
  /** How many times closer while aiming (1.1 to 10). */
  zoom: number;
  /** Seconds to raise the weapon to aim. */
  time: number;
  /** Shots stray this much while aiming, in percent of hip fire. */
  spread: number;
  /** Kick while aiming, in percent of hip fire. */
  recoil: number;
  /** Walking speed while aiming, in percent. */
  move: number;
  /** Turning speed while aiming, in percent. */
  sensitivity: number;
}

export interface WeaponStats {
  // ---- damage
  /** Per bullet, pellet, arrow or hit. */
  damage: number;
  /** Each hit is this much more or less at random, in percent (0: always the same). */
  damageSpread: number;
  /** Chance of a critical hit, in percent, and what it multiplies by. */
  critChance: number;
  critMult: number;
  /** Damage times this on the top fifth of a body. */
  headshot: number;
  /** Full damage up to falloffStart cells, falling to falloffMin percent at falloffEnd. */
  falloffStart: number;
  falloffEnd: number;
  falloffMin: number;
  /** Launchers: blast radius in cells. */
  blastRadius: number;
  /** Cells a hit pushes an enemy back. */
  knockback: number;
  /** Chance a hit makes an enemy flinch, in percent. */
  stagger: number;
  /** Damage over time after a hit: per second, for how long, and what it looks like. */
  dotDamage: number;
  dotSeconds: number;
  dotKind: DotKind;
  // ---- firing
  fireMode: FireMode;
  shotsPerSecond: number;
  /** Shots in each burst (burst mode). */
  burst: number;
  pellets: number;
  /** How far shots stray, in degrees. */
  spread: number;
  /**
   * Degrees the muzzle rises each shot (the view follows part of it: its Feel), and seconds to settle back.
   * The game applies both (src/project/feel.ts, through the design's feel).
   */
  recoil: number;
  recoilRecovery: number;
  /** Seconds the barrels spin before the first shot. */
  spinUp: number;
  // ---- ammunition and reloading
  magazine: number;
  ammoPerShot: number;
  infiniteAmmo: boolean;
  /** Seconds to reload with rounds still in it (tactical), and from empty (it also has to be chambered). */
  reload: number;
  reloadEmpty: number;
  reloadStyle: ReloadStyle;
  // ---- reach and what flies
  /** How far a shot reaches, in cells. */
  range: number;
  /** Cells a second for what flies (rockets, grenades, plasma, arrows, bolts). */
  projectileSpeed: number;
  /** Drop in flight, in percent of normal. */
  gravity: number;
  /** Enemies one shot passes through. */
  pierce: number;
  // ---- melee
  /** Seconds from the start of a swing to when it lands. */
  hitAt: number;
  heavyDamage: number;
  /** Seconds a heavy attack takes. */
  heavyTime: number;
  // ---- bows and crossbows (standard arrows and bolts)
  /** Seconds to draw fully (0: no drawing, shoots at once). */
  draw: number;
  /** Strength with no draw, in percent. */
  minPower: number;
  /** Chance an arrow or bolt can be picked up again, in percent. */
  recover: number;
  // ---- handling
  /** Seconds to bring it up when switching to it. */
  switchTime: number;
  /** Walking speed while it is held, in percent. */
  moveSpeed: number;
  rarity: Rarity;
  tier: number;
  tags: string[];
  /** Damage times this against each kind of creature (creature id → ×). */
  vsCreatures: Record<string, number>;
  ads: AdsDesign;
}

/** Pictures: the first-person sprite sheet (idle, fire…, reload…, draw…, aim, aimfire) and the pickup, from the library. */
export interface WeaponLook {
  /** What it looks like, in words (what the art was made from). */
  words: string;
  sheet?: string;
  pickup?: string;
  /** The player's hands (Game settings → Hands) are drawn holding it. */
  hands: boolean;
  /** Size on screen (1 = as drawn) and where it sits (pixels on a 640 × 400 screen). */
  scale: number;
  x: number;
  y: number;
  /** Where the muzzle is on a frame, and where the sights line up on an aim frame (0 to 1 across and down the frame). */
  muzzle?: [number, number];
  sight?: [number, number];
}

export interface WeaponSound {
  /** A built-in weapon sound (src/runtime/sound.ts WEAPON_SOUNDS) at a pitch, or one of the project's sounds. */
  preset?: string;
  pitch?: number;
  asset?: string;
  volume?: number;
}

export interface WeaponEffects {
  /** How much the muzzle flash lights the room, 0 to 1. */
  flash: number;
  flashColor: string;
  /** Spent cases fly out; shots leave tracers. */
  casings: boolean;
  tracers: boolean;
  /** Own animated muzzle flash and impact (sprite sheets from the library). */
  muzzle?: string;
  impact?: string;
}

export interface WeaponDesign {
  v: number;
  /** "ws_…": the id the game knows it by. */
  id: string;
  name: string;
  category: string;
  /** The game's own weapon it works like. */
  base: WeaponId;
  stats: WeaponStats;
  look: WeaponLook;
  sounds: Partial<Record<'fire' | 'reload' | 'empty' | 'switch' | 'swing' | 'impact', WeaponSound>>;
  effects: WeaponEffects;
  /** The player has it from the start. */
  start: boolean;
  /** Notes the creator keeps (and what the reader understood when it was described). */
  notes: string;
  /** Its feel as changed in the Feel tab, from its kind's (recoil, cases, handling: src/project/feel.ts). Absent: as it comes. */
  feel?: FeelOverrides;
}

export interface CategoryInfo {
  id: string;
  name: string;
  family: WeaponFamily;
  base: WeaponId;
  /** Its heading in menus. */
  group: 'Firearms' | 'Heavy and energy' | 'Melee' | 'Bows and crossbows';
  /** Words that name it, for the reader. */
  words: string[];
  stats: Partial<WeaponStats>;
}

const C = (id: string, name: string, family: WeaponFamily, base: WeaponId, group: CategoryInfo['group'], words: string, stats: Partial<WeaponStats>): CategoryInfo => ({
  id,
  name,
  family,
  base,
  group,
  words: words.split(','),
  stats,
});

/** Every kind of weapon the studio makes, with numbers in line with the game's own weapons. */
// prettier-ignore
export const CATEGORIES: readonly CategoryInfo[] = [
  C('pistol', 'Pistol', 'firearm', 'pistol', 'Firearms', 'pistol,handgun,sidearm,9mm,glock', { damage: 14, shotsPerSecond: 3.3, magazine: 12, reload: 1.1, reloadEmpty: 1.4, spread: 0.7, range: 40, recoil: 1.2 }),
  C('revolver', 'Revolver', 'firearm', 'magnum', 'Firearms', 'revolver,magnum,six-shooter,hand cannon', { damage: 45, shotsPerSecond: 1.7, magazine: 6, reload: 1.9, reloadEmpty: 1.9, reloadStyle: 'single', spread: 0.35, range: 50, recoil: 4 }),
  C('shotgun', 'Shotgun', 'shotgun', 'shotgun', 'Firearms', 'shotgun,scattergun,pump,boomstick', { damage: 9, pellets: 7, shotsPerSecond: 1.05, magazine: 8, reload: 1.8, reloadEmpty: 2.3, reloadStyle: 'shells', spread: 4.9, range: 24, recoil: 5, falloffStart: 8, falloffEnd: 24, falloffMin: 40 }),
  C('double', 'Double-barrel shotgun', 'shotgun', 'double', 'Firearms', 'double-barrel,double barrel,sawn-off,sawed-off,coach gun', { damage: 9, pellets: 16, shotsPerSecond: 0.7, magazine: 2, reload: 1.6, reloadEmpty: 1.6, spread: 6.9, range: 20, recoil: 7, falloffStart: 6, falloffEnd: 20, falloffMin: 30 }),
  C('assault-rifle', 'Assault rifle', 'firearm', 'rifle', 'Firearms', 'assault rifle,rifle,carbine,ar,ak', { damage: 11, shotsPerSecond: 10, fireMode: 'auto', magazine: 30, reload: 1.6, reloadEmpty: 2.1, spread: 1.7, range: 40, recoil: 1.5 }),
  C('burst-rifle', 'Burst-fire rifle', 'firearm', 'rifle', 'Firearms', 'burst rifle,burst-fire,burst fire,three-round', { damage: 13, shotsPerSecond: 8, fireMode: 'burst', burst: 3, magazine: 30, reload: 1.7, reloadEmpty: 2.2, spread: 1.2, range: 45, recoil: 1.4 }),
  C('smg', 'Submachine gun', 'firearm', 'smg', 'Firearms', 'smg,submachine,sub-machine,machine pistol,uzi', { damage: 8, shotsPerSecond: 13, fireMode: 'auto', magazine: 40, reload: 1.4, reloadEmpty: 1.8, spread: 2.6, range: 30, recoil: 1 }),
  C('machine-gun', 'Light machine gun', 'firearm', 'rifle', 'Firearms', 'machine gun,lmg,light machine gun,squad automatic', { damage: 12, shotsPerSecond: 11, fireMode: 'auto', magazine: 100, reload: 3, reloadEmpty: 3.6, spread: 2.4, range: 45, recoil: 1.8, moveSpeed: 85 }),
  C('minigun', 'Minigun', 'firearm', 'minigun', 'Heavy and energy', 'minigun,gatling,chaingun,rotary', { damage: 9, shotsPerSecond: 18, fireMode: 'auto', magazine: 120, reload: 2.6, reloadEmpty: 2.6, spread: 2.9, range: 36, spinUp: 0.5, recoil: 0.8, moveSpeed: 75 }),
  C('sniper', 'Sniper rifle', 'firearm', 'sniper', 'Firearms', 'sniper,anti-materiel,long rifle', { damage: 110, shotsPerSecond: 0.77, magazine: 5, reload: 2.4, reloadEmpty: 3, spread: 2, range: 120, recoil: 6, headshot: 2, ads: { on: true, style: 'scope', zoom: 4, time: 0.3, spread: 5, recoil: 60, move: 50, sensitivity: 40 } }),
  C('marksman', 'Marksman rifle', 'firearm', 'rifle', 'Firearms', 'marksman,dmr,battle rifle,semi-auto rifle', { damage: 38, shotsPerSecond: 2.5, magazine: 10, reload: 1.9, reloadEmpty: 2.4, spread: 0.6, range: 80, recoil: 3, headshot: 1.8 }),
  C('rocket-launcher', 'Rocket launcher', 'launcher', 'rocket', 'Heavy and energy', 'rocket launcher,rocket,bazooka,rpg', { damage: 90, shotsPerSecond: 1, magazine: 1, reload: 1.2, reloadEmpty: 1.2, spread: 0, range: 60, blastRadius: 2.5, projectileSpeed: 18, recoil: 4, moveSpeed: 85 }),
  C('grenade-launcher', 'Grenade launcher', 'launcher', 'grenade', 'Heavy and energy', 'grenade launcher,grenade,thumper,noob tube', { damage: 80, shotsPerSecond: 1.33, magazine: 6, reload: 2.2, reloadEmpty: 2.6, reloadStyle: 'shells', spread: 0, range: 40, blastRadius: 2.2, projectileSpeed: 14, gravity: 100, recoil: 3 }),
  C('energy', 'Energy weapon', 'energy', 'plasma', 'Heavy and energy', 'energy,plasma,laser,blaster,pulse,ray gun,raygun,phaser', { damage: 16, shotsPerSecond: 9, fireMode: 'auto', magazine: 50, reload: 2, reloadEmpty: 2, spread: 1.1, range: 60, projectileSpeed: 30, recoil: 0.6 }),
  C('alien', 'Alien weapon', 'energy', 'plasma', 'Heavy and energy', 'alien,xeno,bio-weapon,organic gun', { damage: 20, shotsPerSecond: 6, fireMode: 'auto', magazine: 40, reload: 2.2, reloadEmpty: 2.2, spread: 1.4, range: 55, projectileSpeed: 26, dotDamage: 4, dotSeconds: 3, dotKind: 'poison' }),
  C('experimental', 'Experimental weapon', 'energy', 'plasma', 'Heavy and energy', 'experimental,prototype,tesla,lightning gun,arc', { damage: 24, shotsPerSecond: 4, fireMode: 'auto', magazine: 30, reload: 2.4, reloadEmpty: 2.4, spread: 0.8, range: 45, projectileSpeed: 34, dotDamage: 6, dotSeconds: 2, dotKind: 'shock' }),
  C('knife', 'Knife', 'melee', 'knife', 'Melee', 'knife,combat knife,blade,shiv', { damage: 25, shotsPerSecond: 2.4, range: 1.25, hitAt: 0.07, heavyDamage: 45, heavyTime: 0.7 }),
  C('dagger', 'Dagger', 'melee', 'knife', 'Melee', 'dagger,stiletto,dirk,kris', { damage: 22, shotsPerSecond: 2.8, range: 1.15, hitAt: 0.06, critChance: 15, critMult: 2, heavyDamage: 40, heavyTime: 0.6 }),
  C('sword', 'Sword', 'melee', 'axe', 'Melee', 'sword,katana,sabre,saber,longsword,machete,cutlass', { damage: 45, shotsPerSecond: 1.6, range: 1.6, hitAt: 0.16, heavyDamage: 80, heavyTime: 1 }),
  C('axe', 'Axe', 'melee', 'axe', 'Melee', 'axe,hatchet,fire axe', { damage: 55, shotsPerSecond: 1.33, range: 1.5, hitAt: 0.2, heavyDamage: 95, heavyTime: 1.1 }),
  C('battle-axe', 'Battle axe', 'melee', 'axe', 'Melee', 'battle axe,battleaxe,great axe,greataxe,bardiche', { damage: 85, shotsPerSecond: 0.8, range: 1.7, hitAt: 0.32, heavyDamage: 150, heavyTime: 1.6, knockback: 1, moveSpeed: 85 }),
  C('hammer', 'Hammer', 'melee', 'axe', 'Melee', 'hammer,sledgehammer,warhammer,maul,mallet', { damage: 70, shotsPerSecond: 0.9, range: 1.5, hitAt: 0.3, heavyDamage: 130, heavyTime: 1.5, knockback: 1.5, stagger: 60, moveSpeed: 88 }),
  C('club', 'Club', 'melee', 'axe', 'Melee', 'club,bat,baseball bat,crowbar,pipe,baton,mace', { damage: 40, shotsPerSecond: 1.5, range: 1.4, hitAt: 0.16, heavyDamage: 70, heavyTime: 1, knockback: 0.6, stagger: 40 }),
  C('spear', 'Spear', 'melee', 'axe', 'Melee', 'spear,pike,lance,halberd,trident', { damage: 50, shotsPerSecond: 1.2, range: 2.2, hitAt: 0.2, heavyDamage: 90, heavyTime: 1.2 }),
  C('staff', 'Staff', 'melee', 'axe', 'Melee', 'staff,quarterstaff,bo,rod', { damage: 35, shotsPerSecond: 1.6, range: 1.9, hitAt: 0.14, heavyDamage: 60, heavyTime: 0.9, stagger: 30 }),
  C('improvised', 'Improvised weapon', 'melee', 'axe', 'Melee', 'improvised,wrench,shovel,frying pan,plank,chair leg,golf club', { damage: 38, shotsPerSecond: 1.3, range: 1.4, hitAt: 0.18, heavyDamage: 65, heavyTime: 1.1 }),
  C('bow', 'Bow', 'bow', 'longbow', 'Bows and crossbows', 'bow,longbow,shortbow,recurve,compound bow', { damage: 40, shotsPerSecond: 1.4, magazine: 1, reload: 0.35, reloadEmpty: 0.35, range: 60, projectileSpeed: 30, gravity: 60, draw: 0.8, minPower: 25, headshot: 2, critChance: 5, critMult: 1.5, recover: 50, spread: 1 }),
  C('crossbow', 'Crossbow', 'crossbow', 'crossbow', 'Bows and crossbows', 'crossbow,arbalest,repeater,hand crossbow', { damage: 60, shotsPerSecond: 0.7, magazine: 1, reload: 1.3, reloadEmpty: 1.3, range: 70, projectileSpeed: 40, gravity: 35, draw: 0, minPower: 100, headshot: 2, critChance: 5, critMult: 1.5, pierce: 1, recover: 50, spread: 0.6 }),
];

export const categoryOf = (id: string): CategoryInfo => CATEGORIES.find((c) => c.id === id) ?? CATEGORIES[0];

/** Every number at its plain default; a category then sets its own. */
export function baseStats(): WeaponStats {
  return {
    damage: 10,
    damageSpread: 0,
    critChance: 0,
    critMult: 2,
    headshot: 1,
    falloffStart: 0,
    falloffEnd: 0,
    falloffMin: 100,
    blastRadius: 0,
    knockback: 0,
    stagger: 0,
    dotDamage: 0,
    dotSeconds: 0,
    dotKind: 'fire',
    fireMode: 'semi',
    shotsPerSecond: 2,
    burst: 3,
    pellets: 1,
    spread: 1,
    recoil: 1,
    recoilRecovery: 0.25,
    spinUp: 0,
    magazine: 10,
    ammoPerShot: 1,
    infiniteAmmo: false,
    reload: 1.5,
    reloadEmpty: 1.8,
    reloadStyle: 'magazine',
    range: 40,
    projectileSpeed: 0,
    gravity: 0,
    pierce: 0,
    hitAt: 0,
    heavyDamage: 0,
    heavyTime: 1,
    draw: 0,
    minPower: 100,
    recover: 0,
    switchTime: 0.4,
    moveSpeed: 100,
    rarity: 'common',
    tier: 1,
    tags: [],
    vsCreatures: {},
    ads: { on: false, style: 'iron', zoom: 1.5, time: 0.2, spread: 50, recoil: 70, move: 70, sensitivity: 75 },
  };
}

export function statsFor(category: string): WeaponStats {
  const c = categoryOf(category);
  const s = { ...baseStats(), ...c.stats };
  if (c.family === 'melee') Object.assign(s, { magazine: 0, reload: 0, reloadEmpty: 0, spread: 0, recoil: 0, pellets: 1 });
  if (!c.stats.ads) s.ads = { ...baseStats().ads, on: c.family !== 'melee' };
  return s;
}

/** A new weapon of a kind, with its defaults. */
export function newDesign(category: string, name?: string, id = `ws_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`): WeaponDesign {
  const c = categoryOf(category);
  return {
    v: DESIGN_VERSION,
    id,
    name: (name ?? c.name).slice(0, 60),
    category: c.id,
    base: c.base,
    stats: statsFor(c.id),
    look: { words: '', hands: true, scale: 1, x: 0, y: 0 },
    sounds: {},
    effects: { flash: c.family === 'melee' || c.family === 'bow' || c.family === 'crossbow' ? 0 : 0.7, flashColor: '#ffd27a', casings: c.family === 'firearm' || c.family === 'shotgun', tracers: c.family === 'firearm' },
    start: false,
    notes: '',
  };
}

/** Which numbers make sense for a kind of weapon (a battle axe has no magazine). */
export const FIELDS_BY_FAMILY: Record<WeaponFamily, readonly (keyof WeaponStats)[]> = {
  firearm: ['damage', 'damageSpread', 'critChance', 'critMult', 'headshot', 'falloffStart', 'falloffEnd', 'falloffMin', 'knockback', 'stagger', 'fireMode', 'shotsPerSecond', 'burst', 'spread', 'recoil', 'recoilRecovery', 'spinUp', 'magazine', 'ammoPerShot', 'infiniteAmmo', 'reload', 'reloadEmpty', 'reloadStyle', 'range', 'pierce', 'switchTime', 'moveSpeed', 'ads'],
  shotgun: ['damage', 'damageSpread', 'critChance', 'critMult', 'headshot', 'falloffStart', 'falloffEnd', 'falloffMin', 'knockback', 'stagger', 'fireMode', 'shotsPerSecond', 'pellets', 'spread', 'recoil', 'recoilRecovery', 'magazine', 'ammoPerShot', 'infiniteAmmo', 'reload', 'reloadEmpty', 'reloadStyle', 'range', 'switchTime', 'moveSpeed', 'ads'],
  launcher: ['damage', 'blastRadius', 'knockback', 'stagger', 'dotDamage', 'dotSeconds', 'dotKind', 'shotsPerSecond', 'spread', 'recoil', 'recoilRecovery', 'magazine', 'ammoPerShot', 'infiniteAmmo', 'reload', 'reloadEmpty', 'reloadStyle', 'range', 'projectileSpeed', 'gravity', 'switchTime', 'moveSpeed', 'ads'],
  energy: ['damage', 'damageSpread', 'critChance', 'critMult', 'headshot', 'knockback', 'stagger', 'dotDamage', 'dotSeconds', 'dotKind', 'fireMode', 'shotsPerSecond', 'burst', 'spread', 'recoil', 'recoilRecovery', 'spinUp', 'magazine', 'ammoPerShot', 'infiniteAmmo', 'reload', 'reloadEmpty', 'range', 'projectileSpeed', 'switchTime', 'moveSpeed', 'ads'],
  melee: ['damage', 'damageSpread', 'critChance', 'critMult', 'headshot', 'knockback', 'stagger', 'dotDamage', 'dotSeconds', 'dotKind', 'shotsPerSecond', 'range', 'hitAt', 'heavyDamage', 'heavyTime', 'switchTime', 'moveSpeed'],
  bow: ['damage', 'critChance', 'critMult', 'headshot', 'knockback', 'shotsPerSecond', 'spread', 'reload', 'range', 'projectileSpeed', 'gravity', 'pierce', 'draw', 'minPower', 'recover', 'switchTime', 'moveSpeed', 'ads'],
  crossbow: ['damage', 'critChance', 'critMult', 'headshot', 'knockback', 'shotsPerSecond', 'spread', 'reload', 'range', 'projectileSpeed', 'gravity', 'pierce', 'minPower', 'recover', 'switchTime', 'moveSpeed', 'ads'],
};
/** Always offered whatever the kind. */
export const COMMON_FIELDS: readonly (keyof WeaponStats)[] = ['rarity', 'tier', 'tags', 'vsCreatures'];

/**
 * The numbers the game applies to a Weapon Studio weapon, by kind. A field is added here only together with the game
 * code that reads it and a test; the studio shows only these, so no control does nothing. (Kept in step with
 * src/weaponstudio/engine.ts.)
 */
export const ENGINE_READS: Record<WeaponFamily, ReadonlySet<keyof WeaponStats>> = (() => {
  const all: (keyof WeaponStats)[] = ['damage', 'shotsPerSecond', 'magazine', 'reload', 'range', 'rarity', 'tier', 'tags'];
  const set = (...more: (keyof WeaponStats)[]) => new Set<keyof WeaponStats>([...all, ...more]);
  const archery: (keyof WeaponStats)[] = ['draw', 'minPower', 'projectileSpeed', 'gravity', 'spread', 'headshot', 'critChance', 'critMult', 'pierce', 'recover'];
  // fireMode: full auto (held fire keeps shooting), semi-automatic (one shot a press) or bursts (runtime/game.ts, def.semi
  // and def.burst). ads: aiming on/off, its style and zoom (project/rules.ts packWeaponSettings, studio.aim).
  // reloadEmpty: the reload from an empty magazine (runtime/game.ts startReload, def.reloadEmpty, with its own pictures).
  // headshot, critChance/critMult, falloff*: def.hit (runtime/game.ts studioHit, for bullets, pellets, swings and energy shots);
  // knockback and stagger: def.hit too (runtime/game.ts studioImpact, enemies.ts knock and flinch).
  const hits: (keyof WeaponStats)[] = ['headshot', 'critChance', 'critMult', 'knockback', 'stagger'];
  const falloff: (keyof WeaponStats)[] = ['falloffStart', 'falloffEnd', 'falloffMin'];
  // infiniteAmmo, ammoPerShot: def.infinite and def.ammoPerShot (runtime/game.ts fire).
  const ammo: (keyof WeaponStats)[] = ['infiniteAmmo', 'ammoPerShot'];
  // dotDamage, dotSeconds, dotKind: def.hit.dot (runtime/game.ts studioImpact and enemyDot), for swings and energy shots.
  const dot: (keyof WeaponStats)[] = ['dotDamage', 'dotSeconds', 'dotKind'];
  // recoil, recoilRecovery (and ads.recoil): the weapon's feel (engine.ts studioFeel → runtime/game.ts shotFeel).
  const kick: (keyof WeaponStats)[] = ['recoil', 'recoilRecovery'];
  return {
    firearm: set('pellets', 'spread', 'burst', 'spinUp', 'fireMode', 'ads', 'reloadEmpty', ...hits, ...falloff, ...ammo, ...kick),
    shotgun: set('pellets', 'spread', 'fireMode', 'ads', 'reloadEmpty', ...hits, ...falloff, ...ammo, ...kick),
    launcher: set('ads', 'reloadEmpty', ...ammo, ...kick),
    energy: set('spread', 'burst', 'spinUp', 'fireMode', 'ads', 'reloadEmpty', ...hits, ...ammo, ...dot, ...kick),
    melee: set('hitAt', 'heavyDamage', 'heavyTime', ...hits, ...dot),
    bow: set(...archery, 'ads'),
    crossbow: set(...archery, 'ads'),
  };
})();

export function fieldsFor(category: string): (keyof WeaponStats)[] {
  const fam = categoryOf(category).family;
  return [...FIELDS_BY_FAMILY[fam], ...COMMON_FIELDS].filter((f) => ENGINE_READS[fam].has(f));
}

// ---------------------------------------------------------------- repairing

/** Limits for each number: [min, max]. */
export const LIMITS: Partial<Record<keyof WeaponStats, [number, number]>> = {
  damage: [0, 1000],
  damageSpread: [0, 90],
  critChance: [0, 100],
  critMult: [1, 10],
  headshot: [1, 10],
  falloffStart: [0, 200],
  falloffEnd: [0, 200],
  falloffMin: [0, 100],
  blastRadius: [0, 10],
  knockback: [0, 5],
  stagger: [0, 100],
  dotDamage: [0, 100],
  dotSeconds: [0, 20],
  shotsPerSecond: [0.1, 30],
  burst: [2, 10],
  pellets: [1, 32],
  spread: [0, 30],
  recoil: [0, 20],
  recoilRecovery: [0.02, 3],
  spinUp: [0, 3],
  magazine: [0, 999],
  ammoPerShot: [1, 50],
  reload: [0, 10],
  reloadEmpty: [0, 10],
  range: [0.5, 200],
  projectileSpeed: [0, 120],
  gravity: [0, 300],
  pierce: [0, 10],
  hitAt: [0, 2],
  heavyDamage: [0, 2000],
  heavyTime: [0.1, 5],
  draw: [0, 5],
  minPower: [0, 100],
  recover: [0, 100],
  switchTime: [0, 3],
  moveSpeed: [20, 150],
  tier: [1, 5],
};

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const numIn = (v: unknown, [lo, hi]: [number, number], d: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
const str = (v: unknown, max: number, d = '') => (typeof v === 'string' ? v.slice(0, max) : d);
const point = (v: unknown): [number, number] | null =>
  Array.isArray(v) && v.length === 2 && v.every((n) => typeof n === 'number' && Number.isFinite(n)) ? [Math.min(1, Math.max(0, v[0])), Math.min(1, Math.max(0, v[1]))] : null;

function normStats(raw: unknown, d: WeaponStats): WeaponStats {
  const r = isObj(raw) ? raw : {};
  const out = { ...d };
  for (const k of Object.keys(LIMITS) as (keyof WeaponStats)[]) (out as unknown as Record<string, unknown>)[k] = numIn(r[k], LIMITS[k]!, d[k] as number);
  out.fireMode = r.fireMode === 'auto' || r.fireMode === 'burst' || r.fireMode === 'semi' ? r.fireMode : d.fireMode;
  out.reloadStyle = r.reloadStyle === 'shells' || r.reloadStyle === 'single' || r.reloadStyle === 'magazine' ? r.reloadStyle : d.reloadStyle;
  out.dotKind = r.dotKind === 'poison' || r.dotKind === 'shock' || r.dotKind === 'fire' ? r.dotKind : d.dotKind;
  out.infiniteAmmo = typeof r.infiniteAmmo === 'boolean' ? r.infiniteAmmo : d.infiniteAmmo;
  out.rarity = (RARITIES as readonly unknown[]).includes(r.rarity) ? (r.rarity as Rarity) : d.rarity;
  out.tier = Math.round(out.tier);
  out.pellets = Math.round(out.pellets);
  out.burst = Math.round(out.burst);
  out.magazine = Math.round(out.magazine);
  out.pierce = Math.round(out.pierce);
  out.tags = Array.isArray(r.tags) ? [...new Set(r.tags.filter((t): t is string => typeof t === 'string').map((t) => t.trim().slice(0, 24)).filter(Boolean))].slice(0, 16) : d.tags;
  out.vsCreatures = {};
  if (isObj(r.vsCreatures)) for (const [k, v] of Object.entries(r.vsCreatures).slice(0, 64)) if (typeof v === 'number' && Number.isFinite(v)) out.vsCreatures[k.slice(0, 60)] = Math.min(10, Math.max(0, v));
  const a = isObj(r.ads) ? r.ads : {};
  out.ads = {
    on: typeof a.on === 'boolean' ? a.on : d.ads.on,
    style: AIM_STYLES.some((s) => s.id === a.style) ? (a.style as AimStyle) : d.ads.style,
    zoom: numIn(a.zoom, [1.1, 10], d.ads.zoom),
    time: numIn(a.time, [0.05, 2], d.ads.time),
    spread: numIn(a.spread, [0, 200], d.ads.spread),
    recoil: numIn(a.recoil, [0, 200], d.ads.recoil),
    move: numIn(a.move, [10, 100], d.ads.move),
    sensitivity: numIn(a.sensitivity, [10, 200], d.ads.sensitivity),
  };
  if (out.falloffEnd < out.falloffStart) out.falloffEnd = out.falloffStart;
  return out;
}

function normSound(raw: unknown): WeaponSound | undefined {
  if (!isObj(raw)) return undefined;
  const s: WeaponSound = {};
  if (typeof raw.preset === 'string' && raw.preset) s.preset = raw.preset.slice(0, 40);
  if (typeof raw.asset === 'string' && raw.asset) s.asset = raw.asset.slice(0, 120);
  if (typeof raw.pitch === 'number' && Number.isFinite(raw.pitch)) s.pitch = Math.min(3, Math.max(0.25, raw.pitch));
  if (typeof raw.volume === 'number' && Number.isFinite(raw.volume)) s.volume = Math.min(2, Math.max(0, raw.volume));
  return s.preset || s.asset ? s : undefined;
}

/**
 * A weapon read from a project file, repaired: unknown kinds become a pistol, numbers are kept in range, missing parts
 * get defaults. Null when it cannot be a weapon at all (no id). `bases` are the game's weapon ids it may work like.
 */
export function normalizeDesign(raw: unknown, bases: readonly string[]): WeaponDesign | null {
  if (!isObj(raw)) return null;
  const id = str(raw.id, 60).replace(/[^\w-]/g, '');
  if (!id.startsWith('ws_') || id.length < 4) return null;
  const c = categoryOf(str(raw.category, 40));
  const base = (typeof raw.base === 'string' && bases.includes(raw.base) ? raw.base : c.base) as WeaponId;
  const d = newDesign(c.id, undefined, id);
  const look = isObj(raw.look) ? raw.look : {};
  const fx = isObj(raw.effects) ? raw.effects : {};
  const sounds: WeaponDesign['sounds'] = {};
  if (isObj(raw.sounds))
    for (const k of ['fire', 'reload', 'empty', 'switch', 'swing', 'impact'] as const) {
      const s = normSound(raw.sounds[k]);
      if (s) sounds[k] = s;
    }
  return {
    v: DESIGN_VERSION,
    id,
    name: str(raw.name, 60).trim() || c.name,
    category: c.id,
    base,
    stats: normStats(raw.stats, d.stats),
    look: {
      words: str(look.words, 400),
      ...(typeof look.sheet === 'string' && look.sheet ? { sheet: look.sheet.slice(0, 120) } : {}),
      ...(typeof look.pickup === 'string' && look.pickup ? { pickup: look.pickup.slice(0, 120) } : {}),
      hands: typeof look.hands === 'boolean' ? look.hands : d.look.hands,
      scale: numIn(look.scale, [0.25, 3], 1),
      x: numIn(look.x, [-320, 320], 0),
      y: numIn(look.y, [-200, 200], 0),
      ...(point(look.muzzle) ? { muzzle: point(look.muzzle)! } : {}),
      ...(point(look.sight) ? { sight: point(look.sight)! } : {}),
    },
    sounds,
    effects: {
      flash: numIn(fx.flash, [0, 1], d.effects.flash),
      flashColor: typeof fx.flashColor === 'string' && /^#[0-9a-f]{6}$/i.test(fx.flashColor) ? fx.flashColor : d.effects.flashColor,
      casings: typeof fx.casings === 'boolean' ? fx.casings : d.effects.casings,
      tracers: typeof fx.tracers === 'boolean' ? fx.tracers : d.effects.tracers,
      ...(typeof fx.muzzle === 'string' && fx.muzzle ? { muzzle: fx.muzzle.slice(0, 120) } : {}),
      ...(typeof fx.impact === 'string' && fx.impact ? { impact: fx.impact.slice(0, 120) } : {}),
    },
    start: raw.start === true,
    notes: str(raw.notes, 2000),
    ...((feel) => (feel ? { feel } : {}))(normalizeFeel(raw.feel)),
  };
}
