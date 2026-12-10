import { describe, expect, it } from 'vitest';
import { ModelError, parseGLB, parseModel, parseOBJ, parseSTL, poseAt, renderModel, type ModelData } from './index';
import { CUBE_TEXTURE, MTL_CUBE, OBJ_CUBE, cubeGLB, stripGLB } from './test-helpers';

/** A small repeatable random number generator. */
function rng(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Damage a copy of a file: change a few bytes, or cut it short. */
function damage(src: Uint8Array, rand: () => number): Uint8Array {
  if (rand() < 0.2) return src.slice(0, Math.floor(rand() * src.length));
  const out = src.slice();
  const n = 1 + Math.floor(rand() * 8);
  for (let k = 0; k < n; k++) out[Math.floor(rand() * out.length)] = Math.floor(rand() * 256);
  return out;
}

/** Either a model that can be posed and drawn, or a ModelError: never anything else. */
function survives(read: () => ModelData): 'ok' | 'refused' {
  let m: ModelData;
  try {
    m = read();
  } catch (e) {
    expect(e).toBeInstanceOf(ModelError);
    return 'refused';
  }
  const anim = m.animations.length ? 0 : null;
  poseAt(m, anim, 0.5);
  const img = renderModel(m, [CUBE_TEXTURE], { width: 12, height: 12, anim, time: 0.5, supersample: 2 });
  expect(img.data.length).toBe(12 * 12 * 4);
  return 'ok';
}

describe('damaged files', () => {
  it('GLB: random damage gives a model or a ModelError, never a crash', () => {
    const rand = rng(1);
    const tally = { ok: 0, refused: 0 };
    for (const base of [cubeGLB(), stripGLB()])
      for (let i = 0; i < 150; i++) {
        const bad = damage(base, rand);
        tally[survives(() => parseGLB(bad))]++;
        tally[survives(() => parseModel('x.glb', bad))]++;
      }
    expect(tally.ok).toBeGreaterThan(0);
    expect(tally.refused).toBeGreaterThan(0);
  });

  it('OBJ and STL: random damage gives a model or a ModelError, never a crash', () => {
    const rand = rng(2);
    const obj = new TextEncoder().encode(OBJ_CUBE);
    const mtl = new TextEncoder().encode(MTL_CUBE);
    const stl = new Uint8Array(84 + 50 * 2);
    new DataView(stl.buffer).setUint32(80, 2, true);
    for (let i = 0; i < 100; i++) {
      survives(() => parseOBJ(damage(obj, rand), () => damage(mtl, rand)));
      survives(() => parseSTL(damage(stl, rand)));
    }
  });

  it('a GLB whose accessor claims a huge count is refused before making room for it', () => {
    const glb = cubeGLB();
    const jsonLen = new DataView(glb.buffer).getUint32(12, true);
    const json = JSON.parse(new TextDecoder().decode(glb.subarray(20, 20 + jsonLen)));
    json.accessors[0].count = 40_000_000;
    const text = new TextEncoder().encode(JSON.stringify(json).padEnd(Math.ceil(JSON.stringify(json).length / 4) * 4, ' '));
    const bin = glb.subarray(20 + jsonLen);
    const out = new Uint8Array(20 + text.length + bin.length);
    const dv = new DataView(out.buffer);
    out.set(glb.subarray(0, 12));
    dv.setUint32(8, out.length, true);
    dv.setUint32(12, text.length, true);
    dv.setUint32(16, 0x4e4f534a, true);
    out.set(text, 20);
    out.set(bin, 20 + text.length);
    expect(() => parseGLB(out)).toThrow(/reads past the end/);
  });
});
