/**
 * Weapon feel: how each weapon kicks when it fires, what it throws out (brass cases, shotgun shells, energy cells,
 * power cores, alien fragments, or a puff of sparks, steam or smoke), and how it moves in the hands.
 *
 * It is data, not code per weapon. Every weapon has a profile (WeaponFeel) made from its category's defaults
 * (FEEL_KINDS: a light pistol, a pump shotgun, a bolt-action rifle, an energy rifle, a crossbow…; chosen from the
 * weapon's base, kind, numbers and tags by feelKindOf) and scaled by its own numbers, so no two guns kick quite alike.
 * A creator changes any part of it (Game settings → Weapons → Feel, or the Weapon Studio's Feel tab); only what they
 * changed is kept (FeelOverrides), so a weapon nobody touched keeps following its category.
 *
 * FeelState runs it for one player: a shot kicks it (feelShot), each game tick settles it (feelStep). The view and
 * the shots follow the same offset (feelView), so the crosshair always shows where the next shot goes; the weapon
 * picture moves by feelPicture. Everything is worked out from the game's own clock and shot count: the same shots
 * give the same kicks every run (no Math.random), and nothing moves while the game is paused.
 */

/** The view kick and the weapon's movement when it fires. Degrees, pixels (on a 640 × 400 screen), seconds, percent. */
export interface FeelRecoil {
  /** Muzzle rise each shot, in degrees. The view follows `camera` percent of it. */
  up: number;
  /** Sideways kick each shot, in degrees (leaning by `bias`, varying by `random`). */
  side: number;
  /** −100 (kicks left) … 100 (kicks right): which way the sideways kicks and the climb lean. */
  bias: number;
  /** How much each shot differs from the last, in percent (0: every shot the same). */
  random: number;
  /** Held fire: degrees the aim climbs with each further shot of a string, up to `maxClimb`. */
  climb: number;
  maxClimb: number;
  /** Seconds to settle back after a shot (after a string of shots, for the climb). */
  recover: number;
  /** Seconds the kick takes to reach its peak (0: at once). */
  smooth: number;
  /** 0 … 100: how quickly the weapon stops bouncing as it comes back (low: it wobbles, high: it eases back). */
  damping: number;
  /** The weapon picture: jump up (px), push back towards the player (px), tilt (degrees), vibration (px). */
  kick: number;
  back: number;
  roll: number;
  shake: number;
  /** Everything above, in percent. */
  intensity: number;
  /** Percent of the kick from the hip, while aiming down the sights, and through a scope. */
  hip: number;
  ads: number;
  scope: number;
  /** How much of the muzzle rise the view (and so the aim) follows, in percent. */
  camera: number;
  /** While aiming it settles this much faster, in percent. */
  adsRecover: number;
  /** Shots stray this much more while moving and while in the air, in percent of the weapon's spread. */
  move: number;
  air: number;
}

/** What a weapon throws out: nothing, a brass case, a big case (rifle or grenade), a shotgun shell, an energy cell, a power core, alien fragments. */
export type CasingKind = 'none' | 'brass' | 'big' | 'shell' | 'cell' | 'core' | 'shard';
/** When: on each shot, when the action is worked after the shot (pump, bolt, lever), or at the reload (revolvers, break actions, cells). */
export type EjectWhen = 'shot' | 'cycle' | 'reload';
/** What each shot gives off besides a case: glowing sparks, embers, a hiss of steam (cooling), magic sparkles, powder smoke. */
export type Discharge = 'none' | 'sparks' | 'embers' | 'steam' | 'magic' | 'smoke';

export interface FeelCasing {
  kind: CasingKind;
  when: EjectWhen;
  /** Seconds after the shot ('cycle'), or into the reload ('reload'), that it comes out. */
  delay: number;
  /** The ejection port: right, down and forward of the eye, in map cells. */
  x: number;
  y: number;
  z: number;
  /** Degrees: 0 straight out to the side, more throws it back past the shoulder, less forward. */
  dir: number;
  /** Cells a second outward, and upward. */
  speed: number;
  lift: number;
  /** How fast it tumbles, in percent. */
  spin: number;
  /** Percent of normal gravity. */
  gravity: number;
  /** Seconds it lies on the floor before it goes. */
  life: number;
  /** How much speed a bounce keeps, in percent. */
  bounce: number;
  /** A metallic clink when it lands. */
  sound: boolean;
  /** The most of this weapon's cases about at once (the oldest goes). */
  max: number;
  discharge: Discharge;
}

/** How the weapon moves in the hands, in percent of the game's usual movement. */
export interface FeelHandling {
  /** Heavier weapons swing further and lag more (100: a rifle). */
  weight: number;
  idle: number;
  walk: number;
  run: number;
  jump: number;
  land: number;
  /** Movement left while aiming down the sights. */
  ads: number;
  /** How far it lags behind when the player turns. */
  turn: number;
}

/** The action worked after a shot (a small extra movement when the pictures do not show it). */
export type ActionKind = 'none' | 'slide' | 'pump' | 'bolt' | 'lever' | 'break' | 'cylinder' | 'spin' | 'charge' | 'beam';
/** How a reload moves the weapon: dipped out of view, tilted, cranked (a crossbow's windlass), pulled back (cocked by a lever). */
export type ReloadMove = 'dip' | 'tilt' | 'crank' | 'pull';

export interface FeelAction {
  action: ActionKind;
  /** Seconds the cycling movement takes. */
  cycle: number;
  reload: ReloadMove;
}

/** Bows (and the release of a crossbow): how the draw shows and the release snaps. */
export interface FeelBow {
  /** Pixels the bow comes back towards the player as it is drawn. */
  pull: number;
  /** Tremble at full draw, in percent. */
  tension: number;
  /** Seconds a full draw is held steady before it starts to shake more. */
  hold: number;
  /** Pixels the bow is thrown forward as the string snaps back. */
  snap: number;
  /** Seconds to settle after the release. */
  recover: number;
}

