/**
 * Posing a model: the world matrix of every node, and every skin's joint
 * matrices, at a moment of one of its animations (or at rest). Plus skinning on
 * the CPU (the sprite renderer and bounds use it; a GPU renderer would upload
 * `joints` and skin in its vertex shader instead).
 *
 * A skinned vertex goes to world space as Σ weight × joints[skin][joint] × position;
 * the skinned piece's own node matrix is not used (glTF's rule). Any other piece
 * goes to world space by its node's world matrix.
 */
import { det3, fromTRS, identity, multiply, normalMatrix, slerp } from './math';
import type { AnimationChannel, MeshPrim, ModelData } from './types';

export interface Pose {
  /** 16 numbers per node: its world matrix (column-major). */
  world: Float32Array;
  /** Per skin, 16 numbers per joint: the joint's world matrix × its inverse bind matrix. */
  joints: Float32Array[];
}

export interface PoseOptions {
  /** Wrap `time` round the animation's length (for looping animations). Default false: `time` is held between 0 and the length. */
  loop?: boolean;
}

/** Nodes ordered parents first (cached per model). */
const orders = new WeakMap<ModelData, Int32Array>();
function nodeOrder(m: ModelData): Int32Array {
  let o = orders.get(m);
  if (o && o.length === m.nodes.length) return o;
  const n = m.nodes.length;
  const out: number[] = [];
  const seen = new Uint8Array(n);
  const visit = (start: number) => {
    const stack = [start];
    while (stack.length) {
      const i = stack.pop()!;
      if (seen[i]) continue;
      seen[i] = 1;
      out.push(i);
      for (const c of m.nodes[i].children) if (c >= 0 && c < n && !seen[c]) stack.push(c);
    }
  };
  for (let i = 0; i < n; i++) if (m.nodes[i].parent < 0) visit(i);
  for (let i = 0; i < n; i++) if (!seen[i]) visit(i); // a loop in the file: start it anywhere
  o = Int32Array.from(out);
  orders.set(m, o);
  return o;
}

const SCRATCH = new Float64Array(16);

/** Write one channel's value at time t into out[0..comp-1]. */
export function sampleChannel(ch: AnimationChannel, t: number, out: Float64Array | number[]): void {
  const comp = ch.path === 'rotation' ? 4 : 3;
  const times = ch.times;
  const n = times.length;
  if (!n) return;
  const cubic = ch.interpolation === 'CUBICSPLINE';
  const valueAt = (k: number, c: number) => ch.values[cubic ? (k * 3 + 1) * comp + c : k * comp + c];
  if (n === 1 || t <= times[0] || t >= times[n - 1]) {
    const k = n === 1 || t <= times[0] ? 0 : n - 1;
    for (let c = 0; c < comp; c++) out[c] = valueAt(k, c);
    if (comp === 4) normalize4(out);
    return;
  }
  // The key at or before t.
  let lo = 0,
    hi = n - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (times[mid] <= t) lo = mid;
    else hi = mid;
  }
  const t0 = times[lo],
    t1 = times[lo + 1];
  const dt = t1 - t0;
  const u = dt > 0 ? (t - t0) / dt : 0;
  if (ch.interpolation === 'STEP') {
    for (let c = 0; c < comp; c++) out[c] = valueAt(lo, c);
    if (comp === 4) normalize4(out);
    return;
  }
  if (cubic) {
    const u2 = u * u,
      u3 = u2 * u;
    const h00 = 2 * u3 - 3 * u2 + 1,
      h10 = u3 - 2 * u2 + u,
      h01 = -2 * u3 + 3 * u2,
      h11 = u3 - u2;
    const v = ch.values;
    for (let c = 0; c < comp; c++) {
      const p0 = v[(lo * 3 + 1) * comp + c];
      const m0 = v[(lo * 3 + 2) * comp + c] * dt; // out-tangent of key lo
      const p1 = v[((lo + 1) * 3 + 1) * comp + c];
      const m1 = v[(lo + 1) * 3 * comp + c] * dt; // in-tangent of key lo+1
      out[c] = h00 * p0 + h10 * m0 + h01 * p1 + h11 * m1;
    }
    if (comp === 4) normalize4(out);
    return;
  }
  if (comp === 4) {
    slerp(out, ch.values, ch.values, u, lo * 4, (lo + 1) * 4);
    return;
  }
  for (let c = 0; c < comp; c++) out[c] = ch.values[lo * comp + c] * (1 - u) + ch.values[(lo + 1) * comp + c] * u;
}

function normalize4(q: Float64Array | number[]): void {
  const l = Math.hypot(q[0], q[1], q[2], q[3]) || 1;
  for (let c = 0; c < 4; c++) q[c] /= l;
}

