/** Helpers the model readers share: text and base64 decoding, normals, and finishing a model (bounds, stats). */
import { bindPose, poseBounds } from './pose';
import { ModelError, type MeshPrim, type ModelData } from './types';

/**
 * Run a reader; anything it throws other than a ModelError (a damaged file can make typed arrays
 * or DataViews throw) becomes a plain ModelError, so callers never see a crash.
 */
export function guard<T>(kind: string, read: () => T): T {
  try {
    return read();
  } catch (e) {
    if (e instanceof ModelError) throw e;
    throw new ModelError(`This ${kind} file can't be read; it may be damaged. (${e instanceof Error ? e.message : String(e)})`);
  }
}

/** UTF-8 text from bytes (a byte-order mark is dropped). */
export function decodeText(bytes: Uint8Array): string {
  const s = new TextDecoder('utf-8').decode(bytes);
  return s.charCodeAt(0) === 0xfeff ? s.slice(1) : s;
}

const B64 = new Int16Array(128).fill(-1);
'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'.split('').forEach((c, i) => (B64[c.charCodeAt(0)] = i));
B64['-'.charCodeAt(0)] = 62;
B64['_'.charCodeAt(0)] = 63;

/** Bytes from base64 text (whitespace and padding are skipped); null if it is not base64. */
export function base64Decode(s: string): Uint8Array | null {
  const out = new Uint8Array(Math.floor((s.length * 3) / 4) + 3);
  let n = 0,
    acc = 0,
    bits = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c === 61 /* = */ || c === 32 || c === 10 || c === 13 || c === 9) continue;
    const v = c < 128 ? B64[c] : -1;
    if (v < 0) return null;
    acc = (acc << 6) | v;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out[n++] = (acc >> bits) & 255;
    }
  }
  return out.slice(0, n);
}

/** The bytes of a data: URI, or null if it is not one (or is broken). */
export function dataUri(uri: string): { bytes: Uint8Array; mime: string } | null {
  const m = /^data:([^;,]*)((?:;[^;,]*)*?)(;base64)?,(.*)$/s.exec(uri);
  if (!m) return null;
  if (m[3]) {
    const bytes = base64Decode(m[4]);
    return bytes ? { bytes, mime: m[1] } : null;
  }
  try {
    return { bytes: new TextEncoder().encode(decodeURIComponent(m[4])), mime: m[1] };
  } catch {
    return null;
  }
}

/** The kind of image the bytes are, from their first bytes ('' if unknown). */
export function sniffMime(b: Uint8Array): string {
  if (b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'image/png';
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length >= 12 && b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50)
    return 'image/webp';
  if (b.length >= 6 && b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46) return 'image/gif';
  if (b.length >= 2 && b[0] === 0x42 && b[1] === 0x4d) return 'image/bmp';
  if (b.length >= 12 && b[0] === 0xab && b[1] === 0x4b && b[2] === 0x54 && b[3] === 0x58) return 'image/ktx2';
  return '';
}

