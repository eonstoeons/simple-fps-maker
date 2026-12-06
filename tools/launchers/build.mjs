// Builds the Windows game launcher and embeds it in the editor.
//
//   node tools/launchers/build.mjs
//
// 1. Draws the default game icon (src/export/desktop/icon.ts) at the usual
//    Windows sizes and writes tools/launchers/windows/AppIcon.ico.
// 2. Compiles tools/launchers/windows/Launcher.cs with the C# compiler that
//    ships with Windows (.NET Framework 4.x), so the .exe runs on every
//    Windows 10 and 11 PC without installing anything.
// 3. Writes src/export/desktop/windows-stub.gen.ts (the .exe as base64), which
//    the editor appends exported games to.
//
// Needs Windows and Node 22.18+ (loads the icon's TypeScript directly).

import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { deflateSync } from 'node:zlib';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../..');
const winDir = join(here, 'windows');
const icoPath = join(winDir, 'AppIcon.ico');
const outTs = join(root, 'src/export/desktop/windows-stub.gen.ts');
const csc = join(process.env.WINDIR ?? 'C:\\Windows', 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe');

const { drawDefaultIcon } = await import(pathToFileURL(join(root, 'src/export/desktop/icon.ts')).href);

// ---- Icon ---------------------------------------------------------------------

const CRC = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function png(rgba, size) {
  const raw = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y++) Buffer.from(rgba.subarray(y * size * 4, (y + 1) * size * 4)).copy(raw, y * (size * 4 + 1) + 1);
  const chunk = (type, data) => {
    const b = Buffer.alloc(12 + data.length);
    b.writeUInt32BE(data.length, 0);
    b.write(type, 4, 'ascii');
    data.copy(b, 8);
    b.writeUInt32BE(crc32(b.subarray(4, 8 + data.length)), 8 + data.length);
    return b;
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/** A 32-bit DIB icon image: header, bottom-up BGRA rows, then the 1-bit AND mask. */
function dib(rgba, size) {
  const maskRow = Math.ceil(size / 32) * 4;
  const b = Buffer.alloc(40 + size * size * 4 + maskRow * size);
  b.writeUInt32LE(40, 0);
  b.writeInt32LE(size, 4);
  b.writeInt32LE(size * 2, 8); // colour rows + mask rows
  b.writeUInt16LE(1, 12);
  b.writeUInt16LE(32, 14);
  b.writeUInt32LE(size * size * 4 + maskRow * size, 20);
  let at = 40;
  for (let y = size - 1; y >= 0; y--) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      b[at++] = rgba[i + 2];
      b[at++] = rgba[i + 1];
      b[at++] = rgba[i];
      b[at++] = rgba[i + 3];
    }
  }
  for (let y = size - 1; y >= 0; y--) {
    for (let x = 0; x < size; x++) if (rgba[(y * size + x) * 4 + 3] === 0) b[at + (x >> 3)] |= 0x80 >> (x & 7);
    at += maskRow;
  }
  return b;
}

function ico(sizes) {
  const images = sizes.map((s) => {
    const rgba = drawDefaultIcon(s);
    return { s, data: s >= 256 ? png(rgba, s) : dib(rgba, s) };
  });
  const head = Buffer.alloc(6 + 16 * images.length);
  head.writeUInt16LE(0, 0);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(images.length, 4);
  let offset = head.length;
  images.forEach(({ s, data }, n) => {
    const e = 6 + 16 * n;
    head[e] = s >= 256 ? 0 : s;
    head[e + 1] = s >= 256 ? 0 : s;
    head.writeUInt16LE(1, e + 4);
    head.writeUInt16LE(32, e + 6);
    head.writeUInt32LE(data.length, e + 8);
    head.writeUInt32LE(offset, e + 12);
    offset += data.length;
  });
  return Buffer.concat([head, ...images.map((i) => i.data)]);
}

writeFileSync(icoPath, ico([16, 20, 24, 32, 40, 48, 64, 256]));
console.log(`icon      ${icoPath}`);

// ---- Compile --------------------------------------------------------------------

if (!existsSync(csc)) {
  console.error(`The C# compiler was not found at ${csc}. This step needs Windows with .NET Framework 4.x.`);
  process.exit(1);
}
const work = mkdtempSync(join(tmpdir(), 'sfm-launcher-'));
const exe = join(work, 'launcher.exe');
try {
  execFileSync(
    csc,
    [
      '/nologo',
      '/target:winexe',
      '/platform:anycpu',
      '/optimize+',
      '/debug-',
      '/warn:4',
      '/warnaserror+',
      `/win32icon:${icoPath}`,
      '/r:System.Windows.Forms.dll',
      `/out:${exe}`,
      join(winDir, 'Launcher.cs'),
    ],
    { stdio: 'inherit' },
  );
  const bytes = readFileSync(exe);
  writeFileSync(
    outTs,
    [
      '// Generated by tools/launchers/build.mjs from tools/launchers/windows/Launcher.cs. Do not edit.',
      '// The Windows game launcher (.NET Framework 4.x, any CPU); exported games are appended to it.',
      `export const WINDOWS_STUB_SIZE = ${bytes.length};`,
      `export const WINDOWS_STUB_BASE64 = '${bytes.toString('base64')}';`,
      '',
    ].join('\n'),
  );
  console.log(`launcher  ${bytes.length} bytes`);
  console.log(`written   ${outTs}`);
} finally {
  rmSync(work, { recursive: true, force: true });
}
