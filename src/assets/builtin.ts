/**
 * Built-in asset library, all original and made by this project's own scripts
 * (see ASSET_LICENSES.md): 64×64 textures from tools/art/textures.py, and
 * weapons, pickups and effects from tools/art/models.py and sprites.py.
 * Vite inlines each PNG; a build inlines it as lossless WebP when that is smaller
 * (tools/vite-webp.mjs), so a picture's url may be either. Load it as a picture
 * (an <img>, createImageBitmap), never as PNG bytes.
 */
import manifest from './builtin/textures/textures.json';
import spriteManifest from './builtin/sprites/sprites.json';
import weaponManifest from './builtin/weapons/weapons.json';
import { OPEN, SKY } from '../project/types';
import { creatureThumbCell, getCreature, getProp } from './library';
import { PACK_AMMO, PACK_WEAPON_LIST, getPackWeapon, onProjectWeapons } from './weaponPacks';

export type TextureCategory = 'wall' | 'door' | 'floor' | 'ceiling' | 'trim' | 'sky';

export interface TextureInfo {
  id: string;
  name: string;
  category: TextureCategory;
  /** Average colour, used when the map is zoomed far out. */
  avg: string;
  /** Image URL (a data: URL in builds). Empty for the special sky entry. */
  url: string;
  builtin: true;
  /** Theme packs the texture belongs to (industrial, military, scifi, horror, urban, nature, classic). */
  packs?: string[];
  /** Lowercase search words (material, colour). */
  tags?: string[];
}

const urls = import.meta.glob('./builtin/textures/*.png', {
  eager: true,
  query: '?url',
  import: 'default',
}) as Record<string, string>;

export const BUILTIN_TEXTURES: readonly TextureInfo[] = (
  manifest as { id: string; name: string; category: TextureCategory; avg: string; packs?: string[]; tags?: string[] }[]
).map((t) => ({
  ...t,
  url: urls[`./builtin/textures/${t.id}.png`] ?? '',
  builtin: true as const,
}));

/** The "sky" ceiling choice: not a picture, it shows the level's sky. */
export const SKY_TEXTURE: TextureInfo = {
  id: SKY,
  name: 'Open Sky',
  category: 'sky',
  avg: '#27344a',
  url: '',
  builtin: true,
};

/** The "opening" floor choice: no floor, a hole down to the floor below. */
export const OPEN_TEXTURE: TextureInfo = {
  id: OPEN,
  name: 'Opening (hole)',
  category: 'floor',
  avg: '#050607',
  url: '',
  builtin: true,
};

const byId = new Map<string, TextureInfo>([...BUILTIN_TEXTURES, SKY_TEXTURE, OPEN_TEXTURE].map((t) => [t.id, t]));

export function getTexture(id: string): TextureInfo | undefined {
  return byId.get(id);
}

/** Ids of the open project's own textures (pixel art), which count as existing too. */
const projectTextures = new Set<string>();

/** Tell the asset index which textures the open project has made. Returns true if the list changed. */
export function setProjectTextures(ids: Iterable<string>): boolean {
  const next = new Set(ids);
  if (next.size === projectTextures.size && [...next].every((id) => projectTextures.has(id))) return false;
  projectTextures.clear();
  for (const id of next) projectTextures.add(id);
  return true;
}

export function textureExists(id: string): boolean {
  return byId.has(id) || projectTextures.has(id);
}

/** Textures offered for each painting job, best matches first. */
export function texturesFor(use: 'wall' | 'floor' | 'ceiling' | 'door' | 'step'): TextureInfo[] {
  const all = BUILTIN_TEXTURES;
  switch (use) {
    case 'wall':
      return [...all.filter((t) => t.category === 'wall'), ...all.filter((t) => t.category === 'trim' || t.category === 'door')];
    case 'floor':
      return [...all.filter((t) => t.category === 'floor'), OPEN_TEXTURE];
    case 'ceiling':
      return [SKY_TEXTURE, ...all.filter((t) => t.category === 'ceiling')];
    case 'door':
      return all.filter((t) => t.category === 'door');
    case 'step':
      return [...all.filter((t) => t.category === 'trim'), ...all.filter((t) => t.category === 'wall')];
  }
}

// ---------------------------------------------------------------- sprites and weapons
// Original art made by tools/art/models.py (Blender, shapes built in code) and
// tools/art/sprites.py (pixel-art finishing and painted effects).

export type SpriteKind = 'pickup' | 'effect' | 'wall' | 'enemy' | 'floor' | 'decoration' | 'document' | 'artifact' | 'terminal' | 'object';

