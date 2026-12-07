/**
 * Makes the tiny test packs the browser tests load (tests/e2e/packs.ts): nine
 * creatures, one for each temper and way of moving plus a big boss, and six
 * props, one for each mount, with five views and a light or two. The pictures
 * are simple shapes drawn here, so they are easy to tell apart in screenshots:
 * eyes show which way a creature faces (two from the front, one from the side,
 * none from behind), and a prop's five views carry the digits 0 to 4.
 *
 * Run: node tests/fixtures/packs/make-packs.mjs
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';

const HERE = dirname(fileURLToPath(import.meta.url));

// ---------------------------------------------------------------- a tiny PNG writer

const CRC = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (buf) => {
  let c = 0xffffffff;
  for (const b of buf) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function png(img) {
  const { w, h, px } = img;
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) px.copy(raw, y * (w * 4 + 1) + 1, y * w * 4, (y + 1) * w * 4);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

// ---------------------------------------------------------------- drawing

const image = (w, h) => ({ w, h, px: Buffer.alloc(w * h * 4) });
function dot(img, x, y, c) {
  x = Math.round(x);
  y = Math.round(y);
  if (x < img.cx0 || y < img.cy0 || x >= img.cx1 || y >= img.cy1) return;
  const i = (y * img.w + x) * 4;
  img.px[i] = c[0];
  img.px[i + 1] = c[1];
  img.px[i + 2] = c[2];
  img.px[i + 3] = c[3] ?? 255;
}
function rect(img, x, y, w, h, c) {
  for (let j = Math.round(y); j < Math.round(y + h); j++) for (let i = Math.round(x); i < Math.round(x + w); i++) dot(img, i, j, c);
}
function oval(img, cx, cy, rx, ry, c) {
  for (let j = Math.floor(cy - ry); j <= Math.ceil(cy + ry); j++)
    for (let i = Math.floor(cx - rx); i <= Math.ceil(cx + rx); i++) if (((i - cx) / rx) ** 2 + ((j - cy) / ry) ** 2 <= 1) dot(img, i, j, c);
}
function line(img, x0, y0, x1, y1, t, c) {
  const n = Math.ceil(Math.hypot(x1 - x0, y1 - y0)) + 1;
  for (let k = 0; k <= n; k++) rect(img, x0 + ((x1 - x0) * k) / n - t / 2, y0 + ((y1 - y0) * k) / n - t / 2, t, t, c);
}
/** Draw inside one cell only (so a shape never spills into the next frame). */
function clip(img, x, y, w, h) {
  img.cx0 = x;
  img.cy0 = y;
  img.cx1 = x + w;
  img.cy1 = y + h;
}
const shade = (c, k) => c.map((v, i) => (i < 3 ? Math.max(0, Math.min(255, Math.round(v * k))) : v));
const mix = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t));

const DIGITS = {
  0: ['111', '101', '101', '101', '111'],
  1: ['010', '110', '010', '010', '111'],
  2: ['111', '001', '111', '100', '111'],
  3: ['111', '001', '111', '001', '111'],
  4: ['101', '101', '111', '001', '001'],
};
function digit(img, n, x, y, s, c) {
  DIGITS[n].forEach((row, j) => [...row].forEach((b, i) => b === '1' && rect(img, x + i * s, y + j * s, s, s, c)));
}

// ---------------------------------------------------------------- creatures

const BASE_FRAMES = [
  ...[0, 1, 2, 3, 4].map((r) => `idle_r${r}`),
  ...[0, 1, 2, 3].flatMap((w) => [0, 1, 2, 3, 4].map((r) => `walk${w}_r${r}`)),
  'attack0',
  'attack1',
  'pain',
  ...[0, 1, 2, 3, 4].map((d) => `death${d}`),
];
const GRAZE = [0, 1].flatMap((g) => [0, 1, 2, 3, 4].map((r) => `graze${g}_r${r}`));

/** What a frame name says: the view (0 front … 4 back), walk step, attack, pain, death step, grazing. */
function readFrame(name) {
  const r = Number(/_r(\d)/.exec(name)?.[1] ?? 0);
  return {
    view: r,
    walk: name.startsWith('walk') ? Number(name[4]) : -1,
    attack: name.startsWith('attack') ? Number(name[6]) : -1,
    pain: name === 'pain',
    death: name.startsWith('death') ? Number(name[5]) : -1,
    graze: name.startsWith('graze') ? Number(name[5]) : -1,
  };
}

