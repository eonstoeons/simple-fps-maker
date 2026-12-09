/**
 * The 3D view's camera and the small decisions around it, kept free of the page and the graphics
 * card so they can be tested on their own (camera.test.ts).
 *
 * Units are the map's: x and y in cells (x east, y south), z the eye's height in height steps
 * (8 steps are one wall, as floor heights are). yaw: 0 looks east, π/2 south. pitch: up is +.
 */
import { HEIGHT_STEPS_PER_WALL, OPEN, type Floor, type Level } from '../../project/types';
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
/** Turning with the arrow keys, radians a second (90°); Shift is twice as fast. */
export const TURN_SPEED = Math.PI / 2;
export const TURN_FAST = 2;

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
  /** The arrow keys: turn left and right, look up and down. */
  turnLeft?: boolean;
  turnRight?: boolean;
  lookUp?: boolean;
  lookDown?: boolean;
  fast?: boolean;
}

/** The keys that fly the camera (while the pointer is over the 3D view, or it has focus): W A S D, E or Space up, Q down; the arrows turn it. */
export const FLY_KEYS: Readonly<Record<string, Exclude<keyof FlyInput, 'fast'>>> = {
  w: 'forward',
  s: 'back',
  a: 'left',
  d: 'right',
  e: 'up',
  ' ': 'up',
  q: 'down',
  arrowleft: 'turnLeft',
  arrowright: 'turnRight',
  arrowup: 'lookUp',
  arrowdown: 'lookDown',
};
/** The key for Reset view (over the 3D view). */
export const RESET_KEY = 'r';

export const anyHeld = (k: FlyInput): boolean =>
  !!(k.forward || k.back || k.left || k.right || k.up || k.down || k.turnLeft || k.turnRight || k.lookUp || k.lookDown);

/** Cells the camera may go past the map's edge. */
export const EDGE = 4;
/** Height steps the eye always keeps over the ground. */
export const CLEARANCE = 1;

/** Where the camera may go: over the map (and EDGE cells round it), from the lowest floor up to well over the top. */
export interface Bounds {
  w: number;
  h: number;
  /** The lowest floor's 0 (height steps). */
  low: number;
  high: number;
}

export function boundsOf(level: Level): Bounds {
  const els = level.floors.map((f) => f.elevation);
  const low = els.length ? Math.min(...els) : 0;
  return { w: level.width, h: level.height, low, high: Math.max(low, ...els) + 1600 };
}

/** The lowest floor's surface at a spot: its floor where it has floor, else its 0 (also round the map). The camera never goes under it. */
export function groundAt(level: Level, x: number, y: number): number {
  let lowest: Floor | undefined;
  for (const f of level.floors) if (!lowest || f.elevation < lowest.elevation) lowest = f;
  if (!lowest) return 0;
  const cx = Math.floor(x);
  const cy = Math.floor(y);
  if (cx < 0 || cy < 0 || cx >= lowest.width || cy >= lowest.height) return lowest.elevation;
  const c = lowest.cells[cy * lowest.width + cx];
  return lowest.elevation + (c?.kind === 'floor' ? c.floorHeight : 0);
}

/** Keep the camera over the map (EDGE cells round it at most), over the ground and under the top; the way it looks within limits. */
export function clampCamera(c: ViewCamera, level: Level): ViewCamera {
  const b = boundsOf(level);
  const x = clamp(Number.isFinite(c.x) ? c.x : b.w / 2, -EDGE, b.w + EDGE);
  const y = clamp(Number.isFinite(c.y) ? c.y : b.h / 2, -EDGE, b.h + EDGE);
  const z = clamp(Number.isFinite(c.z) ? c.z : b.high, groundAt(level, x, y) + CLEARANCE, b.high);
  return { x, y, z, yaw: wrap(Number.isFinite(c.yaw) ? c.yaw : 0), pitch: clamp(Number.isFinite(c.pitch) ? c.pitch : 0, -PITCH_LIMIT, PITCH_LIMIT) };
}

/** The camera is off the map's area (the map was made smaller, say), or lost: it goes back to the overview. */
export function outsideMap(c: ViewCamera, level: Level): boolean {
  const ok = (v: number, max: number) => Number.isFinite(v) && v >= -EDGE && v <= max + EDGE;
  return !ok(c.x, level.width) || !ok(c.y, level.height) || !Number.isFinite(c.z);
}

/** The camera to show: the overview the first time or when it is off the map, else kept out of the ground. */
export function settleCamera(c: ViewCamera | null, level: Level): ViewCamera {
  return !c || outsideMap(c, level) ? overviewCamera(level) : clampCamera(c, level);
}

/**
 * Reset view (and the first look at a map): high over the middle of what is built (the map's
 * middle on an empty map), looking down at it at an angle from the south, far enough back to see it all.
 */
