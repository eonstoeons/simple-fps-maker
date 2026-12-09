/**
 * The map tools' own input: a press, a drag and a release at a spot of a floor become the tool's
 * changes. The map (MapCanvas) and the 3D view's Build mode both use it, so a tool does the same thing
 * wherever it is used, with the same undo steps, messages and refusals.
 *
 * Moving the view (Grab, Space, the middle button, two fingers) and the right-click menu are the
 * caller's own: they are not tools.
 */
import { clipboard } from '../clipboard';
import { decorationProps } from '../../assets/builtin';
import { makeId } from '../../project/ids';
import {
  brushFootprint,
  cellAt,
  createCorridor,
  createRoom,
  lineCells,
  MIN_ROOM_SIZE,
  normAngle,
  normRect,
  paintCells,
  playerStart,
  thingAt,
  updateThing,
  type Paint,
} from '../../project/ops';
import { type CellPos, type Floor, type Level, type Thing, type ThingType } from '../../project/types';
import { isEnemy, isWallThing, thingInfo } from '../../project/things';
import { editFloor, findPlayerStart, setMapPlayerStart } from '../../project/maps';
import { commands, corridorOptions, handStairs, handStairsLevel, handSteps, handStepsLevel, placeRefusal, roomOptions, stairsDetail, stairsSteps } from '../commands';
import { store } from '../store';
import { peelCell, type Peel } from './peel';
import type { Ghost } from './render';

/** A spot a tool is used at. */
export interface ToolPoint {
  /** The floor it is on (on the map: the floor being edited). */
  floorId: string;
  /** The spot, in cells (with fractions), and its cell. */
  mx: number;
  my: number;
  cell: CellPos;
  /** The 3D view's Build mode only: the way a new object faces (degrees), turned before it is put down. */
  angle?: number;
  /** The 3D view's Build mode only, Snap off: a new object goes exactly at (mx, my), not in the middle of its cell. */
  exact?: boolean;
  /** The 3D view only: the object whose picture is pointed at (on the map: the one nearest the spot). */
  thing?: string;
}

export interface ToolKeys {
  shift: boolean;
  ctrl: boolean;
  alt: boolean;
}

type ToolDrag =
  /**
   * `spared`: erasing, the cells this stroke has taken a layer from (each gives up one layer a stroke; a
   * staircase is one layer for all its cells). `deep`: the stroke began on bare floor or empty space, so
   * it erases bare floor too; begun on anything else, it takes only what is on the floor.
   */
  | { kind: 'paint'; last: CellPos; paint: Paint; spared?: Set<number>; deep?: boolean }
  | { kind: 'shape'; tool: 'room' | 'corridor' | 'stairs' | 'select'; start: CellPos; cur: CellPos; add: boolean }
  | { kind: 'thing'; id: string; moved: boolean }
  | { kind: 'start'; at: CellPos };

function paintFor(tool: string): Paint | null {
  const { brush } = store.getState();
  switch (tool) {
    case 'wall':
      return { mode: 'wall', texture: brush.wall };
    case 'floor':
      return { mode: 'floor', texture: brush.floor, ceiling: brush.ceiling };
    case 'ceiling':
      return { mode: 'ceiling', texture: brush.ceiling };
    case 'erase':
      return { mode: 'erase' };
    default:
      return null;
  }
}

const PAINT_LABEL: Record<string, string> = {
  wall: 'Paint walls',
  floor: 'Paint floor',
  ceiling: 'Paint ceiling',
  erase: 'Erase',
};

const snap45 = (deg: number) => (Math.round(deg / 45) * 45 + 360) % 360;

export const inMap = (level: Floor, p: CellPos) => p.x >= 0 && p.y >= 0 && p.x < level.width && p.y < level.height;
/** A Level Exit stands in the cell: the player start may not go there. */
export const exitAt = (level: Floor, p: CellPos) => level.things.some((t) => t.type === 'exit' && Math.floor(t.x) === p.x && Math.floor(t.y) === p.y);
export const START_ON_EXIT = 'A Level Exit is here, so the map would end at once. Put the player start somewhere else, or move the exit first.';
const OUTSIDE_LABEL = 'Outside the map: let go inside it';

