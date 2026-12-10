/**
 * The prop generator's modelling kit: placements (move, turn, scale), and a builder that assembles simple solids
 * (boxes, lathed shapes, extruded outlines, lumpy blobs) into a ModelData for the project's own sprite renderer
 * (model3d/raster.ts). Conventions are model3d's: Y up, the front faces +Z, UV (0, 0) at the texture's top left.
 *
 * Every face is drawn double-sided and its winding is put right from the outward direction it is given, so the
 * renderer lights it correctly whichever way round its corners were listed.
 */
import { finishModel } from '../../model3d/common';
import type { MeshPrim, ModelData, ModelMaterial } from '../../model3d/types';
import type { Mat } from './prop-tex';

export type V3 = [number, number, number];
type UV = [number, number];

// ---------------------------------------------------------------- placements

/** p' = m · p + t (m is a row-major 3 × 3). */
export interface Xf {
  m: number[];
  t: V3;
}

export const ID: Xf = { m: [1, 0, 0, 0, 1, 0, 0, 0, 1], t: [0, 0, 0] };

/** a ∘ b: b first, then a. */
export function compose(a: Xf, b: Xf): Xf {
  const A = a.m;
  const B = b.m;
  const m = [0, 0, 0, 0, 0, 0, 0, 0, 0];
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) m[r * 3 + c] = A[r * 3] * B[c] + A[r * 3 + 1] * B[3 + c] + A[r * 3 + 2] * B[6 + c];
  return { m, t: add(apply({ m: A, t: [0, 0, 0] }, b.t), a.t) };
}

/** chain(A, B, C): C first, then B, then A ("move there, turned so"). */
export const chain = (...xs: Xf[]): Xf => xs.reduce((acc, x) => compose(acc, x), ID);

export const move = (x: number, y: number, z: number): Xf => ({ m: [1, 0, 0, 0, 1, 0, 0, 0, 1], t: [x, y, z] });
export const scale = (x: number, y = x, z = x): Xf => ({ m: [x, 0, 0, 0, y, 0, 0, 0, z], t: [0, 0, 0] });
const rad = (d: number) => (d * Math.PI) / 180;
export function rotX(deg: number): Xf {
  const c = Math.cos(rad(deg));
  const s = Math.sin(rad(deg));
  return { m: [1, 0, 0, 0, c, -s, 0, s, c], t: [0, 0, 0] };
}
export function rotY(deg: number): Xf {
  const c = Math.cos(rad(deg));
  const s = Math.sin(rad(deg));
  return { m: [c, 0, s, 0, 1, 0, -s, 0, c], t: [0, 0, 0] };
}
export function rotZ(deg: number): Xf {
  const c = Math.cos(rad(deg));
  const s = Math.sin(rad(deg));
  return { m: [c, -s, 0, s, c, 0, 0, 0, 1], t: [0, 0, 0] };
}

export function apply(x: Xf, p: V3): V3 {
  const m = x.m;
  return [m[0] * p[0] + m[1] * p[1] + m[2] * p[2] + x.t[0], m[3] * p[0] + m[4] * p[1] + m[5] * p[2] + x.t[1], m[6] * p[0] + m[7] * p[1] + m[8] * p[2] + x.t[2]];
}
/** A direction (a normal) through a placement: by the cofactor matrix, so scaling keeps normals right. */
function applyDir(x: Xf, d: V3): V3 {
  const m = x.m;
  const c = [
    m[4] * m[8] - m[5] * m[7],
    m[5] * m[6] - m[3] * m[8],
    m[3] * m[7] - m[4] * m[6],
    m[2] * m[7] - m[1] * m[8],
    m[0] * m[8] - m[2] * m[6],
    m[1] * m[6] - m[0] * m[7],
    m[1] * m[5] - m[2] * m[4],
    m[2] * m[3] - m[0] * m[5],
    m[0] * m[4] - m[1] * m[3],
  ];
  return norm([c[0] * d[0] + c[3] * d[1] + c[6] * d[2], c[1] * d[0] + c[4] * d[1] + c[7] * d[2], c[2] * d[0] + c[5] * d[1] + c[8] * d[2]]);
}

