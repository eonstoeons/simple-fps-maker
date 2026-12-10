/**
 * AUD-7: a .sfm keeps every sound byte for byte, even when they pack down to almost nothing. The project file deflates
 * its entries (createZip, since d82f689), so eight 2-minute test tones (about 1.9 MB each, 15 MB in all) make a file of
 * a few hundred KB: a small file is not a lost sound. Read back, every sound must be there whole.
 */
import { describe, expect, it } from 'vitest';
import { readSfm, writeSfm } from './sfm';
import { createProjectFromTemplate } from './templates';

/** The same kind of tone the export stress test imports: 16-bit mono at 8000 Hz (tests/e2e/expqa-lib.ts wav()). */
function wav(seconds: number, freq: number): Uint8Array {
  const rate = 8000;
  const n = Math.round(seconds * rate);
  const b = new Uint8Array(44 + n * 2);
  const v = new DataView(b.buffer);
  const text = (at: number, s: string) => [...s].forEach((c, i) => (b[at + i] = c.charCodeAt(0)));
  text(0, 'RIFF');
  v.setUint32(4, 36 + n * 2, true);
  text(8, 'WAVEfmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, rate, true);
  v.setUint32(28, rate * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  text(36, 'data');
  v.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) v.setInt16(44 + i * 2, Math.round(Math.sin((2 * Math.PI * freq * i) / rate) * 8000), true);
  return b;
}

describe('.sfm sounds', () => {
  it('keeps eight 2-minute sounds whole though the file is far smaller than they are', async () => {
    const project = createProjectFromTemplate('Big audio', 'empty');
    const files = new Map<string, Uint8Array>();
    for (let i = 0; i < 8; i++) {
      const id = `snd_big${i}`;
      const data = wav(120, 220 + i * 7);
      project.assets.push({ id, name: `Big ${i + 1}`, kind: 'sound', mime: 'audio/wav', size: data.length });
      files.set(id, data);
    }
    const raw = [...files.values()].reduce((n, f) => n + f.length, 0);
    expect(raw).toBeGreaterThan(8 * 1_900_000);

    const w = await writeSfm(project, files);
    // Packed: much smaller than the sounds (that is what the stress test saw), with nothing listed as missing.
    expect(w.bytes.length).toBeLessThan(raw / 10);
    expect(w.check.ok).toBe(true);

    const back = await readSfm(w.bytes);
    for (const [id, data] of files) {
      const got = back.files.get(id);
      expect(got?.length, id).toBe(data.length);
      expect(Buffer.from(got!).equals(Buffer.from(data)), id).toBe(true);
    }
    expect(back.project.assets.filter((a) => a.kind === 'sound')).toHaveLength(8);
  }, 120_000);
});