/** The Place Object tool: a switch goes on the wall nearest the spot clicked in its cell. */
export function towardFrom(mx: number, my: number, cell: CellPos): number {
  const fx = mx - cell.x - 0.5;
  const fy = my - cell.y - 0.5;
  return Math.abs(fx) > Math.abs(fy) ? (fx > 0 ? 0 : 180) : fy > 0 ? 90 : 270;
}

/** The props the Place Object tool gives the object chosen (a decoration's picture). */
export function brushProps(): Thing['props'] | undefined {
  const s = store.getState();
  return s.brush.thing === 'decoration' && s.brush.art ? decorationProps(s.brush.art) : undefined;
}

/** Right-click erase takes the right button now (switched on under the map; Shift + right-click opens the menu instead). */
export function rightErases(keys: ToolKeys): boolean {
  const s = store.getState();
  return s.settings.rightErase && !keys.shift && !clipboard.pasting && !s.linking && !s.picking;
}

function fillHint(level: Floor, cell: CellPos, layer: string): string {
  const c = cellAt(level, cell.x, cell.y);
  if (!c) return 'Click inside the map to fill.';
  if (layer === 'wall') return 'Wall fill repaints walls: click on a wall.';
  if (layer === 'ceiling') return 'Ceiling fill works on floor cells: click inside a room.';
  return c.kind === 'wall' ? 'Floor fill works on floors and empty space, not walls.' : 'Nothing to change here.';
}

/**
 * One surface's tool input (the map has one, the 3D view another). `show` draws what a drag would
 * make (a room, stairs, a selection box) until it is let go; null, null clears it.
 */
export class ToolInput {
  drag: ToolDrag | null = null;

  constructor(private readonly show: (level: Floor | null, ghost: Ghost | null) => void) {}

  /** A tool gesture is under way (a stroke, a shape being drawn, an object being moved). */
  get active(): boolean {
    return !!this.drag;
  }

