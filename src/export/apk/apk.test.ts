import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { extractGameHtml } from '../desktop';
import { encodePng, pngSize } from '../desktop/png';
import { ICON_SIZES, SHELL_ACTIVITY, buildApk, type ApkOptions } from './apk';
import { entryData, readZipRecords } from './apkzip';
import { createSigningKey, verifyApk, type SigningKey } from './apksign';
import { Axml } from './axml';

const shell = new Uint8Array(readFileSync(new URL('./shell.apk', import.meta.url)));

/**
 * The sample game the CI installs on an emulator (.github/workflows/android-shell.yml):
 * it logs one line saying whether the page runs in a secure context with storage.
 */
const SAMPLE_GAME = `<!doctype html>
<html><head><meta charset="utf-8"><title>APK test</title></head>
<body style="background:#123;color:#fff;font:20px sans-serif">
<h1>Simple FPS Maker - Retro APK test</h1>
<script>
(async () => {
  const r = { secure: isSecureContext, origin: location.origin };
  try { localStorage.setItem('k', 'v'); r.localStorage = localStorage.getItem('k') === 'v'; } catch (e) { r.localStorage = false; }
  r.indexedDB = await new Promise((done) => { try { const q = indexedDB.open('sfm-test'); q.onsuccess = () => done(true); q.onerror = () => done(false); } catch (e) { done(false); } });
  r.webrtc = typeof RTCPeerConnection === 'function';
  const ok = r.secure && r.localStorage && r.indexedDB && r.webrtc && r.origin === 'https://appassets.androidplatform.net';
  document.body.insertAdjacentHTML('beforeend', '<p>' + (ok ? 'OK' : 'FAILED') + '</p>');
  console.log('SFM_APK_TEST ' + (ok ? 'ok' : 'FAILED') + ' ' + JSON.stringify(r));
})();
</script>
</body></html>
`;

/** The options the CI checks with apksigner and aapt2. */
const SAMPLE_OPTIONS = { title: 'APK Test Game', packageId: 'com.example.sfmapktest', versionName: '1.2.3', versionCode: 42, orientation: 'portrait' } as const;

let key: SigningKey;
beforeAll(async () => {
  key = await createSigningKey('APK Test');
});

const options = (patch: Partial<ApkOptions> = {}): ApkOptions => ({ ...SAMPLE_OPTIONS, key, ...patch });

/** A plain one-colour PNG, to see that the icon was replaced. */
const solidIcon = async (size: number) => encodePng(new Uint8Array(size * size * 4).fill(200), size, size);

describe('Android app (.apk) export', () => {
  it('builds a signed, aligned APK from the shell with the game, name, version and icon', async () => {
    const html = new TextEncoder().encode(SAMPLE_GAME);
    const apk = await buildApk(shell, html, options({ icon: solidIcon }));
    if (process.env.SFM_APK_OUT) {
      // The CI checks this file with apksigner and aapt2 and runs it on an emulator.
      mkdirSync(dirname(process.env.SFM_APK_OUT), { recursive: true });
      writeFileSync(process.env.SFM_APK_OUT, apk);
    }

    expect((await verifyApk(apk)).ok).toBe(true);
    const records = readZipRecords(apk);
    const names = records.map((r) => r.name);
    expect(names.filter((n) => n.startsWith('META-INF/') && /\.(SF|RSA|DSA|EC|MF)$/.test(n))).toEqual([]);
    expect(new Set(names).size).toBe(names.length);
    // Same files as the shell, in the same order.
    expect(names).toEqual(readZipRecords(shell).map((r) => r.name));

    for (const r of records) {
      const start = r.raw.byteOffset - apk.byteOffset;
      if (r.method === 0) expect(start % 4, r.name).toBe(0);
    }
    const arsc = records.find((r) => r.name === 'resources.arsc')!;
    expect(arsc.method).toBe(0);

    const page = records.find((r) => r.name === 'assets/game.html')!;
    expect(await entryData(page)).toEqual(html);
    expect(await extractGameHtml(apk)).toEqual(html);

    const manifest = Axml.parse(await entryData(records.find((r) => r.name === 'AndroidManifest.xml')!));
    const value = (el: string, name: string) => manifest.attributes().find((a) => a.element === el && a.name === name)!.value;
    expect(value('manifest', 'package')).toBe('com.example.sfmapktest');
    expect(value('manifest', 'versionCode')).toBe('42');
    expect(value('manifest', 'versionName')).toBe('1.2.3');
    expect(value('application', 'label')).toBe('APK Test Game');
    expect(value('activity', 'screenOrientation')).toBe('7');
    expect(value('activity', 'name')).toBe(SHELL_ACTIVITY);

    // Every icon picture was replaced by one of the same size.
    const shellIcons = new Map<string, Uint8Array>();
    for (const r of readZipRecords(shell)) if (r.name.endsWith('.png')) shellIcons.set(r.name, await entryData(r));
    expect(shellIcons.size).toBe(ICON_SIZES.full.length + ICON_SIZES.foreground.length);
    const sizes: number[] = [];
    for (const [name, before] of shellIcons) {
      const after = await entryData(records.find((r) => r.name === name)!);
      expect(pngSize(after)).toEqual(pngSize(before));
      expect(after).toEqual(await solidIcon(pngSize(before)!.width));
      sizes.push(pngSize(after)!.width);
    }
    expect(sizes.sort((a, b) => a - b)).toEqual([...ICON_SIZES.full, ...ICON_SIZES.foreground].sort((a, b) => a - b));
  });

  it('uses the standard icon when none is given, and the same key gives the same certificate', async () => {
    const html = new TextEncoder().encode('<!doctype html><p>game</p>');
    const a = await buildApk(shell, html, options());
    const b = await buildApk(shell, html, options({ versionCode: 43, versionName: '1.2.4' }));
    const sa = await verifyApk(a);
    const sb = await verifyApk(b);
    expect(sa.ok && sb.ok).toBe(true);
    expect(sa.certificate).toEqual(sb.certificate);
    const icon = readZipRecords(a).find((r) => r.name.endsWith('.png'))!;
    const shellIcon = readZipRecords(shell).find((r) => r.name === icon.name)!;
    expect(pngSize(await entryData(icon))).toEqual(pngSize(await entryData(shellIcon)));
  });

  it('refuses a bad app id or version number in plain words', async () => {
    const html = new TextEncoder().encode('<!doctype html><p>game</p>');
    await expect(buildApk(shell, html, options({ packageId: 'my game' }))).rejects.toThrow(/app id/);
    await expect(buildApk(shell, html, options({ versionCode: 0 }))).rejects.toThrow(/version number/);
  });
});
