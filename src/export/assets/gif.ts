/**
 * A small animated-GIF (GIF89a) encoder. Pure TypeScript, no DOM APIs.
 *
 * - The logical screen is the largest frame width/height. Smaller frames are
 *   placed at (0,0); the rest of the screen stays transparent/background.
 * - One global colour table is shared by every frame. If the frames use at most
 *   255 opaque colours they are kept exactly; otherwise they are reduced to 255
 *   with a deterministic median cut and nearest-colour mapping (no dithering).
 *   One palette index is always reserved for transparency.
 * - Alpha below `alphaThreshold` is transparent. Frames use disposal method 2
 *   (restore to background) so transparent frames do not smear.
 */

export interface GifFrame {
  /** Straight (non-premultiplied) RGBA, width*height*4 bytes. */
  data: Uint8Array | Uint8ClampedArray;
  width: number;
  height: number;
  delayMs: number;
}

export interface GifOptions {
  /** Loop count: 'forever' (default, 0), 'once' (no loop extension) or a number of repeats. */
  loop?: number | 'forever' | 'once';
  /** Alpha below this is transparent. Default 128. */
  alphaThreshold?: number;
}

/** Encode frames as an animated GIF. Throws Error on invalid input. */
export function encodeGif(frames: GifFrame[], options: GifOptions = {}): Uint8Array {
  if (!frames || frames.length === 0) throw new Error('A GIF needs at least one frame.');
  const threshold = options.alphaThreshold ?? 128;
  let screenW = 0;
  let screenH = 0;
  for (const f of frames) {
    if (!Number.isInteger(f.width) || !Number.isInteger(f.height) || f.width <= 0 || f.height <= 0) {
      throw new Error('GIF frame width and height must be positive whole numbers.');
    }
    if (f.width > 65535 || f.height > 65535) throw new Error('GIF frame is too large (65535 pixels maximum).');
    if (f.data.length !== f.width * f.height * 4) throw new Error('GIF frame pixel data has the wrong size.');
    screenW = Math.max(screenW, f.width);
    screenH = Math.max(screenH, f.height);
  }

  const { palette, indexOf } = buildPalette(frames, threshold);
  const transparentIndex = palette.length; // reserved slot after the real colours
  let tableBits = 1;
  while (1 << tableBits < palette.length + 1) tableBits++;
  const tableSize = 1 << tableBits;
  const minCodeSize = Math.max(2, tableBits);

  const out = new ByteWriter();
  out.ascii('GIF89a');
  out.u16(screenW);
  out.u16(screenH);
  out.byte(0x80 | (7 << 4) | (tableBits - 1)); // global table present, 8-bit colour resolution
  out.byte(0); // background colour index
  out.byte(0); // pixel aspect ratio
  for (let i = 0; i < tableSize; i++) {
    const c = i < palette.length ? palette[i] : 0;
    out.byte((c >> 16) & 255);
    out.byte((c >> 8) & 255);
    out.byte(c & 255);
  }

  const loop = options.loop ?? 'forever';
  if (loop !== 'once') {
    const n = loop === 'forever' ? 0 : Math.max(0, Math.min(65535, Math.floor(loop)));
    out.bytes([0x21, 0xff, 0x0b]);
    out.ascii('NETSCAPE2.0');
    out.bytes([0x03, 0x01]);
    out.u16(n);
    out.byte(0);
  }

  for (const f of frames) {
    const cs = Math.max(2, Math.round(f.delayMs / 10) || 0);
    out.bytes([0x21, 0xf9, 0x04, (2 << 2) | 1]); // disposal 2, transparency flag
    out.u16(cs);
    out.byte(transparentIndex);
    out.byte(0);

    out.byte(0x2c);
    out.u16(0);
    out.u16(0);
    out.u16(f.width);
    out.u16(f.height);
    out.byte(0); // no local table, not interlaced

    const idx = new Uint8Array(f.width * f.height);
    for (let i = 0, s = 0; i < idx.length; i++, s += 4) {
      idx[i] = f.data[s + 3] < threshold ? transparentIndex : indexOf(f.data[s], f.data[s + 1], f.data[s + 2]);
    }
    out.byte(minCodeSize);
    out.subBlocks(lzwEncode(idx, minCodeSize));
  }
  out.byte(0x3b);
  return out.finish();
}

// ---------------------------------------------------------------------------
// Palette

