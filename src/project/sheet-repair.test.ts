import { describe, expect, it } from 'vitest';
import { normalizeSheet, pickViewAnimation, type SpriteSheet } from './media';

// Sprite sheets are repaired and shown as docs/SPRITE_SHEETS.md says.

describe('a description that is a little wrong is repaired', () => {
  it('drops frames that are not in the picture (never moves them onto the last frame)', () => {
    // A 64 x 64 picture of 32 x 32 frames: frames 0..3.
    const s = normalizeSheet({ frameW: 32, frameH: 32, animations: [{ name: 'walk', frames: [0, 1, 99, -5, 3, 2.6], fps: 8, loop: true }] }, 64, 64)!;
    expect(s.animations[0].frames).toEqual([0, 1, 3, 3]);
  });

  it('drops an animation whose frames are all outside the picture', () => {
    const s = normalizeSheet(
      {
        frameW: 32,
        frameH: 32,
        animations: [
          { name: 'idle', frames: [0], fps: 8, loop: true },
          { name: 'attack', frames: [40, 41], fps: 8, loop: false },
        ],
      },
      64,
      64,
    )!;
    expect(s.animations.map((a) => a.name)).toEqual(['idle']);
  });
});

describe('a missing view uses the nearest one drawn', () => {
  const sheet: SpriteSheet = {
    frameW: 32,
    frameH: 32,
    animations: [
      { name: 'idle-back', frames: [0], fps: 4, loop: true },
      { name: 'walk-side', frames: [1, 2], fps: 8, loop: true },
      { name: 'death-side', frames: [3], fps: 8, loop: false },
    ],
  };

  it('seen from the front, an enemy with only a side walk uses the side walk', () => {
    expect(pickViewAnimation(sheet, ['walk', 'idle'], 0, false)?.anim.name).toBe('walk-side');
  });

  it('seen from the back, an enemy with only a side walk uses the side walk', () => {
    expect(pickViewAnimation(sheet, ['walk'], 4, false)?.anim.name).toBe('walk-side');
  });

  it('a body with only a side death view is still there when seen from the front', () => {
    expect(pickViewAnimation(sheet, ['death', 'pain'], 0, false)?.anim.name).toBe('death-side');
  });

  it('a front-only sheet is shown from every side, never mirrored', () => {
    const front: SpriteSheet = { frameW: 32, frameH: 32, animations: [{ name: 'walk', frames: [0], fps: 8, loop: true }] };
    for (let v = 0; v <= 4; v++) expect(pickViewAnimation(front, ['walk'], v, true)).toEqual({ anim: front.animations[0], mirror: false });
  });

  it('every side finds every view, nearest first, and side views seen from the other side are mirrored', () => {
    const names = ['front', 'front-side', 'side', 'back-side', 'back'];
    const full = (only: string): SpriteSheet => ({
      frameW: 32,
      frameH: 32,
      animations: [{ name: only === 'front' ? 'walk' : `walk-${only}`, frames: [0], fps: 8, loop: true }],
    });
    for (const only of names)
      for (let v = 0; v <= 4; v++) {
        const got = pickViewAnimation(full(only), ['walk'], v, true);
        expect(got, `${only} seen from view ${v}`).not.toBeNull();
        expect(got!.mirror).toBe(only !== 'front' && only !== 'back');
      }
    // With all five drawn, each side shows its own view.
    const all: SpriteSheet = {
      frameW: 32,
      frameH: 32,
      animations: names.map((n, i) => ({ name: n === 'front' ? 'walk' : `walk-${n}`, frames: [i], fps: 8, loop: true })),
    };
    names.forEach((n, v) => expect(pickViewAnimation(all, ['walk'], v, false)!.anim.frames, n).toEqual([v]));
    // Front-side and back, no side: seen from the side, the nearer drawn one (front-side, tried first) is used.
    const two: SpriteSheet = {
      frameW: 32,
      frameH: 32,
      animations: [
        { name: 'walk-front-side', frames: [1], fps: 8, loop: true },
        { name: 'walk-back', frames: [2], fps: 8, loop: true },
      ],
    };
    expect(pickViewAnimation(two, ['walk'], 2, false)!.anim.name).toBe('walk-front-side');
    expect(pickViewAnimation(two, ['walk'], 3, false)!.anim.name).toBe('walk-back');
  });
});
