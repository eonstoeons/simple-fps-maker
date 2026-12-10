/**
 * 3D to sprite: a model drawn from several directions and animation frames,
 * packed into sprite sheets.
 *
 * Directions: direction i of n is the camera at yaw i × 360 / n degrees,
 * going clockwise round the model seen from above, starting at its front:
 * for 8 directions, 0 front, 1 front-right, 2 right side (the model faces the
 * picture's right), 3 back-right, 4 back, 5 back-left, 6 left side, 7 front-left.
 *
 * That matches the game (src/runtime/enemies.ts viewOf, src/project/media.ts
 * pickViewAnimation): an enemy's sprite has five views, "front", "front-side",
 * "side", "back-side" and "back" (animations "walk", "walk-front-side",
 * "walk-side", …); side views are drawn facing right, and the game mirrors them
 * when the player sees the enemy's other (left) side. So directions 0 to 4 of 8
 * are the game's five views, and 5 to 7 are what the game makes by mirroring.
 * gameView() gives that mapping; toGameSheet() builds a sheet the game reads.
 */
import { SHEET_LIMITS, type SpriteSheet } from '../project/media';
import { boundsOver, renderModel, type RenderView } from './raster';
import type { ModelData, RGBAImage } from './types';

export interface DirectionFrame {
  /** 0 to directions - 1 (see the top of this file). */
  direction: number;
  /** The camera's yaw in degrees (0 = the model's front, 90 = its right side). */
  angle: number;
  /** The model's name for the animation, or "rest" for the rest pose. */
  animation: string;
  /** Animation number, or null for the rest pose. */
  anim: number | null;
  /** Frame number within the animation, from 0. */
  frame: number;
  /** Seconds into the animation. */
  time: number;
  image: RGBAImage;
}

export interface DirectionsOptions extends Omit<RenderView, 'width' | 'height' | 'yaw' | 'anim' | 'time' | 'loop'> {
  directions: 1 | 4 | 8 | 16;
  /** Frames per animation (default 1). The rest pose always has one. */
  frames?: number;
  /** Animation numbers (null: the rest pose); default 'all' (or the rest pose when the model has none). */
  animations?: (number | null)[] | 'all';
  /** Frame size in pixels: one number for square frames, or [width, height]. */
  size: number | [number, number];
  /** Frames spread over a looping animation without repeating its first pose (default true); false: from its first pose to its last. */
  loop?: boolean;
  /** Degrees added to every direction, for a model whose front doesn't face +Z. */
  turn?: number;
}

/**
 * Draw a model from 1, 4, 8 or 16 directions, for frames of its animations. All frames share
 * one framing (scale and position), worked out over every pose drawn unless `fit` is given.
 * Returned in order: animation, then direction, then frame.
 */
export function renderDirections(m: ModelData, textures: readonly (RGBAImage | null | undefined)[], opts: DirectionsOptions): DirectionFrame[] {
  const dirs = [1, 4, 8, 16].includes(opts.directions) ? opts.directions : 8;
  const [w, h] = typeof opts.size === 'number' ? [opts.size, opts.size] : opts.size;
  const frames = Math.max(1, Math.min(256, Math.round(opts.frames ?? 1)));
  const loop = opts.loop ?? true;
  const wanted = opts.animations === undefined || opts.animations === 'all' ? m.animations.map((_, i) => i) : opts.animations;
  const list = (wanted.length ? wanted : [null]).filter((a) => a === null || (Number.isInteger(a) && a >= 0 && a < m.animations.length));
  if (!list.length) list.push(null);
  const groups = list.map((anim) => {
    const a = anim === null ? null : m.animations[anim];
    const d = a?.duration ?? 0;
    const n = a && d > 0 ? frames : 1;
    const times = Array.from({ length: n }, (_, i) => (n === 1 ? 0 : loop ? (d * i) / n : (d * i) / (n - 1)));
    return { anim, name: a ? a.name : 'rest', times };
  });
  const fit =
    opts.fit ??
    boundsOver(
      m,
      groups.flatMap((g) => g.times.map((t) => [g.anim, t] as [number | null, number])),
    );
  // The view options without this function's own (its `loop` means something else to renderModel).
  const { directions: _d, frames: _f, animations: _a, size: _s, loop: _l, turn: _t, ...rest } = opts;
  void [_d, _f, _a, _s, _l, _t];
  const view: RenderView = { ...rest, width: w, height: h, fit, loop: false };
  const out: DirectionFrame[] = [];
  for (const g of groups)
    for (let dir = 0; dir < dirs; dir++) {
      const angle = (dir * 360) / dirs;
      g.times.forEach((time, frame) => {
        const image = renderModel(m, textures, { ...view, yaw: angle + (opts.turn ?? 0), anim: g.anim, time });
        out.push({ direction: dir, angle, animation: g.name, anim: g.anim, frame, time, image });
      });
    }
  return out;
}

export interface SheetImage {
  image: RGBAImage;
  /** Where each frame is: x, y, width, height. */
  rects: [number, number, number, number][];
  cols: number;
  rows: number;
  /** The grid's cell size (the largest frame). */
  frameW: number;
  frameH: number;
}

