/**
 * High-level editor commands. The map tools, context menu, properties panel,
 * keyboard shortcuts and the automation API (window.sfm) all go through
 * these, so every path makes the same undoable change.
 */
import {
  LIFT_DEFAULTS,
  MAX_STEP_UP,
  MIN_HEIGHT,
  OPEN,
  PLAYER_HEIGHT,
  SKY,
  type Cell,
  type CellPos,
  type Floor,
  type HazardKind,
  type KeyColor,
  type Lift,
  type Level,
  type LightFx,
  type Project,
  type Rect,
  type ThingType,
} from '../project/types';
import { HAZARDS, HAZARD_TEXTURES } from '../project/powers';
import { patchWater, type WaterPatch } from '../project/water';
import { copyArea, pasteArea } from '../project/clip';
import { clipboard } from './clipboard';
import type { Ghost } from './map/render';
import { buildSteps, deleteStep, moveStep, planSteps, putStepBack, stepOf, stepProblemId, stepProblems, type StepsPlan } from '../project/stairSteps';
import { changeStairs, stackedOn, strandedBy } from '../project/stairsEdit';
import { isEnemy, isWallThing, thingInfo } from '../project/things';
import {
  cellAt,
  cellIndex,
  cellsEqual,
  clampHeight,
  createCorridor,
  createRoom,
  fillArea,
  planStairs,
  indicesToPositions,
  paintCells,
  paintRoom,
  paintRoomWalls,
  placeDoor,
  doorSpot,
  openBehindDoor,
  windowSpot,
  roomArea,
  roomWalls,
  placeThing,
  removeDoor,
  placeWindow,
  removeWindow,
  removeThings,
  setThingProps,
  toggleLink,
  wallSides,
  setHeights,
  shiftCeilings,
  shiftFloors,
  updateCells,
  updateThing,
  type FillLayer,
  type StairsPlan,
} from '../project/ops';
import { getTexture, textureExists } from '../assets/builtin';
import {
  replaceTextures,
  restyleRooms,
  roomCells,
  selectionCells,
  SURFACE_DEFAULTS,
  type RestyleResult,
  type RoomCells,
  type RoomLook,
  type Surface,
} from '../project/surfaces';
import { editFloor as editFloorOf, findPlayerStart, setMapPlayerStart } from '../project/maps';
import { MAP_TYPE_NAMES, setMapTypes, typeFromMarker } from '../project/mapTypes';
import { newDocument } from '../project/story';
import { createPresetRoom, getRoomPreset } from '../project/presets';
import { clearNewDoorways, clearedWayMessage } from '../project/door-way';
import {
  buildStairs,
  climbsUp,
  endsLevelWithAbove,
  eraseWithStairs,
  findStairs,
  floorStairs,
  removeStairs,
  stairCell,
  stairsCrossing,
  stairsAt,
  stairsEnd,
  stairsTooLow,
  stairsUnderHole,
  stairsUpTo,
  turnStairs,
} from '../project/stairs';
import { replaceLevel, store } from './store';

const s = () => store.getState();
const texName = (id: string) => (id === SKY ? 'Open Sky' : (getTexture(id)?.name ?? id));
/** A texture's name, the project's own ones too. */
const surfaceName = (id: string) => s().project?.assets.find((a) => a.id === id)?.name ?? texName(id);
const roomsWord = (n: number, start = false) => (n === 1 ? `${start ? 'The' : 'the'} selected room` : `${start ? 'The' : 'the'} ${n} selected rooms`);

/**
 * The selected cells as rooms: each patch of selected open floor that joins up is one room (with
 * the walls round it), so a room style's furniture goes in each. Selected walls away from them
 * are one more "room" of walls only.
 */
export function roomsInSelection(floor: Floor, cells: readonly number[]): RoomCells[] {
  const all = selectionCells(floor, cells);
  if (!all) return [];
  const left = new Set(all.area);
  const rooms: RoomCells[] = [];
  for (const start of all.area) {
    if (!left.delete(start)) continue;
    const part: number[] = [];
    const todo = [start];
    while (todo.length) {
      const i = todo.pop()!;
      part.push(i);
      const x = i % floor.width;
      const y = Math.floor(i / floor.width);
      for (const [nx, ny] of [
        [x + 1, y],
        [x - 1, y],
        [x, y + 1],
        [x, y - 1],
      ]) {
        const j = ny * floor.width + nx;
        if (nx >= 0 && ny >= 0 && nx < floor.width && ny < floor.height && left.delete(j)) todo.push(j);
      }
    }
    rooms.push(selectionCells(floor, part)!);
  }
  const near = new Set(rooms.flatMap((r) => r.walls));
  const rest = all.walls.filter((i) => !near.has(i));
  if (rest.length) rooms.push(selectionCells(floor, rest)!);
  return rooms;
}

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

/**
 * Stairs dragged by hand from a to b on the floor being edited (see handStairsAsDragged), checked before they are
 * built. Two or four lanes wide, the extra lane goes to the side the drag leans to (it ends a row or a column off
 * the line it runs on); dragged straight, it goes south or east, as before. `why`: they cannot be built, in plain
 * words (a player would not fit under the floor above); the preview shows it in red and nothing is built.
 */
export function handStairs(a: CellPos, b: CellPos) {
  const alongX = Math.abs(b.x - a.x) >= Math.abs(b.y - a.y);
  const lean = alongX ? Math.sign(b.y - a.y) : Math.sign(b.x - a.x);
  const by = s().options.stairsWidth % 2 === 0 && lean < 0 ? (alongX ? { x: 0, y: -1 } : { x: -1, y: 0 }) : null;
  // Pressed on a stair already built: the new stairs are stacked on it (stackedStairs). Otherwise a drag as before.
  const at = store.level && store.floor ? store.level.floors.indexOf(store.floor) : -1;
  const base = at >= 0 ? stackBase(store.level!, at, a) : null;
  const drag = { a, b };
  if (by) {
    a = { x: a.x + by.x, y: a.y + by.y };
    b = { x: b.x + by.x, y: b.y + by.y };
  }
  let hand: HandStairs & { why?: string } = base ? stackedStairs(store.level!, at, drag.a, drag.b, base, by ?? { x: 0, y: 0 }) : handStairsAsDragged(a, b);
  const level = store.level;
  const on = level?.floors[hand.on];
  const plan = hand.plan;
  if (hand.why || !level || !on || !plan || plan.needs || !plan.cells.length) return hand;
  // Stairs that stay on their floor under a solid floor above: a player has to fit under it on every stair. Stairs
  // that end level with it (Direction Up) are built, the floor above left whole for the owner to open (spec E–G).
  const up = level.floors[hand.on + 1]?.name ?? 'the floor above';
  const climbs = climbsUp(level, hand.on, plan, hand.opts);
  const low = climbs ? [] : stairsTooLow(level, hand.on, plan);
  if (low.length && endsLevelWithAbove(level, hand.on, plan))
    hand = { ...hand, label: `${hand.label} · ${up}'s floor stays over them: erase it there to open the way up` };
  else if (low.length) {
    const why = `Not enough headroom under ${up} at ${low[0].x}, ${low[0].y}: drag them on up to ${up} so they come up through it, or end them lower`;
    return { ...hand, why, label: why };
  }
  // Walls the stairs go through become stairs: said in the preview, never a surprise.
  const walls = plan.cells.filter((c) => cellAt(on, c.x, c.y)?.kind === 'wall');
  if (walls.length) {
    const at = walls
      .slice(0, 2)
      .map((c) => `${c.x}, ${c.y}`)
      .join('; ');
    const more = walls.length > 2 ? ` and ${walls.length - 2} more` : '';
    return { ...hand, label: `${hand.label} · cuts through the wall at ${at}${more}` };
  }
  return hand;
}

