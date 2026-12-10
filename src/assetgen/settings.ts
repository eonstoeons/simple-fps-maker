/**
 * Asset Studio generation settings, and the themed packs (mode 3) with their shared style guides.
 */
import type { OutputKind } from './taxonomy';

export type ArtStyle = 'pixel' | 'hand-painted' | 'realistic' | 'retro-3d' | 'low-poly' | 'cel' | 'illustrated';
export type Era = '8-bit' | '16-bit' | '32-bit' | '1990s' | 'modern';
export type Perspective = 'front' | 'side' | 'top-down' | 'first-person' | 'isometric';
export type Lighting = 'neutral' | 'dramatic' | 'dark' | 'ambient' | 'emissive';
export type Condition = 'new' | 'worn' | 'damaged' | 'destroyed' | 'weathered';
export type Overlay = 'rust' | 'dirt' | 'blood' | 'moss' | 'cracks' | 'scorch' | 'slime' | 'water-stains';
export type OutputFormat = 'png' | 'frames' | 'sheet' | 'atlas';

export const ART_STYLES: { id: ArtStyle; name: string }[] = [
  { id: 'pixel', name: 'Pixel art' },
  { id: 'hand-painted', name: 'Hand-painted' },
  { id: 'realistic', name: 'Realistic' },
  { id: 'retro-3d', name: 'Retro 3D' },
  { id: 'low-poly', name: 'Low-poly' },
  { id: 'cel', name: 'Cel-shaded' },
  { id: 'illustrated', name: 'Illustrated' },
];
export const ERAS: { id: Era; name: string }[] = [
  { id: '8-bit', name: '8-bit' },
  { id: '16-bit', name: '16-bit' },
  { id: '32-bit', name: '32-bit' },
  { id: '1990s', name: '1990s FPS' },
  { id: 'modern', name: 'Modern' },
];
export const SIZES = [32, 64, 128, 256, 512] as const;
export const PERSPECTIVES: { id: Perspective; name: string }[] = [
  { id: 'front', name: 'Front' },
  { id: 'side', name: 'Side' },
  { id: 'top-down', name: 'Top-down' },
  { id: 'first-person', name: 'First-person' },
  { id: 'isometric', name: 'Isometric' },
];
export const LIGHTINGS: { id: Lighting; name: string }[] = [
  { id: 'neutral', name: 'Neutral' },
  { id: 'dramatic', name: 'Dramatic' },
  { id: 'dark', name: 'Dark' },
  { id: 'ambient', name: 'Ambient' },
  { id: 'emissive', name: 'Glowing' },
];
export const CONDITIONS: { id: Condition; name: string }[] = [
  { id: 'new', name: 'New' },
  { id: 'worn', name: 'Worn' },
  { id: 'damaged', name: 'Damaged' },
  { id: 'destroyed', name: 'Destroyed' },
  { id: 'weathered', name: 'Weathered' },
];
export const OVERLAYS: { id: Overlay; name: string }[] = [
  { id: 'rust', name: 'Rust' },
  { id: 'dirt', name: 'Dirt' },
  { id: 'blood', name: 'Blood' },
  { id: 'moss', name: 'Moss' },
  { id: 'cracks', name: 'Cracks' },
  { id: 'scorch', name: 'Scorch marks' },
  { id: 'slime', name: 'Slime' },
  { id: 'water-stains', name: 'Water stains' },
];
export const VARIATION_COUNTS = [1, 4, 8, 16] as const;

