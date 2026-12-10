import { describe, expect, it } from 'vitest';
import { encodeGif, type GifFrame } from './gif';

interface DecodedFrame {
  x: number;
  y: number;
  width: number;
  height: number;
  delayCs: number;
  disposal: number;
  /** RGBA of the frame rectangle; transparent pixels are [0,0,0,0]. */
  rgba: Uint8Array;
}
interface Decoded {
  header: string;
  width: number;
  height: number;
  loop: number | null;
  frames: DecodedFrame[];
  clearCodes: number;
  maxSubBlock: number;
  trailer: number;
}

/** A small independent GIF decoder used only to verify the encoder. */
function decodeGif(b: Uint8Array): Decoded {
  let p = 0;
  const u16 = () => {
    const v = b[p] | (b[p + 1] << 8);
    p += 2;
    return v;
  };
  const header = String.fromCharCode(...b.subarray(0, 6));
  p = 6;
  const width = u16();
  const height = u16();
  const packed = b[p++];
  p += 2; // background, aspect
  let table: number[][] = [];
  const readTable = (flagged: number) => {
    const n = 1 << ((flagged & 7) + 1);
    const t: number[][] = [];
    for (let i = 0; i < n; i++, p += 3) t.push([b[p], b[p + 1], b[p + 2]]);
    return t;
  };
  if (packed & 0x80) table = readTable(packed);

  const out: Decoded = { header, width, height, loop: null, frames: [], clearCodes: 0, maxSubBlock: 0, trailer: 0 };
  let delayCs = 0;
  let disposal = 0;
  let transparent = -1;

  const readSubBlocks = () => {
    const parts: number[] = [];
    for (;;) {
      const len = b[p++];
      if (len === 0) break;
      out.maxSubBlock = Math.max(out.maxSubBlock, len);
      for (let i = 0; i < len; i++) parts.push(b[p++]);
    }
    return parts;
  };

  for (;;) {
    const tag = b[p++];
    if (tag === 0x3b) {
      out.trailer = tag;
      break;
    }
    if (tag === 0x21) {
      const label = b[p++];
      if (label === 0xf9) {
        p++; // block size 4
        const flags = b[p++];
        disposal = (flags >> 2) & 7;
        delayCs = u16();
        transparent = flags & 1 ? b[p++] : (p++, -1);
        p++; // terminator
      } else if (label === 0xff) {
        const len = b[p++];
        const id = String.fromCharCode(...b.subarray(p, p + len));
        p += len;
        const data = readSubBlocks();
        if (id === 'NETSCAPE2.0' && data[0] === 1) out.loop = data[1] | (data[2] << 8);
      } else {
        readSubBlocks();
      }
    } else if (tag === 0x2c) {
      const x = u16();
      const y = u16();
      const w = u16();
      const h = u16();
      const fp = b[p++];
      const local = fp & 0x80 ? readTable(fp) : table;
      const minCode = b[p++];
      const data = readSubBlocks();
      const indices = lzwDecode(data, minCode, w * h, out);
      const rgba = new Uint8Array(w * h * 4);
      indices.forEach((ix, i) => {
        if (ix === transparent) return;
        rgba.set([...local[ix], 255], i * 4);
      });
      out.frames.push({ x, y, width: w, height: h, delayCs, disposal, rgba });
      transparent = -1;
    } else {
      throw new Error('Unexpected block 0x' + tag.toString(16) + ' at ' + (p - 1));
    }
  }
  return out;
}

