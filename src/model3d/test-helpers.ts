/**
 * Test helpers for src/model3d (node only: uses node:zlib). Not used by the app.
 * A minimal GLB/glTF writer, a PNG encoder, and small models built in code.
 */
import { deflateSync } from 'node:zlib';
import { quatAxisAngle } from './math';
import type { RGBAImage } from './types';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Typed = Float32Array | Uint32Array | Uint16Array | Uint8Array | Int16Array | Int8Array;
const CT: [new (...a: any[]) => Typed, number][] = [
  [Float32Array, 5126],
  [Uint32Array, 5125],
  [Uint16Array, 5123],
  [Int16Array, 5122],
  [Uint8Array, 5121],
  [Int8Array, 5120],
];

/** Builds glTF JSON plus one binary buffer. */
export class GltfBuilder {
  json: any = { asset: { version: '2.0', generator: 'model3d tests' }, buffers: [{ byteLength: 0 }], bufferViews: [], accessors: [] };
  private parts: Uint8Array[] = [];
  private length = 0;

  /** Add raw bytes as a buffer view (4-byte aligned). Returns its index. */
  view(bytes: Uint8Array, stride?: number): number {
    const pad = (4 - (this.length % 4)) % 4;
    if (pad) {
      this.parts.push(new Uint8Array(pad));
      this.length += pad;
    }
    const v: any = { buffer: 0, byteOffset: this.length, byteLength: bytes.length };
    if (stride) v.byteStride = stride;
    this.parts.push(bytes.slice());
    this.length += bytes.length;
    this.json.bufferViews.push(v);
    return this.json.bufferViews.length - 1;
  }

  /** Add a typed array as an accessor in its own view. */
  accessor(data: Typed, type: string, opts: { normalized?: boolean; count?: number } = {}): number {
    const comps = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 }[type]!;
    const ct = CT.find(([C]) => data instanceof C)![1];
    const bv = this.view(new Uint8Array(data.buffer, data.byteOffset, data.byteLength));
    const acc: any = { bufferView: bv, componentType: ct, count: opts.count ?? data.length / comps, type };
    if (opts.normalized) acc.normalized = true;
    this.json.accessors.push(acc);
    return this.json.accessors.length - 1;
  }

  /** An accessor reading a view that is already there. */
  accessorIn(view: number, componentType: number, count: number, type: string, byteOffset = 0): number {
    this.json.accessors.push({ bufferView: view, byteOffset, componentType, count, type });
    return this.json.accessors.length - 1;
  }

  bin(): Uint8Array {
    const out = new Uint8Array(Math.ceil(this.length / 4) * 4);
    let o = 0;
    for (const p of this.parts) {
      out.set(p, o);
      o += p.length;
    }
    return out;
  }

  /** The model as a .glb file. */
  glb(opts: { noBin?: boolean } = {}): Uint8Array {
    const bin = this.bin();
    this.json.buffers[0].byteLength = this.length;
    const jsonBytes = new TextEncoder().encode(JSON.stringify(this.json));
    const jlen = Math.ceil(jsonBytes.length / 4) * 4;
    const total = 12 + 8 + jlen + (opts.noBin ? 0 : 8 + bin.length);
    const out = new Uint8Array(total);
    const dv = new DataView(out.buffer);
    dv.setUint32(0, 0x46546c67, true);
    dv.setUint32(4, 2, true);
    dv.setUint32(8, total, true);
    dv.setUint32(12, jlen, true);
    dv.setUint32(16, 0x4e4f534a, true);
    out.fill(0x20, 20, 20 + jlen);
    out.set(jsonBytes, 20);
    if (!opts.noBin) {
      dv.setUint32(20 + jlen, bin.length, true);
      dv.setUint32(24 + jlen, 0x004e4942, true);
      out.set(bin, 28 + jlen);
    }
    return out;
  }

  /** The model as .gltf text with its buffer in a separate file `binName` (or embedded as a data: URI when binName is omitted). */
  gltf(binName?: string): { text: string; bin: Uint8Array } {
    const bin = this.bin();
    const json = JSON.parse(JSON.stringify(this.json));
    json.buffers[0].byteLength = this.length;
    json.buffers[0].uri = binName ?? `data:application/octet-stream;base64,${Buffer.from(bin.subarray(0, this.length)).toString('base64')}`;
    return { text: JSON.stringify(json), bin: bin.subarray(0, this.length) };
  }
}

