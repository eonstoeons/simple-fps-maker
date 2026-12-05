/**
 * High-level editor commands. The map tools, context menu, properties panel,
 * keyboard shortcuts and the automation API (window.sfm) all go through
 * these, so every path makes the same undoable change.
 */
import { SKY, type CellPos, type KeyColor, type Rect } from '../project/types';
import {
  cellAt,
  createCorridor,
  createRoom,
  createStairs,
  fillArea,
  indicesToPositions,
  paintCells,
  paintRoomWalls,
  placeDoor,
  removeDoor,
  removeThings,
  roomRegion,
  setHeights,
  setPlayerStart,
  shiftCeilings,
  shiftFloors,
  updateCells,
  updateThing,
  type FillLayer,
} from '../project/ops';
import { getTexture } from '../assets/builtin';
import { store } from './store';

const s = () => store.getState();
const texName = (id: string) => (id === SKY ? 'Open Sky' : (getTexture(id)?.name ?? id));

export function roomOptions() {
  const { brush, options } = s();
  return {
    wall: brush.wall,
    floor: brush.floor,
    ceiling: brush.ceiling,
    floorHeight: options.roomFloorHeight,
    ceilingHeight: options.roomFloorHeight + options.roomCeilingHeight,
  };
}

export function corridorOptions() {
  const { brush, options } = s();
  return {
    wall: brush.wall,
    floor: brush.floor,
    ceiling: brush.ceiling,
    width: options.corridorWidth,
    bend: options.corridorBend,
  };
}

export function stairsOptions() {
  const { brush, options } = s();
  return {
    width: options.stairsWidth,
    stepHeight: options.stairsStep,
    direction: options.stairsDirection,
    floor: brush.floor,
    ceiling: brush.ceiling,
    wall: brush.wall,
    step: brush.step,
  };
}

export function doorOptions() {
  const { brush, options } = s();
  return { texture: brush.door, key: options.doorKey === 'none' ? null : (options.doorKey as KeyColor) };
}

