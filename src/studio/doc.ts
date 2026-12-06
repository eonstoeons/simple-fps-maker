/**
 * The animation studio's document: a picture of w × h pixels with layers
 * (each shown or hidden, with an opacity) and frames, grouped into named
 * animations (idle, walk, attack…). Every layer has one "cel" per frame: its
 * pixels in that frame, or null while it is empty.
 *
 * Plain data and functions, no browser needed, so scripts and tests can use it.
 * Pixels are packed RGBA (see draw.ts).
 */
import { blend, ellipsePoints, floodFill, linePoints, packColor, rectPoints, type Point } from './draw';

export type StudioKind = 'sprite' | 'enemy' | 'weapon';

/** Which way an enemy faces the player in an animation: the game picks the one that fits and mirrors the side views. */
export type StudioView = 'front' | 'front-side' | 'side' | 'back-side' | 'back';
export const VIEWS: readonly StudioView[] = ['front', 'front-side', 'side', 'back-side', 'back'];

export interface StudioLayer {
  id: string;
  name: string;
  visible: boolean;
  /** 0 to 1. */
  opacity: number;
  /** One per frame: its pixels, or null while empty. */
  cels: (Uint32Array | null)[];
}

export interface StudioAnimation {
  /** idle, walk, attack, pain, death, fire, reload… For an enemy, "walk-side" is the walk seen from the side (see animationName). */
  name: string;
  /** Frame numbers in the order they play. */
  frames: number[];
  /** Frames a second. */
  fps: number;
  loop: boolean;
}

export interface StudioDoc {
  name: string;
  kind: StudioKind;
  w: number;
  h: number;
  frameCount: number;
  layers: StudioLayer[];
  animations: StudioAnimation[];
  /** The project palette: colours the creator keeps at hand. */
  palette: string[];
}

export const STUDIO_LIMITS = { minSize: 4, maxSize: 512, maxFrames: 256, maxLayers: 16, maxAnimations: 40, fps: [1, 30] as const };
export const STUDIO_SIZES = [16, 32, 64, 128, 256] as const;

/** An animation's name for one view: "walk" (from the front) or "walk-side". */
export const animationName = (base: string, view: StudioView = 'front') => (view === 'front' ? base : `${base}-${view}`);

/** The animations each kind of sprite starts with: name, frames, frames a second, loops. */
export const SETS: Record<StudioKind, { name: string; frames: number; fps: number; loop: boolean; views: boolean }[]> = {
  sprite: [{ name: 'idle', frames: 1, fps: 8, loop: true, views: false }],
  enemy: [
    { name: 'idle', frames: 1, fps: 4, loop: true, views: true },
    { name: 'walk', frames: 4, fps: 8, loop: true, views: true },
    { name: 'attack', frames: 2, fps: 6, loop: false, views: true },
    { name: 'pain', frames: 1, fps: 6, loop: false, views: false },
    { name: 'death', frames: 4, fps: 8, loop: false, views: false },
  ],
  weapon: [
    { name: 'idle', frames: 1, fps: 4, loop: true, views: false },
    { name: 'fire', frames: 3, fps: 16, loop: false, views: false },
    { name: 'reload', frames: 4, fps: 6, loop: false, views: false },
  ],
};

let nextId = 1;
const uid = (p: string) => `${p}${Date.now().toString(36)}${(nextId++).toString(36)}`;

const clampSize = (n: number) => Math.max(STUDIO_LIMITS.minSize, Math.min(STUDIO_LIMITS.maxSize, Math.round(n)));

/**
 * A new picture. `views`: for an enemy, 'one' draws it from the front only, 'three' adds the
 * side and back (the other side is mirrored), 'eight' also the two diagonals (like the game's own
 * enemies). Its frames start empty; the animations of its kind are already laid out.
 */
export function newDoc(opts: { w?: number; h?: number; kind?: StudioKind; name?: string; views?: 'one' | 'three' | 'eight'; layers?: number } = {}): StudioDoc {
  const kind = opts.kind ?? 'sprite';
  const w = clampSize(opts.w ?? (kind === 'weapon' ? 128 : 64));
  const h = clampSize(opts.h ?? (kind === 'weapon' ? 96 : 64));
  const views: StudioView[] = opts.views === 'eight' ? [...VIEWS] : opts.views === 'three' ? ['front', 'side', 'back'] : ['front'];
  const animations: StudioAnimation[] = [];
  let n = 0;
  for (const s of SETS[kind])
    for (const v of s.views ? views : ['front' as const]) {
      animations.push({ name: animationName(s.name, v), frames: Array.from({ length: s.frames }, (_, i) => n + i), fps: s.fps, loop: s.loop });
      n += s.frames;
    }
  const layerCount = Math.max(1, Math.min(STUDIO_LIMITS.maxLayers, opts.layers ?? 3));
  const layers: StudioLayer[] = Array.from({ length: layerCount }, (_, i) => ({
    id: uid('layer'),
    name: `Layer ${i + 1}`,
    visible: true,
    opacity: 1,
    cels: Array.from({ length: n }, () => null),
  }));
  return { name: opts.name ?? 'My sprite', kind, w, h, frameCount: n, layers, animations, palette: [] };
}

