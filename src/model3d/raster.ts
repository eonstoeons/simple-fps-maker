/**
 * A small software renderer that draws a model into an RGBA picture: for
 * turning models into the game's billboard sprites. Pure TypeScript, no
 * browser needed.
 *
 * It has a depth buffer, perspective-correct texture coordinates, nearest-pixel
 * texture sampling (or bilinear), base colour × texture × vertex colour,
 * Lambert light plus ambient (per vertex), alpha cut-outs (MASK) and see-through
 * (BLEND, drawn back to front after the rest), back-face culling unless a
 * material is double-sided, and skinning on the CPU. Supersampling averages
 * colours weighted by their alpha (premultiplied), so edges get no dark fringe.
 * Shading is done in linear light and written out as sRGB.
 *
 * The camera (the `yaw` and `pitch` of RenderView):
 * - yaw 0 looks at the model's front: the camera is on the +Z side, looking towards -Z.
 * - yaw grows clockwise seen from above: yaw 90 looks at the model's right side
 *   (the camera is on the -X side; the model faces the picture's right), 180 its back,
 *   270 its left side. This is the game's convention: its "side" sprite views are drawn
 *   facing right, and the other side is the same picture mirrored.
 * - pitch > 0 raises the camera to look down on the model.
 * - The light's `dir` (towards the light) is relative to the camera: x right, y up,
 *   z towards the viewer. So every direction of a sprite is lit the same way.
 */
import { poseAt, poseBounds, posedVertices, poseGround, type Pose } from './pose';
import type { ModelData, ModelMaterial, RGBAImage, Vec3 } from './types';

export interface RenderLight {
  /** Towards the light, in camera space (x right, y up, z towards the viewer). */
  dir: Vec3;
  /** Light everywhere, 0 to 1. */
  ambient: number;
  /** Light from `dir`, 0 to 1 and more. */
  intensity: number;
}

export interface RenderView {
  width: number;
  height: number;
  /** Degrees; 0 = the model's front (see the top of this file). */
  yaw?: number;
  /** Degrees; > 0 looks down on the model. */
  pitch?: number;
  /** Default orthographic (no perspective: the usual for sprites). */
  projection?: 'orthographic' | 'perspective';
  /** Perspective's vertical field of view in degrees (default 35). */
  fov?: number;
  /** Animation number, or null/undefined for the rest pose. */
  anim?: number | null;
  /** Seconds into the animation. */
  time?: number;
  /** Wrap `time` round the animation's length (default false: held at its ends). */
  loop?: boolean;
  light?: RenderLight;
  /** A one- or two-pixel outline round the model. */
  outline?: { color: string; width: 1 | 2 } | null;
  /** r, g, b, a, 0 to 255 (sRGB). Default transparent. */
  background?: [number, number, number, number];
  /**
   * The box to frame (model units). Give the same box to every frame of a model so all of
   * them share one scale and position (framingBox works it out over all its poses). Default:
   * the box round this pose.
   *
   * `ground` (framingBox and boundsOver give it): the model's sideways reach from the box's upright middle line, in
   * equal height bands from the bottom up. With it, groundAlign stands the model's own lowest point on the bottom row
   * when the camera looks down; without it, the box's footprint circle, which leaves a standing figure with wide arms
   * a few pixels above the floor (AUD-13). Scale is the same either way.
   */
  fit?: { min: Vec3; max: Vec3; ground?: readonly number[] };
  /** Feet on the bottom edge (for things standing on the floor) instead of centred. */
  groundAlign?: boolean;
  /** Draw at 2 or 3 times the size and shrink (smoother edges). Default 1 (hard pixel edges). */
  supersample?: 1 | 2 | 3;
  /** Texture sampling: 'nearest' (default, crisp retro pixels) or 'bilinear'. */
  filter?: 'nearest' | 'bilinear';
  /** Empty pixels kept round the model (default 1; the bottom edge too unless groundAlign). */
  margin?: number;
  /** Alpha only 0 or 255 (cut at half, as the game draws sprites). Default false. */
  crisp?: boolean;
}

export const DEFAULT_LIGHT: RenderLight = { dir: [-0.45, 0.7, 0.55], ambient: 0.5, intensity: 0.65 };
const DEFAULT_MATERIAL: ModelMaterial = { name: 'Default', baseColor: [0.8, 0.8, 0.8, 1] };