/** Eyes for a view: both from the front, one from the side, none from behind. */
function eyes(img, cx, cy, gap, view, c, s = 1) {
  if (view === 0) {
    rect(img, cx - gap - s, cy - s, 2 * s, 2 * s, c);
    rect(img, cx + gap - s, cy - s, 2 * s, 2 * s, c);
  } else if (view === 1) {
    rect(img, cx - gap / 2 - s, cy - s, 2 * s, 2 * s, c);
    rect(img, cx + gap + s, cy - s, 2 * s, 2 * s, c);
  } else if (view === 2) rect(img, cx + gap, cy - s, 2 * s, 2 * s, c);
  else if (view === 3) rect(img, cx + gap + 1.5 * s, cy - s, s, 2 * s, c);
}

/** A person-like figure standing on y = foot, k pixels per unit (1 in a 64 cell, 2 in a 128 cell). */
function biped(img, x0, y0, k, f, col, { arms = true, hat = null } = {}) {
  const foot = y0 + 62 * k;
  const cx = x0 + 32 * k;
  const c = f.pain ? mix(col, [255, 255, 255, 255], 0.55) : col;
  const dark = shade(c, 0.6);
  if (f.death >= 0) {
    const t = f.death / 4;
    const h = 40 * (1 - t) + 8;
    oval(img, cx, foot - 3, 10 + 14 * t, 3, [120, 10, 10, 200]);
    rect(img, cx - 8 - 10 * t, foot - h, 16 + 20 * t, h - 2, c);
    if (f.death < 3) oval(img, cx, foot - h - 6 * k, 6 * k, 6 * k, shade(c, 1.15));
    return;
  }
  const step = f.walk >= 0 ? [-4, 0, 4, 0][f.walk] * k : 0;
  const side = f.view === 2 ? 0.55 : f.view === 1 || f.view === 3 ? 0.8 : 1;
  // Legs, then the body, arms and head.
  rect(img, cx - 6 * k * side + step, foot - 18 * k, 4 * k, 18 * k, dark);
  rect(img, cx + 2 * k * side - step, foot - 18 * k, 4 * k, 18 * k, dark);
  rect(img, cx - 9 * k * side, foot - 38 * k, 18 * k * side, 21 * k, c);
  if (arms) {
    const up = f.attack >= 0 ? (f.attack === 0 ? -12 : 4) * k : 0;
    const reach = f.attack === 1 ? 10 * k : 0;
    rect(img, cx - 13 * k * side - reach, foot - 36 * k + up, 4 * k, 16 * k, shade(c, 0.85));
    rect(img, cx + 9 * k * side + reach, foot - 36 * k + up, 4 * k, 16 * k, shade(c, 0.85));
  }
  oval(img, cx, foot - 45 * k, 7 * k, 7 * k, shade(c, 1.15));
  if (hat) rect(img, cx - 8 * k, foot - 54 * k, 16 * k, 4 * k, hat);
  eyes(img, cx, foot - 46 * k, 3 * k, f.view, f.attack >= 0 ? [255, 230, 60, 255] : [20, 20, 20, 255], k);
}