/** The image type a file name suggests ('' if unknown). */
export function mimeFromName(name: string): string {
  const ext = /\.([a-z0-9]+)(?:[?#].*)?$/i.exec(name)?.[1]?.toLowerCase() ?? '';
  return (
    (
      { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', bmp: 'image/bmp', ktx2: 'image/ktx2' } as Record<
        string,
        string
      >
    )[ext] ?? ''
  );
}

/**
 * A piece with flat normals: every triangle gets its own three vertices (other attributes are
 * copied), each with the triangle's facing. glTF asks for this when a file has no normals.
 */
export function withFlatNormals(p: MeshPrim): MeshPrim {
  const idx = p.indices;
  const n = idx.length;
  const copy = <T extends Float32Array | Uint16Array>(src: T | undefined, k: number, make: (len: number) => T): T | undefined => {
    if (!src) return undefined;
    const out = make(n * k);
    for (let i = 0; i < n; i++) for (let c = 0; c < k; c++) out[i * k + c] = src[idx[i] * k + c];
    return out;
  };
  const f32 = (len: number) => new Float32Array(len);
  const positions = copy(p.positions, 3, f32)!;
  const normals = new Float32Array(n * 3);
  for (let t = 0; t < n; t += 3) {
    const o = t * 3;
    const ux = positions[o + 3] - positions[o],
      uy = positions[o + 4] - positions[o + 1],
      uz = positions[o + 5] - positions[o + 2];
    const vx = positions[o + 6] - positions[o],
      vy = positions[o + 7] - positions[o + 1],
      vz = positions[o + 8] - positions[o + 2];
    let nx = uy * vz - uz * vy,
      ny = uz * vx - ux * vz,
      nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz);
    if (l > 0) {
      nx /= l;
      ny /= l;
      nz /= l;
    } else {
      nx = 0;
      ny = 1;
      nz = 0;
    }
    for (let k = 0; k < 3; k++) {
      normals[o + k * 3] = nx;
      normals[o + k * 3 + 1] = ny;
      normals[o + k * 3 + 2] = nz;
    }
  }
  const indices = new Uint32Array(n);
  for (let i = 0; i < n; i++) indices[i] = i;
  return {
    ...p,
    positions,
    normals,
    uvs: copy(p.uvs, 2, f32),
    colors: copy(p.colors, 4, f32),
    joints: copy(p.joints, 4, (len) => new Uint16Array(len)),
    weights: copy(p.weights, 4, f32),
    indices,
  };
}

/**
 * Smooth normals: each vertex gets the area-weighted average facing of the triangles round it.
 * `groupOf` (optional) gives vertices that sit at the same place the same group number, so they
 * are smoothed together even when their texture coordinates differ.
 */
export function smoothNormals(positions: Float32Array, indices: Uint32Array, groupOf?: Int32Array): Float32Array {
  const count = positions.length / 3;
  let groups = count;
  if (groupOf) {
    groups = 0;
    for (let i = 0; i < groupOf.length; i++) if (groupOf[i] >= groups) groups = groupOf[i] + 1;
  }
  const acc = new Float64Array(groups * 3);
  const g = (v: number) => (groupOf ? groupOf[v] : v);
  for (let t = 0; t + 2 < indices.length; t += 3) {
    const a = indices[t] * 3,
      b = indices[t + 1] * 3,
      c = indices[t + 2] * 3;
    const ux = positions[b] - positions[a],
      uy = positions[b + 1] - positions[a + 1],
      uz = positions[b + 2] - positions[a + 2];
    const vx = positions[c] - positions[a],
      vy = positions[c + 1] - positions[a + 1],
      vz = positions[c + 2] - positions[a + 2];
    const nx = uy * vz - uz * vy,
      ny = uz * vx - ux * vz,
      nz = ux * vy - uy * vx;
    for (const v of [indices[t], indices[t + 1], indices[t + 2]]) {
      const o = g(v) * 3;
      acc[o] += nx;
      acc[o + 1] += ny;
      acc[o + 2] += nz;
    }
  }
  const out = new Float32Array(count * 3);
  for (let v = 0; v < count; v++) {
    const o = g(v) * 3;
    const l = Math.hypot(acc[o], acc[o + 1], acc[o + 2]);
    if (l > 0) {
      out[v * 3] = acc[o] / l;
      out[v * 3 + 1] = acc[o + 1] / l;
      out[v * 3 + 2] = acc[o + 2] / l;
    } else out[v * 3 + 1] = 1;
  }
  return out;
}

/** Fill in a model's bounds (its rest pose) and stats, and check its skinned pieces. */
export function finishModel(m: Omit<ModelData, 'bounds' | 'stats'>): ModelData {
  const model = m as ModelData;
  // Skinned pieces must point at joints their skin has.
  for (const p of model.meshes) {
    if (p.skin < 0) continue;
    const skin = model.skins[p.skin];
    if (!skin || !p.joints || !p.weights) {
      p.skin = -1;
      continue;
    }
    const jc = skin.joints.length;
    // The weights may be shared with other uses of the same mesh (with another skin): change a copy.
    let W = p.weights;
    for (let v = 0; v < p.joints.length / 4; v++) {
      let changed = false;
      for (let k = 0; k < 4; k++) {
        const i = v * 4 + k;
        if (p.joints[i] >= jc && W[i] > 0) {
          if (W === p.weights) W = p.weights.slice();
          W[i] = 0;
          changed = true;
        }
      }
      if (!changed) continue;
      // The joints that are left share the whole weight.
      const sum = W[v * 4] + W[v * 4 + 1] + W[v * 4 + 2] + W[v * 4 + 3];
      if (sum > 0) for (let k = 0; k < 4; k++) W[v * 4 + k] /= sum;
    }
    if (W !== p.weights) {
      p.weights = W;
      model.warnings.push(`"${p.name}" uses joints its skin does not have; those joints are ignored.`);
    }
  }
  model.bounds = poseBounds(model, bindPose(model)) ?? { min: [0, 0, 0], max: [0, 0, 0] };
  const joints = new Set<number>();
  for (const s of model.skins) for (const j of s.joints) joints.add(j);
  let triangles = 0,
    vertices = 0;
  for (const p of model.meshes) {
    triangles += p.indices.length / 3;
    vertices += p.positions.length / 3;
  }
  model.stats = {
    triangles,
    vertices,
    meshes: model.meshes.length,
    materials: model.materials.length,
    textures: model.images.length,
    animations: model.animations.length,
    joints: joints.size,
  };
  return model;
}

/** Add a warning once. */
export function warnOnce(list: string[], msg: string): void {
  if (!list.includes(msg)) list.push(msg);
}
