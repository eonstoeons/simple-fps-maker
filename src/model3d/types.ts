/**
 * Imported 3D models (GLB/glTF, OBJ, STL) as plain data: what the sprite renderer
 * (raster.ts) draws, and what a GPU renderer can upload as it is (flat typed
 * arrays, triangle indices, 4 joints and weights per vertex, inverse bind
 * matrices, node matrices per pose from pose.ts).
 *
 * Conventions, for every format:
 * - Y is up and the model's front faces +Z (glTF's own convention; OBJ files from
 *   Blender use it too; STL files are Z-up and are turned to Y-up when read).
 *   The model's right side is -X.
 * - Matrices are 4 × 4, column-major (like glTF and WebGL), 16 numbers each.
 * - Quaternions are [x, y, z, w].
 * - Texture coordinates have (0, 0) at the image's top-left (glTF's convention;
 *   OBJ's bottom-left ones are flipped when read).
 * - Colours (material base colours, vertex colours) are linear, 0 to 1, as in
 *   glTF. Texture images are sRGB.
 * - Triangles are counter-clockwise seen from their front.
 *
 * Pure data, no browser needed: parsing runs in node tests and in the browser.
 */

export type Vec3 = [number, number, number];
export type Quat = [number, number, number, number];

/** One drawable piece: triangles with one material, placed by one node. */
export interface MeshPrim {
  name: string;
  /** x, y, z per vertex. */
  positions: Float32Array;
  /** x, y, z per vertex, unit length. Always present after parsing (computed when the file has none). */
  normals?: Float32Array;
  /** u, v per vertex (0, 0 = the image's top-left). */
  uvs?: Float32Array;
  /** r, g, b, a per vertex, linear 0 to 1. */
  colors?: Float32Array;
  /** Three vertex numbers per triangle. */
  indices: Uint32Array;
  /** Four joint numbers per vertex (indices into the skin's `joints`, not node numbers). */
  joints?: Uint16Array;
  /** Four weights per vertex, adding up to 1. */
  weights?: Float32Array;
  /** Index into ModelData.materials, or -1 for the default material (light grey). */
  material: number;
  /** The node that places it (its world matrix moves it; a skinned piece is moved by its skin's joints instead). -1: none (stays where it is). */
  node: number;
  /** Index into ModelData.skins when this piece is skinned (the node's skin), else -1. */
  skin: number;
}

export type AlphaMode = 'OPAQUE' | 'MASK' | 'BLEND';
export type WrapMode = 'repeat' | 'clamp' | 'mirror';

export interface ModelMaterial {
  name: string;
  /** Linear r, g, b, a, 0 to 1. */
  baseColor: [number, number, number, number];
  /** Index into ModelData.images: the colour texture (sRGB), multiplied by baseColor. */
  texture?: number;
  /** How the texture repeats past its edges (u, v). Default repeat. */
  wrap?: [WrapMode, WrapMode];
  /** The file's preferred magnification filter. The sprite renderer uses nearest pixels unless asked for bilinear. */
  filter?: 'nearest' | 'linear';
  /** Both sides drawn (no back-face culling). */
  doubleSided?: boolean;
  /** OPAQUE (default: alpha ignored), MASK (pixels below alphaCutoff are cut out) or BLEND (see-through). */
  alphaMode?: AlphaMode;
  /** For MASK; default 0.5. */
  alphaCutoff?: number;
  /** Not lit: drawn in its own colours (KHR_materials_unlit). */
  unlit?: boolean;
}

/** An image as stored in the file: still encoded (PNG, JPEG…). decode.ts turns it into pixels in a browser. */
export interface ModelImage {
  name?: string;
  /** image/png, image/jpeg, image/webp… ('' if unknown). */
  mime: string;
  /** The encoded file. Empty when the image could not be found (see `missing`). */
  bytes: Uint8Array;
  /** The file it was meant to come from (an external texture). */
  uri?: string;
  /** True when the image was not in the file and could not be found. */
  missing?: boolean;
}

export interface ModelNode {
  name: string;
  /** Parent node number, or -1 for a root. */
  parent: number;
  children: number[];
  translation: Vec3;
  rotation: Quat;
  scale: Vec3;
  /** Set when the file gives the node a matrix instead of translation/rotation/scale (those are then its decomposition). */
  matrix?: Float32Array;
  /** Indices into ModelData.meshes: the pieces this node places. */
  mesh?: number[];
  /** Index into ModelData.skins. */
  skin?: number;
}

export interface ModelSkin {
  name: string;
  /** Node numbers of the joints, in the order MeshPrim.joints counts them. */
  joints: number[];
  /** 16 numbers per joint: the inverse of the joint's world matrix when the mesh was bound. */
  inverseBind: Float32Array;
}

export type ChannelPath = 'translation' | 'rotation' | 'scale';
export type Interpolation = 'LINEAR' | 'STEP' | 'CUBICSPLINE';

export interface AnimationChannel {
  node: number;
  path: ChannelPath;
  /** Key times in seconds, increasing. */
  times: Float32Array;
  /** 3 numbers per key (4 for rotation); for CUBICSPLINE three groups per key: in-tangent, value, out-tangent. */
  values: Float32Array;
  interpolation: Interpolation;
}

export interface ModelAnimation {
  name: string;
  /** Seconds: the last key time of any channel. */
  duration: number;
  channels: AnimationChannel[];
}

export interface ModelStats {
  triangles: number;
  vertices: number;
  /** Drawable pieces (MeshPrim count). */
  meshes: number;
  materials: number;
  textures: number;
  animations: number;
  /** Joints in all skins (each node counted once). */
  joints: number;
}

export type ModelFormat = 'glb' | 'gltf' | 'obj' | 'stl';

export interface ModelData {
  format: ModelFormat;
  meshes: MeshPrim[];
  materials: ModelMaterial[];
  images: ModelImage[];
  nodes: ModelNode[];
  /** The nodes the model starts from (the scene's roots). */
  roots: number[];
  skins: ModelSkin[];
  animations: ModelAnimation[];
  /** The box round the model in its rest pose, in model units. */
  bounds: { min: Vec3; max: Vec3 };
  stats: ModelStats;
  /** Plain-English notes about things in the file that were skipped or changed. */
  warnings: string[];
}

/** Pixels: r, g, b, a bytes, row by row from the top (the layout of a browser ImageData). */
export interface RGBAImage {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

/**
 * A model file that cannot be read. `message` is plain English for the creator, e.g.
 * "This GLB file's binary chunk is missing".
 */
export class ModelError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ModelError';
  }
}

/** Finds another file a model refers to (a .bin, a texture, an .mtl) by the name written in the model; null if it is not there. */
export type ResolveFile = (uri: string) => Uint8Array | null;