/** Named colour sets (the palette control's presets). */
export const PALETTES: { id: string; name: string; colors: string[] }[] = [
  { id: 'none', name: 'Free colour', colors: [] },
  {
    id: 'rust-belt',
    name: 'Rust and concrete',
    colors: ['#1a1714', '#3b332b', '#5e5144', '#857261', '#a8927a', '#6b3a1f', '#9a5527', '#c47a3a', '#4a4f4c', '#78807a'],
  },
  {
    id: 'hospital',
    name: 'Hospital green',
    colors: ['#141a18', '#2b3a35', '#4c6a60', '#7fa597', '#b8d2c6', '#e3eee8', '#6e1a1a', '#a62b2b', '#5a5a50', '#9c9b8a'],
  },
  { id: 'hell', name: 'Hellfire', colors: ['#0d0503', '#2b0b05', '#55150a', '#87210c', '#c0390f', '#e8701a', '#ffb43c', '#3a2a22', '#5e4436', '#8a6a52'] },
  { id: 'alien', name: 'Alien lab', colors: ['#060a0c', '#10232a', '#1d4048', '#2f6c6e', '#4ea79a', '#8fe0c2', '#2a1838', '#553070', '#9a5ac0', '#d8b0ff'] },
  {
    id: 'dungeon',
    name: 'Dungeon stone',
    colors: ['#0f0e0c', '#25221d', '#3d3830', '#5a5246', '#7d7262', '#a39783', '#2e3a1d', '#4d6130', '#7a3b12', '#c07a2a'],
  },
  {
    id: 'space',
    name: 'Space station',
    colors: ['#07080c', '#161a24', '#2a3142', '#46506a', '#6f7c98', '#a9b6cc', '#e2e9f2', '#1c6dd0', '#f2a516', '#d23c3c'],
  },
  {
    id: 'wasteland',
    name: 'Wasteland',
    colors: ['#16120d', '#33291d', '#574530', '#7f6644', '#a88a5c', '#cdb383', '#4a4a3a', '#6f6c52', '#8a2f1d', '#c2b9a0'],
  },
  { id: 'gameboy', name: '4 greens (handheld)', colors: ['#0f380f', '#306230', '#8bac0f', '#9bbc0f'] },
];

export interface GenSettings {
  style: ArtStyle;
  era: Era;
  /** Size in pixels (the long side); custom sizes 16–512. */
  size: number;
  perspective: Perspective;
  background: 'transparent' | 'solid';
  backgroundColor: string;
  /** Variations per asset. */
  variations: number;
  /** Palette preset id ('none': free colour), or the colours Style Lock took from references. */
  palette: string;
  paletteColors: string[];
  lighting: Lighting;
  condition: Condition;
  overlays: Overlay[];
  /** -1 … 1. */
  brightness: number;
  /** '#rrggbb' or '' (none). */
  tint: string;
  output: OutputFormat;
  /** Textures: tile with no seam. */
  seamless: boolean;
  /** Sprites seen from several sides: 1, 4, 8 or 16. */
  directions: 1 | 4 | 8 | 16;
  /** Animated sprites: frames per animation. */
  frames: number;
  /** Things to keep out (sent to an image provider as its negative prompt). */
  negative: string;
  /**
   * Objects made by the built-in object generator: how they move (2026-12-10). 'auto' as the words say ("a crate
   * opening", "a spinning fan"); otherwise still, or one of the moves, whatever the words.
   */
  motion: ObjectMotion;
}

export type ObjectMotion = 'auto' | 'none' | 'open' | 'spin' | 'flicker' | 'explode';
export const OBJECT_MOTIONS: { id: ObjectMotion; name: string }[] = [
  { id: 'auto', name: 'As the words say' },
  { id: 'none', name: 'Still' },
  { id: 'open', name: 'Opens and closes (doors, lids, cabinets)' },
  { id: 'spin', name: 'Spins (fans, pickups, wheels)' },
  { id: 'flicker', name: 'Flickers (lights, screens, signs)' },
  { id: 'explode', name: 'Breaks apart (barrels, crates)' },
];

export function defaultSettings(): GenSettings {
  return {
    style: 'pixel',
    era: '1990s',
    size: 64,
    perspective: 'front',
    background: 'transparent',
    backgroundColor: '#000000',
    variations: 1,
    palette: 'none',
    paletteColors: [],
    lighting: 'neutral',
    condition: 'worn',
    overlays: [],
    brightness: 0,
    tint: '',
    output: 'png',
    seamless: true,
    directions: 1,
    frames: 6,
    negative: '',
    motion: 'auto',
  };
}