/**
 * The model posed `time` seconds into animation `anim` (null: at rest, as the file
 * places its nodes). Time is held between 0 and the animation's length unless
 * `opts.loop`, which wraps it round.
 */
export function poseAt(m: ModelData, anim: number | null, time: number, opts: PoseOptions = {}): Pose {
  const n = m.nodes.length;
  const T = new Float64Array(n * 3),
    R = new Float64Array(n * 4),
    S = new Float64Array(n * 3);
  const animated = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const nd = m.nodes[i];
    T.set(nd.translation, i * 3);
    R.set(nd.rotation, i * 4);
    S.set(nd.scale, i * 3);
  }
  const a = anim !== null && anim >= 0 ? m.animations[anim] : undefined;
  if (a) {
    let t = Number.isFinite(time) ? time : 0;
    const d = a.duration;
    if (opts.loop && d > 0) t = ((t % d) + d) % d;
    else t = Math.max(0, Math.min(d, t));
    const v = new Float64Array(4);
    for (const ch of a.channels) {
      if (ch.node < 0 || ch.node >= n) continue;
      sampleChannel(ch, t, v);
      animated[ch.node] = 1;
      if (ch.path === 'translation') T.set(v.subarray(0, 3), ch.node * 3);
      else if (ch.path === 'rotation') R.set(v, ch.node * 4);
      else S.set(v.subarray(0, 3), ch.node * 3);
    }
  }
  const world = new Float32Array(n * 16);
  const local = SCRATCH;
  for (const i of nodeOrder(m)) {
    const nd = m.nodes[i];
    if (nd.matrix && !animated[i]) local.set(nd.matrix);
    else fromTRS(local, T.subarray(i * 3, i * 3 + 3), R.subarray(i * 4, i * 4 + 4), S.subarray(i * 3, i * 3 + 3));
    const p = nd.parent;
    if (p >= 0 && p < n) multiply(world, world, local, p * 16, 0, i * 16);
    else world.set(local, i * 16);
  }
  const joints = m.skins.map((sk) => {
    const out = new Float32Array(sk.joints.length * 16);
    sk.joints.forEach((j, k) => {
      if (j < 0 || j >= n) identity(out.subarray(k * 16, k * 16 + 16));
      else multiply(out, world, sk.inverseBind, j * 16, k * 16, k * 16);
    });
    return out;
  });
  return { world, joints };
}

/** The model at rest: nodes where the file places them, no animation. */
export function bindPose(m: ModelData): Pose {
  return poseAt(m, null, 0);
}

/**
 * One piece's vertices in world space for a pose (skinned on the CPU when it has a skin):
 * positions (x, y, z per vertex), unit normals if asked, and `flipped`: 1 for each vertex whose
 * transform mirrors it (negative scale), so its triangles' front side is the other way round;
 * null when none is mirrored.
 */
