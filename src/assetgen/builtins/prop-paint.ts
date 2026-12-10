/**
 * Designs the prop generator paints on its materials, drawn at the size they show on screen: crosses, screens,
 * card faces, labels, warning symbols, vending fronts, server lights, control panels, book spines, tree rings.
 * Each is a Painter (prop-tex.ts); `t` is the animation moment, for screens and lights that change.
 */
import { darken, lighten, Paint, textWidth, type RGB } from './font';
import { blank } from '../image';
import type { Painter } from './prop-tex';
import type { Rng } from '../../music/rng';

const R = Math.round;
const u = (w: number, h: number) => Math.max(1, R(Math.min(w, h) / 16));

/** A plain border, light on top and left. */
export const bordered =
  (c: RGB, t = 1): Painter =>
  (p, w, h) => {
    const k = Math.max(1, R(t * u(w, h)));
    p.rect(0, 0, w, k, lighten(c, 0.3));
    p.rect(0, 0, k, h, lighten(c, 0.2));
    p.rect(0, h - k, w, k, darken(c, 0.4));
    p.rect(w - k, 0, k, h, darken(c, 0.35));
  };

/** A cross (medkits), in a frame. */
export const crossFace =
  (fg: RGB, frame: RGB | null = null, circle: RGB | null = null): Painter =>
  (p, w, h) => {
    const s = Math.min(w, h);
    const cx = w / 2;
    const cy = h / 2;
    if (circle) p.disc(cx, cy, s * 0.4, circle);
    const arm = Math.max(1, R(s * (circle ? 0.13 : 0.16)));
    const len = Math.max(arm * 2 + 1, R(s * (circle ? 0.56 : 0.66)));
    p.rect(cx - len / 2, cy - arm, len, arm * 2, fg);
    p.rect(cx - arm, cy - len / 2, arm * 2, len, fg);
    p.rect(cx - len / 2, cy + arm - 1, len, 1, darken(fg, 0.25));
    if (frame) bordered(frame)(p, w, h, null as unknown as Rng, 0);
  };

/** A screen: dark glass with glowing lines (text, a graph or a radar sweep) that move with t. */
export const screenFace =
  (c: RGB, kind: 'text' | 'graph' | 'radar' | 'blank' = 'text', on = 1): Painter =>
  (p, w, h, rng, t) => {
    const bg = darken(c, 0.88);
    p.rect(0, 0, w, h, bg);
    const lit = (k: number): RGB => [c[0] * k * on, c[1] * k * on, c[2] * k * on];
    const m = Math.max(1, R(Math.min(w, h) / 10));
    if (kind === 'text') {
      const lines = Math.max(2, Math.floor((h - 2 * m) / 3));
      const shift = Math.floor(t * lines);
      const lens = Array.from({ length: lines * 2 }, () => rng.range(0.25, 1));
      for (let i = 0; i < lines; i++) {
        const y = m + i * 3;
        if (y + 1 > h - m) break;
        const L = lens[(i + shift) % lens.length];
        p.rect(m, y, Math.max(1, R((w - 2 * m) * L)), 1, lit(i === lines - 1 ? 1 : 0.85));
      }
      if (on > 0.5) p.rect(m, h - m - 2, 2, 2, lit(t * 4 < 2 ? 1.1 : 0.3)); // cursor
    } else if (kind === 'graph') {
      const pts = Array.from({ length: 12 }, () => rng.range(0.2, 0.9));
      for (let x = m; x < w - m; x++) {
        const f = (x - m) / Math.max(1, w - 2 * m);
        const k = Math.floor((f * 11 + t * 11) % 11);
        const y = R(h - m - (h - 2 * m) * pts[k]);
        p.rect(x, y, 1, Math.max(1, h - m - y), lit(0.45));
        p.set(x, y, lit(1));
      }
    } else if (kind === 'radar') {
      const r = Math.min(w, h) / 2 - m;
      p.ring(w / 2, h / 2, r - 1, r, lit(0.7));
      p.ring(w / 2, h / 2, r * 0.5 - 1, r * 0.5, lit(0.4));
      const a = t * Math.PI * 2;
      p.line(w / 2, h / 2, w / 2 + Math.cos(a) * r, h / 2 + Math.sin(a) * r, lit(1));
      p.set(R(w / 2 + r * 0.4), R(h / 2 - r * 0.3), lit(1.1));
    }
    // Scanlines and a glint.
    for (let y = 1; y < h; y += 2) for (let x = 0; x < w; x++) p.set(x, y, [0, 0, 0], 50);
    p.rect(m, m, Math.max(1, R(w * 0.18)), 1, [255, 255, 255], 70);
  };

