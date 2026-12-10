/**
 * Offline procedural texture and material generator for the Asset Studio.
 *
 * Pure TypeScript on RGBA byte buffers: no DOM, no canvas. Every texture tiles
 * perfectly in both directions (periodic noise, and all drawing wraps modulo the
 * size) and is deterministic per request. The game itself only uses the colour
 * image; the height field and the extra maps are for previews and exports.
 */
import { Rng, hashString, mixSeed } from '../music/rng';

// ---------------------------------------------------------------- public types

export type MaterialId = string; // ids from MATERIALS
export type Condition = 'new' | 'worn' | 'damaged' | 'destroyed' | 'weathered';
export type Era = '8-bit' | '16-bit' | '32-bit' | '1990s' | 'modern';
export type Lighting = 'neutral' | 'dramatic' | 'dark' | 'ambient' | 'emissive';
export type Overlay = 'rust' | 'dirt' | 'blood' | 'moss' | 'cracks' | 'scorch' | 'slime' | 'water-stains';

export interface MaterialInfo {
  id: string;
  name: string;
  keywords: string[];
  use: 'wall' | 'floor' | 'ceiling' | 'any';
  group: string;
}

export interface TexRequest {
  material: MaterialId;
  size: number;
  seed: number | string;
  condition?: Condition;
  era?: Era;
  lighting?: Lighting;
  overlays?: Overlay[];
  /** '#rrggbb' colours: when given, the result is mapped to these (Style Lock). */
  palette?: string[];
  /** '#rrggbb' hue/colour push. */
  tint?: string;
  /** -1..1 */
  brightness?: number;
  /** 0.. : a different layout of the same material. */
  variant?: number;
}

export interface RGBAImage {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

export interface TexResult {
  image: RGBAImage;
  /** Grey height field that matches the image. */
  height: RGBAImage;
  material: MaterialInfo;
  notes: string[];
  /** The glowing parts as colour on black (all black when nothing glows). */
  emissive: RGBAImage;
  /** Base surface guesses used by the approximated maps. */
  surface: { metallic: number; roughness: number };
  /** Per-pixel masks 0..1 (rust and wet/slimy areas), used by the approximated maps. */
  aux: { rust: Float32Array; wet: Float32Array };
}

export type MapKind = 'normal' | 'roughness' | 'metallic' | 'ao' | 'emissive' | 'height';
export interface MaterialMap {
  kind: MapKind;
  image: RGBAImage;
  provenance: 'generated' | 'derived' | 'approximated';
  note: string;
}

// ------------------------------------------------------------------- utilities

type RGB = [number, number, number];

const clamp = (v: number, a = 0, b = 1): number => (v < a ? a : v > b ? b : v);
const smooth = (a: number, b: number, v: number): number => {
  const t = clamp((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
const mod = (a: number, n: number): number => ((a % n) + n) % n;

function parseHex(s: string): RGB | null {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec((s || '').trim());
  if (!m) return null;
  let h = m[1];
  if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

/** Colour along a list of stops, t in 0..1. */
function ramp(stops: RGB[], t: number): RGB {
  const f = clamp(t) * (stops.length - 1);
  const i = Math.min(stops.length - 2, Math.floor(f));
  const k = f - i;
  const a = stops[i];
  const b = stops[i + 1];
  return [lerp(a[0], b[0], k), lerp(a[1], b[1], k), lerp(a[2], b[2], k)];
}

// -------------------------------------------------------------------- noise

/** Add periodic value noise (lattice px x py cells across the tile) into out. */
function addValueNoise(out: Float32Array, n: number, px: number, py: number, amp: number, rng: Rng): void {
  const lat = new Float32Array(px * py);
  for (let i = 0; i < lat.length; i++) lat[i] = rng.next();
  const x0 = new Int32Array(n);
  const x1 = new Int32Array(n);
  const fx = new Float32Array(n);
  const y0 = new Int32Array(n);
  const y1 = new Int32Array(n);
  const fy = new Float32Array(n);
  for (let x = 0; x < n; x++) {
    const u = (x * px) / n;
    const i = Math.floor(u);
    const f = u - i;
    fx[x] = f * f * f * (f * (f * 6 - 15) + 10);
    x0[x] = i % px;
    x1[x] = (i + 1) % px;
    const v = (x * py) / n;
    const j = Math.floor(v);
    const g = v - j;
    fy[x] = g * g * g * (g * (g * 6 - 15) + 10);
    y0[x] = (j % py) * px;
    y1[x] = ((j + 1) % py) * px;
  }
  for (let y = 0; y < n; y++) {
    const r0 = y0[y];
    const r1 = y1[y];
    const ty = fy[y];
    const row = y * n;
    for (let x = 0; x < n; x++) {
      const a = x0[x];
      const b = x1[x];
      const tx = fx[x];
      const top = lat[r0 + a] + (lat[r0 + b] - lat[r0 + a]) * tx;
      const bot = lat[r1 + a] + (lat[r1 + b] - lat[r1 + a]) * tx;
      out[row + x] += amp * (top + (bot - top) * ty);
    }
  }
}

function fbmField(n: number, px: number, py: number, oct: number, gain: number, stretch: number, rng: Rng): Float32Array {
  const out = new Float32Array(n * n);
  let amp = 1;
  let tot = 0;
  let ppx = Math.max(1, Math.round(px));
  let ppy = Math.max(1, Math.round(py));
  for (let o = 0; o < oct; o++) {
    addValueNoise(out, n, Math.min(ppx, n), Math.min(ppy, n), amp, rng);
    tot += amp;
    amp *= gain;
    ppx *= 2;
    ppy *= 2;
    if (ppx > n && ppy > n) break;
  }
  const inv = 1 / tot;
  for (let i = 0; i < out.length; i++) out[i] = clamp(0.5 + (out[i] * inv - 0.5) * stretch);
  return out;
}

// ------------------------------------------------------------- voronoi / grids

interface Vor {
  f1: Float32Array; // distance to nearest point, pixels
  f2: Float32Array; // distance to second nearest
  id: Float32Array; // random 0..1 per cell
  dx: Float32Array; // vector from the nearest point to this pixel
  dy: Float32Array;
  cw: number;
  ch: number;
}

/** Periodic Voronoi. shift=true offsets odd rows by half a cell (rows must be even): with jitter 0 it makes hexagons. */
function voronoi(n: number, cols: number, rows: number, jitter: number, shift: boolean, rng: Rng): Vor {
  const cw = n / cols;
  const ch = n / rows;
  const ptx = new Float32Array(cols * rows);
  const pty = new Float32Array(cols * rows);
  const rid = new Float32Array(cols * rows);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const i = r * cols + c;
      const sh = shift && r & 1 ? 0.5 : 0;
      ptx[i] = (c + 0.5 + sh + (rng.next() - 0.5) * jitter) * cw;
      pty[i] = (r + 0.5 + (rng.next() - 0.5) * jitter) * ch;
      rid[i] = rng.next();
    }
  }
  const f1 = new Float32Array(n * n);
  const f2 = new Float32Array(n * n);
  const id = new Float32Array(n * n);
  const dxA = new Float32Array(n * n);
  const dyA = new Float32Array(n * n);
  for (let y = 0; y < n; y++) {
    const cy = Math.min(rows - 1, Math.floor(y / ch));
    for (let x = 0; x < n; x++) {
      const cx = Math.min(cols - 1, Math.floor(x / cw));
      let m1 = 1e18;
      let m2 = 1e18;
      let bi = 0;
      let bx = 0;
      let by = 0;
      for (let dr = -1; dr <= 1; dr++) {
        const rr = cy + dr;
        const wr = mod(rr, rows);
        const oy = (rr - wr) * ch;
        for (let dc = -1; dc <= 1; dc++) {
          const cc = cx + dc;
          const wc = mod(cc, cols);
          const i = wr * cols + wc;
          const ddx = x + 0.5 - (ptx[i] + (cc - wc) * cw);
          const ddy = y + 0.5 - (pty[i] + oy);
          const d = ddx * ddx + ddy * ddy;
          if (d < m1) {
            m2 = m1;
            m1 = d;
            bi = i;
            bx = ddx;
            by = ddy;
          } else if (d < m2) m2 = d;
        }
      }
      const k = y * n + x;
      f1[k] = Math.sqrt(m1);
      f2[k] = Math.sqrt(m2);
      id[k] = rid[bi];
      dxA[k] = bx;
      dyA[k] = by;
    }
  }
  return { f1, f2, id, dx: dxA, dy: dyA, cw, ch };
}

interface GridSpec {
  bounds: number[]; // row boundaries 0..n
  cols: number[]; // cells per row
  offs: number[]; // offset of the row, in cells
  ids: Float32Array; // random per cell, index row*64+col
}
interface Grid {
  edge: Float32Array; // pixel distance to the nearest cell edge
  id: Float32Array;
  lx: Float32Array; // position inside the cell, px
  ly: Float32Array;
  cw: Float32Array;
  ch: Float32Array;
  row: Int32Array;
  col: Int32Array;
}

function uniformSpec(n: number, rows: number, cols: number, stagger: number, rng: Rng): GridSpec {
  const bounds: number[] = [];
  for (let r = 0; r <= rows; r++) bounds.push(Math.round((r * n) / rows));
  const ids = new Float32Array(rows * 64);
  for (let i = 0; i < ids.length; i++) ids[i] = rng.next();
  return { bounds, cols: new Array(rows).fill(cols), offs: Array.from({ length: rows }, (_, r) => (r & 1 ? stagger : 0)), ids };
}

function gridCells(n: number, spec: GridSpec, vertical = false): Grid {
  const N = n * n;
  const g: Grid = {
    edge: new Float32Array(N),
    id: new Float32Array(N),
    lx: new Float32Array(N),
    ly: new Float32Array(N),
    cw: new Float32Array(N),
    ch: new Float32Array(N),
    row: new Int32Array(N),
    col: new Int32Array(N),
  };
  const rowOf = new Int32Array(n);
  for (let r = 0; r < spec.cols.length; r++) for (let b = spec.bounds[r]; b < spec.bounds[r + 1]; b++) rowOf[b] = r;
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const a = vertical ? y : x; // along the row
      const b = vertical ? x : y; // across rows
      const r = rowOf[b];
      const cw = n / spec.cols[r];
      const b0 = spec.bounds[r];
      const b1 = spec.bounds[r + 1];
      const ox = (a + spec.offs[r] * cw) % n;
      const col = Math.min(spec.cols[r] - 1, Math.floor(ox / cw));
      const along = ox - col * cw + 0.5;
      const t = b - b0 + 0.5;
      const bt = b1 - b - 0.5;
      const i = y * n + x;
      g.edge[i] = Math.min(along, cw - along, t, bt);
      g.id[i] = spec.ids[r * 64 + (col & 63)];
      g.lx[i] = along;
      g.ly[i] = t;
      g.cw[i] = cw;
      g.ch[i] = b1 - b0;
      g.row[i] = r;
      g.col[i] = col;
    }
  }
  return g;
}

// ------------------------------------------------------------------- context

class Ctx {
  readonly N: number;
  readonly s: number;
  R: Float32Array;
  G: Float32Array;
  B: Float32Array;
  H: Float32Array;
  ER: Float32Array;
  EG: Float32Array;
  EB: Float32Array;
  rust: Float32Array;
  wet: Float32Array;
  private cache = new Map<string, Float32Array>();
  constructor(
    readonly n: number,
    readonly master: number,
    readonly variant: number,
  ) {
    this.N = n * n;
    this.s = n / 64;
    this.R = new Float32Array(this.N);
    this.G = new Float32Array(this.N);
    this.B = new Float32Array(this.N);
    this.H = new Float32Array(this.N).fill(0.5);
    this.ER = new Float32Array(this.N);
    this.EG = new Float32Array(this.N);
    this.EB = new Float32Array(this.N);
    this.rust = new Float32Array(this.N);
    this.wet = new Float32Array(this.N);
  }
  rng(label: string): Rng {
    return new Rng(mixSeed(this.master, hashString(label)));
  }
  /** Periodic fractal noise 0..1 (cached by name and shape). */
  fbm(label: string, px: number, py: number, oct = 4, gain = 0.5, stretch = 1.8): Float32Array {
    const key = `${label}|${px}|${py}|${oct}|${gain}|${stretch}`;
    let f = this.cache.get(key);
    if (!f) {
      f = fbmField(this.n, px, py, oct, gain, stretch, this.rng('fbm:' + label));
      this.cache.set(key, f);
    }
    return f;
  }
  white(label: string): Float32Array {
    const key = 'w|' + label;
    let f = this.cache.get(key);
    if (!f) {
      const r = this.rng('white:' + label);
      f = new Float32Array(this.N);
      for (let i = 0; i < f.length; i++) f[i] = r.next();
      this.cache.set(key, f);
    }
    return f;
  }
  vor(label: string, cols: number, rows: number, jitter: number, shift = false): Vor {
    const key = `v|${label}|${cols}|${rows}|${jitter}|${shift}`;
    let v = this.vcache.get(key);
    if (!v) {
      v = voronoi(this.n, cols, rows, jitter, shift, this.rng('vor:' + label));
      this.vcache.set(key, v);
    }
    return v;
  }
  private vcache = new Map<string, Vor>();
  set(i: number, c: RGB, k = 1): void {
    this.R[i] = c[0] * k;
    this.G[i] = c[1] * k;
    this.B[i] = c[2] * k;
  }
  mix(i: number, c: RGB, t: number): void {
    this.R[i] = lerp(this.R[i], c[0], t);
    this.G[i] = lerp(this.G[i], c[1], t);
    this.B[i] = lerp(this.B[i], c[2], t);
  }
  mul(i: number, k: number): void {
    this.R[i] *= k;
    this.G[i] *= k;
    this.B[i] *= k;
  }
  glow(i: number, c: RGB, k: number): void {
    this.ER[i] = Math.max(this.ER[i], c[0] * k);
    this.EG[i] = Math.max(this.EG[i], c[1] * k);
    this.EB[i] = Math.max(this.EB[i], c[2] * k);
  }
}

/** A soft round mark stamped on a mask, wrapping at the tile edges. */
function stamp(mask: Float32Array, n: number, cx: number, cy: number, r: number, v = 1, hard = 0.5): void {
  const x0 = Math.floor(cx - r - 1);
  const x1 = Math.ceil(cx + r + 1);
  const y0 = Math.floor(cy - r - 1);
  const y1 = Math.ceil(cy + r + 1);
  for (let y = y0; y <= y1; y++) {
    const yy = mod(y, n) * n;
    for (let x = x0; x <= x1; x++) {
      const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy) / r;
      if (d >= 1) continue;
      const a = smooth(1, hard, d) * v;
      const k = yy + mod(x, n);
      if (a > mask[k]) mask[k] = a;
    }
  }
}

/** Dripping streaks that run down from random points, wrapping vertically. */
function drips(c: Ctx, label: string, count: number, minLen: number, maxLen: number, width: number): Float32Array {
  const n = c.n;
  const m = new Float32Array(c.N);
  const r = c.rng('drips:' + label);
  for (let d = 0; d < count; d++) {
    const x0 = r.range(0, n);
    const y0 = r.range(0, n);
    const len = r.range(minLen, maxLen);
    const w = width * r.range(0.6, 1.3);
    const ph = r.range(0, 6.28);
    for (let t = 0; t < len; t++) {
      const k = t / len;
      const wob = Math.sin(ph + t * 0.18) * w * 0.6;
      const ww = w * (0.55 + 0.45 * (1 - k)) * (1 + 0.25 * Math.sin(t * 0.45 + ph));
      stamp(m, n, x0 + wob, y0 + t, Math.max(0.8, ww), 1 - k * 0.35, 0.3);
    }
    stamp(m, n, x0 + Math.sin(ph + len * 0.18) * w * 0.6, y0 + len, w * 1.35, 1, 0.45);
  }
  return m;
}

/** Periodic bump near the bottom of the tile (0..1), for moss and dirt that gather low. */
const lowWeight = (y: number, n: number): number => 0.5 + 0.5 * Math.cos(((y / n - 0.82) * 2 * Math.PI) % (2 * Math.PI));

// ----------------------------------------------------------------- materials