/** A four-legged animal; it lowers its head to graze. */
function quad(img, x0, y0, f, col, { small = false, antlers = false } = {}) {
  const s = small ? 0.65 : 1;
  const foot = y0 + 62;
  const cx = x0 + 32;
  const c = f.pain ? mix(col, [255, 255, 255, 255], 0.55) : col;
  const dark = shade(c, 0.6);
  if (f.death >= 0) {
    const t = f.death / 4;
    oval(img, cx, foot - 3, 12 + 10 * t, 3, [120, 10, 10, 200]);
    oval(img, cx, foot - 10 * s - 6 * (1 - t), 18 * s, (10 - 4 * t) * s, c);
    return;
  }
  const step = f.walk >= 0 ? [-3, 0, 3, 0][f.walk] : 0;
  const side = f.view === 2 || f.view === 1 || f.view === 3;
  const half = f.view === 2 ? 20 * s : f.view === 0 || f.view === 4 ? 9 * s : 15 * s;
  for (const [lx, d] of [
    [-half + 3, step],
    [half - 6, -step],
    [-half + 7, -step],
    [half - 10, step],
  ])
    rect(img, cx + lx + (side ? d : 0), foot - 16 * s, 3, 16 * s, dark);
  oval(img, cx, foot - 22 * s, half + 2, 9 * s, c);
  // The head: to the right from the side, in the middle from the front; lowered when grazing or charging.
  const low = f.graze >= 0 ? 14 * s + f.graze * 2 : f.attack >= 0 ? 6 * s : 0;
  const hx = f.view === 0 || f.view === 4 ? cx : cx + half - 2;
  if (f.view !== 4) {
    oval(img, hx, foot - 34 * s + low, 7 * s, 6 * s, shade(c, 1.12));
    eyes(img, hx, foot - 35 * s + low, 3 * s, f.view, [15, 15, 15, 255]);
  } else oval(img, cx, foot - 31 * s, 4 * s, 4 * s, shade(c, 0.9));
  if (antlers && f.view !== 4) {
    line(img, hx - 3, foot - 39 * s + low, hx - 9, foot - 50 * s + low, 2, [210, 190, 150, 255]);
    line(img, hx + 3, foot - 39 * s + low, hx + 9, foot - 50 * s + low, 2, [210, 190, 150, 255]);
  }
}

/** A flapping bat. */
function bat(img, x0, y0, f, col) {
  const cx = x0 + 32;
  const cy = y0 + 40;
  const c = f.pain ? mix(col, [255, 255, 255, 255], 0.55) : col;
  if (f.death >= 0) {
    oval(img, cx, y0 + 60 - (4 - f.death) * 4, 10, 5, c);
    return;
  }
  const flap = f.walk >= 0 ? [-10, -3, 6, -3][f.walk] : f.attack === 1 ? 8 : -4;
  const span = f.view === 2 ? 12 : f.view === 1 || f.view === 3 ? 20 : 26;
  line(img, cx - 4, cy, cx - span, cy + flap, 4, shade(c, 0.75));
  line(img, cx + 4, cy, cx + span, cy + flap, 4, shade(c, 0.75));
  oval(img, cx, cy, 7, 9, c);
  oval(img, cx, cy - 11, 5, 5, shade(c, 1.2));
  eyes(img, cx, cy - 12, 2, f.view, [255, 60, 40, 255]);
}

/** A long fish that swims. */
function eel(img, x0, y0, f, col) {
  const c = f.pain ? mix(col, [255, 255, 255, 255], 0.55) : col;
  const cy = y0 + 48;
  const cx = x0 + 32;
  if (f.death >= 0) {
    oval(img, cx, y0 + 58, 20 - f.death * 2, 4, c);
    return;
  }
  const len = f.view === 2 ? 26 : f.view === 1 || f.view === 3 ? 18 : 8;
  const wig = f.walk >= 0 ? [-3, 0, 3, 0][f.walk] : 0;
  oval(img, cx, cy + wig, len, 7, c);
  oval(img, cx - len - 3, cy - wig, 5, 8, shade(c, 0.7));
  if (f.view !== 4) eyes(img, f.view === 0 ? cx : cx + len - 6, cy - 2, 3, f.view, [250, 250, 120, 255]);
  if (f.attack >= 0) rect(img, cx + len - 4, cy + 2, 8, 3, [255, 255, 255, 255]);
}

/** A gun turret on a base (it never moves). */
function turret(img, x0, y0, f, col) {
  const c = f.pain ? mix(col, [255, 255, 255, 255], 0.5) : col;
  const foot = y0 + 62;
  const cx = x0 + 32;
  if (f.death >= 0) {
    oval(img, cx, foot - 2, 16, 3, [20, 20, 20, 230]);
    rect(img, cx - 12, foot - 12 + f.death, 24, 10 - f.death, shade(c, 0.5));
    return;
  }
  rect(img, cx - 12, foot - 14, 24, 14, shade(c, 0.6));
  oval(img, cx, foot - 24, 11, 10, c);
  const reach = f.view === 2 ? 18 : f.view === 1 || f.view === 3 ? 12 : 4;
  if (f.view !== 4) rect(img, cx, foot - 27, reach, 5, [40, 40, 40, 255]);
  if (f.view === 0) oval(img, cx, foot - 25, 4, 4, [30, 30, 30, 255]);
  if (f.attack === 1) oval(img, cx + reach + 2, foot - 25, 5, 5, [255, 220, 80, 255]);
  if (f.view !== 4) rect(img, cx - 3, foot - 31, 6, 2, f.attack >= 0 ? [255, 40, 40, 255] : [60, 220, 90, 255]);
}

