/**
 * Importing 3D models made in other apps (Blender, etc.) and turning them into
 * sprites. See types.ts for the data and its conventions.
 *
 *   const m = parseModel('robot.glb', bytes);            // ModelError with a plain message if it can't be read
 *   modelInfo(m).lines; checkModel(m);                    // what to tell the creator
 *   const tex = await decodeTextures(m);                  // browser only (decode.ts)
 *   const frames = renderDirections(m, tex, { directions: 8, frames: 4, size: 64, groundAlign: true });
 *   const { image, sheet } = toGameSheet(frames);         // a sprite sheet in the game's own format
 *
 * No modelling, rigging or animation authoring: this reads what is in the file and plays it back.
 */
import { decodeText } from './common';
import { parseGLB, parseGLTF } from './gltf';
import { parseOBJ } from './obj';
import { parseSTL } from './stl';
import { ModelError, type ModelData, type ResolveFile, type Vec3 } from './types';

export * from './types';
export { parseGLB, parseGLTF } from './gltf';
export { parseOBJ } from './obj';
export { parseSTL } from './stl';
export { poseAt, bindPose, posedVertices, poseBounds, sampleChannel, type Pose, type PoseOptions } from './pose';
export { renderModel, framingBox, boundsOver, parseColor, DEFAULT_LIGHT, type RenderView, type RenderLight } from './raster';
export { renderDirections, toSheet, toGameSheet, gameView, type DirectionFrame, type DirectionsOptions, type SheetImage, type GameView } from './sprites';
export { decodeImage, decodeTextures, canDecodeImages } from './decode';

export const FBX_MESSAGE =
  "FBX files can't be read directly yet. Export the model as GLB/glTF from Blender (File > Export > glTF 2.0) or another 3D app, and import that.";

/** Model file types this module reads, for a file picker's accept list. */
export const MODEL_EXTENSIONS = ['.glb', '.gltf', '.obj', '.stl'] as const;

const OTHER_FORMATS: Record<string, string> = {
  blend: "Blender's own .blend files can't be read. In Blender, use File > Export > glTF 2.0 (.glb), and import that.",
  dae: "Collada (.dae) files can't be read. Export the model as GLB/glTF (File > Export > glTF 2.0 in Blender) and import that.",
};

/**
 * Read a model file: GLB, glTF, OBJ (with MTL) or STL, chosen by its name and first bytes.
 * `resolve` finds the other files it names (.bin, textures, .mtl): give it the files the
 * creator picked together with the model. Throws ModelError (plain English) when the file
 * can't be read; never anything else.
 */
export function parseModel(fileName: string, bytes: Uint8Array, resolve?: ResolveFile): ModelData {
  try {
    if (!bytes || !bytes.length) throw new ModelError(`"${fileName}" is empty.`);
    const ext = (/\.([a-z0-9]+)$/i.exec(fileName.trim())?.[1] ?? '').toLowerCase();
    const base = fileName.replace(/^.*[\\/]/, '').replace(/\.[^.]+$/, '') || 'Model';
    const head = decodeText(bytes.subarray(0, Math.min(64, bytes.length)));
    if (ext === 'fbx' || head.startsWith('Kaydara FBX Binary') || head.startsWith('; FBX')) throw new ModelError(FBX_MESSAGE);
    const isGlb = bytes.length >= 4 && bytes[0] === 0x67 && bytes[1] === 0x6c && bytes[2] === 0x54 && bytes[3] === 0x46;
    if (isGlb || ext === 'glb') return parseGLB(bytes, resolve);
    if (ext === 'gltf') return parseGLTF(bytes, resolve);
    if (ext === 'obj') return parseOBJ(bytes, resolve, base);
    if (ext === 'stl') return parseSTL(bytes, base);
    if (OTHER_FORMATS[ext]) throw new ModelError(OTHER_FORMATS[ext]);
    if (['3ds', 'max', 'ma', 'mb', 'c4d', 'ply', 'usd', 'usda', 'usdc', 'usdz', 'x3d', 'lwo', 'abc', '3mf', 'x', 'md2', 'md3', 'mdl'].includes(ext))
      throw new ModelError(`.${ext.toUpperCase()} files can't be read. Export the model as GLB/glTF (in Blender: File > Export > glTF 2.0), and import that.`);
    if (head.trimStart().startsWith('{')) return parseGLTF(bytes, resolve);
    throw new ModelError(`"${fileName}" isn't a model file that can be read. Use GLB or glTF (best: they keep textures and animations), OBJ or STL.`);
  } catch (e) {
    if (e instanceof ModelError) throw e;
    // Anything unexpected from a damaged file is still a plain message, not a crash.
    throw new ModelError(`"${fileName}" can't be read; it may be damaged. (${e instanceof Error ? e.message : String(e)})`);
  }
}

