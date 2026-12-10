/**
 * Built-in skies: seamless 4:1 panoramas (the left and right edges meet) with the horizon in the lower third. Day,
 * clouds, night, sunset, sunrise, space, nebula, fog, mountains, city and static, all drawn from seeded noise and
 * periodic ridge lines, so the same seed gives the same sky and a different variation a different one.
 */
import { registerBuiltIn, type BuiltInRequest, type BuiltInResult } from '../generate';
import { blank } from '../image';
import { clamp, fbm, hash2, lighten, mix, mul, Paint, polish, ramp, startJob, type Job, type RGB } from './font';

export const SKY_HINTS = ['day', 'clouds', 'night', 'sunset', 'sunrise', 'space', 'nebula', 'fog', 'mountains', 'city', 'static'] as const;
const ALIASES: Record<string, string> = {
  skybox: 'day',
  sky: 'day',
  horizon: 'mountains',
  scenery: 'mountains',
  stars: 'night',
  window: 'city',
  cloud: 'clouds',
};

const sstep = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const TAU = Math.PI * 2;

interface Ctx {
  j: Job;
  w: number;
  h: number;
  hy: number;
  /** Cells across the whole width for noise that repeats. */
  cells: number;
}

/** A column of sky colour between stops from the top to the horizon, then a haze below it. */
function vertical(c: Ctx, y: number, stops: RGB[], below: RGB): RGB {
  if (y <= c.hy) return ramp(stops, y / c.hy);
  const t = sstep(0, 1, (y - c.hy) / (c.h - c.hy));
  return mix(stops[stops.length - 1], below, t * 0.85);
}

function wrapDx(x: number, cx: number, w: number): number {
  let d = x - cx;
  if (d > w / 2) d -= w;
  if (d < -w / 2) d += w;
  return d;
}

function scatterStars(p: Paint, c: Ctx, count: number, maxY: number, cols: RGB[]): void {
  const { rng } = c.j;
  for (let i = 0; i < count; i++) {
    const x = rng.int(2, c.w - 3);
    const y = rng.int(1, Math.max(2, Math.floor(maxY)));
    const col = rng.pick(cols);
    const b = rng.range(0.4, 1);
    p.set(x, y, mul(col, b));
    if (rng.chance(0.04) && c.j.s >= 48) {
      p.set(x - 1, y, mul(col, b * 0.5));
      p.set(x + 1, y, mul(col, b * 0.5));
      p.set(x, y - 1, mul(col, b * 0.5));
      p.set(x, y + 1, mul(col, b * 0.5));
      p.set(x, y, [255, 255, 255]);
    }
  }
}

function cloudField(c: Ctx, x: number, y: number, seed: number, yCells: number, stretch = 1): { d: number; lit: number } {
  const u = (x / c.w) * c.cells;
  const v = (y / c.h) * yCells;
  const d = fbm(u / stretch, v, seed, 4, c.cells / stretch);
  const e = 1.3 / c.cells;
  const lit = fbm((u + e) / stretch, v + e * 1.5, seed, 4, c.cells / stretch) - fbm((u - e) / stretch, v - e * 1.5, seed, 4, c.cells / stretch);
  return { d, lit };
}

function glowAdd(c: Ctx, base: RGB, x: number, y: number, sx: number, sy: number, r: number, glow: RGB, k = 0.6): RGB {
  const d = Math.hypot(wrapDx(x, sx, c.w), (y - sy) * 1.4) / r;
  const g = Math.max(0, 1 - d / 4.5) ** 2 * k;
  return g > 0 ? mix(base, glow, g) : base;
}

// ---------------------------------------------------------------- the designs

function daySky(c: Ctx, withClouds: boolean): RGB[] | ((x: number, y: number) => RGB) {
  const { rng } = c.j;
  const blue = rng.range(0, 1);
  const top: RGB = [40 + blue * 20, 96 + blue * 25, 196 + rng.range(0, 30)];
  const mid: RGB = [96, 160, 232];
  const hor: RGB = [196, 226, 246];
  const haze: RGB = [150, 190, 200];
  const sx = rng.range(0.2, 0.8) * c.w;
  const sy = c.h * rng.range(0.16, 0.3);
  const sr = c.h * 0.07;
  const seed = rng.int(1, 99999);
  const dense = withClouds;
  return (x, y) => {
    let col = vertical(c, y, [top, mid, hor], haze);
    col = glowAdd(c, col, x, y, sx, sy, sr, [255, 250, 220], 0.55);
    if (Math.hypot(wrapDx(x, sx, c.w), y - sy) < sr) col = [255, 252, 225];
    if (y < c.hy * 1.05 || dense) {
      const f = cloudField(c, x, y, seed, dense ? 3 : 2.2);
      const lo = dense ? 0.46 : 0.57;
      const a = sstep(lo, lo + (dense ? 0.07 : 0.05), f.d);
      if (a > 0.5) {
        const body = f.d > lo + 0.14 ? 0.55 : 0.8;
        let cc: RGB = f.lit > 0.015 ? [252, 252, 255] : f.lit < -0.02 ? [168, 184, 208] : [218, 228, 242];
        if (f.d > lo + 0.2 && f.lit < 0) cc = [150, 166, 194];
        col = mix(col, cc, body + 0.2);
      }
    }
    return col;
  };
}