const melee = (range = 1.1) => ({
  kind: 'melee',
  steps: [
    { frame: 'attack0', time: 0.25 },
    { frame: 'attack1', time: 0.15, act: true },
    { frame: 'idle_r0', time: 0.2 },
  ],
  minRange: 0,
  maxRange: range,
  cooldown: 0.7,
});

const CREATURES = [
  {
    id: 'fx_brute',
    name: 'Test brute',
    group: 'mutants',
    family: 'Test mutants',
    temper: 'hostile',
    moves: 'walk',
    draw: (img, x, y, f) => biped(img, x, y, 1, f, [170, 80, 70, 255]),
    stats: { health: 30, damage: 6, speed: 2.6, aggression: 80, sight: 16 },
    attacks: [melee()],
    voice: { preset: 'brute', pitch: 0.9 },
  },
  {
    id: 'fx_boar',
    name: 'Test boar',
    group: 'animals',
    family: 'Test animals',
    temper: 'defensive',
    moves: 'walk',
    draw: (img, x, y, f) => quad(img, x, y, f, [120, 85, 60, 255]),
    stats: { health: 40, damage: 8, speed: 3, aggression: 70, sight: 12 },
    attacks: [melee(1.2)],
    voice: { preset: 'boar' },
  },
  {
    id: 'fx_hare',
    name: 'Test hare',
    group: 'animals',
    family: 'Test animals',
    temper: 'skittish',
    moves: 'walk',
    draw: (img, x, y, f) => quad(img, x, y, f, [200, 190, 170, 255], { small: true }),
    stats: { health: 10, damage: 0, speed: 4.5, aggression: 0, sight: 14 },
    attacks: [],
    voice: { preset: 'small' },
  },
  {
    id: 'fx_deer',
    name: 'Test deer',
    group: 'animals',
    family: 'Test animals',
    temper: 'passive',
    moves: 'walk',
    graze: true,
    draw: (img, x, y, f) => quad(img, x, y, f, [170, 120, 70, 255], { antlers: true }),
    stats: { health: 25, damage: 0, speed: 3.5, aggression: 0, sight: 12 },
    attacks: [],
    voice: { preset: 'deer' },
  },
  {
    id: 'fx_villager',
    name: 'Test villager',
    group: 'people',
    family: 'Test people',
    temper: 'friendly',
    moves: 'walk',
    draw: (img, x, y, f) => biped(img, x, y, 1, f, [70, 120, 190, 255], { hat: [200, 170, 60, 255] }),
    stats: { health: 20, damage: 0, speed: 2, aggression: 0, sight: 10 },
    attacks: [],
    voice: { preset: 'person' },
  },
  {
    id: 'fx_bat',
    name: 'Test bat',
    group: 'demons',
    family: 'Test fliers',
    temper: 'hostile',
    moves: 'fly',
    fly: { height: 4 },
    draw: (img, x, y, f) => bat(img, x, y, f, [110, 60, 140, 255]),
    stats: { health: 12, damage: 4, speed: 3.5, aggression: 90, sight: 16 },
    attacks: [melee(1)],
    voice: { preset: 'bat', pitch: 1.6 },
  },
  {
    id: 'fx_eel',
    name: 'Test eel',
    group: 'animals',
    family: 'Test swimmers',
    temper: 'hostile',
    moves: 'swim',
    draw: (img, x, y, f) => eel(img, x, y, f, [60, 150, 120, 255]),
    stats: { health: 20, damage: 5, speed: 2.5, aggression: 80, sight: 12 },
    attacks: [melee(1.2)],
    voice: { preset: 'eel' },
  },
  {
    id: 'fx_turret',
    name: 'Test turret',
    group: 'robots',
    family: 'Test machines',
    temper: 'hostile',
    moves: 'static',
    blood: 'oil',
    draw: (img, x, y, f) => turret(img, x, y, f, [150, 160, 170, 255]),
    stats: { health: 25, damage: 3, speed: 0, aggression: 70, sight: 20 },
    attacks: [
      {
        kind: 'burst',
        steps: [
          { frame: 'attack0', time: 0.3 },
          { frame: 'attack1', time: 0.12, act: true },
          { frame: 'idle_r0', time: 0.3 },
        ],
        minRange: 0,
        maxRange: 16,
        cooldown: 1.4,
      },
    ],
    voice: { preset: 'machine' },
  },
  {
    id: 'fx_giant',
    name: 'Test stone giant',
    group: 'bosses',
    family: 'Test giants',
    temper: 'hostile',
    moves: 'walk',
    boss: true,
    tiles: 2,
    size: 2,
    radius: 0.8,
    height: 13,
    blood: 'none',
    draw: (img, x, y, f) => biped(img, x, y, 2, f, [130, 130, 120, 255]),
    stats: { health: 300, damage: 15, speed: 1.8, aggression: 60, sight: 20 },
    attacks: [melee(1.8)],
    voice: { preset: 'giant', pitch: 0.6 },
  },
];

