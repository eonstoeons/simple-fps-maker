/**
 * Reading glTF 2.0 models: .glb (one binary file) and .gltf (JSON, with its data
 * embedded as data: URIs or in other files found through `resolve`).
 *
 * Read: meshes (triangles, strips and fans; points and lines skipped), every
 * accessor component type, normalised integers, byteStride, sparse accessors,
 * KHR_mesh_quantization, materials (base colour and its texture, alpha mode,
 * double-sided, KHR_materials_unlit, KHR_texture_transform, the old
 * KHR_materials_pbrSpecularGlossiness diffuse colour), embedded and external
 * images (left encoded), the node tree, skins (up to 8 influences, the
 * strongest 4 kept) and translation/rotation/scale animations.
 *
 * Not read (with a warning): morph targets and their animations, other
 * KHR_materials_* effects, KTX2/Basis textures, cameras and lights. Draco and
 * meshopt compressed files are refused with a ModelError that says how to
 * export them without compression.
 */
import { dataUri, decodeText, finishModel, guard, mimeFromName, sniffMime, warnOnce, withFlatNormals } from './common';
import { decompose } from './math';
import {
  ModelError,
  type AnimationChannel,
  type Interpolation,
  type MeshPrim,
  type ModelAnimation,
  type ModelData,
  type ModelImage,
  type ModelMaterial,
  type ModelNode,
  type ModelSkin,
  type Quat,
  type ResolveFile,
  type Vec3,
  type WrapMode,
} from './types';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Json = any;

const COMPONENT_SIZE: Record<number, number> = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 };
const TYPE_COMPONENTS: Record<string, number> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT2: 4, MAT3: 9, MAT4: 16 };
const WRAP: Record<number, WrapMode> = { 33071: 'clamp', 33648: 'mirror', 10497: 'repeat' };

const DRACO_MESSAGE =
  'This model is compressed with Draco, which can\'t be read yet. Export it again without compression (in Blender: File > Export > glTF 2.0, and turn off "Compression"), and import that.';
const MESHOPT_MESSAGE =
  "This model is compressed with meshoptimizer, which can't be read yet. Export it again without compression (for example from Blender: File > Export > glTF 2.0), and import that.";

