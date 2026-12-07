/**
 * The studio's work with the browser: pictures to and from canvases, a sheet
 * as a PNG, any picture turned into pixel art for a frame, and the layers kept
 * with a project's sprite so it opens again with them.
 */
import { makeCanvas, makePalette, MAX_PICTURE_SIDE, nearest, pictureTooBig, type RGB } from '../editor/art';
import { SHEET_LIMITS, type SpriteSheet, type StudioLayers } from '../project/media';
import { cel, flatten, newDoc, type StudioDoc, type StudioKind } from './doc';
import { SHEET_COLS, docToSheet, sheetToDoc } from './sheet';

/** Packed pixels on a new canvas. */
export function pixelsToCanvas(w: number, h: number, pixels: Uint32Array): HTMLCanvasElement {
  const c = makeCanvas(w, h);
  const g = c.getContext('2d')!;
  const img = g.createImageData(w, h);
  new Uint32Array(img.data.buffer).set(pixels);
  g.putImageData(img, 0, 0);
  return c;
}

/** A canvas's pixels, packed. */
export function canvasToPixels(c: HTMLCanvasElement): Uint32Array {
  const g = c.getContext('2d', { willReadFrequently: true })!;
  return new Uint32Array(g.getImageData(0, 0, c.width, c.height).data.buffer.slice(0));
}

/** One frame, all visible layers. */
export const frameCanvas = (d: StudioDoc, frame: number) => pixelsToCanvas(d.w, d.h, flatten(d, frame));

/** The whole picture as a sprite sheet for the maker: the PNG's canvas and its description. */
export function sheetCanvas(d: StudioDoc): { canvas: HTMLCanvasElement; sheet: SpriteSheet } {
  const s = docToSheet(d);
  return { canvas: pixelsToCanvas(s.width, s.height, s.pixels), sheet: s.sheet };
}

/**
 * Any picture as pixel art in one layer of a frame: shrunk to fit (standing on the bottom edge,
 * centred), hard edges, and at most `colors` colours (0 keeps them all).
 */
export function imageIntoFrame(d: StudioDoc, layer: number, frame: number, src: HTMLCanvasElement, colors = 32): void {
  const out = makeCanvas(d.w, d.h);
  const g = out.getContext('2d', { willReadFrequently: true })!;
  g.imageSmoothingEnabled = true;
  g.imageSmoothingQuality = 'high';
  const k = Math.min(d.w / src.width, d.h / src.height);
  const dw = src.width * k;
  const dh = src.height * k;
  g.drawImage(src, (d.w - dw) / 2, d.h - dh, dw, dh);
  const img = g.getImageData(0, 0, d.w, d.h);
  const p = img.data;
  for (let i = 0; i < p.length; i += 4) p[i + 3] = p[i + 3] >= 110 ? 255 : 0;
  if (colors > 0) {
    const px: RGB[] = [];
    for (let i = 0; i < p.length; i += 4) if (p[i + 3]) px.push([p[i], p[i + 1], p[i + 2]]);
    const pal = makePalette(px, colors);
    if (pal.length)
      for (let i = 0; i < p.length; i += 4) {
        if (!p[i + 3]) continue;
        const c = nearest(pal, p[i], p[i + 1], p[i + 2]);
        p[i] = c[0];
        p[i + 1] = c[1];
        p[i + 2] = c[2];
      }
  }
  cel(d, layer, frame, true).set(new Uint32Array(p.buffer));
}

// ---------------------------------------------------------------- layers kept with a project

/** One layer's frames on a grid like the sheet's, as a PNG data URL. */
function layerPng(d: StudioDoc, layer: number): string {
  const cols = Math.min(SHEET_COLS, d.frameCount);
  const w = cols * d.w;
  const h = Math.ceil(d.frameCount / cols) * d.h;
  const px = new Uint32Array(w * h);
  d.layers[layer].cels.forEach((c, f) => {
    if (!c) return;
    const ox = (f % cols) * d.w;
    const oy = Math.floor(f / cols) * d.h;
    for (let y = 0; y < d.h; y++) px.set(c.subarray(y * d.w, (y + 1) * d.w), (oy + y) * w + ox);
  });
  return pixelsToCanvas(w, h, px).toDataURL('image/png');
}

