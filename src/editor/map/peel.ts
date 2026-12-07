/**
 * The Eraser, one layer at a time, the same on the map and in the 3D view: what it takes from a cell, top
 * first, and the plain words the hover shows before the click.
 *
 *   1. the objects in the cell (the floor stays; never the player start);
 *   2. a wall: it opens up to floor like the floor beside it;
 *   3. a door (a doorway is left), a window (an opening), a lift (plain floor);
 *   4. stairs: the whole staircase flattens to the floor they start from;
 *   5. an opening that stairs from the floor below come up through: those stairs go, and it closes;
 *   6. floor over stairs from the floor below: it becomes the opening they come up through;
 *   7. bare floor: it becomes empty space, which is solid (the last layer: the hover says so).
 */
import { editFloor } from '../../project/maps';
import { paintCells, removeThings } from '../../project/ops';
import { eraseWithStairs, findStairs, stairsAt } from '../../project/stairs';
import { thingInfo } from '../../project/things';
import { OPEN, SKY, type Cell, type CellPos, type Floor, type Level } from '../../project/types';

export type PeelKind = 'objects' | 'wall' | 'door' | 'window' | 'lift' | 'stairs' | 'below' | 'over' | 'floor' | 'ceiling';

export interface Peel {
  kind: PeelKind;
  /** What the click takes, for the hover ("Erase: this door (leaves a doorway)"). */
  text: string;
  /** The undo step's name. */
  label: string;
  edit: (l: Level) => Level;
  /** The cells this layer takes in one go (a whole staircase), as indices on the floor it is on. */
  cells?: number[];
}

/** The last layer: bare floor to empty space. The hover warns with these words. */
export const PEEL_FLOOR_TEXT = 'Erase: removes this floor (it becomes solid)';

/**
 * The 3D view's words for the edge of the level: a face where open space meets empty space or the map's
 * border. It looks like a wall in the game, but nothing is built there to select or delete.
 */
export const EDGE_TEXT = 'Edge of the level: nothing here to delete';

/**
 * How the 3D view deletes (the Eraser, Select + Delete and the right-click menu all alike). The owner, build
 * 2892f05: in 3D a deleted wall was "replaced with another wall you can't delete". Empty space is drawn in 3D
 * as a wall the game's player cannot pass, so in 3D:
 *   - an outer wall (empty space or the map's border beside it) becomes empty space too: outside the level,
 *     as on the map; nothing new is built (the 3D view shows the edge of the level there, with a look of its
 *     own while building);
 *   - bare floor becomes empty space as on the map, in words that say what it looks like in 3D.
 * Everything else is as on the map.
 */
export type PeelView = 'map' | '3d';

const OUTER_WALL_TEXT = 'Erase: this outer wall (it becomes the edge of the level)';
const FLOOR_3D_TEXT = 'Erase: this floor (it becomes empty space, the edge of the level)';

/** A wall cell with empty space or the map's border beside it (not across a corner). */
export function isOuterWall(floor: Floor, at: CellPos): boolean {
  for (const q of [
    { x: at.x + 1, y: at.y },
    { x: at.x - 1, y: at.y },
    { x: at.x, y: at.y + 1 },
    { x: at.x, y: at.y - 1 },
  ])
    if (!inside(floor, q) || floor.cells[q.y * floor.width + q.x].kind === 'empty') return true;
  return false;
}

const inside = (f: Floor, p: CellPos) => p.x >= 0 && p.y >= 0 && p.x < f.width && p.y < f.height;

/** The open floor beside a cell (the one in front first): what a wall or a window opened up takes after. */
function openBeside(floor: Floor, at: CellPos, first: CellPos | null): Cell | null {
  for (const q of [first, { x: at.x + 1, y: at.y }, { x: at.x - 1, y: at.y }, { x: at.x, y: at.y + 1 }, { x: at.x, y: at.y - 1 }]) {
    if (!q || !inside(floor, q)) continue;
    const c = floor.cells[q.y * floor.width + q.x];
    if (c.kind === 'floor' && !c.door && !c.window && c.floor !== OPEN) return c;
  }
  return null;
}

/**
 * The layer the Eraser takes from cell `at` on floor f, or null when there is nothing to take (empty space).
 * `front`: the cell the wall was seen from (the 3D view), whose floor an opened wall takes after.
 * `brush`: the floor and ceiling textures an opened wall gets with no floor beside it.
 */
