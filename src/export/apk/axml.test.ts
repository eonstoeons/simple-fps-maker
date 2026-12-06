import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { SHELL_ACTIVITY, SHELL_PLACEHOLDERS, patchManifest } from './apk';
import { entryData, readZipRecords } from './apkzip';
import { ANDROID_NS, ATTR, Axml, TYPE_INT_DEC, TYPE_STRING } from './axml';

const shell = new Uint8Array(readFileSync(new URL('./shell.apk', import.meta.url)));

async function shellManifest(): Promise<Uint8Array> {
  const r = readZipRecords(shell).find((x) => x.name === 'AndroidManifest.xml')!;
  return entryData(r);
}

const u32 = (b: Uint8Array, at: number) => new DataView(b.buffer, b.byteOffset, b.byteLength).getUint32(at, true);
const u16 = (b: Uint8Array, at: number) => new DataView(b.buffer, b.byteOffset, b.byteLength).getUint16(at, true);
const attr = (x: Axml, element: string, name: string) => x.attributes().find((a) => a.element === element && a.name === name)!;

/** Every chunk after the file header: type and size, checking that they tile the file exactly. */
function chunks(b: Uint8Array): { type: number; size: number }[] {
  const out: { type: number; size: number }[] = [];
  for (let at = u16(b, 2); at < b.length; at += u32(b, at + 4)) out.push({ type: u16(b, at), size: u32(b, at + 4) });
  return out;
}

describe('binary AndroidManifest.xml', () => {
  it('reads the shell manifest and finds its placeholders', async () => {
    const x = Axml.parse(await shellManifest());
    expect(attr(x, 'manifest', 'package').value).toBe(SHELL_PLACEHOLDERS.packageId);
    expect(attr(x, 'manifest', 'versionCode')).toMatchObject({
      ns: ANDROID_NS,
      resId: ATTR.versionCode,
      type: TYPE_INT_DEC,
      value: String(SHELL_PLACEHOLDERS.versionCode),
    });
    expect(attr(x, 'manifest', 'versionName')).toMatchObject({ resId: ATTR.versionName, type: TYPE_STRING, value: SHELL_PLACEHOLDERS.versionName });
    expect(attr(x, 'application', 'label')).toMatchObject({ resId: ATTR.label, type: TYPE_STRING, value: SHELL_PLACEHOLDERS.label });
    expect(attr(x, 'activity', 'screenOrientation')).toMatchObject({ resId: ATTR.screenOrientation, data: SHELL_PLACEHOLDERS.screenOrientation });
    expect(attr(x, 'activity', 'name').value).toBe(SHELL_ACTIVITY);
    expect(attr(x, 'uses-sdk', 'minSdkVersion').value).toBe('24');
  });

  it('writes the manifest back byte for byte when nothing changed', async () => {
    const original = await shellManifest();
    expect(Axml.parse(original).toBytes()).toEqual(original);
  });

  it('patches strings of any length and typed numbers, keeping every other value', async () => {
    const original = await shellManifest();
    const before = Axml.parse(original);
    const out = patchManifest(original, {
      title: 'Ночная смена: a much longer title than the placeholder ever was',
      packageId: 'com.example.x',
      versionName: '2.10.7-beta',
      versionCode: 42,
      orientation: 'portrait',
    });
    // Header and chunk sizes add up to the new file.
    expect(u16(out, 0)).toBe(0x0003);
    expect(u32(out, 4)).toBe(out.length);
    expect(out.length % 4).toBe(0);
    const list = chunks(out);
    expect(list[0].type).toBe(0x0001);
    expect(list.reduce((n, c) => n + c.size, 8)).toBe(out.length);
    expect(list.slice(1)).toEqual(chunks(original).slice(1));

    const x = Axml.parse(out);
    expect(attr(x, 'manifest', 'package').value).toBe('com.example.x');
    expect(attr(x, 'manifest', 'package').raw).toBe('com.example.x');
    expect(attr(x, 'manifest', 'versionCode')).toMatchObject({ type: TYPE_INT_DEC, data: 42 });
    expect(attr(x, 'manifest', 'versionName')).toMatchObject({ value: '2.10.7-beta', raw: '2.10.7-beta' });
    expect(attr(x, 'application', 'label').value).toBe('Ночная смена: a much longer title than the placeholder ever was');
    expect(attr(x, 'activity', 'screenOrientation')).toMatchObject({ type: TYPE_INT_DEC, data: 7 });
    // Strings the file already used keep their places (the resource map points at them).
    expect(x.strings.slice(0, before.strings.length)).toEqual(before.strings);
    // Everything not patched reads the same.
    const patched = new Set(['package', 'versionCode', 'versionName', 'label', 'screenOrientation']);
    const keep = (y: Axml) => y.attributes().filter((a) => !patched.has(a.name));
    expect(keep(x)).toEqual(keep(before));
    // And it round-trips again.
    expect(Axml.parse(out).toBytes()).toEqual(out);
  });

  it('handles UTF-8 string pools, including long strings', async () => {
    const original = await shellManifest();
    const utf8 = Axml.parse(Axml.parse(original).toBytes('utf8'));
    expect(utf8.isUtf8).toBe(true);
    expect(utf8.attributes()).toEqual(Axml.parse(original).attributes());
    const long = `Ünïcödé ${'x'.repeat(300)} 🎮`;
    utf8.setString('application', { ns: ANDROID_NS, name: 'label', resId: ATTR.label }, long);
    const again = Axml.parse(utf8.toBytes());
    expect(again.isUtf8).toBe(true);
    expect(attr(again, 'application', 'label').value).toBe(long);
    // A long UTF-16 string uses the two-word length form.
    const huge = 'y'.repeat(40000);
    const wide = Axml.parse(original);
    wide.setString('application', { ns: ANDROID_NS, name: 'label', resId: ATTR.label }, huge);
    expect(attr(Axml.parse(wide.toBytes()), 'application', 'label').value).toBe(huge);
  });

  it('says plainly when an attribute is missing or the file is not binary XML', async () => {
    const x = Axml.parse(await shellManifest());
    expect(() => x.setString('manifest', { name: 'nothing' }, 'x')).toThrow(/no nothing attribute/);
    expect(() => x.setInt('application', { ns: ANDROID_NS, name: 'label', resId: ATTR.label }, 1)).toThrow(/not a number/);
    expect(() => Axml.parse(new TextEncoder().encode('<manifest/>'))).toThrow(/not binary XML/);
  });
});
