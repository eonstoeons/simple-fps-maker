/**
 * The creator's own media, beyond plain pictures: sounds that replace the
 * game's sounds, "looks" (own pictures or sprite sheets for enemies, weapons
 * and objects), sprite sheet animations, and texture adjustments. Plain data
 * and small helpers shared by the editor and the game.
 */
import type { AssetMeta, EnemyId, ThingType, WeaponId } from './types';

// ---------------------------------------------------------------- sounds

export type EnemySound = `${EnemyId}_${'sight' | 'attack' | 'pain' | 'death' | 'idle'}`;
export type SoundId =
  | WeaponId
  | EnemySound
  | 'explosion'
  | 'pickup'
  | 'health'
  | 'armor'
  | 'ammo'
  | 'key'
  | 'reload'
  | 'empty'
  | 'switch'
  | 'hurt'
  | 'spin'
  | 'lever'
  | 'button'
  | 'locked'
  | 'fireball_hit'
  | 'exit'
  | 'death'
  | 'powerup'
  | 'teleport'
  | 'secret'
  | 'lift'
  | 'splash'
  | 'water_in'
  | 'water_out'
  | 'wade'
  | 'swim'
  | 'bubbles'
  | 'gasp'
  | 'drown'
  | 'flashlight'
  | 'charge'
  | 'medic'
  | 'bow_draw'
  | 'crossbow_reload'
  | 'arrow_hit'
  | 'zap';

export interface GameSoundInfo {
  id: SoundId;
  name: string;
  group: string;
}

const ENEMY_NAMES: Record<EnemyId, string> = {
  soldier: 'Soldier',
  zombie: 'Zombie',
  demon: 'Fire demon',
  skitter: 'Skitter',
  boss: 'Warlord',
  alien: 'Stalker',
  gunner: 'Heavy gunner',
  hound: 'Hellhound',
  bloater: 'Bloater',
};
const ALL_ENEMIES = ['soldier', 'zombie', 'demon', 'skitter', 'boss', 'alien', 'gunner', 'hound', 'bloater'] as const;
const ALL_WEAPONS = [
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
] as const;
const ENEMY_SOUND_NAMES = { sight: 'sees you', attack: 'attacks', pain: 'is hurt', death: 'dies', idle: 'growls (now and then)' } as const;