  /** A press: the left button (0), or the right one erasing (2, when rightErases()). */
  press(p: ToolPoint, button: number, keys: ToolKeys): void {
    if (store.floor && store.floor.id !== p.floorId) store.switchFloor(p.floorId);
    const level = store.floor;
    if (!level) return;
    const s = store.getState();
    const { mx, my, cell } = p;
    if (button === 2) {
      const top = erasePeel(cell);
      const d: ToolDrag = { kind: 'paint', last: cell, paint: { mode: 'erase' }, deep: !top || top.kind === 'floor' };
      store.beginStroke(top?.label ?? 'Erase');
      this.strokePaint(d, brushFootprint(cell, s.brush.size));
      this.drag = d;
      return;
    }
    if (button !== 0) return;
    if (clipboard.pasting) {
      commands.pasteAt(cell);
      return;
    }
    if (s.linking) {
      // Picking doors for a switch: a click links or unlinks the door there.
      commands.toggleLink(s.linking, cell);
      return;
    }
    if (s.picking) {
      // A story window asked for a place, an object or an area on the map.
      const base = { floorId: level.id, x: cell.x, y: cell.y, fx: mx, fy: my, w: 1, h: 1, thing: null };
      if (s.picking.kind === 'cell') {
        if (cell.x < 0 || cell.y < 0 || cell.x >= level.width || cell.y >= level.height) return;
        store.finishPick(base);
      } else if (s.picking.kind === 'thing') {
        const t = thingAt(level, mx, my);
        if (t) store.finishPick({ ...base, thing: t });
        else store.log('info', 'Click right on an object or enemy.', true);
      } else {
        const d: ToolDrag = { kind: 'shape', tool: 'select', start: cell, cur: cell, add: false };
        this.drag = d;
        this.showShape(d);
      }
      return;
    }
    const paint = paintFor(s.tool);
    if (paint) {
      const top = paint.mode === 'erase' ? erasePeel(cell) : null;
      const d: ToolDrag = { kind: 'paint', last: cell, paint, deep: !top || top.kind === 'floor' };
      store.beginStroke(top?.label ?? PAINT_LABEL[s.tool]);
      this.strokePaint(d, brushFootprint(cell, s.brush.size));
      this.drag = d;
      return;
    }
    switch (s.tool) {
      case 'room':
      case 'corridor':
      case 'stairs': {
        const d: ToolDrag = { kind: 'shape', tool: s.tool, start: cell, cur: cell, add: false };
        this.drag = d;
        this.showShape(d);
        return;
      }
      case 'select': {
        const t = (p.thing && level.things.find((x) => x.id === p.thing)) || thingAt(level, mx, my);
        if (t) {
          store.setSelection({ things: [t.id] });
          store.beginStroke('Move object');
          this.drag = { kind: 'thing', id: t.id, moved: false };
          return;
        }
        const d: ToolDrag = { kind: 'shape', tool: 'select', start: cell, cur: cell, add: keys.shift || keys.ctrl };
        this.drag = d;
        this.showShape(d);
        return;
      }
      case 'fill':
        if (!commands.fill(cell)) store.log('info', fillHint(level, cell, s.options.fillLayer), true);
        return;
      case 'door': {
        const c = cellAt(level, cell.x, cell.y);
        // On a door that is already there: give it the chosen key and texture, and show it in Properties.
        const placed = commands.door(cell, { hand: true });
        if (c?.door) {
          store.setSelection({ cells: [cell.y * level.width + cell.x] });
          store.focusProperties();
        } else if (placed) {
          // ARCH-2: a new door is selected too, so Properties shows it (its key, its look) without looking for it.
          store.setSelection({ cells: [cell.y * level.width + cell.x] });
        }
        return;
      }
      case 'window':
        commands.window(cell);
        return;
      case 'start':
        if (!inMap(level, cell)) {
          store.log('info', "That's outside the map. Click inside a room for the player start.", true);
          return;
        }
        // As the Level Exit tool refuses the start (EDT-46 XS2): starting on the exit would end the map at once.
        if (exitAt(level, cell)) {
          store.log('info', START_ON_EXIT, true);
          return;
        }
        store.beginStroke('Place player start');
        store.strokeLevel((l) => setMapPlayerStart(l, store.floor!.id, cell, p.angle));
        this.drag = { kind: 'start', at: cell };
        return;
      case 'exit': {
        // On an exit already there: select it, and a drag moves it. Elsewhere: put a level exit down.
        const t = thingAt(level, mx, my);
        if (t?.type === 'exit') {
          store.setSelection({ things: [t.id] });
          store.beginStroke('Move object');
          this.drag = { kind: 'thing', id: t.id, moved: false };
          return;
        }
        this.placeThing(p, 'exit', { hand: true });
        return;
      }
      case 'thing': {
        const type = s.brush.thing;
        // A switch goes on the wall nearest the click.
        this.placeThing(p, type, { toward: isWallThing(type) ? towardFrom(mx, my, cell) : p.angle, props: brushProps(), hand: true });
        return;
      }
      case 'pick':
        commands.pick(cell);
        return;
    }
  }

  /** The pointer moved with the press held (`alt`: an object moves by quarter cells). */
  move(p: ToolPoint, keys: ToolKeys): void {
    const level = store.floor;
    const d = this.drag;
    if (!level || !d) return;
    const { mx, my, cell } = p;
    switch (d.kind) {
      case 'paint': {
        if (cell.x === d.last.x && cell.y === d.last.y) return;
        const size = store.getState().brush.size;
        this.strokePaint(
          d,
          lineCells(d.last, cell).flatMap((q) => brushFootprint(q, size)),
        );
        d.last = cell;
        return;
      }
      case 'shape':
        if (cell.x === d.cur.x && cell.y === d.cur.y) return;
        d.cur = cell;
        this.showShape(d);
        return;
      case 'thing': {
        const x = keys.alt ? Math.round(mx * 4) / 4 : Math.floor(mx) + 0.5;
        const y = keys.alt ? Math.round(my * 4) / 4 : Math.floor(my) + 0.5;
        if (x < 0 || y < 0 || x >= level.width || y >= level.height) return;
        // Only where the Place Object tool could put it: not into a wall, a window or empty space (an enemy not into a doorway).
        if (placeRefusal(cellAt(level, Math.floor(x), Math.floor(y)), level.things.find((t) => t.id === d.id)?.type)) return;
        d.moved = true;
        store.strokeFloor((l) => updateThing(l, d.id, { x, y }));
        return;
      }
      case 'start': {
        const ps = playerStart(level);
        if (!ps) return;
        const dx = mx - ps.x;
        const dy = my - ps.y;
        if (dx * dx + dy * dy < 0.5 * 0.5) return;
        const angle = snap45((Math.atan2(dy, dx) * 180) / Math.PI);
        if (angle !== ps.angle) store.strokeFloor((l) => updateThing(l, ps.id, { angle }));
        return;
      }
    }
  }

