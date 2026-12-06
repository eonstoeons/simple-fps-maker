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

/** Load picture bytes (PNG, JPEG, GIF, WebP…) into a canvas, or null if they are not a picture. */
export async function decodeImage(bytes: Uint8Array | Blob, type = 'image/png'): Promise<HTMLCanvasElement | null> {
  const blob = bytes instanceof Blob ? bytes : new Blob([bytes as BlobPart], { type });
  try {
    const bmp = await createImageBitmap(blob);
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
  const hex = (v: number) => Math.round(v / n).toString(16).padStart(2, '0');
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
