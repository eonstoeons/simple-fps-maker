/**
 * The Stairs tool's drag (STAIR, owner's stairs spec S1), through the real shared tool input (map/toolInput.ts, which
 * the map and the 3D view's Build mode both use): the preview is exactly what letting go builds; two lanes wide, the
 * second lane goes to the side the drag leans to; stairs with no room for a player under the floor above are refused
 * in red, with the reason, and nothing is built; a wall the stairs go through is named in the preview.
 */
import { describe, expect, it } from 'vitest';
import { store, type EditorState } from './store';
import { ToolInput, type ToolKeys } from './map/toolInput';
import type { Ghost } from './map/render';
import { createLevel, createProject, DEFAULT_TEXTURES } from '../project/defaults';
import { addFloor, editFloor, setMapPlayerStart } from '../project/maps';
import { createRoom, updateCells } from '../project/ops';
import type { CellPos, Floor, Level } from '../project/types';

const inner = () => store as unknown as { state: EditorState };
(store as unknown as { syncArt: () => void }).syncArt = () => {};
const TEX = { wall: DEFAULT_TEXTURES.wall, floor: DEFAULT_TEXTURES.floor, ceiling: DEFAULT_TEXTURES.ceiling };
const NO_KEYS: ToolKeys = { shift: false, ctrl: false, alt: false };

function load(l: Level, options: Partial<EditorState['options']> = {}): void {
  const p = createProject('Stairs', l);
  inner().state = {
    ...inner().state,
    screen: 'editor',
    project: p,
    savedProject: p,
    levelId: l.id,
    floorId: l.floors[0].id,
    past: [],
    future: [],
    selection: { cells: [], things: [] },
    tool: 'stairs',
    options: { ...inner().state.options, stairsWidth: 1, stairsStep: 1, stairsDirection: 'auto', ...options },
  };
}
const level = (): Level => store.getState().project!.levels[0];

/** Press at a, drag to b, let go; what the preview showed last. */
function drag(a: CellPos, b: CellPos): { floor: Floor | null; ghost: Ghost | null } {
  let last: { floor: Floor | null; ghost: Ghost | null } = { floor: null, ghost: null };
  const ti = new ToolInput((floor, ghost) => {
    if (floor || ghost) last = { floor, ghost };
  });
  const floorId = store.getState().floorId!;
  const pt = (c: CellPos) => ({ floorId, mx: c.x + 0.5, my: c.y + 0.5, cell: c });
  ti.press(pt(a), 0, NO_KEYS);
  ti.move(pt(b), NO_KEYS);
  ti.release(true);
  return last;
}

/** A ground room (inside x 1..26, y 1..12), and the same on Floor 2 when `upper`. */
function rooms(upper: boolean): Level {
  let l = createLevel('t', 30, 16);
  if (upper) l = addFloor(l, 'top', 'Floor 2').level;
  l = editFloor(l, l.floors[0].id, (f) => createRoom(f, { x: 0, y: 0, w: 28, h: 14 }, TEX));
  if (upper) l = editFloor(l, l.floors[1].id, (f) => createRoom(f, { x: 0, y: 0, w: 28, h: 14 }, TEX));
  return setMapPlayerStart(l, l.floors[0].id, { x: 2, y: 2 }, 0);
}

const rowsOf = (f: Floor, xs: number[]) =>
  [...new Set(f.cells.flatMap((c, i) => (c.stairs && xs.includes(i % f.width) ? [Math.floor(i / f.width)] : [])))].sort();