/**
 * Stairs dragged by hand from a to b on the floor being edited: they meet a room at another height
 * where they end, and with Direction on Auto climb to the floor above when it has floor over the end.
 * What they will be (plan), what floor they reach, and a plain sentence saying so for the preview.
 */
function handStairsAsDragged(a: CellPos, b: CellPos) {
  const level = store.level;
  const floor = store.floor;
  const f = level && floor ? level.floors.indexOf(floor) : -1;
  const auto = s().options.stairsDirection === 'auto';
  // Dragged into an opening in the floor above: they run on to its far edge and come up through it.
  const end = auto && level && f >= 0 ? stairsEnd(level, f, a, b) : b;
  const opts = { ...stairsOptions(), meet: true, upTo: auto && level && f >= 0 ? stairsUpTo(level, f, a, end) : undefined };
  const plan = floor ? planStairs(floor, a, end, opts) : null;
  const above = level && f >= 0 ? level.floors[f + 1] : undefined;
  let label = plan ? stairsLabel(plan, above?.name ?? 'the floor above') : '';
  if (plan && !plan.needs && !plan.above && level && f >= 0 && stairsUnderHole(level, f, a, end))
    label += `: they end under the opening in ${above?.name ?? 'the floor above'}, with no floor past it to step onto`;
  // The opening they climb through is part of them: the preview says how big (the owner's spec 7, §13D).
  if (plan && !plan.needs && plan.above && level && above) label += openingNote(level, f, buildStairs(level, f, a, end, opts).level);
  /** Where they are built: on floor `on` from `from` to `to` (on this floor from a to the end, unless they go down). */
  const here = { opts, plan, end, label, on: f, from: a, to: end, down: false };
  // GEO-2 (EDT-46 M3): with nothing at another height to meet and nothing above to climb to, a drag on a
  // floor with a floor below goes DOWN to it, the way it was dragged: the stairs are built on the floor
  // below, climbing back up to where the drag started, and this floor gets the opening they come up through.
  if (!auto || !level || f < 1 || !plan || plan.meets || plan.above) return here;
  const lower = level.floors[f - 1];
  const foot = Math.abs(b.x - a.x) >= Math.abs(b.y - a.y) ? { x: b.x, y: a.y } : { x: a.x, y: b.y };
  if (!stairCell(cellAt(lower, foot.x, foot.y)) || !stairCell(cellAt(floor!, a.x, a.y))) return here;
  const upTo = stairsUpTo(level, f - 1, foot, a);
  if (upTo === undefined) return here;
  const dopts = { ...stairsOptions(), meet: true, upTo };
  const dplan = planStairs(lower, foot, a, dopts);
  if (!dplan.above) return here;
  const rise = floor!.elevation - lower.elevation;
  const steps = `${dplan.steps} step${dplan.steps === 1 ? '' : 's'} down to ${lower.name}`;
  const dlabel = dplan.needs
    ? `Too short: drag ${dplan.short ?? 1} cell${(dplan.short ?? 1) === 1 ? '' : 's'} more to get down to ${lower.name}`
    : `${steps} (height ${dplan.endHeight - rise} → ${dplan.startHeight - rise})`;
  return { opts: dopts, plan: dplan, end: a, label: dlabel, on: f - 1, from: foot, to: a, down: true };
}

/** Stairs dragged by hand: where and how they are built (handStairs). */
type HandStairs = ReturnType<typeof handStairsAsDragged> | ReturnType<typeof stackedStairs>;

/**
 * A Stairs drag pressed on a stair already built (STAIRS: stacked staircases): that stair on floor f, or floor f's
 * floor level with the top stair of stairs coming up from the floor below (the landing they come up onto). `on`: the
 * floor the next stairs are built on, `from`: the height they start at there. A stair level with the floor above's
 * own floor over it (the top of stairs up to Floor 2) belongs to that floor: the next stairs go on it. null: the press
 * is not on stairs (a drag as before).
 */
function stackBase(level: Level, f: number, a: CellPos): { on: number; from: number } | null {
  const floor = level.floors[f];
  const here = cellAt(floor, a.x, a.y);
  if (!stairCell(here)) return null;
  const i = a.y * floor.width + a.x;
  const above = level.floors[f + 1];
  if (findStairs(floor, a)?.cells.includes(i)) {
    const up = above ? cellAt(above, a.x, a.y) : null;
    if (above && stairCell(up) && above.elevation - floor.elevation + up.floorHeight === here.floorHeight) return { on: f + 1, from: up.floorHeight };
    return { on: f, from: here.floorHeight };
  }
  const below = level.floors[f - 1];
  const low = below ? cellAt(below, a.x, a.y) : null;
  if (below && stairCell(low) && findStairs(below, a)?.cells.includes(i) && floor.elevation - below.elevation + here.floorHeight === low.floorHeight)
    return { on: f, from: here.floorHeight };
  return null;
}

/**
 * Stairs stacked on the stair pressed at `a` (see stackBase), dragged towards b: they start in the next cell the way
 * the drag goes, one step above that stair, and climb as a drag does (to a higher room where they end, or with
 * Direction Auto up to the floor above, else a step a cell; Direction Down goes down). They are a staircase of their
 * own and never cover another staircase or the opening over stairs below (refused, `why` says so). `shift`: the
 * lane handStairs moves 2 or 4 wide stairs over by.
 */
