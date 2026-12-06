/** Loads the pictures the game needs: built-in textures, sprites and weapon pictures. */
import { BUILTIN_SPRITES, BUILTIN_TEXTURES, WEAPON_FRAMES } from '../assets/builtin';
import { TEX_SIZE } from './renderer';

export interface GameImage {
  id: string;
  source: TexImageSource;
}

function loadImage(url: string): Promise<HTMLImageElement | null> {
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

/** Textures and 64 × 64 sprites, for the world's texture array. */
export async function loadGameImages(): Promise<GameImage[]> {
  const loaded = await Promise.all(
    [...BUILTIN_TEXTURES, ...BUILTIN_SPRITES].map(async (t) => ({ id: t.id, img: await loadImage(t.url) })),
  );
  const out: GameImage[] = [];
  for (const { id, img } of loaded) if (img) out.push({ id, source: img });
  out.push({ id: 'spr_lamp', source: lampSprite() });
  return out;
}

/** First-person weapon pictures, keyed "pistol/fire1". */
export async function loadWeaponImages(): Promise<GameImage[]> {
  const jobs: Promise<GameImage | null>[] = [];
  for (const [weapon, frames] of Object.entries(WEAPON_FRAMES))
    for (const [frame, f] of Object.entries(frames))
      jobs.push(loadImage(f.url).then((img) => (img ? { id: `${weapon}/${frame}`, source: img } : null)));
  return (await Promise.all(jobs)).filter((x): x is GameImage => x !== null);
}
