/**
 * Build mode's maths: the ray under the pointer, what it meets (a floor, a wall, an object), and
 * snapping a spot and a turn. Pure, so it is tested on its own (pick.test.ts).
 *
 * World units are the renderer's: x east, y up (a height step is UNIT), z south (the map's y).
 * Map spots are (x, y) in cells, heights in height steps.
 */
import { SPAN_ROOF, bandAt, spanAt, type Space } from '../../project/space';
import { FLOOR_SPACING, OPEN, type CellPos, type Level } from '../../project/types';
import { UNIT } from '../../runtime/mesh';
import type { ViewCamera } from './camera';

export type Vec3 = [number, number, number];

export interface Ray {
  /** Where it starts (world units). */
  o: Vec3;
  /** Which way it goes (world units, length 1). */
  d: Vec3;
}

/** The renderer's field of view, up and down, for a picture this wide for its height (renderer.ts: 90° across on wide screens). */
export function fovY(aspect: number): number {
  return Math.min((100 * Math.PI) / 180, 2 * Math.atan(Math.tan(Math.PI / 4) / aspect));
}

/** The camera's eye (world units) and the three ways it faces: forward, right, up. */
export function basis(c: ViewCamera): { eye: Vec3; fwd: Vec3; right: Vec3; up: Vec3 } {
  const cp = Math.cos(c.pitch);
  const fwd: Vec3 = [Math.cos(c.yaw) * cp, Math.sin(c.pitch), Math.sin(c.yaw) * cp];
  // As the renderer's lookDir: right = normalize(up × back), up = back × right.
  let rx = -fwd[2];
  let rz = fwd[0];
  const rl = Math.hypot(rx, rz) || 1;
  rx /= rl;
  rz /= rl;
  const right: Vec3 = [rx, 0, rz];
  const up: Vec3 = [-fwd[1] * rz, fwd[0] * rz - fwd[2] * rx, fwd[1] * rx];
  return { eye: [c.x, c.z * UNIT, c.y], fwd, right, up };
}

/** The ray through a point of the picture (px, py from its top left, w × h its size). */
export function screenRay(c: ViewCamera, px: number, py: number, w: number, h: number): Ray {
  const { eye, fwd, right, up } = basis(c);
  const ty = Math.tan(fovY(w / h) / 2);
  const tx = ty * (w / h);
  const nx = ((px / w) * 2 - 1) * tx;
  const ny = (1 - (py / h) * 2) * ty;
  const d: Vec3 = [fwd[0] + right[0] * nx + up[0] * ny, fwd[1] + right[1] * nx + up[1] * ny, fwd[2] + right[2] * nx + up[2] * ny];
  const l = Math.hypot(d[0], d[1], d[2]);
  return { o: eye, d: [d[0] / l, d[1] / l, d[2] / l] };
}

/** Where a world point shows in the picture, or null behind the camera. */
export function project(c: ViewCamera, p: Vec3, w: number, h: number): { x: number; y: number; depth: number } | null {
  const { eye, fwd, right, up } = basis(c);
  const v = [p[0] - eye[0], p[1] - eye[1], p[2] - eye[2]];
  const z = v[0] * fwd[0] + v[1] * fwd[1] + v[2] * fwd[2];
  if (z < 0.04) return null;
  const ty = Math.tan(fovY(w / h) / 2);
  const tx = ty * (w / h);
  const nx = (v[0] * right[0] + v[1] * right[1] + v[2] * right[2]) / (z * tx);
  const ny = (v[0] * up[0] + v[1] * up[1] + v[2] * up[2]) / (z * ty);
  return { x: ((nx + 1) / 2) * w, y: ((1 - ny) / 2) * h, depth: z };
}

export const at = (r: Ray, t: number): Vec3 => [r.o[0] + r.d[0] * t, r.o[1] + r.d[1] * t, r.o[2] + r.d[2] * t];

// ---------------------------------------------------------------- what the ray meets

export interface SurfaceHit {
  /** A floor (or a roof) from above, a wall from the side, or a ceiling from below. */
  kind: 'floor' | 'wall' | 'ceiling';
  t: number;
  /** The spot, in cells. */
  x: number;
  y: number;
  /** Its height, in height steps. */
  z: number;
  /** The span of open space it is in or on (-1 for a wall). */
  span: number;
  /** A floor that is the top of a building (outdoor air above), not a floor inside it. */
  roof: boolean;
  /**
   * The edge of the level: the face the game draws where open space meets empty space (nothing built on
   * any floor) or the map's border. It looks like a wall, but there is nothing there to select or delete.
   */
  edge?: boolean;
}

