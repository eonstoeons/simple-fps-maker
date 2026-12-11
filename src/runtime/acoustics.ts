/**
 * Environmental acoustics from the map itself (the owner's spatial audio spec, 2026-12-10): no Web Audio here, only
 * geometry and materials, so it is unit tested on built levels. src/runtime/envaudio.ts turns the answers into sound.
 *
 * - Materials: what a texture is made of comes from the texture's own words (its tags and id), through the same
 *   surface families bullets use (effects.ts surfaceOf), refined (concrete, brick, tile, grate, carpet…). The
 *   creator's own textures are read from their names; a map can override any texture (MapAcoustics.materials), and
 *   MATERIAL_OVERRIDES fixes built-in textures whose words mislead. Every material has its absorption (broadband,
 *   high and low), scattering and how much sound gets through a wall of it.
 * - The room around a point: rays at ear height (16 round, 12 along the axes for the walls of the room's box) find
 *   the walls and what they are made of; the span above gives the ceiling or the sky. From these: the kind of place
 *   (small room … warehouse, corridor, stairwell, tunnel, basement, metal container, courtyard, outdoors), the reverb
 *   (Sabine/Eyring decay, high and low frequency decay, diffusion, pre-delay, wet level from the room constant), the
 *   early reflections (image sources in the room's box: delay, level, direction, damping) and distinct echoes (a
 *   corridor's far end, a far wall of a big hall, buildings across open ground). Cached per cell.
 * - Hearing a sound: the straight line from it (walls, closed doors, floors in the way, by material) and the way
 *   round through the air (openings, open doors, stairwells; through a closed door or a floor at a cost), found once
 *   per listener cell by a shortest-path search over the map's spans and reused for every sound. The louder way
 *   wins: through a doorway is clearer than through a wall, nothing is ever silenced completely.
 */
import { BUILTIN_TEXTURES } from '../assets/builtin';
import type { SoundCategory } from '../project/audioSettings';
import { SPAN_ROOF, columnIndex, spanAt, type Space } from '../project/space';
import type { AcousticMaterialId, AcousticRoom, MapAcoustics } from '../project/types';
import { surfaceHit, surfaceOf, type Surface } from './effects';
import type { Blocker } from './player';

/** Metres in a map cell, and in a height step (a cell is 8 steps; the player, 6 steps, is about 1.8 m). */
export const CELL_M = 2.4;
export const STEP_M = 0.3;
/** Speed of sound, metres a second. */
export const SOUND_SPEED = 343;

// ------------------------------------------------------------ materials

export interface AcMaterial {
  /** Absorption at middle frequencies, 0 … 1. */
  absorb: number;
  /** Extra absorption of high frequencies. */
  hf: number;
  /** Extra absorption of low frequencies (panels, soft ground). */
  lf: number;
  /** Scattering: how diffuse its reflections are, 0 … 1. */
  scatter: number;
  /** Sound lost through one cell of wall of it, dB. */
  tl: number;
  /** What still gets through it: a low-pass cutoff, Hz. */
  tlHz: number;
}

/** Acoustic properties of each material (absorption from typical coefficients, kept believable rather than extreme). */
export const MATERIALS: Readonly<Record<AcousticMaterialId, AcMaterial>> = {
  concrete: { absorb: 0.03, hf: 0.05, lf: 0.02, scatter: 0.15, tl: 24, tlHz: 450 },
  brick: { absorb: 0.04, hf: 0.06, lf: 0.03, scatter: 0.35, tl: 22, tlHz: 500 },
  stone: { absorb: 0.04, hf: 0.06, lf: 0.02, scatter: 0.45, tl: 26, tlHz: 420 },
  rock: { absorb: 0.06, hf: 0.1, lf: 0.03, scatter: 0.7, tl: 30, tlHz: 380 },
  tile: { absorb: 0.02, hf: 0.03, lf: 0.01, scatter: 0.1, tl: 20, tlHz: 550 },
  plaster: { absorb: 0.06, hf: 0.05, lf: 0.1, scatter: 0.2, tl: 14, tlHz: 700 },
  metal: { absorb: 0.03, hf: 0.02, lf: 0.08, scatter: 0.12, tl: 18, tlHz: 900 },
  grate: { absorb: 0.3, hf: 0.25, lf: 0.3, scatter: 0.5, tl: 3, tlHz: 6000 },
  wood: { absorb: 0.1, hf: 0.12, lf: 0.18, scatter: 0.3, tl: 12, tlHz: 800 },
  glass: { absorb: 0.03, hf: 0.02, lf: 0.2, scatter: 0.05, tl: 10, tlHz: 1500 },
  carpet: { absorb: 0.35, hf: 0.5, lf: 0.08, scatter: 0.4, tl: 8, tlHz: 900 },
  fabric: { absorb: 0.45, hf: 0.45, lf: 0.15, scatter: 0.5, tl: 6, tlHz: 1200 },
  dirt: { absorb: 0.3, hf: 0.35, lf: 0.12, scatter: 0.6, tl: 30, tlHz: 350 },
  grass: { absorb: 0.45, hf: 0.45, lf: 0.15, scatter: 0.7, tl: 30, tlHz: 350 },
  sand: { absorb: 0.4, hf: 0.45, lf: 0.12, scatter: 0.6, tl: 30, tlHz: 350 },
  snow: { absorb: 0.55, hf: 0.4, lf: 0.25, scatter: 0.6, tl: 30, tlHz: 350 },
  ice: { absorb: 0.03, hf: 0.04, lf: 0.02, scatter: 0.1, tl: 25, tlHz: 450 },
  water: { absorb: 0.02, hf: 0.03, lf: 0.01, scatter: 0.1, tl: 30, tlHz: 300 },
  flesh: { absorb: 0.4, hf: 0.5, lf: 0.15, scatter: 0.6, tl: 15, tlHz: 500 },
  neutral: { absorb: 0.08, hf: 0.12, lf: 0.08, scatter: 0.3, tl: 18, tlHz: 600 },
};

/**
 * Built-in textures whose words would give the wrong material (texture id → material). The automatic guess is right
 * for nearly all of them (a unit test lists what every built-in texture gets); a fix goes here, not into a second list.
 */
export const MATERIAL_OVERRIDES: Readonly<Record<string, AcousticMaterialId>> = {};

const has = (words: ReadonlySet<string>, list: readonly string[]) => list.some((w) => words.has(w));
const W = {
  grate: ['grate', 'grating', 'mesh', 'grille', 'catwalk', 'vent', 'vents'],
  carpet: ['carpet', 'carpeted', 'rug', 'rugs', 'tatami'],
  brick: ['brick', 'bricks', 'brickwork', 'mudbrick', 'adobe'],
  tile: ['tile', 'tiles', 'tiled', 'mosaic', 'tesserae', 'marble', 'ceramic', 'porcelain', 'linoleum'],
  plaster: ['plaster', 'drywall', 'render', 'stucco', 'fresco', 'wallpaper', 'painted'],
  rock: ['rock', 'rocks', 'boulders', 'cave', 'cavern', 'cyclopean', 'basalt', 'cliff', 'coral', 'reef', 'crystal'],
  concrete: ['concrete', 'cinder', 'block', 'blocks', 'asphalt', 'tarmac', 'road', 'rebar', 'bunker', 'cement', 'pavement', 'sidewalk', 'parking'],
  grass: ['grass', 'leaves', 'ferns', 'jungle', 'foliage', 'moss', 'hedge', 'forest', 'trees', 'reeds', 'canopy', 'lawn', 'meadow'],
  sand: ['sand', 'desert', 'salt', 'dune', 'dunes', 'beach'],
  // The creator's own textures, by the words of their names (the built-in ones go by effects.ts surfaceOf first).
  stone: ['stone', 'stones', 'granite', 'slate', 'limestone', 'sandstone', 'cobblestones', 'flagstones', 'masonry', 'castle', 'dungeon', 'crypt', 'temple'],
  metal: [
    'metal',
    'steel',
    'iron',
    'copper',
    'bronze',
    'brass',
    'aluminium',
    'aluminum',
    'tin',
    'chrome',
    'rusty',
    'rust',
    'plate',
    'hull',
    'pipe',
    'pipes',
    'panel',
    'panels',
    'scifi',
    'machine',
  ],
  wood: ['wood', 'wooden', 'planks', 'plank', 'boards', 'timber', 'logs', 'bark', 'crate', 'door', 'parquet', 'bamboo'],
  glass: ['glass', 'window', 'windows', 'skylight'],
  fabric: ['cloth', 'fabric', 'canvas', 'curtain', 'curtains', 'tapestry', 'leather', 'padded', 'cushion', 'foam', 'rubber', 'tent'],
  dirt: ['dirt', 'mud', 'soil', 'earth', 'ground', 'gravel', 'pebbles', 'clay', 'ash'],
  snow: ['snow', 'snowy'],
  ice: ['ice', 'icy', 'frozen', 'frost'],
  water: ['water', 'waterfall', 'sea', 'river', 'lake', 'ocean', 'sewage'],
  flesh: ['flesh', 'organic', 'gore', 'meat', 'guts'],
} as const;