export interface SpriteInfo {
  id: string;
  name: string;
  kind: SpriteKind;
  url: string;
  /** The visible part of the 64 × 64 picture: x, y, width, height. */
  box: [number, number, number, number];
  /** Decorations: players cannot walk through it (the default when placed). */
  solid?: boolean;
  /** Decorations drawn smaller or bigger than a wall is tall (map units; 1 when absent). */
  units?: number;
  /** Lamps and other lights: they light what is round them (colour, reach in map cells, strength 0 to 3). */
  glow?: SpriteGlow;
  /** Asset packs it belongs to (industrial, military, scifi, horror...) and words to find it by. */
  packs?: string[];
  tags?: string[];
}

export interface SpriteGlow {
  color: string;
  radius: number;
  strength: number;
}

const spriteUrls = import.meta.glob('./builtin/sprites/*.png', {
  eager: true,
  query: '?url',
  import: 'default',
}) as Record<string, string>;

/** 64 × 64 world sprites: pickups and effects. */
export const BUILTIN_SPRITES: readonly SpriteInfo[] = Object.entries(
  spriteManifest.sprites as Record<
    string,
    { name: string; kind: SpriteKind; box?: number[]; solid?: boolean; units?: number; glow?: SpriteGlow; packs?: string[]; tags?: string[] }
  >,
).map(([id, s]) => ({
  id,
  name: s.name,
  kind: s.kind,
  ...(s.kind === 'decoration' || s.kind === 'terminal' ? { solid: s.solid === true } : {}),
  ...(s.glow ? { glow: s.glow } : {}),
  ...(s.kind === 'decoration' && typeof s.units === 'number' && s.units !== 1 ? { units: s.units } : {}),
  ...(s.packs ? { packs: s.packs } : {}),
  ...(s.tags ? { tags: s.tags } : {}),
  url: spriteUrls[`./builtin/sprites/${id}.png`] ?? '',
  box: (s.box?.length === 4 ? s.box : [0, 0, 64, 64]) as [number, number, number, number],
}));

/** Built-in decorations (barrels, crates, lamps…): one map unit across, standing on the floor. */
export const BUILTIN_DECORATIONS: readonly SpriteInfo[] = BUILTIN_SPRITES.filter((s) => s.kind === 'decoration');

/** What a newly placed decoration starts with: its picture, and solid if a built-in one (or a library prop) usually is. */
export function decorationProps(art: string): Record<string, string | boolean> {
  return BUILTIN_DECORATIONS.some((s) => s.id === art && s.solid) || getProp(art)?.solid ? { art, solid: true } : { art };
}

/** How wide and tall a 64 × 64 sprite stands in the world, in map units. */
export const SPRITE_UNITS: number = spriteManifest.unitsPerCanvas;

const spriteById = new Map(BUILTIN_SPRITES.map((s) => [s.id, s]));
const librarySprites = new Map<string, SpriteInfo | null>();
/**
 * A built-in sprite by id. Library creatures (enemy_<creature id>) and props (<prop id>) are
 * found too: their url is the whole sheet and `box` is the part to show (a creature's front
 * standing picture, a prop's front view). Their pictures are not loaded until something asks.
 */
export function getSprite(id: string): SpriteInfo | undefined {
  const s = spriteById.get(id);
  if (s) return s;
  let lib = librarySprites.get(id);
  if (lib === undefined) {
    lib = null;
    const c = id.startsWith('enemy_') ? getCreature(id.slice(6)) : undefined;
    const p = c ? undefined : getProp(id);
    const pick = c || p ? undefined : packPickup(id);
    if (pick) lib = pick;
    else if (c) {
      const cell = creatureThumbCell(c);
      lib = { id, name: c.name, kind: 'enemy', url: c.url, box: [cell.x, cell.y, cell.size, cell.size], packs: c.packs, tags: c.tags };
    } else if (p) {
      const size = 64 * p.tiles;
      lib = {
        id,
        name: p.name,
        kind: 'decoration',
        url: p.url,
        box: [0, 0, size, size],
        solid: p.solid,
        ...(p.size !== 1 ? { units: p.size } : {}),
        ...(p.light ? { glow: { color: p.light.color, radius: p.light.radius, strength: 1.5 } } : {}),
        packs: p.packs,
        tags: p.tags,
      };
    }
    librarySprites.set(id, lib);
  }
  return lib ?? undefined;
}

