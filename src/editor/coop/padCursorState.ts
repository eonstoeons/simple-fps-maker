/**
 * PADC (owner, 2026-12-09: "in the controller editor mode make the dpad move a little virtual in app cursor"): whether
 * the controller's cursor is showing. While it is, the controller works the page through it (PadCursor.tsx) and the
 * 3D view's own controller reading (padView.ts) waits; when it goes, the controller builds at the crosshair again.
 * A module of its own so padView and PadCursor both read it without importing each other.
 */
let on = false;
const listeners = new Set<() => void>();

export const padCursorOn = (): boolean => on;

export function setPadCursor(v: boolean): void {
  if (on === v) return;
  on = v;
  for (const l of listeners) l();
}

export function onPadCursor(l: () => void): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}