function lzwDecode(data: number[], minCode: number, count: number, info: Decoded): number[] {
  const clear = 1 << minCode;
  const eoi = clear + 1;
  let size = minCode + 1;
  let dict: number[][] = [];
  const reset = () => {
    dict = [];
    for (let i = 0; i < clear; i++) dict.push([i]);
    dict.push([], []);
    size = minCode + 1;
  };
  reset();
  const out: number[] = [];
  let prev: number[] | null = null;
  let acc = 0;
  let nbits = 0;
  let pos = 0;
  while (out.length < count) {
    while (nbits < size) {
      if (pos >= data.length) throw new Error('LZW data ended early');
      acc |= data[pos++] << nbits;
      nbits += 8;
    }
    const code = acc & ((1 << size) - 1);
    acc >>>= size;
    nbits -= size;
    if (code === clear) {
      info.clearCodes++;
      reset();
      prev = null;
      continue;
    }
    if (code === eoi) break;
    let entry: number[];
    if (code < dict.length) entry = dict[code];
    else if (prev && code === dict.length) entry = [...prev, prev[0]];
    else throw new Error('Bad LZW code ' + code);
    out.push(...entry);
    if (prev && dict.length < 4096) {
      dict.push([...prev, entry[0]]);
      if (dict.length === 1 << size && size < 12) size++;
    }
    prev = entry;
  }
  if (out.length !== count) throw new Error(`LZW produced ${out.length} pixels, expected ${count}`);
  return out;
}

/** Expected pixels after the encoder's transparency rule. */
function normalise(data: Uint8Array | Uint8ClampedArray, threshold = 128): Uint8Array {
  const o = new Uint8Array(data.length);
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] >= threshold) o.set([data[i], data[i + 1], data[i + 2], 255], i);
  }
  return o;
}

function seeded(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function pixelArt(w: number, h: number, paint: (x: number, y: number) => number[]): Uint8Array {
  const d = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) d.set(paint(x, y), (y * w + x) * 4);
  return d;
}

