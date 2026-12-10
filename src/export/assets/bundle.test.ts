import { describe, expect, it } from 'vitest';
import { assetFiles, DEFAULT_ASSET_EXPORT, filePart, sourceFrames, type AssetExportChoice, type AssetSource } from './bundle';
import type { RgbaImage } from './layout';

/** An 8 × 8 picture: four 4 × 4 frames; 0 and 1 drawn (the walk), 2 drawn but in no animation, 3 empty. */
function sheetSource(): AssetSource {
  const data = new Uint8Array(8 * 8 * 4);
  const paint = (fx: number, fy: number, rgb: [number, number, number]) => {
    for (let y = 1; y < 3; y++)
      for (let x = 1; x < 3; x++) {
        const i = ((fy * 4 + y) * 8 + fx * 4 + x) * 4;
        data.set([...rgb, 255], i);
      }
  };
  paint(0, 0, [255, 0, 0]);
  paint(1, 0, [0, 255, 0]);
  paint(0, 1, [0, 0, 255]);
  return {
    name: 'Guard / walk',
    kind: 'sprite',
    image: { width: 8, height: 8, data },
    sheet: { frameW: 4, frameH: 4, animations: [{ name: 'walk', frames: [0, 1], fps: 10, loop: true }] },
  };
}
// A stand-in PNG encoder: the size and the first pixel, so tests can see what was encoded.
const png = async (img: RgbaImage) => new Uint8Array([img.width, img.height, ...img.data.slice(0, 4)]);
const choice = (over: Partial<AssetExportChoice> = {}): AssetExportChoice => ({
  ...DEFAULT_ASSET_EXPORT,
  ...over,
  layout: { ...DEFAULT_ASSET_EXPORT.layout, ...over.layout },
});
const names = (r: { files: { name: string }[] }) => r.files.map((f) => f.name);

describe('pictures and animations out of the project', () => {
  it('cuts a sheet into its frames, leaving out empty cells no animation uses (and says so)', () => {
    const s = sourceFrames(sheetSource());
    expect(s.frames).toHaveLength(3);
    expect(s.left).toBe(1);
    expect(s.animations).toEqual([{ name: 'walk', frames: [0, 1], loop: true, direction: 'forward' }]);
    // A picture without a sheet is one frame.
    expect(sourceFrames({ ...sheetSource(), sheet: null }).frames).toHaveLength(1);
  });

  it('the default: the PNG sheet and its SFM JSON, with pivots and timings', async () => {
    const r = await assetFiles(sheetSource(), choice(), { appVersion: '1.0', png });
    expect(r.errors).toEqual([]);
    expect(names(r)).toEqual(['Guard _ walk.png', 'Guard _ walk.sfm-sheet.json']);
    const j = JSON.parse(new TextDecoder().decode(r.files[1].data));
    expect(j.image).toBe('Guard _ walk.png');
    expect(j.frames).toHaveLength(3);
    expect(j.frames[0].pivot).toEqual({ x: 2, y: 4 });
    expect(j.animations[0]).toMatchObject({ name: 'walk', frames: [0, 1], fps: 10, loop: true });
    expect(r.notes.some((n) => n.includes('1 empty frame'))).toBe(true);
  });

  it('every kind at once: frames, GIF per animation, BMP copies, Aseprite JSON with its limits said', async () => {
    const r = await assetFiles(sheetSource(), choice({ frames: true, gif: true, bmp: true, aseprite: 'array' }), { appVersion: '1.0', png });
    expect(names(r)).toEqual([
      'Guard _ walk.png',
      'Guard _ walk.bmp',
      'Guard _ walk.sfm-sheet.json',
      'Guard _ walk.aseprite.json',
      'frames/Guard _ walk_0.png',
      'frames/Guard _ walk_0.bmp',
      'frames/Guard _ walk_1.png',
      'frames/Guard _ walk_1.bmp',
      'frames/Guard _ walk_2.png',
      'frames/Guard _ walk_2.bmp',
      'gif/Guard _ walk-walk.gif',
    ]);
    const gif = r.files.find((f) => f.name.endsWith('.gif'))!.data;
    expect(new TextDecoder().decode(gif.slice(0, 6))).toBe('GIF89a');
    const bmp = r.files.find((f) => f.name.endsWith('.bmp'))!.data;
    expect(String.fromCharCode(bmp[0], bmp[1])).toBe('BM');
    const ase = JSON.parse(new TextDecoder().decode(r.files[3].data));
    expect(Array.isArray(ase.frames)).toBe(true);
    expect(ase.meta.frameTags).toEqual([{ name: 'walk', from: 0, to: 1, direction: 'forward', color: '#000000ff' }]);
    expect(r.notes.join(' ')).toContain('not an .aseprite file');
    expect(r.notes.join(' ')).toContain('GIF keeps each pixel');
    expect(r.notes.join(' ')).toContain('BMP holds one still picture');
  });

  it('a JSON always comes with the picture it describes; scaling enlarges frames without blurring', async () => {
    const r = await assetFiles(sheetSource(), choice({ sheet: false, sfmJson: true, frames: true, layout: { layout: 'horizontal', scale: 2 } }), {
      appVersion: '1.0',
      png,
    });
    expect(names(r)).toContain('Guard _ walk.png');
    expect(r.notes).toContain('The sheet picture is included: the JSON describes it.');
    const frame = r.files.find((f) => f.name === 'frames/Guard _ walk_0.png')!.data;
    expect([frame[0], frame[1]]).toEqual([8, 8]);
    const sheet = r.files.find((f) => f.name === 'Guard _ walk.png')!.data;
    expect([sheet[0], sheet[1]]).toEqual([24, 8]); // three 8 × 8 frames side by side
  });

  it('the preview lists the GIFs without encoding them (same files, same notes)', async () => {
    const c = choice({ gif: true, frames: true });
    const full = await assetFiles(sheetSource(), c, { appVersion: '1.0', png });
    const quick = await assetFiles(sheetSource(), c, { appVersion: '1.0', png, preview: true });
    expect(names(quick)).toEqual(names(full));
    expect(quick.notes).toEqual(full.notes);
    expect(quick.files.find((f) => f.name.endsWith('.gif'))!.data.length).toBe(0);
  });

  it('nothing ticked is an error, not an empty download; names are safe for files', async () => {
    const r = await assetFiles(sheetSource(), choice({ sheet: false, sfmJson: false, aseprite: 'none' }), { appVersion: '1.0', png });
    expect(r.files).toEqual([]);
    expect(r.errors[0]).toContain('Tick at least one');
    expect(filePart('a/b:c*?.png')).toBe('a_b_c_.png');
    expect(filePart('...')).toBe('picture');
  });
});
