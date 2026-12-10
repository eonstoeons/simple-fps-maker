/**
 * Small 4 × 4 matrix and quaternion helpers for the model importer.
 * Matrices are column-major (element [col * 4 + row]), like glTF and WebGL.
 * Quaternions are [x, y, z, w].
 */
import type { Quat, Vec3 } from './types';

export type Mat4 = Float32Array | Float64Array | number[];
/** Any writable list of numbers (a plain array or a typed array). */
export type Nums = { [i: number]: number; readonly length: number };

export function identity(out: Mat4 = new Float32Array(16)): Mat4 {
  for (let i = 0; i < 16; i++) out[i] = i % 5 === 0 ? 1 : 0;
  return out;
}

/** out = a × b (b applied first). `out` may be `a` or `b`. */
export function multiply(out: Mat4, a: ArrayLike<number>, b: ArrayLike<number>, ao = 0, bo = 0, oo = 0): Mat4 {
  const r = TMP16;
  for (let c = 0; c < 4; c++) {
    const b0 = b[bo + c * 4],
      b1 = b[bo + c * 4 + 1],
      b2 = b[bo + c * 4 + 2],
      b3 = b[bo + c * 4 + 3];
    for (let row = 0; row < 4; row++) r[c * 4 + row] = a[ao + row] * b0 + a[ao + 4 + row] * b1 + a[ao + 8 + row] * b2 + a[ao + 12 + row] * b3;
  }
  for (let i = 0; i < 16; i++) out[oo + i] = r[i];
  return out;
}
const TMP16 = new Float64Array(16);

/** The matrix of translation × rotation × scale (scale applied first). */
export function fromTRS(out: Mat4, t: ArrayLike<number>, q: ArrayLike<number>, s: ArrayLike<number>, oo = 0): Mat4 {
  const [x, y, z, w] = [q[0], q[1], q[2], q[3]];
  const x2 = x + x,
    y2 = y + y,
    z2 = z + z;
  const xx = x * x2,
    xy = x * y2,
    xz = x * z2,
    yy = y * y2,
    yz = y * z2,
    zz = z * z2,
    wx = w * x2,
    wy = w * y2,
    wz = w * z2;
  out[oo + 0] = (1 - (yy + zz)) * s[0];
  out[oo + 1] = (xy + wz) * s[0];
  out[oo + 2] = (xz - wy) * s[0];
  out[oo + 3] = 0;
  out[oo + 4] = (xy - wz) * s[1];
  out[oo + 5] = (1 - (xx + zz)) * s[1];
  out[oo + 6] = (yz + wx) * s[1];
  out[oo + 7] = 0;
  out[oo + 8] = (xz + wy) * s[2];
  out[oo + 9] = (yz - wx) * s[2];
  out[oo + 10] = (1 - (xx + yy)) * s[2];
  out[oo + 11] = 0;
  out[oo + 12] = t[0];
  out[oo + 13] = t[1];
  out[oo + 14] = t[2];
  out[oo + 15] = 1;
  return out;
}