/** A material from its surface family (effects.ts) and words. */
function fromSurface(s: Surface, words: ReadonlySet<string>): AcousticMaterialId | null {
  switch (s) {
    case 'metal':
      return has(words, W.grate) ? 'grate' : 'metal';
    case 'stone':
      if (has(words, W.brick)) return 'brick';
      if (has(words, W.tile)) return 'tile';
      if (has(words, W.plaster)) return 'plaster';
      if (has(words, W.rock)) return 'rock';
      if (has(words, W.concrete)) return 'concrete';
      return 'stone';
    case 'wood':
      return 'wood';
    case 'glass':
      return 'glass';
    case 'soft':
      return has(words, W.carpet) ? 'carpet' : 'fabric';
    case 'earth':
      return has(words, W.grass) ? 'grass' : has(words, W.sand) ? 'sand' : 'dirt';
    case 'snow':
      return 'snow';
    case 'ice':
      return 'ice';
    case 'water':
    case 'acid':
    case 'lava':
      return 'water';
    case 'flesh':
      return 'flesh';
    default:
      return null;
  }
}

/** A material from words alone (the creator's own textures), or null. */
function fromWords(words: ReadonlySet<string>): AcousticMaterialId | null {
  const order: AcousticMaterialId[] = [
    'grate',
    'carpet',
    'fabric',
    'glass',
    'brick',
    'tile',
    'plaster',
    'rock',
    'concrete',
    'stone',
    'metal',
    'wood',
    'grass',
    'sand',
    'snow',
    'ice',
    'water',
    'flesh',
    'dirt',
  ];
  for (const m of order) if (has(words, W[m as keyof typeof W])) return m;
  return null;
}

const wordsOf = (text: string): Set<string> =>
  new Set(
    text
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter(Boolean),
  );

const BUILTIN_WORDS = new Map<string, Set<string>>();
for (const t of BUILTIN_TEXTURES) BUILTIN_WORDS.set(t.id, new Set([...(t.tags ?? []), ...t.id.split('_'), ...wordsOf(t.name)]));

const builtinCache = new Map<string, AcousticMaterialId>();

/**
 * What a texture is made of. `own`: the map's overrides (texture id → material); `names`: words for textures that
 * are not built in (the creator's own: their names). Unknown: 'neutral'.
 */
export function materialOf(
  texture: string | null | undefined,
  own?: Readonly<Record<string, AcousticMaterialId>>,
  names?: Readonly<Record<string, string>>,
): AcousticMaterialId {
  if (!texture) return 'neutral';
  const mine = own?.[texture];
  if (mine) return mine;
  const fixed = MATERIAL_OVERRIDES[texture];
  if (fixed) return fixed;
  const known = builtinCache.get(texture);
  if (known) return known;
  const words = BUILTIN_WORDS.get(texture);
  if (words) {
    const m = fromSurface(surfaceOf(texture), words) ?? fromWords(words) ?? 'neutral';
    builtinCache.set(texture, m);
    return m;
  }
  const name = names?.[texture];
  return (name && fromWords(wordsOf(name))) || 'neutral';
}

/** The footstep (sound.ts SURFACES) for a floor of this texture. */
export function stepSurfaceOf(
  texture: string | null | undefined,
  own?: Readonly<Record<string, AcousticMaterialId>>,
  names?: Readonly<Record<string, string>>,
): string {
  const m = materialOf(texture, own, names);
  const words = (texture && BUILTIN_WORDS.get(texture)) || wordsOf(`${texture ?? ''} ${(texture && names?.[texture]) ?? ''}`);
  switch (m) {
    case 'concrete':
    case 'plaster':
    case 'neutral':
      return has(words, ['gravel', 'pebbles']) ? 'gravel' : 'concrete';
    case 'brick':
    case 'stone':
    case 'rock':
      return has(words, ['ancient', 'temple', 'crypt', 'ruin', 'ruins', 'tomb']) ? 'ancient' : has(words, ['gravel', 'pebbles', 'rubble']) ? 'gravel' : 'stone';
    case 'tile':
    case 'glass':
      return 'tile';
    case 'metal':
      return 'metal';
    case 'grate':
      return 'grate';
    case 'wood':
      return 'wood';
    case 'carpet':
    case 'fabric':
      return 'carpet';
    case 'dirt':
      return has(words, ['mud', 'swamp', 'bog']) ? 'mud' : has(words, ['gravel', 'pebbles']) ? 'gravel' : 'dirt';
    case 'grass':
      return has(words, ['leaves', 'autumn']) ? 'leaves' : 'grass';
    case 'flesh':
      return 'mud';
    default:
      return m; // sand, snow, ice, water
  }
}

// ------------------------------------------------------------ kinds of sound

/** How each kind of sound takes the environment: reverb, early reflections and echo sends, muffling, air damping. */
export interface CategoryProfile {
  reverb: number;
  early: number;
  echo: number;
  /** How much walls muffle it (1: as the walls say). */
  occlusion: number;
  /** Comes from a place in the world (false: always from the player, like pickups). */
  positional: boolean;
}

export const CATEGORY: Readonly<Record<SoundCategory, CategoryProfile>> = {
  gunshot: { reverb: 1, early: 1, echo: 1, occlusion: 1, positional: true },
  heavy: { reverb: 1, early: 1, echo: 1, occlusion: 0.9, positional: true },
  explosion: { reverb: 1.25, early: 1, echo: 1.2, occlusion: 0.8, positional: true },
  energy: { reverb: 0.8, early: 0.7, echo: 0.6, occlusion: 1, positional: true },
  bow: { reverb: 0.45, early: 0.5, echo: 0.2, occlusion: 1, positional: true },
  melee: { reverb: 0.35, early: 0.5, echo: 0, occlusion: 1, positional: true },
  impact: { reverb: 0.6, early: 0.6, echo: 0.3, occlusion: 1, positional: true },
  casing: { reverb: 0.4, early: 0.5, echo: 0, occlusion: 1, positional: true },
  footstep: { reverb: 0.3, early: 0.45, echo: 0, occlusion: 1.1, positional: true },
  voice: { reverb: 0.6, early: 0.5, echo: 0.25, occlusion: 1, positional: true },
  door: { reverb: 0.6, early: 0.6, echo: 0.2, occlusion: 1, positional: true },
  machine: { reverb: 0.55, early: 0.5, echo: 0.2, occlusion: 1, positional: true },
  handling: { reverb: 0.2, early: 0.3, echo: 0, occlusion: 1, positional: true },
  player: { reverb: 0.2, early: 0.25, echo: 0, occlusion: 1, positional: true },
  ambience: { reverb: 0.35, early: 0, echo: 0, occlusion: 1, positional: true },
  ui: { reverb: 0, early: 0, echo: 0, occlusion: 0, positional: false },
};

const CLASSIC_CATEGORY: Readonly<Record<string, SoundCategory>> = {
  knife: 'melee',
  axe: 'melee',
  pistol: 'gunshot',
  shotgun: 'gunshot',
  rifle: 'gunshot',
  minigun: 'gunshot',
  magnum: 'gunshot',
  double: 'gunshot',
  smg: 'gunshot',
  sniper: 'gunshot',
  rocket: 'heavy',
  grenade: 'heavy',
  plasma: 'energy',
  spin: 'handling',
  bow_draw: 'handling',
  crossbow_reload: 'handling',
  reload: 'handling',
  empty: 'handling',
  switch: 'handling',
  arrow_hit: 'impact',
  zap: 'impact',
  fireball_hit: 'explosion',
  explosion: 'explosion',
  hurt: 'player',
  death: 'player',
  splash: 'player',
  water_in: 'player',
  water_out: 'player',
  wade: 'footstep',
  swim: 'player',
  bubbles: 'player',
  gasp: 'player',
  drown: 'player',
  flashlight: 'handling',
  lever: 'machine',
  button: 'machine',
  lift: 'machine',
  charge: 'machine',
  medic: 'machine',
  teleport: 'machine',
  locked: 'door',
  pickup: 'ui',
  health: 'ui',
  armor: 'ui',
  ammo: 'ui',
  key: 'ui',
  powerup: 'ui',
  secret: 'ui',
  exit: 'ui',
};