function stackedStairs(level: Level, f: number, a: CellPos, b: CellPos, base: { on: number; from: number }, shift: CellPos) {
  const g = base.on;
  const floor = level.floors[g];
  const alongX = Math.abs(b.x - a.x) >= Math.abs(b.y - a.y);
  const step = alongX ? { x: Math.sign(b.x - a.x), y: 0 } : { x: 0, y: Math.sign(b.y - a.y) };
  const from = { x: a.x + step.x + shift.x, y: a.y + step.y + shift.y };
  const to = alongX ? { x: b.x + shift.x, y: a.y + shift.y } : { x: a.x + shift.x, y: b.y + shift.y };
  const one = from.x === to.x && from.y === to.y;
  const o = s().options;
  const auto = o.stairsDirection === 'auto';
  const next = level.floors[g + 1];
  const end = auto && !one ? stairsEnd(level, g, from, to) : to;
  // Direction Down over lower floor: down to that floor's height (the stairs stand on it, so there is no edge to meet).
  const low = cellAt(floor, end.x, end.y);
  const downTo = o.stairsDirection === 'down' && stairCell(low) && low.floorHeight < base.from ? low.floorHeight : undefined;
  const opts = {
    ...stairsOptions(),
    targetHeight: o.stairsDirection === 'next-floor' && next ? next.elevation - floor.elevation : downTo,
    meet: !one && downTo === undefined,
    upTo: auto && !one ? stairsUpTo(level, g, from, end) : undefined,
    from: base.from,
  };
  const plan = planStairs(floor, from, end, opts);
  const aboveName = next?.name ?? 'the floor above';
  const here = { opts, plan, end, label: '', on: g, from, to: end, down: false, why: undefined as string | undefined };
  const at = (c: CellPos) => `${c.x}, ${c.y}`;
  const refuse = (why: string) => ({ ...here, label: why, why });
  if (!step.x && !step.y) return refuse('Drag from the stair the way the next stairs should go: they are stacked on it');
  // One cell along y, two or more wide: planStairs would lay the lanes the wrong way round.
  if (one && !alongX && opts.width > 1) return refuse('Too short: drag one cell more to stack these stairs');
  if (plan.needs)
    return refuse(
      `Too short: drag ${plan.short ?? 1} cell${(plan.short ?? 1) === 1 ? '' : 's'} more to reach ${plan.above ? aboveName : `height ${plan.endHeight}`}`,
    );
  const { of } = floorStairs(floor);
  const onStairs = plan.cells.find((c) => of[c.y * floor.width + c.x] >= 0);
  if (onStairs) return refuse(`They would cover the stairs at ${at(onStairs)}: drag away from those stairs`);
  const overHole = plan.cells.find((c) => {
    const cell = cellAt(floor, c.x, c.y);
    return cell?.kind === 'floor' && cell.floor === OPEN;
  });
  if (overHole) return refuse(`They would cover the opening at ${at(overHole)} over the stairs below: drag them another way`);
  let label = stairsLabel(plan, aboveName);
  if (!plan.above && stairsUnderHole(level, g, from, end)) label += `: they end under the opening in ${aboveName}, with no floor past it to step onto`;
  if (plan.above && next) label += openingNote(level, g, buildStairs(level, g, from, end, opts).level);
  label += ` · stacked on the stairs at ${at(a)}${g !== f ? ` (on ${floor.name})` : ''}`;
  return { ...here, label };
}

/** " · opens Floor 2 above them: 1 × 7" — the cells of floor f + 1 that stairs on floor f open (none: ""). */
function openingNote(before: Level, f: number, after: Level): string {
  const up = before.floors[f + 1];
  const next = after.floors[f + 1];
  if (!up || !next) return '';
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  next.cells.forEach((c, i) => {
    if (c.floor !== OPEN || up.cells[i].floor === OPEN) return;
    const x = i % next.width;
    const y = Math.floor(i / next.width);
    x0 = Math.min(x0, x);
    y0 = Math.min(y0, y);
    x1 = Math.max(x1, x);
    y1 = Math.max(y1, y);
  });
  return Number.isFinite(x0) ? ` · opens ${up.name} above them: ${x1 - x0 + 1} × ${y1 - y0 + 1}` : '';
}

/**
 * Steps by hand (the Stairs tool's "One step at a time", project/stairSteps.ts) from a towards b on the floor being
 * edited: a click puts down one step, or the next step in front of the top step of a staircase; a drag adds a step
 * a cell. `why`: refused, nothing is built.
 */
/** Stairs stacked on the stairs changed (`cells` of `before`) that `after` leaves with no way onto them (STAIRS-2): they stay as they are, and it says so. */
export function strandedNote(before: Floor, after: Floor, cells: readonly number[]): void {
  const left = strandedBy(before, after, cells);
  if (!left.length) return;
  const at = left.map((p) => `${p.x}, ${p.y}`).join('; ');
  store.log('info', `The stairs stacked on them stay, now with no way onto them at ${at}: build stairs up to them again, or Undo.`, true);
}
export function handSteps(a: CellPos, b: CellPos): StepsPlan {
  const level = store.level!;
  return planSteps(level, level.floors.indexOf(store.floor!), a, b, stairsOptions());
}

/** What steps by hand (handSteps) make of the map. */
export function handStepsLevel(level: Level, s: StepsPlan): Level {
  return buildSteps(
    level,
    level.floors.findIndex((x) => x.id === store.floor!.id),
    s,
    stairsOptions(),
  );
}

/**
 * The step the cells are (one step of a staircase of two or more, selected with a second click on it), or null: its
 * staircase, its row, which step it is and how many there are.
 */
export function selectedStep(floor: Floor, cells: readonly number[]) {
  if (!cells.length) return null;
  const { runs, of } = floorStairs(floor);
  const r = of[cells[0]];
  if (r < 0) return null;
  const step = stepOf(floor, runs[r], cells[0]);
  if (!step || step.of < 2 || step.row.length !== cells.length || !cells.every((i) => step.row.includes(i))) return null;
  return { run: runs[r], ...step };
}

/** What stairs dragged by hand (handStairs) make of the map. */
export function handStairsLevel(level: Level, hand: ReturnType<typeof handStairs>): Level {
  return buildStairs(level, hand.on, hand.from, hand.to, hand.opts).level;
}

const SIDES = [
  [1, 0, 0],
  [0, 1, 90],
  [-1, 0, 180],
  [0, -1, 270],
] as const;

/**
 * The stairs of a plan on floor `on` as the 3D preview draws them: each stair's top at its height (height steps from
 * the map's ground level) and a riser on each side where the floor beside it (or the stair before it) is lower.
 */
export function stairsSteps(level: Level, on: number, plan: StairsPlan): NonNullable<Ghost['steps']> {
  const floor = level.floors[on];
  if (!floor) return [];
  const planned = new Map(plan.cells.map((c) => [`${c.x},${c.y}`, c.floorHeight]));
  const heightAt = (x: number, y: number): number | null => {
    const h = planned.get(`${x},${y}`);
    if (h !== undefined) return h;
    const c = cellAt(floor, x, y);
    return c && c.kind === 'floor' && c.floor !== OPEN ? c.floorHeight : null;
  };
  return plan.cells.map((c) => ({
    x: c.x,
    y: c.y,
    top: floor.elevation + c.floorHeight,
    n: c.stepIndex,
    risers: SIDES.flatMap(([dx, dy, side]) => {
      const h = heightAt(c.x + dx, c.y + dy);
      return h !== null && h < c.floorHeight ? [{ side, bottom: floor.elevation + h }] : [];
    }),
  }));
}

