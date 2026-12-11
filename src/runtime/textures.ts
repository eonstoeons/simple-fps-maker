/**
 * Loads the pictures the game needs: built-in textures, sprites, enemies and weapon pictures.
 * Library creatures and props are only loaded when the map uses them.
 */
import { BUILTIN_SPRITES, BUILTIN_TEXTURES, WEAPON_FRAMES, enemySheetUrl, getSprite, packWeaponSprites } from '../assets/builtin';
import { getProp } from '../assets/library';
import { getPackWeapon } from '../assets/weaponPacks';
import { thingInfo } from '../project/things';
import type { EnemyId, Level } from '../project/types';
import { DEFAULT_HANDS, handColors, paintHands, type HandSettings } from '../project/hands';
import { creatureSheetUrl, enemySheet } from './enemies';
import { TEX_SIZE } from './renderer';
import { isLeftOut } from '../assets/leftOut';

export interface GameImage {
  id: string;
  source: TexImageSource;
  /** Part of the source to use (x, y, width, height); the whole picture when absent. */
  rect?: [number, number, number, number];
}

export function loadImage(url: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    if (!url) return resolve(null);
    if (isLeftOut(url)) {
      // An exported game keeps only the built-in pictures it uses (src/export/builtins.ts): this one should have been kept.
      console.warn('Simple FPS Maker - Retro: a built-in picture this game needs was left out when it was exported.');
      return resolve(null);
    }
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
 * The built-in sprites a map names: each placed thing's own picture and any picture its settings
 * name (a decoration's art…), and `extra` (the game's Looks). Of the built-in decorations, these
 * are the ones loadGameImages needs for this map.
 */
export function mapSprites(level: Level, extra: Iterable<unknown> = []): Set<string> {
  const out = new Set<string>();
  const add = (v: unknown) => {
    if (typeof v === 'string' && v) out.add(v);
  };
  for (const f of level.floors)
    for (const t of f.things) {
      add(thingInfo(t.type)?.sprite);
      for (const v of Object.values(t.props ?? {})) add(v);
    }
  for (const v of extra) add(v);
  return out;
}

/**
 * Built-in sprites shown only where the map places them: the plain decorations (deco_…) and the
 * placed effects' editor pictures (emit_…). Every other sprite is always loaded, as the game
 * shows them by itself (dropped pickups, effects and a brazier's stand, documents…).
 */
export const placedOnly = (s: { id: string; kind: string }) => s.kind === 'decoration' && (s.id.startsWith('deco_') || s.id.startsWith('emit_'));

/**
 * Textures and 64 × 64 sprites, for the world's texture arrays. `textures`: only
 * these built-in textures (the ones a map uses); `sprites`: of the sprites shown only where
 * placed (see placedOnly), only these (see mapSprites). All of them when absent. Fewer
 * pictures leave a small graphics card room for every enemy frame.
 */
export async function loadGameImages(textures?: ReadonlySet<string>, sprites?: ReadonlySet<string>): Promise<GameImage[]> {
  const wanted = textures ? BUILTIN_TEXTURES.filter((t) => textures.has(t.id)) : BUILTIN_TEXTURES;
  const spriteList = sprites ? BUILTIN_SPRITES.filter((s) => !placedOnly(s) || sprites.has(s.id)) : BUILTIN_SPRITES;
  const loaded = await Promise.all([...wanted, ...spriteList].map(async (t) => ({ id: t.id, img: await loadImage(t.url) })));
  const out: GameImage[] = [];
  for (const { id, img } of loaded) if (img) out.push({ id, source: img });
  out.push({ id: 'spr_lamp', source: lampSprite() });
  // Machines bleed black oil: the blood splashes, darkened.
  for (let i = 0; i < 3; i++) {
    const blood = loaded.find((l) => l.id === `fx_blood${i}`)?.img;
    if (blood) out.push({ id: `fx_oil${i}`, source: oilSplash(blood) });
    // Paintball Mode (player option): the same splashes in blue and green paint.
    if (blood) for (const [id, rgb] of PAINT_RGB) out.push({ id: `fx_${id}${i}`, source: paintSplash(blood, rgb) });
  }
  // ...and a paint ball of each colour, in flight.
  for (const [id, rgb] of PAINT_RGB) out.push({ id: `fx_pball${id.slice(-1)}`, source: paintBall(rgb) });
  return out;
}

/** Paintball Mode's two paints: blue and green. */
const PAINT_RGB: [string, [number, number, number]][] = [
  ['paintb', [40, 125, 255]],
  ['paintg', [55, 225, 70]],
];

/** A blood splash in bright paint: its shape and shading, the paint's colour. */
function paintSplash(img: HTMLImageElement, rgb: [number, number, number]): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = img.naturalWidth || img.width || TEX_SIZE;
  c.height = img.naturalHeight || img.height || TEX_SIZE;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.drawImage(img, 0, 0);
  const data = g.getImageData(0, 0, c.width, c.height);
  const d = data.data;
  for (let i = 0; i < d.length; i += 4) {
    const k = Math.min(1.15, 0.5 + (Math.max(d[i], d[i + 1], d[i + 2]) / 255) * 0.9);
    d[i] = Math.min(255, rgb[0] * k);
    d[i + 1] = Math.min(255, rgb[1] * k);
    d[i + 2] = Math.min(255, rgb[2] * k);
  }
  g.putImageData(data, 0, 0);
  return c;
}