const TO_LINEAR = new Float32Array(256);
for (let i = 0; i < 256; i++) {
  const c = i / 255;
  TO_LINEAR[i] = c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}
const SRGB_STEPS = 4096;
const TO_SRGB = new Uint8Array(SRGB_STEPS + 1);
for (let i = 0; i <= SRGB_STEPS; i++) {
  const c = i / SRGB_STEPS;
  TO_SRGB[i] = Math.round(255 * (c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055));
}
const srgb = (linear: number) => TO_SRGB[linear <= 0 ? 0 : linear >= 1 ? SRGB_STEPS : (linear * SRGB_STEPS + 0.5) | 0];

/** The box round a model over several poses: every animation listed (null: the rest pose), sampled `samples` times along its length. */
export function framingBox(m: ModelData, anims: (number | null)[] | 'all' = 'all', samples = 24): { min: Vec3; max: Vec3; ground?: number[] } {
  const list = anims === 'all' ? (m.animations.length ? m.animations.map((_, i) => i) : [null]) : anims.length ? anims : [null];
  const pairs: [number | null, number][] = [];
  for (const a of list) {
    const d = a === null ? 0 : (m.animations[a]?.duration ?? 0);
    if (a === null || !(d > 0)) pairs.push([a, 0]);
    else for (let k = 0; k <= samples; k++) pairs.push([a, (d * k) / samples]);
  }
  return boundsOver(m, pairs);
}

/** Height bands of a framing box's ground profile (fit.ground). */
const GROUND_BANDS = 64;

/** The box round a model over the given (animation, time) poses, with its ground profile (see RenderView.fit). */
export function boundsOver(m: ModelData, pairs: [number | null, number][]): { min: Vec3; max: Vec3; ground?: number[] } {
  const min: Vec3 = [Infinity, Infinity, Infinity];
  const max: Vec3 = [-Infinity, -Infinity, -Infinity];
  const poses = pairs.map(([a, t]) => poseAt(m, a, t));
  for (const pose of poses) {
    const b = poseBounds(m, pose);
    if (!b) continue;
    for (let c = 0; c < 3; c++) {
      min[c] = Math.min(min[c], b.min[c]);
      max[c] = Math.max(max[c], b.max[c]);
    }
  }
  if (!Number.isFinite(min[0])) return { min: [...m.bounds.min], max: [...m.bounds.max] };
  const height = max[1] - min[1];
  if (!(height > 0)) return { min, max };
  const ground = new Array<number>(GROUND_BANDS).fill(0);
  const centre: [number, number] = [(min[0] + max[0]) / 2, (min[2] + max[2]) / 2];
  for (const pose of poses) poseGround(m, pose, centre, min[1], height, ground);
  return { min, max, ground };
}

/**
 * The lowest the model reaches below its box's bottom centre on screen, in model units at scale 1 (orthographic): the
 * most any band's reach towards the camera drops it, less its height (each band counted at its lowest height, so
 * nothing is ever lower). Never more than the footprint circle's `rad * |sin pitch|`.
 */
function groundDrop(ground: readonly number[], height: number, sp: number, cp: number, rad: number): number {
  let drop = 0;
  for (let b = 0; b < ground.length; b++) drop = Math.max(drop, ground[b] * Math.abs(sp) - ((b * height) / ground.length) * Math.abs(cp));
  return Math.min(drop, rad * Math.abs(sp));
}

interface Camera {
  persp: boolean;
  /** Right, up and towards-the-camera unit vectors. */
  r: Vec3;
  u: Vec3;
  d: Vec3;
  /** The point looked at. */
  c: Vec3;
  /** Orthographic: pixels per unit. Perspective: pixels per unit of tangent. */
  s: number;
  /** Perspective: the camera's distance from c. */
  D: number;
  cx: number;
  cy: number;
}