export const commands = {
  room(rect: Rect): boolean {
    return store.editLevel('Draw room', (l) => createRoom(l, rect, roomOptions()));
  },
  corridor(a: CellPos, b: CellPos): boolean {
    return store.editLevel('Draw corridor', (l) => createCorridor(l, a, b, corridorOptions()));
  },
  stairs(a: CellPos, b: CellPos): boolean {
    return store.editLevel('Build stairs', (l) => createStairs(l, a, b, stairsOptions()));
  },
  door(pos: CellPos): boolean {
    return store.editLevel('Place door', (l) => placeDoor(l, pos, doorOptions()));
  },
  removeDoor(pos: CellPos): boolean {
    return store.editLevel('Remove door', (l) => removeDoor(l, pos));
  },
  playerStart(pos: CellPos, angle?: number): boolean {
    return store.editLevel('Place player start', (l) => setPlayerStart(l, pos, angle));
  },
  fill(pos: CellPos, layer: FillLayer = s().options.fillLayer): boolean {
    const { brush } = s();
    const tex = layer === 'wall' ? brush.wall : layer === 'ceiling' ? brush.ceiling : brush.floor;
    return store.editLevel(`Fill ${layer}`, (l) => fillArea(l, pos, layer, tex, brush.ceiling));
  },
  /** What a texture dragged from the library does when dropped on a cell. */
  dropTexture(pos: CellPos, use: 'wall' | 'floor' | 'ceiling', texture: string): boolean {
    const level = store.level;
    const cell = level && cellAt(level, pos.x, pos.y);
    if (!cell) return false;
    if (use === 'wall') {
      store.setBrush({ wall: texture });
      return store.editLevel(`Paint walls ${texName(texture)}`, (l) => paintRoomWalls(l, pos, texture));
    }
    if (use === 'floor') {
      store.setBrush({ floor: texture });
      return store.editLevel(`Paint floor ${texName(texture)}`, (l) => fillArea(l, pos, 'floor', texture, s().brush.ceiling));
    }
    store.setBrush({ ceiling: texture });
    return store.editLevel(`Paint ceiling ${texName(texture)}`, (l) => fillArea(l, pos, 'ceiling', texture, texture));
  },
  /** Copy a cell's textures into the brushes. */
  pick(pos: CellPos): void {
    const level = store.level;
    const c = level && cellAt(level, pos.x, pos.y);
    if (!c || c.kind === 'empty') return;
    if (c.kind === 'wall') {
      store.setBrush({ wall: c.wall });
      store.log('info', `Picked wall texture: ${texName(c.wall)}.`, true);
      return;
    }
    store.setBrush({ floor: c.floor, ceiling: c.ceiling, ...(c.door ? { door: c.door.texture } : {}) });
    store.log('info', `Picked floor ${texName(c.floor)} and ceiling ${texName(c.ceiling)}.`, true);
  },
  selectRoom(pos: CellPos): void {
    const level = store.level;
    if (!level) return;
    const cells = roomRegion(level, pos);
    store.setSelection({ cells });
  },

  // --- selection edits
  eraseSelection(): boolean {
    const level = store.level;
    const { selection } = s();
    if (!level) return false;
    let changed = false;
    if (selection.cells.length)
      changed = store.editLevel('Erase', (l) => paintCells(l, indicesToPositions(l, selection.cells), { mode: 'erase' }));
    if (selection.things.length) changed = store.editLevel('Delete object', (l) => removeThings(l, selection.things)) || changed;
    store.clearSelection();
    return changed;
  },
  paintSelection(mode: 'wall' | 'floor' | 'ceiling'): boolean {
    const { selection, brush } = s();
    if (!selection.cells.length) return false;
    const paint =
      mode === 'wall'
        ? ({ mode, texture: brush.wall } as const)
        : mode === 'floor'
          ? ({ mode, texture: brush.floor, ceiling: brush.ceiling } as const)
          : ({ mode, texture: brush.ceiling } as const);
    return store.editLevel(`Make ${mode}`, (l) => paintCells(l, indicesToPositions(l, selection.cells), paint));
  },
  setSelectionTexture(slot: 'wall' | 'floor' | 'ceiling', texture: string): boolean {
    const { selection } = s();
    return store.editLevel(`Change ${slot} texture`, (l) =>
      updateCells(l, selection.cells, (c) => {
        if (c.kind === 'empty') return c;
        if (slot !== 'wall' && c.kind !== 'floor') return c;
        return { ...c, [slot]: texture };
      }),
    );
  },
  setSelectionHeights(h: { floorHeight?: number; ceilingHeight?: number }): boolean {
    const { selection } = s();
    return store.editLevel('Change height', (l) => setHeights(l, selection.cells, h));
  },
  shiftSelectionFloors(delta: number): boolean {
    const { selection } = s();
    return store.editLevel(delta > 0 ? 'Raise floor' : 'Lower floor', (l) => shiftFloors(l, selection.cells, delta));
  },
  shiftSelectionCeilings(delta: number): boolean {
    const { selection } = s();
    return store.editLevel(delta > 0 ? 'Raise ceiling' : 'Lower ceiling', (l) => shiftCeilings(l, selection.cells, delta));
  },
  setSelectionLight(light: number): boolean {
    const { selection } = s();
    const v = Math.max(0, Math.min(100, Math.round(light)));
    return store.editLevel('Change light', (l) => updateCells(l, selection.cells, (c) => (c.light === v ? c : { ...c, light: v })));
  },
  setSelectionDoor(door: { key: KeyColor | null; texture: string } | null): boolean {
    const { selection } = s();
    const level = store.level;
    if (!level) return false;
    if (door === null)
      return store.editLevel('Remove door', (l) => updateCells(l, selection.cells, (c) => (c.door ? { ...c, door: null } : c)));
    // Turning cells into doors goes through placeDoor so heights are set sensibly.
    return store.editLevel('Change door', (l) => {
      let out = l;
      for (const p of indicesToPositions(l, selection.cells)) {
        const c = cellAt(out, p.x, p.y)!;
        out = c.door ? updateCells(out, [p.y * out.width + p.x], (cc) => ({ ...cc, door: { ...door } })) : placeDoor(out, p, door);
      }
      return out;
    });
  },
  setThingAngle(id: string, angle: number): boolean {
    return store.editLevel('Turn player start', (l) => updateThing(l, id, { angle }));
  },
};
