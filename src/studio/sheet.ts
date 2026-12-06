/**
 * Turning a studio picture into a sprite sheet the maker uses (and back).
 *
 * The format (docs/SPRITE_SHEETS.md): one picture with every frame on a grid,
 * frameW × frameH each, left to right and top to bottom, counted from 0; and a
 * description { frameW, frameH, animations: [{ name, frames, fps, loop }] }.
 * The studio lays frames out eight to a row.
 */
import { SHEET_LIMITS, sheetGrid, type SpriteSheet } from '../project/media';
import { flatten, newDoc, type StudioDoc } from './doc';

/** Frames in one row of an exported sheet. */
export const SHEET_COLS = 8;

export interface SheetPixels {
  width: number;
  height: number;
  /** Packed RGBA, row by row. */
  pixels: Uint32Array;
  sheet: SpriteSheet;
}

/**
 * Every frame, flattened, on one grid, with the animations that have something drawn in them. An
 * animation left empty (say "attack", before it is drawn) is left out, so the game uses the next
 * best one (idle or walk) instead of showing nothing.
 */
export function docToSheet(d: StudioDoc): SheetPixels {
  const cols = Math.min(SHEET_COLS, d.frameCount);
  const rows = Math.ceil(d.frameCount / cols);
  const width = cols * d.w;
  const height = rows * d.h;
  const pixels = new Uint32Array(width * height);
  const drawn: boolean[] = [];
  for (let f = 0; f < d.frameCount; f++) {
    const px = flatten(d, f);
    drawn[f] = px.some((v) => v >>> 24 !== 0);
    const ox = (f % cols) * d.w;
    const oy = Math.floor(f / cols) * d.h;
    for (let y = 0; y < d.h; y++) pixels.set(px.subarray(y * d.w, (y + 1) * d.w), (oy + y) * width + ox);
  }
  const animations = d.animations
    .filter((a) => a.frames.some((f) => drawn[f]))
    .slice(0, SHEET_LIMITS.maxAnimations)
    .map((a) => ({ name: a.name, frames: a.frames.slice(), fps: a.fps, loop: a.loop }));
  if (!animations.length) animations.push({ name: 'idle', frames: [0], fps: 8, loop: true });
  return { width, height, pixels, sheet: { frameW: d.w, frameH: d.h, animations } };
}

/** What is wrong with a picture before it can become a sheet (empty when nothing is). */
export function sheetCheck(d: StudioDoc): string[] {
  const out: string[] = [];
  const { width, height } = { width: Math.min(SHEET_COLS, d.frameCount) * d.w, height: Math.ceil(d.frameCount / SHEET_COLS) * d.h };
  if (width > SHEET_LIMITS.maxImage || height > SHEET_LIMITS.maxImage)
    out.push(`The sheet would be ${width} × ${height} pixels; the maker takes up to ${SHEET_LIMITS.maxImage}. Use fewer frames or a smaller size.`);
  if (d.w > SHEET_LIMITS.maxFrame || d.h > SHEET_LIMITS.maxFrame) out.push(`Frames can be up to ${SHEET_LIMITS.maxFrame} pixels across.`);
  if (d.animations.length > SHEET_LIMITS.maxAnimations) out.push(`A sheet can have up to ${SHEET_LIMITS.maxAnimations} animations.`);
  return out;
}

/** A sheet (its pixels and description) as a studio picture with one layer. */
export function sheetToDoc(width: number, height: number, pixels: Uint32Array, sheet: SpriteSheet, name = 'Imported sheet'): StudioDoc {
  const { cols, count } = sheetGrid(width, height, sheet);
  if (count < 1) throw new Error('The picture is smaller than one frame.');
  const d = newDoc({ w: sheet.frameW, h: sheet.frameH, name, layers: 1 });
  d.frameCount = count;
  d.layers[0].cels = Array.from({ length: count }, (_, f) => {
    const c = new Uint32Array(d.w * d.h);
    const ox = (f % cols) * d.w;
    const oy = Math.floor(f / cols) * d.h;
    let any = false;
    for (let y = 0; y < d.h; y++)
      for (let x = 0; x < d.w; x++) {
        const v = pixels[(oy + y) * width + ox + x];
        c[y * d.w + x] = v;
        if (v >>> 24) any = true;
      }
    return any ? c : null;
  });
  d.animations = sheet.animations.map((a) => ({ name: a.name, frames: a.frames.filter((f) => f < count), fps: a.fps, loop: a.loop }));
  const names = d.animations.map((a) => a.name.replace(/-(front-side|side|back-side|back)$/, ''));
  d.kind = names.some((n) => n === 'fire' || n === 'reload')
    ? 'weapon'
    : names.some((n) => n === 'walk' || n === 'attack' || n === 'death')
      ? 'enemy'
      : 'sprite';
  return d;
}
