import { describe, expect, it } from 'vitest';
import { readZip } from '../../project/zip';
import { ALIGNMENT_EXTRA_ID, deflatedRecord, entryData, readZipRecords, storedRecord, writeApkZip, type ZipRecord } from './apkzip';

const enc = new TextEncoder();
const view = (b: Uint8Array) => new DataView(b.buffer, b.byteOffset, b.byteLength);

/** Each entry's local header as written: where its data starts and its extra field. */
function localHeaders(zip: Uint8Array): { name: string; method: number; dataStart: number; extra: Uint8Array }[] {
  const v = view(zip);
  const eocd = zip.length - 22;
  const count = v.getUint16(eocd + 10, true);
  let p = v.getUint32(eocd + 16, true);
  const out = [];
  for (let i = 0; i < count; i++) {
    const nameLen = v.getUint16(p + 28, true);
    const name = new TextDecoder().decode(zip.subarray(p + 46, p + 46 + nameLen));
    const local = v.getUint32(p + 42, true);
    const ln = v.getUint16(local + 26, true);
    const le = v.getUint16(local + 28, true);
    expect(new TextDecoder().decode(zip.subarray(local + 30, local + 30 + ln))).toBe(name);
    // Local and central headers agree.
    for (const [l, c] of [
      [8, 10],
      [14, 16],
      [18, 20],
      [22, 24],
    ])
      expect(v.getUint32(local + l, true) & (l === 8 ? 0xffff : 0xffffffff)).toBe(v.getUint32(p + c, true) & (l === 8 ? 0xffff : 0xffffffff));
    expect(v.getUint16(local + 6, true) & 0x08).toBe(0); // no data descriptor
    out.push({ name, method: v.getUint16(local + 8, true), dataStart: local + 30 + ln + le, extra: zip.subarray(local + 30 + ln, local + 30 + ln + le) });
    p += 46 + nameLen + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
  }
  return out;
}

describe('APK zip writer', () => {
  it('aligns every stored entry, whatever its name length', async () => {
    const records: ZipRecord[] = [];
    for (let i = 0; i < 9; i++)
      records.push(
        storedRecord(
          `res/${'a'.repeat(i)}.png`,
          Uint8Array.from({ length: 13 + i }, (_, k) => k),
        ),
      );
    records.splice(3, 0, await deflatedRecord('classes.dex', enc.encode('dex '.repeat(400))));
    records.push(storedRecord('resources.arsc', new Uint8Array(77)));
    records.push(storedRecord('lib/arm64-v8a/libgame.so', new Uint8Array(100)));
    const { bytes, centralDirectoryOffset } = writeApkZip(records);
    expect(new DataView(bytes.buffer).getUint32(bytes.length - 22 + 16, true)).toBe(centralDirectoryOffset);

    const headers = localHeaders(bytes);
    expect(headers.map((h) => h.name)).toEqual(records.map((r) => r.name));
    for (const h of headers) {
      if (h.method !== 0) {
        expect(h.extra.length).toBe(0);
        continue;
      }
      const align = h.name.endsWith('.so') ? 16384 : 4;
      expect(h.dataStart % align).toBe(0);
      expect(view(h.extra).getUint16(0, true)).toBe(ALIGNMENT_EXTRA_ID);
      expect(view(h.extra).getUint16(2, true)).toBe(h.extra.length - 4);
      expect(view(h.extra).getUint16(4, true)).toBe(align);
    }
    expect(headers.find((h) => h.name === 'classes.dex')!.method).toBe(8);

    // Our own reader and the project reader both read it back.
    const back = readZipRecords(bytes);
    for (const [i, r] of back.entries()) expect(await entryData(r)).toEqual(await entryData(records[i]));
    const files = await readZip(bytes);
    expect(files.get('classes.dex')).toEqual(enc.encode('dex '.repeat(400)));
  });

  it('refuses a compressed resources.arsc and duplicate names', async () => {
    expect(() => writeApkZip([storedRecord('a.txt', new Uint8Array(1)), storedRecord('a.txt', new Uint8Array(1))])).toThrow(/two files/);
    const arsc = await deflatedRecord('resources.arsc', new Uint8Array(500));
    expect(arsc.method).toBe(8);
    expect(() => writeApkZip([arsc])).toThrow(/uncompressed/);
  });

  it('keeps a deflated entry stored when deflating does not help', async () => {
    const random = crypto.getRandomValues(new Uint8Array(256));
    expect((await deflatedRecord('noise.bin', random)).method).toBe(0);
  });
});
