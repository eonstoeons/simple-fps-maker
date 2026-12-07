/**
 * How bright a screenshot is: the mean luma (0-255) of a PNG, decoded with node:zlib (8-bit RGB or RGBA, the format
 * Playwright's screenshots use). Used to measure what a "Change the darkness" action does to the picture.
 */
import { inflateSync } from 'node:zlib';

/** `box`: only the pixels in [x0, x1) × [y0, y1) count (fractions of the width and height). */
export function meanLuma(png: Buffer, box: [number, number, number, number] = [0, 0, 1, 1]): number {
  let pos = 8;
  let w = 0;
  let h = 0;
  let type = 0;
  const idat: Buffer[] = [];
  while (pos < png.length) {
    const len = png.readUInt32BE(pos);
    const kind = png.toString('ascii', pos + 4, pos + 8);
    const data = png.subarray(pos + 8, pos + 8 + len);
    if (kind === 'IHDR') {
      w = data.readUInt32BE(0);
      h = data.readUInt32BE(4);
      if (data[8] !== 8) throw new Error(`PNG bit depth ${data[8]} not handled`);
      type = data[9];
    } else if (kind === 'IDAT') idat.push(data);
    else if (kind === 'IEND') break;
    pos += 12 + len;
  }
  const bpp = type === 6 ? 4 : type === 2 ? 3 : 0;
  if (!bpp) throw new Error(`PNG colour type ${type} not handled`);
  const raw = inflateSync(Buffer.concat(idat));
  const stride = w * bpp;
  const prev = new Uint8Array(stride);
  const cur = new Uint8Array(stride);
  let sum = 0;
  let count = 0;
  const [bx0, by0, bx1, by1] = [Math.floor(box[0] * w), Math.floor(box[1] * h), Math.ceil(box[2] * w), Math.ceil(box[3] * h)];
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)];
    const row = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let i = 0; i < stride; i++) {
      const a = i >= bpp ? cur[i - bpp] : 0;
      const b = prev[i];
      const c = i >= bpp ? prev[i - bpp] : 0;
      let v = row[i];
      if (f === 1) v += a;
      else if (f === 2) v += b;
      else if (f === 3) v += (a + b) >> 1;
      else if (f === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a);
        const pb = Math.abs(p - b);
        const pc = Math.abs(p - c);
        v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      cur[i] = v & 255;
    }
    if (y >= by0 && y < by1)
      for (let x = bx0; x < bx1; x++) {
        sum += 0.2126 * cur[x * bpp] + 0.7152 * cur[x * bpp + 1] + 0.0722 * cur[x * bpp + 2];
        count++;
      }
    prev.set(cur);
  }
  return sum / Math.max(1, count);
}