/** The inverse of a matrix, or null when it has none. */
export function invert(out: Mat4, m: ArrayLike<number>): Mat4 | null {
  const a00 = m[0],
    a01 = m[1],
    a02 = m[2],
    a03 = m[3];
  const a10 = m[4],
    a11 = m[5],
    a12 = m[6],
    a13 = m[7];
  const a20 = m[8],
    a21 = m[9],
    a22 = m[10],
    a23 = m[11];
  const a30 = m[12],
    a31 = m[13],
    a32 = m[14],
    a33 = m[15];
  const b00 = a00 * a11 - a01 * a10;
  const b01 = a00 * a12 - a02 * a10;
  const b02 = a00 * a13 - a03 * a10;
  const b03 = a01 * a12 - a02 * a11;
  const b04 = a01 * a13 - a03 * a11;
  const b05 = a02 * a13 - a03 * a12;
  const b06 = a20 * a31 - a21 * a30;
  const b07 = a20 * a32 - a22 * a30;
  const b08 = a20 * a33 - a23 * a30;
  const b09 = a21 * a32 - a22 * a31;
  const b10 = a21 * a33 - a23 * a31;
  const b11 = a22 * a33 - a23 * a32;
  const det = b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06;
  if (!det || !Number.isFinite(det)) return null;
  const d = 1 / det;
  out[0] = (a11 * b11 - a12 * b10 + a13 * b09) * d;
  out[1] = (a02 * b10 - a01 * b11 - a03 * b09) * d;
  out[2] = (a31 * b05 - a32 * b04 + a33 * b03) * d;
  out[3] = (a22 * b04 - a21 * b05 - a23 * b03) * d;
  out[4] = (a12 * b08 - a10 * b11 - a13 * b07) * d;
  out[5] = (a00 * b11 - a02 * b08 + a03 * b07) * d;
  out[6] = (a32 * b02 - a30 * b05 - a33 * b01) * d;
  out[7] = (a20 * b05 - a22 * b02 + a23 * b01) * d;
  out[8] = (a10 * b10 - a11 * b08 + a13 * b06) * d;
  out[9] = (a01 * b08 - a00 * b10 - a03 * b06) * d;
  out[10] = (a30 * b04 - a31 * b02 + a33 * b00) * d;
  out[11] = (a21 * b02 - a20 * b04 - a23 * b00) * d;
  out[12] = (a11 * b07 - a10 * b09 - a12 * b06) * d;
  out[13] = (a00 * b09 - a01 * b07 + a02 * b06) * d;
  out[14] = (a31 * b01 - a30 * b03 - a32 * b00) * d;
  out[15] = (a20 * b03 - a21 * b01 + a22 * b00) * d;
  return out;
}

/** The determinant of the upper-left 3 × 3 (negative when the matrix mirrors). */
export function det3(m: ArrayLike<number>, o = 0): number {
  return (
    m[o] * (m[o + 5] * m[o + 10] - m[o + 9] * m[o + 6]) -
    m[o + 4] * (m[o + 1] * m[o + 10] - m[o + 9] * m[o + 2]) +
    m[o + 8] * (m[o + 1] * m[o + 6] - m[o + 5] * m[o + 2])
  );
}

/** Translation, rotation and scale of a matrix without shear. */
export function decompose(m: ArrayLike<number>): { translation: Vec3; rotation: Quat; scale: Vec3 } {
  let sx = Math.hypot(m[0], m[1], m[2]);
  const sy = Math.hypot(m[4], m[5], m[6]);
  const sz = Math.hypot(m[8], m[9], m[10]);
  if (det3(m) < 0) sx = -sx;
  const r = [m[0] / sx, m[1] / sx, m[2] / sx, m[4] / sy, m[5] / sy, m[6] / sy, m[8] / sz, m[9] / sz, m[10] / sz].map((v) => (Number.isFinite(v) ? v : 0));
  return { translation: [m[12], m[13], m[14]], rotation: quatFromMat3(r), scale: [sx, sy, sz] };
}

/** A unit quaternion from a column-major 3 × 3 rotation. */
export function quatFromMat3(r: ArrayLike<number>): Quat {
  const m00 = r[0],
    m10 = r[1],
    m20 = r[2],
    m01 = r[3],
    m11 = r[4],
    m21 = r[5],
    m02 = r[6],
    m12 = r[7],
    m22 = r[8];
  const tr = m00 + m11 + m22;
  let q: Quat;
  if (tr > 0) {
    const s = Math.sqrt(tr + 1) * 2;
    q = [(m21 - m12) / s, (m02 - m20) / s, (m10 - m01) / s, s / 4];
  } else if (m00 > m11 && m00 > m22) {
    const s = Math.sqrt(1 + m00 - m11 - m22) * 2;
    q = [s / 4, (m01 + m10) / s, (m02 + m20) / s, (m21 - m12) / s];
  } else if (m11 > m22) {
    const s = Math.sqrt(1 + m11 - m00 - m22) * 2;
    q = [(m01 + m10) / s, s / 4, (m12 + m21) / s, (m02 - m20) / s];
  } else {
    const s = Math.sqrt(1 + m22 - m00 - m11) * 2;
    q = [(m02 + m20) / s, (m12 + m21) / s, s / 4, (m10 - m01) / s];
  }
  return quatNormalize(q, q);
}