function makeCamera(view: RenderView, box: { min: Vec3; max: Vec3; ground?: readonly number[] }, W: number, H: number, S: number): Camera {
  const yaw = ((view.yaw ?? 0) * Math.PI) / 180;
  const pitch = (Math.max(-89.9, Math.min(89.9, view.pitch ?? 0)) * Math.PI) / 180;
  const cp = Math.cos(pitch),
    sp = Math.sin(pitch);
  const d: Vec3 = [-Math.sin(yaw) * cp, sp, Math.cos(yaw) * cp];
  const r: Vec3 = [Math.cos(yaw), 0, Math.sin(yaw)];
  // u = r × f with f = -d.
  const f: Vec3 = [-d[0], -d[1], -d[2]];
  const u: Vec3 = [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]];
  const c: Vec3 = [0, 1, 2].map((k) => (box.min[k] + box.max[k]) / 2) as Vec3;
  const hx = Math.max(1e-9, (box.max[0] - box.min[0]) / 2),
    hy = Math.max(1e-9, (box.max[1] - box.min[1]) / 2),
    hz = Math.max(1e-9, (box.max[2] - box.min[2]) / 2);
  const ow = (view.outline?.width ?? 0) * S;
  const pad = Math.max(0, view.margin ?? 1) * S + ow;
  const padBottom = view.groundAlign ? ow : pad;
  // Framing that doesn't depend on yaw: the box's footprint is taken as the circle round it,
  // so every direction of a model gets the same scale and the same ground line.
  const rad = Math.hypot(hx, hz);
  if ((view.projection ?? 'orthographic') === 'perspective') {
    const half = (Math.max(5, Math.min(150, view.fov ?? 35)) * Math.PI) / 360;
    const R = Math.hypot(hx, hy, hz);
    const D = R / Math.sin(half);
    const tanA = Math.tan(half);
    let s = Math.max(1e-6, W / 2 - pad) / tanA;
    let cy = H / 2;
    if (view.groundAlign) {
      // The nearest point of the bottom circle sits on the bottom row.
      const g: Vec3 = [-Math.sin(yaw) * rad, -hy, Math.cos(yaw) * rad];
      const gy = g[0] * u[0] + g[1] * u[1] + g[2] * u[2];
      const gz = g[0] * d[0] + g[1] * d[1] + g[2] * d[2];
      const yg = gy / (D - gz);
      s = Math.min(s, Math.max(1e-6, H - padBottom - pad) / (tanA - yg));
      // The scale stays the circle's; the model's own lowest point (towards the camera, each band at its lowest
      // height) goes on the bottom row (AUD-13).
      let low = yg;
      if (box.ground?.length) {
        low = Infinity;
        box.ground.forEach((reach, b) => {
          if (b > 0 && !(reach > 0)) return;
          const p: Vec3 = [-Math.sin(yaw) * reach, -hy + (b * 2 * hy) / box.ground!.length, Math.cos(yaw) * reach];
          low = Math.min(low, (p[0] * u[0] + p[1] * u[1] + p[2] * u[2]) / (D - (p[0] * d[0] + p[1] * d[1] + p[2] * d[2])));
        });
        low = Math.max(yg, low);
      }
      cy = H - padBottom + low * s;
    } else s = Math.min(s, Math.max(1e-6, H / 2 - pad) / tanA);
    return { persp: true, r, u, d, c, s, D, cx: W / 2, cy };
  }
  const V = hy * Math.abs(cp) + rad * Math.abs(sp);
  let s = Math.max(1e-6, W / 2 - pad) / rad;
  let cy = H / 2;
  if (view.groundAlign) {
    s = Math.min(s, Math.max(1e-6, H - padBottom - pad) / (2 * V));
    // The scale stays the circle's; the model's own lowest point goes on the bottom row (AUD-13).
    const below = box.ground?.length ? hy * Math.abs(cp) + groundDrop(box.ground, 2 * hy, sp, cp, rad) : V;
    cy = H - padBottom - below * s;
  } else s = Math.min(s, Math.max(1e-6, H / 2 - pad) / V);
  return { persp: false, r, u, d, c, s, D: 0, cx: W / 2, cy };
}

interface Tex {
  w: number;
  h: number;
  data: Uint8ClampedArray;
  /** 0 repeat, 1 clamp, 2 mirror. */
  wu: number;
  wv: number;
  bilinear: boolean;
}

