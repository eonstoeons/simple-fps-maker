/**
 * The creator's own pictures (pixel art): reading and writing PNG files,
 * turning any picture into pixel art, and downloading a PNG.
 */

export const ART_SIZES = [16, 32, 64] as const;
export type ArtSize = (typeof ART_SIZES)[number];

export function makeCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

export function ctx2d(c: HTMLCanvasElement): CanvasRenderingContext2D {
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.imageSmoothingEnabled = false;
  return g;
}

/** The widest or tallest picture the app takes (bigger ones would need too much memory to draw). */
export const MAX_PICTURE_SIDE = 8192;

/**
 * The size a PNG, GIF, JPEG, WebP or BMP file says it has, read from its first bytes
 * (without decoding it), or null for anything else.
 */
export function pictureSize(b: Uint8Array): { w: number; h: number } | null {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const has = (n: number) => b.length >= n;
  if (has(24) && v.getUint32(0) === 0x89504e47) return { w: v.getUint32(16), h: v.getUint32(20) };
  if (has(13) && b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46) {
    // GIF: the screen, and each frame (a frame can say it reaches past the screen).
    let w = v.getUint16(6, true);
    let h = v.getUint16(8, true);
    const table = (packed: number) => (packed & 0x80 ? 3 << ((packed & 7) + 1) : 0);
    let p = 13 + table(b[10]);
    const skipBlocks = () => {
      while (p < b.length && b[p] !== 0) p += b[p] + 1;
      p++;
    };
    while (p < b.length) {
      if (b[p] === 0x2c && p + 10 <= b.length) {
        w = Math.max(w, v.getUint16(p + 1, true) + v.getUint16(p + 5, true));
        h = Math.max(h, v.getUint16(p + 3, true) + v.getUint16(p + 7, true));
        p += 10 + table(b[p + 9]) + 1; // the descriptor, its colours, the LZW code size
        skipBlocks();
      } else if (b[p] === 0x21) {
        p += 2;
        skipBlocks();
      } else break; // the end (or a damaged file)
    }
    return { w, h };
  }
  if (has(16) && v.getUint32(4) === 0x66747970) {
    // AVIF (and HEIF): the sizes in the 'ispe' boxes of its 'meta' box (the picture, its alpha, a thumbnail).
    let w = 0;
    let h = 0;
    for (let p = 0; p + 8 <= b.length;) {
      let size = v.getUint32(p);
      if (size === 1 && p + 16 <= b.length) size = Number(v.getBigUint64(p + 8));
      else if (size === 0) size = b.length - p;
      if (v.getUint32(p + 4) === 0x6d657461) {
        const end = Math.min(b.length, p + size);
        for (let i = p + 8; i + 16 <= end; i++)
          if (b[i] === 0x69 && b[i + 1] === 0x73 && b[i + 2] === 0x70 && b[i + 3] === 0x65) {
            w = Math.max(w, v.getUint32(i + 8));
            h = Math.max(h, v.getUint32(i + 12));
          }
      }
      if (size < 8) break;
      p += size;
    }
    return w || h ? { w, h } : null;
  }
  if (has(26) && b[0] === 0x42 && b[1] === 0x4d) {
    // BMP: an old OS/2 one (a 12-byte header) gives its size in 16 bits; the others in 32 (the height below 0 when drawn top down).
    if (v.getUint32(14, true) === 12) return { w: v.getUint16(18, true), h: v.getUint16(20, true) };
    return { w: Math.abs(v.getInt32(18, true)), h: Math.abs(v.getInt32(22, true)) };
  }
  if (has(30) && v.getUint32(0) === 0x52494646 && v.getUint32(8) === 0x57454250) {
    const kind = String.fromCharCode(b[12], b[13], b[14], b[15]);
    if (kind === 'VP8X') return { w: 1 + (b[24] | (b[25] << 8) | (b[26] << 16)), h: 1 + (b[27] | (b[28] << 8) | (b[29] << 16)) };
    if (kind === 'VP8L') {
      const bits = v.getUint32(21, true);
      return { w: (bits & 0x3fff) + 1, h: ((bits >> 14) & 0x3fff) + 1 };
    }
    if (kind === 'VP8 ') return { w: v.getUint16(26, true) & 0x3fff, h: v.getUint16(28, true) & 0x3fff };
    return null;
  }
  if (has(4) && b[0] === 0xff && b[1] === 0xd8) {
    // JPEG: walk the markers to the frame header (SOF0…SOF15, but not DHT, JPG or DAC).
    let p = 2;
    while (p + 9 < b.length) {
      const m = b[p + 1];
      // Stray bytes between markers, and fill bytes (FF FF…): skipped, as decoders do (browsers open such files).
      if (b[p] !== 0xff || m === 0xff || m === 0x00) {
        p++;
        continue;
      }
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { w: v.getUint16(p + 7), h: v.getUint16(p + 5) };
      // The picture data, or the end: the frame header comes before them, so there is none.
      if (m === 0xda || m === 0xd9) return null;
      if (m === 0xd8 || (m >= 0xd0 && m <= 0xd7) || m === 0x01) {
        p += 2;
        continue;
      }
      p += 2 + v.getUint16(p + 2);
    }
  }
  return null;
}

