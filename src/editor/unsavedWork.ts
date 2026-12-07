/**
 * Windows that hold the owner's work before it is saved to the project (a sprite sheet being set
 * up, an adjusted texture): closing one with changes asks first, and closing the browser tab warns
 * while any of them has some (App.tsx). The pixel art maker and the Animation studio have their own.
 */
import { useEffect, useState } from 'react';

const holding = new Set<() => boolean>();

/** Note a window's "has unsaved work" check; returns the call that takes it away again. */
export function holdUnsaved(check: () => boolean): () => void {
  holding.add(check);
  return () => {
    holding.delete(check);
  };
}

/** Does any open window hold work not saved to the project? */
export const windowsUnsaved = (): boolean => [...holding].some((check) => check());

/**
 * Closing a window that holds work: `request` closes it at once when nothing would be lost, and
 * otherwise sets `asking`, so the window shows the "Keep / Discard / Save" question (CloseQuestion).
 * Esc, a click outside and Cancel all go through `request`; while it asks, they keep asking.
 */
export function useCloseGuard(unsaved: boolean, close: () => void): { asking: boolean; request: () => void; keep: () => void } {
  const [asking, setAsking] = useState(false);
  useEffect(() => holdUnsaved(() => unsaved), [unsaved]);
  return {
    asking,
    request: () => (unsaved ? setAsking(true) : close()),
    keep: () => setAsking(false),
  };
}
