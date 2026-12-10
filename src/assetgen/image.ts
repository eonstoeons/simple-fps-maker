/**
 * Pictures as plain RGBA bytes, and the processing every generated or imported asset goes through: resizing,
 * background removal, cropping and fitting, colour reduction to an era or a palette, brightness and tint, outlines,
 * seamless tiling, and fingerprints for finding duplicates. Pure TypeScript (no canvas), so it runs anywhere.
 */
import type { Era } from './settings';

export interface RGBAImage {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

export function blank(width: number, height: number): RGBAImage {
  return { width, height, data: new Uint8ClampedArray(width * height * 4) };
}

export function cloneImage(img: RGBAImage): RGBAImage {
  return { width: img.width, height: img.height, data: new Uint8ClampedArray(img.data) };
}

export type RGB = [number, number, number];

export function hexToRgb(hex: string): RGB {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  const v = m ? parseInt(m[1], 16) : 0;
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
}
export const rgbToHex = ([r, g, b]: RGB): string => `#${((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1)}`;

// ---------------------------------------------------------------- size

/** Shrink or grow with nearest pixels (pixel art stays crisp). */
export function resizeNearest(img: RGBAImage, w: number, h: number): RGBAImage {
  const out = blank(w, h);
  for (let y = 0; y < h; y++) {
    const sy = Math.min(img.height - 1, Math.floor(((y + 0.5) * img.height) / h));
    for (let x = 0; x < w; x++) {
      const sx = Math.min(img.width - 1, Math.floor(((x + 0.5) * img.width) / w));
      const s = (sy * img.width + sx) * 4;
      const d = (y * w + x) * 4;
      out.data[d] = img.data[s];
      out.data[d + 1] = img.data[s + 1];
      out.data[d + 2] = img.data[s + 2];
      out.data[d + 3] = img.data[s + 3];
    }
  }
  return out;
}

/** Shrink by averaging each block (colours weighted by alpha, so no dark fringes at the edges). */
export function resizeArea(img: RGBAImage, w: number, h: number): RGBAImage {
  if (w >= img.width && h >= img.height) return resizeNearest(img, w, h);
  const out = blank(w, h);
  for (let y = 0; y < h; y++) {
    const y0 = Math.floor((y * img.height) / h);
    const y1 = Math.max(y0 + 1, Math.floor(((y + 1) * img.height) / h));
    for (let x = 0; x < w; x++) {
      const x0 = Math.floor((x * img.width) / w);
      const x1 = Math.max(x0 + 1, Math.floor(((x + 1) * img.width) / w));
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      let n = 0;
      for (let sy = y0; sy < y1; sy++)
        for (let sx = x0; sx < x1; sx++) {
          const s = (sy * img.width + sx) * 4;
          const al = img.data[s + 3];
          r += img.data[s] * al;
          g += img.data[s + 1] * al;
          b += img.data[s + 2] * al;
          a += al;
          n++;
        }
      const d = (y * w + x) * 4;
      if (a > 0) {
        out.data[d] = r / a;
        out.data[d + 1] = g / a;
        out.data[d + 2] = b / a;
      }
      out.data[d + 3] = a / n;
    }
  }
  return out;
}

/** The box round the pixels that are not see-through ({w: 0} when there are none). */
export function opaqueBounds(img: RGBAImage, min = 8): { x: number; y: number; w: number; h: number } {
  let x0 = img.width;
  let y0 = img.height;
  let x1 = -1;
  let y1 = -1;
  for (let y = 0; y < img.height; y++)
    for (let x = 0; x < img.width; x++)
      if (img.data[(y * img.width + x) * 4 + 3] >= min) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
  return x1 < 0 ? { x: 0, y: 0, w: 0, h: 0 } : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

export function crop(img: RGBAImage, r: { x: number; y: number; w: number; h: number }): RGBAImage {
  const out = blank(Math.max(1, r.w), Math.max(1, r.h));
  for (let y = 0; y < r.h; y++) out.data.set(img.data.subarray(((r.y + y) * img.width + r.x) * 4, ((r.y + y) * img.width + r.x + r.w) * 4), y * r.w * 4);
  return out;
}

/** Scale the opaque part to fit w×h (keeping its shape) on a see-through picture; 'bottom' stands it on the bottom edge. */
export function fitInto(img: RGBAImage, w: number, h: number, anchor: 'center' | 'bottom' = 'center', margin = 0): RGBAImage {
  const b = opaqueBounds(img);
  if (!b.w) return blank(w, h);
  const part = crop(img, b);
  const s = Math.min((w - margin * 2) / b.w, (h - margin * 2) / b.h);
  const pw = Math.max(1, Math.round(b.w * s));
  const ph = Math.max(1, Math.round(b.h * s));
  const scaled = s < 1 ? resizeArea(part, pw, ph) : resizeNearest(part, pw, ph);
  const out = blank(w, h);
  const ox = Math.floor((w - pw) / 2);
  const oy = anchor === 'bottom' ? h - ph - margin : Math.floor((h - ph) / 2);
  for (let y = 0; y < ph; y++) out.data.set(scaled.data.subarray(y * pw * 4, (y + 1) * pw * 4), ((oy + y) * w + ox) * 4);
  return out;
}

// ---------------------------------------------------------------- background

/**
 * Make the background see-through: the colour round the border, and everything touching the border that is close to
 * it. For pictures from an image provider, which draw on a plain background. Returns how many pixels were cleared.
 */
export function removeBackground(img: RGBAImage, tolerance = 40): number {
  const { width: w, height: h, data } = img;
  // The border's most common colour (in coarse bins).
  const bins = new Map<number, [number, number, number, number]>();
  const binOf = (i: number) => ((data[i] >> 4) << 8) | ((data[i + 1] >> 4) << 4) | (data[i + 2] >> 4);
  const border: number[] = [];
  for (let x = 0; x < w; x++) border.push(x, (h - 1) * w + x);
  for (let y = 1; y < h - 1; y++) border.push(y * w, y * w + w - 1);
  for (const p of border) {
    const i = p * 4;
    if (data[i + 3] < 8) continue;
    const k = binOf(i);
    const e = bins.get(k) ?? [0, 0, 0, 0];
    e[0] += data[i];
    e[1] += data[i + 1];
    e[2] += data[i + 2];
    e[3]++;
    bins.set(k, e);
  }
  let best: [number, number, number, number] | null = null;
  for (const e of bins.values()) if (!best || e[3] > best[3]) best = e;
  if (!best) return 0;
  const bg: RGB = [best[0] / best[3], best[1] / best[3], best[2] / best[3]];
  const near = (p: number) => {
    const i = p * 4;
    return Math.abs(data[i] - bg[0]) + Math.abs(data[i + 1] - bg[1]) + Math.abs(data[i + 2] - bg[2]) <= tolerance * 1.5;
  };
  const seen = new Uint8Array(w * h);
  const stack = border.filter((p) => near(p));
  let n = 0;
  while (stack.length) {
    const p = stack.pop()!;
    if (seen[p]) continue;
    seen[p] = 1;
    if (!near(p) && data[p * 4 + 3] >= 8) continue;
    if (data[p * 4 + 3]) n++;
    data[p * 4 + 3] = 0;
    const x = p % w;
    const y = (p / w) | 0;
    if (x > 0) stack.push(p - 1);
    if (x < w - 1) stack.push(p + 1);
    if (y > 0) stack.push(p - w);
    if (y < h - 1) stack.push(p + w);
  }
  // Soften the one-pixel rim left between the cleared area and the shape.
  for (let p = 0; p < w * h; p++) {
    if (!data[p * 4 + 3] || seen[p]) continue;
    const x = p % w;
    const y = (p / w) | 0;
    const touching = (x > 0 && seen[p - 1]) || (x < w - 1 && seen[p + 1]) || (y > 0 && seen[p - w]) || (y < h - 1 && seen[p + w]);
    if (touching && near(p)) data[p * 4 + 3] = 0;
  }
  return n;
}

export function hasTransparency(img: RGBAImage): boolean {
  for (let i = 3; i < img.data.length; i += 4) if (img.data[i] < 250) return true;
  return false;
}

// ---------------------------------------------------------------- colour

const lum = (r: number, g: number, b: number) => 0.299 * r + 0.587 * g + 0.114 * b;

/** Brightness (-1 … 1) and a tint colour pushed in (the tint keeps each pixel's lightness). */
export function adjustColour(img: RGBAImage, o: { brightness?: number; tint?: string; tintAmount?: number }): void {
  const br = o.brightness ?? 0;
  const t = o.tint ? hexToRgb(o.tint) : null;
  const ta = o.tintAmount ?? 0.35;
  const tl = t ? lum(t[0], t[1], t[2]) || 1 : 1;
  for (let i = 0; i < img.data.length; i += 4) {
    let r = img.data[i];
    let g = img.data[i + 1];
    let b = img.data[i + 2];
    if (t) {
      const l = lum(r, g, b);
      r = r * (1 - ta) + ((t[0] * l) / tl) * ta;
      g = g * (1 - ta) + ((t[1] * l) / tl) * ta;
      b = b * (1 - ta) + ((t[2] * l) / tl) * ta;
    }
    if (br < 0) {
      const k = 1 + br * 0.8;
      r *= k;
      g *= k;
      b *= k;
    } else if (br > 0) {
      const k = br * 0.6;
      r += (255 - r) * k;
      g += (255 - g) * k;
      b += (255 - b) * k;
    }
    img.data[i] = r;
    img.data[i + 1] = g;
    img.data[i + 2] = b;
  }
}

/** Up to n colours that stand for the picture (median cut over its opaque pixels). */
export function paletteOf(images: RGBAImage[], n = 16): RGB[] {
  const px: RGB[] = [];
  for (const img of images) {
    const step = Math.max(1, Math.floor((img.width * img.height) / 20000));
    for (let p = 0; p < img.width * img.height; p += step) {
      const i = p * 4;
      if (img.data[i + 3] >= 128) px.push([img.data[i], img.data[i + 1], img.data[i + 2]]);
    }
  }
  if (!px.length) return [];
  let boxes: RGB[][] = [px];
  while (boxes.length < n) {
    let bi = -1;
    let range = -1;
    let ch = 0;
    boxes.forEach((b, k) => {
      if (b.length < 2) return;
      for (let c = 0; c < 3; c++) {
        let lo = 255;
        let hi = 0;
        for (const p of b) {
          if (p[c] < lo) lo = p[c];
          if (p[c] > hi) hi = p[c];
        }
        if (hi - lo > range) {
          range = hi - lo;
          bi = k;
          ch = c;
        }
      }
    });
    if (bi < 0 || range <= 0) break;
    const b = boxes[bi].sort((a, c) => a[ch] - c[ch]);
    const mid = b.length >> 1;
    boxes.splice(bi, 1, b.slice(0, mid), b.slice(mid));
  }
  return boxes.map((b) => {
    const s = b.reduce((acc, p) => [acc[0] + p[0], acc[1] + p[1], acc[2] + p[2]], [0, 0, 0]);
    return [Math.round(s[0] / b.length), Math.round(s[1] / b.length), Math.round(s[2] / b.length)] as RGB;
  });
}

const BAYER4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

/** Every pixel to the nearest palette colour (an optional ordered dither). */
export function quantize(img: RGBAImage, pal: RGB[], dither = 0): void {
  if (!pal.length) return;
  const cache = new Map<number, RGB>();
  for (let p = 0; p < img.width * img.height; p++) {
    const i = p * 4;
    if (img.data[i + 3] === 0) continue;
    const d = dither ? (BAYER4[((p / img.width) & 3) * 4 + ((p % img.width) & 3)] / 16 - 0.5) * dither : 0;
    const r = Math.max(0, Math.min(255, img.data[i] + d));
    const g = Math.max(0, Math.min(255, img.data[i + 1] + d));
    const b = Math.max(0, Math.min(255, img.data[i + 2] + d));
    const key = ((r >> 2) << 12) | ((g >> 2) << 6) | (b >> 2);
    let c = cache.get(key);
    if (!c) {
      let best = Infinity;
      for (const q of pal) {
        const e = (q[0] - r) ** 2 * 0.3 + (q[1] - g) ** 2 * 0.59 + (q[2] - b) ** 2 * 0.11;
        if (e < best) {
          best = e;
          c = q;
        }
      }
      cache.set(key, c!);
    }
    img.data[i] = c![0];
    img.data[i + 1] = c![1];
    img.data[i + 2] = c![2];
  }
}

/** The look of an era: chunky pixels and few colours for 8-bit, fewer colours for 16-bit and the 1990s, none for modern. */
export function eraLook(img: RGBAImage, era: Era): RGBAImage {
  if (era === 'modern') return img;
  let out = img;
  if (era === '8-bit' && img.width > 32) {
    const f = img.width / 32;
    out = resizeNearest(resizeArea(img, 32, Math.max(1, Math.round(img.height / f))), img.width, img.height);
  }
  const n = era === '8-bit' ? 12 : era === '16-bit' ? 32 : era === '1990s' ? 64 : 128;
  quantize(out, paletteOf([out], n), era === '1990s' ? 10 : 0);
  // Hard alpha edges (sprites of those days had no soft edges).
  for (let i = 3; i < out.data.length; i += 4) out.data[i] = out.data[i] >= 128 ? 255 : 0;
  return out;
}

/** A dark line round the shape (1 or 2 pixels), on the see-through pixels next to it. */
export function addOutline(img: RGBAImage, colour = '#101010', width: 1 | 2 = 1): RGBAImage {
  const c = hexToRgb(colour);
  let cur = img;
  for (let k = 0; k < width; k++) {
    const out = cloneImage(cur);
    const { width: w, height: h, data } = cur;
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        if (data[i + 3] >= 128) continue;
        const solid = (xx: number, yy: number) => xx >= 0 && yy >= 0 && xx < w && yy < h && data[(yy * w + xx) * 4 + 3] >= 128;
        if (solid(x - 1, y) || solid(x + 1, y) || solid(x, y - 1) || solid(x, y + 1)) {
          out.data[i] = c[0];
          out.data[i + 1] = c[1];
          out.data[i + 2] = c[2];
          out.data[i + 3] = 255;
        }
      }
    cur = out;
  }
  return cur;
}

// ---------------------------------------------------------------- tiling

/** How badly the picture fails to wrap: the mean colour jump across the wrap seams over the mean jump inside (1 ≈ seamless). */
export function seamRatio(img: RGBAImage): number {
  const { width: w, height: h, data } = img;
  const diff = (a: number, b: number) => Math.abs(data[a] - data[b]) + Math.abs(data[a + 1] - data[b + 1]) + Math.abs(data[a + 2] - data[b + 2]);
  let seam = 0;
  let inner = 0;
  let n = 0;
  for (let y = 0; y < h; y++) {
    seam += diff((y * w + w - 1) * 4, y * w * 4);
    inner += diff((y * w + (w >> 1) - 1) * 4, (y * w + (w >> 1)) * 4);
    n++;
  }
  for (let x = 0; x < w; x++) {
    seam += diff(((h - 1) * w + x) * 4, x * 4);
    inner += diff((((h >> 1) - 1) * w + x) * 4, ((h >> 1) * w + x) * 4);
    n++;
  }
  return (seam / n + 1) / (inner / n + 1);
}

/** Make a picture wrap with no seam: blend it with itself shifted by half, the shifted copy taking over near the edges. */
export function makeSeamless(img: RGBAImage): RGBAImage {
  const { width: w, height: h, data } = img;
  const out = blank(w, h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      // Weight of the original: 1 in the middle, 0 at the edges.
      const wx = 1 - Math.abs((x + 0.5) / w - 0.5) * 2;
      const wy = 1 - Math.abs((y + 0.5) / h - 0.5) * 2;
      const k = Math.min(1, Math.min(wx, wy) * 2.2);
      const i = (y * w + x) * 4;
      const j = (((y + (h >> 1)) % h) * w + ((x + (w >> 1)) % w)) * 4;
      for (let c = 0; c < 4; c++) out.data[i + c] = data[i + c] * k + data[j + c] * (1 - k);
    }
  return out;
}

// ---------------------------------------------------------------- fingerprints

/** FNV-1a over the bytes: the same picture gives the same number. */
export function exactHash(img: RGBAImage): string {
  let h = 0x811c9dc5;
  h = Math.imul(h ^ img.width, 16777619);
  h = Math.imul(h ^ img.height, 16777619);
  for (let i = 0; i < img.data.length; i++) h = Math.imul(h ^ img.data[i], 16777619);
  return (h >>> 0).toString(16).padStart(8, '0');
}

/** A 64-bit picture fingerprint (8×8 lightness against the mean): near-identical pictures differ in few bits. */
export function lookHash(img: RGBAImage): bigint {
  const s = resizeArea(img, 8, 8);
  const l: number[] = [];
  for (let i = 0; i < 64; i++) l.push(lum(s.data[i * 4], s.data[i * 4 + 1], s.data[i * 4 + 2]) * (s.data[i * 4 + 3] / 255));
  const mean = l.reduce((a, b) => a + b, 0) / 64;
  let h = 0n;
  for (let i = 0; i < 64; i++) if (l[i] > mean) h |= 1n << BigInt(i);
  return h;
}

export function hashDistance(a: bigint, b: bigint): number {
  let x = a ^ b;
  let n = 0;
  while (x) {
    n += Number(x & 1n);
    x >>= 1n;
  }
  return n;
}