/** A deep copy (pixels copied too). */
export function cloneDoc(d: StudioDoc): StudioDoc {
  return {
    ...d,
    layers: d.layers.map((l) => ({ ...l, cels: l.cels.map((c) => (c ? c.slice() : null)) })),
    animations: d.animations.map((a) => ({ ...a, frames: a.frames.slice() })),
    palette: d.palette.slice(),
  };
}

function check(d: StudioDoc, layer: number, frame: number): void {
  if (!Number.isInteger(layer) || layer < 0 || layer >= d.layers.length)
    throw new Error(`There is no layer ${layer}: the picture has ${d.layers.length} (counted from 0).`);
  if (!Number.isInteger(frame) || frame < 0 || frame >= d.frameCount)
    throw new Error(`There is no frame ${frame}: the picture has ${d.frameCount} (counted from 0).`);
}

/** The pixels of one layer in one frame, made if `make` and still empty. */
export function cel(d: StudioDoc, layer: number, frame: number, make: true): Uint32Array;
export function cel(d: StudioDoc, layer: number, frame: number, make?: boolean): Uint32Array | null;
export function cel(d: StudioDoc, layer: number, frame: number, make = false): Uint32Array | null {
  check(d, layer, frame);
  const l = d.layers[layer];
  if (!l.cels[frame] && make) l.cels[frame] = new Uint32Array(d.w * d.h);
  return l.cels[frame];
}

/** Set pixels (outside the picture they are skipped). `color` '' erases. Returns how many were inside. */
export function paint(d: StudioDoc, layer: number, frame: number, points: readonly Point[], color: string): number {
  const c = cel(d, layer, frame, true);
  const v = packColor(color);
  let n = 0;
  for (const [x, y] of points) {
    if (x < 0 || y < 0 || x >= d.w || y >= d.h) continue;
    c[y * d.w + x] = v;
    n++;
  }
  return n;
}

export const drawLine = (d: StudioDoc, layer: number, frame: number, x0: number, y0: number, x1: number, y1: number, color: string) =>
  paint(d, layer, frame, linePoints(x0, y0, x1, y1), color);
export const drawRect = (d: StudioDoc, layer: number, frame: number, x0: number, y0: number, x1: number, y1: number, color: string, filled = false) =>
  paint(d, layer, frame, rectPoints(x0, y0, x1, y1, filled), color);
export const drawEllipse = (d: StudioDoc, layer: number, frame: number, x0: number, y0: number, x1: number, y1: number, color: string, filled = false) =>
  paint(d, layer, frame, ellipsePoints(x0, y0, x1, y1, filled), color);
export function fillAt(d: StudioDoc, layer: number, frame: number, x: number, y: number, color: string): number {
  return floodFill(cel(d, layer, frame, true), d.w, d.h, Math.round(x), Math.round(y), packColor(color));
}

/** The colour at a pixel of one layer ('' when see-through). */
export function pixelAt(d: StudioDoc, layer: number, frame: number, x: number, y: number): number {
  const c = cel(d, layer, frame);
  return c && x >= 0 && y >= 0 && x < d.w && y < d.h ? c[y * d.w + x] : 0;
}

/** One frame with its visible layers drawn over each other, bottom layer first. */
export function flatten(d: StudioDoc, frame: number): Uint32Array {
  const out = new Uint32Array(d.w * d.h);
  for (const l of d.layers) {
    const c = l.cels[frame];
    if (!c || !l.visible || l.opacity <= 0) continue;
    for (let i = 0; i < out.length; i++) if (c[i] >>> 24) out[i] = blend(out[i], c[i], l.opacity);
  }
  return out;
}