export interface WeaponFeel {
  recoil: FeelRecoil;
  casing: FeelCasing;
  handling: FeelHandling;
  action: FeelAction;
  bow: FeelBow;
}

export type FeelGroup = keyof WeaponFeel;
/** What a creator changed: only those fields (absent: the category's default). */
export type FeelOverrides = { [G in FeelGroup]?: Partial<WeaponFeel[G]> };

export const FEEL_GROUPS: readonly FeelGroup[] = ['recoil', 'casing', 'handling', 'action', 'bow'];
export const CASING_KINDS: readonly CasingKind[] = ['none', 'brass', 'big', 'shell', 'cell', 'core', 'shard'];
export const EJECT_WHEN: readonly EjectWhen[] = ['shot', 'cycle', 'reload'];
export const DISCHARGES: readonly Discharge[] = ['none', 'sparks', 'embers', 'steam', 'magic', 'smoke'];
export const ACTION_KINDS: readonly ActionKind[] = ['none', 'slide', 'pump', 'bolt', 'lever', 'break', 'cylinder', 'spin', 'charge', 'beam'];
export const RELOAD_MOVES: readonly ReloadMove[] = ['dip', 'tilt', 'crank', 'pull'];

/** Limits for every number a creator can type. */
// prettier-ignore
export const FEEL_LIMITS: { [G in FeelGroup]: Partial<Record<keyof WeaponFeel[G], readonly [number, number]>> } = {
  recoil: {
    up: [0, 20], side: [0, 10], bias: [-100, 100], random: [0, 100], climb: [0, 3], maxClimb: [0, 15], recover: [0.03, 3], smooth: [0, 0.3], damping: [0, 100],
    kick: [0, 40], back: [-20, 40], roll: [0, 15], shake: [0, 10], intensity: [0, 200], hip: [0, 200], ads: [0, 200], scope: [0, 200], camera: [0, 100],
    adsRecover: [0, 200], move: [0, 300], air: [0, 500],
  },
  casing: {
    delay: [0, 3], x: [-0.4, 0.4], y: [-0.2, 0.5], z: [0, 0.6], dir: [-90, 150], speed: [0, 5], lift: [0, 5], spin: [0, 300], gravity: [0, 300], life: [0.2, 20],
    bounce: [0, 90], max: [1, 60],
  },
  handling: { weight: [30, 300], idle: [0, 300], walk: [0, 300], run: [0, 300], jump: [0, 300], land: [0, 300], ads: [0, 100], turn: [0, 300] },
  action: { cycle: [0, 2] },
  bow: { pull: [0, 60], tension: [0, 300], hold: [0, 10], snap: [0, 40], recover: [0.05, 2] },
};

/** Words for each kind of casing, discharge, action and reload movement (the editors' menus). */
export const CASING_NAMES: Record<CasingKind, string> = {
  none: 'Nothing',
  brass: 'Brass case',
  big: 'Large case (rifle or grenade)',
  shell: 'Shotgun shell',
  cell: 'Spent energy cell (glows)',
  core: 'Power core (glows)',
  shard: 'Alien fragments',
};
export const EJECT_NAMES: Record<EjectWhen, string> = { shot: 'On each shot', cycle: 'When the action is worked (pump, bolt, lever)', reload: 'At the reload' };
export const DISCHARGE_NAMES: Record<Discharge, string> = {
  none: 'Nothing',
  sparks: 'Glowing sparks',
  embers: 'Embers',
  steam: 'Steam (heat vent)',
  magic: 'Magic sparkles',
  smoke: 'Powder smoke',
};
export const ACTION_NAMES: Record<ActionKind, string> = {
  none: 'None',
  slide: 'Slide or bolt carrier (self-loading)',
  pump: 'Pump action',
  bolt: 'Bolt action',
  lever: 'Lever action',
  break: 'Break action',
  cylinder: 'Revolving cylinder',
  spin: 'Spinning barrels',
  charge: 'Energy charge',
  beam: 'Beam emitter',
};
export const RELOAD_NAMES: Record<ReloadMove, string> = {
  dip: 'Lowered out of view',
  tilt: 'Tilted to load',
  crank: 'Cranked (windlass)',
  pull: 'Pulled back (cocking lever)',
};

// ---------------------------------------------------------------- categories

/** A category of weapon with its own feel: every weapon belongs to one (feelKindOf). */
export type FeelKind =
  | 'pistol'
  | 'heavy-pistol'
  | 'revolver'
  | 'flintlock'
  | 'shotgun'
  | 'auto-shotgun'
  | 'double'
  | 'rifle'
  | 'burst-rifle'
  | 'battle-rifle'
  | 'smg'
  | 'machine-gun'
  | 'minigun'
  | 'sniper'
  | 'semi-sniper'
  | 'anti-materiel'
  | 'lever'
  | 'rocket'
  | 'grenade'
  | 'auto-grenade'
  | 'energy'
  | 'energy-pistol'
  | 'energy-heavy'
  | 'beam'
  | 'alien'
  | 'magic'
  | 'bow'
  | 'crossbow'
  | 'heavy-crossbow'
  | 'repeater'
  | 'thrown'
  | 'melee';

