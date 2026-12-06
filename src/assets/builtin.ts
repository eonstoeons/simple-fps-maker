/**
 * Built-in asset library. Textures are original 64×64 pixel art made by
 * tools/art/textures.py (see ASSET_LICENSES.md). Vite inlines each PNG.
 */
import manifest from './builtin/textures/textures.json';
import { OPEN, SKY } from '../project/types';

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
}

const urls = import.meta.glob('./builtin/textures/*.png', {
  eager: true,
  query: '?url',
  import: 'default',
}) as Record<string, string>;

export const BUILTIN_TEXTURES: readonly TextureInfo[] = (
  manifest as { id: string; name: string; category: TextureCategory; avg: string }[]
).map((t) => ({ ...t, url: urls[`./builtin/textures/${t.id}.png`] ?? '', builtin: true as const }));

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

export function textureExists(id: string): boolean {
  return byId.has(id);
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