export const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export function norm(a: V3): V3 {
  const l = Math.hypot(a[0], a[1], a[2]);
  return l > 0 ? [a[0] / l, a[1] / l, a[2] / l] : [0, 1, 0];
}

// ---------------------------------------------------------------- the builder

interface Bucket {
  mat: Mat;
  /** Brightness multiplier for this copy of the material (scorched remains are darker). */
  shade: number;
  pos: number[];
  nrm: number[];
  uv: number[];
  col: number[];
  idx: number[];
}

export type FaceName = 'px' | 'nx' | 'py' | 'ny' | 'pz' | 'nz';
/** Per-face materials of a box (null leaves that face out). */
export type Faces = Partial<Record<FaceName, Mat | null>>;

export interface LatheOpts {
  segs?: number;
  /** Smooth round the axis (default true); false gives flat facets (gems, low-poly). */
  smooth?: boolean;
  /** Smooth along the profile too (spheres, bottles); default false (a crisp edge at every profile corner). */
  smoothProfile?: boolean;
  /** Materials of the end discs (null: open). Default: the side material. */
  bottom?: Mat | null;
  top?: Mat | null;
  /** Part of a turn, in degrees (default the whole 360). */
  arc?: number;
  /** Where the turn starts, degrees (0: the back). */
  start?: number;
}

export class Geo {
  private buckets = new Map<string, Bucket>();
  xf: Xf = ID;
  /** The shade new faces get (1 normal; < 1 scorched). */
  shade = 1;
  /** Vertex colour new faces get (r, g, b, a linear), or a function of position and normal. */
  tint: ((p: V3, n: V3) => [number, number, number, number]) | null = null;

  /** Build inside a placement (nested placements combine). */
  at(x: Xf, fn: () => void): void {
    const old = this.xf;
    this.xf = compose(old, x);
    try {
      fn();
    } finally {
      this.xf = old;
    }
  }

  private bucket(mat: Mat): Bucket {
    const key = `${mat.id}|${this.shade.toFixed(3)}|${this.tint ? 't' : ''}`;
    let b = this.buckets.get(key);
    if (!b) {
      b = { mat, shade: this.shade, pos: [], nrm: [], uv: [], col: [], idx: [] };
      this.buckets.set(key, b);
    }
    return b;
  }

  /** The materials used so far (one entry per material id). */
  materials(): Mat[] {
    const seen = new Map<string, Mat>();
    for (const b of this.buckets.values()) if (!seen.has(b.mat.id)) seen.set(b.mat.id, b.mat);
    return [...seen.values()];
  }

  /** The material most of the prop is made of (not counting glowing or see-through parts). */
  mainMaterial(): Mat | null {
    let best: Bucket | null = null;
    for (const b of this.buckets.values()) if (!b.mat.unlit && (b.mat.alpha ?? 1) >= 1 && (!best || b.idx.length > best.idx.length)) best = b;
    return best?.mat ?? null;
  }

  /** The box round everything built so far (null when empty). */
  bounds(): { min: V3; max: V3 } | null {
    const min: V3 = [Infinity, Infinity, Infinity];
    const max: V3 = [-Infinity, -Infinity, -Infinity];
    for (const b of this.buckets.values())
      for (let i = 0; i < b.pos.length; i += 3)
        for (let c = 0; c < 3; c++) {
          if (b.pos[i + c] < min[c]) min[c] = b.pos[i + c];
          if (b.pos[i + c] > max[c]) max[c] = b.pos[i + c];
        }
    return Number.isFinite(min[0]) ? { min, max } : null;
  }

  private push(b: Bucket, p: V3, n: V3, uv: UV): number {
    const i = b.pos.length / 3;
    b.pos.push(p[0], p[1], p[2]);
    b.nrm.push(n[0], n[1], n[2]);
    b.uv.push(uv[0], uv[1]);
    const c = this.tint ? this.tint(p, n) : [1, 1, 1, 1];
    b.col.push(c[0], c[1], c[2], c[3]);
    return i;
  }

