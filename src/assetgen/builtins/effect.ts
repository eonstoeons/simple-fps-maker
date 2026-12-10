/**
 * Built-in effects: animated sprites on a transparent background. Every frame is drawn from the effect's own
 * seeded particles at that moment in its life (a growing fireball, rising smoke, a flickering flash), so frames
 * really differ and looping effects join up at the end. Fire, smoke, explosion, sparks, electricity, lightning,
 * muzzle flash, blood, gore, poison, beam, magic, portal, impact, trail, splash, dust, fog, steam, glow, drip,
 * toxic ooze, power-up orb, projectile and a tumbling brass casing.
 */
import { registerBuiltIn, type BuiltInRequest, type BuiltInResult } from '../generate';
import { blank } from '../image';
import { clamp, colourOf, lighten, mix, mul, Paint, polish, rampStep, startJob, type Job, type RGB } from './font';
import { Mask } from './font';
import { Rng } from '../../music/rng';

export const EFFECT_HINTS = [
  'fire',
  'smoke',
  'explosion',
  'sparks',
  'electric',
  'lightning',
  'muzzle',
  'blood-spray',
  'gore',
  'poison',
  'beam',
  'magic',
  'portal',
  'impact',
  'trail',
  'splash',
  'dust',
  'fog',
  'steam',
  'glow',
  'drip',
  'toxic',
  'orb',
  'projectile',
  'casing',
] as const;
const ALIASES: Record<string, string> = {
  blood: 'blood-spray',
  gas: 'poison',
  electricity: 'electric',
  flash: 'muzzle',
  powerup: 'orb',
  buff: 'orb',
  hazard: 'toxic',
  shell: 'casing',
};

const TAU = Math.PI * 2;
const FIRE: RGB[] = [
  [70, 8, 6],
  [178, 30, 10],
  [246, 110, 20],
  [255, 202, 62],
  [255, 250, 205],
];
const sstep = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

/** A round puff of smoke, mist or gas: soft stepped edge, lit from the top left. */
function puff(p: Paint, cx: number, cy: number, r: number, base: RGB, alpha: number, steps = 4): void {
  if (r < 0.6 || alpha <= 0) return;
  for (let y = Math.floor(cy - r); y <= Math.ceil(cy + r); y++)
    for (let x = Math.floor(cx - r); x <= Math.ceil(cx + r); x++) {
      const dx = x + 0.5 - cx;
      const dy = y + 0.5 - cy;
      const d = Math.hypot(dx, dy) / r;
      if (d > 1) continue;
      const a = Math.round(clamp((1 - d) * 3, 0, 1) * steps) / steps;
      if (a <= 0) continue;
      const lit = Math.round(clamp(1 - Math.hypot(dx + 0.3 * r, dy + 0.3 * r) / (1.25 * r), 0, 1) * 3) / 3;
      p.set(x, y, mul(base, 0.68 + 0.5 * lit), a * alpha * 255);
    }
}

/** A hot blob: concentric tones of the fire ramp, hot in the middle. */
function hotBlob(p: Paint, cx: number, cy: number, r: number, heat: number, ramps: RGB[] = FIRE, alpha = 1): void {
  if (r < 0.6) return;
  for (let y = Math.floor(cy - r); y <= Math.ceil(cy + r); y++)
    for (let x = Math.floor(cx - r); x <= Math.ceil(cx + r); x++) {
      const dx = x + 0.5 - cx;
      const dy = y + 0.5 - cy;
      const d = Math.hypot(dx, dy) / r;
      if (d > 1) continue;
      const v = heat * (1 - d * 0.85) + 0.05;
      if (v < 0.1) continue;
      p.set(x, y, rampStep(ramps, v, 6), 255 * alpha);
    }
}

/** Merged hot blobs (metaballs): one flame body whose tones follow the heat, ragged at the edge. */
function field(p: Paint, parts: { x: number; y: number; r: number; h: number }[], ramps: RGB[], thr = 0.14, alpha = 1): void {
  let x0 = Infinity,
    y0 = Infinity,
    x1 = -Infinity,
    y1 = -Infinity;
  for (const q of parts) {
    x0 = Math.min(x0, q.x - q.r);
    y0 = Math.min(y0, q.y - q.r);
    x1 = Math.max(x1, q.x + q.r);
    y1 = Math.max(y1, q.y + q.r);
  }
  for (let y = Math.max(0, Math.floor(y0)); y <= Math.min(p.h - 1, Math.ceil(y1)); y++)
    for (let x = Math.max(0, Math.floor(x0)); x <= Math.min(p.w - 1, Math.ceil(x1)); x++) {
      let v = 0;
      for (const q of parts) {
        const d2 = ((x + 0.5 - q.x) ** 2 + (y + 0.5 - q.y) ** 2) / (q.r * q.r);
        if (d2 < 1) v += q.h * (1 - d2) ** 2;
      }
      if (v < thr) continue;
      p.set(x, y, rampStep(ramps, clamp(v / 2.5, 0, 1), 6), 255 * alpha);
    }
}

/** A sparkle: a plus-shaped glint with a bright centre. */
function glint(p: Paint, cx: number, cy: number, r: number, col: RGB, a = 255): void {
  const n = Math.max(1, Math.round(r));
  for (let k = -n; k <= n; k++) {
    const f = 1 - Math.abs(k) / (n + 1);
    p.set(cx + k, cy, mul(col, 0.6 + 0.4 * f), a * f);
    p.set(cx, cy + k, mul(col, 0.6 + 0.4 * f), a * f);
  }
  p.set(cx, cy, lighten(col, 0.7), a);
}

interface Built {
  loop: boolean;
  fps: number;
  /** One-shot effects spread the frames over their whole life; loops over a full cycle. */
  draw: (p: Paint, t: number, i: number) => void;
  /** For fixed frame counts. */
  frames?: number;
}

const rsub = (j: Job, label: string) => j.rng.fork(label);

// ---------------------------------------------------------------- the effects

