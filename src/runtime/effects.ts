/**
 * Effects in the game, besides the classic puffs and explosions game.ts draws itself:
 *
 * - FX_LOOKS: how each kind of effect looks (its `fx_<kind><frame>` pictures, size, brightness)
 *   and moves (debris and casings fall and bounce, smoke and embers rise, drops splash).
 * - impactKind: which effect a bullet makes on the surface it hits (sparks on metal, dust on
 *   stone and concrete, chips on wood, earth, glass, snow; a splash on water).
 * - Placeable effects (EMITTERS): fires, steam vents, drips, sparking wires, fireflies, spell
 *   glows, portals, rune circles, bleeding walls, ghosts and more. Each is a decoration whose art
 *   is an `emit_…` picture; the game draws the effect instead of the picture.
 * - Shell casings, tracers, rocket trails and the screen's fear effect.
 *
 * Every picture is painted in code by tools/art/effects.py. Particles are capped so a busy
 * scene stays cheap on phones.
 */
import { BUILTIN_TEXTURES } from '../assets/builtin';
import { SPAN_SKY, columnIndex, spanAt, type Space } from '../project/space';
import type { Thing } from '../project/types';
import { UNIT } from './mesh';
import type { SoundCategory } from '../project/audioSettings';
import type { CasingKind, Discharge, FeelCasing } from '../project/feel';

/** An effect in the game's list (game.ts Effect): world units, y up. */
export interface FxParticle {
  kind: string;
  x: number;
  y: number;
  z: number;
  age: number;
  vx?: number;
  vy?: number;
  vz?: number;
  s?: number;
  life?: number;
  land?: number;
  r?: number;
  /** A thrown-out case (src/project/feel.ts): its gravity and bounce (instead of its kind's), how fast it tumbles, silent on landing. */
  g?: number;
  b?: number;
  sp?: number;
  q?: boolean;
  /** It has made its landing sound. */
  k?: boolean;
}

/**
 * How one kind of effect looks and moves. `anchor`: the height in its picture (0 top, 1 bottom)
 * that sits at the effect's position. `loop`: frames repeat this many times a second instead of
 * playing once over its time. `gravity` in world units per second squared; `bounce` keeps this
 * much speed off the floor (0: it stops); `drag` slows it down per second.
 */
export interface FxLook {
  frames: number;
  time: number;
  size: number;
  anchor: number;
  light: number;
  loop?: number;
  gravity?: number;
  bounce?: number;
  drag?: number;
  /** Rest on the floor once landed (casings, debris) instead of passing through it. */
  rest?: boolean;
}

export const FX_LOOKS: Readonly<Record<string, FxLook>> = {
  sparks: { frames: 3, time: 0.24, size: 0.5, anchor: 0.5, light: 2.6 },
  dust: { frames: 4, time: 0.5, size: 0.6, anchor: 0.52, light: 1.05 },
  dirt: { frames: 3, time: 0.45, size: 0.5, anchor: 0.8, light: 1 },
  glass: { frames: 3, time: 0.36, size: 0.5, anchor: 0.5, light: 1.5 },
  powder: { frames: 3, time: 0.45, size: 0.5, anchor: 0.6, light: 1.15 },
  acid: { frames: 3, time: 0.4, size: 0.4, anchor: 0.5, light: 1.6 },
  frost: { frames: 3, time: 0.4, size: 0.5, anchor: 0.5, light: 1.6 },
  magic: { frames: 3, time: 0.45, size: 0.6, anchor: 0.5, light: 2.3 },
  shield: { frames: 3, time: 0.36, size: 0.65, anchor: 0.5, light: 2 },
  smoke: { frames: 4, time: 1.7, size: 0.85, anchor: 0.62, light: 0.85, drag: 0.6 },
  trail: { frames: 3, time: 0.55, size: 0.24, anchor: 0.5, light: 0.95 },
  debris: { frames: 4, time: 1.8, size: 0.14, anchor: 0.5, light: 1, loop: 10, gravity: 7, bounce: 0.3, rest: true },
  ember: { frames: 2, time: 1.4, size: 0.06, anchor: 0.5, light: 2.6, loop: 9, drag: 0.8 },
  spark: { frames: 2, time: 0.7, size: 0.07, anchor: 0.5, light: 2.8, loop: 14, gravity: 6, bounce: 0.35, drag: 0.4 },
  blast: { frames: 6, time: 0.9, size: 2.4, anchor: 0.7, light: 1.9 },
  casing: { frames: 4, time: 3, size: 0.04, anchor: 0.5, light: 1.05, loop: 14, gravity: 7, bounce: 0.35, rest: true },
  shell: { frames: 4, time: 3, size: 0.055, anchor: 0.5, light: 1.05, loop: 11, gravity: 7, bounce: 0.3, rest: true },
  bigcase: { frames: 4, time: 3, size: 0.055, anchor: 0.5, light: 1.05, loop: 12, gravity: 7, bounce: 0.3, rest: true },
  cell: { frames: 4, time: 3, size: 0.055, anchor: 0.5, light: 2.1, loop: 9, gravity: 7, bounce: 0.3, rest: true },
  core: { frames: 4, time: 3, size: 0.07, anchor: 0.5, light: 2.2, loop: 8, gravity: 7, bounce: 0.25, rest: true },
  shard: { frames: 4, time: 2, size: 0.06, anchor: 0.5, light: 2, loop: 16, gravity: 6, bounce: 0.2, rest: true },
  arc: { frames: 3, time: 0.3, size: 0.6, anchor: 0.5, light: 3, loop: 18 },
  flame: { frames: 4, time: 0.6, size: 0.6, anchor: 1, light: 2.1, loop: 10 },
  steam: { frames: 4, time: 1.3, size: 0.7, anchor: 0.72, light: 1.1, drag: 0.5 },
  drip: { frames: 3, time: 2.5, size: 0.16, anchor: 0.53, light: 1.2, gravity: 6 },
  bleed: { frames: 3, time: 2.5, size: 0.16, anchor: 0.53, light: 1.1, gravity: 6 },
  heal: { frames: 3, time: 1.1, size: 0.6, anchor: 0.85, light: 2.2 },
  sparkle: { frames: 3, time: 0.9, size: 0.5, anchor: 0.5, light: 2.3 },
  leaf: { frames: 4, time: 7, size: 0.13, anchor: 0.5, light: 1, loop: 3 },
  mist: { frames: 3, time: 5, size: 1.7, anchor: 0.6, light: 1.05 },
  gas: { frames: 3, time: 4, size: 1.3, anchor: 0.65, light: 1.2 },
  gloom: { frames: 3, time: 4.5, size: 1.5, anchor: 0.65, light: 1 },
  lava: { frames: 2, time: 1.2, size: 0.14, anchor: 0.5, light: 2.6, loop: 8, gravity: 6 },
  ghost: { frames: 4, time: 3.5, size: 0.95, anchor: 1, light: 1.4, loop: 3 },
  shade: { frames: 2, time: 0.5, size: 0.9, anchor: 1, light: 1, loop: 12 },
  wisp: { frames: 3, time: 1, size: 0.22, anchor: 0.62, light: 2.4, loop: 8 },
  curse: { frames: 3, time: 1.3, size: 0.8, anchor: 0.5, light: 1.6, loop: 5 },
  holy: { frames: 3, time: 0.8, size: 0.8, anchor: 0.5, light: 2, loop: 8 },
};

/** Every effect picture this file draws (frames are numbered from 0): the tracker and the tests use this list. */
export const FX_PICTURES = [
  'fx_sparks',
  'fx_dust',
  'fx_dirt',
  'fx_glass',
  'fx_powder',
  'fx_acid',
  'fx_frost',
  'fx_magic',
  'fx_shield',
  'fx_smoke',
  'fx_trail',
  'fx_debris',
  'fx_ember',
  'fx_spark',
  'fx_blast',
  'fx_casing',
  'fx_shell',
  'fx_bigcase',
  'fx_cell',
  'fx_core',
  'fx_shard',
  'fx_arc',
  'fx_flame',
  'fx_steam',
  'fx_drip',
  'fx_bleed',
  'fx_heal',
  'fx_sparkle',
  'fx_leaf',
  'fx_mist',
  'fx_gas',
  'fx_gloom',
  'fx_lava',
  'fx_ghost',
  'fx_shade',
  'fx_wisp',
  'fx_curse',
  'fx_holy',
  'fx_tele',
  'fx_orbfire',
  'fx_orbice',
  'fx_orbshock',
  'fx_orbpoison',
  'fx_orbholy',
  'fx_orbshadow',
  'fx_portal',
  'fx_runes',
  'fx_summon',
  'fx_barrier',
  'fx_bloodwall',
  'fx_flesh',
  'fx_nest',
] as const;

/** The most effects alive at once (the oldest ambient ones go first). */
export const MAX_EFFECTS = 420;
/** Placed effects further than this (map units) from the player do nothing and are not drawn. */
const EMITTER_REACH = 22;

// ------------------------------------------------------------ what a bullet hits

export type Surface = 'metal' | 'stone' | 'wood' | 'earth' | 'glass' | 'snow' | 'ice' | 'flesh' | 'acid' | 'lava' | 'water' | 'soft' | 'other';