/** Mirror one layer of a frame left to right (or every layer with layer = -1). */
export function mirror(d: StudioDoc, layer: number, frame: number, vertical = false): void {
  const layers = layer < 0 ? d.layers.map((_, i) => i) : [layer];
  for (const li of layers) {
    const c = cel(d, li, frame);
    if (!c) continue;
    const src = c.slice();
    for (let y = 0; y < d.h; y++) for (let x = 0; x < d.w; x++) c[y * d.w + x] = vertical ? src[(d.h - 1 - y) * d.w + x] : src[y * d.w + (d.w - 1 - x)];
  }
}

/** Move the pixels of a rectangle by (dx, dy); what is left behind becomes see-through. The whole layer when no rectangle is given. */
export function movePixels(d: StudioDoc, layer: number, frame: number, dx: number, dy: number, rect?: { x: number; y: number; w: number; h: number }): void {
  const c = cel(d, layer, frame);
  if (!c || (!dx && !dy)) return;
  const r = rect ?? { x: 0, y: 0, w: d.w, h: d.h };
  const src = c.slice();
  for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) if (x >= 0 && y >= 0 && x < d.w && y < d.h) c[y * d.w + x] = 0;
  for (let y = r.y; y < r.y + r.h; y++)
    for (let x = r.x; x < r.x + r.w; x++) {
      if (x < 0 || y < 0 || x >= d.w || y >= d.h) continue;
      const tx = x + dx;
      const ty = y + dy;
      if (tx >= 0 && ty >= 0 && tx < d.w && ty < d.h && src[y * d.w + x] >>> 24) c[ty * d.w + tx] = src[y * d.w + x];
    }
}

// ---------------------------------------------------------------- frames

/** Add a frame after `after` (at the end when absent), empty or a copy of frame `copyOf`. Returns its number. */
export function addFrame(d: StudioDoc, after?: number, copyOf?: number): number {
  if (d.frameCount >= STUDIO_LIMITS.maxFrames) throw new Error(`A picture can have up to ${STUDIO_LIMITS.maxFrames} frames.`);
  if (copyOf !== undefined) check(d, 0, copyOf);
  const at = after === undefined ? d.frameCount : Math.max(0, Math.min(d.frameCount, after + 1));
  for (const l of d.layers) l.cels.splice(at, 0, copyOf !== undefined && l.cels[copyOf] ? l.cels[copyOf]!.slice() : null);
  d.frameCount++;
  for (const a of d.animations) a.frames = a.frames.map((f) => (f >= at ? f + 1 : f));
  return at;
}

/** Remove a frame; animations stop using it. */
export function deleteFrame(d: StudioDoc, frame: number): void {
  check(d, 0, frame);
  if (d.frameCount <= 1) throw new Error('A picture needs at least one frame.');
  for (const l of d.layers) l.cels.splice(frame, 1);
  d.frameCount--;
  for (const a of d.animations) a.frames = a.frames.filter((f) => f !== frame).map((f) => (f > frame ? f - 1 : f));
}

/** Move a frame to another place; animations keep pointing at the same pictures. */
export function moveFrame(d: StudioDoc, from: number, to: number): void {
  check(d, 0, from);
  check(d, 0, to);
  if (from === to) return;
  for (const l of d.layers) {
    const [c] = l.cels.splice(from, 1);
    l.cels.splice(to, 0, c);
  }
  const map = (f: number) => {
    if (f === from) return to;
    if (from < to && f > from && f <= to) return f - 1;
    if (from > to && f >= to && f < from) return f + 1;
    return f;
  };
  for (const a of d.animations) a.frames = a.frames.map(map);
}

/** Copy every layer of frame `from` over frame `to`. */
export function copyFrame(d: StudioDoc, from: number, to: number): void {
  check(d, 0, from);
  check(d, 0, to);
  for (const l of d.layers) l.cels[to] = l.cels[from] ? l.cels[from]!.slice() : null;
}

/** Clear one layer of a frame (or every layer with layer = -1). */
export function clearFrame(d: StudioDoc, layer: number, frame: number): void {
  check(d, Math.max(0, layer), frame);
  for (const [i, l] of d.layers.entries()) if (layer < 0 || i === layer) l.cels[frame] = null;
}

// ---------------------------------------------------------------- layers

export function addLayer(d: StudioDoc, name?: string, at = d.layers.length): number {
  if (d.layers.length >= STUDIO_LIMITS.maxLayers) throw new Error(`A picture can have up to ${STUDIO_LIMITS.maxLayers} layers.`);
  const i = Math.max(0, Math.min(d.layers.length, at));
  d.layers.splice(i, 0, {
    id: uid('layer'),
    name: name ?? `Layer ${d.layers.length + 1}`,
    visible: true,
    opacity: 1,
    cels: Array.from({ length: d.frameCount }, () => null),
  });
  return i;
}

