/** Getting the game's HTML back out of any exported file, for re-importing. */

import { readZip } from '../../project/zip';
import { readLinuxPayload } from './linux';
import { readWindowsPayload } from './windows';

/**
 * Given an exported Windows .exe, Linux .sh, a .zip (the macOS app, or an Android
 * .apk, which is a ZIP too) or a plain .html file, return the game's HTML bytes.
 * Returns null for anything else.
 */
export async function extractGameHtml(bytes: Uint8Array): Promise<Uint8Array | null> {
  if (!bytes || bytes.length < 4) return null;

  // Windows: "MZ" program with our footer.
  if (bytes[0] === 0x4d && bytes[1] === 0x5a) return readWindowsPayload(bytes)?.html ?? null;

  // ZIP: "PK\3\4". Any entry whose name ends with game.html, e.g.
  // "Game.app/Contents/Resources/game.html" or an APK's "assets/game.html".
  if (bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04) {
    let files: Map<string, Uint8Array>;
    try {
      files = await readZip(bytes);
    } catch {
      return null;
    }
    const names = [...files.keys()];
    const name = names.find((n) => n === 'game.html' || n.endsWith('/game.html')) ?? names.find((n) => n.endsWith('game.html'));
    return name ? files.get(name)! : null;
  }

  // Linux: our self-extracting shell script.
  if (bytes[0] === 0x23 && bytes[1] === 0x21) return readLinuxPayload(bytes); // "#!"

  return looksLikeHtml(bytes) ? bytes : null;
}

/** "<!doctype html" or "<html" (any case) after an optional BOM and white space. */
export function looksLikeHtml(bytes: Uint8Array): boolean {
  let i = 0;
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) i = 3;
  while (i < bytes.length && (bytes[i] === 0x20 || bytes[i] === 0x09 || bytes[i] === 0x0a || bytes[i] === 0x0d || bytes[i] === 0x0c)) i++;
  const start = new TextDecoder().decode(bytes.subarray(i, i + 16)).toLowerCase();
  return start.startsWith('<!doctype html') || start.startsWith('<html');
}
