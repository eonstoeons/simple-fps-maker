/**
 * Reading Wavefront OBJ models with their MTL material files.
 *
 * Read: v (with optional vertex colours), vt, vn, f (any polygon, fanned into
 * triangles; negative indices count back from the end), o / g / usemtl (each
 * object, group and material becomes its own piece), s (smoothing: faces
 * without normals are smoothed when it is on, flat when it is off), mtllib
 * (Kd colour, d / Tr see-through, map_Kd texture found through `resolve`).
 * Texture v is flipped so (0, 0) is the image's top-left, like glTF.
 *
 * Not read: lines, points, curves, other MTL maps (bump, specular…).
 * A textured OBJ material cuts out pixels whose alpha is below half (MASK),
 * the usual meaning of a PNG with holes in an OBJ model.
 */
import { decodeText, finishModel, guard, mimeFromName, sniffMime, smoothNormals, warnOnce, withFlatNormals } from './common';
import { tryResolve } from './gltf';
import { ModelError, type MeshPrim, type ModelData, type ModelImage, type ModelMaterial, type ResolveFile } from './types';

const srgbToLinear = (c: number) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));

interface Builder {
  name: string;
  material: number;
  keys: Map<string, number>;
  pos: number[];
  uv: number[];
  nrm: number[];
  col: number[];
  /** The file's position number of each vertex (to smooth across texture seams). */
  src: number[];
  idx: number[];
  hasUv: boolean;
  missingNormal: boolean;
  hasColor: boolean;
  smooth: number;
  flat: number;
}

/** An .obj file's text (or bytes). `resolve` finds its .mtl files and textures by the names written in it. */
export function parseOBJ(text: string | Uint8Array, resolve?: ResolveFile, name = 'OBJ model'): ModelData {
  return guard('OBJ', () => readOBJ(text, resolve, name));
}