export function overviewCamera(level: Level): ViewCamera {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const f of level.floors)
    for (let i = 0; i < f.cells.length; i++) {
      if (f.cells[i].kind === 'empty') continue;
      const x = i % f.width;
      const y = (i - x) / f.width;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
  if (x0 > x1) {
    x0 = 0;
    y0 = 0;
    x1 = level.width - 1;
    y1 = level.height - 1;
  }
  const cx = (x0 + x1 + 1) / 2;
  const cy = (y0 + y1 + 1) / 2;
  const pitch = -0.75;
  // Far enough back to see it all; a very big map shows its middle.
  const dist = clamp(0.75 * Math.max(x1 - x0 + 1, y1 - y0 + 1), 10, 120);
  const back = dist * Math.cos(pitch);
  return clampCamera({ x: cx, y: cy + back, z: groundAt(level, cx, cy) + (dist * Math.sin(-pitch)) / UNIT, yaw: (3 * Math.PI) / 2, pitch }, level);
}

/**
 * Each time the 3D view comes up (Map + 3D or 3D, from the map) and the first look at a map: over the middle of what is
 * built on floor f (the middle of its floor cells, or the floor cell nearest it when that is a wall or empty space),
 * a few walls above that floor and a little south, looking north at it and a little down, close enough that its rooms
 * fill the view (the owner: not far away or up in the sky). Under a floor above built there, it stays below that floor.
 * Null when the floor has no floor: the camera is as it was.
 */
export function groundCamera(level: Level, f: number): ViewCamera | null {
  const floor = level.floors[f];
  if (!floor) return null;
  const W = floor.width;
  const ground = (i: number) => floor.cells[i].kind === 'floor' && floor.cells[i].floor !== OPEN;
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (let i = 0; i < floor.cells.length; i++) {
    if (!ground(i)) continue;
    const x = i % W;
    const y = (i - x) / W;
    x0 = Math.min(x0, x);
    x1 = Math.max(x1, x);
    y0 = Math.min(y0, y);
    y1 = Math.max(y1, y);
  }
  if (x0 > x1) return null;
  let tx = (x0 + x1 + 1) / 2;
  let ty = (y0 + y1 + 1) / 2;
  let at = Math.floor(ty) * W + Math.floor(tx);
  if (!ground(at)) {
    let best = Infinity;
    for (let i = 0; i < floor.cells.length; i++) {
      if (!ground(i)) continue;
      const d = Math.hypot((i % W) + 0.5 - tx, Math.floor(i / W) + 0.5 - ty);
      if (d < best) {
        best = d;
        at = i;
      }
    }
    tx = (at % W) + 0.5;
    ty = Math.floor(at / W) + 0.5;
  }
  const base = floor.elevation + floor.cells[at].floorHeight;
  // A few walls up (more over a bigger area); under a floor above that is built over that spot or where the camera
  // would be, just under it (closer then, still looking a little down).
  const walls = clamp(Math.max(x1 - x0 + 1, y1 - y0 + 1) / 8, 2, 4);
  const built = (o: Floor, x: number, y: number) => {
    const c = x >= 0 && y >= 0 && x < o.width && y < o.height ? o.cells[Math.floor(y) * o.width + Math.floor(x)] : undefined;
    return !!c && c.kind !== 'empty';
  };
  let z = base + walls * HEIGHT_STEPS_PER_WALL;
  for (const o of level.floors)
    if (o.elevation > floor.elevation && o.elevation - 1 < z && (built(o, tx, ty) || built(o, tx, ty + walls * 1.75))) z = o.elevation - 1;
  z = Math.max(base + 2, z);
  const back = (z - base) * UNIT * 1.75;
  return clampCamera({ x: tx, y: ty + back, z, yaw: (3 * Math.PI) / 2, pitch: -Math.atan2((z - base) * UNIT, back) }, level);
}

/** Move the camera for `dt` seconds of held keys: forward and back the way it looks, sideways level, Q and E straight down and up; the arrows turn it. */
export function flyStep(c: ViewCamera, k: FlyInput, dt: number): ViewCamera {
  const turn = TURN_SPEED * (k.fast ? TURN_FAST : 1) * dt;
  const yaw = (k.turnRight ? 1 : 0) - (k.turnLeft ? 1 : 0);
  const look = (k.lookUp ? 1 : 0) - (k.lookDown ? 1 : 0);
  if (yaw || look) c = { ...c, yaw: wrap(c.yaw + yaw * turn), pitch: clamp(c.pitch + look * turn, -PITCH_LIMIT, PITCH_LIMIT) };
  const speed = FLY_SPEED * (k.fast ? FAST : 1) * dt;
  const f = (k.forward ? 1 : 0) - (k.back ? 1 : 0);
  const s = (k.right ? 1 : 0) - (k.left ? 1 : 0);
  const u = (k.up ? 1 : 0) - (k.down ? 1 : 0);
  const cp = Math.cos(c.pitch);
  return {
    ...c,
    x: c.x + (Math.cos(c.yaw) * cp * f - Math.sin(c.yaw) * s) * speed,
    y: c.y + (Math.sin(c.yaw) * cp * f + Math.cos(c.yaw) * s) * speed,
    z: c.z + ((Math.sin(c.pitch) * f + u) * speed) / UNIT,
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