  /** Let go. `done` false: the gesture was dropped (what was painted stays; a room not let go is not built). */
  release(done: boolean): void {
    const d = this.drag;
    this.drag = null;
    if (!d) return;
    if (d.kind === 'paint' || d.kind === 'thing' || d.kind === 'start') {
      store.endStroke();
      return;
    }
    this.show(null, null);
    if (!done) return;
    const floor = store.floor;
    if (d.tool !== 'select' && floor && (!inMap(floor, d.start) || !inMap(floor, d.cur))) {
      store.log('info', 'Nothing was built: the drag went outside the map. Start and finish inside the map.', true);
      return;
    }
    if (d.tool === 'select') {
      const level = store.floor!;
      const r = normRect(d.start, d.cur);
      if (store.getState().picking?.kind === 'area') {
        const x = Math.max(0, r.x);
        const y = Math.max(0, r.y);
        const w = Math.min(level.width, r.x + r.w) - x;
        const h = Math.min(level.height, r.y + r.h) - y;
        if (w > 0 && h > 0) store.finishPick({ floorId: level.id, x, y, fx: x + w / 2, fy: y + h / 2, w, h, thing: null });
        return;
      }
      // A click (no drag) on stairs selects the whole staircase.
      if (!d.add && r.w === 1 && r.h === 1 && commands.selectStairs(d.start)) return;
      const cells: number[] = [];
      for (let y = Math.max(0, r.y); y < Math.min(level.height, r.y + r.h); y++)
        for (let x = Math.max(0, r.x); x < Math.min(level.width, r.x + r.w); x++) cells.push(y * level.width + x);
      const prev = store.getState().selection.cells;
      if (d.add) {
        const set = new Set(prev);
        const allIn = cells.every((i) => set.has(i));
        for (const i of cells) allIn ? set.delete(i) : set.add(i);
        store.setSelection({ cells: [...set].sort((a, b) => a - b) });
      } else store.setSelection({ cells });
      return;
    }
    if (d.tool === 'room') {
      const r = normRect(d.start, d.cur);
      if (r.w < MIN_ROOM_SIZE || r.h < MIN_ROOM_SIZE) {
        store.log('info', 'Rooms need at least 3 × 3 cells, walls included. Drag a bigger rectangle.', true);
        return;
      }
      commands.room(r, { hand: true });
    } else if (d.tool === 'corridor') commands.corridor(d.start, d.cur, { hand: true });
    else if (store.getState().options.stairsMode === 'steps') commands.addSteps(d.start, d.cur, { hand: true });
    else commands.stairs(d.start, d.cur, { hand: true });
  }

  /** A second finger came down: what the first one started is taken back. */
  abandon(): void {
    const d = this.drag;
    this.drag = null;
    if (!d) return;
    if (d.kind === 'paint' || d.kind === 'thing' || d.kind === 'start') store.cancelStroke();
    if (d.kind === 'shape') this.show(null, null);
  }

  /** The Place Object tool's (and the Level Exit tool's) put-down; in the 3D view with Snap off, exactly at the spot. */
  private placeThing(p: ToolPoint, type: Exclude<ThingType, 'player_start'>, opts: { toward?: number; props?: Thing['props']; hand: true }): void {
    if (!p.exact || isWallThing(type)) {
      commands.placeThing(p.cell, type, opts);
      return;
    }
    placeExactly(p, type, opts);
  }