/** Every sound the game makes, in the order the Game settings list shows them. */
export const GAME_SOUNDS: readonly GameSoundInfo[] = [
  { id: 'knife', name: 'Knife', group: 'Weapons' },
  { id: 'pistol', name: 'Pistol shot', group: 'Weapons' },
  { id: 'shotgun', name: 'Shotgun shot', group: 'Weapons' },
  { id: 'rifle', name: 'Assault rifle shot', group: 'Weapons' },
  { id: 'minigun', name: 'Minigun shot', group: 'Weapons' },
  { id: 'spin', name: 'Minigun spinning up', group: 'Weapons' },
  { id: 'rocket', name: 'Rocket launch', group: 'Weapons' },
  { id: 'axe', name: 'Fire axe swing', group: 'Weapons' },
  { id: 'magnum', name: 'Magnum shot', group: 'Weapons' },
  { id: 'double', name: 'Double-barrel shot', group: 'Weapons' },
  { id: 'smg', name: 'Submachine gun shot', group: 'Weapons' },
  { id: 'grenade', name: 'Grenade launch', group: 'Weapons' },
  { id: 'sniper', name: 'Sniper rifle shot', group: 'Weapons' },
  { id: 'plasma', name: 'Plasma shot', group: 'Weapons' },
  { id: 'shortbow', name: 'Shortbow shot', group: 'Bows and crossbows' },
  { id: 'longbow', name: 'Longbow shot', group: 'Bows and crossbows' },
  { id: 'recurve', name: 'Recurve bow shot', group: 'Bows and crossbows' },
  { id: 'compound', name: 'Compound bow shot', group: 'Bows and crossbows' },
  { id: 'huntbow', name: 'Hunting bow shot', group: 'Bows and crossbows' },
  { id: 'fantasybow', name: 'Fantasy bow shot', group: 'Bows and crossbows' },
  { id: 'crudebow', name: 'Improvised bow shot', group: 'Bows and crossbows' },
  { id: 'crossbow', name: 'Crossbow shot', group: 'Bows and crossbows' },
  { id: 'heavyxbow', name: 'Heavy crossbow shot', group: 'Bows and crossbows' },
  { id: 'repeater', name: 'Repeating crossbow shot', group: 'Bows and crossbows' },
  { id: 'handxbow', name: 'Compact crossbow shot', group: 'Bows and crossbows' },
  { id: 'medievalxbow', name: 'Medieval crossbow shot', group: 'Bows and crossbows' },
  { id: 'huntxbow', name: 'Hunting crossbow shot', group: 'Bows and crossbows' },
  { id: 'fantasyxbow', name: 'Fantasy crossbow shot', group: 'Bows and crossbows' },
  { id: 'crudexbow', name: 'Improvised crossbow shot', group: 'Bows and crossbows' },
  { id: 'bow_draw', name: 'Drawing a bow', group: 'Bows and crossbows' },
  { id: 'crossbow_reload', name: 'Reloading a crossbow', group: 'Bows and crossbows' },
  { id: 'arrow_hit', name: 'Arrow or bolt hits', group: 'Bows and crossbows' },
  { id: 'zap', name: 'Energy bolt hits', group: 'Weapons' },
  { id: 'explosion', name: 'Explosion', group: 'Weapons' },
  { id: 'reload', name: 'Reload', group: 'Weapons' },
  { id: 'empty', name: 'Out of ammo click', group: 'Weapons' },
  { id: 'switch', name: 'Changing weapon', group: 'Weapons' },
  { id: 'hurt', name: 'Player hurt', group: 'Player' },
  { id: 'death', name: 'Player dies', group: 'Player' },
  { id: 'pickup', name: 'Weapon picked up', group: 'Player' },
  { id: 'health', name: 'Health picked up', group: 'Player' },
  { id: 'armor', name: 'Armor picked up', group: 'Player' },
  { id: 'ammo', name: 'Ammo picked up', group: 'Player' },
  { id: 'key', name: 'Key picked up', group: 'Player' },
  { id: 'powerup', name: 'Power-up picked up', group: 'Player' },
  { id: 'splash', name: 'Hurt by the floor (slime, acid, lava)', group: 'Player' },
  { id: 'flashlight', name: 'Flashlight on or off', group: 'Player' },
  { id: 'water_in', name: 'Into the water (splash)', group: 'Water' },
  { id: 'water_out', name: 'Out of the water', group: 'Water' },
  { id: 'wade', name: 'Wading step', group: 'Water' },
  { id: 'swim', name: 'Swimming stroke', group: 'Water' },
  { id: 'bubbles', name: 'Bubbles underwater', group: 'Water' },
  { id: 'gasp', name: 'Gasping for air', group: 'Water' },
  { id: 'drown', name: 'Drowning', group: 'Water' },
  { id: 'lever', name: 'Switch used', group: 'World' },
  { id: 'button', name: 'Button pressed', group: 'World' },
  { id: 'locked', name: 'Locked door', group: 'World' },
  { id: 'exit', name: 'Map finished', group: 'World' },
  { id: 'fireball_hit', name: 'Fireball bursts', group: 'World' },
  { id: 'teleport', name: 'Teleporter', group: 'World' },
  { id: 'secret', name: 'Secret found', group: 'World' },
  { id: 'lift', name: 'Lift moves', group: 'World' },
  { id: 'charge', name: 'Recharge station', group: 'World' },
  { id: 'medic', name: 'Health station', group: 'World' },
  ...ALL_ENEMIES.flatMap((e) =>
    (['sight', 'attack', 'pain', 'death', 'idle'] as const).map((k) => ({
      id: `${e}_${k}` as SoundId,
      name: `${ENEMY_NAMES[e]} ${ENEMY_SOUND_NAMES[k]}`,
      group: ENEMY_NAMES[e],
    })),
  ),
];

const SOUND_ID_SET = new Set<string>(GAME_SOUNDS.map((s) => s.id));
export const isSoundId = (v: string): v is SoundId => SOUND_ID_SET.has(v);

/** Audio files that can be imported. */
export const AUDIO_TYPES: Record<string, string> = {
  wav: 'audio/wav',
  mp3: 'audio/mpeg',
  ogg: 'audio/ogg',
  oga: 'audio/ogg',
  webm: 'audio/webm',
  m4a: 'audio/mp4',
};
/** Largest audio file accepted, in bytes. */
export const MAX_AUDIO_BYTES = 20 * 1024 * 1024;
/** Longest sound accepted, in seconds (music included). */
export const MAX_AUDIO_SECONDS = 600;

