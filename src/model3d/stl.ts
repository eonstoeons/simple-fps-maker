/**
 * Reading STL models (binary and ASCII). STL has shape only: no colours,
 * textures or animation. STL files are Z-up (3D printing and CAD), so they are
 * turned to this module's Y-up: (x, y, z) becomes (x, z, -y), which puts a model
 * whose front faces -Y (Blender's front view) facing +Z. Normals are worked out
 * from the triangles (the ones in STL files are often wrong); every triangle is
 * flat-shaded.
 */
import { decodeText, finishModel, guard } from './common';
import { ModelError, type MeshPrim, type ModelData } from './types';

/** An .stl file's bytes. */
export function parseSTL(bytes: Uint8Array, name = 'STL model'): ModelData {
  return guard('STL', () => readSTL(bytes, name));
}

function readSTL(bytes: Uint8Array, name: string): ModelData {
  const warnings: string[] = [];
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const count = bytes.length >= 84 ? dv.getUint32(80, true) : -1;
  const binaryFits = count >= 0 && 84 + 50 * count === bytes.length;
  const head = decodeText(bytes.subarray(0, Math.min(bytes.length, 512)))
    .trimStart()
    .toLowerCase();
  const solids: { name: string; verts: number[] }[] = [];
  // Some binary files also start with "solid": text needs its keywords too.
  if (!binaryFits && head.startsWith('solid') && /\b(facet|vertex|endsolid)\b/.test(head)) {
    const text = decodeText(bytes);
    let cur: { name: string; verts: number[] } | null = null;
    const re = /^\s*(solid|vertex|endsolid)\b(.*)$/gim;
    let m: RegExpExecArray | null;
    while ((m = re.exec(text))) {
      const key = m[1].toLowerCase();
      if (key === 'solid') {
        cur = { name: m[2].trim() || name, verts: [] };
        solids.push(cur);
      } else if (key === 'vertex') {
        if (!cur) solids.push((cur = { name, verts: [] }));
        const n = m[2].trim().split(/\s+/).map(Number);
        if (n.length < 3 || !n.slice(0, 3).every(Number.isFinite)) throw new ModelError("This STL file is damaged: a vertex has numbers that can't be read.");
        cur.verts.push(n[0], n[1], n[2]);
      } else cur = null;
    }
    for (const s of solids)
      if (s.verts.length % 9) {
        warnings.push('An unfinished triangle at the end of the STL file was skipped.');
        s.verts.length -= s.verts.length % 9;
      }
  } else {
    if (count < 0) throw new ModelError(`This STL file is too short to be a model (it has only ${bytes.length} bytes).`);
    if (84 + 50 * count > bytes.length) {
      const fit = Math.floor((bytes.length - 84) / 50);
      if (fit <= 0) throw new ModelError("This file isn't an STL model, or it is damaged: it says it has triangles that are not there.");
      warnings.push(`This STL file is cut short: it should have ${count} triangles but has room for ${fit}; those are shown.`);
    } else if (!binaryFits) warnings.push('This STL file has extra bytes at its end; they are ignored.');
    const n = Math.min(count, Math.floor((bytes.length - 84) / 50));
    const verts = new Array<number>(n * 9);
    for (let t = 0; t < n; t++) {
      const o = 84 + t * 50 + 12;
      for (let k = 0; k < 9; k++) verts[t * 9 + k] = dv.getFloat32(o + k * 4, true);
    }
    solids.push({ name, verts });
  }
  const meshes: MeshPrim[] = [];
  let bad = 0;
  for (const s of solids) {
    const tris = s.verts.length / 9;
    if (!tris) continue;
    const positions = new Float32Array(tris * 9);
    const normals = new Float32Array(tris * 9);
    const keep: number[] = [];
    for (let t = 0; t < tris; t++) {
      const o = t * 9;
      // Z-up to Y-up.
      for (let k = 0; k < 3; k++) {
        const x = s.verts[o + k * 3],
          y = s.verts[o + k * 3 + 1],
          z = s.verts[o + k * 3 + 2];
        positions[o + k * 3] = x;
        positions[o + k * 3 + 1] = z;
        positions[o + k * 3 + 2] = -y;
      }
      if (!Array.from(positions.subarray(o, o + 9)).every(Number.isFinite)) {
        bad++;
        positions.fill(0, o, o + 9);
        continue;
      }
      const ux = positions[o + 3] - positions[o],
        uy = positions[o + 4] - positions[o + 1],
        uz = positions[o + 5] - positions[o + 2];
      const vx = positions[o + 6] - positions[o],
        vy = positions[o + 7] - positions[o + 1],
        vz = positions[o + 8] - positions[o + 2];
      const nx = uy * vz - uz * vy,
        ny = uz * vx - ux * vz,
        nz = ux * vy - uy * vx;
      const l = Math.hypot(nx, ny, nz);
      if (!(l > 0)) continue; // a triangle with no area
      for (let k = 0; k < 3; k++) {
        normals[o + k * 3] = nx / l;
        normals[o + k * 3 + 1] = ny / l;
        normals[o + k * 3 + 2] = nz / l;
      }
      keep.push(t * 3, t * 3 + 1, t * 3 + 2);
    }
    meshes.push({ name: s.name, positions, normals, indices: Uint32Array.from(keep), material: -1, node: 0, skin: -1 });
  }
  if (bad) warnings.push(`${bad} triangle${bad === 1 ? ' has' : 's have'} broken numbers and ${bad === 1 ? 'was' : 'were'} skipped.`);
  if (!meshes.length) throw new ModelError('This STL file has no triangles: there is nothing in it to draw.');
  return finishModel({
    format: 'stl',
    meshes,
    materials: [],
    images: [],
    nodes: [{ name, parent: -1, children: [], translation: [0, 0, 0], rotation: [0, 0, 0, 1], scale: [1, 1, 1], mesh: meshes.map((_, i) => i) }],
    roots: [0],
    skins: [],
    animations: [],
    warnings,
  });
}