/** One piece ready to draw: its vertices on screen and their shading. */
interface Prepared {
  X: Float32Array;
  Y: Float32Array;
  /** Depth key (bigger is nearer). */
  K: Float32Array;
  /** 1 / distance (perspective) or 1. */
  Wt: Float32Array;
  /** Light on the front and back of each vertex. */
  LF: Float32Array;
  LB: Float32Array;
  /** Linear r, g, b, a per vertex (base colour × vertex colour). */
  col: Float32Array;
  uv: Float32Array | null;
  tex: Tex | null;
  idx: Uint32Array;
  mode: number; // 0 opaque, 1 mask, 2 blend
  cutoff: number;
  doubleSided: boolean;
  /** 1 for vertices whose transform mirrors them (their triangles' front is the other way round). */
  flip: Uint8Array | null;
  valid: Uint8Array | null;
}

const WRAPS = { repeat: 0, clamp: 1, mirror: 2 } as const;

/**
 * Draw a model into a new picture. `textures[i]` is the decoded pixels of `m.images[i]` (null
 * or missing: that part is drawn in its plain colour). See RenderView for the options.
 */
export function renderModel(m: ModelData, textures: readonly (RGBAImage | null | undefined)[], view: RenderView): RGBAImage {
  const width = Math.max(1, Math.round(view.width));
  const height = Math.max(1, Math.round(view.height));
  const S = view.supersample === 2 || view.supersample === 3 ? view.supersample : 1;
  const W = width * S,
    H = height * S;
  const pose = poseAt(m, view.anim ?? null, view.time ?? 0, { loop: !!view.loop });
  const box = view.fit ?? poseBounds(m, pose);
  const color = new Float32Array(W * H * 4);
  const bg = view.background ?? [0, 0, 0, 0];
  const bgA = Math.max(0, Math.min(255, bg[3])) / 255;
  if (bgA > 0) {
    const br = TO_LINEAR[bg[0] & 255] * bgA,
      bgg = TO_LINEAR[bg[1] & 255] * bgA,
      bb = TO_LINEAR[bg[2] & 255] * bgA;
    for (let p = 0; p < W * H; p++) {
      color[p * 4] = br;
      color[p * 4 + 1] = bgg;
      color[p * 4 + 2] = bb;
      color[p * 4 + 3] = bgA;
    }
  }
  if (box) {
    const cam = makeCamera(view, box, W, H, S);
    const depth = new Float32Array(W * H).fill(-Infinity);
    const prepared = m.meshes.map((p) => prepare(m, pose, p, cam, textures, view));
    const blends: { p: Prepared; t: number; key: number }[] = [];
    for (const p of prepared) {
      if (!p) continue;
      for (let t = 0; t + 2 < p.idx.length; t += 3) {
        if (p.mode === 2) blends.push({ p, t, key: p.K[p.idx[t]] + p.K[p.idx[t + 1]] + p.K[p.idx[t + 2]] });
        else drawTriangle(p, t, color, depth, W, H, cam.persp);
      }
    }
    blends.sort((a, b) => a.key - b.key);
    for (const b of blends) drawTriangle(b.p, b.t, color, depth, W, H, cam.persp);
  }
  const out = downscale(color, W, H, S);
  if (view.outline && view.outline.width > 0) addOutline(out, width, height, view.outline.color, view.outline.width);
  if (view.crisp) for (let i = 3; i < out.length; i += 4) out[i] = out[i] >= 128 ? 255 : 0;
  return { width, height, data: out };
}