// ---------------------------------------------------------------- looks

/**
 * Something whose picture a creator can replace with their own sprite or
 * sprite sheet: an enemy, a weapon in the player's hands (`hand_<weapon>`),
 * or an object lying on the floor (its thing type).
 */
export type LookId =
  `enemy_${EnemyId}` | `hand_${WeaponId}` | Exclude<ThingType, 'player_start' | 'switch' | 'button' | 'exit' | 'decoration' | `enemy_${EnemyId}`>;

export interface LookInfo {
  id: LookId;
  name: string;
  group: 'Enemies' | 'Weapons in hand' | 'Objects';
  /** Animations it uses from a sprite sheet, in order of preference. */
  animations: readonly string[];
}

const WEAPON_NAMES: Record<WeaponId, string> = {
  knife: 'Knife',
  pistol: 'Pistol',
  shotgun: 'Shotgun',
  rifle: 'Assault rifle',
  minigun: 'Minigun',
  rocket: 'Rocket launcher',
  axe: 'Fire axe',
  magnum: 'Magnum revolver',
  double: 'Double-barrel shotgun',
  smg: 'Submachine gun',
  grenade: 'Grenade launcher',
  sniper: 'Sniper rifle',
  plasma: 'Plasma rifle',
  shortbow: 'Shortbow',
  longbow: 'Longbow',
  recurve: 'Recurve bow',
  compound: 'Compound bow',
  huntbow: 'Hunting bow',
  fantasybow: 'Fantasy bow',
  crudebow: 'Improvised bow',
  crossbow: 'Crossbow',
  heavyxbow: 'Heavy crossbow',
  repeater: 'Repeating crossbow',
  handxbow: 'Compact crossbow',
  medievalxbow: 'Medieval crossbow',
  huntxbow: 'Hunting crossbow',
  fantasyxbow: 'Fantasy crossbow',
  crudexbow: 'Improvised crossbow',
};

export const LOOKS: readonly LookInfo[] = [
  ...ALL_ENEMIES.map((e) => ({
    id: `enemy_${e}` as LookId,
    name: ENEMY_NAMES[e],
    group: 'Enemies' as const,
    animations: ['walk', 'attack', 'pain', 'death', 'idle'],
  })),
  ...ALL_WEAPONS.map((w) => ({
    id: `hand_${w}` as LookId,
    name: WEAPON_NAMES[w],
    group: 'Weapons in hand' as const,
    animations: ['idle', 'fire', 'reload'],
  })),
  ...(
    [
      ['weapon_knife', 'Knife (on the floor)'],
      ['weapon_pistol', 'Pistol (on the floor)'],
      ['weapon_shotgun', 'Shotgun (on the floor)'],
      ['weapon_rifle', 'Assault rifle (on the floor)'],
      ['weapon_minigun', 'Minigun (on the floor)'],
      ['weapon_rocket', 'Rocket launcher (on the floor)'],
      ['weapon_axe', 'Fire axe (on the floor)'],
      ['weapon_magnum', 'Magnum revolver (on the floor)'],
      ['weapon_double', 'Double-barrel shotgun (on the floor)'],
      ['weapon_smg', 'Submachine gun (on the floor)'],
      ['weapon_grenade', 'Grenade launcher (on the floor)'],
      ['weapon_sniper', 'Sniper rifle (on the floor)'],
      ['weapon_plasma', 'Plasma rifle (on the floor)'],
      ['weapon_shortbow', 'Shortbow (on the floor)'],
      ['weapon_longbow', 'Longbow (on the floor)'],
      ['weapon_recurve', 'Recurve bow (on the floor)'],
      ['weapon_compound', 'Compound bow (on the floor)'],
      ['weapon_huntbow', 'Hunting bow (on the floor)'],
      ['weapon_fantasybow', 'Fantasy bow (on the floor)'],
      ['weapon_crudebow', 'Improvised bow (on the floor)'],
      ['weapon_crossbow', 'Crossbow (on the floor)'],
      ['weapon_heavyxbow', 'Heavy crossbow (on the floor)'],
      ['weapon_repeater', 'Repeating crossbow (on the floor)'],
      ['weapon_handxbow', 'Compact crossbow (on the floor)'],
      ['weapon_medievalxbow', 'Medieval crossbow (on the floor)'],
      ['weapon_huntxbow', 'Hunting crossbow (on the floor)'],
      ['weapon_fantasyxbow', 'Fantasy crossbow (on the floor)'],
      ['weapon_crudexbow', 'Improvised crossbow (on the floor)'],

      ['pickup_health', 'Health pack'],
      ['pickup_armor', 'Armor'],
      ['pickup_vial', 'Health vial'],
      ['pickup_medkit', 'Large medkit'],
      ['pickup_helmet', 'Helmet'],
      ['pickup_battery', 'Flashlight battery'],
      ['ammo_bullets', 'Bullets'],
      ['ammo_shells', 'Shells'],
      ['ammo_rockets', 'Rockets'],
      ['ammo_heavy', 'Heavy rounds'],
      ['ammo_grenades', 'Grenades'],
      ['ammo_cells', 'Energy cells'],
      ['ammo_arrows', 'Arrows'],
      ['ammo_bolts', 'Bolts'],
      ['ammo_all', 'Max ammo box'],
      ['ammo_pack', 'Ammo pack'],
      ['key_red', 'Red key'],
      ['key_blue', 'Blue key'],
      ['key_yellow', 'Yellow key'],
      ['barrel', 'Exploding barrel'],
      ['power_invuln', 'Invulnerability'],
      ['power_berserk', 'Berserk'],
      ['power_damage', 'Damage boost'],
      ['power_speed', 'Speed boots'],
      ['power_suit', 'Hazard suit'],
      ['power_invis', 'Shadow cloak'],
      ['power_goggles', 'Light goggles'],
      ['power_map', 'Computer map'],
      ['power_mega', 'Mega health'],
      ['power_backpack', 'Backpack'],
      ['power_health_bonus', 'Health bonus'],
      ['power_armor_bonus', 'Armor bonus'],
    ] as const
  ).map(([id, name]) => ({ id: id as LookId, name, group: 'Objects' as const, animations: ['idle'] })),
];

