import { describe, expect, it } from 'vitest';
import { layoutSheet, type RgbaImage, type SourceFrame } from './layout';
import { asepriteJson, asepriteTagWarnings, readSfmSheetJson, sfmSheetJson, SFM_SHEET_FORMAT } from './meta';

const solid = (w: number, h: number): RgbaImage => ({ width: w, height: h, data: new Uint8Array(w * h * 4).fill(200) });
const frames = (): SourceFrame[] => [
  { name: 'a', image: solid(4, 4), durationMs: 100 },
  { name: 'b', image: solid(4, 4), durationMs: 200 },
  { name: 'c', image: solid(4, 4), durationMs: 100 },
];
const info = { image: 'hero.png', name: 'hero', appVersion: '1.0.0', notes: ['hi'] };
const anims = [
  { name: 'walk', frames: [0, 1], loop: true, events: [{ frame: 1, name: 'step' }], tags: ['move'] },
  { name: 'run', frames: [2, 0], loop: true, direction: 'reverse' as const },
];

describe('sfmSheetJson', () => {
  it('round trips through readSfmSheetJson', () => {
    const r = layoutSheet(frames(), anims, { layout: 'horizontal', order: 'animations' });
    const text = sfmSheetJson(r, info);
    expect(text).toContain('\n  "format"');
    const back = readSfmSheetJson(text);
    expect(back.ok).toBe(true);
    const v = (back as { ok: true; value: any }).value;
    expect(v.format).toBe(SFM_SHEET_FORMAT);
    expect(v.version).toBe(1);
    expect(v.generator).toBe('Simple FPS Maker - Retro 1.0.0');
    expect(v.size).toEqual({ w: 16, h: 4 });
    expect(v.frames.length).toBe(4);
    expect(v.frames[1].pivot).toEqual({ x: 2, y: 4 });
    expect(v.animations[0]).toMatchObject({ name: 'walk', frames: [0, 1], from: 0, to: 1, fps: 7, durationsMs: [100, 200], loop: true, direction: 'forward', tags: ['move'], events: [{ frame: 1, name: 'step' }] });
    expect(v.animations[1]).toMatchObject({ direction: 'reverse', fps: 10, durationsMs: [100, 100] });
    expect(v.notes).toEqual(['hi']);
    expect(sfmSheetJson(r, info)).toBe(text); // deterministic
  });
  it('rejects bad files', () => {
    expect(readSfmSheetJson('nope').ok).toBe(false);
    expect(readSfmSheetJson('{"format":"x"}').ok).toBe(false);
    const r = layoutSheet(frames(), anims, { layout: 'horizontal' });
    const good = JSON.parse(sfmSheetJson(r, info));
    expect(readSfmSheetJson(JSON.stringify({ ...good, version: 2 }))).toMatchObject({ ok: false });
    expect(readSfmSheetJson(JSON.stringify({ ...good, size: {} }))).toMatchObject({ ok: false });
    expect(readSfmSheetJson(JSON.stringify({ ...good, animations: [{ ...good.animations[0], frames: [99] }] }))).toMatchObject({ ok: false });
    expect(readSfmSheetJson(JSON.stringify({ ...good, animations: [{ ...good.animations[0], direction: 'sideways' }] }))).toMatchObject({ ok: false });
  });
});

describe('asepriteJson', () => {
  const r = layoutSheet(frames(), anims, { layout: 'horizontal', order: 'animations' });
  it('hash variant', () => {
    const j = JSON.parse(asepriteJson(r, info, 'hash'));
    expect(Object.keys(j.frames)).toEqual(['a 0.png', 'b 1.png', 'c 2.png', 'a 3.png']);
    expect(j.frames['b 1.png']).toEqual({ frame: { x: 4, y: 0, w: 4, h: 4 }, rotated: false, trimmed: false, spriteSourceSize: { x: 0, y: 0, w: 4, h: 4 }, sourceSize: { w: 4, h: 4 }, duration: 200 });
    expect(j.meta).toMatchObject({ app: 'Simple FPS Maker - Retro', version: '1.0.0', image: 'hero.png', format: 'RGBA8888', size: { w: 16, h: 4 }, scale: '1', layers: [], slices: [] });
    expect(j.meta.frameTags).toEqual([
      { name: 'walk', from: 0, to: 1, direction: 'forward', color: '#000000ff' },
      { name: 'run', from: 2, to: 3, direction: 'reverse', color: '#000000ff' },
    ]);
  });
  it('array variant', () => {
    const j = JSON.parse(asepriteJson(r, info, 'array'));
    expect(Array.isArray(j.frames)).toBe(true);
    expect(j.frames[2].filename).toBe('c 2.png');
    expect(j.frames[2].duration).toBe(100);
  });
  it('frameTags only for contiguous runs, with a warning for the rest', () => {
    const plain = layoutSheet(frames(), anims, { layout: 'horizontal' }); // run = [2,0] is not a run
    const j = JSON.parse(asepriteJson(plain, info, 'hash'));
    expect(j.meta.frameTags.map((t: { name: string }) => t.name)).toEqual(['walk']);
    const w = asepriteTagWarnings(plain);
    expect(w.length).toBe(1);
    expect(w[0]).toMatch(/"run".*order "animations"/);
    expect(asepriteTagWarnings(r)).toEqual([]);
  });
  it('writes trim data and scale', () => {
    const img = solid(4, 4);
    img.data.fill(0);
    img.data.set([1, 1, 1, 255], (1 * 4 + 1) * 4);
    const t = layoutSheet([{ name: 'x', image: img, durationMs: 80 }], [], { layout: 'horizontal', trim: true, scale: 2 });
    const j = JSON.parse(asepriteJson(t, info, 'array'));
    expect(j.frames[0]).toMatchObject({ trimmed: true, frame: { x: 0, y: 0, w: 2, h: 2 }, spriteSourceSize: { x: 2, y: 2, w: 2, h: 2 }, sourceSize: { w: 8, h: 8 }, duration: 80 });
    expect(j.meta.scale).toBe('2');
  });
});