/** A keycard's face: a coloured band, a photo, a chip and a stripe. */
export const cardFace =
  (c: RGB): Painter =>
  (p, w, h) => {
    p.rect(0, 0, w, h, [226, 226, 218]);
    p.rect(0, 0, w, Math.max(2, R(h * 0.34)), c);
    p.rect(0, Math.max(2, R(h * 0.34)), w, 1, darken(c, 0.4));
    const ph = Math.max(2, R(h * 0.36));
    p.rect(R(w * 0.08), R(h * 0.48), Math.max(2, R(w * 0.24)), ph, [120, 110, 100]);
    p.rect(R(w * 0.12), R(h * 0.52), Math.max(1, R(w * 0.14)), Math.max(1, R(ph * 0.5)), [170, 140, 120]);
    p.rect(R(w * 0.4), R(h * 0.52), Math.max(2, R(w * 0.18)), Math.max(2, R(h * 0.2)), [210, 175, 70]);
    p.rect(R(w * 0.4), R(h * 0.8), Math.max(2, R(w * 0.5)), 1, [70, 70, 70]);
    for (let x = R(w * 0.66); x < w * 0.92; x += 2) p.rect(x, R(h * 0.5), 1, Math.max(2, R(h * 0.22)), [40, 40, 40]);
    bordered(darken(c, 0.2), 0.6)(p, w, h, null as unknown as Rng, 0);
  };

/** A label band with stencil text when it fits, else stripes. */
export const labelFace =
  (bg: RGB, fg: RGB, text = '', stripes = false): Painter =>
  (p, w, h) => {
    p.rect(0, 0, w, h, bg);
    if (stripes) {
      const sw = Math.max(2, R(h / 2));
      for (let x = -h; x < w + h; x += sw * 2) p.poly([[x, h], [x + sw, h], [x + sw + h, 0], [x + h, 0]], fg);
    }
    if (text) {
      for (let sc = 3; sc >= 1; sc--) {
        if (textWidth(text, sc) <= w - 2 && 7 * sc <= h - 2) {
          p.text(text, R((w - textWidth(text, sc)) / 2), R((h - 7 * sc) / 2), sc, fg);
          return;
        }
      }
      // Too small for letters: a bar stands for them.
      p.rect(R(w * 0.2), R(h * 0.4), R(w * 0.6), Math.max(1, R(h * 0.2)), fg);
    }
  };

/** A warning diamond (flame or skull-ish mark) on a plain background. */
export const hazardFace =
  (bg: RGB, sign: RGB, kind: 'flame' | 'radiation' | 'skull' | 'bolt' = 'flame'): Painter =>
  (p, w, h) => {
    p.rect(0, 0, w, h, bg);
    const s = Math.min(w, h) * 0.42;
    const cx = w / 2;
    const cy = h / 2;
    if (kind === 'radiation') {
      p.disc(cx, cy, s, [235, 200, 40]);
      for (let k = 0; k < 3; k++) {
        const a = (k * 2 * Math.PI) / 3 - Math.PI / 2;
        const pts: [number, number][] = [[cx, cy]];
        for (let j = 0; j <= 6; j++) {
          const b = a - 0.5 + j / 6;
          pts.push([cx + Math.cos(b) * s * 0.85, cy + Math.sin(b) * s * 0.85]);
        }
        p.poly(pts, [20, 20, 20]);
      }
      p.disc(cx, cy, s * 0.22, [235, 200, 40]);
      p.disc(cx, cy, s * 0.13, [20, 20, 20]);
      return;
    }
    p.poly([[cx, cy - s], [cx + s, cy], [cx, cy + s], [cx - s, cy]], sign);
    const ink: RGB = [25, 20, 18];
    if (kind === 'flame') {
      p.poly([[cx, cy - s * 0.55], [cx + s * 0.3, cy + s * 0.05], [cx + s * 0.2, cy + s * 0.35], [cx - s * 0.2, cy + s * 0.35], [cx - s * 0.3, cy + s * 0.05]], ink);
    } else if (kind === 'bolt') {
      p.poly([[cx + s * 0.1, cy - s * 0.6], [cx - s * 0.25, cy + s * 0.05], [cx, cy + s * 0.05], [cx - s * 0.1, cy + s * 0.6], [cx + s * 0.25, cy - s * 0.05], [cx, cy - s * 0.05]], ink);
    } else {
      p.disc(cx, cy - s * 0.1, s * 0.3, ink);
      p.rect(cx - s * 0.18, cy + s * 0.1, s * 0.36, s * 0.22, ink);
      p.disc(cx - s * 0.12, cy - s * 0.12, Math.max(0.6, s * 0.09), sign);
      p.disc(cx + s * 0.12, cy - s * 0.12, Math.max(0.6, s * 0.09), sign);
    }
  };