function nightSky(c: Ctx): (x: number, y: number) => RGB {
  const { rng } = c.j;
  const top: RGB = [3, 5, 22];
  const mid: RGB = [10, 18, 52];
  const hor: RGB = [28, 40, 84];
  const seed = rng.int(1, 9999);
  return (x, y) => {
    let col = vertical(c, y, [top, mid, hor], [6, 9, 24]);
    const f = fbm((x / c.w) * c.cells, (y / c.h) * 2, seed, 3, c.cells);
    if (f > 0.58) col = mix(col, [30, 44, 92], (f - 0.58) * 2.2);
    return col;
  };
}

function drawMoon(p: Paint, c: Ctx): void {
  const { rng } = c.j;
  const r = Math.max(4, Math.round(c.h * 0.1));
  const mx = Math.round(rng.range(0.25, 0.75) * c.w);
  const my = Math.round(c.h * rng.range(0.2, 0.32));
  const crescent = rng.chance(0.4);
  // A faint halo first.
  for (let k = 3; k >= 1; k--) p.disc(mx, my, r + k * Math.max(1, c.h / 40), [60, 78, 130], 40);
  for (let y = my - r; y <= my + r; y++)
    for (let x = mx - r; x <= mx + r; x++) {
      const dx = x + 0.5 - mx;
      const dy = y + 0.5 - my;
      if (dx * dx + dy * dy > r * r) continue;
      if (crescent && (dx - r * 0.45) ** 2 + (dy + r * 0.1) ** 2 < (r * 0.95) ** 2) continue;
      const lit = clamp(0.62 - (dx + dy) / (r * 2.2), 0, 1);
      let col = mix([150, 156, 176], [244, 244, 224], lit);
      const cr = (hash2(Math.floor(x / 3), Math.floor(y / 3), c.j.seed) < 0.1 ? 0.88 : 1) * 1;
      col = mul(col, cr);
      p.set(x, y, col);
    }
  if (!crescent) {
    for (let i = 0; i < 4; i++) {
      const a = rng.range(0, TAU);
      const d = rng.range(0, r * 0.65);
      p.disc(mx + Math.cos(a) * d, my + Math.sin(a) * d, Math.max(1, r * rng.range(0.1, 0.2)), [176, 180, 196]);
    }
  }
}

function sunsetSky(c: Ctx, sunrise: boolean): (x: number, y: number) => RGB {
  const { rng } = c.j;
  const stops: RGB[] = sunrise
    ? [
        [64, 84, 168],
        [150, 130, 196],
        [250, 170, 150],
        [255, 222, 150],
      ]
    : [
        [34, 20, 84],
        [128, 44, 120],
        [238, 96, 60],
        [255, 176, 72],
      ];
  const below: RGB = sunrise ? [70, 64, 100] : [52, 22, 46];
  const sx = rng.range(0.25, 0.75) * c.w;
  const r = c.h * 0.14;
  const sy = c.hy - r * rng.range(0.1, 0.5);
  const seed = rng.int(1, 9999);
  const glow: RGB = sunrise ? [255, 232, 170] : [255, 190, 90];
  return (x, y) => {
    let col = vertical(c, y, stops, below);
    col = glowAdd(c, col, x, y, sx, sy, r, glow, 0.8);
    if (y <= c.hy + 1 && Math.hypot(wrapDx(x, sx, c.w), y - sy) < r) col = sunrise ? [255, 244, 190] : [255, 226, 130];
    // Long streaks of cloud lit from below.
    if (y < c.hy) {
      const d = fbm(((x / c.w) * c.cells) / 2, (y / c.h) * 9, seed, 3, c.cells / 2);
      if (d > 0.52) {
        const edge = d < 0.58;
        const cc: RGB = sunrise ? (edge ? [255, 190, 160] : [190, 120, 160]) : edge ? [255, 140, 70] : [96, 36, 92];
        col = mix(col, cc, 0.85);
      }
    }
    return col;
  };
}