const CRC = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC[(c ^ bytes[i]) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** RGBA pixels as a PNG file. */
export function encodePNG(img: RGBAImage): Uint8Array {
  const { width: w, height: h } = img;
  const raw = new Uint8Array((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) raw.set(img.data.subarray(y * w * 4, (y + 1) * w * 4), y * (w * 4 + 1) + 1);
  const chunk = (type: string, data: Uint8Array) => {
    const out = new Uint8Array(12 + data.length);
    const dv = new DataView(out.buffer);
    dv.setUint32(0, data.length);
    for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
    out.set(data, 8);
    dv.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
    return out;
  };
  const ihdr = new Uint8Array(13);
  const dv = new DataView(ihdr.buffer);
  dv.setUint32(0, w);
  dv.setUint32(4, h);
  ihdr.set([8, 6, 0, 0, 0], 8);
  const parts = [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', new Uint8Array(0))];
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

/** A picture from rows of [r, g, b, a]. */
export function image(w: number, h: number, px: [number, number, number, number][]): RGBAImage {
  const data = new Uint8ClampedArray(w * h * 4);
  px.forEach((p, i) => data.set(p, i * 4));
  return { width: w, height: h, data };
}

export const RED: [number, number, number, number] = [255, 0, 0, 255];
export const GREEN: [number, number, number, number] = [0, 255, 0, 255];
export const BLUE: [number, number, number, number] = [0, 0, 255, 255];
export const YELLOW: [number, number, number, number] = [255, 255, 0, 255];

/** The cube's 2 × 2 texture: red, green (top row), blue, yellow (bottom row). */
export const CUBE_TEXTURE = image(2, 2, [RED, GREEN, BLUE, YELLOW]);

type V3 = [number, number, number];
/** Each face: outward normal, the two axes across it (s × t = normal) and the texel it shows. */
const FACES: { n: V3; s: V3; t: V3; texel: [number, number] }[] = [
  { n: [0, 0, 1], s: [1, 0, 0], t: [0, 1, 0], texel: [0, 0] }, // front: red
  { n: [0, 0, -1], s: [-1, 0, 0], t: [0, 1, 0], texel: [0, 1] }, // back: blue
  { n: [1, 0, 0], s: [0, 0, -1], t: [0, 1, 0], texel: [1, 0] }, // left side (+X): green
  { n: [-1, 0, 0], s: [0, 0, 1], t: [0, 1, 0], texel: [1, 0] }, // right side (-X): green
  { n: [0, 1, 0], s: [1, 0, 0], t: [0, 0, -1], texel: [1, 1] }, // top: yellow
  { n: [0, -1, 0], s: [1, 0, 0], t: [0, 0, 1], texel: [1, 1] }, // bottom: yellow
];

/**
 * A unit cube (sides 1, standing on y = 0: its node is moved up by 0.5) with a 2 × 2 PNG
 * texture: front red, back blue, sides green, top and bottom yellow. Positions and normals
 * share one interleaved view (byteStride 24); indices are 16-bit.
 */
export function cubeGLB(opts: { alpha?: 'BLEND' | 'MASK'; baseAlpha?: number } = {}): Uint8Array {
  const g = new GltfBuilder();
  const inter = new Float32Array(24 * 6);
  const uvs = new Float32Array(24 * 2);
  const idx = new Uint16Array(36);
  FACES.forEach((f, fi) => {
    const corners: [number, number][] = [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ];
    corners.forEach(([a, b], k) => {
      const v = fi * 4 + k;
      for (let c = 0; c < 3; c++) {
        inter[v * 6 + c] = f.n[c] * 0.5 + f.s[c] * 0.5 * a + f.t[c] * 0.5 * b;
        inter[v * 6 + 3 + c] = f.n[c];
      }
      // Inside the face's texel, away from its edges. v grows downwards (glTF).
      uvs[v * 2] = f.texel[0] * 0.5 + (a < 0 ? 0.1 : 0.4);
      uvs[v * 2 + 1] = f.texel[1] * 0.5 + (b < 0 ? 0.4 : 0.1);
    });
    idx.set([fi * 4, fi * 4 + 1, fi * 4 + 2, fi * 4, fi * 4 + 2, fi * 4 + 3], fi * 6);
  });
  const iv = g.view(new Uint8Array(inter.buffer), 24);
  const pos = g.accessorIn(iv, 5126, 24, 'VEC3', 0);
  const nrm = g.accessorIn(iv, 5126, 24, 'VEC3', 12);
  g.json.accessors[pos].min = [-0.5, -0.5, -0.5];
  g.json.accessors[pos].max = [0.5, 0.5, 0.5];
  const uv = g.accessor(uvs, 'VEC2');
  const ind = g.accessor(idx, 'SCALAR');
  const png = g.view(encodePNG(CUBE_TEXTURE));
  g.json.images = [{ name: 'cube.png', bufferView: png, mimeType: 'image/png' }];
  g.json.samplers = [{ magFilter: 9728, minFilter: 9728 }];
  g.json.textures = [{ source: 0, sampler: 0 }];
  const mat: any = { name: 'Cube', pbrMetallicRoughness: { baseColorTexture: { index: 0 }, baseColorFactor: [1, 1, 1, opts.baseAlpha ?? 1] } };
  if (opts.alpha) mat.alphaMode = opts.alpha;
  g.json.materials = [mat];
  g.json.meshes = [{ name: 'Cube', primitives: [{ attributes: { POSITION: pos, NORMAL: nrm, TEXCOORD_0: uv }, indices: ind, material: 0 }] }];
  g.json.nodes = [{ name: 'Cube', mesh: 0, translation: [0, 0.5, 0] }];
  g.json.scenes = [{ nodes: [0] }];
  g.json.scene = 0;
  return g.glb();
}

/**
 * A skinned strip 0.2 wide and 2 tall (y = 0 to 2, facing +Z) with two bones: Root at the
 * origin and Tip at y = 1 (its child). Vertices above y = 1 follow Tip. Joints are bytes,
 * weights normalised bytes. Animations:
 *   0 "Bend" (LINEAR): Tip turns 0° to 90° about Z over 1 s (rotation stored as normalised shorts);
 *   1 "Step" (STEP): Root moves x 0, 1, 2 at t = 0, 0.5, 1;
 *   2 "Cubic" (CUBICSPLINE): Root moves x 0 to 1 over 1 s, out-tangent 2 at the start, in-tangent -1 at the end.
 */
export function stripGLB(): Uint8Array {
  const g = new GltfBuilder();
  const ys = [0, 0.5, 1, 1.5, 2];
  const pos = new Float32Array(ys.length * 2 * 3);
  const nrm = new Float32Array(ys.length * 2 * 3);
  const joints = new Uint8Array(ys.length * 2 * 4);
  const weights = new Uint8Array(ys.length * 2 * 4);
  ys.forEach((y, i) => {
    for (let s = 0; s < 2; s++) {
      const v = i * 2 + s;
      pos.set([s ? 0.1 : -0.1, y, 0], v * 3);
      nrm.set([0, 0, 1], v * 3);
      joints.set([y > 1 ? 1 : 0, 0, 0, 0], v * 4);
      weights.set([255, 0, 0, 0], v * 4);
    }
  });
  const idx: number[] = [];
  for (let i = 0; i + 1 < ys.length; i++) {
    const a = i * 2,
      b = i * 2 + 1,
      c = i * 2 + 3,
      d = i * 2 + 2;
    idx.push(a, b, c, a, c, d);
  }
  const P = g.accessor(pos, 'VEC3');
  const N = g.accessor(nrm, 'VEC3');
  const J = g.accessor(joints, 'VEC4');
  const Wt = g.accessor(weights, 'VEC4', { normalized: true });
  const I = g.accessor(Uint32Array.from(idx), 'SCALAR');
  const ibm = new Float32Array(32);
  ibm.set([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], 0);
  ibm.set([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, -1, 0, 1], 16);
  const IBM = g.accessor(ibm, 'MAT4');
  g.json.materials = [{ name: 'Strip', pbrMetallicRoughness: { baseColorFactor: [0.9, 0.5, 0.1, 1] }, doubleSided: true }];
  g.json.meshes = [{ name: 'Strip', primitives: [{ attributes: { POSITION: P, NORMAL: N, JOINTS_0: J, WEIGHTS_0: Wt }, indices: I, material: 0 }] }];
  g.json.nodes = [
    { name: 'Strip', mesh: 0, skin: 0 },
    { name: 'Root', children: [2] },
    { name: 'Tip', translation: [0, 1, 0] },
  ];
  g.json.skins = [{ joints: [1, 2], inverseBindMatrices: IBM }];
  g.json.scenes = [{ nodes: [0, 1] }];
  // Bend: rotation as normalised shorts.
  const q90 = quatAxisAngle([0, 0, 1], 90);
  const rot = new Int16Array([0, 0, 0, 32767, ...q90.map((v) => Math.round(v * 32767))]);
  const t01 = g.accessor(new Float32Array([0, 1]), 'SCALAR');
  const rotA = g.accessor(rot, 'VEC4', { normalized: true });
  const t3 = g.accessor(new Float32Array([0, 0.5, 1]), 'SCALAR');
  const stepV = g.accessor(new Float32Array([0, 0, 0, 1, 0, 0, 2, 0, 0]), 'VEC3');
  // Cubic: per key in-tangent, value, out-tangent.
  const cubicV = g.accessor(new Float32Array([0, 0, 0, 0, 0, 0, 2, 0, 0, -1, 0, 0, 1, 0, 0, 0, 0, 0]), 'VEC3');
  g.json.animations = [
    { name: 'Bend', samplers: [{ input: t01, output: rotA, interpolation: 'LINEAR' }], channels: [{ sampler: 0, target: { node: 2, path: 'rotation' } }] },
    { name: 'Step', samplers: [{ input: t3, output: stepV, interpolation: 'STEP' }], channels: [{ sampler: 0, target: { node: 1, path: 'translation' } }] },
    {
      name: 'Cubic',
      samplers: [{ input: t01, output: cubicV, interpolation: 'CUBICSPLINE' }],
      channels: [{ sampler: 0, target: { node: 1, path: 'translation' } }],
    },
  ];
  return g.glb();
}

/** A ball of about `tris` triangles (latitude/longitude), smooth normals and UVs, for timing. */
export function ballGLB(tris: number): Uint8Array {
  const g = new GltfBuilder();
  const seg = Math.max(4, Math.round(Math.sqrt(tris / 2)));
  const pos: number[] = [],
    nrm: number[] = [],
    uv: number[] = [],
    idx: number[] = [];
  for (let i = 0; i <= seg; i++)
    for (let j = 0; j <= seg; j++) {
      const th = (i / seg) * Math.PI,
        ph = (j / seg) * Math.PI * 2;
      const x = Math.sin(th) * Math.sin(ph),
        y = Math.cos(th),
        z = Math.sin(th) * Math.cos(ph);
      pos.push(x, y + 1, z);
      nrm.push(x, y, z);
      uv.push(j / seg, i / seg);
    }
  for (let i = 0; i < seg; i++)
    for (let j = 0; j < seg; j++) {
      const a = i * (seg + 1) + j,
        b = a + seg + 1;
      idx.push(a, b, a + 1, a + 1, b, b + 1);
    }
  const P = g.accessor(Float32Array.from(pos), 'VEC3');
  const N = g.accessor(Float32Array.from(nrm), 'VEC3');
  const T = g.accessor(Float32Array.from(uv), 'VEC2');
  const I = g.accessor(Uint32Array.from(idx), 'SCALAR');
  const png = g.view(encodePNG(CUBE_TEXTURE));
  g.json.images = [{ bufferView: png, mimeType: 'image/png' }];
  g.json.textures = [{ source: 0 }];
  g.json.materials = [{ pbrMetallicRoughness: { baseColorTexture: { index: 0 } } }];
  g.json.meshes = [{ primitives: [{ attributes: { POSITION: P, NORMAL: N, TEXCOORD_0: T }, indices: I, material: 0 }] }];
  g.json.nodes = [{ mesh: 0 }];
  g.json.scenes = [{ nodes: [0] }];
  return g.glb();
}

/** An OBJ cube in two objects (front half, back half), quads with negative indices, no normals, and its MTL and texture. */
export const OBJ_CUBE = `# test cube
mtllib cube.mtl
v -0.5 0 0.5
v 0.5 0 0.5
v 0.5 1 0.5
v -0.5 1 0.5
v -0.5 0 -0.5
v 0.5 0 -0.5
v 0.5 1 -0.5
v -0.5 1 -0.5
vt 0.25 0.75
vt 0.25 0.25
vt 0.75 0.75
o Front
usemtl Painted
f 1/1 2/1 3/1 4/1
f -7/2 -3/2 -2/2 -6/2
o Back
usemtl Plain
f 6 5 8 7
f 5 1 4 8
f 4 3 7 8
f 1 5 6 2
`;
export const MTL_CUBE = `newmtl Painted
Kd 1 1 1
map_Kd -s 1 1 1 textures/cube.png
newmtl Plain
Kd 0.2 0.4 0.6
d 1
`;