export function quatNormalize<T extends Nums>(out: T, q: ArrayLike<number>): T {
  const l = Math.hypot(q[0], q[1], q[2], q[3]) || 1;
  out[0] = q[0] / l;
  out[1] = q[1] / l;
  out[2] = q[2] / l;
  out[3] = q[3] / l;
  return out;
}

/** Spherical interpolation between two unit quaternions, the short way round. */
export function slerp<T extends Nums>(out: T, a: ArrayLike<number>, b: ArrayLike<number>, t: number, ao = 0, bo = 0): T {
  const ax = a[ao],
    ay = a[ao + 1],
    az = a[ao + 2],
    aw = a[ao + 3];
  let bx = b[bo],
    by = b[bo + 1],
    bz = b[bo + 2],
    bw = b[bo + 3];
  let cos = ax * bx + ay * by + az * bz + aw * bw;
  if (cos < 0) {
    cos = -cos;
    bx = -bx;
    by = -by;
    bz = -bz;
    bw = -bw;
  }
  let k0: number, k1: number;
  if (cos > 0.9995) {
    k0 = 1 - t;
    k1 = t;
  } else {
    const th = Math.acos(Math.min(1, cos));
    const s = Math.sin(th);
    k0 = Math.sin((1 - t) * th) / s;
    k1 = Math.sin(t * th) / s;
  }
  out[0] = ax * k0 + bx * k1;
  out[1] = ay * k0 + by * k1;
  out[2] = az * k0 + bz * k1;
  out[3] = aw * k0 + bw * k1;
  return quatNormalize(out, out);
}

/** A quaternion turning `deg` degrees about an axis. */
export function quatAxisAngle(axis: Vec3, deg: number): Quat {
  const l = Math.hypot(axis[0], axis[1], axis[2]) || 1;
  const h = (deg * Math.PI) / 360;
  const s = Math.sin(h) / l;
  return [axis[0] * s, axis[1] * s, axis[2] * s, Math.cos(h)];
}

/** Transform the point (x, y, z) by m into out[o..o+2]. */
export function transformPoint(m: ArrayLike<number>, x: number, y: number, z: number, out: Nums, o = 0): void {
  out[o] = m[0] * x + m[4] * y + m[8] * z + m[12];
  out[o + 1] = m[1] * x + m[5] * y + m[9] * z + m[13];
  out[o + 2] = m[2] * x + m[6] * y + m[10] * z + m[14];
}

/** The 3 × 3 matrix (column-major, 9 numbers) that turns normals the way m turns shapes (inverse transpose). */
export function normalMatrix(m: ArrayLike<number>, out: Float64Array = new Float64Array(9)): Float64Array {
  const a = m[0],
    b = m[1],
    c = m[2],
    d = m[4],
    e = m[5],
    f = m[6],
    g = m[8],
    h = m[9],
    i = m[10];
  // Cofactor matrix: the inverse transpose up to a scale (normals are normalised afterwards anyway).
  out[0] = e * i - f * h;
  out[1] = f * g - d * i;
  out[2] = d * h - e * g;
  out[3] = c * h - b * i;
  out[4] = a * i - c * g;
  out[5] = b * g - a * h;
  out[6] = b * f - c * e;
  out[7] = c * d - a * f;
  out[8] = a * e - b * d;
  // The cofactors are the inverse transpose times the determinant: keep normals pointing out when m mirrors.
  if (a * out[0] + d * out[3] + g * out[6] < 0) for (let k = 0; k < 9; k++) out[k] = -out[k];
  return out;
}