  /**
   * A flat polygon (corners in order, convex or a fan from the first corner) with its texture coordinates. `out` is
   * the way the face looks (local), used to put the winding right; without it the corners' own order is used.
   */
  poly(mat: Mat | null | undefined, pts: V3[], uvs: UV[], out?: V3): void {
    if (!mat || pts.length < 3) return;
    const P = pts.map((p) => apply(this.xf, p));
    // Newell's normal of the placed polygon.
    let n: V3 = [0, 0, 0];
    for (let i = 0; i < P.length; i++) {
      const a = P[i];
      const c = P[(i + 1) % P.length];
      n = add(n, [(a[1] - c[1]) * (a[2] + c[2]), (a[2] - c[2]) * (a[0] + c[0]), (a[0] - c[0]) * (a[1] + c[1])]);
    }
    if (Math.hypot(n[0], n[1], n[2]) < 1e-12) return;
    n = norm(n);
    let order = P.map((_, i) => i);
    if (out && dot(n, applyDir(this.xf, out)) < 0) {
      order = order.reverse();
      n = [-n[0], -n[1], -n[2]];
    }
    const b = this.bucket(mat);
    const ids = order.map((i) => this.push(b, P[i], n, uvs[i] ?? [0, 0]));
    for (let k = 1; k + 1 < ids.length; k++) b.idx.push(ids[0], ids[k], ids[k + 1]);
  }

  /** A box from corner to corner, with per-face materials if given (fit materials span each face 0..1). */
  box(mat: Mat | null, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, faces: Faces = {}): void {
    if (x0 > x1) [x0, x1] = [x1, x0];
    if (y0 > y1) [y0, y1] = [y1, y0];
    if (z0 > z1) [z0, z1] = [z1, z0];
    const pick = (f: FaceName) => (f in faces ? faces[f] : mat);
    // Each face: corners (top-left, top-right, bottom-right, bottom-left as seen from outside), its axes for UVs.
    const F: [FaceName, V3[], V3][] = [
      ['pz', [[x0, y1, z1], [x1, y1, z1], [x1, y0, z1], [x0, y0, z1]], [0, 0, 1]],
      ['nz', [[x1, y1, z0], [x0, y1, z0], [x0, y0, z0], [x1, y0, z0]], [0, 0, -1]],
      ['px', [[x1, y1, z1], [x1, y1, z0], [x1, y0, z0], [x1, y0, z1]], [1, 0, 0]],
      ['nx', [[x0, y1, z0], [x0, y1, z1], [x0, y0, z1], [x0, y0, z0]], [-1, 0, 0]],
      ['py', [[x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]], [0, 1, 0]],
      ['ny', [[x0, y0, z1], [x1, y0, z1], [x1, y0, z0], [x0, y0, z0]], [0, -1, 0]],
    ];
    for (const [name, c, out] of F) {
      const m = pick(name);
      if (!m) continue;
      let uvs: UV[];
      if (m.fit) uvs = [[0, 0], [1, 0], [1, 1], [0, 1]];
      else {
        const r = m.repeat ?? 1;
        // Across the face: its top edge's direction; down the face: from top-left to bottom-left.
        const ax = norm(sub(c[1], c[0]));
        const dn = norm(sub(c[3], c[0]));
        uvs = c.map((p) => [dot(p, ax) / r, dot(p, dn) / r] as UV);
      }
      this.poly(m, c, uvs, out);
    }
  }

  /** A box by its bottom centre and size (the usual way props are put together). */
  block(mat: Mat | null, cx: number, y0: number, cz: number, w: number, h: number, d: number, faces: Faces = {}): void {
    this.box(mat, cx - w / 2, y0, cz - d / 2, cx + w / 2, y0 + h, cz + d / 2, faces);
  }