/** A vending machine's front: products behind glass, a lit sign, a slot and buttons. */
export const vendingFace =
  (c: RGB, flicker = 1): Painter =>
  (p, w, h, rng) => {
    p.rect(0, 0, w, h, darken(c, 0.15));
    const m = Math.max(1, R(w * 0.06));
    const gw = R(w * 0.66);
    // Lit sign at the top.
    p.rect(m, m, w - 2 * m, Math.max(2, R(h * 0.12)), lighten(c, 0.55 * flicker));
    p.rect(m + 1, m + Math.max(1, R(h * 0.04)), w - 2 * m - 2, 1, darken(c, 0.3));
    // Glass with shelves of products.
    const gy = m + R(h * 0.15);
    const gh = R(h * 0.62);
    p.rect(m, gy, gw - m, gh, [30 * flicker + 15, 40 * flicker + 15, 48 * flicker + 15]);
    const rows = Math.max(2, Math.min(5, Math.floor(gh / 5)));
    const cols = [rgbC(200, 40, 40), rgbC(40, 120, 210), rgbC(230, 190, 40), rgbC(60, 170, 70), rgbC(220, 120, 40)];
    for (let r = 0; r < rows; r++) {
      const y0 = gy + R((r * gh) / rows) + 1;
      const rh = Math.max(2, R(gh / rows) - 2);
      const col = cols[rng.int(0, cols.length - 1)];
      for (let x = m + 1; x + 1 < gw - 1; x += 3) p.rect(x, y0, 2, rh, x % 6 === (m + 1) % 6 ? col : darken(col, 0.25));
      p.rect(m, y0 + rh, gw - m, 1, [150, 150, 150]);
    }
    p.rect(m + 1, gy + 1, 1, gh - 2, [255, 255, 255], 60);
    // Buttons and the coin slot.
    const bx = gw + 1;
    for (let k = 0; k < 4; k++) p.rect(bx + 1, gy + 2 + k * 3, Math.max(1, w - bx - m - 2), 2, k === 1 ? [230, 200, 60] : [190, 190, 190]);
    p.rect(bx + 1, gy + 16, Math.max(1, R((w - bx - m) * 0.5)), 3, [20, 20, 20]);
    // The drop tray.
    p.rect(m, R(h * 0.82), gw - m, Math.max(2, R(h * 0.08)), [18, 18, 20]);
    bordered(c)(p, w, h, rng, 0);
  };

/** A server rack's front: units with lights that blink with t. */
export const serverFace =
  (c: RGB, t = 0): Painter =>
  (p, w, h, rng) => {
    p.rect(0, 0, w, h, [24, 26, 30]);
    const units = Math.max(4, Math.floor(h / 5));
    const uh = h / units;
    const phase = Math.floor(t * 64);
    for (let k = 0; k < units; k++) {
      const y = R(k * uh);
      const hh = Math.max(2, R(uh) - 1);
      const kind = rng.int(0, 3);
      p.rect(1, y + 1, w - 2, hh, kind === 0 ? [50, 54, 60] : [38, 40, 46]);
      p.rect(1, y + 1, w - 2, 1, [70, 74, 80]);
      // Drive bays / vents.
      if (kind === 1) for (let x = 3; x < w * 0.6; x += 3) p.rect(x, y + 2, 2, Math.max(1, hh - 2), [28, 28, 32]);
      // Lights.
      const n = Math.max(1, Math.floor(w * 0.25));
      for (let j = 0; j < n; j += 2) {
        const on = ((rng.int(0, 1000) + phase * (j + k + 1)) & 3) !== 0;
        const lc: RGB = j % 4 === 0 ? c : [80, 230, 90];
        p.set(w - 3 - j, y + 2, on ? lc : darken(lc, 0.75));
      }
    }
  };

