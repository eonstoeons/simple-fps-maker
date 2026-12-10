import { describe, expect, it } from 'vitest';
import { framesFromSheet, layoutSheet, scaleNearest, trimBounds, type RgbaImage, type SourceFrame } from './layout';

const solid = (w: number, h: number, c: [number, number, number, number]): RgbaImage => {
  const data = new Uint8Array(w * h * 4);
  for (let i = 0; i < w * h; i++) data.set(c, i * 4);
  return { width: w, height: h, data };
};
const px = (img: { width: number; data: Uint8Array }, x: number, y: number) => Array.from(img.data.subarray((y * img.width + x) * 4, (y * img.width + x) * 4 + 4));
const fr = (name: string, w: number, h: number, c: [number, number, number, number] = [255, 0, 0, 255]): SourceFrame => ({ name, image: solid(w, h, c), durationMs: 100 });
const three = () => [fr('a', 4, 4, [255, 0, 0, 255]), fr('b', 4, 4, [0, 255, 0, 255]), fr('c', 4, 4, [0, 0, 255, 255])];

describe('layoutSheet geometry', () => {
  it('horizontal with padding, spacing and margin', () => {
    const r = layoutSheet(three(), [], { layout: 'horizontal', padding: 1, spacing: 2, margin: 3 });
    expect(r.errors).toEqual([]);
    expect([r.width, r.height]).toEqual([28, 12]);
    expect(r.frames.map((f) => [f.x, f.y, f.w, f.h])).toEqual([[4, 4, 4, 4], [12, 4, 4, 4], [20, 4, 4, 4]]);
    expect(px(r, 4, 4)).toEqual([255, 0, 0, 255]);
    expect(px(r, 12, 7)).toEqual([0, 255, 0, 255]);
    expect(px(r, 3, 4)).toEqual([0, 0, 0, 0]); // padding stays transparent
    expect(px(r, 24, 4)).toEqual([0, 0, 0, 0]);
    expect(px(r, 20, 7)).toEqual([0, 0, 255, 255]);
  });
  it('vertical', () => {
    const r = layoutSheet(three(), [], { layout: 'vertical', padding: 1, spacing: 2, margin: 3 });
    expect([r.width, r.height]).toEqual([12, 28]);
    expect(r.frames.map((f) => [f.x, f.y])).toEqual([[4, 4], [4, 12], [4, 20]]);
  });
  it('grid with columns and default columns', () => {
    const five = [...three(), fr('d', 4, 4), fr('e', 4, 4)];
    const r = layoutSheet(five, [], { layout: 'grid', columns: 2, spacing: 1, margin: 2, padding: 1 });
    // cell 6, 2 cols, 3 rows
    expect([r.width, r.height]).toEqual([4 + 12 + 1, 4 + 18 + 2]);
    expect(r.frames.map((f) => [f.x, f.y])).toEqual([[3, 3], [10, 3], [3, 10], [10, 10], [3, 17]]);
    const d = layoutSheet(five, [], { layout: 'grid' }); // ceil(sqrt 5) = 3 columns
    expect([d.width, d.height]).toEqual([12, 8]);
  });
  it('packed is deterministic shelf packing by height then name', () => {
    const f = [fr('c', 4, 2), fr('b', 4, 4), fr('a', 4, 4)];
    const r = layoutSheet(f, [], { layout: 'packed', maxWidth: 8 });
    expect([r.width, r.height]).toEqual([8, 6]);
    const byName = Object.fromEntries(r.frames.map((x) => [x.name, [x.x, x.y]]));
    expect(byName).toEqual({ a: [0, 0], b: [4, 0], c: [0, 4] });
    expect(r.frames.map((x) => x.name)).toEqual(['c', 'b', 'a']); // sequence kept
    expect(layoutSheet(f, [], { layout: 'packed', maxWidth: 8 })).toEqual(r);
  });
  it('powerOfTwo and background', () => {
    const r = layoutSheet(three(), [], { layout: 'horizontal', powerOfTwo: true, background: [10, 20, 30, 255] });
    expect([r.width, r.height]).toEqual([16, 4]);
    expect(px(r, 13, 0)).toEqual([10, 20, 30, 255]);
    expect(px(r, 0, 0)).toEqual([255, 0, 0, 255]);
  });
});

describe('layoutSheet pixels', () => {
  it('scale 2 is nearest neighbour and scales coordinates and pivot', () => {
    const img: RgbaImage = { width: 2, height: 1, data: new Uint8Array([1, 2, 3, 255, 9, 8, 7, 255]) };
    const r = layoutSheet([{ name: 'a', image: img, durationMs: 50 }], [], { layout: 'horizontal', scale: 2 });
    expect([r.width, r.height]).toEqual([4, 2]);
    expect(px(r, 1, 1)).toEqual([1, 2, 3, 255]);
    expect(px(r, 2, 0)).toEqual([9, 8, 7, 255]);
    expect(r.frames[0].pivot).toEqual({ x: 2, y: 2 });
    expect(r.frames[0].sourceW).toBe(4);
    expect(scaleNearest(img, 3).width).toBe(6);
  });
  it('trim keeps visible pixels and records the offsets and pivot', () => {
    const img = solid(4, 4, [0, 0, 0, 0]);
    for (const [x, y] of [[1, 1], [2, 1], [1, 2], [2, 2]]) img.data.set([5, 6, 7, 1], (y * 4 + x) * 4); // alpha 1 is still visible
    expect(trimBounds(img)).toEqual({ x: 1, y: 1, w: 2, h: 2 });
    const r = layoutSheet([{ name: 'a', image: img, durationMs: 100 }], [], { layout: 'horizontal', trim: true });
    const f = r.frames[0];
    expect([f.w, f.h, f.trimmed, f.sourceX, f.sourceY, f.sourceW, f.sourceH]).toEqual([2, 2, true, 1, 1, 4, 4]);
    expect(f.pivot).toEqual({ x: 2, y: 4 });
    expect(px(r, 0, 0)).toEqual([5, 6, 7, 1]);
    const r2 = layoutSheet([{ name: 'a', image: img, durationMs: 100, pivot: { x: 1, y: 1 } }], [], { layout: 'horizontal', trim: true, scale: 2 });
    expect([r2.frames[0].sourceX, r2.frames[0].w, r2.frames[0].pivot]).toEqual([2, 4, { x: 2, y: 2 }]);
  });
  it('trimBounds of a fully transparent image is null', () => {
    expect(trimBounds(solid(3, 3, [9, 9, 9, 0]))).toBeNull();
  });
});

