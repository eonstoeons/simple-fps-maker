/**
 * The shared toolkit of the procedural built-in generators (skies, effects, decals, HUD, signs): a 5x7 pixel font,
 * a small crisp pixel painter, colour and noise helpers, bevelled shapes from masks, and the finishing step (light,
 * tint, wear, era, palette, a clear border) that every one of them goes through once.
 */
import { sizeFor, type BuiltInRequest } from '../generate';
import { cloneImage, eraLook, hexToRgb, quantize, type RGB, type RGBAImage } from '../image';
import { paletteOf } from '../settings';
import { hashString, Rng } from '../../music/rng';

export type { RGB };

// ---------------------------------------------------------------- the font (5 wide, 7 tall)

const G: Record<string, string> = {
  A: '.###./#...#/#...#/#####/#...#/#...#/#...#',
  B: '####./#...#/#...#/####./#...#/#...#/####.',
  C: '.###./#...#/#..../#..../#..../#...#/.###.',
  D: '####./#...#/#...#/#...#/#...#/#...#/####.',
  E: '#####/#..../#..../####./#..../#..../#####',
  F: '#####/#..../#..../####./#..../#..../#....',
  G: '.###./#...#/#..../#.###/#...#/#...#/.###.',
  H: '#...#/#...#/#...#/#####/#...#/#...#/#...#',
  I: '.###./..#../..#../..#../..#../..#../.###.',
  J: '..###/...#./...#./...#./...#./#..#./.##..',
  K: '#...#/#..#./#.#../##.../#.#../#..#./#...#',
  L: '#..../#..../#..../#..../#..../#..../#####',
  M: '#...#/##.##/#.#.#/#.#.#/#...#/#...#/#...#',
  N: '#...#/##..#/#.#.#/#..##/#...#/#...#/#...#',
  O: '.###./#...#/#...#/#...#/#...#/#...#/.###.',
  P: '####./#...#/#...#/####./#..../#..../#....',
  Q: '.###./#...#/#...#/#...#/#.#.#/#..#./.##.#',
  R: '####./#...#/#...#/####./#.#../#..#./#...#',
  S: '.####/#..../#..../.###./....#/....#/####.',
  T: '#####/..#../..#../..#../..#../..#../..#..',
  U: '#...#/#...#/#...#/#...#/#...#/#...#/.###.',
  V: '#...#/#...#/#...#/#...#/#...#/.#.#./..#..',
  W: '#...#/#...#/#...#/#.#.#/#.#.#/##.##/#...#',
  X: '#...#/#...#/.#.#./..#../.#.#./#...#/#...#',
  Y: '#...#/#...#/.#.#./..#../..#../..#../..#..',
  Z: '#####/....#/...#./..#../.#.../#..../#####',
  '0': '.###./#...#/#..##/#.#.#/##..#/#...#/.###.',
  '1': '..#../.##../..#../..#../..#../..#../.###.',
  '2': '.###./#...#/....#/...#./..#../.#.../#####',
  '3': '.###./#...#/....#/..##./....#/#...#/.###.',
  '4': '...#./..##./.#.#./#..#./#####/...#./...#.',
  '5': '#####/#..../####./....#/....#/#...#/.###.',
  '6': '.###./#..../#..../####./#...#/#...#/.###.',
  '7': '#####/....#/...#./..#../.#.../.#.../.#...',
  '8': '.###./#...#/#...#/.###./#...#/#...#/.###.',
  '9': '.###./#...#/#...#/.####/....#/....#/.###.',
  '.': '...../...../...../...../...../.##../.##..',
  ',': '...../...../...../...../.##../..#../.#...',
  ':': '...../.##../.##../...../.##../.##../.....',
  ';': '...../.##../.##../...../.##../..#../.#...',
  '!': '..#../..#../..#../..#../..#../...../..#..',
  '?': '.###./#...#/....#/...#./..#../...../..#..',
  '-': '...../...../...../#####/...../...../.....',
  '+': '...../..#../..#../#####/..#../..#../.....',
  '/': '....#/....#/...#./..#../.#.../#..../#....',
  "'": '..#../..#../.#.../...../...../...../.....',
  '"': '.#.#./.#.#./...../...../...../...../.....',
  '(': '...#./..#../.#.../.#.../.#.../..#../...#.',
  ')': '.#.../..#../...#./...#./...#./..#../.#...',
  '%': '##..#/##..#/...#./..#../.#.../#..##/#..##',
  '#': '.#.#./.#.#./#####/.#.#./#####/.#.#./.#.#.',
  '&': '.##../#..#./#.#../.#.../#.#.#/#..#./.##.#',
  '*': '...../#.#.#/.###./#####/.###./#.#.#/.....',
  '=': '...../...../#####/...../#####/...../.....',
  _: '...../...../...../...../...../...../#####',
  '<': '...#./..#../.#.../#..../.#.../..#../...#.',
  '>': '.#.../..#../...#./....#/...#./..#../.#...',
  ' ': '...../...../...../...../...../...../.....',
};
const GLYPHS: Record<string, string[]> = {};
for (const k of Object.keys(G)) GLYPHS[k] = G[k].split('/');