/** Keep only valid values (settings kept on this computer or in a collection may be old or damaged). */
export function normalizeSettings(raw: unknown): GenSettings {
  const d = defaultSettings();
  if (!raw || typeof raw !== 'object') return d;
  const r = raw as Partial<GenSettings>;
  const pick = <T extends string>(v: unknown, list: { id: T }[], fb: T): T => (list.some((x) => x.id === v) ? (v as T) : fb);
  const num = (v: unknown, lo: number, hi: number, fb: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fb);
  const hex = (v: unknown) => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : '');
  return {
    style: pick(r.style, ART_STYLES, d.style),
    era: pick(r.era, ERAS, d.era),
    size: Math.round(num(r.size, 16, 512, d.size)),
    perspective: pick(r.perspective, PERSPECTIVES, d.perspective),
    background: r.background === 'solid' ? 'solid' : 'transparent',
    backgroundColor: hex(r.backgroundColor) || d.backgroundColor,
    variations: Math.round(num(r.variations, 1, 32, d.variations)),
    palette: typeof r.palette === 'string' && (r.palette === 'locked' || PALETTES.some((p) => p.id === r.palette)) ? r.palette : d.palette,
    paletteColors: Array.isArray(r.paletteColors) ? r.paletteColors.map(hex).filter(Boolean).slice(0, 64) : [],
    lighting: pick(r.lighting, LIGHTINGS, d.lighting),
    condition: pick(r.condition, CONDITIONS, d.condition),
    overlays: Array.isArray(r.overlays) ? (r.overlays.filter((o) => OVERLAYS.some((x) => x.id === o)) as Overlay[]) : [],
    brightness: num(r.brightness, -1, 1, 0),
    tint: hex(r.tint),
    output: (['png', 'frames', 'sheet', 'atlas'] as const).includes(r.output as OutputFormat) ? (r.output as OutputFormat) : d.output,
    seamless: r.seamless !== false,
    directions: ([1, 4, 8, 16] as const).includes(r.directions as 1) ? (r.directions as 1 | 4 | 8 | 16) : 1,
    frames: Math.round(num(r.frames, 1, 32, d.frames)),
    negative: typeof r.negative === 'string' ? r.negative.slice(0, 500) : '',
    motion: pick(r.motion, OBJECT_MOTIONS, d.motion),
  };
}

/** The colours a generation is held to: Style Lock's, else the preset's, else none. */
export function paletteOf(s: GenSettings): string[] {
  if (s.paletteColors.length) return s.paletteColors;
  return PALETTES.find((p) => p.id === s.palette)?.colors ?? [];
}

// ---------------------------------------------------------------- themed packs (mode 3)

export interface ThemePick {
  /** Taxonomy item id. */
  item: string;
  count: number;
  /** Words for the generator: a material, an effect, a sign's text… */
  words?: string;
}

export interface Theme {
  id: string;
  name: string;
  keywords: string[];
  /** The shared style guide. */
  settings: Partial<GenSettings>;
  picks: ThemePick[];
}

const S = (item: string, count: number, words?: string): ThemePick => ({ item, count, ...(words ? { words } : {}) });

