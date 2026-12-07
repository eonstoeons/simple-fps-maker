/**
 * Prop packs (docs/ASSET_PIPELINE.md, "Props"): reading and checking
 * src/assets/builtin/props/<pack>.json. Pure functions with no imports at run
 * time, so tools can use them too:
 *
 *   import { propEntries } from '../src/assets/props.ts';
 *   propEntries(JSON.parse(text), 'props-medical.json')  // [{ id, name, group, file, … }]
 *
 * A prop with a mistake is left out, and the mistake is reported with its pack and id.
 */
// Only types from creatures.ts: this file has no imports at run time, so node can load it on its own.
import type { PackProblem } from './creatures';

const ID_PATTERN = /^[a-z][a-z0-9_]*$/;

/** Collects the mistakes in one prop while reading it. */
class Checker {
  readonly errors: string[] = [];
  num(v: unknown, what: string, [lo, hi]: readonly [number, number], fallback?: number): number {
    if (v === undefined && fallback !== undefined) return fallback;
    if (typeof v !== 'number' || !Number.isFinite(v)) {
      this.errors.push(`${what} must be a number (${lo} to ${hi}), not ${JSON.stringify(v)}`);
      return fallback ?? lo;
    }
    if (v < lo || v > hi) this.errors.push(`${what} is ${v}; it must be between ${lo} and ${hi}`);
    return Math.max(lo, Math.min(hi, v));
  }
  oneOf<T extends string>(v: unknown, what: string, list: readonly T[], fallback?: T): T {
    if (v === undefined && fallback !== undefined) return fallback;
    if (typeof v === 'string' && (list as readonly string[]).includes(v)) return v as T;
    this.errors.push(`${what} must be one of ${list.join(', ')}, not ${JSON.stringify(v)}`);
    return fallback ?? list[0];
  }
  text(v: unknown, what: string): string {
    if (typeof v === 'string' && v.trim()) return v.trim();
    this.errors.push(`${what} is missing`);
    return '';
  }
}

/**
 * stand: on the floor, facing you. wall: flat on a wall. floor: flat on the floor. ceiling: hangs from the ceiling.
 * ceiling_flat: flat on the ceiling, face down (stains, cracks, marks).
 */
export type PropMount = 'stand' | 'wall' | 'floor' | 'ceiling' | 'ceiling_flat';
export const PROP_MOUNTS: readonly PropMount[] = ['stand', 'wall', 'floor', 'ceiling', 'ceiling_flat'];

export interface PropLight {
  color: string;
  /** Reach in map cells. */
  radius: number;
  flicker: boolean;
}

export interface PropData {
  id: string;
  name: string;
  /** The heading in the Decorations tab. */
  group: string;
  tags: string[];
  packs: string[];
  file: string;
  /** 1: the same from every side; 5: front, front-side, side, back-side, back, left to right. */
  views: 1 | 5;
  /** 1: 64 px pictures; 2: 128 px; 3: 192 px. */
  tiles: number;
  mount: PropMount;
  /** Width in map cells. */
  size: number;
  solid: boolean;
  light: PropLight | null;
  notes: string;
  pack: string;
}

type Raw = Record<string, unknown>;
const isObj = (v: unknown): v is Raw => typeof v === 'object' && v !== null && !Array.isArray(v);
const strList = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x.trim() !== '').map((x) => x.trim()) : []);