export const GLYPH_W = 5;
export const GLYPH_H = 7;

export const textWidth = (text: string, scale = 1): number => (text.length ? text.length * 6 * scale - scale : 0);

/** The lit pixels of a line of text at a position (so shapes, shadows and stencil gaps can be made from them). */
export function textPixels(text: string, x: number, y: number, scale = 1): { x: number; y: number; gx: number; gy: number; ch: string }[] {
  const out: { x: number; y: number; gx: number; gy: number; ch: string }[] = [];
  let cx = x;
  for (const raw of text) {
    const ch = GLYPHS[raw.toUpperCase()] ? raw.toUpperCase() : '?';
    const g = GLYPHS[ch];
    for (let gy = 0; gy < GLYPH_H; gy++)
      for (let gx = 0; gx < GLYPH_W; gx++)
        if (g[gy][gx] === '#')
          for (let sy = 0; sy < scale; sy++) for (let sx = 0; sx < scale; sx++) out.push({ x: cx + gx * scale + sx, y: y + gy * scale + sy, gx, gy, ch });
    cx += 6 * scale;
  }
  return out;
}

/** Split text into lines of at most `maxChars` characters, breaking at spaces (and inside words too long for a line). */
export function wrapText(text: string, maxChars: number): string[] {
  const lines: string[] = [];
  let cur = '';
  for (const word of text.trim().split(/\s+/).filter(Boolean)) {
    let w = word;
    while (w.length > maxChars) {
      if (cur) {
        lines.push(cur);
        cur = '';
      }
      lines.push(w.slice(0, maxChars));
      w = w.slice(maxChars);
    }
    if (!w) continue;
    if (!cur) cur = w;
    else if (cur.length + 1 + w.length <= maxChars) cur += ' ' + w;
    else {
      lines.push(cur);
      cur = w;
    }
  }
  if (cur) lines.push(cur);
  return lines;
}

/** The biggest scale (down to 1) at which the wrapped text fits a box. */
export function fitText(text: string, boxW: number, boxH: number, maxScale = 3): { lines: string[]; scale: number } {
  let best = { lines: wrapText(text, Math.max(1, Math.floor((boxW + 1) / 6))), scale: 1 };
  for (let sc = Math.max(1, Math.floor(maxScale)); sc >= 1; sc--) {
    const maxChars = Math.floor((boxW + sc) / (6 * sc));
    if (maxChars < 1) continue;
    const lines = wrapText(text, maxChars);
    // A word that would have to be broken in two is not worth a bigger scale.
    if (sc > 1 && text.split(/s+/).some((w) => w.length > maxChars)) continue;
    if (lines.length * 8 * sc - sc <= boxH) return { lines, scale: sc };
    best = { lines, scale: sc };
  }
  const fit = Math.max(1, Math.floor((boxH + 1) / 8));
  return { lines: best.lines.slice(0, fit), scale: 1 };
}

// ---------------------------------------------------------------- colours

