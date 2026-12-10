/**
 * Built-in HUD graphics: crosshairs and reticles (several styles by variation), health and armour bars, an ammo
 * counter, buttons, sliders, panels, a waypoint marker, a damage arc, icons (gear, speaker, radio, waveform,
 * weapon), a portrait frame, and two full-screen overlays (vignette and static).
 */
import { registerBuiltIn, type BuiltInRequest, type BuiltInResult } from '../generate';
import { blank } from '../image';
import { clamp, darken, hash2, lighten, Mask, mix, mul, Paint, polish, startJob, type Job, type RGB } from './font';

export const HUD_HINTS = [
  'crosshair',
  'reticle',
  'bar',
  'counter',
  'button',
  'slider',
  'panel',
  'marker',
  'damage-arc',
  'gear',
  'speaker',
  'radio',
  'wave',
  'frame',
  'vignette',
  'static',
  'icon',
] as const;
const ALIASES: Record<string, string> = {
  overlay: 'vignette',
  arc: 'damage-arc',
  damage: 'damage-arc',
  health: 'bar',
  armour: 'bar',
  armor: 'bar',
  ammo: 'counter',
  waypoint: 'marker',
  portrait: 'frame',
  'weapon-icon': 'icon',
  dialogue: 'panel',
  menu: 'panel',
};
const TAU = Math.PI * 2;

type Draw = (p: Paint, j: Job) => void;