/** Which sound library groups are which kind (weapon presets by WEAPON_SOUNDS group, presets by SOUND_PRESETS group). */
export interface SoundCatalog {
  weaponGroup(id: string): string | null;
  presetGroup(id: string): string | null;
}

const ARCHERY = new Set([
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
]);

/** The kind of a sound: a game sound id, a weapon sound preset or a sound preset. */
export function soundCategory(id: string, catalog?: SoundCatalog): SoundCategory {
  const c = CLASSIC_CATEGORY[id];
  if (c) return c;
  if (ARCHERY.has(id)) return 'bow';
  // Enemies' own sounds: "<enemy>_<sight|attack|pain|death|idle>".
  if (/_(sight|attack|pain|death|idle)$/.test(id)) return 'voice';
  const wg = catalog?.weaponGroup(id);
  if (wg) {
    if (/melee|chainsaw|saw|blade|baton/i.test(wg)) return 'melee';
    if (/energy|magic|oddities/i.test(wg)) return 'energy';
    if (/bows|crossbows|sling/i.test(wg)) return 'bow';
    if (/heavy/i.test(wg)) return 'heavy';
    return 'gunshot';
  }
  const pg = catalog?.presetGroup(id);
  if (pg) {
    if (/shell|casing|brass/.test(id)) return 'casing';
    if (/explosion|blast|bomb|grenade|thunder|boom/.test(id)) return 'explosion';
    if (/glass|ricochet|impact|hit/.test(id)) return 'impact';
    if (pg === 'Footsteps' || /^step-|^land$|^jump$/.test(id)) return 'footstep';
    if (pg === 'Weapon handling') return 'handling';
    if (pg === 'Hits and impacts') return 'impact';
    if (pg === 'Doors and objects') return /door|gate|lock|hatch/.test(id) ? 'door' : 'machine';
    if (pg === 'Player') return 'player';
    if (pg === 'Horror') return 'voice';
    if (pg === 'Environment') return /alarm|siren|machine|generator|engine/.test(id) ? 'machine' : 'ambience';
  }
  return 'impact';
}

// ------------------------------------------------------------ the room around a point

/** A reflection or echo: seconds after the sound, level (0 … 1, of the sound), direction (world angle; null: above or below), damping (Hz). */
export interface Tap {
  delay: number;
  gain: number;
  az: number | null;
  hz: number;
}

export type RoomType = AcousticRoom | 'underwater';

/** The acoustics of the place around a point. */
export interface RoomInfo {
  type: RoomType;
  outdoor: boolean;
  /** Metres: the room's box (width ≤ length), its height (Infinity: open to the sky). */
  width: number;
  length: number;
  height: number;
  area: number;
  volume: number;
  /** Reverb decay (RT60, seconds) at middle frequencies, and the high and low frequencies' decay relative to it. */
  rt60: number;
  hfRatio: number;
  lfRatio: number;
  /** 0 … 1: how quickly the reverb becomes dense. */
  diffusion: number;
  /** Seconds before the late reverb. */
  preDelay: number;
  /** The reverb's level against the sound (dB at 1.5 m). */
  wetDb: number;
  /** Average absorption of the surfaces. */
  absorption: number;
  /** What most of the walls are made of, the floor, the ceiling (null: the sky). */
  material: AcousticMaterialId;
  floor: AcousticMaterialId;
  ceiling: AcousticMaterialId | null;
  /** Share of directions with a wall within 24 cells. */
  enclosure: number;
  /** Open to other floors (a stairwell, an atrium, a hole in the floor). */
  multiFloor: boolean;
  /** Below ground level. */
  below: boolean;
  /** The listener's own early reflections (a sound at the listener), strongest first. */
  early: Tap[];
  /** Distinct echoes (a corridor's end, buildings across open ground). */
  echoes: Tap[];
  /** The room's box around the point: distance to the walls west, east, north, south (cells), and the ceiling (steps above the ear). */
  box: { w: number; e: number; n: number; s: number; up: number; down: number };
  boxMat: {
    w: AcousticMaterialId;
    e: AcousticMaterialId;
    n: AcousticMaterialId;
    s: AcousticMaterialId;
    up: AcousticMaterialId | null;
    down: AcousticMaterialId;
  };
}

/** Reverb of each kind of place, for a manual room type (the automatic detection works these out from the map). */
export const ROOM_PRESETS: Readonly<
  Record<RoomType, { rt60: number; hfRatio: number; lfRatio: number; diffusion: number; preDelay: number; wetDb: number; size: number }>
> = {
  'small-room': { rt60: 0.6, hfRatio: 0.6, lfRatio: 1, diffusion: 0.8, preDelay: 0.005, wetDb: -8, size: 4 },
  room: { rt60: 0.9, hfRatio: 0.6, lfRatio: 1, diffusion: 0.75, preDelay: 0.01, wetDb: -10, size: 7 },
  hall: { rt60: 1.7, hfRatio: 0.55, lfRatio: 1.1, diffusion: 0.8, preDelay: 0.025, wetDb: -11, size: 16 },
  warehouse: { rt60: 2.6, hfRatio: 0.5, lfRatio: 1.15, diffusion: 0.7, preDelay: 0.035, wetDb: -11, size: 30 },
  hangar: { rt60: 3.4, hfRatio: 0.55, lfRatio: 1.1, diffusion: 0.7, preDelay: 0.045, wetDb: -11, size: 45 },
  industrial: { rt60: 2.0, hfRatio: 0.8, lfRatio: 1, diffusion: 0.55, preDelay: 0.02, wetDb: -10, size: 18 },
  corridor: { rt60: 1.1, hfRatio: 0.6, lfRatio: 1.05, diffusion: 0.6, preDelay: 0.008, wetDb: -10, size: 3 },
  'long-hallway': { rt60: 1.6, hfRatio: 0.55, lfRatio: 1.1, diffusion: 0.55, preDelay: 0.01, wetDb: -10, size: 3 },
  stairwell: { rt60: 2.0, hfRatio: 0.6, lfRatio: 1.05, diffusion: 0.7, preDelay: 0.015, wetDb: -9, size: 6 },
  tunnel: { rt60: 1.9, hfRatio: 0.45, lfRatio: 1.25, diffusion: 0.6, preDelay: 0.01, wetDb: -9, size: 4 },
  basement: { rt60: 1.0, hfRatio: 0.5, lfRatio: 1.2, diffusion: 0.75, preDelay: 0.008, wetDb: -9, size: 8 },
  container: { rt60: 0.55, hfRatio: 0.95, lfRatio: 0.9, diffusion: 0.35, preDelay: 0.003, wetDb: -6, size: 2.5 },
  courtyard: { rt60: 0.9, hfRatio: 0.55, lfRatio: 0.9, diffusion: 0.85, preDelay: 0.03, wetDb: -17, size: 14 },
  outdoor: { rt60: 0.5, hfRatio: 0.45, lfRatio: 0.85, diffusion: 0.9, preDelay: 0.04, wetDb: -26, size: 40 },
  underwater: { rt60: 1.2, hfRatio: 0.15, lfRatio: 1.3, diffusion: 0.95, preDelay: 0.004, wetDb: -6, size: 6 },
};

/** A room for the neutral fallback (nothing known about the place): a modest room. */
export function neutralRoom(): RoomInfo {
  const p = ROOM_PRESETS.room;
  return {
    type: 'room',
    outdoor: false,
    width: 7,
    length: 7,
    height: 3,
    area: 49,
    volume: 147,
    rt60: p.rt60,
    hfRatio: p.hfRatio,
    lfRatio: p.lfRatio,
    diffusion: p.diffusion,
    preDelay: p.preDelay,
    wetDb: -14,
    absorption: 0.12,
    material: 'neutral',
    floor: 'neutral',
    ceiling: 'neutral',
    enclosure: 1,
    multiFloor: false,
    below: false,
    early: [],
    echoes: [],
    box: { w: 1.5, e: 1.5, n: 1.5, s: 1.5, up: 3, down: 5 },
    boxMat: { w: 'neutral', e: 'neutral', n: 'neutral', s: 'neutral', up: 'neutral', down: 'neutral' },
  };
}

/** The furthest a ray looks (cells). */
export const MAX_RAY = 64;
const RAYS = 16;
const ENCLOSED = 24;