/** "12 cells long, 2 wide · from 6, 16 to 6, 5": the second line of a stairs preview (bottom stair to top stair). */
export function stairsDetail(plan: StairsPlan): string {
  if (!plan.cells.length) return '';
  const last = Math.max(...plan.cells.map((c) => c.stepIndex));
  const width = plan.cells.filter((c) => c.stepIndex === 0).length;
  const low = plan.cells.reduce((m, c) => (c.floorHeight < m.floorHeight ? c : m));
  const high = plan.cells.reduce((m, c) => (c.floorHeight > m.floorHeight ? c : m));
  return `${last + 1} cell${last ? 's' : ''} long, ${width} wide · from ${low.x}, ${low.y} to ${high.x}, ${high.y}`;
}

/** "8 steps up to the higher room", "10 steps up to Floor 2", or how to fix a drag that is too short. */
export function stairsLabel(plan: StairsPlan, aboveName: string): string {
  const cells = (n: number) => `${n} cell${n === 1 ? '' : 's'}`;
  if (plan.needs) {
    const n = cells(plan.short ?? 1);
    if (plan.above) return `Too short: drag ${n} more to reach ${aboveName}`;
    if (plan.turned)
      return (plan.room ?? 0) >= (plan.short ?? 1)
        ? `Too short: drag ${n} further to get down to height ${plan.endHeight}`
        : `Too short: the stairs need ${n} more to get down to height ${plan.endHeight}, and there is no floor for them past where you stopped`;
    if ((plan.room ?? 0) >= (plan.short ?? 1)) return `Too short: start ${n} further back to reach the room at height ${plan.endHeight}`;
    return `Too short: the stairs need ${n} more to reach height ${plan.endHeight}, and there is no floor for them behind where you started`;
  }
  const up = plan.endHeight >= plan.startHeight;
  const n = `${plan.steps} step${plan.steps === 1 ? '' : 's'} ${up ? 'up' : 'down'}`;
  const heights = `(height ${plan.startHeight} → ${plan.endHeight})`;
  if (plan.above) return `${n} to ${aboveName} ${heights}`;
  if (plan.meets) return `${n} to the ${up ? 'higher' : 'lower'} room ${heights}`;
  return `${n} ${heights}`;
}

export function doorOptions() {
  const { brush, options } = s();
  return { texture: brush.door, key: options.doorKey === 'none' ? null : (options.doorKey as KeyColor) };
}

/**
 * Options for commands the mouse (or a finger) gave. `hand: true` means a
 * person did it: a command that cannot do anything says why in a message,
 * and a placed object is selected. Scripts (window.sfm) leave it out and
 * stay quiet.
 */
export interface ByHand {
  hand?: boolean;
}

/** A short message for the person using the editor (only for commands given by hand). */
function tell(o: ByHand, message: string, level: 'info' | 'success' = 'info'): void {
  if (o.hand) store.log(level, message, true);
}

/** Why an object (of this type, if given) cannot go in this cell, or null when it can. */
export function placeRefusal(cell: Cell | null, type?: ThingType): string | null {
  if (!cell) return "That's outside the map. Click inside a room.";
  if (cell.kind === 'empty') return 'Nothing is built there yet. Objects go on open floor: click inside a room.';
  if (cell.kind === 'wall') return 'Objects cannot go inside a wall. Click open floor inside a room.';
  if (cell.window) return 'Objects cannot go in a window. Click open floor inside a room.';
  if (cell.floor === OPEN) return 'That floor is an opening with nothing under it. Click solid floor.';
  if (cell.door && type && isEnemy(type)) return 'An enemy cannot stand in a doorway: the door closes there. Put it beside the door.';
  return null;
}

/** Objects that show writing: placed by hand, they get a new document and its window opens. */
const DOC_THINGS: Partial<Record<ThingType, { name: string; kind: 'note' | 'computer' }>> = {
  document: { name: 'New note', kind: 'note' },
  terminal: { name: 'Computer message', kind: 'computer' },
  computer: { name: 'Computer message', kind: 'computer' },
};

/** Why a texture dropped on the map changed nothing. */
function dropRefusal(floor: Floor, pos: CellPos, use: 'wall' | 'floor' | 'ceiling'): string {
  const cell = cellAt(floor, pos.x, pos.y)!;
  const area = use === 'wall' ? roomWalls(floor, pos) : cell.kind === 'empty' && use === 'floor' ? [0] : roomArea(floor, pos);
  if (area.length) return `Nothing changed: it already has that ${use} texture.`;
  if (cell.kind === 'empty') return 'Nothing is built there yet. Drop it on a room.';
  if (cell.kind === 'wall') return `That's a wall. Drop a ${use} texture on the floor of a room.`;
  return 'Drop it on the floor of a room, or on a wall.';
}

/**
 * An edit that may cut new doors or openings: solid furniture right in front of them moves aside (or goes, with no room
 * beside it) in the same undo step, and a toast says so.
 */
function cutWay(label: string, fn: (f: Floor) => Floor): boolean {
  let note: string | null = null;
  const ok = store.editFloor(label, (l) => {
    const next = fn(l);
    if (next === l) return next;
    const cleared = clearNewDoorways(l, next);
    note = clearedWayMessage(cleared);
    return cleared.floor;
  });
  if (ok && note) store.log('info', note, true);
  return ok;
}

/**
 * ARCH-4: what a click of the Door or Window tool would do on this cell, before the click: the map's hover and the 3D
 * view's aim say it (green, or red with why), from the same rules the click uses (doorSpot, windowSpot).
 */
export function wayToolSpot(tool: 'door' | 'window', floor: Floor, pos: CellPos): { ok: boolean; text: string; cells: CellPos[] } {
  if (tool === 'door') {
    const spot = doorSpot(floor, pos);
    if (!spot.ok) return { ok: false, text: spot.why, cells: [pos] };
    if (spot.change) return { ok: true, text: 'Click: give this door the key and look chosen above', cells: [pos] };
    if (spot.through) return { ok: true, text: 'Door here (the wall behind it is opened too)', cells: [pos, spot.through] };
    if (spot.note) return { ok: true, text: `Door here. ${spot.note}`, cells: [pos] };
    return { ok: true, text: 'Door here', cells: [pos] };
  }
  const cell = cellAt(floor, pos.x, pos.y);
  if (cell?.kind === 'floor' && cell.window) return { ok: true, text: 'Click: fill this window in', cells: [pos] };
  const spot = windowSpot(floor, pos);
  return typeof spot === 'string' ? { ok: false, text: spot, cells: [pos] } : { ok: true, text: 'Window here', cells: [pos] };
}

/** What changed when the Door tool clicks a door that already exists. */
function doorChange(old: { key: KeyColor | null; texture: string }, next: { key: KeyColor | null; texture: string }): string {
  const key = next.key ? `needs the ${next.key} key` : 'no longer needs a key';
  if (old.texture === next.texture) return `Door now ${key}.`;
  const look = `Door changed to ${texName(next.texture)}.`;
  return old.key === next.key ? look : `${look} It now ${key}.`;
}

