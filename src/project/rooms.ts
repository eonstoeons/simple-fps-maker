/**
 * What "a room" is on a map: one shared answer for the editor (double-click, Select Room, dropping
 * a texture on a room) and window.sfm (selectRoom, applyRoomStyle, resetRoomTextures, replaceTexture).
 *
 * The map keeps no rooms of its own, only cells, so a room is read from their shape: the open floor
 * round a cell (stairs, water, holes, rugs, raised and sunken centres are all inside it), bounded by
 * walls, doors, windows and narrow openings. A corridor or a gap one or two cells wide between two
 * rooms is not part of either: it is an area of its own (a passage). An opening three or more cells
 * wide joins the two sides into one room. Small leftovers that lead nowhere and lie within two cells
 * of the room (a niche, the corner behind a pillar) belong to it. A space with no part three cells
 * across (a passage, a small room) is one area, as far as it goes.
 *
 * The meaning is settled here (surfaces.ts re-exports it; ops.ts too, for the editor's older
 * imports): change it here only, so the editor and the API keep agreeing. Leaf module: types only.
 */
import type { Cell, CellPos, Floor } from './types';

/** Open floor: a floor cell that is not a door or a window (doors and windows bound a room). */
const isOpen = (c: Cell | undefined): boolean => !!c && c.kind === 'floor' && !c.door && !c.window;

const cache = new WeakMap<Cell[], Int32Array>();

/** Each cell's area number (-1: not open floor). Kept per cells array (a change makes a new one). */
function areaLabels(floor: Floor): Int32Array {
  const known = cache.get(floor.cells);
  if (known && known.length === floor.cells.length) return known;
  const W = floor.width;
  const H = floor.height;
  const n = W * H;
  const cells = floor.cells;
  const open = new Uint8Array(n);
  for (let i = 0; i < n; i++) open[i] = isOpen(cells[i]) ? 1 : 0;
  const at = (x: number, y: number) => (x >= 0 && y >= 0 && x < W && y < H ? open[y * W + x] : 0);
  // A room's core: open cells whose eight neighbours are all open (a passage up to two wide has none).
  const core = new Uint8Array(n);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      if (!open[y * W + x]) continue;
      let all = 1;
      for (let dy = -1; dy <= 1 && all; dy++) for (let dx = -1; dx <= 1 && all; dx++) all = at(x + dx, y + dy);
      core[y * W + x] = all;
    }
  const label = new Int32Array(n).fill(-1);
  let next = 0;
  const stack: number[] = [];
  const flood = (start: number, ok: (i: number) => boolean, id: number, visit?: (i: number) => void) => {
    label[start] = id;
    stack.push(start);
    while (stack.length) {
      const i = stack.pop()!;
      visit?.(i);
      const x = i % W;
      const y = (i - x) / W;
      if (x > 0 && label[i - 1] === -1 && ok(i - 1)) ((label[i - 1] = id), stack.push(i - 1));
      if (x < W - 1 && label[i + 1] === -1 && ok(i + 1)) ((label[i + 1] = id), stack.push(i + 1));
      if (y > 0 && label[i - W] === -1 && ok(i - W)) ((label[i - W] = id), stack.push(i - W));
      if (y < H - 1 && label[i + W] === -1 && ok(i + W)) ((label[i + W] = id), stack.push(i + W));
    }
  };
  // 1. Each joined core is a room.
  for (let i = 0; i < n; i++) if (core[i] && label[i] === -1) flood(i, (j) => core[j] === 1, next++);
  // 2. A room reaches one cell past its core (back to its walls, round its corners).
  const grown = label.slice();
  for (let i = 0; i < n; i++) {
    if (!open[i] || core[i]) continue;
    const x = i % W;
    const y = (i - x) / W;
    for (let dy = -1; dy <= 1 && grown[i] === -1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= W || ny >= H || !core[ny * W + nx]) continue;
        grown[i] = label[ny * W + nx];
        break;
      }
  }
  label.set(grown);
  // 3. The open cells left are passages, or leftovers of the one room round them.
  const doorish = (i: number) => cells[i]?.kind === 'floor' && !isOpen(cells[i]);
  for (let i = 0; i < n; i++) {
    if (!open[i] || label[i] !== -1) continue;
    const id = next++;
    const part: number[] = [];
    flood(
      i,
      (j) => open[j] === 1 && label[j] === -1,
      id,
      (j) => part.push(j),
    );
    const touched = new Set<number>();
    let leads = false;
    let fringe = true;
    for (const j of part) {
      const x = j % W;
      const y = (j - x) / W;
      for (const [dx, dy] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const k = ny * W + nx;
        if (doorish(k)) leads = true;
        else if (open[k] && label[k] !== id) touched.add(label[k]);
      }
      // Every cell of a leftover is at most two cells from the room (a corner behind a pillar, a niche).
      let near = false;
      for (let dy = -2; dy <= 2 && !near; dy++)
        for (let dx = -2; dx <= 2 && !near; dx++) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
          const k = ny * W + nx;
          near = open[k] === 1 && label[k] !== id && label[k] !== -1;
        }
      if (!near) fringe = false;
    }
    if (touched.size === 1 && !leads && fringe) {
      const room = [...touched][0];
      for (const j of part) label[j] = room;
    }
  }
  cache.set(floor.cells, label);
  return label;
}

/**
 * The room round `pos`: the indices of its open floor cells, sorted (see the top of this file). A
 * door or window cell is just itself; a wall, empty space or a place off the map has no room ([]).
 */
export function roomArea(floor: Floor, pos: CellPos): number[] {
  if (pos.x < 0 || pos.y < 0 || pos.x >= floor.width || pos.y >= floor.height) return [];
  const i = pos.y * floor.width + pos.x;
  const c = floor.cells[i];
  if (!c || c.kind !== 'floor') return [];
  if (!isOpen(c)) return [i];
  const label = areaLabels(floor);
  const id = label[i];
  const out: number[] = [];
  for (let j = 0; j < label.length; j++) if (label[j] === id) out.push(j);
  return out;
}
