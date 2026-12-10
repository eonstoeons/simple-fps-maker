/**
 * The 3D view's opening camera and Reset view (owner, 2026-12-10): the map framed whole, centred on what is built, with
 * the ground floor as its foundation. The camera looks at the middle of the built area at the ground floor's level, from
 * the south and above at a useful angle, just far enough back that every built cell, from the ground floor to the top
 * of the highest floor, is on screen in the canvas as it really is (its shape, and the toolbar and help bands kept
 * clear). Only the view: the map, the game and exported games keep their coordinates (one origin everywhere: the map's
 * north-west corner, cell x → world x, cell y → world z, height steps × UNIT up).
 */

import { HEIGHT_STEPS_PER_WALL, type Level } from '../../project/types';
import { UNIT } from '../../runtime/mesh';
import { clampCamera, type ViewCamera } from './camera';
import { project } from './pick';

/** The canvas the camera is framed for, and the bands at its edges that toolbars or help cover (pixels). */
export interface FitView {
  w: number;
  h: number;
  /** Covered at the top (the view's toolbar and help). Default: 17% of the height. */
  top?: number;
  /** Covered at the bottom. Default: 4% of the height. */
  bottom?: number;
}

/** When there is no canvas to measure (scripts, tests): a wide window. */
export const DEFAULT_FIT_VIEW: FitView = { w: 1280, h: 720 };

/** What is built on every floor: its cells (x0..x1, y0..y1 inclusive), the ground floor's 0 and the top (height steps). */
export interface BuiltBox {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  /** The ground floor's 0: the floor at elevation 0, else the lowest floor. */
  ground: number;
  /** The top of the highest built floor's rooms. */
  top: number;
  /** Nothing is built: the box is the whole map. */
  empty: boolean;
}

export function builtBox(level: Level): BuiltBox {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  let top = -Infinity;
  for (const f of level.floors)
    for (let i = 0; i < f.cells.length; i++) {
      const c = f.cells[i];
      if (c.kind === 'empty') continue;
      const x = i % f.width;
      const y = (i - x) / f.width;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
      const roof = f.elevation + (c.kind === 'floor' ? Math.max(c.ceilingHeight, c.floorHeight + 1) : HEIGHT_STEPS_PER_WALL);
      if (roof > top) top = roof;
    }
  const els = level.floors.map((f) => f.elevation);
  const ground = els.includes(0) ? 0 : els.length ? Math.min(...els) : 0;
  if (x0 > x1)
    return {
      x0: 0,
      y0: 0,
      x1: Math.max(0, level.width - 1),
      y1: Math.max(0, level.height - 1),
      ground,
      top: ground + HEIGHT_STEPS_PER_WALL,
      empty: true,
    };
  return {
    x0,
    y0,
    x1,
    y1,
    ground,
    top: Math.max(top, ground + 1),
    empty: false,
  };
}

/** Looking down this much first (radians), steeper only when the camera may not go back far enough (the map's edge). */
const PITCHES = [-0.72, -0.86, -1.0, -1.15, -1.3];
/** Never further back than this (cells): a very big map shows its middle. */
export const FIT_MAX_DISTANCE = 140;

/**
 * The fitted camera for a map in a view this size. `margin` > 1 leaves a little more room (Reset view).
 */
export function fitCamera(level: Level, view: FitView = DEFAULT_FIT_VIEW, margin = 1): ViewCamera {
  const b = builtBox(level);
  const w = Math.max(1, view.w);
  const h = Math.max(1, view.h);
  const top = view.top ?? 0.17 * h;
  const bottom = view.bottom ?? 0.04 * h;
  const side = 0.04 * w;
  // The box's corners in world units (x, up, south), with a little room round it.
  const pad = 0.15 * (margin - 1) * Math.max(b.x1 - b.x0 + 1, b.y1 - b.y0 + 1);
  const xs = [b.x0 - pad, b.x1 + 1 + pad];
  const ys = [b.y0 - pad, b.y1 + 1 + pad];
  const zs = [b.ground * UNIT, b.top * UNIT];
  const corners: [number, number, number][] = [];
  for (const x of xs) for (const y of ys) for (const z of zs) corners.push([x, z, y]);
  const cx = (b.x0 + b.x1 + 1) / 2;
  const cy = (b.y0 + b.y1 + 1) / 2;
  const span = b.y1 - b.y0 + 1;
  const at = (pitch: number, d: number, shift: number): ViewCamera =>
    clampCamera(
      {
        x: cx,
        y: cy + shift + d * Math.cos(-pitch),
        z: b.ground + (d * Math.sin(-pitch)) / UNIT,
        yaw: (3 * Math.PI) / 2,
        pitch,
      },
      level,
    );
  const fits = (c: ViewCamera): boolean => {
    for (const p of corners) {
      const s = project(c, p, w, h);
      if (!s || s.x < side || s.x > w - side || s.y < top || s.y > h - bottom) return false;
    }
    return true;
  };
  // For each angle, and the look point a little north or south of the middle (to centre the picture, since the rooms
  // stand up from the ground floor), the nearest distance that shows it all; the nearest of those wins.
  for (const pitch of PITCHES) {
    let best: ViewCamera | null = null;
    let bestD = Infinity;
    for (let k = -4; k <= 4; k++) {
      const shift = (k / 8) * span * 0.5;
      for (let d = 2; d <= FIT_MAX_DISTANCE && d < bestD; d *= 1.04) {
        const c = at(pitch, d, shift);
        if (fits(c)) {
          best = c;
          bestD = d;
          break;
        }
      }
    }
    if (best) return best;
  }
  // Too big to show whole: its middle, from as far back as the camera goes.
  return at(PITCHES[0], FIT_MAX_DISTANCE, 0);
}