export const clamp = (v: number, lo = 0, hi = 255): number => (v < lo ? lo : v > hi ? hi : v);
export const mix = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
export const mul = (c: RGB, k: number): RGB => [clamp(c[0] * k), clamp(c[1] * k), clamp(c[2] * k)];
export const lighten = (c: RGB, t: number): RGB => mix(c, [255, 255, 255], t);
export const darken = (c: RGB, t: number): RGB => mix(c, [0, 0, 0], t);
export const hex = (h: string): RGB => hexToRgb(h);
/** A colour along a list of stops (t in 0..1). */
export function ramp(stops: RGB[], t: number): RGB {
  const x = clamp(t, 0, 1) * (stops.length - 1);
  const i = Math.min(stops.length - 2, Math.floor(x));
  return mix(stops[i], stops[i + 1], x - i);
}
/** A step of a ramp: snapped to n tones so it looks drawn, not blended. */
export const rampStep = (stops: RGB[], t: number, n = 5): RGB => ramp(stops, Math.round(clamp(t, 0, 1) * (n - 1)) / (n - 1));

const COLOUR_WORDS: [RegExp, RGB][] = [
  [/\b(green|toxic|acid|slime)\b/, [90, 230, 70]],
  [/\b(blue|ice|frost|plasma|water)\b/, [70, 150, 255]],
  [/\b(cyan|teal)\b/, [70, 235, 235]],
  [/\b(purple|violet|void|arcane)\b/, [170, 90, 255]],
  [/\b(pink|magenta)\b/, [255, 90, 200]],
  [/\b(red|blood|crimson)\b/, [255, 60, 50]],
  [/\b(orange|amber)\b/, [255, 150, 40]],
  [/\b(yellow|gold)\b/, [255, 225, 70]],
  [/\b(white)\b/, [240, 240, 255]],
];
/** A colour the words ask for, if any. */
export function colourOf(words: string): RGB | null {
  const w = words.toLowerCase();
  for (const [re, c] of COLOUR_WORDS) if (re.test(w)) return c;
  return null;
}

// ---------------------------------------------------------------- noise (seamless sideways when a period is given)

