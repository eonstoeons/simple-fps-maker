/**
 * Built-in decals and floor/wall clutter: blood, bullet holes, scorch marks, cracks, rubble, trash, broken glass,
 * cables, chains, fences, moss, vines, organic growth, bones, cobwebs, puddles and plants. Each is a crisp pixel
 * sprite on a transparent background, shaded from the top left in a few tones.
 */
import { registerBuiltIn, type BuiltInRequest, type BuiltInResult } from '../generate';
import { blank } from '../image';
import { colourOf, darken, hash2, lighten, Mask, mix, mul, Paint, polish, startJob, type Job, type RGB } from './font';

export const DECAL_HINTS = [
  'blood',
  'bullet-hole',
  'scorch',
  'cracks',
  'rubble',
  'trash',
  'glass',
  'cables',
  'chains',
  'fence',
  'moss',
  'vines',
  'growth',
  'bones',
  'cobweb',
  'puddle',
  'plant',
] as const;
const ALIASES: Record<string, string> = {
  crack: 'cracks',
  cable: 'cables',
  wire: 'cables',
  chain: 'chains',
  vine: 'vines',
  bone: 'bones',
  skeleton: 'bones',
  corpse: 'bones',
  debris: 'rubble',
  wreck: 'rubble',
  wreckage: 'rubble',
  web: 'cobweb',
  bush: 'plant',
  pot: 'plant',
  hole: 'bullet-hole',
  bullet: 'bullet-hole',
  soot: 'scorch',
  burn: 'scorch',
  slime: 'growth',
  flesh: 'growth',
  water: 'puddle',
  shard: 'glass',
  litter: 'trash',
  garbage: 'trash',
};
const TAU = Math.PI * 2;

type Draw = (p: Paint, j: Job) => void;

const STONE: RGB[][] = [
  [
    [60, 56, 52],
    [96, 90, 84],
    [132, 124, 114],
    [172, 164, 150],
  ],
  [
    [56, 52, 56],
    [88, 84, 92],
    [120, 116, 128],
    [162, 158, 172],
  ],
  [
    [70, 52, 40],
    [108, 82, 62],
    [146, 114, 88],
    [186, 152, 120],
  ],
];

const blood: Draw = (p, j) => {
  const { rng, s } = j;
  const text = j.words.toLowerCase();
  const base: RGB = /green|alien|acid|slime/.test(text) ? [70, 160, 40] : /black|ichor|oil/.test(text) ? [34, 30, 40] : [150, 14, 16];
  const m = new Mask(p.w, p.h);
  const cx = s * rng.range(0.45, 0.55);
  const cy = s * rng.range(0.45, 0.55);
  m.blob(cx, cy, s * rng.range(0.15, 0.21), rng, 0.45);
  const arms = rng.int(5, 9);
  for (let k = 0; k < arms; k++) {
    const a = (k / arms) * TAU + rng.range(-0.3, 0.3);
    const len = s * rng.range(0.22, 0.4);
    m.line(cx, cy, cx + Math.cos(a) * len, cy + Math.sin(a) * len, Math.max(1, s * 0.03 * rng.range(0.6, 1.3)));
    const dr = len + s * rng.range(0.03, 0.08);
    m.disc(cx + Math.cos(a) * dr, cy + Math.sin(a) * dr, s * rng.range(0.012, 0.035));
  }
  for (let k = 0; k < 7; k++) {
    const a = rng.range(0, TAU);
    const d = s * rng.range(0.28, 0.42);
    m.disc(cx + Math.cos(a) * d, cy + Math.sin(a) * d, s * rng.range(0.01, 0.025));
  }
  m.paint(p, [darken(base, 0.55), darken(base, 0.25), base, lighten(base, 0.28)], 3);
  p.set(cx - s * 0.06, cy - s * 0.06, lighten(base, 0.7));
  p.set(cx - s * 0.05, cy - s * 0.06, lighten(base, 0.7));
};