/** Sound reflected by a surface of this material (pressure), 0 … 1. */
const reflect = (m: AcMaterial) => Math.sqrt(Math.max(0, 1 - m.absorb));
/** Its reflections' damping (low-pass cutoff, Hz). */
const dampHz = (m: AcMaterial) => Math.max(1800, Math.min(16000, 16000 * Math.pow(1 - Math.min(0.9, m.hf + m.absorb * 0.5), 2)));

/** One door or other blocker per column (doors close from the top down). */
type BlockMap = Map<number, Blocker[]>;

/**
 * The acoustics of one map. Build it once per map (it keeps caches); `blockers` gives the doors as they are now
 * (game.ts keeps one Blocker per door, as the movement code uses).
 */
export class AcousticMap {
  private readonly own: Readonly<Record<string, AcousticMaterialId>>;
  private readonly rooms = new Map<string, RoomInfo>();
  private blockMap: BlockMap = new Map();
  private blockKey = '';
  // The path search (from the listener's span), reused by every sound until the listener or a door moves.
  private fieldKey = '';
  private dist: Float32Array;
  private loss: Float32Array;
  private len: Float32Array;
  private anchor: Int32Array;
  private seen: Uint32Array;
  private stamp = 0;
  private heap: Int32Array;
  private heapKey: Float32Array;
  /** How many times the path search ran (for tests: it is reused while nothing moves). */
  searches = 0;
  /** How many room probes ran (cached per cell). */
  probes = 0;

  constructor(
    readonly space: Space,
    readonly settings: MapAcoustics | undefined = undefined,
    private readonly names: Readonly<Record<string, string>> = {},
    private readonly blockers: () => readonly Blocker[] = () => [],
  ) {
    this.own = settings?.materials ?? {};
    const n = space.spanCount;
    this.dist = new Float32Array(n);
    this.loss = new Float32Array(n);
    this.len = new Float32Array(n);
    this.anchor = new Int32Array(n);
    this.seen = new Uint32Array(n);
    const heap = Math.min(n * 2, 1 << 17) + 16;
    this.heap = new Int32Array(heap);
    this.heapKey = new Float32Array(heap);
  }

  /** What a texture on this map is made of. */
  material(texture: string | null | undefined): AcousticMaterialId {
    return materialOf(texture, this.own, this.names);
  }

  /** The footstep surface of a floor texture on this map. */
  stepSurface(texture: string | null | undefined): string {
    return stepSurfaceOf(texture, this.own, this.names);
  }

  /** The texture of the floor under feet at height z at (x, y) (null: none there). */
  floorTexture(x: number, y: number, z: number): string | null {
    const k = this.spanOf(x, y, z);
    return k >= 0 ? this.spanTextures(k).floor : null;
  }

  private refreshBlockers(): void {
    const list = this.blockers();
    let key = '';
    for (const b of list) key += `${b.column}:${Math.round(b.bottom * 4)},`;
    if (key === this.blockKey) return;
    this.blockKey = key;
    this.blockMap = new Map();
    for (const b of list) {
      if (b.top - b.bottom <= 0.01) continue;
      const l = this.blockMap.get(b.column);
      if (l) l.push(b);
      else this.blockMap.set(b.column, [b]);
    }
    this.rooms.clear();
  }

  /** Open air at height z in column c (a span there, no closed door across it). */
  private airAt(c: number, z: number): boolean {
    const s = this.space;
    const end = s.first[c] + s.count[c];
    for (let k = s.first[c]; k < end; k++) {
      if (z < s.bottom[k]) return false;
      if (z < s.top[k]) {
        const bl = this.blockMap.get(c);
        if (bl) for (const b of bl) if (z >= b.bottom && z < b.top) return false;
        return true;
      }
    }
    return false;
  }

  /** A horizontal ray at height z: how far to the first wall (cells; MAX_RAY: nothing), and its texture. */
  ray(x: number, y: number, z: number, dx: number, dy: number, max = MAX_RAY): { d: number; texture: string | null } {
    const sp = this.space;
    let cx = Math.floor(x);
    let cy = Math.floor(y);
    const sx = dx > 0 ? 1 : -1;
    const sy = dy > 0 ? 1 : -1;
    const ax = Math.abs(dx);
    const ay = Math.abs(dy);
    let tx = ax > 1e-9 ? (dx > 0 ? cx + 1 - x : x - cx) / ax : Infinity;
    let ty = ay > 1e-9 ? (dy > 0 ? cy + 1 - y : y - cy) / ay : Infinity;
    const ddx = ax > 1e-9 ? 1 / ax : Infinity;
    const ddy = ay > 1e-9 ? 1 / ay : Infinity;
    for (;;) {
      let t: number;
      if (tx < ty) {
        t = tx;
        tx += ddx;
        cx += sx;
      } else {
        t = ty;
        ty += ddy;
        cy += sy;
      }
      if (t >= max) return { d: max, texture: null };
      const c = columnIndex(sp, cx, cy);
      if (c < 0) return { d: t, texture: null };
      if (!this.airAt(c, z)) {
        const back = Math.max(0, t - 0.02);
        return { d: t, texture: surfaceHit(sp, x + dx * back, y + dy * back, z, { x: dx, y: dy, z: 0 }) };
      }
    }
  }

  /** The textures of the floor and ceiling of span k (null ceiling: the sky). */
  private spanTextures(k: number): { floor: string | null; ceiling: string | null } {
    const sp = this.space;
    const c = sp.column[k];
    const lv = sp.level;
    const fc = lv.floors[sp.floorOf[k]]?.cells[c];
    const cf = sp.ceilOf[k];
    const cc = cf < lv.floors.length ? lv.floors[cf]?.cells[c] : undefined;
    return { floor: fc ? fc.floor : null, ceiling: Number.isFinite(sp.top[k]) && cc ? cc.ceiling : null };
  }

  /** The span a sound or listener at (x, y) with feet at z is in (the nearest open one when z is inside something solid). */
  spanOf(x: number, y: number, z: number): number {
    const sp = this.space;
    const s = spanAt(sp, Math.floor(x), Math.floor(y), z + 0.01);
    if (s >= 0) return s;
    const c = columnIndex(sp, Math.floor(x), Math.floor(y));
    if (c < 0 || !sp.count[c]) return -1;
    let best = -1;
    let gap = Infinity;
    for (let k = sp.first[c]; k < sp.first[c] + sp.count[c]; k++) {
      const g = z < sp.bottom[k] ? sp.bottom[k] - z : z >= sp.top[k] ? z - sp.top[k] : 0;
      if (g < gap) {
        gap = g;
        best = k;
      }
    }
    return best;
  }

  /**
   * The acoustics of the place around (x, y): `feet` and `ear` heights in steps. Cached per cell, height and the doors
   * as they are. `override`: the map's (or a manual) room type and percentages.
   */
  room(x: number, y: number, feet: number, ear: number): RoomInfo {
    this.refreshBlockers();
    const cx = Math.floor(x);
    const cy = Math.floor(y);
    const key = `${cx},${cy},${Math.round(ear / 2)}`;
    const had = this.rooms.get(key);
    if (had) return had;
    const info = this.analyze(cx + 0.5, cy + 0.5, feet, ear);
    if (this.rooms.size > 512) this.rooms.clear();
    this.rooms.set(key, info);
    return info;
  }

