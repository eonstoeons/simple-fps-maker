/**
 * The formats the Export window offers, each with its own checkbox. Only formats this app really makes in the browser
 * are selectable; the rest are listed as unavailable with the reason (never faked).
 */

export type FormatId = 'html' | 'windows' | 'mac' | 'linux' | 'android' | 'sfm' | 'zip' | 'itch' | 'steam';

/** game: a playable build; project: the editable project; package: a ZIP of chosen parts. */
export type FormatKind = 'game' | 'project' | 'package';

export interface FormatInfo {
  id: FormatId;
  /** As shown beside its checkbox. */
  name: string;
  /** The file it makes, e.g. ".html". */
  file: string;
  kind: FormatKind;
  /** Builds a full copy of the game (tens of MB): run one at a time. */
  heavy: boolean;
  /** One line under the name. */
  note: string;
}

export const FORMATS: readonly FormatInfo[] = [
  {
    id: 'html',
    name: 'Web page',
    file: '.html',
    kind: 'game',
    heavy: true,
    note: 'One file that plays in any modern browser, on a computer or a phone. Works offline.',
  },
  {
    id: 'windows',
    name: 'Windows program',
    file: '.exe',
    kind: 'game',
    heavy: true,
    note: 'One program file. It opens the game in its own window using Microsoft Edge, which every Windows 10 and 11 PC has.',
  },
  {
    id: 'mac',
    name: 'macOS app',
    file: '.zip',
    kind: 'game',
    heavy: true,
    note: 'A Mac app in a zip, with a script to turn it into a DMG on a Mac. It is not signed by Apple.',
  },
  {
    id: 'linux',
    name: 'Linux',
    file: '.sh',
    kind: 'game',
    heavy: true,
    note: 'One file to run. It opens the game in Chrome, Chromium, Brave or Edge, or the default browser.',
  },
  {
    id: 'android',
    name: 'Android',
    file: '.apk',
    kind: 'game',
    heavy: true,
    note: 'An app to install on Android phones and tablets (Android 7 or newer), signed and ready. For the Play Store you can make an Android Studio project instead.',
  },
  {
    id: 'sfm',
    name: 'Editable project',
    file: '.sfm',
    kind: 'project',
    heavy: false,
    note: 'The whole project with your own pictures and sounds, to open and keep editing in Simple FPS Maker - Retro (Open → Import). Not a game.',
  },
  {
    id: 'zip',
    name: 'ZIP package',
    file: '.zip',
    kind: 'package',
    heavy: true,
    note: 'One organised zip: the playable builds, the editable project, or both, with a READ ME.',
  },
  {
    id: 'itch',
    name: 'itch.io upload',
    file: '.zip',
    kind: 'package',
    heavy: true,
    note: 'Ready for itch.io: the web game as an HTML upload (index.html at its top), the Windows, macOS and Linux files ticked above as downloads, and the butler commands to push them. Nothing is uploaded from here.',
  },
  {
    id: 'steam',
    name: 'Steam build folders',
    file: '.zip',
    kind: 'package',
    heavy: true,
    note: "SteamPipe's folders: content for each desktop depot (the Windows, macOS and Linux files ticked above, or Windows alone) and the app build script for SteamCMD, with your App and depot IDs. Nothing is uploaded from here.",
  },
];

/** Formats listed but not selectable here, and why. */
export const UNAVAILABLE_FORMATS: readonly { id: string; name: string; file: string; reason: string }[] = [
  {
    id: 'dmg',
    name: 'macOS disk image',
    file: '.dmg',
    reason: 'A disk image can only be made on a Mac. The macOS app export includes a "Make DMG" script that makes one there.',
  },
];

export const FORMAT_IDS: readonly FormatId[] = FORMATS.map((f) => f.id);
export const GAME_FORMATS: readonly FormatId[] = FORMATS.filter((f) => f.kind === 'game').map((f) => f.id);
export const DEFAULT_FORMATS: readonly FormatId[] = ['html'];
/** Packages for stores (2026-12-10): ticked on purpose, so Select all leaves them out (they repeat the builds above). */
export const STORE_FORMATS: readonly FormatId[] = ['itch', 'steam'];
export const isStoreFormat = (id: FormatId) => STORE_FORMATS.includes(id);

export const formatInfo = (id: FormatId): FormatInfo => FORMATS.find((f) => f.id === id)!;
export const isFormat = (v: unknown): v is FormatId => typeof v === 'string' && (FORMAT_IDS as readonly string[]).includes(v);

/** Known formats only, each once, in the window's order (anything unsupported, like "dmg", is dropped). */
export function cleanFormats(raw: unknown): FormatId[] {
  if (!Array.isArray(raw)) return [];
  const want = new Set(raw.filter(isFormat));
  return FORMAT_IDS.filter((id) => want.has(id));
}

// ---------------------------------------------------------------- ZIP packages

/** What a ZIP package holds: playable builds, the editable project, both, or chosen parts. */
export type ZipKind = 'playable' | 'editable' | 'complete' | 'custom';