describe('encodeGif', () => {
  it('round-trips a 2-frame pixel-art animation with transparency', () => {
    const f1 = pixelArt(8, 6, (x, y) =>
      x === 0 || y === 0 ? [0, 0, 0, 0] : (x + y) % 3 === 0 ? [255, 0, 0, 255] : [20, 200, 90, 255],
    );
    const f2 = pixelArt(8, 6, (x, y) =>
      x > 5 ? [9, 9, 9, 0] : y % 2 ? [0, 0, 255, 255] : [255, 255, 0, 200],
    );
    const gif = encodeGif([
      { data: f1, width: 8, height: 6, delayMs: 100 },
      { data: f2, width: 8, height: 6, delayMs: 250 },
    ]);
    const d = decodeGif(gif);
    expect(d.width).toBe(8);
    expect(d.height).toBe(6);
    expect(d.loop).toBe(0);
    expect(d.frames).toHaveLength(2);
    expect(Array.from(d.frames[0].rgba)).toEqual(Array.from(normalise(f1)));
    expect(Array.from(d.frames[1].rgba)).toEqual(Array.from(normalise(f2)));
    expect(d.frames[0].delayCs).toBe(10);
    expect(d.frames[1].delayCs).toBe(25);
    expect(d.frames[0].disposal).toBe(2);
  });

  it('quantises images with more than 255 colours to within a reasonable distance', () => {
    const img = pixelArt(32, 32, (x, y) => [x * 8, y * 8, (x * 7 + y * 5) % 256, 255]);
    const d = decodeGif(encodeGif([{ data: img, width: 32, height: 32, delayMs: 50 }]));
    const got = d.frames[0].rgba;
    const distinct = new Set<number>();
    let worst = 0;
    for (let i = 0; i < img.length; i += 4) {
      expect(got[i + 3]).toBe(255);
      distinct.add((got[i] << 16) | (got[i + 1] << 8) | got[i + 2]);
      const dist = Math.hypot(got[i] - img[i], got[i + 1] - img[i + 1], got[i + 2] - img[i + 2]);
      worst = Math.max(worst, dist);
    }
    expect(distinct.size).toBeLessThanOrEqual(255);
    expect(worst).toBeLessThan(40);
    // deterministic
    const again = encodeGif([{ data: img, width: 32, height: 32, delayMs: 50 }]);
    expect(Array.from(again)).toEqual(Array.from(encodeGif([{ data: img, width: 32, height: 32, delayMs: 50 }])));
  });

  it('handles LZW table overflow (clear codes) exactly', () => {
    const rnd = seeded(12345);
    const palette = Array.from({ length: 200 }, () => [Math.floor(rnd() * 256), Math.floor(rnd() * 256), Math.floor(rnd() * 256)]);
    // Make sure colours are unique.
    palette.forEach((c, i) => (c[0] = (c[0] & 0xfe) | 0, (c[2] = (i * 37) & 255)));
    const img = pixelArt(200, 200, () => [...palette[Math.floor(rnd() * 200)], 255]);
    const d = decodeGif(encodeGif([{ data: img, width: 200, height: 200, delayMs: 100 }]));
    expect(d.clearCodes).toBeGreaterThan(2);
    expect(d.maxSubBlock).toBeLessThanOrEqual(255);
    expect(Array.from(d.frames[0].rgba)).toEqual(Array.from(img));
  });

  it('places smaller frames at 0,0 inside the largest screen', () => {
    const a = pixelArt(4, 4, () => [1, 2, 3, 255]);
    const b = pixelArt(2, 3, () => [4, 5, 6, 255]);
    const d = decodeGif(
      encodeGif([
        { data: a, width: 4, height: 4, delayMs: 100 },
        { data: b, width: 2, height: 3, delayMs: 100 },
      ]),
    );
    expect([d.width, d.height]).toEqual([4, 4]);
    expect([d.frames[1].x, d.frames[1].y, d.frames[1].width, d.frames[1].height]).toEqual([0, 0, 2, 3]);
    expect(Array.from(d.frames[1].rgba)).toEqual(Array.from(b));
  });

  it('writes loop counts and enforces a minimum delay', () => {
    const f: GifFrame = { data: new Uint8Array([1, 2, 3, 255]), width: 1, height: 1, delayMs: 0 };
    expect(decodeGif(encodeGif([f])).frames[0].delayCs).toBe(2);
    expect(decodeGif(encodeGif([{ ...f, delayMs: 14 }])).frames[0].delayCs).toBe(2);
    expect(decodeGif(encodeGif([f], { loop: 3 })).loop).toBe(3);
    expect(decodeGif(encodeGif([f], { loop: 'forever' })).loop).toBe(0);
  });

  it("omits NETSCAPE2.0 for loop: 'once'", () => {
    const f: GifFrame = { data: new Uint8Array([1, 2, 3, 255]), width: 1, height: 1, delayMs: 100 };
    const once = encodeGif([f], { loop: 'once' });
    expect(decodeGif(once).loop).toBeNull();
    expect(String.fromCharCode(...once)).not.toContain('NETSCAPE2.0');
    expect(String.fromCharCode(...encodeGif([f]))).toContain('NETSCAPE2.0');
  });

  it('respects alphaThreshold', () => {
    const f: GifFrame = { data: new Uint8Array([9, 8, 7, 100]), width: 1, height: 1, delayMs: 100 };
    expect(decodeGif(encodeGif([f])).frames[0].rgba[3]).toBe(0);
    expect(decodeGif(encodeGif([f], { alphaThreshold: 50 })).frames[0].rgba[3]).toBe(255);
  });

  it('rejects bad input with plain messages', () => {
    const ok = new Uint8Array(4);
    expect(() => encodeGif([])).toThrow(/at least one frame/);
    expect(() => encodeGif([{ data: new Uint8Array(0), width: 0, height: 1, delayMs: 1 }])).toThrow(/positive/);
    expect(() => encodeGif([{ data: ok, width: -1, height: -1, delayMs: 1 }])).toThrow(/positive/);
    expect(() => encodeGif([{ data: new Uint8Array(7), width: 1, height: 1, delayMs: 1 }])).toThrow(/wrong size/);
  });

  it('writes the GIF89a header and 0x3B trailer', () => {
    const gif = encodeGif([{ data: new Uint8Array([1, 2, 3, 255]), width: 1, height: 1, delayMs: 100 }]);
    expect(String.fromCharCode(...gif.subarray(0, 6))).toBe('GIF89a');
    expect(gif[gif.length - 1]).toBe(0x3b);
  });
});