export const THEMES: Theme[] = [
  {
    id: 'hospital',
    name: 'Abandoned hospital',
    keywords: ['hospital', 'asylum', 'clinic', 'ward', 'sanatorium', 'medical'],
    settings: { palette: 'hospital', condition: 'weathered', overlays: ['dirt', 'blood', 'water-stains'], lighting: 'dark' },
    picks: [
      S('I/tiles', 3, 'hospital tiles'),
      S('E/floor-tiles', 2, 'floor tiles'),
      S('E/ceiling-tiles', 2, 'ceiling tiles'),
      S('E/concrete', 1, 'concrete'),
      S('H/door', 2, 'door'),
      S('G/blood', 3, 'blood'),
      S('G/warning', 2, 'BIOHAZARD'),
      S('M/room-number', 3),
      S('M/direction', 2, 'EXIT'),
      S('F/bed', 2),
      S('F/medical', 1),
      S('D/medkit', 2),
      S('G/crack', 2),
      S('O/night', 1),
    ],
  },
  {
    id: 'military-base',
    name: 'Underground military base',
    keywords: ['military base', 'army base', 'military', 'underground base', 'installation', 'barracks', 'research facility', 'facility'],
    settings: { palette: 'rust-belt', condition: 'worn', overlays: ['dirt', 'rust'], lighting: 'dramatic' },
    picks: [
      S('E/military', 3, 'concrete panels'),
      S('E/industrial', 2, 'diamond plate'),
      S('E/ceiling-tiles', 1, 'metal ceiling'),
      S('E/trim', 1, 'hazard stripes'),
      S('H/security', 2, 'security door'),
      S('H/blast', 1, 'blast door'),
      S('F/crate', 3),
      S('F/barrel', 2),
      S('M/military', 2, 'AREA 7'),
      S('M/warning', 2, 'RESTRICTED'),
      S('D/ammo-box', 3),
      S('D/keycard', 2),
      S('K/muzzle', 1),
      S('K/explosion', 1),
    ],
  },
  {
    id: 'factory',
    name: 'Industrial factory',
    keywords: ['factory', 'industrial', 'plant', 'refinery', 'foundry', 'warehouse', 'mill'],
    settings: { palette: 'rust-belt', condition: 'weathered', overlays: ['rust', 'dirt'], lighting: 'dramatic' },
    picks: [
      S('I/rust', 3, 'rusted metal'),
      S('E/industrial', 2, 'diamond plate'),
      S('N/conveyor', 1, 'conveyor'),
      S('E/platform', 1, 'grate'),
      S('F/pipe', 2),
      S('F/machine', 2),
      S('F/barrel', 3),
      S('F/crate', 2),
      S('M/warning', 2, 'DANGER'),
      S('K/steam', 1),
      S('K/sparks', 1),
      S('H/switch', 2),
    ],
  },
  {
    id: 'alien-facility',
    name: 'Alien research facility',
    keywords: ['alien', 'xeno', 'extraterrestrial', 'hive', 'mothership'],
    settings: { palette: 'alien', condition: 'worn', overlays: ['slime'], lighting: 'emissive' },
    picks: [
      S('I/alien', 3, 'alien hex'),
      S('I/flesh', 2, 'organic flesh'),
      S('E/wall-panels', 2, 'tech panel'),
      S('E/lab', 1, 'lab tiles'),
      S('H/sliding', 2, 'sliding door'),
      S('K/portal', 1),
      S('K/glow', 2),
      S('K/beam', 1),
      S('G/growth', 2),
      S('G/hazard', 1),
      S('O/nebula', 1),
      S('F/lab-equipment', 2),
    ],
  },
  {
    id: 'dungeon',
    name: 'Medieval dungeon',
    keywords: ['dungeon', 'castle', 'medieval', 'crypt', 'catacomb', 'keep', 'tomb'],
    settings: { palette: 'dungeon', condition: 'weathered', overlays: ['moss', 'cracks'], lighting: 'dark', era: '16-bit' },
    picks: [
      S('E/stone', 3, 'stone blocks'),
      S('I/stone', 2, 'cobblestone'),
      S('I/wood', 2, 'wood planks'),
      S('H/wooden', 2, 'wooden door'),
      S('H/gate', 1, 'bars'),
      S('G/bones', 2),
      S('G/cobweb', 2),
      S('G/chain', 2),
      S('K/fire', 2),
      S('O/light', 2, 'torch'),
      S('D/key', 2),
      S('D/collectible', 2),
    ],
  },
  {
    id: 'space-station',
    name: 'Futuristic space station',
    keywords: ['space station', 'spaceship', 'starship', 'orbital', 'space', 'sci-fi', 'scifi', 'futuristic'],
    settings: { palette: 'space', condition: 'new', overlays: [], lighting: 'emissive' },
    picks: [
      S('E/wall-panels', 3, 'tech panel'),
      S('E/metal', 2, 'metal plate'),
      S('O/glow-panel', 2, 'light panel'),
      S('E/platform', 1, 'grate'),
      S('E/trim', 1, 'hazard stripes'),
      S('H/sliding', 3, 'sliding door'),
      S('M/screen', 2),
      S('M/facility', 2, 'DECK 3'),
      S('O/space', 1),
      S('K/beam', 1),
      S('D/battery', 2),
      S('F/server', 2),
    ],
  },
  {
    id: 'wasteland',
    name: 'Post-apocalyptic city',
    keywords: ['post-apocalyptic', 'apocalypse', 'ruined city', 'wasteland', 'ruins', 'fallout', 'nuclear'],
    settings: { palette: 'wasteland', condition: 'destroyed', overlays: ['dirt', 'scorch', 'cracks'], lighting: 'ambient' },
    picks: [
      S('I/asphalt', 2, 'asphalt'),
      S('E/exterior-wall', 3, 'brick'),
      S('I/concrete', 2, 'concrete'),
      S('I/sand', 1, 'sand'),
      S('G/graffiti', 3),
      S('G/debris', 3),
      S('G/scorch', 2),
      S('F/barrel', 2),
      S('M/warning', 2, 'RADIATION'),
      S('K/fire', 1),
      S('K/smoke', 1),
      S('O/sunset', 1),
    ],
  },
  {
    id: 'lab',
    name: 'Underground laboratory',
    keywords: ['laboratory', 'lab', 'research', 'experiment', 'biolab', 'testing'],
    settings: { palette: 'hospital', condition: 'worn', overlays: ['slime', 'blood'], lighting: 'dark' },
    picks: [
      S('E/lab', 3, 'hospital tiles'),
      S('I/tiles', 2, 'floor tiles'),
      S('E/wall-panels', 2, 'tech panel'),
      S('O/glow-panel', 1, 'light panel'),
      S('H/security', 2, 'security door'),
      S('F/lab-equipment', 3),
      S('F/computer', 2),
      S('G/warning', 3, 'BIOHAZARD'),
      S('G/blood', 2),
      S('K/poison', 1),
      S('D/keycard', 2),
      S('D/document', 2),
    ],
  },
  {
    id: 'mansion',
    name: 'Haunted mansion',
    keywords: ['mansion', 'haunted', 'manor', 'gothic', 'victorian', 'house'],
    settings: { palette: 'dungeon', condition: 'weathered', overlays: ['dirt', 'water-stains', 'cracks'], lighting: 'dark' },
    picks: [
      S('I/wood', 3, 'wood planks'),
      S('I/carpet', 2, 'carpet'),
      S('I/fabric', 2, 'wallpaper fabric'),
      S('I/marble', 1, 'marble'),
      S('H/wooden', 2, 'wooden door'),
      S('G/cobweb', 3),
      S('G/blood', 2),
      S('G/poster', 2, 'portrait'),
      S('O/light', 2, 'candle'),
      S('K/fog', 1),
      S('O/night', 1),
      S('D/key', 2),
    ],
  },
  {
    id: 'bunker',
    name: 'Military bunker',
    keywords: ['bunker', 'shelter', 'vault', 'silo', 'fallout shelter'],
    settings: { palette: 'rust-belt', condition: 'worn', overlays: ['dirt', 'rust', 'cracks'], lighting: 'dark' },
    picks: [
      S('E/concrete', 3, 'concrete'),
      S('E/military', 2, 'concrete panels'),
      S('E/industrial', 1, 'diamond plate'),
      S('H/blast', 2, 'blast door'),
      S('F/locker', 2),
      S('F/crate', 2),
      S('F/electrical', 2),
      S('M/military', 2, 'BUNKER 2'),
      S('M/warning', 1, 'AUTHORISED PERSONNEL ONLY'),
      S('D/ammo-box', 2),
      S('D/medkit', 1),
      S('O/light', 1, 'cage lamp'),
    ],
  },
];

/** Which output a mode-3 pack lists first (textures, then sprites…), for a tidy folder structure. */
export const FOLDER_OF: Record<OutputKind, string> = {
  texture: 'Textures',
  sky: 'Skies',
  sprite: 'Sprites',
  enemy: 'Enemies',
  weapon: 'Weapons',
  hud: 'HUD',
};
