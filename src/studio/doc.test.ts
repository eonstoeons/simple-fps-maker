import { describe, expect, it } from 'vitest';
import { SHEET_LIMITS, normalizeSheet } from '../project/media';
import {
  addFrame,
  addLayer,
  cel,
  deleteFrame,
  drawLine,
  drawRect,
  fillAt,
  flatten,
  mergeDown,
  mirror,
  moveFrame,
  newDoc,
  paint,
  pixelAt,
  setAnimation,
  setLayer,
} from './doc';
import { packColor, unpackColor } from './draw';
import { docToSheet, sheetToDoc } from './sheet';

const RED = packColor('#ff0000');
const BLUE = packColor('#0000ff');

describe('the studio picture', () => {
  it('starts with the animations of its kind laid out over empty frames', () => {
    const e = newDoc({ kind: 'enemy', views: 'three' });
    expect(e.layers).toHaveLength(3);
    expect(e.animations.map((a) => a.name)).toEqual([
      'idle',
      'idle-side',
      'idle-back',
      'walk',
      'walk-side',
      'walk-back',
      'attack',
      'attack-side',
      'attack-back',
      'pain',
      'death',
    ]);
    expect(e.animations.find((a) => a.name === 'walk-side')!.frames).toEqual([7, 8, 9, 10]); // idle ×3 views is 0–2, the front walk 3–6
    expect(e.frameCount).toBe(3 + 12 + 6 + 1 + 4);
    expect(newDoc({ kind: 'enemy', views: 'eight' }).animations.filter((a) => a.name.startsWith('walk'))).toHaveLength(5);
    const w = newDoc({ kind: 'weapon' });
    expect(w.animations.map((a) => a.name)).toEqual(['idle', 'fire', 'reload']);
    expect([w.w, w.h]).toEqual([128, 96]);
  });

  it('draws lines, rectangles and fills on one layer and frame', () => {
    const d = newDoc({ w: 8, h: 8 });
    drawRect(d, 0, 0, 1, 1, 6, 6, '#0000ff');
    expect(fillAt(d, 0, 0, 3, 3, '#ff0000')).toBe(16);
    expect(pixelAt(d, 0, 0, 3, 3)).toBe(RED);
    expect(pixelAt(d, 0, 0, 1, 1)).toBe(BLUE);
    expect(pixelAt(d, 0, 0, 0, 0)).toBe(0);
    drawLine(d, 1, 0, 0, 0, 7, 7, '#00ff00');
    expect(unpackColor(pixelAt(d, 1, 0, 4, 4))).toBe('#00ff00');
    // Off the picture is skipped; a bad colour is explained.
    expect(paint(d, 0, 0, [[-1, 0], [9, 9], [2, 2]], '')).toBe(1);
    expect(() => paint(d, 0, 0, [[0, 0]], 'red')).toThrow('Not a colour');
    expect(() => cel(d, 5, 0)).toThrow('There is no layer 5');
  });

  it('flattens visible layers, with opacity, and merges them', () => {
    const d = newDoc({ w: 4, h: 4 });
    paint(d, 0, 0, [[0, 0], [1, 0]], '#0000ff');
    paint(d, 1, 0, [[0, 0]], '#ff0000');
    expect(flatten(d, 0)[0]).toBe(RED);
    setLayer(d, 1, { opacity: 0.5 });
    expect(unpackColor(flatten(d, 0)[0])).toBe('#800080');
    setLayer(d, 1, { visible: false });
    expect(flatten(d, 0)[0]).toBe(BLUE);
    setLayer(d, 1, { visible: true, opacity: 1 });
    mergeDown(d, 1);
    expect(d.layers).toHaveLength(2);
    expect(pixelAt(d, 0, 0, 0, 0)).toBe(RED);
    expect(addLayer(d, 'Shadow')).toBe(2);
  });

  it('adds, copies, moves and deletes frames, and the animations follow', () => {
    const d = newDoc({ w: 4, h: 4 });
    paint(d, 0, 0, [[0, 0]], '#ff0000');
    const f1 = addFrame(d, 0, 0);
    expect(f1).toBe(1);
    expect(pixelAt(d, 0, 1, 0, 0)).toBe(RED);
    paint(d, 0, 1, [[0, 0]], '#0000ff');
    expect(pixelAt(d, 0, 0, 0, 0)).toBe(RED); // a real copy
    addFrame(d);
    setAnimation(d, 'walk', [0, 1, 2], { fps: 10 });
    moveFrame(d, 2, 0);
    expect(d.animations.find((a) => a.name === 'walk')!.frames).toEqual([1, 2, 0]);
    expect(pixelAt(d, 0, 1, 0, 0)).toBe(RED);
    deleteFrame(d, 1);
    expect(d.animations.find((a) => a.name === 'walk')!.frames).toEqual([1, 0]);
    expect(d.frameCount).toBe(2);
  });

  it('mirrors a frame', () => {
    const d = newDoc({ w: 4, h: 4 });
    paint(d, 0, 0, [[0, 0]], '#ff0000');
    mirror(d, 0, 0);
    expect(pixelAt(d, 0, 0, 3, 0)).toBe(RED);
    expect(pixelAt(d, 0, 0, 0, 0)).toBe(0);
  });

  it('becomes a sheet in the maker’s own format, and comes back from one', () => {
    const d = newDoc({ w: 4, h: 4, kind: 'enemy' });
    for (let f = 0; f < d.frameCount; f++) paint(d, 0, f, [[f % 4, 0]], '#ff0000');
    const s = docToSheet(d);
    expect(s.sheet.frameW).toBe(4);
    expect([s.width, s.height]).toEqual([32, 4 * Math.ceil(d.frameCount / 8)]);
    // The maker reads it as it is.
    expect(normalizeSheet(s.sheet, s.width, s.height)).toEqual(s.sheet);
    expect(s.pixels[(4 * 1 + 0) * 0 + 4 * 1 + 1]).toBe(RED); // frame 1 starts at x 4; its pixel is at x 1 of it
    const back = sheetToDoc(s.width, s.height, s.pixels, s.sheet);
    expect(back.kind).toBe('enemy');
    expect(back.animations).toEqual(d.animations.map((a) => ({ ...a, frames: a.frames.filter((f) => f < back.frameCount) })));
    expect(pixelAt(back, 0, 5, 1, 0)).toBe(RED);
    expect(SHEET_LIMITS.maxAnimations).toBeGreaterThanOrEqual(25);
  });
});