/** A weapon library pickup's picture (weapon_<pack weapon id>, a pack's ammo_… or a thrown weapon's own ammunition). */
function packPickup(id: string): SpriteInfo | undefined {
  const w = id.startsWith('weapon_') ? getPackWeapon(id.slice(7)) : undefined;
  if (w) return { id, name: w.name, kind: 'pickup', url: w.pickupUrl, box: [0, 0, 64, 64], packs: w.packs, tags: w.tags };
  const a = PACK_AMMO.get(id);
  if (a) return { id, name: a.name, kind: 'pickup', url: a.url, box: [0, 0, 64, 64], tags: a.tags };
  // A thrown weapon's own ammunition (ammo_rocks…): its ammunition picture (the blowgun's darts), or the first such weapon's.
  if (id.startsWith('ammo_')) {
    const users = PACK_WEAPON_LIST.filter((x) => x.ammo === id.slice(5));
    const t = users.find((x) => x.ammoPickupUrl) ?? users[0];
    return t ? { id, name: t.name, kind: 'pickup', url: t.ammoPickupUrl ?? t.pickupUrl, box: [0, 0, 64, 64] } : undefined;
  }
  // What a thrown weapon throws: thrown_<id>_0… in flight, thrown_<id>_rest on the floor, thrown_<id>_stuck in a wall.
  const m = /^thrown_(.+)_(\d+|rest|stuck)$/.exec(id);
  const pr = m ? getPackWeapon(m[1])?.projectile : undefined;
  const url = pr && m ? (m[2] === 'rest' ? pr.rest : m[2] === 'stuck' ? pr.stuck : pr.flying[Number(m[2])]) : undefined;
  return url ? { id, name: id, kind: 'effect', url, box: [0, 0, 64, 64] } : undefined;
}

/** Every world picture (pickup, what it throws) one pack weapon needs, as sprite ids. */
export function packWeaponSprites(id: string): string[] {
  const w = getPackWeapon(id);
  if (!w) return [];
  const pr = w.projectile;
  return [
    `weapon_${id}`,
    ...(w.ammo ? [`ammo_${w.ammo}`] : []),
    ...(pr ? [...pr.flying.map((_, i) => `thrown_${id}_${i}`), ...(pr.rest ? [`thrown_${id}_rest`] : []), ...(pr.stuck ? [`thrown_${id}_stuck`] : [])] : []),
  ];
}

/** One picture of a first-person weapon, placed on a 640 × 400 screen. */
export interface WeaponFrame {
  url: string;
  x: number;
  y: number;
  w: number;
  h: number;
  muzzle: [number, number];
  /** Aim pictures: the screen point where the sights line up (drawn on the crosshair). */
  aim?: [number, number];
}

const enemyUrls = import.meta.glob('./builtin/enemies/*.png', {
  eager: true,
  query: '?url',
  import: 'default',
}) as Record<string, string>;

/** URL of an enemy's sprite sheet (see src/runtime/enemies.ts for the layout). */
export function enemySheetUrl(file: string): string {
  return enemyUrls[`./builtin/enemies/${file}`] ?? '';
}

const weaponUrls = import.meta.glob('./builtin/weapons/*.png', {
  eager: true,
  query: '?url',
  import: 'default',
}) as Record<string, string>;

/** Size of the screen the weapon pictures were drawn for. */
export const VIEW_BASE = { w: weaponManifest.base[0], h: weaponManifest.base[1] };

/** First-person pictures for each weapon: idle, fire1, fire2 (and fire3). */
export const WEAPON_FRAMES: Record<string, Record<string, WeaponFrame>> = Object.fromEntries(
  Object.entries(
    weaponManifest.weapons as Record<string, Record<string, { file: string; x: number; y: number; w: number; h: number; muzzle: number[]; aim?: number[] }>>,
  ).map(([weapon, frames]) => [
    weapon,
    Object.fromEntries(
      Object.entries(frames).map(([frame, f]) => [
        frame,
        {
          url: weaponUrls[`./builtin/weapons/${f.file}`] ?? '',
          x: f.x,
          y: f.y,
          w: f.w,
          h: f.h,
          muzzle: [f.muzzle[0], f.muzzle[1]] as [number, number],
          ...(f.aim?.length === 2 ? { aim: [f.aim[0], f.aim[1]] as [number, number] } : {}),
        },
      ]),
    ),
  ]),
);
// The weapon library's weapons (src/assets/weaponPacks.ts): their pictures are placed the same way, with the same hands.
for (const w of PACK_WEAPON_LIST) WEAPON_FRAMES[w.id] = w.frames;
// The open project's Weapon Studio weapons: their own pictures, or (none drawn yet) their base's.
onProjectWeapons((now, gone) => {
  for (const id of gone) {
    delete WEAPON_FRAMES[id];
    librarySprites.delete(`weapon_${id}`);
  }
  for (const w of now) {
    WEAPON_FRAMES[w.id] = w.studio?.ownFrames === false ? (WEAPON_FRAMES[w.base] ?? {}) : w.frames;
    librarySprites.delete(`weapon_${w.id}`);
  }
});

/** How tall a decoration stands when its size is not set: a built-in picture's own size, otherwise 1 map cell. */
export function decorationSize(art: string): number {
  return spriteById.get(art)?.units ?? getProp(art)?.size ?? 1;
}
