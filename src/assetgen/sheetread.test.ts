import { describe, expect, it } from 'vitest';
import { drawCharacter } from '../charstudio/draw';
import { templateById } from '../charstudio/templates';
import type { RGBAImage } from '../model3d/types';
import { findGrid, readSheet, sheetAnimations, withoutBackground } from './sheetread';

const S = 48;
const art = drawCharacter({ ...templateById('npc')!.spec, size: S, directions: 8, animations: ['idle', 'walk', 'death'] });
const walk = (view: string) => art.frames.walk[view];

function flip(f: RGBAImage): RGBAImage {
  const out = { width: f.width, height: f.height, data: new Uint8ClampedArray(f.data.length) };
  for (let y = 0; y < f.height; y++)
    for (let x = 0; x < f.width; x++) out.data.set(f.data.subarray((y * f.width + x) * 4, (y * f.width + x) * 4 + 4), (y * f.width + f.width - 1 - x) * 4);
  return out;
}
/** A sheet with one row per list (frames across), or one column per list when `down`. */
function sheet(lines: RGBAImage[][], down = false, bg?: [number, number, number]): RGBAImage {
  const n = Math.max(...lines.map((l) => l.length));
  const cols = down ? lines.length : n;
  const rows = down ? n : lines.length;
  const img = { width: cols * S, height: rows * S, data: new Uint8ClampedArray(cols * S * rows * S * 4) };
  if (bg) for (let i = 0; i < img.data.length; i += 4) img.data.set([...bg, 255], i);
  lines.forEach((line, li) =>
    line.forEach((f, fi) => {
      const cx = down ? li : fi;
      const cy = down ? fi : li;
      for (let y = 0; y < S; y++)
        for (let x = 0; x < S; x++) {
          const s = (y * S + x) * 4;
          if (f.data[s + 3] < 128) continue;
          img.data.set(f.data.subarray(s, s + 4), ((cy * S + y) * img.width + cx * S + x) * 4);
        }
    }),
  );
  return img;
}

describe('sprite sheet reading (spec §6)', () => {
  it('finds the frame size from the gaps between drawings, also off-centre and on a solid background', () => {
    const blob = { width: 32, height: 32, data: new Uint8ClampedArray(32 * 32 * 4) };
    for (let y = 6; y < 28; y++) for (let x = 2; x < 14; x++) blob.data.set([200, 40, 40, 255], (y * 32 + x) * 4);
    const row = { width: 256, height: 32, data: new Uint8ClampedArray(256 * 32 * 4) };
    for (let k = 0; k < 7; k++) for (let y = 0; y < 32; y++) row.data.set(blob.data.subarray(y * 128, y * 128 + 128), (y * 256 + k * 32) * 4);
    expect(findGrid(row)).toEqual({ frameW: 32, frameH: 32, confidence: 'high' });
    const keyed = sheet([walk('front').slice(0, 6), walk('side').slice(0, 6)], false, [255, 0, 255]);
    expect(withoutBackground(keyed).data[3]).toBe(0);
    expect(findGrid(keyed)).toMatchObject({ frameW: S, frameH: S });
  });

  it('8 directions round from the front: mirror images found, left-facing rows left out, the game names given', () => {
    const img = sheet([
      walk('front'),
      walk('front-side').map(flip),
      walk('side').map(flip),
      walk('back-side').map(flip),
      walk('back'),
      walk('back-side'),
      walk('side'),
      walk('front-side'),
    ]);
    const r = readSheet(img);
    expect([r.frameW, r.frameH]).toEqual([S, S]);
    expect(r.mode).toBe('directions');
    expect(r.across).toBe(true);
    expect(r.roles).toEqual(['front', 'mirror', 'mirror', 'mirror', 'back', 'back-side', 'side', 'front-side']);
    expect(r.confidence).toBe('high');
    const { animations } = sheetAnimations(r, ['walk'], 10);
    expect(animations.map((a) => a.name)).toEqual(['walk', 'walk-back', 'walk-back-side', 'walk-side', 'walk-front-side']);
    // Frame numbers are cells of the grid: the side row is row 7 (index 6), 8 frames across.
    expect(animations.find((a) => a.name === 'walk-side')!.frames).toEqual([48, 49, 50, 51, 52, 53, 54, 55]);
    expect(animations[0].fps).toBe(10);
  });

  it('4 directions: RPG-style (down, left, right, up) and LPC-style (up, left, down, right) told apart by their mirror rows', () => {
    const rpg = readSheet(sheet([walk('front'), walk('side').map(flip), walk('side'), walk('back')]));
    expect(rpg.roles).toEqual(['front', 'mirror', 'side', 'back']);
    expect(rpg.confidence).toBe('high');
    const lpc = readSheet(sheet([walk('back'), walk('side').map(flip), walk('front'), walk('side')]));
    expect(lpc.roles).toEqual(['back', 'mirror', 'front', 'side']);
    expect(sheetAnimations(lpc, ['walk']).animations.map((a) => a.name)).toEqual(['walk-back', 'walk', 'walk-side']);
  });

  it('a figure holding a rifle to one side (its front and back are mirror images too) on a solid background', () => {
    const g = drawCharacter({ ...templateById('soldier')!.spec, size: S, directions: 8, animations: ['walk'] }).frames.walk;
    const rpg = readSheet(sheet([g.front, g.side.map(flip), g.side, g.back], false, [255, 0, 255]));
    expect([rpg.frameW, rpg.frameH, rpg.mode]).toEqual([S, S, 'directions']);
    expect(rpg.roles).toEqual(['front', 'mirror', 'side', 'back']);
    const ring = readSheet(sheet([g.front, g['front-side'].map(flip), g.side.map(flip), g['back-side'].map(flip), g.back, g['back-side'], g.side, g['front-side']]));
    expect(ring.roles).toEqual(['front', 'mirror', 'mirror', 'mirror', 'back', 'back-side', 'side', 'front-side']);
  });

  it('directions down the columns (frames running down) are found too', () => {
    const r = readSheet(sheet([walk('front'), walk('side').map(flip), walk('side'), walk('back')], true));
    expect(r.across).toBe(false);
    expect(r.roles).toEqual(['front', 'mirror', 'side', 'back']);
    // Column 3 (index 2): cells 2, 6, 10… down the sheet.
    expect(
      sheetAnimations(r, ['walk'])
        .animations.find((a) => a.name === 'walk-side')!
        .frames.slice(0, 3),
    ).toEqual([2, 6, 10]);
  });

  it('rows that are different animations stay animations, named as given; nothing is called a direction without reason', () => {
    const r = readSheet(sheet([art.frames.idle.front, walk('front'), art.frames.death.front]));
    expect(r.mode).toBe('animations');
    const { animations } = sheetAnimations(r, ['idle', 'walk', 'death']);
    expect(animations.map((a) => [a.name, a.frames.length])).toEqual([
      ['idle', art.frames.idle.front.length],
      ['walk', 8],
      ['death', art.frames.death.front.length],
    ]);
    expect(r.notes.join(' ')).toContain('its own animation');
  });

  it('a view given to two rows keeps the first and says so', () => {
    const r = readSheet(sheet([walk('front'), walk('side').map(flip), walk('side'), walk('back')]));
    const out = sheetAnimations({ ...r, roles: ['front', 'side', 'side', 'back'] }, ['walk']);
    expect(out.animations.map((a) => a.name)).toEqual(['walk', 'walk-side', 'walk-back']);
    expect(out.notes[0]).toContain('first is kept');
  });
});