export function hash2(x: number, y: number, seed: number): number {
  let h = Math.imul(x | 0, 0x27d4eb2d) ^ Math.imul(y | 0, 0x165667b1) ^ Math.imul(seed | 0, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
const smooth = (t: number) => t * t * (3 - 2 * t);
/** Value noise at (x, y) in cell units; `period` (cells) makes it repeat in x. */
export function vnoise(x: number, y: number, seed: number, period = 0): number {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = smooth(x - x0);
  const fy = smooth(y - y0);
  const wrap = (v: number) => (period ? ((v % period) + period) % period : v);
  const a = hash2(wrap(x0), y0, seed);
  const b = hash2(wrap(x0 + 1), y0, seed);
  const c = hash2(wrap(x0), y0 + 1, seed);
  const d = hash2(wrap(x0 + 1), y0 + 1, seed);
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}
export function fbm(x: number, y: number, seed: number, octaves = 4, period = 0): number {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let f = 1;
  for (let o = 0; o < octaves; o++) {
    sum += amp * vnoise(x * f, y * f, seed + o * 31, period ? period * f : 0);
    norm += amp;
    amp *= 0.5;
    f *= 2;
  }
  return sum / norm;
}

// ---------------------------------------------------------------- the painter

export class Paint {
  constructor(public img: RGBAImage) {}
  get w(): number {
    return this.img.width;
  }
  get h(): number {
    return this.img.height;
  }
  set(x: number, y: number, c: RGB, a = 255): void {
    x = Math.floor(x);
    y = Math.floor(y);
    if (x < 0 || y < 0 || x >= this.img.width || y >= this.img.height || a <= 0) return;
    const d = this.img.data;
    const i = (y * this.img.width + x) * 4;
    const da = d[i + 3];
    if (a >= 255 || da === 0) {
      d[i] = c[0];
      d[i + 1] = c[1];
      d[i + 2] = c[2];
      d[i + 3] = Math.min(255, a);
      return;
    }
    const sa = a / 255;
    const dA = da / 255;
    const oa = sa + dA * (1 - sa);
    for (let k = 0; k < 3; k++) d[i + k] = (c[k] * sa + d[i + k] * dA * (1 - sa)) / oa;
    d[i + 3] = oa * 255;
  }
  alphaAt(x: number, y: number): number {
    x = Math.floor(x);
    y = Math.floor(y);
    if (x < 0 || y < 0 || x >= this.img.width || y >= this.img.height) return 0;
    return this.img.data[(y * this.img.width + x) * 4 + 3];
  }
  /** Take away what is there (alpha down). */
  erase(x: number, y: number): void {
    x = Math.floor(x);
    y = Math.floor(y);
    if (x < 0 || y < 0 || x >= this.img.width || y >= this.img.height) return;
    this.img.data[(y * this.img.width + x) * 4 + 3] = 0;
  }
  rect(x: number, y: number, w: number, h: number, c: RGB, a = 255): void {
    x = Math.round(x);
    y = Math.round(y);
    w = Math.round(w);
    h = Math.round(h);
    for (let j = Math.max(0, y); j < Math.min(this.img.height, y + h); j++)
      for (let i = Math.max(0, x); i < Math.min(this.img.width, x + w); i++) this.set(i, j, c, a);
  }
  frame(x: number, y: number, w: number, h: number, c: RGB, t = 1, a = 255): void {
    this.rect(x, y, w, t, c, a);
    this.rect(x, y + h - t, w, t, c, a);
    this.rect(x, y + t, t, h - 2 * t, c, a);
    this.rect(x + w - t, y + t, t, h - 2 * t, c, a);
  }
  disc(cx: number, cy: number, r: number, c: RGB, a = 255): void {
    const r2 = r * r;
    for (let y = Math.floor(cy - r); y <= Math.ceil(cy + r); y++)
      for (let x = Math.floor(cx - r); x <= Math.ceil(cx + r); x++) if ((x + 0.5 - cx) ** 2 + (y + 0.5 - cy) ** 2 <= r2) this.set(x, y, c, a);
  }
  ring(cx: number, cy: number, r0: number, r1: number, c: RGB, a = 255): void {
    const lo = r0 * r0;
    const hi = r1 * r1;
    for (let y = Math.floor(cy - r1); y <= Math.ceil(cy + r1); y++)
      for (let x = Math.floor(cx - r1); x <= Math.ceil(cx + r1); x++) {
        const d = (x + 0.5 - cx) ** 2 + (y + 0.5 - cy) ** 2;
        if (d >= lo && d <= hi) this.set(x, y, c, a);
      }
  }
  ellipse(cx: number, cy: number, rx: number, ry: number, c: RGB, a = 255): void {
    for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++)
      for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++) if (((x + 0.5 - cx) / rx) ** 2 + ((y + 0.5 - cy) / ry) ** 2 <= 1) this.set(x, y, c, a);
  }
  line(x0: number, y0: number, x1: number, y1: number, c: RGB, t = 1, a = 255): void {
    const n = Math.max(1, Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0))));
    const th = Math.max(1, Math.round(t));
    const off = Math.floor((th - 1) / 2);
    for (let i = 0; i <= n; i++) {
      const x = Math.round(x0 + ((x1 - x0) * i) / n) - off;
      const y = Math.round(y0 + ((y1 - y0) * i) / n) - off;
      for (let j = 0; j < th; j++) for (let k = 0; k < th; k++) this.set(x + k, y + j, c, a);
    }
  }
  poly(pts: [number, number][], c: RGB, a = 255): void {
    let lo = Infinity;
    let hi = -Infinity;
    for (const p of pts) {
      lo = Math.min(lo, p[1]);
      hi = Math.max(hi, p[1]);
    }
    for (let y = Math.max(0, Math.floor(lo)); y <= Math.min(this.img.height - 1, Math.ceil(hi)); y++) {
      const xs: number[] = [];
      const yc = y + 0.5;
      for (let i = 0; i < pts.length; i++) {
        const [ax, ay] = pts[i];
        const [bx, by] = pts[(i + 1) % pts.length];
        if ((ay <= yc && by > yc) || (by <= yc && ay > yc)) xs.push(ax + ((yc - ay) / (by - ay)) * (bx - ax));
      }
      xs.sort((p, q) => p - q);
      for (let k = 0; k + 1 < xs.length; k += 2) for (let x = Math.ceil(xs[k] - 0.5); x <= Math.floor(xs[k + 1] - 0.5); x++) this.set(x, y, c, a);
    }
  }
  /** A raised (or sunk) box: light on the top and left, dark on the bottom and right. */
  bevel(x: number, y: number, w: number, h: number, base: RGB, t = 1, sunk = false, a = 255): void {
    const hi = sunk ? darken(base, 0.35) : lighten(base, 0.35);
    const lo = sunk ? lighten(base, 0.3) : darken(base, 0.4);
    this.rect(x, y, w, h, base, a);
    this.rect(x, y, w, t, hi, a);
    this.rect(x, y, t, h, hi, a);
    this.rect(x, y + h - t, w, t, lo, a);
    this.rect(x + w - t, y, t, h, lo, a);
  }
  text(text: string, x: number, y: number, scale: number, c: RGB, shadow?: RGB, a = 255): number {
    const px = textPixels(text, Math.round(x), Math.round(y), scale);
    if (shadow) for (const p of px) this.set(p.x + Math.max(1, scale >> 1), p.y + Math.max(1, scale >> 1), shadow, a);
    for (const p of px) this.set(p.x, p.y, c, a);
    return textWidth(text, scale);
  }
  /** Wrapped text, centred in a box; returns the scale used. */
  textBox(
    text: string,
    bx: number,
    by: number,
    bw: number,
    bh: number,
    c: RGB,
    o: { maxScale?: number; shadow?: RGB; align?: 'center' | 'left' } = {},
  ): number {
    const f = fitText(text, bw, bh, o.maxScale ?? 3);
    const lineH = 8 * f.scale;
    const total = f.lines.length * lineH - f.scale;
    let y = by + Math.max(0, Math.floor((bh - total) / 2));
    for (const line of f.lines) {
      const w = textWidth(line, f.scale);
      this.text(line, o.align === 'left' ? bx : bx + Math.floor((bw - w) / 2), y, f.scale, c, o.shadow);
      y += lineH;
    }
    return f.scale;
  }
}