function fire(j: Job): Built {
  const s = j.s;
  const rng = rsub(j, 'fire');
  const N = 34;
  const parts = Array.from({ length: N }, (_, k) => ({
    phi: (k + rng.range(0, 0.7)) / N,
    wob: rng.range(0, TAU),
    side: rng.range(-1, 1),
    size: rng.range(0.8, 1.2),
  }));
  const col = colourOf(j.words);
  const ramps =
    col && /green|blue|purple|cyan|pink|white/.test(j.words.toLowerCase()) ? [mul(col, 0.2), mul(col, 0.5), mul(col, 0.85), col, lighten(col, 0.85)] : FIRE;
  return {
    loop: true,
    fps: 10,
    draw: (p, t) => {
      const base = s * 0.86;
      // A glowing bed of embers under the flame.
      p.ellipse(s / 2, base + s * 0.02, s * 0.24, s * 0.05, ramps[1], 160);
      p.ellipse(s / 2, base + s * 0.015, s * 0.16, s * 0.03, ramps[2], 200);
      const live = parts.map((q) => {
        const u = (t + q.phi) % 1;
        return {
          x: s / 2 + q.side * s * 0.2 * (1 - u) ** 0.9 + Math.sin(u * 5 + q.wob + t * TAU) * s * 0.06 * (0.2 + u),
          y: base - u ** 0.8 * s * 0.74,
          r: (0.16 - 0.12 * u) * s * q.size,
          h: 1.05 - u * 0.75,
        };
      });
      field(p, live, ramps, 0.16);
      // A few sparks flying up.
      for (let k = 0; k < 4; k++) {
        const u = (t * 1 + k / 4) % 1;
        const x = s / 2 + Math.sin(k * 7 + u * 4) * s * 0.18;
        const y = base - s * 0.2 - u * s * 0.5;
        p.set(x, y, ramps[3], 255 * (1 - u));
      }
    },
  };
}

function smoke(j: Job, o: { white?: boolean; fast?: boolean; tint?: RGB } = {}): Built {
  const s = j.s;
  const rng = rsub(j, 'smoke');
  const N = o.fast ? 9 : 11;
  const parts = Array.from({ length: N }, (_, k) => ({
    phi: (k + rng.range(0, 0.6)) / N,
    wob: rng.range(0, TAU),
    side: rng.range(-1, 1),
    size: rng.range(0.85, 1.2),
  }));
  return {
    loop: true,
    fps: o.fast ? 8 : 6,
    draw: (p, t) => {
      const live = parts.map((q) => ({ q, u: (t + q.phi) % 1 })).sort((a, b) => b.u - a.u);
      for (const { q, u } of live) {
        const x = s / 2 + Math.sin(u * 4 + q.wob) * s * 0.1 * (0.3 + u) + q.side * s * 0.04;
        const y = s * 0.86 - u * s * 0.72;
        const r = (o.fast ? 0.06 + 0.1 * u : 0.08 + 0.15 * u) * s * q.size;
        const fade = sstep(0, 0.12, u) * (1 - sstep(0.55, 1, u));
        const v = o.white ? 214 - 40 * u : 62 + 70 * u;
        puff(p, x, y, r, o.tint ?? [v, v, v + 4], fade * (o.white ? 0.75 : 0.95));
      }
    },
  };
}

function explosion(j: Job): Built {
  const s = j.s;
  const rng = rsub(j, 'boom');
  const blobs = Array.from({ length: 14 }, () => ({ a: rng.range(0, TAU), d: rng.range(0.2, 0.75), r: rng.range(0.4, 0.62), dly: rng.range(0, 0.15) }));
  const debris = Array.from({ length: 9 }, () => ({ a: rng.range(0, TAU), v: rng.range(0.6, 1.2), sz: rng.int(1, 2) }));
  return {
    loop: false,
    fps: 12,
    draw: (p, t) => {
      const cx = s / 2;
      const cy = s / 2;
      const R = s * 0.4;
      const grow = 1 - (1 - clamp(t * 1.25, 0, 1)) ** 2;
      const heat = clamp(1.05 - t * 1.0, 0.15, 1);
      const smokeK = sstep(0.4, 0.95, t);
      const fade = 1 - sstep(0.78, 1, t) * 0.85;
      if (t < 0.4) {
        p.ring(cx, cy, R * (0.4 + t * 2.4) - 1.2, R * (0.4 + t * 2.4), [255, 244, 210], 150 * (1 - t / 0.4));
      }
      const order = [...blobs].sort((a, b) => a.d - b.d);
      const hot: { x: number; y: number; r: number; h: number }[] = [];
      for (const b of order) {
        const g = clamp((grow - b.dly) / (1 - b.dly), 0, 1);
        const x = cx + Math.cos(b.a) * b.d * R * g;
        const y = cy + Math.sin(b.a) * b.d * R * g - smokeK * s * 0.05;
        const r = b.r * R * (0.35 + 0.65 * g) * (1 - 0.15 * smokeK);
        if (smokeK > 0.5) puff(p, x, y, r, mix([54, 50, 48], [110, 100, 92], 1 - smokeK), fade * 0.9);
        else hot.push({ x, y, r: r * 1.3, h: heat * 1.2 * (1 - 0.3 * smokeK) });
      }
      if (hot.length) field(p, hot, FIRE, 0.14, fade);
      if (t < 0.25) hotBlob(p, cx, cy, R * 0.5 * (1 - t / 0.25) * (0.4 + grow), 1.1 - t, FIRE, 1);
      for (const d of debris) {
        const x = cx + Math.cos(d.a) * d.v * R * (0.4 + 1.1 * t);
        const y = cy + Math.sin(d.a) * d.v * R * (0.4 + 1.1 * t) + 0.5 * t * t * s * 0.2;
        const a = 255 * (1 - sstep(0.6, 1, t));
        p.rect(x, y, d.sz, d.sz, t < 0.4 ? [255, 210, 90] : [90, 70, 56], a);
      }
    },
  };
}