interface MatDef {
  info: MaterialInfo;
  gen: (c: Ctx) => void;
  /** 0..1 guesses for the approximated maps. */
  metal: number;
  rough: number;
  /** How much wear, cracks and rust make sense on it (0..1). */
  wear: number;
  /** Colour used for glowing seams under 'emissive' lighting when the material has no lights of its own. */
  accent: RGB;
}

function px(c: Ctx, fn: (i: number, x: number, y: number) => void): void {
  const n = c.n;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) fn(y * n + x, x, y);
}

const fract = (v: number): number => v - Math.floor(v);

/** Rivet or bolt heads inside grid cells. */
function rivets(c: Ctx, g: Grid, inset: number, r: number, mid: boolean, col: RGB = [150, 156, 164]): void {
  px(c, (i) => {
    const lx = g.lx[i];
    const ly = g.ly[i];
    const cw = g.cw[i];
    const ch = g.ch[i];
    const ax = Math.min(lx, cw - lx);
    const ay = Math.min(ly, ch - ly);
    let d = Math.hypot(ax - inset, ay - inset);
    if (mid) d = Math.min(d, Math.hypot(lx - cw / 2, ay - inset), Math.hypot(ax - inset, ly - ch / 2));
    if (d < r) {
      const t = d / r;
      const dome = Math.sqrt(1 - t * t);
      c.H[i] = Math.max(c.H[i], 0.72 + 0.28 * dome);
      c.mix(i, col, 0.7 * dome);
      if (t > 0.78) c.mul(i, 0.65);
    }
  });
}

/** Mortar/seam height profile from the edge distance. */
const bevelH = (edge: number, gap: number, bev: number): number => smooth(gap * 0.5, gap * 0.5 + bev, edge);

function concreteBase(c: Ctx, base: RGB, k = 1): void {
  const a = c.fbm('cb-a', 4, 4, 5);
  const b = c.fbm('cb-b', 16, 16, 3);
  const w = c.white('cb-w');
  const pit = c.fbm('cb-p', 24, 24, 2);
  const st = c.fbm('cb-s', 24, 3, 3);
  px(c, (i) => {
    const p = smooth(0.7, 0.8, pit[i]);
    const l = (0.9 + 0.55 * (a[i] - 0.5) + 0.3 * (b[i] - 0.5) + (w[i] - 0.5) * 0.12 + (st[i] - 0.5) * 0.12) * (1 - 0.4 * p) * k;
    c.R[i] = base[0] * l * (1 + 0.04 * (b[i] - 0.5));
    c.G[i] = base[1] * l;
    c.B[i] = base[2] * l * (1 - 0.04 * (b[i] - 0.5));
    c.H[i] = 0.45 * a[i] + 0.25 * b[i] - 0.2 * p + 0.2;
  });
}

function genConcrete(c: Ctx): void {
  const tints: RGB[] = [
    [134, 132, 126],
    [118, 124, 128],
    [140, 130, 118],
  ];
  concreteBase(c, tints[c.variant % 3]);
}

function genConcretePanels(c: Ctx): void {
  const v = c.variant % 3;
  const rows = [2, 3, 2][v];
  const cols = [2, 2, 1][v];
  concreteBase(c, [128, 128, 124], 0.95);
  const g = gridCells(c.n, uniformSpec(c.n, rows, cols, 0, c.rng('cp')), false);
  const gap = Math.max(1.2, 2 * c.s);
  px(c, (i) => {
    const e = g.edge[i];
    const h = bevelH(e, gap, 2.5 * c.s);
    c.H[i] = 0.1 + 0.6 * h + 0.2 * c.H[i] * h;
    if (e < gap * 0.5) c.mul(i, 0.35);
    else {
      c.mul(i, 0.88 + 0.22 * g.id[i]);
      if (e < gap * 0.5 + 1.2 * c.s) c.mul(i, 1.08);
    }
  });
  rivets(c, g, 4 * c.s, 1.5 * c.s, false, [95, 95, 92]);
}

function genBrick(c: Ctx): void {
  const v = c.variant % 3;
  const rows = [8, 10, 6][v];
  const cols = [4, 4, 3][v];
  const g = gridCells(c.n, uniformSpec(c.n, rows, cols, 0.5, c.rng('brick')), false);
  const stops: RGB[] = [
    [
      [120, 46, 36],
      [158, 74, 52],
      [176, 98, 66],
    ],
    [
      [96, 56, 46],
      [128, 78, 60],
      [150, 100, 76],
    ],
    [
      [74, 74, 82],
      [110, 108, 112],
      [140, 134, 128],
    ],
  ][v] as RGB[];
  const grain = c.fbm('br-g', 16, 16, 3);
  const big = c.fbm('br-b', 6, 6, 3);
  const w = c.white('br-w');
  const gap = Math.max(1.3, 1.8 * c.s);
  px(c, (i) => {
    const e = g.edge[i];
    if (e < gap * 0.5) {
      const l = 0.78 + 0.3 * grain[i] + (w[i] - 0.5) * 0.15;
      c.set(i, [150, 146, 136], l);
      c.H[i] = 0.12 + 0.12 * grain[i];
    } else {
      const col = ramp(stops, g.id[i]);
      const l = 0.84 + 0.25 * fract(g.id[i] * 7.31) + (grain[i] - 0.5) * 0.35 + (big[i] - 0.5) * 0.15 + (w[i] - 0.5) * 0.1;
      c.set(i, col, l);
      const rim = e - gap * 0.5;
      c.H[i] = 0.5 + 0.28 * smooth(0, 2 * c.s, rim) + 0.12 * (grain[i] - 0.5);
      if (rim < 0.9 * c.s && grain[i] > 0.62) c.mix(i, [150, 146, 136], 0.5); // chipped corners
    }
  });
}

function genStoneBlocks(c: Ctx): void {
  const n = c.n;
  const r = c.rng('sb');
  const k = [4, 3, 5][c.variant % 3];
  const wts: number[] = [];
  for (let i = 0; i < k; i++) wts.push(r.range(0.75, 1.3));
  const tot = wts.reduce((a, b) => a + b, 0);
  const bounds = [0];
  let acc = 0;
  for (let i = 0; i < k; i++) {
    acc += wts[i] / tot;
    bounds.push(i === k - 1 ? n : Math.round(acc * n));
  }
  const ids = new Float32Array(k * 64);
  for (let i = 0; i < ids.length; i++) ids[i] = r.next();
  const spec: GridSpec = { bounds, cols: bounds.slice(0, k).map(() => r.pick([2, 3, 3])), offs: bounds.slice(0, k).map(() => r.next()), ids };
  const g = gridCells(n, spec, false);
  const grain = c.fbm('sb-g', 10, 10, 4);
  const big = c.fbm('sb-b', 4, 4, 3);
  const w = c.white('sb-w');
  const gap = Math.max(1.5, 2.2 * c.s);
  const stops: RGB[] = [
    [104, 102, 100],
    [142, 138, 130],
    [128, 120, 106],
  ];
  px(c, (i) => {
    const e = g.edge[i];
    if (e < gap * 0.5) {
      c.set(i, [34, 33, 32], 0.8 + 0.4 * grain[i]);
      c.H[i] = 0.05;
    } else {
      const col = ramp(stops, g.id[i]);
      const l = 0.85 + (grain[i] - 0.5) * 0.45 + (big[i] - 0.5) * 0.25 + (w[i] - 0.5) * 0.1;
      c.set(i, col, l);
      const rim = e - gap * 0.5;
      c.H[i] = 0.45 + 0.35 * smooth(0, 3 * c.s, rim) + 0.15 * (grain[i] - 0.5);
      if (rim < 1.6 * c.s) c.mul(i, 0.82 + 0.15 * smooth(0, 1.6 * c.s, rim));
    }
  });
}

function genCobble(c: Ctx): void {
  const cnt = [7, 6, 8][c.variant % 3];
  const v = c.vor('cobble', cnt, cnt, 0.8);
  const grain = c.fbm('cb-g', 14, 14, 3);
  const w = c.white('cb-w');
  const gap = Math.max(1.2, 1.5 * c.s);
  const stops: RGB[] = [
    [88, 86, 84],
    [128, 120, 110],
    [150, 140, 122],
  ];
  px(c, (i) => {
    const d = (v.f2[i] - v.f1[i]) * 0.5;
    if (d < gap) {
      c.set(i, [46, 42, 36], 0.8 + 0.5 * grain[i]);
      c.H[i] = 0.05;
    } else {
      const col = ramp(stops, fract(v.id[i] * 5.7));
      const dome = Math.pow(clamp((d - gap) / (v.cw * 0.28)), 0.6);
      c.set(i, col, 0.75 + 0.3 * dome + (grain[i] - 0.5) * 0.35 + (w[i] - 0.5) * 0.1);
      c.H[i] = 0.2 + 0.7 * dome + 0.06 * grain[i];
    }
  });
}

function genMarble(c: Ctx): void {
  const v = c.variant % 3;
  const light: RGB[] = [
    [226, 224, 218],
    [34, 34, 38],
    [64, 112, 86],
  ];
  const vein: RGB[] = [
    [110, 112, 120],
    [200, 196, 188],
    [214, 226, 214],
  ];
  const warp = c.fbm('m-warp', 3, 3, 4);
  const warp2 = c.fbm('m-warp2', 6, 6, 3);
  const cloud = c.fbm('m-cloud', 5, 5, 4);
  const ks = [
    [2, 3],
    [3, 2],
    [2, 1],
  ][v];
  const g = gridCells(c.n, uniformSpec(c.n, 2, 2, 0, c.rng('marble')), false);
  const n = c.n;
  const gap = Math.max(1, 1.1 * c.s);
  px(c, (i, x, y) => {
    const ph = 2 * Math.PI * ((ks[0] * x) / n + (ks[1] * y) / n) + 6 * warp[i] + g.id[i] * 6;
    const sn = Math.sin(ph);
    const main = Math.exp(-sn * sn * 40);
    const ph2 = 2 * Math.PI * ((5 * x) / n - (4 * y) / n) + 4 * warp2[i] + g.id[i] * 9;
    const fine = Math.exp(-Math.pow(Math.sin(ph2), 2) * 80) * 0.6;
    const vv = clamp(main * 0.9 + fine);
    c.set(i, light[v], 0.92 + 0.14 * cloud[i]);
    c.mix(i, vein[v], vv * 0.75);
    c.H[i] = 0.6 + 0.02 * cloud[i];
    if (g.edge[i] < gap * 0.5) {
      c.mul(i, 0.45);
      c.H[i] = 0.2;
    } else if (g.edge[i] < gap * 0.5 + 0.9 * c.s) c.H[i] = 0.5;
    c.wet[i] = 0.3;
  });
}

function genCaveRock(c: Ctx): void {
  const cnt = [6, 5, 7][c.variant % 3];
  const v = c.vor('cave', cnt, cnt, 1);
  const rough = c.fbm('cave-r', 12, 12, 4);
  const big = c.fbm('cave-b', 3, 3, 3);
  const stops: RGB[] = [
    [52, 46, 42],
    [96, 86, 76],
    [132, 120, 104],
  ];
  const gap = Math.max(1.2, 1.4 * c.s);
  px(c, (i) => {
    const d = (v.f2[i] - v.f1[i]) * 0.5;
    const ang = v.id[i] * 6.283;
    const slope = (v.dx[i] * Math.cos(ang) + v.dy[i] * Math.sin(ang)) / v.cw;
    const face = fract(v.id[i] * 13.7);
    const l = 0.62 + 0.45 * face + slope * 0.9 + (rough[i] - 0.5) * 0.5 + (big[i] - 0.5) * 0.2;
    c.set(i, ramp(stops, clamp(l - 0.2)), 0.85 + 0.3 * l);
    c.H[i] = 0.3 + 0.4 * face + slope * 0.5 + 0.2 * smooth(0, 4 * c.s, d) + 0.12 * rough[i];
    if (d < gap) c.mul(i, 0.4 + 0.5 * (d / gap));
  });
}

function genHellStone(c: Ctx): void {
  const cnt = [5, 6, 4][c.variant % 3];
  const v = c.vor('hell', cnt, cnt, 0.95);
  const rough = c.fbm('hell-r', 12, 12, 4);
  const big = c.fbm('hell-b', 4, 4, 3);
  const wob = c.fbm('hell-w', 8, 8, 3);
  px(c, (i) => {
    const d = (v.f2[i] - v.f1[i]) * 0.5 + (wob[i] - 0.5) * 2.2 * c.s;
    const face = fract(v.id[i] * 9.1);
    const l = 0.55 + 0.5 * face + (rough[i] - 0.5) * 0.6 + (big[i] - 0.5) * 0.3;
    c.set(i, [70, 38, 34], l);
    c.H[i] = 0.35 + 0.35 * face + 0.25 * smooth(0, 4 * c.s, d) + 0.12 * rough[i];
    const gw = 1.7 * c.s * (0.7 + 0.9 * big[i]);
    if (d < gw) {
      const t = 1 - d / gw;
      const lava = ramp(
        [
          [120, 20, 8],
          [230, 80, 14],
          [255, 190, 50],
        ],
        t,
      );
      c.set(i, lava, 1);
      c.glow(i, lava, 0.95);
      c.H[i] = 0.1;
    } else if (d < gw + 2 * c.s) {
      const t = 1 - (d - gw) / (2 * c.s);
      c.mix(i, [190, 60, 20], 0.35 * t);
      c.glow(i, [150, 40, 10], 0.25 * t);
    }
  });
}

function genAsphalt(c: Ctx): void {
  const a = c.fbm('as-a', 5, 5, 4);
  const w = c.white('as-w');
  const w2 = c.white('as-w2');
  const line = c.variant % 2 === 1;
  const n = c.n;
  px(c, (i, _x, y) => {
    let l = 0.7 + 0.5 * (a[i] - 0.5) + (w[i] - 0.5) * 0.3;
    if (w2[i] > 0.9) l += 0.9 * (w2[i] - 0.9) * 10; // light stones
    else if (w2[i] < 0.05) l *= 0.6;
    c.set(i, [78, 78, 84], l);
    c.H[i] = 0.4 + 0.25 * a[i] + (w[i] > 0.9 ? 0.2 : 0) + (w2[i] > 0.9 ? 0.15 : 0);
    if (line && Math.abs(y + 0.5 - n * 0.5) < 2.2 * c.s) c.mix(i, [210, 190, 80], w[i] > 0.3 ? 0.85 : 0.45); // worn painted line
  });
}

function genGravel(c: Ctx): void {
  const cnt = [14, 12, 16][c.variant % 3];
  const v = c.vor('gravel', cnt, cnt, 1);
  const w = c.white('gr-w');
  const stops: RGB[] = [
    [74, 70, 66],
    [124, 116, 104],
    [158, 146, 128],
  ];
  px(c, (i) => {
    const d = (v.f2[i] - v.f1[i]) * 0.5;
    const dome = Math.pow(clamp(d / (v.cw * 0.35)), 0.7);
    const col = ramp(stops, fract(v.id[i] * 3.7));
    c.set(i, col, (0.45 + 0.65 * dome) * (0.9 + 0.2 * fract(v.id[i] * 17.3)) * (0.94 + 0.12 * w[i]));
    c.H[i] = 0.1 + 0.8 * dome;
  });
}

// ---- metals

function steelBase(c: Ctx, base: RGB): void {
  const brush = c.fbm('st-brush', 2, c.n / 2, 2);
  const blot = c.fbm('st-blot', 4, 4, 4);
  const w = c.white('st-w');
  px(c, (i) => {
    const l = 0.92 + (brush[i] - 0.5) * 0.28 + (blot[i] - 0.5) * 0.22 + (w[i] - 0.5) * 0.05;
    c.set(i, base, l);
    c.H[i] = 0.55 + 0.05 * blot[i];
  });
}

function genMetalPlate(c: Ctx): void {
  const v = c.variant % 3;
  const rows = [2, 3, 2][v];
  const cols = [2, 2, 3][v];
  const bases: RGB[] = [
    [112, 118, 126],
    [128, 124, 116],
    [92, 106, 120],
  ];
  steelBase(c, bases[v]);
  const g = gridCells(c.n, uniformSpec(c.n, rows, cols, 0, c.rng('mp')), false);
  const gap = Math.max(1.2, 1.6 * c.s);
  px(c, (i) => {
    const e = g.edge[i];
    if (e < gap * 0.5) {
      c.mul(i, 0.35);
      c.H[i] = 0.1;
    } else {
      c.mul(i, 0.9 + 0.2 * g.id[i]);
      c.H[i] = 0.55 + 0.3 * smooth(gap * 0.5, gap * 0.5 + 2.2 * c.s, e) + (c.H[i] - 0.55);
    }
  });
  rivets(c, g, 4 * c.s, 1.6 * c.s, true);
}