  private analyze(x: number, y: number, feet: number, ear: number): RoomInfo {
    this.probes++;
    const sp = this.space;
    const k = this.spanOf(x, y, feet);
    if (k < 0) return neutralRoom();
    const z = Math.min(Math.max(ear, sp.bottom[k] + 0.5), Number.isFinite(sp.top[k]) ? sp.top[k] - 0.25 : ear);
    const outdoor = !Number.isFinite(sp.top[k]) || (sp.flags[k] & SPAN_ROOF) !== 0;
    const tex = this.spanTextures(k);
    const floorMat = this.material(tex.floor);
    const ceilMat = outdoor ? null : this.material(tex.ceiling);
    const heightSteps = outdoor ? Infinity : sp.top[k] - sp.bottom[k];
    const up = outdoor ? Infinity : sp.top[k] - z;
    const down = Math.max(0.5, z - sp.bottom[k]);

    // 16 rays round: the walls, what they are made of, the floor's area.
    const dist = new Float64Array(RAYS);
    const mats: (AcousticMaterialId | null)[] = [];
    let hits = 0;
    let near = 0;
    const wallCount = new Map<AcousticMaterialId, number>();
    for (let i = 0; i < RAYS; i++) {
      const a = (i / RAYS) * Math.PI * 2;
      const r = this.ray(x, y, z, Math.cos(a), Math.sin(a));
      dist[i] = Math.max(0.3, r.d);
      if (r.d < MAX_RAY) {
        const m = this.material(r.texture);
        mats.push(m);
        hits++;
        wallCount.set(m, (wallCount.get(m) ?? 0) + 1);
      } else mats.push(null);
      if (r.d < ENCLOSED) near++;
    }
    // The room's box: along each axis, the median of three parallel rays (a pillar or a door frame does not decide it).
    const axis = (dx: number, dy: number): { d: number; m: AcousticMaterialId } => {
      const got: { d: number; m: AcousticMaterialId }[] = [];
      for (const o of [-0.7, 0, 0.7]) {
        const px = x + (dy !== 0 ? o : 0);
        const py = y + (dx !== 0 ? o : 0);
        const c = columnIndex(sp, Math.floor(px), Math.floor(py));
        if (c < 0 || !this.airAt(c, z)) continue;
        const r = this.ray(px, py, z, dx, dy);
        got.push({ d: Math.max(0.3, r.d), m: r.d < MAX_RAY ? this.material(r.texture) : 'neutral' });
      }
      if (!got.length) return { d: 0.5, m: 'neutral' };
      got.sort((p, q) => p.d - q.d);
      return got[Math.floor(got.length / 2)];
    };
    const bw = axis(-1, 0);
    const be = axis(1, 0);
    const bn = axis(0, -1);
    const bs = axis(0, 1);

    // Floor area (polygon through the ray hits) and perimeter, in metres.
    const sin = Math.sin((Math.PI * 2) / RAYS);
    let area = 0;
    let perim = 0;
    let open = 0;
    for (let i = 0; i < RAYS; i++) {
      const a = dist[i];
      const b = dist[(i + 1) % RAYS];
      area += 0.5 * a * b * sin;
      const t = (Math.PI * 2) / RAYS;
      const chord = Math.sqrt(a * a + b * b - 2 * a * b * Math.cos(t));
      if (mats[i]) perim += chord;
      else open += chord;
    }
    area *= CELL_M * CELL_M;
    perim *= CELL_M;
    open *= CELL_M;
    const xLen = (bw.d + be.d) * CELL_M;
    const yLen = (bn.d + bs.d) * CELL_M;
    const width = Math.min(xLen, yLen);
    const length = Math.max(xLen, yLen);
    let dominant: AcousticMaterialId = 'neutral';
    let most = 0;
    for (const [m, n] of wallCount)
      if (n > most) {
        most = n;
        dominant = m;
      }
    const share = (list: AcousticMaterialId[]) => (hits ? list.reduce((n, m) => n + (wallCount.get(m) ?? 0), 0) / hits : 0);
    const metalShare = share(['metal', 'grate']);
    const rockShare = share(['rock', 'dirt']);
    const enclosure = near / RAYS;
    const below = sp.bottom[k] < -4;
    const multiFloor = !outdoor && heightSteps > 14;

    // Surfaces: average absorption at middle, high and low frequencies, weighted by area; scattering.
    const wallAvg = (f: (m: AcMaterial) => number) => {
      let s = 0;
      for (const m of mats) s += m ? f(MATERIALS[m]) : 0;
      return hits ? s / hits : 0.1;
    };
    const wA = wallAvg((m) => m.absorb);
    const wH = wallAvg((m) => m.absorb + m.hf);
    const wL = wallAvg((m) => m.absorb + m.lf);
    const scatter = wallAvg((m) => m.scatter);
    const fm = MATERIALS[floorMat];
    const cm = ceilMat ? MATERIALS[ceilMat] : null;
    // Irregularity of the walls' distances (a cluttered room diffuses sooner).
    let mean = 0;
    for (const d of dist) mean += d;
    mean /= RAYS;
    let vari = 0;
    for (const d of dist) vari += (d - mean) ** 2;
    const irregular = Math.min(1, Math.sqrt(vari / RAYS) / Math.max(0.5, mean));

    let rt60: number;
    let hfRatio: number;
    let lfRatio: number;
    let wetDb: number;
    let preDelay: number;
    let volume: number;
    let absorption: number;
    const H = outdoor ? Infinity : heightSteps * STEP_M;
    if (outdoor) {
      // Open air: a little scattering from the ground and whatever stands around; more between walls.
      volume = area * 30;
      absorption = 0.85 - 0.5 * enclosure;
      rt60 = 0.3 + 0.9 * enclosure;
      hfRatio = 0.45 + 0.15 * enclosure;
      lfRatio = 0.85;
      wetDb = -30 + 14 * enclosure;
      preDelay = Math.min(0.06, 0.02 + (mean * CELL_M) / SOUND_SPEED / 2);
    } else {
      volume = Math.max(4, area * H);
      // Openings (rays that went on) count as fully absorbing; furniture, people and clutter add a little.
      const S = 2 * area + (perim + open) * H;
      const wallArea = perim * H;
      // (Furniture, people and clutter absorb a little more of the highs than of the lows.)
      const avg = (wall: number, floor: number, ceil: number, base: number) => (wallArea * wall + open * H * 0.9 + area * floor + area * ceil) / S + base;
      absorption = Math.min(0.95, avg(wA, fm.absorb, cm?.absorb ?? 0.1, 0.1));
      const aH = Math.min(0.97, avg(wH, fm.absorb + fm.hf, (cm?.absorb ?? 0.1) + (cm?.hf ?? 0.1), 0.13));
      const aL = Math.min(0.97, avg(wL, fm.absorb + fm.lf, (cm?.absorb ?? 0.1) + (cm?.lf ?? 0.1), 0.06));
      // Eyring's decay, with air absorption (more at high frequencies).
      const eyring = (a: number, air: number) => (0.161 * volume) / (-S * Math.log(1 - a) + 4 * air * volume);
      rt60 = Math.max(0.12, Math.min(6, eyring(absorption, 0.0025)));
      hfRatio = Math.max(0.15, Math.min(1.05, eyring(aH, 0.012) / rt60));
      lfRatio = Math.max(0.6, Math.min(1.6, eyring(aL, 0.001) / rt60));
      // The reverb's level from the room constant (what the room gives back) at 1.5 m, eased for a game: the shot is
      // heard close up, and a room is not allowed to drown it (small hard rooms about −7 dB, big or soft ones −12 to −16).
      const R = (S * absorption) / (1 - absorption);
      const drr = 10 * Math.log10((16 * Math.PI * 1.5 * 1.5) / (2 * R));
      wetDb = Math.max(-20, Math.min(-6, -9 + 0.45 * drr));
      preDelay = Math.max(0.004, Math.min(0.06, ((4 * volume) / S / SOUND_SPEED) * 0.6));
    }
    const diffusion = Math.max(0.3, Math.min(1, scatter * 0.7 + irregular * 0.4 + (outdoor ? 0.3 : 0.1)));

    // The kind of place.
    let type: AcousticRoom;
    if (outdoor) type = enclosure >= 0.7 ? 'courtyard' : 'outdoor';
    // (A map cell is 2.4 m: a 3 by 3 cell room inside is about 125 m³.)
    else if (volume < 140 && metalShare >= 0.5) type = 'container';
    else if (H >= 6 && area <= 90 && H * H >= area * 0.6) type = 'stairwell';
    else if (length >= 3.2 * width && width <= 7.5) type = below || rockShare >= 0.5 ? 'tunnel' : length >= 45 ? 'long-hallway' : 'corridor';
    else if (below && volume < 2000) type = 'basement';
    else if (volume < 220) type = 'small-room';
    else if (volume < 1200) type = metalShare >= 0.5 ? 'industrial' : 'room';
    else if (volume < 7000) type = metalShare >= 0.5 ? 'industrial' : 'hall';
    else type = H >= 9 && metalShare >= 0.4 ? 'hangar' : 'warehouse';

    const box = { w: bw.d, e: be.d, n: bn.d, s: bs.d, up, down };
    const boxMat = { w: bw.m, e: be.m, n: bn.m, s: bs.m, up: ceilMat, down: floorMat };
    const info: RoomInfo = {
      type,
      outdoor,
      width,
      length,
      height: H,
      area,
      volume,
      rt60,
      hfRatio,
      lfRatio,
      diffusion,
      preDelay,
      wetDb,
      absorption,
      material: hits ? dominant : outdoor ? floorMat : 'neutral',
      floor: floorMat,
      ceiling: ceilMat,
      enclosure,
      multiFloor,
      below,
      early: earlyTaps(box, boxMat),
      echoes: echoTaps(dist, mats, type, outdoor),
      box,
      boxMat,
    };
    return applyOverrides(info, this.settings);
  }

