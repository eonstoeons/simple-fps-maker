import { describe, expect, it } from 'vitest';
import { normalizeProject } from './normalize';
import { createProject } from './defaults';
import { frameAt, frameRect, normalizeAdjust, normalizeSheet, pickAnimation, sheetGrid } from './media';

describe('sprite sheets', () => {
  it('counts whole frames and finds each one', () => {
    const g = sheetGrid(100, 64, { frameW: 32, frameH: 32 });
    expect(g).toEqual({ cols: 3, rows: 2, count: 6 });
    expect(frameRect({ frameW: 32, frameH: 32 }, g.cols, 4)).toEqual([32, 32, 32, 32]);
  });

  it('plays looping and one-shot animations', () => {
    const walk = { name: 'walk', frames: [4, 5, 6], fps: 10, loop: true };
    expect([0, 0.1, 0.2, 0.3, 0.45].map((t) => frameAt(walk, t))).toEqual([4, 5, 6, 4, 5]);
    const death = { ...walk, name: 'death', loop: false };
    expect(frameAt(death, 5)).toBe(6);
  });

  it('picks the wanted animation, or the first one', () => {
    const sheet = { frameW: 8, frameH: 8, animations: [{ name: 'walk', frames: [0, 1], fps: 8, loop: true }] };
    expect(pickAnimation(sheet, ['attack', 'walk'])?.name).toBe('walk');
    expect(pickAnimation(sheet, ['death'])?.name).toBe('walk');
  });

  it('repairs sheets read from files', () => {
    expect(normalizeSheet(null)).toBeNull();
    expect(normalizeSheet({ frameW: 0, frameH: 16 })).toBeNull();
    const s = normalizeSheet(
      { frameW: 16.4, frameH: 16, animations: [{ name: ' walk ', frames: [0, 1, 99, 'x'], fps: 500, loop: false }, { frames: [] }] },
      64,
      16,
    )!;
    expect(s.frameW).toBe(16);
    // 4 frames in a 64 × 16 picture: 99 is not in it and is dropped (SPRITE_SHEETS.md), junk too.
    expect(s.animations).toEqual([{ name: 'walk', frames: [0, 1], fps: 30, loop: false }]);
    // A sheet with no usable animation still shows its first frame.
    expect(normalizeSheet({ frameW: 8, frameH: 8, animations: [] }, 16, 16)!.animations).toEqual([{ name: 'idle', frames: [0], fps: 8, loop: true }]);
  });
});

describe('texture adjustments', () => {
  it('keeps only sensible values', () => {
    expect(normalizeAdjust({})).toBeNull();
    const a = normalizeAdjust({ from: 'wall_brick', brightness: 300, rotate: 45, tint: 'red', offsetX: 70, flipX: true })!;
    expect(a.brightness).toBe(100);
    expect(a.rotate).toBe(0);
    expect(a.tint).toBe('#ff8040');
    expect(a.offsetX).toBe(63);
    expect(a.flipX).toBe(true);
  });
});

describe('own sounds and looks in a project file', () => {
  it('keeps choices that point at the right kind of asset and drops the rest', () => {
    const p = createProject('Media');
    const raw = JSON.parse(JSON.stringify(p));
    raw.assets = [
      { id: 'snd_a', name: 'Bang', kind: 'sound', mime: 'audio/wav', size: 10, duration: 0.5 },
      {
        id: 'spr_a',
        name: 'Guy',
        kind: 'sprite',
        mime: 'image/png',
        size: 10,
        width: 64,
        height: 32,
        sheet: { frameW: 32, frameH: 32, animations: [{ name: 'walk', frames: [0, 1] }] },
      },
      {
        id: 'tex_a',
        name: 'Bricks',
        kind: 'texture',
        mime: 'image/png',
        size: 10,
        width: 64,
        height: 64,
        scale: 2,
        adjust: { from: 'wall_brick', brightness: 10 },
      },
    ];
    raw.settings.sounds = { pistol: 'snd_a', shotgun: 'gone', switch: 'spr_a', not_a_sound: 'snd_a' };
    raw.settings.looks = { enemy_zombie: 'spr_a', pickup_health: 'snd_a', key_red: 'nothing' };
    raw.levels[0].environment.music = 'snd_a';
    const { project } = normalizeProject(raw);
    expect(project.settings.sounds).toEqual({ pistol: 'snd_a' });
    expect(project.settings.looks).toEqual({ enemy_zombie: 'spr_a' });
    expect(project.levels[0].environment.music).toBe('snd_a');
    const [snd, spr, tex] = project.assets;
    expect(snd.duration).toBe(0.5);
    expect(spr.sheet?.animations[0]).toEqual({ name: 'walk', frames: [0, 1], fps: 8, loop: true });
    expect(tex.scale).toBe(2);
    expect(tex.adjust?.brightness).toBe(10);
    // Music that is not one of the project's sounds is switched off.
    raw.levels[0].environment.music = 'tex_a';
    expect(normalizeProject(raw).project.levels[0].environment.music).toBeNull();
  });
});