// The first list with one of a texture's words decides (so a boarded-up window is wood, a cloth wall soft).
// Every built-in texture must match one list (a unit test checks); 'other' is only for the creator's own.
const TAG_SURFACES: [Surface, readonly string[]][] = [
  // prettier-ignore
  ['soft', ['cloth', 'fabric', 'canvas', 'carpet', 'tapestry', 'leather', 'padded', 'cushion', 'rubber', 'wallpaper', 'tent', 'curtains', 'curtain', 'drapes', 'hologram', 'holographic', 'tar']],
  ['wood', ['boarded']],
  ['stone', ['slit', 'loophole', 'prison']],
  ['glass', ['glass', 'window', 'skylight', 'crystal']],
  ['acid', ['acid', 'slime', 'toxic', 'contaminated']],
  ['lava', ['lava', 'magma']],
  // Not 'water' alone: many textures are only water-stained.
  ['water', ['waterfall', 'cascade']],
  ['flesh', ['flesh', 'organic', 'gore', 'meat']],
  ['ice', ['ice', 'frozen', 'frost', 'cryo', 'permafrost']],
  ['snow', ['snow']],
  // prettier-ignore
  ['earth', ['dirt', 'earth', 'sand', 'grass', 'mud', 'soil', 'desert', 'sandbag', 'ash', 'ground', 'moss', 'riverbed', 'leaves', 'ferns', 'jungle', 'foliage', 'reeds', 'hedge', 'forest', 'trees', 'nest', 'straw', 'rushes', 'wasteland', 'badlands', 'clay', 'salt', 'canopy', 'fungus', 'mushrooms', 'hive']],
  // prettier-ignore
  ['wood', ['wood', 'planks', 'plank', 'logs', 'barn', 'clapboard', 'beam', 'lath', 'crate', 'bark', 'walnut', 'timber', 'wattle', 'boards', 'bamboo', 'pallet', 'tatami', 'reed', 'veneer', 'lattice', 'shutters']],
  // prettier-ignore
  ['metal', ['metal', 'steel', 'iron', 'copper', 'bronze', 'aluminium', 'zinc', 'grate', 'mesh', 'rivet', 'rivets', 'machine', 'pipe', 'boiler', 'deck', 'bulkhead', 'vent', 'duct', 'catwalk', 'shutter', 'hangar', 'airlock', 'computer', 'console', 'screen', 'electric', 'reactor', 'morgue', 'panel', 'panels', 'lab', 'scifi', 'sci-fi', 'composite', 'hazard', 'energy', 'conduit', 'circuits', 'hatch', 'pressure', 'ship', 'garage', 'blast', 'glitch', 'grid', 'hull', 'brass', 'racking', 'trusses', 'subway', 'train', 'bars', 'grille', 'wrought', 'sign', 'warning', 'hex', 'insulated', 'shelves', 'supermarket', 'cable', 'tray']],
  // prettier-ignore
  ['stone', ['concrete', 'stone', 'stones', 'brick', 'marble', 'granite', 'rock', 'rocks', 'plaster', 'tile', 'block', 'masonry', 'cinder', 'slate', 'limestone', 'sandstone', 'drywall', 'cobblestones', 'pebbles', 'mosaic', 'tesserae', 'flagstones', 'slabs', 'cyclopean', 'boulders', 'mudbrick', 'adobe', 'crypt', 'bones', 'skulls', 'temple', 'dungeon', 'cathedral', 'vault', 'coffered', 'collapsed', 'rebar', 'debris', 'render', 'castle', 'basalt', 'coral', 'reef', 'asphalt', 'tarmac', 'road', 'ward', 'operating', 'neon', 'mold', 'fresco', 'occult']],
  // Last: doors and boards that nothing above names are wooden.
  ['wood', ['door', 'chalkboard', 'blackboard']],
  // Camouflage netting (camo-painted steel is metal, above), plain linoleum.
  ['soft', ['camo', 'net', 'linoleum']],
];

const SURFACE_OF = new Map<string, Surface>();
for (const t of BUILTIN_TEXTURES) {
  const words = new Set([...(t.tags ?? []), ...t.id.split('_')]);
  const hit = TAG_SURFACES.find(([, tags]) => tags.some((w) => words.has(w)));
  SURFACE_OF.set(t.id, hit ? hit[0] : 'other');
}

/** What a texture is made of, from its tags (the creator's own textures are 'other'). */
export function surfaceOf(texture: string): Surface {
  return SURFACE_OF.get(texture) ?? 'other';
}

/**
 * Disable Gore (player option, Options; off by default): what an effect shows as. Blood and ichor show as a plain puff (the
 * hit still shows), falling blood as a water drop; everything else as it is (machines' oil, sparks, smoke, blasts, and paint:
 * paint is not gore). Only the look: the game makes the same effects either way.
 */
export const GORE_SHOWN: Readonly<Record<string, string>> = { blood: 'puff', ichor: 'puff', bleed: 'drip' };
export const shownKind = (kind: string, noGore: boolean): string => (noGore ? (GORE_SHOWN[kind] ?? kind) : kind);

/** Paintball Mode (player option; off by default): the paint colours, blue and green (a splat), and each one's ball in flight. */
export const PAINTS = ['paintb', 'paintg'] as const;
export type Paint = (typeof PAINTS)[number];
export const ballOf = (p: Paint): 'pballb' | 'pballg' => (p === 'paintb' ? 'pballb' : 'pballg');

/** The effect a bullet makes on each surface. */
export const IMPACTS: Readonly<Record<Surface, string>> = {
  metal: 'sparks',
  stone: 'dust',
  wood: 'splinter',
  earth: 'dirt',
  glass: 'glass',
  snow: 'powder',
  ice: 'frost',
  flesh: 'blood',
  acid: 'acid',
  lava: 'fire',
  water: 'ripple',
  soft: 'puff',
  other: 'puff',
};

/**
 * The texture of the surface a shot struck: `x, y, z` (z in height steps) is just in front of
 * it, `d` the way the shot went. A wall, a door, a floor or a ceiling; null when unknown.
 */
export function surfaceHit(space: Space, x: number, y: number, z: number, d: { x: number; y: number; z: number }): string | null {
  const level = space.level;
  const px = x + d.x * 0.06;
  const py = y + d.y * 0.06;
  const pz = z + d.z * 0.06;
  const here = columnIndex(space, Math.floor(x), Math.floor(y));
  const there = columnIndex(space, Math.floor(px), Math.floor(py));
  if (there < 0) return null;
  if (here !== there) {
    // Into the next column: its wall (a wall cell, a door, or the riser of a higher floor).
    let f = 0;
    while (f + 1 < level.floors.length && level.floors[f + 1].elevation <= pz) f++;
    const cell = level.floors[f]?.cells[there];
    if (!cell) return null;
    if (cell.kind === 'floor' && cell.door) return cell.door.texture;
    return cell.wall;
  }
  const s = spanAt(space, Math.floor(x), Math.floor(y), z);
  if (s < 0) return null;
  const mid = (space.bottom[s] + Math.min(space.top[s], space.bottom[s] + 64)) / 2;
  if (pz < mid) {
    const cell = level.floors[space.floorOf[s]]?.cells[there];
    return cell ? cell.floor : null;
  }
  if (space.flags[s] & SPAN_SKY) return null;
  const cf = space.ceilOf[s];
  const cell = level.floors[cf]?.cells[there];
  return cell ? cell.ceiling : null;
}

/** The effects that are a bullet's mark on a surface (the game state counts them as puffs). */
export const SURFACE_IMPACTS: ReadonlySet<string> = new Set(['puff', 'sparks', 'dust', 'splinter', 'dirt', 'glass', 'powder', 'frost', 'acid']);

/** How many effects of each kind are in a list. */
export function countKinds(list: readonly { kind: string }[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const e of list) out[e.kind] = (out[e.kind] ?? 0) + 1;
  return out;
}

/** Bullet impact effect for a surface texture (null: the classic puff). */
export function impactKind(texture: string | null): string {
  return texture ? IMPACTS[surfaceOf(texture)] : 'puff';
}

// ------------------------------------------------------------ casings and tracers

/** What a weapon throws out when it fires: a brass case, a shotgun shell, or nothing. */
export function casingOf(weapon: string, ammo: string | null | undefined): 'casing' | 'shell' | null {
  // A revolver keeps its cases in the cylinder; a double-barrelled shotgun drops them when it is opened.
  if (weapon === 'magnum' || weapon === 'double') return null;
  if (ammo === 'shells') return 'shell';
  if (ammo === 'bullets' || ammo === 'heavy') return 'casing';
  return weapon === 'pistol' || weapon === 'magnum' || weapon === 'rifle' || weapon === 'smg' || weapon === 'minigun' || weapon === 'sniper' ? 'casing' : null;
}

/** The effect each kind of thrown-out case is drawn as (src/project/feel.ts CasingKind). */
export const CASE_EFFECTS: Readonly<Record<Exclude<CasingKind, 'none'>, string>> = {
  brass: 'casing',
  big: 'bigcase',
  shell: 'shell',
  cell: 'cell',
  core: 'core',
  shard: 'shard',
};
/** Effects that are thrown-out cases: they tumble, land with a sound, and lie still on the floor. */
const CASES: ReadonlySet<string> = new Set(Object.values(CASE_EFFECTS));
/** Their landing sounds (the first that exists; none for alien fragments). */
export const CASE_SOUNDS: Readonly<Record<string, string[]>> = {
  casing: ['shell-eject'],
  bigcase: ['shell-eject'],
  shell: ['shotgun-shell-drop'],
  cell: ['mag-drop'],
  core: ['mag-drop'],
};

/** Every how many shots a weapon shows a tracer (0: never). */
export function tracerEvery(weapon: string): number {
  return weapon === 'minigun' ? 2 : weapon === 'rifle' || weapon === 'smg' ? 3 : weapon === 'sniper' ? 1 : 0;
}

// ------------------------------------------------------------ placeable effects (decorations)

/**
 * A placeable effect: what stands in its place (a brazier, a barrel; none for most), the light it
 * gives (colour 0 … 1, reach in map cells, strength), and where it is drawn: on the floor, on the
 * wall it is next to, or flat on the floor.
 */
export interface EmitterDef {
  name: string;
  stand?: string;
  light?: { color: [number, number, number]; radius: number; strength: number; flicker?: number };
  mount?: 'wall' | 'flat';
}

const FIRE_LIGHT = { color: [1, 0.55, 0.2] as [number, number, number], radius: 3.6, strength: 1.1, flicker: 0.25 };