function sparks(j: Job): Built {
  const s = j.s;
  const rng = rsub(j, 'sparks');
  const col = colourOf(j.words);
  const parts = Array.from({ length: 16 }, () => ({ a: rng.range(-Math.PI * 0.95, -Math.PI * 0.05), v: rng.range(0.35, 0.8), life: rng.range(0.95, 1.5) }));
  return {
    loop: false,
    fps: 12,
    draw: (p, t) => {
      for (const q of parts) {
        const pos = (tt: number): [number, number] => [
          s / 2 + Math.cos(q.a) * q.v * s * tt * 1.1,
          s * 0.6 + Math.sin(q.a) * q.v * s * tt * 1.1 + 1.1 * s * tt * tt * 0.6,
        ];
        const life = t / q.life;
        if (life > 1) continue;
        const [x, y] = pos(t);
        const [x0, y0] = pos(Math.max(0, t - 0.1));
        const a = 255 * (1 - sstep(0.5, 1, life));
        p.line(x0, y0, x, y, col ? mul(col, 0.9) : [255, 150, 30], j.s >= 96 ? 2 : 1, a * 0.85);
        p.rect(x - 0.5, y - 0.5, j.s >= 48 ? 2 : 1, j.s >= 48 ? 2 : 1, col ? lighten(col, 0.6) : [255, 250, 190], a);
      }
      if (t < 0.25) p.disc(s / 2, s * 0.6, s * 0.06 * (1 - t / 0.25), [255, 250, 220], 255);
    },
  };
}

function bolt(rng: Rng, x0: number, y0: number, x1: number, y1: number, jag: number, steps: number): [number, number][] {
  const pts: [number, number][] = [[x0, y0]];
  for (let k = 1; k < steps; k++) {
    const t = k / steps;
    const env = Math.sin(t * Math.PI);
    const nx = -(y1 - y0);
    const ny = x1 - x0;
    const len = Math.hypot(nx, ny) || 1;
    const o = rng.range(-1, 1) * jag * env;
    pts.push([x0 + (x1 - x0) * t + (nx / len) * o, y0 + (y1 - y0) * t + (ny / len) * o]);
  }
  pts.push([x1, y1]);
  return pts;
}

function strokeBolt(p: Paint, pts: [number, number][], col: RGB, glow: RGB, w: number, a = 1): void {
  for (let i = 0; i + 1 < pts.length; i++) p.line(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], glow, w + 2, 110 * a);
  for (let i = 0; i + 1 < pts.length; i++) p.line(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], col, w, 255 * a);
  for (let i = 0; i + 1 < pts.length; i++) p.line(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], [255, 255, 255], Math.max(1, w - 1), 255 * a);
}

function electric(j: Job): Built {
  const s = j.s;
  const col = colourOf(j.words) ?? [110, 190, 255];
  return {
    loop: true,
    fps: 14,
    draw: (p, _t, i) => {
      const r = j.rng.fork(`el${i}`);
      const y = s * 0.5;
      const main = bolt(r, s * 0.1, y + r.range(-3, 3), s * 0.9, y + r.range(-3, 3), s * 0.2, 9);
      p.disc(s * 0.1, main[0][1], s * 0.06, col, 120);
      p.disc(s * 0.9, main[main.length - 1][1], s * 0.06, col, 120);
      strokeBolt(p, main, lighten(col, 0.3), col, Math.max(1, Math.round(s / 48)));
      for (let b = 0; b < 2; b++) {
        const at = main[r.int(2, main.length - 3)];
        const ex = at[0] + r.range(-0.2, 0.2) * s;
        const ey = at[1] + (b ? 1 : -1) * r.range(0.15, 0.3) * s;
        strokeBolt(p, bolt(r, at[0], at[1], ex, ey, s * 0.08, 5), lighten(col, 0.3), col, 1, 0.8);
      }
    },
  };
}

function lightning(j: Job): Built {
  const s = j.s;
  const col = colourOf(j.words) ?? [200, 215, 255];
  const rng = rsub(j, 'strike');
  const x0 = s * rng.range(0.35, 0.65);
  const x1 = s * rng.range(0.35, 0.65);
  const main = bolt(rng, x0, s * 0.06, x1, s * 0.94, s * 0.28, 11);
  const forks = [0, 1, 2].map(() => {
    const at = main[rng.int(2, main.length - 3)];
    return bolt(rng, at[0], at[1], at[0] + rng.range(-0.3, 0.3) * s, at[1] + rng.range(0.15, 0.35) * s, s * 0.1, 5);
  });
  const alphaOf = [1, 0.55, 0.95, 0.5, 0.25, 0.1];
  return {
    loop: false,
    fps: 14,
    draw: (p, _t, i) => {
      const f = alphaOf[i % alphaOf.length] * (i >= alphaOf.length ? 0.1 : 1);
      p.disc(x1, s * 0.5, s * 0.34 * f, col, 60 * f);
      const w = Math.max(1, Math.round((s / 40) * (0.6 + 0.6 * f)));
      strokeBolt(p, main, [225, 235, 255], col, w, f);
      if (i !== 1 && i !== 3) for (const fk of forks) strokeBolt(p, fk, [225, 235, 255], col, 1, f * 0.9);
    },
  };
}