  /**
   * A lathed solid round the Y axis from a profile of [radius, y] points (bottom to top). Angle 0 faces the back,
   * 180 the front (+Z), so a fit texture's middle (u = 0.5) faces the viewer.
   */
  lathe(mat: Mat | null, prof: [number, number][], o: LatheOpts = {}): void {
    if (!mat || prof.length < 2) return;
    const segs = Math.max(3, o.segs ?? 16);
    const arc = o.arc ?? 360;
    const a0 = rad((o.start ?? 0) - 180);
    const smooth = o.smooth ?? true;
    const at = (k: number) => a0 + (rad(arc) * k) / segs;
    const P = (r: number, y: number, k: number): V3 => [r * Math.sin(at(k)), y, r * Math.cos(at(k))];
    // Profile lengths for v.
    const len = [0];
    for (let i = 1; i < prof.length; i++) len.push(len[i - 1] + Math.hypot(prof[i][0] - prof[i - 1][0], prof[i][1] - prof[i - 1][1]));
    const total = len[len.length - 1] || 1;
    const r = mat.repeat ?? 1;
    const maxR = Math.max(...prof.map((p) => p[0]));
    const uvAt = (i: number, k: number): UV =>
      mat.fit ? [k / segs, 1 - len[i] / total] : [(maxR * at(k)) / r, (len[len.length - 1] - len[i]) / r];
    // Segment normals in the (radius, y) plane.
    const segN: [number, number][] = [];
    for (let i = 0; i + 1 < prof.length; i++) {
      const dr = prof[i + 1][0] - prof[i][0];
      const dy = prof[i + 1][1] - prof[i][1];
      const l = Math.hypot(dr, dy) || 1;
      segN.push([dy / l, -dr / l]);
    }
    const nAt = (i: number, seg: number): [number, number] => {
      if (!o.smoothProfile) return segN[seg];
      const a = segN[Math.max(0, i - 1)];
      const b = segN[Math.min(segN.length - 1, i)];
      const s = [a[0] + b[0], a[1] + b[1]];
      const l = Math.hypot(s[0], s[1]) || 1;
      return [s[0] / l, s[1] / l];
    };
    for (let i = 0; i + 1 < prof.length; i++) {
      const [ra, ya] = prof[i];
      const [rb, yb] = prof[i + 1];
      if (ra <= 1e-9 && rb <= 1e-9) continue;
      for (let k = 0; k < segs; k++) {
        const quad = [P(ra, ya, k), P(ra, ya, k + 1), P(rb, yb, k + 1), P(rb, yb, k)];
        const uvs = [uvAt(i, k), uvAt(i, k + 1), uvAt(i + 1, k + 1), uvAt(i + 1, k)];
        const mid = at(k + 0.5);
        const sn = segN[i];
        const out: V3 = [sn[0] * Math.sin(mid), sn[1], sn[0] * Math.cos(mid)];
        if (!smooth) {
          this.poly(mat, ra <= 1e-9 ? [quad[0], quad[2], quad[3]] : rb <= 1e-9 ? [quad[0], quad[1], quad[2]] : quad, ra <= 1e-9 ? [uvs[0], uvs[2], uvs[3]] : rb <= 1e-9 ? [uvs[0], uvs[1], uvs[2]] : uvs, out);
          continue;
        }
        const na = nAt(i, i);
        const nb = nAt(i + 1, i);
        const N = (n: [number, number], kk: number): V3 => [n[0] * Math.sin(at(kk)), n[1], n[0] * Math.cos(at(kk))];
        this.smoothQuad(mat, quad, [N(na, k), N(na, k + 1), N(nb, k + 1), N(nb, k)], uvs, out);
      }
    }
    // End discs.
    const cap = (i: number, m: Mat | null | undefined, up: boolean) => {
      const [rr, y] = prof[i];
      if (!m || rr <= 1e-9 || arc < 360) return;
      const pts: V3[] = [];
      const uvs: UV[] = [];
      for (let k = 0; k < segs; k++) {
        const p = P(rr, y, k);
        pts.push(p);
        uvs.push(m.fit ? [0.5 + p[0] / (2 * rr), 0.5 + p[2] / (2 * rr)] : [p[0] / (m.repeat ?? 1), p[2] / (m.repeat ?? 1)]);
      }
      this.poly(m, pts, uvs, [0, up ? 1 : -1, 0]);
    };
    cap(0, o.bottom === undefined ? mat : o.bottom, false);
    cap(prof.length - 1, o.top === undefined ? mat : o.top, true);
  }

