/**
 * Built-in signs and printed things: warning signs (hazard triangle, biohazard, radiation), facility signs, EXIT
 * and direction signs, room numbers, military stencils, invented company logos, control labels, terminal screens,
 * blueprint maps, posters, graffiti, neon, lettering and paper notes. Text is drawn with the 5x7 pixel font. It
 * comes from the words when they hold UPPER-CASE words or a quoted phrase, otherwise from a fitting default.
 */
import { registerBuiltIn, type BuiltInRequest, type BuiltInResult } from '../generate';
import { blank } from '../image';
import { darken, fitText, hash2, lighten, Mask, mix, mul, Paint, polish, startJob, textPixels, textWidth, wrapText, type Job, type RGB } from './font';
import type { Rng } from '../../music/rng';

export const SIGN_HINTS = [
  'warning',
  'facility',
  'arrow',
  'room-number',
  'stencil',
  'logo',
  'label',
  'screen',
  'map',
  'poster',
  'graffiti',
  'neon',
  'lettering',
  'paper',
] as const;
const ALIASES: Record<string, string> = {
  exit: 'arrow',
  direction: 'arrow',
  directional: 'arrow',
  number: 'room-number',
  room: 'room-number',
  terminal: 'screen',
  computer: 'screen',
  document: 'paper',
  note: 'paper',
  memo: 'paper',
  brand: 'logo',
  company: 'logo',
  military: 'stencil',
  font: 'lettering',
  blueprint: 'map',
  hazard: 'warning',
  biohazard: 'warning',
  radiation: 'warning',
};
const TAU = Math.PI * 2;

type Draw = (p: Paint, j: Job) => void;