const bulletHole: Draw = (p, j) => {
  const { rng, s } = j;
  const cx = s / 2 + rng.range(-1, 1);
  const cy = s / 2 + rng.range(-1, 1);
  const crack: RGB = [58, 54, 52];
  for (let k = 0; k < rng.int(5, 8); k++) {
    const a = rng.range(0, TAU);
    const len = s * rng.range(0.14, 0.34);
    let x = cx;
    let y = cy;
    for (let st = 0; st < 5; st++) {
      const na = a + rng.range(-0.35, 0.35);
      const nx = x + (Math.cos(na) * len) / 5;
      const ny = y + (Math.sin(na) * len) / 5;
      p.line(x + 1, y + 1, nx + 1, ny + 1, [190, 184, 172]);
      p.line(x, y, nx, ny, crack);
      x = nx;
      y = ny;
    }
  }
  const chip = new Mask(p.w, p.h);
  chip.blob(cx, cy, s * 0.15, rng, 0.35);
  chip.paint(
    p,
    [
      [78, 72, 66],
      [118, 112, 104],
      [166, 160, 148],
      [206, 200, 188],
    ],
    2,
  );
  p.disc(cx, cy, s * 0.075, [150, 144, 132]);
  p.disc(cx + 0.5, cy + 0.5, s * 0.06, [8, 8, 10]);
  p.set(cx - s * 0.045, cy - s * 0.045, [80, 76, 70]);
  for (let k = 0; k < 6; k++) {
    const a = rng.range(0, TAU);
    const d = s * rng.range(0.2, 0.32);
    p.set(cx + Math.cos(a) * d, cy + Math.sin(a) * d, [176, 170, 158]);
  }
};

const scorch: Draw = (p, j) => {
  const { rng, s } = j;
  const cx = s * 0.5;
  const cy = s * 0.5;
  const ph = [rng.range(0, TAU), rng.range(0, TAU), rng.range(0, TAU)];
  for (let y = 0; y < p.h; y++)
    for (let x = 0; x < p.w; x++) {
      const dx = x + 0.5 - cx;
      const dy = y + 0.5 - cy;
      const th = Math.atan2(dy, dx);
      const R = s * 0.4 * (1 + 0.22 * Math.cos(2 * th + ph[0]) + 0.14 * Math.cos(3 * th + ph[1]) + 0.1 * Math.cos(5 * th + ph[2]));
      const d = Math.hypot(dx, dy) / R;
      if (d > 1) continue;
      const density = 1 - d ** 1.6;
      const n = hash2(x, y, j.seed);
      if (n > density + 0.12) continue;
      p.set(x, y, d < 0.35 ? [14, 12, 12] : d < 0.62 ? [34, 28, 26] : d < 0.85 ? [58, 48, 42] : [88, 74, 62]);
    }
};

const cracks: Draw = (p, j) => {
  const { rng, s } = j;
  const thick = s >= 128 ? 2 : 1;
  const branch = (x: number, y: number, a: number, len: number, depth: number) => {
    let cx = x;
    let cy = y;
    let ang = a;
    const step = Math.max(2, s * 0.045);
    for (let d = 0; d < len; d += step) {
      ang += rng.range(-0.55, 0.55);
      const nx = cx + Math.cos(ang) * step;
      const ny = cy + Math.sin(ang) * step;
      if (nx < s * 0.04 || ny < s * 0.04 || nx > s * 0.96 || ny > s * 0.96) break;
      p.line(cx + 1, cy + 1, nx + 1, ny + 1, [176, 170, 160], thick);
      p.line(cx, cy, nx, ny, depth === 0 ? [14, 12, 14] : [34, 30, 32], thick);
      cx = nx;
      cy = ny;
      if (depth < 2 && rng.chance(0.22)) branch(cx, cy, ang + rng.pick([-1, 1]) * rng.range(0.5, 1.2), len * 0.5, depth + 1);
    }
  };
  const x0 = s * rng.range(0.3, 0.7);
  const y0 = s * rng.range(0.3, 0.7);
  const a0 = rng.range(0, TAU);
  branch(x0, y0, a0, s * 0.55, 0);
  branch(x0, y0, a0 + Math.PI + rng.range(-0.4, 0.4), s * 0.5, 0);
  if (rng.chance(0.6)) branch(x0, y0, a0 + Math.PI / 2, s * 0.3, 1);
};