function genDiamondPlate(c: Ctx): void {
  const cnt = [8, 6, 10][c.variant % 3];
  const n = c.n;
  steelBase(c, [136, 142, 148]);
  const s2 = Math.SQRT1_2;
  px(c, (i, x, y) => {
    const fx = ((x + 0.5) * cnt) / n;
    const fy = ((y + 0.5) * cnt) / n;
    const cx = Math.floor(fx);
    const cy = Math.floor(fy);
    const u = fx - cx - 0.5;
    const v = fy - cy - 0.5;
    const flip = (cx + cy) & 1;
    const a = (flip ? u + v : u - v) * s2; // along the lug
    const b = (flip ? u - v : u + v) * s2; // across the lug
    const d = Math.max(Math.abs(a) / 0.46, Math.abs(b) / 0.13);
    const lug = 1 - smooth(0.7, 1, d);
    c.H[i] = 0.35 + 0.6 * lug;
    c.mul(i, 0.86 + 0.2 * lug);
  });
}

function genCorrugated(c: Ctx): void {
  const k = [8, 6, 10][c.variant % 3];
  const n = c.n;
  const cols: RGB[] = [
    [124, 132, 134],
    [78, 102, 128],
    [138, 74, 58],
  ];
  steelBase(c, cols[c.variant % 3]);
  const streak = c.fbm('co-s', n / 3, 3, 3);
  const g = gridCells(n, uniformSpec(n, 2, 1, 0, c.rng('co')), false);
  px(c, (i, x) => {
    const ph = (2 * Math.PI * k * (x + 0.5)) / n;
    const sw = 0.5 + 0.5 * Math.sin(ph);
    c.H[i] = 0.15 + 0.7 * sw;
    c.mul(i, 0.9 + 0.2 * sw + (streak[i] - 0.5) * 0.25);
    const e = Math.min(g.ly[i], g.ch[i] - g.ly[i]);
    if (e < 0.9 * c.s) {
      c.mul(i, 0.4);
      c.H[i] = 0.05;
    } else if (sw > 0.93 && Math.abs(e - 2.6 * c.s) < 1.2 * c.s) {
      c.mul(i, 1.25); // a bolt on every ridge along the sheet seam
      c.H[i] = 1;
    }
  });
}

function genRusted(c: Ctx): void {
  genMetalPlate(c);
  applyRust(c, 1.7);
}

function genGrate(c: Ctx): void {
  const n = c.n;
  const v = c.variant % 3;
  const cnt = [6, 5, 6][v];
  const round = v === 2;
  const bw = v === 1 ? 0.2 : 0.16;
  const blot = c.fbm('gr-b', 4, 4, 3);
  const w = c.white('gr-w');
  px(c, (i, x, y) => {
    const fx = ((x + 0.5) * cnt) / n;
    const fy = ((y + 0.5) * cnt) / n;
    const u = fx - Math.floor(fx);
    const vv = fy - Math.floor(fy);
    const eu = Math.min(u, 1 - u);
    const ev = Math.min(vv, 1 - vv);
    let into: number; // how far inside the bar (cell units), negative in the hole
    if (round) into = Math.hypot(u - 0.5, vv - 0.5) - 0.3;
    else into = bw - Math.min(eu, ev);
    if (into > 0) {
      c.set(i, [118, 124, 130], 0.85 + (blot[i] - 0.5) * 0.4 + (w[i] - 0.5) * 0.08);
      c.H[i] = 0.55 + 0.4 * smooth(0, 0.07, into);
      if (!round && eu < bw && ev < bw) {
        c.mul(i, 1.12); // the weld where the bars cross
        c.H[i] = 1;
      }
    } else {
      c.set(i, [16, 20, 26], 0.8 + 0.5 * blot[i]);
      c.H[i] = 0;
    }
  });
}

function genHazard(c: Ctx): void {
  const n = c.n;
  const k = [4, 3, 5][c.variant % 3];
  const w = c.white('hz-w');
  const w2 = c.white('hz-w2');
  const blot = c.fbm('hz-b', 6, 6, 4);
  px(c, (i, x, y) => {
    const t = fract(((x + y + 1) * k) / n);
    const yellow = t < 0.5;
    const dEdge = Math.min(Math.abs(t - 0.5), Math.min(t, 1 - t)) * (n / k) * Math.SQRT1_2;
    const base: RGB = yellow ? [232, 182, 18] : [28, 28, 30];
    c.set(i, base, 0.9 + (w[i] - 0.5) * 0.14 + (blot[i] - 0.5) * 0.2);
    const worn = smooth(0.74, 0.84, blot[i] * 0.7 + w2[i] * 0.4); // paint worn through to steel
    if (worn > 0) c.mix(i, [96, 98, 104], worn * 0.9);
    c.H[i] = 0.5 + (yellow ? 0.08 : 0) - worn * 0.12 + smooth(0, 1.2 * c.s, dEdge) * 0.04;
  });
  const g = gridCells(n, uniformSpec(n, 2, 1, 0, c.rng('hz')), false);
  px(c, (i) => {
    const e = Math.min(g.ly[i], g.ch[i] - g.ly[i]);
    if (e < 0.8 * c.s) {
      c.mul(i, 0.4);
      c.H[i] = 0.1;
    }
  });
}

// ---- tech and alien

function genTechPanel(c: Ctx): void {
  const n = c.n;
  const rows = [3, 4, 3][c.variant % 3];
  const cols = [3, 3, 4][c.variant % 3];
  const g = gridCells(n, uniformSpec(n, rows, cols, 0, c.rng('tech')), false);
  const blot = c.fbm('tp-b', 5, 5, 4);
  const w = c.white('tp-w');
  const gap = Math.max(1.2, 1.5 * c.s);
  const hueOpts: RGB[] = [
    [70, 255, 150],
    [90, 200, 255],
    [255, 160, 60],
  ];
  const glowC = hueOpts[c.variant % 3];
  px(c, (i) => {
    const e = g.edge[i];
    const kind = Math.floor(g.id[i] * 5);
    c.set(i, [64, 72, 88], 0.9 + (blot[i] - 0.5) * 0.3 + (w[i] - 0.5) * 0.05);
    if (e < gap * 0.5) {
      c.mul(i, 0.3);
      c.H[i] = 0.05;
      return;
    }
    c.H[i] = 0.5 + 0.3 * smooth(gap * 0.5, gap * 0.5 + 2 * c.s, e);
    const lx = g.lx[i] / g.cw[i];
    const ly = g.ly[i] / g.ch[i];
    const m = 0.14;
    const inside = lx > m && lx < 1 - m && ly > m && ly < 1 - m;
    if (kind === 1 && inside) {
      // screen with lines of readout
      const line = Math.floor(((ly - m) / (1 - 2 * m)) * 7);
      const fill = fract(Math.sin((g.row[i] * 7 + g.col[i] * 13 + line * 3.7) * 12.9898) * 43758.5);
      const bar = (lx - m) / (1 - 2 * m) < 0.15 + fill * 0.8 && fract(((ly - m) / (1 - 2 * m)) * 7) < 0.6;
      c.set(i, [10, 26, 30], 1);
      c.H[i] = 0.35;
      if (bar) {
        c.set(i, glowC, 0.8);
        c.glow(i, glowC, 0.85);
      }
    } else if (kind === 2 && inside) {
      const slit = fract(ly * 7 + 0.1) < 0.45;
      c.set(i, slit ? [10, 10, 14] : [70, 78, 92], 1);
      c.H[i] = slit ? 0.05 : 0.6;
    } else if (kind === 3 && inside) {
      const cx = Math.floor(((lx - m) / (1 - 2 * m)) * 3);
      const cy = Math.floor(((ly - m) / (1 - 2 * m)) * 2);
      const u = ((lx - m) / (1 - 2 * m)) * 3 - cx - 0.5;
      const v = ((ly - m) / (1 - 2 * m)) * 2 - cy - 0.5;
      const rr = Math.hypot(u * g.cw[i], v * g.ch[i] * 1.5) / (1.8 * c.s);
      if (rr < 1) {
        const lit = fract(Math.sin((g.row[i] * 5 + g.col[i] * 11 + cx * 3 + cy * 7) * 78.233) * 9999) > 0.45;
        const colr: RGB = lit ? (cx % 2 ? [255, 70, 50] : glowC) : [50, 56, 60];
        c.set(i, colr, lit ? 1 : 0.9);
        c.H[i] = 0.8;
        if (lit) c.glow(i, colr, 0.9);
      }
    } else if (kind === 4 && ly > 0.4 && ly < 0.6 && lx > 0.1 && lx < 0.9) {
      c.set(i, [230, 245, 255], 1);
      c.glow(i, [200, 230, 255], 1);
      c.H[i] = 0.4;
    }
  });
  rivets(c, g, 2.6 * c.s, 1.1 * c.s, false, [120, 126, 138]);
}

function genCircuit(c: Ctx): void {
  const n = c.n;
  const cnt = 16;
  const cell = n / cnt;
  const r = c.rng('pcb');
  const hT = new Uint8Array(cnt * cnt);
  const vT = new Uint8Array(cnt * cnt);
  for (let i = 0; i < cnt * cnt; i++) {
    hT[i] = r.chance(0.42) ? 1 : 0;
    vT[i] = r.chance(0.38) ? 1 : 0;
  }
  const chip = new Int8Array(cnt * cnt).fill(-1);
  const nChips = 4 + (c.variant % 3);
  for (let k = 0; k < nChips; k++) {
    const w = r.pick([2, 3, 4]);
    const h = r.pick([2, 3]);
    const a = r.int(0, cnt - 1);
    const b = r.int(0, cnt - 1);
    for (let dy = 0; dy < h; dy++) for (let dx = 0; dx < w; dx++) chip[((b + dy) % cnt) * cnt + ((a + dx) % cnt)] = k;
  }
  const lw = Math.max(0.7, cell * 0.16);
  const green: RGB[] = [
    [20, 92, 52],
    [24, 70, 110],
    [110, 30, 34],
  ];
  const w = c.white('pcb-w');
  const blot = c.fbm('pcb-b', 4, 4, 3);
  const base = green[c.variant % 3];
  px(c, (i, x, y) => {
    const cx = Math.floor(x / cell);
    const cy = Math.floor(y / cell);
    const ci = cy * cnt + cx;
    const lx = x + 0.5 - cx * cell;
    const ly = y + 0.5 - cy * cell;
    c.set(i, base, 0.82 + (blot[i] - 0.5) * 0.3 + (w[i] - 0.5) * 0.06);
    c.H[i] = 0.4;
    if (chip[ci] >= 0) {
      const lN = chip[cy * cnt + ((cx - 1 + cnt) % cnt)] !== chip[ci];
      const rN = chip[cy * cnt + ((cx + 1) % cnt)] !== chip[ci];
      const pin = Math.min(lx, cell - lx) < cell * 0.2 && fract(ly / (cell * 0.5)) < 0.5;
      if (pin && ((lx < cell * 0.5 && lN) || (lx >= cell * 0.5 && rN))) {
        c.set(i, [190, 190, 196], 1);
        c.H[i] = 0.7;
      } else {
        c.set(i, [24, 24, 28], 0.85 + 0.3 * blot[i]);
        c.H[i] = 0.85;
        if (Math.min(lx, ly) < 0.7 * c.s) c.mul(i, 1.5);
      }
      return;
    }
    let trace = false;
    if (hT[ci] && Math.abs(ly - cell * 0.5) < lw) trace = true;
    if (vT[ci] && Math.abs(lx - cell * 0.5) < lw) trace = true;
    const dc = Math.hypot(lx - cell * 0.5, ly - cell * 0.5);
    const pad = dc < lw * 1.9 && (hT[ci] || vT[ci]);
    if (trace || pad) {
      c.set(i, [200, 170, 80], 0.85 + 0.25 * blot[i]);
      c.H[i] = 0.62;
      if (pad && dc < lw * 0.8) {
        c.set(i, [20, 24, 20], 1);
        c.H[i] = 0.2;
      }
    }
    if ((cx * 5 + cy * 3) % 11 === 0 && Math.hypot(lx - cell * 0.3, ly - cell * 0.3) < cell * 0.14) {
      const led: RGB = (cx + cy) % 2 ? [255, 50, 40] : [70, 255, 110];
      c.set(i, led, 1);
      c.glow(i, led, 0.95);
      c.H[i] = 0.9;
    }
  });
}

function genHexAlien(c: Ctx): void {
  const cols = [5, 4, 6][c.variant % 3];
  const rows = Math.max(2, 2 * Math.round((cols * 1.1547) / 2));
  const v = c.vor('hex', cols, rows, 0, true);
  const blot = c.fbm('hx-b', 5, 5, 4);
  const w = c.white('hx-w');
  const glows: RGB[] = [
    [60, 255, 190],
    [190, 90, 255],
    [255, 90, 120],
  ];
  const gc = glows[c.variant % 3];
  const body: RGB[] = [
    [52, 58, 74],
    [60, 46, 78],
    [70, 44, 54],
  ];
  const hexR = v.cw * 0.5;
  px(c, (i) => {
    const d = (v.f2[i] - v.f1[i]) * 0.5;
    const gap = 1.1 * c.s;
    c.set(i, body[c.variant % 3], 0.85 + (blot[i] - 0.5) * 0.3 + (w[i] - 0.5) * 0.05);
    if (d < gap) {
      c.set(i, gc, 0.9); // glowing seam
      c.glow(i, gc, 0.9);
      c.H[i] = 0.05;
      return;
    }
    c.H[i] = 0.5 + 0.35 * smooth(0, 3 * c.s, d - gap);
    if (Math.abs(d - hexR * 0.55) < 0.7 * c.s) {
      c.mul(i, 0.45);
      c.H[i] = 0.4;
    }
    if (d > hexR * 0.55) {
      c.H[i] = 0.9;
      c.mul(i, 1.08);
      if (v.id[i] > 0.62 && v.f1[i] < hexR * 0.42) {
        const t = 1 - v.f1[i] / (hexR * 0.42);
        c.mix(i, gc, 0.5 + 0.5 * t);
        c.glow(i, gc, 0.5 + 0.5 * t);
        c.H[i] = 0.7;
      }
    }
  });
}

function genFlesh(c: Ctx): void {
  const cols = [6, 5, 7][c.variant % 3];
  const v = c.vor('flesh', cols, cols, 1);
  const wob = c.fbm('fl-w', 7, 7, 3);
  const vein = c.fbm('fl-v', 5, 5, 4);
  const mott = c.fbm('fl-m', 10, 10, 3);
  const w = c.white('fl-w2');
  const skin: RGB[][] = [
    [
      [112, 28, 42],
      [188, 84, 90],
    ],
    [
      [70, 40, 96],
      [150, 100, 160],
    ],
    [
      [84, 100, 40],
      [170, 170, 100],
    ],
  ];
  const st = skin[c.variant % 3];
  px(c, (i) => {
    const d = (v.f2[i] - v.f1[i]) * 0.5 + (wob[i] - 0.5) * 3 * c.s;
    const dome = Math.pow(clamp(d / (v.cw * 0.4)), 0.7);
    c.set(i, ramp(st, 0.2 + 0.5 * dome + (mott[i] - 0.5) * 0.5), 0.75 + 0.3 * dome);
    c.H[i] = 0.15 + 0.7 * dome;
    const vv = Math.abs(vein[i] - 0.5);
    if (vv < 0.04) {
      c.mix(i, [60, 10, 40], 0.85 * (1 - vv / 0.04));
      c.H[i] -= 0.1;
    }
    if (d < 1.6 * c.s) {
      c.set(i, [48, 8, 20], 0.8 + 0.4 * mott[i]);
      c.H[i] = 0.03;
    }
    if (dome > 0.8 && w[i] > 0.93) c.mix(i, [255, 230, 230], 0.6);
    if (d < 0.9 * c.s) c.mul(i, 0.45);
    c.wet[i] = 0.8;
  });
}