export interface ModelInfo {
  format: string;
  /** Width (x), height (y) and depth (z) of the rest pose, in model units. */
  size: Vec3;
  triangles: number;
  vertices: number;
  meshes: number;
  materials: number;
  textures: number;
  missingTextures: number;
  animations: { name: string; duration: number }[];
  skinned: boolean;
  joints: number;
  /** The same, as short sentences for the creator. */
  lines: string[];
}

const fmt = (n: number) => (Math.abs(n) >= 100 ? Math.round(n).toString() : Math.abs(n) >= 1 ? n.toFixed(2).replace(/\.?0+$/, '') : n.toPrecision(2));
const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString('en')} ${n === 1 ? one : many}`;

/** A plain summary of a model for the importer's screen. */
export function modelInfo(m: ModelData): ModelInfo {
  const size: Vec3 = [0, 1, 2].map((k) => Math.max(0, m.bounds.max[k] - m.bounds.min[k])) as Vec3;
  const skinned = m.meshes.some((p) => p.skin >= 0);
  const missingTextures = m.images.filter((i) => i.missing).length;
  const animations = m.animations.map((a) => ({ name: a.name, duration: a.duration }));
  const lines = [
    `${m.format.toUpperCase()} model, ${fmt(size[0])} × ${fmt(size[1])} × ${fmt(size[2])} units (wide × tall × deep).`,
    `${plural(m.stats.triangles, 'triangle')} in ${plural(m.stats.meshes, 'piece')}, ${plural(m.stats.materials, 'material')}, ${plural(m.stats.textures, 'texture')}${missingTextures ? ` (${missingTextures} missing)` : ''}.`,
    skinned ? `Skinned: it bends with ${plural(m.stats.joints, 'joint')}.` : 'Not skinned: it moves only in rigid pieces.',
    animations.length
      ? `${plural(animations.length, 'animation')}: ${animations.map((a) => `${a.name} (${a.duration.toFixed(2)} s)`).join(', ')}.`
      : 'No animations.',
  ];
  return {
    format: m.format,
    size,
    triangles: m.stats.triangles,
    vertices: m.stats.vertices,
    meshes: m.stats.meshes,
    materials: m.stats.materials,
    textures: m.stats.textures,
    missingTextures,
    animations,
    skinned,
    joints: m.stats.joints,
    lines,
  };
}

/** Image types decode.ts can turn into pixels in a browser. */
const SHOWABLE = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/bmp']);

/**
 * Everything worth telling the creator about a model: the reader's own notes (things skipped
 * or changed) first, then advice (very many triangles for a retro game, missing textures, a
 * size that suggests the wrong units, a texture with nothing to place it…). Empty when all is well.
 */
export function checkModel(m: ModelData): string[] {
  const out = [...m.warnings];
  const tris = m.stats.triangles;
  if (!tris) out.push('The model has no triangles: there is nothing to draw.');
  else if (tris > 100_000)
    out.push(
      `It has ${plural(tris, 'triangle')}: far more than a retro game needs. Making sprites from it will be slow; a simpler version (a few thousand triangles) would be better.`,
    );
  else if (tris > 20_000) out.push(`It has ${plural(tris, 'triangle')}: a lot for a retro game (a few thousand is plenty). Sprites take longer to make.`);
  m.images.forEach((img, i) => {
    const label = img.name ? `"${img.name}"` : `number ${i + 1}`;
    if (img.missing) out.push(`The texture ${label} is missing, so the parts that use it are drawn in plain colour. Import it together with the model.`);
    else if (img.mime && !SHOWABLE.has(img.mime))
      out.push(`The texture ${label} is a ${img.mime.replace('image/', '').toUpperCase()} image, which can't be shown; use PNG or JPEG.`);
  });
  const noUv = new Set<string>();
  for (const p of m.meshes) {
    const mat = m.materials[p.material];
    if (mat?.texture !== undefined && !p.uvs) noUv.add(p.name);
  }
  if (noUv.size)
    out.push(
      `${[...noUv]
        .slice(0, 3)
        .map((n) => `"${n}"`)
        .join(
          ', ',
        )}${noUv.size > 3 ? ` and ${noUv.size - 3} more` : ''} ${noUv.size === 1 ? 'has' : 'have'} a texture but no texture coordinates (UVs), so the texture can't be placed; ${noUv.size === 1 ? 'it is' : 'they are'} drawn in plain colour.`,
    );
  if (tris) {
    const size = Math.max(...[0, 1, 2].map((k) => m.bounds.max[k] - m.bounds.min[k]));
    if (!(size > 0)) out.push('It is a single point: it has no size to draw.');
    else if (size > 500)
      out.push(`It is ${fmt(size)} units across: very big. It may have been saved in centimetres or millimetres. Sprites are scaled to fit anyway.`);
    else if (size < 0.01)
      out.push(`It is only ${fmt(size)} units across: very small. It may have been saved in the wrong units. Sprites are scaled to fit anyway.`);
  }
  for (const a of m.animations) if (!(a.duration > 0)) out.push(`The animation "${a.name}" has no length: it is a single pose.`);
  return out;
}