function creatureSheet(c) {
  const tiles = c.tiles ?? 1;
  const cell = 64 * tiles;
  const frames = [...BASE_FRAMES, ...(c.graze ? GRAZE : [])];
  const cols = 8;
  const rows = Math.ceil(frames.length / cols);
  const img = image(cols * cell, rows * cell);
  // ground: the empty rows under what is drawn in each frame (where its feet are).
  const ground = frames.map((name, i) => {
    const x = (i % cols) * cell;
    const y = Math.floor(i / cols) * cell;
    clip(img, x, y, cell, cell);
    c.draw(img, x, y, readFrame(name));
    for (let j = cell - 1; j >= 0; j--) for (let k = 0; k < cell; k++) if (img.px[((y + j) * img.w + x + k) * 4 + 3] > 0) return cell - 1 - j;
    return 0;
  });
  return { img, frames, cols, tiles, ground };
}

// ---------------------------------------------------------------- props

/** A crate with five views, each marked with its number (0 front … 4 back). */
function crateViews(img) {
  const tints = [
    [190, 140, 80, 255],
    [170, 150, 90, 255],
    [150, 150, 110, 255],
    [130, 140, 120, 255],
    [110, 120, 140, 255],
  ];
  for (let v = 0; v < 5; v++) {
    const x = v * 64;
    clip(img, x, 0, 64, 64);
    rect(img, x + 8, 14, 48, 48, tints[v]);
    rect(img, x + 8, 14, 48, 3, shade(tints[v], 0.6));
    rect(img, x + 8, 59, 48, 3, shade(tints[v], 0.6));
    rect(img, x + 8, 14, 3, 48, shade(tints[v], 0.6));
    rect(img, x + 53, 14, 3, 48, shade(tints[v], 0.6));
    digit(img, v, x + 23, 24, 6, [30, 20, 10, 255]);
  }
}

