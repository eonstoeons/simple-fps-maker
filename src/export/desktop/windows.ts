/**
 * Windows export: one .exe made of the prebuilt launcher (tools/launchers/windows)
 * with the game appended:
 *
 *   [launcher .exe][game.html][config JSON][footer, 24 bytes]
 *
 * footer = html length (uint64 LE) · config length (uint32 LE) ·
 *          footer version (uint32 LE, 1) · "SFMGAME1"
 *
 * Appending after the end of a program is allowed: Windows only loads the parts
 * the program's headers point to. The launcher reads the footer from its own file.
 */

import { concatBytes, fromBase64, utf8 } from './bytes';
import { cleanOptions, type DesktopOptions } from './common';
import { WINDOWS_STUB_BASE64 } from './windows-stub.gen';

export const EXE_MAGIC = 'SFMGAME1';
export const EXE_FOOTER_SIZE = 24;

let stub: Uint8Array | null = null;

/** The launcher program, decoded once. */
export function windowsStub(): Uint8Array {
  stub ??= fromBase64(WINDOWS_STUB_BASE64);
  return stub;
}

export async function buildWindowsExe(html: Uint8Array, opts: DesktopOptions): Promise<Uint8Array> {
  if (!html.length) throw new Error('The game is empty.');
  const o = cleanOptions(opts);
  const config = utf8(
    JSON.stringify({ format: 1, title: o.title, gameId: o.gameId, version: o.version, fullscreen: o.fullscreen, width: o.width, height: o.height }),
  );
  const footer = new Uint8Array(EXE_FOOTER_SIZE);
  const v = new DataView(footer.buffer);
  v.setBigUint64(0, BigInt(html.length), true);
  v.setUint32(8, config.length, true);
  v.setUint32(12, 1, true);
  for (let i = 0; i < 8; i++) footer[16 + i] = EXE_MAGIC.charCodeAt(i);
  return concatBytes([windowsStub(), html, config, footer]);
}

export interface WindowsPayload {
  html: Uint8Array;
  config: Record<string, unknown>;
}

/** Read the game back out of an exported .exe; null if there is no valid footer. */
export function readWindowsPayload(bytes: Uint8Array): WindowsPayload | null {
  if (bytes.length < EXE_FOOTER_SIZE + 2 || bytes[0] !== 0x4d || bytes[1] !== 0x5a) return null; // "MZ"
  const end = bytes.length;
  for (let i = 0; i < 8; i++) if (bytes[end - 8 + i] !== EXE_MAGIC.charCodeAt(i)) return null;
  const v = new DataView(bytes.buffer, bytes.byteOffset + end - EXE_FOOTER_SIZE, EXE_FOOTER_SIZE);
  const htmlLength = Number(v.getBigUint64(0, true));
  const configLength = v.getUint32(8, true);
  const start = end - EXE_FOOTER_SIZE - configLength - htmlLength;
  if (htmlLength <= 0 || start < 2) return null;
  let config: Record<string, unknown> = {};
  try {
    config = JSON.parse(new TextDecoder().decode(bytes.subarray(start + htmlLength, start + htmlLength + configLength)));
  } catch {
    return null;
  }
  return { html: bytes.slice(start, start + htmlLength), config };
}