// ---- wood and organic

function woodGrain(c: Ctx, along: boolean, label: string, dark: RGB, light: RGB): (i: number, x: number, y: number, tone: number) => RGB {
  const n = c.n;
  const warp = along ? c.fbm(label + 'w', 2, 8, 3) : c.fbm(label + 'w', 8, 2, 3);
  const fine = along ? c.fbm(label + 'f', 3, n / 2, 2) : c.fbm(label + 'f', n / 2, 3, 2);
  return (i, x, y, tone) => {
    const t = along ? y : x;
    const line = 0.5 + 0.5 * Math.sin((2 * Math.PI * 18 * (t + 0.5)) / n + 6 * warp[i]);
    return ramp([dark, light], clamp(0.35 + 0.35 * line + 0.4 * (fine[i] - 0.5) + tone));
  };
}

function genWoodPlanks(c: Ctx): void {
  const n = c.n;
  const r = c.rng('planks');
  const k = [5, 4, 6][c.variant % 3];
  const vertical = c.variant % 2 === 1;
  const spec = uniformSpec(n, k, 1, 0, r);
  spec.cols = spec.cols.map(() => r.pick([1, 2, 2]));
  spec.offs = spec.offs.map(() => r.next());
  const g = gridCells(n, spec, vertical);
  const grain = woodGrain(c, !vertical, 'pl', [86, 56, 34], [168, 120, 76]);
  const knots: { x: number; y: number; r: number }[] = [];
  for (let i = 0; i < 3; i++) knots.push({ x: r.range(0, n), y: r.range(0, n), r: r.range(2, 4) * c.s });
  const w = c.white('pl-w');
  const gap = Math.max(1, 1.2 * c.s);
  px(c, (i, x, y) => {
    let tone = (g.id[i] - 0.5) * 0.35;
    for (const kk of knots) {
      const dx = Math.abs(x + 0.5 - kk.x);
      const dy = Math.abs(y + 0.5 - kk.y);
      const d = Math.hypot(Math.min(dx, n - dx), Math.min(dy, n - dy)) / kk.r;
      if (d < 1.0) tone -= 0.25 * (0.5 + 0.5 * Math.sin(d * 11));
    }
    c.set(i, grain(i, x, y, tone), 0.95 + (w[i] - 0.5) * 0.08);
    const e = g.edge[i];
    if (e < gap * 0.5) {
      c.mul(i, 0.3);
      c.H[i] = 0.05;
    } else c.H[i] = (0.55 + 0.1 * (g.id[i] - 0.5)) * (0.75 + 0.25 * smooth(gap * 0.5, gap * 0.5 + 1.5 * c.s, e));
  });
}

function genCrate(c: Ctx): void {
  const n = c.n;
  const r = c.rng('crate');
  const grainV = woodGrain(c, false, 'cr', [78, 52, 30], [150, 106, 66]);
  const grainH = woodGrain(c, true, 'crh', [78, 52, 30], [150, 106, 66]);
  const fw = n * 0.17; // frame width
  const gap = Math.max(1, 1.3 * c.s);
  const tones: number[] = [];
  for (let i = 0; i < 10; i++) tones.push(r.range(-0.15, 0.15));
  const w = c.white('cr-w');
  const diag = c.variant % 2 === 0;
  const bw = fw * 0.38;
  const innerW = n - 2 * fw;
  px(c, (i, x, y) => {
    const qx = x + 0.5;
    const qy = y + 0.5;
    const ex = Math.min(qx, n - qx);
    const ey = Math.min(qy, n - qy);
    const edge = Math.min(ex, ey);
    let region: number;
    let sep: number;
    let horiz = false;
    if (edge < fw) {
      region = ex < ey ? (qx < n / 2 ? 1 : 2) : qy < n / 2 ? 3 : 4;
      horiz = ex >= ey;
      sep = Math.min(Math.abs(ex - ey) * Math.SQRT1_2, fw - edge);
    } else {
      const sl = ((qx - fw) / innerW) * 4;
      const si = Math.min(3, Math.floor(sl));
      region = 5 + si;
      sep = Math.min(Math.min(sl - si, 1 - (sl - si)) * (innerW / 4), edge - fw);
      if (diag) {
        const bd = (Math.abs(qx - qy) * Math.SQRT1_2) - bw;
        if (bd < 0) {
          region = 9;
          sep = Math.min(-bd, edge - fw);
        } else sep = Math.min(sep, bd);
      }
    }
    const col = (horiz ? grainH : grainV)(i, x, y, tones[region]);
    c.set(i, col, 0.95 + (w[i] - 0.5) * 0.08);
    c.H[i] = 0.6;
    if (sep < gap * 0.5 || edge < gap * 0.5) {
      c.mul(i, 0.3);
      c.H[i] = 0.05;
    } else if (sep < gap * 0.5 + 1.3 * c.s) c.H[i] = 0.5;
    for (const nx of [fw * 0.5, n - fw * 0.5]) {
      for (const ny of [fw * 0.5, n - fw * 0.5]) {
        if (Math.hypot(qx - nx, qy - ny) < 1.3 * c.s) {
          c.mix(i, [150, 150, 154], 0.8);
          c.H[i] = 0.95;
        }
      }
    }
  });
}

function genBark(c: Ctx): void {
  const n = c.n;
  const ridge = c.fbm('ba-r', [9, 7, 11][c.variant % 3], 3, 4, 0.5, 2.2);
  const warp = c.fbm('ba-w', 5, 5, 3);
  const fine = c.fbm('ba-f', n / 3, n / 8, 2);
  const lichen = c.fbm('ba-l', 4, 4, 4);
  px(c, (i) => {
    const t = Math.pow(1 - Math.abs(ridge[i] * 2 - 1), 0.8); // 1 along the crest, 0 in the furrow
    const col = ramp(
      [
        [32, 24, 20],
        [78, 58, 42],
        [118, 94, 70],
      ],
      t * 0.85 + (fine[i] - 0.5) * 0.3,
    );
    c.set(i, col, 0.8 + 0.4 * warp[i]);
    c.H[i] = 0.1 + 0.8 * t;
    if (lichen[i] > 0.7 && t > 0.5) c.mix(i, [96, 120, 70], 0.5 * smooth(0.7, 0.8, lichen[i]));
  });
}

// ---- terrain

function strokes(c: Ctx, label: string, count: number, len: number, cols: RGB[], slant: number): void {
  const n = c.n;
  const r = c.rng('strokes:' + label);
  for (let k = 0; k < count; k++) {
    const x = r.range(0, n);
    const y = r.range(0, n);
    const col = cols[r.int(0, cols.length - 1)];
    const L = len * r.range(0.6, 1.3);
    const sl = r.range(-slant, slant);
    const br = r.range(0.85, 1.15);
    for (let t = 0; t < L; t++) {
      const i = mod(Math.floor(y - t), n) * n + mod(Math.floor(x + sl * t), n);
      const f = 1 - t / L;
      c.mix(i, col, 0.85 * (0.4 + 0.6 * f));
      c.mul(i, br);
      c.H[i] = Math.max(c.H[i], 0.5 + 0.4 * f);
    }
  }
}

function genDirt(c: Ctx): void {
  const a = c.fbm('di-a', 4, 4, 5);
  const b = c.fbm('di-b', 14, 14, 3);
  const w = c.white('di-w');
  const w2 = c.white('di-w2');
  const base: RGB[] = [
    [112, 82, 54],
    [92, 70, 52],
    [128, 94, 62],
  ];
  const bc = base[c.variant % 3];
  px(c, (i) => {
    c.set(i, bc, 0.85 + 0.6 * (a[i] - 0.5) + 0.3 * (b[i] - 0.5) + (w[i] - 0.5) * 0.18);
    c.H[i] = 0.3 + 0.4 * a[i] + 0.2 * b[i];
    if (w2[i] > 0.965) {
      c.set(i, [150, 140, 128], 0.9 + 0.3 * w[i]); // small stones
      c.H[i] = 0.9;
    } else if (w2[i] < 0.02) c.mul(i, 0.55);
  });
}

function genMud(c: Ctx): void {
  if (c.variant % 2 === 1) {
    // dried, cracked mud plates
    const v = c.vor('mudc', 6, 6, 1);
    const grain = c.fbm('mu-g', 12, 12, 4);
    const w = c.white('mu-w');
    px(c, (i) => {
      const d = (v.f2[i] - v.f1[i]) * 0.5;
      const curl = Math.pow(clamp(d / (v.cw * 0.3)), 0.6);
      c.set(i, [150, 118, 82], 0.7 + 0.35 * curl + 0.2 * fract(v.id[i] * 9) + (grain[i] - 0.5) * 0.3 + (w[i] - 0.5) * 0.05);
      c.H[i] = 0.15 + 0.75 * curl;
      if (d < 1.2 * c.s) {
        c.set(i, [36, 26, 18], 1);
        c.H[i] = 0.02;
      }
    });
    return;
  }
  const a = c.fbm('mu-a', 4, 4, 5);
  const b = c.fbm('mu-b', 10, 10, 4);
  const sky = c.fbm('mu-s', 6, 6, 3);
  px(c, (i) => {
    const puddle = smooth(0.46, 0.56, 1 - a[i]);
    c.set(i, [74, 54, 38], 0.8 + 0.5 * (b[i] - 0.5));
    c.H[i] = 0.35 + 0.4 * b[i] - 0.3 * puddle;
    if (puddle > 0) {
      c.mix(i, [58, 62, 66], puddle * 0.7);
      c.mix(i, [150, 160, 170], puddle * smooth(0.6, 0.75, sky[i]) * 0.5);
      c.wet[i] = puddle;
    }
  });
}

function genGrass(c: Ctx): void {
  const n = c.n;
  const a = c.fbm('gs-a', 4, 4, 4);
  const b = c.fbm('gs-b', 12, 12, 3);
  px(c, (i) => {
    c.set(i, [58, 98, 40], 0.9 + 0.6 * (a[i] - 0.5) + 0.3 * (b[i] - 0.5));
    c.H[i] = 0.3 + 0.3 * a[i];
  });
  const dens = (n * n) / 14;
  strokes(c, 'g1', dens, 4.5 * c.s + 1, [[34, 76, 26], [78, 122, 46], [112, 150, 60], [52, 96, 36]], 0.25);
  if (c.variant % 2 === 1) strokes(c, 'g2', dens / 5, 3 * c.s + 1, [[196, 190, 90], [150, 130, 60]], 0.35);
}

function genSand(c: Ctx): void {
  const n = c.n;
  const warp = c.fbm('sa-w', 3, 3, 3);
  const a = c.fbm('sa-a', 5, 5, 3);
  const w = c.white('sa-w2');
  const k = [4, 3, 5][c.variant % 3];
  px(c, (i, x, y) => {
    const rip = 0.5 + 0.5 * Math.sin(2 * Math.PI * ((k * (x + y)) / n) + 5 * warp[i]);
    c.set(i, [208, 186, 134], 0.9 + 0.14 * (rip - 0.5) + 0.2 * (a[i] - 0.5) + (w[i] - 0.5) * 0.14);
    c.H[i] = 0.4 + 0.4 * rip + 0.1 * a[i];
    if (w[i] > 0.985) c.mul(i, 0.75);
  });
}

function genSnow(c: Ctx): void {
  const a = c.fbm('sn-a', 4, 4, 5);
  const b = c.fbm('sn-b', 10, 10, 3);
  const w = c.white('sn-w');
  px(c, (i) => {
    c.set(i, [238, 242, 250], 0.93 + 0.1 * (b[i] - 0.5));
    c.mix(i, [170, 190, 224], smooth(0.5, 0.85, 1 - a[i]) * 0.5);
    c.H[i] = 0.4 + 0.4 * a[i] + 0.1 * b[i];
    if (w[i] > 0.985) c.set(i, [255, 255, 255], 1);
  });
}

function genIce(c: Ctx): void {
  const v = c.vor('ice', 5, 5, 1);
  const v2 = c.vor('ice2', 11, 11, 1);
  const frost = c.fbm('ic-f', 6, 6, 5);
  const w = c.white('ic-w');
  px(c, (i) => {
    const d = (v.f2[i] - v.f1[i]) * 0.5;
    const d2 = (v2.f2[i] - v2.f1[i]) * 0.5;
    c.set(i, [140, 190, 222], 0.82 + 0.3 * fract(v.id[i] * 7.7) + 0.1 * (frost[i] - 0.5));
    c.mix(i, [236, 248, 255], smooth(0.55, 0.85, frost[i]) * 0.65);
    c.H[i] = 0.5 + 0.2 * fract(v.id[i] * 3.3);
    if (d < 0.9 * c.s) {
      c.mix(i, [232, 246, 255], 0.85);
      c.H[i] = 0.25;
    } else if (d2 < 0.6 * c.s && frost[i] > 0.4) {
      c.mix(i, [210, 236, 252], 0.5);
      c.H[i] = 0.35;
    }
    if (w[i] > 0.99) c.set(i, [255, 255, 255], 1);
    c.wet[i] = 0.6;
  });
}

function genWater(c: Ctx): void {
  const n = c.n;
  const a = c.fbm('wa-a', 4, 4, 3);
  const b = c.fbm('wa-b', 6, 6, 3);
  const w = c.white('wa-w');
  const wr = c.fbm('wa-r', 3, 3, 3);
  px(c, (i, x, y) => {
    const c1 = 1 - Math.abs(a[i] * 2 - 1);
    const c2 = 1 - Math.abs(b[i] * 2 - 1);
    const web = Math.pow(c1 * c2, 1.6); // two interfering ridged layers make caustic webs
    const wave = 0.5 + 0.5 * Math.sin(2 * Math.PI * (3 * (x / n) + 2 * (y / n)) + 6 * wr[i]);
    c.set(i, ramp([[18, 52, 92], [36, 96, 140], [60, 140, 176]], 0.35 + 0.35 * wave + 0.25 * a[i]), 1);
    c.mix(i, [190, 232, 246], smooth(0.35, 0.8, web) * 0.75);
    c.H[i] = 0.4 + 0.25 * wave + 0.25 * web;
    c.wet[i] = 1;
    if (w[i] > 0.995) c.set(i, [255, 255, 255], 1);
  });
}

function genLava(c: Ctx): void {
  const cnt = [5, 4, 6][c.variant % 3];
  const v = c.vor('lava', cnt, cnt, 0.95);
  const wob = c.fbm('lv-w', 8, 8, 4);
  const grain = c.fbm('lv-g', 14, 14, 3);
  const flow = c.fbm('lv-f', 4, 4, 4);
  px(c, (i) => {
    const d = (v.f2[i] - v.f1[i]) * 0.5 + (wob[i] - 0.5) * 3.2 * c.s;
    const crust = smooth(1.2 * c.s, 4.5 * c.s * (0.7 + 0.6 * flow[i]), d);
    if (crust > 0.98) {
      c.set(i, [34, 22, 20], 0.7 + 0.7 * grain[i]);
      c.H[i] = 0.7 + 0.2 * grain[i];
      const hot = smooth(0.7, 0.9, flow[i]); // faint heat showing through the crust
      if (hot > 0) {
        c.mix(i, [150, 40, 14], hot * 0.4);
        c.glow(i, [140, 40, 10], hot * 0.3);
      }
    } else {
      const heat = 1 - crust;
      const col = ramp(
        [
          [90, 14, 6],
          [200, 52, 10],
          [248, 130, 20],
          [255, 226, 110],
        ],
        heat * 0.75 + 0.25 * grain[i] * heat,
      );
      c.set(i, col, 1);
      c.glow(i, col, 0.4 + 0.6 * heat);
      c.H[i] = 0.3 + 0.4 * crust;
    }
  });
}

