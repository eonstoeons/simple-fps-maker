/**
 * Pictures and animations out of the project (Export & Publishing, 2026-12-10): one own picture or sprite sheet made
 * into the files other tools read: a PNG sprite sheet laid out as asked, the frames one by one, a GIF for each
 * animation, BMP copies, and the sheet's description as SFM JSON and/or Aseprite-compatible JSON (hash or array).
 * Pure: the PNG encoder is passed in (a canvas in the app, a stand-in in tests). What a format cannot hold is said in
 * the notes, never dropped without a word.
 */
import { encodeBmp } from './bmp';
import { encodeGif } from './gif';
import {
  framesFromSheet,
  layoutSheet,
  scaleNearest,
  type RgbaImage,
  type SheetOptions,
  type SheetResult,
  type SourceAnimation,
  type SourceFrame,
} from './layout';
import { asepriteJson, asepriteTagWarnings, sfmSheetJson } from './meta';

export interface AssetExportChoice {
  /** The PNG sprite sheet (always made when a JSON description is ticked: the JSON describes it). */
  sheet: boolean;
  /** Each frame as its own PNG. */
  frames: boolean;
  /** One GIF for each animation (all frames when the picture has no animations). */
  gif: boolean;
  /** BMP copies of the sheet (and of the frames when they are ticked). */
  bmp: boolean;
  sfmJson: boolean;
  aseprite: 'none' | 'hash' | 'array';
  layout: SheetOptions;
}

export const DEFAULT_ASSET_EXPORT: AssetExportChoice = {
  sheet: true,
  frames: false,
  gif: false,
  bmp: false,
  sfmJson: true,
  aseprite: 'none',
  layout: { layout: 'grid', order: 'animations', padding: 0, spacing: 0, margin: 0, scale: 1, trim: false, powerOfTwo: false },
};

export interface AssetSource {
  name: string;
  /** texture, sprite, sky… (written into the SFM JSON). */
  kind: string;
  image: RgbaImage;
  sheet?: { frameW: number; frameH: number; animations: { name: string; frames: number[]; fps: number; loop: boolean }[] } | null;
}

export interface AssetFiles {
  files: { name: string; data: Uint8Array }[];
  /** The laid-out sheet (for a preview), when one was made. */
  sheet: SheetResult | null;
  notes: string[];
  errors: string[];
}

/** A file name part: letters, digits, spaces, dots, dashes and underscores only. */
export function filePart(s: string): string {
  return (
    s
      .replace(/[^\p{L}\p{N} ._-]+/gu, '_')
      .replace(/\s+/g, ' ')
      .trim()
      .replace(/^\.+/, '')
      .slice(0, 80) || 'picture'
  );
}

const isEmpty = (img: RgbaImage) => {
  for (let i = 3; i < img.data.length; i += 4) if (img.data[i]) return false;
  return true;
};

/** The frames and animations of a source: the sheet's cells (empty cells no animation uses are left out), or the whole picture. */
export function sourceFrames(src: AssetSource): { frames: SourceFrame[]; animations: SourceAnimation[]; left: number } {
  if (!src.sheet || src.sheet.frameW <= 0 || src.sheet.frameH <= 0)
    return { frames: [{ name: 'frame_0', image: src.image, durationMs: 100 }], animations: [], left: 0 };
  const cut = framesFromSheet(src.image, src.sheet, (n) => `frame_${n}`);
  const used = new Set(cut.animations.flatMap((a) => a.frames));
  const keep = cut.frames.map((f, i) => used.has(i) || !isEmpty(f.image));
  const index = new Map<number, number>();
  const frames: SourceFrame[] = [];
  cut.frames.forEach((f, i) => {
    if (!keep[i]) return;
    index.set(i, frames.length);
    frames.push(f);
  });
  const animations = cut.animations
    .map((a) => ({ ...a, frames: a.frames.filter((n) => index.has(n)).map((n) => index.get(n)!) }))
    .filter((a) => a.frames.length);
  return { frames, animations, left: cut.frames.length - frames.length };
}