const REC0: FeelRecoil = {
  up: 1,
  side: 0.3,
  bias: 0,
  random: 40,
  climb: 0,
  maxClimb: 0,
  recover: 0.25,
  smooth: 0.02,
  damping: 60,
  kick: 6,
  back: 6,
  roll: 2,
  shake: 0,
  intensity: 100,
  hip: 100,
  ads: 65,
  scope: 80,
  camera: 35,
  adsRecover: 25,
  move: 0,
  air: 0,
};
// The game's brass case as it flew before profiles: out to the right at about 1.35 cells a second, up at about 1.45.
const CAS0: FeelCasing = {
  kind: 'brass',
  when: 'shot',
  delay: 0,
  x: 0.12,
  y: 0.12,
  z: 0.22,
  dir: 8,
  speed: 1.35,
  lift: 1.45,
  spin: 100,
  gravity: 100,
  life: 3,
  bounce: 35,
  sound: true,
  max: 24,
  discharge: 'none',
};
const HAN0: FeelHandling = { weight: 100, idle: 100, walk: 100, run: 100, jump: 100, land: 100, ads: 20, turn: 100 };
const ACT0: FeelAction = { action: 'slide', cycle: 0.1, reload: 'dip' };
const BOW0: FeelBow = { pull: 0, tension: 100, hold: 0, snap: 0, recover: 0.3 };

interface KindInfo {
  name: string;
  /** The damage a shot of this kind usually does (a shotgun: all its pellets): stronger ones kick harder. */
  ref: number;
  feel: FeelOverrides;
}
const NONE: Partial<FeelCasing> = { kind: 'none', discharge: 'none' };
const STILL: Partial<FeelRecoil> = { up: 0, side: 0, climb: 0, maxClimb: 0, kick: 0, back: 0, roll: 0, shake: 0, camera: 0 };