const LOOK_ID_SET = new Set<string>(LOOKS.map((l) => l.id));
export const isLookId = (v: string): v is LookId => LOOK_ID_SET.has(v);

// ---------------------------------------------------------------- sprite sheets

/** The animation names the editor offers; creators can also type their own. */
export const ANIMATION_NAMES = ['idle', 'walk', 'attack', 'pain', 'death', 'fire', 'reload'] as const;

export interface SheetAnimation {
  name: string;
  /** Frame numbers, counted left to right, top to bottom from 0, in the order they play. */
  frames: number[];
  /** Frames per second. */
  fps: number;
  loop: boolean;
}

export interface SpriteSheet {
  frameW: number;
  frameH: number;
  animations: SheetAnimation[];
}

/**
 * The layers of a sprite drawn in the Animation studio, kept with it so it opens again with
 * them. Each layer is a PNG (data URL) with its frames on the same grid as the sheet's picture.
 * Only the editor uses this; exported games leave it out.
 */
export interface StudioLayers {
  kind: 'sprite' | 'enemy' | 'weapon';
  frames: number;
  palette: string[];
  /** Every animation, the empty ones too (the sheet has only those with something drawn). */
  animations?: SheetAnimation[];
  layers: { name: string; visible: boolean; opacity: number; png: string }[];
}