function readOBJ(text: string | Uint8Array, resolve: ResolveFile | undefined, name: string): ModelData {
  const src = typeof text === 'string' ? text : decodeText(text);
  const warnings: string[] = [];
  const P: number[] = [],
    C: number[] = [],
    T: number[] = [],
    N: number[] = [];
  let anyColor = false;
  const materials: ModelMaterial[] = [];
  const matIndex = new Map<string, number>();
  const images: ModelImage[] = [];
  const imageIndex = new Map<string, number>();
  const builders = new Map<string, Builder>();
  let object = '',
    group = '',
    material = -1,
    smooth = false;
  let cur: Builder | null = null;
  let badFaces = 0;

  const loadMtl = (file: string) => {
    const bytes = tryResolve(resolve, file);
    if (!bytes) {
      warnOnce(warnings, `The material file "${file}" wasn't found; the model is drawn in plain colours.`);
      return;
    }
    let m: ModelMaterial | null = null;
    for (const raw of decodeText(bytes).split(/\r?\n/)) {
      const line = raw.trim();
      if (!line || line[0] === '#') continue;
      const sp = line.search(/\s/);
      const key = (sp < 0 ? line : line.slice(0, sp)).toLowerCase();
      const rest = sp < 0 ? '' : line.slice(sp + 1).trim();
      const nums = () => rest.split(/\s+/).map(Number);
      if (key === 'newmtl') {
        m = { name: rest || `Material ${materials.length + 1}`, baseColor: [0.8, 0.8, 0.8, 1] };
        if (matIndex.has(m.name)) materials[matIndex.get(m.name)!] = m;
        else {
          matIndex.set(m.name, materials.length);
          materials.push(m);
        }
      } else if (!m) continue;
      else if (key === 'kd') {
        const [r, g, b] = nums();
        if ([r, g, b].every(Number.isFinite)) m.baseColor = [r, g, b, m.baseColor[3]].map((v) => Math.max(0, Math.min(1, v))) as ModelMaterial['baseColor'];
      } else if (key === 'd') {
        const d = nums()[0];
        if (Number.isFinite(d)) m.baseColor[3] = Math.max(0, Math.min(1, d));
      } else if (key === 'tr') {
        const t = nums()[0];
        if (Number.isFinite(t)) m.baseColor[3] = Math.max(0, Math.min(1, 1 - t));
      } else if (key === 'map_kd') {
        const file = mapFileName(rest);
        if (!file) continue;
        if (!imageIndex.has(file)) {
          const img = tryResolve(resolve, file);
          imageIndex.set(file, images.length);
          if (img) images.push({ name: file, mime: sniffMime(img) || mimeFromName(file), bytes: img, uri: file });
          else {
            images.push({ name: file, mime: mimeFromName(file), bytes: new Uint8Array(0), uri: file, missing: true });
            warnings.push(`The texture "${file}" wasn't found; the parts that use it are drawn in their plain colour.`);
          }
        }
        m.texture = imageIndex.get(file);
      } else if (key === 'map_d') warnOnce(warnings, "Separate see-through maps (map_d) are ignored; a texture's own alpha is used.");
    }
  };

  const builder = (): Builder => {
    const key = `${object}\u0000${group}\u0000${material}`;
    let b = builders.get(key);
    if (!b) {
      const label = [object, group].filter((s, i, a) => s && a.indexOf(s) === i).join(' / ') || name;
      const mat = material >= 0 ? materials[material].name : '';
      b = {
        name: mat ? `${label} (${mat})` : label,
        material,
        keys: new Map(),
        pos: [],
        uv: [],
        nrm: [],
        col: [],
        src: [],
        idx: [],
        hasUv: false,
        missingNormal: false,
        hasColor: false,
        smooth: 0,
        flat: 0,
      };
      builders.set(key, b);
    }
    return b;
  };

  const lines = src.split(/\r?\n/);
  for (let li = 0; li < lines.length; li++) {
    let line = lines[li];
    while (line.endsWith('\\') && li + 1 < lines.length) line = line.slice(0, -1) + ' ' + lines[++li];
    line = line.trim();
    if (!line || line[0] === '#') continue;
    const sp = line.search(/\s/);
    const key = sp < 0 ? line : line.slice(0, sp);
    const rest = sp < 0 ? '' : line.slice(sp + 1).trim();
    switch (key) {
      case 'v': {
        const n = rest.split(/\s+/).map(Number);
        P.push(n[0] || 0, n[1] || 0, n[2] || 0);
        if (n.length >= 6 && n.slice(3, 6).every(Number.isFinite)) {
          const scale = n[3] > 1 || n[4] > 1 || n[5] > 1 ? 1 / 255 : 1;
          C.push(srgbToLinear(n[3] * scale), srgbToLinear(n[4] * scale), srgbToLinear(n[5] * scale));
          anyColor = true;
        } else C.push(1, 1, 1);
        break;
      }
      case 'vt': {
        const n = rest.split(/\s+/).map(Number);
        T.push(n[0] || 0, 1 - (n[1] || 0));
        break;
      }
      case 'vn': {
        const n = rest.split(/\s+/).map(Number);
        const l = Math.hypot(n[0] || 0, n[1] || 0, n[2] || 0) || 1;
        N.push((n[0] || 0) / l, (n[1] || 0) / l, (n[2] || 0) / l);
        break;
      }
      case 'f': {
        cur ??= builder();
        const corners: number[] = [];
        let ok = true;
        for (const tok of rest.split(/\s+/)) {
          const [vs, ts, ns] = tok.split('/');
          const ref = (s: string | undefined, count: number) => {
            if (s === undefined || s === '') return -1;
            const i = parseInt(s, 10);
            if (!Number.isFinite(i) || i === 0) return -2;
            const r = i < 0 ? count + i : i - 1;
            return r >= 0 && r < count ? r : -2;
          };
          const vi = ref(vs, P.length / 3),
            ti = ref(ts, T.length / 2),
            ni = ref(ns, N.length / 3);
          if (vi < 0 || ti === -2 || ni === -2) {
            ok = false;
            break;
          }
          const k = `${vi}/${ti}/${ni}`;
          let out = cur.keys.get(k);
          if (out === undefined) {
            out = cur.pos.length / 3;
            cur.keys.set(k, out);
            cur.pos.push(P[vi * 3], P[vi * 3 + 1], P[vi * 3 + 2]);
            cur.col.push(C[vi * 3], C[vi * 3 + 1], C[vi * 3 + 2], 1);
            cur.src.push(vi);
            if (ti >= 0) {
              cur.uv.push(T[ti * 2], T[ti * 2 + 1]);
              cur.hasUv = true;
            } else cur.uv.push(0, 0);
            if (ni >= 0) cur.nrm.push(N[ni * 3], N[ni * 3 + 1], N[ni * 3 + 2]);
            else {
              cur.nrm.push(0, 0, 0);
              cur.missingNormal = true;
            }
          }
          corners.push(out);
        }
        if (!ok || corners.length < 3) {
          badFaces++;
          break;
        }
        if (smooth) cur.smooth++;
        else cur.flat++;
        for (let k = 1; k + 1 < corners.length; k++) {
          const a = corners[0],
            b = corners[k],
            c = corners[k + 1];
          if (a !== b && b !== c && a !== c) cur.idx.push(a, b, c);
        }
        break;
      }
      case 'o':
        object = rest;
        group = '';
        cur = null;
        break;
      case 'g':
        group = rest;
        cur = null;
        break;
      case 'usemtl': {
        let mi = matIndex.get(rest);
        if (mi === undefined) {
          mi = materials.length;
          matIndex.set(rest, mi);
          materials.push({ name: rest || `Material ${mi + 1}`, baseColor: [0.8, 0.8, 0.8, 1] });
        }
        material = mi;
        cur = null;
        break;
      }
      case 's':
        smooth = !(rest === 'off' || rest === '0' || rest === '');
        break;
      case 'mtllib':
        for (const f of splitFileList(rest)) loadMtl(f);
        break;
      default:
        break;
    }
  }
  if (badFaces)
    warnings.push(`${badFaces} face${badFaces === 1 ? '' : 's'} pointed at vertices that don't exist and ${badFaces === 1 ? 'was' : 'were'} skipped.`);
  if (!P.length) throw new ModelError('This OBJ file has no vertices: there is nothing in it to draw.');

  // Textured materials: Kd 0 0 0 with a texture is a common export slip (it would draw black).
  for (const m of materials) {
    if (m.texture !== undefined) {
      if (m.baseColor[0] === 0 && m.baseColor[1] === 0 && m.baseColor[2] === 0) m.baseColor = [1, 1, 1, m.baseColor[3]];
      m.alphaMode = 'MASK';
      m.alphaCutoff = 0.5;
    }
    if (m.baseColor[3] < 1) m.alphaMode = 'BLEND';
  }

  const meshes: MeshPrim[] = [];
  for (const b of builders.values()) {
    if (!b.idx.length) continue;
    let prim: MeshPrim = {
      name: b.name,
      positions: Float32Array.from(b.pos),
      normals: b.missingNormal ? undefined : Float32Array.from(b.nrm),
      uvs: b.hasUv ? Float32Array.from(b.uv) : undefined,
      colors: anyColor ? Float32Array.from(b.col) : undefined,
      indices: Uint32Array.from(b.idx),
      material: b.material,
      node: 0,
      skin: -1,
    };
    if (b.missingNormal) {
      if (b.smooth > b.flat) prim.normals = smoothNormals(prim.positions, prim.indices, Int32Array.from(b.src));
      else prim = withFlatNormals(prim);
    }
    meshes.push(prim);
  }
  const usedMaterials = new Set(meshes.map((p) => p.material));
  if (materials.length && ![...usedMaterials].some((i) => i >= 0)) warnOnce(warnings, 'No faces use the materials in the material file.');
  return finishModel({
    format: 'obj',
    meshes,
    materials,
    images,
    nodes: [{ name, parent: -1, children: [], translation: [0, 0, 0], rotation: [0, 0, 0, 1], scale: [1, 1, 1], mesh: meshes.map((_, i) => i) }],
    roots: [0],
    skins: [],
    animations: [],
    warnings,
  });
}