// prettier-ignore
export const FEEL_KINDS: Readonly<Record<FeelKind, KindInfo>> = {
  pistol: { name: 'Light pistol', ref: 14, feel: { recoil: { up: 1.2, side: 0.25, random: 45, recover: 0.22, kick: 7, back: 4, roll: 3 }, handling: { weight: 70, walk: 90, run: 90 }, action: { action: 'slide', cycle: 0.08 } } },
  'heavy-pistol': { name: 'Heavy pistol', ref: 26, feel: { recoil: { up: 2.4, side: 0.4, recover: 0.3, kick: 11, back: 6, roll: 5 }, handling: { weight: 85 }, action: { action: 'slide', cycle: 0.1 } } },
  revolver: { name: 'Revolver', ref: 40, feel: { recoil: { up: 3.2, side: 0.35, bias: 25, recover: 0.34, kick: 13, back: 6, roll: 6, camera: 33 }, casing: { when: 'reload', delay: 0.45 }, handling: { weight: 85 }, action: { action: 'cylinder', cycle: 0.15, reload: 'tilt' } } },
  flintlock: { name: 'Single-shot black powder', ref: 55, feel: { recoil: { up: 3.6, side: 0.4, recover: 0.45, kick: 12, back: 10, roll: 5 }, casing: { ...NONE, discharge: 'smoke' }, handling: { weight: 90 }, action: { action: 'none', reload: 'tilt' } } },
  shotgun: { name: 'Pump shotgun', ref: 63, feel: { recoil: { up: 4, side: 0.5, random: 35, recover: 0.4, damping: 55, kick: 12, back: 16, roll: 5 }, casing: { kind: 'shell', when: 'cycle', delay: 0.08, x: 0.13, y: 0.13, z: 0.26, speed: 1.2, lift: 1.3, spin: 80, bounce: 30 }, handling: { weight: 120, walk: 110 }, action: { action: 'pump', cycle: 0.3 } } },
  'auto-shotgun': { name: 'Self-loading shotgun', ref: 63, feel: { recoil: { up: 2.8, side: 0.5, climb: 0.3, maxClimb: 1.6, recover: 0.32, kick: 10, back: 12, roll: 4 }, casing: { kind: 'shell', x: 0.13, y: 0.13, z: 0.26, speed: 1.3, lift: 1.3, spin: 80, bounce: 30 }, handling: { weight: 120, walk: 110 }, action: { action: 'slide', cycle: 0.12 } } },
  double: { name: 'Break-action shotgun', ref: 144, feel: { recoil: { up: 5, side: 0.6, recover: 0.45, damping: 55, kick: 14, back: 18, roll: 6 }, casing: { kind: 'shell', when: 'reload', delay: 0.35, speed: 0.6, lift: 0.6, dir: 60, bounce: 30 }, handling: { weight: 115 }, action: { action: 'break', cycle: 0.2, reload: 'tilt' } } },
  rifle: { name: 'Assault rifle', ref: 11, feel: { recoil: { up: 1.4, side: 0.35, random: 50, climb: 0.12, maxClimb: 1.2, recover: 0.26, kick: 5, back: 6, roll: 1.5, camera: 32 }, casing: { x: 0.13, z: 0.28 }, handling: { weight: 110 }, action: { action: 'slide', cycle: 0.05 } } },
  'burst-rifle': { name: 'Burst rifle', ref: 12, feel: { recoil: { up: 1.3, side: 0.3, random: 40, climb: 0.16, maxClimb: 1, recover: 0.24, kick: 5, back: 6, roll: 1.5, camera: 32 }, casing: { x: 0.13, z: 0.28 }, handling: { weight: 110 }, action: { action: 'slide', cycle: 0.05 } } },
  'battle-rifle': { name: 'Battle or marksman rifle', ref: 20, feel: { recoil: { up: 2.2, side: 0.35, climb: 0.1, maxClimb: 1, recover: 0.3, kick: 8, back: 8, roll: 2.5 }, casing: { kind: 'big', x: 0.13, z: 0.28 }, handling: { weight: 115 }, action: { action: 'slide', cycle: 0.08 } } },
  smg: { name: 'Submachine gun', ref: 8, feel: { recoil: { up: 0.9, side: 0.4, random: 55, climb: 0.1, maxClimb: 1, recover: 0.2, kick: 4, back: 5, roll: 1.5, camera: 32 }, handling: { weight: 85, walk: 95 }, action: { action: 'slide', cycle: 0.04 } } },
  'machine-gun': { name: 'Machine gun', ref: 14, feel: { recoil: { up: 1.5, side: 0.5, random: 55, climb: 0.1, maxClimb: 1.5, recover: 0.32, kick: 5, back: 7, roll: 1.5, shake: 2.5, camera: 30 }, casing: { kind: 'big', x: 0.1, y: 0.16, dir: 40, speed: 1.1, lift: 0.9, max: 40 }, handling: { weight: 180, walk: 125, run: 120, turn: 140 }, action: { action: 'slide', cycle: 0.05 } } },
  minigun: { name: 'Minigun', ref: 10, feel: { recoil: { up: 0.7, side: 0.35, random: 60, climb: 0.05, maxClimb: 0.8, recover: 0.25, kick: 2, back: 4, roll: 0.8, shake: 3.5, camera: 28 }, casing: { y: 0.2, dir: 60, speed: 0.9, lift: 0.6, max: 40 }, handling: { weight: 220, idle: 110, walk: 130, run: 125, turn: 160 }, action: { action: 'spin', cycle: 0.05 } } },
  sniper: { name: 'Bolt-action rifle', ref: 100, feel: { recoil: { up: 5.5, side: 0.6, random: 30, recover: 0.55, damping: 65, kick: 14, back: 16, roll: 4, camera: 38, scope: 70 }, casing: { kind: 'big', when: 'cycle', delay: 0.3, x: 0.13, z: 0.3, speed: 1.1, lift: 1.2 }, handling: { weight: 130, idle: 90, walk: 110 }, action: { action: 'bolt', cycle: 0.45 } } },
  'semi-sniper': { name: 'Self-loading sniper rifle', ref: 70, feel: { recoil: { up: 3.6, side: 0.5, random: 35, recover: 0.4, kick: 11, back: 12, roll: 3, camera: 36, scope: 70 }, casing: { kind: 'big', x: 0.13, z: 0.3 }, handling: { weight: 125, idle: 90 }, action: { action: 'slide', cycle: 0.08 } } },
  'anti-materiel': { name: 'Anti-materiel rifle', ref: 220, feel: { recoil: { up: 7.5, side: 0.8, random: 30, recover: 0.7, damping: 65, kick: 18, back: 22, roll: 5, camera: 38, scope: 70 }, casing: { kind: 'big', when: 'cycle', delay: 0.35, x: 0.14, z: 0.32, speed: 1, lift: 1 }, handling: { weight: 170, walk: 120, turn: 140 }, action: { action: 'bolt', cycle: 0.55 } } },
  lever: { name: 'Lever-action rifle', ref: 55, feel: { recoil: { up: 3, side: 0.4, recover: 0.4, kick: 10, back: 10, roll: 3 }, casing: { when: 'cycle', delay: 0.15, speed: 1, lift: 1.6, dir: -10 }, handling: { weight: 110 }, action: { action: 'lever', cycle: 0.35 } } },
  rocket: { name: 'Rocket launcher', ref: 95, feel: { recoil: { up: 3.5, side: 0.4, random: 30, recover: 0.6, kick: 10, back: 24, roll: 3, camera: 30 }, casing: { ...NONE, discharge: 'smoke' }, handling: { weight: 170, walk: 120, turn: 140 }, action: { action: 'none', reload: 'tilt' } } },
  grenade: { name: 'Grenade launcher', ref: 75, feel: { recoil: { up: 2.6, side: 0.4, recover: 0.45, kick: 10, back: 14, roll: 4 }, casing: { kind: 'big', when: 'reload', delay: 0.4, speed: 0.7, lift: 0.6, dir: 50 }, handling: { weight: 140 }, action: { action: 'cylinder', cycle: 0.15, reload: 'tilt' } } },
  'auto-grenade': { name: 'Automatic grenade launcher', ref: 65, feel: { recoil: { up: 2.2, side: 0.4, climb: 0.2, maxClimb: 1.4, recover: 0.4, kick: 9, back: 12, roll: 3 }, casing: { kind: 'big', speed: 1, lift: 1 }, handling: { weight: 150 }, action: { action: 'slide', cycle: 0.1 } } },
  energy: { name: 'Energy rifle', ref: 16, feel: { recoil: { up: 0.5, side: 0.15, random: 45, climb: 0.04, maxClimb: 0.6, recover: 0.16, kick: 3, back: 3, roll: 0.6, shake: 1.6, camera: 30 }, casing: { kind: 'cell', when: 'reload', delay: 0.2, speed: 0.8, lift: 0.9, dir: 30, sound: true, discharge: 'sparks' }, handling: { weight: 105 }, action: { action: 'charge', cycle: 0.1 } } },
  'energy-pistol': { name: 'Energy pistol', ref: 18, feel: { recoil: { up: 0.9, side: 0.2, recover: 0.18, kick: 5, back: 3, roll: 1.5, shake: 1, camera: 30 }, casing: { kind: 'cell', when: 'reload', delay: 0.15, speed: 0.6, lift: 0.8, dir: 40, discharge: 'sparks' }, handling: { weight: 75, walk: 90 }, action: { action: 'charge', cycle: 0.08 } } },
  'energy-heavy': { name: 'Energy cannon', ref: 30, feel: { recoil: { up: 2.6, side: 0.3, recover: 0.45, kick: 9, back: 12, roll: 2.5, shake: 3, camera: 32 }, casing: { kind: 'core', when: 'reload', delay: 0.3, speed: 0.7, lift: 0.8, dir: 45, discharge: 'steam' }, handling: { weight: 150, walk: 115, turn: 130 }, action: { action: 'charge', cycle: 0.2 } } },
  beam: { name: 'Laser', ref: 11, feel: { recoil: { up: 0.25, side: 0.08, random: 30, recover: 0.12, kick: 1.5, back: 1.5, roll: 0.3, shake: 1.2, camera: 25 }, casing: { ...NONE, discharge: 'steam' }, handling: { weight: 95 }, action: { action: 'beam', cycle: 0.05 } } },
  alien: { name: 'Alien weapon', ref: 16, feel: { recoil: { up: 0.8, side: 0.3, random: 60, climb: 0.06, maxClimb: 0.8, recover: 0.22, kick: 4, back: 4, roll: 1.2, shake: 2.2, camera: 30 }, casing: { kind: 'shard', speed: 0.9, lift: 1, gravity: 70, life: 2, sound: false, discharge: 'none' }, handling: { weight: 105 }, action: { action: 'charge', cycle: 0.1 } } },
  magic: { name: 'Magic weapon', ref: 22, feel: { recoil: { up: 0.6, side: 0.2, random: 50, recover: 0.25, kick: 3, back: 3, roll: 1, shake: 1.2, camera: 25 }, casing: { ...NONE, discharge: 'magic' }, handling: { weight: 90 }, action: { action: 'none', cycle: 0.1 } } },
  bow: { name: 'Bow', ref: 50, feel: { recoil: { up: 0.8, side: 0.15, random: 30, recover: 0.35, kick: 3, back: 0, roll: 1.5, camera: 30 }, casing: NONE, handling: { weight: 80 }, action: { action: 'none', reload: 'dip' }, bow: { pull: 18, tension: 100, hold: 2.5, snap: 14, recover: 0.35 } } },
  crossbow: { name: 'Crossbow', ref: 70, feel: { recoil: { up: 1.8, side: 0.25, random: 30, recover: 0.32, kick: 8, back: 10, roll: 2.5, camera: 33 }, casing: NONE, handling: { weight: 120 }, action: { action: 'none', reload: 'crank' }, bow: { snap: 6, recover: 0.3 } } },
  'heavy-crossbow': { name: 'Heavy crossbow', ref: 110, feel: { recoil: { up: 2.8, side: 0.3, random: 30, recover: 0.42, kick: 11, back: 14, roll: 3.5, camera: 33 }, casing: NONE, handling: { weight: 150, walk: 115 }, action: { action: 'none', reload: 'crank' }, bow: { snap: 9, recover: 0.4 } } },
  repeater: { name: 'Repeating crossbow', ref: 35, feel: { recoil: { up: 1.2, side: 0.25, recover: 0.25, kick: 6, back: 8, roll: 2 }, casing: NONE, handling: { weight: 115 }, action: { action: 'lever', cycle: 0.25, reload: 'pull' }, bow: { snap: 5, recover: 0.25 } } },
  thrown: { name: 'Thrown weapon', ref: 30, feel: { recoil: { ...STILL, recover: 0.3 }, casing: NONE, handling: { weight: 80 }, action: { action: 'none', reload: 'dip' } } },
  melee: { name: 'Melee weapon', ref: 40, feel: { recoil: { ...STILL, recover: 0.3 }, casing: NONE, handling: { weight: 100 }, action: { action: 'none', reload: 'dip' } } },
};
export const FEEL_KIND_IDS = Object.keys(FEEL_KINDS) as FeelKind[];

