/**
 * The cell under the mouse. Kept out of the main store because it changes on
 * every mouse move and only the status bar and the map canvas care.
 */
export interface Hover {
  x: number;
  y: number;
}

let hover: Hover | null = null;
const listeners = new Set<() => void>();

export const hoverStore = {
  get: (): Hover | null => hover,
  set(next: Hover | null): void {
    if (next === hover || (next && hover && next.x === hover.x && next.y === hover.y)) return;
    hover = next;
    for (const fn of listeners) fn();
  },
  subscribe(fn: () => void): () => void {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },
};
