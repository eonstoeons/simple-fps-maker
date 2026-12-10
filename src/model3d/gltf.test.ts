import { describe, expect, it } from 'vitest';
import { FBX_MESSAGE, ModelError, checkModel, modelInfo, parseGLB, parseGLTF, parseModel } from './index';
import { GltfBuilder, cubeGLB, stripGLB } from './test-helpers';

describe('GLB reading', () => {
  it('reads the textured cube: stats, bounds, material, image left encoded', () => {
    const m = parseGLB(cubeGLB());
    expect(m.format).toBe('glb');
    expect(m.stats).toEqual({ triangles: 12, vertices: 24, meshes: 1, materials: 1, textures: 1, animations: 0, joints: 0 });
    // The cube's node is moved up by 0.5: it stands on y = 0.
    expect(m.bounds.min.map((v) => +v.toFixed(5))).toEqual([-0.5, 0, -0.5]);
    expect(m.bounds.max.map((v) => +v.toFixed(5))).toEqual([0.5, 1, 0.5]);
    expect(m.materials[0]).toMatchObject({ name: 'Cube', texture: 0, filter: 'nearest', baseColor: [1, 1, 1, 1] });
    expect(m.images[0].mime).toBe('image/png');
    expect([...m.images[0].bytes.subarray(0, 4)]).toEqual([0x89, 0x50, 0x4e, 0x47]);
    const p = m.meshes[0];
    // Interleaved positions and normals (byteStride 24) read apart correctly.
    expect([...p.positions.subarray(0, 3)]).toEqual([-0.5, -0.5, 0.5]);
    expect([...p.normals!.subarray(0, 3)]).toEqual([0, 0, 1]);
    expect(p.indices).toBeInstanceOf(Uint32Array);
    expect(p.indices.length).toBe(36);
    expect(p.node).toBe(0);
    expect(m.nodes[0].mesh).toEqual([0]);
    expect(m.warnings).toEqual([]);
    expect(checkModel(m)).toEqual([]);
  });

  it('reads the skinned strip: joints from bytes, weights from normalised bytes, three animations', () => {
    const m = parseGLB(stripGLB());
    expect(m.stats).toMatchObject({ triangles: 8, vertices: 10, joints: 2, animations: 3 });
    const p = m.meshes[0];
    expect(p.skin).toBe(0);
    expect(p.joints).toBeInstanceOf(Uint16Array);
    // Vertices 4 and 5 are at y = 1 (Root); 6 and up are above it (Tip).
    expect([...p.joints!.subarray(4 * 4, 5 * 4)]).toEqual([0, 0, 0, 0]);
    expect([...p.joints!.subarray(6 * 4, 7 * 4)]).toEqual([1, 0, 0, 0]);
    expect(p.weights![0]).toBeCloseTo(1, 6);
    expect(m.skins[0].joints).toEqual([1, 2]);
    expect(m.skins[0].inverseBind[16 + 13]).toBe(-1);
    expect(m.animations.map((a) => [a.name, a.duration, a.channels[0].interpolation])).toEqual([
      ['Bend', 1, 'LINEAR'],
      ['Step', 1, 'STEP'],
      ['Cubic', 1, 'CUBICSPLINE'],
    ]);
    // Rotation keys stored as normalised shorts come back as unit quaternions.
    const q = m.animations[0].channels[0].values;
    expect(q[7]).toBeCloseTo(Math.SQRT1_2, 4);
    expect(m.nodes[2].parent).toBe(1);
    const info = modelInfo(m);
    expect(info.skinned).toBe(true);
    expect(info.lines.join(' ')).toContain('Bend (1.00 s)');
  });

  it('reads .gltf with the buffer embedded as a data: URI, and with an external .bin found through resolve', () => {
    const glb = parseGLB(cubeGLB());
    const g = new GltfBuilder();
    const pos = g.accessor(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]), 'VEC3');
    g.json.meshes = [{ primitives: [{ attributes: { POSITION: pos } }] }];
    g.json.nodes = [{ mesh: 0 }];
    g.json.scenes = [{ nodes: [0] }];
    const embedded = parseGLTF(g.gltf().text);
    expect(embedded.format).toBe('gltf');
    expect(embedded.stats.triangles).toBe(1);
    // No normals in the file: flat ones are made, facing +Z for this triangle.
    expect([...embedded.meshes[0].normals!.subarray(0, 3)]).toEqual([0, 0, 1]);
    const ext = g.gltf('data/my%20tri.bin');
    const files: Record<string, Uint8Array> = { 'data/my tri.bin': ext.bin };
    const viaResolve = parseModel('tri.gltf', new TextEncoder().encode(ext.text), (uri) => files[uri] ?? null);
    expect(viaResolve.stats.triangles).toBe(1);
    expect(() => parseGLTF(ext.text, () => null)).toThrow(/needs the file "data\/my%20tri.bin"/);
    expect(glb.format).toBe('glb');
  });

  it('turns triangle strips and fans into triangles, skipping points and lines', () => {
    const g = new GltfBuilder();
    // A strip of 4 vertices (2 triangles) and a fan of 5 (3 triangles), all facing +Z.
    const strip = g.accessor(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 1, 0]), 'VEC3');
    const fan = g.accessor(new Float32Array([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0, -1, 1, 0]), 'VEC3');
    g.json.meshes = [
      {
        primitives: [
          { attributes: { POSITION: strip }, mode: 5 },
          { attributes: { POSITION: fan }, mode: 6 },
          { attributes: { POSITION: fan }, mode: 1 },
        ],
      },
    ];
    g.json.nodes = [{ mesh: 0 }];
    g.json.scenes = [{ nodes: [0] }];
    const m = parseGLB(g.glb());
    expect(m.meshes.map((p) => p.indices.length / 3)).toEqual([2, 3]);
    // Every triangle keeps its counter-clockwise winding: flat normals all face +Z.
    for (const p of m.meshes) for (let v = 0; v < p.normals!.length / 3; v++) expect(p.normals![v * 3 + 2]).toBeCloseTo(1, 6);
    expect(m.warnings.join(' ')).toMatch(/Lines and points/);
  });

  it('reads sparse accessors and every component type', () => {
    const g = new GltfBuilder();
    const base = g.accessor(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]), 'VEC3');
    // Replace vertex 1 with (5, 0, 0) through a sparse substitution (indices as bytes).
    const si = g.view(new Uint8Array([1, 0, 0, 0]));
    const sv = g.view(new Uint8Array(new Float32Array([5, 0, 0]).buffer));
    g.json.accessors[base].sparse = { count: 1, indices: { bufferView: si, componentType: 5121 }, values: { bufferView: sv } };
    // Texture coordinates as normalised unsigned shorts, colours as normalised signed bytes (clamped at -1).
    const uv = g.accessor(new Uint16Array([0, 0, 65535, 0, 0, 65535]), 'VEC2', { normalized: true });
    const col = g.accessor(new Int8Array([127, 0, -128, 127, 127, 127, 127, 127, 0, 0, 0, 127]), 'VEC4', { normalized: true });
    g.json.meshes = [{ primitives: [{ attributes: { POSITION: base, TEXCOORD_0: uv, COLOR_0: col } }] }];
    g.json.nodes = [{ mesh: 0 }];
    g.json.scenes = [{ nodes: [0] }];
    const m = parseGLB(g.glb());
    const p = m.meshes[0];
    // Flat normals unweld the vertices but keep their order for a single triangle.
    expect([...p.positions.subarray(3, 6)]).toEqual([5, 0, 0]);
    expect([...p.uvs!.subarray(2, 4)]).toEqual([1, 0]);
    expect(p.colors![2]).toBe(-1);
    expect(p.colors![0]).toBe(1);
    expect(m.bounds.max[0]).toBe(5);
  });

  it('gives a ModelError, never a crash, for damaged files', () => {
    const good = cubeGLB();
    const cases: Uint8Array[] = [
      good.subarray(0, 10), // too short
      good.subarray(0, 200), // cut short
      new Uint8Array([0x67, 0x6c, 0x54, 0x46, 2, 0, 0, 0, 40, 0, 0, 0, ...new Array(28).fill(7)]), // garbage chunks
      new TextEncoder().encode('not a model at all'),
    ];
    const broken = good.slice();
    broken[30] = 0x7b; // damage the JSON
    cases.push(broken);
    for (const c of cases) {
      expect(() => parseGLB(c)).toThrow(ModelError);
      expect(() => parseModel('thing.glb', c)).toThrow(ModelError);
    }
    expect(() => parseGLB(good.subarray(0, 200))).toThrow(/cut short/);
  });

  it('says plainly when the binary chunk is missing', () => {
    const g = new GltfBuilder();
    const pos = g.accessor(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]), 'VEC3');
    g.json.meshes = [{ primitives: [{ attributes: { POSITION: pos } }] }];
    g.json.nodes = [{ mesh: 0 }];
    expect(() => parseGLB(g.glb({ noBin: true }))).toThrow("This GLB file's binary chunk is missing; the file is damaged.");
  });

  it('refuses Draco and meshopt compression with advice, and warns about morph targets and material effects', () => {
    const g = new GltfBuilder();
    const pos = g.accessor(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]), 'VEC3');
    g.json.meshes = [{ primitives: [{ attributes: { POSITION: pos }, targets: [{ POSITION: pos }] }] }];
    g.json.nodes = [{ mesh: 0 }];
    g.json.materials = [{ extensions: { KHR_materials_clearcoat: {} } }];
    g.json.meshes[0].primitives[0].material = 0;
    g.json.extensionsUsed = ['KHR_materials_clearcoat'];
    const m = parseGLB(g.glb());
    expect(m.warnings.join(' ')).toMatch(/morph targets/);
    expect(m.warnings.join(' ')).toMatch(/KHR_materials_clearcoat/);
    g.json.extensionsRequired = ['KHR_draco_mesh_compression'];
    expect(() => parseGLB(g.glb())).toThrow(/Draco.*Export it again without compression/);
    g.json.extensionsRequired = ['EXT_meshopt_compression'];
    expect(() => parseGLB(g.glb())).toThrow(/meshoptimizer/);
  });

  it('places nodes given as matrices, and parts used by two nodes', () => {
    const g = new GltfBuilder();
    const pos = g.accessor(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]), 'VEC3');
    g.json.meshes = [{ primitives: [{ attributes: { POSITION: pos } }] }];
    // Node 0: scale 2, moved up 3 (as a matrix). Node 1: its child, moved 10 along x, using the same mesh.
    g.json.nodes = [
      { mesh: 0, matrix: [2, 0, 0, 0, 0, 2, 0, 0, 0, 0, 2, 0, 0, 3, 0, 1], children: [1] },
      { mesh: 0, translation: [10, 0, 0] },
    ];
    const m = parseGLB(g.glb());
    expect(m.nodes[0].translation).toEqual([0, 3, 0]);
    expect(m.nodes[0].scale).toEqual([2, 2, 2]);
    expect(m.meshes).toHaveLength(2);
    expect(m.meshes[0].positions).toBe(m.meshes[1].positions); // shared, not copied
    // The child is moved 10 in its parent's scaled space: x from 20 to 22.
    expect(m.bounds).toEqual({ min: [0, 3, 0], max: [22, 5, 0] });
    expect(m.roots).toEqual([0]);
  });

  it('applies KHR_texture_transform to texture coordinates', () => {
    const g = new GltfBuilder();
    const pos = g.accessor(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]), 'VEC3');
    const uv = g.accessor(new Float32Array([0, 0, 1, 0, 0, 1]), 'VEC2');
    g.json.images = [{ uri: 'missing.png' }];
    g.json.textures = [{ source: 0 }];
    g.json.materials = [
      { pbrMetallicRoughness: { baseColorTexture: { index: 0, extensions: { KHR_texture_transform: { offset: [0.5, 0], scale: [0.5, 0.5] } } } } },
    ];
    g.json.meshes = [{ primitives: [{ attributes: { POSITION: pos, TEXCOORD_0: uv }, material: 0 }] }];
    g.json.nodes = [{ mesh: 0 }];
    const m = parseGLB(g.glb());
    expect([...m.meshes[0].uvs!.subarray(0, 4)]).toEqual([0.5, 0, 1, 0]);
    // The texture file isn't there: kept as missing, with a warning, and checkModel says so.
    expect(m.images[0]).toMatchObject({ missing: true, uri: 'missing.png' });
    expect(checkModel(m).join(' ')).toMatch(/texture "missing.png" is missing/);
  });
});