  // ------------------------------------------------------------ how a sound gets to the listener

  /** Air between two spans of neighbouring columns (steps), with closed doors taken off. */
  private overlap(s: number, t: number): number {
    const sp = this.space;
    let lo = Math.max(sp.bottom[s], sp.bottom[t]);
    let hi = Math.min(sp.top[s], sp.top[t]);
    for (const c of [sp.column[s], sp.column[t]]) {
      const bl = this.blockMap.get(c);
      if (!bl) continue;
      for (const b of bl) {
        // A door closes from the top down: air only below it.
        if (b.bottom <= lo + 0.01 && b.top >= hi - 0.01) return 0;
        if (b.top >= hi - 0.01) hi = Math.min(hi, b.bottom);
        else if (b.bottom <= lo + 0.01) lo = Math.max(lo, b.top);
      }
    }
    return Math.max(0, (Number.isFinite(hi) ? hi : lo + 64) - lo);
  }

  /** A closed door in column c: its material. */
  private doorIn(c: number): AcousticMaterialId | null {
    if (!this.blockMap.has(c)) return null;
    const sp = this.space;
    for (const f of sp.level.floors) {
      const cell = f.cells[c];
      if (cell?.kind === 'floor' && cell.door) return this.material(cell.door.texture);
    }
    return 'wood';
  }

  /** The search from the listener's span: every span within reach gets its path length, its loss (dB) and the opening near the listener it comes through. */
  private search(from: number): void {
    this.searches++;
    const sp = this.space;
    this.stamp = (this.stamp + 1) >>> 0 || 1;
    const stamp = this.stamp;
    const { dist, loss, len, anchor, seen, heap, heapKey } = this;
    const c0 = sp.column[from];
    const x0 = c0 % sp.width;
    const y0 = (c0 - x0) / sp.width;
    const REACH = 40;
    const MAXKEY = 80;
    let n = 0;
    const push = (s: number, key: number) => {
      if (n >= heap.length) return;
      let i = n++;
      while (i > 0) {
        const p = (i - 1) >> 1;
        if (heapKey[p] <= key) break;
        heap[i] = heap[p];
        heapKey[i] = heapKey[p];
        i = p;
      }
      heap[i] = s;
      heapKey[i] = key;
    };
    const pop = (): number => {
      const top = heap[0];
      const last = heap[--n];
      const lk = heapKey[n];
      let i = 0;
      for (;;) {
        let c = 2 * i + 1;
        if (c >= n) break;
        if (c + 1 < n && heapKey[c + 1] < heapKey[c]) c++;
        if (heapKey[c] >= lk) break;
        heap[i] = heap[c];
        heapKey[i] = heapKey[c];
        i = c;
      }
      heap[i] = last;
      heapKey[i] = lk;
      return top;
    };
    seen[from] = stamp;
    dist[from] = 0;
    loss[from] = 0;
    len[from] = 0;
    anchor[from] = from;
    push(from, 0);
    const relax = (s: number, t: number, step: number, dB: number) => {
      const nl = len[s] + step;
      const nd = loss[s] + dB;
      const key = nl + nd * 0.6;
      if (key > MAXKEY) return;
      if (seen[t] === stamp && dist[t] <= key) return;
      seen[t] = stamp;
      dist[t] = key;
      len[t] = nl;
      loss[t] = nd;
      // The anchor: where the sound comes from, as the listener hears it (the opening a few cells away).
      anchor[t] = len[s] < 2.5 ? t : anchor[s];
      push(t, key);
    };
    while (n > 0) {
      const key = heapKey[0];
      const s = pop();
      if (key > dist[s] + 1e-4) continue;
      const c = sp.column[s];
      const x = c % sp.width;
      const y = (c - x) / sp.width;
      if (Math.abs(x - x0) > REACH || Math.abs(y - y0) > REACH) continue;
      for (const [dx, dy] of N4) {
        const nc = columnIndex(sp, x + dx, y + dy);
        if (nc < 0) continue;
        for (let t = sp.first[nc]; t < sp.first[nc] + sp.count[nc]; t++) {
          const air = this.overlap(s, t);
          const climb = Math.abs(sp.bottom[t] - sp.bottom[s]) / 8;
          if (air >= 1.5) {
            // Through the air; a narrow gap (a window, a door part open) loses a little.
            relax(s, t, 1 + climb, air < 6 ? 3 * (1 - air / 6) : 0);
          } else if (sp.bottom[t] < sp.top[s] && sp.bottom[s] < sp.top[t]) {
            // Level with each other but closed: through a closed door (or what closes the gap).
            const door = this.doorIn(nc) ?? this.doorIn(c);
            if (door) relax(s, t, 1 + climb, Math.max(8, Math.min(20, MATERIALS[door].tl * 0.75)));
          }
        }
      }
      // Through the floor or the ceiling: the spans just above and below in the same column.
      const first = sp.first[c];
      const last = first + sp.count[c] - 1;
      for (const t of [s - 1, s + 1]) {
        if (t < first || t > last) continue;
        const lo = t < s ? t : s;
        const thick = sp.bottom[lo + 1] - sp.top[lo];
        if (!(thick <= 6)) continue;
        const tex = this.spanTextures(lo + 1).floor;
        const m = MATERIALS[this.material(tex)];
        relax(s, t, thick / 8 + 0.5, Math.max(12, Math.min(30, m.tl * (0.8 + thick / 10))));
      }
    }
  }

  /** Make sure the search from the listener's span is current. */
  private field(listenerSpan: number): void {
    this.refreshBlockers();
    const key = `${listenerSpan}|${this.blockKey}`;
    if (key === this.fieldKey) return;
    this.fieldKey = key;
    this.search(listenerSpan);
  }

  /** Straight from a to b: what is in the way (dB lost through walls, doors, floors), and the cutoff of what gets through. */
  line(
    ax: number,
    ay: number,
    az: number,
    bx: number,
    by: number,
    bz: number,
  ): { lossDb: number; hz: number; blocked: boolean; through: 'wall' | 'floor' | null } {
    const sp = this.space;
    const lenC = Math.hypot(bx - ax, by - ay, (bz - az) / 8);
    const n = Math.max(2, Math.ceil(lenC / 0.2));
    let lossDb = 0;
    let hz = 20000;
    let inSolid = 0;
    let solidMat: AcMaterial | null = null;
    let blocked = false;
    let floors = 0;
    let walls = 0;
    const flush = () => {
      if (!inSolid || !solidMat) return;
      const cells = inSolid * (lenC / n);
      lossDb += solidMat.tl * Math.min(1.5, 0.55 + 0.45 * cells);
      hz = Math.min(hz, solidMat.tlHz);
      inSolid = 0;
      solidMat = null;
    };
    // Not the first 0.3 cells (a sound on a wall's face, a door it is at) nor the listener's own last 0.2.
    const i0 = Math.max(1, Math.ceil((0.3 / lenC) * n));
    const i1 = Math.min(n - 1, Math.floor((1 - 0.2 / lenC) * n));
    for (let i = i0; i <= i1; i++) {
      const t = i / n;
      const x = ax + (bx - ax) * t;
      const y = ay + (by - ay) * t;
      const z = az + (bz - az) * t;
      const c = columnIndex(sp, Math.floor(x), Math.floor(y));
      const open = c >= 0 && this.airAt(c, z);
      if (open) {
        flush();
        continue;
      }
      blocked = true;
      if (!inSolid) {
        // What it is: a door, a wall, or the floor or ceiling of the room (the slab between floors).
        let mat: AcousticMaterialId = 'neutral';
        if (c >= 0) {
          const s = spanAt(sp, Math.floor(x), Math.floor(y), z);
          const door = this.blockMap.has(c) && s >= 0 && z < sp.top[s] && z >= sp.bottom[s] ? this.doorIn(c) : null;
          if (door) {
            mat = door;
            walls++;
          } else {
            const fx = x - (bx - ax) / n;
            const fy = y - (by - ay) / n;
            const fz = z - (bz - az) / n;
            const d = { x: (bx - ax) / lenC, y: (by - ay) / lenC, z: (bz - az) / lenC };
            const tex = surfaceHit(sp, fx, fy, fz, d);
            mat = this.material(tex);
            const sameCol = columnIndex(sp, Math.floor(fx), Math.floor(fy)) === c;
            if (sameCol) floors++;
            else walls++;
          }
        }
        solidMat = MATERIALS[mat];
      }
      inSolid++;
    }
    flush();
    return { lossDb: Math.min(45, lossDb), hz, blocked, through: !blocked ? null : floors > walls ? 'floor' : 'wall' };
  }

