/**
 * Player movement and collision, worked out on the space model so it matches
 * the editor's reachability check exactly: climb up to MAX_STEP_UP height
 * steps, drop down any distance (with gravity), and need PLAYER_HEIGHT of
 * room to fit. Positions are in map units (x, y) and height steps (z).
 */
import { MAX_STEP_UP, PLAYER_HEIGHT } from '../project/types';
import { columnIndex, type Space } from '../project/space';

export const PLAYER_RADIUS = 0.24;
/** Eye height above the feet, in height steps. */
export const EYE_HEIGHT = 5;
/** Default speeds, map cells per second (the creator sets them in Game settings, Player). */
export const WALK_SPEED = 4.4;
export const RUN_SPEED = 7.2;
/** Gravity in height steps per second². */
const GRAVITY = 160;
/** How high a jump lifts the feet, in height steps (a little more than one step-up). */
export const JUMP_HEIGHT = 3.2;
export const JUMP_SPEED = Math.sqrt(2 * GRAVITY * JUMP_HEIGHT);
/** The game's fixed time step, in seconds: movement, jumps and falls are worked out this often (the map check uses it too). */
export const PHYSICS_TICK = 1 / 60;
/** How close counts as touching. The probe covers columns floor(x - r) .. floor(x + r - MOVER_EPS) (nav.ts records the same cover). */
export const MOVER_EPS = 1e-4;
const EPS = MOVER_EPS;
/** How near (centre to centre) a walker of radius r comes to a solid body of radius bodyR before it bumps into it. */
export function bumpReach(r: number, bodyR: number): number {
  return r + bodyR;
}

/** What the Mover needs of anything that walks. */
export interface Moving {
  x: number;
  y: number;
  z: number;
  vz: number;
  onGround: boolean;
}

export interface PlayerState {
  x: number;
  y: number;
  /** Feet height, in height steps. */
  z: number;
  /** Vertical speed, height steps per second. */
  vz: number;
  yaw: number;
  pitch: number;
  onGround: boolean;
  /** Eye height that follows z smoothly, so stairs do not jolt the view. */
  eyeZ: number;
}

/** Something blocking part of a column from `bottom` upwards, like a closing door. */
export interface Blocker {
  column: number;
  /** Lowest edge of the blocker, in height steps. Space below it is free. */
  bottom: number;
  top: number;
}

export interface Probe {
  floor: number;
  ceil: number;
}

/** Something round that others cannot walk through: the player, a living enemy, a solid decoration. */
export interface Body {
  x: number;
  y: number;
  /** Feet height, in height steps. */
  z: number;
  /** Radius in map units. */
  r: number;
  /** Height in height steps. */
  h: number;
  solid: boolean;
  /** A player or a bot: an enemy keeps its whole body out of it (see full). */
  fighter?: boolean;
  /** An enemy's whole radius, when it walks narrower than that (a big one through a doorway); players still meet all of it. */
  full?: number;
}

/**
 * Moves walkers through the level. It reads the world only through probe() (the spans, the lifts' heights now and
 * the blockers) and the bodies only through bumps(). The map check's jump cache (nav.ts, jumpEdges) relies on that: it
 * keys a jump on exactly what probe() read. A new read of the world in jump, move, tryAxis or fall must be added to
 * that key too (jumpcache.test.ts catches a missed one).
 */
export class Mover {
  /** Where each lift's floor is now, by span (NaN for spans without a lift). Set by the game. */
  liftNow: Float64Array | null = null;
  constructor(
    private space: Space,
    private blockers: () => readonly Blocker[],
    private bodies: () => readonly Body[] = () => [],
  ) {}

  /**
   * Can the player stand with feet at height z centred on (x, y)? Returns the
   * floor and ceiling they would have there, or null when blocked.
   */
  probe(x: number, y: number, z: number, r = PLAYER_RADIUS): Probe | null {
    const s = this.space;
    const x0 = Math.floor(x - r);
    const x1 = Math.floor(x + r - EPS);
    const y0 = Math.floor(y - r);
    const y1 = Math.floor(y + r - EPS);
    let floor = -Infinity;
    let ceil = Infinity;
    const blockers = this.blockers();
    for (let cy = y0; cy <= y1; cy++)
      for (let cx = x0; cx <= x1; cx++) {
        const c = columnIndex(s, cx, cy);
        if (c < 0) return null;
        let best = -1;
        let bestB = 0;
        const end = s.first[c] + s.count[c];
        const lifts = this.liftNow;
        for (let k = s.first[c]; k < end; k++) {
          let b = s.bottom[k];
          // A lift's floor is wherever the lift is now.
          if (lifts && lifts[k] > b) b = lifts[k];
          if (b > z + MAX_STEP_UP + EPS) break;
          if (s.top[k] - Math.max(b, z) < PLAYER_HEIGHT - EPS) continue;
          best = k;
          bestB = b;
        }
        if (best < 0) return null;
        let top = s.top[best];
        for (const bl of blockers)
          if (bl.column === c && bl.top > bestB && bl.bottom < top) {
            if (bl.bottom <= Math.max(bestB, z) + EPS) return null;
            top = Math.min(top, bl.bottom);
          }
        floor = Math.max(floor, bestB);
        ceil = Math.min(ceil, top);
      }
    if (floor - z > MAX_STEP_UP + EPS) return null;
    if (ceil - Math.max(floor, z) < PLAYER_HEIGHT - EPS) return null;
    return { floor, ceil };
  }

