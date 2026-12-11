/**
 * The weapons and how each one behaves. Damage, fire rate, magazine,
 * reload time and range come from the project's Game settings (weaponDefs in
 * game.ts applies them over these); the rest (spread, pellets, rockets) is fixed.
 * Spare ammunition is shared by type (bullets, shells, rockets): see rules.ts.
 */
import type { WeaponId } from '../project/things';
import type { ArcherySettings } from '../project/types';
import { onProjectWeapons, PACK_WEAPON_LIST, type PackWeapon } from '../assets/weaponPacks';
import { defaultFeel, resolveFeel, type FeelSource, type WeaponFeel } from '../project/feel';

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
  // ---- Pack weapons from the weapon library (src/assets/weaponPacks.ts) only:
  /** The game's own weapon it works like. */
  base?: WeaponId;
  /** Its shot: a weapon sound preset (src/runtime/sound.ts WEAPON_SOUNDS) at a pitch. */
  sound?: { preset: string; pitch: number; recording?: string };
  /** The game's own weapon whose spent cases and tracers it shows (none for energy and magic weapons). */
  fx?: string;
  /** Shots in each burst: a tap fires the whole burst; holding fire fires burst after burst. */
  burst?: number;
  /** Melee weapons: seconds from the start of the swing to when it lands (at once when absent). */
  hitAt?: number;
  /** Melee weapons that strike more than once a swing (a dual weapon's other hand): when, in seconds from its start. */
  moreHits?: number[];
  /** Melee weapons: a heavy attack on the aim control (right mouse button). */
  heavy?: { frames: readonly [string, number][]; damage: number; hitAt: number; moreHits?: number[]; rate: number };
  /** Thrown weapons: what flies, lies on the floor or sticks in a wall (sprite ids; see packSpriteUrl). */
  thrown?: { flying: string[]; rest?: string; stuck?: string; size: number; shaft: boolean };
  /** Makes no noise that wakes enemies (a blowgun). */
  quiet?: boolean;
  /** One shot a press of fire: holding fire does not keep shooting (Weapon Studio weapons set semi-automatic). */
  semi?: boolean;
  /**
   * Seconds a reload from an empty magazine takes (it chambers a round as well); `reload` is then the tactical reload,
   * with rounds still in it. Absent: every reload takes `reload`. Weapon Studio weapons set it.
   */
  reloadEmpty?: number;
  /**
   * Weapon Studio weapons: damage times `headshot` on the top fifth of a body, a `crit` percent chance of a critical hit
   * (damage times `critMult`), and bullets that lose damage with distance (`falloff`: full up to `start` cells, down to
   * `min` percent at `end`), pushing an enemy back `knockback` cells and making it flinch `stagger` percent of the
   * time (both shared between the pellets of one shot), and setting it burning, poisoned or shocked: `dot.dps` damage a
   * second for `dot.seconds`. Bows and crossbows keep theirs in `archery`.
   */
  hit?: { headshot: number; crit: number; critMult: number; falloff?: { start: number; end: number; min: number }; knockback?: number; stagger?: number; dot?: { dps: number; seconds: number; kind: 'fire' | 'poison' | 'shock' } };
  /** Weapon Studio: rounds each shot uses (1 when absent; the last rounds still fire). */
  ammoPerShot?: number;
  /** Weapon Studio: it never runs out (its magazine stays full, so it never reloads). */
  infinite?: boolean;
  /**
   * How it kicks, what it throws out and how it moves in the hands (src/project/feel.ts): its category's as it comes
   * (a Weapon Studio weapon's with its design's changes). game.ts puts the creator's Game settings changes over it.
   */
  feel?: WeaponFeel;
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

/** What a weapon's feel is worked out from (src/project/feel.ts defaultFeel): its numbers, and its library entry's kind and tags. */
export function feelSourceOf(def: WeaponDef, p?: PackWeapon): FeelSource {
  const base = def.base ?? def.id;
  return {
    id: def.id,
    base,
    ...(p ? { kind: p.kind, tags: p.tags } : {}),
    ...(p?.studio?.category ? { category: p.studio.category } : {}),
    damage: def.damage,
    rate: def.rate,
    magazine: def.magazine,
    pellets: def.pellets,
    reload: def.reload,
    ...(def.burst ? { burst: def.burst } : {}),
    frames: def.frames,
    melee: base === 'knife' || base === 'axe',
    thrown: !!def.thrown,
  };
}
// The game's own weapons' feel, from their categories.
for (const w of Object.values(WEAPONS)) w.feel = defaultFeel(feelSourceOf(w));

/** Seconds to lower one weapon and raise the next. */
export const SWITCH_TIME = 0.16;

/** Seconds a pack weapon's animation takes until the picture `name` shows (half way through when it never does). */
const timeTo = (frames: readonly [string, number][], name: string | undefined): number => {
  let t = 0;
  for (const [n, d] of frames) {
    if (n === name) return t;
    t += d;
  }
  return name ? t / 2 : 0;
};
/** Metres in a map unit (a cell): the player, 6 height steps (0.75 of a unit), is about 1.8 m tall. */
const METRES_PER_UNIT = 2.4;

/**
 * A pack weapon's WeaponDef: how its base works, with the pack's numbers, pictures, firing
 * animation and sound. (Its Game settings numbers are put over these by game.ts, as for every weapon.)
 */
