/**
 * Cached map checks. Maps are immutable, so results are cached per map
 * object and only recomputed after an edit. The story checks also depend on
 * the project's story library (documents, dialogues…), so they are cached per
 * map and story; they are quick, as they never walk the map.
 */
import { textureExists } from '../assets/builtin';
import type { Story } from '../project/story';
import type { Level, Project } from '../project/types';
import { validateLevel, validateStory, type Problem, type Severity } from '../project/validate';
// The store imports this file too; the store is only read inside functions, never while the files load.
import { store } from './store';

interface Entry {
  problems: Problem[];
  /** Cells to hatch, per floor id (warnings and errors only). */
  cells: Map<string, Uint8Array>;
}

let cache = new WeakMap<Level, Problem[]>();
/** Everything for one map, with the map-check result and the story it was made from. */
const full = new WeakMap<Level, { base: Problem[]; story: Story | undefined; entry: Entry }>();

/** Forget every cached result (the project's own textures changed). */
export function resetProblems(): void {
  cache = new WeakMap();
}

const ORDER: Record<Severity, number> = { error: 0, warning: 1, info: 2 };

/** The story library of the project this map belongs to (the open one), if any. */
function storyOf(level: Level): Story | undefined {
  const p = store.getState().project;
  return p && p.levels.includes(level) ? p.story : undefined;
}

function compute(level: Level): Entry {
  let base = cache.get(level);
  if (!base) cache.set(level, (base = validateLevel(level, textureExists)));
  const story = storyOf(level);
  const hit = full.get(level);
  if (hit && hit.base === base && hit.story === story) return hit.entry;
  const problems = [...base, ...validateStory(level, story)].sort((a, b) => ORDER[a.severity] - ORDER[b.severity]);
  const cells = new Map<string, Uint8Array>();
  for (const p of problems) {
    if (p.severity === 'info' || !p.cells || !p.floorId) continue;
    let set = cells.get(p.floorId);
    if (!set) cells.set(p.floorId, (set = new Uint8Array(level.width * level.height)));
    for (const i of p.cells) set[i] = 1;
  }
  const entry: Entry = { problems, cells };
  full.set(level, { base, story, entry });
  return entry;
}

export function levelProblems(level: Level): Problem[] {
  return compute(level).problems;
}

const NONE = new Uint8Array(0);

/** Cells of one floor to hatch on the map (warnings and errors only). */
export function problemCells(level: Level, floorId: string): Uint8Array {
  return compute(level).cells.get(floorId) ?? NONE;
}

export function projectProblems(project: Project): Problem[] {
  return project.levels.flatMap((l) => levelProblems(l));
}