/** The layers of a picture, to keep with the sprite made from it. */
export function encodeLayers(d: StudioDoc): StudioLayers {
  return {
    kind: d.kind,
    frames: d.frameCount,
    palette: d.palette.slice(0, 64),
    animations: d.animations.map((a) => ({ name: a.name, frames: a.frames.slice(), fps: a.fps, loop: a.loop })),
    layers: d.layers.map((l, i) => ({ name: l.name, visible: l.visible, opacity: l.opacity, png: layerPng(d, i) })),
  };
}

/** A layer picture's bytes, from its data URL (how layers are kept), for its size check; null for any other URL. */
function dataUrlBytes(url: string): Uint8Array | null {
  const m = /^data:[^,]*;base64,/.exec(url);
  if (!m) return null;
  try {
    const bin = atob(url.slice(m[0].length));
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}

const layerTooBig = (w: number, h: number) =>
  new Error(`A layer picture is ${w} × ${h} pixels. Pictures can be up to ${MAX_PICTURE_SIDE} pixels across, so this cannot be opened.`);

async function loadPng(url: string): Promise<HTMLCanvasElement> {
  // Its size first, from its header: a picture too big would take the memory before it could be refused.
  const bytes = dataUrlBytes(url);
  const big = bytes ? await pictureTooBig(bytes) : null;
  if (big) throw layerTooBig(big.w, big.h);
  return new Promise((done, fail) => {
    const img = new Image();
    img.onload = () => {
      if (img.naturalWidth > MAX_PICTURE_SIDE || img.naturalHeight > MAX_PICTURE_SIDE) return fail(layerTooBig(img.naturalWidth, img.naturalHeight));
      const c = makeCanvas(img.naturalWidth, img.naturalHeight);
      c.getContext('2d')!.drawImage(img, 0, 0);
      done(c);
    };
    img.onerror = () => fail(new Error('A layer picture could not be read.'));
    img.src = url;
  });
}

/** A studio picture again from a sprite sheet and the layers kept with it. */
export async function decodeLayers(saved: StudioLayers, sheet: SpriteSheet, name: string): Promise<StudioDoc> {
  const d = newDoc({ w: sheet.frameW, h: sheet.frameH, kind: saved.kind as StudioKind, name, layers: saved.layers.length });
  d.frameCount = Math.min(saved.frames, SHEET_LIMITS.maxFrames);
  d.animations = (saved.animations ?? sheet.animations).map((a) => ({ ...a, frames: a.frames.filter((f) => f < d.frameCount) }));
  d.palette = saved.palette.slice();
  const cols = Math.min(SHEET_COLS, d.frameCount);
  for (const [i, l] of saved.layers.entries()) {
    const strip = await loadPng(l.png);
    const px = canvasToPixels(strip);
    const layer = d.layers[i];
    Object.assign(layer, { name: l.name, visible: l.visible, opacity: l.opacity });
    layer.cels = Array.from({ length: d.frameCount }, (_, f) => {
      const ox = (f % cols) * d.w;
      const oy = Math.floor(f / cols) * d.h;
      if (ox + d.w > strip.width || oy + d.h > strip.height) return null;
      const c = new Uint32Array(d.w * d.h);
      let any = false;
      for (let y = 0; y < d.h; y++)
        for (let x = 0; x < d.w; x++) {
          const v = px[(oy + y) * strip.width + ox + x];
          c[y * d.w + x] = v;
          if (v >>> 24) any = true;
        }
      return any ? c : null;
    });
  }
  return d;
}

/** A studio picture from one of the project's pictures: its kept layers, or the sheet (or single picture) as one layer. */
export async function docFromPicture(img: HTMLCanvasElement, name: string, sheet?: SpriteSheet, saved?: StudioLayers): Promise<StudioDoc> {
  if (sheet && saved) return decodeLayers(saved, sheet, name);
  const s: SpriteSheet = sheet ?? { frameW: img.width, frameH: img.height, animations: [{ name: 'idle', frames: [0], fps: 8, loop: true }] };
  return sheetToDoc(img.width, img.height, canvasToPixels(img), s, name);
}
