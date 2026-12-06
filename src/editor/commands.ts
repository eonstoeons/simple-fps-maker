/**
 * High-level editor commands. The map tools, context menu, properties panel,
 * keyboard shortcuts and the automation API (window.sfm) all go through
 * these, so every path makes the same undoable change.
 */
import {
  LIFT_DEFAULTS,
  MIN_HEIGHT,
  OPEN,
  PLAYER_HEIGHT,
  SKY,
  type Cell,
  type CellPos,
  type HazardKind,
  type KeyColor,
  type Lift,
  type LightFx,
  type Rect,
  type ThingType,
} from '../project/types';
import { HAZARDS, HAZARD_TEXTURES } from '../project/powers';
import { patchWater, type WaterPatch } from '../project/water';
import { copyArea, pasteArea } from '../project/clip';
import { clipboard } from './clipboard';
import { isEnemy, isWallThing, thingInfo } from '../project/things';
import {
  cellAt,
  cellsEqual,
  createCorridor,
  createRoom,
  createStairs,
  fillArea,
  indicesToPositions,
  paintCells,
  paintRoomWalls,
  placeDoor,
  placeThing,
  removeDoor,
  placeWindow,
  removeWindow,
  removeThings,
  roomRegion,
  setThingProps,
  toggleLink,
  wallSides,
  setHeights,
  shiftCeilings,
  shiftFloors,
  updateCells,
  updateThing,
  type FillLayer,
} from '../project/ops';
import { getTexture } from '../assets/builtin';
import { findPlayerStart, setMapPlayerStart } from '../project/maps';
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

/** The floor above the one being edited, if any. */
export function floorAbove() {
  const level = store.level;
  const floor = store.floor;
  if (!level || !floor) return null;
  return level.floors[level.floors.indexOf(floor) + 1] ?? null;
}

export function stairsOptions() {
  const { brush, options } = s();
  const toNext = options.stairsDirection === 'next-floor';
  const above = toNext ? floorAbove() : null;
  const here = store.floor;
  return {
    width: options.stairsWidth,
    stepHeight: options.stairsStep,
    direction: options.stairsDirection === 'down' ? ('down' as const) : ('up' as const),
    floor: brush.floor,
    ceiling: brush.ceiling,
    wall: brush.wall,
    step: brush.step,
    targetHeight: above && here ? above.elevation - here.elevation : undefined,
  };
}

export function doorOptions() {
  const { brush, options } = s();
  return { texture: brush.door, key: options.doorKey === 'none' ? null : (options.doorKey as KeyColor) };
}