export const EMITTERS: Readonly<Record<string, EmitterDef>> = {
  emit_flames: { name: 'Fire', light: FIRE_LIGHT },
  emit_brazier: { name: 'Brazier fire', stand: 'fx_brazier', light: FIRE_LIGHT },
  emit_firebarrel: { name: 'Fire barrel', stand: 'fx_firebarrel', light: FIRE_LIGHT },
  emit_smoke: { name: 'Smoke column' },
  emit_steam: { name: 'Steam vent', mount: 'flat' },
  emit_drip: { name: 'Dripping water' },
  emit_sparks: { name: 'Broken wire sparks', light: { color: [1, 0.85, 0.5], radius: 2.6, strength: 0, flicker: 1 } },
  emit_arcs: { name: 'Electrical arcs', light: { color: [0.5, 0.7, 1], radius: 3, strength: 0.9, flicker: 0.8 } },
  emit_motes: { name: 'Dust motes' },
  emit_fireflies: { name: 'Fireflies' },
  emit_insects: { name: 'Flies buzzing' },
  emit_leaves: { name: 'Falling leaves' },
  emit_mist: { name: 'Mist' },
  emit_gas: { name: 'Toxic gas', light: { color: [0.5, 1, 0.3], radius: 2.2, strength: 0.35 } },
  emit_embers: { name: 'Rising embers', light: { color: [1, 0.45, 0.15], radius: 2.4, strength: 0.5, flicker: 0.2 } },
  emit_lava: { name: 'Lava bubbles', light: { color: [1, 0.45, 0.12], radius: 3, strength: 0.9, flicker: 0.15 } },
  emit_spores: { name: 'Floating spores', light: { color: [0.6, 1, 0.6], radius: 2, strength: 0.25 } },
  emit_radiation: { name: 'Radiation glow', light: { color: [0.45, 1, 0.3], radius: 3.2, strength: 0.8, flicker: 0.1 } },
  emit_magic: { name: 'Magical particles', light: { color: [1, 0.85, 0.45], radius: 2, strength: 0.45 } },
  emit_heal: { name: 'Healing light', light: { color: [0.4, 1, 0.55], radius: 2.6, strength: 0.8 } },
  emit_portal: { name: 'Portal swirl', light: { color: [0.75, 0.35, 1], radius: 4, strength: 1.2 } },
  emit_runes: { name: 'Glowing rune circle', mount: 'flat', light: { color: [0.4, 0.85, 1], radius: 2.8, strength: 0.8 } },
  emit_summon: { name: 'Summoning circle', mount: 'flat', light: { color: [1, 0.3, 0.15], radius: 3, strength: 0.9 } },
  emit_barrier: { name: 'Magic barrier', light: { color: [0.4, 0.7, 1], radius: 2.6, strength: 0.7 } },
  emit_orbfire: { name: 'Fire spell glow', light: { color: [1, 0.55, 0.2], radius: 3, strength: 1, flicker: 0.2 } },
  emit_orbice: { name: 'Ice spell glow', light: { color: [0.6, 0.85, 1], radius: 3, strength: 0.9 } },
  emit_orbshock: { name: 'Lightning spell glow', light: { color: [0.6, 0.7, 1], radius: 3, strength: 1, flicker: 0.6 } },
  emit_orbpoison: { name: 'Poison spell glow', light: { color: [0.5, 1, 0.3], radius: 3, strength: 0.8 } },
  emit_orbholy: { name: 'Holy spell glow', light: { color: [1, 0.9, 0.55], radius: 3.2, strength: 1.1 } },
  emit_orbshadow: { name: 'Shadow spell glow', light: { color: [0.55, 0.25, 0.9], radius: 2.6, strength: 0.6 } },
  emit_blooddrip: { name: 'Dripping blood' },
  emit_bleedwall: { name: 'Bleeding wall', mount: 'wall' },
  emit_flesh: { name: 'Breathing flesh wall', mount: 'wall' },
  emit_nest: { name: 'Creature nest' },
  emit_gloom: { name: 'Dark mist' },
  emit_shadow: { name: 'Flickering shadow' },
  emit_ghost: { name: 'Ghostly apparition', light: { color: [0.6, 0.8, 1], radius: 2.2, strength: 0 } },
  emit_wisps: { name: 'Ghostly wisps', light: { color: [0.5, 0.8, 1], radius: 2.6, strength: 0.7 } },
  emit_possessed: { name: 'Possessed object' },
  emit_dread: { name: 'Fear zone' },
  emit_curse: { name: 'Dark energy', light: { color: [0.55, 0.2, 0.85], radius: 2.4, strength: 0.6 } },
  emit_holy: { name: 'Holy light', light: { color: [1, 0.9, 0.6], radius: 3.4, strength: 1.2 } },
};

export const isEmitter = (art: string): boolean => art in EMITTERS;

/** A placed effect in the running game. Heights in world units. */
export interface Emitter {
  id: string;
  art: string;
  x: number;
  y: number;
  /** Floor and ceiling under and over it (world units); the ceiling is capped a few walls up under open sky. */
  floor: number;
  ceil: number;
  /** Its size from the decoration's Size (1: as made). */
  size: number;
  /** Facing (radians), for barriers. */
  angle: number;
  light: number;
  /** Seconds to the next puff, drop or burst; a running timer; a value of its own (0 … 1). */
  next: number;
  t: number;
  seed: number;
  /** Wall pictures: the wall it is against (the cell beside it and which way the face looks). */
  wall: { cx: number; cy: number; dx: number; dy: number } | null;
  /** Possessed objects: what it shakes (and where each stood); fear zones and ghosts: their state. */
  shaken: { s: { x: number; y: number }; x: number; y: number }[] | null;
  state: number;
  /** When the player first came near (wall pictures start bleeding or growing then), or -1. */
  seen: number;
}

/** What the effects need from the game. */
export interface FxHost {
  readonly space: Space;
  time(): number;
  /** The player: map position, eye height (world units) and facing. */
  eye(): { x: number; y: number; z: number; yaw: number };
  push(e: FxParticle): void;
  count(): number;
  billboard(x: number, y: number, y0: number, size: number, texture: string, light: number, flip?: boolean): void;
  /** A picture lying flat at height h (world units), centred on (x, y), `r` half its width, turned by `angle`. */
  flat(x: number, y: number, h: number, r: number, angle: number, texture: string, light: number): void;
  /** A standing picture along a line: centre (x, y), facing `angle` (its normal), from height b up h, w wide (seen from both sides). */
  panel(x: number, y: number, angle: number, b: number, w: number, h: number, texture: string, light: number): void;
  hasLayer(id: string): boolean;
  /**
   * A sound preset (the first of `ids` that exists) from a place in the world. `category`: its kind for the
   * environmental audio (a case landing is a 'casing'), `z` its height (steps).
   */
  sound(ids: string[], x: number, y: number, gain?: number, category?: SoundCategory, z?: number): void;
  /** Placed decorations near a point (a possessed object shakes them). */
  decorationsNear(x: number, y: number, r: number): { x: number; y: number }[];
  /** Give the player health (healing light); false when full or dead. */
  heal(amount: number): boolean;
  /** Start the fear screen effect. */
  fear(seconds: number, strength: number): void;
}