function muzzle(j: Job, n: number): Built {
  const s = j.s;
  const rng = rsub(j, 'muzzle');
  const spikes = Array.from({ length: 10 }, (_, k) => ({
    a: (k / 10) * TAU - Math.PI / 2 + rng.range(-0.1, 0.1),
    l: rng.range(0.55, 1),
    w: rng.range(0.16, 0.26),
  }));
  const scales = n >= 4 ? [0.7, 1, 0.8, 0.42] : [0.85, 1, 0.5];
  const col = colourOf(j.words);
  return {
    loop: false,
    fps: 24,
    frames: n,
    draw: (p, _t, i) => {
      const sc = scales[i % scales.length];
      const cx = s / 2;
      const cy = s * 0.56;
      const rr = j.rng.fork(`m${i}`);
      const layer = (k: number, c: RGB) => {
        const pts: [number, number][] = [];
        for (const sp of spikes) {
          const long = sp.a > -Math.PI / 2 - 0.2 && sp.a < -Math.PI / 2 + 0.2 ? 1.25 : 1;
          const L = s * 0.46 * sp.l * long * sc * k * (0.85 + 0.3 * rr.next());
          pts.push([cx + Math.cos(sp.a - sp.w) * s * 0.1 * sc * k, cy + Math.sin(sp.a - sp.w) * s * 0.1 * sc * k]);
          pts.push([cx + Math.cos(sp.a) * L, cy + Math.sin(sp.a) * L]);
          pts.push([cx + Math.cos(sp.a + sp.w) * s * 0.1 * sc * k, cy + Math.sin(sp.a + sp.w) * s * 0.1 * sc * k]);
        }
        p.poly(pts, c);
        p.disc(cx, cy, s * 0.11 * sc * k + 0.5, c);
      };
      layer(1, col ? mul(col, 0.9) : [255, 138, 28]);
      layer(0.68, col ? lighten(col, 0.3) : [255, 206, 70]);
      layer(0.36, [255, 252, 220]);
      if (i === n - 1 && n > 3) puff(p, cx, cy - s * 0.2, s * 0.1, [120, 116, 110], 0.5);
    },
  };
}

function droplets(p: Paint, parts: { a: number; v: number; r: number }[], t: number, c: Ctx2): void {
  const { s, col, hi, g, ox, oy, fadeFrom } = c;
  for (const q of parts) {
    const x = ox + Math.cos(q.a) * q.v * s * t * 0.9;
    const y = oy + Math.sin(q.a) * q.v * s * t * 0.9 + g * s * t * t;
    const a = 255 * (1 - sstep(fadeFrom, 1, t));
    const r = q.r * s * (1 - 0.25 * t);
    if (t < 0.5 && q.v > 0.45) {
      const x0 = ox + Math.cos(q.a) * q.v * s * Math.max(0, t - 0.12) * 0.9;
      const y0 = oy + Math.sin(q.a) * q.v * s * Math.max(0, t - 0.12) * 0.9 + g * s * Math.max(0, t - 0.12) ** 2;
      p.line(x0, y0, x, y, col, Math.max(1, Math.round(r * 1.2)), a * 0.7);
    }
    p.disc(x, y, Math.max(0.8, r), col, a);
    if (r > 1.6) p.set(x - r * 0.4, y - r * 0.4, hi, a);
  }
}
interface Ctx2 {
  s: number;
  col: RGB;
  hi: RGB;
  g: number;
  ox: number;
  oy: number;
  fadeFrom: number;
}

function blood(j: Job): Built {
  const s = j.s;
  const rng = rsub(j, 'blood');
  const parts = Array.from({ length: 24 }, () => ({ a: rng.range(-Math.PI, 0) + rng.range(-0.5, 0.5), v: rng.range(0.2, 0.75), r: rng.range(0.018, 0.045) }));
  return {
    loop: false,
    fps: 12,
    draw: (p, t) => {
      if (t < 0.5) puff(p, s / 2, s * 0.55, s * 0.17 * (1 - t / 0.5) + 1, [150, 12, 14], 0.85);
      droplets(p, parts, t, { s, col: [168, 14, 16], hi: [232, 70, 62], g: 0.95, ox: s / 2, oy: s * 0.55, fadeFrom: 0.7 });
    },
  };
}

function gore(j: Job): Built {
  const s = j.s;
  const rng = rsub(j, 'gore');
  const parts = Array.from({ length: 12 }, () => ({ a: rng.range(-Math.PI, 0) + rng.range(-0.4, 0.4), v: rng.range(0.15, 0.62), r: rng.range(0.016, 0.03) }));
  const chunks = Array.from({ length: 6 }, () => ({
    a: rng.range(-Math.PI * 0.95, -Math.PI * 0.05),
    v: rng.range(0.15, 0.5),
    sz: rng.range(0.05, 0.085),
    seed: rng.u32(),
  }));
  return {
    loop: false,
    fps: 10,
    draw: (p, t) => {
      droplets(p, parts, t, { s, col: [150, 10, 14], hi: [210, 60, 56], g: 0.9, ox: s / 2, oy: s * 0.5, fadeFrom: 0.8 });
      for (const c of chunks) {
        const x = s / 2 + Math.cos(c.a) * c.v * s * t * 0.9;
        const y = s * 0.5 + Math.sin(c.a) * c.v * s * t * 0.9 + 0.85 * s * t * t;
        const r = c.sz * s;
        const m = new Mask(p.w, p.h);
        m.blob(x, y, r, new Rng(c.seed), 0.4);
        m.paint(
          p,
          [
            [88, 8, 14],
            [150, 28, 38],
            [206, 74, 84],
            [236, 140, 140],
          ],
          2,
          255 * (1 - sstep(0.85, 1, t)),
        );
      }
    },
  };
}

function poison(j: Job): Built {
  const s = j.s;
  const rng = rsub(j, 'poison');
  const col = colourOf(j.words) ?? [96, 190, 60];
  const puffs = Array.from({ length: 9 }, () => ({ x: rng.range(0.25, 0.75), y: rng.range(0.3, 0.75), r: rng.range(0.1, 0.17), ph: rng.range(0, 1) }));
  const bubbles = Array.from({ length: 6 }, () => ({ x: rng.range(0.28, 0.72), ph: rng.range(0, 1), r: rng.range(0.012, 0.03) }));
  return {
    loop: true,
    fps: 8,
    draw: (p, t) => {
      for (const q of puffs) {
        const a = (t + q.ph) * TAU;
        puff(
          p,
          s * (q.x + 0.03 * Math.sin(a)),
          s * (q.y + 0.025 * Math.cos(a)),
          s * q.r * (1 + 0.14 * Math.sin(a * 1)),
          mul(col, 0.8 + 0.2 * Math.sin(a)),
          0.85,
        );
      }
      for (const b of bubbles) {
        const u = (t + b.ph) % 1;
        const y = s * (0.78 - u * 0.5);
        p.ring(s * (b.x + Math.sin(u * 6 + b.ph * 9) * 0.03), y, Math.max(0.4, b.r * s - 1), b.r * s + 0.6, lighten(col, 0.6), 230 * (1 - sstep(0.7, 1, u)));
      }
    },
  };
}