function spaceSky(c: Ctx, nebula: boolean): (x: number, y: number) => RGB {
  const { rng } = c.j;
  const seed = rng.int(1, 9999);
  const seed2 = rng.int(1, 9999);
  const palettes: RGB[][] = [
    [
      [200, 40, 150],
      [50, 150, 230],
      [120, 60, 230],
    ],
    [
      [230, 90, 40],
      [250, 190, 60],
      [150, 40, 90],
    ],
    [
      [40, 200, 150],
      [40, 110, 220],
      [150, 230, 120],
    ],
  ];
  const pal = rng.pick(palettes);
  return (x, y) => {
    const u = (x / c.w) * c.cells;
    const v = (y / c.h) * 3;
    let col: RGB = [3, 3, 12];
    if (nebula) {
      const a = fbm(u, v, seed, 5, c.cells);
      const b = fbm(u * 1.3 + 4, v * 1.3, seed2, 4, Math.round(c.cells * 1.3));
      const k = sstep(0.38, 0.75, a);
      col = mix(col, mix(pal[0], pal[1], sstep(0.3, 0.7, b)), k * 0.85);
      const core = sstep(0.62, 0.8, a * 0.6 + b * 0.5);
      col = mix(col, pal[2], core * 0.55);
      col = mix(col, [255, 240, 255], sstep(0.78, 0.9, a * 0.5 + b * 0.55) * 0.5);
    } else {
      const a = fbm(u * 0.7, v * 0.7, seed, 3, Math.round(c.cells * 0.7));
      col = mix(col, [14, 12, 42], sstep(0.45, 0.7, a));
    }
    return col;
  };
}

function drawPlanet(p: Paint, c: Ctx): void {
  const { rng } = c.j;
  const r = c.h * rng.range(0.2, 0.3);
  const cx = rng.range(0.25, 0.75) * c.w;
  const cy = c.h * rng.range(0.35, 0.55);
  const base = rng.pick<RGB>([
    [200, 120, 70],
    [80, 130, 200],
    [120, 170, 110],
    [190, 170, 130],
  ]);
  for (let y = Math.floor(cy - r); y <= Math.ceil(cy + r); y++)
    for (let x = Math.floor(cx - r); x <= Math.ceil(cx + r); x++) {
      const dx = x + 0.5 - cx;
      const dy = y + 0.5 - cy;
      const d2 = dx * dx + dy * dy;
      if (d2 > r * r) continue;
      const band = Math.sin((dy / r) * 9 + Math.sin((dx / r) * 3) * 0.8);
      let col = mul(base, 0.85 + band * 0.12);
      const lit = clamp(0.5 - (dx + dy) / (r * 2.4), 0, 1);
      col = mix(mul(col, 0.25), lighten(col, 0.15), sstep(0.0, 0.85, lit));
      p.set(x, y, col);
    }
  if (rng.chance(0.5)) {
    // A ring: the near half in front of the planet.
    for (let a = 0; a < TAU; a += 0.01) {
      const rx = r * 1.7;
      const ry = r * 0.32;
      const x = cx + Math.cos(a) * rx;
      const y = cy + Math.sin(a) * ry - 0;
      const front = Math.sin(a) > 0;
      const inside = Math.hypot(x - cx, (y - cy) * 1.0) < r;
      if (!front && inside) continue;
      p.set(x, y, mul(lighten(base, 0.3), 0.8));
      p.set(x, y + 1, mul(base, 0.55));
    }
  }
}

function fogSky(c: Ctx): (x: number, y: number) => RGB {
  const seed = c.j.rng.int(1, 9999);
  const tint = c.j.rng.range(-8, 8);
  return (x, y) => {
    const g = y / c.h;
    let col: RGB = mix([118 + tint, 128, 126], [188 + tint, 194, 188], sstep(0, 0.7, g));
    const f = fbm((x / c.w) * c.cells, (y / c.h) * 3.5, seed, 4, c.cells);
    col = mix(col, [214, 218, 212], sstep(0.45, 0.8, f) * 0.55);
    col = mix(col, [96, 104, 100], sstep(0.72, 1, g) * 0.5);
    return col;
  };
}

