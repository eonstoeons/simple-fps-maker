import { describe, expect, it } from 'vitest';
import { encodeBmp } from './bmp';

describe('encodeBmp', () => {
  // 3 wide, 2 high. Top row: red, green, blue. Bottom row: white(a=128), black, transparent.
  const rgba = new Uint8Array([
    255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255,
    255, 255, 255, 128, 0, 0, 0, 255, 10, 20, 30, 0,
  ]);
  const bmp = encodeBmp(rgba, 3, 2);
  const v = new DataView(bmp.buffer, bmp.byteOffset, bmp.byteLength);

  it('writes the file and V4 headers', () => {
    expect(String.fromCharCode(bmp[0], bmp[1])).toBe('BM');
    expect(v.getUint32(2, true)).toBe(bmp.length);
    expect(bmp.length).toBe(14 + 108 + 3 * 2 * 4);
    expect(v.getUint32(10, true)).toBe(14 + 108);
    expect(v.getUint32(14, true)).toBe(108);
    expect(v.getInt32(18, true)).toBe(3);
    expect(v.getInt32(22, true)).toBe(2);
    expect(v.getUint16(26, true)).toBe(1);
    expect(v.getUint16(28, true)).toBe(32);
    expect(v.getUint32(30, true)).toBe(3);
    expect(v.getUint32(34, true)).toBe(24);
    expect(v.getUint32(54, true)).toBe(0x00ff0000);
    expect(v.getUint32(58, true)).toBe(0x0000ff00);
    expect(v.getUint32(62, true)).toBe(0x000000ff);
    expect(v.getUint32(66, true)).toBe(0xff000000);
    expect(v.getUint32(70, true)).toBe(0x73524742);
  });

  it('stores rows bottom-up in BGRA order', () => {
    const px = Array.from(bmp.subarray(122));
    expect(px).toEqual([
      // bottom image row first
      255, 255, 255, 128, 0, 0, 0, 255, 30, 20, 10, 0,
      // then the top row
      0, 0, 255, 255, 0, 255, 0, 255, 255, 0, 0, 255,
    ]);
  });

  it('accepts Uint8ClampedArray', () => {
    expect(encodeBmp(new Uint8ClampedArray(rgba), 3, 2)).toEqual(bmp);
  });

  it('rejects bad input', () => {
    expect(() => encodeBmp(new Uint8Array(0), 0, 0)).toThrow(/positive/);
    expect(() => encodeBmp(new Uint8Array(4), -1, -1)).toThrow(/positive/);
    expect(() => encodeBmp(new Uint8Array(4), 1.5, 1)).toThrow(/positive/);
    expect(() => encodeBmp(new Uint8Array(7), 1, 2)).toThrow(/wrong size/);
  });
});