/** Kept layers read from a file, repaired; null if they cannot be used. */
export function normalizeStudioLayers(raw: unknown): StudioLayers | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const r = raw as Record<string, unknown>;
  const kind = r.kind === 'enemy' || r.kind === 'weapon' ? r.kind : 'sprite';
  const frames = typeof r.frames === 'number' && r.frames >= 1 ? Math.min(SHEET_LIMITS.maxFrames, Math.round(r.frames)) : 0;
  if (!frames || !Array.isArray(r.layers)) return null;
  const layers: StudioLayers['layers'] = [];
  for (const l of r.layers.slice(0, 16)) {
    if (typeof l !== 'object' || l === null) continue;
    const x = l as Record<string, unknown>;
    if (typeof x.png !== 'string' || !x.png.startsWith('data:image/png;base64,')) continue;
    layers.push({
      name: typeof x.name === 'string' && x.name.trim() ? x.name.trim().slice(0, 40) : `Layer ${layers.length + 1}`,
      visible: x.visible !== false,
      opacity: typeof x.opacity === 'number' && Number.isFinite(x.opacity) ? Math.max(0, Math.min(1, x.opacity)) : 1,
      png: x.png,
    });
  }
  if (!layers.length) return null;
  const palette = (Array.isArray(r.palette) ? r.palette : []).filter((c): c is string => typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c)).slice(0, 64);
  const out: StudioLayers = { kind, frames, palette, layers };
  if (Array.isArray(r.animations)) {
    const fixed = normalizeSheet({ frameW: 4, frameH: 4, animations: r.animations });
    // Read the way a sheet's are, but frames may point past the drawn ones: keep them as written.
    if (fixed) out.animations = fixed.animations.filter((a) => a.frames.every((f) => f < frames)).slice(0, SHEET_LIMITS.maxAnimations);
  }
  return out;
}

export const SHEET_LIMITS = { maxImage: 4096, maxFrame: 512, minFrame: 4, maxFrames: 256, maxAnimations: 40, fps: [1, 30] as const };

/** Columns and rows of whole frames in a sheet. */
export function sheetGrid(width: number, height: number, sheet: Pick<SpriteSheet, 'frameW' | 'frameH'>): { cols: number; rows: number; count: number } {
  const cols = Math.max(0, Math.floor(width / sheet.frameW));
  const rows = Math.max(0, Math.floor(height / sheet.frameH));
  return { cols, rows, count: cols * rows };
}

/** Where frame `n` is in the sheet picture: x, y, width, height. */
export function frameRect(sheet: Pick<SpriteSheet, 'frameW' | 'frameH'>, cols: number, n: number): [number, number, number, number] {
  return [(n % cols) * sheet.frameW, Math.floor(n / cols) * sheet.frameH, sheet.frameW, sheet.frameH];
}

/** The id the game's texture array uses for one frame of a sprite sheet. */
export const frameId = (assetId: string, n: number) => `${assetId}#${n}`;

/** The first of `names` the sheet has, or its first animation. */
export function pickAnimation(sheet: SpriteSheet, names: readonly string[]): SheetAnimation | null {
  for (const n of names) {
    const a = sheet.animations.find((x) => x.name === n && x.frames.length);
    if (a) return a;
  }
  return sheet.animations.find((x) => x.frames.length) ?? null;
}

/** The frame an animation shows `t` seconds after it started (the last one once a non-looping animation ends). */
export function frameAt(a: SheetAnimation, t: number): number {
  const i = Math.floor(Math.max(0, t) * a.fps);
  return a.frames[a.loop ? i % a.frames.length : Math.min(i, a.frames.length - 1)];
}

/**
 * For each side an enemy is seen from (0 its front … 4 its back), every view of its sprite sheet,
 * nearest first, so a missing view uses the nearest one drawn (side views are mirrored as needed).
 */
const VIEW_FALLBACK: readonly (readonly string[])[] = [
  ['front', 'front-side', 'side', 'back-side', 'back'],
  ['front-side', 'side', 'front', 'back-side', 'back'],
  ['side', 'front-side', 'back-side', 'front', 'back'],
  ['back-side', 'side', 'back', 'front-side', 'front'],
  ['back', 'back-side', 'side', 'front-side', 'front'],
];

/**
 * The animation of a sheet to show for an enemy seen from one side (`view` 0 its front … 4 its
 * back): the first of `names` that the sheet has, in the view nearest to that side. "walk" is the
 * front; "walk-front-side", "walk-side", "walk-back-side" and "walk-back" the others. Side views
 * are drawn facing right; `mirror` says they are seen from the other side and must be flipped.
 */
export function pickViewAnimation(
  sheet: SpriteSheet,
  names: readonly string[],
  view: number,
  otherSide: boolean,
): { anim: SheetAnimation; mirror: boolean } | null {
  const order = VIEW_FALLBACK[Math.max(0, Math.min(4, Math.round(view)))];
  for (const base of names)
    for (const v of order) {
      const anim = sheet.animations.find((a) => a.name === (v === 'front' ? base : `${base}-${v}`) && a.frames.length);
      if (anim) return { anim, mirror: otherSide && v !== 'front' && v !== 'back' };
    }
  return null;
}