function prepare(
  m: ModelData,
  pose: Pose,
  prim: ModelData['meshes'][number],
  cam: Camera,
  textures: readonly (RGBAImage | null | undefined)[],
  view: RenderView,
): Prepared | null {
  if (!prim.indices.length) return null;
  const mat = m.materials[prim.material] ?? DEFAULT_MATERIAL;
  const { positions, normals, flipped } = posedVertices(m, pose, prim, true);
  const n = positions.length / 3;
  const X = new Float32Array(n),
    Y = new Float32Array(n),
    K = new Float32Array(n),
    Wt = new Float32Array(n),
    LF = new Float32Array(n),
    LB = new Float32Array(n);
  let valid: Uint8Array | null = null;
  const { r, u, d, c } = cam;
  const light = view.light ?? DEFAULT_LIGHT;
  const ll = Math.hypot(light.dir[0], light.dir[1], light.dir[2]) || 1;
  const Lx = light.dir[0] / ll,
    Ly = light.dir[1] / ll,
    Lz = light.dir[2] / ll;
  const amb = light.ambient,
    inten = light.intensity;
  for (let v = 0; v < n; v++) {
    const qx = positions[v * 3] - c[0],
      qy = positions[v * 3 + 1] - c[1],
      qz = positions[v * 3 + 2] - c[2];
    const x = qx * r[0] + qy * r[1] + qz * r[2];
    const y = qx * u[0] + qy * u[1] + qz * u[2];
    const z = qx * d[0] + qy * d[1] + qz * d[2];
    if (cam.persp) {
      const dist = cam.D - z;
      if (dist < cam.D * 1e-3) {
        valid ??= new Uint8Array(n).fill(1);
        valid[v] = 0;
        continue;
      }
      const w = 1 / dist;
      // Snapped to 1/256 pixel, so shared edges give exactly the same answers for both triangles.
      X[v] = Math.round((cam.cx + x * w * cam.s) * 256) / 256;
      Y[v] = Math.round((cam.cy - y * w * cam.s) * 256) / 256;
      K[v] = w;
      Wt[v] = w;
    } else {
      X[v] = Math.round((cam.cx + x * cam.s) * 256) / 256;
      Y[v] = Math.round((cam.cy - y * cam.s) * 256) / 256;
      K[v] = z;
      Wt[v] = 1;
    }
    if (mat.unlit || !normals) {
      LF[v] = LB[v] = 1;
    } else {
      const nx = normals[v * 3],
        ny = normals[v * 3 + 1],
        nz = normals[v * 3 + 2];
      const dot = (nx * r[0] + ny * r[1] + nz * r[2]) * Lx + (nx * u[0] + ny * u[1] + nz * u[2]) * Ly + (nx * d[0] + ny * d[1] + nz * d[2]) * Lz;
      LF[v] = amb + inten * (dot > 0 ? dot : 0);
      LB[v] = amb + inten * (dot < 0 ? -dot : 0);
    }
  }
  const col = new Float32Array(n * 4);
  const [br, bgc, bb, ba] = mat.baseColor;
  const vc = prim.colors;
  for (let v = 0; v < n; v++) {
    col[v * 4] = br * (vc ? vc[v * 4] : 1);
    col[v * 4 + 1] = bgc * (vc ? vc[v * 4 + 1] : 1);
    col[v * 4 + 2] = bb * (vc ? vc[v * 4 + 2] : 1);
    col[v * 4 + 3] = ba * (vc ? vc[v * 4 + 3] : 1);
  }
  const img = mat.texture !== undefined ? textures[mat.texture] : null;
  const tex: Tex | null =
    img && prim.uvs && img.width > 0 && img.height > 0 && img.data.length >= img.width * img.height * 4
      ? {
          w: img.width,
          h: img.height,
          data: img.data,
          wu: WRAPS[mat.wrap?.[0] ?? 'repeat'],
          wv: WRAPS[mat.wrap?.[1] ?? 'repeat'],
          bilinear: view.filter === 'bilinear',
        }
      : null;
  return {
    X,
    Y,
    K,
    Wt,
    LF,
    LB,
    col,
    uv: tex ? prim.uvs! : null,
    tex,
    idx: prim.indices,
    mode: mat.alphaMode === 'BLEND' ? 2 : mat.alphaMode === 'MASK' ? 1 : 0,
    cutoff: mat.alphaCutoff ?? 0.5,
    doubleSided: !!mat.doubleSided,
    flip: flipped,
    valid,
  };
}

const TEXEL = new Float32Array(4);

