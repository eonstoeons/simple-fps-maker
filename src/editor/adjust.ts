/**
 * Texture adjustments (brightness, contrast, saturation, tint, turn, flip,
 * shift) and sprite-sheet frames, done on plain pixel arrays so they can be
 * tested without a browser.
 */
import { frameRect, sheetGrid, type SpriteSheet, type TextureAdjust } from '../project/media';
import { ctx2d, makeCanvas } from './art';

const clamp255 = (v: number) => (v < 0 ? 0 : v > 255 ? 255 : Math.round(v));

/** Colour changes on RGBA pixels (in place). */
export function adjustColors(px: Uint8ClampedArray, a: Pick<TextureAdjust, 'brightness' | 'contrast' | 'saturation' | 'tint' | 'tintAmount'>): void {
  const b = a.brightness * 1.28;
  const c = a.contrast >= 0 ? 1 + a.contrast / 50 : 1 + a.contrast / 100;
  const s = 1 + a.saturation / 100;
  const t = a.tintAmount / 100;
  const tr = parseInt(a.tint.slice(1, 3), 16);
  const tg = parseInt(a.tint.slice(3, 5), 16);
  const tb = parseInt(a.tint.slice(5, 7), 16);
  for (let i = 0; i < px.length; i += 4) {
    let r = px[i];
    let g = px[i + 1];
    let bl = px[i + 2];
    // Contrast around middle grey, then brightness.
    r = (r - 128) * c + 128 + b;
    g = (g - 128) * c + 128 + b;
    bl = (bl - 128) * c + 128 + b;
    // Saturation: away from (or towards) the pixel's own grey.
    const grey = r * 0.299 + g * 0.587 + bl * 0.114;
    r = grey + (r - grey) * s;
    g = grey + (g - grey) * s;
    bl = grey + (bl - grey) * s;
    // Tint: multiply by the colour, keeping the light and dark of the texture.
    if (t > 0) {
      const l = grey / 255;
      r += (tr * l * 1.6 - r) * t;
      g += (tg * l * 1.6 - g) * t;
      bl += (tb * l * 1.6 - bl) * t;
    }
    px[i] = clamp255(r);
    px[i + 1] = clamp255(g);
    px[i + 2] = clamp255(bl);
  }
}

/**
 * Where each pixel of the result comes from: turn (quarter turns clockwise),
 * flip, then shift with wrap-around so the texture still tiles. Square pictures only.
 */
export function moveIndex(size: number, a: Pick<TextureAdjust, 'rotate' | 'flipX' | 'flipY' | 'offsetX' | 'offsetY'>): Uint32Array {
  const out = new Uint32Array(size * size);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      // Undo the shift, then the flip, then the turn.
      let sx = (((x - a.offsetX) % size) + size) % size;
      let sy = (((y - a.offsetY) % size) + size) % size;
      if (a.flipX) sx = size - 1 - sx;
      if (a.flipY) sy = size - 1 - sy;
      let ox = sx;
      let oy = sy;
      if (a.rotate === 90) [ox, oy] = [sy, size - 1 - sx];
      else if (a.rotate === 180) [ox, oy] = [size - 1 - sx, size - 1 - sy];
      else if (a.rotate === 270) [ox, oy] = [size - 1 - sy, sx];
      out[y * size + x] = oy * size + ox;
    }
  return out;
}

/** An adjusted copy of a texture picture, at its own size made square (64 × 64 for built-in ones). */
export function adjustTexture(src: CanvasImageSource & { width: number; height: number }, a: TextureAdjust): HTMLCanvasElement {
  const size = Math.max(8, Math.min(64, Math.max(src.width, src.height)));
  const base = makeCanvas(size, size);
  const g = ctx2d(base);
  g.imageSmoothingEnabled = false;
  g.drawImage(src, 0, 0, size, size);
  const data = g.getImageData(0, 0, size, size);
  adjustColors(data.data, a);
  const from = moveIndex(size, a);
  const out = new ImageData(size, size);
  for (let i = 0; i < from.length; i++) {
    const j = from[i] * 4;
    out.data[i * 4] = data.data[j];
    out.data[i * 4 + 1] = data.data[j + 1];
    out.data[i * 4 + 2] = data.data[j + 2];
    out.data[i * 4 + 3] = data.data[j + 3];
  }
  const result = makeCanvas(size, size);
  ctx2d(result).putImageData(out, 0, 0);
  return result;
}

/** One frame of a sprite sheet, cut out at its own size. */
export function cutFrame(src: HTMLCanvasElement, sheet: SpriteSheet, n: number): HTMLCanvasElement {
  const { cols } = sheetGrid(src.width, src.height, sheet);
  const [x, y, w, h] = frameRect(sheet, Math.max(1, cols), n);
  const c = makeCanvas(w, h);
  const g = ctx2d(c);
  g.imageSmoothingEnabled = false;
  g.drawImage(src, x, y, w, h, 0, 0, w, h);
  return c;
}

/** Frames of a sheet with nothing drawn in them (fully see-through). */
export function emptyFrames(src: HTMLCanvasElement, sheet: Pick<SpriteSheet, 'frameW' | 'frameH'>): Set<number> {
  const { cols, count } = sheetGrid(src.width, src.height, sheet);
  const px = ctx2d(src).getImageData(0, 0, src.width, src.height).data;
  const empty = new Set<number>();
  for (let n = 0; n < count; n++) {
    const [fx, fy, w, h] = frameRect(sheet, cols, n);
    let seen = false;
    for (let y = fy; y < fy + h && !seen; y++)
      for (let x = fx; x < fx + w; x++)
        if (px[(y * src.width + x) * 4 + 3] > 8) {
          seen = true;
          break;
        }
    if (!seen) empty.add(n);
  }
  return empty;
}

/** A guess at the frame size: the size that splits the picture into equal square-ish frames. */
export function guessFrameSize(width: number, height: number): { frameW: number; frameH: number } {
  // A single row of square frames is the most common layout.
  if (width > height && width % height === 0) return { frameW: height, frameH: height };
  if (height > width && height % width === 0) return { frameW: width, frameH: width };
  for (const s of [64, 48, 32, 128, 16, 24, 96]) if (width % s === 0 && height % s === 0 && s <= Math.min(width, height)) return { frameW: s, frameH: s };
  return { frameW: Math.min(width, 64), frameH: Math.min(height, 64) };
}