/** What a weapon's default feel is worked out from (its WeaponDef, and its library or studio entry). */
export interface FeelSource {
  id: string;
  /** The game's own weapon it works like (its own id for the game's weapons). */
  base: string;
  /** The weapon library's kind (firearm, energy, magic…), when it is a library or studio weapon. */
  kind?: string;
  /** A Weapon Studio weapon's category (pistol, revolver, assault-rifle…). */
  category?: string;
  tags?: readonly string[];
  damage: number;
  /** Seconds between shots. */
  rate: number;
  magazine: number;
  pellets: number;
  reload: number;
  burst?: number;
  /** Its firing animation (picture names and seconds). */
  frames: readonly (readonly [string, number])[];
  melee: boolean;
  thrown: boolean;
}

const BOWS = ['shortbow', 'longbow', 'recurve', 'compound', 'huntbow', 'fantasybow', 'crudebow'];
const HEAVY_XBOWS = ['heavyxbow', 'medievalxbow'];
const XBOWS = ['crossbow', 'heavyxbow', 'repeater', 'handxbow', 'medievalxbow', 'huntxbow', 'fantasyxbow', 'crudexbow'];

// prettier-ignore
const STUDIO_KINDS: Record<string, FeelKind> = {
  pistol: 'pistol', revolver: 'revolver', shotgun: 'shotgun', double: 'double', 'assault-rifle': 'rifle', 'burst-rifle': 'burst-rifle', smg: 'smg',
  'machine-gun': 'machine-gun', minigun: 'minigun', sniper: 'sniper', marksman: 'battle-rifle', 'rocket-launcher': 'rocket', 'grenade-launcher': 'grenade',
  energy: 'energy', alien: 'alien', experimental: 'energy-heavy', bow: 'bow', crossbow: 'crossbow',
};

