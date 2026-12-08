/**
 * The content lock of Pure Boomer Shooter maps, as one rule the editor asks before every change (store.addEditHoldRule:
 * map tools, the 3D view, Properties, paste, replace and restyle, undo and redo, and every sfm.* call).
 *
 * A locked map may be renamed, given a menu picture, moved, deleted, played, saved and exported. Its content changes
 * only by Regenerate (a whole new generated map, with a new seal from the generator). Anything else that would change
 * what is on it, or take its lock off, is refused with LOCK_NOTE. To edit by hand: Make an editable copy.
 */
import type { Level, Project } from '../types';
import { computeSeal, isLockedMap, sealsSeen } from './record';

export const LOCK_NOTE = 'this map is made by the generator and locked. Change its settings or press Regenerate (or make an editable copy).';
export const FORGED_NOTE = 'only the map generator can make a locked map. Use Generate a map → Pure Boomer Shooter Mode.';

const levelOf = (p: Project | null | undefined, id: string | undefined) => (p && id ? p.levels.find((l) => l.id === id) : undefined);

/** Seals already checked against their maps' content (a map object is checked once). */
const checked = new WeakMap<Level, string>();
function sealNow(l: Level): string {
  let s = checked.get(l);
  if (s === undefined) checked.set(l, (s = computeSeal(l)));
  return s;
}

/**
 * Why the change from `before` to `after` may not be made, or null. `after` null: a paint stroke is starting on map
 * `levelId`. Maps not locked before or after are never looked at (ordinary editing costs nothing).
 */
export function lockReason(before: Project, after: Project | null, levelId?: string): string | null {
  if (!after) return isLockedMap(levelOf(before, levelId)) ? LOCK_NOTE : null;
  if (after === before) return null;
  const was = new Map<string, Level>();
  for (const l of before.levels) {
    was.set(l.id, l);
    // The maps open now are trusted as they are (they came from the generator or a file).
    if (isLockedMap(l)) sealsSeen.add(l.generated!.seal);
  }
  for (const l of after.levels) {
    const old = was.get(l.id);
    if (old === l) continue;
    const lockedBefore = isLockedMap(old);
    if (!isLockedMap(l)) {
      if (lockedBefore) return LOCK_NOTE;
      continue;
    }
    const seal = l.generated!.seal;
    // Its content no longer matches its seal: it was edited (or the seal was rewritten with it).
    if (sealNow(l) !== seal) return lockedBefore ? LOCK_NOTE : FORGED_NOTE;
    // The same content (renamed, a new picture): fine.
    if (lockedBefore && old!.generated!.seal === seal) continue;
    // New content: only the generator's (Regenerate), a file's, or a copy of a map already open.
    if (!sealsSeen.has(seal)) return lockedBefore ? LOCK_NOTE : FORGED_NOTE;
  }
  return null;
}