/** How high the face the game draws between span s and empty space beside it goes (mesh.ts: one storey under the sky, none round a rooftop), or null. */
function edgeTop(space: Space, s: number): number | null {
  if (space.flags[s] & SPAN_ROOF) return null;
  return Number.isFinite(space.top[s]) ? space.top[s] : space.bottom[s] + FLOOR_SPACING;
}

/**
 * The first floor, wall or ceiling the ray meets, walking the map cell by cell. A column with nothing
 * built on any floor lets it through, but where the ray leaves open space for it (or for the map's
 * border) it meets the face the game draws there: the edge of the level (`edge`).
 */
export function pickSurface(space: Space, ray: Ray, maxT = 400): SurfaceHit | null {
  const { o, d } = ray;
  const W = space.width;
  const H = space.height;
  // Into the map's square, if it ever gets there.
  let t0 = 0;
  let t1 = maxT;
  for (const [p, v, max] of [
    [o[0], d[0], W],
    [o[2], d[2], H],
  ] as const) {
    if (Math.abs(v) < 1e-12) {
      if (p < 0 || p >= max) return null;
      continue;
    }
    let a = (0 - p) / v;
    let b = (max - p) / v;
    if (a > b) [a, b] = [b, a];
    t0 = Math.max(t0, a);
    t1 = Math.min(t1, b);
  }
  if (t0 > t1) return null;
  const start = at(ray, t0 + 1e-9);
  let cx = Math.min(W - 1, Math.max(0, Math.floor(start[0])));
  let cy = Math.min(H - 1, Math.max(0, Math.floor(start[2])));
  const sx = d[0] > 0 ? 1 : -1;
  const sy = d[2] > 0 ? 1 : -1;
  const dtx = Math.abs(d[0]) < 1e-12 ? Infinity : Math.abs(1 / d[0]);
  const dty = Math.abs(d[2]) < 1e-12 ? Infinity : Math.abs(1 / d[2]);
  let nextX = Math.abs(d[0]) < 1e-12 ? Infinity : ((sx > 0 ? cx + 1 : cx) - o[0]) / d[0];
  let nextY = Math.abs(d[2]) < 1e-12 ? Infinity : ((sy > 0 ? cy + 1 : cy) - o[2]) / d[2];
  let ta = t0;
  const startInside = t0 <= 0;
  for (let guard = 0; guard < W + H + 4; guard++) {
    const tb = Math.min(nextX, nextY, t1);
    const col = cy * W + cx;
    const hit = inColumn(space, ray, col, ta, tb, startInside && ta === t0);
    if (hit) return hit;
    if (tb >= t1 && t1 >= maxT) return null;
    // Where the ray goes next: off the map, or into empty space, is the edge of the level, where the game draws a face.
    const ax = tb >= t1 ? -1 : nextX < nextY ? cx + sx : cx;
    const ay = tb >= t1 ? -1 : nextX < nextY ? cy : cy + sy;
    const off = ax < 0 || ay < 0 || ax >= W || ay >= H;
    if (space.count[col] && (off || !space.count[ay * W + ax])) {
      const z = (ray.o[1] + ray.d[1] * tb) / UNIT;
      const s = spanAt(space, cx, cy, z);
      const top = s >= 0 ? edgeTop(space, s) : null;
      if (top !== null && z >= space.bottom[s] - 1e-6 && z < top) {
        const p = at(ray, tb);
        return { kind: 'wall', t: tb, x: p[0], y: p[2], z, span: -1, roof: false, edge: true };
      }
    }
    if (tb >= t1 || off) return null;
    if (nextX < nextY) {
      cx += sx;
      nextX += dtx;
    } else {
      cy += sy;
      nextY += dty;
    }
    ta = tb;
  }
  return null;
}