describe('the Stairs tool drag (S1)', () => {
  it('two lanes: the second lane goes to the side the drag leans to (straight: south, as before); the preview is what is built', () => {
    for (const [endY, want] of [
      [6, [6, 7]],
      [7, [6, 7]],
      [5, [5, 6]],
    ] as const) {
      load(rooms(false), { stairsWidth: 2, stairsDirection: 'up' });
      const shown = drag({ x: 5, y: 6 }, { x: 10, y: endY });
      expect(rowsOf(level().floors[0], [5, 6, 7, 8, 9, 10]), `ended on y ${endY}`).toEqual(want);
      expect(shown.floor!.cells).toEqual(level().floors[0].cells);
    }
    // Along y, leaning west: lanes x 4 and 5.
    load(rooms(false), { stairsWidth: 2, stairsDirection: 'up' });
    drag({ x: 5, y: 3 }, { x: 4, y: 9 });
    const f = level().floors[0];
    expect([...new Set(f.cells.flatMap((c, i) => (c.stairs ? [i % f.width] : [])))].sort()).toEqual([4, 5]);
  });

  it('stairs that would leave no room for a player under Floor 2: red, with the reason, and nothing is built', () => {
    load(rooms(true), { stairsDirection: 'up' });
    const before = level();
    const shown = drag({ x: 4, y: 9 }, { x: 10, y: 9 });
    expect(shown.ghost?.tone).toBe('invalid');
    expect(shown.ghost?.label).toBe('Not enough headroom under Floor 2 at 8, 9: drag them on up to Floor 2 so they come up through it, or end them lower');
    expect(shown.ghost?.cells?.length).toBe(7);
    expect(level()).toBe(before);
    expect(store.getState().log.at(-1)?.message).toBe(
      'Nothing was built: not enough headroom under Floor 2 at 8, 9: drag them on up to Floor 2 so they come up through it, or end them lower.',
    );
  });

  it('stairs up to a platform under Floor 2 are built, their ceilings under its floor', () => {
    let l = rooms(true);
    l = editFloor(l, l.floors[0].id, (f) =>
      updateCells(
        f,
        [...Array(6)].map((_, k) => 6 * 30 + 20 + k),
        (c) => ({ ...c, floorHeight: 4, ceilingHeight: 10 }),
      ),
    );
    load(l);
    const shown = drag({ x: 10, y: 6 }, { x: 22, y: 6 });
    expect(shown.ghost?.tone).not.toBe('invalid');
    expect(shown.ghost?.label).toBe('4 steps up to the higher room (height 0 → 4)');
    const g = level().floors[0];
    for (const x of [16, 17, 18, 19]) expect(g.cells[6 * 30 + x].ceilingHeight).toBeLessThanOrEqual(10);
    expect(shown.floor!.cells).toEqual(g.cells);
  });

  it('the preview carries each stair at its height with its risers, and how long and wide they are (S2)', () => {
    let l = rooms(true);
    l = editFloor(l, l.floors[0].id, (f) =>
      updateCells(
        f,
        [...Array(6)].map((_, k) => 6 * 30 + 20 + k),
        (c) => ({ ...c, floorHeight: 4, ceilingHeight: 10 }),
      ),
    );
    load(l, { stairsWidth: 2 });
    const shown = drag({ x: 14, y: 6 }, { x: 21, y: 6 });
    expect(shown.ghost?.label).toBe('4 steps up to the higher room (height 0 → 4)');
    expect(shown.ghost?.detail).toBe('6 cells long, 2 wide · from 14, 6 to 19, 6');
    const steps = shown.ghost!.steps!;
    expect(steps.length).toBe(12);
    const lane = steps.filter((s) => s.y === 6);
    expect(lane.map((s) => s.top)).toEqual([0, 0, 1, 2, 3, 4]);
    // The riser of each climbing stair faces back down the stairs (west), from the stair before it.
    for (const s of lane.filter((q) => q.top > 0)) expect(s.risers).toContainEqual({ side: 180, bottom: s.top - 1 });
    // Its sides: the second lane beside it is as high (no riser there); the room's floor on the other side is lower.
    const third = lane.find((s) => s.x === 18)!;
    expect(third.risers.map((r) => r.side).sort()).toEqual([180, 270]);
  });

  it('a drag through a wall says so in the preview', () => {
    let l = createLevel('t', 30, 16);
    l = editFloor(l, l.floors[0].id, (f) => createRoom(createRoom(f, { x: 0, y: 0, w: 10, h: 10 }, TEX), { x: 9, y: 0, w: 10, h: 10 }, TEX));
    load(setMapPlayerStart(l, l.floors[0].id, { x: 2, y: 2 }, 0), { stairsDirection: 'up' });
    const shown = drag({ x: 5, y: 5 }, { x: 14, y: 5 });
    expect(shown.ghost?.label).toBe('10 steps up (height 0 → 10) · cuts through the wall at 9, 5');
  });
});