// ---------------------------------------------------------------- masks and bevelled shapes

export class Mask {
  data: Uint8Array;
  constructor(
    public w: number,
    public h: number,
  ) {
    this.data = new Uint8Array(w * h);
  }
  has(x: number, y: number): boolean {
    return x >= 0 && y >= 0 && x < this.w && y < this.h && this.data[y * this.w + x] === 1;
  }
  set(x: number, y: number, v = 1): void {
    x = Math.floor(x);
    y = Math.floor(y);
    if (x >= 0 && y >= 0 && x < this.w && y < this.h) this.data[y * this.w + x] = v;
  }
  disc(cx: number, cy: number, r: number, v = 1): void {
    for (let y = Math.floor(cy - r); y <= Math.ceil(cy + r); y++)
      for (let x = Math.floor(cx - r); x <= Math.ceil(cx + r); x++) if ((x + 0.5 - cx) ** 2 + (y + 0.5 - cy) ** 2 <= r * r) this.set(x, y, v);
  }
  ellipse(cx: number, cy: number, rx: number, ry: number, v = 1, rot = 0): void {
    const c = Math.cos(rot);
    const s = Math.sin(rot);
    const R = Math.max(rx, ry);
    for (let y = Math.floor(cy - R); y <= Math.ceil(cy + R); y++)
      for (let x = Math.floor(cx - R); x <= Math.ceil(cx + R); x++) {
        const dx = x + 0.5 - cx;
        const dy = y + 0.5 - cy;
        const u = dx * c + dy * s;
        const w = -dx * s + dy * c;
        if ((u / rx) ** 2 + (w / ry) ** 2 <= 1) this.set(x, y, v);
      }
  }
  /** A lumpy round blob (the radius wobbles with the angle). */
  blob(cx: number, cy: number, r: number, rng: Rng, rough = 0.35, v = 1): void {
    const ph = [rng.range(0, 6.28), rng.range(0, 6.28), rng.range(0, 6.28), rng.range(0, 6.28)];
    const am = [rng.range(0.3, 1), rng.range(0.2, 0.8), rng.range(0.1, 0.6), rng.range(0.1, 0.4)];
    const R = r * (1 + rough);
    for (let y = Math.floor(cy - R); y <= Math.ceil(cy + R); y++)
      for (let x = Math.floor(cx - R); x <= Math.ceil(cx + R); x++) {
        const dx = x + 0.5 - cx;
        const dy = y + 0.5 - cy;
        const th = Math.atan2(dy, dx);
        let rr = 1;
        for (let k = 0; k < 4; k++) rr += (rough * am[k] * Math.cos((k + 2) * th + ph[k])) / (k + 1.5);
        if (Math.hypot(dx, dy) <= r * rr) this.set(x, y, v);
      }
  }
  poly(pts: [number, number][], v = 1): void {
    let lo = Infinity;
    let hi = -Infinity;
    for (const p of pts) {
      lo = Math.min(lo, p[1]);
      hi = Math.max(hi, p[1]);
    }
    for (let y = Math.max(0, Math.floor(lo)); y <= Math.min(this.h - 1, Math.ceil(hi)); y++) {
      const xs: number[] = [];
      const yc = y + 0.5;
      for (let i = 0; i < pts.length; i++) {
        const [ax, ay] = pts[i];
        const [bx, by] = pts[(i + 1) % pts.length];
        if ((ay <= yc && by > yc) || (by <= yc && ay > yc)) xs.push(ax + ((yc - ay) / (by - ay)) * (bx - ax));
      }
      xs.sort((p, q) => p - q);
      for (let k = 0; k + 1 < xs.length; k += 2) for (let x = Math.ceil(xs[k] - 0.5); x <= Math.floor(xs[k + 1] - 0.5); x++) this.set(x, y, v);
    }
  }
  line(x0: number, y0: number, x1: number, y1: number, t = 1, v = 1): void {
    const n = Math.max(1, Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0))));
    const th = Math.max(1, Math.round(t));
    const off = Math.floor((th - 1) / 2);
    for (let i = 0; i <= n; i++) {
      const x = Math.round(x0 + ((x1 - x0) * i) / n) - off;
      const y = Math.round(y0 + ((y1 - y0) * i) / n) - off;
      for (let j = 0; j < th; j++) for (let k = 0; k < th; k++) this.set(x + k, y + j, v);
    }
  }
  count(): number {
    let n = 0;
    for (const v of this.data) n += v;
    return n;
  }
  /** Paint the mask with tones (dark to light) shaded as a rounded lump lit from the top left. */
  paint(p: Paint, tones: RGB[], depth = 2, a = 255): void {
    const { w, h } = this;
    const dist = new Float32Array(w * h);
    const BIG = 1e3;
    for (let i = 0; i < dist.length; i++) dist[i] = this.data[i] ? BIG : 0;
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        if (!dist[i]) continue;
        const up = y > 0 ? dist[i - w] : 0;
        const lf = x > 0 ? dist[i - 1] : 0;
        dist[i] = Math.min(dist[i], up + 1, lf + 1);
      }
    for (let y = h - 1; y >= 0; y--)
      for (let x = w - 1; x >= 0; x--) {
        const i = y * w + x;
        if (!dist[i]) continue;
        const dn = y < h - 1 ? dist[i + w] : 0;
        const rt = x < w - 1 ? dist[i + 1] : 0;
        dist[i] = Math.min(dist[i], dn + 1, rt + 1);
      }
    const H = (x: number, y: number) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : Math.min(dist[y * w + x], depth + 1) / (depth + 1));
    const n = tones.length;
    const mid = (n - 1) / 2 + 0.01;
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        if (!this.data[y * w + x]) continue;
        const gx = H(x + 1, y) - H(x - 1, y);
        const gy = H(x, y + 1) - H(x, y - 1);
        // Rising towards the lower right means this side faces the top left light.
        const lit = (gx + gy) * 1.6;
        const idx = clamp(Math.round(mid + (n / 2) * lit), 0, n - 1);
        p.set(x, y, tones[idx], a);
      }
  }
}