/** The category a weapon's feel comes from: its base, kind, numbers and tags. */
export function feelKindOf(s: FeelSource): FeelKind {
  const tags = new Set((s.tags ?? []).map((t) => t.toLowerCase()));
  const has = (...w: string[]) => w.some((x) => tags.has(x));
  const words = [...tags].join(' ');
  if (s.melee || s.kind === 'melee') return 'melee';
  if (s.thrown || s.kind === 'thrown') return 'thrown';
  if (s.category && STUDIO_KINDS[s.category]) {
    const k = STUDIO_KINDS[s.category];
    return k === 'pistol' && s.damage >= 24 ? 'heavy-pistol' : k;
  }
  if (s.category) return 'melee';
  if (BOWS.includes(s.base)) return 'bow';
  if (XBOWS.includes(s.base)) return HEAVY_XBOWS.includes(s.base) ? 'heavy-crossbow' : s.base === 'repeater' ? 'repeater' : 'crossbow';
  if (s.kind === 'magic') return 'magic';
  if (s.kind === 'energy' || s.base === 'plasma') {
    if (/laser|beam/.test(words)) return 'beam';
    if (/alien|organic|chitin|acid|xeno/.test(words)) return 'alien';
    if (s.base === 'pistol' || /pistol/.test(words)) return 'energy-pistol';
    if (s.base === 'sniper' || s.base === 'rocket' || s.base === 'grenade' || /cannon|experimental|singularity|rail/.test(words) || s.damage >= 30)
      return 'energy-heavy';
    return 'energy';
  }
  switch (s.base) {
    case 'pistol':
      return s.damage >= 24 || has('big bore', 'hand cannon') ? 'heavy-pistol' : 'pistol';
    case 'magnum':
      return s.magazine <= 1 || has('muzzle-loader', 'single shot', 'black powder') ? 'flintlock' : 'revolver';
    case 'shotgun':
      if (has('lever action')) return 'shotgun';
      return has('automatic', 'semi-automatic') || s.rate < 0.6 ? 'auto-shotgun' : 'shotgun';
    case 'double':
      return 'double';
    case 'rifle':
      if (has('machine gun', 'belt-fed', 'heavy machine gun') || s.magazine >= 90) return 'machine-gun';
      if ((s.burst ?? 0) > 1 || has('burst', 'three-round burst')) return 'burst-rifle';
      return s.rate >= 0.25 || has('battle rifle', 'semi-automatic', 'marksman') ? 'battle-rifle' : 'rifle';
    case 'smg':
      return 'smg';
    case 'minigun':
      return 'minigun';
    case 'sniper':
      if (s.damage >= 180 || has('anti-materiel', 'anti-material')) return 'anti-materiel';
      if (has('lever action')) return 'lever';
      return has('semi-automatic', 'marksman', 'designated marksman') || s.rate < 0.62 ? 'semi-sniper' : 'sniper';
    case 'rocket':
      return 'rocket';
    case 'grenade':
      return has('automatic') || (s.magazine > 1 && s.rate < 0.5) ? 'auto-grenade' : 'grenade';
    default:
      return 'rifle';
  }
}

/** One steady number 0 … 1 for a number (the same every run). */
const hash = (n: number): number => {
  const x = Math.sin(n * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
};
/** A weapon id as a number, for its own steady variations. */
export const feelSeed = (id: string): number => {
  let h = 7;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) % 100003;
  return h;
};

const round = (v: number, step = 100): number => Math.round(v * step) / step;
const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));

/**
 * Seconds into a firing animation until the case comes out: a pump or lever's second picture (worked back), a bolt's
 * third (lifted and drawn back) when it has one.
 */
function cycleTime(frames: FeelSource['frames'], fallback: number, action: ActionKind): number {
  const n = Math.min(action === 'bolt' ? 2 : 1, frames.length - 1);
  if (n < 1) return fallback;
  let t = 0;
  for (let i = 0; i < n; i++) t += frames[i][1];
  return round(t, 1000);
}

/** Every group of a profile, filled in from defaults and changes. */
function merged(...parts: FeelOverrides[]): WeaponFeel {
  const out: WeaponFeel = { recoil: { ...REC0 }, casing: { ...CAS0 }, handling: { ...HAN0 }, action: { ...ACT0 }, bow: { ...BOW0 } };
  for (const p of parts)
    for (const g of FEEL_GROUPS) {
      const v = p[g];
      if (v) Object.assign(out[g], v);
    }
  return out;
}

/** A category's feel as it comes, before a weapon's own numbers scale it (the editors' presets). */
export function kindFeel(kind: FeelKind): WeaponFeel {
  return merged(FEEL_KINDS[kind].feel);
}

/**
 * A weapon's feel as it comes: its category's, scaled by its own numbers (a stronger shot kicks harder, a bigger
 * magazine weighs more) and leaning its own way (each gun's sideways pattern differs a little).
 */
export function defaultFeel(s: FeelSource): WeaponFeel {
  const kind = feelKindOf(s);
  const info = FEEL_KINDS[kind];
  const f = merged(info.feel);
  const r = f.recoil;
  // Shotguns: the whole shot counts.
  const shot = s.damage * (kind === 'shotgun' || kind === 'auto-shotgun' || kind === 'double' ? Math.max(1, s.pellets) : 1);
  const k = round(clamp(Math.sqrt(Math.max(0.01, shot) / info.ref), 0.75, 1.45));
  if (kind !== 'melee' && kind !== 'thrown') {
    r.up = round(r.up * k);
    r.kick = round(r.kick * k, 10);
    r.back = round(r.back * k, 10);
    r.roll = round(r.roll * Math.sqrt(k), 10);
    // Each weapon leans its own way: automatic weapons more, so their climb wanders as the string goes on.
    const auto = r.climb > 0;
    const lean = (hash(feelSeed(s.id)) * 2 - 1) * (auto ? 40 : 20);
    r.bias = Math.round(clamp(r.bias + lean, -100, 100));
  }
  // Drums and belts weigh more.
  if (s.magazine >= 60 && kind !== 'minigun' && kind !== 'machine-gun') f.handling.weight = Math.round(f.handling.weight * 1.15);
  // A lever-action shotgun is worked by its lever, not a pump.
  if (f.action.action === 'pump' && (s.tags ?? []).some((t) => t.toLowerCase() === 'lever action')) f.action.action = 'lever';
  // The action is worked as its pictures show it.
  if (f.casing.when === 'cycle') f.casing.delay = cycleTime(s.frames, f.casing.delay, f.action.action);
  if (f.casing.when === 'reload') f.casing.delay = round(Math.min(f.casing.delay, Math.max(0.05, s.reload * 0.3)));
  return f;
}