/** Along one column, from ta to tb: does the ray meet something? `fromInside`: it starts here (the camera may be in a wall: look past it). */
function inColumn(space: Space, ray: Ray, col: number, ta: number, tb: number, fromInside: boolean): SurfaceHit | null {
  const n = space.count[col];
  if (!n) return null;
  const s0 = space.first[col];
  const za = (ray.o[1] + ray.d[1] * ta) / UNIT;
  let s = -1;
  for (let i = s0; i < s0 + n; i++)
    if (space.bottom[i] <= za && za < space.top[i]) {
      s = i;
      break;
    }
  const hit = (kind: SurfaceHit['kind'], t: number, span: number): SurfaceHit => {
    const p = at(ray, t);
    return { kind, t, x: p[0], y: p[2], z: p[1] / UNIT, span, roof: span >= 0 && (space.flags[span] & SPAN_ROOF) !== 0 };
  };
  if (s < 0) return fromInside ? null : hit('wall', ta, -1);
  const zb = (ray.o[1] + ray.d[1] * tb) / UNIT;
  if (ray.d[1] < 0 && zb < space.bottom[s]) return hit('floor', Math.max(ta, (space.bottom[s] * UNIT - ray.o[1]) / ray.d[1]), s);
  if (ray.d[1] > 0 && Number.isFinite(space.top[s]) && zb > space.top[s]) return hit('ceiling', Math.max(ta, (space.top[s] * UNIT - ray.o[1]) / ray.d[1]), s);
  return null;
}

/**
 * What a tool would act on under the pointer: a floor (or a roof) from above, a wall's face (or the side
 * of a raised floor or a step), or a ceiling from below; on which storey, and in which cell.
 */
export interface FaceHit {
  face: 'floor' | 'wall' | 'ceiling';
  /** The storey it belongs to (index into the map's floors). */
  floor: number;
  /** The spot met: cells (with fractions) and height steps. */
  x: number;
  y: number;
  z: number;
  /** Its cell: for a wall's face, the wall's own cell. */
  cell: CellPos;
  /** A wall's face: the open cell in front of it (null at the map's edge), and the way from there to the wall (0 east, 90 south, 180 west, 270 north). */
  front: CellPos | null;
  toward: number | null;
  /** A wall's face: how high it goes (height steps), as seen from the cell in front. */
  bottom: number;
  top: number;
  /** A floor that is the top of a building (outdoor air above), not a floor inside it. */
  roof: boolean;
  t: number;
  /** The edge of the level (see SurfaceHit.edge): `cell` is the empty cell beyond it, or off the map. */
  edge?: boolean;
}

/**
 * The face the ray meets first, with its storey and cell (see FaceHit). `editing`: the storey being edited. A floor
 * level with that storey's own solid floor in the same cell (the top stair of stairs up to it, say, is one surface
 * with it) is that storey's floor, not the floor below's.
 */
export function pickFace(level: Level, space: Space, ray: Ray, maxT = 400, editing = -1): FaceHit | null {
  const hit = pickSurface(space, ray, maxT);
  // A door or a window in front of what the ray meets: pointed at like a wall's face (drawn closed).
  const gap = pickOpening(level, ray, hit ? hit.t : maxT);
  if (gap) return gap;
  if (!hit) return null;
  const inside = (x: number, y: number): CellPos => ({
    x: Math.min(space.width - 1, Math.max(0, Math.floor(x))),
    y: Math.min(space.height - 1, Math.max(0, Math.floor(y))),
  });
  if (hit.kind !== 'wall') {
    const top = Number.isFinite(space.top[hit.span]) ? space.top[hit.span] : space.bottom[hit.span] + 8;
    return {
      face: hit.kind,
      floor: hit.kind === 'floor' && flushWith(level, editing, inside(hit.x, hit.y), space.bottom[hit.span]) ? editing : space.floorOf[hit.span],
      x: hit.x,
      y: hit.y,
      z: hit.z,
      cell: inside(hit.x, hit.y),
      front: null,
      toward: null,
      bottom: space.bottom[hit.span],
      top,
      roof: hit.roof,
      t: hit.t,
    };
  }
  // A face lies on a cell's edge: the one the ray crossed (the nearer to a whole number).
  const d = ray.d;
  const ex = Math.abs(hit.x - Math.round(hit.x));
  const ey = Math.abs(hit.y - Math.round(hit.y));
  let cell: CellPos;
  let front: CellPos;
  let toward: number;
  if (ex <= ey) {
    const wx = d[0] > 0 ? Math.round(hit.x) : Math.round(hit.x) - 1;
    cell = { x: wx, y: Math.floor(hit.y) };
    front = { x: wx - (d[0] > 0 ? 1 : -1), y: cell.y };
    toward = d[0] > 0 ? 0 : 180;
  } else {
    const wy = d[2] > 0 ? Math.round(hit.y) : Math.round(hit.y) - 1;
    cell = { x: Math.floor(hit.x), y: wy };
    front = { x: cell.x, y: wy - (d[2] > 0 ? 1 : -1) };
    toward = d[2] > 0 ? 90 : 270;
  }
  const onMap = (c: CellPos) => c.x >= 0 && c.y >= 0 && c.x < space.width && c.y < space.height;
  // Its storey and height: the open space in front of it, where the ray came from.
  const s = onMap(front) ? spanAt(space, front.x, front.y, hit.z) : -1;
  const open = s >= 0 && hit.z >= space.bottom[s] - 1e-6 && hit.z < space.top[s];
  const band = bandAt(level, hit.z);
  const storey = open ? space.floorOf[s] : band;
  // Nothing built in the wall's cell on this storey (nor on the storey of the space in front): the edge of the
  // level too (as mesh.ts draws it), say under a wall on the floor above with nothing below it.
  const emptyOn = (f: number) => {
    const fl = level.floors[f];
    const k = fl?.cells[cell.y * fl.width + cell.x]?.kind;
    return k !== 'wall' && k !== 'floor';
  };
  const edge = !!hit.edge || !onMap(cell) || (emptyOn(band) && emptyOn(storey));
  return {
    face: 'wall',
    floor: storey,
    x: hit.x,
    y: hit.y,
    z: hit.z,
    cell: edge ? cell : inside(cell.x, cell.y),
    front: onMap(front) ? front : null,
    toward,
    bottom: open ? space.bottom[s] : Math.floor(hit.z),
    top: open ? ((hit.edge ? edgeTop(space, s) : null) ?? (Number.isFinite(space.top[s]) ? space.top[s] : space.bottom[s] + 8)) : Math.floor(hit.z) + 8,
    roof: false,
    t: hit.t,
    edge,
  };
}