function buildPalette(frames: GifFrame[], threshold: number) {
  const counts = new Map<number, number>();
  for (const f of frames) {
    const d = f.data;
    for (let s = 0; s < d.length; s += 4) {
      if (d[s + 3] < threshold) continue;
      const key = (d[s] << 16) | (d[s + 1] << 8) | d[s + 2];
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
  }
  const keys = [...counts.keys()].sort((a, b) => a - b);
  const lookup = new Map<number, number>();

  if (keys.length <= 255) {
    keys.forEach((k, i) => lookup.set(k, i));
    return { palette: keys, indexOf: (r: number, g: number, b: number) => lookup.get((r << 16) | (g << 8) | b)! };
  }

  const palette = medianCut(keys, counts, 255);
  return {
    palette,
    indexOf(r: number, g: number, b: number) {
      const key = (r << 16) | (g << 8) | b;
      let hit = lookup.get(key);
      if (hit === undefined) {
        let best = Infinity;
        hit = 0;
        for (let i = 0; i < palette.length; i++) {
          const c = palette[i];
          const dr = ((c >> 16) & 255) - r;
          const dg = ((c >> 8) & 255) - g;
          const db = (c & 255) - b;
          const dist = dr * dr + dg * dg + db * db;
          if (dist < best) {
            best = dist;
            hit = i;
          }
        }
        lookup.set(key, hit);
      }
      return hit;
    },
  };
}

/** Deterministic median cut over unique colours weighted by pixel count. */
function medianCut(keys: number[], counts: Map<number, number>, target: number): number[] {
  const channel = (k: number, ch: number) => (k >> (16 - 8 * ch)) & 255;
  let boxes: number[][] = [keys.slice()];
  const range = (box: number[]) => {
    let bestCh = 0;
    let bestRange = -1;
    for (let ch = 0; ch < 3; ch++) {
      let lo = 255;
      let hi = 0;
      for (const k of box) {
        const v = channel(k, ch);
        if (v < lo) lo = v;
        if (v > hi) hi = v;
      }
      if (hi - lo > bestRange) {
        bestRange = hi - lo;
        bestCh = ch;
      }
    }
    return { ch: bestCh, range: bestRange };
  };

  while (boxes.length < target) {
    // Split the splittable box with the widest colour range (first wins ties).
    let pick = -1;
    let pickRange = -1;
    let pickCh = 0;
    for (let i = 0; i < boxes.length; i++) {
      if (boxes[i].length < 2) continue;
      const r = range(boxes[i]);
      if (r.range > pickRange) {
        pickRange = r.range;
        pick = i;
        pickCh = r.ch;
      }
    }
    if (pick < 0) break;
    const box = boxes[pick];
    box.sort((a, b) => channel(a, pickCh) - channel(b, pickCh) || a - b);
    let total = 0;
    for (const k of box) total += counts.get(k)!;
    let acc = 0;
    let cut = 1;
    for (let i = 0; i < box.length - 1; i++) {
      acc += counts.get(box[i])!;
      cut = i + 1;
      if (acc * 2 >= total) break;
    }
    boxes = [...boxes.slice(0, pick), box.slice(0, cut), box.slice(cut), ...boxes.slice(pick + 1)];
  }

  return boxes.map((box) => {
    let r = 0;
    let g = 0;
    let b = 0;
    let n = 0;
    for (const k of box) {
      const w = counts.get(k)!;
      r += channel(k, 0) * w;
      g += channel(k, 1) * w;
      b += channel(k, 2) * w;
      n += w;
    }
    return (Math.round(r / n) << 16) | (Math.round(g / n) << 8) | Math.round(b / n);
  });
}

// ---------------------------------------------------------------------------
// LZW

/** Variable-code-size GIF LZW. Emits a clear code when the 12-bit table fills. */
function lzwEncode(pixels: Uint8Array, minCodeSize: number): Uint8Array {
  const clear = 1 << minCodeSize;
  const eoi = clear + 1;
  const bits = new BitWriter();
  let dict = new Map<number, number>();
  let next = eoi + 1;
  let size = minCodeSize + 1;

  bits.write(clear, size);
  let prefix = pixels[0];
  for (let i = 1; i < pixels.length; i++) {
    const k = pixels[i];
    const key = prefix * 256 + k;
    const hit = dict.get(key);
    if (hit !== undefined) {
      prefix = hit;
      continue;
    }
    bits.write(prefix, size);
    if (next < 4096) {
      dict.set(key, next++);
      if (next > 1 << size && size < 12) size++;
    } else {
      bits.write(clear, size);
      dict = new Map();
      next = eoi + 1;
      size = minCodeSize + 1;
    }
    prefix = k;
  }
  bits.write(prefix, size);
  bits.write(eoi, size);
  return bits.finish();
}

class BitWriter {
  private buf: number[] = [];
  private acc = 0;
  private n = 0;
  write(code: number, size: number) {
    this.acc |= code << this.n;
    this.n += size;
    while (this.n >= 8) {
      this.buf.push(this.acc & 255);
      this.acc >>>= 8;
      this.n -= 8;
    }
  }
  finish(): Uint8Array {
    if (this.n > 0) this.buf.push(this.acc & 255);
    return Uint8Array.from(this.buf);
  }
}

class ByteWriter {
  private buf: number[] = [];
  byte(b: number) {
    this.buf.push(b & 255);
  }
  bytes(bs: number[]) {
    for (const b of bs) this.byte(b);
  }
  u16(v: number) {
    this.byte(v);
    this.byte(v >> 8);
  }
  ascii(s: string) {
    for (let i = 0; i < s.length; i++) this.byte(s.charCodeAt(i));
  }
  /** Data split into sub-blocks of at most 255 bytes, then the zero terminator. */
  subBlocks(data: Uint8Array) {
    for (let i = 0; i < data.length; i += 255) {
      const len = Math.min(255, data.length - i);
      this.byte(len);
      for (let j = 0; j < len; j++) this.byte(data[i + j]);
    }
    this.byte(0);
  }
  finish(): Uint8Array {
    return Uint8Array.from(this.buf);
  }
}