function genSlime(c: Ctx): void {
  const n = c.n;
  const a = c.fbm('sl-a', 3, 3, 4);
  const b = c.fbm('sl-b', 7, 7, 3);
  const bub = new Float32Array(c.N);
  const ring = new Float32Array(c.N);
  const r = c.rng('bubbles');
  for (let k = 0; k < 12; k++) {
    const cx = r.range(0, n);
    const cy = r.range(0, n);
    const rad = r.range(2.5, 7) * c.s;
    stamp(bub, n, cx, cy, rad, 1, 0.9);
    stamp(ring, n, cx, cy, rad, 1, 0.7);
  }
  px(c, (i) => {
    const swirl = 0.5 + 0.5 * Math.sin(8 * a[i] + 6 * b[i]);
    c.set(
      i,
      ramp(
        [
          [26, 96, 20],
          [70, 190, 36],
          [150, 240, 70],
        ],
        0.3 + 0.4 * swirl + 0.3 * (a[i] - 0.5),
      ),
      1,
    );
    c.H[i] = 0.3 + 0.3 * swirl;
    if (bub[i] > 0.01) {
      c.mix(i, [190, 255, 120], clamp((ring[i] - bub[i] * 0.85) * 3) * 0.8);
      c.mix(i, [20, 70, 14], bub[i] * 0.3);
      c.H[i] = 0.5 + 0.4 * bub[i];
    }
    c.glow(i, [90, 220, 40], 0.25 + 0.2 * swirl);
    c.wet[i] = 1;
  });
}

// ---- interiors

function genFloorTiles(c: Ctx): void {
  const v = c.variant % 3;
  const cnt = [4, 3, 6][v];
  const g = gridCells(c.n, uniformSpec(c.n, cnt, cnt, 0, c.rng('ft')), false);
  const grain = c.fbm('ft-g', 12, 12, 4);
  const blot = c.fbm('ft-b', 4, 4, 3);
  const w = c.white('ft-w');
  const gap = Math.max(1.2, 1.6 * c.s);
  const light: RGB[] = [
    [156, 150, 138],
    [120, 130, 138],
    [150, 120, 100],
  ];
  const dark: RGB[] = [
    [96, 94, 90],
    [70, 78, 88],
    [96, 74, 62],
  ];
  px(c, (i) => {
    const e = g.edge[i];
    if (e < gap * 0.5) {
      c.set(i, [54, 52, 48], 0.8 + 0.4 * grain[i]);
      c.H[i] = 0.05;
      return;
    }
    const chk = (g.row[i] + g.col[i]) & 1;
    c.set(i, chk && v !== 2 ? dark[v] : light[v], 0.88 + 0.14 * fract(g.id[i] * 5.3) + (grain[i] - 0.5) * 0.18 + (blot[i] - 0.5) * 0.14 + (w[i] - 0.5) * 0.04);
    c.H[i] = 0.5 + 0.3 * smooth(gap * 0.5, gap * 0.5 + 1.8 * c.s, e) + 0.05 * grain[i];
    c.wet[i] = 0.2;
  });
}

function genHospitalTiles(c: Ctx): void {
  const v = c.variant % 3;
  const cnt = [8, 6, 8][v];
  const g = gridCells(c.n, uniformSpec(c.n, cnt, cnt, 0, c.rng('ht')), false);
  const grain = c.fbm('ht-g', 10, 10, 3);
  const gap = Math.max(1, 1.1 * c.s);
  const base: RGB[] = [
    [222, 228, 226],
    [196, 222, 208],
    [214, 226, 232],
  ];
  const band: RGB[] = [
    [60, 134, 150],
    [40, 110, 90],
    [70, 90, 150],
  ];
  px(c, (i) => {
    const e = g.edge[i];
    if (e < gap * 0.5) {
      c.set(i, [160, 166, 164], 0.9 + 0.2 * grain[i]);
      c.H[i] = 0.2;
      return;
    }
    const banded = g.row[i] === 3 || (v === 2 && g.row[i] === 4);
    c.set(i, banded ? band[v] : base[v], 0.94 + (grain[i] - 0.5) * 0.1 + (fract(g.id[i] * 3.1) - 0.5) * 0.05);
    c.H[i] = 0.55 + 0.25 * smooth(gap * 0.5, gap * 0.5 + 1.4 * c.s, e);
    c.wet[i] = 0.7;
  });
}

function genCarpet(c: Ctx): void {
  const n = c.n;
  const v = c.variant % 3;
  const base: RGB[] = [
    [112, 30, 38],
    [32, 58, 104],
    [52, 82, 54],
  ];
  const pat: RGB[] = [
    [190, 160, 84],
    [170, 176, 190],
    [196, 180, 110],
  ];
  const w = c.white('ca-w');
  const w2 = c.white('ca-w2');
  const fib = c.fbm('ca-f', n / 2, n / 2, 2);
  const cnt = [4, 3, 4][v];
  px(c, (i, x, y) => {
    const u = fract(((x + 0.5) * cnt) / n);
    const vv = fract(((y + 0.5) * cnt) / n);
    const d = Math.abs(u - 0.5) + Math.abs(vv - 0.5);
    const ring = Math.abs(d - 0.42) < 0.05 ? 1 : 0;
    const core = d < 0.14 ? 1 : 0;
    const inner = Math.abs(d - 0.26) < 0.025 ? 1 : 0;
    const p = Math.max(ring, core, inner);
    c.set(i, p ? pat[v] : base[v], 0.62 + 0.55 * w[i] + 0.2 * (fib[i] - 0.5));
    if (w2[i] > 0.95) c.mul(i, 1.2);
    c.H[i] = 0.5 + 0.25 * w[i] + 0.05 * p;
  });
}

function genFabric(c: Ctx): void {
  const n = c.n;
  const v = c.variant % 3;
  const base: RGB[] = [
    [88, 100, 126],
    [130, 54, 52],
    [64, 98, 72],
  ];
  const band: RGB[] = [
    [44, 52, 74],
    [60, 24, 28],
    [30, 54, 40],
  ];
  const nap = c.fbm('fa-n', 8, 8, 3);
  const w = c.white('fa-w');
  const thr = 32;
  px(c, (i, x, y) => {
    const tx = ((x + 0.5) * thr) / n;
    const ty = ((y + 0.5) * thr) / n;
    const xi = Math.floor(tx);
    const yi = Math.floor(ty);
    const over = (xi + yi) & 1; // which thread is on top
    const fx = tx - xi;
    const fy = ty - yi;
    const sh = over ? 0.78 + 0.28 * Math.sin(Math.PI * fx) : 0.78 + 0.28 * Math.sin(Math.PI * fy);
    const bx = fract(((x + 0.5) * 3) / n);
    const by = fract(((y + 0.5) * 3) / n);
    const inX = bx < 0.3 ? 1 : 0;
    const inY = by < 0.3 ? 1 : 0;
    const col: RGB = inX && inY ? [band[v][0] * 0.8, band[v][1] * 0.8, band[v][2] * 0.8] : inX || inY ? band[v] : base[v];
    c.set(i, col, sh * (0.92 + 0.14 * w[i]) * (0.94 + 0.12 * nap[i]));
    c.H[i] = 0.35 + 0.45 * (over ? Math.sin(Math.PI * fx) : Math.sin(Math.PI * fy)) + 0.1 * nap[i];
  });
}

function genGlass(c: Ctx): void {
  const n = c.n;
  const g = gridCells(n, uniformSpec(n, 2, 2, 0, c.rng('gl')), false);
  const blot = c.fbm('gl-b', 4, 4, 3);
  const dirt = c.fbm('gl-d', 8, 8, 4);
  const frame = Math.max(1.8, 2.6 * c.s);
  const wired = c.variant % 2 === 1;
  px(c, (i, x, y) => {
    const e = g.edge[i];
    if (e < frame) {
      c.set(i, [58, 62, 66], 0.85 + 0.3 * blot[i]);
      c.H[i] = 0.7 + 0.3 * smooth(0, frame, e);
      if (e < 0.5 * c.s) {
        c.mul(i, 0.5);
        c.H[i] = 0.3;
      }
      return;
    }
    c.set(i, [146, 192, 204], 0.85 + 0.2 * blot[i]);
    c.H[i] = 0.5;
    const band = 0.5 + 0.5 * Math.sin((2 * Math.PI * 2 * (x + y + 0.5)) / n + g.id[i] * 3);
    const hi = smooth(0.82, 0.96, band);
    c.mix(i, [236, 248, 252], hi * 0.7);
    c.mix(i, [96, 110, 100], smooth(0.62, 0.9, dirt[i]) * 0.35);
    if (wired) {
      const a = Math.abs(fract(((x + y + 0.5) * 8) / n) - 0.5);
      const b = Math.abs(fract(((x - y + 0.5) * 8) / n) - 0.5);
      if (Math.min(a, b) < 0.035) {
        c.mix(i, [70, 84, 80], 0.8);
        c.H[i] = 0.6;
      }
    }
    c.wet[i] = 0.9;
  });
}

function genCeilingTiles(c: Ctx): void {
  const v = c.variant % 3;
  const cnt = [4, 3, 4][v];
  const g = gridCells(c.n, uniformSpec(c.n, cnt, cnt, 0, c.rng('ct')), false);
  const w = c.white('ct-w');
  const blot = c.fbm('ct-b', 5, 5, 3);
  const gap = Math.max(1.4, 2 * c.s);
  px(c, (i) => {
    const e = g.edge[i];
    if (e < gap * 0.5) {
      c.set(i, [128, 128, 124], 0.85 + 0.25 * blot[i]);
      c.H[i] = 0.85;
      return;
    }
    const lit = fract(g.id[i] * 17.13) > (v === 1 ? 0.55 : 0.8);
    if (lit && e > gap * 0.5 + 1.6 * c.s) {
      c.set(i, [250, 246, 222], 0.96 + 0.06 * blot[i]);
      c.glow(i, [255, 248, 215], 0.95);
      c.H[i] = 0.35;
      return;
    }
    c.set(i, [208, 206, 190], 0.9 + (blot[i] - 0.5) * 0.2 + (w[i] - 0.5) * 0.05);
    c.H[i] = 0.45 + 0.1 * smooth(gap * 0.5, gap * 0.5 + 2 * c.s, e);
    if (w[i] < 0.075) {
      c.mul(i, 0.6); // acoustic pits
      c.H[i] = 0.2;
    }
  });
}

function genRoofPanels(c: Ctx): void {
  const n = c.n;
  const g = gridCells(n, uniformSpec(n, 2, 2, 0, c.rng('rp')), false);
  const blot = c.fbm('rp-b', 4, 4, 4);
  const w = c.white('rp-w');
  const brush = c.fbm('rp-br', 2, n / 2, 2);
  const gap = Math.max(1.4, 2 * c.s);
  const pipe = c.variant % 2 === 1;
  px(c, (i, x, y) => {
    const e = g.edge[i];
    c.set(i, [62, 66, 74], 0.85 + (blot[i] - 0.5) * 0.3 + (brush[i] - 0.5) * 0.15 + (w[i] - 0.5) * 0.05);
    c.H[i] = 0.5;
    if (e < gap * 0.5) {
      c.mul(i, 0.3);
      c.H[i] = 0.05;
      return;
    }
    c.H[i] = 0.45 + 0.3 * smooth(gap * 0.5, gap * 0.5 + 2.4 * c.s, e);
    const u = g.lx[i] / g.cw[i];
    const v = g.ly[i] / g.ch[i];
    const bd = Math.min(Math.abs(u - v), Math.abs(u + v - 1)) * g.cw[i] * Math.SQRT1_2;
    if (bd < 1.8 * c.s) {
      c.mul(i, 1.2);
      c.H[i] = 0.95 - 0.2 * (bd / (1.8 * c.s));
    } else if (bd < 2.8 * c.s) c.mul(i, 0.6);
    if (pipe) {
      const dy = (y + 0.5 - n * 0.5) / (5.5 * c.s);
      if (Math.abs(dy) < 1) {
        const cyl = Math.sqrt(1 - dy * dy);
        c.set(i, [96, 82, 70], 0.7 + 0.5 * cyl + (blot[i] - 0.5) * 0.2);
        c.H[i] = 0.5 + 0.5 * cyl;
        if (fract((x + 0.5) / (n / 4)) < 0.06) {
          c.mul(i, 0.55);
          c.H[i] = 1;
        }
      }
    }
  });
  rivets(c, g, 3.2 * c.s, 1.2 * c.s, false, [110, 114, 124]);
}

function genBoneSkulls(c: Ctx): void {
  const cols = [4, 3, 4][c.variant % 3];
  const rows = 2 * Math.max(1, Math.round((cols * 1.0) / 2));
  const v = c.vor('skull', cols, rows, 0, true);
  const grain = c.fbm('bs-g', 14, 14, 3);
  const w = c.white('bs-w');
  px(c, (i) => {
    const u = v.dx[i] / v.cw;
    const q = v.dy[i] / v.ch;
    const id = v.id[i];
    const bone: RGB = [214, 200, 166];
    const tone = 0.8 + 0.3 * fract(id * 7.7) + (grain[i] - 0.5) * 0.3 + (w[i] - 0.5) * 0.06;
    c.set(i, [38, 30, 26], 0.8 + 0.4 * grain[i]);
    c.H[i] = 0.08;
    if (id > 0.82) {
      // crossed long bones
      const a = Math.abs(u - q) * 0.7071;
      const b = Math.abs(u + q) * 0.7071;
      const along = Math.hypot(u, q);
      const d = Math.min(a, b);
      const knob = Math.min(Math.hypot(Math.abs(u) - 0.3, Math.abs(q) - 0.3), 1) < 0.1;
      if ((d < 0.07 && along < 0.46) || knob) {
        c.set(i, bone, tone * (1 - 0.35 * (d / 0.07)));
        c.H[i] = 0.75 - 0.3 * (d / 0.07);
      }
      return;
    }
    const cu = u / 0.35;
    const cq = (q + 0.1) / 0.31;
    const e = cu * cu + cq * cq;
    const inJaw = Math.abs(u) < 0.19 && q > 0.12 && q < 0.34 && u * u * 7 + (q - 0.12) * (q - 0.12) * 1.5 < 0.45;
    const cranium = e < 1;
    if (cranium || inJaw) {
      let col = tone * (cranium ? 1 - 0.3 * e : 0.78);
      c.set(i, bone, col);
      c.H[i] = 0.78 - 0.3 * (cranium ? e : 0.4);
      const eye = Math.hypot(Math.abs(u) - 0.14, q + 0.07) < 0.095;
      const nose = q > 0.03 && q < 0.13 && Math.abs(u) < 0.025 + (q - 0.03) * 0.28;
      const teeth = inJaw && q > 0.2 && Math.abs(fract(u * 10 + 0.5) - 0.5) < 0.07;
      if (eye || nose || teeth) {
        c.set(i, [20, 16, 14], 1);
        c.H[i] = 0.1;
      }
      col = 0;
    }
  });
}

// ------------------------------------------------------------- overlay effects

/** The value above which `frac` of the field lies (histogram based, so coverage is predictable). */
function thresh(f: Float32Array, frac: number): number {
  const bins = new Uint32Array(256);
  for (let i = 0; i < f.length; i++) bins[Math.min(255, Math.floor(clamp(f[i]) * 256))]++;
  const want = frac * f.length;
  let acc = 0;
  for (let b = 255; b >= 0; b--) {
    acc += bins[b];
    if (acc >= want) return (b + 0.5) / 256;
  }
  return 0;
}

/** 0..1 mask for the top `frac` of a field with a soft edge. */
function topMask(f: Float32Array, frac: number, soft = 0.04): Float32Array {
  const t = thresh(f, frac);
  const m = new Float32Array(f.length);
  for (let i = 0; i < f.length; i++) m[i] = smooth(t - soft, t + soft, f[i]);
  return m;
}

function slopeMag(c: Ctx): Float32Array {
  const n = c.n;
  const out = new Float32Array(c.N);
  for (let y = 0; y < n; y++) {
    const ym = ((y - 1 + n) % n) * n;
    const yp = ((y + 1) % n) * n;
    for (let x = 0; x < n; x++) {
      const xm = (x - 1 + n) % n;
      const xp = (x + 1) % n;
      const gx = c.H[y * n + xp] - c.H[y * n + xm];
      const gy = c.H[yp + x] - c.H[ym + x];
      out[y * n + x] = clamp((Math.abs(gx) + Math.abs(gy)) * c.s * 1.2);
    }
  }
  return out;
}