/** A control panel: buttons, lamps that blink with t, a small screen and a gauge. */
export const controlsFace =
  (c: RGB, t = 0): Painter =>
  (p, w, h, rng) => {
    p.rect(0, 0, w, h, [62, 66, 70]);
    const cols: RGB[] = [
      [220, 40, 30],
      [40, 200, 60],
      [230, 200, 40],
      [60, 140, 230],
      [230, 120, 30],
    ];
    const phase = Math.floor(t * 64);
    // A screen on the left.
    const sw = R(w * 0.34);
    inset(p, 2, 2, sw, Math.max(4, R(h * 0.55)), screenFace(c, 'graph'), rng, t);
    // Buttons in rows.
    const bs = Math.max(1, R(Math.min(w, h) / 9));
    for (let y = 2; y + bs < h - 1; y += bs + 2)
      for (let x = sw + 4; x + bs < w - 1; x += bs + 2) {
        const col = cols[rng.int(0, cols.length - 1)];
        const on = ((rng.int(0, 999) + phase * ((x + y) % 5 + 1)) & 3) !== 1;
        p.rect(x, y, bs, bs, on ? col : darken(col, 0.6));
        if (bs > 1) p.set(x, y, lighten(col, 0.5));
      }
    // A dial under the screen.
    const gr = Math.max(1.5, Math.min(sw, h * 0.4) / 2.6);
    const gy = R(h * 0.6) + gr + 1;
    if (gy + gr < h) {
      p.disc(2 + sw / 2, gy, gr, [220, 220, 210]);
      p.line(2 + sw / 2, gy, 2 + sw / 2 + Math.cos(-2 + t * 6.283) * gr * 0.8, gy + Math.sin(-2 + t * 6.283) * gr * 0.8, [200, 30, 20]);
    }
  };

/** Paints a design into a w x h window of another painting at (x, y). */
export function inset(p: Paint, x: number, y: number, w: number, h: number, f: Painter, rng: Rng, t = 0): void {
  w = Math.max(1, R(w));
  h = Math.max(1, R(h));
  const sub = new Paint(blank(w, h));
  f(sub, w, h, rng, t);
  const d = sub.img.data;
  for (let j = 0; j < h; j++)
    for (let i = 0; i < w; i++) {
      const k = (j * w + i) * 4;
      if (d[k + 3] > 0) p.set(R(x) + i, R(y) + j, [d[k], d[k + 1], d[k + 2]], d[k + 3]);
    }
}

/** Book spines on a shelf. */
export const booksFace: Painter = (p, w, h, rng) => {
  p.rect(0, 0, w, h, [30, 22, 16]);
  const cols: RGB[] = [
    [120, 30, 30],
    [40, 60, 110],
    [50, 90, 50],
    [140, 110, 60],
    [90, 50, 90],
    [160, 140, 110],
  ];
  let x = 0;
  while (x < w) {
    const bw = rng.int(1, 3);
    const bh = R(h * rng.range(0.65, 1));
    const c = cols[rng.int(0, cols.length - 1)];
    p.rect(x, h - bh, bw, bh, c);
    if (bh > 4) p.rect(x, h - bh + 2, bw, 1, lighten(c, 0.4));
    x += bw + (rng.chance(0.15) ? 1 : 0);
  }
};

/** Tree rings on a cut log end. */
export const ringsFace: Painter = (p, w, h, rng) => {
  p.rect(0, 0, w, h, [120, 84, 50]);
  const cx = w / 2 + rng.range(-1, 1);
  const cy = h / 2 + rng.range(-1, 1);
  const r = Math.min(w, h) / 2;
  p.disc(cx, cy, r, [196, 152, 98]);
  for (let k = r - 2; k > 1; k -= 2) p.ring(cx, cy, k - 0.6, k, [150, 108, 64]);
  p.disc(cx, cy, Math.max(0.8, r * 0.08), [110, 74, 44]);
  p.ring(cx, cy, r - 1.5, r, [86, 60, 40]);
};

/** A keyboard's keys. */
export const keysFace: Painter = (p, w, h) => {
  p.rect(0, 0, w, h, [60, 58, 54]);
  const rows = Math.max(2, Math.min(5, Math.floor(h / 2)));
  const kh = Math.max(1, Math.floor((h - 1) / rows) - 1);
  for (let r = 0; r < rows; r++) {
    const y = 1 + r * (kh + 1);
    for (let x = 1 + (r % 2); x + 1 < w; x += 2) p.rect(x, y, 1, kh, [196, 192, 180]);
    if (r === rows - 1) p.rect(R(w * 0.3), y, R(w * 0.4), kh, [196, 192, 180]);
  }
};