export const tones = (base: RGB, n = 4): RGB[] => Array.from({ length: n }, (_, i) => mul(base, 0.55 + (0.75 * i) / (n - 1)));

// ---------------------------------------------------------------- one job: the common set-up

export interface Job {
  r: BuiltInRequest;
  rng: Rng;
  w: number;
  h: number;
  /** The short side: what shapes are sized by. */
  s: number;
  words: string;
  hint: string;
  tint: RGB | null;
  emissive: boolean;
  dark: boolean;
  seed: number;
}

/** The design to draw: the item's hint, else a keyword in the words or the item's name, else the fallback. */
export function pickHint(r: BuiltInRequest, known: readonly string[], fallback: string, aliases: Record<string, string> = {}): string {
  const hint = r.item.hint ?? '';
  if (known.includes(hint)) return hint;
  const text = `${r.words} ${r.item.name}`.toLowerCase();
  for (const k of [...known, ...Object.keys(aliases)]) if (new RegExp(`\\b${k.replace('-', '[- ]?')}s?\\b`).test(text)) return aliases[k] ?? k;
  return aliases[hint] ?? fallback;
}

export function startJob(r: BuiltInRequest, known: readonly string[], fallback: string, aliases: Record<string, string> = {}): Job {
  const { w, h } = sizeFor(r.item, r.settings);
  const hint = pickHint(r, known, fallback, aliases);
  const seed = hashString(`${r.seed}|${r.variation}|${hint}`);
  return {
    r,
    rng: new Rng(seed),
    w,
    h,
    s: Math.min(w, h),
    words: r.words,
    hint,
    tint: r.settings.tint ? hexToRgb(r.settings.tint) : null,
    emissive: r.settings.lighting === 'emissive',
    dark: r.settings.lighting === 'dark',
    seed,
  };
}

