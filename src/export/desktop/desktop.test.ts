import { describe, expect, it } from 'vitest';
import { createZip, readZip } from '../../project/zip';
import { fromBase64, posixCksum, toBase64, utf8 } from './bytes';
import { cleanOptions, sanitizeGameId } from './common';
import { drawDefaultIcon } from './icon';
import { buildLinuxSh, buildMacZip, buildWindowsExe, extractGameHtml, safeFileName, type DesktopOptions } from './index';
import { buildIcns, infoPlist, macExecutableName } from './mac';
import { encodePng, pngSize } from './png';
import { fillTemplate, TEMPLATES } from './scripts';
import { EXE_FOOTER_SIZE, readWindowsPayload, windowsStub } from './windows';
import { WINDOWS_STUB_SIZE } from './windows-stub.gen';

const HTML = utf8('<!DOCTYPE html>\n<html><head><meta charset="utf-8"><title>Test Game</title></head><body>Hello ✓</body></html>\n');
const OPTS: DesktopOptions = { title: 'Test Game', gameId: 'test-game', version: '1.2', fullscreen: false };

/** Central directory records of a ZIP: name, "version made by", external attributes. */
function zipRecords(zip: Uint8Array): { name: string; madeBy: number; external: number }[] {
  const v = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  let eocd = zip.length - 22;
  while (v.getUint32(eocd, true) !== 0x06054b50) eocd--;
  const count = v.getUint16(eocd + 10, true);
  let p = v.getUint32(eocd + 16, true);
  const out = [];
  for (let n = 0; n < count; n++) {
    const nameLen = v.getUint16(p + 28, true);
    out.push({
      name: new TextDecoder().decode(zip.subarray(p + 46, p + 46 + nameLen)),
      madeBy: v.getUint16(p + 4, true),
      external: v.getUint32(p + 38, true),
    });
    p += 46 + nameLen + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
  }
  return out;
}

const text = (b: Uint8Array | undefined) => new TextDecoder().decode(b);

describe('names', () => {
  it('safeFileName keeps titles readable and safe on every system', () => {
    expect(safeFileName('My Game')).toBe('My Game');
    expect(safeFileName('  Night: Shift / Part 2?  ')).toBe('Night Shift Part 2');
    expect(safeFileName('a<b>c"d|e*f\\g')).toBe('a b c d e f g');
    expect(safeFileName('...hidden...')).toBe('hidden');
    expect(safeFileName('CON')).toBe('CON_');
    expect(safeFileName('com1.txt')).toBe('com1.txt_');
    expect(safeFileName('')).toBe('Game');
    expect(safeFileName('???')).toBe('Game');
    expect(safeFileName('Café Ünïcode 🎮')).toBe('Café Ünïcode 🎮');
    expect(Array.from(safeFileName('x'.repeat(200))).length).toBe(80);
  });

  it('sanitizeGameId gives a folder-safe id', () => {
    expect(sanitizeGameId('Test-Game_1.0')).toBe('test-game_1.0');
    expect(sanitizeGameId('../../etc/passwd')).toBe('etc-passwd');
    expect(sanitizeGameId('My Game!!')).toBe('my-game');
    expect(sanitizeGameId('')).toBe('game');
    expect(sanitizeGameId('...')).toBe('game');
    expect(sanitizeGameId('x'.repeat(100)).length).toBe(64);
  });

  it('cleanOptions fills defaults and clamps sizes', () => {
    const o = cleanOptions({ title: ' ', gameId: '', version: '', fullscreen: true, width: 99999, height: 10 });
    expect(o).toMatchObject({ title: 'Game', gameId: 'game', version: '1.0', fullscreen: true, width: 7680, height: 240 });
    expect(cleanOptions(OPTS)).toMatchObject({ width: 1280, height: 800 });
  });

  it('macExecutableName is plain ASCII', () => {
    expect(macExecutableName('Night Shift: Part 2!')).toBe('Night-Shift-Part-2');
    expect(macExecutableName('🎮')).toBe('launcher');
  });
});