/** The file name in a map_Kd line, after any options (-s 1 1 1, -clamp on…). */
function mapFileName(rest: string): string {
  const ARGS: Record<string, number> = {
    '-blendu': 1,
    '-blendv': 1,
    '-bm': 1,
    '-boost': 1,
    '-cc': 1,
    '-clamp': 1,
    '-imfchan': 1,
    '-mm': 2,
    '-o': 3,
    '-s': 3,
    '-t': 3,
    '-texres': 1,
  };
  const toks = rest.split(/\s+/);
  let i = 0;
  while (i < toks.length && ARGS[toks[i].toLowerCase()] !== undefined) {
    const want = ARGS[toks[i].toLowerCase()];
    i++;
    // -o, -s and -t take 1 to 3 numbers.
    let took = 0;
    while (took < want && i < toks.length && (want !== 3 || took === 0 || /^-?[\d.]+$/.test(toks[i]))) {
      i++;
      took++;
    }
  }
  return toks.slice(i).join(' ').trim();
}

/** mtllib can list several files; names with spaces are kept together when the whole line ends in .mtl once. */
function splitFileList(rest: string): string[] {
  const matches = rest.match(/\.mtl\b/gi);
  if (!matches || matches.length <= 1) return rest ? [rest] : [];
  return rest.split(/\s+/).filter(Boolean);
}