  private smoothQuad(mat: Mat, q: V3[], ns: V3[], uvs: UV[], out: V3): void {
    const P = q.map((p) => apply(this.xf, p));
    const N = ns.map((n) => applyDir(this.xf, n));
    // Drop corners that coincide (a cone's tip).
    const keep: number[] = [];
    for (let i = 0; i < 4; i++) {
      const prev = P[(i + 3) % 4];
      if (Math.hypot(P[i][0] - prev[0], P[i][1] - prev[1], P[i][2] - prev[2]) > 1e-9) keep.push(i);
    }
    if (keep.length < 3) return;
    let g: V3 = [0, 0, 0];
    for (let k = 0; k < keep.length; k++) {
      const a = P[keep[k]];
      const c = P[keep[(k + 1) % keep.length]];
      g = add(g, [(a[1] - c[1]) * (a[2] + c[2]), (a[2] - c[2]) * (a[0] + c[0]), (a[0] - c[0]) * (a[1] + c[1])]);
    }
    let order = keep;
    if (dot(g, applyDir(this.xf, out)) < 0) order = [...keep].reverse();
    const b = this.bucket(mat);
    const ids = order.map((i) => this.push(b, P[i], N[i], uvs[i]));
    for (let k = 1; k + 1 < ids.length; k++) b.idx.push(ids[0], ids[k], ids[k + 1]);
  }

  /** A cylinder round the Y axis. */
  cyl(mat: Mat | null, r: number, y0: number, y1: number, segs = 16, o: LatheOpts = {}): void {
    this.lathe(mat, [
      [r, y0],
      [r, y1],
    ], { segs, ...o });
  }

  /** A ball (or a squashed one with a placement). */
  ball(mat: Mat | null, r: number, cy: number, segs = 12, rings = 8, o: LatheOpts = {}): void {
    const prof: [number, number][] = [];
    for (let i = 0; i <= rings; i++) {
      const a = -Math.PI / 2 + (Math.PI * i) / rings;
      prof.push([Math.max(0, r * Math.cos(a)), cy + r * Math.sin(a)]);
    }
    prof[0][0] = 0;
    prof[rings][0] = 0;
    this.lathe(mat, prof, { segs, smoothProfile: true, ...o });
  }