describe('layoutSheet animations and warnings', () => {
  it('order animations makes contiguous runs, duplicates repeats, keeps unused frames last', () => {
    const f = [...three(), fr('d', 4, 4)];
    const r = layoutSheet(f, [{ name: 'walk', frames: [2, 0, 2], loop: true }, { name: 'idle', frames: [1], loop: false, direction: 'pingpong' }], { layout: 'horizontal', order: 'animations' });
    expect(r.frames.map((x) => x.source)).toEqual([2, 0, 2, 1, 3]);
    expect(r.animations[0]).toMatchObject({ name: 'walk', from: 0, to: 2, frames: [0, 1, 2] });
    expect(r.animations[1]).toMatchObject({ from: 3, to: 3, frames: [3], direction: 'pingpong', loop: false });
  });
  it('order frames keeps source order', () => {
    const r = layoutSheet(three(), [{ name: 'x', frames: [2, 0], loop: true }], { layout: 'horizontal' });
    expect(r.frames.map((x) => x.source)).toEqual([0, 1, 2]);
    expect(r.animations[0].frames).toEqual([2, 0]);
    expect([r.animations[0].from, r.animations[0].to]).toEqual([0, 2]);
  });
  it('warns about mixed sizes, empty frames, missing refs, pivots', () => {
    const f = [fr('a', 4, 4), fr('b', 8, 4), { name: 'ghost', image: solid(4, 4, [0, 0, 0, 0]), durationMs: 100, pivot: { x: 9, y: 0 } }];
    const r = layoutSheet(f, [{ name: 'go', frames: [0, 7], loop: true }], { layout: 'grid' });
    expect(r.errors).toEqual([]);
    const w = r.warnings.join('\n');
    expect(w).toMatch(/different sizes/);
    expect(w).toMatch(/"ghost".*fully transparent/);
    expect(w).toMatch(/Animation "go".*missing frame 7/);
    expect(w).toMatch(/"ghost".*pivot/);
    expect(r.animations[0].frames).toEqual([0]);
  });
});

describe('errors', () => {
  it('no frames', () => {
    const r = layoutSheet([], [], { layout: 'grid' });
    expect(r.errors.length).toBe(1);
    expect(r.width).toBe(0);
  });
  it('scale out of range', () => {
    expect(layoutSheet(three(), [], { layout: 'grid', scale: 17 }).errors[0]).toMatch(/Scale/);
    expect(layoutSheet(three(), [], { layout: 'grid', scale: 1.5 }).errors[0]).toMatch(/Scale/);
    expect(layoutSheet(three(), [], { layout: 'grid', scale: 0 }).errors[0]).toMatch(/Scale/);
  });
  it('sheet too large', () => {
    const r = layoutSheet([fr('a', 1000, 1, [1, 1, 1, 255])], [], { layout: 'horizontal', scale: 16, margin: 200 });
    expect(r.errors[0]).toMatch(/16384/);
    expect(r.data.length).toBe(0);
  });
  it('bad pixel data', () => {
    const r = layoutSheet([{ name: 'x', image: { width: 2, height: 2, data: new Uint8Array(3) }, durationMs: 1 }], [], { layout: 'grid' });
    expect(r.errors.length).toBe(1);
  });
});

describe('framesFromSheet', () => {
  it('cuts a 3x2 sheet', () => {
    const img = solid(12, 8, [0, 0, 0, 255]);
    // paint frame n with colour n in its top-left pixel
    for (let n = 0; n < 6; n++) img.data.set([n, 0, 0, 255], (Math.floor(n / 3) * 4 * 12 + (n % 3) * 4) * 4);
    const out = framesFromSheet(img, { frameW: 4, frameH: 4, animations: [{ name: 'walk', frames: [0, 1, 2], fps: 10, loop: true }, { name: 'die', frames: [4], fps: 5, loop: false }] }, (n) => `f${n}`);
    expect(out.frames.length).toBe(6);
    expect(out.frames.map((f) => f.name)).toEqual(['f0', 'f1', 'f2', 'f3', 'f4', 'f5']);
    expect(px(out.frames[5].image, 0, 0)).toEqual([5, 0, 0, 255]);
    expect(out.frames.map((f) => f.durationMs)).toEqual([100, 100, 100, 100, 200, 100]);
    expect(out.animations).toEqual([
      { name: 'walk', frames: [0, 1, 2], loop: true, direction: 'forward' },
      { name: 'die', frames: [4], loop: false, direction: 'forward' },
    ]);
    // round trip through layout
    const r = layoutSheet(out.frames, out.animations, { layout: 'grid', columns: 3 });
    expect([r.width, r.height]).toEqual([12, 8]);
    expect(px(r, 8, 4)).toEqual([5, 0, 0, 255]);
  });
});
