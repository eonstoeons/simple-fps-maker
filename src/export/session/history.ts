/**
 * Export history (Export & Publishing, 2026-12-10): what was exported, from which state of which project, with what
 * settings, and how each file turned out. Kept in this browser (localStorage), never in the project or a game, and
 * holds no keys or ids: only names, choices, results and a fingerprint of the project's text (to tell when the
 * project has changed since). Pure apart from the storage helpers, which never throw.
 */
import { hashString } from '../../music/rng';
import type { ExportSelection } from '../../project/release';
import { cleanFormats, cleanZipSettings, type FormatId, type ZipSettings } from './formats';

export const HISTORY_KEY = 'sfm.export.history';
export const HISTORY_MAX = 40;

export interface HistoryFile {
  format: FormatId;
  file: string;
  status: 'completed' | 'failed' | 'skipped' | 'cancelled';
  bytes: number | null;
  /** The checks' first lines (shortened) and the error, if any. */
  checks: string[];
  error: string | null;
  /** Saved to the downloads from the window (one file by itself, or its Download button, or Download all). */
  downloaded: boolean;
}

export interface HistoryEntry {
  id: string;
  /** ISO time the export finished. */
  at: string;
  /** The export's name (the files' base name). */
  name: string;
  project: { id: string; title: string; fingerprint: string; savedAt: number };
  /** The game's version set in the Export window then. */
  version: string;
  /** Everything needed to tick the same choices again. */
  config: {
    formats: FormatId[];
    scope: string;
    ids: string[];
    /** 'all', 'custom' or a preset's id; the preset's name for the list. */
    choice: string;
    preset: string | null;
    /** What was chosen to include when choice is 'custom' (map, episode and campaign ids). */
    selection: ExportSelection | null;
    androidKind: 'apk' | 'studio';
    zip: ZipSettings;
    sfmWithoutKey: boolean;
  };
  files: HistoryFile[];
  notes: string[];
}

/** A short fingerprint of a project's saved text: two exports from the same text have the same one. */
export function fingerprint(text: string): string {
  // Two passes (forwards and the length) keep accidental matches very unlikely for a list this short.
  return `${hashString(text).toString(16).padStart(8, '0')}-${text.length.toString(36)}`;
}

const STATUSES = ['completed', 'failed', 'skipped', 'cancelled'] as const;
const str = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : '');
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Shorten the checks kept for one file: the first few lines, each cut to a sentence or two. */
export function keptChecks(checks: readonly string[]): string[] {
  return checks.slice(0, 4).map((c) => (c.length > 220 ? `${c.slice(0, 219)}…` : c));
}

const ids = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').slice(0, 2000) : []);

function normalizeSelection(v: unknown): ExportSelection | null {
  if (!isObj(v)) return null;
  return { campaigns: ids(v.campaigns), episodes: ids(v.episodes), maps: ids(v.maps), horde: v.horde === true, arena: v.arena === true };
}

function normalizeEntry(raw: unknown): HistoryEntry | null {
  if (!isObj(raw) || !isObj(raw.project) || !isObj(raw.config) || !Array.isArray(raw.files)) return null;
  const at = str(raw.at, 40);
  if (!str(raw.id, 60) || Number.isNaN(Date.parse(at))) return null;
  const c = raw.config;
  const files: HistoryFile[] = [];
  for (const f of raw.files.slice(0, 200)) {
    if (!isObj(f)) continue;
    const [format] = cleanFormats([f.format]);
    const status = STATUSES.find((s) => s === f.status);
    if (!format || !status) continue;
    files.push({
      format,
      file: str(f.file, 260),
      status,
      bytes: typeof f.bytes === 'number' && Number.isFinite(f.bytes) ? f.bytes : null,
      checks: Array.isArray(f.checks) ? keptChecks(f.checks.filter((x): x is string => typeof x === 'string')) : [],
      error: typeof f.error === 'string' ? f.error.slice(0, 400) : null,
      downloaded: f.downloaded === true,
    });
  }
  return {
    id: str(raw.id, 60),
    at,
    name: str(raw.name, 200),
    project: {
      id: str(raw.project.id, 80),
      title: str(raw.project.title, 200),
      fingerprint: str(raw.project.fingerprint, 40),
      savedAt: typeof raw.project.savedAt === 'number' ? raw.project.savedAt : 0,
    },
    version: str(raw.version, 20),
    config: {
      formats: cleanFormats(c.formats),
      scope: str(c.scope, 20) || 'project',
      ids: Array.isArray(c.ids) ? c.ids.filter((x): x is string => typeof x === 'string').slice(0, 500) : [],
      choice: str(c.choice, 80) || 'all',
      preset: typeof c.preset === 'string' ? c.preset.slice(0, 120) : null,
      selection: normalizeSelection(c.selection),
      androidKind: c.androidKind === 'studio' ? 'studio' : 'apk',
      zip: cleanZipSettings(c.zip),
      sfmWithoutKey: c.sfmWithoutKey === true,
    },
    files,
    notes: Array.isArray(raw.notes)
      ? raw.notes
          .filter((x): x is string => typeof x === 'string')
          .slice(0, 6)
          .map((n) => n.slice(0, 300))
      : [],
  };
}