/** Repair a sheet description read from a file; null if it cannot be used with this picture. */
export function normalizeSheet(raw: unknown, width?: number, height?: number): SpriteSheet | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const r = raw as Record<string, unknown>;
  const int = (v: unknown, lo: number, hi: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(lo, Math.min(hi, Math.round(v))) : null);
  // A frame size below one pixel is nonsense, not something to round up.
  const size = (v: unknown) => (typeof v === 'number' && v >= 1 ? int(v, SHEET_LIMITS.minFrame, SHEET_LIMITS.maxFrame) : null);
  const frameW = size(r.frameW);
  const frameH = size(r.frameH);
  if (!frameW || !frameH) return null;
  const count = width && height ? sheetGrid(width, height, { frameW, frameH }).count : SHEET_LIMITS.maxFrames;
  if (count < 1) return null;
  const animations: SheetAnimation[] = [];
  for (const a of Array.isArray(r.animations) ? r.animations.slice(0, SHEET_LIMITS.maxAnimations) : []) {
    if (typeof a !== 'object' || a === null) continue;
    const x = a as Record<string, unknown>;
    const name = typeof x.name === 'string' && x.name.trim() ? x.name.trim().slice(0, 24) : 'idle';
    // Frames are rounded to whole numbers; those not in the picture are dropped (not moved onto the last frame).
    const last = Math.min(count, SHEET_LIMITS.maxFrames) - 1;
    const frames = (Array.isArray(x.frames) ? x.frames : [])
      .map((f) => (typeof f === 'number' && Number.isFinite(f) ? Math.round(f) : -1))
      .filter((f) => f >= 0 && f <= last)
      .slice(0, SHEET_LIMITS.maxFrames);
    if (!frames.length) continue;
    animations.push({ name, frames, fps: int(x.fps, SHEET_LIMITS.fps[0], SHEET_LIMITS.fps[1]) ?? 8, loop: x.loop !== false });
  }
  if (!animations.length) animations.push({ name: 'idle', frames: [0], fps: 8, loop: true });
  return { frameW, frameH, animations };
}

// ---------------------------------------------------------------- texture adjustments

/** Changes made to a texture in the Adjust texture window. The picture is stored with them applied. */
export interface TextureAdjust {
  /** The texture it was made from (built-in or the project's own). */
  from: string;
  /** −100 … 100 */
  brightness: number;
  contrast: number;
  saturation: number;
  /** A colour mixed in, and how much (0 … 100). */
  tint: string;
  tintAmount: number;
  /** Quarter turns clockwise. */
  rotate: 0 | 90 | 180 | 270;
  flipX: boolean;
  flipY: boolean;
  /** Shift in pixels (the picture wraps around, so it still tiles). */
  offsetX: number;
  offsetY: number;
}

export const TEXTURE_SCALES = [0.5, 1, 2, 4] as const;

export function defaultAdjust(from: string): TextureAdjust {
  return { from, brightness: 0, contrast: 0, saturation: 0, tint: '#ff8040', tintAmount: 0, rotate: 0, flipX: false, flipY: false, offsetX: 0, offsetY: 0 };
}

export function normalizeAdjust(raw: unknown): TextureAdjust | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.from !== 'string' || !r.from) return null;
  const d = defaultAdjust(r.from);
  const n = (v: unknown, lo: number, hi: number, f: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(lo, Math.min(hi, Math.round(v))) : f);
  return {
    from: r.from,
    brightness: n(r.brightness, -100, 100, 0),
    contrast: n(r.contrast, -100, 100, 0),
    saturation: n(r.saturation, -100, 100, 0),
    tint: typeof r.tint === 'string' && /^#[0-9a-f]{6}$/i.test(r.tint) ? r.tint : d.tint,
    tintAmount: n(r.tintAmount, 0, 100, 0),
    rotate: ([0, 90, 180, 270] as const).find((x) => x === r.rotate) ?? 0,
    flipX: r.flipX === true,
    flipY: r.flipY === true,
    offsetX: n(r.offsetX, 0, 63, 0),
    offsetY: n(r.offsetY, 0, 63, 0),
  };
}

/** How many cells one repeat of a texture covers (1 when it has no scale). */
export const textureScale = (a: Pick<AssetMeta, 'scale'> | undefined) => a?.scale ?? 1;