function applyRust(c: Ctx, strength: number): void {
  const n = c.n;
  const blot = c.fbm('ru-b', 5, 5, 5);
  const streak = c.fbm('ru-s', 14, 2, 4);
  const fine = c.fbm('ru-f', 22, 22, 3);
  const dr = drips(c, 'rust', 7, 10 * c.s, 30 * c.s, 1.3 * c.s);
  const mix = new Float32Array(c.N);
  for (let y = 0; y < n; y++) {
    const low = lowWeight(y + 0.5, n);
    for (let x = 0; x < n; x++) {
      const i = y * n + x;
      mix[i] = blot[i] * 0.55 + streak[i] * 0.3 + low * 0.1 + (0.5 - c.H[i]) * 0.25;
    }
  }
  const base = topMask(mix, 0.08 + 0.26 * strength, 0.05);
  for (let i = 0; i < c.N; i++) {
    const m = clamp(base[i] + dr[i] * 0.8) * clamp(strength);
    if (m <= 0.01) continue;
    const col = ramp(
      [
        [66, 32, 20],
        [140, 64, 26],
        [196, 100, 40],
        [214, 130, 58],
      ],
      0.15 + 0.65 * fine[i] + 0.25 * (blot[i] - 0.5),
    );
    c.mix(i, col, m * 0.93);
    if (fine[i] > 0.74) c.mul(i, 1 - 0.3 * m); // pits
    c.H[i] -= 0.08 * m;
    c.rust[i] = Math.max(c.rust[i], m);
  }
}

function applyDirt(c: Ctx, strength: number): void {
  const n = c.n;
  const blot = c.fbm('dt-b', 4, 4, 5);
  const fine = c.fbm('dt-f', 24, 24, 3);
  const mix = new Float32Array(c.N);
  for (let y = 0; y < n; y++) {
    const low = lowWeight(y + 0.5, n);
    for (let x = 0; x < n; x++) {
      const i = y * n + x;
      mix[i] = blot[i] * 0.6 + low * 0.2 + (0.55 - c.H[i]) * 0.3;
    }
  }
  const m = topMask(mix, 0.16 + 0.2 * strength, 0.12);
  for (let i = 0; i < c.N; i++) {
    const a = m[i] * (0.55 + 0.4 * fine[i]) * clamp(strength);
    c.mul(i, 1 - 0.38 * a);
    c.mix(i, [74, 56, 38], 0.4 * a);
    if (fine[i] > 0.82) c.mul(i, 0.9);
  }
}

function applyBlood(c: Ctx, strength: number): void {
  const n = c.n;
  const s = c.s;
  const r = c.rng('blood');
  const bm = new Float32Array(c.N);
  const big = 3 + Math.round(2 * strength);
  for (let k = 0; k < big; k++) {
    const cx = r.range(0, n);
    const cy = r.range(0, n);
    const rad = r.range(4, 8.5) * s;
    stamp(bm, n, cx, cy, rad, 1, 0.75);
    const drops = r.int(9, 15);
    for (let d = 0; d < drops; d++) {
      const a = r.range(0, 6.283);
      const dist = rad * r.range(1.1, 3.2);
      stamp(bm, n, cx + Math.cos(a) * dist, cy + Math.sin(a) * dist, r.range(0.8, 2.2) * s, 1, 0.6);
    }
  }
  const dr = drips(c, 'blood', 5, 8 * s, 24 * s, 1.1 * s);
  const edge = c.fbm('bl-e', 12, 12, 3);
  const body = c.fbm('bl-b', 6, 6, 3);
  for (let i = 0; i < c.N; i++) {
    const m = smooth(0.25, 0.5, Math.max(bm[i], dr[i] * 0.9) * (0.75 + 0.5 * edge[i]));
    if (m <= 0) continue;
    const col = ramp(
      [
        [96, 4, 6],
        [150, 10, 12],
        [192, 22, 20],
      ],
      0.3 + 0.5 * body[i] + 0.2 * (1 - m),
    );
    c.mix(i, col, m * 0.96);
    c.H[i] += 0.05 * m;
    c.wet[i] = Math.max(c.wet[i], m);
  }
}

function applyMoss(c: Ctx, strength: number): void {
  const n = c.n;
  const blot = c.fbm('mo-b', 6, 6, 5);
  const fine = c.fbm('mo-f', 26, 26, 3);
  const mix = new Float32Array(c.N);
  for (let y = 0; y < n; y++) {
    const low = lowWeight(y + 0.5, n);
    for (let x = 0; x < n; x++) {
      const i = y * n + x;
      mix[i] = blot[i] * 0.6 + low * 0.3 + (0.5 - c.H[i]) * 0.2;
    }
  }
  const m = topMask(mix, 0.1 + 0.14 * strength, 0.06);
  for (let i = 0; i < c.N; i++) {
    if (m[i] <= 0.01) continue;
    const col = ramp(
      [
        [30, 58, 22],
        [62, 100, 34],
        [108, 146, 54],
      ],
      0.2 + 0.7 * fine[i],
    );
    c.mix(i, col, m[i] * 0.9);
    c.H[i] += 0.1 * m[i] * (0.5 + fine[i]);
  }
}

/** Cracks: thin dark wandering lines (Voronoi edges broken up by noise). */
function applyCracks(c: Ctx, strength: number): void {
  const s = c.s;
  const v1 = c.vor('crack1', 3, 3, 1);
  const v2 = c.vor('crack2', 7, 7, 1);
  const wob = c.fbm('cr-w', 9, 9, 3);
  const gate = c.fbm('cr-g', 4, 4, 3);
  const gt = thresh(gate, 0.3 + 0.35 * strength);
  const wid = (0.5 + 0.3 * strength) * s;
  for (let i = 0; i < c.N; i++) {
    const jag = (wob[i] - 0.5) * 2.2 * s;
    const d1 = Math.abs((v1.f2[i] - v1.f1[i]) * 0.5 + jag);
    let m = 1 - smooth(wid * 0.35, wid + 0.4 * s, d1);
    if (strength > 0.9) {
      const d2 = Math.abs((v2.f2[i] - v2.f1[i]) * 0.5 + jag * 0.8);
      m = Math.max(m, (1 - smooth(wid * 0.3, wid * 0.8 + 0.3 * s, d2)) * 0.9);
    }
    m *= smooth(gt - 0.05, gt + 0.05, gate[i]) * 0.85 + 0.15 * (strength > 1.2 ? 1 : 0);
    if (m <= 0.02) continue;
    c.mul(i, 1 - 0.8 * m);
    c.H[i] -= 0.32 * m;
  }
}

function applyChips(c: Ctx, strength: number): void {
  const f = c.fbm('chip-f', 22, 22, 2);
  const g = c.fbm('chip-g', 6, 6, 2);
  const e = slopeMag(c);
  const m = topMask(f, 0.04 + 0.08 * strength, 0.03);
  for (let i = 0; i < c.N; i++) {
    const a = m[i] * smooth(0.25, 0.6, g[i] + e[i] * 0.8);
    if (a <= 0.02) continue;
    c.mul(i, 1 - 0.4 * a);
    c.mix(i, [88, 84, 78], 0.35 * a);
    c.H[i] -= 0.25 * a;
  }
}

function applyHoles(c: Ctx): void {
  const f = c.fbm('hole', 4, 4, 3);
  const m = topMask(f, 0.045, 0.025);
  const rim = topMask(f, 0.075, 0.03);
  for (let i = 0; i < c.N; i++) {
    if (rim[i] > 0.02) c.mul(i, 1 - 0.55 * rim[i]);
    if (m[i] > 0.02) {
      c.mix(i, [10, 8, 8], m[i]);
      c.H[i] *= 1 - m[i];
      c.ER[i] *= 1 - m[i];
      c.EG[i] *= 1 - m[i];
      c.EB[i] *= 1 - m[i];
    }
  }
}

function applyScorch(c: Ctx, strength: number): void {
  const f = c.fbm('scorch', 3, 3, 5);
  const m = topMask(f, 0.07 + 0.11 * strength, 0.05);
  const soot = c.fbm('scorch-f', 20, 20, 2);
  for (let i = 0; i < c.N; i++) {
    const a = m[i] * clamp(strength);
    if (a <= 0.01) continue;
    const ring = a * (1 - a) * 4;
    c.mul(i, 1 - 0.85 * a * (0.8 + 0.2 * soot[i]));
    c.mix(i, [90, 44, 16], 0.3 * ring);
    c.rust[i] = Math.max(c.rust[i], 0);
  }
}

function applySlime(c: Ctx, strength: number): void {
  const n = c.n;
  const dr = drips(c, 'slime', 7, 12 * c.s, 32 * c.s, 1.7 * c.s);
  const blot = c.fbm('sm-b', 5, 5, 4);
  const fine = c.fbm('sm-f', 18, 18, 2);
  for (let y = 0; y < n; y++) {
    const low = lowWeight(y + 0.5, n);
    for (let x = 0; x < n; x++) {
      const i = y * n + x;
      const coat = smooth(0.55, 0.7, blot[i] * 0.6 + low * 0.5) * 0.7;
      const m = clamp(Math.max(dr[i], coat)) * clamp(strength);
      if (m <= 0.01) continue;
      const col = ramp(
        [
          [40, 130, 24],
          [96, 210, 44],
          [170, 255, 90],
        ],
        0.3 + 0.5 * fine[i] + 0.2 * dr[i],
      );
      c.mix(i, col, m * 0.8);
      if (fine[i] > 0.8) c.mix(i, [230, 255, 190], 0.5 * m);
      c.H[i] += 0.12 * m;
      c.wet[i] = Math.max(c.wet[i], m);
      c.glow(i, [70, 190, 30], 0.3 * m);
    }
  }
}

function applyWaterStains(c: Ctx, strength: number): void {
  const streak = c.fbm('wsx', 10, 2, 4);
  const blot = c.fbm('wsb', 4, 4, 3);
  const dr = drips(c, 'stain', 5, 14 * c.s, 34 * c.s, 2 * c.s);
  const m = topMask(streak.map((v, i) => v * 0.7 + blot[i] * 0.3), 0.3 + 0.2 * strength, 0.07);
  for (let i = 0; i < c.N; i++) {
    const a = clamp(m[i] * 0.8 + dr[i] * 0.6) * clamp(strength);
    if (a <= 0.01) continue;
    const ring = a * (1 - a) * 4;
    c.mul(i, 1 - 0.3 * a);
    c.mix(i, [96, 82, 60], 0.22 * a);
    c.mix(i, [210, 200, 176], 0.18 * ring);
    c.wet[i] = Math.max(c.wet[i], a * 0.4);
  }
}

// ------------------------------------------------------------ condition effects

function applyWorn(c: Ctx, k: number): void {
  const grime = c.fbm('wo-g', 6, 6, 5);
  const fine = c.fbm('wo-f', 26, 26, 2);
  const edge = slopeMag(c);
  for (let i = 0; i < c.N; i++) {
    const recess = clamp((0.62 - c.H[i]) * 1.6);
    const d = (0.08 + 0.2 * recess + 0.2 * (grime[i] - 0.5)) * k;
    c.mul(i, 1 - clamp(d, 0, 0.6));
    const lum = 0.3 * c.R[i] + 0.59 * c.G[i] + 0.11 * c.B[i];
    const f = 0.14 * k;
    c.R[i] = lerp(c.R[i], lum, f);
    c.G[i] = lerp(c.G[i], lum, f);
    c.B[i] = lerp(c.B[i], lum, f);
    const wearK = edge[i] * 0.22 * k * (0.5 + fine[i]);
    c.R[i] += wearK * 40;
    c.G[i] += wearK * 40;
    c.B[i] += wearK * 36;
    if (fine[i] > 0.8) c.mul(i, 1 - 0.1 * k);
  }
}

function applyWeathered(c: Ctx): void {
  applyWorn(c, 1.1);
  const n = c.n;
  const streak = c.fbm('we-s', 14, 2, 4);
  const blot = c.fbm('we-b', 3, 3, 3);
  const m = topMask(streak, 0.4, 0.1);
  for (let y = 0; y < n; y++) {
    const low = lowWeight(y + 0.5, n);
    for (let x = 0; x < n; x++) {
      const i = y * n + x;
      const a = m[i] * 0.3 + low * 0.18 * blot[i];
      c.mul(i, 1 - a);
      c.mix(i, [118, 102, 82], 0.16 * a + 0.05 * blot[i]);
      const lum = 0.3 * c.R[i] + 0.59 * c.G[i] + 0.11 * c.B[i];
      c.R[i] = lerp(c.R[i], lum, 0.16);
      c.G[i] = lerp(c.G[i], lum, 0.16);
      c.B[i] = lerp(c.B[i], lum, 0.16);
    }
  }
}

// ------------------------------------------------------------------ catalogue

function def(
  id: string,
  name: string,
  group: string,
  use: MaterialInfo['use'],
  keywords: string[],
  gen: (c: Ctx) => void,
  metal: number,
  rough: number,
  wear: number,
  accent: RGB,
): MatDef {
  return { info: { id, name, keywords, use, group }, gen, metal, rough, wear, accent };
}

