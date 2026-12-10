/**
 * Metadata writers for a laid-out sprite sheet: the SFM JSON, and an Aseprite-compatible JSON
 * (interchange metadata only; this is not a native .aseprite file). All return JSON text,
 * 2-space indent. Pure TypeScript.
 */
import type { PlacedAnimation, SheetResult } from './layout';

export const SFM_SHEET_FORMAT = 'simple-fps-maker/sprite-sheet';
const APP_NAME = 'Simple FPS Maker - Retro';

export interface MetaInfo {
  /** The PNG file name. */
  image: string;
  name: string;
  appVersion: string;
  kind?: string;
  notes?: string[];
}

const DIRECTIONS = ['forward', 'reverse', 'pingpong'];

/** Frames per second, rounded from the mean frame time (at least 1). */
function animFps(r: SheetResult, a: PlacedAnimation): number {
  const d = a.frames.map((i) => r.frames[i].durationMs);
  const mean = d.reduce((s, v) => s + v, 0) / Math.max(1, d.length);
  return mean > 0 ? Math.max(1, Math.round(1000 / mean)) : 1;
}

/** An animation can be an Aseprite tag only when its frames are one run, in sheet order. */
function isContiguous(a: PlacedAnimation): boolean {
  return a.frames.length > 0 && a.frames.every((f, i) => f === a.from + i);
}

export function sfmSheetJson(r: SheetResult, info: MetaInfo): string {
  const doc = {
    format: SFM_SHEET_FORMAT,
    version: 1,
    generator: `${APP_NAME} ${info.appVersion}`,
    name: info.name,
    kind: info.kind ?? 'sprite',
    image: info.image,
    size: { w: r.width, h: r.height },
    scale: r.scale,
    frames: r.frames.map((f) => ({
      name: f.name,
      x: f.x,
      y: f.y,
      w: f.w,
      h: f.h,
      trimmed: f.trimmed,
      spriteSourceSize: { x: f.sourceX, y: f.sourceY, w: f.w, h: f.h },
      sourceSize: { w: f.sourceW, h: f.sourceH },
      durationMs: f.durationMs,
      pivot: { x: f.pivot.x, y: f.pivot.y },
    })),
    animations: r.animations.map((a) => ({
      name: a.name,
      frames: a.frames.slice(),
      from: a.from,
      to: a.to,
      fps: animFps(r, a),
      durationsMs: a.frames.map((i) => r.frames[i].durationMs),
      loop: a.loop,
      direction: a.direction,
      tags: a.tags.slice(),
      events: a.events.map((e) => ({ frame: e.frame, name: e.name })),
    })),
    notes: (info.notes ?? []).slice(),
  };
  return JSON.stringify(doc, null, 2);
}

/** Animations that cannot become frameTags, and how to fix it. */
export function asepriteTagWarnings(r: SheetResult): string[] {
  return r.animations
    .filter((a) => !isContiguous(a))
    .map(
      (a) =>
        `Animation "${a.name}" is not one run of frames in sheet order, so it was left out of frameTags. Lay the sheet out with order "animations" to fix this.`,
    );
}

export function asepriteJson(r: SheetResult, info: MetaInfo, variant: 'hash' | 'array'): string {
  const entry = (i: number) => {
    const f = r.frames[i];
    return {
      frame: { x: f.x, y: f.y, w: f.w, h: f.h },
      rotated: false,
      trimmed: f.trimmed,
      spriteSourceSize: { x: f.sourceX, y: f.sourceY, w: f.w, h: f.h },
      sourceSize: { w: f.sourceW, h: f.sourceH },
      duration: f.durationMs,
    };
  };
  const key = (i: number) => `${r.frames[i].name} ${i}.png`;
  const frames =
    variant === 'hash'
      ? Object.fromEntries(r.frames.map((_, i) => [key(i), entry(i)]))
      : r.frames.map((_, i) => ({ filename: key(i), ...entry(i) }));
  const doc = {
    frames,
    meta: {
      app: APP_NAME,
      version: info.appVersion,
      image: info.image,
      format: 'RGBA8888',
      size: { w: r.width, h: r.height },
      scale: String(r.scale),
      frameTags: r.animations
        .filter(isContiguous)
        .map((a) => ({ name: a.name, from: a.from, to: a.to, direction: a.direction, color: '#000000ff' })),
      layers: [] as unknown[],
      slices: [] as unknown[],
    },
  };
  return JSON.stringify(doc, null, 2);
}