// ---------------------------------------------------------------- the finishing step

export type Kind = 'sky' | 'sprite' | 'effect' | 'ui' | 'overlay';

/**
 * Light, tint, wear, era, palette and a clear border, once, on finished frames. (The studio's finish() adds the
 * outline Style Lock asks for and the solid background; a built-in has to do the rest itself.)
 */
export function polish(frames: RGBAImage[], r: BuiltInRequest, kind: Kind): RGBAImage[] {
  const s = r.settings;
  const pal = paletteOf(s).map(hexToRgb);
  const tint = s.tint ? hexToRgb(s.tint) : null;
  const rng = new Rng(hashString(`${r.seed}|${r.variation}|polish`));
  const k = (s.lighting === 'dark' ? 0.62 : s.lighting === 'emissive' ? 1.12 : 1) * (1 + 0.5 * s.brightness);
  const wearP = ({ worn: 0.035, weathered: 0.06, damaged: 0.1, destroyed: 0.17 } as Record<string, number>)[s.condition] ?? 0;
  const first = frames[0];
  const wear = new Uint8Array(first.width * first.height);
  const wearable =
    kind === 'sprite' || (kind === 'ui' && ['panel', 'button', 'frame', 'gear', 'radio', 'speaker', 'counter', 'bar', 'icon'].includes(r.item.hint ?? ''));
  if (wearable && wearP > 0)
    for (let i = 0; i < wear.length; i++) {
      const v = rng.next();
      wear[i] = v < wearP ? 1 : v < wearP * 1.25 && (s.condition === 'damaged' || s.condition === 'destroyed') ? 2 : 0;
    }
  return frames.map((f0) => {
    let f = cloneImage(f0);
    const d = f.data;
    for (let i = 0; i < d.length; i += 4) {
      if (d[i + 3] === 0) continue;
      const wi = i >> 2;
      let c: RGB = [d[i], d[i + 1], d[i + 2]];
      if (tint) c = mix(c, tint, kind === 'effect' ? 0.3 : 0.2);
      c = mul(c, k);
      if (wear[wi] === 1) c = mul(c, 0.7);
      d[i] = c[0];
      d[i + 1] = c[1];
      d[i + 2] = c[2];
      if (wear[wi] === 2) d[i + 3] = 0;
    }
    if (kind !== 'effect' && kind !== 'overlay') f = eraLook(f, s.era);
    if (pal.length) {
      quantize(f, pal, s.era === '1990s' ? 8 : 0);
      if (kind === 'sprite' || kind === 'ui') for (let i = 3; i < f.data.length; i += 4) f.data[i] = f.data[i] >= 128 ? 255 : 0;
    }
    if (kind !== 'sky' && kind !== 'overlay') {
      const m = Math.max(1, Math.round(Math.min(f.width, f.height) / 32));
      for (let y = 0; y < f.height; y++)
        for (let x = 0; x < f.width; x++) if (x < m || y < m || x >= f.width - m || y >= f.height - m) f.data[(y * f.width + x) * 4 + 3] = 0;
    }
    return f;
  });
}
