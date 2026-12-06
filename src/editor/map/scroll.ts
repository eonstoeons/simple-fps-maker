/**
 * The arithmetic behind the map's scroll bars, for one direction at a time.
 * Positions are screen pixels measured from the map's left (or top) edge, so
 * `pos` is how far the left edge of the view is from the left edge of the map.
 */

export interface ScrollRange {
  /** Where the view starts now. */
  pos: number;
  /** How far it can go each way: the map plus a quarter of a view of room around it, and always where the view is now. */
  min: number;
  max: number;
}

/** The range for a map `mapLen` pixels long, drawn at `offset` (the view's x or y), in a view `viewLen` long. */
export function scrollRange(mapLen: number, offset: number, viewLen: number): ScrollRange {
  const pos = 0 - offset;
  const pad = viewLen / 4;
  return { pos, min: Math.min(-pad, pos), max: Math.max(mapLen + pad, pos + viewLen) };
}

export interface Thumb {
  /** Start and length of the thumb in the track, in pixels. */
  start: number;
  size: number;
  /** False when everything is already in view. */
  scrollable: boolean;
  /** How many pixels of map one pixel of thumb movement scrolls. */
  perPixel: number;
}

/** The thumb for a range, in a track `trackLen` pixels long. The thumb is never shorter than `minSize`. */
export function thumbFor(r: ScrollRange, viewLen: number, trackLen: number, minSize = 32): Thumb {
  const total = r.max - r.min;
  if (trackLen <= 0 || total - viewLen < 1) return { start: 0, size: Math.max(0, trackLen), scrollable: false, perPixel: 0 };
  const size = Math.min(trackLen, Math.max(minSize, (viewLen / total) * trackLen));
  const room = trackLen - size;
  const start = room <= 0 ? 0 : (room * (r.pos - r.min)) / (total - viewLen);
  return { start, size, scrollable: room > 0, perPixel: room > 0 ? (total - viewLen) / room : 0 };
}

/** A new view position, kept inside the range. */
export function clampPos(pos: number, r: ScrollRange, viewLen: number): number {
  return Math.max(r.min, Math.min(r.max - viewLen, pos));
}
