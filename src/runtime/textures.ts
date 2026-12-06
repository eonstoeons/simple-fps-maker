/** Loads the pictures the game needs: built-in textures, sprites, enemies and weapon pictures. */
import { BUILTIN_SPRITES, BUILTIN_TEXTURES, WEAPON_FRAMES, enemySheetUrl } from '../assets/builtin';
import type { EnemyId } from '../project/types';
import { DEFAULT_HANDS, handColors, paintHands, type HandSettings } from '../project/hands';
import { ENEMY_SHEETS } from './enemies';
import { TEX_SIZE } from './renderer';

export interface GameImage {
  id: string;
  source: TexImageSource;
  /** Part of the source to use (x, y, width, height); the whole picture when absent. */
  rect?: [number, number, number, number];
}

export function loadImage(url: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    if (!url) return resolve(null);
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

/** A standing lamp, drawn in code (original art), used to prove sprites work. */
function lampSprite(): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = TEX_SIZE;
  c.height = TEX_SIZE;
  const g = c.getContext('2d')!;
  g.fillStyle = '#2a2d31';
  g.fillRect(29, 18, 6, 42); // pole
  g.fillStyle = '#3b3f45';
  g.fillRect(30, 18, 2, 42);
  g.fillStyle = '#1d1f22';
  g.fillRect(22, 58, 20, 6); // base
  g.fillStyle = '#ffd27a';
  g.fillRect(24, 6, 16, 12); // lamp
  g.fillStyle = '#fff1c8';
  g.fillRect(27, 8, 10, 7);
  g.fillStyle = '#5a4a2a';
  g.fillRect(22, 4, 20, 3);
  return c;
}

/**
 * A picture made square for the world's texture array (which is square):
 * a tall or wide one is centred, standing on the bottom edge.
 */
export function fitSquare(img: GameImage): GameImage {
  const [w, h] = img.rect ? [img.rect[2], img.rect[3]] : [(img.source as { width: number }).width, (img.source as { height: number }).height];
  if (!w || !h || w === h) return img;
  const side = Math.max(w, h);
  const c = document.createElement('canvas');
  c.width = side;
  c.height = side;
  const g = c.getContext('2d')!;
  g.imageSmoothingEnabled = false;
  const [sx, sy] = img.rect ? [img.rect[0], img.rect[1]] : [0, 0];
  g.drawImage(img.source as CanvasImageSource, sx, sy, w, h, Math.floor((side - w) / 2), side - h, w, h);
  return { id: img.id, source: c };
}

/**
 * Textures and 64 × 64 sprites, for the world's texture array. `textures`: only
 * these built-in textures (the ones a map uses), so a graphics card that holds
 * only 256 pictures still has room for every enemy frame; all of them when absent.
 */
export async function loadGameImages(textures?: ReadonlySet<string>): Promise<GameImage[]> {
  const wanted = textures ? BUILTIN_TEXTURES.filter((t) => textures.has(t.id)) : BUILTIN_TEXTURES;
  const loaded = await Promise.all([...wanted, ...BUILTIN_SPRITES].map(async (t) => ({ id: t.id, img: await loadImage(t.url) })));
  const out: GameImage[] = [];
  for (const { id, img } of loaded) if (img) out.push({ id, source: img });
  out.push({ id: 'spr_lamp', source: lampSprite() });
  return out;
}

/** Every frame of the given enemies, keyed "enemy/soldier/walk0_r1". Only enemies on the map are loaded. */
export async function loadEnemyImages(ids: Iterable<EnemyId>): Promise<GameImage[]> {
  const out: GameImage[] = [];
  await Promise.all(
    [...new Set(ids)].map(async (id) => {
      const sheet = ENEMY_SHEETS[id];
      const img = await loadImage(enemySheetUrl(sheet.file));
      if (!img) return;
      const n = sheet.tiles ?? 1;
      const cell = TEX_SIZE * n;
      sheet.frames.forEach((name, i) => {
        const x0 = (i % sheet.cols) * cell;
        const y0 = Math.floor(i / sheet.cols) * cell;
        if (n === 1) out.push({ id: `enemy/${id}/${name}`, source: img, rect: [x0, y0, TEX_SIZE, TEX_SIZE] });
        // A big enemy: each frame is cut into n x n textures, "enemy/boss/idle_r0#col,row".
        else
          for (let r = 0; r < n; r++)
            for (let c = 0; c < n; c++)
              out.push({ id: `enemy/${id}/${name}#${c},${r}`, source: img, rect: [x0 + c * TEX_SIZE, y0 + r * TEX_SIZE, TEX_SIZE, TEX_SIZE] });
      });
    }),
  );
  return out;
}

/** First-person weapon pictures, keyed "pistol/fire1", with the hands coloured as `hands` asks. */
export async function loadWeaponImages(hands: HandSettings = DEFAULT_HANDS): Promise<GameImage[]> {
  const colors = handColors(hands);
  const jobs: Promise<GameImage | null>[] = [];
  for (const [weapon, frames] of Object.entries(WEAPON_FRAMES))
    for (const [frame, f] of Object.entries(frames))
      jobs.push(loadImage(f.url).then((img) => (img ? { id: `${weapon}/${frame}`, source: colourHands(img, colors) } : null)));
  return (await Promise.all(jobs)).filter((x): x is GameImage => x !== null);
}

/** A weapon picture with its grey, coded hand pixels coloured (see project/hands.ts); the picture itself when it has none. */
export function colourHands(img: HTMLImageElement, colors: Uint8ClampedArray[]): HTMLImageElement | HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = img.naturalWidth || img.width;
  c.height = img.naturalHeight || img.height;
  const g = c.getContext('2d', { willReadFrequently: true });
  if (!g || !c.width || !c.height) return img;
  g.drawImage(img, 0, 0);
  const data = g.getImageData(0, 0, c.width, c.height);
  if (!paintHands(data.data, colors)) return img;
  g.putImageData(data, 0, 0);
  return c;
}