/** A round paint ball with a shine. */
function paintBall(rgb: [number, number, number]): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = TEX_SIZE;
  c.height = TEX_SIZE;
  const g = c.getContext('2d')!;
  const r = TEX_SIZE * 0.42;
  const grad = g.createRadialGradient(TEX_SIZE * 0.4, TEX_SIZE * 0.38, r * 0.1, TEX_SIZE / 2, TEX_SIZE / 2, r);
  grad.addColorStop(0, '#ffffff');
  grad.addColorStop(0.25, `rgb(${rgb.map((v) => Math.min(255, v + 70)).join(',')})`);
  grad.addColorStop(1, `rgb(${rgb.map((v) => Math.round(v * 0.45)).join(',')})`);
  g.fillStyle = grad;
  g.beginPath();
  g.arc(TEX_SIZE / 2, TEX_SIZE / 2, r, 0, Math.PI * 2);
  g.fill();
  return c;
}

/** A blood splash turned to dark oil with a faint blue sheen. */
function oilSplash(img: HTMLImageElement): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = img.naturalWidth || img.width || TEX_SIZE;
  c.height = img.naturalHeight || img.height || TEX_SIZE;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.drawImage(img, 0, 0);
  const data = g.getImageData(0, 0, c.width, c.height);
  const d = data.data;
  for (let i = 0; i < d.length; i += 4) {
    const v = (d[i] + d[i + 1] + d[i + 2]) / 3;
    d[i] = v * 0.18;
    d[i + 1] = v * 0.2;
    d[i + 2] = v * 0.26;
  }
  g.putImageData(data, 0, 0);
  return c;
}

/**
 * Every frame of the given enemies and library creatures, keyed "enemy/soldier/walk0_r1".
 * Only the ones on the map are loaded.
 */