/** Sample a texture at (u, v) into TEXEL: linear r, g, b and alpha. */
function sample(t: Tex, u: number, v: number): void {
  if (!t.bilinear) {
    const x = wrapIndex(Math.floor(u * t.w), t.w, t.wu);
    const y = wrapIndex(Math.floor(v * t.h), t.h, t.wv);
    const o = (y * t.w + x) * 4;
    TEXEL[0] = TO_LINEAR[t.data[o]];
    TEXEL[1] = TO_LINEAR[t.data[o + 1]];
    TEXEL[2] = TO_LINEAR[t.data[o + 2]];
    TEXEL[3] = t.data[o + 3] / 255;
    return;
  }
  // Bilinear, weighted by alpha so see-through texels don't bleed their colour.
  const fx = u * t.w - 0.5,
    fy = v * t.h - 0.5;
  const x0 = Math.floor(fx),
    y0 = Math.floor(fy);
  const ax = fx - x0,
    ay = fy - y0;
  let r = 0,
    g = 0,
    b = 0,
    a = 0;
  for (let k = 0; k < 4; k++) {
    const wx = k & 1 ? ax : 1 - ax;
    const wy = k & 2 ? ay : 1 - ay;
    const wgt = wx * wy;
    if (!wgt) continue;
    const x = wrapIndex(x0 + (k & 1), t.w, t.wu);
    const y = wrapIndex(y0 + ((k >> 1) & 1), t.h, t.wv);
    const o = (y * t.w + x) * 4;
    const ta = (t.data[o + 3] / 255) * wgt;
    r += TO_LINEAR[t.data[o]] * ta;
    g += TO_LINEAR[t.data[o + 1]] * ta;
    b += TO_LINEAR[t.data[o + 2]] * ta;
    a += ta;
  }
  if (a > 0) {
    TEXEL[0] = r / a;
    TEXEL[1] = g / a;
    TEXEL[2] = b / a;
  } else TEXEL[0] = TEXEL[1] = TEXEL[2] = 0;
  TEXEL[3] = a;
}

function wrapIndex(i: number, n: number, mode: number): number {
  if (mode === 1) return i < 0 ? 0 : i >= n ? n - 1 : i;
  if (mode === 2) {
    const p = ((i % (2 * n)) + 2 * n) % (2 * n);
    return p < n ? p : 2 * n - 1 - p;
  }
  return ((i % n) + n) % n;
}

