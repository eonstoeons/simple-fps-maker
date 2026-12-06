import { describe, expect, it } from 'vitest';
import { defaultAdjust } from '../project/media';
import { adjustColors, guessFrameSize, moveIndex } from './adjust';
import { sheetProblems } from './components/SpriteSheetDialog';

const none = defaultAdjust('x');

describe('texture adjustments', () => {
  it('changes nothing when nothing is set', () => {
    const px = new Uint8ClampedArray([10, 120, 250, 255, 0, 0, 0, 0]);
    adjustColors(px, none);
    expect([...px]).toEqual([10, 120, 250, 255, 0, 0, 0, 0]);
  });

  it('brightens, darkens, greys and tints', () => {
    const run = (patch: Partial<typeof none>) => {
      const px = new Uint8ClampedArray([200, 100, 50, 255]);
      adjustColors(px, { ...none, ...patch });
      return [...px.slice(0, 3)];
    };
    expect(run({ brightness: 50 }).every((v, i) => v > [200, 100, 50][i])).toBe(true);
    expect(run({ brightness: -50 }).every((v, i) => v < [200, 100, 50][i])).toBe(true);
    const grey = run({ saturation: -100 });
    expect(grey[0]).toBe(grey[1]);
    expect(grey[1]).toBe(grey[2]);
    const blue = run({ tint: '#0000ff', tintAmount: 100 });
    expect(blue[2]).toBeGreaterThan(blue[0]);
  });

  it('turns, flips and shifts with wrap-around', () => {
    // 2 × 2: pixels 0 1 / 2 3
    expect([...moveIndex(2, none)]).toEqual([0, 1, 2, 3]);
    expect([...moveIndex(2, { ...none, rotate: 90 })]).toEqual([2, 0, 3, 1]);
    expect([...moveIndex(2, { ...none, rotate: 180 })]).toEqual([3, 2, 1, 0]);
    expect([...moveIndex(2, { ...none, rotate: 270 })]).toEqual([1, 3, 0, 2]);
    expect([...moveIndex(2, { ...none, flipX: true })]).toEqual([1, 0, 3, 2]);
    expect([...moveIndex(2, { ...none, flipY: true })]).toEqual([2, 3, 0, 1]);
    expect([...moveIndex(2, { ...none, offsetX: 1 })]).toEqual([1, 0, 3, 2]);
    // Four quarter turns are no turn.
    const once = moveIndex(4, { ...none, rotate: 90 });
    let p = [...Array(16).keys()];
    for (let k = 0; k < 4; k++) p = [...once].map((i) => p[i]);
    expect(p).toEqual([...Array(16).keys()]);
  });
});

describe('sprite sheet checks', () => {
  const walk = [{ name: 'walk', frames: [0, 1], fps: 8, loop: true }];
  it('guesses common layouts', () => {
    expect(guessFrameSize(256, 64)).toEqual({ frameW: 64, frameH: 64 });
    expect(guessFrameSize(32, 128)).toEqual({ frameW: 32, frameH: 32 });
    expect(guessFrameSize(96, 64)).toEqual({ frameW: 32, frameH: 32 });
  });
  it('finds what stops a sheet being saved', () => {
    expect(sheetProblems(64, 32, 32, 32, walk).errors).toEqual([]);
    expect(sheetProblems(64, 32, 32, 32, []).errors).toContain('Add at least one animation.');
    expect(sheetProblems(64, 32, 32, 32, [{ ...walk[0], frames: [] }]).errors[0]).toMatch(/no frames/);
    expect(sheetProblems(64, 32, 32, 32, [walk[0], walk[0]]).errors[0]).toMatch(/Two animations/);
    expect(sheetProblems(64, 32, 32, 32, [{ ...walk[0], frames: [5] }]).errors[0]).toMatch(/not in the picture/);
    expect(sheetProblems(5000, 32, 32, 32, walk).errors[0]).toMatch(/4096/);
    expect(sheetProblems(70, 32, 32, 32, walk).notes[0]).toMatch(/6 pixels on the right/);
  });
});