describe('parseModel', () => {
  it('gives the friendly FBX message, by name or by content', () => {
    expect(() => parseModel('hero.fbx', new Uint8Array([1, 2, 3]))).toThrow(FBX_MESSAGE);
    const binaryFbx = new TextEncoder().encode('Kaydara FBX Binary  \0\x1a\0');
    expect(() => parseModel('hero.bin', binaryFbx)).toThrow(FBX_MESSAGE);
    expect(FBX_MESSAGE).toBe(
      "FBX files can't be read directly yet. Export the model as GLB/glTF from Blender (File > Export > glTF 2.0) or another 3D app, and import that.",
    );
  });

  it('chooses the reader by name and by first bytes, and explains other formats', () => {
    expect(parseModel('cube.GLB', cubeGLB()).format).toBe('glb');
    expect(parseModel('renamed.dat', cubeGLB()).format).toBe('glb');
    expect(() => parseModel('scene.blend', new Uint8Array([1]))).toThrow(/File > Export > glTF 2.0/);
    expect(() => parseModel('model.3ds', new Uint8Array([1]))).toThrow(ModelError);
    expect(() => parseModel('empty.obj', new Uint8Array(0))).toThrow(/is empty/);
    expect(() => parseModel('photo.png', new Uint8Array([0x89, 0x50]))).toThrow(/isn't a model file/);
  });
});