/** Rasterise one triangle (indices p.idx[t..t+2]) into the colour and depth buffers. */
function drawTriangle(p: Prepared, t: number, color: Float32Array, depth: Float32Array, W: number, H: number, persp: boolean): void {
  const i0 = p.idx[t],
    i1 = p.idx[t + 1],
    i2 = p.idx[t + 2];
  if (p.valid && !(p.valid[i0] && p.valid[i1] && p.valid[i2])) return;
  const x0 = p.X[i0],
    y0 = p.Y[i0],
    x1 = p.X[i1],
    y1 = p.Y[i1],
    x2 = p.X[i2],
    y2 = p.Y[i2];
  const area = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0);
  if (!(area !== 0) || !Number.isFinite(area)) return;
  // Counter-clockwise in view space is clockwise on screen (y down): negative area is the front.
  const back = area > 0 !== (p.flip ? p.flip[i0] === 1 : false);
  if (back && !p.doubleSided) return;
  const minX = Math.max(0, Math.ceil(Math.min(x0, x1, x2) - 0.5));
  const maxX = Math.min(W - 1, Math.floor(Math.max(x0, x1, x2) - 0.5));
  const minY = Math.max(0, Math.ceil(Math.min(y0, y1, y2) - 0.5));
  const maxY = Math.min(H - 1, Math.floor(Math.max(y0, y1, y2) - 0.5));
  if (minX > maxX || minY > maxY) return;
  // Barycentric weight k at (px, py) = a_k * px + b_k * py + c_k.
  const inv = 1 / area;
  const a0 = -(y2 - y1) * inv,
    b0 = (x2 - x1) * inv,
    c0 = ((y2 - y1) * x1 - (x2 - x1) * y1) * inv;
  const a1 = -(y0 - y2) * inv,
    b1 = (x0 - x2) * inv,
    c1 = ((y0 - y2) * x2 - (x0 - x2) * y2) * inv;
  const a2 = -(y1 - y0) * inv,
    b2 = (x1 - x0) * inv,
    c2 = ((y1 - y0) * x0 - (x1 - x0) * y0) * inv;
  const k0 = p.K[i0],
    k1 = p.K[i1],
    k2 = p.K[i2];
  const w0 = p.Wt[i0],
    w1 = p.Wt[i1],
    w2 = p.Wt[i2];
  const L = back ? p.LB : p.LF;
  const l0 = L[i0],
    l1 = L[i1],
    l2 = L[i2];
  const C = p.col;
  const r0 = C[i0 * 4],
    g0 = C[i0 * 4 + 1],
    bl0 = C[i0 * 4 + 2],
    al0 = C[i0 * 4 + 3];
  const r1 = C[i1 * 4],
    g1 = C[i1 * 4 + 1],
    bl1 = C[i1 * 4 + 2],
    al1 = C[i1 * 4 + 3];
  const r2 = C[i2 * 4],
    g2 = C[i2 * 4 + 1],
    bl2 = C[i2 * 4 + 2],
    al2 = C[i2 * 4 + 3];
  const tex = p.tex;
  const UV = p.uv;
  const u0 = UV ? UV[i0 * 2] : 0,
    v0 = UV ? UV[i0 * 2 + 1] : 0,
    u1 = UV ? UV[i1 * 2] : 0,
    v1 = UV ? UV[i1 * 2 + 1] : 0,
    u2 = UV ? UV[i2 * 2] : 0,
    v2 = UV ? UV[i2 * 2 + 1] : 0;
  const mode = p.mode,
    cutoff = p.cutoff;
  const EPS = 1e-7;
  // Top-left rule: a pixel centre exactly on an edge belongs to the triangle only if that edge is a
  // left edge (or a top edge), so two triangles sharing an edge never both draw it (see-through
  // surfaces would show a darker seam). Tested exactly on the snapped corners.
  const sg = area > 0 ? 1 : -1;
  const tl0 = a0 > 0 || (a0 === 0 && b0 > 0),
    tl1 = a1 > 0 || (a1 === 0 && b1 > 0),
    tl2 = a2 > 0 || (a2 === 0 && b2 > 0);
  const inside = (fx: number, fy: number) => {
    const E0 = sg * ((x2 - x1) * (fy - y1) - (y2 - y1) * (fx - x1));
    const E1 = sg * ((x0 - x2) * (fy - y2) - (y0 - y2) * (fx - x2));
    const E2 = sg * ((x1 - x0) * (fy - y0) - (y1 - y0) * (fx - x0));
    return (E0 > 0 || (E0 === 0 && tl0)) && (E1 > 0 || (E1 === 0 && tl1)) && (E2 > 0 || (E2 === 0 && tl2));
  };
  for (let py = minY; py <= maxY; py++) {
    const fy = py + 0.5;
    const e0 = b0 * fy + c0,
      e1 = b1 * fy + c1,
      e2 = b2 * fy + c2;
    // The run of pixel centres inside all three edges on this row.
    let xl = -Infinity,
      xr = Infinity;
    if (a0 > 0) xl = Math.max(xl, -e0 / a0);
    else if (a0 < 0) xr = Math.min(xr, -e0 / a0);
    else if (e0 < -EPS) continue;
    if (a1 > 0) xl = Math.max(xl, -e1 / a1);
    else if (a1 < 0) xr = Math.min(xr, -e1 / a1);
    else if (e1 < -EPS) continue;
    if (a2 > 0) xl = Math.max(xl, -e2 / a2);
    else if (a2 < 0) xr = Math.min(xr, -e2 / a2);
    else if (e2 < -EPS) continue;
    // A slightly wide run, then its ends trimmed by the exact test.
    let pxL = Math.max(minX, Math.ceil(xl - 0.5 - 1e-6));
    let pxR = Math.min(maxX, Math.floor(xr - 0.5 + 1e-6));
    while (pxL <= pxR && !inside(pxL + 0.5, fy)) pxL++;
    while (pxR >= pxL && !inside(pxR + 0.5, fy)) pxR--;
    for (let px = pxL; px <= pxR; px++) {
      const fx = px + 0.5;
      let q0 = a0 * fx + e0,
        q1 = a1 * fx + e1,
        q2 = a2 * fx + e2;
      if (q0 < 0) q0 = 0;
      if (q1 < 0) q1 = 0;
      if (q2 < 0) q2 = 0;
      const pi = py * W + px;
      let key: number;
      if (persp) {
        key = q0 * w0 + q1 * w1 + q2 * w2;
        if (key <= depth[pi]) continue;
        // Perspective-correct weights.
        const iw = 1 / key;
        q0 *= w0 * iw;
        q1 *= w1 * iw;
        q2 *= w2 * iw;
      } else {
        const s = q0 + q1 + q2;
        if (s !== 1 && s > 0) {
          q0 /= s;
          q1 /= s;
          q2 /= s;
        }
        key = q0 * k0 + q1 * k1 + q2 * k2;
        if (key <= depth[pi]) continue;
      }
      const lit = q0 * l0 + q1 * l1 + q2 * l2;
      let R = (q0 * r0 + q1 * r1 + q2 * r2) * lit;
      let G = (q0 * g0 + q1 * g1 + q2 * g2) * lit;
      let B = (q0 * bl0 + q1 * bl1 + q2 * bl2) * lit;
      let A = q0 * al0 + q1 * al1 + q2 * al2;
      if (tex) {
        sample(tex, q0 * u0 + q1 * u1 + q2 * u2, q0 * v0 + q1 * v1 + q2 * v2);
        R *= TEXEL[0];
        G *= TEXEL[1];
        B *= TEXEL[2];
        A *= TEXEL[3];
      }
      const o = pi * 4;
      if (mode === 0) A = 1;
      else if (mode === 1) {
        if (A < cutoff) continue;
        A = 1;
      } else {
        // See-through: over what is already drawn, no depth written.
        if (A <= 0) continue;
        if (A > 1) A = 1;
        const keep = 1 - A;
        color[o] = R * A + color[o] * keep;
        color[o + 1] = G * A + color[o + 1] * keep;
        color[o + 2] = B * A + color[o + 2] * keep;
        color[o + 3] = A + color[o + 3] * keep;
        continue;
      }
      color[o] = R;
      color[o + 1] = G;
      color[o + 2] = B;
      color[o + 3] = 1;
      depth[pi] = key;
    }
  }
}

