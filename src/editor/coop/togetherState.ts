/**
 * Build together's state that the rest of the editor reads (is it on?), apart from the session itself (session.ts),
 * so the 3D view can rest while it runs without loading it.
 */
import { useSyncExternalStore } from 'react';

let on = false;
let version = 0;
const listeners = new Set<() => void>();

export const togetherOn = (): boolean => on;

/** Build together started or ended (session.ts). */
export function setTogetherOn(v: boolean): void {
  if (on === v) return;
  on = v;
  bumpTogether();
}

/** Something Build together shows changed: draw it again. */
export function bumpTogether(): void {
  version++;
  for (const l of listeners) l();
}

export function subscribeTogether(l: () => void): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

/** Is Build together running (for React)? */
export function useTogetherOn(): boolean {
  return useSyncExternalStore(subscribeTogether, () => on);
}

/** Re-render on every Build together change; returns the change count. */
export function useTogetherVersion(): number {
  return useSyncExternalStore(subscribeTogether, () => version);
}
