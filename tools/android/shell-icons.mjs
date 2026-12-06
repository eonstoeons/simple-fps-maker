// Draws the Android shell's launcher icons from the default game icon
// (src/export/desktop/icon.ts, made in code) into android-shell/app/src/main/res:
//
//   mipmap-<density>/ic_launcher.png             the whole icon (Android 7)
//   mipmap-<density>/ic_launcher_foreground.png  the icon in the middle two
//                                                thirds (Android 8+ adaptive icon)
//
//   node tools/android/shell-icons.mjs
//
// Exports replace these pictures with the game's own icon. src/export/apk.ts
// tells the two kinds apart by their size (ICON_SIZES there), so keep the sizes.
// Needs Node 22.18+ (loads the icon's TypeScript directly).

import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { deflateSync } from 'node:zlib';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const res = join(root, 'android-shell/app/src/main/res');
const { drawDefaultIcon } = await import(pathToFileURL(join(root, 'src/export/desktop/icon.ts')).href);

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

/** The icon drawn at `inner` pixels in the middle of a clear `size` square. */
function padded(size, inner) {
  const icon = drawDefaultIcon(inner);
  const out = new Uint8Array(size * size * 4);
  const at = Math.floor((size - inner) / 2);
  for (let y = 0; y < inner; y++) out.set(icon.subarray(y * inner * 4, (y + 1) * inner * 4), ((y + at) * size + at) * 4);
  return out;
}

// Launcher icons are 48 dp; adaptive icon layers are 108 dp, of which the middle 72 dp show.
const DENSITIES = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };
for (const [name, k] of Object.entries(DENSITIES)) {
  const dir = join(res, `mipmap-${name}`);
  mkdirSync(dir, { recursive: true });
  const legacy = 48 * k;
  const layer = 108 * k;
  writeFileSync(join(dir, 'ic_launcher.png'), png(drawDefaultIcon(legacy), legacy));
  writeFileSync(join(dir, 'ic_launcher_foreground.png'), png(padded(layer, 72 * k), layer));
  console.log(`mipmap-${name}: ${legacy} and ${layer} px`);
}