  /**
   * How a sound at `src` (its height z, in steps: a creature's mouth, a shot, an explosion) reaches a listener at `lis` (ear height z): `distGain` its distance law (1 at
   * the listener, 0 out of range). `occl` scales how much walls muffle it (the creator's occlusion setting).
   */
  hear(src: { x: number; y: number; z: number }, lis: { x: number; y: number; z: number; feet: number }, distGain: (cells: number) => number, occl = 1): Heard {
    const sp = this.space;
    const srcEar = src.z;
    // A sound on the listener's floor counts as level with them (as the game always had it); on another floor, the height counts.
    const d = Math.hypot(src.x - lis.x, src.y - lis.y, Math.max(0, Math.abs(srcEar - lis.z) - 4) / 8);
    const g0 = distGain(d);
    const air = airHz(d);
    const base: Heard = { vol: g0, dist: d, path: d, occlusion: 0, lowpass: air, from: { x: src.x, y: src.y }, via: 'direct', lossDb: 0 };
    if (g0 <= 0 || occl <= 0) return base;
    const L = this.spanOf(lis.x, lis.y, lis.feet);
    const S = this.spanOf(src.x, src.y, src.z - 0.25);
    if (L < 0 || S < 0) return base;
    this.refreshBlockers();
    const direct = this.line(
      src.x,
      src.y,
      Math.max(sp.bottom[S] + 0.25, Math.min(srcEar, Number.isFinite(sp.top[S]) ? sp.top[S] - 0.5 : srcEar)),
      lis.x,
      lis.y,
      lis.z,
    );
    if (!direct.blocked) return base;
    this.field(L);
    // Through what is in the way.
    const tLoss = direct.lossDb * occl;
    const gT = g0 * Math.pow(10, -tLoss / 20);
    const hzT = Math.max(250, Math.min(5000, 6000 * Math.pow(10, -tLoss / 25) * Math.sqrt(direct.hz / 600)));
    // Round through the air (openings, open doors, stairwells), or a closed door or floor on the way.
    let gP = 0;
    let hzP = air;
    let pathLen = Infinity;
    let from = { x: src.x, y: src.y };
    let pLoss = 0;
    if (this.seen[S] === this.stamp) {
      pathLen = Math.max(d, this.len[S]);
      const detour = pathLen - d;
      const diffraction = detour < 0.5 ? 2 : Math.min(12, 4 + 2 * detour);
      pLoss = this.loss[S] * occl + diffraction * Math.min(1, occl);
      gP = distGain(pathLen) * Math.pow(10, -pLoss / 20);
      hzP = Math.max(700, Math.min(12000, 9000 * Math.pow(10, -pLoss / 30))) * Math.min(1, airHz(pathLen) / 20000);
      const a = this.anchor[S];
      const c = sp.column[a];
      from = { x: (c % sp.width) + 0.5, y: Math.floor(c / sp.width) + 0.5 };
    }
    const eT = gT * gT;
    const eP = gP * gP;
    // Never silent within range: at worst well muffled.
    const vol = Math.max(Math.sqrt(eT + eP), g0 * 0.05);
    const wP = eT + eP > 0 ? eP / (eT + eP) : 0;
    const lowpass = Math.exp((1 - wP) * Math.log(Math.min(air, hzT)) + wP * Math.log(Math.min(air, hzP)));
    const via: Heard['via'] = wP >= 0.5 ? (this.loss[S] > 6 ? 'door' : 'opening') : direct.through === 'floor' ? 'floor' : 'wall';
    return {
      vol,
      dist: d,
      path: wP >= 0.5 ? pathLen : d,
      occlusion: Math.max(0, Math.min(1, 1 - vol / g0)),
      lowpass,
      from: wP >= 0.5 ? from : { x: src.x, y: src.y },
      via,
      lossDb: wP >= 0.5 ? pLoss : tLoss,
    };
  }
}

const N4 = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
] as const;

/** How a sound reaches the listener. */
export interface Heard {
  /** Its level (the distance law and what is in the way), 0 … 1. */
  vol: number;
  /** Straight-line distance, and the way it took (cells). */
  dist: number;
  path: number;
  /** 0: heard directly, 1: fully muffled. */
  occlusion: number;
  /** Low-pass cutoff (Hz): air over distance and what it came through. */
  lowpass: number;
  /** Where it seems to come from (an opening near the listener, when it came round). */
  from: { x: number; y: number };
  via: 'direct' | 'opening' | 'door' | 'wall' | 'floor';
  lossDb: number;
}

/** Air damps high frequencies over distance (cells): about 12 kHz at 6 cells, 3 kHz at 24. */
export function airHz(cells: number): number {
  return Math.max(1500, 18000 * Math.exp(-Math.max(0, cells) / 13.4));
}

/** The listener's own early reflections, from the room's box: walls round, the ceiling and the floor (image sources). */
function earlyTaps(box: RoomInfo['box'], mat: RoomInfo['boxMat']): Tap[] {
  const out: Tap[] = [];
  const add = (cells: number | null, metres: number | null, m: AcousticMaterialId | null, az: number | null, k = 1) => {
    if (!m) return;
    const d = metres ?? (cells ?? 0) * CELL_M;
    if (!(d > 0.2) || cells === MAX_RAY) return;
    const path = 2 * d;
    const delay = path / SOUND_SPEED;
    // Early means early: a far wall is an echo (echoTaps) or part of the reverb.
    if (delay > 0.08) return;
    const M = MATERIALS[m];
    // The very first ones (a low ceiling, the floor) are kept modest, so they colour the sound without combing it.
    const gain = Math.min(delay < 0.008 ? 0.15 : 0.22, (reflect(M) * k) / Math.max(1, path));
    if (gain < 0.01) return;
    out.push({ delay: Math.max(0.003, delay), gain, az, hz: dampHz(M) });
  };
  add(box.w, null, mat.w, Math.PI);
  add(box.e, null, mat.e, 0);
  add(box.n, null, mat.n, -Math.PI / 2);
  add(box.s, null, mat.s, Math.PI / 2);
  if (Number.isFinite(box.up)) add(null, box.up * STEP_M, mat.up, null, 0.8);
  // The floor: partly shadowed by the body.
  add(null, box.down * STEP_M, mat.down, null, 0.45);
  out.sort((a, b) => b.gain - a.gain);
  return out;
}

/** Distinct echoes: far walls (a corridor's end, a hall's far wall, buildings across open ground). */
function echoTaps(dist: Float64Array, mats: readonly (AcousticMaterialId | null)[], type: AcousticRoom, outdoor: boolean): Tap[] {
  const out: Tap[] = [];
  const guided = type === 'corridor' || type === 'long-hallway' || type === 'tunnel';
  const p = guided ? 0.5 : outdoor ? 0.75 : 1;
  const k = guided || outdoor ? 1 : 0.5;
  for (let i = 0; i < RAYS; i++) {
    const m = mats[i];
    const d = dist[i];
    if (!m || d < 3.6 || d >= MAX_RAY) continue;
    const path = 2 * d * CELL_M;
    // A wall seen by its neighbours too is broad (a facade, a corridor's end), and echoes more.
    let broad = 1;
    for (const j of [(i + RAYS - 1) % RAYS, (i + 1) % RAYS]) if (mats[j] && Math.abs(dist[j] - d) < d * 0.3) broad++;
    const gain = reflect(MATERIALS[m]) * Math.pow(1 / path, p) * (broad / 3) * k;
    if (gain < 0.008) continue;
    out.push({
      delay: path / SOUND_SPEED,
      gain: Math.min(0.3, gain),
      az: (i / RAYS) * Math.PI * 2,
      hz: Math.min(dampHz(MATERIALS[m]), 9000 * Math.exp(-path / 180)),
    });
  }
  out.sort((a, b) => b.gain - a.gain);
  // The strongest, at least 30 ms apart (one echo of a wall, not three of the same one).
  const keep: Tap[] = [];
  for (const t of out) if (keep.length < 3 && keep.every((q) => Math.abs(q.delay - t.delay) > 0.03)) keep.push(t);
  return keep;
}