/** Writing on paper (documents, notes). */
export const paperFace =
  (c: RGB = [232, 228, 210]): Painter =>
  (p, w, h, rng) => {
    p.rect(0, 0, w, h, c);
    for (let y = 2; y < h - 1; y += 2) p.rect(1, y, Math.max(1, R((w - 2) * rng.range(0.5, 1))), 1, [110, 110, 120]);
    if (w > 6) p.rect(w - 4, 1, 3, 3, [200, 40, 40]);
  };

/** Runes cut in stone or glowing. */
export const runesFace =
  (bg: RGB, ink: RGB): Painter =>
  (p, w, h, rng) => {
    p.rect(0, 0, w, h, bg);
    const s = Math.max(2, R(Math.min(w, h) / 5));
    for (let y = 1; y + s <= h - 1; y += s + 1)
      for (let x = 1; x + s <= w - 1; x += s + 1) {
        const k = rng.int(0, 4);
        if (k === 0) p.line(x, y, x + s - 1, y + s - 1, ink);
        if (k === 1) p.ring(x + s / 2, y + s / 2, s / 2 - 1, s / 2, ink);
        if (k === 2) (p.rect(x, y, 1, s, ink), p.rect(x, y, s, 1, ink));
        if (k === 3) (p.line(x, y + s - 1, x + s / 2, y, ink), p.line(x + s / 2, y, x + s - 1, y + s - 1, ink));
        if (k === 4) p.rect(x + R(s / 2), y, 1, s, ink);
      }
  };

/** Coloured cans or boxes on a shelf. */
export const goodsFace: Painter = (p, w, h, rng) => {
  p.rect(0, 0, w, h, [20, 18, 16]);
  let x = 0;
  const cols: RGB[] = [
    [180, 150, 90],
    [150, 60, 40],
    [80, 100, 130],
    [200, 190, 160],
    [90, 120, 70],
  ];
  while (x < w) {
    const bw = rng.int(2, 5);
    const bh = R(h * rng.range(0.4, 0.95));
    const c = cols[rng.int(0, cols.length - 1)];
    p.rect(x, h - bh, bw, bh, c);
    p.rect(x, h - bh, bw, 1, lighten(c, 0.35));
    p.rect(x + bw - 1, h - bh, 1, bh, darken(c, 0.3));
    x += bw + rng.int(0, 2);
  }
};

/** Louvred vents (lockers, generators). */
export const ventsFace =
  (c: RGB, rows = 4): Painter =>
  (p, w, h) => {
    p.rect(0, 0, w, h, c);
    const step = Math.max(2, R(h / (rows * 2)));
    for (let k = 0; k < rows; k++) {
      const y = R(h * 0.1) + k * step;
      if (y >= h) break;
      p.rect(R(w * 0.2), y, R(w * 0.6), 1, darken(c, 0.6));
    }
  };

/** A dial gauge. */
export const gaugeFace: Painter = (p, w, h, _rng, t) => {
  const r = Math.min(w, h) / 2;
  p.rect(0, 0, w, h, [40, 40, 40]);
  p.disc(w / 2, h / 2, r - 0.5, [230, 226, 210]);
  p.ring(w / 2, h / 2, r - 1.2, r - 0.5, [60, 60, 60]);
  const a = -2.4 + 0.8 * Math.sin(t * Math.PI * 2) + 1.6;
  p.line(w / 2, h / 2, w / 2 + Math.cos(a) * r * 0.75, h / 2 + Math.sin(a) * r * 0.75, [200, 30, 20]);
};

/** Battery label: a band with a charge meter. */
export const batteryFace =
  (c: RGB, charge = 0.75): Painter =>
  (p, w, h) => {
    p.rect(0, 0, w, h, c);
    p.rect(0, R(h * 0.1), w, Math.max(1, R(h * 0.08)), lighten(c, 0.5));
    const bars = 4;
    const bw = Math.max(1, R(w * 0.05));
    for (let k = 0; k < bars; k++) {
      const y = R(h * 0.75) - k * (Math.max(2, R(h * 0.12)) + 1);
      p.rect(R(w / 2 - bw * 2), y, bw * 4, Math.max(1, R(h * 0.1)), k / bars < charge ? [90, 230, 90] : [40, 60, 40]);
    }
  };

const rgbC = (r: number, g: number, b: number): RGB => [r, g, b];