/** Pack frames onto one picture, `cols` to a row (default up to 8), left to right and top to bottom. */
export function toSheet(frames: readonly (RGBAImage | { image: RGBAImage })[], cols?: number): SheetImage {
  const imgs = frames.map((f) => ('image' in f ? f.image : f));
  const n = imgs.length;
  const frameW = Math.max(1, ...imgs.map((i) => i.width));
  const frameH = Math.max(1, ...imgs.map((i) => i.height));
  const c = Math.max(1, Math.min(n || 1, Math.round(cols ?? 8)));
  const rows = Math.max(1, Math.ceil(n / c));
  const W = c * frameW,
    H = rows * frameH;
  const data = new Uint8ClampedArray(W * H * 4);
  const rects: [number, number, number, number][] = [];
  imgs.forEach((img, k) => {
    const ox = (k % c) * frameW,
      oy = Math.floor(k / c) * frameH;
    for (let y = 0; y < img.height; y++) data.set(img.data.subarray(y * img.width * 4, (y + 1) * img.width * 4), ((oy + y) * W + ox) * 4);
    rects.push([ox, oy, img.width, img.height]);
  });
  return { image: { width: W, height: H, data }, rects, cols: c, rows, frameW, frameH };
}

/** The game's names for the sides of an enemy (the same as StudioView in src/studio/doc.ts). */
export type GameView = 'front' | 'front-side' | 'side' | 'back-side' | 'back';
const GAME_VIEWS: readonly GameView[] = ['front', 'front-side', 'side', 'back-side', 'back'];

/**
 * Which of the game's five enemy views direction `i` of `directions` is, and whether the game
 * shows it by mirroring another (true for the model's left side, directions past the back).
 * null: a direction between the game's views (the odd ones of 16).
 */
export function gameView(i: number, directions: number): { view: GameView; mirrored: boolean } | null {
  const angle = ((((i * 360) / directions) % 360) + 360) % 360;
  if (Math.abs(angle / 45 - Math.round(angle / 45)) > 1e-9) return null;
  const k = Math.round(angle / 45) % 8;
  return k <= 4 ? { view: GAME_VIEWS[k], mirrored: false } : { view: GAME_VIEWS[8 - k], mirrored: true };
}

/** A model animation's name as a short game animation name: "Armature|Walk Cycle" → "walk-cycle". */
function gameName(name: string): string {
  const s = (name === 'rest' ? 'idle' : (name.split('|').pop() ?? name))
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  // A view suffix (up to "-back-side") has to fit in the game's 24-letter names.
  return (s || 'idle').slice(0, 14);
}

/**
 * Frames from renderDirections as one sprite sheet in the game's format (docs/SPRITE_SHEETS.md):
 * only the views the game draws (it mirrors the other side itself), named "walk",
 * "walk-front-side", "walk-side", "walk-back-side", "walk-back". `names` renames the model's
 * animations (the game looks for idle, walk, attack, pain and death); `fps` sets their speed
 * (default 8); `loop` whether they repeat (default: all but attack, pain and death).
 */
export function toGameSheet(
  frames: readonly DirectionFrame[],
  opts: { names?: Record<string, string>; fps?: number | Record<string, number>; loop?: Record<string, boolean>; cols?: number } = {},
): { image: RGBAImage; sheet: SpriteSheet; warnings: string[] } {
  // How many directions were drawn, from any frame past the first direction (its angle is direction × 360 / n).
  const turned = frames.find((f) => f.direction > 0 && f.angle > 0);
  const dirs = turned ? Math.round((turned.direction * 360) / turned.angle) : 1;
  const groups = new Map<string, { base: string; frames: DirectionFrame[] }>();
  for (const f of frames) {
    const gv = dirs === 1 ? { view: 'front' as GameView, mirrored: false } : gameView(f.direction, dirs);
    if (!gv || gv.mirrored) continue;
    const base = gameName(opts.names?.[f.animation] ?? f.animation);
    const name = gv.view === 'front' ? base : `${base}-${gv.view}`;
    let g = groups.get(name);
    if (!g) groups.set(name, (g = { base, frames: [] }));
    g.frames.push(f);
  }
  const ordered: DirectionFrame[] = [];
  const animations: SpriteSheet['animations'] = [];
  for (const [name, g] of groups) {
    g.frames.sort((a, b) => a.frame - b.frame);
    const start = ordered.length;
    ordered.push(...g.frames);
    const fps = typeof opts.fps === 'number' ? opts.fps : (opts.fps?.[g.base] ?? 8);
    animations.push({
      name,
      frames: g.frames.map((_, i) => start + i),
      fps: Math.max(SHEET_LIMITS.fps[0], Math.min(SHEET_LIMITS.fps[1], Math.round(fps))),
      loop: opts.loop?.[g.base] ?? !/^(attack|pain|death|die|hit)/.test(g.base),
    });
  }
  const packed = toSheet(ordered, opts.cols ?? 8);
  const warnings: string[] = [];
  if (packed.image.width > SHEET_LIMITS.maxImage || packed.image.height > SHEET_LIMITS.maxImage)
    warnings.push(
      `The sheet is ${packed.image.width} × ${packed.image.height} pixels; the game takes up to ${SHEET_LIMITS.maxImage}. Use fewer frames or a smaller size.`,
    );
  if (packed.frameW > SHEET_LIMITS.maxFrame || packed.frameH > SHEET_LIMITS.maxFrame)
    warnings.push(`Frames can be up to ${SHEET_LIMITS.maxFrame} pixels across.`);
  if (ordered.length > SHEET_LIMITS.maxFrames) warnings.push(`The sheet has ${ordered.length} frames; the game takes up to ${SHEET_LIMITS.maxFrames}.`);
  if (animations.length > SHEET_LIMITS.maxAnimations)
    warnings.push(`The sheet has ${animations.length} animations; the game takes up to ${SHEET_LIMITS.maxAnimations}.`);
  return { image: packed.image, sheet: { frameW: packed.frameW, frameH: packed.frameH, animations }, warnings };
}