const rubble: Draw = (p, j) => {
  const { rng, s } = j;
  const set = rng.pick(STONE);
  const rocks: { x: number; y: number; r: number; k: number }[] = [];
  const n = rng.int(7, 10);
  for (let k = 0; k < n; k++) {
    const u = rng.range(-1, 1);
    rocks.push({
      x: s * (0.5 + u * 0.3),
      y: s * (0.8 - Math.abs(u) * 0.12 - rng.range(0, 0.28) * (1 - Math.abs(u))),
      r: s * rng.range(0.08, 0.17) * (1 - 0.3 * Math.abs(u)),
      k: rng.int(0, 2),
    });
  }
  rocks.sort((a, b) => a.y - b.y);
  for (const r of rocks) {
    const m = new Mask(p.w, p.h);
    const sides = rng.int(5, 7);
    const pts: [number, number][] = [];
    const ph = rng.range(0, TAU);
    for (let q = 0; q < sides; q++) {
      const a = ph + (q / sides) * TAU;
      const rr = r.r * rng.range(0.75, 1.1);
      pts.push([r.x + Math.cos(a) * rr * 1.1, r.y + Math.sin(a) * rr * 0.85]);
    }
    m.poly(pts);
    m.paint(
      p,
      set.map((c) => mul(c, 0.9 + 0.1 * r.k)),
      2,
    );
  }
  for (let k = 0; k < 10; k++) p.set(s * rng.range(0.15, 0.85), s * rng.range(0.78, 0.9), set[2]);
  if (rng.chance(0.5)) p.line(s * 0.62, s * 0.5, s * 0.74, s * 0.78, [120, 70, 44], Math.max(1, Math.round(s / 40)));
};

const trash: Draw = (p, j) => {
  const { rng, s } = j;
  const ground = s * 0.88;
  // A crumpled ball of paper.
  const ball = new Mask(p.w, p.h);
  ball.blob(s * 0.27, ground - s * 0.13, s * 0.14, rng, 0.25);
  ball.paint(
    p,
    [
      [130, 126, 118],
      [180, 176, 166],
      [222, 218, 206],
      [244, 242, 232],
    ],
    2,
  );
  p.line(s * 0.23, ground - s * 0.12, s * 0.3, ground - s * 0.05, [120, 116, 108]);
  p.line(s * 0.3, ground - s * 0.14, s * 0.34, ground - s * 0.07, [140, 136, 128]);
  // A can.
  const cw = s * 0.22;
  const cx = s * rng.range(0.52, 0.6);
  const chh = s * 0.32;
  const labels: RGB[] = [
    [190, 40, 36],
    [40, 110, 190],
    [60, 150, 70],
  ];
  const lab = rng.pick(labels);
  p.rect(cx, ground - chh, cw, chh, lab);
  p.rect(cx, ground - chh, Math.max(1, cw * 0.22), chh, lighten(lab, 0.35));
  p.rect(cx + cw * 0.72, ground - chh, cw * 0.28, chh, darken(lab, 0.35));
  p.rect(cx, ground - chh, cw, Math.max(1, s * 0.03), [196, 200, 208]);
  p.rect(cx, ground - Math.max(1, s * 0.03), cw, Math.max(1, s * 0.03), [120, 124, 132]);
  p.rect(cx + cw * 0.15, ground - chh * 0.6, cw * 0.7, Math.max(1, chh * 0.12), [240, 236, 220]);
  // Cardboard and a sheet of newspaper.
  p.poly(
    [
      [s * 0.1, ground],
      [s * 0.2, ground - s * 0.05],
      [s * 0.42, ground - s * 0.02],
      [s * 0.45, ground],
    ],
    [150, 112, 70],
  );
  p.line(s * 0.2, ground - s * 0.05, s * 0.42, ground - s * 0.02, [196, 156, 106]);
  p.poly(
    [
      [s * 0.66, ground],
      [s * 0.72, ground - s * 0.06],
      [s * 0.9, ground - s * 0.04],
      [s * 0.86, ground],
    ],
    [212, 208, 196],
  );
  for (let k = 0; k < 3; k++) p.line(s * 0.72 + k, ground - s * 0.05 + k * 2, s * 0.86, ground - s * 0.035 + k * 2, [110, 108, 104]);
};

const glass: Draw = (p, j) => {
  const { rng, s } = j;
  const hue = rng.pick<RGB>([
    [154, 204, 220],
    [170, 214, 196],
    [200, 220, 230],
  ]);
  const shards: { pts: [number, number][]; k: number }[] = [];
  for (let q = 0; q < rng.int(9, 13); q++) {
    const cx = s * rng.range(0.15, 0.85);
    const cy = s * rng.range(0.2, 0.85);
    const a = rng.range(0, TAU);
    const L = s * rng.range(0.07, 0.17);
    const pts: [number, number][] = [
      [cx + Math.cos(a) * L, cy + Math.sin(a) * L],
      [cx + Math.cos(a + 2.3) * L * 0.5, cy + Math.sin(a + 2.3) * L * 0.5],
      [cx + Math.cos(a - 2.1) * L * rng.range(0.3, 0.6), cy + Math.sin(a - 2.1) * L * 0.5],
    ];
    shards.push({ pts, k: rng.int(0, 2) });
  }
  for (const sh of shards) {
    p.poly(sh.pts, mul(hue, [0.62, 0.85, 1.05][sh.k]));
    const e = sh.pts;
    p.line(e[0][0], e[0][1], e[1][0], e[1][1], [244, 252, 255]);
    p.line(e[2][0], e[2][1], e[0][0], e[0][1], mul(hue, 0.4));
  }
  for (let k = 0; k < 6; k++) p.set(s * rng.range(0.15, 0.85), s * rng.range(0.2, 0.85), [255, 255, 255]);
};

