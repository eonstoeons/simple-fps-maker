/**
 * Lifts and elevators: floors that move between where they rest and the
 * other end of their travel. Neighbouring lift cells on one floor with the
 * same heights and settings move together as one platform.
 *
 * A lift goes when it is used (standing on it or in front of it), when
 * someone steps on it (if it is set to), or when a linked switch or button
 * calls it. It waits at the far end, then goes back. A lift that would
 * squeeze someone against the ceiling turns back instead (one a switch
 * holds up tries again after its wait).
 */
import { columnIndex, spanAt, type Space } from '../project/space';
import type { Cell, Level } from '../project/types';

export interface LiftCell {
  x: number;
  y: number;
  column: number;
  span: number;
}

export interface LiftState {
  /** Index in the game's list (stable for one map). */
  index: number;
  floor: number;
  cells: LiftCell[];
  /** Absolute heights (height steps): where it rests and the other end. */
  rest: number;
  to: number;
  low: number;
  high: number;
  /** Where its floor is now, and where it is going. */
  pos: number;
  target: number;
  /** Seconds left before it goes back from the far end. */
  wait: number;
  waitTime: number;
  speed: number;
  touch: boolean;
  /** Kept at the far end by a switch that is on. */
  held: boolean;
  floorTexture: string;
  wallTexture: string;
  light: number;
}

/** Seconds at least between tries of a lift kept from going up by someone in the way (or a switch holds up, after it turned back). */
const HELD_RETRY = 1;

const N4 = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
] as const;

const sameLift = (a: Cell, b: Cell): boolean =>
  !!a.lift &&
  !!b.lift &&
  b.kind === 'floor' &&
  a.floorHeight === b.floorHeight &&
  a.lift.to === b.lift.to &&
  a.lift.wait === b.lift.wait &&
  a.lift.speed === b.lift.speed &&
  !!a.lift.touch === !!b.lift.touch;

/** Every lift on a map, each a group of joined lift cells. */
export function collectLifts(level: Level, space: Space): LiftState[] {
  const out: LiftState[] = [];
  level.floors.forEach((floor, f) => {
    const seen = new Uint8Array(floor.cells.length);
    floor.cells.forEach((c, i) => {
      if (seen[i] || c.kind !== 'floor' || !c.lift) return;
      const cells: LiftCell[] = [];
      const stack = [i];
      seen[i] = 1;
      while (stack.length) {
        const k = stack.pop()!;
        const x = k % floor.width;
        const y = (k - x) / floor.width;
        const low = floor.elevation + Math.min(c.floorHeight, c.lift.to);
        const span = spanAt(space, x, y, low + 0.01);
        if (span >= 0 && !Number.isNaN(space.liftTop[span])) cells.push({ x, y, column: columnIndex(space, x, y), span });
        for (const [dx, dy] of N4) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= floor.width || ny >= floor.height) continue;
          const j = ny * floor.width + nx;
          if (seen[j] || !sameLift(c, floor.cells[j])) continue;
          seen[j] = 1;
          stack.push(j);
        }
      }
      if (!cells.length) return;
      const rest = floor.elevation + c.floorHeight;
      const to = floor.elevation + c.lift.to;
      out.push({
        index: out.length,
        floor: f,
        cells,
        rest,
        to,
        low: Math.min(rest, to),
        high: Math.max(rest, to),
        pos: rest,
        target: rest,
        wait: 0,
        waitTime: c.lift.wait,
        speed: c.lift.speed,
        touch: !!c.lift.touch,
        held: false,
        floorTexture: c.floor,
        wallTexture: c.wall,
        light: c.light / 100,
      });
    });
  });
  return out;
}

/** Send a lift to the far end (if it is resting or on its way back). Returns whether it started. */
export function callLift(l: LiftState): boolean {
  if (l.target === l.to && l.pos !== l.rest) {
    // Already there or on its way: wait the full time again.
    l.wait = l.waitTime;
    return false;
  }
  l.target = l.to;
  l.wait = l.waitTime;
  return true;
}

/**
 * Call a lift (a button, a switch, E, stepping on it), but only if it can get there: when it would go up and someone
 * would be squeezed on the way (`blocked`, as for stepLifts), it stays where it is, without starting or a sound.
 * A switch that holds it tries again by itself (see stepLifts). Returns whether it started.
 */
export function startLift(l: LiftState, blocked: (l: LiftState, next: number) => boolean): boolean {
  if (l.target !== l.to && l.to > l.pos && blocked(l, l.to)) return false;
  return callLift(l);
}

/** The lift whose cell this is on floor f, if any. */
export function liftAt(lifts: readonly LiftState[], f: number, x: number, y: number): LiftState | null {
  for (const l of lifts) if (l.floor === f && l.cells.some((c) => c.x === x && c.y === y)) return l;
  return null;
}

/**
 * Move every lift for dt seconds. `blocked(l, next)` says whether moving the
 * lift's floor up to `next` would squeeze someone; then it turns back.
 * Returns the lifts that started or stopped moving (for sounds).
 */
export function stepLifts(lifts: readonly LiftState[], dt: number, blocked: (l: LiftState, next: number) => boolean): LiftState[] {
  const changed: LiftState[] = [];
  for (const l of lifts) {
    if (l.pos === l.target) {
      // Waiting at the far end, then going back (unless a switch holds it there).
      if (l.pos !== l.rest && !l.held) {
        l.wait -= dt;
        if (l.wait <= 0) {
          // Going back up with someone in the way: it waits and tries again quietly, without starting (and sounding) each time.
          if (l.rest > l.pos && blocked(l, l.rest)) {
            l.wait = Math.max(l.waitTime, HELD_RETRY);
            continue;
          }
          l.target = l.rest;
          changed.push(l);
        }
      } else if (l.held && l.pos !== l.to) {
        // A switch holds it at the far end, but it turned back for someone in the way. It tries again after a pause,
        // and only once nobody would be squeezed at the far end (so it stays down while they are still there).
        l.wait -= dt;
        if (l.wait <= 0) {
          l.wait = Math.max(l.waitTime, HELD_RETRY);
          if (l.to > l.pos && blocked(l, l.to)) continue;
          l.target = l.to;
          changed.push(l);
        }
      }
      continue;
    }
    const dir = Math.sign(l.target - l.pos);
    let next = l.pos + dir * l.speed * dt;
    if ((dir > 0 && next > l.target) || (dir < 0 && next < l.target)) next = l.target;
    if (dir > 0 && blocked(l, next)) {
      // Someone is in the way above: go back the other way.
      l.target = l.target === l.rest ? l.to : l.rest;
      l.wait = l.waitTime;
      changed.push(l);
      continue;
    }
    l.pos = next;
    if (l.pos === l.target) changed.push(l);
  }
  return changed;
}