describe('icons', () => {
  it('draws the default icon with transparent corners and an opaque middle', () => {
    const px = drawDefaultIcon(64);
    expect(px.length).toBe(64 * 64 * 4);
    expect(px[3]).toBe(0); // top-left corner is outside the rounded square
    const mid = (32 * 64 + 20) * 4;
    expect(px[mid + 3]).toBe(255);
  });

  it('encodes a valid PNG', async () => {
    const png = await encodePng(drawDefaultIcon(32), 32, 32);
    expect(pngSize(png)).toEqual({ width: 32, height: 32 });
    // IDAT holds a zlib stream of 32 rows of (1 filter byte + 32 RGBA pixels).
    const v = new DataView(png.buffer);
    const idatLen = v.getUint32(33);
    expect(text(png.subarray(37, 41))).toBe('IDAT');
    const inflated = await new Response(new Blob([png.slice(41, 41 + idatLen)]).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer();
    expect(inflated.byteLength).toBe(32 * (1 + 32 * 4));
    expect(text(png.subarray(png.length - 8, png.length - 4))).toBe('IEND');
  });

  it('builds an ICNS file with PNG entries', async () => {
    const icns = await buildIcns();
    const v = new DataView(icns.buffer, icns.byteOffset);
    expect(text(icns.subarray(0, 4))).toBe('icns');
    expect(v.getUint32(4)).toBe(icns.length);
    const types: string[] = [];
    for (let p = 8; p < icns.length; p += v.getUint32(p + 4)) {
      types.push(text(icns.subarray(p, p + 4)));
      expect(pngSize(icns.subarray(p + 8))).not.toBeNull();
    }
    expect(types).toEqual(['ic07', 'ic08', 'ic09']);
  });

  it('uses the caller’s 512 PNG as ic09, and the default for odd sizes', async () => {
    const own = await encodePng(new Uint8Array(512 * 512 * 4).fill(200), 512, 512);
    const icns = await buildIcns(own);
    expect(text(icns.subarray(8, 12))).toBe('ic09');
    expect(icns.subarray(16)).toEqual(own);
    const odd = await encodePng(new Uint8Array(100 * 80 * 4), 100, 80);
    expect(text((await buildIcns(odd)).subarray(8, 12))).toBe('ic07');
  });
});

describe('Windows .exe', () => {
  it('is the launcher with the game, config and footer appended', async () => {
    const exe = await buildWindowsExe(HTML, { ...OPTS, fullscreen: true, width: 1024, height: 768 });
    const stub = windowsStub();
    expect(stub.length).toBe(WINDOWS_STUB_SIZE);
    expect(text(stub.subarray(0, 2))).toBe('MZ');
    expect(exe.subarray(0, stub.length)).toEqual(stub);
    expect(text(exe.subarray(exe.length - 8))).toBe('SFMGAME1');

    const v = new DataView(exe.buffer, exe.byteOffset + exe.length - EXE_FOOTER_SIZE);
    expect(Number(v.getBigUint64(0, true))).toBe(HTML.length);
    expect(v.getUint32(12, true)).toBe(1);
    expect(exe.length).toBe(stub.length + HTML.length + v.getUint32(8, true) + EXE_FOOTER_SIZE);

    const payload = readWindowsPayload(exe)!;
    expect(payload.html).toEqual(HTML);
    expect(payload.config).toEqual({ format: 1, title: 'Test Game', gameId: 'test-game', version: '1.2', fullscreen: true, width: 1024, height: 768 });
  });

  it('the stub is a .NET program for Windows (GUI subsystem)', () => {
    const stub = windowsStub();
    const v = new DataView(stub.buffer, stub.byteOffset);
    const pe = v.getUint32(0x3c, true);
    expect(text(stub.subarray(pe, pe + 4))).toBe('PE\0\0');
    const optional = pe + 24;
    expect(v.getUint16(optional + 68, true)).toBe(2); // IMAGE_SUBSYSTEM_WINDOWS_GUI
    expect(text(stub)).toContain('mscorlib');
  });

  it('refuses an empty game', async () => {
    await expect(buildWindowsExe(new Uint8Array(0), OPTS)).rejects.toThrow();
  });
});

describe('macOS .zip', () => {
  it('holds an app bundle with the right files and permissions', async () => {
    const zip = await buildMacZip(HTML, { ...OPTS, title: 'Test: Game "2"' });
    const app = 'Test Game 2.app/Contents/';
    const records = zipRecords(zip);
    const byName = new Map(records.map((r) => [r.name, r]));
    expect(records.map((r) => r.name)).toEqual([
      'Test Game 2.app/',
      app,
      `${app}Info.plist`,
      `${app}PkgInfo`,
      `${app}MacOS/`,
      `${app}MacOS/Test-Game-2`,
      `${app}Resources/`,
      `${app}Resources/game.html`,
      `${app}Resources/AppIcon.icns`,
      'Make DMG.command',
      'READ ME FIRST.txt',
    ]);
    for (const r of records) expect(r.madeBy >> 8).toBe(3); // made on Unix
    expect(byName.get(`${app}MacOS/Test-Game-2`)!.external >>> 16).toBe(0o100755);
    expect(byName.get('Make DMG.command')!.external >>> 16).toBe(0o100755);
    expect(byName.get(`${app}Resources/game.html`)!.external >>> 16).toBe(0o100644);
    expect(byName.get('READ ME FIRST.txt')!.external >>> 16).toBe(0o100644);
    expect(byName.get(`${app}MacOS/`)!.external).toBe(((0o040755 << 16) | 0x10) >>> 0);

    const files = await readZip(zip);
    expect(files.get(`${app}Resources/game.html`)).toEqual(HTML);
    expect(text(files.get(`${app}PkgInfo`))).toBe('APPL????');
    const icns = files.get(`${app}Resources/AppIcon.icns`)!;
    expect(text(icns.subarray(0, 4))).toBe('icns');
    expect(new DataView(icns.buffer, icns.byteOffset).getUint32(4)).toBe(icns.length);

    const plist = text(files.get(`${app}Info.plist`));
    expect(plist).toContain('<key>CFBundleExecutable</key>\n\t<string>Test-Game-2</string>');
    expect(plist).toContain('<key>CFBundleName</key>\n\t<string>Test: Game &quot;2&quot;</string>');
    expect(plist).toContain('<key>CFBundleIdentifier</key>\n\t<string>com.simplefpsmaker.game.test-game</string>');
    expect(plist).toContain('<key>CFBundleIconFile</key>\n\t<string>AppIcon</string>');
    expect(plist).toContain('<key>CFBundlePackageType</key>\n\t<string>APPL</string>');
    expect(plist).toContain('<key>CFBundleShortVersionString</key>\n\t<string>1.2</string>');
    expect(plist.startsWith('<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist')).toBe(true);

    const launcher = text(files.get(`${app}MacOS/Test-Game-2`));
    expect(launcher.startsWith('#!/bin/sh\n')).toBe(true);
    expect(launcher).not.toContain('\r');
    expect(launcher).toContain(`GAME_ID='test-game'`);
    expect(launcher).toContain(`GAME_TITLE='Test: Game "2"'`);
    expect(launcher).toContain('GAME_FULLSCREEN=0');
    expect(launcher).toContain('open -na "$BASE/$APP.app" --args --app="$URL" --user-data-dir="$DIR/profile"');
    expect(launcher).toContain('run open -a Safari "$DEST"');
    expect(launcher).toContain('DIR=$HOME/Library/Application\\ Support/$GAME_ID');

    const dmg = text(files.get('Make DMG.command'));
    expect(dmg).toContain(`APP='Test Game 2.app'`);
    expect(dmg).toContain(`DMG='Test Game 2 1.2.dmg'`);
    expect(dmg).toContain('hdiutil create -volname "$VOLUME" -srcfolder "$STAGE" -ov -format UDZO "$DMG"');

    const readme = text(files.get('READ ME FIRST.txt'));
    expect(readme).toContain('not signed or notarized');
    expect(readme).toContain('Open Anyway');
    expect(readme).toContain('Right-click');
    expect(readme).toContain('Apple Developer');
    expect(readme).toContain('Make DMG.command');

    expect(await extractGameHtml(zip)).toEqual(HTML);
  });

  it('quotes titles with quotes and dollars safely in the scripts', async () => {
    const zip = await buildMacZip(HTML, { ...OPTS, title: `It's $HOME \`x\``, fullscreen: true });
    const files = await readZip(zip);
    const launcherName = [...files.keys()].find((n) => n.includes('/MacOS/'))!;
    const launcher = text(files.get(launcherName));
    expect(launcher).toContain(`GAME_TITLE='It'\\''s $HOME \`x\`'`);
    expect(launcher).toContain('GAME_FULLSCREEN=1');
  });

  it('Info.plist escapes XML', () => {
    const plist = infoPlist(cleanOptions({ ...OPTS, title: 'A & B <C>' }), 'A-B-C');
    expect(plist).toContain('<string>A &amp; B &lt;C&gt;</string>');
  });
});

describe('Linux .sh', () => {
  it('is a shell script with the icon and the game appended', async () => {
    const sh = await buildLinuxSh(HTML, { ...OPTS, width: 800, height: 600 });
    const script = text(sh.subarray(0, sh.length - HTML.length));
    expect(script.startsWith('#!/bin/sh\n')).toBe(true);
    expect(script).not.toContain('\r');
    expect(script).toContain(`\nSFM_HTML_SIZE=${HTML.length}\n`);
    expect(script).toContain("\nGAME_ID='test-game'\n");
    expect(script).toContain('\nGAME_WIDTH=800\nGAME_HEIGHT=600\n');
    expect(script).toContain("DESKTOP_NAME='Test Game'");
    expect(script).toContain('\nexit 0\n__SFM_ICON_BEGIN__\n');
    expect(script.endsWith('\n__SFM_ICON_END__\n__SFM_GAME_HTML__\n')).toBe(true);
    expect(sh.subarray(sh.length - HTML.length)).toEqual(HTML);

    const b64 = script.slice(script.indexOf('__SFM_ICON_BEGIN__\n') + 19, script.indexOf('\n__SFM_ICON_END__'));
    expect(b64.split('\n').every((l) => l.length <= 76)).toBe(true);
    expect(pngSize(fromBase64(b64))).toEqual({ width: 256, height: 256 });

    expect(await extractGameHtml(sh)).toEqual(HTML);
  });

  it('carries the POSIX cksum of the game, so a damaged download is caught', async () => {
    // Values printed by `printf 'hello\n' | cksum` and `printf '' | cksum`.
    expect(posixCksum(utf8('hello\n'))).toBe('3015617425 6');
    expect(posixCksum(new Uint8Array(0))).toBe('4294967295 0');
    const sh = await buildLinuxSh(HTML, OPTS);
    expect(text(sh)).toContain(`\nSFM_HTML_CKSUM='${posixCksum(HTML)}'\n`);
    const damaged = sh.slice();
    damaged[damaged.length - 3] ^= 1;
    expect(await extractGameHtml(damaged)).toBeNull();
  });

  it('uses the caller’s icon', async () => {
    const own = await encodePng(new Uint8Array(16 * 16 * 4).fill(9), 16, 16);
    const script = text(await buildLinuxSh(HTML, { ...OPTS, iconPng: own }));
    expect(script).toContain(`__SFM_ICON_BEGIN__\n${toBase64(own, 76)}\n__SFM_ICON_END__`);
  });

  it('every placeholder in the templates is filled', () => {
    expect(() => fillTemplate(TEMPLATES.linuxGame, {})).toThrow(/placeholder/);
    expect(fillTemplate('a @X@ b @Y@', { X: '@Y@', Y: '2' })).toBe('a @Y@ b 2');
  });
});

describe('extractGameHtml', () => {
  it('returns plain HTML as it is', async () => {
    expect(await extractGameHtml(HTML)).toBe(HTML);
    const bom = new Uint8Array([0xef, 0xbb, 0xbf, ...utf8('\n  <HTML lang="en"></HTML>')]);
    expect(await extractGameHtml(bom)).toBe(bom);
    expect(await extractGameHtml(utf8('<!doctype HTML><p>x'))).not.toBeNull();
  });

  it('finds game.html in an APK-like ZIP', async () => {
    const apk = await createZip([
      { name: 'AndroidManifest.xml', data: utf8('<manifest/>') },
      { name: 'assets/game.html', data: HTML },
    ]);
    expect(await extractGameHtml(apk)).toEqual(HTML);
  });

  it('returns null for anything else', async () => {
    expect(await extractGameHtml(new Uint8Array(0))).toBeNull();
    expect(await extractGameHtml(utf8('hello world'))).toBeNull();
    expect(await extractGameHtml(utf8('<?xml version="1.0"?><svg/>'))).toBeNull();
    expect(await extractGameHtml(await createZip([{ name: 'readme.txt', data: utf8('hi') }]))).toBeNull();
    expect(await extractGameHtml(utf8('PK\u0003\u0004 broken'))).toBeNull();
    expect(await extractGameHtml(windowsStub())).toBeNull(); // the launcher without a game
    expect(await extractGameHtml(utf8('#!/bin/sh\necho hi\n'))).toBeNull();
    // A truncated download: the footer is gone.
    const exe = await buildWindowsExe(HTML, OPTS);
    expect(await extractGameHtml(exe.subarray(0, exe.length - 10))).toBeNull();
    const sh = await buildLinuxSh(HTML, OPTS);
    expect(await extractGameHtml(sh.subarray(0, sh.length - 10))).toBeNull();
  });

  it('round-trips a large game through every format', async () => {
    const big = new Uint8Array(3_000_000);
    big.set(utf8('<!DOCTYPE html><html>'));
    for (let i = 30; i < big.length; i++) big[i] = 32 + ((i * 7919) % 90);
    for (const build of [buildWindowsExe, buildMacZip, buildLinuxSh]) expect(await extractGameHtml(await build(big, OPTS))).toEqual(big);
  });
});
