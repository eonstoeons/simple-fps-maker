/**
 * The prop generator's materials: a texgen material (the same procedural surfaces the game's walls use), coloured
 * to the paint a prop needs, or a plain colour with a little grain; with designs painted over (a red cross, a
 * screen, a label…). Textures are made at the size they show on screen, so one texel is about one pixel.
 */
import type { RGBAImage } from '../image';
import { generateTexture, type Condition, type Overlay } from '../texgen';
import { hashString, Rng } from '../../music/rng';
import { clamp, hash2, Paint, vnoise, type RGB } from './font';

/** Draws a design on a texture w × h; `t` is the animation moment (0..1) for screens and lights. */
export type Painter = (p: Paint, w: number, h: number, rng: Rng, t: number) => void;

export interface Mat {
  /** Unique per look: materials with the same id share one texture. */
  id: string;
  /** A texgen material id for the surface. */
  base?: string;
  /** The colour: the base is recoloured to it (keeping its detail), or a plain surface of it. */
  color?: RGB;
  /** How much of the base's own colour is kept (0: all recoloured; 1: untouched). */
  keep?: number;
  /** Detail strength when recoloured (default 1). */
  contrast?: number;
  /** Grain on a plain colour (default 0.06). */
  grain?: number;
  /** A design painted over (fit mapping: it spans each face). */
  paint?: Painter;
  /** The size (model units) of the face a fit texture covers, so it is made at its on-screen size. */
  size?: [number, number];
  /** The texture spans each face 0..1 (else it repeats every `repeat` units). */
  fit?: boolean;
  repeat?: number;
  /** Not lit: drawn in its own colours (screens, bulbs, fire). */
  unlit?: boolean;
  /** Brightness of an unlit material (default 1). */
  glow?: number;
  /** See-through (BLEND) below 1. */
  alpha?: number;
  overlays?: Overlay[];
  condition?: Condition;
  /** A different layout of the base material. */
  variant?: number;
  /** The painted design changes with the animation (it is painted again for every frame). */
  live?: boolean;
  /** The base texture turned a quarter (planks running up and down: barrel staves). */
  turn?: boolean;
}

export interface TexContext {
  seed: string;
  /** Screen pixels per model unit (after supersampling). */
  pxPerUnit: number;
  condition: Condition;
  overlays: Overlay[];
  /** Animation moment, for painted designs that change (screens, lights). */
  t: number;
}

const SIZES = [8, 12, 16, 24, 32, 48, 64, 96, 128, 192, 256];
const nearestSize = (v: number, lo = 8, hi = 256) => SIZES.filter((s) => s >= lo && s <= hi).reduce((a, b) => (Math.abs(b - v) < Math.abs(a - v) ? b : a));

const lum = (r: number, g: number, b: number) => r * 0.3 + g * 0.59 + b * 0.11;

/** Recolour a picture to `c`, keeping its light and dark detail. */
export function colorize(img: RGBAImage, c: RGB, keep = 0, contrast = 1): void {
  const d = img.data;
  let mean = 0;
  for (let i = 0; i < d.length; i += 4) mean += lum(d[i], d[i + 1], d[i + 2]);
  mean = Math.max(8, mean / (d.length / 4));
  for (let i = 0; i < d.length; i += 4) {
    const k = 1 + contrast * (lum(d[i], d[i + 1], d[i + 2]) / mean - 1);
    for (let ch = 0; ch < 3; ch++) d[i + ch] = clamp(d[i + ch] * keep + c[ch] * k * (1 - keep));
  }
}

/** The texture a material shows, made for this prop. */
export function makeTexture(m: Mat, ctx: TexContext): RGBAImage {
  const rng = new Rng(hashString(`${ctx.seed}|${m.id}`));
  let w: number;
  let h: number;
  if (m.fit) {
    const [sw, sh] = m.size ?? [0.5, 0.5];
    w = clamp(Math.round(sw * ctx.pxPerUnit), 8, 256);
    h = clamp(Math.round(sh * ctx.pxPerUnit), 8, 256);
  } else {
    w = h = nearestSize((m.repeat ?? 1) * ctx.pxPerUnit, 16, 128);
  }
  let img: RGBAImage;
  if (m.base) {
    const n = Math.max(16, Math.min(512, Math.max(w, h)));
    const tex = generateTexture({
      material: m.base,
      size: n,
      seed: `${ctx.seed}|${m.id}`,
      condition: m.condition ?? ctx.condition,
      overlays: m.overlays ?? ctx.overlays,
      era: 'modern',
      lighting: 'neutral',
      variant: m.variant ?? 0,
    }).image;
    img = { width: w, height: h, data: new Uint8ClampedArray(w * h * 4) };
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const s = ((y % n) * n + (x % n)) * 4;
        img.data.set(tex.data.subarray(s, s + 4), (y * w + x) * 4);
        img.data[(y * w + x) * 4 + 3] = 255;
      }
    if (m.color) colorize(img, m.color, m.keep ?? 0, m.contrast ?? 1);
  } else {
    const c = m.color ?? [200, 200, 200];
    const g = m.grain ?? 0.06;
    const seed = hashString(m.id);
    img = { width: w, height: h, data: new Uint8ClampedArray(w * h * 4) };
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const k = 1 + g * (hash2(x, y, seed) * 2 - 1) + g * 0.8 * (hash2(x >> 2, y >> 2, seed + 7) * 2 - 1);
        const i = (y * w + x) * 4;
        img.data[i] = clamp(c[0] * k);
        img.data[i + 1] = clamp(c[1] * k);
        img.data[i + 2] = clamp(c[2] * k);
        img.data[i + 3] = 255;
      }
  }
  if (m.turn && w === h) {
    const src = new Uint8ClampedArray(img.data);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) img.data.set(src.subarray((x * w + y) * 4, (x * w + y) * 4 + 4), (y * w + x) * 4);
  }
  if (m.paint) m.paint(new Paint(img), w, h, rng, ctx.t);
  // Plain and painted surfaces pick up grime with age (texgen surfaces have their own wear).
  const grime = { new: 0, worn: 0.5, weathered: 0.75, damaged: 0.8, destroyed: 1 }[m.condition ?? ctx.condition] ?? 0;
  if (grime > 0 && !m.unlit && !m.base) {
    const s = hashString(`${m.id}|grime`);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const n = vnoise(x / 3.5, y / 3.5, s) * 0.7 + hash2(x, y, s + 3) * 0.3;
        const k = n > 0.62 ? 1 - grime * 0.32 * Math.min(1, (n - 0.62) / 0.2) : 1;
        if (k >= 1) continue;
        const i = (y * w + x) * 4;
        img.data[i] *= k;
        img.data[i + 1] *= k * 0.98;
        img.data[i + 2] *= k * 0.94;
      }
  }
  for (let i = 3; i < img.data.length; i += 4) img.data[i] = 255;
  return img;
}

// ---------------------------------------------------------------- making materials

/** A material, with an id made from what it is (so identical looks share a texture). */
export function mat(name: string, o: Omit<Mat, 'id'>): Mat {
  return { id: name, ...o };
}

export const rgb = (r: number, g: number, b: number): RGB => [r, g, b];
export const shadeOf = (c: RGB, k: number): RGB => [clamp(c[0] * k), clamp(c[1] * k), clamp(c[2] * k)];
export const mixRGB = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