export const commands = {
  room(rect: Rect): boolean {
    return store.editFloor('Draw room', (l) => createRoom(l, rect, roomOptions()));
  },
  corridor(a: CellPos, b: CellPos): boolean {
    return store.editFloor('Draw corridor', (l) => createCorridor(l, a, b, corridorOptions()));
  },
  stairs(a: CellPos, b: CellPos): boolean {
    return store.editFloor('Build stairs', (l) => createStairs(l, a, b, stairsOptions()));
  },
  door(pos: CellPos): boolean {
    return store.editFloor('Place door', (l) => placeDoor(l, pos, doorOptions()));
  },
  /** Cut a window into the wall at pos (or fill a window there back in). */
  window(pos: CellPos): boolean {
    const floor = store.floor;
    const cell = floor && cellAt(floor, pos.x, pos.y);
    if (!floor || !cell) return false;
    if (cell.kind === 'floor' && cell.window) return store.editFloor('Fill in window', (l) => removeWindow(l, pos));
    const next = placeWindow(floor, pos, s().options.windowSize);
    if (typeof next === 'string') {
      store.log('info', next, true);
      return false;
    }
    return store.editFloor('Cut window', () => next);
  },
  removeDoor(pos: CellPos): boolean {
    return store.editFloor('Remove door', (l) => removeDoor(l, pos));
  },
  playerStart(pos: CellPos, angle?: number): boolean {
    const floor = store.floor;
    if (!floor) return false;
    return store.editLevel('Place player start', (l) => setMapPlayerStart(l, floor.id, pos, angle));
  },
  /**
   * Put an object on an open floor cell (one per cell; it replaces what is
   * there). Enemies start out facing the player start; switches and buttons
   * go on the wall beside the cell (`toward` picks which one).
   */
  placeThing(
    pos: CellPos,
    type: Exclude<ThingType, 'player_start'> = s().brush.thing,
    opts: { toward?: number; props?: Record<string, string | number | boolean> } = {},
  ): boolean {
    const floor = store.floor;
    const level = store.level;
    const cell = floor && cellAt(floor, pos.x, pos.y);
    if (!cell || !floor || !level) return false;
    if (cell.kind !== 'floor' || cell.floor === OPEN || cell.window) {
      store.log('info', 'Objects go on open floor: click inside a room.', true);
      return false;
    }
    if (type === 'decoration' && !opts.props?.art) {
      store.log('info', 'Pick one of your sprites in the Decorations tab first.', true);
      return false;
    }
    let angle = opts.toward ?? 0;
    if (isWallThing(type) && !wallSides(floor, pos).length) {
      store.log('info', `A ${thingInfo(type).name.toLowerCase()} goes on a wall: click a floor cell right next to one.`, true);
      return false;
    }
    if (isEnemy(type) && opts.toward === undefined) {
      const start = findPlayerStart(level);
      if (start) {
        const a = (Math.atan2(start.thing.y - (pos.y + 0.5), start.thing.x - (pos.x + 0.5)) * 180) / Math.PI;
        angle = Math.round(a / 45) * 45;
      }
    }
    return store.editFloor(`Place ${thingInfo(type).name.toLowerCase()}`, (l) => placeThing(l, type, pos, angle, undefined, opts.props));
  },
  /** Change an object's settings (difficulty, enemy numbers, switch options). undefined clears one. */
  setThingProps(id: string, patch: Record<string, string | number | boolean | undefined>, label = 'Change object'): boolean {
    return store.editFloor(label, (l) => setThingProps(l, id, patch));
  },
  /** Link a door or lift cell to a switch or button, or unlink it. */
  toggleLink(id: string, pos: CellPos): boolean {
    const floor = store.floor;
    const t = floor?.things.find((x) => x.id === id);
    const cell = floor && cellAt(floor, pos.x, pos.y);
    if (!t || !cell) return false;
    const linked = t.links?.some((l) => l.x === pos.x && l.y === pos.y);
    if (!linked && !cell.door && !cell.lift) {
      store.log(
        'info',
        'Only doors and lifts can be linked. Click a door or lift cell (make one with the Door tool, or Special, Lift in the cell settings).',
        true,
      );
      return false;
    }
    const what = cell.lift ? 'lift' : 'door';
    return store.editFloor(linked ? `Unlink ${what}` : `Link ${what}`, (l) => toggleLink(l, id, pos));
  },
  fill(pos: CellPos, layer: FillLayer = s().options.fillLayer): boolean {
    const { brush } = s();
    const tex = layer === 'wall' ? brush.wall : layer === 'ceiling' ? brush.ceiling : brush.floor;
    return store.editFloor(`Fill ${layer}`, (l) => fillArea(l, pos, layer, tex, brush.ceiling));
  },
  /** What a texture dragged from the library does when dropped on a cell. */
  dropTexture(pos: CellPos, use: 'wall' | 'floor' | 'ceiling', texture: string): boolean {
    const level = store.floor;
    const cell = level && cellAt(level, pos.x, pos.y);
    if (!cell) return false;
    if (use === 'wall') {
      store.setBrush({ wall: texture });
      return store.editFloor(`Paint walls ${texName(texture)}`, (l) => paintRoomWalls(l, pos, texture));
    }
    if (use === 'floor') {
      store.setBrush({ floor: texture });
      return store.editFloor(`Paint floor ${texName(texture)}`, (l) => fillArea(l, pos, 'floor', texture, s().brush.ceiling));
    }
    store.setBrush({ ceiling: texture });
    return store.editFloor(`Paint ceiling ${texName(texture)}`, (l) => fillArea(l, pos, 'ceiling', texture, texture));
  },
  /** Copy a cell's textures into the brushes. */
  pick(pos: CellPos): void {
    const level = store.floor;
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
    const level = store.floor;
    if (!level) return;
    const cells = roomRegion(level, pos);
    store.setSelection({ cells });
  },

  // --- selection edits
  /** Copy the selected cells and objects (Ctrl+C). */
  copySelection(): boolean {
    const floor = store.floor;
    const { selection } = s();
    if (!floor) return false;
    const clip = copyArea(floor, selection.cells, selection.things);
    if (!clip) {
      store.log('info', 'Select part of the map first (Select tool, V), then copy it.', true);
      return false;
    }
    clipboard.set(clip);
    const n = clip.cells.filter(Boolean).length;
    store.log(
      'success',
      `Copied ${n} cell${n === 1 ? '' : 's'}${clip.things.length ? ` and ${clip.things.length} object${clip.things.length === 1 ? '' : 's'}` : ''}. Ctrl+V pastes.`,
      true,
    );
    return true;
  },
  /** Copy the selection, then erase it (Ctrl+X). */
  cutSelection(): boolean {
    if (!commands.copySelection()) return false;
    const { selection } = s();
    const floor = store.floor!;
    const W = floor.width;
    // Objects standing in cut cells go too.
    const inCells = floor.things.filter((t) => t.type !== 'player_start' && selection.cells.includes(Math.floor(t.y) * W + Math.floor(t.x))).map((t) => t.id);
    store.setSelection({ cells: selection.cells, things: [...new Set([...selection.things, ...inCells])] });
    return commands.eraseSelection();
  },
  /** Start a paste: the copied part follows the mouse until a click puts it down (Ctrl+V). */
  startPaste(): boolean {
    if (!clipboard.get()) {
      store.log('info', 'Nothing copied yet: select part of the map and press Ctrl+C.', true);
      return false;
    }
    clipboard.setPasting(true);
    store.log('info', 'Click where the top-left corner of the copy goes. Esc cancels.', true);
    return true;
  },
  /** Put the copied part down with its top-left corner at `pos`. */
  pasteAt(pos: CellPos): boolean {
    const clip = clipboard.get();
    clipboard.setPasting(false);
    if (!clip || !store.floor) return false;
    let picked: { cells: number[]; things: string[] } = { cells: [], things: [] };
    const ok = store.editFloor('Paste', (l) => {
      const r = pasteArea(l, clip, pos);
      picked = { cells: r.cells, things: r.things };
      return r.floor;
    });
    if (ok) store.setSelection(picked);
    return ok;
  },
  eraseSelection(): boolean {
    const level = store.floor;
    const { selection } = s();
    if (!level) return false;
    let changed = false;
    if (selection.cells.length) changed = store.editFloor('Erase', (l) => paintCells(l, indicesToPositions(l, selection.cells), { mode: 'erase' }));
    if (selection.things.length) changed = store.editFloor('Delete object', (l) => removeThings(l, selection.things)) || changed;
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
    return store.editFloor(`Make ${mode}`, (l) => paintCells(l, indicesToPositions(l, selection.cells), paint));
  },
  setSelectionTexture(slot: 'wall' | 'floor' | 'ceiling', texture: string): boolean {
    const { selection } = s();
    return store.editFloor(`Change ${slot} texture`, (l) =>
      updateCells(l, selection.cells, (c) => {
        if (c.kind === 'empty') return c;
        if (slot !== 'wall' && c.kind !== 'floor') return c;
        return { ...c, [slot]: texture };
      }),
    );
  },
  setSelectionHeights(h: { floorHeight?: number; ceilingHeight?: number }): boolean {
    const { selection } = s();
    return store.editFloor('Change height', (l) => setHeights(l, selection.cells, h));
  },
  shiftSelectionFloors(delta: number): boolean {
    const { selection } = s();
    return store.editFloor(delta > 0 ? 'Raise floor' : 'Lower floor', (l) => shiftFloors(l, selection.cells, delta));
  },
  shiftSelectionCeilings(delta: number): boolean {
    const { selection } = s();
    return store.editFloor(delta > 0 ? 'Raise ceiling' : 'Lower ceiling', (l) => shiftCeilings(l, selection.cells, delta));
  },
  setSelectionLight(light: number): boolean {
    const { selection } = s();
    const v = Math.max(0, Math.min(100, Math.round(light)));
    return store.editFloor('Change light', (l) => updateCells(l, selection.cells, (c) => (c.light === v ? c : { ...c, light: v })));
  },
  /**
   * Make the selected floor cells a lift (or change it), or stop them being one (null).
   * A new lift rests where its floor is and goes up one wall (8 steps).
   */
  setSelectionLift(lift: Partial<Lift> | null): boolean {
    const { selection } = s();
    const can = (c: Cell) => c.kind === 'floor' && !c.door && !c.window;
    if (lift === null)
      return store.editFloor('Remove lift', (l) =>
        updateCells(l, selection.cells, (c) => {
          if (!c.lift) return c;
          const { lift: _l, ...rest } = c;
          return rest;
        }),
      );
    return store.editFloor('Change lift', (l) =>
      updateCells(l, selection.cells, (c) => {
        if (!can(c)) return c;
        const base: Lift = c.lift ?? { ...LIFT_DEFAULTS, to: c.floorHeight + 8 };
        const next: Lift = { ...base, ...lift };
        next.wait = Math.max(0, Math.min(60, next.wait));
        next.speed = Math.max(1, Math.min(64, next.speed));
        if (next.to === c.floorHeight) next.to = c.floorHeight + (lift.to !== undefined && lift.to < c.floorHeight ? -1 : 1);
        if (!next.touch) delete next.touch;
        return { ...c, lift: next };
      }),
    );
  },
  /** Mark the selected floor cells as a secret area (counted on the score screen), or not. */
  setSelectionSecret(on: boolean): boolean {
    const { selection } = s();
    return store.editFloor(on ? 'Mark secret' : 'Unmark secret', (l) =>
      updateCells(l, selection.cells, (c) => {
        if (c.kind !== 'floor' || !!c.secret === on) return c;
        if (on) return { ...c, secret: true };
        const { secret: _s, ...rest } = c;
        return rest;
      }),
    );
  },
  /**
   * Make the selected floors hurt (slime, acid, lava), or stop them (null). `texture`: also
   * give them the matching floor texture. A lava, acid or slime texture hurts by itself, so
   * stopping such a floor marks it 'none' (harmless, it keeps its look).
   */
  setSelectionHazard(kind: HazardKind | null, texture = true): boolean {
    const { selection } = s();
    const tex = kind ? HAZARDS.find((h) => h.id === kind)?.texture : undefined;
    return store.editFloor(kind ? 'Make floor hurt' : 'Floor stops hurting', (l) =>
      updateCells(l, selection.cells, (c) => {
        if (c.kind !== 'floor') return c;
        if (!kind) {
          if (HAZARD_TEXTURES[c.floor]) return c.hazard === 'none' ? c : { ...c, hazard: 'none' };
          if (!c.hazard) return c;
          const { hazard: _h, ...rest } = c;
          return rest;
        }
        const next = { ...c, hazard: kind };
        if (texture && tex && c.floor !== OPEN) next.floor = tex;
        return next;
      }),
    );
  },
  /**
   * Fill the selected floors with water, change it (only what the patch names),
   * or drain it (null). Doors, windows and lifts never hold water.
   *
   * The water's top stays where it is, and the floor moves to fit the depth:
   * new water digs the floor down, so the water comes up to where the floor
   * was; a new depth moves the bottom; draining fills the floor back in.
   * `keepFloor` leaves the floor alone (the water rises above it instead).
   */
  setSelectionWater(patch: WaterPatch | null, opts: { keepFloor?: boolean } = {}): boolean {
    const { selection } = s();
    return store.editFloor(patch ? 'Water' : 'Drain water', (l) =>
      updateCells(l, selection.cells, (c) => {
        if (c.kind !== 'floor' || c.door || c.window || c.lift) return c;
        const surface = c.floorHeight + (c.water?.depth ?? 0);
        // Never closer than a player's height under the ceiling.
        const fit = (h: number) => Math.max(MIN_HEIGHT, Math.min(h, Math.max(c.floorHeight, c.ceilingHeight - PLAYER_HEIGHT)));
        if (!patch) {
          if (!c.water) return c;
          const { water: _w, ...rest } = c;
          return opts.keepFloor ? rest : { ...rest, floorHeight: fit(surface) };
        }
        const water = patchWater(c.water, patch);
        const next = { ...c, water, floorHeight: opts.keepFloor ? c.floorHeight : fit(surface - water.depth) };
        return cellsEqual(c, next) ? c : next;
      }),
    );
  },
  /** Give the selected floor cells a light effect (flicker, pulse, strobe, firelight), or none (null). */
  setSelectionLightFx(fx: LightFx | null): boolean {
    const { selection } = s();
    return store.editFloor(fx ? 'Light effect' : 'No light effect', (l) =>
      updateCells(l, selection.cells, (c) => {
        if (c.kind !== 'floor' || (c.lightFx ?? null) === fx) return c;
        if (fx) return { ...c, lightFx: fx };
        const { lightFx: _f, ...rest } = c;
        return rest;
      }),
    );
  },
  setSelectionDoor(door: { key: KeyColor | null; texture: string; remote?: boolean } | null): boolean {
    const { selection } = s();
    const level = store.floor;
    if (!level) return false;
    if (door === null) return store.editFloor('Remove door', (l) => updateCells(l, selection.cells, (c) => (c.door ? { ...c, door: null } : c)));
    // Turning cells into doors goes through placeDoor so heights are set sensibly.
    return store.editFloor('Change door', (l) => {
      let out = l;
      for (const p of indicesToPositions(l, selection.cells)) {
        const c = cellAt(out, p.x, p.y)!;
        // remote left out keeps each door's own "opens only with a switch" setting.
        const remote = door.remote ?? c.door?.remote ?? false;
        const next = remote ? { key: door.key, texture: door.texture, remote: true } : { key: door.key, texture: door.texture };
        out = c.door ? updateCells(out, [p.y * out.width + p.x], (cc) => ({ ...cc, door: next })) : placeDoor(out, p, next);
      }
      return out;
    });
  },
  setThingAngle(id: string, angle: number): boolean {
    const floor = store.floor;
    const t = floor?.things.find((x) => x.id === id);
    if (t && floor && isWallThing(t.type)) {
      // Switches only turn to face a wall beside them.
      const sides = wallSides(floor, { x: Math.floor(t.x), y: Math.floor(t.y) });
      if (!sides.includes((((Math.round(angle / 90) * 90) % 360) + 360) % 360)) return false;
      angle = Math.round(angle / 90) * 90;
    }
    return store.editFloor(`Turn ${t ? thingInfo(t.type).name.toLowerCase() : 'object'}`, (l) => updateThing(l, id, { angle }));
  },
  deleteThing(id: string): boolean {
    const t = store.floor?.things.find((x) => x.id === id);
    return store.editFloor(`Delete ${t ? thingInfo(t.type).name.toLowerCase() : 'object'}`, (l) => removeThings(l, [id]));
  },
};