const cables: Draw = (p, j) => {
  const { rng, s } = j;
  const cols: RGB[] = [
    [26, 26, 30],
    [170, 30, 30],
    [40, 80, 170],
    [200, 170, 40],
    [40, 40, 44],
  ];
  const n = rng.int(3, 4);
  const th = Math.max(2, Math.round(s / 28));
  p.rect(s * 0.14, s * 0.06, s * 0.72, Math.max(2, s * 0.05), [96, 98, 104]);
  p.rect(s * 0.14, s * 0.06, s * 0.72, 1, [150, 152, 160]);
  for (let k = 0; k < n; k++) {
    const col = cols[(k + rng.int(0, 4)) % cols.length];
    const x0 = s * (0.2 + (0.6 * k) / (n - 1 || 1)) + rng.range(-2, 2);
    const x1 = x0 + s * rng.range(-0.18, 0.18);
    const y1 = s * rng.range(0.68, 0.9);
    const cx = (x0 + x1) / 2 + s * rng.range(-0.2, 0.2);
    const cy = y1 + s * 0.25;
    let prev: [number, number] = [x0, s * 0.1];
    for (let t = 0.04; t <= 1.0001; t += 0.04) {
      const x = (1 - t) ** 2 * x0 + 2 * (1 - t) * t * cx + t * t * x1;
      const y = (1 - t) ** 2 * s * 0.1 + 2 * (1 - t) * t * cy + t * t * y1;
      p.line(prev[0], prev[1], x, y, darken(col, 0.3), th);
      p.line(prev[0] - 0, prev[1] - 0, x, y, col, Math.max(1, th - 1));
      prev = [x, y];
    }
    // Highlight, then the bare end with copper strands.
    prev = [x0, s * 0.1];
    for (let t = 0.04; t <= 1.0001; t += 0.04) {
      const x = (1 - t) ** 2 * x0 + 2 * (1 - t) * t * cx + t * t * x1;
      const y = (1 - t) ** 2 * s * 0.1 + 2 * (1 - t) * t * cy + t * t * y1;
      p.line(prev[0], prev[1], x, y, lighten(col, 0.4), 1);
      prev = [x, y];
    }
    for (let q = -1; q <= 1; q++) p.line(x1, y1, x1 + q * 2, y1 + s * 0.05, [216, 140, 60], 1);
    if (rng.chance(0.5)) {
      p.set(x1 + 3, y1 + s * 0.06, [255, 240, 120]);
      p.set(x1 - 3, y1 + s * 0.07, [255, 255, 255]);
    }
  }
};

const chains: Draw = (p, j) => {
  const { rng, s } = j;
  const sway = rng.range(-0.04, 0.04);
  const steel: RGB[] = [
    [52, 56, 66],
    [96, 102, 116],
    [150, 156, 170],
    [214, 220, 232],
  ];
  const pitch = s * 0.115;
  p.rect(s * 0.4, 0, s * 0.2, s * 0.07, [70, 72, 80]);
  p.rect(s * 0.4, 0, s * 0.2, 1, [130, 132, 142]);
  let y = s * 0.09;
  let face = rng.chance(0.5);
  while (y < s * 0.9) {
    const x = s * (0.5 + sway * ((y / s) * 2 - 1));
    const m = new Mask(p.w, p.h);
    if (face) {
      m.ellipse(x, y + pitch * 0.5, s * 0.052, pitch * 0.82, 1);
      m.ellipse(x, y + pitch * 0.5, s * 0.026, pitch * 0.5, 0);
      m.paint(p, steel, 1);
    } else {
      m.ellipse(x, y + pitch * 0.5, s * 0.02, pitch * 0.82, 1);
      m.paint(p, steel, 1);
    }
    face = !face;
    y += pitch;
  }
  p.disc(s * 0.5 + sway * s * 0.8, s * 0.94, s * 0.04, [60, 62, 70]);
};