const DEFS: MatDef[] = [
  def('concrete', 'Concrete', 'Stone and masonry', 'any', ['concrete', 'cement', 'bunker', 'plain wall', 'grey wall', 'gray wall'], genConcrete, 0, 0.9, 1, [255, 120, 40]),
  def('concrete-panels', 'Concrete panels', 'Stone and masonry', 'wall', ['concrete panel', 'concrete panels', 'precast', 'prefab', 'panelled wall', 'paneled wall', 'slab wall', 'concrete slabs'], genConcretePanels, 0, 0.88, 1, [255, 120, 40]),
  def('brick', 'Brick wall', 'Stone and masonry', 'wall', ['brick', 'bricks', 'brickwork', 'red brick', 'brick wall'], genBrick, 0, 0.9, 1, [255, 140, 60]),
  def('stone-blocks', 'Stone blocks', 'Stone and masonry', 'wall', ['stone block', 'stone blocks', 'stone wall', 'castle', 'dungeon', 'ashlar', 'masonry', 'block wall', 'stonework', 'medieval'], genStoneBlocks, 0, 0.9, 1, [255, 140, 60]),
  def('cobblestone', 'Cobblestone', 'Stone and masonry', 'floor', ['cobblestone', 'cobble', 'cobbles', 'cobbled', 'paving stones', 'paving', 'old street'], genCobble, 0, 0.85, 1, [255, 140, 60]),
  def('marble', 'Marble', 'Stone and masonry', 'any', ['marble', 'polished stone', 'granite', 'mansion floor', 'polished floor'], genMarble, 0, 0.25, 0.7, [255, 220, 150]),
  def('cave-rock', 'Cave rock', 'Stone and masonry', 'wall', ['cave', 'cave rock', 'rock', 'rocks', 'rocky', 'cavern', 'natural stone', 'cliff', 'boulder', 'mine'], genCaveRock, 0, 0.95, 1, [255, 140, 60]),
  def('hell-stone', 'Hellish stone', 'Stone and masonry', 'wall', ['hell', 'hellish', 'hell stone', 'demonic', 'infernal', 'brimstone', 'glowing cracks', 'demon'], genHellStone, 0, 0.9, 0.8, [255, 90, 20]),
  def('asphalt', 'Asphalt', 'Stone and masonry', 'floor', ['asphalt', 'tarmac', 'road', 'roads', 'street', 'parking', 'bitumen', 'blacktop'], genAsphalt, 0, 0.92, 1, [255, 200, 60]),
  def('gravel', 'Gravel', 'Stone and masonry', 'floor', ['gravel', 'pebbles', 'pebble', 'crushed stone', 'shingle'], genGravel, 0, 0.95, 0.8, [255, 140, 60]),

  def('metal-plate', 'Metal plate', 'Metal', 'wall', ['metal plate', 'steel plate', 'steel', 'metal', 'metallic', 'riveted', 'rivets', 'iron plate', 'bulkhead', 'plating', 'industrial wall', 'hull'], genMetalPlate, 0.9, 0.45, 1, [255, 160, 60]),
  def('diamond-plate', 'Diamond-plate floor', 'Metal', 'floor', ['diamond plate', 'tread plate', 'checker plate', 'checkered plate', 'industrial flooring', 'industrial floor', 'anti slip', 'catwalk', 'steel floor', 'metal floor'], genDiamondPlate, 0.9, 0.4, 1, [255, 160, 60]),
  def('corrugated', 'Corrugated metal', 'Metal', 'wall', ['corrugated', 'corrugated metal', 'corrugated iron', 'shipping container', 'container', 'sheet metal', 'warehouse', 'shed', 'tin'], genCorrugated, 0.85, 0.5, 1, [255, 160, 60]),
  def('rusted-metal', 'Rusted metal', 'Metal', 'any', ['rusted', 'rusty', 'rust', 'rusted metal', 'oxidized', 'corroded', 'corrosion', 'old metal', 'decayed metal'], genRusted, 0.5, 0.8, 1, [255, 120, 40]),
  def('grate-floor', 'Grate floor', 'Metal', 'floor', ['grate', 'grating', 'grille', 'mesh', 'mesh floor', 'wire mesh', 'grid floor', 'metal grating', 'sewer grate', 'vent', 'perforated'], genGrate, 0.85, 0.5, 1, [255, 160, 60]),
  def('hazard-stripes', 'Hazard stripes', 'Metal', 'any', ['hazard', 'hazard stripes', 'warning stripes', 'caution', 'caution stripes', 'yellow black', 'stripes', 'danger', 'warning'], genHazard, 0.1, 0.6, 1, [255, 200, 20]),

  def('tech-panel', 'Tech panel', 'Tech and alien', 'wall', ['tech panel', 'tech', 'computer', 'computer wall', 'control panel', 'console', 'sci fi', 'scifi', 'server', 'servers', 'lab wall', 'futuristic', 'terminal', 'monitor', 'monitors', 'control room'], genTechPanel, 0.6, 0.5, 0.9, [90, 220, 255]),
  def('circuit-board', 'Circuit board', 'Tech and alien', 'any', ['circuit', 'circuit board', 'circuits', 'pcb', 'electronics', 'motherboard', 'microchip', 'cyber', 'cyberspace'], genCircuit, 0.3, 0.5, 0.7, [90, 255, 140]),
  def('hex-alien', 'Alien hex panels', 'Tech and alien', 'wall', ['hex', 'hexagon', 'hexagons', 'hexagonal', 'honeycomb', 'alien panel', 'alien panels', 'alien', 'alien hex', 'extraterrestrial', 'xeno', 'ufo', 'spaceship'], genHexAlien, 0.55, 0.4, 0.8, [90, 255, 200]),
  def('alien-flesh', 'Alien flesh', 'Tech and alien', 'wall', ['flesh', 'organic', 'alien organic', 'meat', 'gore', 'biomass', 'tissue', 'hive', 'tumor', 'skin', 'intestine', 'intestines', 'fleshy', 'bio'], genFlesh, 0, 0.35, 0.6, [255, 60, 90]),

  def('wood-planks', 'Wood planks', 'Wood and nature', 'any', ['wood planks', 'planks', 'plank', 'wood floor', 'wooden floor', 'floorboards', 'floor boards', 'wood', 'wooden', 'timber', 'boards', 'cabin'], genWoodPlanks, 0, 0.75, 1, [255, 160, 60]),
  def('crate', 'Wooden crate', 'Wood and nature', 'wall', ['crate', 'crates', 'wood crate', 'wooden crate', 'box', 'boxes', 'supply crate', 'cargo', 'shipping crate'], genCrate, 0, 0.8, 1, [255, 160, 60]),
  def('bark', 'Tree bark', 'Wood and nature', 'wall', ['bark', 'tree', 'trees', 'tree bark', 'trunk', 'log', 'forest', 'tree trunk'], genBark, 0, 0.95, 0.8, [255, 160, 60]),
  def('dirt', 'Dirt', 'Wood and nature', 'floor', ['dirt', 'soil', 'earth', 'ground', 'clay', 'topsoil', 'dirt floor', 'earthen'], genDirt, 0, 0.98, 0.8, [255, 160, 60]),
  def('mud', 'Mud', 'Wood and nature', 'floor', ['mud', 'muddy', 'swamp', 'mire', 'bog', 'marsh', 'dried mud'], genMud, 0, 0.55, 0.6, [255, 160, 60]),
  def('grass', 'Grass', 'Wood and nature', 'floor', ['grass', 'lawn', 'meadow', 'turf', 'field', 'grassy', 'garden', 'jungle floor'], genGrass, 0, 0.95, 0.8, [255, 160, 60]),
  def('sand', 'Sand', 'Wood and nature', 'floor', ['sand', 'sandy', 'desert', 'dune', 'dunes', 'beach'], genSand, 0, 0.98, 0.7, [255, 200, 90]),
  def('snow', 'Snow', 'Wood and nature', 'floor', ['snow', 'snowy', 'frost', 'winter', 'snowfield', 'white ground'], genSnow, 0, 0.9, 0.5, [160, 220, 255]),
  def('ice', 'Ice', 'Wood and nature', 'any', ['ice', 'icy', 'frozen', 'glacier', 'ice wall', 'frozen wall', 'freezer'], genIce, 0, 0.12, 0.5, [160, 230, 255]),

  def('water', 'Water', 'Liquids', 'floor', ['water', 'pool', 'lake', 'river', 'sea', 'ocean', 'liquid', 'pond', 'swimming pool', 'flooded'], genWater, 0, 0.1, 0.3, [120, 220, 255]),
  def('lava', 'Lava', 'Liquids', 'floor', ['lava', 'magma', 'molten', 'volcano', 'volcanic', 'lava flow', 'fire pit'], genLava, 0, 0.45, 0.3, [255, 120, 20]),
  def('slime', 'Toxic slime', 'Liquids', 'floor', ['slime', 'toxic', 'toxic sludge', 'acid', 'radioactive', 'sewage', 'goo', 'ooze', 'green slime', 'poison', 'nukage', 'sludge'], genSlime, 0, 0.12, 0.3, [90, 255, 60]),

  def('floor-tiles', 'Floor tiles', 'Interiors', 'floor', ['floor tile', 'floor tiles', 'tile', 'tiles', 'tiled', 'checker', 'checkerboard', 'ceramic', 'tiled floor'], genFloorTiles, 0, 0.5, 1, [255, 200, 120]),
  def('hospital-tiles', 'Hospital tiles', 'Interiors', 'wall', ['hospital', 'bathroom', 'bathroom tiles', 'hospital tiles', 'white tiles', 'clinic', 'laboratory', 'kitchen', 'sterile', 'shower', 'medical', 'wall tiles', 'toilet', 'morgue'], genHospitalTiles, 0, 0.2, 1, [255, 255, 255]),
  def('carpet', 'Carpet', 'Interiors', 'floor', ['carpet', 'carpets', 'rug', 'carpeted', 'hotel', 'office floor', 'mansion'], genCarpet, 0, 1, 0.9, [255, 200, 120]),
  def('fabric', 'Fabric', 'Interiors', 'wall', ['fabric', 'cloth', 'curtain', 'curtains', 'upholstery', 'plaid', 'tapestry', 'textile', 'canvas', 'wallpaper'], genFabric, 0, 1, 0.9, [255, 200, 120]),
  def('glass', 'Glass window', 'Interiors', 'wall', ['glass', 'window', 'windows', 'pane', 'glazing', 'skylight', 'wired glass'], genGlass, 0, 0.05, 0.6, [200, 240, 255]),
  def('ceiling-tiles', 'Ceiling tiles', 'Interiors', 'ceiling', ['ceiling tile', 'ceiling tiles', 'ceiling', 'ceilings', 'office ceiling', 'acoustic', 'drop ceiling', 'suspended ceiling', 'light panel', 'ceiling lights'], genCeilingTiles, 0, 0.9, 1, [255, 250, 220]),
  def('roof-panels', 'Roof panels', 'Interiors', 'ceiling', ['roof', 'roof panel', 'roof panels', 'sky less roof', 'skyless', 'overhead', 'ceiling panel', 'ceiling panels', 'roofing', 'underside', 'duct', 'pipes'], genRoofPanels, 0.8, 0.55, 1, [255, 160, 60]),
  def('bone-skulls', 'Bones and skulls', 'Interiors', 'wall', ['bone', 'bones', 'skull', 'skulls', 'gothic', 'ossuary', 'catacomb', 'catacombs', 'skeleton', 'skeletons', 'crypt', 'death'], genBoneSkulls, 0, 0.7, 0.8, [255, 200, 120]),
];

const DEF_BY_ID = new Map<string, MatDef>(DEFS.map((d) => [d.info.id, d]));

export const MATERIALS: readonly MaterialInfo[] = DEFS.map((d) => d.info);

const norm = (s: string): string =>
  ` ${String(s)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()} `;

/** The best keyword match for a plain-language phrase ("rusty corrugated metal"), or null. */
export function findMaterial(words: string): MaterialInfo | null {
  const text = norm(words);
  if (text.trim() === '') return null;
  const exact = DEF_BY_ID.get(String(words).trim());
  if (exact) return exact.info;
  let best: MatDef | null = null;
  let bestScore = 0;
  for (const d of DEFS) {
    let score = 0;
    const nameN = norm(d.info.name);
    if (text.includes(nameN)) score += nameN.trim().length * 2;
    for (const kw of d.info.keywords) {
      const k = norm(kw).trim();
      const hit = text.includes(` ${k} `) || text.includes(` ${k}s `) || text.includes(` ${k}es `);
      if (hit) score += k.length * (k.split(' ').length > 1 ? 1.6 : 1);
    }
    if (score > bestScore) {
      bestScore = score;
      best = d;
    }
  }
  return best ? best.info : null;
}

// --------------------------------------------------------------- post stages

function boxBlur(src: Float32Array, n: number, r: number): Float32Array {
  const tmp = new Float32Array(n * n);
  const out = new Float32Array(n * n);
  const w = 2 * r + 1;
  for (let y = 0; y < n; y++) {
    const b = y * n;
    let sum = 0;
    for (let k = -r; k <= r; k++) sum += src[b + mod(k, n)];
    for (let x = 0; x < n; x++) {
      tmp[b + x] = sum / w;
      sum += src[b + mod(x + r + 1, n)] - src[b + mod(x - r, n)];
    }
  }
  for (let x = 0; x < n; x++) {
    let sum = 0;
    for (let k = -r; k <= r; k++) sum += tmp[mod(k, n) * n + x];
    for (let y = 0; y < n; y++) {
      out[y * n + x] = sum / w;
      sum += tmp[mod(y + r + 1, n) * n + x] - tmp[mod(y - r, n) * n + x];
    }
  }
  return out;
}

/** Soft directional light from the top-left on the height field, plus a little cavity darkening. */
function shadeFromHeight(c: Ctx, k: number): void {
  const n = c.n;
  for (let y = 0; y < n; y++) {
    const ym = ((y - 1 + n) % n) * n;
    const yp = ((y + 1) % n) * n;
    for (let x = 0; x < n; x++) {
      const i = y * n + x;
      const xm = (x - 1 + n) % n;
      const xp = (x + 1) % n;
      const gx = c.H[y * n + xp] - c.H[y * n + xm];
      const gy = c.H[yp + x] - c.H[ym + x];
      let f = clamp(1 + (gx + gy) * k * c.s * 0.9, 0.5, 1.55);
      const glow = Math.max(c.ER[i], c.EG[i], c.EB[i]) / 255;
      f = lerp(f, 1, clamp(glow * 1.2));
      const cav = 0.9 + 0.1 * smooth(0.1, 0.7, c.H[i]);
      c.mul(i, f * lerp(cav, 1, clamp(glow)));
    }
  }
}

function applyLighting(c: Ctx, lighting: Lighting, d: MatDef, notes: string[]): void {
  const n = c.n;
  const k = { neutral: 1, dramatic: 2, dark: 1, ambient: 0.4, emissive: 1 }[lighting];
  if (lighting === 'emissive') {
    let lit = 0;
    for (let i = 0; i < c.N; i++) if (Math.max(c.ER[i], c.EG[i], c.EB[i]) > 40) lit++;
    if (lit < c.N * 0.004) {
      // nothing glows by itself: let the grooves and seams glow in the material's accent colour
      for (let i = 0; i < c.N; i++) {
        const m = smooth(0.3, 0.06, c.H[i]);
        if (m > 0) {
          c.mix(i, d.accent, 0.75 * m);
          c.glow(i, d.accent, 0.9 * m);
        }
      }
      notes.push('Emissive lighting: this material has no lights of its own, so its seams and grooves glow.');
    }
  }
  shadeFromHeight(c, k);
  if (lighting === 'dramatic') {
    for (let i = 0; i < c.N; i++) {
      c.R[i] = (c.R[i] - 118) * 1.18 + 114;
      c.G[i] = (c.G[i] - 118) * 1.18 + 114;
      c.B[i] = (c.B[i] - 118) * 1.18 + 114;
    }
  } else if (lighting === 'dark') {
    for (let i = 0; i < c.N; i++) {
      c.R[i] *= 0.4;
      c.G[i] *= 0.42;
      c.B[i] *= 0.5;
    }
  } else if (lighting === 'ambient') {
    for (let i = 0; i < c.N; i++) {
      c.R[i] = c.R[i] * 0.86 + 26;
      c.G[i] = c.G[i] * 0.86 + 26;
      c.B[i] = c.B[i] * 0.88 + 30;
    }
  } else if (lighting === 'emissive') {
    const r = Math.max(1, Math.round(1.6 * c.s));
    const bR = boxBlur(c.ER, n, r);
    const bG = boxBlur(c.EG, n, r);
    const bB = boxBlur(c.EB, n, r);
    for (let i = 0; i < c.N; i++) {
      const glow = Math.max(c.ER[i], c.EG[i], c.EB[i]) / 255;
      const dim = 1 - 0.28 * (1 - clamp(glow * 2));
      c.R[i] = Math.max(c.R[i] * dim, c.ER[i] * 1.05) + bR[i] * 0.7;
      c.G[i] = Math.max(c.G[i] * dim, c.EG[i] * 1.05) + bG[i] * 0.7;
      c.B[i] = Math.max(c.B[i] * dim, c.EB[i] * 1.05) + bB[i] * 0.7;
    }
  }
}

function applyTint(c: Ctx, tint: RGB): void {
  const tl = Math.max(0.2, (0.3 * tint[0] + 0.59 * tint[1] + 0.11 * tint[2]) / 255);
  for (let i = 0; i < c.N; i++) {
    const lum = 0.3 * c.R[i] + 0.59 * c.G[i] + 0.11 * c.B[i];
    c.R[i] = lerp(c.R[i], (lum * tint[0]) / 255 / tl, 0.55);
    c.G[i] = lerp(c.G[i], (lum * tint[1]) / 255 / tl, 0.55);
    c.B[i] = lerp(c.B[i], (lum * tint[2]) / 255 / tl, 0.55);
  }
}

function blockSample(c: Ctx, b: number): void {
  const n = c.n;
  const arrays = [c.R, c.G, c.B, c.H, c.ER, c.EG, c.EB, c.rust, c.wet];
  for (const a of arrays) {
    const src = a.slice();
    for (let y = 0; y < n; y++) {
      const sy = Math.floor(y / b) * b * n;
      for (let x = 0; x < n; x++) a[y * n + x] = src[sy + Math.floor(x / b) * b];
    }
  }
}

/** Median-cut palette of at most k colours from the picture. */
function medianCut(R: Float32Array, G: Float32Array, B: Float32Array, k: number): RGB[] {
  const cnt = new Uint32Array(32768);
  const sr = new Float64Array(32768);
  const sg = new Float64Array(32768);
  const sb = new Float64Array(32768);
  for (let i = 0; i < R.length; i++) {
    const r = Math.round(clamp(R[i], 0, 255));
    const g = Math.round(clamp(G[i], 0, 255));
    const b = Math.round(clamp(B[i], 0, 255));
    const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
    cnt[key]++;
    sr[key] += r;
    sg[key] += g;
    sb[key] += b;
  }
  type E = { r: number; g: number; b: number; w: number };
  const all: E[] = [];
  for (let key = 0; key < 32768; key++) if (cnt[key]) all.push({ r: sr[key] / cnt[key], g: sg[key] / cnt[key], b: sb[key] / cnt[key], w: cnt[key] });
  let boxes: E[][] = [all];
  const range = (box: E[]): { ch: 'r' | 'g' | 'b'; span: number } => {
    let best: 'r' | 'g' | 'b' = 'r';
    let bs = -1;
    for (const ch of ['r', 'g', 'b'] as const) {
      let lo = 1e9;
      let hi = -1e9;
      for (const e of box) {
        if (e[ch] < lo) lo = e[ch];
        if (e[ch] > hi) hi = e[ch];
      }
      const span = (hi - lo) * (ch === 'g' ? 1.2 : ch === 'r' ? 1 : 0.8);
      if (span > bs) {
        bs = span;
        best = ch;
      }
    }
    return { ch: best, span: bs };
  };
  while (boxes.length < k) {
    let pick = -1;
    let ps = 0;
    for (let i = 0; i < boxes.length; i++) {
      if (boxes[i].length < 2) continue;
      let tw = 0;
      for (const e of boxes[i]) tw += e.w;
      const sc = range(boxes[i]).span * Math.sqrt(tw);
      if (sc > ps) {
        ps = sc;
        pick = i;
      }
    }
    if (pick < 0) break;
    const box = boxes[pick];
    const { ch } = range(box);
    box.sort((a, b) => a[ch] - b[ch]);
    let tw = 0;
    for (const e of box) tw += e.w;
    let acc = 0;
    let cut = 1;
    for (let i = 0; i < box.length - 1; i++) {
      acc += box[i].w;
      cut = i + 1;
      if (acc >= tw / 2) break;
    }
    boxes = boxes.filter((_, i) => i !== pick).concat([box.slice(0, cut), box.slice(cut)]);
  }
  return boxes.map((box) => {
    let w = 0;
    let r = 0;
    let g = 0;
    let b = 0;
    for (const e of box) {
      w += e.w;
      r += e.r * e.w;
      g += e.g * e.w;
      b += e.b * e.w;
    }
    return [Math.round(r / w), Math.round(g / w), Math.round(b / w)] as RGB;
  });
}

