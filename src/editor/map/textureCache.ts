/**
 * Loaded texture images for the 2D map view and texture previews.
 */
import { BUILTIN_SPRITES, BUILTIN_TEXTURES, getSprite, getTexture } from '../../assets/builtin';
import { SKY } from '../../project/types';

type Source = HTMLImageElement | HTMLCanvasElement;

function makeCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

/** Magenta-and-black checkerboard for textures that cannot be found. */
function missingTexture(): HTMLCanvasElement {
  const c = makeCanvas(16, 16);
  const g = c.getContext('2d')!;
  for (let y = 0; y < 4; y++)
    for (let x = 0; x < 4; x++) {
      g.fillStyle = (x + y) % 2 ? '#111' : '#c0208a';
      g.fillRect(x * 4, y * 4, 4, 4);
    }
  return c;
}

/** A small night-sky tile used to mark open-sky cells on the map. */
function skyTile(): HTMLCanvasElement {
  const c = makeCanvas(32, 32);
  const g = c.getContext('2d')!;
  const grad = g.createLinearGradient(0, 0, 32, 32);
  grad.addColorStop(0, '#1a2740');
  grad.addColorStop(1, '#2c3d5c');
  g.fillStyle = grad;
  g.fillRect(0, 0, 32, 32);
  const stars = [
    [4, 6], [13, 3], [24, 9], [8, 18], [19, 15], [28, 22], [3, 27], [15, 26], [25, 30],
  ];
  for (const [x, y] of stars) {
    g.fillStyle = (x + y) % 3 ? '#c9d6f0' : '#7f93b8';
    g.fillRect(x, y, 1, 1);
  }
  return c;
}

export class TextureCache {
  private images = new Map<string, Source>();
  private pending = new Set<string>();
  private listeners = new Set<() => void>();
  readonly missing: HTMLCanvasElement;
  readonly sky: HTMLCanvasElement;

  constructor() {
    this.missing = missingTexture();
    this.sky = skyTile();
    this.images.set(SKY, this.sky);
    for (const t of BUILTIN_TEXTURES) this.load(t.id, t.url);
    for (const t of BUILTIN_SPRITES) this.load(t.id, t.url);
  }

  private load(id: string, url: string): void {
    if (!url || this.pending.has(id)) return;
    this.pending.add(id);
    const img = new Image();
    img.onload = () => {
      this.images.set(id, img);
      this.pending.delete(id);
      for (const fn of this.listeners) fn();
    };
    img.onerror = () => this.pending.delete(id);
    img.src = url;
  }

  /** The image for a texture id, the checkerboard if it is unknown, or null while still loading. */
  get(id: string): Source | null {
    const img = this.images.get(id);
    if (img) return img;
    if (this.pending.has(id)) return null;
    // A weapon library pickup (weapon_<id>, its ammunition): loaded the first time a map shows one.
    if (/^(weapon_|ammo_)/.test(id) && !this.tried.has(id)) {
      this.tried.add(id);
      const url = getSprite(id)?.url;
      if (url) {
        this.load(id, url);
        return null;
      }
    }
    return this.missing;
  }
  private tried = new Set<string>();

  avg(id: string): string {
    return getTexture(id)?.avg ?? this.customAvg.get(id) ?? '#c0208a';
  }

  private customAvg = new Map<string, string>();
  private custom = new Set<string>();

  /** The open project's own pictures (pixel art), by asset id. null: not loaded yet. */
  setCustom(id: string, img: HTMLCanvasElement | null, avg: string): void {
    const had = this.images.get(id);
    this.custom.add(id);
    if (img) {
      this.images.set(id, img);
      this.pending.delete(id);
      this.customAvg.set(id, avg);
    } else {
      this.images.delete(id);
      this.pending.add(id);
    }
    if (had !== (img ?? undefined)) for (const fn of this.listeners) fn();
  }

  /** Forget the project's pictures that are not in `keep`. */
  retainCustom(keep: Set<string>): void {
    let changed = false;
    for (const id of this.custom)
      if (!keep.has(id)) {
        this.custom.delete(id);
        this.images.delete(id);
        this.pending.delete(id);
        this.customAvg.delete(id);
        changed = true;
      }
    if (changed) for (const fn of this.listeners) fn();
  }

  get loading(): boolean {
    return this.pending.size > 0;
  }

  onChange(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
}

let shared: TextureCache | null = null;
export function textureCache(): TextureCache {
  if (!shared) shared = new TextureCache();
  return shared;
}
