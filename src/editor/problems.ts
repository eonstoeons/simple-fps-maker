/**
 * Cached map checks. Maps are immutable, so results are cached per map
 * object and only recomputed after an edit.
 */
import { textureExists } from '../assets/builtin';
import type { Level, Project } from '../project/types';
import { validateLevel, type Problem } from '../project/validate';

interface Entry {
  problems: Problem[];
  /** Cells to hatch, per floor id (warnings and errors only). */
  cells: Map<string, Uint8Array>;
}

let cache = new WeakMap<Level, Entry>();

/** Forget every cached result (the project's own textures changed). */
export function resetProblems(): void {
  cache = new WeakMap();
}

function compute(level: Level): Entry {
  let hit = cache.get(level);
  if (hit) return hit;
  const problems = validateLevel(level, textureExists);
  const cells = new Map<string, Uint8Array>();
  for (const p of problems) {
    if (p.severity === 'info' || !p.cells || !p.floorId) continue;
    let set = cells.get(p.floorId);
    if (!set) cells.set(p.floorId, (set = new Uint8Array(level.width * level.height)));
    for (const i of p.cells) set[i] = 1;
  }
  hit = { problems, cells };
  cache.set(level, hit);
  return hit;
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