/** Has storey `f` its own solid floor in `cell` at height `z` (one surface with what the space model gives another storey)? */
function flushWith(level: Level, f: number, cell: CellPos, z: number): boolean {
  const fl = level.floors[f];
  if (!fl || cell.x >= fl.width || cell.y >= fl.height) return false;
  const c = fl.cells[cell.y * fl.width + cell.x];
  if (c?.kind !== 'floor' || c.floor === OPEN) return false;
  return Math.abs(fl.elevation + (c.lift ? Math.min(c.floorHeight, c.lift.to) : c.floorHeight) - z) < 1e-6;
}

/**
 * The first door or window cell the ray goes into before `maxT` (they are open in the space model, but
 * drawn closed): its face on the edge it was entered by, from its floor up to its top.
 */
export function pickOpening(level: Level, ray: Ray, maxT: number): FaceHit | null {
  const { o, d } = ray;
  const sx = d[0] > 0 ? 1 : -1;
  const sy = d[2] > 0 ? 1 : -1;
  const tdx = d[0] !== 0 ? Math.abs(1 / d[0]) : Infinity;
  const tdy = d[2] !== 0 ? Math.abs(1 / d[2]) : Infinity;
  let cx = Math.floor(o[0]);
  let cy = Math.floor(o[2]);
  let tx = d[0] !== 0 ? (d[0] > 0 ? cx + 1 - o[0] : o[0] - cx) * tdx : Infinity;
  let ty = d[2] !== 0 ? (d[2] > 0 ? cy + 1 - o[2] : o[2] - cy) * tdy : Infinity;
  for (let i = 0; i < 1024; i++) {
    let t: number;
    let across: boolean;
    if (tx < ty) {
      t = tx;
      tx += tdx;
      cx += sx;
      across = true;
    } else {
      t = ty;
      ty += tdy;
      cy += sy;
      across = false;
    }
    if (!(t <= maxT)) return null;
    if (cx < 0 || cy < 0 || cx >= level.width || cy >= level.height) continue;
    const z = (o[1] + d[1] * t) / UNIT;
    for (let f = 0; f < level.floors.length; f++) {
      const floor = level.floors[f];
      const c = floor.cells[cy * floor.width + cx];
      if (!c || (!c.door && !c.window)) continue;
      const bottom = floor.elevation + c.floorHeight;
      const top = floor.elevation + c.ceilingHeight;
      if (z < bottom || z > top) continue;
      return {
        face: 'wall',
        floor: f,
        x: o[0] + d[0] * t,
        y: o[2] + d[2] * t,
        z,
        cell: { x: cx, y: cy },
        front: across ? { x: cx - sx, y: cy } : { x: cx, y: cy - sy },
        toward: across ? (sx > 0 ? 0 : 180) : sy > 0 ? 90 : 270,
        bottom,
        top,
        roof: false,
        t,
      };
    }
  }
  return null;
}

