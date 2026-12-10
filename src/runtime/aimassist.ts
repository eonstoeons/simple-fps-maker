/**
 * Controller aim assist (Controller support spec, 2026-12-10). Pure, so it is tested without a screen.
 *
 * It only ever helps the player's own turning; it never turns the view by itself and never snaps:
 * - slowdown: turning slows as the crosshair comes near an enemy (more the nearer, up to a third at full strength);
 * - friction: a little more while the crosshair is on the enemy, so tracking it is easier;
 * - rotation (optional): while the player is moving or turning, the view follows part of a moving enemy's sideways
 *   motion (at most 60% of it at full strength, and never faster than 1 radian a second).
 * Targets are what the game says counts (enemies that are alive, in sight through walls and doors, near enough);
 * pickups, scenery, friendly people and animals are never offered.
 */

export interface AssistTarget {
  x: number;
  y: number;
  /** Feet height and height (cells). */
  z: number;
  h: number;
  /** Half its width (cells). */
  r: number;
  /** How it is moving (cells a second). */
  vx: number;
  vy: number;
}

export interface AssistView {
  x: number;
  y: number;
  /** Eye height (cells). */
  z: number;
  yaw: number;
  /** Up is positive. */
  pitch: number;
  /** How the player is moving (cells a second). */
  vx: number;
  vy: number;
}

export interface AssistOptions {
  /** 0..1 */
  strength: number;
  slowdown: boolean;
  friction: boolean;
  rotation: boolean;
}

/** Furthest an enemy can be and still be helped with (cells). */
export const ASSIST_RANGE = 24;
/** The helped area round an enemy, in its own widths (and never narrower than this many radians). */
const ZONE_WIDTHS = 2.5;
const ZONE_MIN = 0.045;
/** At full strength: turning slows by up to this much near an enemy, and this much more on it. */
const SLOWDOWN = 0.35;
const FRICTION = 0.25;
/** At full strength: the share of an enemy's sideways motion the view follows, and the fastest it follows. */
const FOLLOW = 0.6;
const FOLLOW_MAX = 1;

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

export interface AssistPick {
  index: number;
  /** How far off the crosshair, in radians (left/right, up/down). */
  yaw: number;
  pitch: number;
  /** 0 on the enemy's middle, 1 at the edge of its helped area. */
  q: number;
  dist: number;
}

/** The enemy whose helped area the crosshair is in, nearest the crosshair (null: none). */
export function pickAssistTarget(v: AssistView, targets: readonly AssistTarget[], range = ASSIST_RANGE): AssistPick | null {
  let best: AssistPick | null = null;
  targets.forEach((t, index) => {
    const dx = t.x - v.x;
    const dy = t.y - v.y;
    const dist = Math.hypot(dx, dy);
    if (dist < 0.05 || dist > range) return;
    const yaw = wrap(Math.atan2(dy, dx) - v.yaw);
    if (Math.abs(yaw) > Math.PI / 2) return;
    const pitch = Math.atan2(t.z + t.h * 0.55 - v.z, dist) - v.pitch;
    const zoneYaw = Math.max(ZONE_MIN, Math.atan2(t.r, dist) * ZONE_WIDTHS);
    const zonePitch = Math.max(ZONE_MIN, Math.atan2(t.h * 0.5, dist) * ZONE_WIDTHS * 0.8);
    const q = Math.hypot(yaw / zoneYaw, pitch / zonePitch);
    if (q >= 1) return;
    if (!best || q < best.q || (q === best.q && dist < best.dist)) best = { index, yaw, pitch, q, dist };
  });
  return best;
}

/** How much of the player's own turning goes through now (1: all of it), near or on an enemy. */
export function assistScale(pick: AssistPick | null, o: AssistOptions): number {
  if (!pick || o.strength <= 0) return 1;
  let cut = 0;
  if (o.slowdown) cut += SLOWDOWN * o.strength * (1 - pick.q);
  if (o.friction && pick.q < 0.4) cut += FRICTION * o.strength;
  return Math.max(0.35, 1 - cut);
}

/**
 * The extra turn (radians, left/right only) that follows a moving enemy this frame: only while the player is moving
 * or turning, only part of the enemy's sideways motion, never faster than FOLLOW_MAX a second.
 */
export function assistFollow(v: AssistView, t: AssistTarget | undefined, pick: AssistPick | null, o: AssistOptions, active: boolean, dt: number): number {
  if (!o.rotation || !active || !t || !pick || o.strength <= 0) return 0;
  const dx = t.x - v.x;
  const dy = t.y - v.y;
  const d2 = dx * dx + dy * dy;
  if (d2 < 0.01) return 0;
  // How fast the enemy's bearing turns, seen from the player (both moving).
  const rvx = t.vx - v.vx;
  const rvy = t.vy - v.vy;
  const omega = (dx * rvy - dy * rvx) / d2;
  const rate = Math.max(-FOLLOW_MAX, Math.min(FOLLOW_MAX, omega * FOLLOW * o.strength * (1 - pick.q * 0.5)));
  return rate * dt;
}