/** A weapon's feel: its defaults with the creator's changes on top. */
export function resolveFeel(base: WeaponFeel, over?: FeelOverrides | null): WeaponFeel {
  return over ? merged(base, over) : merged(base);
}

/** The changes between a weapon's default feel and a full one (only what differs: what a project keeps). Undefined: none. */
export function feelChanges(base: WeaponFeel, full: WeaponFeel): FeelOverrides | undefined {
  const out: FeelOverrides = {};
  for (const g of FEEL_GROUPS) {
    const d: Record<string, unknown> = {};
    const a = base[g] as unknown as Record<string, unknown>;
    const b = full[g] as unknown as Record<string, unknown>;
    for (const key of Object.keys(a)) if (b[key] !== undefined && b[key] !== a[key]) d[key] = b[key];
    if (Object.keys(d).length) (out as Record<string, unknown>)[g] = d;
  }
  return Object.keys(out).length ? out : undefined;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Changes read from a file, repaired: known fields only, numbers kept in range. Undefined when nothing is left. */
export function normalizeFeel(raw: unknown): FeelOverrides | undefined {
  if (!isObj(raw)) return undefined;
  const out: FeelOverrides = {};
  const enums: Partial<Record<string, readonly string[]>> = {
    'casing.kind': CASING_KINDS,
    'casing.when': EJECT_WHEN,
    'casing.discharge': DISCHARGES,
    'action.action': ACTION_KINDS,
    'action.reload': RELOAD_MOVES,
  };
  const template = merged();
  for (const g of FEEL_GROUPS) {
    const r = raw[g];
    if (!isObj(r)) continue;
    const d: Record<string, unknown> = {};
    const lim = FEEL_LIMITS[g] as Record<string, readonly [number, number] | undefined>;
    for (const key of Object.keys(template[g])) {
      const v = r[key];
      if (v === undefined) continue;
      const choices = enums[`${g}.${key}`];
      if (choices) {
        if (typeof v === 'string' && choices.includes(v)) d[key] = v;
      } else if (typeof (template[g] as unknown as Record<string, unknown>)[key] === 'boolean') {
        if (typeof v === 'boolean') d[key] = v;
      } else if (typeof v === 'number' && Number.isFinite(v)) {
        const l = lim[key];
        d[key] = l ? clamp(v, l[0], l[1]) : v;
        if (key === 'max') d[key] = Math.round(d[key] as number);
      }
    }
    if (Object.keys(d).length) (out as Record<string, unknown>)[g] = d;
  }
  return Object.keys(out).length ? out : undefined;
}

// ---------------------------------------------------------------- running it

/** One player's weapon feel as it is now (the game keeps one; the Weapon Studio's preview runs one the same way). */
export interface FeelState {
  /** The view's kick (degrees, up and right) and the part still to come (smoothing). */
  camUp: number;
  camSide: number;
  pendUp: number;
  pendSide: number;
  /** Held fire: the climb so far (degrees), the shots of this string and the seconds since the last shot. */
  climbUp: number;
  climbSide: number;
  string: number;
  since: number;
  /** Shots so far (for the steady variation). */
  shots: number;
  /** The weapon picture: across, down (px), tilt (degrees), push back (px), and how fast each moves. */
  pos: [number, number, number, number];
  vel: [number, number, number, number];
  /** Vibration now (px). */
  shake: number;
  /** The weapon's own seed (its sideways pattern). */
  seed: number;
}

export function newFeelState(): FeelState {
  return {
    camUp: 0,
    camSide: 0,
    pendUp: 0,
    pendSide: 0,
    climbUp: 0,
    climbSide: 0,
    string: 0,
    since: 99,
    shots: 0,
    pos: [0, 0, 0, 0],
    vel: [0, 0, 0, 0],
    shake: 0,
    seed: 0,
  };
}

/** Back to rest at once (a new weapon in hand, a respawn). The view's kick keeps settling: it is the player's view. */
export function feelSettleWeapon(st: FeelState): void {
  st.pos = [0, 0, 0, 0];
  st.vel = [0, 0, 0, 0];
  st.shake = 0;
  st.string = 0;
}

export interface ShotContext {
  /** How far the weapon is raised to aim (0 … 1). */
  aim: number;
  /** Looking through a scope. */
  scoped: boolean;
  /** How much the view may move (0: the game or the player turned the view kick off). */
  camera: number;
  /** How much the weapon picture may move (less for a player who asked for a calmer screen). */
  motion: number;
  /** A bow's draw (0 … 1): the release snaps with it. Absent: a full shot. */
  power?: number;
}

/** How strong the kick is now: overall, from the hip or aiming, through a scope. */
function kickScale(f: FeelRecoil, c: ShotContext): number {
  const stance = (f.hip + (f.ads - f.hip) * clamp(c.aim, 0, 1)) / 100;
  return (f.intensity / 100) * stance * (c.scoped ? f.scope / 100 : 1);
}

/** A shot: the view kicks and the weapon jumps. Steady: the same shots give the same kicks. */
export function feelShot(st: FeelState, f: WeaponFeel, c: ShotContext): void {
  const r = f.recoil;
  st.shots++;
  // A new string when the last shot has settled (a pause longer than a third of the settle time, or a quarter second).
  st.string = st.since > Math.max(0.25, r.recover * 0.35) ? 1 : st.string + 1;
  st.since = 0;
  const m = kickScale(r, c) * (c.power ?? 1);
  const vary = r.random / 100;
  const r1 = hash(st.seed * 0.731 + st.shots * 1.618);
  const r2 = hash(st.seed * 1.37 + st.shots * 2.719 + 0.5);
  const lean = r.bias / 100;
  const up = r.up * m * (1 + (r1 * 2 - 1) * vary * 0.4);
  const sideDir = clamp(lean + (r2 * 2 - 1) * vary, -1.5, 1.5);
  const side = r.side * m * sideDir;
  // The view: a share of the muzzle rise, and the climb of held fire.
  const cam = (r.camera / 100) * c.camera;
  st.pendUp += up * cam;
  st.pendSide += side * cam;
  if (st.string > 1 && r.climb > 0) {
    st.climbUp = Math.min(r.maxClimb * c.camera, st.climbUp + r.climb * m * c.camera);
    const half = r.maxClimb * 0.5 * c.camera;
    st.climbSide = clamp(st.climbSide + r.climb * m * c.camera * (lean * 0.6 + (r2 * 2 - 1) * vary * 0.3), -half, half);
  }
  // The weapon picture: an immediate jump, back and tilt, then it springs back (feelStep).
  const w = m * c.motion;
  const p = st.pos;
  p[0] = clamp(p[0] + side * 4 * w, -30, 30);
  p[1] = clamp(p[1] - r.kick * w * (1 + (r1 * 2 - 1) * vary * 0.3), -40, 40);
  p[2] = clamp(p[2] + r.roll * w * (sideDir >= 0 ? 1 : -0.6), -15, 15);
  p[3] = clamp(p[3] + r.back * w, -30, 40);
  st.shake = Math.min(Math.max(r.shake * 2, st.shake), st.shake + r.shake * c.motion);
}

/** A bow let go: the string snaps it forward a little (more for a fuller draw). */
export function feelRelease(st: FeelState, f: WeaponFeel, drawn: number, motion: number): void {
  st.pos[3] = clamp(st.pos[3] - f.bow.snap * drawn * motion, -30, 40);
  st.pos[1] = clamp(st.pos[1] - f.bow.snap * 0.35 * drawn * motion, -40, 40);
}

/** Something pushes the weapon (landing, turning): px across, px down. */
export function feelPush(st: FeelState, dx: number, dy: number): void {
  st.vel[0] += dx;
  st.vel[1] += dy;
}

/** Settle for `dt` seconds: the view comes back, the weapon springs back, the vibration dies down. */
export function feelStep(st: FeelState, f: WeaponFeel, dt: number, aim = 0): void {
  if (dt <= 0) return;
  const r = f.recoil;
  st.since += dt;
  // The kick arrives over `smooth` seconds (at once when 0).
  const take = r.smooth > 0 ? Math.min(1, dt / r.smooth) : 1;
  st.camUp += st.pendUp * take;
  st.camSide += st.pendSide * take;
  st.pendUp -= st.pendUp * take;
  st.pendSide -= st.pendSide * take;
  // Most of the way back in `recover` seconds (faster while aiming).
  const speed = 1 + (clamp(aim, 0, 1) * r.adsRecover) / 100;
  const back = Math.exp((-3 * speed * dt) / Math.max(0.03, r.recover));
  st.camUp *= back;
  st.camSide *= back;
  // The climb holds while the string goes on, and comes back once it ends.
  if (st.since > Math.max(0.12, r.recover * 0.3)) {
    const k = Math.exp((-2.5 * speed * dt) / Math.max(0.03, r.recover));
    st.climbUp *= k;
    st.climbSide *= k;
  }
  if (Math.abs(st.camUp) < 1e-4) st.camUp = 0;
  if (Math.abs(st.camSide) < 1e-4) st.camSide = 0;
  if (Math.abs(st.climbUp) < 1e-4) st.climbUp = 0;
  if (Math.abs(st.climbSide) < 1e-4) st.climbSide = 0;
  // The weapon: a spring for each of across, down, tilt and back, as stiff as its settle time and as damped as set.
  const zeta = 0.3 + (clamp(r.damping, 0, 100) / 100) * 0.9;
  const settle = Math.max(0.05, Math.min(r.recover, f.bow.recover || r.recover) * (0.7 + f.handling.weight / 400));
  const w = clamp(4 / (zeta * settle), 4, 90);
  const steps = Math.max(1, Math.ceil(dt / (1 / 240)));
  const h = dt / steps;
  for (let i = 0; i < steps; i++)
    for (let j = 0; j < 4; j++) {
      const a = -w * w * st.pos[j] - 2 * zeta * w * st.vel[j];
      st.vel[j] += a * h;
      st.pos[j] += st.vel[j] * h;
    }
  for (let j = 0; j < 4; j++)
    if (Math.abs(st.pos[j]) < 1e-3 && Math.abs(st.vel[j]) < 1e-2) {
      st.pos[j] = 0;
      st.vel[j] = 0;
    }
  st.shake *= Math.exp(-dt / 0.09);
  if (st.shake < 0.01) st.shake = 0;
}

/** Where the view (and the next shot) points now, off the player's own aim: radians up and right. */
export function feelView(st: FeelState): { pitch: number; yaw: number } {
  const d = Math.PI / 180;
  return { pitch: (st.camUp + st.climbUp) * d, yaw: (st.camSide + st.climbSide) * d };
}

/** The weapon picture's offset now: px across and down, a tilt (radians) and a size (1: as drawn). `t`: the game's clock. */
export function feelPicture(st: FeelState, t: number): { dx: number; dy: number; rot: number; scale: number } {
  const s = st.shake;
  const jx = s ? s * 0.5 * (Math.sin(t * 71) + Math.sin(t * 43.7)) : 0;
  const jy = s ? s * 0.5 * (Math.sin(t * 59.3 + 1) + Math.sin(t * 37.1)) : 0;
  return {
    dx: st.pos[0] + jx,
    dy: st.pos[1] + st.pos[3] * 0.6 + jy,
    rot: (-st.pos[2] * Math.PI) / 180,
    scale: 1 + st.pos[3] * 0.0035,
  };
}

/** The view's kick now, in degrees (tests and the Weapon Studio's preview). */
export function feelKickDegrees(st: FeelState): { up: number; side: number } {
  return { up: st.camUp + st.climbUp, side: st.camSide + st.climbSide };
}
