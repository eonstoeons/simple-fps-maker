/**
 * The editor's side of changing built stairs (project/stairsEdit.ts): the staircase selected, what a change
 * would make (for the buttons and the 3D preview), and the change itself as one undo step that keeps the
 * stairs selected.
 */
import { changeStairs, type StairsChange, type StairsResult } from '../project/stairsEdit';
import { findStairs, floorStairs, type StairRun } from '../project/stairs';
import type { Level } from '../project/types';
import { stairsOptions } from './commands';
import { store } from './store';

/** The staircase selected on the floor being edited (all of its cells and nothing else), or null. */
export function selectedStairs(): { level: Level; f: number; run: StairRun } | null {
  const level = store.level;
  const floor = store.floor;
  const cells = store.getState().selection.cells;
  if (!level || !floor || !cells.length) return null;
  const { runs, of } = floorStairs(floor);
  const r = of[cells[0]];
  if (r === undefined || r < 0 || runs[r].cells.length !== cells.length || !cells.every((i) => of[i] === r)) return null;
  return { level, f: level.floors.indexOf(floor), run: runs[r] };
}

/** What the change would make of the selected stairs (null: no stairs selected). */
export function stairsPreview(change: StairsChange, on = selectedStairs()): StairsResult | null {
  return on ? changeStairs(on.level, on.f, on.run, change, stairsOptions().wall) : null;
}

/** Change the selected stairs: one undo step; they stay selected. Refused: nothing changes and it says why. */
export function editStairs(change: StairsChange): boolean {
  const on = selectedStairs();
  const r = stairsPreview(change, on);
  if (!on || !r) return false;
  if (!r.ok) {
    store.log('info', `The stairs did not change: ${r.why}`, true);
    return false;
  }
  const ok = store.editLevel(r.text, () => r.level);
  const floor = store.level?.floors[on.f];
  const run = ok && floor ? findStairs(floor, r.shape.foot) : null;
  if (run) store.setSelection({ cells: run.cells });
  return ok;
}
