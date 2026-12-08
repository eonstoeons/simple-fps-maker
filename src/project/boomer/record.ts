/**
 * What a Pure Boomer Shooter map keeps about itself (Level.generated), the project's generation history
 * (Project.generationHistory), and the map's seal. Light on purpose: normalize.ts loads it.
 *
 * The seal is a fingerprint of everything a player can meet on the map (cells, things, light, weather, story) and of
 * the settings that made it, but not its name, its menu picture or its ids. It stays the same through Rename and
 * Duplicate. It changes with any edit, so the editor's lock rule (lock.ts) can tell a rename from an edit. A new seal
 * is only accepted from the generator or from a file being opened (sealsSeen).
 */
import type { Level } from '../types';
import { normalizeBoomerSettings, type BoomerSettings } from './settings';

/** A Pure Boomer Shooter map's own record (absent on every other map). */
export interface GeneratedMap {
  kind: 'boomer';
  /** Its content is locked: only Regenerate (or New seed) changes it. Make an editable copy to edit by hand. */
  locked: boolean;
  settings: BoomerSettings;
  /** What the settings turned into (Random resolved): the theme, the place, the layout. */
  world: GeneratedWorld;
  /** One line for the map's panel: "Medium arctic station, 31 creatures, 3 secrets". */
  summary: string;
  /** The generator version that made it. */
  version: number;
  /** The tune made for this map when it was generated (it goes with the map on Regenerate, when nothing else uses it). */
  music?: string;
  seal: string;
}

export interface GeneratedWorld {
  theme: string;
  themeName: string;
  place: string;
  placeName: string;
  setting: string;
  layout: string;
  size: string;
  intensity: string;
  mix: string;
  /** A second theme mixed into one part of the map (Random Everything), or ''. */
  partner: string;
}

/** One generation, kept per project to steer new seeds away from maps already made. */
export interface GenerationHistoryEntry {
  seed: string;
  theme: string;
  place: string;
  layout: string;
  setting: string;
  size: string;
  /** Room jobs, creature kinds, weapons, encounter kinds… (see history.ts). */
  features: string[];
  /** The map's shape: 8 × 8 squares, 1 where there is floor (64 characters). */
  shape: string;
}

export const GENERATOR_VERSION = 1;
export const HISTORY_LIMIT = 40;

// ---------------------------------------------------------------- the seal

/**
 * Fields of a map that are not its content: a locked map may change them (and its music, see canonical). `modes`:
 * which kinds of game the map is for (Campaign, Co-op…), a setting of the project's, like the name.
 */
const NOT_CONTENT = new Set(['id', 'name', 'shot', 'picture', 'description', 'modes', 'generated']);

function collectIds(v: unknown, out: Set<string>): void {
  if (Array.isArray(v)) for (const x of v) collectIds(x, out);
  else if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>;
    if (typeof o.id === 'string') out.add(o.id);
    for (const k in o) if (o[k] && typeof o[k] === 'object') collectIds(o[k], out);
  }
}

/** The map's content as text: keys sorted, ids replaced by their order of appearance (so a copy reads the same). */
function canonical(level: Level): string {
  const ids = new Set<string>();
  for (const k in level) if (!NOT_CONTENT.has(k)) collectIds((level as unknown as Record<string, unknown>)[k], ids);
  ids.add(level.id);
  const order = new Map<string, number>();
  const out: string[] = [];
  const walk = (v: unknown): void => {
    if (v === null) out.push('n');
    else if (typeof v === 'string') {
      if (ids.has(v)) {
        let n = order.get(v);
        if (n === undefined) order.set(v, (n = order.size));
        out.push(`#${n}`);
      } else out.push(JSON.stringify(v));
    } else if (typeof v === 'number' || typeof v === 'boolean') out.push(String(v));
    else if (Array.isArray(v)) {
      out.push('[');
      for (const x of v) {
        walk(x);
        out.push(',');
      }
      out.push(']');
    } else if (typeof v === 'object') {
      const o = v as Record<string, unknown>;
      out.push('{');
      for (const k of Object.keys(o).sort()) {
        if (o[k] === undefined) continue;
        out.push(k, ':');
        walk(o[k]);
        out.push(',');
      }
      out.push('}');
    }
  };
  const content: Record<string, unknown> = {};
  for (const k in level) if (!NOT_CONTENT.has(k)) content[k] = (level as unknown as Record<string, unknown>)[k];
  // The map's music is the project's (an asset id made fresh each time): it may be changed like the name.
  if (level.environment) content.environment = { ...level.environment, music: null };
  walk(content);
  const g = level.generated;
  if (g) walk({ kind: g.kind, locked: g.locked, settings: g.settings, world: g.world, version: g.version });
  return out.join('');
}