/** The map's percentages and room type on top of what was found. */
export function applyOverrides(info: RoomInfo, a: MapAcoustics | undefined): RoomInfo {
  if (!a) return info;
  let r = info;
  if (a.room) {
    const p = ROOM_PRESETS[a.room];
    r = {
      ...r,
      type: a.room,
      rt60: p.rt60,
      hfRatio: p.hfRatio,
      lfRatio: p.lfRatio,
      diffusion: p.diffusion,
      preDelay: p.preDelay,
      wetDb: p.wetDb,
      outdoor: a.room === 'outdoor' || a.room === 'courtyard',
    };
  }
  const size = (a.size ?? 100) / 100;
  const decay = (a.decay ?? 100) / 100;
  const refl = (a.reflections ?? 100) / 100;
  const abs = Math.max(0.05, (a.absorption ?? 100) / 100);
  if (size === 1 && decay === 1 && refl === 1 && abs === 1) return r;
  const scaleTap = (t: Tap): Tap => ({ ...t, delay: t.delay * size, gain: Math.min(0.5, t.gain * refl) });
  return {
    ...r,
    rt60: Math.max(0.1, Math.min(8, (r.rt60 * Math.sqrt(size) * decay) / Math.pow(abs, 0.7))),
    preDelay: Math.min(0.12, r.preDelay * size),
    wetDb: r.wetDb - 6 * Math.log2(abs),
    hfRatio: Math.max(0.1, Math.min(1.1, r.hfRatio / Math.pow(abs, 0.3))),
    early: r.early.map(scaleTap).filter((t) => t.gain >= 0.005),
    echoes: r.echoes.map(scaleTap).filter((t) => t.gain >= 0.005),
  };
}

/**
 * Early reflections of a sound away from the listener, in the listener's room box (image sources): the extra delay
 * after the sound itself, the level relative to it, and the direction. `src` and `lis` in cells, heights in steps.
 */
export function sourceTaps(room: RoomInfo, src: { x: number; y: number; z: number }, lis: { x: number; y: number; z: number }, most = 3): Tap[] {
  const b = room.box;
  if (room.outdoor && room.enclosure < 0.4) return [];
  const xlo = lis.x - b.w;
  const xhi = lis.x + b.e;
  const ylo = lis.y - b.n;
  const yhi = lis.y + b.s;
  const sx = Math.max(xlo + 0.1, Math.min(xhi - 0.1, src.x));
  const sy = Math.max(ylo + 0.1, Math.min(yhi - 0.1, src.y));
  const sz = src.z * STEP_M;
  const lz = lis.z * STEP_M;
  const dm = (x: number, y: number, z: number) => Math.hypot((x - lis.x) * CELL_M, (y - lis.y) * CELL_M, z - lz);
  const direct = Math.max(0.5, dm(sx, sy, sz));
  const out: Tap[] = [];
  const img = (x: number, y: number, z: number, m: AcousticMaterialId | null, k = 1) => {
    if (!m) return;
    const path = dm(x, y, z);
    const M = MATERIALS[m];
    const gain = (reflect(M) * k * direct) / Math.max(direct, path);
    if (gain < 0.02) return;
    out.push({ delay: Math.max(0.001, (path - direct) / SOUND_SPEED), gain: Math.min(0.6, gain), az: Math.atan2(y - lis.y, x - lis.x), hz: dampHz(M) });
  };
  if (b.w < MAX_RAY) img(2 * xlo - sx, sy, sz, room.boxMat.w);
  if (b.e < MAX_RAY) img(2 * xhi - sx, sy, sz, room.boxMat.e);
  if (b.n < MAX_RAY) img(sx, 2 * ylo - sy, sz, room.boxMat.n);
  if (b.s < MAX_RAY) img(sx, 2 * yhi - sy, sz, room.boxMat.s);
  if (Number.isFinite(b.up)) img(sx, sy, 2 * (lz + b.up * STEP_M) - sz, room.boxMat.up, 0.8);
  out.sort((p, q) => q.gain - p.gain);
  return out.slice(0, most);
}

/** The box of a typical place of each kind (metres; height Infinity: open sky), its walls' and floor's material. */
const PRESET_BOX: Readonly<Record<RoomType, { w: number; l: number; h: number; mat: AcousticMaterialId; floor: AcousticMaterialId }>> = {
  'small-room': { w: 4, l: 5, h: 2.7, mat: 'plaster', floor: 'wood' },
  room: { w: 7, l: 9, h: 3, mat: 'plaster', floor: 'tile' },
  hall: { w: 16, l: 24, h: 7, mat: 'stone', floor: 'stone' },
  warehouse: { w: 30, l: 45, h: 10, mat: 'concrete', floor: 'concrete' },
  hangar: { w: 45, l: 60, h: 16, mat: 'metal', floor: 'concrete' },
  industrial: { w: 18, l: 26, h: 8, mat: 'metal', floor: 'concrete' },
  corridor: { w: 3, l: 30, h: 3, mat: 'concrete', floor: 'concrete' },
  'long-hallway': { w: 3, l: 70, h: 3, mat: 'concrete', floor: 'tile' },
  stairwell: { w: 5, l: 6, h: 14, mat: 'concrete', floor: 'concrete' },
  tunnel: { w: 4, l: 50, h: 4, mat: 'rock', floor: 'dirt' },
  basement: { w: 8, l: 10, h: 2.5, mat: 'concrete', floor: 'concrete' },
  container: { w: 2.4, l: 6, h: 2.4, mat: 'metal', floor: 'metal' },
  courtyard: { w: 14, l: 18, h: Infinity, mat: 'brick', floor: 'stone' },
  outdoor: { w: 200, l: 200, h: Infinity, mat: 'brick', floor: 'grass' },
  underwater: { w: 8, l: 8, h: 4, mat: 'concrete', floor: 'concrete' },
};

/**
 * A typical place of a kind, as if the player stood in it (the editor's "listen in" previews): its reverb, early
 * reflections and echoes.
 */
export function presetRoom(type: RoomType): RoomInfo {
  const p = ROOM_PRESETS[type];
  const b = PRESET_BOX[type];
  const outdoor = type === 'outdoor' || type === 'courtyard';
  const W = b.w / CELL_M;
  const L = b.l / CELL_M;
  // The listener a third of the way along, in the middle of the width.
  const lx = L * 0.3;
  const ly = W / 2;
  const open = type === 'outdoor';
  const dist = new Float64Array(RAYS);
  const mats: (AcousticMaterialId | null)[] = [];
  for (let i = 0; i < RAYS; i++) {
    const a = (i / RAYS) * Math.PI * 2;
    const dx = Math.cos(a);
    const dy = Math.sin(a);
    const tx = dx > 1e-9 ? (L - lx) / dx : dx < -1e-9 ? -lx / dx : Infinity;
    const ty = dy > 1e-9 ? (W - ly) / dy : dy < -1e-9 ? -ly / dy : Infinity;
    const d = Math.min(tx, ty);
    const none = open || d >= MAX_RAY;
    dist[i] = none ? MAX_RAY : Math.max(0.3, d);
    mats.push(none ? null : b.mat);
  }
  const edge = (d: number) => (open ? MAX_RAY : Math.min(MAX_RAY, d));
  const ear = 1.65;
  const box = { w: edge(lx), e: edge(L - lx), n: edge(ly), s: edge(W - ly), up: Number.isFinite(b.h) ? (b.h - ear) / STEP_M : Infinity, down: ear / STEP_M };
  const ceil = Number.isFinite(b.h) ? b.mat : null;
  const boxMat = { w: b.mat, e: b.mat, n: b.mat, s: b.mat, up: ceil, down: b.floor };
  const kind: AcousticRoom = type === 'underwater' ? 'room' : type;
  return {
    ...neutralRoom(),
    type,
    outdoor,
    width: Math.min(b.w, b.l),
    length: Math.max(b.w, b.l),
    height: b.h,
    area: b.w * b.l,
    volume: b.w * b.l * (Number.isFinite(b.h) ? b.h : 30),
    rt60: p.rt60,
    hfRatio: p.hfRatio,
    lfRatio: p.lfRatio,
    diffusion: p.diffusion,
    preDelay: p.preDelay,
    wetDb: p.wetDb,
    absorption: MATERIALS[b.mat].absorb,
    material: b.mat,
    floor: b.floor,
    ceiling: ceil,
    enclosure: open ? 0 : 1,
    multiFloor: type === 'stairwell',
    below: type === 'basement' || type === 'tunnel',
    early: type === 'underwater' ? [] : earlyTaps(box, boxMat),
    echoes: type === 'underwater' ? [] : echoTaps(dist, mats, kind, outdoor),
    box,
    boxMat,
  };
}
