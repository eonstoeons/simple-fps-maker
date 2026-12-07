/**
 * The 3D view's camera and the small decisions around it, kept free of the page and the graphics
 * card so they can be tested on their own (camera.test.ts).
 *
 * Units are the map's: x and y in cells (x east, y south), z the eye's height in height steps
 * (8 steps are one wall, as floor heights are). yaw: 0 looks east, π/2 south. pitch: up is +.
 */
import { findPlayerStart } from '../../project/maps';
import type { Floor, Level } from '../../project/types';
import { EYE_HEIGHT } from '../../runtime/player';
import { UNIT } from '../../runtime/mesh';
import type { Camera } from '../../runtime/renderer';

export interface ViewCamera {
  x: number;
  y: number;
  /** Eye height in height steps. */
  z: number;
  /** Radians: 0 east, π/2 south. */
  yaw: number;
  /** Radians: up is +, at most PITCH_LIMIT either way. */
  pitch: number;
}

/** The three views: the 2D map, the map with the 3D view beside it, the 3D view alone. */
export type ViewMode = 'map' | 'split' | '3d';
export const VIEW_MODES: readonly ViewMode[] = ['map', 'split', '3d'];

/** The next view for the shortcut: Map, Map + 3D, 3D, and round again. */
export const nextViewMode = (m: ViewMode): ViewMode => VIEW_MODES[(VIEW_MODES.indexOf(m) + 1) % VIEW_MODES.length];

export const isViewMode = (v: unknown): v is ViewMode => typeof v === 'string' && (VIEW_MODES as readonly string[]).includes(v);

export const PITCH_LIMIT = 1.5;
/** Cells a second, flying; Shift is this many times faster. */
export const FLY_SPEED = 5;
export const FAST = 3;
/** Radians a pixel of drag turns the view. */
export const LOOK_SPEED = 0.005;

const TAU = Math.PI * 2;
const wrap = (a: number) => ((a % TAU) + TAU) % TAU;
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/** Which flying keys are held. */
export interface FlyInput {
  forward?: boolean;
  back?: boolean;
  left?: boolean;
  right?: boolean;
  up?: boolean;
  down?: boolean;
  fast?: boolean;
}

/** The keys that fly the camera (while the pointer is over the 3D view, or it has focus). */
export const FLY_KEYS: Readonly<Record<string, keyof FlyInput>> = { w: 'forward', s: 'back', a: 'left', d: 'right', e: 'up', q: 'down' };

export const anyHeld = (k: FlyInput): boolean => !!(k.forward || k.back || k.left || k.right || k.up || k.down);

/** Where the camera may go: a little round the map, from below the lowest floor to well over the top. */
export interface Bounds {
  w: number;
  h: number;
  low: number;
  high: number;
}

export function boundsOf(level: Level): Bounds {
  const els = level.floors.map((f) => f.elevation);
  return { w: level.width, h: level.height, low: Math.min(0, ...els) - 40, high: Math.max(0, ...els) + 400 };
}

export function clampCamera(c: ViewCamera, b: Bounds): ViewCamera {
  const m = 16;
  return {
    x: clamp(c.x, -m, b.w + m),
    y: clamp(c.y, -m, b.h + m),
    z: clamp(c.z, b.low, b.high),
    yaw: wrap(c.yaw),
    pitch: clamp(c.pitch, -PITCH_LIMIT, PITCH_LIMIT),
  };
}

/** Move the camera for `dt` seconds of held keys: forward and back the way it looks, sideways level, Q and E straight down and up. */
export function flyStep(c: ViewCamera, k: FlyInput, dt: number): ViewCamera {
  const speed = FLY_SPEED * (k.fast ? FAST : 1) * dt;
  const f = (k.forward ? 1 : 0) - (k.back ? 1 : 0);
  const s = (k.right ? 1 : 0) - (k.left ? 1 : 0);
  const u = (k.up ? 1 : 0) - (k.down ? 1 : 0);
  const cp = Math.cos(c.pitch);
  return {
    ...c,
    x: c.x + (Math.cos(c.yaw) * cp * f - Math.sin(c.yaw) * s) * speed,
    y: c.y + (Math.sin(c.yaw) * cp * f + Math.cos(c.yaw) * s) * speed,
    z: c.z + (Math.sin(c.pitch) * f + u) * speed / UNIT,
  };
}

/** The mouse wheel: forward (wheel away) or back, about a cell a notch. */
export function wheelStep(c: ViewCamera, deltaY: number, fast = false): ViewCamera {
  const cells = clamp(-deltaY / 100, -5, 5) * (fast ? FAST : 1);
  return flyStep(c, { forward: true }, cells / FLY_SPEED);
}