  /**
   * An outline in the XY plane (any simple polygon, either way round) pulled out along Z from z0 to z1. `cap` is
   * the front and back material (fit: spans the outline's box), `side` the edges'.
   */
  extrude(cap: Mat | null, pts: [number, number][], z0: number, z1: number, side: Mat | null = cap): void {
    if (pts.length < 3) return;
    let area = 0;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % pts.length];
      area += a[0] * b[1] - b[0] * a[1];
    }
    const poly = area < 0 ? [...pts].reverse() : pts; // counter-clockwise
    const xs = poly.map((p) => p[0]);
    const ys = poly.map((p) => p[1]);
    const bx0 = Math.min(...xs);
    const bx1 = Math.max(...xs);
    const by0 = Math.min(...ys);
    const by1 = Math.max(...ys);
    const tris = earClip(poly);
    const capUV = (m: Mat, p: [number, number], mirror: boolean): UV =>
      m.fit
        ? [mirror ? (bx1 - p[0]) / (bx1 - bx0 || 1) : (p[0] - bx0) / (bx1 - bx0 || 1), (by1 - p[1]) / (by1 - by0 || 1)]
        : [(mirror ? -p[0] : p[0]) / (m.repeat ?? 1), -p[1] / (m.repeat ?? 1)];
    if (cap)
      for (const [a, b, c] of tris) {
        const t = [poly[a], poly[b], poly[c]];
        this.poly(cap, t.map((p) => [p[0], p[1], z1] as V3), t.map((p) => capUV(cap, p, false)), [0, 0, 1]);
        this.poly(cap, t.map((p) => [p[0], p[1], z0] as V3), t.map((p) => capUV(cap, p, true)), [0, 0, -1]);
      }
    if (side) {
      const r = side.repeat ?? 1;
      let run = 0;
      for (let i = 0; i < poly.length; i++) {
        const a = poly[i];
        const b = poly[(i + 1) % poly.length];
        const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
        const out: V3 = [b[1] - a[1], -(b[0] - a[0]), 0];
        const uvs: UV[] = side.fit
          ? [[0, 0], [1, 0], [1, 1], [0, 1]]
          : [[run / r, z1 / r], [(run + l) / r, z1 / r], [(run + l) / r, z0 / r], [run / r, z0 / r]];
        this.poly(side, [[a[0], a[1], z1], [b[0], b[1], z1], [b[0], b[1], z0], [a[0], a[1], z0]], uvs, out);
        run += l;
      }
    }
  }

  /**
   * A lumpy closed blob (rocks, fireballs, smoke, sacks): an icosahedron split `detail` times, each corner pushed in
   * or out by `bump(direction)` (1 = the radius). Flat facets.
   */
  blob(mat: Mat | null, r: number, bump: (d: V3) => number, detail = 1, flat = true): void {
    if (!mat) return;
    const { verts, faces } = icosphere(detail);
    const P = verts.map((d) => [d[0] * r * bump(d), d[1] * r * bump(d), d[2] * r * bump(d)] as V3);
    const rep = mat.repeat ?? 1;
    for (const [a, b, c] of faces) {
      const t = [P[a], P[b], P[c]];
      const n = norm(cross(sub(t[1], t[0]), sub(t[2], t[0])));
      const ctr: V3 = [(t[0][0] + t[1][0] + t[2][0]) / 3, (t[0][1] + t[1][1] + t[2][1]) / 3, (t[0][2] + t[1][2] + t[2][2]) / 3];
      const out = dot(n, ctr) < 0 ? ([-n[0], -n[1], -n[2]] as V3) : n;
      // Box projection along the facet's main axis.
      const ax = Math.abs(out[0]) > Math.abs(out[1]) && Math.abs(out[0]) > Math.abs(out[2]) ? 0 : Math.abs(out[1]) > Math.abs(out[2]) ? 1 : 2;
      const uvs = t.map((p) => (ax === 0 ? [p[2] / rep, -p[1] / rep] : ax === 1 ? [p[0] / rep, p[2] / rep] : [p[0] / rep, -p[1] / rep]) as UV);
      if (flat) this.poly(mat, t, uvs, out);
      else
        this.smoothQuad(
          mat,
          [t[0], t[1], t[2], t[2]],
          [verts[a], verts[b], verts[c], verts[c]].map((d) => [d[0], d[1], d[2]] as V3),
          [uvs[0], uvs[1], uvs[2], uvs[2]],
          out,
        );
    }
  }

  /** The finished model (no nodes: every piece stays where it was built). Material i uses image i. */
  toModel(order: Mat[]): ModelData {
    const index = new Map(order.map((m, i) => [m.id, i]));
    const materials: ModelMaterial[] = [];
    const meshes: MeshPrim[] = [];
    for (const b of this.buckets.values()) {
      if (!b.idx.length) continue;
      const ti = index.get(b.mat.id);
      const k = b.shade * (b.mat.unlit ? (b.mat.glow ?? 1) : 1);
      const a = b.mat.alpha ?? 1;
      materials.push({
        name: b.mat.id,
        baseColor: [k, k, k, a],
        ...(ti !== undefined ? { texture: ti } : {}),
        doubleSided: true,
        unlit: !!b.mat.unlit,
        filter: 'nearest',
        ...(a < 1 ? { alphaMode: 'BLEND' as const } : {}),
      });
      meshes.push({
        name: b.mat.id,
        positions: Float32Array.from(b.pos),
        normals: Float32Array.from(b.nrm),
        uvs: Float32Array.from(b.uv),
        colors: Float32Array.from(b.col),
        indices: Uint32Array.from(b.idx),
        material: materials.length - 1,
        node: -1,
        skin: -1,
      });
    }
    return finishModel({ format: 'glb', meshes, materials, images: order.map((m) => ({ name: m.id, mime: '', bytes: new Uint8Array(0) })), nodes: [], roots: [], skins: [], animations: [], warnings: [] });
  }
}