function toxic(j: Job): Built {
  const s = j.s;
  const rng = rsub(j, 'toxic');
  const col = colourOf(j.words) ?? [96, 220, 60];
  const bubbles = Array.from({ length: 7 }, () => ({ x: rng.range(0.25, 0.75), ph: rng.range(0, 1), r: rng.range(0.03, 0.065), y: rng.range(0.68, 0.84) }));
  const pool = new Mask(j.w, j.h);
  pool.ellipse(s / 2, s * 0.76, s * 0.4, s * 0.15, 1);
  return {
    loop: true,
    fps: 8,
    draw: (p, t) => {
      pool.paint(p, [mul(col, 0.22), mul(col, 0.45), mul(col, 0.8), lighten(col, 0.25)], 3);
      for (const b of bubbles) {
        const u = (t + b.ph) % 1;
        const r = b.r * s * (0.35 + 0.65 * Math.min(1, u * 1.3));
        if (u < 0.82) {
          p.disc(s * b.x, s * b.y - u * s * 0.04, r, mul(col, 0.7), 255);
          p.disc(s * b.x - r * 0.2, s * b.y - u * s * 0.04 - r * 0.2, Math.max(0.5, r * 0.7), lighten(col, 0.3), 255);
          p.set(s * b.x - r * 0.45, s * b.y - u * s * 0.04 - r * 0.45, [255, 255, 255]);
        } else {
          p.ring(s * b.x, s * b.y, r * 1.1, r * 1.1 + 1.2, lighten(col, 0.5), 255 * (1 - (u - 0.82) / 0.18));
        }
      }
      for (let k = 0; k < 3; k++) {
        const u = (t + k / 3) % 1;
        puff(p, s * (0.34 + 0.16 * k + Math.sin(u * 5 + k) * 0.03), s * (0.66 - u * 0.4), s * (0.04 + 0.06 * u), mul(col, 0.9), 0.6 * (1 - u));
      }
    },
  };
}

function beam(j: Job): Built {
  const s = j.s;
  const col = colourOf(j.words) ?? [80, 220, 255];
  const rng = rsub(j, 'beam');
  const pulses = Array.from({ length: 4 }, () => rng.range(0, 1));
  return {
    loop: true,
    fps: 14,
    draw: (p, t) => {
      const x0 = s * 0.07;
      const x1 = s * 0.93;
      const yc = (x: number) => s * 0.5 + Math.sin((x / s) * 9 + t * TAU) * s * 0.012;
      const th = Math.max(2, s * 0.06) * (1 + 0.15 * Math.sin(t * TAU * 2));
      for (let x = Math.round(x0); x <= x1; x++) {
        const y = yc(x);
        const end = Math.min(1, (x - x0) / (s * 0.05), (x1 - x) / (s * 0.05));
        p.rect(x, y - th * 1.7 * end, 1, th * 3.4 * end, col, 70);
        p.rect(x, y - th * 1.0 * end, 1, th * 2 * end, col, 150);
        p.rect(x, y - th * 0.55 * end, 1, th * 1.1 * end, lighten(col, 0.5), 255);
        p.rect(x, y - th * 0.2 * end, 1, Math.max(1, th * 0.4 * end), [255, 255, 255], 255);
      }
      for (const u of pulses) {
        const x = x0 + ((u + t) % 1) * (x1 - x0);
        p.disc(x, yc(x), th * 0.9, [255, 255, 255], 230);
        p.disc(x, yc(x), th * 1.5, lighten(col, 0.3), 90);
      }
      p.disc(x0, yc(x0), th * 1.8, lighten(col, 0.4), 200);
      p.disc(x0, yc(x0), th * 0.9, [255, 255, 255], 255);
      p.disc(x1, yc(x1), th * 1.4, lighten(col, 0.3), 170);
    },
  };
}

function magic(j: Job): Built {
  const s = j.s;
  const col = colourOf(j.words) ?? [176, 96, 255];
  const rng = rsub(j, 'magic');
  const motes = Array.from({ length: 9 }, (_, k) => ({ a: (k / 9) * TAU, rad: rng.range(0.22, 0.36), sp: rng.pick([1, 1, 2]), r: rng.range(1, 2.4) }));
  return {
    loop: true,
    fps: 10,
    draw: (p, t) => {
      const cx = s / 2;
      const cy = s / 2;
      const pulse = 1 + 0.12 * Math.sin(t * TAU * 2);
      p.disc(cx, cy, s * 0.2 * pulse, mul(col, 0.5), 120);
      p.disc(cx, cy, s * 0.13 * pulse, col, 210);
      p.disc(cx, cy, s * 0.07 * pulse, lighten(col, 0.7), 255);
      for (let arm = 0; arm < 3; arm++) {
        let prev: [number, number] | null = null;
        for (let k = 0; k <= 24; k++) {
          const u = k / 24;
          const a = arm * (TAU / 3) + u * 3.2 + t * TAU;
          const rr = s * (0.1 + 0.26 * u);
          const pt: [number, number] = [cx + Math.cos(a) * rr, cy + Math.sin(a) * rr];
          if (prev) p.line(prev[0], prev[1], pt[0], pt[1], lighten(col, 0.3), 1, 255 * (1 - u * 0.7));
          prev = pt;
        }
      }
      for (const m of motes) {
        const a = m.a + t * TAU * m.sp;
        glint(p, cx + Math.cos(a) * m.rad * s, cy + Math.sin(a) * m.rad * s * 0.9, m.r, lighten(col, 0.4));
      }
    },
  };
}