  /**
   * Move by (dx, dy) map units, sliding along walls; then apply gravity for dt
   * seconds. `self` is the mover's own body (it does not bump into itself);
   * its radius is used instead of the player's. `climb`: wading, they can
   * step up this much more (hauling themselves out of the water).
   */
  move(p: Moving, dx: number, dy: number, dt: number, self: Body | null = null, climb = 0): boolean {
    const r = self?.r ?? PLAYER_RADIUS;
    const dist = Math.hypot(dx, dy);
    const steps = Math.max(1, Math.ceil(dist / 0.1));
    const sx = dx / steps;
    const sy = dy / steps;
    let moved = false;
    for (let i = 0; i < steps; i++) {
      if (sx && this.tryAxis(p, p.x + sx, p.y, r, self, climb)) moved = true;
      if (sy && this.tryAxis(p, p.x, p.y + sy, r, self, climb)) moved = true;
    }
    this.fall(p, dt, r);
    return moved;
  }

  /**
   * Swim: move by (dx, dy) like walking (climbing out where a ledge is low
   * enough), then up or down at p.vz with no gravity, staying between the
   * floor, the ceiling and `maxZ` (floating at the top of the water).
   */
  swim(p: Moving, dx: number, dy: number, dt: number, maxZ: number, self: Body | null = null): boolean {
    const r = self?.r ?? PLAYER_RADIUS;
    const dist = Math.hypot(dx, dy);
    const steps = Math.max(1, Math.ceil(dist / 0.1));
    let moved = false;
    for (let i = 0; i < steps; i++) {
      if (dx && this.tryAxis(p, p.x + dx / steps, p.y, r, self)) moved = true;
      if (dy && this.tryAxis(p, p.x, p.y + dy / steps, r, self)) moved = true;
    }
    const pr = this.probe(p.x, p.y, p.z, r);
    if (!pr) {
      p.vz = 0;
      return moved;
    }
    // Climbed out onto a ledge: walking again.
    if (p.z > maxZ + EPS && p.z <= pr.floor + EPS) {
      p.vz = 0;
      p.onGround = true;
      return moved;
    }
    p.z += p.vz * dt;
    if (p.z > maxZ) {
      p.z = maxZ;
      if (p.vz > 0) p.vz = 0;
    }
    if (p.z + PLAYER_HEIGHT > pr.ceil) {
      p.z = pr.ceil - PLAYER_HEIGHT;
      if (p.vz > 0) p.vz = 0;
    }
    if (p.z <= pr.floor) {
      p.z = pr.floor;
      if (p.vz < 0) p.vz = 0;
      p.onGround = true;
    } else p.onGround = false;
    return moved;
  }

  /** Would a body of radius r at (x, y, z) push into another body it is not already inside? */
  bumps(x: number, y: number, z: number, r: number, self: Body | null, fromX: number, fromY: number): boolean {
    for (const b of this.bodies()) {
      if (b === self || !b.solid) continue;
      if (b.z >= z + PLAYER_HEIGHT || b.z + b.h <= z) continue;
      const min = bumpReach(b.fighter && self?.full ? Math.max(r, self.full) : r, b.r);
      const d = Math.hypot(x - b.x, y - b.y);
      if (d < min && d < Math.hypot(fromX - b.x, fromY - b.y) - 1e-6) return true;
    }
    return false;
  }

  private tryAxis(p: Moving, nx: number, ny: number, r: number, self: Body | null, climb = 0): boolean {
    let pr = this.probe(nx, ny, p.z, r);
    if (!pr && climb > 0) pr = this.probe(nx, ny, p.z + climb, r);
    if (!pr) return false;
    if (this.bumps(nx, ny, Math.max(p.z, pr.floor), r, self, p.x, p.y)) return false;
    p.x = nx;
    p.y = ny;
    if (pr.floor > p.z) {
      p.z = pr.floor; // step up
      p.vz = Math.max(0, p.vz);
    }
    return true;
  }

  private fall(p: Moving, dt: number, r = PLAYER_RADIUS): void {
    const pr = this.probe(p.x, p.y, p.z, r);
    if (!pr) {
      // Squeezed (a door closing on us, or a stale position): stay put.
      p.vz = 0;
      return;
    }
    if (p.z > pr.floor + EPS || p.vz > 0) {
      p.vz -= GRAVITY * dt;
      p.z += p.vz * dt;
      if (p.z + PLAYER_HEIGHT > pr.ceil) {
        p.z = pr.ceil - PLAYER_HEIGHT;
        if (p.vz > 0) p.vz = 0;
      }
      if (p.z <= pr.floor) {
        p.z = pr.floor;
        p.vz = 0;
        p.onGround = true;
      } else p.onGround = false;
    } else {
      p.z = pr.floor;
      p.vz = 0;
      p.onGround = true;
    }
  }

  /** Jump, if standing on something. Returns whether the jump started. */
  jump(p: PlayerState): boolean {
    if (!p.onGround) return false;
    const pr = this.probe(p.x, p.y, p.z);
    if (!pr || pr.ceil - p.z < PLAYER_HEIGHT + 0.5) return false; // no room above
    p.vz = JUMP_SPEED;
    p.onGround = false;
    return true;
  }

  /** Smooth the eye height towards the feet height (stairs, drops). */
  settleEye(p: PlayerState, dt: number): void {
    const target = p.z + EYE_HEIGHT;
    // Follow drops and jumps at once; ease up steps so stairs feel smooth.
    if (target < p.eyeZ || !p.onGround) p.eyeZ = target;
    else p.eyeZ += (target - p.eyeZ) * (1 - Math.exp(-dt * 16));
    if (Math.abs(target - p.eyeZ) < 0.01) p.eyeZ = target;
  }
}