// ---------------------------------------------------------------- helpers

/** Triangles of a simple counter-clockwise polygon (ear clipping). */
export function earClip(poly: [number, number][]): [number, number, number][] {
  const idx = poly.map((_, i) => i);
  const out: [number, number, number][] = [];
  const crossZ = (a: [number, number], b: [number, number], c: [number, number]) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  const inside = (p: [number, number], a: [number, number], b: [number, number], c: [number, number]) =>
    crossZ(a, b, p) >= -1e-12 && crossZ(b, c, p) >= -1e-12 && crossZ(c, a, p) >= -1e-12;
  let guard = 0;
  while (idx.length > 3 && guard++ < 10000) {
    let cut = false;
    for (let i = 0; i < idx.length; i++) {
      const ia = idx[(i + idx.length - 1) % idx.length];
      const ib = idx[i];
      const ic = idx[(i + 1) % idx.length];
      const a = poly[ia];
      const b = poly[ib];
      const c = poly[ic];
      if (crossZ(a, b, c) <= 1e-12) continue;
      let ear = true;
      for (const j of idx) {
        if (j === ia || j === ib || j === ic) continue;
        if (inside(poly[j], a, b, c)) {
          ear = false;
          break;
        }
      }
      if (!ear) continue;
      out.push([ia, ib, ic]);
      idx.splice(i, 1);
      cut = true;
      break;
    }
    if (!cut) break; // not simple: give up on the rest
  }
  if (idx.length === 3) out.push([idx[0], idx[1], idx[2]]);
  return out;
}

const ICO = new Map<number, { verts: V3[]; faces: [number, number, number][] }>();
/** A unit icosphere split `detail` times (cached). */
export function icosphere(detail: number): { verts: V3[]; faces: [number, number, number][] } {
  const hit = ICO.get(detail);
  if (hit) return hit;
  const t = (1 + Math.sqrt(5)) / 2;
  let verts: V3[] = [
    [-1, t, 0],
    [1, t, 0],
    [-1, -t, 0],
    [1, -t, 0],
    [0, -1, t],
    [0, 1, t],
    [0, -1, -t],
    [0, 1, -t],
    [t, 0, -1],
    [t, 0, 1],
    [-t, 0, -1],
    [-t, 0, 1],
  ].map((v) => norm(v as V3));
  let faces: [number, number, number][] = [
    [0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8],
    [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1],
  ];
  for (let d = 0; d < detail; d++) {
    const mid = new Map<string, number>();
    const m = (a: number, b: number) => {
      const key = a < b ? `${a}_${b}` : `${b}_${a}`;
      let i = mid.get(key);
      if (i === undefined) {
        i = verts.length;
        verts = [...verts, norm(add(verts[a], verts[b]))];
        mid.set(key, i);
      }
      return i;
    };
    const next: [number, number, number][] = [];
    for (const [a, b, c] of faces) {
      const ab = m(a, b);
      const bc = m(b, c);
      const ca = m(c, a);
      next.push([a, ab, ca], [b, bc, ab], [c, ca, bc], [ab, bc, ca]);
    }
    faces = next;
  }
  const out = { verts, faces };
  ICO.set(detail, out);
  return out;
}
