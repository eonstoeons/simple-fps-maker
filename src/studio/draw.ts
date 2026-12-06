/**
 * Pixel tools for the animation studio: lines, rectangles, ellipses and flood
 * fill on one layer's pixels (RGBA packed as 0xAABBGGRR, as Uint32Array sees a
 * canvas's bytes on every common computer).
 *
 * The approach follows cosprite's raster helpers (MIT, Copyright (c) 2026
 * cosprite contributors, https://github.com/gracelungu/cosprite, src/lib/draw.ts
 * at e0d82ce); this is a fresh implementation, not a copy.
 */

export type Point = [number, number];

/** Every pixel on a straight line (Bresenham), both ends included. */
export function linePoints(x0: number, y0: number, x1: number, y1: number): Point[] {
  const out: Point[] = [];
  const dx = Math.abs(x1 - x0);
  const dy = -Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1;
  const sy = y0 < y1 ? 1 : -1;
  let err = dx + dy;
  for (;;) {
    out.push([x0, y0]);
    if (x0 === x1 && y0 === y1) break;
    const e2 = 2 * err;
    if (e2 >= dy) {
      err += dy;
      x0 += sx;
    }
    if (e2 <= dx) {
      err += dx;
      y0 += sy;
    }
  }
  return out;
}

/** The outline (or the whole) of a rectangle between two corners. */
export function rectPoints(x0: number, y0: number, x1: number, y1: number, filled = false): Point[] {
  const out: Point[] = [];
  const [ax, bx] = [Math.min(x0, x1), Math.max(x0, x1)];
  const [ay, by] = [Math.min(y0, y1), Math.max(y0, y1)];
  for (let y = ay; y <= by; y++) for (let x = ax; x <= bx; x++) if (filled || y === ay || y === by || x === ax || x === bx) out.push([x, y]);
  return out;
}

/** The outline (or the whole) of the ellipse that fits in the box between two corners. */
export function ellipsePoints(x0: number, y0: number, x1: number, y1: number, filled = false): Point[] {
  const [ax, bx] = [Math.min(x0, x1), Math.max(x0, x1)];
  const [ay, by] = [Math.min(y0, y1), Math.max(y0, y1)];
  const rx = (bx - ax + 1) / 2;
  const ry = (by - ay + 1) / 2;
  const cx = ax + rx;
  const cy = ay + ry;
  const inside = (x: number, y: number) => {
    const u = (x + 0.5 - cx) / rx;
    const v = (y + 0.5 - cy) / ry;
    return u * u + v * v <= 1.0001;
  };
  const out: Point[] = [];
  for (let y = ay; y <= by; y++)
    for (let x = ax; x <= bx; x++) {
      if (!inside(x, y)) continue;
      if (filled || !inside(x - 1, y) || !inside(x + 1, y) || !inside(x, y - 1) || !inside(x, y + 1)) out.push([x, y]);
    }
  if (!out.length) out.push([ax, ay]);
  return out;
}

/** Fill the area of one colour that touches (x, y) (4-way) with `color`. Returns how many pixels changed. */
export function floodFill(px: Uint32Array, w: number, h: number, x: number, y: number, color: number): number {
  if (x < 0 || y < 0 || x >= w || y >= h) return 0;
  const target = px[y * w + x];
  if (target === color) return 0;
  const stack = [x, y];
  let n = 0;
  while (stack.length) {
    const cy = stack.pop()!;
    const cx = stack.pop()!;
    if (cx < 0 || cy < 0 || cx >= w || cy >= h) continue;
    const i = cy * w + cx;
    if (px[i] !== target) continue;
    px[i] = color;
    n++;
    stack.push(cx + 1, cy, cx - 1, cy, cx, cy + 1, cx, cy - 1);
  }
  return n;
}

/** '#rrggbb' or '#rrggbbaa' (or '' for see-through) to a packed pixel. */
export function packColor(c: string): number {
  if (!c || c === 'transparent') return 0;
  const m = /^#?([0-9a-f]{6})([0-9a-f]{2})?$/i.exec(c.trim());
  if (!m) throw new Error(`Not a colour: "${c}". Use "#rrggbb", "#rrggbbaa" or "" for see-through.`);
  const r = parseInt(m[1].slice(0, 2), 16);
  const g = parseInt(m[1].slice(2, 4), 16);
  const b = parseInt(m[1].slice(4, 6), 16);
  const a = m[2] ? parseInt(m[2], 16) : 255;
  return ((a << 24) | (b << 16) | (g << 8) | r) >>> 0;
}

/** A packed pixel to '#rrggbb' ('' when fully see-through). */
export function unpackColor(p: number): string {
  if (!(p >>> 24)) return '';
  const hex = (v: number) => v.toString(16).padStart(2, '0');
  return `#${hex(p & 255)}${hex((p >>> 8) & 255)}${hex((p >>> 16) & 255)}`;
}

/** Draw `src` over `dst` (both packed), with the layer's opacity 0 to 1. */
export function blend(dst: number, src: number, opacity: number): number {
  const sa = ((src >>> 24) / 255) * opacity;
  if (sa <= 0) return dst;
  const da = (dst >>> 24) / 255;
  if (sa >= 1 || da === 0) return ((Math.round(sa * 255) << 24) | (src & 0xffffff)) >>> 0;
  const oa = sa + da * (1 - sa);
  const ch = (s: number) => Math.round((((src >>> s) & 255) * sa + ((dst >>> s) & 255) * da * (1 - sa)) / oa) & 255;
  return ((Math.round(oa * 255) << 24) | (ch(16) << 16) | (ch(8) << 8) | ch(0)) >>> 0;
}