export const commands = {
  room(rect: Rect, o: ByHand = {}): boolean {
    // With a style chosen, the room gets that style's light and furniture (the textures are the brush's).
    const preset = getRoomPreset(s().options.roomPreset);
    const ok = preset
      ? store.editFloor(`Draw ${preset.name.toLowerCase()}`, (l) => createPresetRoom(l, rect, preset.id, roomOptions()))
      : store.editFloor('Draw room', (l) => createRoom(l, rect, roomOptions()));
    if (!ok) tell(o, 'Nothing changed: a room just like that is already there.');
    return ok;
  },
  corridor(a: CellPos, b: CellPos, o: ByHand = {}): boolean {
    const ok = cutWay('Draw corridor', (l) => createCorridor(l, a, b, corridorOptions()));
    if (!ok) tell(o, 'Nothing changed: that way is already open floor.');
    return ok;
  },
  /**
   * Stairs from a towards b. By hand they fit themselves (see handStairs): they meet an area at
   * another height where they end, or climb to the floor above through an opening cut for them;
   * scripts get the stairs as dragged.
   */
  stairs(a: CellPos, b: CellPos, o: ByHand = {}): boolean {
    const floor = store.floor;
    if (!floor) return false;
    const hand = o.hand ? handStairs(a, b) : null;
    if (hand?.why) {
      tell(o, `Nothing was built: ${hand.why.charAt(0).toLowerCase()}${hand.why.slice(1)}.`);
      return false;
    }
    // By hand the stairs may start a lane over (handStairs: the side the drag leans to).
    if (hand && !hand.down) a = hand.from;
    const opts = hand?.opts ?? stairsOptions();
    const end = hand?.end ?? b;
    // Built on another floor: down to the floor below, or stacked on stairs that come up to the floor above.
    const other = !!hand && hand.on !== store.level!.floors.indexOf(floor);
    const crossed = hand?.plan ? stairsCrossing(other ? store.level!.floors[hand.on] : floor, hand.plan) : null;
    const ok = store.editLevel('Build stairs', (l) =>
      other && hand
        ? handStairsLevel(l, hand)
        : buildStairs(
            l,
            l.floors.findIndex((x) => x.id === floor.id),
            a,
            end,
            opts,
          ).level,
    );
    if (!ok && hand?.plan) tell(o, hand.plan.needs ? `${hand.label}.` : 'Nothing changed: those stairs are already there.');
    if (ok && crossed) {
      const at = (p: CellPos[]) => p.map((q) => `${q.x}, ${q.y}`).join('; ');
      const said: string[] = [];
      if (crossed.doors.length) said.push(`The stairs took the door at ${at(crossed.doors)} away.`);
      if (crossed.lifts.length) said.push(`The stairs replaced the lift at ${at(crossed.lifts)}.`);
      if (crossed.windows.length)
        said.push(
          `The window at ${at(crossed.windows)} stays, so there is no way through it: make it a door with the Door tool, or build the stairs beside it.`,
        );
      if (said.length) tell(o, `${said.join(' ')} Ctrl+Z undoes it.`);
    }
    return ok;
  },
  /**
   * Steps one at a time (the Stairs tool's "One step at a time"): a click puts down a step, or adds the next one in
   * front of the top step of a staircase; a drag from there adds one a cell. One undo step; refused, it says why.
   */
  addSteps(a: CellPos, b: CellPos, o: ByHand = {}): boolean {
    if (!store.floor || !store.level) return false;
    const s = handSteps(a, b);
    if (s.why) {
      tell(o, `Nothing was built: ${s.why}.`);
      return false;
    }
    if (!s.plan.cells.length) {
      tell(o, `${s.label}.`);
      return false;
    }
    const n = s.plan.steps;
    return store.editLevel(n === 1 ? 'Add step' : `Add ${n} steps`, (l) => handStepsLevel(l, s));
  },
  /**
   * Remove the staircase at pos (on floor `from`, by default the one being edited: the floor below
   * for stairs that come up from it). Its cells become plain floor at the height of the floor the
   * stairs start from; an opening above that was only there for them is closed. One undo step.
   */
  removeStairs(pos: CellPos, from?: number): boolean {
    const level = store.level;
    const floor = store.floor;
    if (!level || !floor) return false;
    const f = from ?? level.floors.indexOf(floor);
    const run = level.floors[f] && findStairs(level.floors[f], pos);
    if (!run) return false;
    const ok = store.editLevel('Remove stairs', (l) => removeStairs(l, f, run));
    if (ok) store.setSelection({ cells: f === level.floors.indexOf(floor) ? run.cells : [] });
    // Stairs stacked on these stay as they are (STAIRS): said, as they now start too high to step onto.
    const now = ok ? store.level?.floors[f] : null;
    const was = new Set(run.cells);
    const left = now
      ? floorStairs(now).runs.filter(
          (r) => was.has(r.beforeBottom) && now.cells[r.rows[0][0]].floorHeight - now.cells[r.beforeBottom].floorHeight > MAX_STEP_UP,
        )
      : [];
    if (left.length) {
      const at = left.map((r) => `${r.rows[0][0] % now!.width}, ${Math.floor(r.rows[0][0] / now!.width)}`).join('; ');
      store.log('info', `The stairs stacked on them stay, now with no way onto them at ${at}: build stairs up to them again, or Undo.`, true);
    }
    return ok;
  },
  /** Turn the staircase at pos around: it climbs the other way, between the same heights. */
  turnStairs(pos: CellPos): boolean {
    const level = store.level;
    const floor = store.floor;
    const run = floor && findStairs(floor, pos);
    if (!level || !floor || !run) return false;
    // Stacked on other stairs (STAIRS-2): turned around where they are, their top would be beside the stair they stand
    // on; they turn about that stair instead (a half turn: their bottom stair stays beside it), or say why they cannot.
    if (stackedOn(floor, run)) {
      const f = level.floors.indexOf(floor);
      const r = changeStairs(level, f, run, { turn: 2 }, stairsOptions().wall);
      if (!r.ok) {
        store.log('info', `The stairs did not turn: ${r.why}`, true);
        return false;
      }
      const ok = store.editLevel(r.text, () => r.level);
      if (ok) strandedNote(floor, store.level!.floors[f], run.cells);
      return ok;
    }
    return store.editFloor('Turn stairs around', (l) => turnStairs(l, run));
  },
  /** Select the whole staircase at pos (or add it to what is selected). False when pos is not on stairs. */
  selectStairs(pos: CellPos, add = false): boolean {
    const floor = store.floor;
    const run = floor && findStairs(floor, pos);
    if (!run) return false;
    const had = store.getState().selection.cells;
    // A second click on stairs already selected (all of them, or another step of them): just that step (STAIR S5).
    // The same step again: all of them again.
    const step = !add && had.length ? stepOf(floor, run, pos.y * floor.width + pos.x) : null;
    if (step && step.of > 1) {
      const mine = new Set(run.cells);
      const same = had.length === step.row.length && step.row.every((i) => had.includes(i));
      if (!same && had.every((i) => mine.has(i))) {
        store.setSelection({ cells: [...step.row].sort((p, q) => p - q) });
        return true;
      }
    }
    store.setSelection({ cells: add ? [...new Set([...had, ...run.cells])] : run.cells });
    return true;
  },
  /** The selected step (selectedStep) one height step up (by 1) or down (by -1). One undo step; refused, it says why. */
  moveStep(by: number): boolean {
    const floor = store.floor;
    const level = store.level;
    const step = floor && selectedStep(floor, s().selection.cells);
    if (!floor || !level || !step) return false;
    const f = level.floors.indexOf(floor);
    const next = moveStep(level, f, step.row, by);
    if (typeof next === 'string') {
      store.log('info', `The step did not move: ${next}.`, true);
      return false;
    }
    return store.editLevel(by > 0 ? 'Raise step' : 'Lower step', (l) => {
      const r = moveStep(l, f, step.row, by);
      return typeof r === 'string' ? l : r;
    });
  },
  /** Take the selected step out (Properties: Delete step; Delete with one step selected). One undo step. */
  deleteStep(): boolean {
    const floor = store.floor;
    const level = store.level;
    const step = floor && selectedStep(floor, s().selection.cells);
    if (!floor || !level || !step) return false;
    const f = level.floors.indexOf(floor);
    return store.editLevel('Delete step', (l) => deleteStep(l, f, step.run, step.row));
  },
  /** The map check's fix for a step that breaks its stairs (problem id "stairs-step:…"): put back at the height it needs. */
  putStepBack(id: string): string | null {
    const level = store.level;
    if (!level) return null;
    const p = stepProblems(level).find((q) => stepProblemId(q) === id);
    if (!p) return null;
    const ok = store.editLevel('Put step back', (l) => putStepBack(l, p));
    return ok ? `Step ${p.n} is back at height ${p.to}. Ctrl+Z takes it back.` : null;
  },
  /**
   * Put a door in a cell. By hand, clicking a door that is already there gives
   * it the chosen key and texture (one undo step) and says what changed.
   */
  door(pos: CellPos, o: ByHand = {}): boolean {
    const floor = store.floor;
    const cell = floor && cellAt(floor, pos.x, pos.y);
    if (!floor || !cell) {
      tell(o, "That's outside the map. Click a wall or a gap inside the map.");
      return false;
    }
    const want = doorOptions();
    if (o.hand && cell.door) {
      const old = cell.door;
      if (old.key === want.key && old.texture === want.texture) return false;
      const ok = store.editFloor('Change door', (l) =>
        updateCells(l, [cellIndex(l, pos.x, pos.y)], (c) => (c.door ? { ...c, door: { ...c.door, key: want.key, texture: want.texture } } : c)),
      );
      if (ok) tell(o, doorChange(old, want), 'success');
      return ok;
    }
    // ARCH-4: by hand, where a door can go is checked first (doorSpot), and why not is said; a wall two cells thick is
    // opened right through. Scripts place it as asked, as before.
    const spot = o.hand ? doorSpot(floor, pos) : null;
    if (spot && !spot.ok) {
      tell(o, spot.why);
      return false;
    }
    const through = spot?.ok ? spot.through : null;
    const ok = cutWay('Place door', (l) => {
      const next = placeDoor(l, pos, want);
      return through ? openBehindDoor(next, pos, through) : next;
    });
    if (ok && through) tell(o, 'The wall is two cells thick here: the door was put in and the wall behind it opened.', 'success');
    else if (ok && spot?.ok && spot.note) tell(o, `Door put in. ${spot.note}`);
    return ok;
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
    opts: { toward?: number; props?: Record<string, string | number | boolean> } & ByHand = {},
  ): boolean {
    const floor = store.floor;
    const level = store.level;
    if (!floor || !level) return false;
    const cell = cellAt(floor, pos.x, pos.y);
    if (opts.hand && isWallThing(type) && cell?.kind === 'wall') {
      // A switch, sign or computer clicked onto the wall itself: it goes on the floor in front of that
      // wall (on the side clicked, when both sides are open), facing it.
      const dirs = [
        [270, 0, -1],
        [0, 1, 0],
        [90, 0, 1],
        [180, -1, 0],
      ] as const;
      const first = Math.max(
        0,
        dirs.findIndex(([a]) => a === opts.toward),
      );
      for (const [a, dx, dy] of [...dirs.slice(first), ...dirs.slice(0, first)]) {
        const n = { x: pos.x + dx, y: pos.y + dy };
        if (!placeRefusal(cellAt(floor, n.x, n.y), type)) return commands.placeThing(n, type, { ...opts, toward: (a + 180) % 360 });
      }
    }
    const refusal = placeRefusal(cell, type);
    if (refusal) {
      tell(opts, refusal);
      return false;
    }
    if (type === 'exit' && floor.things.some((t) => t.type === 'player_start' && Math.floor(t.x) === pos.x && Math.floor(t.y) === pos.y)) {
      tell(opts, 'The player starts here, so the map would end at once. Put the Level Exit where the map should end.');
      return false;
    }
    if (type === 'decoration' && !opts.props?.art) {
      tell(opts, 'Pick one of your sprites in the Decorations tab first.');
      return false;
    }
    let angle = opts.toward ?? 0;
    if (isWallThing(type) && !wallSides(floor, pos).length) {
      tell(opts, `A ${thingInfo(type).name.toLowerCase()} goes on a wall: click a floor cell right next to one.`);
      return false;
    }
    const inCell = (f: typeof floor) => f.things.find((t) => t.type !== 'player_start' && Math.floor(t.x) === pos.x && Math.floor(t.y) === pos.y);
    if (opts.hand) {
      // Clicking an object that is already there picks it instead of replacing it (and losing its settings).
      const there = inCell(floor);
      if (there && there.type === type && (type !== 'decoration' || there.props.art === opts.props?.art)) {
        store.setSelection({ things: [there.id] });
        return false;
      }
    }
    if (isEnemy(type) && opts.toward === undefined) {
      const start = findPlayerStart(level);
      if (start) {
        const a = (Math.atan2(start.thing.y - (pos.y + 0.5), start.thing.x - (pos.x + 0.5)) * 180) / Math.PI;
        angle = Math.round(a / 45) * 45;
      }
    }
    const label = `Place ${thingInfo(type).name.toLowerCase()}`;
    const writing = opts.hand && !opts.props?.doc ? DOC_THINGS[type] : undefined;
    if (!opts.hand || !writing) {
      // The first Horde entry or a Deathmatch start on a standalone map turns that type on, in the same undo step (spec 1 §4.2).
      const auto = typeFromMarker(s().project!, level, type);
      const ok = auto
        ? store.editLevel(label, (l) => {
            const n = editFloorOf(l, floor.id, (f) => placeThing(f, type, pos, angle, undefined, opts.props));
            return n === l ? l : setMapTypes(n, { [auto]: true });
          })
        : store.editFloor(label, (l) => placeThing(l, type, pos, angle, undefined, opts.props));
      if (ok && auto) store.log('info', `"${level.name}" is a ${MAP_TYPE_NAMES[auto]} map now (it has a ${thingInfo(type).name}). Change it in Map properties.`, true);
      const placed = opts.hand && inCell(store.floor ?? floor);
      if (placed && placed.type === type) {
        store.setSelection({ things: [placed.id] });
        if (ok && (type === 'sign' || type === 'sign_post')) {
          // Its words are in the Properties panel: open it with the words ready to type over.
          store.notePlaced(placed.id);
          store.focusProperties();
        }
      }
      return ok;
    }
    // A document or a computer: a new document goes with it (one undo step), and its window opens to write in.
    const doc = newDocument(writing.name, writing.kind, '');
    const levelId = level.id;
    const ok = store.edit(label, (p) =>
      replaceLevel({ ...p, story: { ...p.story, documents: [...p.story.documents, doc] } }, levelId, (l) =>
        editFloorOf(l, floor.id, (f) => placeThing(f, type, pos, angle, undefined, { ...opts.props, doc: doc.id })),
      ),
    );
    const placed = ok && inCell(store.floor ?? floor);
    if (placed) {
      store.setSelection({ things: [placed.id] });
      store.openDialog({ kind: 'story-doc', id: doc.id });
    }
    return ok;
  },
  /** Change an object's settings (difficulty, enemy numbers, switch options). undefined clears one. */
  setThingProps(id: string, patch: Record<string, string | number | boolean | undefined>, label = 'Change object'): boolean {
    // CKGEN (Block 7): giving a checkpoint a number by hand keeps the map's numbers as set ("Numbers as I set them"),
    // in the same undo step, until "Number by the player's path again".
    const floor = store.floor;
    if (patch.order !== undefined && floor?.things.some((t) => t.id === id && t.type === 'checkpoint'))
      return store.editLevel(label, (l) => {
        const n = editFloorOf(l, floor.id, (f) => setThingProps(f, id, patch));
        return n === l ? l : { ...n, checkpointNumbers: 'manual' };
      });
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
  /**
   * What a texture dragged from the library does when dropped on a cell: it
   * paints the walls, floor or ceiling of that one room (roomArea), or turns
   * an enclosed empty area into floor.
   */
  dropTexture(pos: CellPos, use: 'wall' | 'floor' | 'ceiling', texture: string, o: ByHand = {}): boolean {
    const level = store.floor;
    const cell = level && cellAt(level, pos.x, pos.y);
    if (!cell) {
      tell(o, "That's outside the map. Drop it on a room inside the map.");
      return false;
    }
    let ok: boolean;
    if (use === 'wall') {
      store.setBrush({ wall: texture });
      ok = store.editFloor(`Paint walls ${texName(texture)}`, (l) => paintRoomWalls(l, pos, texture));
    } else if (use === 'floor') {
      store.setBrush({ floor: texture });
      ok =
        cell.kind === 'empty'
          ? store.editFloor(`Paint floor ${texName(texture)}`, (l) => fillArea(l, pos, 'floor', texture, s().brush.ceiling))
          : store.editFloor(`Paint floor ${texName(texture)}`, (l) => paintRoom(l, pos, 'floor', texture));
    } else {
      store.setBrush({ ceiling: texture });
      ok = store.editFloor(`Paint ceiling ${texName(texture)}`, (l) => paintRoom(l, pos, 'ceiling', texture));
    }
    if (!ok) tell(o, dropRefusal(level, pos, use));
    return ok;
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
  /**
   * Select the room at pos: its open floor, rugs, pools, steps and a room style's centre included.
   * What "a room" is comes from project/surfaces.ts (roomCells), the same as window.sfm's
   * selectRoom and applyRoomStyle, so a click and a script always mean the same cells.
   * `add`: add it to what is selected (Shift+double-click). Not open floor (a wall, a door): no room, so nothing is selected (or added).
   */
  selectRoom(pos: CellPos, add = false): void {
    const level = store.floor;
    if (!level) return;
    const cells = roomCells(level, pos)?.area ?? [];
    if (!cells.length && add) return;
    const had = store.getState().selection.cells;
    store.setSelection({ cells: add ? [...new Set([...had, ...cells])] : cells });
  },

  // --- the look of the selected rooms (one undo step each; window.sfm has the same through api/automation.ts)
  /**
   * Give the selected rooms a look: their open floor, and the walls selected or round it (see
   * restyleRooms). `furnish`: a room style whose furniture goes in too. Returns what changed, or
   * null (and says why) when nothing is selected.
   */
  restyleSelectedRooms(label: string, look: RoomLook, furnish?: string): (RestyleResult & { rooms: number }) | null {
    const floor = store.floor;
    const rooms = floor ? roomsInSelection(floor, s().selection.cells) : [];
    if (!floor || !rooms.length) {
      store.log('info', 'Select a room first: double-click it with the Select tool (V). Shift+double-click adds more rooms.', true);
      return null;
    }
    const r = restyleRooms(floor, rooms, look, furnish);
    // Done again on the floor as it is then, if it is made again (an AI request failing: see store.stepOnto).
    store.editFloor(label, (f) => (f === floor ? r.floor : restyleRooms(f, rooms, look, furnish).floor));
    return { ...r, rooms: rooms.filter((x) => x.area.length).length };
  },
  /** Paint a picked texture on the selected rooms' floors, ceilings or walls. */
  applyTextureToRooms(slot: 'wall' | 'floor' | 'ceiling', id: string): boolean {
    if (id === OPEN) {
      store.log('info', 'A hole in the floor is drawn cell by cell with the Floor tool, not over whole rooms.', true);
      return false;
    }
    const r = commands.restyleSelectedRooms(`${slot === 'wall' ? 'Walls' : slot === 'floor' ? 'Floor' : 'Ceiling'}: ${surfaceName(id)}`, { [slot]: id });
    if (!r) return false;
    const n = slot === 'wall' ? r.walls : r.cells;
    store.log('info', n ? `${surfaceName(id)} is on ${roomsWord(r.rooms)} now.` : `The selected rooms already have ${surfaceName(id)}.`, true);
    return n > 0;
  },
  /** Give the selected rooms a room style's floor, ceiling and walls (`parts`), and its furniture only when asked. */
  applyRoomStyleToRooms(styleId: string, parts: readonly ('floor' | 'ceiling' | 'wall')[], furniture: boolean): boolean {
    const p = getRoomPreset(styleId);
    if (!p) return false;
    const look: RoomLook = {};
    for (const part of parts) look[part] = p[part];
    const r = commands.restyleSelectedRooms(`Room style: ${p.name.toLowerCase()}`, look, furniture ? p.id : undefined);
    if (!r) return false;
    const changed = r.cells + r.walls + r.furniture;
    store.log(
      'info',
      changed
        ? `${roomsWord(r.rooms, true)} ${r.rooms === 1 ? 'has' : 'have'} the ${p.name.toLowerCase()} look now${r.furniture ? `, with ${r.furniture} piece${r.furniture === 1 ? '' : 's'} of furniture` : ''}.`
        : `The selected rooms already have the ${p.name.toLowerCase()} look.`,
      true,
    );
    return changed > 0;
  },
  /** Put the selected rooms' floor, ceiling and walls back to the textures a new room gets. Light, doors and objects stay. */
  resetRoomTextures(): boolean {
    const look: RoomLook = { floor: SURFACE_DEFAULTS.floor, ceiling: SURFACE_DEFAULTS.ceiling, wall: SURFACE_DEFAULTS.wall };
    const r = commands.restyleSelectedRooms('Reset room textures', look);
    if (!r) return false;
    store.log(
      'info',
      r.cells + r.walls
        ? `${roomsWord(r.rooms, true)} ${r.rooms === 1 ? 'has' : 'have'} the default textures again.`
        : 'The selected rooms already have the default textures.',
      true,
    );
    return r.cells + r.walls > 0;
  },
  /**
   * Replace a texture wherever it is used on some surfaces (see replaceTextures), on this map or
   * on every map. One undo step. Returns how many places changed, on how many maps.
   * `levelId` (FXA): "this map" is that one (the map the dialog was opened on, even if a script switched map meanwhile).
   */
  replaceTextureEverywhere(
    from: string,
    to: string,
    surfaces: readonly Surface[],
    allMaps: boolean,
    levelId?: string | null,
  ): { replaced: number; maps: number } {
    const project = s().project;
    const level = levelId ? (project?.levels.find((l) => l.id === levelId) ?? null) : store.level;
    if (!project || !level || from === to) return { replaced: 0, maps: 0 };
    let replaced = 0;
    let maps = 0;
    const replace = (project: Project): Project => ({
      ...project,
      levels: project.levels.map((l) => {
        if (!allMaps && l.id !== level.id) return l;
        // PBS: on every map, a locked generated map is left as it is (its content changes only by Regenerate).
        if (allMaps && l.generated?.locked) return l;
        let n = 0;
        const floors = l.floors.map((f) => {
          const r = replaceTextures(f, from, to, textureExists, { surfaces });
          for (const x of surfaces) n += r.counts[x];
          return r.floor;
        });
        if (!n) return l;
        replaced += n;
        maps++;
        return { ...l, floors };
      }),
    });
    const next = replace(project);
    // Done again on the project as it is then, if it is made again (an AI request failing: see store.stepOnto).
    // PBS: refused (a locked map, editing held): nothing was replaced, and the note said why.
    if (replaced && !store.edit(`Replace ${surfaceName(from)}`, (p) => (p === project ? next : replace(p)), level.id)) return { replaced: 0, maps: 0 };
    store.log(
      'info',
      replaced
        ? `${surfaceName(to)} is in place of ${surfaceName(from)} in ${replaced} place${replaced === 1 ? '' : 's'}${allMaps ? ` on ${maps} map${maps === 1 ? '' : 's'}` : ''}.`
        : `${surfaceName(from)} is not used there.`,
      true,
    );
    return { replaced, maps };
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
    return commands.eraseSelection(true);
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
    let left = 0;
    const ok = store.editFloor('Paste', (l) => {
      const r = pasteArea(l, clip, pos);
      // Objects go only where the Place Object tool could put them: not into a wall, a window or empty space (an enemy not into a doorway).
      const bad = new Set(
        r.floor.things.filter((t) => r.things.includes(t.id) && placeRefusal(cellAt(r.floor, Math.floor(t.x), Math.floor(t.y)), t.type)).map((t) => t.id),
      );
      left = bad.size;
      const things = r.things.filter((id) => !bad.has(id));
      picked = { cells: r.cells, things };
      if (!r.cells.length && !things.length) return l;
      return bad.size ? { ...r.floor, things: r.floor.things.filter((t) => !bad.has(t.id)) } : r.floor;
    });
    if (ok) store.setSelection(picked);
    if (left)
      store.log(
        'info',
        `${left === 1 ? 'An object was' : `${left} objects were`} left out: objects go on open floor, not in walls or empty space, and enemies not in doorways.`,
        true,
      );
    return ok;
  },
  /**
   * Erase the selected cells and delete the selected objects. Only stairs selected (Del on a
   * staircase, Erase on a stair cell): the stairs go back to plain floor first, like taking away the
   * top thing, and stay selected; erasing again makes empty space. `plain`: always erase (Cut).
   */
  eraseSelection(plain = false, wholeStairs = false): boolean {
    const level = store.floor;
    const { selection } = s();
    if (!level) return false;
    // One step selected (a second click on stairs): only that step goes (STAIR S5). ARCH-5: not for the right-click
    // menu's "Erase this cell" on a stair nobody picked a step of (wholeStairs): that takes the stairs back to plain
    // floor first, as the right-click eraser and Del on a staircase do.
    if (!plain && !wholeStairs && !selection.things.length && selectedStep(level, selection.cells)) return commands.deleteStep();
    if (!plain && selection.cells.length && !selection.things.length) {
      const { runs, of } = floorStairs(level);
      if (selection.cells.every((i) => of[i] >= 0)) {
        const picked = [...new Set(selection.cells.map((i) => runs[of[i]]))];
        const reps = picked.map((r) => ({ x: r.cells[0] % level.width, y: Math.floor(r.cells[0] / level.width) }));
        return store.editLevel('Remove stairs', (l) =>
          eraseWithStairs(
            l,
            l.floors.findIndex((x) => x.id === level.id),
            reps,
            [],
          ),
        );
      }
      // FXA: only openings over stairs that come up from the floor below (Del on them on Floor 2): those
      // stairs go and the opening closes, as the Erase tool does there, not a hole of empty space over them.
      const lv = store.level;
      const f = lv ? lv.floors.findIndex((x) => x.id === level.id) : -1;
      const at = (i: number) => ({ x: i % level.width, y: Math.floor(i / level.width) });
      const overStairs = (i: number) =>
        level.cells[i].kind === 'floor' && level.cells[i].floor === OPEN && stairsAt(lv!, f, at(i)).some((x) => x.floor === f - 1);
      if (lv && f > 0 && selection.cells.every(overStairs))
        return store.editLevel('Remove stairs', (l) => eraseWithStairs(l, f, [], [], selection.cells.map(at)));
    }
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
        // Kept in the range a map can hold (as when the project is opened again).
        next.to = clampHeight(Math.round(next.to));
        if (next.to === c.floorHeight) next.to = c.floorHeight + (lift.to !== undefined && lift.to < c.floorHeight ? -1 : 1);
        if (!next.touch) delete next.touch;
        // A lift holds no water (the map would drop it when opened again).
        const { water: _w, ...dry } = c;
        return { ...dry, lift: next };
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
    return cutWay('Change door', (l) => {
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