/** Try a file name several ways: as written, URL-decoded, with forward slashes, and just its last part. */
export function tryResolve(resolve: ResolveFile | undefined, uri: string): Uint8Array | null {
  if (!resolve) return null;
  const tries = [uri];
  try {
    tries.push(decodeURIComponent(uri));
  } catch {
    /* not URL-encoded */
  }
  for (const t of tries.slice()) {
    const slashed = t.replace(/\\/g, '/');
    tries.push(slashed.replace(/^\.\//, ''), slashed.split('/').pop() ?? slashed);
  }
  for (const t of [...new Set(tries)]) {
    if (!t) continue;
    const got = resolve(t);
    if (got) return got;
  }
  return null;
}

/** A .glb file. `resolve` finds any other files it refers to (rare in a .glb). */
export function parseGLB(bytes: Uint8Array, resolve?: ResolveFile): ModelData {
  return guard('GLB', () => readGLB(bytes, resolve));
}

function readGLB(bytes: Uint8Array, resolve?: ResolveFile): ModelData {
  if (bytes.length < 12) throw new ModelError(`This GLB file is too short to be a model (it has only ${bytes.length} bytes).`);
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (dv.getUint32(0, true) !== 0x46546c67)
    throw new ModelError('This file is not a GLB model: it does not start with "glTF". It may be damaged or another kind of file.');
  const version = dv.getUint32(4, true);
  if (version === 1) throw new ModelError("This is a glTF 1.0 file, an old version that can't be read. Open it in Blender and export it again as glTF 2.0.");
  if (version !== 2) throw new ModelError(`This GLB file says it is version ${version}; only glTF 2.0 files can be read.`);
  const length = dv.getUint32(8, true);
  if (length > bytes.length)
    throw new ModelError(
      `This GLB file is cut short: it should be ${length} bytes but has only ${bytes.length}. It may not have been copied or downloaded completely.`,
    );
  let json: Json = undefined;
  let bin: Uint8Array | null = null;
  let off = 12;
  while (off + 8 <= length) {
    const clen = dv.getUint32(off, true);
    const ctype = dv.getUint32(off + 4, true);
    const start = off + 8;
    const end = start + clen;
    if (end > length) throw new ModelError('This GLB file is damaged: one of its parts runs past the end of the file.');
    if (ctype === 0x4e4f534a && json === undefined) {
      try {
        json = JSON.parse(decodeText(bytes.subarray(start, end)));
      } catch {
        throw new ModelError("This GLB file's description (its JSON part) can't be read; the file is damaged.");
      }
    } else if (ctype === 0x004e4942 && !bin) bin = bytes.subarray(start, end);
    off = end + ((4 - (clen % 4)) % 4);
  }
  if (json === undefined) throw new ModelError("This GLB file's description (its JSON part) is missing; the file is damaged.");
  return readGLTF(json, 'glb', bin, resolve);
}

/** A .gltf file (its JSON text, or the file's bytes). `resolve` finds the .bin and texture files it names. */
export function parseGLTF(json: string | Uint8Array, resolve?: ResolveFile): ModelData {
  return guard('glTF', () => readGLTFText(json, resolve));
}

function readGLTFText(json: string | Uint8Array, resolve?: ResolveFile): ModelData {
  const text = typeof json === 'string' ? json : decodeText(json);
  let parsed: Json;
  try {
    parsed = JSON.parse(text);
  } catch (e) {
    throw new ModelError(`This glTF file can't be read: its text is not valid JSON (${(e as Error).message}).`);
  }
  return readGLTF(parsed, 'gltf', null, resolve);
}

function readGLTF(json: Json, format: 'glb' | 'gltf', bin: Uint8Array | null, resolve?: ResolveFile): ModelData {
  if (typeof json !== 'object' || json === null || Array.isArray(json)) throw new ModelError("This file's description is not a glTF model.");
  const ver = String(json.asset?.version ?? '2.0');
  if (ver.startsWith('1'))
    throw new ModelError("This is a glTF 1.0 file, an old version that can't be read. Open it in Blender and export it again as glTF 2.0.");
  const warnings: string[] = [];
  const arr = (v: unknown): Json[] => (Array.isArray(v) ? v : []);
  const required: string[] = arr(json.extensionsRequired).filter((e) => typeof e === 'string');
  const used: string[] = arr(json.extensionsUsed).filter((e) => typeof e === 'string');
  if (required.includes('KHR_draco_mesh_compression')) throw new ModelError(DRACO_MESSAGE);
  if (required.includes('EXT_meshopt_compression') || required.includes('KHR_meshopt_compression')) throw new ModelError(MESHOPT_MESSAGE);
  const KNOWN = new Set([
    'KHR_mesh_quantization',
    'KHR_materials_unlit',
    'KHR_texture_transform',
    'EXT_texture_webp',
    'KHR_materials_pbrSpecularGlossiness',
    'KHR_draco_mesh_compression',
    'EXT_meshopt_compression',
    'KHR_meshopt_compression',
  ]);
  for (const e of new Set([...required, ...used])) {
    if (KNOWN.has(e)) continue;
    if (e === 'KHR_texture_basisu') warnings.push("Some textures are in KTX2/Basis format, which can't be shown; those parts are drawn in their plain colour.");
    else if (e === 'KHR_lights_punctual') warnings.push('Lights in the file are ignored (the sprite renderer has its own light).');
    else if (e.startsWith('KHR_materials_')) warnOnce(warnings, `Material effects (${e}) are ignored; only the base colour and its texture are used.`);
    else if (required.includes(e)) warnings.push(`The file needs the "${e}" extension, which isn't supported; parts of it may be missing or look wrong.`);
  }

  /* ---- Raw data: buffers, buffer views, accessors ---- */
  const buffers = arr(json.buffers);
  const bufCache = new Map<number, Uint8Array>();
  const buffer = (i: number): Uint8Array => {
    const hit = bufCache.get(i);
    if (hit) return hit;
    const b = buffers[i];
    if (!b || typeof b !== 'object') throw new ModelError(`This model is damaged: it refers to data (buffer ${i}) that is not in the file.`);
    let data: Uint8Array | null = null;
    if (b.extensions?.EXT_meshopt_compression?.fallback || b.extensions?.KHR_meshopt_compression?.fallback) throw new ModelError(MESHOPT_MESSAGE);
    if (b.uri === undefined) {
      if (format === 'glb' && i === 0) {
        if (!bin) throw new ModelError("This GLB file's binary chunk is missing; the file is damaged.");
        data = bin;
      } else throw new ModelError(`This model is damaged: its data (buffer ${i}) has no source.`);
    } else if (typeof b.uri === 'string' && b.uri.startsWith('data:')) {
      data = dataUri(b.uri)?.bytes ?? null;
      if (!data) throw new ModelError(`This model's embedded data (buffer ${i}) is damaged.`);
    } else {
      data = tryResolve(resolve, String(b.uri));
      if (!data)
        throw new ModelError(
          `This model needs the file "${b.uri}", which wasn't found. Import it together with the .gltf file, or export the model as one .glb file instead.`,
        );
    }
    if (typeof b.byteLength === 'number' && data.length < b.byteLength)
      throw new ModelError(
        format === 'glb' && i === 0
          ? "This GLB file's binary chunk is shorter than the model needs; the file is damaged."
          : `The data file "${b.uri ?? `buffer ${i}`}" is shorter than the model needs; it may be damaged or the wrong file.`,
      );
    bufCache.set(i, data);
    return data;
  };
  const views = arr(json.bufferViews);
  const view = (i: number): { bytes: Uint8Array; stride: number } => {
    const bv = views[i];
    if (!bv || typeof bv !== 'object') throw new ModelError(`This model is damaged: it refers to a part of its data (view ${i}) that is not in the file.`);
    if ((bv.extensions?.EXT_meshopt_compression || bv.extensions?.KHR_meshopt_compression) && bv.buffer === undefined) throw new ModelError(MESHOPT_MESSAGE);
    const buf = buffer(bv.buffer ?? 0);
    const off = bv.byteOffset ?? 0;
    const len = bv.byteLength ?? 0;
    if (!Number.isInteger(off) || !Number.isInteger(len) || off < 0 || len < 0 || off + len > buf.length)
      throw new ModelError(`This model is damaged: part of its data (view ${i}) runs past the end of the file.`);
    return { bytes: buf.subarray(off, off + len), stride: bv.byteStride ?? 0 };
  };

  const accessors = arr(json.accessors);
  /** Read an accessor: floats (normalised integers scaled to 0..1 or -1..1) or whole numbers. */
  const read = (i: number, kind: 'float' | 'int'): { data: Float32Array | Uint32Array; comps: number; count: number } => {
    const acc = accessors[i];
    if (!acc || typeof acc !== 'object') throw new ModelError(`This model is damaged: it refers to data (accessor ${i}) that is not in the file.`);
    const comps = TYPE_COMPONENTS[acc.type];
    const csize = COMPONENT_SIZE[acc.componentType];
    const count = acc.count;
    if (!comps || !csize || !Number.isInteger(count) || count < 0 || count > 50_000_000)
      throw new ModelError(`This model is damaged: its data (accessor ${i}) has an unknown type or size.`);
    // Check the data is really there before making room for it (a damaged count could ask for gigabytes).
    const v = acc.bufferView !== undefined ? view(acc.bufferView) : null;
    const elem = elementSize(acc.type, acc.componentType);
    const off = acc.byteOffset ?? 0;
    if (v ? count > 0 && (!Number.isInteger(off) || off < 0 || off + (v.stride || elem) * (count - 1) + elem > v.bytes.length) : count > 1_000_000)
      throw new ModelError(`This model is damaged: its data (accessor ${i}) reads past the end of the file.`);
    const out = kind === 'float' ? new Float32Array(count * comps) : new Uint32Array(count * comps);
    const norm = kind === 'float' && !!acc.normalized;
    if (v) readElements(out, v.bytes, off, v.stride, count, acc.type, acc.componentType, norm, i);
    const sp = acc.sparse;
    if (sp && typeof sp === 'object' && sp.count > 0) {
      const n = sp.count;
      if (!Number.isInteger(n) || n > count) throw new ModelError(`This model is damaged: its data (accessor ${i}) has a broken list of changes.`);
      const iv = view(sp.indices?.bufferView);
      const idx = new Uint32Array(n);
      readElements(idx, iv.bytes, sp.indices.byteOffset ?? 0, 0, n, 'SCALAR', sp.indices.componentType, false, i);
      const vv = view(sp.values?.bufferView);
      const vals = kind === 'float' ? new Float32Array(n * comps) : new Uint32Array(n * comps);
      readElements(vals, vv.bytes, sp.values.byteOffset ?? 0, 0, n, acc.type, acc.componentType, norm, i);
      for (let k = 0; k < n; k++) {
        const e = idx[k];
        if (e >= count) continue;
        for (let c = 0; c < comps; c++) out[e * comps + c] = vals[k * comps + c];
      }
    }
    return { data: out, comps, count };
  };
  const readFloat = (i: number) => read(i, 'float') as { data: Float32Array; comps: number; count: number };

  /* ---- Images ---- */
  const images: ModelImage[] = arr(json.images).map((img: Json, i: number) => {
    const name = typeof img?.name === 'string' ? img.name : typeof img?.uri === 'string' && !img.uri.startsWith('data:') ? img.uri : undefined;
    try {
      let bytes: Uint8Array | null = null;
      let mime = typeof img?.mimeType === 'string' ? img.mimeType : '';
      if (img?.bufferView !== undefined) bytes = view(img.bufferView).bytes;
      else if (typeof img?.uri === 'string' && img.uri.startsWith('data:')) {
        const d = dataUri(img.uri);
        bytes = d?.bytes ?? null;
        mime ||= d?.mime ?? '';
      } else if (typeof img?.uri === 'string') bytes = tryResolve(resolve, img.uri);
      if (!bytes || !bytes.length) {
        warnings.push(`The texture ${name ? `"${name}"` : `number ${i + 1}`} wasn't found; the parts that use it are drawn in their plain colour.`);
        return { name, mime: mime || mimeFromName(img?.uri ?? ''), bytes: new Uint8Array(0), uri: img?.uri, missing: true };
      }
      return {
        name,
        mime: sniffMime(bytes) || mime || mimeFromName(img?.uri ?? ''),
        bytes,
        ...(typeof img?.uri === 'string' && !img.uri.startsWith('data:') ? { uri: img.uri } : {}),
      };
    } catch (e) {
      if (!(e instanceof ModelError) || e.message === MESHOPT_MESSAGE) throw e;
      warnings.push(
        `The texture ${name ? `"${name}"` : `number ${i + 1}`} can't be read (${e.message}); the parts that use it are drawn in their plain colour.`,
      );
      return { name, mime: '', bytes: new Uint8Array(0), missing: true };
    }
  });

  /* ---- Materials ---- */
  const textures = arr(json.textures);
  const samplers = arr(json.samplers);
  /** Per material: which TEXCOORD set its texture uses, and its texture transform. */
  const texSet: number[] = [];
  const texTransform: (null | { offset: number[]; rotation: number; scale: number[] })[] = [];
  const materials: ModelMaterial[] = arr(json.materials).map((m: Json, i: number) => {
    const pbr = m?.pbrMetallicRoughness ?? {};
    let base = Array.isArray(pbr.baseColorFactor) ? pbr.baseColorFactor : [1, 1, 1, 1];
    let info = pbr.baseColorTexture;
    const sg = m?.extensions?.KHR_materials_pbrSpecularGlossiness;
    if (sg) {
      if (Array.isArray(sg.diffuseFactor)) base = sg.diffuseFactor;
      if (sg.diffuseTexture) info = sg.diffuseTexture;
    }
    for (const e of Object.keys(m?.extensions ?? {}))
      if (e.startsWith('KHR_materials_') && e !== 'KHR_materials_unlit' && e !== 'KHR_materials_pbrSpecularGlossiness')
        warnOnce(warnings, `Material effects (${e}) are ignored; only the base colour and its texture are used.`);
    const out: ModelMaterial = {
      name: typeof m?.name === 'string' ? m.name : `Material ${i + 1}`,
      baseColor: [0, 1, 2, 3].map((k) => (Number.isFinite(base[k]) ? Math.max(0, Math.min(1, base[k])) : 1)) as [number, number, number, number],
    };
    if (m?.doubleSided) out.doubleSided = true;
    if (m?.alphaMode === 'MASK' || m?.alphaMode === 'BLEND') out.alphaMode = m.alphaMode;
    if (m?.alphaMode === 'MASK') out.alphaCutoff = Number.isFinite(m.alphaCutoff) ? m.alphaCutoff : 0.5;
    if (m?.extensions?.KHR_materials_unlit) out.unlit = true;
    texSet[i] = 0;
    texTransform[i] = null;
    if (info && Number.isInteger(info.index)) {
      const tex = textures[info.index];
      const src = tex?.source ?? tex?.extensions?.EXT_texture_webp?.source;
      if (Number.isInteger(src) && src >= 0 && src < images.length) {
        out.texture = src;
        const s = samplers[tex.sampler];
        if (s) {
          out.wrap = [WRAP[s.wrapS] ?? 'repeat', WRAP[s.wrapT] ?? 'repeat'];
          if (s.magFilter === 9728) out.filter = 'nearest';
          else if (s.magFilter === 9729) out.filter = 'linear';
        }
      } else if (tex?.extensions?.KHR_texture_basisu) {
        warnOnce(warnings, "Some textures are in KTX2/Basis format, which can't be shown; those parts are drawn in their plain colour.");
      }
      texSet[i] = Number.isInteger(info.texCoord) ? info.texCoord : 0;
      const tt = info.extensions?.KHR_texture_transform;
      if (tt) {
        const pair = (v: unknown, def: number[]) => (Array.isArray(v) && v.length >= 2 && Number.isFinite(v[0]) && Number.isFinite(v[1]) ? [v[0], v[1]] : def);
        texTransform[i] = { offset: pair(tt.offset, [0, 0]), rotation: Number.isFinite(tt.rotation) ? tt.rotation : 0, scale: pair(tt.scale, [1, 1]) };
        if (Number.isInteger(tt.texCoord)) texSet[i] = tt.texCoord;
      }
    }
    return out;
  });

  /* ---- Nodes ---- */
  const jnodes = arr(json.nodes);
  const nodes: ModelNode[] = jnodes.map((n: Json, i: number) => {
    const num = (v: Json, len: number, def: number[]) =>
      Array.isArray(v) && v.length >= len && v.slice(0, len).every((x: unknown) => Number.isFinite(x)) ? v.slice(0, len) : def;
    const node: ModelNode = {
      name: typeof n?.name === 'string' ? n.name : `node ${i}`,
      parent: -1,
      children: arr(n?.children).filter((c: unknown) => Number.isInteger(c) && (c as number) >= 0 && (c as number) < jnodes.length && c !== i),
      translation: num(n?.translation, 3, [0, 0, 0]) as Vec3,
      rotation: num(n?.rotation, 4, [0, 0, 0, 1]) as Quat,
      scale: num(n?.scale, 3, [1, 1, 1]) as Vec3,
    };
    const mat = num(n?.matrix, 16, []);
    if (mat.length === 16) {
      node.matrix = Float32Array.from(mat);
      Object.assign(node, decompose(node.matrix));
    }
    if (Number.isInteger(n?.skin) && n.skin >= 0 && n.skin < arr(json.skins).length) node.skin = n.skin;
    return node;
  });
  nodes.forEach((n, i) => {
    n.children = n.children.filter((c) => {
      if (nodes[c].parent !== -1) {
        warnOnce(warnings, 'Some parts of the model were attached to two parents; the second link is ignored.');
        return false;
      }
      // A link that would make a loop is dropped.
      for (let p = i, steps = 0; p >= 0 && steps <= nodes.length; p = nodes[p].parent, steps++)
        if (p === c) {
          warnOnce(warnings, "The model's parts were linked in a loop; the loop is broken.");
          return false;
        }
      nodes[c].parent = i;
      return true;
    });
  });

  /* ---- Skins ---- */
  const skins: ModelSkin[] = arr(json.skins).map((s: Json, i: number) => {
    const joints: number[] = arr(s?.joints).map((j: unknown) =>
      Number.isInteger(j) && (j as number) >= 0 && (j as number) < nodes.length ? (j as number) : -1,
    );
    const inverseBind = new Float32Array(joints.length * 16);
    for (let k = 0; k < joints.length; k++) inverseBind[k * 16] = inverseBind[k * 16 + 5] = inverseBind[k * 16 + 10] = inverseBind[k * 16 + 15] = 1;
    if (s?.inverseBindMatrices !== undefined) {
      const ib = readFloat(s.inverseBindMatrices);
      if (ib.comps !== 16) warnings.push(`Skin ${i + 1}'s bind matrices are the wrong shape; it is posed without them.`);
      else {
        inverseBind.set(ib.data.subarray(0, Math.min(ib.data.length, inverseBind.length)));
        if (ib.count < joints.length) warnings.push(`Skin ${i + 1} has fewer bind matrices than joints; the rest are left as they are.`);
      }
    }
    if (joints.includes(-1)) warnings.push(`Skin ${i + 1} refers to joints that are not in the file.`);
    return { name: typeof s?.name === 'string' ? s.name : `Skin ${i + 1}`, joints, inverseBind };
  });

  /* ---- Meshes ---- */
  const jmeshes = arr(json.meshes);
  const primCache = new Map<string, Omit<MeshPrim, 'node' | 'skin'> | null>();
  const buildPrim = (mi: number, pi: number): Omit<MeshPrim, 'node' | 'skin'> | null => {
    const mesh = jmeshes[mi];
    const p = mesh?.primitives?.[pi];
    const name = (typeof mesh?.name === 'string' && mesh.name ? mesh.name : `Mesh ${mi + 1}`) + (mesh.primitives.length > 1 ? ` (${pi + 1})` : '');
    if (!p || typeof p !== 'object') return null;
    const attrs = p.attributes ?? {};
    if (p.extensions?.KHR_draco_mesh_compression) {
      const pa = accessors[attrs.POSITION];
      if (!pa || pa.bufferView === undefined) throw new ModelError(DRACO_MESSAGE);
    }
    const mode = p.mode ?? 4;
    if (mode < 4 || mode > 6) {
      warnOnce(warnings, 'Lines and points in the model are skipped; only its surfaces are drawn.');
      return null;
    }
    if (attrs.POSITION === undefined) {
      warnings.push(`"${name}" has no vertex positions; it is skipped.`);
      return null;
    }
    const pos = readFloat(attrs.POSITION);
    if (pos.comps !== 3) throw new ModelError(`This model is damaged: "${name}" has positions that are not 3D points.`);
    const vcount = pos.count;
    let normals: Float32Array | undefined;
    if (attrs.NORMAL !== undefined) {
      const nr = readFloat(attrs.NORMAL);
      if (nr.comps === 3 && nr.count === vcount) {
        normals = nr.data;
        for (let v = 0; v < vcount; v++) {
          const l = Math.hypot(normals[v * 3], normals[v * 3 + 1], normals[v * 3 + 2]);
          if (l > 0 && Math.abs(l - 1) > 1e-3) for (let c = 0; c < 3; c++) normals[v * 3 + c] /= l;
        }
      }
    }
    const material = Number.isInteger(p.material) && p.material >= 0 && p.material < materials.length ? p.material : -1;
    let uvs: Float32Array | undefined;
    const set = material >= 0 ? texSet[material] : 0;
    const uvAttr = attrs[`TEXCOORD_${set}`] ?? attrs.TEXCOORD_0;
    if (uvAttr !== undefined) {
      const uv = readFloat(uvAttr);
      if (uv.comps === 2 && uv.count === vcount) uvs = uv.data;
      const tt = material >= 0 ? texTransform[material] : null;
      if (uvs && tt) {
        const c = Math.cos(tt.rotation),
          s = Math.sin(tt.rotation);
        const [sx, sy] = tt.scale,
          [ox, oy] = tt.offset;
        const out = new Float32Array(uvs.length);
        for (let v = 0; v < vcount; v++) {
          const u0 = uvs[v * 2],
            v0 = uvs[v * 2 + 1];
          out[v * 2] = c * sx * u0 + s * sy * v0 + ox;
          out[v * 2 + 1] = -s * sx * u0 + c * sy * v0 + oy;
        }
        uvs = out;
      }
    }
    let colors: Float32Array | undefined;
    if (attrs.COLOR_0 !== undefined) {
      const col = readFloat(attrs.COLOR_0);
      if ((col.comps === 3 || col.comps === 4) && col.count === vcount) {
        colors = new Float32Array(vcount * 4);
        for (let v = 0; v < vcount; v++) {
          for (let c = 0; c < col.comps; c++) colors[v * 4 + c] = col.data[v * col.comps + c];
          if (col.comps === 3) colors[v * 4 + 3] = 1;
        }
      }
    }
    let joints: Uint16Array | undefined, weights: Float32Array | undefined;
    if (attrs.JOINTS_0 !== undefined && attrs.WEIGHTS_0 !== undefined) {
      const sets: { j: Uint32Array; w: Float32Array }[] = [];
      for (let k = 0; attrs[`JOINTS_${k}`] !== undefined && attrs[`WEIGHTS_${k}`] !== undefined; k++) {
        const j = read(attrs[`JOINTS_${k}`], 'int');
        const w = readFloat(attrs[`WEIGHTS_${k}`]);
        if (j.comps !== 4 || w.comps !== 4 || j.count !== vcount || w.count !== vcount) break;
        sets.push({ j: j.data as Uint32Array, w: w.data });
      }
      if (sets.length) {
        joints = new Uint16Array(vcount * 4);
        weights = new Float32Array(vcount * 4);
        const cj: number[] = [],
          cw: number[] = [];
        for (let v = 0; v < vcount; v++) {
          cj.length = cw.length = 0;
          for (const s of sets)
            for (let c = 0; c < 4; c++) {
              cj.push(s.j[v * 4 + c]);
              cw.push(s.w[v * 4 + c]);
            }
          // Keep the strongest four.
          const order = cw.map((_, k) => k).sort((a, b) => cw[b] - cw[a]);
          let sum = 0;
          for (let c = 0; c < 4; c++) sum += Math.max(0, cw[order[c]] ?? 0);
          for (let c = 0; c < 4; c++) {
            const k = order[c];
            joints[v * 4 + c] = k === undefined ? 0 : Math.min(65535, cj[k]);
            weights[v * 4 + c] = k === undefined || sum <= 0 ? 0 : Math.max(0, cw[k]) / sum;
          }
        }
        if (sets.length > 1) warnOnce(warnings, 'Some vertices are moved by more than 4 joints; the 4 strongest are used.');
      }
    }
    if (Array.isArray(p.targets) && p.targets.length) warnOnce(warnings, "Shape keys (morph targets) aren't supported; the model is shown in its base shape.");
    // Triangles.
    let raw: Uint32Array;
    if (p.indices !== undefined) {
      const ix = read(p.indices, 'int');
      raw = ix.data as Uint32Array;
    } else {
      raw = new Uint32Array(vcount);
      for (let v = 0; v < vcount; v++) raw[v] = v;
    }
    const tris: number[] = [];
    let bad = 0;
    const push = (a: number, b: number, c: number) => {
      if (a >= vcount || b >= vcount || c >= vcount) {
        bad++;
        return;
      }
      if (a === b || b === c || a === c) return; // degenerate (strips use these to restart)
      tris.push(a, b, c);
    };
    if (mode === 4) for (let k = 0; k + 2 < raw.length; k += 3) push(raw[k], raw[k + 1], raw[k + 2]);
    else if (mode === 5) for (let k = 0; k + 2 < raw.length; k++) k % 2 ? push(raw[k + 1], raw[k], raw[k + 2]) : push(raw[k], raw[k + 1], raw[k + 2]);
    else for (let k = 1; k + 1 < raw.length; k++) push(raw[k], raw[k + 1], raw[0]);
    if (bad) warnings.push(`"${name}" has ${bad} triangle${bad === 1 ? '' : 's'} pointing at vertices that don't exist; they are skipped.`);
    let prim: Omit<MeshPrim, 'node' | 'skin'> = {
      name,
      positions: pos.data,
      normals,
      uvs,
      colors,
      indices: Uint32Array.from(tris),
      joints,
      weights,
      material,
    };
    if (!normals) prim = withFlatNormals(prim as MeshPrim);
    return prim;
  };

  /* ---- The scene: which nodes are drawn ---- */
  const scenes = arr(json.scenes);
  let sceneIdx = Number.isInteger(json.scene) ? json.scene : 0;
  if (scenes.length && !scenes[sceneIdx]) {
    warnings.push(`The file names scene ${sceneIdx + 1}, which isn't in it; its first scene is shown.`);
    sceneIdx = 0;
  }
  let roots: number[] = arr(scenes[sceneIdx]?.nodes).filter((n: unknown) => Number.isInteger(n) && (n as number) >= 0 && (n as number) < nodes.length);
  if (!scenes.length) roots = nodes.map((n, i) => (n.parent < 0 ? i : -1)).filter((i) => i >= 0);
  const meshes: MeshPrim[] = [];
  const inScene = new Uint8Array(nodes.length);
  const stack = roots.slice();
  while (stack.length) {
    const i = stack.pop()!;
    if (inScene[i]) continue;
    inScene[i] = 1;
    stack.push(...nodes[i].children);
  }
  for (let i = 0; i < nodes.length; i++) {
    const mi = jnodes[i]?.mesh;
    if (!inScene[i] || !Number.isInteger(mi) || !jmeshes[mi]) continue;
    const list: number[] = [];
    for (let pi = 0; pi < arr(jmeshes[mi].primitives).length; pi++) {
      const key = `${mi}/${pi}`;
      if (!primCache.has(key)) primCache.set(key, buildPrim(mi, pi));
      const base = primCache.get(key);
      if (!base) continue;
      const skin = nodes[i].skin !== undefined && base.joints && base.weights ? nodes[i].skin! : -1;
      list.push(meshes.length);
      meshes.push({ ...base, node: i, skin });
    }
    if (list.length) nodes[i].mesh = list;
  }

  /* ---- Animations ---- */
  const animations: ModelAnimation[] = [];
  arr(json.animations).forEach((a: Json, ai: number) => {
    const channels: AnimationChannel[] = [];
    let duration = 0;
    const samp = arr(a?.samplers);
    for (const ch of arr(a?.channels)) {
      const path = ch?.target?.path;
      const node = ch?.target?.node;
      if (path === 'weights') {
        warnOnce(warnings, "Shape-key (morph target) animation isn't supported and is skipped.");
        continue;
      }
      if (path !== 'translation' && path !== 'rotation' && path !== 'scale') continue;
      if (!Number.isInteger(node) || node < 0 || node >= nodes.length) continue;
      const s = samp[ch.sampler];
      if (!s) continue;
      const interpolation: Interpolation = s.interpolation === 'STEP' || s.interpolation === 'CUBICSPLINE' ? s.interpolation : 'LINEAR';
      const times = readFloat(s.input).data;
      const values = readFloat(s.output).data;
      const comp = path === 'rotation' ? 4 : 3;
      const need = times.length * comp * (interpolation === 'CUBICSPLINE' ? 3 : 1);
      if (!times.length || values.length < need) {
        warnings.push(`Part of the animation "${a?.name ?? ai + 1}" is damaged (it has too few values) and is skipped.`);
        continue;
      }
      let sorted = true;
      for (let k = 1; k < times.length; k++) if (!(times[k] >= times[k - 1])) sorted = false;
      if (!sorted || !Number.isFinite(times[0])) {
        warnings.push(`Part of the animation "${a?.name ?? ai + 1}" has its times out of order and is skipped.`);
        continue;
      }
      channels.push({ node, path, times, values: values.length > need ? values.slice(0, need) : values, interpolation });
      duration = Math.max(duration, times[times.length - 1]);
    }
    animations.push({ name: typeof a?.name === 'string' && a.name ? a.name : `Animation ${ai + 1}`, duration, channels });
  });

  if (arr(json.cameras).length) warnOnce(warnings, 'Cameras in the file are ignored.');
  return finishModel({ format, meshes, materials, images, nodes, roots, skins, animations, warnings });
}

/** Bytes in one element of an accessor (matrix columns start on 4-byte boundaries). */
function elementSize(type: string, componentType: number): number {
  const comps = TYPE_COMPONENTS[type];
  const csize = COMPONENT_SIZE[componentType];
  if (!type.startsWith('MAT')) return comps * csize;
  const rows = Math.sqrt(comps);
  return Math.ceil((rows * csize) / 4) * 4 * rows;
}

/** Read `count` elements of an accessor's layout into `out` (floats, scaled when normalised, or whole numbers). */
function readElements(
  out: Float32Array | Uint32Array,
  bytes: Uint8Array,
  byteOffset: number,
  byteStride: number,
  count: number,
  type: string,
  componentType: number,
  normalized: boolean,
  accessor: number,
): void {
  const comps = TYPE_COMPONENTS[type];
  const csize = COMPONENT_SIZE[componentType];
  if (!comps || !csize) throw new ModelError(`This model is damaged: its data (accessor ${accessor}) has an unknown type.`);
  // Matrix columns start on 4-byte boundaries.
  const isMat = type.startsWith('MAT');
  const rows = isMat ? Math.sqrt(comps) : comps;
  const colBytes = isMat ? Math.ceil((rows * csize) / 4) * 4 : comps * csize;
  const elemSize = isMat ? colBytes * rows : comps * csize;
  const stride = byteStride || elemSize;
  if (count > 0 && (byteOffset < 0 || byteOffset + stride * (count - 1) + elemSize > bytes.length))
    throw new ModelError(`This model is damaged: its data (accessor ${accessor}) reads past the end of the file.`);
  const base = bytes.byteOffset + byteOffset;
  // Fast path: tightly packed, aligned 32-bit floats or ints.
  if (!isMat && stride === elemSize && csize === 4 && base % 4 === 0 && !normalized) {
    if (componentType === 5126 && out instanceof Float32Array) {
      out.set(new Float32Array(bytes.buffer, base, count * comps));
      return;
    }
    if (componentType === 5125 && out instanceof Uint32Array) {
      out.set(new Uint32Array(bytes.buffer, base, count * comps));
      return;
    }
  }
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let e = 0; e < count; e++) {
    const eo = byteOffset + e * stride;
    for (let c = 0; c < comps; c++) {
      const o = isMat ? eo + Math.floor(c / rows) * colBytes + (c % rows) * csize : eo + c * csize;
      let v: number;
      switch (componentType) {
        case 5120:
          v = dv.getInt8(o);
          if (normalized) v = Math.max(v / 127, -1);
          break;
        case 5121:
          v = dv.getUint8(o);
          if (normalized) v /= 255;
          break;
        case 5122:
          v = dv.getInt16(o, true);
          if (normalized) v = Math.max(v / 32767, -1);
          break;
        case 5123:
          v = dv.getUint16(o, true);
          if (normalized) v /= 65535;
          break;
        case 5125:
          v = dv.getUint32(o, true);
          break;
        default:
          v = dv.getFloat32(o, true);
      }
      out[e * comps + c] = v;
    }
  }
}