/** One random number 0 … 1 from a seed and a counter (the same every run). */
const hash = (n: number): number => {
  const x = Math.sin(n * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
};

/** Points (dust motes, fireflies, spores, weather): x, height, y, size (world units); colour r, g, b, glow (1: not dimmed by darkness). */
export class PointBatch {
  readonly pos: Float32Array;
  readonly color: Float32Array;
  count = 0;
  constructor(readonly max: number) {
    this.pos = new Float32Array(max * 4);
    this.color = new Float32Array(max * 4);
  }
  reset(): void {
    this.count = 0;
  }
  add(x: number, h: number, y: number, size: number, r: number, g: number, b: number): boolean {
    if (this.count >= this.max) return false;
    const o = this.count * 4;
    this.pos[o] = x;
    this.pos[o + 1] = h;
    this.pos[o + 2] = y;
    this.pos[o + 3] = size;
    this.color[o] = r;
    this.color[o + 1] = g;
    this.color[o + 2] = b;
    this.color[o + 3] = 1;
    this.count++;
    return true;
  }
}

/** Line streaks (tracers, a lightning bolt): x, height, y, alpha per end, as the renderer's rain. */
export class LineBatch {
  readonly data: Float32Array;
  count = 0;
  constructor(readonly max: number) {
    this.data = new Float32Array(max * 8);
  }
  reset(): void {
    this.count = 0;
  }
  add(x0: number, h0: number, y0: number, a0: number, x1: number, h1: number, y1: number, a1: number): void {
    if (this.count >= this.max) return;
    const o = this.count * 8;
    this.data.set([x0, h0, y0, a0, x1, h1, y1, a1], o);
    this.count++;
  }
}

/** The light an effect gives, for the game's lamp list. */
export interface FxLight {
  x: number;
  y: number;
  h: number;
  radius: number;
  color: [number, number, number];
  strength: number;
}

interface Tracer {
  x0: number;
  y0: number;
  h0: number;
  x1: number;
  y1: number;
  h1: number;
  age: number;
}

/**
 * The effects of one running game: placed effects, tracers and the fear effect. The game keeps
 * the list of short effects (puffs, sparks, casings…); this moves them, draws the new kinds and
 * adds what the placed effects make.
 */
export class Effects {
  emitters: Emitter[] = [];
  readonly points = new PointBatch(700);
  readonly tracers = new LineBatch(24);
  private tracerList: Tracer[] = [];
  /** Fear: seconds left and how strong (0 … 1). */
  fearLeft = 0;
  fearTotal = 0;
  fearStrength = 0;
  /** Counts for tests: impacts by kind, casings thrown, tracers drawn. */
  readonly made: Record<string, number> = {};
  private shots = 0;
  /** When a case last clinked (a minigun's stream of cases does not make a hundred sounds). */
  private clinkAt = -1;
  /** Each weapon's cases still about, oldest first (each keeps at most its feel's `max`). */
  private cases = new Map<string, FxParticle[]>();

  constructor(private host: FxHost) {}

  // -------------------------------------------------- the effect list

  note(kind: string): void {
    this.made[kind] = (this.made[kind] ?? 0) + 1;
  }

  /** Age and move every effect, drop the finished ones and keep the list under MAX_EFFECTS. `timeOf`: the classic kinds' times. */
  step<E extends FxParticle>(list: E[], dt: number, timeOf: (kind: E['kind']) => number): E[] {
    const space = this.host.space;
    const keep: E[] = [];
    for (const e of list) {
      e.age += dt;
      if (e.kind === 'none') continue;
      const look = FX_LOOKS[e.kind];
      const life = e.life ?? (look ? look.time : timeOf(e.kind));
      if (e.age >= life) continue;
      if (look && (e.vx !== undefined || e.vy !== undefined || e.vz !== undefined)) this.move(e, look, dt, space);
      keep.push(e);
    }
    if (keep.length > MAX_EFFECTS) keep.splice(0, keep.length - MAX_EFFECTS);
    return keep;
  }

  /** Move one effect: gravity, drag, landing on the floor (drops splash, casings bounce and lie). */
  private move(e: FxParticle, look: FxLook, dt: number, space: Space): void {
    if (e.land !== undefined) return;
    let vx = e.vx ?? 0;
    let vy = e.vy ?? 0;
    let vz = e.vz ?? 0;
    const gravity = (look.gravity ?? 0) * (e.g ?? 1);
    const bounce = e.b ?? look.bounce ?? 0;
    if (gravity) vy -= gravity * dt;
    if (look.drag) {
      const k = Math.max(0, 1 - look.drag * dt);
      vx *= k;
      vz *= k;
      if (!look.gravity) vy *= k;
    }
    if (e.kind === 'leaf') {
      // A leaf flutters down, swinging from side to side.
      const r = e.r ?? 0.5;
      const sway = Math.sin(e.age * (2.2 + r * 1.6) + r * 9) * 0.55;
      vx = (e.vx ?? 0) + Math.cos(r * 6.28) * sway;
      vz = (e.vz ?? 0) + Math.sin(r * 6.28) * sway;
      vy = e.vy ?? -0.35;
    }
    let nx = e.x + vx * dt;
    let ny = e.y + vz * dt;
    let nz = e.z + vy * dt;
    // Into a wall: it stops there (drops and leaves too).
    const c = columnIndex(space, Math.floor(nx), Math.floor(ny));
    if (c < 0 || !space.count[c]) {
      nx = e.x;
      ny = e.y;
      vx = -vx * bounce;
      vz = -vz * bounce;
    }
    const s = spanAt(space, Math.floor(nx), Math.floor(ny), nz / UNIT);
    const floor = s >= 0 ? space.bottom[s] * UNIT : -Infinity;
    const top = s >= 0 ? space.top[s] * UNIT : Infinity;
    if (nz > top - 0.02 && vy > 0) {
      nz = top - 0.02;
      vy = 0;
    }
    if (nz <= floor + 0.01) {
      nz = floor + 0.01;
      if (e.kind === 'drip' || e.kind === 'bleed') {
        e.land = e.age;
        this.host.sound(e.kind === 'drip' ? ['drip'] : ['blood-drip', 'drip'], nx, ny, 0.35);
      } else if (look.rest && Math.abs(vy) > 0.6 && bounce) {
        vy = -vy * bounce;
        vx *= 0.6;
        vz *= 0.6;
        // A case clinks once as it first lands (its sound has its own little bounces), a few at most at once.
        if (CASES.has(e.kind) && !e.k) {
          e.k = true;
          const t = this.host.time();
          const ids = CASE_SOUNDS[e.kind];
          if (ids && !e.q && t - this.clinkAt > 0.06) {
            this.clinkAt = t;
            this.host.sound(ids, nx, ny, 0.5, 'casing', nz / UNIT);
          }
        }
      } else if (look.rest || e.kind === 'leaf') {
        e.land = e.age;
        vx = vy = vz = 0;
      } else if (gravity) {
        // Sparks and lava blobs die where they land.
        e.life = e.age;
      }
    }
    e.x = nx;
    e.y = ny;
    e.z = nz;
    e.vx = vx;
    e.vy = vy;
    e.vz = vz;
  }

  /** Draw one effect of a kind in FX_LOOKS (the classic kinds are drawn by the game). */
  draw(e: FxParticle, cellLight: number): void {
    const look = FX_LOOKS[e.kind];
    if (!look) return;
    const h = this.host;
    const size = look.size * (e.s ?? 1);
    let f: number;
    if (e.kind === 'drip' || e.kind === 'bleed') {
      // A falling drop, then its splash on the floor.
      if (e.land === undefined) f = 0;
      else {
        const k = (e.age - e.land) / 0.3;
        if (k >= 1) return;
        f = 1 + Math.min(1, Math.floor(k * 2));
        const sz = size * 2.2;
        h.billboard(e.x, e.y, e.z - sz * 0.04, sz, `fx_${e.kind}${f}`, Math.max(cellLight, 0.4) * look.light);
        return;
      }
    } else if (look.loop) {
      const still = e.land !== undefined && (CASES.has(e.kind) || e.kind === 'debris' || e.kind === 'leaf');
      // A case tumbles as fast as its weapon throws it (sp: 1 as its kind).
      const spin = look.loop * (e.sp ?? 1);
      f = still ? Math.floor((e.r ?? 0) * look.frames) : ((Math.floor(e.age * spin + (e.r ?? 0) * 7) % look.frames) + look.frames) % look.frames;
    } else if (e.kind === 'mist' || e.kind === 'gas' || e.kind === 'gloom') f = Math.floor((e.r ?? 0) * look.frames) % look.frames;
    else f = Math.min(look.frames - 1, Math.floor((e.age / (e.life ?? look.time)) * look.frames));
    const tex = `fx_${e.kind}${f}`;
    if (!h.hasLayer(tex)) return;
    // Haze swells as it drifts; ghosts grow in as they appear and shrink as they go.
    let k = 1;
    if (e.kind === 'mist' || e.kind === 'gas' || e.kind === 'gloom') k = 0.7 + 0.3 * Math.min(1, e.age / 1.5);
    if (e.kind === 'ghost' || e.kind === 'shade') {
      const life = e.life ?? look.time;
      k = Math.min(1, e.age / 0.35, (life - e.age) / 0.35);
      if (k <= 0) return;
    }
    const glow = look.light >= 2;
    const light = glow ? look.light : Math.max(cellLight, 0.25) * look.light;
    if (e.kind === 'ghost' || e.kind === 'shade') {
      h.billboard(e.x, e.y, e.z, size * (0.5 + 0.5 * k), tex, light, (e.r ?? 0) > 0.5);
      return;
    }
    h.billboard(e.x, e.y, e.z - size * k * (1 - look.anchor), size * k, tex, light, e.kind === 'leaf' && (e.r ?? 0) > 0.5);
  }

  // -------------------------------------------------- combat

  /** A weapon fired: throw out a casing (from the right of the player's view) and maybe draw a tracer. */
  fired(weapon: string, ammo: string | null | undefined, left: boolean): void {
    this.shots++;
    const kind = casingOf(weapon, ammo);
    if (!kind) return;
    const p = this.host.eye();
    const side = left ? -1 : 1;
    // The player's right is the facing turned a quarter clockwise.
    const rx = -Math.sin(p.yaw) * side;
    const ry = Math.cos(p.yaw) * side;
    const fx = Math.cos(p.yaw);
    const fy = Math.sin(p.yaw);
    const sp = 1.1 + Math.random() * 0.5;
    this.host.push({
      kind,
      x: p.x + fx * 0.22 + rx * 0.12,
      y: p.y + fy * 0.22 + ry * 0.12,
      z: p.z - 0.12,
      age: 0,
      vx: rx * sp + fx * 0.15,
      vz: ry * sp + fy * 0.15,
      vy: 1.2 + Math.random() * 0.5,
      r: Math.random(),
    });
    this.note(kind);
  }

  /** A shot was fired (tracers count shots). Its cases come out by its feel (eject); `fired` is the older way, both count. */
  shot(): void {
    this.shots++;
  }

  /**
   * Cases thrown out of a weapon's ejection port (src/project/feel.ts FeelCasing): `n` of them (a revolver's cylinder
   * emptied at once), from the right of the view (the left for a left-handed player). `key`: the weapon, whose cases
   * are kept to its `max` (the oldest goes); they are ordinary effects, under the game's cap on effects as well.
   */
  eject(c: FeelCasing, left: boolean, key: string, n = 1): number {
    if (c.kind === 'none' || n <= 0) return 0;
    const kind = CASE_EFFECTS[c.kind];
    const p = this.host.eye();
    const side = left ? -1 : 1;
    const rx = -Math.sin(p.yaw) * side;
    const ry = Math.cos(p.yaw) * side;
    const fx = Math.cos(p.yaw);
    const fy = Math.sin(p.yaw);
    // Out to the side, turned back past the shoulder (dir > 0) or forward (dir < 0).
    const a = (c.dir * Math.PI) / 180;
    const ox = rx * Math.cos(a) - fx * Math.sin(a);
    const oy = ry * Math.cos(a) - fy * Math.sin(a);
    const list = (this.cases.get(key) ?? []).filter((e) => e.age < (e.life ?? 3));
    let made = 0;
    for (let i = 0; i < Math.min(n, 12); i++) {
      // At most `max` about: the oldest goes.
      while (list.length >= c.max) {
        const old = list.shift()!;
        old.life = old.age;
      }
      const sp = c.speed * (0.82 + Math.random() * 0.36);
      const spread = n > 1 ? (Math.random() - 0.5) * 0.06 : 0;
      const e: FxParticle = {
        kind,
        x: p.x + fx * c.z + rx * c.x + fx * spread,
        y: p.y + fy * c.z + ry * c.x + fy * spread,
        z: p.z - c.y,
        age: 0,
        vx: ox * sp + (n > 1 ? (Math.random() - 0.5) * 0.4 : 0),
        vz: oy * sp + (n > 1 ? (Math.random() - 0.5) * 0.4 : 0),
        vy: c.lift * (0.83 + Math.random() * 0.34),
        r: Math.random(),
        life: c.life,
      };
      if (c.gravity !== 100) e.g = c.gravity / 100;
      if (c.bounce !== Math.round((FX_LOOKS[kind].bounce ?? 0) * 100)) e.b = c.bounce / 100;
      if (c.spin !== 100) e.sp = c.spin / 100;
      if (!c.sound) e.q = true;
      this.host.push(e);
      list.push(e);
      this.note(kind);
      made++;
    }
    this.cases.set(key, list);
    // Weapons no longer fired are forgotten once their cases are gone.
    if (this.cases.size > 8) for (const [k, l] of this.cases) if (k !== key && !l.some((e) => e.age < (e.life ?? 3))) this.cases.delete(k);
    return made;
  }

  /** What a shot gives off besides a case: sparks or embers from a vent, a hiss of steam, magic sparkles, powder smoke at the muzzle. */
  discharge(kind: Discharge, left: boolean): void {
    if (kind === 'none' || this.host.count() > MAX_EFFECTS - 40) return;
    const p = this.host.eye();
    const side = left ? -1 : 1;
    const rx = -Math.sin(p.yaw) * side;
    const ry = Math.cos(p.yaw) * side;
    const fx = Math.cos(p.yaw);
    const fy = Math.sin(p.yaw);
    const at = (fwd: number, right: number, down: number) => ({ x: p.x + fx * fwd + rx * right, y: p.y + fy * fwd + ry * right, z: p.z - down });
    if (kind === 'smoke') {
      this.host.push({ kind: 'smoke', ...at(0.7, 0.08, 0.1), age: 0, s: 0.45, vx: fx * 0.25, vz: fy * 0.25, vy: 0.25, r: Math.random() });
      this.note('smoke');
      return;
    }
    if (kind === 'steam') {
      this.host.push({ kind: 'steam', ...at(0.3, 0.16, 0.12), age: 0, s: 0.3, life: 0.8, vx: rx * 0.5, vz: ry * 0.5, vy: 0.45, r: Math.random() });
      this.note('steam');
      return;
    }
    const fxKind = kind === 'sparks' ? 'spark' : kind === 'embers' ? 'ember' : 'sparkle';
    const count = kind === 'magic' ? 2 : 3;
    for (let i = 0; i < count; i++) {
      const sp = 0.5 + Math.random() * 0.7;
      this.host.push({
        kind: fxKind,
        ...at(0.32, 0.14, 0.1),
        age: 0,
        s: kind === 'magic' ? 0.25 : 1,
        vx: rx * sp + (Math.random() - 0.5) * 0.5,
        vz: ry * sp + (Math.random() - 0.5) * 0.5,
        vy: 0.6 + Math.random() * 0.8,
        r: Math.random(),
      });
      this.note(fxKind);
    }
  }

  /** A shot of the player's went from the gun to `to` (map position, height in steps): a tracer on some of them. */
  tracer(weapon: string, to: { x: number; y: number; z: number } | null): void {
    const every = tracerEvery(weapon);
    if (!every || !to || this.shots % every !== 0) return;
    const p = this.host.eye();
    const rx = -Math.sin(p.yaw);
    const ry = Math.cos(p.yaw);
    const fx = Math.cos(p.yaw);
    const fy = Math.sin(p.yaw);
    // From a little in front of the gun, low and to the right.
    const x0 = p.x + fx * 0.5 + rx * 0.06;
    const y0 = p.y + fy * 0.5 + ry * 0.06;
    this.tracerList.push({ x0, y0, h0: p.z - 0.1, x1: to.x, y1: to.y, h1: to.z * UNIT, age: 0 });
    if (this.tracerList.length > 12) this.tracerList.shift();
    this.note('tracer');
  }

  /**
   * Paintball Mode: a paint ball flies from the gun (or `from`: another shooter's eye, height in world units) to where the
   * shot went (`to`, height in height steps). It moves as it is drawn (the game draws it) and lasts only the flight.
   */
  paintball(kind: 'pballb' | 'pballg', to: { x: number; y: number; z: number }, from?: { x: number; y: number; h: number }): void {
    if (this.host.count() > MAX_EFFECTS - 40) return;
    let x0: number;
    let y0: number;
    let h0: number;
    if (from) ({ x: x0, y: y0, h: h0 } = from);
    else {
      // From where a tracer starts: a little in front of the gun, low and to the right.
      const p = this.host.eye();
      x0 = p.x + Math.cos(p.yaw) * 0.5 - Math.sin(p.yaw) * 0.06;
      y0 = p.y + Math.sin(p.yaw) * 0.5 + Math.cos(p.yaw) * 0.06;
      h0 = p.z - 0.1;
    }
    const dx = to.x - x0;
    const dy = to.y - y0;
    const dh = to.z * UNIT - h0;
    const dist = Math.hypot(dx, dy, dh);
    if (dist < 0.4) return;
    const life = Math.min(0.16, dist / 45);
    this.host.push({ kind, x: x0, y: y0, z: h0, age: 0, life, vx: dx / life, vz: dy / life, vy: dh / life });
    this.note(kind);
  }

  /** Smoke behind rockets, sparks behind plasma, embers behind fireballs (positions in map units, height in steps). */
  trail(kind: 'rocket' | 'plasma' | 'fire' | 'bolt', x: number, y: number, z: number, dt: number): void {
    const rate = kind === 'rocket' ? 34 : 14;
    if (Math.random() > rate * dt || this.host.count() > MAX_EFFECTS - 40) return;
    const h = z * UNIT;
    if (kind === 'rocket') this.host.push({ kind: 'trail', x, y, z: h, age: 0, s: 0.8 + Math.random() * 0.5 });
    else
      this.host.push({
        kind: kind === 'fire' ? 'ember' : 'spark',
        x,
        y,
        z: h,
        age: 0,
        life: 0.35 + Math.random() * 0.3,
        vx: (Math.random() - 0.5) * 0.4,
        vy: kind === 'fire' ? 0.3 : -0.2,
        vz: (Math.random() - 0.5) * 0.4,
        r: Math.random(),
      });
  }

  /** What an explosion leaves besides its fireball: debris, embers and smoke (a big one also a second, larger fireball). */
  explosion(x: number, y: number, z: number, radius: number): void {
    const h = z * UNIT;
    const big = radius >= 2;
    if (big) this.host.push({ kind: 'blast', x, y, z: h, age: 0, s: Math.min(1.4, radius / 2.2) });
    const room = MAX_EFFECTS - this.host.count();
    const n = Math.min(big ? 10 : 6, Math.max(0, room - 20));
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 1.2 + Math.random() * 2.2;
      this.host.push({
        kind: i % 3 === 0 ? 'ember' : 'debris',
        x,
        y,
        z: h + 0.05,
        age: 0,
        vx: Math.cos(a) * sp,
        vz: Math.sin(a) * sp,
        vy: 1.5 + Math.random() * 2.2,
        r: Math.random(),
        ...(i % 3 === 0 ? { life: 0.8 + Math.random() * 0.6 } : {}),
      });
    }
    for (let i = 0; i < (big ? 3 : 2); i++)
      this.host.push({
        kind: 'smoke',
        x: x + (Math.random() - 0.5) * 0.4,
        y: y + (Math.random() - 0.5) * 0.4,
        z: h + 0.1,
        age: -0.25 - i * 0.12,
        vy: 0.45 + Math.random() * 0.2,
        vx: (Math.random() - 0.5) * 0.2,
        vz: (Math.random() - 0.5) * 0.2,
        s: big ? 1.6 : 1.1,
        life: 1.9,
      });
  }

  // -------------------------------------------------- fear

  /** The fear screen effect: a dark edge that pulses like a heartbeat, and the picture wavers. */
  fear(seconds: number, strength = 1): void {
    if (seconds <= 0) return;
    this.fearLeft = Math.max(this.fearLeft, seconds);
    this.fearTotal = Math.max(this.fearLeft, this.fearTotal);
    this.fearStrength = Math.max(this.fearStrength * (this.fearLeft > 0 ? 1 : 0), Math.min(1, Math.max(0.1, strength)));
  }

  /**
   * The screen this frame, 0 … 1 each: vignette (a dark red edge), wobble, grain. Smooth, never a
   * flash: the edge swells and fades with a slow heartbeat (1.2 beats a second).
   */
  screen(): { vignette: number; wobble: number; grain: number } {
    if (this.fearLeft <= 0) return { vignette: 0, wobble: 0, grain: 0 };
    const t = this.host.time();
    const fade = Math.min(1, this.fearLeft / 0.8, (this.fearTotal - this.fearLeft) / 0.4 + 0.15);
    // Two soft beats a second and a bit (lub-dub), eased in and out.
    const beat = (Math.max(0, Math.sin(t * Math.PI * 2.4)) ** 2 + 0.5 * Math.max(0, Math.sin(t * Math.PI * 2.4 - 1.1)) ** 2) / 1.5;
    const v = this.fearStrength * fade * (0.45 + 0.35 * beat);
    return { vignette: Math.min(0.85, v), wobble: this.fearStrength * fade * 0.55, grain: Math.max(0, this.fearStrength - 0.5) * fade };
  }

  // -------------------------------------------------- placed effects

  /** A decoration placed in the map: if its art is a placeable effect, start it. Returns its stand picture, null for none, undefined when it is not an effect. */
  place(t: Thing, z: number, light: number): string | null | undefined {
    const art = typeof t.props.art === 'string' ? t.props.art : '';
    const def = EMITTERS[art];
    if (!def) return undefined;
    const space = this.host.space;
    const s = spanAt(space, Math.floor(t.x), Math.floor(t.y), z);
    const floor = (s >= 0 ? space.bottom[s] : z) * UNIT;
    const top = s >= 0 && Number.isFinite(space.top[s]) ? space.top[s] * UNIT : floor + 3;
    const size = typeof t.props.size === 'number' ? Math.max(0.2, Math.min(4, t.props.size)) : 1;
    const em: Emitter = {
      id: t.id,
      art,
      x: t.x,
      y: t.y,
      floor,
      ceil: Math.min(top, floor + 3),
      size,
      angle: (t.angle * Math.PI) / 180,
      light,
      next: 0.2 + hash(t.x * 31 + t.y * 17) * 1.5,
      t: 0,
      seed: hash(t.x * 7.1 + t.y * 3.3 + art.length),
      wall: def.mount === 'wall' ? this.wallBeside(t.x, t.y, z) : null,
      shaken: null,
      state: 0,
      seen: -1,
    };
    this.emitters = this.emitters.filter((e) => e.id !== t.id);
    this.emitters.push(em);
    return def.stand ?? null;
  }

  remove(id: string): void {
    this.emitters = this.emitters.filter((e) => e.id !== id);
  }

  /** The nearest wall face beside a point (for bleeding and breathing walls). */
  private wallBeside(x: number, y: number, z: number): Emitter['wall'] {
    const space = this.host.space;
    const cx = Math.floor(x);
    const cy = Math.floor(y);
    const fx = x - cx;
    const fy = y - cy;
    const sides: [number, number, number][] = [
      [1, 0, 1 - fx],
      [-1, 0, fx],
      [0, 1, 1 - fy],
      [0, -1, fy],
    ];
    sides.sort((a, b) => a[2] - b[2]);
    for (const [dx, dy] of sides) {
      const s = spanAt(space, cx + dx, cy + dy, z + 1);
      const solid = s < 0 || space.bottom[s] > z + 2 || space.top[s] < z + 6;
      if (solid) return { cx, cy, dx, dy };
    }
    return null;
  }

  /** Lights the placed effects near (x, y) give now (for the game's lamp list). */
  lights(x: number, y: number, out: FxLight[]): void {
    const t = this.host.time();
    for (const em of this.emitters) {
      const def = EMITTERS[em.art];
      const l = def.light;
      if (!l || Math.abs(em.x - x) > 18 || Math.abs(em.y - y) > 18) continue;
      let k = l.strength;
      if (l.flicker) k *= 1 - l.flicker + l.flicker * hash(Math.floor(t * 14) + em.seed * 100);
      if (em.art === 'emit_sparks') k = em.state > 0 ? 1.4 * hash(Math.floor(t * 30) + em.seed) : 0;
      if (em.art === 'emit_ghost') k = em.state === 1 ? 0.6 : 0;
      if (em.art === 'emit_portal' || em.art === 'emit_runes' || em.art === 'emit_summon') k *= 0.85 + 0.15 * Math.sin(t * 2.2 + em.seed * 6);
      if (k <= 0.02) continue;
      out.push({ x: em.x, y: em.y, h: em.floor + 0.5 * em.size, radius: l.radius * Math.sqrt(em.size), color: l.color, strength: k });
    }
  }

  /** Run the placed effects near the player for dt seconds. */
  tick(dt: number): void {
    const p = this.host.eye();
    for (const t of this.tracerList) t.age += dt;
    this.tracerList = this.tracerList.filter((t) => t.age < 0.07);
    if (this.fearLeft > 0) this.fearLeft = Math.max(0, this.fearLeft - dt);
    const busy = this.host.count() > MAX_EFFECTS * 0.8;
    for (const em of this.emitters) {
      const dist = Math.hypot(em.x - p.x, em.y - p.y);
      if (dist > EMITTER_REACH) {
        this.restore(em);
        continue;
      }
      em.t += dt;
      em.next -= dt;
      if (em.seen < 0 && dist < 7) em.seen = this.host.time();
      this.tickOne(em, dt, dist, busy);
    }
  }

  private spawn(e: FxParticle, busy: boolean): void {
    if (!busy) this.host.push(e);
  }

  private tickOne(em: Emitter, dt: number, dist: number, busy: boolean): void {
    const h = this.host;
    const r = () => Math.random();
    const s = em.size;
    switch (em.art) {
      case 'emit_flames':
      case 'emit_brazier':
      case 'emit_firebarrel': {
        if (em.next > 0) break;
        em.next = 0.18 + r() * 0.2;
        const top = em.floor + this.flameBase(em);
        this.spawn(
          {
            kind: 'ember',
            x: em.x + (r() - 0.5) * 0.2 * s,
            y: em.y + (r() - 0.5) * 0.2 * s,
            z: top + 0.3 * s,
            age: 0,
            vy: 0.5 + r() * 0.4,
            vx: (r() - 0.5) * 0.3,
            vz: (r() - 0.5) * 0.3,
            life: 0.9 + r() * 0.8,
            r: r(),
          },
          busy,
        );
        if (r() < 0.25) this.spawn({ kind: 'smoke', x: em.x, y: em.y, z: top + 0.55 * s, age: 0, vy: 0.35, s: 0.55 * s, life: 1.6, r: r() }, busy);
        if (r() < 0.12) h.sound(['fire-crackle'], em.x, em.y, 0.5);
        break;
      }
      case 'emit_smoke':
        if (em.next > 0) break;
        em.next = 0.22 + r() * 0.12;
        this.spawn(
          {
            kind: 'smoke',
            x: em.x + (r() - 0.5) * 0.2,
            y: em.y + (r() - 0.5) * 0.2,
            z: em.floor + 0.2,
            age: 0,
            vy: 0.5 + r() * 0.2,
            vx: (r() - 0.5) * 0.15,
            vz: (r() - 0.5) * 0.15,
            s: (1.1 + r() * 0.6) * s,
            life: 2.6,
            r: r(),
          },
          busy,
        );
        break;
      case 'emit_steam': {
        // Bursts: hissing for a few seconds, then quiet.
        const cycle = (em.t + em.seed * 4) % 4;
        if (cycle < 2.4 && em.next <= 0) {
          em.next = 0.1;
          this.spawn(
            {
              kind: 'steam',
              x: em.x + (r() - 0.5) * 0.15,
              y: em.y + (r() - 0.5) * 0.15,
              z: em.floor + 0.05,
              age: 0,
              vy: 1.1 + r() * 0.4,
              vx: (r() - 0.5) * 0.2,
              vz: (r() - 0.5) * 0.2,
              s: (0.7 + r() * 0.4) * s,
              r: r(),
            },
            busy,
          );
          if (em.state === 0) h.sound(['steam-burst'], em.x, em.y, 0.6);
          em.state = 1;
        } else if (cycle >= 2.4) em.state = 0;
        break;
      }
      case 'emit_drip':
      case 'emit_blooddrip':
        if (em.next > 0) break;
        em.next = 0.8 + r() * 1.1;
        this.spawn(
          {
            kind: em.art === 'emit_drip' ? 'drip' : 'bleed',
            x: em.x + (r() - 0.5) * 0.3 * s,
            y: em.y + (r() - 0.5) * 0.3 * s,
            z: em.ceil - 0.04,
            age: 0,
            vy: 0,
            vx: 0,
            vz: 0,
            s,
            r: r(),
          },
          busy,
        );
        break;
      case 'emit_sparks': {
        // Now and then a shower of sparks from the cable's end, with a crackle and a flash.
        if (em.state > 0) em.state -= dt;
        if (em.next > 0) break;
        em.next = 1.2 + r() * 2.8;
        em.state = 0.25;
        const tip = this.wireTip(em);
        this.spawn({ kind: 'sparks', x: em.x, y: em.y, z: tip, age: 0, s: 0.8 * s }, busy);
        for (let i = 0; i < 7; i++) {
          const a = r() * Math.PI * 2;
          const sp = 0.4 + r() * 1.1;
          this.spawn({ kind: 'spark', x: em.x, y: em.y, z: tip, age: 0, vx: Math.cos(a) * sp, vz: Math.sin(a) * sp, vy: r() * 1.2, r: r() }, busy);
        }
        h.sound(['fuse-spark'], em.x, em.y, 0.7);
        break;
      }
      case 'emit_arcs':
        if (em.next > 0) break;
        em.next = 0.9 + r() * 1.6;
        h.sound(['fuse-spark'], em.x, em.y, 0.45);
        break;
      case 'emit_leaves':
        if (em.next > 0) break;
        em.next = (0.5 + r() * 0.6) / s;
        this.spawn(
          {
            kind: 'leaf',
            x: em.x + (r() - 0.5) * 1.6 * s,
            y: em.y + (r() - 0.5) * 1.6 * s,
            z: em.ceil - 0.1,
            age: 0,
            vy: -(0.25 + r() * 0.15),
            vx: 0,
            vz: 0,
            r: r(),
            life: 9,
          },
          busy,
        );
        break;
      case 'emit_mist':
        if (em.next > 0) break;
        em.next = 0.45 + r() * 0.3;
        this.spawn(
          {
            kind: 'mist',
            x: em.x + (r() - 0.5) * 1.2 * s,
            y: em.y + (r() - 0.5) * 1.2 * s,
            z: em.floor + 0.05 + r() * 0.4,
            age: 0,
            vy: 0.08,
            vx: (r() - 0.5) * 0.2,
            vz: (r() - 0.5) * 0.2,
            s: s * (0.8 + r() * 0.5),
            r: r(),
            life: 4,
          },
          busy,
        );
        break;
      case 'emit_gas':
      case 'emit_gloom':
        if (em.next > 0) break;
        em.next = 0.5 + r() * 0.3;
        this.spawn(
          {
            kind: em.art === 'emit_gas' ? 'gas' : 'gloom',
            x: em.x + (r() - 0.5) * 1.4 * s,
            y: em.y + (r() - 0.5) * 1.4 * s,
            z: em.floor + 0.02,
            age: 0,
            vy: em.art === 'emit_gas' ? 0.06 : 0.02,
            vx: (r() - 0.5) * 0.25,
            vz: (r() - 0.5) * 0.25,
            s: s * (0.8 + r() * 0.4),
            r: r(),
          },
          busy,
        );
        break;
      case 'emit_lava':
        if (em.next > 0) break;
        em.next = 0.25 + r() * 0.4;
        this.spawn(
          {
            kind: 'lava',
            x: em.x + (r() - 0.5) * 0.8 * s,
            y: em.y + (r() - 0.5) * 0.8 * s,
            z: em.floor + 0.03,
            age: 0,
            vy: 1.3 + r() * 1.2,
            vx: (r() - 0.5) * 0.5,
            vz: (r() - 0.5) * 0.5,
            r: r(),
          },
          busy,
        );
        if (r() < 0.2) h.sound(['lava-bubble'], em.x, em.y, 0.5);
        break;
      case 'emit_magic':
        if (em.next > 0) break;
        em.next = 0.3 + r() * 0.3;
        this.spawn(
          { kind: 'sparkle', x: em.x + (r() - 0.5) * 0.8 * s, y: em.y + (r() - 0.5) * 0.8 * s, z: em.floor + 0.2 + r() * 0.6 * s, age: 0, vy: 0.15, s, r: r() },
          busy,
        );
        break;
      case 'emit_heal':
        if (em.next <= 0) {
          em.next = 0.28 + r() * 0.2;
          this.spawn(
            {
              kind: 'heal',
              x: em.x + (r() - 0.5) * 0.7 * s,
              y: em.y + (r() - 0.5) * 0.7 * s,
              z: em.floor + 0.05,
              age: 0,
              vy: 0.35,
              s: s * (0.7 + r() * 0.4),
              r: r(),
            },
            busy,
          );
        }
        // Standing in it restores health, a little at a time.
        if (dist < 0.9 * s) {
          em.state += dt * 4;
          if (em.state >= 1) {
            em.state -= 1;
            if (h.heal(1) && r() < 0.15) h.sound(['heal-chime'], em.x, em.y, 0.5);
          }
        }
        break;
      case 'emit_curse':
        if (em.next > 0) break;
        em.next = 0.35 + r() * 0.3;
        this.spawn(
          {
            kind: 'curse',
            x: em.x + (r() - 0.5) * 0.6 * s,
            y: em.y + (r() - 0.5) * 0.6 * s,
            z: em.floor + 0.25 + r() * 0.3,
            age: 0,
            vy: 0.25,
            s: s * (0.7 + r() * 0.5),
            r: r(),
          },
          busy,
        );
        break;
      case 'emit_summon':
        if (em.next > 0) break;
        em.next = 0.15 + r() * 0.15;
        this.spawn(
          {
            kind: 'ember',
            x: em.x + (r() - 0.5) * 1.6 * s,
            y: em.y + (r() - 0.5) * 1.6 * s,
            z: em.floor + 0.02,
            age: 0,
            vy: 0.5 + r() * 0.5,
            life: 1.2,
            r: r(),
          },
          busy,
        );
        break;
      case 'emit_portal':
        if (em.next > 0) break;
        em.next = 2.5 + r() * 2;
        h.sound(['portal-hum'], em.x, em.y, 0.6);
        break;
      case 'emit_orbshock':
        if (em.next > 0) break;
        em.next = 0.7 + r() * 1.5;
        this.spawn({ kind: 'arc', x: em.x, y: em.y, z: em.floor + 0.55 * s, age: 0, s: 0.8 * s }, busy);
        if (r() < 0.5) h.sound(['fuse-spark'], em.x, em.y, 0.4);
        break;
      case 'emit_orbfire':
        if (em.next > 0) break;
        em.next = 0.2 + r() * 0.2;
        this.spawn(
          { kind: 'ember', x: em.x + (r() - 0.5) * 0.2, y: em.y + (r() - 0.5) * 0.2, z: em.floor + 0.55 * s, age: 0, vy: 0.4 + r() * 0.3, life: 0.9, r: r() },
          busy,
        );
        break;
      case 'emit_shadow': {
        // Now and then a dark figure shows for a moment at the edge of where the player can see.
        if (em.next > 0 || dist < 2.5 || dist > 14) break;
        em.next = 4 + r() * 6;
        const a = r() * Math.PI * 2;
        const life = 0.35 + r() * 0.35;
        this.spawn(
          {
            kind: 'shade',
            x: em.x + Math.cos(a) * 0.5 * s,
            y: em.y + Math.sin(a) * 0.5 * s,
            z: em.floor,
            age: 0,
            vx: Math.cos(a + 1.6) * 2.2,
            vz: Math.sin(a + 1.6) * 2.2,
            vy: 0,
            life,
            s,
            r: r(),
          },
          busy,
        );
        if (r() < 0.5) h.sound(['whisper'], em.x, em.y, 0.5);
        break;
      }
      case 'emit_ghost': {
        // It shows for a few seconds when the player is not too close, and vanishes when they come near.
        if (em.state === 1) {
          if (dist < 2.2 * Math.max(1, s) || em.next <= 0) {
            if (dist < 2.2 * Math.max(1, s)) h.fear(1.6, 0.5);
            em.state = 0;
            em.next = 6 + r() * 5;
          }
        } else if (em.next <= 0 && dist > 3.5) {
          em.state = 1;
          em.next = 3 + r() * 2;
          em.t = 0;
          h.sound(['ghost-moan', 'whispers'], em.x, em.y, 0.6);
        }
        break;
      }
      case 'emit_possessed': {
        // A fit of shaking every few seconds while the player is near.
        if (!em.shaken) em.shaken = h.decorationsNear(em.x, em.y, 1.3 * s).map((d) => ({ s: d, x: d.x, y: d.y }));
        if (em.state > 0) {
          em.state -= dt;
          for (const k of em.shaken) {
            k.s.x = k.x + (Math.random() - 0.5) * 0.05;
            k.s.y = k.y + (Math.random() - 0.5) * 0.05;
          }
          if (em.state <= 0) this.restore(em);
        } else if (em.next <= 0 && dist < 10) {
          em.next = 4 + r() * 6;
          em.state = 0.8 + r() * 1.2;
          h.sound(['object-rattle', 'knock'], em.x, em.y, 0.8);
        }
        break;
      }
      case 'emit_dread':
        // Walking into it frightens the player (again after a while, if they stay).
        if (dist < 2.2 * s && em.next <= 0) {
          em.next = 14;
          h.fear(4.5, 1);
          h.sound(['heartbeat'], em.x, em.y, 1);
        }
        break;
      case 'emit_flesh':
        if (em.next > 0 || dist > 8) break;
        em.next = 3 + r() * 3;
        h.sound(['flesh-squelch', 'breathing'], em.x, em.y, 0.5);
        break;
      case 'emit_insects':
      case 'emit_nest':
        if (em.next > 0 || dist > 5) break;
        em.next = 2 + r() * 2;
        h.sound(['flies-buzz'], em.x, em.y, 0.4);
        break;
    }
  }

  /** Put shaken decorations back where they stood. */
  private restore(em: Emitter): void {
    if (!em.shaken) return;
    for (const k of em.shaken) {
      k.s.x = k.x;
      k.s.y = k.y;
    }
  }

  /** How high the flames of a fire start above the floor (world units). */
  private flameBase(em: Emitter): number {
    return em.art === 'emit_brazier' ? 0.5 * em.size : em.art === 'emit_firebarrel' ? 0.56 * em.size : 0;
  }

  /** Height of a broken cable's end (it hangs from the ceiling). */
  private wireTip(em: Emitter): number {
    return Math.max(em.floor + 0.3, em.ceil - 0.62 * em.size);
  }

  /** Draw the placed effects near the player, and their specks of light (fireflies, motes, spores…). */
  drawEmitters(noGore = false): void {
    const h = this.host;
    const p = h.eye();
    const t = h.time();
    const pts = this.points;
    pts.reset();
    for (const em of this.emitters) {
      const dx = em.x - p.x;
      const dy = em.y - p.y;
      if (dx * dx + dy * dy > EMITTER_REACH * EMITTER_REACH) continue;
      const s = em.size;
      const lit = Math.max(0.25, em.light);
      const frame = (n: number, fps: number) => Math.floor(t * fps + em.seed * 13) % n;
      switch (em.art) {
        case 'emit_flames':
        case 'emit_brazier':
        case 'emit_firebarrel': {
          const size = (em.art === 'emit_flames' ? 0.75 : 0.5) * s;
          h.billboard(em.x, em.y, em.floor + this.flameBase(em) - 0.02, size, `fx_flame${frame(4, 10)}`, 2.1, frame(2, 3) === 1);
          break;
        }
        case 'emit_steam':
          h.flat(em.x, em.y, em.floor + 0.013, 0.3 * s, em.angle, 'fx_vent', lit);
          break;
        case 'emit_sparks': {
          const len = 0.62 * s;
          h.billboard(em.x, em.y, em.ceil - len, len, 'fx_wire', lit);
          if (em.state > 0) h.billboard(em.x, em.y, this.wireTip(em) - 0.2 * s, 0.4 * s, `fx_arc${frame(3, 20)}`, 3);
          break;
        }
        case 'emit_arcs': {
          // Crackling on and off.
          const on = Math.sin(t * 7.3 + em.seed * 20) + Math.sin(t * 11.1) > -0.4;
          if (on) h.billboard(em.x, em.y, em.floor + 0.3 * s, 0.75 * s, `fx_arc${frame(3, 16)}`, 3);
          break;
        }
        case 'emit_motes':
          for (let i = 0; i < 26; i++) {
            const a = hash(i + em.seed * 50);
            const b = hash(i * 3.7 + em.seed * 20);
            const c = hash(i * 1.3 + 9);
            const x = em.x + (a - 0.5) * 2.2 * s + Math.sin(t * 0.21 + i) * 0.25;
            const y = em.y + (b - 0.5) * 2.2 * s + Math.cos(t * 0.17 + i * 2) * 0.25;
            const z = em.floor + 0.1 + ((c + t * 0.015 * (0.5 + a)) % 1) * Math.min(2, em.ceil - em.floor - 0.1);
            const k = (0.75 + 0.35 * Math.sin(t * 0.9 + i)) * Math.min(1.3, em.light + 0.15);
            pts.add(x, z, y, 0.018, 0.86 * k, 0.8 * k, 0.66 * k);
          }
          break;
        case 'emit_fireflies':
          for (let i = 0; i < 12; i++) {
            const a = hash(i + em.seed * 40) * 6.28;
            const sp = 0.25 + hash(i * 2.1) * 0.35;
            const x = em.x + Math.cos(t * sp + a) * 1.3 * s + Math.sin(t * sp * 2.3 + a * 2) * 0.4;
            const y = em.y + Math.sin(t * sp * 0.8 + a) * 1.3 * s + Math.cos(t * sp * 1.7 + a) * 0.4;
            const z = em.floor + 0.25 + 0.45 * (0.5 + 0.5 * Math.sin(t * sp * 1.3 + a * 3)) * s;
            const blink = Math.max(0, Math.sin(t * (1.3 + hash(i) * 0.8) + a * 5));
            if (blink < 0.15) continue;
            pts.add(x, z, y, 0.03, 0.75 * blink + 0.15, 1 * blink + 0.15, 0.3 * blink);
          }
          break;
        case 'emit_insects':
        case 'emit_nest': {
          if (em.art === 'emit_nest') h.billboard(em.x, em.y, em.floor, 0.7 * s, `fx_nest${Math.floor(t * 1.6 + em.seed) % 2}`, lit);
          const cz = em.floor + (em.art === 'emit_nest' ? 0.55 : 0.6) * s;
          for (let i = 0; i < 16; i++) {
            const a = hash(i + em.seed * 30) * 6.28;
            const sp = 3 + hash(i * 5.3) * 4;
            const x = em.x + Math.cos(t * sp + a) * 0.22 * s + Math.sin(t * sp * 1.9 + a) * 0.08;
            const y = em.y + Math.sin(t * sp * 1.1 + a) * 0.22 * s;
            const z = cz + Math.sin(t * sp * 1.7 + a * 2) * 0.12 * s;
            pts.add(x, z, y, 0.016, 0.06 * lit, 0.055 * lit, 0.05 * lit);
          }
          break;
        }
        case 'emit_embers':
          for (let i = 0; i < 24; i++) {
            const a = hash(i + em.seed * 60);
            const b = hash(i * 2.9 + em.seed * 10);
            const rise = (b + t * (0.12 + a * 0.1)) % 1;
            const x = em.x + (a - 0.5) * 1.4 * s + Math.sin(t * 1.3 + i) * 0.15 * rise;
            const y = em.y + (b - 0.5) * 1.4 * s + Math.cos(t * 1.1 + i) * 0.15 * rise;
            const z = em.floor + rise * Math.min(2.5, em.ceil - em.floor);
            const k = (1 - rise) * (0.7 + 0.3 * Math.sin(t * 13 + i * 3));
            if (k < 0.08) continue;
            pts.add(x, z, y, 0.022, 1 * k + 0.1, 0.45 * k, 0.1 * k);
          }
          break;
        case 'emit_spores':
          for (let i = 0; i < 22; i++) {
            const a = hash(i + em.seed * 70);
            const b = hash(i * 4.1 + em.seed * 5);
            const rise = (b + t * 0.04 * (0.5 + a)) % 1;
            const x = em.x + (a - 0.5) * 2.4 * s + Math.sin(t * 0.5 + i * 2) * 0.3;
            const y = em.y + (b - 0.5) * 2.4 * s + Math.cos(t * 0.4 + i) * 0.3;
            const z = em.floor + 0.1 + rise * Math.min(2, em.ceil - em.floor - 0.1);
            const glow = 0.6 + 0.4 * Math.sin(t * 2 + i);
            if (i % 3 === 0) pts.add(x, z, y, 0.026, 0.75 * glow, 0.5 * glow, 1 * glow);
            else pts.add(x, z, y, 0.026, 0.6 * glow, 1 * glow, 0.5 * glow);
          }
          break;
        case 'emit_radiation':
          for (let i = 0; i < 20; i++) {
            const a = hash(i + em.seed * 90) * 6.28;
            const rr = hash(i * 3.3) * 1.2 * s;
            const z = em.floor + 0.1 + ((hash(i * 7.7) + t * 0.2) % 1) * 1.2;
            const k = 0.5 + 0.5 * Math.sin(t * 5 + i * 2);
            pts.add(em.x + Math.cos(a + t * 0.3) * rr, z, em.y + Math.sin(a + t * 0.3) * rr, 0.02, 0.4 * k, 1 * k, 0.25 * k);
          }
          break;
        case 'emit_magic':
        case 'emit_holy':
          if (em.art === 'emit_holy') h.billboard(em.x, em.y, em.floor + 0.4 * s, 0.9 * s, `fx_holy${frame(3, 6)}`, 2.6);
          for (let i = 0; i < 14; i++) {
            const a = hash(i + em.seed * 20) * 6.28;
            const z = em.floor + ((hash(i * 2.3) + t * 0.15) % 1) * 1.4 * s;
            const k = 0.6 + 0.4 * Math.sin(t * 6 + i * 4);
            pts.add(em.x + Math.cos(a + t * 0.5) * 0.5 * s, z, em.y + Math.sin(a + t * 0.5) * 0.5 * s, 0.022, 1 * k, 0.85 * k, 0.45 * k);
          }
          break;
        case 'emit_portal': {
          const size = 1.5 * s;
          h.billboard(em.x, em.y, em.floor + 0.05, size, `fx_portal${frame(4, 8)}`, 2.2);
          for (let i = 0; i < 16; i++) {
            const a = hash(i + em.seed * 10) * 6.28 + t * (1.2 + hash(i) * 0.8);
            const rr = size * (0.42 + 0.12 * Math.sin(t * 2 + i));
            pts.add(em.x + Math.cos(a) * rr * 0.6, em.floor + 0.05 + size / 2 + Math.sin(a) * rr, em.y + Math.sin(a) * rr * 0.6, 0.025, 0.9, 0.55, 1);
          }
          break;
        }
        case 'emit_runes':
        case 'emit_summon': {
          const pic = em.art === 'emit_runes' ? 'fx_runes' : 'fx_summon';
          const pulse = Math.sin(t * 2.2 + em.seed * 6) > 0 ? 1 : 0;
          h.flat(em.x, em.y, em.floor + 0.016, 0.9 * s, t * (em.art === 'emit_runes' ? 0.25 : -0.35), `${pic}${pulse}`, 2);
          break;
        }
        case 'emit_barrier':
          h.panel(em.x, em.y, em.angle, em.floor, 1 * s, Math.min(em.ceil - em.floor, 1.2 * s), `fx_barrier${frame(3, 6)}`, 1.8);
          break;
        case 'emit_orbfire':
        case 'emit_orbice':
        case 'emit_orbshock':
        case 'emit_orbpoison':
        case 'emit_orbholy':
        case 'emit_orbshadow': {
          const bob = Math.sin(t * 1.8 + em.seed * 6) * 0.05;
          const size = 0.45 * s;
          h.billboard(
            em.x,
            em.y,
            em.floor + 0.55 * s - size / 2 + bob,
            size,
            `fx_orb${em.art.slice(8)}${frame(3, 8)}`,
            em.art === 'emit_orbshadow' ? 1.6 : 2.4,
          );
          break;
        }
        case 'emit_bleedwall':
        case 'emit_flesh': {
          // Disable Gore (player option): bleeding and breathing flesh walls are not shown.
          if (noGore) break;
          const bleed = em.art === 'emit_bleedwall';
          const since = em.seen < 0 ? -1 : t - em.seen;
          let f: string;
          if (bleed) {
            // It starts to bleed when the player first comes near, then keeps dripping.
            const k = since < 0 ? 0 : Math.floor(since * 1.2);
            f = `fx_bloodwall${k < 4 ? k : 4 + (Math.floor(t * 2) % 2)}`;
          } else f = `fx_flesh${[0, 1, 2, 1][Math.floor(t * 1.6 + em.seed * 4) % 4]}`;
          // The flesh grows slowly once seen.
          const grow = bleed ? 1 : since < 0 ? 0.75 : Math.min(1, 0.75 + since / 40);
          const w = 0.9 * s * grow;
          const hgt = Math.min(em.ceil - em.floor - 0.05, 0.9 * s * grow);
          const b = em.floor + (bleed ? Math.max(0.05, em.ceil - em.floor - hgt - 0.02) : 0.12);
          if (em.wall) {
            const wl = em.wall;
            const cx = wl.cx + 0.5 + wl.dx * (0.5 - 0.012);
            const cy = wl.cy + 0.5 + wl.dy * (0.5 - 0.012);
            const along = wl.dx !== 0 ? em.y - (wl.cy + 0.5) : em.x - (wl.cx + 0.5);
            h.panel(cx + (wl.dx === 0 ? along : 0), cy + (wl.dy === 0 ? along : 0), Math.atan2(-wl.dy, -wl.dx), b, w, hgt, f, lit);
          } else h.billboard(em.x, em.y, b, w, f, lit);
          break;
        }
        case 'emit_ghost':
          if (em.state === 1) {
            const k = Math.min(1, em.t / 0.6);
            const drift = Math.sin(em.t * 0.7 + em.seed * 5) * 0.25;
            h.billboard(em.x + drift, em.y, em.floor + 0.04 + Math.sin(em.t * 1.5) * 0.04, 0.95 * s * (0.6 + 0.4 * k), `fx_ghost${frame(4, 3)}`, 1.4);
          }
          break;
        case 'emit_wisps':
          for (let i = 0; i < 3; i++) {
            const a = em.seed * 10 + i * 2.1;
            const x = em.x + Math.cos(t * 0.35 + a) * 0.9 * s + Math.sin(t * 0.9 + a) * 0.2;
            const y = em.y + Math.sin(t * 0.3 + a * 1.3) * 0.9 * s;
            const z = em.floor + 0.45 + Math.sin(t * 0.8 + a) * 0.15;
            h.billboard(x, y, z, 0.22 * s, `fx_wisp${frame(3, 8)}`, 2.4);
          }
          break;
      }
    }
    // Tracers: hot streaks from the gun to where the bullet went.
    this.tracers.reset();
    for (const tr of this.tracerList) {
      const k = 1 - tr.age / 0.07;
      const u = Math.min(1, tr.age / 0.035);
      // A short streak moving along the shot.
      const a = u * 0.6;
      const b = Math.min(1, a + 0.4);
      const lerp = (from: number, to: number, f: number) => from + (to - from) * f;
      this.tracers.add(
        lerp(tr.x0, tr.x1, a),
        lerp(tr.h0, tr.h1, a),
        lerp(tr.y0, tr.y1, a),
        0.15 * k,
        lerp(tr.x0, tr.x1, b),
        lerp(tr.h0, tr.h1, b),
        lerp(tr.y0, tr.y1, b),
        0.95 * k,
      );
    }
  }

  /** For tests: what is running now. */
  info() {
    const live: Record<string, number> = {};
    for (const em of this.emitters) live[em.art] = (live[em.art] ?? 0) + 1;
    return { emitters: live, made: { ...this.made }, points: this.points.count, tracers: this.tracerList.length, fear: Math.round(this.fearLeft * 100) / 100 };
  }
}

/** Is the open sky above this point (x, y map units; z world units)? */
export function underSky(space: Space, x: number, y: number, z: number): boolean {
  const s = spanAt(space, Math.floor(x), Math.floor(y), z / UNIT);
  return s >= 0 && (space.flags[s] & SPAN_SKY) !== 0;
}
