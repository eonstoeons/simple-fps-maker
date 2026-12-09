/**
 * The editor's side of changing built stairs (project/stairsEdit.ts): the staircase selected, what a change
 * would make (for the buttons and the 3D preview), and the change itself as one undo step that keeps the
 * stairs selected.
 */
import { changeStairs, stairsShape, type StairsChange, type StairsResult } from '../project/stairsEdit';
import type { MenuItem } from './components/ContextMenu';
import { findStairs, floorStairs, type StairRun } from '../project/stairs';
import type { Level } from '../project/types';
import { stairsOptions, strandedNote } from './commands';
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
  // Stairs stacked on these stay where they are; said when they are left with no way onto them.
  if (ok && floor) strandedNote(on.level.floors[on.f], floor, on.run.cells);
  const run = ok && floor ? findStairs(floor, r.shape.foot) : null;
  if (run) store.setSelection({ cells: run.cells });
  return ok;
}

/** The 3D view's right-click menu on stairs: turn them, make them wider or narrower, send them up (greyed out where they would not fit). */
export function stairsMenuItems(level: Level, f: number, run: StairRun): MenuItem[] {
  const shape = stairsShape(level, f, run);
  if (!shape) return [];
  const wall = stairsOptions().wall;
  const item = (label: string, c: StairsChange): MenuItem => ({
    label,
    disabled: !changeStairs(level, f, run, c, wall).ok,
    action: () => {
      store.setSelection({ cells: run.cells });
      editStairs(c);
    },
  });
  const above = level.floors[f + 1];
  const up = above ? changeStairs(level, f, run, { top: 'above' }, wall) : null;
  return [
    item('Turn stairs 90° left', { turn: -1 }),
    item('Turn stairs 90° right', { turn: 1 }),
    item('Make stairs wider', { width: shape.width + 1 }),
    item('Make stairs narrower', { width: shape.width - 1 }),
    ...(above && !(up?.ok && up.shape.top === shape.top) ? [item(`Stairs up to ${above.name}`, { top: 'above' })] : []),
  ];
}