function ridge(c: Ctx, rng: Job['rng'], base: number, amp: number): (x: number) => number {
  const ks = [1, 2, 3, 5, 8, 13];
  const ph = ks.map(() => rng.range(0, TAU));
  const am = ks.map((_k, i) => 1 / (i + 1.2));
  const norm = am.reduce((a, b) => a + b, 0);
  return (x) => {
    let v = 0;
    for (let i = 0; i < ks.length; i++) v += am[i] * (1 - Math.abs(Math.sin((TAU * ks[i] * x) / c.w + ph[i])));
    return base - (v / norm) * amp;
  };
}

function mountainSky(c: Ctx): (x: number, y: number) => RGB {
  const { rng } = c.j;
  const sky: RGB[] = [
    [70, 116, 196],
    [150, 188, 228],
    [226, 224, 232],
  ];
  const layers = [
    { f: ridge(c, rng, c.hy - c.h * 0.02, c.h * 0.4), col: [126, 140, 180] as RGB, snow: true },
    { f: ridge(c, rng, c.hy + c.h * 0.04, c.h * 0.32), col: [78, 94, 128] as RGB, snow: true },
    { f: ridge(c, rng, c.hy + c.h * 0.14, c.h * 0.22), col: [38, 54, 56] as RGB, snow: false },
  ];
  return (x, y) => {
    let col = vertical(c, y, sky, [140, 170, 190]);
    for (let li = 0; li < layers.length; li++) {
      const L = layers[li];
      const top = L.f(x);
      if (y < top) continue;
      const slope = L.f(x + 1) - L.f(x - 1);
      let k = slope < -0.4 ? 1.22 : slope > 0.4 ? 0.74 : 1;
      let cc = mul(L.col, k);
      // Texture: a few stripes down the face so it is not flat.
      if (hash2(Math.floor(x / 2), Math.floor(y / 3), c.j.seed + li) < 0.12) cc = mul(cc, 0.9);
      if (L.snow && top < c.hy - c.h * (li === 0 ? 0.22 : 0.17) && y < top + c.h * 0.06 + (hash2(Math.floor(x / 2), 0, 5) * c.h) / 25)
        cc = k > 1 ? [250, 250, 255] : [196, 206, 228];
      col = cc;
    }
    return col;
  };
}

function skyline(p: Paint, c: Ctx, o: { base: number; hMin: number; hMax: number; body: RGB; windows: boolean; lit: RGB[]; roofs: boolean }): void {
  const { rng } = c.j;
  const pitch = Math.max(3, Math.round(c.j.s / 16));
  let x = 0;
  let tallest = { x: 0, top: c.h };
  // The buildings first, so the last can be as tall as the first (the panorama wraps).
  const blds: { x: number; bw: number; bh: number }[] = [];
  while (x < c.w) {
    let bw = rng.int(Math.round(c.j.s * 0.14), Math.round(c.j.s * 0.34));
    if (c.w - (x + bw) < c.j.s * 0.14) bw = c.w - x;
    blds.push({ x, bw, bh: Math.round(c.h * rng.range(o.hMin, o.hMax)) });
    x += bw;
  }
  if (blds.length > 1) blds[blds.length - 1].bh = blds[0].bh;
  for (const b of blds) {
    const { x, bw, bh } = b;
    const top = o.base - bh;
    p.rect(x, top, bw, c.h - top, o.body);
    p.rect(x, top, bw, 1, lighten(o.body, 0.18));
    p.rect(x, top, 1, c.h - top, lighten(o.body, 0.08));
    if (o.roofs) {
      if (rng.chance(0.5)) p.rect(x + Math.floor(bw / 4), top - Math.max(1, pitch >> 1), Math.max(2, bw >> 1), Math.max(1, pitch >> 1), o.body);
      if (rng.chance(0.35)) p.rect(x + Math.floor(bw / 2), top - Math.round(c.h * 0.07), 1, Math.round(c.h * 0.07), o.body);
    }
    if (o.windows)
      for (let wy = top + pitch; wy < c.h - 1; wy += pitch)
        for (let wx = x + 2; wx + pitch - 1 <= x + bw - 1; wx += pitch)
          if (rng.chance(0.42)) {
            const col = rng.pick(o.lit);
            p.rect(wx, wy, pitch - 1, pitch - 1, col);
          }
    if (top < tallest.top && x > 4 && x + bw < c.w - 4) tallest = { x: x + Math.floor(bw / 2), top };
  }
  if (o.roofs) {
    p.rect(tallest.x, tallest.top - Math.round(c.h * 0.08), 1, Math.round(c.h * 0.08), o.body);
    p.set(tallest.x, tallest.top - Math.round(c.h * 0.08) - 1, [255, 50, 40]);
  }
}