export function deleteLayer(d: StudioDoc, layer: number): void {
  check(d, layer, 0);
  if (d.layers.length <= 1) throw new Error('A picture needs at least one layer.');
  d.layers.splice(layer, 1);
}

export function setLayer(d: StudioDoc, layer: number, patch: Partial<Pick<StudioLayer, 'name' | 'visible' | 'opacity'>>): void {
  check(d, layer, 0);
  const l = d.layers[layer];
  if (patch.name !== undefined) l.name = String(patch.name).slice(0, 40) || l.name;
  if (patch.visible !== undefined) l.visible = !!patch.visible;
  if (patch.opacity !== undefined) l.opacity = Math.max(0, Math.min(1, Number(patch.opacity) || 0));
}

export function moveLayer(d: StudioDoc, from: number, to: number): void {
  check(d, from, 0);
  check(d, to, 0);
  const [l] = d.layers.splice(from, 1);
  d.layers.splice(to, 0, l);
}

/** Draw a layer onto the one below it (with its opacity) and remove it. */
export function mergeDown(d: StudioDoc, layer: number): void {
  check(d, layer, 0);
  if (layer === 0) throw new Error('The bottom layer has nothing under it to merge into.');
  const top = d.layers[layer];
  const below = d.layers[layer - 1];
  for (let f = 0; f < d.frameCount; f++) {
    const t = top.cels[f];
    if (!t || !top.visible) continue;
    const out = below.cels[f] ?? new Uint32Array(d.w * d.h);
    for (let i = 0; i < out.length; i++) if (t[i] >>> 24) out[i] = blend(out[i], t[i], top.opacity);
    below.cels[f] = out;
  }
  d.layers.splice(layer, 1);
}

// ---------------------------------------------------------------- animations

/** Make or change an animation. Frames must exist. */
export function setAnimation(d: StudioDoc, name: string, frames: readonly number[], opts: { fps?: number; loop?: boolean } = {}): StudioAnimation {
  const n = String(name).trim();
  if (!n) throw new Error('An animation needs a name (idle, walk, attack, pain, death, fire, reload…).');
  for (const f of frames) check(d, 0, f);
  let a = d.animations.find((x) => x.name === n);
  if (!a) {
    if (d.animations.length >= STUDIO_LIMITS.maxAnimations) throw new Error(`A picture can have up to ${STUDIO_LIMITS.maxAnimations} animations.`);
    a = { name: n, frames: [], fps: 8, loop: true };
    d.animations.push(a);
  }
  a.frames = frames.slice();
  if (opts.fps !== undefined) a.fps = Math.max(STUDIO_LIMITS.fps[0], Math.min(STUDIO_LIMITS.fps[1], Math.round(opts.fps)));
  if (opts.loop !== undefined) a.loop = !!opts.loop;
  return a;
}

export function deleteAnimation(d: StudioDoc, name: string): void {
  d.animations = d.animations.filter((a) => a.name !== name);
}

/** Whether a frame has anything drawn on any layer. */
export function frameUsed(d: StudioDoc, frame: number): boolean {
  return d.layers.some((l) => {
    const c = l.cels[frame];
    if (!c) return false;
    for (let i = 0; i < c.length; i++) if (c[i] >>> 24) return true;
    return false;
  });
}

/**
 * Change the picture's size. The drawing keeps its size: it stays centred left to right and
 * standing on the bottom edge (enemies keep their feet on the floor, weapons stay at the bottom
 * of the screen); what no longer fits is cut off.
 */
export function resizeDoc(d: StudioDoc, w: number, h: number): void {
  const nw = clampSize(w);
  const nh = clampSize(h);
  if (nw === d.w && nh === d.h) return;
  const ox = Math.floor((nw - d.w) / 2);
  const oy = nh - d.h;
  for (const l of d.layers)
    l.cels = l.cels.map((c) => {
      if (!c) return null;
      const out = new Uint32Array(nw * nh);
      for (let y = 0; y < d.h; y++)
        for (let x = 0; x < d.w; x++) {
          const tx = x + ox;
          const ty = y + oy;
          if (tx >= 0 && ty >= 0 && tx < nw && ty < nh) out[ty * nw + tx] = c[y * d.w + x];
        }
      return out;
    });
  d.w = nw;
  d.h = nh;
}

/** Roughly how many bytes the picture's pixels take (for limiting undo). */
export function docBytes(d: StudioDoc): number {
  let n = 0;
  for (const l of d.layers) for (const c of l.cels) if (c) n += c.byteLength;
  return n;
}