const ACCENTS: RGB[] = [
  [120, 255, 90],
  [250, 250, 250],
  [255, 70, 60],
  [70, 230, 255],
  [255, 220, 70],
];
const accentOf = (j: Job): RGB => {
  if (j.tint) return j.tint;
  return ACCENTS[j.r.variation % ACCENTS.length];
};
const uppers = (words: string): string => (words.match(/\b[A-Z][A-Z0-9'-]+\b/g) ?? []).join(' ');
const STEEL: RGB = [112, 120, 136];

/** Run a drawing twice: once as a 1 px dark shadow, then for real. */
const shadowed = (p: Paint, col: RGB, draw: (c: RGB, o: number) => void): void => {
  draw([8, 8, 10], 1);
  draw(col, 0);
  void p;
};

const crosshair: Draw = (p, j) => {
  const s = j.s;
  const text = j.words.toLowerCase();
  const names = ['cross', 'dot', 'circle', 'chevron', 'tee'];
  const named = names.find((n) => new RegExp(`\\b${n}\\b`).test(text)) ?? (/t-?shape/.test(text) ? 'tee' : '');
  const style = named || names[j.r.variation % names.length];
  const col = accentOf(j);
  const th = Math.max(1, Math.round(s / 32));
  const c = s / 2;
  const gap = s * 0.08;
  const arm = s * 0.2;
  shadowed(p, col, (cc, o) => {
    const x = c + o;
    const y = c + o;
    if (style === 'cross' || style === 'tee') {
      p.rect(x - gap - arm, y - th / 2, arm, th, cc);
      p.rect(x + gap, y - th / 2, arm, th, cc);
      if (style === 'cross') p.rect(x - th / 2, y - gap - arm, th, arm, cc);
      p.rect(x - th / 2, y + gap, th, arm, cc);
      p.rect(x - th / 2, y - th / 2, th, th, cc);
    } else if (style === 'dot') {
      p.disc(x, y, Math.max(1.5, s * 0.05), cc);
    } else if (style === 'circle') {
      p.ring(x, y, s * 0.22 - th, s * 0.22, cc);
      p.disc(x, y, Math.max(1, th), cc);
      for (const [dx, dy] of [
        [0, -1],
        [1, 0],
        [0, 1],
        [-1, 0],
      ])
        p.line(x + dx * s * 0.22, y + dy * s * 0.22, x + dx * s * 0.32, y + dy * s * 0.32, cc, th);
    } else {
      p.line(x - arm, y + arm * 0.7, x, y - arm * 0.2, cc, th + 1);
      p.line(x + arm, y + arm * 0.7, x, y - arm * 0.2, cc, th + 1);
      p.disc(x, y + arm * 0.25, Math.max(1, th), cc);
    }
  });
};

const reticle: Draw = (p, j) => {
  const s = j.s;
  const text = j.words.toLowerCase();
  const style = /sniper|scope|mil/.test(text) ? 3 : /holo|ring/.test(text) ? 1 : /chevron/.test(text) ? 2 : /dot/.test(text) ? 0 : j.r.variation % 4;
  const red: RGB = j.tint ?? [255, 50, 40];
  const c = s / 2;
  const th = Math.max(1, Math.round(s / 40));
  if (style === 0) {
    p.disc(c, c, s * 0.1, red, 70);
    p.disc(c, c, Math.max(2, s * 0.07), red);
    p.set(c - 1, c - 1, lighten(red, 0.6));
    p.ring(c, c, s * 0.3 - th, s * 0.3, mul(red, 0.8));
  } else if (style === 1) {
    p.ring(c, c, s * 0.3 - th, s * 0.3, red);
    p.ring(c, c, s * 0.3 + th, s * 0.3 + th * 2, red, 90);
    p.disc(c, c, Math.max(1, s * 0.03), red);
    for (let k = 0; k < 4; k++) {
      const a = (k * Math.PI) / 2;
      p.line(c + Math.cos(a) * s * 0.3, c + Math.sin(a) * s * 0.3, c + Math.cos(a) * s * 0.4, c + Math.sin(a) * s * 0.4, red, th);
    }
  } else if (style === 2) {
    p.line(c - s * 0.24, c + s * 0.1, c, c - s * 0.12, red, th + 1);
    p.line(c + s * 0.24, c + s * 0.1, c, c - s * 0.12, red, th + 1);
    p.disc(c, c + s * 0.1, Math.max(1, s * 0.03), red);
  } else {
    const dark: RGB = [10, 10, 12];
    const R = s * 0.44;
    p.ring(c, c, R - s * 0.07, R, dark);
    p.ring(c, c, R - s * 0.08, R - s * 0.07, [70, 76, 86]);
    const gap = s * 0.05;
    p.rect(c - R + s * 0.07, c - th / 2, R - s * 0.07 - gap, th, dark);
    p.rect(c + gap, c - th / 2, R - s * 0.07 - gap, th, dark);
    p.rect(c - th / 2, c - R + s * 0.07, th, R - s * 0.07 - gap, dark);
    p.rect(c - th / 2, c + gap, th, R - s * 0.07 - gap, dark);
    // Thick posts near the rim, mil-dots between.
    p.rect(c - R + s * 0.07, c - th, s * 0.07, th * 2 + 1, dark);
    p.rect(c + R - s * 0.14, c - th, s * 0.07, th * 2 + 1, dark);
    p.rect(c - th, c - R + s * 0.07, th * 2 + 1, s * 0.07, dark);
    for (let k = 1; k <= 4; k++) {
      const d = gap + k * s * 0.05;
      for (const [dx, dy] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ])
        p.disc(c + dx * d, c + dy * d, Math.max(0.8, s * 0.014), dark);
    }
    p.set(c, c, red);
  }
};

const bar: Draw = (p, j) => {
  const s = j.s;
  const text = `${j.words} ${j.r.item.name}`.toLowerCase();
  const armour = /armou?r|shield/.test(text);
  const fillCol: RGB = j.tint ?? (armour ? [70, 140, 240] : [214, 44, 40]);
  const x0 = Math.round(s * 0.06);
  const w = Math.round(s * 0.88);
  const h = Math.round(s * 0.3);
  const y0 = Math.round((s - h) / 2);
  const t = Math.max(1, Math.round(s / 40));
  p.bevel(x0, y0, w, h, [74, 80, 92], t);
  const iw = Math.round(h * 0.9);
  p.bevel(x0 + t + 1, y0 + t + 1, iw - t, h - 2 * t - 2, [30, 32, 38], t, true);
  const ix = x0 + t + 1 + (iw - t) / 2;
  const iy = y0 + h / 2;
  const ic: RGB = lighten(fillCol, 0.2);
  if (armour)
    p.poly(
      [
        [ix - h * 0.22, iy - h * 0.25],
        [ix + h * 0.22, iy - h * 0.25],
        [ix + h * 0.2, iy + h * 0.05],
        [ix, iy + h * 0.28],
        [ix - h * 0.2, iy + h * 0.05],
      ],
      ic,
    );
  else {
    p.rect(ix - h * 0.07, iy - h * 0.24, h * 0.14, h * 0.48, ic);
    p.rect(ix - h * 0.24, iy - h * 0.07, h * 0.48, h * 0.14, ic);
  }
  const tx = x0 + iw + t * 3;
  const tw = x0 + w - t * 2 - tx;
  const th = h - 2 * t - 4;
  p.bevel(tx, y0 + t + 2, tw, th, [16, 16, 20], t, true);
  const pct = 0.4 + 0.5 * hash2(j.r.variation, 3, j.seed);
  const fw = Math.round((tw - 2 * t) * pct);
  p.rect(tx + t, y0 + t + 2 + t, fw, th - 2 * t, fillCol);
  p.rect(tx + t, y0 + t + 2 + t, fw, Math.max(1, Math.round((th - 2 * t) * 0.3)), lighten(fillCol, 0.35));
  p.rect(tx + t, y0 + t + 2 + th - 2 * t - 1 + 0, fw, 1, darken(fillCol, 0.4));
  for (let k = 1; k < 10; k++) p.rect(tx + t + ((tw - 2 * t) * k) / 10, y0 + t + 2 + t, 1, th - 2 * t, [10, 10, 14], 70);
};

const counter: Draw = (p, j) => {
  const s = j.s;
  const x0 = Math.round(s * 0.06);
  const w = Math.round(s * 0.88);
  const h = Math.round(s * 0.52);
  const y0 = Math.round((s - h) / 2);
  const t = Math.max(1, Math.round(s / 40));
  p.bevel(x0, y0, w, h, [70, 74, 84], t);
  p.bevel(x0 + t * 2, y0 + t * 2, w - t * 4, h - t * 4, [14, 12, 10], t, true);
  const amber: RGB = j.tint ?? [255, 176, 40];
  const label = uppers(j.words).split(' ')[0] || 'AMMO';
  const sc = Math.max(1, Math.floor(s / 64));
  p.text(label, x0 + t * 4, y0 + t * 4, sc, mul(amber, 0.75));
  const num = String(j.rng.int(12, 199)).padStart(3, '0');
  const reserve = `/${j.rng.int(60, 240)}`;
  const iw = w - t * 8;
  const showReserve = s >= 96;
  const room = showReserve ? iw - (reserve.length * 6 * sc + 4) : iw;
  const scale = Math.max(1, Math.min(Math.floor((h - t * 8 - 9 * sc) / 7), Math.floor(room / 17)));
  p.text(num, x0 + t * 4, y0 + h - t * 4 - 7 * scale, scale, amber, mul(amber, 0.25));
  if (showReserve) p.text(reserve, x0 + w - t * 4 - reserve.length * 6 * sc, y0 + h - t * 4 - 7 * sc, sc, mul(amber, 0.7));
};

const button: Draw = (p, j) => {
  const s = j.s;
  const cols: RGB[] = [
    [96, 104, 120],
    [176, 48, 44],
    [52, 140, 70],
    [56, 100, 190],
  ];
  const base = j.tint ?? cols[j.r.variation % cols.length];
  const pressed = j.r.variation % 2 === 1;
  const w = Math.round(s * 0.86);
  const h = Math.round(s * 0.42);
  const x0 = Math.round((s - w) / 2);
  const y0 = Math.round((s - h) / 2);
  const t = Math.max(1, Math.round(s / 32));
  p.rect(x0 + 1, y0 + 2, w, h, [8, 8, 10]);
  p.bevel(x0, y0, w, h, pressed ? darken(base, 0.2) : base, t, pressed);
  if (!pressed) p.rect(x0 + t, y0 + t, w - 2 * t, Math.max(1, Math.floor(h * 0.18)), lighten(base, 0.18));
  const labels = ['OK', 'START', 'FIRE', 'MENU', 'BACK', 'NEXT'];
  const label = uppers(j.words) || labels[(j.rng.int(0, 5) + j.r.variation) % labels.length];
  const off = pressed ? 1 : 0;
  p.textBox(label, x0 + t * 2 + off, y0 + t * 2 + off, w - t * 4, h - t * 4, [246, 246, 250], { maxScale: 3, shadow: darken(base, 0.6) });
};

const slider: Draw = (p, j) => {
  const s = j.s;
  const accent = j.tint ?? ACCENTS[(j.r.variation + 3) % ACCENTS.length];
  const x0 = Math.round(s * 0.08);
  const w = Math.round(s * 0.84);
  const th = Math.max(3, Math.round(s * 0.12));
  const cy = Math.round(s * 0.46);
  const t = Math.max(1, Math.round(s / 48));
  p.bevel(x0, cy - th / 2, w, th, [20, 22, 28], t, true);
  const pct = 0.25 + 0.55 * hash2(j.r.variation, 9, j.seed);
  p.rect(x0 + t, cy - th / 2 + t, (w - 2 * t) * pct, th - 2 * t, accent);
  p.rect(x0 + t, cy - th / 2 + t, (w - 2 * t) * pct, Math.max(1, (th - 2 * t) / 3), lighten(accent, 0.4));
  for (let k = 0; k <= 10; k++) p.rect(x0 + ((w - 1) * k) / 10, cy + th / 2 + 2, 1, k % 5 === 0 ? s * 0.07 : s * 0.04, [170, 176, 190]);
  const kx = x0 + (w - 2 * t) * pct;
  const kw = Math.max(5, Math.round(s * 0.11));
  const kh = Math.round(s * 0.3);
  p.bevel(kx - kw / 2, cy - kh / 2, kw, kh, [150, 156, 172], t);
  p.rect(kx - 0.5, cy - kh / 2 + t + 1, 1, kh - 2 * t - 2, [60, 64, 76]);
};

const panel: Draw = (p, j) => {
  const s = j.s;
  const accent = j.tint ?? [70, 140, 220];
  const x0 = Math.round(s * 0.06);
  const w = Math.round(s * 0.88);
  const y0 = Math.round(s * 0.1);
  const h = Math.round(s * 0.8);
  const t = Math.max(1, Math.round(s / 32));
  p.bevel(x0, y0, w, h, [78, 84, 98], t);
  p.rect(x0 + t, y0 + t, w - 2 * t, h - 2 * t, [22, 26, 36]);
  const bh = Math.round(s * 0.17);
  p.rect(x0 + t, y0 + t, w - 2 * t, bh, accent);
  p.rect(x0 + t, y0 + t, w - 2 * t, Math.max(1, Math.round(bh * 0.25)), lighten(accent, 0.3));
  const titles = ['MENU', 'PAUSED', 'STATUS', 'OPTIONS'];
  const title = uppers(j.words) || titles[(j.rng.int(0, 3) + j.r.variation) % titles.length];
  p.textBox(title, x0 + t * 3, y0 + t, w - t * 6, bh, [250, 250, 255], { maxScale: 2, shadow: darken(accent, 0.6) });
  const rows = 4;
  for (let k = 0; k < rows; k++) {
    const yy = y0 + t + bh + Math.round(s * 0.05) + k * Math.round(s * 0.1);
    if (yy + 3 > y0 + h - t) break;
    const ww = (w - t * 8) * (0.45 + 0.5 * hash2(k, j.r.variation, j.seed));
    p.rect(x0 + t * 4, yy, ww, Math.max(2, Math.round(s * 0.03)), k === 0 ? accent : [70, 78, 96]);
  }
  for (const [rx, ry] of [
    [x0 + t + 1, y0 + h - t - 3],
    [x0 + w - t - 3, y0 + h - t - 3],
  ])
    p.rect(rx, ry, 2, 2, lighten(STEEL, 0.3));
};

const marker: Draw = (p, j) => {
  const s = j.s;
  const col = j.tint ?? ACCENTS[(j.r.variation + 4) % ACCENTS.length];
  const cx = s / 2;
  const cy = s * 0.46;
  const r = s * 0.36;
  const dia = (R: number, c: RGB, ox = 0, oy = 0) =>
    p.poly(
      [
        [cx + ox, cy - R + oy],
        [cx + R * 0.78 + ox, cy + oy],
        [cx + ox, cy + R + oy],
        [cx - R * 0.78 + ox, cy + oy],
      ],
      c,
    );
  dia(r, [8, 8, 10], 1, 1);
  dia(r, darken(col, 0.45));
  dia(r * 0.84, col);
  dia(r * 0.66, mul(col, 0.75));
  p.poly(
    [
      [cx, cy - r * 0.84],
      [cx - r * 0.65, cy - r * 0.1],
      [cx - r * 0.5, cy - r * 0.1],
      [cx, cy - r * 0.6],
    ],
    lighten(col, 0.5),
  );
  const sc = Math.max(1, Math.floor(s / 40));
  p.text('!', cx - 2.5 * sc, cy - 3.5 * sc, sc, [250, 250, 250], darken(col, 0.7));
  p.poly(
    [
      [cx - s * 0.06, s * 0.87],
      [cx + s * 0.06, s * 0.87],
      [cx, s * 0.94],
    ],
    col,
  );
};

const damageArc: Draw = (p, j) => {
  const s = j.s;
  const dir = (j.rng.int(0, 7) * TAU) / 8 - Math.PI / 2;
  const half = j.rng.range(0.55, 0.8);
  const c = s / 2;
  const R1 = s * 0.47;
  const R0 = s * 0.2;
  const base: RGB = j.tint ?? [220, 30, 30];
  for (let y = 0; y < p.h; y++)
    for (let x = 0; x < p.w; x++) {
      const dx = x + 0.5 - c;
      const dy = y + 0.5 - c;
      const d = Math.hypot(dx, dy);
      if (d < R0 || d > R1) continue;
      let da = Math.atan2(dy, dx) - dir;
      da = Math.atan2(Math.sin(da), Math.cos(da));
      const edge = 1 - Math.abs(da) / half;
      if (edge <= 0) continue;
      const u = (d - R0) / (R1 - R0);
      if (u < (1 - edge) * 0.7) continue;
      p.set(x, y, u > 0.78 ? lighten(base, 0.15) : u > 0.4 ? base : darken(base, 0.35));
    }
};

const gear: Draw = (p, j) => {
  const s = j.s;
  const m = new Mask(p.w, p.h);
  const c = s / 2;
  const teeth = j.rng.int(7, 10);
  m.disc(c, c, s * 0.3, 1);
  for (let k = 0; k < teeth; k++) {
    const a = (k / teeth) * TAU;
    const hw = (TAU / teeth) * 0.2;
    const r0 = s * 0.26;
    const r1 = s * 0.42;
    m.poly([
      [c + Math.cos(a - hw * 1.2) * r0, c + Math.sin(a - hw * 1.2) * r0],
      [c + Math.cos(a - hw * 0.8) * r1, c + Math.sin(a - hw * 0.8) * r1],
      [c + Math.cos(a + hw * 0.8) * r1, c + Math.sin(a + hw * 0.8) * r1],
      [c + Math.cos(a + hw * 1.2) * r0, c + Math.sin(a + hw * 1.2) * r0],
    ]);
  }
  m.disc(c, c, s * 0.12, 0);
  const base = j.tint ?? STEEL;
  m.paint(p, [darken(base, 0.55), darken(base, 0.25), base, lighten(base, 0.35)], 3);
  p.ring(c, c, s * 0.12, s * 0.12 + 1.2, darken(base, 0.6));
};

const speaker: Draw = (p, j) => {
  const s = j.s;
  const col = j.tint ?? [226, 230, 240];
  const th = Math.max(1, Math.round(s / 24));
  shadowed(p, col, (c, o) => {
    p.rect(s * 0.12 + o, s * 0.38 + o, s * 0.16, s * 0.24, c);
    p.poly(
      [
        [s * 0.28 + o, s * 0.38 + o],
        [s * 0.52 + o, s * 0.2 + o],
        [s * 0.52 + o, s * 0.8 + o],
        [s * 0.28 + o, s * 0.62 + o],
      ],
      c,
    );
    for (let k = 1; k <= 3; k++) {
      const R = s * (0.12 + 0.1 * k);
      for (let a = -0.7; a <= 0.7; a += 0.03) p.rect(s * 0.54 + Math.cos(a) * R + o, s * 0.5 + Math.sin(a) * R + o, th, th, c);
    }
  });
};

const radio: Draw = (p, j) => {
  const s = j.s;
  const body: RGB = j.tint ?? [92, 108, 80];
  const t = Math.max(1, Math.round(s / 40));
  p.line(s * 0.74, s * 0.34, s * 0.88, s * 0.08, [60, 62, 70], t);
  p.disc(s * 0.88, s * 0.08, t + 0.5, [200, 60, 50]);
  p.rect(s * 0.1 + 1, s * 0.36 + 2, s * 0.8, s * 0.46, [8, 8, 10]);
  p.bevel(s * 0.1, s * 0.34, s * 0.8, s * 0.46, body, t);
  for (let k = 0; k < 6; k++) p.rect(s * 0.16, s * 0.42 + k * s * 0.05, s * 0.3, Math.max(1, s * 0.02), darken(body, 0.55));
  p.bevel(s * 0.52, s * 0.4, s * 0.3, s * 0.1, [20, 40, 24], t, true);
  p.rect(s * 0.54, s * 0.43, s * 0.14, Math.max(1, s * 0.03), [90, 255, 120]);
  p.disc(s * 0.6, s * 0.64, s * 0.07, [40, 42, 48]);
  p.disc(s * 0.6 - 1, s * 0.64 - 1, s * 0.05, [150, 156, 168]);
  p.line(s * 0.6, s * 0.64, s * 0.64, s * 0.6, [30, 30, 34]);
  p.disc(s * 0.76, s * 0.64, s * 0.04, [40, 42, 48]);
  p.disc(s * 0.76 - 1, s * 0.64 - 1, s * 0.025, [200, 200, 210]);
};

const wave: Draw = (p, j) => {
  const s = j.s;
  const col = j.tint ?? ACCENTS[(j.r.variation + 3) % ACCENTS.length];
  const x0 = Math.round(s * 0.06);
  const x1 = Math.round(s * 0.94);
  const step = Math.max(2, Math.round(s / 24));
  const f1 = j.rng.range(2, 5);
  const f2 = j.rng.range(6, 11);
  const ph = j.rng.range(0, TAU);
  const cy = s / 2;
  for (let x = x0; x < x1; x += step) {
    const u = (x - x0) / (x1 - x0);
    const env = Math.sin(u * Math.PI) ** 0.8;
    const v = (0.5 + 0.5 * Math.sin(u * TAU * f1 + ph)) * (0.55 + 0.45 * Math.sin(u * TAU * f2)) * env;
    const hh = Math.max(1, s * 0.4 * v);
    p.rect(x, cy - hh, step - 1, hh * 2, darken(col, 0.4));
    p.rect(x, cy - hh, step - 1, hh, col);
    p.rect(x, cy - hh, step - 1, 1, lighten(col, 0.5));
  }
  p.rect(x0, cy, x1 - x0, 1, lighten(col, 0.2));
};

const frame: Draw = (p, j) => {
  const s = j.s;
  const metal: RGB = j.tint ?? (j.r.variation % 2 ? [150, 118, 54] : [110, 118, 132]);
  const x0 = Math.round(s * 0.06);
  const w = Math.round(s * 0.88);
  const t = Math.max(2, Math.round(s * 0.08));
  p.bevel(x0, x0, w, w, metal, 1);
  p.bevel(x0 + 1, x0 + 1, w - 2, w - 2, darken(metal, 0.12), 1);
  p.bevel(x0 + t, x0 + t, w - 2 * t, w - 2 * t, [24, 28, 38], 1, true);
  const ix = x0 + t + 1;
  const iw = w - 2 * t - 2;
  for (let y = 0; y < iw; y++) p.rect(ix, ix + y, iw, 1, mix([38, 46, 64], [18, 22, 32], y / iw));
  const c = s / 2;
  p.ellipse(c, s * 0.84, iw * 0.34, iw * 0.22, [74, 82, 104]);
  p.rect(c - iw * 0.07, s * 0.55, iw * 0.14, iw * 0.12, [96, 104, 126]);
  p.disc(c, s * 0.44, iw * 0.17, [110, 120, 144]);
  p.disc(c - iw * 0.05, s * 0.41, iw * 0.07, [140, 150, 174]);
  // Clip what stuck out of the glass.
  p.rect(x0 + t, x0 + w - t, w - 2 * t, t, metal);
  p.rect(x0 + t, x0 + w - t, w - 2 * t, 1, darken(metal, 0.4));
  for (const [rx, ry] of [
    [x0 + 2, x0 + 2],
    [x0 + w - 4, x0 + 2],
    [x0 + 2, x0 + w - 4],
    [x0 + w - 4, x0 + w - 4],
  ])
    p.rect(rx, ry, 2, 2, lighten(metal, 0.5));
};

const vignette: Draw = (p, j) => {
  const s = j.s;
  const text = j.words.toLowerCase();
  const col: RGB = /red|blood|damage|hurt/.test(text)
    ? [90, 0, 0]
    : (j.tint ??
      j.rng.pick<RGB>([
        [0, 0, 0],
        [0, 0, 0],
        [6, 10, 30],
        [20, 8, 0],
      ]));
  const inner = j.rng.range(0.38, 0.55);
  const squash = j.rng.range(0.9, 1.1);
  const c = s / 2;
  const steps = 8;
  for (let y = 0; y < p.h; y++)
    for (let x = 0; x < p.w; x++) {
      const d = Math.hypot((x + 0.5 - c) * squash, (y + 0.5 - c) / squash) / (c * Math.SQRT2);
      const a = clamp((d - inner) / (1 - inner), 0, 1);
      const q = Math.round(a * steps) / steps;
      if (q > 0) p.set(x, y, col, 235 * q ** 1.2);
    }
};

const staticNoise: Draw = (p, j) => {
  const s = j.s;
  const bands = Array.from({ length: 3 }, () => ({ y: j.rng.int(0, p.h - 1), h: j.rng.int(2, Math.max(3, Math.round(s / 10))), off: j.rng.int(2, 20) }));
  for (let y = 0; y < p.h; y++) {
    let off = 0;
    let boost = 1;
    for (const b of bands) if (y >= b.y && y < b.y + b.h) ((off = b.off), (boost = 1.5));
    for (let x = 0; x < p.w; x++) {
      const n = hash2(x + off, y, j.seed);
      if (n < 0.4) continue;
      const v = Math.floor(n * 4) * 50 + 70;
      const a = ((y % 2 ? 0.55 : 0.9) * (0.35 + n * 0.65) * boost * 255) | 0;
      p.set(x, y, [v, v, v + (hash2(x, y, j.seed + 3) > 0.9 ? 30 : 0)], clamp(a, 0, 255));
    }
  }
};

const icon: Draw = (p, j) => {
  const s = j.s;
  const text = `${j.words} ${j.r.item.name}`.toLowerCase();
  const kind = /shotgun/.test(text) ? 1 : /rifle|smg|gun$/.test(text) && !/pistol/.test(text) ? 2 : /pistol|handgun/.test(text) ? 0 : j.r.variation % 3;
  const metal: RGB = j.tint ?? [118, 126, 142];
  const dark: RGB = [44, 42, 46];
  const wood: RGB = [112, 70, 38];
  const part = (x: number, y: number, w: number, h: number, c: RGB) => p.bevel(s * x, s * y, Math.max(2, s * w), Math.max(2, s * h), c, 1);
  const poly = (pts: [number, number][], c: RGB) =>
    p.poly(
      pts.map(([x, y]) => [x * s, y * s] as [number, number]),
      c,
    );
  if (kind === 0) {
    part(0.16, 0.3, 0.68, 0.15, metal);
    p.rect(s * 0.18, s * 0.31, s * 0.64, 1, lighten(metal, 0.5));
    part(0.76, 0.33, 0.1, 0.09, darken(metal, 0.3));
    poly(
      [
        [0.3, 0.45],
        [0.5, 0.45],
        [0.44, 0.78],
        [0.26, 0.78],
      ],
      dark,
    );
    p.line(s * 0.3, s * 0.52, s * 0.28, s * 0.74, lighten(dark, 0.3));
    p.ring(s * 0.54, s * 0.52, s * 0.05, s * 0.07, darken(metal, 0.3));
    part(0.2, 0.26, 0.05, 0.05, darken(metal, 0.2));
    part(0.78, 0.26, 0.04, 0.05, darken(metal, 0.2));
  } else if (kind === 1) {
    part(0.08, 0.36, 0.8, 0.07, metal);
    part(0.3, 0.46, 0.32, 0.07, darken(metal, 0.15));
    part(0.46, 0.33, 0.2, 0.17, darken(metal, 0.25));
    poly(
      [
        [0.06, 0.4],
        [0.3, 0.4],
        [0.3, 0.5],
        [0.1, 0.66],
        [0.04, 0.6],
      ],
      wood,
    );
    p.line(s * 0.08, s * 0.44, s * 0.28, s * 0.43, lighten(wood, 0.4));
    part(0.84, 0.32, 0.03, 0.03, [230, 230, 230]);
  } else {
    part(0.34, 0.34, 0.5, 0.1, metal);
    part(0.78, 0.37, 0.16, 0.04, darken(metal, 0.2));
    part(0.4, 0.28, 0.14, 0.07, darken(metal, 0.3));
    poly(
      [
        [0.06, 0.34],
        [0.34, 0.34],
        [0.34, 0.5],
        [0.12, 0.6],
        [0.04, 0.5],
      ],
      wood,
    );
    poly(
      [
        [0.5, 0.44],
        [0.62, 0.44],
        [0.6, 0.7],
        [0.5, 0.7],
      ],
      dark,
    );
    poly(
      [
        [0.38, 0.44],
        [0.46, 0.44],
        [0.42, 0.62],
      ],
      dark,
    );
    p.rect(s * 0.36, s * 0.35, s * 0.46, 1, lighten(metal, 0.45));
  }
};

const DRAWS: Record<string, Draw> = {
  crosshair,
  reticle,
  bar,
  counter,
  button,
  slider,
  panel,
  marker,
  'damage-arc': damageArc,
  gear,
  speaker,
  radio,
  wave,
  frame,
  vignette,
  static: staticNoise,
  icon,
};

export function hudBuiltIn(r: BuiltInRequest): BuiltInResult {
  const j = startJob(r, HUD_HINTS, 'icon', ALIASES);
  const img = blank(j.w, j.h);
  DRAWS[j.hint](new Paint(img), j);
  const overlay = j.hint === 'vignette' || j.hint === 'static';
  return { frames: polish([img], r, overlay ? 'overlay' : 'ui'), notes: [`A ${j.hint.replace('-', ' ')} HUD graphic, drawn on this computer.`] };
}

registerBuiltIn('hud', hudBuiltIn);