export function peelCell(
  level: Level,
  f: number,
  at: CellPos,
  brush: { floor: string; ceiling: string },
  front: CellPos | null = null,
  view: PeelView = 'map',
  objects = true,
): Peel | null {
  const floor = level.floors[f];
  if (!floor || !inside(floor, at)) return null;
  const i = at.y * floor.width + at.x;
  const c = floor.cells[i];
  const id = floor.id;
  const change = (patch: (c: Cell) => Cell) => (l: Level) => editFloor(l, id, (fl) => ({ ...fl, cells: fl.cells.map((x, j) => (j === i ? patch(x) : x)) }));
  const here = floor.things.filter((x) => x.type !== 'player_start' && Math.floor(x.x) === at.x && Math.floor(x.y) === at.y);
  if (objects && c.kind !== 'wall' && here.length) {
    const ids = here.map((x) => x.id);
    return {
      kind: 'objects',
      text: `Erase: ${here.length === 1 ? thingInfo(here[0].type).name : `${here.length} objects`}`,
      label: 'Erase objects',
      edit: (l) => editFloor(l, id, (fl) => removeThings(fl, ids)),
    };
  }
  const beside = openBeside(floor, at, front);
  const empty = (l: Level) => editFloor(l, id, (fl) => paintCells(fl, [at], { mode: 'erase' }));
  if (view === '3d' && c.kind === 'wall' && (!beside || isOuterWall(floor, at)))
    return { kind: 'wall', text: OUTER_WALL_TEXT, label: 'Erase wall', edit: empty };
  if (c.kind === 'wall')
    return {
      kind: 'wall',
      text: 'Erase: this wall (it opens up to floor)',
      label: 'Open up wall',
      edit: change((x) => ({
        ...x,
        kind: 'floor',
        door: null,
        floor: beside?.floor ?? brush.floor,
        ceiling: beside?.ceiling ?? brush.ceiling,
        floorHeight: beside?.floorHeight ?? 0,
        ceilingHeight: beside?.ceilingHeight ?? 8,
      })),
    };
  if (c.kind !== 'floor') return null;
  if (c.door) return { kind: 'door', text: 'Erase: this door (leaves a doorway)', label: 'Remove door', edit: change((x) => ({ ...x, door: null })) };
  if (c.window)
    return {
      kind: 'window',
      text: 'Erase: this window (leaves an opening)',
      label: 'Remove window',
      edit: change(({ window: _w, ...x }) => ({ ...x, floorHeight: beside?.floorHeight ?? x.floorHeight, ceilingHeight: beside?.ceilingHeight ?? x.ceilingHeight })),
    };
  if (c.lift) return { kind: 'lift', text: 'Erase: this lift (leaves plain floor)', label: 'Remove lift', edit: change(({ lift: _l, ...x }) => x) };
  const run = findStairs(floor, at);
  if (run)
    return {
      kind: 'stairs',
      text: 'Erase: these stairs (they flatten to floor)',
      label: 'Remove stairs',
      edit: (l) => eraseWithStairs(l, f, [at], []),
      cells: [...run.cells, ...run.over],
    };
  const under = f > 0 ? stairsAt(level, f, at).find((s) => s.floor === f - 1)?.run : undefined;
  if (under && c.floor === OPEN)
    return {
      kind: 'below',
      text: 'Erase: the stairs coming up here (the opening over them closes)',
      label: 'Remove stairs',
      edit: (l) => eraseWithStairs(l, f, [], [], [at]),
      cells: under.cells,
    };
  if (under)
    return {
      kind: 'over',
      text: 'Erase: the floor over the stairs below (it becomes their opening)',
      label: 'Open the floor over the stairs',
      edit: change(({ water: _w, ...x }) => ({ ...x, floor: OPEN })),
    };
  return { kind: 'floor', text: view === '3d' ? FLOOR_3D_TEXT : PEEL_FLOOR_TEXT, label: 'Erase', edit: empty };
}

/**
 * The 3D view: a ceiling pointed at (from below, or a room's roof from above) is deleted by itself, never the
 * floor under it: the room opens to the sky (or to the underside of what is built above). Null where there is
 * no ceiling of this floor's own to take (open to the sky already, or not a room).
 */
export function peelCeiling(level: Level, f: number, at: CellPos): Peel | null {
  const floor = level.floors[f];
  if (!floor || !inside(floor, at)) return null;
  const i = at.y * floor.width + at.x;
  const c = floor.cells[i];
  if (c.kind !== 'floor' || c.ceiling === SKY) return null;
  const id = floor.id;
  return {
    kind: 'ceiling',
    text: 'Erase: this ceiling (the room opens to the sky)',
    label: 'Remove ceiling',
    edit: (l) => editFloor(l, id, (fl) => ({ ...fl, cells: fl.cells.map((x, j) => (j === i ? { ...x, ceiling: SKY } : x)) })),
  };
}