function portal(j: Job): Built {
  const s = j.s;
  const col = colourOf(j.words) ?? [96, 150, 255];
  const arms = j.rng.int(3, 5);
  const col2 = mix(col, [200, 90, 255], 0.5);
  return {
    loop: true,
    fps: 12,
    draw: (p, t) => {
      const cx = s / 2;
      const cy = s / 2;
      const R = s * 0.42;
      for (let y = 0; y < p.h; y++)
        for (let x = 0; x < p.w; x++) {
          const dx = x + 0.5 - cx;
          const dy = y + 0.5 - cy;
          const d = Math.hypot(dx, dy) / R;
          if (d > 1.04) continue;
          const th = Math.atan2(dy, dx);
          if (d < 0.2) {
            p.set(x, y, mul(col, 0.12 + 0.3 * d), 235);
            continue;
          }
          const v = Math.sin(arms * th + d * 11 - TAU * t) * 0.5 + 0.5;
          const rim = sstep(0.82, 0.96, d) * (1 - sstep(0.96, 1.04, d));
          const q = Math.round((v * 0.75 + rim * 0.5 + (1 - d) * 0.25) * 4) / 4;
          const c = q > 0.85 ? lighten(col, 0.8) : q > 0.55 ? mix(col, col2, 0.3) : q > 0.3 ? col2 : mul(col2, 0.4);
          p.set(x, y, c, d > 0.96 ? 200 : 255);
        }
      p.ring(cx, cy, R * 0.97, R * 1.04, lighten(col, 0.75), 255);
    },
  };
}

function impact(j: Job): Built {
  const s = j.s;
  const rng = rsub(j, 'impact');
  const rays = Array.from({ length: 9 }, (_, k) => ({ a: (k / 9) * TAU + rng.range(-0.2, 0.2), l: rng.range(0.5, 1) }));
  const chips = Array.from({ length: 7 }, () => ({ a: rng.range(0, TAU), v: rng.range(0.2, 0.5) }));
  return {
    loop: false,
    fps: 16,
    draw: (p, t) => {
      const cx = s / 2;
      const cy = s / 2;
      if (t < 0.55) {
        p.ring(cx, cy, s * 0.4 * t * 1.7 - 1, s * 0.4 * t * 1.7, [255, 235, 190], 180 * (1 - t / 0.55));
        for (const r of rays) {
          const a = 255 * (1 - sstep(0.3, 0.8, t));
          const l0 = s * 0.35 * r.l * (t * 2);
          const l1 = Math.max(0, l0 - s * 0.12 * r.l);
          p.line(cx + Math.cos(r.a) * l1, cy + Math.sin(r.a) * l1, cx + Math.cos(r.a) * l0, cy + Math.sin(r.a) * l0, [255, 200, 70], 1, a);
        }
        p.disc(cx, cy, s * 0.11 * (1 - t / 0.55) + 0.5, [255, 255, 235]);
      }
      for (const c of chips) {
        const x = cx + Math.cos(c.a) * c.v * s * (0.2 + t);
        const y = cy + Math.sin(c.a) * c.v * s * (0.2 + t) + 0.3 * s * t * t;
        p.rect(x, y, 1 + (s >= 96 ? 1 : 0), 1 + (s >= 96 ? 1 : 0), [150, 140, 128], 255 * (1 - sstep(0.5, 1, t)));
      }
      if (t > 0.2) puff(p, cx, cy - s * 0.04 * t, s * (0.06 + 0.12 * t), [140, 132, 122], 0.7 * (1 - t));
    },
  };
}

function trail(j: Job): Built {
  const s = j.s;
  const col =
    colourOf(j.words) ??
    j.rng.pick<RGB>([
      [255, 190, 70],
      [255, 120, 60],
      [120, 220, 255],
      [190, 255, 120],
    ]);
  const slope = j.rng.range(-0.25, 0.25);
  return {
    loop: false,
    fps: 16,
    draw: (p, t) => {
      const hx = s * (0.2 + 0.68 * t);
      const y = s * (0.5 + slope * (t - 0.5));
      const L = s * 0.55;
      const th = Math.max(1, Math.round(s / 40));
      for (let k = 0; k < L; k++) {
        const x = hx - k;
        if (x < s * 0.06) break;
        const f = 1 - k / L;
        const yy = y - slope * k * 0.9;
        p.rect(x, yy - th, 1, th * 2 + 1, col, 70 * f);
        p.rect(x, yy - (th >> 1), 1, th + 1, mix(col, [255, 255, 235], f), 255 * f ** 1.3);
      }
      p.disc(hx, y, th * 2, [255, 255, 240], 255);
      p.disc(hx, y, th * 3.2, col, 100);
    },
  };
}

function splash(j: Job): Built {
  const s = j.s;
  const rng = rsub(j, 'splash');
  const col = colourOf(j.words) ?? [86, 150, 232];
  const parts = Array.from({ length: 18 }, () => ({ a: -Math.PI / 2 + rng.range(-1.1, 1.1), v: rng.range(0.25, 0.7), r: rng.range(0.018, 0.035) }));
  return {
    loop: false,
    fps: 12,
    draw: (p, t) => {
      const cx = s / 2;
      const by = s * 0.74;
      p.ellipse(cx, by, s * 0.34, s * 0.09, mul(col, 0.55), 220);
      for (let k = 0; k < 2; k++) {
        const e = clamp(t * 1.4 - k * 0.2, 0, 1);
        if (e <= 0) continue;
        const rx = s * (0.08 + 0.3 * e);
        const ry = rx * 0.27;
        for (let a = 0; a < TAU; a += 0.04) p.set(cx + Math.cos(a) * rx, by + Math.sin(a) * ry, lighten(col, 0.7), 255 * (1 - e));
      }
      if (t < 0.6)
        p.ellipse(cx, by - s * 0.1 * Math.sin((t / 0.6) * Math.PI), s * 0.05 * (1 - t), s * 0.12 * Math.sin((t / 0.6) * Math.PI) + 1, lighten(col, 0.4), 230);
      droplets(p, parts, t, { s, col, hi: [235, 248, 255], g: 0.9, ox: cx, oy: by, fadeFrom: 0.75 });
    },
  };
}