/** Shrink the premultiplied linear buffer by S (averaging), un-premultiply and encode as sRGB bytes. */
function downscale(color: Float32Array, W: number, H: number, S: number): Uint8ClampedArray {
  const w = W / S,
    h = H / S;
  const out = new Uint8ClampedArray(w * h * 4);
  const n = S * S;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let r = 0,
        g = 0,
        b = 0,
        a = 0;
      for (let sy = 0; sy < S; sy++) {
        let o = ((y * S + sy) * W + x * S) * 4;
        for (let sx = 0; sx < S; sx++, o += 4) {
          r += color[o];
          g += color[o + 1];
          b += color[o + 2];
          a += color[o + 3];
        }
      }
      const q = (y * w + x) * 4;
      if (a <= 0) continue;
      out[q] = srgb(r / a);
      out[q + 1] = srgb(g / a);
      out[q + 2] = srgb(b / a);
      out[q + 3] = Math.round((a / n) * 255);
    }
  return out;
}

/** "#rgb", "#rrggbb" or "#rrggbbaa" as bytes (black if it can't be read). */
export function parseColor(s: string): [number, number, number, number] {
  let h = (s ?? '').trim().replace(/^#/, '');
  if (/^[0-9a-f]{3}$/i.test(h)) h = h.replace(/./g, (c) => c + c);
  if (!/^([0-9a-f]{6}|[0-9a-f]{8})$/i.test(h)) return [0, 0, 0, 255];
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16), h.length === 8 ? parseInt(h.slice(6, 8), 16) : 255];
}

/** Draw a 1- or 2-pixel outline round the model's solid pixels, behind any soft edge pixels. */
function addOutline(img: Uint8ClampedArray, w: number, h: number, colorText: string, width: number): void {
  const [or, og, ob, oaByte] = parseColor(colorText);
  const oa = oaByte / 255;
  const solid = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) solid[i] = img[i * 4 + 3] >= 128 ? 1 : 0;
  let grown = solid;
  for (let k = 0; k < width; k++) {
    const next = grown.slice();
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        if (grown[i]) continue;
        if ((x > 0 && grown[i - 1]) || (x < w - 1 && grown[i + 1]) || (y > 0 && grown[i - w]) || (y < h - 1 && grown[i + w])) next[i] = 1;
      }
    grown = next;
  }
  for (let i = 0; i < w * h; i++) {
    if (!grown[i] || solid[i]) continue;
    const o = i * 4;
    const sa = img[o + 3] / 255;
    const a = sa + oa * (1 - sa);
    if (a <= 0) continue;
    img[o] = (img[o] * sa + or * oa * (1 - sa)) / a;
    img[o + 1] = (img[o + 1] * sa + og * oa * (1 - sa)) / a;
    img[o + 2] = (img[o + 2] * sa + ob * oa * (1 - sa)) / a;
    img[o + 3] = Math.round(a * 255);
  }
}