// ------------------------------------------------------------------ reading back

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isStr = (v: unknown): v is string => typeof v === 'string';

function hasKeys(o: unknown, keys: string[]): boolean {
  return isObj(o) && keys.every((k) => isNum(o[k]));
}

export function readSfmSheetJson(text: string): { ok: true; value: unknown } | { ok: false; error: string } {
  let v: unknown;
  try {
    v = JSON.parse(text);
  } catch {
    return { ok: false, error: 'This is not valid JSON.' };
  }
  const bad = (error: string) => ({ ok: false as const, error });
  if (!isObj(v)) return bad('The file is not a JSON object.');
  if (v.format !== SFM_SHEET_FORMAT) return bad(`Unknown format (expected "${SFM_SHEET_FORMAT}").`);
  if (v.version !== 1) return bad(`Unsupported version ${String(v.version)} (this reader knows version 1).`);
  for (const k of ['name', 'image', 'kind', 'generator'])
    if (!isStr(v[k])) return bad(`Field "${k}" must be text.`);
  if (!hasKeys(v.size, ['w', 'h'])) return bad('Field "size" needs numbers w and h.');
  if (!isNum(v.scale)) return bad('Field "scale" must be a number.');
  if (!Array.isArray(v.frames)) return bad('Field "frames" must be a list.');
  for (let i = 0; i < v.frames.length; i++) {
    const f = v.frames[i];
    if (!isObj(f) || !isStr(f.name) || !hasKeys(f, ['x', 'y', 'w', 'h', 'durationMs']) || typeof f.trimmed !== 'boolean')
      return bad(`Frame ${i} is missing name, x, y, w, h, trimmed or durationMs.`);
    if (!hasKeys(f.spriteSourceSize, ['x', 'y', 'w', 'h'])) return bad(`Frame ${i} has a bad spriteSourceSize.`);
    if (!hasKeys(f.sourceSize, ['w', 'h'])) return bad(`Frame ${i} has a bad sourceSize.`);
    if (!hasKeys(f.pivot, ['x', 'y'])) return bad(`Frame ${i} has a bad pivot.`);
  }
  if (!Array.isArray(v.animations)) return bad('Field "animations" must be a list.');
  const count = v.frames.length;
  for (let i = 0; i < v.animations.length; i++) {
    const a = v.animations[i];
    if (!isObj(a) || !isStr(a.name) || !hasKeys(a, ['from', 'to', 'fps']) || typeof a.loop !== 'boolean')
      return bad(`Animation ${i} is missing name, from, to, fps or loop.`);
    if (!Array.isArray(a.frames) || !a.frames.every((f) => Number.isInteger(f) && (f as number) >= 0 && (f as number) < count))
      return bad(`Animation ${i} has frames that are not in the sheet.`);
    if (!Array.isArray(a.durationsMs) || a.durationsMs.length !== a.frames.length || !a.durationsMs.every(isNum))
      return bad(`Animation ${i} needs one duration per frame.`);
    if (!isStr(a.direction) || !DIRECTIONS.includes(a.direction)) return bad(`Animation ${i} has an unknown direction.`);
    if (!Array.isArray(a.tags) || !a.tags.every(isStr)) return bad(`Animation ${i} has bad tags.`);
    if (!Array.isArray(a.events) || !a.events.every((e) => isObj(e) && isNum(e.frame) && isStr(e.name)))
      return bad(`Animation ${i} has bad events.`);
  }
  if (!Array.isArray(v.notes) || !v.notes.every(isStr)) return bad('Field "notes" must be a list of text.');
  return { ok: true, value: v };
}