/** An object to point at: an upright cylinder (world units) round where it stands. */
export interface Pillar {
  x: number;
  /** The map's y (world z). */
  y: number;
  r: number;
  /** Bottom and top, world height. */
  y0: number;
  y1: number;
}

/** Where the ray first meets an upright cylinder, or null. */
export function rayPillar(ray: Ray, p: Pillar): number | null {
  const { o, d } = ray;
  const ox = o[0] - p.x;
  const oz = o[2] - p.y;
  const a = d[0] * d[0] + d[2] * d[2];
  let tIn = 0;
  let tOut = Infinity;
  if (a < 1e-12) {
    if (ox * ox + oz * oz > p.r * p.r) return null;
  } else {
    const b = ox * d[0] + oz * d[2];
    const c = ox * ox + oz * oz - p.r * p.r;
    const disc = b * b - a * c;
    if (disc < 0) return null;
    const q = Math.sqrt(disc);
    tIn = (-b - q) / a;
    tOut = (-b + q) / a;
  }
  // And between its bottom and top.
  if (Math.abs(d[1]) < 1e-12) {
    if (o[1] < p.y0 || o[1] > p.y1) return null;
  } else {
    let a0 = (p.y0 - o[1]) / d[1];
    let a1 = (p.y1 - o[1]) / d[1];
    if (a0 > a1) [a0, a1] = [a1, a0];
    tIn = Math.max(tIn, a0);
    tOut = Math.min(tOut, a1);
  }
  if (tOut < Math.max(tIn, 0)) return null;
  return Math.max(tIn, 0);
}

/** The nearest pillar the ray meets: its index and distance. */
export function pickPillar(ray: Ray, pillars: readonly Pillar[]): { index: number; t: number } | null {
  let best: { index: number; t: number } | null = null;
  pillars.forEach((p, index) => {
    const t = rayPillar(ray, p);
    if (t !== null && (!best || t < best.t)) best = { index, t };
  });
  return best;
}

// ---------------------------------------------------------------- snapping

/** A spot for an object: on the grid, the middle of its cell; free, where it is (to a hundredth of a cell). */
export function snapSpot(x: number, y: number, snap: boolean): { x: number; y: number } {
  if (snap) return { x: Math.floor(x) + 0.5, y: Math.floor(y) + 0.5 };
  const r = (v: number) => Math.round(v * 100) / 100;
  return { x: r(x), y: r(y) };
}

/** Degrees a turn key ([ or ]) turns: 45 on the grid, 5 free. */
export const TURN_SNAP = 45;
export const TURN_FREE = 5;

const deg = (a: number) => ((Math.round(a) % 360) + 360) % 360;

/** Turn by one step of the [ and ] keys (dir −1 or +1): to the next 45° on the grid, else 5°. */
export function turnStep(angle: number, dir: 1 | -1, snap: boolean): number {
  if (!snap) return deg(angle + dir * TURN_FREE);
  const k = angle / TURN_SNAP;
  const at45 = Math.abs(k - Math.round(k)) < 1e-6;
  return deg((dir > 0 ? (at45 ? Math.round(k) + 1 : Math.ceil(k)) : at45 ? Math.round(k) - 1 : Math.floor(k)) * TURN_SNAP);
}

/**
 * Turn with the mouse wheel. On the grid, a notch (about 100 of deltaY) is 45°, gathered in `carry`;
 * free, it turns smoothly, a degree for each 10 of deltaY (whole degrees, as objects keep them).
 */
export function wheelTurn(angle: number, deltaY: number, snap: boolean, carry: number): { angle: number; carry: number } {
  if (!snap) {
    const total = carry + deltaY / 10;
    const whole = Math.trunc(total);
    return { angle: deg(angle + whole), carry: total - whole };
  }
  let total = carry + deltaY;
  let a = angle;
  while (Math.abs(total) >= 50) {
    const dir = total > 0 ? 1 : -1;
    a = turnStep(a, dir, true);
    total -= dir * 100;
  }
  return { angle: a, carry: total };
}