const PROPS = [
  {
    id: 'fx_crate',
    name: 'Test numbered crate',
    group: 'Test boxes',
    mount: 'stand',
    views: 5,
    size: 1,
    solid: true,
    draw: crateViews,
  },
  {
    id: 'fx_statue',
    name: 'Test big statue',
    group: 'Test boxes',
    mount: 'stand',
    tiles: 2,
    size: 2,
    solid: true,
    draw: (img) => {
      clip(img, 0, 0, 128, 128);
      rect(img, 34, 108, 60, 18, [120, 120, 125, 255]);
      oval(img, 64, 70, 22, 38, [170, 170, 165, 255]);
      oval(img, 64, 26, 13, 14, [185, 185, 180, 255]);
      rect(img, 57, 22, 4, 4, [60, 60, 60, 255]);
      rect(img, 67, 22, 4, 4, [60, 60, 60, 255]);
    },
  },
  {
    id: 'fx_poster',
    name: 'Test arrow poster',
    group: 'Test wall things',
    mount: 'wall',
    size: 0.75,
    draw: (img) => {
      clip(img, 0, 0, 64, 64);
      rect(img, 6, 4, 52, 56, [40, 40, 40, 255]);
      rect(img, 9, 7, 46, 50, [230, 220, 190, 255]);
      // An arrow pointing up: the top of the picture.
      rect(img, 29, 22, 6, 28, [200, 40, 40, 255]);
      for (let j = 0; j < 12; j++) rect(img, 32 - j, 12 + j, 2 * j, 1, [200, 40, 40, 255]);
    },
  },
  {
    id: 'fx_rug',
    name: 'Test arrow rug',
    group: 'Test floor things',
    mount: 'floor',
    size: 1.5,
    draw: (img) => {
      clip(img, 0, 0, 64, 64);
      rect(img, 4, 4, 56, 56, [120, 30, 40, 255]);
      rect(img, 8, 8, 48, 48, [170, 60, 50, 255]);
      // A yellow arrow pointing up: it should point the way the rug faces.
      rect(img, 29, 24, 6, 26, [240, 210, 70, 255]);
      for (let j = 0; j < 12; j++) rect(img, 32 - j, 12 + j, 2 * j, 1, [240, 210, 70, 255]);
    },
  },
  {
    id: 'fx_lamp',
    name: 'Test hanging lamp',
    group: 'Test lights',
    mount: 'ceiling',
    size: 0.75,
    light: { color: '#ffcc66', radius: 5, flicker: true },
    draw: (img) => {
      clip(img, 0, 0, 64, 64);
      rect(img, 31, 0, 2, 30, [60, 60, 60, 255]);
      for (let j = 0; j < 14; j++) rect(img, 32 - 6 - j, 30 + j, 12 + 2 * j, 1, [70, 90, 70, 255]);
      oval(img, 32, 48, 8, 6, [255, 235, 150, 255]);
    },
  },
  {
    id: 'fx_torch',
    name: 'Test standing torch',
    group: 'Test lights',
    mount: 'stand',
    size: 1,
    solid: true,
    light: { color: '#66ccff', radius: 4, flicker: false },
    draw: (img) => {
      clip(img, 0, 0, 64, 64);
      rect(img, 29, 24, 6, 40, [90, 70, 50, 255]);
      rect(img, 24, 58, 16, 6, [70, 55, 40, 255]);
      oval(img, 32, 16, 9, 12, [120, 210, 255, 255]);
      oval(img, 32, 18, 5, 7, [230, 250, 255, 255]);
    },
  },
];

// ---------------------------------------------------------------- write the packs

function writePacks() {
  const cdir = join(HERE, 'test-creatures');
  const pdir = join(HERE, 'test-props');
  mkdirSync(cdir, { recursive: true });
  mkdirSync(pdir, { recursive: true });
  const creatures = {};
  for (const c of CREATURES) {
    const { img, frames, cols, tiles, ground } = creatureSheet(c);
    const file = `${c.id}.png`;
    writeFileSync(join(cdir, file), png(img));
    creatures[c.id] = {
      name: c.name,
      group: c.group,
      family: c.family,
      tags: ['test', c.temper, c.moves],
      packs: ['horror', ...(c.group === 'animals' ? ['survival'] : []), ...(c.group === 'robots' ? ['scifi'] : [])],
      sheet: { file, cols, tiles, size: c.size ?? 1, frames, ground },
      def: {
        radius: c.radius ?? 0.3,
        height: c.height ?? 6,
        stride: 0.5,
        painChance: 0.5,
        keepAway: 0,
        blood: c.blood ?? 'blood',
        attacks: c.attacks,
      },
      stats: c.stats,
      temper: c.temper,
      moves: c.moves,
      ...(c.fly ? { fly: c.fly } : {}),
      voice: c.voice,
      boss: c.boss === true,
      notes: `A test creature: ${c.temper}, ${c.moves}.`,
    };
  }
  writeFileSync(join(HERE, 'test-creatures.json'), JSON.stringify({ pack: 'test-creatures', creatures }, null, 1) + '\n');
  const props = {};
  for (const p of PROPS) {
    const tiles = p.tiles ?? 1;
    const views = p.views ?? 1;
    const img = image(64 * tiles * views, 64 * tiles);
    p.draw(img);
    const file = `${p.id}.png`;
    writeFileSync(join(pdir, file), png(img));
    props[p.id] = {
      name: p.name,
      group: p.group,
      tags: ['test', p.mount],
      packs: ['horror'],
      file,
      views,
      tiles,
      mount: p.mount,
      size: p.size,
      solid: p.solid === true,
      light: p.light ?? null,
      notes: '',
    };
  }
  writeFileSync(join(HERE, 'test-props.json'), JSON.stringify({ pack: 'test-props', props }, null, 1) + '\n');
  console.log(`${CREATURES.length} creatures and ${PROPS.length} props written to ${HERE}`);
}

writePacks();
