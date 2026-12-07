/**
 * The Animation studio's files: sprite sheets (PNG + description), single
 * frames, studio files that keep the layers, and opening the studio on one of
 * the project's sprites.
 */
import { decodeImage, encodePng, MAX_PICTURE_SIDE, pictureTooBig } from '../editor/art';
import { store } from '../editor/store';
import { normalizeSheet, normalizeStudioLayers, type SpriteSheet } from '../project/media';
import { createZip } from '../project/zip';
import { canvasToPixels, decodeLayers, docFromPicture, encodeLayers, frameCanvas, sheetCanvas } from './browser';
import type { StudioDoc } from './doc';
import { studio } from './session';
import { sheetToDoc } from './sheet';

/** What a studio file says it is. */
export const STUDIO_FORMAT = 'sfm-studio';

/** A name that is safe as a file name. */
export const fileBase = (name: string) =>
  name
    .replace(/[^\w\- ]+/g, '')
    .trim()
    .replace(/\s+/g, '-') || 'sprite';

export function downloadBytes(data: Uint8Array | string, name: string, mime: string): void {
  const blob = new Blob([typeof data === 'string' ? data : data.slice()], { type: mime });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** The sheet's description as the maker reads it (docs/SPRITE_SHEETS.md). */
export const sheetJson = (sheet: SpriteSheet) => JSON.stringify(sheet, null, 2);

/** The sprite sheet: its PNG bytes and its description. */
export async function sheetFiles(d: StudioDoc): Promise<{ png: Uint8Array; json: string; sheet: SpriteSheet; width: number; height: number }> {
  const { canvas, sheet } = sheetCanvas(d);
  return { png: await encodePng(canvas), json: sheetJson(sheet), sheet, width: canvas.width, height: canvas.height };
}

/** Every frame as its own PNG (frame-000.png …) in one zip, with the sheet's description. */
export async function framesZip(d: StudioDoc): Promise<Uint8Array> {
  const entries = [];
  for (let f = 0; f < d.frameCount; f++) entries.push({ name: `frame-${String(f).padStart(3, '0')}.png`, data: await encodePng(frameCanvas(d, f)) });
  entries.push({ name: 'sheet.json', data: new TextEncoder().encode(sheetJson(sheetCanvas(d).sheet)) });
  return createZip(entries, false);
}

/** A studio file: the sheet's description and the layers, so the studio opens it again as it was. */
export function studioFileText(d: StudioDoc): string {
  return JSON.stringify({ format: STUDIO_FORMAT, version: 1, name: d.name, sheet: sheetCanvas(d).sheet, studio: encodeLayers(d) });
}

/** Read a studio file. */
export async function readStudioFile(text: string): Promise<StudioDoc> {
  let raw: Record<string, unknown>;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error('This file is damaged: it is not a studio file.');
  }
  if (raw?.format !== STUDIO_FORMAT) throw new Error('This is not an Animation studio file (.sfmsprite).');
  const saved = normalizeStudioLayers(raw.studio);
  const sheet = normalizeSheet(raw.sheet);
  if (!saved || !sheet) throw new Error('This studio file is damaged: its layers or animations cannot be read.');
  return decodeLayers(saved, sheet, typeof raw.name === 'string' ? raw.name.slice(0, 40) : 'My animation');
}

/** A sprite sheet picture, with its description (or guessed square frames), as a studio picture. */
export async function readSheet(png: Blob | Uint8Array, description?: unknown, name = 'Imported sheet'): Promise<StudioDoc> {
  const big = await pictureTooBig(png);
  if (big)
    throw new Error(`The sheet picture is ${big.w} × ${big.h} pixels. Pictures can be up to ${MAX_PICTURE_SIDE} pixels across: make it smaller and try again.`);
  const img = await decodeImage(png);
  const found = img ? null : await pictureTooBig(png); // too big, found only when decoded
  if (found)
    throw new Error(
      `The sheet picture is ${found.w} × ${found.h} pixels. Pictures can be up to ${MAX_PICTURE_SIDE} pixels across: make it smaller and try again.`,
    );
  if (!img) throw new Error('The sheet picture could not be read. Use a PNG.');
  let sheet = description === undefined ? null : normalizeSheet(description, img.width, img.height);
  if (description !== undefined && !sheet) throw new Error('The sheet description could not be read: see docs/SPRITE_SHEETS.md for its format.');
  if (!sheet) {
    // No description: square frames as tall as the picture, in one row (or the whole picture).
    const square = img.width % img.height === 0 ? img.height : img.width;
    const count = Math.max(1, Math.floor(img.width / square));
    sheet = { frameW: square, frameH: img.height, animations: [{ name: 'idle', frames: Array.from({ length: count }, (_, i) => i), fps: 8, loop: true }] };
  }
  return sheetToDoc(img.width, img.height, canvasToPixels(img), sheet, name);
}

/** Open files chosen by the creator: a studio file, or a sheet PNG (with its .json description if chosen too). */
export async function readChosen(files: File[]): Promise<StudioDoc> {
  const studioFile = files.find((f) => /\.sfmsprite$/i.test(f.name));
  if (studioFile) return readStudioFile(await studioFile.text());
  const png = files.find((f) => f.type.startsWith('image/') || /\.(png|webp|gif)$/i.test(f.name));
  if (!png) throw new Error('Choose a studio file (.sfmsprite), or a sheet picture (PNG) with its .json description.');
  const json = files.find((f) => /\.json$/i.test(f.name));
  let description: unknown;
  if (json)
    try {
      description = JSON.parse(await json.text());
    } catch {
      throw new Error(`"${json.name}" is not a sheet description (it is not valid JSON).`);
    }
  return readSheet(png, description, png.name.replace(/\.[^.]+$/, '').slice(0, 40));
}

/** Open the studio: on a picture, or on its start page. `changed`: the picture is not saved anywhere yet. */
export function openStudio(doc?: StudioDoc, assetId: string | null = null, changed = false): void {
  if (doc) studio.open(doc, assetId);
  else studio.close();
  if (doc && changed) studio.dirty = true;
  store.openDialog({ kind: 'studio' });
}

/** Open one of the project's sprites (a sheet or a single picture) in the studio, with its layers if it was drawn there. */
export async function editInStudio(assetId: string): Promise<StudioDoc> {
  const a = store.getState().project?.assets.find((x) => x.id === assetId);
  const img = store.artImage(assetId);
  if (!a || !img || a.kind !== 'sprite') throw new Error(`There is no sprite "${assetId}" in this project.`);
  const doc = await docFromPicture(img, a.name, a.sheet, a.studio);
  openStudio(doc, assetId);
  return doc;
}