export function posedVertices(
  m: ModelData,
  pose: Pose,
  prim: MeshPrim,
  withNormals = true,
): { positions: Float32Array; normals: Float32Array | null; flipped: Uint8Array | null } {
  const P = prim.positions;
  const N = withNormals ? (prim.normals ?? null) : null;
  const count = P.length / 3;
  const pos = new Float32Array(count * 3);
  const nrm = N ? new Float32Array(count * 3) : null;
  let flipped: Uint8Array | null = null;
  // The piece's node: places a rigid piece, and any skinned vertex no joint moves.
  const M = prim.node >= 0 && prim.node < m.nodes.length ? pose.world.subarray(prim.node * 16, prim.node * 16 + 16) : identity();
  const q = normalMatrix(M);
  const nodeMirrors = det3(M) < 0;
  const rigid = (v: number) => {
    const x = P[v * 3],
      y = P[v * 3 + 1],
      z = P[v * 3 + 2];
    pos[v * 3] = M[0] * x + M[4] * y + M[8] * z + M[12];
    pos[v * 3 + 1] = M[1] * x + M[5] * y + M[9] * z + M[13];
    pos[v * 3 + 2] = M[2] * x + M[6] * y + M[10] * z + M[14];
    if (nrm && N) {
      const nx = N[v * 3],
        ny = N[v * 3 + 1],
        nz = N[v * 3 + 2];
      const a = q[0] * nx + q[3] * ny + q[6] * nz;
      const b = q[1] * nx + q[4] * ny + q[7] * nz;
      const c = q[2] * nx + q[5] * ny + q[8] * nz;
      const l = Math.hypot(a, b, c) || 1;
      nrm[v * 3] = a / l;
      nrm[v * 3 + 1] = b / l;
      nrm[v * 3 + 2] = c / l;
    }
    if (nodeMirrors) (flipped ??= new Uint8Array(count))[v] = 1;
  };
  const skin = prim.skin >= 0 ? pose.joints[prim.skin] : undefined;
  if (!skin || !prim.joints || !prim.weights) {
    for (let v = 0; v < count; v++) rigid(v);
    return { positions: pos, normals: nrm, flipped };
  }
  const J = prim.joints,
    W = prim.weights;
  const jc = skin.length / 16;
  const mm = new Float64Array(12);
  for (let v = 0; v < count; v++) {
    mm.fill(0);
    let wsum = 0;
    for (let k = 0; k < 4; k++) {
      const w = W[v * 4 + k];
      const j = J[v * 4 + k];
      if (!(w > 0) || j >= jc) continue;
      wsum += w;
      const o = j * 16;
      for (let c = 0; c < 3; c++) {
        mm[c] += w * skin[o + c];
        mm[3 + c] += w * skin[o + 4 + c];
        mm[6 + c] += w * skin[o + 8 + c];
        mm[9 + c] += w * skin[o + 12 + c];
      }
    }
    if (!(wsum > 0)) {
      // No joint moves it: it goes where its node puts it.
      rigid(v);
      continue;
    }
    // Weights that don't add up to 1 are scaled so they do (a vertex isn't pulled towards the origin).
    if (Math.abs(wsum - 1) > 1e-6) for (let k = 0; k < 12; k++) mm[k] /= wsum;
    const x = P[v * 3],
      y = P[v * 3 + 1],
      z = P[v * 3 + 2];
    pos[v * 3] = mm[0] * x + mm[3] * y + mm[6] * z + mm[9];
    pos[v * 3 + 1] = mm[1] * x + mm[4] * y + mm[7] * z + mm[10];
    pos[v * 3 + 2] = mm[2] * x + mm[5] * y + mm[8] * z + mm[11];
    if (nrm && N) {
      const nx = N[v * 3],
        ny = N[v * 3 + 1],
        nz = N[v * 3 + 2];
      const a = mm[0] * nx + mm[3] * ny + mm[6] * nz;
      const b = mm[1] * nx + mm[4] * ny + mm[7] * nz;
      const c = mm[2] * nx + mm[5] * ny + mm[8] * nz;
      const l = Math.hypot(a, b, c) || 1;
      nrm[v * 3] = a / l;
      nrm[v * 3 + 1] = b / l;
      nrm[v * 3 + 2] = c / l;
    }
    // A skin can mirror too (a negative scale above the armature).
    const det = mm[0] * (mm[4] * mm[8] - mm[7] * mm[5]) - mm[3] * (mm[1] * mm[8] - mm[7] * mm[2]) + mm[6] * (mm[1] * mm[5] - mm[4] * mm[2]);
    if (det < 0) (flipped ??= new Uint8Array(count))[v] = 1;
  }
  return { positions: pos, normals: nrm, flipped };
}

/**
 * How far the model reaches out from the upright line through `centre` (x, z) at each height of a pose: `out[b]` is the
 * farthest sideways reach of the vertices in band b of `bands` equal bands from `bottom` up over `height` (kept if
 * larger). Vertices outside the bands count in the nearest one.
 */
export function poseGround(m: ModelData, pose: Pose, centre: [number, number], bottom: number, height: number, out: number[]): void {
  const bands = out.length;
  for (const prim of m.meshes) {
    if (!prim.indices.length) continue;
    const { positions } = posedVertices(m, pose, prim, false);
    const idx = prim.indices;
    for (let k = 0; k < idx.length; k++) {
      const o = idx[k] * 3;
      const b = Math.max(0, Math.min(bands - 1, Math.floor(((positions[o + 1] - bottom) / height) * bands)));
      const reach = Math.hypot(positions[o] - centre[0], positions[o + 2] - centre[1]);
      if (reach > out[b]) out[b] = reach;
    }
  }
}

/** The box round every piece of the model in a pose, or null when it has nothing to draw. */
export function poseBounds(m: ModelData, pose: Pose): { min: [number, number, number]; max: [number, number, number] } | null {
  const min: [number, number, number] = [Infinity, Infinity, Infinity];
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (const prim of m.meshes) {
    if (!prim.indices.length) continue;
    const { positions } = posedVertices(m, pose, prim, false);
    // Only vertices that triangles use count (files can carry unused ones).
    const idx = prim.indices;
    for (let k = 0; k < idx.length; k++) {
      const o = idx[k] * 3;
      for (let c = 0; c < 3; c++) {
        const v = positions[o + c];
        if (v < min[c]) min[c] = v;
        if (v > max[c]) max[c] = v;
      }
    }
  }
  return Number.isFinite(min[0]) ? { min, max } : null;
}