/** Read one prop. Returns it and the mistakes found (it is only used when there are none). */
export function readProp(id: string, raw: unknown, pack: string): { prop: PropData; errors: string[] } {
  const c = new Checker();
  const r = isObj(raw) ? raw : {};
  if (!isObj(raw)) c.errors.push('must be an object');
  if (!ID_PATTERN.test(id)) c.errors.push('its id must be lowercase letters, digits and _ (starting with a letter)');
  const file = c.text(r.file, 'file');
  if (file && !/^[a-z0-9_.-]+\.png$/i.test(file)) c.errors.push(`file "${file}" must be a .png file name in the pack's folder`);
  const views =
    r.views === undefined ? 1 : r.views === 1 || r.views === 5 ? r.views : (c.errors.push(`views must be 1 or 5, not ${JSON.stringify(r.views)}`), 1);
  const tiles = Math.round(c.num(r.tiles, 'tiles', [1, 3], 1));
  const mount = c.oneOf<PropMount>(r.mount, 'mount', PROP_MOUNTS, 'stand');
  const size = c.num(r.size, 'size', [0.1, 8], 1);
  let light: PropLight | null = null;
  if (r.light !== undefined && r.light !== null) {
    if (!isObj(r.light)) c.errors.push('light must be null or { color, radius, flicker }');
    else {
      const color =
        typeof r.light.color === 'string' && /^#[0-9a-f]{6}$/i.test(r.light.color)
          ? r.light.color
          : (c.errors.push('light.color must be a colour like "#ffd9a0"'), '#ffffff');
      light = { color, radius: c.num(r.light.radius, 'light.radius', [0.5, 16], 4), flicker: r.light.flicker === true };
    }
  }
  const prop: PropData = {
    id,
    name: c.text(r.name, 'name'),
    group: c.text(r.group, 'group'),
    tags: strList(r.tags).map((t) => t.toLowerCase()),
    packs: strList(r.packs).map((t) => t.toLowerCase()),
    file,
    views,
    tiles,
    mount,
    size,
    solid: r.solid === true,
    light,
    notes: typeof r.notes === 'string' ? r.notes : '',
    pack,
  };
  return { prop, errors: c.errors };
}

/** Read a props pack file. `source` names it in messages. `reserved`: ids that may not be used (the built-in decorations). */
export function parsePropPack(
  json: unknown,
  source: string,
  reserved: ReadonlySet<string> = new Set(),
): { pack: string; props: PropData[]; problems: PackProblem[] } {
  const base = source.replace(/^.*[\\/]/, '').replace(/\.json$/i, '');
  if (!isObj(json)) return { pack: base, props: [], problems: [{ pack: source, message: 'the file is not a JSON object' }] };
  const pack = typeof json.pack === 'string' && json.pack.trim() ? json.pack.trim() : base;
  if (!isObj(json.props)) return { pack, props: [], problems: [{ pack: source, message: 'it has no "props" object' }] };
  const props: PropData[] = [];
  const problems: PackProblem[] = [];
  for (const [id, raw] of Object.entries(json.props)) {
    if (reserved.has(id)) {
      problems.push({ pack: source, id, message: `"${id}" is already a built-in picture; pick another id` });
      continue;
    }
    const { prop, errors } = readProp(id, raw, pack);
    if (errors.length) for (const message of errors) problems.push({ pack: source, id, message });
    else props.push(prop);
  }
  return { pack, props, problems };
}

/** One row for the asset tracker. `file` is the picture's path inside src/assets/builtin/props/. */
export interface PropEntry {
  id: string;
  name: string;
  group: string;
  pack: string;
  file: string;
  packs: string[];
  mount: string;
  ok: boolean;
  problems: string[];
}

/** Every prop a pack file lists, with whether the game accepts it. For tools (tools/asset-catalog.mjs). */
export function propEntries(json: unknown, source: string): PropEntry[] {
  const base = source.replace(/^.*[\\/]/, '').replace(/\.json$/i, '');
  const raw = isObj(json) && isObj(json.props) ? json.props : {};
  const pack = isObj(json) && typeof json.pack === 'string' && json.pack.trim() ? json.pack.trim() : base;
  return Object.entries(raw).map(([id, r]) => {
    const { prop, errors } = readProp(id, r, pack);
    return {
      id,
      name: prop.name,
      group: prop.group,
      pack,
      file: `${base}/${prop.file}`,
      packs: prop.packs,
      mount: prop.mount,
      ok: !errors.length,
      problems: errors,
    };
  });
}

/** The size a prop's picture must be, in pixels. */
export function propPictureSize(p: Pick<PropData, 'views' | 'tiles'>): { w: number; h: number } {
  return { w: 64 * p.tiles * p.views, h: 64 * p.tiles };
}
