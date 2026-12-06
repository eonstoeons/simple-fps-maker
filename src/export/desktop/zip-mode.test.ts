// Tests for the optional Unix `mode` on ZIP entries (src/project/zip.ts).
import { describe, expect, it } from 'vitest';
import { createZip, readZip } from '../../project/zip';

const enc = new TextEncoder();

function centralRecords(zip: Uint8Array) {
  const v = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  let eocd = zip.length - 22;
  while (v.getUint32(eocd, true) !== 0x06054b50) eocd--;
  let p = v.getUint32(eocd + 16, true);
  const out: { name: string; madeBy: number; needed: number; external: number }[] = [];
  for (let n = v.getUint16(eocd + 10, true); n > 0; n--) {
    const nameLen = v.getUint16(p + 28, true);
    out.push({
      name: new TextDecoder().decode(zip.subarray(p + 46, p + 46 + nameLen)),
      madeBy: v.getUint16(p + 4, true),
      needed: v.getUint16(p + 6, true),
      external: v.getUint32(p + 38, true),
    });
    p += 46 + nameLen + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
  }
  return out;
}

describe('createZip with Unix modes', () => {
  it('writes entries without a mode exactly as before', async () => {
    const [r] = centralRecords(await createZip([{ name: 'a.txt', data: enc.encode('hello') }]));
    expect(r).toEqual({ name: 'a.txt', madeBy: 20, needed: 20, external: 0 });
  });

  it('marks files and folders with a mode as made on Unix', async () => {
    const zip = await createZip([
      { name: 'bin/', data: new Uint8Array(0), mode: 0o755 },
      { name: 'bin/run', data: enc.encode('#!/bin/sh\necho hi\n'), mode: 0o755 },
      { name: 'bin/notes.txt', data: enc.encode('notes'), mode: 0o644 },
      { name: 'bin/already-typed', data: enc.encode('x'), mode: 0o100600 },
      { name: 'plain.txt', data: enc.encode('plain') },
    ]);
    const [dir, run, notes, typed, plain] = centralRecords(zip);
    expect(dir.madeBy).toBe(0x0314);
    expect(dir.external).toBe(((0o040755 << 16) | 0x10) >>> 0);
    expect(run.madeBy).toBe(0x0314);
    expect(run.external >>> 16).toBe(0o100755);
    expect(notes.external >>> 16).toBe(0o100644);
    expect(typed.external >>> 16).toBe(0o100600);
    expect(plain).toMatchObject({ madeBy: 20, external: 0 });

    // Still readable; folder entries are skipped as before.
    const files = await readZip(zip);
    expect([...files.keys()]).toEqual(['bin/run', 'bin/notes.txt', 'bin/already-typed', 'plain.txt']);
    expect(new TextDecoder().decode(files.get('bin/run'))).toBe('#!/bin/sh\necho hi\n');
  });
});
