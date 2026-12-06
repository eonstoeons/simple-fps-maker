/** Options and naming rules shared by the Windows, macOS and Linux exporters. */

import { drawDefaultIcon } from './icon';
import { encodePng } from './png';

export interface DesktopOptions {
  /** Game title: window title, app and file names. */
  title: string;
  /** Stable id, used for folder names (sanitised here). */
  gameId: string;
  /** Version, e.g. "1.0". */
  version: string;
  fullscreen: boolean;
  /** Window size, default 1280 × 800. */
  width?: number;
  height?: number;
  /** A 512 × 512 PNG from the caller (optional; a default icon is drawn otherwise). */
  iconPng?: Uint8Array;
}

/** The options after cleaning: safe ids, sizes in range, a title that is never empty. */
export interface CleanOptions {
  title: string;
  gameId: string;
  version: string;
  fullscreen: boolean;
  width: number;
  height: number;
  iconPng?: Uint8Array;
}

export function cleanOptions(opts: DesktopOptions): CleanOptions {
  const title = (opts.title ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').trim() || 'Game';
  return {
    title,
    gameId: sanitizeGameId(opts.gameId || title),
    version: (opts.version ?? '').replace(/[\u0000-\u001f\u007f]+/g, '').trim() || '1.0',
    fullscreen: !!opts.fullscreen,
    width: clampInt(opts.width, 320, 7680, 1280),
    height: clampInt(opts.height, 240, 4320, 800),
    iconPng: opts.iconPng,
  };
}

function clampInt(v: number | undefined, min: number, max: number, fallback: number): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) return fallback;
  return Math.max(min, Math.min(max, Math.round(v)));
}

/**
 * A game id that is safe as a folder name on every system: lower case letters,
 * digits, ".", "_" and "-", at most 64 characters. The Windows launcher applies
 * the same rule again when it reads the id.
 */
export function sanitizeGameId(id: string): string {
  let out = '';
  for (const ch of (id ?? '').toLowerCase()) {
    if (/[a-z0-9._-]/.test(ch)) out += ch;
    else if (out && !out.endsWith('-')) out += '-';
    if (out.length >= 64) break;
  }
  out = out.replace(/^[-.]+|[-.]+$/g, '');
  return out || 'game';
}

const RESERVED = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])(\..*)?$/i;

/**
 * A file name made from the game title that works on Windows, macOS and Linux:
 * no path separators or characters Windows forbids, no leading/trailing dots or
 * spaces, not a reserved Windows device name, at most 80 characters.
 */
export function safeFileName(title: string): string {
  let name = (title ?? '')
    .normalize('NFC')
    .replace(/[\u0000-\u001f\u007f<>:"/\\|?*]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  name = Array.from(name).slice(0, 80).join('');
  name = name.replace(/^[\s.]+|[\s.]+$/g, '');
  if (!name) return 'Game';
  if (RESERVED.test(name)) name += '_';
  return name;
}

/** Quote a value for a POSIX shell script: 'it'\''s'. */
export function shellQuote(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

export function xmlEscape(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
}

/** The default game icon as a PNG of the given size. */
export function defaultIconPng(size: number): Promise<Uint8Array> {
  return encodePng(drawDefaultIcon(size), size, size);
}