  private showShape(d: Extract<ToolDrag, { kind: 'shape' }>) {
    const level = store.floor!;
    if (d.tool === 'select') {
      this.show(null, { outline: normRect(d.start, d.cur) });
      return;
    }
    if (!inMap(level, d.start) || !inMap(level, d.cur)) {
      this.show(null, { outline: d.tool === 'room' ? normRect(d.start, d.cur) : undefined, label: OUTSIDE_LABEL, labelAt: d.cur, tone: 'invalid' });
      return;
    }
    if (d.tool === 'room') {
      const r = normRect(d.start, d.cur);
      const ok = r.w >= MIN_ROOM_SIZE && r.h >= MIN_ROOM_SIZE;
      this.show(ok ? createRoom(level, r, roomOptions()) : null, {
        outline: r,
        label: ok ? `${r.w - 2} × ${r.h - 2} room` : 'Rooms need at least 3 × 3 cells',
        labelAt: d.cur,
        tone: ok ? 'normal' : 'invalid',
      });
      return;
    }
    if (d.tool === 'corridor') {
      const next = createCorridor(level, d.start, d.cur, corridorOptions());
      const len = Math.abs(d.cur.x - d.start.x) + Math.abs(d.cur.y - d.start.y) + 1;
      this.show(next, { label: `Corridor · ${len} cells`, labelAt: d.cur });
      return;
    }
    if (store.getState().options.stairsMode === 'steps') {
      this.showSteps(d);
      return;
    }
    // Stairs drawn by hand fit themselves: they meet a room at another height or the floor above where they end.
    const hand = handStairs(d.start, d.cur);
    const { plan, label } = hand;
    const all = store.level!;
    if (!plan || plan.needs || hand.why) {
      // Refused (too short, or no room for a player under the floor above): red, where they would go.
      const at = hand.why ? plan?.cells : undefined;
      this.show(null, {
        outline: at?.length ? undefined : normRect(d.start, d.cur),
        cells: at,
        steps: at?.length && plan ? stairsSteps(all, hand.on, plan) : undefined,
        label,
        labelAt: d.cur,
        tone: 'invalid',
      });
      return;
    }
    // Down to the floor below (or stacked on stairs up to the floor above): this floor as it will be; heights as seen
    // from here. Either way the preview is exactly what letting go builds (handStairsLevel, as commands.stairs builds it).
    const f = all.floors.indexOf(level);
    const lift = level.elevation - all.floors[hand.on].elevation;
    this.show(handStairsLevel(all, hand).floors[f], {
      cells: plan.cells,
      numbers: plan.cells.map((c) => ({ x: c.x, y: c.y, text: String(c.floorHeight - lift) })),
      // The 3D view draws the stairs themselves, step by step, at their heights (on the floor they are built on).
      steps: stairsSteps(all, hand.on, plan),
      label,
      detail: stairsDetail(plan),
      labelAt: d.cur,
    });
  }

  /** "One step at a time": the steps a click or drag adds, at their heights (red where they would not go, and why). */
  private showSteps(d: Extract<ToolDrag, { kind: 'shape' }>) {
    const all = store.level!;
    const f = all.floors.indexOf(store.floor!);
    const s = handSteps(d.start, d.cur);
    const { plan, label } = s;
    if (s.why || !plan.cells.length) {
      this.show(null, {
        cells: plan.cells.length ? plan.cells : [d.start],
        steps: s.why && plan.cells.length ? stairsSteps(all, f, plan) : undefined,
        label,
        labelAt: d.cur,
        tone: s.why ? 'invalid' : 'normal',
      });
      return;
    }
    this.show(handStepsLevel(all, s).floors[f], {
      cells: plan.cells,
      numbers: plan.cells.map((c) => ({ x: c.x, y: c.y, text: String(c.floorHeight) })),
      steps: stairsSteps(all, f, plan),
      label,
      detail: stairsDetail(plan),
      labelAt: d.cur,
    });
  }