export function packWeaponDef(p: PackWeapon, base: WeaponDef): WeaponDef {
  const st = p.stats;
  const has = (n: string) => !!p.frames[n];
  // Its firing animation: its own, or its base's with only the pictures it has.
  const own = p.anim ?? p.anims?.light ?? p.anims?.heavy;
  const frames = own ?? base.frames.filter(([n]) => has(n));
  const scope = st.scope !== undefined ? (st.scope > 0 ? st.scope : undefined) : base.scope;
  const pellets = st.pellets !== undefined ? Math.max(1, Math.round(st.pellets)) : base.pellets;
  const def: WeaponDef = {
    ...base,
    id: p.id as WeaponId,
    name: p.name,
    rate: 1 / st.shotsPerSecond,
    magazine: st.magazine,
    reload: st.reload,
    range: st.range,
    damage: st.damage,
    // One slug flies true; several pellets spread as the base's do.
    pellets,
    spread: pellets === 1 && base.pellets > 1 ? base.spread * 0.2 : base.spread,
    scope,
    aims: has('aim') || !!scope || (!!base.aims && !base.scope),
    spinUp: st.spinUp ?? base.spinUp,
    frames: frames.length ? frames : [['idle', 0.1]],
    base: p.base as WeaponId,
    sound: p.sound,
    fx: p.kind === 'energy' || p.kind === 'magic' ? 'plasma' : p.base,
  };
  if (!scope) delete def.scope;
  if (!def.spinUp) delete def.spinUp;
  if (st.burst && st.burst > 1) def.burst = Math.round(st.burst);
  // When each strike of a swing lands: the first, then any more (a dual weapon's other hand).
  const strikes = (frames: readonly [string, number][], names: string[] | undefined) => {
    const at = [...new Set((names?.length ? names : [undefined]).map((n) => timeTo(frames, n)))].sort((a, b) => a - b);
    return { hitAt: at[0], ...(at.length > 1 ? { moreHits: at.slice(1) } : {}) };
  };
  if (p.hits?.light) Object.assign(def, strikes(def.frames, p.hits.light));
  const heavy = p.anims?.heavy;
  if (heavy) {
    const rate = heavy.reduce((t, [, d]) => t + d, 0);
    def.heavy = { frames: heavy, damage: st.heavyDamage ?? Math.round(st.damage * 2), ...strikes(heavy, p.hits?.heavy ?? p.hits?.light), rate: Math.max(rate, def.rate) };
  }
  if (p.projectile) {
    def.thrown = {
      flying: p.projectile.flying.map((_, i) => `thrown_${p.id}_${i}`),
      size: p.projectile.size / METRES_PER_UNIT,
      // Javelins and darts fly as a shaft pointing the way they go; rocks and stars turn as they fly.
      shaft: !!p.projectile.stuck && p.projectile.flying.length === 1,
      ...(p.projectile.rest ? { rest: `thrown_${p.id}_rest` } : {}),
      ...(p.projectile.stuck ? { stuck: `thrown_${p.id}_stuck` } : {}),
    };
    def.flash = 0;
  }
  if (p.quiet) {
    def.quiet = true;
    def.flash = 0;
  }
  def.feel = defaultFeel(feelSourceOf(def, p));
  return def;
}

// Every pack weapon of the weapon library, made from its base (their ids are carried as WeaponId).
for (const p of PACK_WEAPON_LIST) WEAPONS[p.id as WeaponId] = packWeaponDef(p, WEAPONS[p.base as WeaponId]);

/** A Weapon Studio weapon's WeaponDef: a pack weapon's, with what the studio sets (src/weaponstudio/engine.ts). */
export function studioWeaponDef(p: PackWeapon, base: WeaponDef): WeaponDef {
  const def = packWeaponDef(p, base);
  const st = p.studio;
  if (!st) return def;
  // No pictures of its own: its base's, as its base shows them.
  if (!st.ownFrames) {
    def.frames = base.frames;
    def.viewScale = base.viewScale;
  } else def.viewScale = 1;
  if (st.spread !== undefined) def.spread = st.spread;
  if (st.semi) def.semi = true;
  if (st.reloadEmpty !== undefined && st.reloadEmpty > 0) def.reloadEmpty = st.reloadEmpty;
  if (st.hit) def.hit = st.hit;
  else delete def.hit;
  if (st.ammoPerShot && st.ammoPerShot > 1) def.ammoPerShot = Math.round(st.ammoPerShot);
  if (st.infinite) def.infinite = true;
  if (st.hitAt !== undefined) def.hitAt = st.hitAt;
  if (def.heavy && st.heavyTime) def.heavy = { ...def.heavy, rate: Math.max(def.heavy.rate, st.heavyTime) };
  def.flash = st.flash;
  def.fx = st.fx ?? 'plasma';
  def.aims = st.aim.on;
  if (st.aim.on && p.stats.scope) def.scope = p.stats.scope;
  else delete def.scope;
  // Its feel: its category's, scaled by its numbers, with the design's own recoil, cases and handling on top.
  def.feel = resolveFeel(defaultFeel(feelSourceOf(def, p)), st.feel);
  return def;
}

// The open project's Weapon Studio weapons, the same way (they come and go with the project).
onProjectWeapons((now, gone) => {
  for (const id of gone) delete (WEAPONS as Record<string, WeaponDef>)[id];
  for (const p of now) WEAPONS[p.id as WeaponId] = studioWeaponDef(p, WEAPONS[p.base as WeaponId]);
});