/**
 * The size of a picture (bytes or a chosen file) when it is bigger than the app takes (wider or
 * taller than MAX_PICTURE_SIDE), read from its header before anything is decoded; otherwise null.
 */
export async function pictureTooBig(src: Uint8Array | Blob): Promise<{ w: number; h: number } | null> {
  // Found too big when it was decoded (its header did not say): so it stays.
  const seen = foundTooBig.get(src);
  if (seen) return seen;
  // The whole file: a JPEG's size can come after a long header (a photo's camera data).
  const bytes = src instanceof Blob ? new Uint8Array(await src.arrayBuffer()) : src;
  const size = pictureSize(bytes);
  return size && (size.w > MAX_PICTURE_SIDE || size.h > MAX_PICTURE_SIDE) ? size : null;
}

/** Pictures whose header did not give their size, found too big when decoded (see decodeImage). */
const foundTooBig = new WeakMap<Uint8Array | Blob, { w: number; h: number }>();

/** What to tell the owner about a picture that is too big. */
export function tooBigMessage(name: string, size: { w: number; h: number }): string {
  return `"${name}" is ${size.w} × ${size.h} pixels. Pictures can be up to ${MAX_PICTURE_SIDE} pixels across: make it smaller and try again.`;
}

/** Load picture bytes (PNG, JPEG, GIF, WebP…) into a canvas, or null if they are not a picture (or are bigger than MAX_PICTURE_SIDE). */
export async function decodeImage(bytes: Uint8Array | Blob, type = 'image/png'): Promise<HTMLCanvasElement | null> {
  // Checked before decoding: a huge picture would take the memory first and be refused after.
  if (await pictureTooBig(bytes)) return null;
  const blob = bytes instanceof Blob ? bytes : new Blob([bytes as BlobPart], { type });
  try {
    const bmp = await createImageBitmap(blob);
    if (bmp.width > MAX_PICTURE_SIDE || bmp.height > MAX_PICTURE_SIDE) {
      // Its header did not say (an unusual file): pictureTooBig(bytes) gives the size from now on.
      foundTooBig.set(bytes, { w: bmp.width, h: bmp.height });
      bmp.close();
      return null;
    }
    const c = makeCanvas(bmp.width, bmp.height);
    ctx2d(c).drawImage(bmp, 0, 0);
    bmp.close();
    return c;
  } catch {
    // Some browsers cannot make a bitmap from every format: try an <img>.
    const url = URL.createObjectURL(blob);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const i = new Image();
        i.onload = () => resolve(i);
        i.onerror = reject;
        i.src = url;
      });
      if (img.naturalWidth > MAX_PICTURE_SIDE || img.naturalHeight > MAX_PICTURE_SIDE) {
        foundTooBig.set(bytes, { w: img.naturalWidth, h: img.naturalHeight });
        return null;
      }
      const c = makeCanvas(img.naturalWidth, img.naturalHeight);
      ctx2d(c).drawImage(img, 0, 0);
      return c;
    } catch {
      return null;
    } finally {
      URL.revokeObjectURL(url);
    }
  }
}

export function encodePng(c: HTMLCanvasElement): Promise<Uint8Array> {
  return new Promise((resolve, reject) =>
    c.toBlob((b) => (b ? b.arrayBuffer().then((buf) => resolve(new Uint8Array(buf)), reject) : reject(new Error('Could not make a PNG.'))), 'image/png'),
  );
}

/** Average colour of the visible pixels, for the zoomed-out map. */
export function averageColor(c: HTMLCanvasElement): string {
  const d = ctx2d(c).getImageData(0, 0, c.width, c.height).data;
  let r = 0;
  let g = 0;
  let b = 0;
  let n = 0;
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] < 128) continue;
    r += d[i];
    g += d[i + 1];
    b += d[i + 2];
    n++;
  }
  if (!n) return '#000000';
  const hex = (v: number) =>
    Math.round(v / n)
      .toString(16)
      .padStart(2, '0');
  return `#${hex(r)}${hex(g)}${hex(b)}`;
}