/** The text a request asks for: a quoted phrase, else its UPPER-CASE words (themes pass 'BIOHAZARD', 'AREA 7'). */
export function signText(words: string): string | null {
  const q = /["“]([^"”]{1,80})["”]/.exec(words);
  if (q) return q[1].trim().toUpperCase();
  const up = (words.match(/\b[A-Z0-9][A-Z0-9'-]*\b/g) ?? []).filter((t) => t.length >= 2 || /\d/.test(t));
  return up.length ? up.join(' ') : null;
}

const ngon = (cx: number, cy: number, r: number, n: number, rot = -Math.PI / 2): [number, number][] =>
  Array.from({ length: n }, (_, k) => [cx + Math.cos(rot + (k / n) * TAU) * r, cy + Math.sin(rot + (k / n) * TAU) * r] as [number, number]);

function rivets(p: Paint, x: number, y: number, w: number, h: number, col: RGB): void {
  const o = Math.max(2, Math.round(p.w / 24));
  for (const [rx, ry] of [
    [x + o, y + o],
    [x + w - o - 1, y + o],
    [x + o, y + h - o - 1],
    [x + w - o - 1, y + h - o - 1],
  ]) {
    p.set(rx + 1, ry + 1, darken(col, 0.6));
    p.set(rx, ry, lighten(col, 0.6));
  }
}

/** A sign plate: shadow, bevelled body, rivets. */
function plate(p: Paint, x: number, y: number, w: number, h: number, col: RGB, t = 1): void {
  p.rect(x + 1, y + 2, w, h, [10, 10, 12]);
  p.bevel(x, y, w, h, col, t);
  rivets(p, x, y, w, h, col);
}

const warning: Draw = (p, j) => {
  const s = j.s;
  const text = j.words.toLowerCase();
  const kind = /bio|toxic|plague|infect/.test(text)
    ? 1
    : /radiat|nuclear|radioactive/.test(text)
      ? 2
      : /hazard|danger|warning|caution/.test(text)
        ? 0
        : j.r.variation % 3;
  const yellow: RGB = kind === 1 ? [236, 164, 24] : [244, 204, 30];
  const black: RGB = [18, 16, 14];
  const t = Math.max(1, Math.round(s / 40));
  const x0 = Math.round(s * 0.06);
  const w = Math.round(s * 0.88);
  const y0 = Math.round(s * 0.06);
  const h = Math.round(s * 0.88);
  plate(p, x0, y0, w, h, yellow, t);
  p.frame(x0 + t * 2, y0 + t * 2, w - t * 4, h - t * 4, black, t);
  const cx = s / 2;
  const cy = s * 0.35;
  const R = s * 0.22;
  if (kind === 0) {
    p.poly(ngon(cx, cy + R * 0.1, R * 1.2, 3), black);
    p.poly(ngon(cx, cy + R * 0.16, R * 0.92, 3), yellow);
    p.rect(cx - R * 0.09, cy - R * 0.3, Math.max(2, R * 0.18), R * 0.58, black);
    p.rect(cx - R * 0.09, cy + R * 0.42, Math.max(2, R * 0.18), Math.max(2, R * 0.18), black);
  } else if (kind === 2) {
    for (let y = Math.floor(cy - R); y <= Math.ceil(cy + R); y++)
      for (let x = Math.floor(cx - R); x <= Math.ceil(cx + R); x++) {
        const dx = x + 0.5 - cx;
        const dy = y + 0.5 - cy;
        const d = Math.hypot(dx, dy);
        if (d > R) continue;
        const a = (Math.atan2(dy, dx) + Math.PI / 2 + TAU * 2) % (TAU / 3);
        if (d < R * 0.17 || (d > R * 0.3 && a < Math.PI / 3)) p.set(x, y, black);
      }
  } else {
    const rr = R * 0.5;
    for (let k = 0; k < 3; k++) {
      const a = -Math.PI / 2 + (k * TAU) / 3;
      p.ring(cx + Math.cos(a) * R * 0.5, cy + Math.sin(a) * R * 0.5 + R * 0.05, rr * 0.62, rr * 1.0, black);
    }
    p.ring(cx, cy + R * 0.05, R * 0.13, R * 0.3, black);
    p.disc(cx, cy + R * 0.05, R * 0.07, black);
  }
  const label = signText(j.words) ?? ['DANGER', 'BIOHAZARD', 'RADIATION'][kind];
  p.textBox(label, x0 + t * 4, s * 0.66, w - t * 8, h - (s * 0.66 - y0) - t * 4, black, { maxScale: 3 });
};

const facility: Draw = (p, j) => {
  const s = j.s;
  const bands: RGB[] = [
    [40, 120, 190],
    [210, 120, 30],
    [170, 40, 40],
    [50, 140, 80],
  ];
  const band = j.tint ?? bands[j.r.variation % bands.length];
  const x0 = Math.round(s * 0.05);
  const w = Math.round(s * 0.9);
  const y0 = Math.round(s * 0.2);
  const h = Math.round(s * 0.6);
  const t = Math.max(1, Math.round(s / 40));
  plate(p, x0, y0, w, h, [172, 178, 186], t);
  p.rect(x0 + t, y0 + t, w - 2 * t, Math.round(h * 0.22), band);
  p.rect(x0 + t, y0 + t, w - 2 * t, 1, lighten(band, 0.3));
  const names = ['SECTOR 7', 'LAB A', 'CARGO BAY', 'RECORDS', 'ARMORY', 'MEDICAL', 'STORAGE', 'CONTROL'];
  const txt = signText(j.words) ?? names[(j.rng.int(0, names.length - 1) + j.r.variation) % names.length];
  const by = y0 + t + Math.round(h * 0.22) + 2;
  p.textBox(txt, x0 + t * 3, by, w - t * 6, y0 + h - by - t * 2, [24, 28, 36], { maxScale: 3 });
  const small = s >= 64 ? 'LEVEL ' + j.rng.int(1, 4) : '';
  if (small && !signText(j.words)) p.text(small, x0 + t * 3, y0 + t + 2, 1, [250, 250, 250]);
};

const arrow: Draw = (p, j) => {
  const s = j.s;
  const green: RGB = j.r.variation % 3 === 2 ? [190, 40, 36] : [30, 150, 74];
  const base = j.tint ?? green;
  const x0 = Math.round(s * 0.05);
  const w = Math.round(s * 0.9);
  const y0 = Math.round(s * 0.14);
  const h = Math.round(s * 0.72);
  const t = Math.max(1, Math.round(s / 40));
  plate(p, x0, y0, w, h, base, t);
  p.frame(x0 + t * 2, y0 + t * 2, w - t * 4, h - t * 4, [236, 240, 236], 1);
  const txt = signText(j.words) ?? 'EXIT';
  const white: RGB = [250, 252, 250];
  const th = Math.round(h * 0.46);
  p.textBox(txt, x0 + t * 3, y0 + t * 3, w - t * 6, th, white, { maxScale: 3 });
  const dir = ['right', 'left', 'up', 'down'][j.r.variation % 4];
  const cx = s / 2;
  const cy = y0 + th + (h - th) * 0.5 - t;
  const L = s * 0.22;
  const T = Math.max(2, s * 0.045);
  const H = s * 0.09;
  if (dir === 'right' || dir === 'left') {
    const f = dir === 'right' ? 1 : -1;
    p.rect(Math.min(cx - f * L, cx + f * (L - H)), cy - T / 2, L * 2 - H, T, white);
    p.poly(
      [
        [cx + f * L, cy],
        [cx + f * (L - H * 1.2), cy - H],
        [cx + f * (L - H * 1.2), cy + H],
      ],
      white,
    );
  } else {
    const f = dir === 'down' ? 1 : -1;
    const r = Math.min(L, (h - th) * 0.4);
    p.rect(cx - T / 2, Math.min(cy - f * r, cy + f * (r - H)), T, r * 2 - H, white);
    p.poly(
      [
        [cx, cy + f * r],
        [cx - H, cy + f * (r - H * 1.2)],
        [cx + H, cy + f * (r - H * 1.2)],
      ],
      white,
    );
  }
};

const roomNumber: Draw = (p, j) => {
  const s = j.s;
  const dark = j.r.variation % 2 === 0;
  const body: RGB = j.tint ?? (dark ? [34, 52, 92] : [226, 226, 218]);
  const ink: RGB = dark ? [240, 240, 244] : [24, 24, 28];
  const x0 = Math.round(s * 0.08);
  const w = Math.round(s * 0.84);
  const y0 = Math.round(s * 0.2);
  const h = Math.round(s * 0.6);
  const t = Math.max(1, Math.round(s / 40));
  plate(p, x0, y0, w, h, body, t);
  p.frame(x0 + t * 2, y0 + t * 2, w - t * 4, h - t * 4, mix(body, ink, 0.5), 1);
  const given = /\d{1,4}/.exec(j.words);
  const num = signText(j.words) ?? (given ? given[0] : String(j.rng.int(101, 499)));
  const lab = s >= 64 ? 'ROOM' : '';
  if (lab) p.text(lab, s / 2 - textWidth(lab, 1) / 2, y0 + t * 3 + 1, 1, mix(body, ink, 0.7));
  const top = y0 + t * 3 + (lab ? 10 : 2);
  p.textBox(num, x0 + t * 3, top, w - t * 6, y0 + h - top - t * 3, ink, { maxScale: 6 });
};

const stencil: Draw = (p, j) => {
  const s = j.s;
  const paint: RGB =
    j.tint ??
    j.rng.pick<RGB>([
      [226, 218, 178],
      [244, 244, 236],
      [236, 200, 60],
    ]);
  const defaults = ['AMMO', 'FUEL', 'C-4 HANDLE W/CARE', 'ARMORY', 'HQ BLDG 4', 'A-12'];
  const txt = signText(j.words) ?? defaults[(j.rng.int(0, defaults.length - 1) + j.r.variation) % defaults.length];
  const f = fitText(txt, s * 0.84, s * 0.56, 3);
  const lineH = 8 * f.scale;
  let y = s / 2 - (f.lines.length * lineH - f.scale) / 2;
  const th = Math.max(2, Math.round(s / 24));
  for (const line of f.lines) {
    const x = (s - textWidth(line, f.scale)) / 2;
    for (const px of textPixels(line, Math.round(x), Math.round(y), f.scale)) {
      if (px.gy === 3 && (px.gx === 0 || px.gx === 4)) continue;
      if (px.gx === 2 && px.gy === 0 && 'OQDBP0'.includes(px.ch)) continue;
      if (hash2(px.x, px.y, j.seed) < 0.07) continue;
      p.set(px.x, px.y, paint);
    }
    y += lineH;
  }
  for (const by of [s * 0.12, s * 0.85]) {
    for (let x = Math.round(s * 0.08); x < s * 0.92; x++) if (x % 11 < 9 && hash2(x, by, j.seed) > 0.06) p.rect(x, by, 1, th, paint);
  }
};

const SYL = ['KOR', 'VEX', 'TAL', 'ZAR', 'MER', 'DYN', 'QUO', 'AX', 'UL', 'REN', 'TEK', 'SOL', 'BOR', 'IX', 'KAL', 'ORB', 'HEL', 'VAR', 'NUL', 'PRY'];
const SUFFIX = ['CORP', 'LABS', 'DYNE', 'WORKS', 'SYSTEMS', 'GROUP'];
export function companyName(rng: Rng): string {
  const a = rng.pick(SYL);
  let b = rng.pick(SYL);
  if (b === a) b = rng.pick(SYL);
  return a + b;
}

const logo: Draw = (p, j) => {
  const s = j.s;
  const pals: RGB[][] = [
    [
      [200, 40, 40],
      [40, 40, 52],
      [240, 236, 226],
    ],
    [
      [40, 120, 200],
      [20, 36, 64],
      [236, 244, 250],
    ],
    [
      [60, 170, 90],
      [24, 48, 36],
      [240, 250, 236],
    ],
    [
      [230, 160, 30],
      [50, 36, 18],
      [255, 246, 220],
    ],
  ];
  const [main, deep, light] = j.tint ? [j.tint, darken(j.tint, 0.6), lighten(j.tint, 0.85)] : pals[(j.rng.int(0, 3) + j.r.variation) % pals.length];
  const cx = s / 2;
  const cy = s * 0.36;
  const R = s * 0.25;
  const shape = j.rng.int(0, 3);
  const m = new Mask(p.w, p.h);
  if (shape === 0) m.poly(ngon(cx, cy, R, 6));
  else if (shape === 1) m.disc(cx, cy, R);
  else if (shape === 2) m.poly(ngon(cx, cy, R * 1.15, 4));
  else
    m.poly([
      [cx - R, cy - R * 0.9],
      [cx + R, cy - R * 0.9],
      [cx + R, cy + R * 0.2],
      [cx, cy + R * 1.1],
      [cx - R, cy + R * 0.2],
    ]);
  m.paint(p, [darken(main, 0.45), darken(main, 0.2), main, lighten(main, 0.3)], 2);
  const inner = j.rng.int(0, 2);
  if (inner === 0) {
    p.poly(ngon(cx, cy + R * 0.05, R * 0.55, 3), light);
    p.poly(ngon(cx, cy + R * 0.12, R * 0.3, 3, Math.PI / 2), deep);
  } else if (inner === 1) {
    p.line(cx - R * 0.5, cy + R * 0.25, cx, cy - R * 0.35, light, Math.max(2, R * 0.2));
    p.line(cx + R * 0.5, cy + R * 0.25, cx, cy - R * 0.35, light, Math.max(2, R * 0.2));
    p.line(cx - R * 0.5, cy + R * 0.6, cx, cy, deep, Math.max(2, R * 0.2));
    p.line(cx + R * 0.5, cy + R * 0.6, cx, cy, deep, Math.max(2, R * 0.2));
  } else {
    p.ring(cx, cy, R * 0.28, R * 0.55, light);
    p.disc(cx, cy, R * 0.14, deep);
  }
  const given = signText(j.words);
  const name = given ?? companyName(j.rng);
  const top = s * 0.64;
  p.textBox(name, s * 0.06, top, s * 0.88, s * 0.17, deep, { maxScale: 3, shadow: mul(light, 0.9) });
  if (!given && s >= 64) {
    const suf = j.rng.pick(SUFFIX);
    p.text(suf, s / 2 - textWidth(suf, 1) / 2, s * 0.86, 1, darken(main, 0.2));
  }
};

const label: Draw = (p, j) => {
  const s = j.s;
  const tape = j.r.variation % 2 === 1;
  const body: RGB = j.tint ?? (tape ? [26, 28, 34] : [234, 232, 224]);
  const ink: RGB = tape ? [240, 240, 244] : [22, 22, 26];
  const x0 = Math.round(s * 0.06);
  const w = Math.round(s * 0.88);
  const y0 = Math.round(s * 0.3);
  const h = Math.round(s * 0.4);
  p.rect(x0 + 1, y0 + 2, w, h, [10, 10, 12]);
  p.rect(x0, y0, w, h, body);
  for (const [cx, cy] of [
    [x0, y0],
    [x0 + w - 1, y0],
    [x0, y0 + h - 1],
    [x0 + w - 1, y0 + h - 1],
  ])
    p.erase(cx, cy);
  p.rect(x0, y0, w, 1, lighten(body, 0.25));
  p.rect(x0, y0 + h - 1, w, 1, darken(body, 0.25));
  const names = ['POWER', 'LOCK', 'OPEN', 'AUX', 'TEST', 'RESET', 'VENT', 'ARM', 'DOOR 2', 'OFF'];
  const txt = signText(j.words) ?? names[(j.rng.int(0, names.length - 1) + j.r.variation) % names.length];
  if (!tape)
    p.rect(
      x0,
      y0 + 1,
      w,
      Math.max(2, Math.round(h * 0.12)),
      j.rng.pick<RGB>([
        [200, 50, 40],
        [40, 100, 190],
        [230, 170, 30],
      ]),
    );
  p.textBox(txt, x0 + 3, y0 + Math.round(h * 0.15), w - 6, h - Math.round(h * 0.2), ink, { maxScale: 3 });
};

const TERM = ['> LOGIN OK', 'ACCESS GRANTED', 'SCAN 87 PCT', 'TEMP 41 C', 'DOOR 3 LOCKED', 'PWR 62 PCT', 'NO LINK', 'RUN DIAG', 'UPLINK 2 UP', 'ERR 0X1F'];
const screen: Draw = (p, j) => {
  const s = j.s;
  const amber = j.r.variation % 2 === 1;
  const ink: RGB = j.tint ?? (amber ? [255, 176, 40] : [90, 255, 120]);
  const x0 = Math.round(s * 0.05);
  const w = Math.round(s * 0.9);
  const y0 = Math.round(s * 0.06);
  const h = Math.round(s * 0.74);
  const t = Math.max(2, Math.round(s / 24));
  p.rect(x0 + 1, y0 + 2, w, h, [8, 8, 10]);
  p.bevel(x0, y0, w, h, [58, 60, 68], 1);
  const ix = x0 + t;
  const iy = y0 + t;
  const iw = w - 2 * t;
  const ih = h - 2 * t;
  p.bevel(ix, iy, iw, ih, mul(ink, 0.06), 1, true);
  const sc = Math.max(1, Math.floor(s / 128));
  const lineH = 9 * sc;
  const maxChars = Math.max(1, Math.floor((iw - 4 * sc + sc) / (6 * sc)));
  const first = signText(j.words) ?? TERM[j.rng.int(0, TERM.length - 1)];
  const lines = wrapText(first, maxChars);
  while (lines.length * lineH < ih - 2 * lineH) lines.push(TERM[(lines.length * 3 + j.r.variation + j.rng.int(0, 9)) % TERM.length].slice(0, maxChars));
  const rows = Math.floor((ih - 4 * sc) / lineH);
  for (let k = 0; k < Math.min(rows, lines.length); k++) p.text(lines[k], ix + 2 * sc, iy + 2 * sc + k * lineH, sc, k === 0 ? ink : mul(ink, 0.78));
  const last = Math.min(rows, lines.length);
  p.rect(ix + 2 * sc, iy + 2 * sc + last * lineH, 5 * sc, 7 * sc, ink);
  for (let y = iy + 1; y < iy + ih - 1; y += 2) for (let x = ix + 1; x < ix + iw - 1; x++) if (p.alphaAt(x, y)) p.set(x, y, [0, 0, 0], 60);
  p.line(ix + 2, iy + ih - 3, ix + 5, iy + ih - 6, [255, 255, 255], 1, 90);
  p.rect(s * 0.4, y0 + h, s * 0.2, s * 0.06, [50, 52, 58]);
  p.rect(s * 0.3, y0 + h + s * 0.06, s * 0.4, Math.max(2, s * 0.05), [66, 68, 76]);
  p.rect(s * 0.3, y0 + h + s * 0.06, s * 0.4, 1, [110, 112, 122]);
  p.set(x0 + w - 5, y0 + h - 3, [255, 70, 60]);
};

const mapSign: Draw = (p, j) => {
  const s = j.s;
  const bg: RGB = j.tint ? darken(j.tint, 0.5) : [24, 62, 122];
  const x0 = Math.round(s * 0.05);
  const w = Math.round(s * 0.9);
  const y0 = Math.round(s * 0.07);
  const h = Math.round(s * 0.86);
  p.rect(x0 + 1, y0 + 2, w, h, [8, 8, 10]);
  p.rect(x0, y0, w, h, bg);
  const step = Math.max(4, Math.round(s / 8));
  for (let x = x0; x < x0 + w; x += step) p.rect(x, y0, 1, h, lighten(bg, 0.12));
  for (let y = y0; y < y0 + h; y += step) p.rect(x0, y, w, 1, lighten(bg, 0.12));
  const wall: RGB = [226, 238, 255];
  const th = Math.max(1, Math.round(s / 48));
  const rooms: { x: number; y: number; w: number; h: number }[] = [];
  const split = (x: number, y: number, ww: number, hh: number, d: number) => {
    if (d === 0 || ww < s * 0.26 || hh < s * 0.26) {
      rooms.push({ x, y, w: ww, h: hh });
      return;
    }
    if (ww > hh) {
      const a = Math.round(ww * j.rng.range(0.4, 0.6));
      split(x, y, a, hh, d - 1);
      split(x + a, y, ww - a, hh, d - 1);
    } else {
      const a = Math.round(hh * j.rng.range(0.4, 0.6));
      split(x, y, ww, a, d - 1);
      split(x, y + a, ww, hh - a, d - 1);
    }
  };
  const m = Math.round(s * 0.1);
  split(x0 + m, y0 + m + Math.round(s * 0.06), w - 2 * m, h - 2 * m - Math.round(s * 0.06), 3);
  for (const r of rooms) {
    p.frame(r.x, r.y, r.w, r.h, wall, th);
    // A door gap in one wall of each room.
    const side = j.rng.int(0, 3);
    const gx = side < 2 ? r.x + Math.round(r.w * j.rng.range(0.25, 0.6)) : side === 2 ? r.x : r.x + r.w - th;
    const gy = side === 0 ? r.y : side === 1 ? r.y + r.h - th : r.y + Math.round(r.h * j.rng.range(0.25, 0.6));
    p.rect(gx, gy, side < 2 ? Math.max(2, s * 0.06) : th, side < 2 ? th : Math.max(2, s * 0.06), bg);
  }
  const you = j.rng.pick(rooms);
  p.disc(you.x + you.w / 2, you.y + you.h / 2, Math.max(2, s * 0.04), [255, 70, 60]);
  p.ring(you.x + you.w / 2, you.y + you.h / 2, s * 0.06, s * 0.06 + 1, [255, 70, 60]);
  p.text(signText(j.words) ?? 'DECK ' + j.rng.int(1, 4), x0 + 3, y0 + 3, 1, wall);
};

const poster: Draw = (p, j) => {
  const s = j.s;
  const paper: RGB =
    j.tint ??
    j.rng.pick<RGB>([
      [224, 212, 176],
      [210, 200, 170],
      [226, 190, 160],
    ]);
  const ink: RGB = mul(paper, 0.2);
  const accent: RGB = j.rng.pick<RGB>([
    [186, 40, 36],
    [30, 90, 150],
    [40, 110, 70],
  ]);
  const x0 = Math.round(s * 0.12);
  const w = Math.round(s * 0.76);
  const y0 = Math.round(s * 0.06);
  const h = Math.round(s * 0.88);
  p.rect(x0 + 1, y0 + 2, w, h, [10, 10, 12]);
  p.rect(x0, y0, w, h, paper);
  p.frame(x0 + 2, y0 + 2, w - 4, h - 4, ink, 1);
  const titles = ['WANTED', 'MISSING', 'OBEY', 'ALERT', 'SECURE'];
  const title = signText(j.words) ?? titles[(j.rng.int(0, titles.length - 1) + j.r.variation) % titles.length];
  const th = Math.round(h * 0.22);
  p.rect(x0 + 3, y0 + 3, w - 6, th, accent);
  p.textBox(title, x0 + 5, y0 + 3, w - 10, th, paper, { maxScale: 3 });
  const cx = s / 2;
  const fy = y0 + 3 + th + h * 0.36;
  p.ellipse(cx, fy + h * 0.2, w * 0.3, h * 0.18, ink);
  p.disc(cx, fy - h * 0.02, w * 0.17, ink);
  p.rect(cx - w * 0.06, fy + h * 0.06, w * 0.12, h * 0.08, ink);
  p.disc(cx - w * 0.06, fy - h * 0.05, Math.max(1, w * 0.025), paper);
  const sub = ['REWARD', 'BEWARE', 'STAY', 'LOOK'][j.rng.int(0, 3)];
  p.textBox(sub, x0 + 5, y0 + h - Math.round(h * 0.17), w - 10, Math.round(h * 0.13), accent, { maxScale: 2 });
  // A torn corner.
  const tc = Math.max(3, Math.round(s * 0.09));
  p.poly(
    [
      [x0 + w - tc, y0 - 1],
      [x0 + w + 1, y0 - 1],
      [x0 + w + 1, y0 + tc],
    ],
    [0, 0, 0],
  );
  for (let y = y0; y < y0 + tc; y++)
    for (let x = x0 + w - tc; x < x0 + w; x++) if (x - (x0 + w - tc) > y - y0 + 0 && x - (x0 + w - tc) >= tc - (y - y0)) p.erase(x, y);
  p.line(x0 + w - tc, y0, x0 + w - 1, y0 + tc - 1, darken(paper, 0.25));
};

const graffiti: Draw = (p, j) => {
  const s = j.s;
  const cols: RGB[] = [
    [214, 30, 36],
    [244, 244, 236],
    [240, 200, 40],
    [60, 200, 230],
    [30, 30, 34],
  ];
  const col: RGB = j.tint ?? cols[(j.rng.int(0, 4) + j.r.variation) % cols.length];
  const edge: RGB = col[0] + col[1] + col[2] < 200 ? [236, 236, 236] : darken(col, 0.7);
  const defaults = ['HELP', 'REPENT', 'RUN', 'NO WAY OUT', 'IT SEES'];
  const txt = signText(j.words) ?? defaults[(j.rng.int(0, defaults.length - 1) + j.r.variation) % defaults.length];
  const f = fitText(txt, s * 0.76, s * 0.5, 2);
  const sc = f.scale;
  const lineH = 8 * f.scale + 2;
  const total = f.lines.length * lineH;
  let y = s * 0.44 - total / 2;
  const lows = new Map<number, number>();
  const pix: { x: number; y: number }[] = [];
  for (const line of f.lines) {
    const x = (s - textWidth(line, f.scale)) / 2 + (hash2(1, f.lines.indexOf(line), j.seed) - 0.5) * 3;
    for (const px of textPixels(line, Math.round(x), Math.round(y), f.scale)) {
      pix.push({ x: px.x, y: px.y });
      lows.set(px.x, Math.max(lows.get(px.x) ?? 0, px.y));
    }
    y += lineH;
  }
  const blocks = (c: RGB, o: number) => {
    for (const q of pix) p.rect(q.x + o - (sc - f.scale) / 2, q.y + o - (sc - f.scale) / 2, sc, sc, c);
  };
  blocks(edge, 1);
  blocks(col, 0);
  const keys = [...lows.keys()].filter((_, i) => i % 3 === 0 && hash2(i, 5, j.seed) < 0.5);
  for (const x of keys.slice(0, 5)) {
    const L = s * (0.05 + 0.17 * hash2(x, 9, j.seed));
    const y0 = lows.get(x)! + 1;
    p.rect(x, y0, Math.max(1, Math.round(s / 48)), L, col);
    p.disc(x + 0.5, y0 + L, Math.max(1, s / 56), col);
  }
  for (let k = 0; k < 24; k++) {
    const q = pix[Math.floor(hash2(k, 2, j.seed) * pix.length)];
    if (q) p.set(q.x + Math.round((hash2(k, 7, j.seed) - 0.5) * 8), q.y + Math.round((hash2(k, 8, j.seed) - 0.5) * 8), col);
  }
};

const neon: Draw = (p, j) => {
  const s = j.s;
  const cols: RGB[] = [
    [255, 60, 200],
    [60, 255, 230],
    [255, 220, 60],
    [255, 90, 50],
  ];
  const col: RGB = j.tint ?? cols[(j.rng.int(0, 3) + j.r.variation) % cols.length];
  const x0 = Math.round(s * 0.05);
  const w = Math.round(s * 0.9);
  const y0 = Math.round(s * 0.2);
  const h = Math.round(s * 0.6);
  p.rect(x0 + 1, y0 + 2, w, h, [6, 6, 8]);
  p.bevel(x0, y0, w, h, [20, 20, 28], 1);
  const names = ['OPEN', 'BAR', 'HOTEL', 'CLUB', 'MOTEL', '24H'];
  const txt = signText(j.words) ?? names[(j.rng.int(0, names.length - 1) + j.r.variation) % names.length];
  const f = fitText(txt, w - 12, h - 12, 3);
  const lineH = 8 * f.scale;
  let y = y0 + h / 2 - (f.lines.length * lineH - f.scale) / 2;
  const halo = j.emissive ? 2 : 1;
  const all: { x: number; y: number }[] = [];
  for (const line of f.lines) {
    const x = (s - textWidth(line, f.scale)) / 2;
    for (const px of textPixels(line, Math.round(x), Math.round(y), f.scale)) all.push({ x: px.x, y: px.y });
    y += lineH;
  }
  for (const q of all) p.disc(q.x + 0.5, q.y + 0.5, halo + 0.6, col, 38);
  for (const q of all) p.set(q.x, q.y, f.scale > 1 ? col : lighten(col, 0.25));
  if (f.scale > 1) for (const q of all) if ((q.x + q.y) % f.scale === 0) p.set(q.x + Math.floor(f.scale / 2), q.y + Math.floor(f.scale / 2), lighten(col, 0.8));
  p.frame(x0 + 3, y0 + 3, w - 6, h - 6, col, 1, 200);
};

const lettering: Draw = (p, j) => {
  const s = j.s;
  const given = signText(j.words);
  const txt = given ?? 'ABCDEFGHIJKLM NOPQRSTUVWXYZ 0123456789';
  const f = fitText(txt, s * 0.88, s * 0.8, given ? 5 : Math.max(1, Math.floor(s / 96)));
  const lineH = 8 * f.scale + 1;
  let y = s / 2 - (f.lines.length * lineH) / 2;
  const col: RGB = j.tint ?? [238, 240, 246];
  for (const line of f.lines) {
    const x = (s - textWidth(line, f.scale)) / 2;
    const px = textPixels(line, Math.round(x), Math.round(y), f.scale);
    const set = new Set(px.map((q) => `${q.x},${q.y}`));
    const off = Math.max(1, f.scale >> 1);
    for (const q of px) p.set(q.x + off, q.y + off, [18, 18, 24]);
    for (const q of px) p.set(q.x, q.y, set.has(`${q.x},${q.y - 1}`) ? col : lighten(col, 0.0));
    for (const q of px) if (!set.has(`${q.x},${q.y - 1}`) || !set.has(`${q.x - 1},${q.y}`)) p.set(q.x, q.y, [255, 255, 255]);
    for (const q of px) if (!set.has(`${q.x},${q.y + 1}`) || !set.has(`${q.x + 1},${q.y}`)) p.set(q.x, q.y, darken(col, 0.3));
    y += lineH;
  }
};

const paper: Draw = (p, j) => {
  const s = j.s;
  const text = `${j.words} ${j.r.item.name}`.toLowerCase();
  const sticky = /sticky|\bnote/.test(text) || j.r.variation % 3 === 2;
  const body: RGB = j.tint ?? (sticky ? [250, 226, 92] : [232, 224, 196]);
  const ink: RGB = [38, 36, 44];
  const x0 = Math.round(sticky ? s * 0.16 : s * 0.17);
  const w = Math.round(sticky ? s * 0.68 : s * 0.66);
  const y0 = Math.round(s * (sticky ? 0.16 : 0.07));
  const h = Math.round(s * (sticky ? 0.68 : 0.86));
  p.rect(x0 + 1, y0 + 2, w, h, [10, 10, 12]);
  p.rect(x0, y0, w, h, body);
  p.rect(x0, y0, w, 1, lighten(body, 0.4));
  p.rect(x0, y0, 1, h, lighten(body, 0.25));
  p.rect(x0, y0 + h - 1, w, 1, darken(body, 0.2));
  const heads = sticky ? ['CALL BACK', 'CODE 4172', 'DO NOT OPEN', 'BUY MILK'] : ['MEMO', 'REPORT', 'ORDERS', 'LOG 12'];
  const title = signText(j.words) ?? heads[(j.rng.int(0, 3) + j.r.variation) % heads.length];
  const tf = fitText(title, w - 5, Math.round(h * 0.2), 2);
  let y = y0 + 4;
  for (const line of tf.lines) {
    p.text(line, x0 + 3, y, tf.scale, ink);
    y += 8 * tf.scale;
  }
  y += 2;
  const pitch = Math.max(3, Math.round(s / 16));
  while (y + 2 < y0 + h - 3) {
    const len = (w - 8) * (0.5 + 0.5 * hash2(Math.round(y), j.r.variation, j.seed));
    p.rect(x0 + 4, y, len, 1, mix(body, ink, 0.55));
    if (!sticky && hash2(Math.round(y), 3, j.seed) < 0.18) p.rect(x0 + 4 + len * 0.3, y, len * 0.25, 1, [60, 60, 70]);
    y += pitch;
  }
  if (!sticky) {
    const fold = Math.max(3, Math.round(s * 0.1));
    for (let yy = 0; yy < fold; yy++)
      for (let xx = 0; xx < fold; xx++) if (xx >= fold - yy - 1 + 0 && xx + yy >= fold - 1) p.erase(x0 + w - fold + xx, y0 + yy);
    p.poly(
      [
        [x0 + w - fold, y0],
        [x0 + w - fold, y0 + fold],
        [x0 + w, y0 + fold],
      ],
      darken(body, 0.22),
    );
    p.rect(x0 + 3, y0 - 2, Math.max(2, s * 0.03), Math.max(5, s * 0.1), [150, 154, 164]);
    p.ring(x0 + w * 0.6, y0 + h * 0.7, s * 0.07, s * 0.07 + 1, [168, 140, 96]);
  } else {
    p.rect(x0, y0, w, 3, darken(body, 0.12));
  }
};

const DRAWS: Record<string, Draw> = {
  warning,
  facility,
  arrow,
  'room-number': roomNumber,
  stencil,
  logo,
  label,
  screen,
  map: mapSign,
  poster,
  graffiti,
  neon,
  lettering,
  paper,
};

export function signBuiltIn(r: BuiltInRequest): BuiltInResult {
  const j = startJob(r, SIGN_HINTS, 'label', ALIASES);
  const img = blank(j.w, j.h);
  DRAWS[j.hint](new Paint(img), j);
  return { frames: polish([img], r, 'sprite'), notes: [`A ${j.hint.replace('-', ' ')} sign or printed sheet, drawn with the built-in pixel font.`] };
}

registerBuiltIn('sign', signBuiltIn);