/** The parts a custom package can hold. */
export type ZipPart = 'project' | 'assets' | 'builtins' | 'html' | 'builds' | 'docs' | 'metadata';

export const ZIP_KINDS: readonly { id: ZipKind; name: string; note: string }[] = [
  { id: 'playable', name: 'Playable builds', note: 'The game files ticked above (the web page when none is ticked), with a READ ME.' },
  { id: 'editable', name: 'Editable project', note: 'The project file (.sfm), your own pictures and sounds as separate files, and a READ ME.' },
  { id: 'complete', name: 'Complete', note: 'The editable project and the playable builds together.' },
  { id: 'custom', name: 'Choose the parts', note: 'Tick what goes in.' },
];

export const ZIP_PARTS: readonly { id: ZipPart; name: string; note: string }[] = [
  { id: 'project', name: 'Editable project (.sfm)', note: 'Opens in Simple FPS Maker - Retro; already holds your own pictures and sounds.' },
  { id: 'assets', name: 'Your own pictures and sounds', note: 'As separate files, to use elsewhere.' },
  { id: 'builtins', name: 'List of built-in pictures and sounds used', note: 'They come with Simple FPS Maker - Retro and are inside every game file.' },
  { id: 'html', name: 'Playable web page (.html)', note: 'The game as one web page.' },
  { id: 'builds', name: 'The other game files ticked above', note: 'Windows, macOS, Linux and Android, when ticked.' },
  { id: 'docs', name: 'READ ME', note: 'What is in the package and how to use it.' },
  { id: 'metadata', name: 'Export information', note: 'When and how it was made, what it holds, and the checks.' },
];

export const ZIP_PART_IDS: readonly ZipPart[] = ZIP_PARTS.map((p) => p.id);

export interface ZipSettings {
  kind: ZipKind;
  /** Custom packages only. */
  parts: ZipPart[];
}

export const DEFAULT_ZIP: ZipSettings = { kind: 'complete', parts: ['project', 'html', 'docs', 'metadata'] };

/** The parts a package of this kind holds. */
export function zipParts(z: ZipSettings): Set<ZipPart> {
  switch (z.kind) {
    case 'playable':
      return new Set(['html', 'builds', 'docs', 'metadata']);
    case 'editable':
      return new Set(['project', 'assets', 'builtins', 'docs', 'metadata']);
    case 'complete':
      return new Set(['project', 'assets', 'builtins', 'html', 'builds', 'docs', 'metadata']);
    case 'custom':
      return new Set(z.parts);
  }
}

export function cleanZipSettings(raw: unknown): ZipSettings {
  const r = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  const kind = ZIP_KINDS.some((k) => k.id === r.kind) ? (r.kind as ZipKind) : DEFAULT_ZIP.kind;
  const parts = Array.isArray(r.parts) ? ZIP_PART_IDS.filter((p) => (r.parts as unknown[]).includes(p)) : [...DEFAULT_ZIP.parts];
  return { kind, parts };
}

// ---------------------------------------------------------------- file names

/** A file name part safe on Windows, macOS and Linux (no \ / : * ? " < > |, no trailing dots or spaces). */
export function safeName(s: string, fallback = 'game'): string {
  const out = s
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/[\\/:*?"<>|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[. ]+$/, '')
    .slice(0, 80)
    .trim();
  return out || fallback;
}

/** The file a format makes for a game or project called `base` (the names exports have always used). */
export function outputName(base: string, format: FormatId, androidKind: 'apk' | 'studio' = 'apk'): string {
  switch (format) {
    case 'html':
      return `${base}.html`;
    case 'windows':
      return `${base}.exe`;
    case 'mac':
      return `${base} (Mac).zip`;
    case 'linux':
      return `${base}.sh`;
    case 'android':
      return androidKind === 'studio' ? `${base} (Android Studio project).zip` : `${base}.apk`;
    case 'sfm':
      return `${base}.sfm`;
    case 'zip':
      return `${base} (package).zip`;
    case 'itch':
      return `${base} (itch.io).zip`;
    case 'steam':
      return `${base} (Steam).zip`;
  }
}

/** `name`, or "name (2).ext", "name (3).ext"… when it is taken (case-insensitive, as Windows and macOS compare). Adds it to `taken`. */
export function uniqueName(name: string, taken: Set<string>): string {
  const dot = name.lastIndexOf('.');
  const stem = dot > 0 ? name.slice(0, dot) : name;
  const ext = dot > 0 ? name.slice(dot) : '';
  let out = name;
  for (let n = 2; taken.has(out.toLowerCase()); n++) out = `${stem} (${n})${ext}`;
  taken.add(out.toLowerCase());
  return out;
}

export const MIME: Record<FormatId, string> = {
  html: 'text/html',
  windows: 'application/octet-stream',
  mac: 'application/zip',
  linux: 'application/x-sh',
  android: 'application/vnd.android.package-archive',
  sfm: 'application/zip',
  zip: 'application/zip',
  itch: 'application/zip',
  steam: 'application/zip',
};