/** Save a picture as a PNG file, enlarged `scale` times with hard pixel edges. */
export function downloadCanvas(c: HTMLCanvasElement, name: string, scale = 1): void {
  const out = makeCanvas(c.width * scale, c.height * scale);
  ctx2d(out).drawImage(c, 0, 0, out.width, out.height);
  out.toBlob((blob) => {
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${name.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'pixel-art'}${scale > 1 ? `-x${scale}` : ''}.png`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }, 'image/png');
}

export type RGB = [number, number, number];

/** A palette of up to `n` colours for these pixels (median cut). */
export function makePalette(pixels: RGB[], n: number): RGB[] {
  if (!pixels.length) return [];
  let boxes: RGB[][] = [pixels];
  while (boxes.length < n) {
    // Split the box with the widest spread of colour.
    let best = -1;
    let bestRange = 0;
    let bestCh = 0;
    boxes.forEach((box, i) => {
      if (box.length < 2) return;
      for (let ch = 0; ch < 3; ch++) {
        let lo = 255;
        let hi = 0;
        for (const p of box) {
          if (p[ch] < lo) lo = p[ch];
          if (p[ch] > hi) hi = p[ch];
        }
        if (hi - lo > bestRange) {
          bestRange = hi - lo;
          best = i;
          bestCh = ch;
        }
      }
    });
    if (best < 0 || bestRange === 0) break;
    const box = boxes[best].slice().sort((a, b) => a[bestCh] - b[bestCh]);
    const mid = box.length >> 1;
    boxes = [...boxes.slice(0, best), box.slice(0, mid), box.slice(mid), ...boxes.slice(best + 1)];
  }
  return boxes.map((box) => {
    const s = [0, 0, 0];
    for (const p of box) for (let ch = 0; ch < 3; ch++) s[ch] += p[ch];
    return s.map((v) => Math.round(v / box.length)) as RGB;
  });
}

export function nearest(pal: RGB[], r: number, g: number, b: number): RGB {
  let best = pal[0];
  let bd = Infinity;
  for (const p of pal) {
    // Weighted so greens and reds match the way eyes see them.
    const d = (p[0] - r) ** 2 * 3 + (p[1] - g) ** 2 * 4 + (p[2] - b) ** 2 * 2;
    if (d < bd) {
      bd = d;
      best = p;
    }
  }
  return best;
}

export interface PixelateOptions {
  size: ArtSize;
  /** Colours to keep (0 = keep them all). */
  colors: number;
  /** 'fill' crops to a square; 'fit' keeps the whole picture with see-through edges. */
  frame: 'fill' | 'fit';
  /** Textures cannot have see-through pixels: they get a dark background. */
  opaque: boolean;
}

/** Turn any picture into pixel art of the chosen size and number of colours. */
export function pixelate(src: HTMLCanvasElement, o: PixelateOptions): HTMLCanvasElement {
  const { size } = o;
  const sw = src.width;
  const sh = src.height;
  // Shrink in halves first so the result is a fair average, not a sample of single pixels.
  let cur: HTMLCanvasElement = src;
  let w = sw;
  let h = sh;
  const target = o.frame === 'fill' ? size / Math.min(sw, sh) : size / Math.max(sw, sh);
  while (w * target < w / 2 && w > size * 2 && h > size * 2) {
    const next = makeCanvas(Math.max(1, Math.round(w / 2)), Math.max(1, Math.round(h / 2)));
    const g = next.getContext('2d')!;
    g.imageSmoothingEnabled = true;
    g.imageSmoothingQuality = 'high';
    g.drawImage(cur, 0, 0, next.width, next.height);
    cur = next;
    w = next.width;
    h = next.height;
  }
  const out = makeCanvas(size, size);
  const g = out.getContext('2d', { willReadFrequently: true })!;
  g.imageSmoothingEnabled = true;
  g.imageSmoothingQuality = 'high';
  const k = o.frame === 'fill' ? size / Math.min(w, h) : size / Math.max(w, h);
  const dw = w * k;
  const dh = h * k;
  if (o.opaque) {
    g.fillStyle = '#101010';
    g.fillRect(0, 0, size, size);
  }
  // A sprite that keeps the whole picture stands on the bottom edge (the floor), not in the middle.
  const top = o.frame === 'fit' && !o.opaque ? size - dh : (size - dh) / 2;
  g.drawImage(cur, (size - dw) / 2, top, dw, dh);
  const img = g.getImageData(0, 0, size, size);
  const d = img.data;
  // Hard edges: a pixel is either solid or see-through.
  for (let i = 0; i < d.length; i += 4) d[i + 3] = d[i + 3] >= 110 ? 255 : 0;
  if (o.colors > 0) {
    const px: RGB[] = [];
    for (let i = 0; i < d.length; i += 4) if (d[i + 3]) px.push([d[i], d[i + 1], d[i + 2]]);
    const pal = makePalette(px, o.colors);
    if (pal.length)
      for (let i = 0; i < d.length; i += 4) {
        if (!d[i + 3]) continue;
        const c = nearest(pal, d[i], d[i + 1], d[i + 2]);
        d[i] = c[0];
        d[i + 1] = c[1];
        d[i + 2] = c[2];
      }
  }
  g.putImageData(img, 0, 0);
  return out;
}

/** Copy a canvas. */
export function cloneCanvas(c: HTMLCanvasElement): HTMLCanvasElement {
  const out = makeCanvas(c.width, c.height);
  ctx2d(out).drawImage(c, 0, 0);
  return out;
}