/** o.preview: list the GIFs without encoding them (for a quick preview of what will be made). */
export async function assetFiles(
  src: AssetSource,
  choice: AssetExportChoice,
  o: { appVersion: string; png: (img: RgbaImage) => Promise<Uint8Array>; preview?: boolean },
): Promise<AssetFiles> {
  const base = filePart(src.name);
  const files: AssetFiles['files'] = [];
  const notes: string[] = [];
  const enc = new TextEncoder();
  const { frames, animations, left } = sourceFrames(src);
  if (left) notes.push(`${left} empty frame${left === 1 ? '' : 's'} that no animation uses ${left === 1 ? 'was' : 'were'} left out.`);
  const scale = Math.max(1, Math.min(8, Math.round(choice.layout.scale ?? 1)));
  const json = choice.sfmJson || choice.aseprite !== 'none';
  let sheet: SheetResult | null = null;
  if (choice.sheet || json || choice.bmp) {
    sheet = layoutSheet(frames, animations, { ...choice.layout, scale });
    if (sheet.errors.length) return { files: [], sheet: null, notes, errors: sheet.errors };
    notes.push(...sheet.warnings);
    const image = `${base}.png`;
    if (choice.sheet || json) files.push({ name: image, data: await o.png({ width: sheet.width, height: sheet.height, data: sheet.data }) });
    if (!choice.sheet && json) notes.push('The sheet picture is included: the JSON describes it.');
    if (choice.bmp) files.push({ name: `${base}.bmp`, data: encodeBmp(sheet.data, sheet.width, sheet.height) });
    const info = { image, name: src.name, appVersion: o.appVersion, kind: src.kind, notes: [] as string[] };
    if (choice.sfmJson) files.push({ name: `${base}.sfm-sheet.json`, data: enc.encode(sfmSheetJson(sheet, info)) });
    if (choice.aseprite !== 'none') {
      files.push({ name: `${base}.aseprite.json`, data: enc.encode(asepriteJson(sheet, info, choice.aseprite)) });
      notes.push(...asepriteTagWarnings(sheet));
      notes.push(
        `The Aseprite-style JSON is the sheet's description in the layout Aseprite writes when it exports a sheet, for tools that read that (it is not an .aseprite file). It has no pivot points${choice.sfmJson ? '; those are in the .sfm-sheet.json' : ': tick the SFM JSON to keep them'}.`,
      );
    }
  }
  const scaled = (img: RgbaImage) => (scale > 1 ? scaleNearest(img, scale) : img);
  if (choice.frames) {
    const width = String(frames.length - 1).length;
    for (let i = 0; i < frames.length; i++) {
      const img = scaled(frames[i].image);
      const n = `frames/${base}_${String(i).padStart(width, '0')}`;
      files.push({ name: `${n}.png`, data: await o.png(img) });
      if (choice.bmp) files.push({ name: `${n}.bmp`, data: encodeBmp(img.data, img.width, img.height) });
    }
  }
  if (choice.gif) {
    const runs = animations.length ? animations : frames.length > 1 || !src.sheet ? [{ name: 'all', frames: frames.map((_, i) => i), loop: true }] : [];
    for (const a of runs) {
      if (o.preview) {
        files.push({ name: `gif/${base}-${filePart(a.name)}.gif`, data: new Uint8Array() });
        continue;
      }
      const gf = a.frames.map((i) => {
        const img = scaled(frames[i].image);
        return { data: img.data, width: img.width, height: img.height, delayMs: frames[i].durationMs };
      });
      files.push({ name: `gif/${base}-${filePart(a.name)}.gif`, data: encodeGif(gf, { loop: a.loop ? 'forever' : 'once' }) });
    }
    notes.push(
      'GIF keeps each pixel either fully clear or solid (half see-through pixels become one or the other) and at most 255 colours for the whole animation.',
    );
  }
  if (choice.bmp) notes.push('BMP holds one still picture: no animations or timings (those are in the JSON).');
  if (!files.length) return { files, sheet, notes, errors: ['Tick at least one kind of file to make.'] };
  return { files, sheet, notes, errors: [] };
}