/** Two 32-bit FNV-1a hashes of a text, as 16 hex digits. */
function hash64(text: string): string {
  let a = 0x811c9dc5;
  let b = 0x9e3779b9;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193);
    b = Math.imul(b ^ c, 0x01000193) ^ (b >>> 15);
  }
  return (a >>> 0).toString(16).padStart(8, '0') + (b >>> 0).toString(16).padStart(8, '0');
}

/** The seal a map's content and settings make now. */
export function computeSeal(level: Level): string {
  return hash64(canonical(level));
}

/**
 * Seals the editor accepts on a map that was not that map a moment ago: those the generator made, and those of maps
 * in a file being opened or imported. Seals of maps already open are accepted as they are (lock.ts).
 */
export const sealsSeen = new Set<string>();

/** A map's record sealed with its content now (the generator's last step, and a file being opened). */
export function sealLevel(level: Level): Level {
  if (!level.generated) return level;
  // The seal last, as a file opened again writes it (saved text stays the same through save and reopen).
  const { seal: _old, ...rest } = level.generated;
  void _old;
  const g: GeneratedMap = { ...rest, seal: '' };
  const unsealed = { ...level, generated: g };
  const seal = computeSeal(unsealed);
  sealsSeen.add(seal);
  return { ...level, generated: { ...g, seal } };
}

export const isLockedMap = (l: Level | null | undefined): boolean => !!l?.generated && l.generated.kind === 'boomer' && l.generated.locked === true;

// ---------------------------------------------------------------- tidying saved records

const text = (v: unknown, max: number, def = '') => (typeof v === 'string' ? v.slice(0, max) : def);

/** A saved map's record, tidied, and sealed with the map's content as loaded (absent: the map is an ordinary map). */
export function withGeneratedRecord(level: Level, raw: unknown): Level {
  if (!raw || typeof raw !== 'object') return level;
  const r = raw as Record<string, unknown>;
  if (r.kind !== 'boomer') return level;
  const w = (r.world && typeof r.world === 'object' ? r.world : {}) as Record<string, unknown>;
  const g: GeneratedMap = {
    kind: 'boomer',
    locked: r.locked !== false,
    settings: normalizeBoomerSettings(r.settings),
    world: {
      theme: text(w.theme, 40),
      themeName: text(w.themeName, 60),
      place: text(w.place, 40),
      placeName: text(w.placeName, 80),
      setting: text(w.setting, 20),
      layout: text(w.layout, 20),
      size: text(w.size, 10),
      intensity: text(w.intensity, 10),
      mix: text(w.mix, 10),
      partner: text(w.partner, 40),
    },
    summary: text(r.summary, 200),
    version: typeof r.version === 'number' && Number.isFinite(r.version) ? Math.max(1, Math.round(r.version)) : GENERATOR_VERSION,
    ...(typeof r.music === 'string' && r.music ? { music: r.music.slice(0, 60) } : {}),
    seal: '',
  };
  return sealLevel({ ...level, generated: g });
}

/** A project's generation history, tidied (absent or unreadable: none). */
export function normalizeHistory(raw: unknown): GenerationHistoryEntry[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: GenerationHistoryEntry[] = [];
  for (const e of raw.slice(-HISTORY_LIMIT)) {
    if (!e || typeof e !== 'object') continue;
    const r = e as Record<string, unknown>;
    const shape = text(r.shape, 64);
    out.push({
      seed: text(r.seed, 24),
      theme: text(r.theme, 40),
      place: text(r.place, 40),
      layout: text(r.layout, 20),
      setting: text(r.setting, 20),
      size: text(r.size, 10),
      features: Array.isArray(r.features)
        ? r.features
            .filter((f): f is string => typeof f === 'string')
            .map((f) => f.slice(0, 40))
            .slice(0, 80)
        : [],
      shape: /^[01]{64}$/.test(shape) ? shape : '',
    });
  }
  return out.length ? out : undefined;
}