const fence: Draw = (p, j) => {
  const { rng, s } = j;
  const d = Math.max(4, s * 0.11);
  const wire: RGB = [158, 164, 172];
  const x0 = s * 0.08;
  const x1 = s * 0.92;
  const y0 = s * 0.1;
  const y1 = s * 0.92;
  const lat = new Mask(p.w, p.h);
  for (let k = -s; k < s * 2; k += d) {
    lat.line(x0 + k, y0, x0 + k + (y1 - y0), y1, 1);
    lat.line(x0 + k + (y1 - y0), y0, x0 + k, y1, 1);
  }
  const hole = { x: s * rng.range(0.3, 0.7), y: s * rng.range(0.4, 0.7), r: s * rng.range(0.07, 0.13) };
  for (let y = 0; y < p.h; y++)
    for (let x = 0; x < p.w; x++) {
      if (x < x0 || x > x1 || y < y0 || y > y1) continue;
      if (!lat.has(x, y)) continue;
      if (Math.hypot(x - hole.x, (y - hole.y) * 1.2) < hole.r) continue;
      p.set(x + 1, y + 1, [60, 64, 70]);
    }
  for (let y = 0; y < p.h; y++)
    for (let x = 0; x < p.w; x++) {
      if (x < x0 || x > x1 || y < y0 || y > y1) continue;
      if (!lat.has(x, y)) continue;
      if (Math.hypot(x - hole.x, (y - hole.y) * 1.2) < hole.r) continue;
      p.set(x, y, (x + y) % 7 < 2 ? lighten(wire, 0.35) : wire);
    }
  const post = Math.max(2, Math.round(s * 0.05));
  p.bevel(x0 - post, y0 - post, post * 2, y1 - y0 + post * 2, [96, 100, 108], 1);
  p.bevel(x1 - post, y0 - post, post * 2, y1 - y0 + post * 2, [96, 100, 108], 1);
  p.bevel(x0 - post, y0 - post, x1 - x0 + post * 2, post, [110, 114, 122], 1);
};

const moss: Draw = (p, j) => {
  const { rng, s } = j;
  const col: RGB = colourOf(j.words) && /green/.test(j.words) ? [60, 150, 50] : [58, 118, 44];
  const m = new Mask(p.w, p.h);
  const n = rng.int(14, 20);
  for (let k = 0; k < n; k++) {
    const a = rng.range(0, TAU);
    const d = rng.range(0, 1) ** 0.7 * s * 0.34;
    m.blob(s * 0.5 + Math.cos(a) * d, s * 0.58 + Math.sin(a) * d * 0.7, s * rng.range(0.05, 0.11), rng, 0.4);
  }
  m.paint(p, [darken(col, 0.6), darken(col, 0.3), col, lighten(col, 0.4)], 3);
  for (let k = 0; k < 16; k++) {
    const x = Math.floor(s * rng.range(0.2, 0.8));
    const y = Math.floor(s * rng.range(0.3, 0.85));
    if (p.alphaAt(x, y) > 0) p.set(x, y, lighten(col, 0.65));
  }
  for (let k = 0; k < 10; k++) {
    const x = Math.floor(s * rng.range(0.2, 0.8));
    const y = Math.floor(s * rng.range(0.3, 0.85));
    if (p.alphaAt(x, y) > 0) p.set(x, y, darken(col, 0.7));
  }
};

const vines: Draw = (p, j) => {
  const { rng, s } = j;
  const stems = rng.int(2, 3);
  const leafTones: RGB[] = [
    [22, 60, 26],
    [38, 98, 38],
    [70, 146, 54],
    [136, 204, 96],
  ];
  for (let k = 0; k < stems; k++) {
    const x0 = s * (0.2 + (0.6 * (k + rng.range(0.1, 0.9))) / stems);
    const len = s * rng.range(0.6, 0.9);
    const amp = s * rng.range(0.04, 0.09);
    const ph = rng.range(0, TAU);
    let prev: [number, number] = [x0, 0];
    const pts: [number, number][] = [prev];
    for (let y = 2; y <= len; y += 2) {
      const x = x0 + Math.sin(y / (s * 0.12) + ph) * amp;
      p.line(prev[0], prev[1], x, y, [44, 34, 20], Math.max(1, Math.round(s / 40)));
      p.line(prev[0] - 1, prev[1], x - 1, y, [96, 74, 40], 1);
      prev = [x, y];
      pts.push(prev);
    }
    for (let q = 3; q < pts.length - 1; q += rng.int(2, 3)) {
      const side = q % 2 ? 1 : -1;
      const [lx, ly] = pts[q];
      const a = side > 0 ? rng.range(-0.5, 0.4) : Math.PI + rng.range(-0.4, 0.5);
      const L = s * rng.range(0.07, 0.12);
      const m = new Mask(p.w, p.h);
      m.ellipse(lx + Math.cos(a) * L, ly + Math.sin(a) * L, L, L * 0.45, 1, a);
      m.paint(p, leafTones, 1);
      p.line(lx, ly, lx + Math.cos(a) * L * 1.8, ly + Math.sin(a) * L * 1.8, leafTones[3], 1);
    }
  }
};