export async function loadEnemyImages(ids: Iterable<EnemyId>, whole: ReadonlySet<string> = new Set()): Promise<GameImage[]> {
  const out: GameImage[] = [];
  await Promise.all(
    [...new Set(ids)].map(async (id) => {
      const sheet = enemySheet(id);
      if (!sheet) return;
      const img = await loadImage(creatureSheetUrl(id) || enemySheetUrl(sheet.file));
      if (!img) {
        console.warn(`Simple FPS Maker - Retro: the picture for the creature "${id}" did not load.`);
        return;
      }
      const n = sheet.tiles ?? 1;
      const cell = TEX_SIZE * n;
      sheet.frames.forEach((name, i) => {
        const x0 = (i % sheet.cols) * cell;
        const y0 = Math.floor(i / sheet.cols) * cell;
        if (n === 1) out.push({ id: `enemy/${id}/${name}`, source: img, rect: [x0, y0, TEX_SIZE, TEX_SIZE] });
        // `whole`: a big creature as one smaller picture per frame (when the map's pictures would not fit otherwise).
        else if (whole.has(id)) out.push({ id: `enemy/${id}/${name}`, source: img, rect: [x0, y0, cell, cell] });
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

/**
 * Library props' pictures, keyed "prop/<id>/v0" (one per view: front, front-side, side,
 * back-side, back), each cut into "#col,row" tiles when it is bigger than 64 × 64.
 */
export async function loadPropImages(ids: Iterable<string>): Promise<GameImage[]> {
  const out: GameImage[] = [];
  await Promise.all(
    [...new Set(ids)].map(async (id) => {
      const p = getProp(id);
      if (!p) return;
      const img = await loadImage(p.url);
      if (!img) {
        console.warn(`Simple FPS Maker - Retro: the picture for the prop "${id}" did not load.`);
        return;
      }
      const n = p.tiles;
      const cell = TEX_SIZE * n;
      for (let v = 0; v < p.views; v++) {
        if (n === 1) out.push({ id: `prop/${id}/v${v}`, source: img, rect: [v * cell, 0, TEX_SIZE, TEX_SIZE] });
        else
          for (let r = 0; r < n; r++)
            for (let c = 0; c < n; c++)
              out.push({ id: `prop/${id}/v${v}#${c},${r}`, source: img, rect: [v * cell + c * TEX_SIZE, r * TEX_SIZE, TEX_SIZE, TEX_SIZE] });
      }
    }),
  );
  return out;
}

/**
 * First-person weapon pictures, keyed "pistol/fire1", with the hands coloured as `hands` asks: every one
 * of the game's own weapons (not with `onlyPacks`), and of the weapon library only the weapons in `packIds` (the ones this game can give).
 */
export async function loadWeaponImages(hands: HandSettings = DEFAULT_HANDS, packIds: Iterable<string> = [], onlyPacks = false): Promise<GameImage[]> {
  const colors = handColors(hands);
  const jobs: Promise<GameImage | null>[] = [];
  const packs = new Set(packIds);
  for (const [weapon, frames] of Object.entries(WEAPON_FRAMES))
    if (getPackWeapon(weapon) ? packs.has(weapon) : !onlyPacks)
      for (const [frame, f] of Object.entries(frames))
        // Left out of an exported game that never gives this weapon (src/export/builtins.ts).
        if (!isLeftOut(f.url)) jobs.push(loadImage(f.url).then((img) => (img ? { id: `${weapon}/${frame}`, source: colourHands(img, colors) } : null)));
  return (await Promise.all(jobs)).filter((x): x is GameImage => x !== null);
}

const builtinSpriteIds = new Set(BUILTIN_SPRITES.map((s) => s.id));
/**
 * The world pictures of weapon library weapons: their pickups, their ammunition, and what thrown ones
 * throw; and of `sprites` (a map's: see mapSprites) the weapon library's ammunition pickups.
 */
export async function loadPackWeaponSprites(packIds: Iterable<string>, sprites: Iterable<string> = []): Promise<GameImage[]> {
  const placed = [...sprites].filter((id) => /^(weapon_|ammo_|thrown_)/.test(id) && !builtinSpriteIds.has(id) && getSprite(id));
  const ids = [...new Set([...[...packIds].flatMap(packWeaponSprites), ...placed])];
  const loaded = await Promise.all(
    ids.map(async (id) => {
      const url = getSprite(id)?.url;
      const img = url && !isLeftOut(url) ? await loadImage(url) : null;
      return img ? ({ id, source: img } as GameImage) : null;
    }),
  );
  return loaded.filter((x): x is GameImage => x !== null);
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
