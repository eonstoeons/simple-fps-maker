/**
 * A map's structural signature, to keep maps made one after another from repeating (a run, an endless run, a
 * campaign): its footprint (where the walkable ground is, on an 8 × 8 grid over its outline) and its gestalt (how
 * hollow the middle is, how full the outline, loops, how chain-like the rooms are, dead ends, rooms on the rim, the
 * outline's proportions), with the room count, the rooms' links and sizes. Two maps whose signatures are alike read
 * as the same layout in new clothes, whatever their theme.
 */
import type { Floor } from '../types';
import type { Plan } from './plan';

export interface LayoutSignature {
  bits: number[];
  gestalt: { hollow: number; fill: number; loops: number; chain: number; leaves: number; rim: number; box: number };
  rooms: number;
  degrees: Record<string, number>;
  sizes: Record<string, number>;
}

const G = 8;
const r2 = (v: number) => Math.round(v * 100) / 100;

/** The signature of a built map (its ground floor and the plan it was made from). */
export function layoutSignature(f: Floor, plan: Plan): LayoutSignature {
  const W = f.width;
  const walk = (x: number, y: number) => f.cells[y * W + x]?.kind === 'floor';
  let x0 = W;
  let y0 = f.height;
  let x1 = -1;
  let y1 = -1;
  let n = 0;
  for (let y = 0; y < f.height; y++)
    for (let x = 0; x < W; x++)
      if (walk(x, y)) {
        n++;
        x0 = Math.min(x0, x);
        y0 = Math.min(y0, y);
        x1 = Math.max(x1, x);
        y1 = Math.max(y1, y);
      }
  const bw = Math.max(1, x1 - x0 + 1);
  const bh = Math.max(1, y1 - y0 + 1);
  const occ = new Array(G * G).fill(0);
  const tot = new Array(G * G).fill(0);
  let mid = 0;
  let midTot = 0;
  for (let y = y0; y <= y1; y++)
    for (let x = x0; x <= x1; x++) {
      const fx = (x - x0) / bw;
      const fy = (y - y0) / bh;
      const k = Math.min(G - 1, Math.floor(fy * G)) * G + Math.min(G - 1, Math.floor(fx * G));
      tot[k]++;
      // Grown by a cell, so one-wide ways count.
      let near = false;
      for (let dy = -1; dy <= 1 && !near; dy++) for (let dx = -1; dx <= 1 && !near; dx++) near = walk(x + dx, y + dy);
      if (near) occ[k]++;
      if (fx >= 0.3 && fx < 0.7 && fy >= 0.3 && fy < 0.7) {
        midTot++;
        if (walk(x, y)) mid++;
      }
    }
  const bits = occ.map((v, k) => (tot[k] && v / tot[k] >= 0.3 ? 1 : 0));
  const areas = plan.areas;
  const deg = new Map<number, number>(areas.map((a) => [a.id, 0]));
  for (const l of plan.links) {
    deg.set(l.a, (deg.get(l.a) ?? 0) + 1);
    deg.set(l.b, (deg.get(l.b) ?? 0) + 1);
  }
  const degrees: Record<string, number> = {};
  for (const d of deg.values()) degrees[Math.min(6, d)] = (degrees[Math.min(6, d)] ?? 0) + 1;
  const sizes: Record<string, number> = {};
  for (const a of areas) {
    const s = a.rect.w * a.rect.h;
    const k = s < 50 ? 's' : s < 110 ? 'm' : s < 220 ? 'l' : 'xl';
    sizes[k] = (sizes[k] ?? 0) + 1;
  }
  // The longest shortest way between two areas, in steps (how chain-like the map is).
  const adj = new Map<number, number[]>(areas.map((a) => [a.id, []]));
  for (const l of plan.links) {
    adj.get(l.a)?.push(l.b);
    adj.get(l.b)?.push(l.a);
  }
  let diameter = 0;
  for (const a of areas) {
    const dist = new Map<number, number>([[a.id, 0]]);
    const q = [a.id];
    while (q.length) {
      const u = q.shift()!;
      for (const v of adj.get(u) ?? [])
        if (!dist.has(v)) {
          dist.set(v, dist.get(u)! + 1);
          q.push(v);
        }
    }
    diameter = Math.max(diameter, ...dist.values());
  }
  const nR = Math.max(1, areas.length);
  const rim = areas.filter((a) => {
    const cx = (a.rect.x + a.rect.w / 2 - x0) / bw;
    const cy = (a.rect.y + a.rect.h / 2 - y0) / bh;
    return cx < 0.2 || cx > 0.8 || cy < 0.2 || cy > 0.8;
  }).length;
  return {
    bits,
    gestalt: {
      hollow: r2(1 - mid / Math.max(1, midTot)),
      fill: r2(n / (bw * bh)),
      loops: r2(Math.min(1, Math.max(0, plan.links.length - areas.length + 1) / nR)),
      chain: r2(Math.min(1, diameter / nR)),
      leaves: r2([...deg.values()].filter((d) => d <= 1).length / nR),
      rim: r2(rim / nR),
      box: r2(Math.min(bw, bh) / Math.max(bw, bh)),
    },
    rooms: areas.length,
    degrees,
    sizes,
  };
}

function turned(bits: number[], t: number): number[] {
  const out = new Array(G * G);
  for (let y = 0; y < G; y++)
    for (let x = 0; x < G; x++) {
      let u = x;
      let v = y;
      if (t & 1) u = G - 1 - u;
      if (t & 2) v = G - 1 - v;
      if (t & 4) [u, v] = [v, u];
      out[v * G + u] = bits[y * G + x];
    }
  return out;
}

function histAlike(a: Record<string, number>, b: Record<string, number>): number {
  const na = Object.values(a).reduce((s, v) => s + v, 0) || 1;
  const nb = Object.values(b).reduce((s, v) => s + v, 0) || 1;
  let d = 0;
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) d += Math.abs((a[k] ?? 0) / na - (b[k] ?? 0) / nb);
  return 1 - d / 2;
}

/** How alike two layouts are, 0 … 1 (the footprint under its best turn or mirror, the gestalt, links, sizes, rooms). */
export function layoutAlike(A: LayoutSignature, B: LayoutSignature): number {
  let iou = 0;
  for (let t = 0; t < 8; t++) {
    const b = turned(B.bits, t);
    let inter = 0;
    let uni = 0;
    for (let k = 0; k < b.length; k++) {
      inter += A.bits[k] & b[k];
      uni += A.bits[k] | b[k];
    }
    iou = Math.max(iou, uni ? inter / uni : 1);
  }
  const keys = Object.keys(A.gestalt) as (keyof LayoutSignature['gestalt'])[];
  const gest = 1 - keys.reduce((s, k) => s + Math.abs(A.gestalt[k] - B.gestalt[k]), 0) / keys.length;
  const rooms = 1 - Math.abs(A.rooms - B.rooms) / Math.max(A.rooms, B.rooms, 1);
  return r2(0.35 * iou + 0.35 * gest + 0.1 * histAlike(A.degrees, B.degrees) + 0.1 * histAlike(A.sizes, B.sizes) + 0.1 * rooms);
}

/** The most alike a layout is to any of a list (0 when the list is empty). */
export function mostAlike(s: LayoutSignature, others: readonly LayoutSignature[]): number {
  return others.reduce((m, o) => Math.max(m, layoutAlike(s, o)), 0);
}
