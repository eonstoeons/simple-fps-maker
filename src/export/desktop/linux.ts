/**
 * Linux export: one self-extracting POSIX shell script.
 *
 *   [script (scripts/linux-game.sh, filled in), ending with "exit 0"]
 *   __SFM_ICON_BEGIN__
 *   [icon PNG as base64 lines]
 *   __SFM_ICON_END__
 *   __SFM_GAME_HTML__
 *   [game.html bytes, as they are: the last SFM_HTML_SIZE bytes of the file]
 *
 * The shell stops at "exit 0" and never reads the data after it. The script
 * unpacks the game with `tail -c` and checks it against SFM_HTML_CKSUM (what
 * the POSIX `cksum` command prints for it); the icon with `awk` + `base64 -d`.
 * Minimal distributions have all of these.
 */

import { bytesAt, concatBytes, posixCksum, toBase64, utf8 } from './bytes';
import { cleanOptions, defaultIconPng, safeFileName, shellQuote, type DesktopOptions } from './common';
import { pngSize } from './png';
import { commentText, fillTemplate, TEMPLATES } from './scripts';

export const SH_HTML_MARKER = '__SFM_GAME_HTML__';

/** A value for a .desktop file string key (backslashes escaped, one line). */
function desktopValue(text: string): string {
  return text.replace(/\\/g, '\\\\').replace(/[\r\n\t]+/g, ' ');
}

export async function buildLinuxSh(html: Uint8Array, opts: DesktopOptions): Promise<Uint8Array> {
  if (!html.length) throw new Error('The game is empty.');
  const o = cleanOptions(opts);
  const icon = o.iconPng && pngSize(o.iconPng) ? o.iconPng : await defaultIconPng(256);
  const script = fillTemplate(TEMPLATES.linuxGame, {
    TITLE_COMMENT: commentText(`${o.title} ${o.version}`),
    FILE_NAME: shellQuote(`${safeFileName(o.title)}.sh`),
    GAME_ID_COMMENT: o.gameId,
    GAME_ID: shellQuote(o.gameId),
    GAME_TITLE: shellQuote(o.title),
    GAME_WIDTH: String(o.width),
    GAME_HEIGHT: String(o.height),
    GAME_FULLSCREEN: o.fullscreen ? '1' : '0',
    DESKTOP_NAME: shellQuote(desktopValue(o.title)),
    DESKTOP_COMMENT: shellQuote(desktopValue(`${o.title} ${o.version}, made with Simple FPS Maker - Retro`)),
    HTML_SIZE: String(html.length),
    HTML_CKSUM: shellQuote(posixCksum(html)),
  });
  const tail = `__SFM_ICON_BEGIN__\n${toBase64(icon, 76)}\n__SFM_ICON_END__\n${SH_HTML_MARKER}\n`;
  return concatBytes([utf8(script), utf8(tail), html]);
}

/** Read the game back out of an exported .sh; null if it is not one. */
export function readLinuxPayload(bytes: Uint8Array): Uint8Array | null {
  const head = new TextDecoder().decode(bytes.subarray(0, 16384));
  if (!head.startsWith('#!/bin/sh\n')) return null;
  const m = head.match(/^SFM_HTML_SIZE=(\d+)$/m);
  if (!m) return null;
  const size = Number(m[1]);
  const marker = utf8(`\n${SH_HTML_MARKER}\n`);
  const start = bytes.length - size;
  if (!(size > 0) || start < marker.length) return null;
  if (!bytesAt(bytes, marker, start - marker.length)) return null;
  const html = bytes.slice(start);
  const sum = head.match(/^SFM_HTML_CKSUM='(\d+ \d+)'$/m);
  if (sum && posixCksum(html) !== sum[1]) return null;
  return html;
}
