/**
 * Parts the prop families reuse: rods and bars between two points, rings (tori), elbows, hinged parts, legs,
 * wheels and bolts. All build into a Geo (prop-geo.ts) in model units (about a metre each).
 */
import { chain, cross, move, norm, rotX, rotY, rotZ, sub, type Geo, type V3, type Xf } from './prop-geo';
import type { Mat } from './prop-tex';

/** A placement that stands the Y axis along a → b (so a cylinder from 0 to |b − a| joins them). */
export function along(a: V3, b: V3): { xf: Xf; len: number } {
  const d = sub(b, a);
  const len = Math.hypot(d[0], d[1], d[2]);
  const y = norm(d);
  const ref: V3 = Math.abs(y[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  const x = norm(cross(ref, y));
  const z = cross(x, y);
  // Columns x, y, z.
  return { xf: { m: [x[0], y[0], z[0], x[1], y[1], z[1], x[2], y[2], z[2]], t: [a[0], a[1], a[2]] }, len };
}

/** A round rod from a to b. */
export function rod(g: Geo, m: Mat | null, a: V3, b: V3, r: number, segs = 8, caps = true): void {
  const { xf, len } = along(a, b);
  g.at(xf, () => g.cyl(m, r, 0, len, segs, caps ? {} : { top: null, bottom: null }));
}

/** A square bar from a to b. */
export function bar(g: Geo, m: Mat | null, a: V3, b: V3, w: number, d = w): void {
  const { xf, len } = along(a, b);
  g.at(xf, () => g.box(m, -w / 2, 0, -d / 2, w / 2, len, d / 2));
}

/** A ring round the Y axis: radius R, tube radius r (part of a turn with `arc`). */
export function torus(g: Geo, m: Mat | null, R: number, r: number, segs = 16, tube = 6, arc = 360, start = 0): void {
  const prof: [number, number][] = [];
  for (let i = 0; i <= tube; i++) {
    const a = -Math.PI / 2 + (2 * Math.PI * i) / tube;
    prof.push([R + r * Math.cos(a), r * Math.sin(a)]);
  }
  g.lathe(m, prof, { segs, arc, start, smoothProfile: true, top: null, bottom: null });
}

/** Turn a part about a hinge line through `p` (axis x, y or z) by `deg`. */
export function hinge(g: Geo, p: V3, axis: 'x' | 'y' | 'z', deg: number, fn: () => void): void {
  const r = axis === 'x' ? rotX(deg) : axis === 'y' ? rotY(deg) : rotZ(deg);
  g.at(chain(move(p[0], p[1], p[2]), r, move(-p[0], -p[1], -p[2])), fn);
}

/** Four legs under a top of w × d, h tall, t thick, set in by `inset`. */
export function legs(g: Geo, m: Mat | null, w: number, d: number, h: number, t: number, inset = 0): void {
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) g.block(m, sx * (w / 2 - inset - t / 2), 0, sz * (d / 2 - inset - t / 2), t, h, t);
}

/** A wheel (a short cylinder on its side, along X) centred at c. */
export function wheel(g: Geo, tyre: Mat | null, hub: Mat | null, c: V3, r: number, width: number): void {
  g.at(chain(move(c[0], c[1], c[2]), rotZ(90)), () => {
    g.cyl(tyre, r, -width / 2, width / 2, 10);
    g.cyl(hub, r * 0.45, -width / 2 - 0.002, width / 2 + 0.002, 8);
  });
}

/** A small caster wheel under a point (for beds, chairs, carts). */
export function caster(g: Geo, m: Mat | null, x: number, z: number, r: number): void {
  g.at(chain(move(x, r, z), rotZ(90)), () => g.cyl(m, r, -r * 0.45, r * 0.45, 8));
}

/** Bolt heads in a row on a face that looks +Z (at z). */
export function bolts(g: Geo, m: Mat | null, pts: [number, number][], z: number, r: number): void {
  for (const [x, y] of pts) g.at(chain(move(x, y, z), rotX(90)), () => g.cyl(m, r, 0, r * 0.8, 6));
}