const growth: Draw = (p, j) => {
  const { rng, s } = j;
  const base: RGB = /green|alien/.test(j.words.toLowerCase())
    ? [90, 150, 70]
    : rng.pick<RGB>([
        [160, 56, 90],
        [120, 50, 120],
        [170, 80, 70],
      ]);
  const m = new Mask(p.w, p.h);
  m.blob(s * 0.5, s * 0.58, s * 0.2, rng, 0.3);
  for (let k = 0; k < 7; k++) {
    const a = rng.range(0, TAU);
    m.blob(s * 0.5 + Math.cos(a) * s * 0.2, s * 0.58 + Math.sin(a) * s * 0.17, s * rng.range(0.07, 0.12), rng, 0.3);
  }
  m.paint(p, [darken(base, 0.6), darken(base, 0.3), base, lighten(base, 0.3)], 3);
  const vein = darken(base, 0.7);
  for (let k = 0; k < 7; k++) {
    let x = s * 0.5;
    let y = s * 0.58;
    let a = rng.range(0, TAU);
    for (let st = 0; st < 6; st++) {
      a += rng.range(-0.6, 0.6);
      const nx = x + Math.cos(a) * s * 0.05;
      const ny = y + Math.sin(a) * s * 0.045;
      if (m.has(Math.floor(nx), Math.floor(ny))) p.line(x, y, nx, ny, vein);
      x = nx;
      y = ny;
    }
  }
  for (let k = 0; k < 6; k++) {
    const a = rng.range(0, TAU);
    const d = rng.range(0.03, 0.2) * s;
    const x = s * 0.5 + Math.cos(a) * d;
    const y = s * 0.58 + Math.sin(a) * d * 0.85;
    if (m.has(Math.floor(x), Math.floor(y))) {
      p.disc(x, y, Math.max(1, s * 0.02), lighten(base, 0.5));
      p.set(x - 1, y - 1, [255, 235, 220]);
    }
  }
};

const BONE: RGB[] = [
  [100, 88, 70],
  [160, 146, 120],
  [214, 204, 176],
  [244, 238, 216],
];
const bones: Draw = (p, j) => {
  const { rng, s } = j;
  const sx = rng.chance(0.5) ? 1 : -1;
  const longBone = (x0: number, y0: number, x1: number, y1: number) => {
    const m = new Mask(p.w, p.h);
    m.line(x0, y0, x1, y1, Math.max(2, s * 0.05));
    const a = Math.atan2(y1 - y0, x1 - x0) + Math.PI / 2;
    for (const [ex, ey] of [
      [x0, y0],
      [x1, y1],
    ]) {
      m.disc(ex + Math.cos(a) * s * 0.025, ey + Math.sin(a) * s * 0.025, s * 0.035);
      m.disc(ex - Math.cos(a) * s * 0.025, ey - Math.sin(a) * s * 0.025, s * 0.035);
    }
    m.paint(p, BONE, 1);
  };
  longBone(s * (0.5 - sx * 0.32), s * 0.62, s * (0.5 + sx * 0.32), s * 0.9);
  longBone(s * (0.5 + sx * 0.32), s * 0.64, s * (0.5 - sx * 0.3), s * 0.88);
  // Ribs.
  for (let k = 0; k < 3; k++) {
    const m = new Mask(p.w, p.h);
    m.ellipse(s * (0.5 + sx * 0.0), s * (0.7 + k * 0.045), s * 0.18, s * 0.02, 1);
    m.paint(p, BONE, 1);
  }
  const sk = new Mask(p.w, p.h);
  sk.disc(s * 0.5, s * 0.36, s * 0.17);
  sk.poly([
    [s * 0.4, s * 0.46],
    [s * 0.6, s * 0.46],
    [s * 0.57, s * 0.58],
    [s * 0.43, s * 0.58],
  ]);
  sk.paint(p, BONE, 3);
  p.disc(s * 0.43, s * 0.37, s * 0.045, [14, 12, 12]);
  p.disc(s * 0.57, s * 0.37, s * 0.045, [14, 12, 12]);
  p.poly(
    [
      [s * 0.5, s * 0.43],
      [s * 0.47, s * 0.49],
      [s * 0.53, s * 0.49],
    ],
    [24, 20, 18],
  );
  for (let k = 0; k < 4; k++) {
    p.rect(s * (0.435 + k * 0.035), s * 0.53, Math.max(1, s * 0.025), s * 0.05, BONE[3]);
    p.rect(s * (0.455 + k * 0.035), s * 0.53, 1, s * 0.05, [60, 52, 44]);
  }
};