const BAYER4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

/** Map every pixel to the nearest palette colour (with an optional ordered dither). */
function mapToPalette(c: Ctx, pal: RGB[], dither: number): void {
  const n = c.n;
  const cache = new Int16Array(32768).fill(-1);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const i = y * n + x;
      const bias = dither ? (BAYER4[(y & 3) * 4 + (x & 3)] / 16 - 0.47) * dither : 0;
      const r = clamp(c.R[i] + bias, 0, 255);
      const g = clamp(c.G[i] + bias, 0, 255);
      const b = clamp(c.B[i] + bias, 0, 255);
      const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
      let idx = cache[key];
      if (idx < 0) {
        const kr = (key >> 10) * 8 + 4;
        const kg = ((key >> 5) & 31) * 8 + 4;
        const kb = (key & 31) * 8 + 4;
        let bd = 1e18;
        idx = 0;
        for (let p = 0; p < pal.length; p++) {
          const dr = kr - pal[p][0];
          const dg = kg - pal[p][1];
          const db = kb - pal[p][2];
          const dd = 3 * dr * dr + 4 * dg * dg + 2 * db * db;
          if (dd < bd) {
            bd = dd;
            idx = p;
          }
        }
        cache[key] = idx;
      }
      c.R[i] = pal[idx][0];
      c.G[i] = pal[idx][1];
      c.B[i] = pal[idx][2];
    }
  }
}

function toImage(r: Float32Array, g: Float32Array, b: Float32Array, n: number): RGBAImage {
  const data = new Uint8ClampedArray(n * n * 4);
  for (let i = 0; i < n * n; i++) {
    data[i * 4] = Math.round(clamp(r[i], 0, 255));
    data[i * 4 + 1] = Math.round(clamp(g[i], 0, 255));
    data[i * 4 + 2] = Math.round(clamp(b[i], 0, 255));
    data[i * 4 + 3] = 255;
  }
  return { width: n, height: n, data };
}

function greyImage(f: Float32Array, n: number, scale = 255): RGBAImage {
  const data = new Uint8ClampedArray(n * n * 4);
  for (let i = 0; i < n * n; i++) {
    const v = Math.round(clamp(f[i]) * scale);
    data[i * 4] = v;
    data[i * 4 + 1] = v;
    data[i * 4 + 2] = v;
    data[i * 4 + 3] = 255;
  }
  return { width: n, height: n, data };
}

// ------------------------------------------------------------------ main entry

const ERA_INFO: Record<Era, { colors: number; block: number; dither: number; text: string }> = {
  '8-bit': { colors: 16, block: 2, dither: 0, text: 'chunky 2x2 pixels and a palette of at most 16 colours' },
  '16-bit': { colors: 32, block: 1, dither: 0, text: 'a palette of at most 32 colours' },
  '32-bit': { colors: 128, block: 1, dither: 0, text: 'a palette of at most 128 colours' },
  '1990s': { colors: 64, block: 1, dither: 12, text: 'a palette of at most 64 colours with a slight dither' },
  modern: { colors: 0, block: 1, dither: 0, text: 'full colour' },
};

const COND_TEXT: Record<Condition, string> = {
  new: 'clean and fresh',
  worn: 'grime in the recesses, fading and worn edges',
  weathered: 'stronger grime, rain streaks, faded colour',
  damaged: 'light wear, cracks and chips',
  destroyed: 'heavy cracks, chips, holes and scorching',
};

const OVERLAY_ORDER: Overlay[] = ['rust', 'dirt', 'moss', 'slime', 'water-stains', 'cracks', 'scorch', 'blood'];

export function generateTexture(req: TexRequest): TexResult {
  const notes: string[] = [];
  let d = DEF_BY_ID.get(req.material);
  if (!d) {
    const found = findMaterial(String(req.material));
    d = found ? DEF_BY_ID.get(found.id) : undefined;
    if (!d) {
      d = DEF_BY_ID.get('concrete') as MatDef;
      notes.push(`Unknown material "${req.material}": Concrete was used instead.`);
    } else notes.push(`"${req.material}" was read as ${d.info.name}.`);
  }
  let size = Math.round(Number(req.size));
  if (!Number.isFinite(size)) size = 64;
  const clamped = clamp(size, 16, 512);
  if (clamped !== size) notes.push(`Size ${size} is outside 16 to 512: ${clamped} was used.`);
  const n = clamped;
  const seedNum = typeof req.seed === 'string' ? hashString(req.seed) : Math.floor(Number(req.seed) || 0) >>> 0;
  const variant = Math.max(0, Math.floor(Number(req.variant) || 0));
  const master = mixSeed(mixSeed(seedNum, hashString(d.info.id)), variant);
  const c = new Ctx(n, master, variant);
  const era = req.era && ERA_INFO[req.era] ? req.era : 'modern';
  const lighting: Lighting = req.lighting ?? 'neutral';
  const condition: Condition = req.condition ?? 'new';

  d.gen(c);
  notes.push(`Material: ${d.info.name}${variant ? ` (layout ${variant + 1})` : ''}, ${n} by ${n}, tiles in both directions.`);

  // condition
  const wear = d.wear;
  if (condition === 'worn') applyWorn(c, 1 * (0.4 + 0.6 * wear));
  else if (condition === 'weathered') applyWeathered(c);
  else if (condition === 'damaged') {
    applyWorn(c, 0.6 * (0.4 + 0.6 * wear));
    applyCracks(c, 0.55 + 0.45 * wear);
    applyChips(c, 0.7);
  } else if (condition === 'destroyed') {
    applyWorn(c, 0.9 * (0.4 + 0.6 * wear));
    applyCracks(c, 1.5);
    applyChips(c, 1.4);
    applyHoles(c);
    applyScorch(c, 0.6);
  }
  notes.push(`Condition ${condition}: ${COND_TEXT[condition]}.`);

  // overlays, in a fixed order so the same set always gives the same picture
  const ov = new Set<Overlay>(req.overlays ?? []);
  for (const o of OVERLAY_ORDER) {
    if (!ov.has(o)) continue;
    if (o === 'rust') applyRust(c, 0.9);
    else if (o === 'dirt') applyDirt(c, 1);
    else if (o === 'moss') applyMoss(c, 1);
    else if (o === 'slime') applySlime(c, 1);
    else if (o === 'water-stains') applyWaterStains(c, 1);
    else if (o === 'cracks') applyCracks(c, 1.1);
    else if (o === 'scorch') applyScorch(c, 1);
    else if (o === 'blood') applyBlood(c, 1);
    notes.push(`Overlay ${o} added.`);
  }

  for (let i = 0; i < c.N; i++) c.H[i] = clamp(c.H[i]);

  applyLighting(c, lighting, d, notes);
  if (lighting !== 'neutral') notes.push(`Lighting ${lighting}.`);

  const tint = req.tint ? parseHex(req.tint) : null;
  if (tint) {
    applyTint(c, tint);
    notes.push(`Tinted towards ${req.tint}.`);
  }
  const br = clamp(Number(req.brightness) || 0, -1, 1);
  if (br !== 0) {
    for (let i = 0; i < c.N; i++) {
      c.R[i] = c.R[i] * (1 + 0.8 * br) + 40 * br;
      c.G[i] = c.G[i] * (1 + 0.8 * br) + 40 * br;
      c.B[i] = c.B[i] * (1 + 0.8 * br) + 40 * br;
    }
    notes.push(`Brightness ${br > 0 ? '+' : ''}${br}.`);
  }

  // era and palette
  const ei = ERA_INFO[era];
  if (ei.block > 1) blockSample(c, ei.block);
  const userPal = (req.palette ?? []).map(parseHex).filter((p): p is RGB => !!p);
  if (userPal.length > 0) {
    mapToPalette(c, userPal, ei.dither);
    notes.push(`Style Lock: every pixel uses one of your ${userPal.length} palette colours.`);
  } else if (ei.colors > 0) {
    mapToPalette(c, medianCut(c.R, c.G, c.B, ei.colors), ei.dither);
  }
  notes.push(`Era ${era}: ${ei.text}.`);
  notes.push('The game uses only the colour image; the height field and the other maps are for previews and exports.');

  const image = toImage(c.R, c.G, c.B, n);
  return {
    image,
    height: greyImage(c.H, n),
    material: d.info,
    notes,
    emissive: toImage(c.ER, c.EG, c.EB, n),
    surface: { metallic: d.metal, roughness: d.rough },
    aux: { rust: c.rust, wet: c.wet },
  };
}

// --------------------------------------------------------------------- maps

export function materialMaps(r: TexResult, kinds: MapKind[] = ['normal', 'roughness', 'metallic', 'ao', 'emissive', 'height']): MaterialMap[] {
  const n = r.image.width;
  const s = n / 64;
  const hf = new Float32Array(n * n);
  for (let i = 0; i < n * n; i++) hf[i] = r.height.data[i * 4] / 255;
  const out: MaterialMap[] = [];
  const game = ' The game itself uses only the colour image.';
  for (const kind of kinds) {
    if (kind === 'height') {
      out.push({ kind, image: r.height, provenance: 'generated', note: 'The grey height field the picture was built from (white is high). It matches the colour image exactly.' + game });
    } else if (kind === 'normal') {
      const data = new Uint8ClampedArray(n * n * 4);
      const k = 2.2 * s;
      for (let y = 0; y < n; y++) {
        const ym = mod(y - 1, n) * n;
        const y0 = y * n;
        const yp = mod(y + 1, n) * n;
        for (let x = 0; x < n; x++) {
          const xm = mod(x - 1, n);
          const xp = mod(x + 1, n);
          const gx = (hf[ym + xp] + 2 * hf[y0 + xp] + hf[yp + xp] - hf[ym + xm] - 2 * hf[y0 + xm] - hf[yp + xm]) / 8;
          const gy = (hf[yp + xm] + 2 * hf[yp + x] + hf[yp + xp] - hf[ym + xm] - 2 * hf[ym + x] - hf[ym + xp]) / 8;
          let nx = -gx * k;
          let ny = gy * k;
          const l = Math.hypot(nx, ny, 1);
          nx /= l;
          ny /= l;
          const nz = 1 / l;
          const o = (y0 + x) * 4;
          data[o] = Math.round((nx * 0.5 + 0.5) * 255);
          data[o + 1] = Math.round((ny * 0.5 + 0.5) * 255);
          data[o + 2] = Math.round((nz * 0.5 + 0.5) * 255);
          data[o + 3] = 255;
        }
      }
      out.push({ kind, image: { width: n, height: n, data }, provenance: 'derived', note: 'Derived from the height field with a Sobel filter (green points up). It is only as detailed as the height.' + game });
    } else if (kind === 'roughness') {
      const f = new Float32Array(n * n);
      for (let i = 0; i < f.length; i++) f[i] = clamp(r.surface.roughness + 0.22 * (0.5 - hf[i]) - 0.4 * r.aux.wet[i] * (1 - r.surface.roughness) + 0.25 * r.aux.rust[i]);
      out.push({ kind, image: greyImage(f, n), provenance: 'approximated', note: `Approximated from the height: not a measured material. It starts from a typical roughness for ${r.material.name.toLowerCase()}, is rougher in grooves and rust, and smoother where it is wet.` + game });
    } else if (kind === 'metallic') {
      const f = new Float32Array(n * n);
      for (let i = 0; i < f.length; i++) f[i] = clamp(r.surface.metallic * (1 - 0.85 * r.aux.rust[i]) * (0.9 + 0.1 * hf[i]));
      out.push({ kind, image: greyImage(f, n), provenance: 'approximated', note: `Approximated from the material type (${r.material.name.toLowerCase()}): not a measured material. Rust takes the metal away.` + game });
    } else if (kind === 'ao') {
      const bl = boxBlur(hf, n, Math.max(2, Math.round(n / 24)));
      const f = new Float32Array(n * n);
      for (let i = 0; i < f.length; i++) f[i] = clamp(1 - Math.max(0, bl[i] - hf[i]) * 2.6, 0.2, 1);
      out.push({ kind, image: greyImage(f, n), provenance: 'approximated', note: 'Approximated from the height: darker where the surface lies lower than its surroundings. Not baked from real geometry.' + game });
    } else if (kind === 'emissive') {
      let any = false;
      for (let i = 0; i < n * n && !any; i++) if (r.emissive.data[i * 4] + r.emissive.data[i * 4 + 1] + r.emissive.data[i * 4 + 2] > 30) any = true;
      out.push({
        kind,
        image: r.emissive,
        provenance: 'generated',
        note: any ? 'The glowing parts of this material (lights, lava, glowing seams) as colour on black.' + game : 'Nothing in this material glows, so this map is all black.' + game,
      });
    }
  }
  return out;
}

// --------------------------------------------------------------- tiling check

/**
 * Neighbour differences (0..255 scale, mean over pixels and colour channels): across the wrap seams, between
 * ordinary neighbours inside the picture, and the largest per-column or per-row boundary difference inside.
 * A texture with strong structure (mortar lines, panel seams) can have its seam on such a line, so the seam
 * is compared with the strongest boundary inside, not only with the average.
 */
export function seamStats(img: RGBAImage): { seam: number; inside: number; insideMax: number; seamX: number; seamY: number; maxX: number; maxY: number } {
  const w = img.width;
  const h = img.height;
  const d = img.data;
  const diff = (a: number, b: number): number => Math.abs(d[a] - d[b]) + Math.abs(d[a + 1] - d[b + 1]) + Math.abs(d[a + 2] - d[b + 2]);
  const colD = new Float64Array(w); // boundary between column x and x+1 (x = w-1 is the wrap seam)
  const rowD = new Float64Array(h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      colD[x] += diff((y * w + x) * 4, (y * w + ((x + 1) % w)) * 4);
      rowD[y] += diff((y * w + x) * 4, (((y + 1) % h) * w + x) * 4);
    }
  }
  for (let x = 0; x < w; x++) colD[x] /= 3 * h;
  for (let y = 0; y < h; y++) rowD[y] /= 3 * w;
  let maxX = 0;
  let maxY = 0;
  let sum = 0;
  for (let x = 0; x < w - 1; x++) {
    maxX = Math.max(maxX, colD[x]);
    sum += colD[x];
  }
  for (let y = 0; y < h - 1; y++) {
    maxY = Math.max(maxY, rowD[y]);
    sum += rowD[y];
  }
  const seamX = colD[w - 1];
  const seamY = rowD[h - 1];
  return { seam: (seamX + seamY) / 2, inside: sum / Math.max(1, w + h - 2), insideMax: (maxX + maxY) / 2, seamX, seamY, maxX, maxY };
}

/** 0 = wraps perfectly: how much the wrap seam differs more than the strongest ordinary boundary inside the picture (0..255 scale). */
export function seamError(img: RGBAImage): number {
  const s = seamStats(img);
  return Math.max(0, s.seamX - s.maxX, s.seamY - s.maxY);
}