  /**
   * Paint (or erase) the cells of a stroke. Erasing, each cell gives up its top layer, as the Eraser does
   * in the 3D view (map/peel.ts): objects, then a wall (opened up to floor), a door, a window or a lift,
   * then stairs (the whole staircase flattens), and only then the bare floor, to empty space. A cell
   * gives up one layer a stroke; bare floor only goes in a stroke begun on bare floor or empty space.
   */
  private strokePaint(d: Extract<ToolDrag, { kind: 'paint' }>, pts: CellPos[]) {
    if (d.paint.mode !== 'erase') {
      store.strokeFloor((l) => paintCells(l, pts, d.paint));
      return;
    }
    const floor = store.floor!;
    const level = store.level!;
    const f = level.floors.indexOf(floor);
    const spared = (d.spared ??= new Set());
    const edits: ((l: Level) => Level)[] = [];
    const plain: CellPos[] = [];
    for (const p of pts) {
      const i = p.y * floor.width + p.x;
      if (!inMap(floor, p) || spared.has(i)) continue;
      spared.add(i);
      const peel = peelCell(level, f, p, store.getState().brush);
      if (!peel || (peel.kind === 'floor' && !d.deep)) continue;
      for (const j of peel.cells ?? []) spared.add(j);
      if (peel.kind === 'floor') plain.push(p);
      else edits.push(peel.edit);
    }
    if (!edits.length && !plain.length) return;
    const id = floor.id;
    store.strokeLevel((l) => {
      const next = edits.reduce((acc, edit) => edit(acc), l);
      return plain.length ? editFloor(next, id, (fl) => paintCells(fl, plain, { mode: 'erase' })) : next;
    });
  }
}

/** What the Eraser would take from a cell of the floor being edited (the hover says it before the click). */
export function erasePeel(cell: CellPos): Peel | null {
  const level = store.level;
  const floor = store.floor;
  if (!level || !floor) return null;
  return peelCell(level, level.floors.indexOf(floor), cell, store.getState().brush);
}

/** Objects that get their own writing when placed (a new document, or a sign's words): always as the map's tool does it. */
const WRITING = new Set<ThingType>(['document', 'terminal', 'computer', 'sign', 'sign_post']);

/**
 * Snap off in the 3D view: as the Place Object tool does, then moved exactly to the spot (one undo step).
 * Where another object already is, both stay (the tool keeps one object to a cell, and swaps it).
 */
export function placeExactly(
  p: ToolPoint,
  type: Exclude<ThingType, 'player_start'>,
  opts: { toward?: number; props?: Thing['props']; hand: boolean },
): boolean {
  const floor = store.floor!;
  const { cell } = p;
  const x = Math.round(p.mx * 100) / 100;
  const y = Math.round(p.my * 100) / 100;
  const label = `Place ${thingInfo(type).name.toLowerCase()}`;
  const shared = floor.things.some((t) => t.type !== 'player_start' && Math.floor(t.x) === cell.x && Math.floor(t.y) === cell.y);
  if (shared && !WRITING.has(type)) {
    const refusal = placeRefusal(cellAt(floor, cell.x, cell.y), type);
    if (refusal || (type === 'decoration' && !opts.props?.art)) return commands.placeThing(cell, type, opts); // says why, as the tool does
    // An enemy not turned yet faces the player start, as the tool turns it.
    const start = opts.toward === undefined && isEnemy(type) && store.level ? findPlayerStart(store.level) : null;
    const toward = start ? Math.round((Math.atan2(start.thing.y - y, start.thing.x - x) * 180) / Math.PI / 45) * 45 : opts.toward;
    const thing: Thing = { id: makeId('thg'), type, x, y, angle: normAngle(toward ?? 0), props: { ...opts.props } };
    const ok = store.editFloor(label, (f) => ({ ...f, things: [...f.things, thing] }));
    if (ok) store.setSelection({ things: [thing.id] });
    return ok;
  }
  const batch = store.beginBatch(label);
  try {
    if (!commands.placeThing(cell, type, opts)) return false;
    const placed = store.floor?.things.find((t) => t.type === type && Math.floor(t.x) === cell.x && Math.floor(t.y) === cell.y);
    if (placed) store.editFloor(label, (f) => updateThing(f, placed.id, { x, y }));
    return true;
  } finally {
    store.endBatch(true, batch);
  }
}
