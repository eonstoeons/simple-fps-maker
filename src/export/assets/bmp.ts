/**
 * A minimal BMP encoder: 32-bit BGRA with alpha, BITMAPV4HEADER, BI_BITFIELDS,
 * bottom-up rows. Pure TypeScript, no DOM APIs.
 */

const FILE_HEADER = 14;
const V4_HEADER = 108;

/** Encode straight (non-premultiplied) RGBA pixels (width × height × 4 bytes) as a BMP file. */
export function encodeBmp(rgba: Uint8Array | Uint8ClampedArray, width: number, height: number): Uint8Array {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0) {
    throw new Error('BMP width and height must be positive whole numbers.');
  }
  if (rgba.length !== width * height * 4) throw new Error('BMP pixel data has the wrong size.');

  const pixelBytes = width * height * 4;
  const offset = FILE_HEADER + V4_HEADER;
  const out = new Uint8Array(offset + pixelBytes);
  const v = new DataView(out.buffer);

  // BITMAPFILEHEADER
  out[0] = 0x42; // 'B'
  out[1] = 0x4d; // 'M'
  v.setUint32(2, out.length, true);
  v.setUint32(10, offset, true);

  // BITMAPV4HEADER
  v.setUint32(14, V4_HEADER, true);
  v.setInt32(18, width, true);
  v.setInt32(22, height, true); // positive = bottom-up
  v.setUint16(26, 1, true); // planes
  v.setUint16(28, 32, true); // bits per pixel
  v.setUint32(30, 3, true); // BI_BITFIELDS
  v.setUint32(34, pixelBytes, true);
  v.setInt32(38, 2835, true); // ~72 dpi
  v.setInt32(42, 2835, true);
  v.setUint32(54, 0x00ff0000, true); // red mask
  v.setUint32(58, 0x0000ff00, true); // green mask
  v.setUint32(62, 0x000000ff, true); // blue mask
  v.setUint32(66, 0xff000000, true); // alpha mask
  v.setUint32(70, 0x73524742, true); // 'sRGB'
  // colour endpoints and gamma (offsets 74..105) stay zero for sRGB

  // Pixel rows, bottom row first, bytes B G R A.
  let p = offset;
  for (let y = height - 1; y >= 0; y--) {
    let s = y * width * 4;
    for (let x = 0; x < width; x++, s += 4) {
      out[p++] = rgba[s + 2];
      out[p++] = rgba[s + 1];
      out[p++] = rgba[s];
      out[p++] = rgba[s + 3];
    }
  }
  return out;
}
