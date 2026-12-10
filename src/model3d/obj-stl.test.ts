import { describe, expect, it } from 'vitest';
import { ModelError, checkModel, parseModel, parseOBJ, parseSTL } from './index';
import { CUBE_TEXTURE, MTL_CUBE, OBJ_CUBE, encodePNG } from './test-helpers';

const enc = (s: string) => new TextEncoder().encode(s);

describe('OBJ reading', () => {
  const png = encodePNG(CUBE_TEXTURE);
  const files: Record<string, Uint8Array> = { 'cube.mtl': enc(MTL_CUBE), 'cube.png': png };
  const resolve = (uri: string) => files[uri] ?? null;

  it('reads objects as separate pieces, quads fanned to triangles, negative indices, MTL colour and texture', () => {
    const m = parseModel('cube.obj', enc(OBJ_CUBE), resolve);
    expect(m.format).toBe('obj');
    expect(m.stats).toMatchObject({ triangles: 12, meshes: 2, materials: 2, textures: 1 });
    expect(m.meshes.map((p) => p.name)).toEqual(['Front (Painted)', 'Back (Plain)']);
    expect(m.bounds).toEqual({ min: [-0.5, 0, -0.5], max: [0.5, 1, 0.5] });
    const painted = m.materials[m.meshes[0].material];
    expect(painted).toMatchObject({ name: 'Painted', texture: 0, alphaMode: 'MASK' });
    expect(m.images[0]).toMatchObject({ mime: 'image/png', uri: 'textures/cube.png' });
    expect(m.images[0].bytes).toEqual(png);
    const plain = m.materials[m.meshes[1].material];
    expect(plain.baseColor).toEqual([0.2, 0.4, 0.6, 1]);
    expect(m.meshes[1].uvs).toBeUndefined();
    // Texture v is flipped to glTF's top-left origin: vt 0.25 0.75 becomes (0.25, 0.25).
    expect([...m.meshes[0].uvs!.subarray(0, 2)]).toEqual([0.25, 0.25]);
    // No normals in the file and no smoothing: flat normals facing out of the cube.
    const p = m.meshes[0];
    for (let t = 0; t < p.indices.length; t += 3) {
      const v = p.indices[t];
      const n = [...p.normals!.subarray(v * 3, v * 3 + 3)];
      const c = [0, 1, 2].map((k) => (p.positions[v * 3 + k] + p.positions[p.indices[t + 1] * 3 + k] + p.positions[p.indices[t + 2] * 3 + k]) / 3);
      // The face's centre minus the cube's centre points the same way as its normal.
      expect(n[0] * c[0] + n[1] * (c[1] - 0.5) + n[2] * c[2]).toBeGreaterThan(0);
    }
    expect(m.warnings).toEqual([]);
  });

  it('smooths faces without normals when smoothing is on, and uses normals from the file', () => {
    const smooth = parseOBJ('v 0 0 0\nv 1 0 0\nv 1 1 0\nv 0 1 0\nv 0.5 0.5 1\ns 1\nf 1 2 5\nf 2 3 5\nf 3 4 5\nf 4 1 5\n');
    const p = smooth.meshes[0];
    // The tip (shared by every face) gets the average: straight up the z axis.
    const tip = Math.floor([...p.positions].findIndex((_, i) => i % 3 === 2 && p.positions[i] === 1) / 3);
    expect(p.normals![tip * 3 + 2]).toBeCloseTo(1, 5);
    const withNormals = parseOBJ('v 0 0 0\nv 1 0 0\nv 0 1 0\nvn 0 0 2\nf 1//1 2//1 3//1\n');
    expect([...withNormals.meshes[0].normals!.subarray(0, 3)]).toEqual([0, 0, 1]);
  });

  it('reads polygons, vertex colours, and warns about what it cannot find', () => {
    const m = parseOBJ('mtllib nowhere.mtl\nv 0 0 0 1 0 0\nv 1 0 0 1 0 0\nv 1 1 0 1 0 0\nv 0.5 1.5 0 1 0 0\nv 0 1 0 1 0 0\nf 1 2 3 4 5\nf 1 2 99\n');
    expect(m.stats.triangles).toBe(3);
    expect(m.meshes[0].colors![0]).toBe(1);
    expect(m.warnings.join(' ')).toMatch(/"nowhere.mtl" wasn't found/);
    expect(m.warnings.join(' ')).toMatch(/1 face pointed at vertices that don't exist/);
    expect(() => parseOBJ('# nothing here\n')).toThrow(ModelError);
  });

  it('notes a texture with no texture coordinates to place it', () => {
    const m = parseOBJ('mtllib a.mtl\nusemtl T\nv 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3\n', (u) =>
      u === 'a.mtl' ? enc('newmtl T\nmap_Kd t.png\n') : u === 't.png' ? png : null,
    );
    expect(checkModel(m).join(' ')).toMatch(/texture but no texture coordinates/);
  });
});

/** A binary STL of the given triangles (Z-up). */
function binarySTL(tris: number[][]): Uint8Array {
  const out = new Uint8Array(84 + 50 * tris.length);
  const dv = new DataView(out.buffer);
  out.set(enc('solid but actually binary'), 0); // some exporters start binary files with "solid"
  dv.setUint32(80, tris.length, true);
  tris.forEach((t, i) => t.forEach((v, k) => dv.setFloat32(84 + i * 50 + 12 + k * 4, v, true)));
  return out;
}

describe('STL reading', () => {
  // A tetrahedron, Z-up, 2 tall, sitting on z = 0, counter-clockwise from outside.
  const A = [0, 0, 0],
    B = [1, 0, 0],
    C = [0, 1, 0],
    D = [0, 0, 2];
  const tris = [
    [...A, ...C, ...B],
    [...A, ...B, ...D],
    [...A, ...D, ...C],
    [...B, ...C, ...D],
  ];

  it('reads binary STL (even when its header starts with "solid") and turns Z-up to Y-up', () => {
    const m = parseSTL(binarySTL(tris));
    expect(m.format).toBe('stl');
    expect(m.stats).toMatchObject({ triangles: 4, vertices: 12, materials: 0 });
    // (x, y, z) → (x, z, -y): 2 tall in y now; y from 0 to 1 became z from 0 to -1.
    expect(m.bounds).toEqual({ min: [0, 0, -1], max: [1, 2, 0] });
    // Normals point outwards: the face on the old z = 0 plane (now y = 0) faces down.
    expect([...m.meshes[0].normals!.subarray(0, 3)].map((v) => Math.round(v))).toEqual([0, -1, 0]);
  });

  it('reads ASCII STL', () => {
    const facet = (t: number[]) =>
      `facet normal 0 0 0\n outer loop\n${[0, 1, 2].map((k) => `  vertex ${t.slice(k * 3, k * 3 + 3).join(' ')}`).join('\n')}\n endloop\nendfacet\n`;
    const text = `solid tetra\n${tris.map(facet).join('')}endsolid tetra\n`;
    const m = parseModel('tetra.stl', enc(text));
    expect(m.stats.triangles).toBe(4);
    expect(m.meshes[0].name).toBe('tetra');
    expect(m.bounds).toEqual({ min: [0, 0, -1], max: [1, 2, 0] });
  });

  it('rejects broken STL plainly', () => {
    expect(() => parseSTL(new Uint8Array(20))).toThrow(ModelError);
    expect(() => parseSTL(enc('solid x\n vertex 1 2 nope\nendsolid\n'))).toThrow(/can't be read/);
    const cut = binarySTL(tris).subarray(0, 84 + 50 * 2);
    const m = parseSTL(cut);
    expect(m.stats.triangles).toBe(2);
    expect(m.warnings.join(' ')).toMatch(/cut short/);
  });
});
