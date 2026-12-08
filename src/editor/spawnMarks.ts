/**
 * SPWN-ED: the spawn points the map rings (render.ts): red for one the spawn check found unsafe (by thing id, with why),
 * amber for one "Fix spawn points" just moved. Kept up to date by spawnWatch.ts and the spawn buttons (spawnCheck.ts).
 * No imports, so the map drawing can read it.
 */
export const spawnMarks: { bad: Map<string, string>; moved: Set<string>; levelId: string | null } = { bad: new Map(), moved: new Set(), levelId: null };

const listeners = new Set<() => void>();

/** Replace the marks (and redraw the map). */
export function setSpawnMarks(levelId: string | null, bad: Map<string, string>, moved?: Set<string>): void {
  const same =
    spawnMarks.levelId === levelId &&
    spawnMarks.bad.size === bad.size &&
    [...bad].every(([k, v]) => spawnMarks.bad.get(k) === v) &&
    (!moved || (moved.size === spawnMarks.moved.size && [...moved].every((k) => spawnMarks.moved.has(k))));
  if (same) return;
  spawnMarks.levelId = levelId;
  spawnMarks.bad = bad;
  if (moved) spawnMarks.moved = moved;
  for (const f of listeners) f();
}

/** Listen for changes (the map canvas redraws). Returns the way to stop. */
export function onSpawnMarks(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