const cobweb: Draw = (p, j) => {
  const { rng, s } = j;
  const flip = rng.chance(0.5);
  const X = (x: number) => (flip ? s - 1 - x : x);
  const w: RGB = [228, 230, 236];
  const dim: RGB = [170, 174, 184];
  const rays = 6;
  const R = s * 0.9;
  const ang = (k: number) => (k / (rays - 1)) * (Math.PI / 2) + rng.range(-0.04, 0.04) * 0;
  const ox = 2;
  const oy = 2;
  const ends: [number, number][] = [];
  for (let k = 0; k < rays; k++) {
    const a = ang(k);
    const L = R * rng.range(0.85, 1);
    ends.push([L * Math.cos(a), L * Math.sin(a)]);
    p.line(X(ox), oy, X(ox + L * Math.cos(a)), oy + L * Math.sin(a), k % 2 ? dim : w);
  }
  for (let ring = 1; ring <= 6; ring++) {
    const f = ring / 6.4;
    for (let k = 0; k + 1 < rays; k++) {
      const a0 = ang(k);
      const a1 = ang(k + 1);
      const r0 = R * f;
      const am = (a0 + a1) / 2;
      const sag = 0.95;
      p.line(X(ox + r0 * Math.cos(a0)), oy + r0 * Math.sin(a0), X(ox + r0 * sag * Math.cos(am)), oy + r0 * sag * Math.sin(am), w);
      p.line(X(ox + r0 * sag * Math.cos(am)), oy + r0 * sag * Math.sin(am), X(ox + r0 * Math.cos(a1)), oy + r0 * Math.sin(a1), w);
    }
  }
  p.set(X(ox + R * 0.45), oy + R * 0.2, [255, 255, 255]);
};

const puddle: Draw = (p, j) => {
  const { rng, s } = j;
  const text = j.words.toLowerCase();
  const kind = /blood/.test(text) ? 'blood' : /oil|tar|sludge/.test(text) ? 'oil' : /acid|toxic|slime|green/.test(text) ? 'acid' : 'water';
  const set: Record<string, RGB[]> = {
    water: [
      [30, 44, 64],
      [52, 78, 108],
      [92, 128, 164],
      [168, 200, 224],
    ],
    blood: [
      [60, 4, 8],
      [100, 8, 12],
      [142, 18, 22],
      [206, 66, 62],
    ],
    oil: [
      [10, 10, 14],
      [24, 22, 30],
      [52, 46, 66],
      [112, 96, 140],
    ],
    acid: [
      [20, 60, 16],
      [40, 110, 24],
      [88, 180, 50],
      [180, 240, 120],
    ],
  };
  const m = new Mask(p.w, p.h);
  const cx = s * 0.5;
  const cy = s * 0.64;
  m.ellipse(cx, cy, s * 0.4, s * 0.16, 1);
  for (let k = 0; k < 6; k++) {
    const a = rng.range(0, TAU);
    m.ellipse(cx + Math.cos(a) * s * 0.3, cy + Math.sin(a) * s * 0.11, s * rng.range(0.07, 0.14), s * rng.range(0.04, 0.07), 1);
  }
  m.paint(p, set[kind], 2);
  const hi = set[kind][3];
  for (let k = 0; k < 3; k++) {
    const y = cy - s * 0.06 + k * s * 0.05;
    const x = s * rng.range(0.28, 0.5);
    p.line(x, y, x + s * rng.range(0.1, 0.2), y, hi);
  }
  for (let a = 0; a < TAU; a += 0.05) {
    const rx = s * 0.13;
    const x = cx + s * 0.1 + Math.cos(a) * rx;
    const y = cy + Math.sin(a) * rx * 0.38;
    if (m.has(Math.floor(x), Math.floor(y))) p.set(x, y, mix(set[kind][2], hi, 0.5));
  }
  if (kind === 'oil')
    for (let k = 0; k < 5; k++)
      p.set(
        cx - s * 0.12 + k * 2,
        cy - s * 0.04,
        [
          [90, 200, 120],
          [200, 90, 180],
          [90, 130, 220],
        ][k % 3] as RGB,
      );
};

