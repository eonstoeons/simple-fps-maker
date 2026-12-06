/**
 * The editor's clipboard for parts of a map (Ctrl+C, Ctrl+X, Ctrl+V), and
 * whether a paste is waiting for a click. Kept out of the main store: it is
 * not part of the project and is not undone.
 */
import type { MapClip } from '../project/clip';

let clip: MapClip | null = null;
let pasting = false;
const listeners = new Set<() => void>();
const emit = () => {
  for (const fn of listeners) fn();
};

export const clipboard = {
  get: (): MapClip | null => clip,
  set(next: MapClip | null): void {
    clip = next;
    emit();
  },
  /** A paste follows the mouse until a click puts it down (or Esc). */
  get pasting(): boolean {
    return pasting && clip !== null;
  },
  setPasting(on: boolean): void {
    if (pasting === on) return;
    pasting = on;
    emit();
  },
  subscribe(fn: () => void): () => void {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },
};