export function normalizeHistory(raw: unknown): HistoryEntry[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map(normalizeEntry)
    .filter((e): e is HistoryEntry => !!e)
    .slice(0, HISTORY_MAX);
}

/** The newest first, at most HISTORY_MAX (the oldest are let go). */
export function withEntry(list: readonly HistoryEntry[], e: HistoryEntry): HistoryEntry[] {
  return [e, ...list.filter((x) => x.id !== e.id)].slice(0, HISTORY_MAX);
}

/** Mark a file of an entry as saved to the downloads. */
export function markDownloaded(list: readonly HistoryEntry[], entryId: string, file: string): HistoryEntry[] {
  return list.map((e) =>
    e.id === entryId
      ? {
          ...e,
          files: e.files.map((f) =>
            f.file === file || file.endsWith(' - all exports.zip') ? { ...f, downloaded: f.downloaded || f.status === 'completed' } : f,
          ),
        }
      : e,
  );
}

/** In plain words: is this export still what the project would make now? */
export function staleness(e: HistoryEntry, now: { id: string; fingerprint: string | null }): 'same' | 'changed' | 'other' | 'unknown' {
  if (e.project.id !== now.id) return 'other';
  if (!now.fingerprint) return 'unknown';
  return e.project.fingerprint === now.fingerprint ? 'same' : 'changed';
}

// ---------------------------------------------------------------- this browser's storage (never throws)

export function loadHistory(storage: Pick<Storage, 'getItem'> | null = typeof localStorage === 'undefined' ? null : localStorage): HistoryEntry[] {
  try {
    const t = storage?.getItem(HISTORY_KEY);
    return t ? normalizeHistory(JSON.parse(t)) : [];
  } catch {
    return [];
  }
}

/** Save the list; when the browser's storage is full, keep halving it until it fits (or give up quietly). */
export function saveHistory(
  list: readonly HistoryEntry[],
  storage: Pick<Storage, 'setItem'> | null = typeof localStorage === 'undefined' ? null : localStorage,
): boolean {
  let keep = [...list];
  for (;;) {
    try {
      storage?.setItem(HISTORY_KEY, JSON.stringify(keep));
      return true;
    } catch {
      if (keep.length <= 1) return false;
      keep = keep.slice(0, Math.ceil(keep.length / 2));
    }
  }
}

const size = (n: number | null) => (n === null ? '?' : n >= 1024 * 1024 ? `${(n / (1024 * 1024)).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

/** What differs between an export and an earlier one of the same project, in plain words (empty when nothing does). */
export function compareEntries(now: HistoryEntry, before: HistoryEntry): string[] {
  const out: string[] = [];
  if (now.version !== before.version) out.push(`version ${before.version || '(none)'} → ${now.version || '(none)'}`);
  if (now.project.fingerprint && before.project.fingerprint)
    out.push(now.project.fingerprint === before.project.fingerprint ? 'the same project' : 'the project changed in between');
  const added = now.config.formats.filter((f) => !before.config.formats.includes(f));
  const gone = before.config.formats.filter((f) => !now.config.formats.includes(f));
  if (added.length) out.push(`added: ${added.join(', ')}`);
  if (gone.length) out.push(`not made this time: ${gone.join(', ')}`);
  if (now.config.choice !== before.config.choice || JSON.stringify(now.config.selection) !== JSON.stringify(before.config.selection))
    out.push(`what it includes changed (${before.config.preset ?? before.config.choice} → ${now.config.preset ?? now.config.choice})`);
  for (const f of now.files) {
    const b = before.files.find((x) => x.format === f.format && x.status === 'completed');
    if (f.status === 'completed' && b && b.bytes !== null && f.bytes !== null && Math.abs(f.bytes - b.bytes) >= 1024)
      out.push(`${f.file}: ${size(b.bytes)} → ${size(f.bytes)}`);
  }
  return out;
}

export const sizeWords = size;
