/**
 * Cached level checks. Levels are immutable, so results are cached per level
 * object and only recomputed after an edit.
 */
import { textureExists } from '../assets/builtin';
import type { Level, Project } from '../project/types';
import { validateLevel, type Problem } from '../project/validate';

const cache = new WeakMap<Level, { problems: Problem[]; cells: Uint8Array }>();

function compute(level: Level): { problems: Problem[]; cells: Uint8Array } {
  let hit = cache.get(level);
  if (hit) return hit;
  const problems = validateLevel(level, textureExists);
  const cells = new Uint8Array(level.cells.length);
  for (const p of problems) if (p.severity !== 'info' && p.cells) for (const i of p.cells) cells[i] = 1;
  hit = { problems, cells };
  cache.set(level, hit);
  return hit;
}

export function levelProblems(level: Level): Problem[] {
  return compute(level).problems;
}

/** Cells to hatch on the map (warnings and errors only). */
export function problemCells(level: Level): Uint8Array {
  return compute(level).cells;
}

export function projectProblems(project: Project): Problem[] {
  return project.levels.flatMap((l) => levelProblems(l));
}