const plant: Draw = (p, j) => {
  const { rng, s } = j;
  const bush = /bush|shrub|hedge|grass|weed/.test(j.words.toLowerCase());
  const greens: RGB[] = rng.pick<RGB[]>([
    [
      [18, 56, 26],
      [34, 92, 38],
      [64, 140, 52],
      [126, 196, 88],
    ],
    [
      [24, 60, 36],
      [40, 100, 56],
      [76, 150, 80],
      [140, 204, 130],
    ],
  ]);
  const potTop = s * 0.68;
  const cx = s * 0.5;
  if (!bush) {
    const w0 = s * 0.28;
    const w1 = s * 0.19;
    const top = potTop;
    const bot = s * 0.92;
    const terra: RGB[] = [
      [96, 44, 24],
      [150, 74, 42],
      [196, 104, 62],
      [228, 140, 92],
    ];
    for (let y = Math.floor(top); y < bot; y++) {
      const t = (y - top) / (bot - top);
      const half = w0 + (w1 - w0) * t;
      for (let x = Math.floor(cx - half); x <= Math.ceil(cx + half); x++) {
        const u = (x - (cx - half)) / (2 * half);
        p.set(x, y, u < 0.18 ? terra[3] : u < 0.45 ? terra[2] : u < 0.8 ? terra[1] : terra[0]);
      }
    }
    p.rect(cx - w0 - 1, top, 2 * w0 + 2, s * 0.06, terra[2]);
    p.rect(cx - w0 - 1, top, 2 * w0 + 2, 1, terra[3]);
    p.rect(cx + w0 * 0.55, top, w0 * 0.45 + 1, s * 0.06, terra[1]);
    p.rect(cx - w0, top + s * 0.06, 2 * w0, 1, terra[0]);
    p.ellipse(cx, top + 1, w0 - 1, 1.5, [44, 30, 22]);
  } else {
    p.ellipse(cx, s * 0.9, s * 0.3, s * 0.04, [30, 26, 20]);
  }
  const base = bush ? s * 0.88 : potTop;
  const n = bush ? rng.int(12, 16) : rng.int(7, 9);
  const leaves: { a: number; L: number }[] = [];
  for (let k = 0; k < n; k++)
    leaves.push({
      a: -Math.PI / 2 + ((k / (n - 1)) * 2 - 1) * (bush ? 1.25 : 1.05) + rng.range(-0.15, 0.15),
      L: s * rng.range(bush ? 0.2 : 0.26, bush ? 0.34 : 0.4),
    });
  leaves.sort((a, b) => Math.abs(b.a + Math.PI / 2) - Math.abs(a.a + Math.PI / 2));
  for (const lf of leaves) {
    const ex = cx + Math.cos(lf.a) * lf.L;
    const ey = base + Math.sin(lf.a) * lf.L;
    const m = new Mask(p.w, p.h);
    m.ellipse((cx + ex) / 2, (base + ey) / 2, lf.L / 2, lf.L * 0.2, 1, lf.a);
    m.paint(p, greens, 1);
    p.line(cx, base, ex, ey, greens[3]);
  }
};

const DRAWS: Record<string, Draw> = {
  blood,
  'bullet-hole': bulletHole,
  scorch,
  cracks,
  rubble,
  trash,
  glass,
  cables,
  chains,
  fence,
  moss,
  vines,
  growth,
  bones,
  cobweb,
  puddle,
  plant,
};

export function decalBuiltIn(r: BuiltInRequest): BuiltInResult {
  const j = startJob(r, DECAL_HINTS, 'rubble', ALIASES);
  const img = blank(j.w, j.h);
  DRAWS[j.hint](new Paint(img), j);
  return { frames: polish([img], r, 'sprite'), notes: [`A ${j.hint.replace('-', ' ')} decal, drawn on this computer.`] };
}

registerBuiltIn('decal', decalBuiltIn);