function dust(j: Job): Built {
  const s = j.s;
  const rng = rsub(j, 'dust');
  const col = colourOf(j.words) ?? [176, 156, 124];
  const parts = Array.from({ length: 9 }, (_, k) => ({ side: (k / 8) * 2 - 1, r: rng.range(0.07, 0.12), up: rng.range(0.1, 0.4), dly: rng.range(0, 0.2) }));
  return {
    loop: false,
    fps: 10,
    draw: (p, t) => {
      for (const q of parts) {
        const g = clamp((t - q.dly) / (1 - q.dly), 0, 1);
        const x = s / 2 + q.side * s * 0.33 * (0.2 + g);
        const y = s * 0.74 - q.up * s * g;
        puff(p, x, y, s * q.r * (0.5 + 1.1 * g), col, (1 - g) * 0.9 * sstep(0, 0.1, g + 0.05));
      }
    },
  };
}

function fog(j: Job): Built {
  const s = j.s;
  const rng = rsub(j, 'fog');
  const parts = Array.from({ length: 10 }, () => ({ x: rng.range(0.15, 0.85), y: rng.range(0.3, 0.75), r: rng.range(0.14, 0.24), ph: rng.range(0, 1) }));
  return {
    loop: true,
    fps: 4,
    draw: (p, t) => {
      for (const q of parts) {
        const a = (t + q.ph) * TAU;
        puff(p, s * (q.x + 0.07 * Math.sin(a)), s * (q.y + 0.02 * Math.cos(a)), s * q.r * (1 + 0.08 * Math.sin(a)), [186, 192, 194], 0.42, 3);
      }
    },
  };
}

function steam(j: Job): Built {
  return smoke(j, { white: true, fast: true });
}

function glow(j: Job): Built {
  const s = j.s;
  const col =
    colourOf(j.words) ??
    j.rng.pick<RGB>([
      [255, 196, 80],
      [110, 200, 255],
      [255, 110, 190],
      [140, 255, 140],
    ]);
  const ph = j.rng.range(0, TAU);
  return {
    loop: true,
    fps: 8,
    draw: (p, t) => {
      const k = 0.88 + 0.1 * Math.sin(t * TAU) + 0.04 * Math.sin(t * TAU * 2 + 1);
      const R = s * 0.43 * k;
      for (let step = 0; step < 6; step++) {
        const f = 1 - step / 6;
        p.disc(s / 2, s / 2, R * (0.18 + 0.82 * f), mix(col, [255, 255, 255], (1 - f) * 0.9), 28 + (1 - f) * 90);
      }
      p.disc(s / 2, s / 2, R * 0.16, [255, 255, 255], 255);
      for (let m = 0; m < 3; m++) {
        const a = ph + (m * TAU) / 3 + t * TAU;
        glint(p, s / 2 + Math.cos(a) * R * 0.7, s / 2 + Math.sin(a) * R * 0.7, 1, lighten(col, 0.6), 230);
      }
    },
  };
}

function drip(j: Job): Built {
  const s = j.s;
  const text = j.words.toLowerCase();
  const ox = s * (0.5 + j.rng.range(-0.1, 0.1));
  const col: RGB = /blood/.test(text) ? [160, 14, 18] : /oil|tar|black/.test(text) ? [24, 24, 28] : (colourOf(j.words) ?? [86, 150, 232]);
  return {
    loop: true,
    fps: 8,
    draw: (p, t) => {
      const top = s * 0.14;
      const floor = s * 0.82;
      // The ledge the liquid hangs from.
      p.rect(ox - s * 0.22, top - s * 0.08, s * 0.44, s * 0.08, [70, 70, 76]);
      p.rect(ox - s * 0.22, top - s * 0.08, s * 0.44, 1, [120, 120, 128]);
      p.rect(ox - s * 0.22, floor + 1, s * 0.44, 1, [60, 60, 66]);
      const drop = (x: number, y: number, r: number, tail: number) => {
        if (tail > 0)
          p.poly(
            [
              [x, y - tail],
              [x - r * 0.7, y - r * 0.4],
              [x + r * 0.7, y - r * 0.4],
            ],
            col,
          );
        p.disc(x, y, r, col);
        p.set(x - r * 0.4, y - r * 0.3, lighten(col, 0.7));
      };
      if (t < 0.5) {
        const g = t / 0.5;
        p.rect(ox - 1, top, 2, g * s * 0.04 + 1, col);
        drop(ox, top + s * 0.03 + g * s * 0.05, s * (0.02 + 0.03 * g), 0);
      } else if (t < 0.82) {
        const g = (t - 0.5) / 0.32;
        drop(ox, top + s * 0.08 + g * g * (floor - top - s * 0.1), s * 0.04, s * 0.05);
      } else {
        const g = (t - 0.82) / 0.18;
        p.ring(ox, floor, s * 0.2 * g, s * 0.2 * g + 1, lighten(col, 0.3), 255 * (1 - g));
        p.ellipse(ox, floor, s * 0.07 * (1 - g * 0.3), 1.5, col);
        if (g < 0.7) for (const sd of [-1, 1]) p.disc(ox + sd * s * 0.1 * g, floor - s * 0.1 * Math.sin((g * Math.PI) / 0.7), 1, col);
      }
    },
  };
}