/** Turn the view by a drag of (dx, dy) pixels: right turns right, up looks up. */
export function lookBy(c: ViewCamera, dx: number, dy: number): ViewCamera {
  return { ...c, yaw: wrap(c.yaw + dx * LOOK_SPEED), pitch: clamp(c.pitch - dy * LOOK_SPEED, -PITCH_LIMIT, PITCH_LIMIT) };
}

/** Eye height over a cell of a floor: on its floor, or, on a wall or empty space, where the floor's 0 is. */
export function eyeOver(floor: Floor, x: number, y: number): number {
  const c = floor.cells[Math.floor(y) * floor.width + Math.floor(x)];
  return floor.elevation + (c?.kind === 'floor' ? c.floorHeight : 0) + EYE_HEIGHT;
}

/** The camera standing at a map cell of a floor, at eye height, keeping the way it looks. */
export function cameraAtCell(floor: Floor, x: number, y: number, look: Pick<ViewCamera, 'yaw' | 'pitch'>): ViewCamera {
  return { x: x + 0.5, y: y + 0.5, z: eyeOver(floor, x, y), yaw: look.yaw, pitch: look.pitch };
}

/** Where the camera starts on a map: at the player start, looking the way the player will; else over the middle of the map, looking down. */
export function startCamera(level: Level): ViewCamera {
  const s = findPlayerStart(level);
  if (s) {
    const { floor, thing } = s;
    return { x: thing.x, y: thing.y, z: eyeOver(floor, thing.x, thing.y), yaw: wrap((thing.angle * Math.PI) / 180), pitch: 0 };
  }
  const f = level.floors[0];
  return { x: level.width / 2, y: level.height / 2 + Math.min(12, level.height / 2), z: (f?.elevation ?? 0) + 24, yaw: (3 * Math.PI) / 2, pitch: -0.6 };
}

/** The renderer's camera (world units: x, up, south). */
export function renderCamera(c: ViewCamera): Camera {
  return { eye: [c.x, c.z * UNIT, c.y], yaw: c.yaw, pitch: c.pitch };
}

/** In the units the API uses: degrees for the way it looks, rounded a little. */
export function cameraForApi(c: ViewCamera): { x: number; y: number; z: number; yaw: number; pitch: number } {
  const r = (v: number, k = 1000) => Math.round(v * k) / k;
  return { x: r(c.x), y: r(c.y), z: r(c.z), yaw: r((c.yaw * 180) / Math.PI, 10), pitch: r((c.pitch * 180) / Math.PI, 10) };
}

// ---------------------------------------------------------------- when to build the picture again

/** What the 3D view was last built from. Projects are never changed in place, so a new object means a change. */
export interface BuiltFrom {
  level: Level | null;
  /** The project's pictures list (a new picture, or one edited). */
  assets: unknown;
  /** Bumped when a picture the view uses finished loading. */
  pictures: number;
}

/**
 * Build again 'now' (another map, or the first time), 'soon' (this map or its pictures changed:
 * after a short wait, so a paint stroke is one build), or 'none' (a selection, the tool, the 2D view
 * or anything else that does not change what the 3D view shows).
 */
export function rebuildNeed(prev: BuiltFrom | null, next: BuiltFrom): 'now' | 'soon' | 'none' {
  if (!prev || prev.level?.id !== next.level?.id) return 'now';
  if (prev.level !== next.level || prev.assets !== next.assets || prev.pictures !== next.pictures) return 'soon';
  return 'none';
}

/** The same cells and floor heights: the walls, floors and ceilings need not be built again (only things changed, or the sky). */
export function sameCells(a: Level | null, b: Level | null): boolean {
  if (!a || !b) return a === b;
  return (
    a.width === b.width &&
    a.height === b.height &&
    a.floors.length === b.floors.length &&
    a.floors.every((f, i) => f.cells === b.floors[i].cells && f.elevation === b.floors[i].elevation)
  );
}

/** The wait before building again: about 200 ms, longer on a big map whose last build took long, so editing stays smooth. */
export function rebuildWait(lastBuildMs: number): number {
  return clamp(Math.round(lastBuildMs * 2), 200, 2000);
}

/**
 * When a wait for changes ends: `wait` after the last change, but never more than `maxWait` after
 * the first (a long paint stroke still shows as it goes).
 */
export function waitEnds(firstChange: number, lastChange: number, wait: number, maxWait = wait * 4): number {
  return Math.min(lastChange + wait, firstChange + maxWait);
}
