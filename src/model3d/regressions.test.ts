/** Regression tests for problems an independent review found (each one failed before its fix). */
import { describe, expect, it } from 'vitest';
import { bindPose, parseGLB, posedVertices, renderModel, type RGBAImage } from './index';
import { GltfBuilder } from './test-helpers';

const FLAT = { dir: [0, 0, 1] as [number, number, number], ambient: 1, intensity: 0 };
const drawn = (img: RGBAImage) => img.data.filter((v, i) => i % 4 === 3 && v > 0).length;

/** A triangle (0,0,0), (1,0,0), (0,1,0) facing +Z, with joints and weights per vertex. */
function skinnedTriangle(g: GltfBuilder, joints: number[], weights: number[]): number {
  const P = g.accessor(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]), 'VEC3');
  const J = g.accessor(new Uint8Array([...joints, ...joints, ...joints]), 'VEC4');
  const W = g.accessor(new Float32Array([...weights, ...weights, ...weights]), 'VEC4');
  g.json.meshes = [{ primitives: [{ attributes: { POSITION: P, JOINTS_0: J, WEIGHTS_0: W } }] }];
  return 0;
}

describe('fixes from the independent review', () => {
  it('see-through triangles sharing an edge draw it once (no darker seam)', () => {
    const g = new GltfBuilder();
    const P = g.accessor(new Float32Array([-1, 0, 0, 1, 0, 0, 1, 2, 0, -1, 2, 0]), 'VEC3');
    const I = g.accessor(new Uint16Array([0, 1, 2, 0, 2, 3]), 'SCALAR');
    g.json.materials = [{ pbrMetallicRoughness: { baseColorFactor: [1, 0, 0, 0.5] }, alphaMode: 'BLEND' }];
    g.json.meshes = [{ primitives: [{ attributes: { POSITION: P }, indices: I, material: 0 }] }];
    g.json.nodes = [{ mesh: 0 }];
    const m = parseGLB(g.glb());
    // 16 pixels across a 2-unit quad: its diagonal runs exactly through pixel centres.
    const img = renderModel(m, [], { width: 16, height: 16, margin: 0, light: FLAT });
    const alphas = new Set<number>();
    for (let i = 3; i < img.data.length; i += 4) alphas.add(img.data[i]);
    expect([...alphas]).toEqual([128]);
    // And opaque, the same quad covers every pixel: the rule leaves no gaps.
    m.materials[0].alphaMode = 'OPAQUE';
    expect(drawn(renderModel(m, [], { width: 16, height: 16, margin: 0, light: FLAT }))).toBe(256);
  });

  it('a skinned mesh under a mirroring parent is drawn, not culled inside-out', () => {
    const skinned = new GltfBuilder();
    skinnedTriangle(skinned, [0, 0, 0, 0], [1, 0, 0, 0]);
    skinned.json.nodes = [{ scale: [-1, 1, 1], children: [1, 2] }, { mesh: 0, skin: 0 }, { name: 'Joint' }];
    skinned.json.skins = [{ joints: [2] }];
    const rigid = new GltfBuilder();
    skinnedTriangle(rigid, [0, 0, 0, 0], [1, 0, 0, 0]);
    rigid.json.nodes = [{ scale: [-1, 1, 1], children: [1] }, { mesh: 0 }];
    const view = { width: 32, height: 32, light: FLAT };
    const a = drawn(renderModel(parseGLB(skinned.glb()), [], view));
    const b = drawn(renderModel(parseGLB(rigid.glb()), [], view));
    expect(b).toBeGreaterThan(50);
    expect(a).toBe(b);
  });

  it('weights on missing joints are dropped and the rest rescaled, without changing other uses of the mesh', () => {
    const g = new GltfBuilder();
    skinnedTriangle(g, [0, 1, 0, 0], [0.5, 0.5, 0, 0]);
    // The same mesh with two skins: A has one joint (so joint 1 is missing), B has two.
    g.json.nodes = [{ mesh: 0, skin: 0 }, { mesh: 0, skin: 1 }, { name: 'J0' }, { name: 'J1' }];
    g.json.skins = [{ joints: [2] }, { joints: [2, 3] }];
    g.json.scenes = [{ nodes: [0, 1, 2, 3] }];
    const m = parseGLB(g.glb());
    expect([...m.meshes[0].weights!.subarray(0, 4)]).toEqual([1, 0, 0, 0]);
    expect([...m.meshes[1].weights!.subarray(0, 4)]).toEqual([0.5, 0.5, 0, 0]);
    // Posed at rest (joints at identity), the vertices stay put rather than being pulled to half way.
    const pos = posedVertices(m, bindPose(m), m.meshes[0]).positions;
    expect([...pos.subarray(3, 6)]).toEqual([1, 0, 0]);
    expect(m.warnings.join(' ')).toMatch(/joints its skin does not have/);
  });

  it('skinned vertices that no joint moves go where their node puts them', () => {
    const g = new GltfBuilder();
    skinnedTriangle(g, [0, 0, 0, 0], [0, 0, 0, 0]);
    g.json.nodes = [{ mesh: 0, skin: 0, translation: [0, 5, 0] }, { name: 'J0' }];
    g.json.skins = [{ joints: [1] }];
    g.json.scenes = [{ nodes: [0, 1] }];
    const m = parseGLB(g.glb());
    expect(m.bounds).toEqual({ min: [0, 5, 0], max: [1, 6, 0] });
  });

  it('a file naming a scene it does not have shows its first scene, with a note', () => {
    const g = new GltfBuilder();
    const P = g.accessor(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]), 'VEC3');
    g.json.meshes = [{ primitives: [{ attributes: { POSITION: P } }] }];
    g.json.nodes = [{ mesh: 0 }];
    g.json.scenes = [{ nodes: [0] }];
    g.json.scene = 3;
    const m = parseGLB(g.glb());
    expect(m.stats.triangles).toBe(1);
    expect(m.warnings.join(' ')).toMatch(/scene 4, which isn't in it/);
  });

  it('broken KHR_texture_transform values fall back to the defaults (no NaN texture coordinates)', () => {
    const g = new GltfBuilder();
    const P = g.accessor(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]), 'VEC3');
    const T = g.accessor(new Float32Array([0, 0, 1, 0, 0, 1]), 'VEC2');
    g.json.images = [{ uri: 'x.png' }];
    g.json.textures = [{ source: 0 }];
    g.json.materials = [{ pbrMetallicRoughness: { baseColorTexture: { index: 0, extensions: { KHR_texture_transform: { offset: ['a'], scale: [2] } } } } }];
    g.json.meshes = [{ primitives: [{ attributes: { POSITION: P, TEXCOORD_0: T }, material: 0 }] }];
    g.json.nodes = [{ mesh: 0 }];
    const uvs = parseGLB(g.glb()).meshes[0].uvs!;
    expect([...uvs]).toEqual([0, 0, 1, 0, 0, 1]);
  });
});