function orb(j: Job): Built {
  const s = j.s;
  const text = j.words.toLowerCase();
  const col: RGB = /health|medic|life|heal/.test(text)
    ? [255, 70, 70]
    : /armo/.test(text)
      ? [90, 150, 255]
      : /ammo|bullet/.test(text)
        ? [255, 210, 70]
        : (colourOf(j.words) ??
          j.rng.pick<RGB>([
            [80, 230, 255],
            [140, 255, 120],
            [255, 120, 220],
            [255, 200, 80],
          ]));
  const ph0 = j.rng.range(0, TAU);
  const motes = Array.from({ length: 5 }, (_, k) => ({ a: ph0 + (k / 5) * TAU, r: 0.3 }));
  return {
    loop: true,
    fps: 8,
    draw: (p, t) => {
      const cx = s / 2;
      const cy = s / 2;
      const k = 1 + 0.08 * Math.sin(t * TAU);
      p.disc(cx, cy, s * 0.4 * k, col, 40);
      p.disc(cx, cy, s * 0.32 * k, col, 70);
      const R = s * 0.2 * (0.97 + 0.05 * Math.sin(t * TAU));
      for (let y = Math.floor(cy - R); y <= Math.ceil(cy + R); y++)
        for (let x = Math.floor(cx - R); x <= Math.ceil(cx + R); x++) {
          const dx = x + 0.5 - cx;
          const dy = y + 0.5 - cy;
          if (dx * dx + dy * dy > R * R) continue;
          const lit = clamp(0.62 - (dx + dy) / (R * 2.2), 0, 1);
          p.set(x, y, lit > 0.82 ? lighten(col, 0.75) : lit > 0.55 ? lighten(col, 0.25) : lit > 0.3 ? col : mul(col, 0.55));
        }
      p.set(cx - R * 0.45, cy - R * 0.5, [255, 255, 255]);
      p.set(cx - R * 0.45 + 1, cy - R * 0.5, [255, 255, 255]);
      for (const m of motes) {
        const a = m.a + t * TAU;
        glint(p, cx + Math.cos(a) * s * m.r, cy + Math.sin(a) * s * m.r * 0.85, 1 + (Math.sin(a * 2 + t * TAU) > 0.6 ? 1 : 0), lighten(col, 0.5));
      }
    },
  };
}

function projectile(j: Job): Built {
  const s = j.s;
  const col = colourOf(j.words);
  const ramps = col ? [mul(col, 0.2), mul(col, 0.5), mul(col, 0.85), col, lighten(col, 0.85)] : FIRE;
  return {
    loop: true,
    fps: 12,
    draw: (p, t, i) => {
      const rr = j.rng.fork(`pr${i}`);
      const cx = s * 0.58;
      const cy = s * 0.46;
      const tail: { x: number; y: number; r: number; h: number }[] = [];
      for (let k = 7; k >= 1; k--) {
        const f = k / 7;
        tail.push({ x: cx - f * s * 0.3 + rr.range(-1.5, 1.5), y: cy + f * s * 0.3 + rr.range(-1.5, 1.5), r: s * (0.17 - 0.12 * f), h: 1.1 - f * 0.8 });
      }
      tail.push({ x: cx, y: cy, r: s * (0.22 + 0.015 * Math.sin(t * TAU)), h: 1.4 });
      field(p, tail, ramps, 0.16);
      p.disc(cx - s * 0.03, cy - s * 0.03, s * 0.05, [255, 255, 240]);
    },
  };
}

function casing(j: Job): Built {
  const s = j.s;
  const a0 = j.rng.range(0, TAU);
  const spin = j.rng.pick([1, 1, 2]) * (j.rng.chance(0.5) ? 1 : -1);
  return {
    loop: false,
    fps: 12,
    draw: (p, t) => {
      const L = s * 0.15;
      const W = s * 0.055;
      const cx = s * (0.3 + 0.38 * t);
      const cy = s * (0.28 + 0.5 * t * t) - s * 0.2 * Math.sin(t * Math.PI) * (1 - t);
      const ang = a0 + t * TAU * spin * 1.5;
      const c = Math.cos(ang);
      const sn = Math.sin(ang);
      for (let y = Math.floor(cy - L - 1); y <= Math.ceil(cy + L + 1); y++)
        for (let x = Math.floor(cx - L - 1); x <= Math.ceil(cx + L + 1); x++) {
          const dx = x + 0.5 - cx;
          const dy = y + 0.5 - cy;
          const u = dx * c + dy * sn;
          const v = -dx * sn + dy * c;
          const w = W * (u > L * 0.45 ? 0.72 : 1);
          if (Math.abs(u) > L || Math.abs(v) > w) continue;
          // Brass, brighter on the side that faces the top left light.
          const lit = clamp(0.5 - (v * -sn * -1 * 0 + (dx + dy) * 0.5) / (L * 1.2), 0, 1);
          let col: RGB = lit > 0.62 ? [248, 214, 110] : lit > 0.4 ? [214, 164, 62] : [150, 106, 36];
          if (u < -L + 1.6) col = [236, 224, 190];
          if (u > L - 1.6) col = [60, 40, 20];
          else if (u > L * 0.45 - 0.5 && u < L * 0.45 + 0.7) col = mul(col, 0.7);
          p.set(x, y, col);
        }
    },
  };
}

// ---------------------------------------------------------------- the generator

const BUILDERS: Record<string, (j: Job, n: number) => Built> = {
  fire,
  smoke: (j) => smoke(j),
  explosion,
  sparks,
  electric,
  lightning,
  muzzle: (j, n) => muzzle(j, n),
  'blood-spray': blood,
  gore,
  poison,
  beam,
  magic,
  portal,
  impact,
  trail,
  splash,
  dust,
  fog,
  steam,
  glow,
  drip,
  toxic,
  orb,
  projectile,
  casing,
};

export function effectBuiltIn(r: BuiltInRequest): BuiltInResult {
  const j = startJob(r, EFFECT_HINTS, 'glow', ALIASES);
  const asked = Math.round(r.settings.frames || 6);
  const n = j.hint === 'muzzle' ? clamp(asked, 3, 4) : Math.max(4, asked);
  const b = BUILDERS[j.hint](j, n);
  const frames = [];
  for (let i = 0; i < n; i++) {
    const img = blank(j.w, j.h);
    b.draw(new Paint(img), b.loop ? i / n : i / (n - 1), i);
    frames.push(img);
  }
  const done = polish(frames, r, 'effect');
  return {
    frames: done,
    animations: [{ name: j.hint, from: 0, to: n - 1, fps: b.fps, loop: b.loop }],
    notes: [`${n} frames of ${j.hint}, each drawn at its own moment (${b.loop ? 'it loops' : 'it plays once'}).`],
  };
}

registerBuiltIn('effect', effectBuiltIn);