function citySky(c: Ctx): (x: number, y: number) => RGB {
  const { rng } = c.j;
  const warm = rng.chance(0.5);
  const stops: RGB[] = warm
    ? [
        [24, 20, 60],
        [96, 48, 100],
        [226, 110, 80],
      ]
    : [
        [6, 10, 34],
        [20, 34, 80],
        [58, 82, 130],
      ];
  return (_x, y) => vertical(c, y, stops, stops[0]);
}

function staticSky(c: Ctx): (x: number, y: number) => RGB {
  const bands: { y: number; h: number; off: number }[] = [];
  for (let i = 0; i < 4; i++) bands.push({ y: c.j.rng.int(0, c.h - 1), h: c.j.rng.int(2, Math.max(3, Math.round(c.h / 8))), off: c.j.rng.int(1, 40) });
  return (x, y) => {
    let xx = x;
    for (const b of bands) if (y >= b.y && y < b.y + b.h) xx = (x + b.off) % c.w;
    const n = hash2(xx, y, c.j.seed);
    let v = Math.floor(n * 4) * 64 + 20;
    if (y % 2 === 1) v *= 0.7;
    const t = hash2(xx >> 1, y, c.j.seed + 7);
    return [v * (t > 0.93 ? 1.2 : 1), v * (t < 0.05 ? 0.8 : 1), v * (t > 0.96 ? 0.7 : 1)];
  };
}

export function skyBuiltIn(r: BuiltInRequest): BuiltInResult {
  if (r.item.output !== 'sky') throw new Error(`The sky generator draws panoramas, not ${r.item.name.toLowerCase()}.`);
  const j = startJob(r, SKY_HINTS, 'day', ALIASES);
  const img = blank(j.w, j.h);
  const p = new Paint(img);
  const hy = Math.round(j.h * 0.68);
  const c: Ctx = { j, w: j.w, h: j.h, hy, cells: 8 };
  let col: (x: number, y: number) => RGB;
  let after: (() => void) | null = null;
  switch (j.hint) {
    case 'clouds':
      col = daySky(c, true) as (x: number, y: number) => RGB;
      break;
    case 'night':
      col = nightSky(c);
      after = () => {
        scatterStars(p, c, Math.round((j.w * j.h) / 140), hy, [
          [255, 255, 255],
          [190, 210, 255],
          [255, 235, 190],
        ]);
        drawMoon(p, c);
      };
      break;
    case 'sunset':
    case 'sunrise':
      col = sunsetSky(c, j.hint === 'sunrise');
      break;
    case 'space':
    case 'nebula':
      col = spaceSky(c, j.hint === 'nebula');
      after = () => {
        scatterStars(p, c, Math.round((j.w * j.h) / (j.hint === 'nebula' ? 90 : 60)), j.h - 2, [
          [255, 255, 255],
          [180, 200, 255],
          [255, 220, 170],
          [255, 180, 190],
        ]);
        if (j.hint === 'space') drawPlanet(p, c);
      };
      break;
    case 'fog':
      col = fogSky(c);
      break;
    case 'mountains':
      col = mountainSky(c);
      break;
    case 'city':
      col = citySky(c);
      after = () => {
        scatterStars(p, c, Math.round((j.w * j.h) / 400), hy * 0.5, [[255, 255, 255]]);
        skyline(p, c, { base: hy + Math.round(j.h * 0.2), hMin: 0.28, hMax: 0.6, body: [34, 28, 62], windows: false, lit: [[60, 52, 96]], roofs: false });
        skyline(p, c, {
          base: j.h,
          hMin: 0.18,
          hMax: 0.5,
          body: [10, 10, 20],
          windows: true,
          lit: [
            [255, 214, 110],
            [255, 236, 170],
            [120, 220, 255],
            [255, 170, 80],
          ],
          roofs: true,
        });
      };
      break;
    case 'static':
      col = staticSky(c);
      break;
    default:
      col = daySky(c, false) as (x: number, y: number) => RGB;
  }
  for (let y = 0; y < j.h; y++)
    for (let x = 0; x < j.w; x++) {
      const v = col(x, y);
      const i = (y * j.w + x) * 4;
      img.data[i] = v[0];
      img.data[i + 1] = v[1];
      img.data[i + 2] = v[2];
      img.data[i + 3] = 255;
    }
  if (after) after();
  return { frames: polish([img], r, 'sky'), notes: [`A ${j.hint} sky panorama that wraps sideways, drawn on this computer.`] };
}

registerBuiltIn('sky', skyBuiltIn);
