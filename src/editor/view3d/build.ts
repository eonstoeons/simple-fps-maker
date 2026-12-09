/**
 * Build mode: the map's tools in the 3D view, and picking up, moving, turning, copying and deleting
 * objects there.
 *
 * A click goes to the active tool through the same tool input as the map (map/toolInput.ts), so it
 * makes the same change, with the same undo step, message and refusal. Moving objects is the 3D view's
 * own (they follow the pointer); every change is one undo step, on the floor it happens on.
 */
import { decorationProps } from '../../assets/builtin';
import { editFloor, findPlayerStart } from '../../project/maps';
import { normAngle, removeThings, updateThing, wallSides } from '../../project/ops';
import { SPAN_ROOF, spanAt, type Space } from '../../project/space';
import { UNIT } from '../../runtime/mesh';
import { isEnemy, isWallThing, thingInfo } from '../../project/things';
import type { CellPos, Floor, Level, Thing, ThingType } from '../../project/types';
import { commands, placeRefusal, selectedStep, wayToolSpot } from '../commands';
import type { Ghost as MapGhost } from '../map/render';
import { brushProps, exitAt, inMap, placeExactly, START_ON_EXIT, ToolInput, towardFrom, type ToolKeys, type ToolPoint } from '../map/toolInput';
import { EDGE_TEXT, peelCeiling, peelCell } from '../map/peel';
import { climbsToward } from '../../project/stairsEdit';
import { editStairs, selectedStairs, stairsPreview } from '../stairsEdit';
import { store } from '../store';
import { toolInfo } from '../tools';
import type { Brush, ToolId } from '../types';
import type { ViewCamera } from './camera';
import { pickFace, pickPillar, snapSpot, turnStep, wheelTurn, type FaceHit, type Pillar, type Ray } from './pick';
import { view3d, type Held } from './state';

/** Tools used with a click in Build mode (a press that moves looks round instead). The others draw with a drag, as on the map; Grab only looks. */
export const CLICK_TOOLS: ReadonlySet<ToolId> = new Set<ToolId>(['thing', 'exit', 'start', 'pick', 'door', 'window', 'fill', 'erase']);
export const drawsWithDrag = (tool: ToolId): boolean => tool !== 'hand' && !CLICK_TOOLS.has(tool);
/** Tools that take an object pointed at: pick it up (Select: select it, and a drag moves it, as on the map). */
const OBJECT_TOOLS: ReadonlySet<ToolId> = new Set<ToolId>(['thing', 'exit', 'start', 'select', 'erase']);
const PAINT_TOOLS: ReadonlySet<ToolId> = new Set<ToolId>(['wall', 'floor', 'ceiling']);

/** What the pointer is on, and what a click would do there. */
export interface Target {
  kind: 'floor' | 'wall' | 'ceiling' | 'object' | 'none';
  /** Where what is in hand would stand (cells: snapped as Snap says), and its height (height steps). */
  x: number;
  y: number;
  z: number;
  /** The spot the pointer is on, not snapped (cells). */
  hx: number;
  hy: number;
  /** The storey (index), for a face or an object. */
  floor: number;
  /** The cell a click acts on (a switch put on a wall: the floor in front of it). */
  cell: CellPos | null;
  /** A wall's face: its own cell, the way to it from the cell in front, and how high it goes. */
  face: FaceHit | null;
  /** The object pointed at. */
  id: string | null;
  /** Which way what is in hand would face there (degrees: 0 east, 90 south): a switch against its wall, an enemy toward the player start. */
  angle: number;
  ok: boolean;
  /** Why not, in plain words. */
  why: string | null;
  /** A click goes to the active tool even where it would refuse: the tool then says why, in its own words. */
  act: boolean;
  /** The Eraser: what a click takes away ("Erase: this door (leaves a doorway)"). */
  does?: string | null;
  /** The edge of the level (a face towards empty space or the map's border): nothing to select or delete there. */
  edge?: boolean;
  /** A floor that is the top of a building (its roof, seen from above). */
  roof?: boolean;
}

type Hand = { type: ThingType; props: Thing['props']; angle: number | null; name: string };

/**
 * Building together (editor/coop): what one player's crosshair is on is worked out with that player's own tool, brush,
 * floor and hand (aimAs), leaving the editor's own as they are. Outside aimAs: the editor's own, as always.
 */
export interface AimContext {
  tool: ToolId;
  brush: Brush;
  /** The floor that player is building on (null: the map's first). */
  floorId: string | null;
  build: { on: boolean; snap: boolean; held: Held | null; placeAngle: number | null };
}
let aimCtx: AimContext | null = null;

/** Work out aim(), inHand() and handText() for a player's own tool, brush, floor and hand. */
export function aimAs<T>(c: AimContext, fn: () => T): T {
  const was = aimCtx;
  aimCtx = c;
  try {
    return fn();
  } finally {
    aimCtx = was;
  }
}
const toolNow = (): ToolId => aimCtx?.tool ?? store.getState().tool;
const buildNow = (): AimContext['build'] => aimCtx?.build ?? view3d.build;
const brushNow = (): Brush => aimCtx?.brush ?? store.getState().brush;
/** The floor being edited (aimAs: that player's). */
const floorNow = (level: Level): Floor | null =>
  aimCtx ? (level.floors.find((f) => f.id === aimCtx!.floorId) ?? level.floors[0] ?? null) : store.floor;

/** What a click puts down: the object picked up, a copy, or what the active tool places (null: the tool places nothing). */
export function inHand(): Hand | null {
  const b = buildNow();
  if (b.held) return { type: b.held.type, props: b.held.props, angle: b.held.angle, name: thingInfo(b.held.type).name };
  const s = { tool: toolNow(), brush: brushNow() };
  if (s.tool === 'thing')
    return {
      type: s.brush.thing,
      props: (aimCtx ? (s.brush.thing === 'decoration' && s.brush.art ? decorationProps(s.brush.art) : undefined) : brushProps()) ?? {},
      angle: b.placeAngle,
      name: s.brush.thing === 'decoration' ? 'Decoration' : thingInfo(s.brush.thing).name,
    };
  if (s.tool === 'exit') return { type: 'exit', props: {}, angle: null, name: thingInfo('exit').name };
  if (s.tool === 'start') {
    const start = store.level && findPlayerStart(store.level)?.thing;
    return { type: 'player_start', props: {}, angle: b.placeAngle ?? start?.angle ?? 0, name: 'Player start' };
  }
  return null;
}

/** What the box over the 3D view says is in hand. */
export function handText(): string {
  const b = buildNow();
  const hand = inHand();
  if (b.held?.kind === 'move') return `Holding: ${hand!.name}`;
  if (b.held?.kind === 'copy') return `Copy of: ${hand!.name}`;
  const tool = toolNow();
  if (tool === 'thing') return `Placing: ${hand!.name}`;
  if (tool === 'hand') return 'Grab: drag to look round';
  return drawsWithDrag(tool) ? `${toolInfo(tool).name}: click or drag` : toolInfo(tool).name;
}

/** Where a thing is: its floor's index, and the thing. */
function findThing(level: Level, id: string): { f: number; thing: Thing } | null {
  for (let f = 0; f < level.floors.length; f++) {
    const thing = level.floors[f].things.find((t) => t.id === id);
    if (thing) return { f, thing };
  }
  return null;
}

/** The way the map's tool turns a switch or a sign: the side asked for if a wall is there, else the first wall (ops.placeThing). */
function wallAngle(level: Level, f: number, cell: CellPos, toward: number): number {
  const sides = wallSides(level.floors[f], cell);
  return sides.includes(normAngle(toward)) ? normAngle(toward) : (sides[0] ?? normAngle(toward));
}

/** What the ray under the pointer meets, and what a click would do there (the Eraser: which layer it takes). */
export function aim(level: Level, space: Space, ray: Ray, pillars: readonly { id: string; floor: number; pillar: Pillar }[]): Target {
  const t = aimAt(level, space, ray, pillars);
  const tool = toolNow();
  // The edge of the level: the Eraser and Select say so, and never act there (other tools build on the empty cell, as on the map).
  if (t.edge && !buildNow().held && (tool === 'erase' || tool === 'select')) return { ...t, ok: false, act: false, why: EDGE_TEXT, does: EDGE_TEXT };
  if (tool !== 'erase' || buildNow().held || t.kind === 'none') return t;
  const p = peel(level, t);
  if (!p) return { ...t, ok: false, act: false, why: 'Nothing to erase there.', does: null };
  return { ...t, ok: !p.refuse, act: !p.refuse, why: p.refuse ? p.text : null, does: p.text };
}

/** The storey being edited, as an index into `level`'s floors (-1: none). */
const editingIn = (level: Level): number => level.floors.findIndex((f) => f.id === (aimCtx ? floorNow(level)?.id : store.floor?.id));

function aimAt(level: Level, space: Space, ray: Ray, pillars: readonly { id: string; floor: number; pillar: Pillar }[]): Target {
  const b = buildNow();
  const tool = toolNow();
  const hit = pickFace(level, space, ray, undefined, editingIn(level));
  const none: Target = {
    kind: 'none',
    x: 0,
    y: 0,
    z: 0,
    hx: 0,
    hy: 0,
    floor: -1,
    cell: null,
    face: null,
    id: null,
    angle: 0,
    ok: false,
    why: 'Point at the map.',
    act: false,
  };
  if (!b.held && OBJECT_TOOLS.has(tool)) {
    const p = pickPillar(
      ray,
      pillars.map((q) => q.pillar),
    );
    if (p && (!hit || p.t <= hit.t + 0.05)) {
      const q = pillars[p.index];
      const at = { x: q.pillar.x, y: q.pillar.y };
      const cell = { x: Math.floor(at.x), y: Math.floor(at.y) };
      return { ...none, kind: 'object', ...at, hx: at.x, hy: at.y, z: q.pillar.y0 * 8, floor: q.floor, cell, id: q.id, ok: true, why: null, act: true };
    }
  }
  const hand = inHand();
  if (!hit) {
    // Empty space: a drawing tool (a room, say) works on the plane of the floor being edited, as on the map.
    const floor = floorNow(level);
    const f = floor ? level.floors.indexOf(floor) : -1;
    if (hand || b.held || tool === 'hand' || !floor || f < 0 || !(ray.d[1] < 0)) return none;
    const at = (floor.elevation * UNIT - ray.o[1]) / ray.d[1];
    if (!(at > 0) || at > 400) return none;
    const x = ray.o[0] + ray.d[0] * at;
    const y = ray.o[2] + ray.d[2] * at;
    const cell = { x: Math.floor(x), y: Math.floor(y) };
    const inside = inMap(floor, cell);
    return {
      ...none,
      kind: 'floor',
      x,
      y,
      z: floor.elevation,
      hx: x,
      hy: y,
      floor: f,
      cell,
      ok: inside,
      why: inside ? null : "That's outside the map.",
      act: inside,
    };
  }
  const base: Target = {
    kind: hit.face,
    x: hit.x,
    y: hit.y,
    z: hit.z,
    hx: hit.x,
    hy: hit.y,
    floor: hit.floor,
    cell: hit.cell,
    face: hit.face === 'wall' ? hit : null,
    id: null,
    angle: normAngle(hand?.angle ?? 0),
    ok: false,
    why: null,
    act: false,
    edge: !!hit.edge,
    roof: hit.roof,
  };
  if (tool === 'hand' && !b.held) return { ...base, why: 'The Grab tool only looks round here: pick another tool to build.' };
  // Pick Textures: any face.
  if (!b.held && tool === 'pick') {
    const floor = level.floors[hit.floor];
    const c = floor?.cells[hit.cell.y * floor.width + hit.cell.x];
    return { ...base, ok: !!c && c.kind !== 'empty', why: c?.kind === 'empty' ? 'Nothing is built there to pick textures from.' : null, act: true };
  }
  if (!hand) {
    // Any other tool: the cell pointed at (a wall's own cell), as clicking it on the map.
    const floor = level.floors[hit.floor];
    const inside = !!floor && inMap(floor, hit.cell);
    // ARCH-4: the Door and Window tools: green where the click puts one, red with why not (the map's rules).
    if (inside && (tool === 'door' || tool === 'window')) {
      const v = wayToolSpot(tool, floor, hit.cell);
      return { ...base, ok: v.ok, why: v.ok ? null : v.text, does: v.text, act: v.ok };
    }
    return { ...base, ok: inside, why: inside ? null : "That's outside the map.", act: inside };
  }
  // Putting something down: on a floor; a switch or a sign also on the wall pointed at (on the floor in front of it).
  if (hit.face === 'wall' && isWallThing(hand.type) && hit.front && hit.toward !== null) {
    const f = hit.floor;
    const cell = hit.front;
    // Where the map's tool would take it: the spot next to that wall in the cell in front.
    const dx = hit.toward === 0 ? 0.49 : hit.toward === 180 ? -0.49 : 0;
    const dy = hit.toward === 90 ? 0.49 : hit.toward === 270 ? -0.49 : 0;
    const why = whyNot(level, f, cell, hand.type, hand.props);
    const sides = level.floors[f] ? wallSides(level.floors[f], cell) : [];
    const angle = b.held ? wallFacing(sides, hit.toward) : wallAngle(level, f, cell, hit.toward);
    return {
      ...base,
      kind: 'floor',
      x: cell.x + 0.5,
      y: cell.y + 0.5,
      z: hit.bottom,
      hx: cell.x + 0.5 + dx,
      hy: cell.y + 0.5 + dy,
      cell,
      angle,
      ok: !why,
      why,
      act: !b.held,
    };
  }
  // The wall's own cell, as clicking it on the map (the tool refuses, in its words); not the player start (the map would put it in the wall).
  if (hit.face === 'wall')
    return { ...base, why: 'Objects cannot go inside a wall. Click open floor inside a room.', act: !b.held && hand.type !== 'player_start' };
  if (hit.face === 'ceiling') return { ...base, why: 'That is a ceiling. Point at a floor.' };
  if (hit.roof) return { ...base, why: 'That is the top of a building. Objects go on a floor inside a room.' };
  const f = hit.floor;
  const cell = hit.cell;
  // A switch or a sign (and the player start, as on the map) goes in the middle of its cell, even when placing freely.
  const spot = snapSpot(hit.x, hit.y, b.snap || isWallThing(hand.type) || (!b.held && hand.type === 'player_start'));
  const why = whyNot(level, f, cell, hand.type, hand.props);
  let angle = hand.angle;
  if (isWallThing(hand.type))
    angle = b.held
      ? wallFacing(level.floors[f] ? wallSides(level.floors[f], cell) : [], hand.angle ?? 0)
      : wallAngle(level, f, cell, towardFrom(hit.x, hit.y, cell));
  else if (angle === null && isEnemy(hand.type)) {
    // As on the map: a new enemy faces the player start.
    const start = findPlayerStart(level)?.thing;
    if (start) angle = Math.round(Math.atan2(start.y - (cell.y + 0.5), start.x - (cell.x + 0.5)) / (Math.PI / 4)) * 45;
  }
  return { ...base, x: spot.x, y: spot.y, cell, angle: normAngle(angle ?? 0), ok: !why, why, act: !b.held };
}

/** The editor's own refusals for this object in this cell (as the map's tools give them). */
function whyNot(level: Level, f: number, at: CellPos, type: ThingType, props: Thing['props']): string | null {
  const floor = level.floors[f];
  if (!floor || !inMap(floor, at)) return "That's outside the map. Point inside a room.";
  if (type === 'player_start') return exitAt(floor, at) ? START_ON_EXIT : null;
  const cell = floor.cells[at.y * floor.width + at.x];
  const refusal = placeRefusal(cell ?? null, type);
  if (refusal) return refusal;
  if (type === 'decoration' && !props.art) return 'Pick one of your sprites in the Decorations tab first.';
  if (isWallThing(type) && !wallSides(floor, at).length)
    return `A ${thingInfo(type).name.toLowerCase()} goes on a wall: point at a floor cell right next to one.`;
  if (type === 'exit' && floor.things.some((t) => t.type === 'player_start' && Math.floor(t.x) === at.x && Math.floor(t.y) === at.y))
    return 'The player starts here, so the map would end at once. Put the Level Exit where the map should end.';
  return null;
}

// ---------------------------------------------------------------- changes (each one undo step)

const nameOf = (type: ThingType) => thingInfo(type).name.toLowerCase();

/** A switch or a sign moved by hand: the wall beside its cell nearest the way it was turned. */
function wallFacing(sides: number[], angle: number): number {
  if (!sides.length) return normAngle(angle);
  const off = (a: number) => Math.abs(((a - angle + 540) % 360) - 180);
  return sides.reduce((best, a) => (off(a) < off(best) ? a : best), sides[0]);
}

/** What a drag with a drawing tool would make (a room, stairs, a selection box), shown until let go, as on the map. */
export const drawn: { level: Floor | null; ghost: MapGhost | null; floor: number; z: number } = { level: null, ghost: null, floor: -1, z: 0 };

/** The 3D view's own tool input (the map has its own). */
const tools3d = new ToolInput((level, ghost) => {
  drawn.level = level;
  drawn.ghost = ghost;
});

/**
 * Selected stairs being dragged with the Select tool (the owner's spec 7, §13): where the press was, on
 * the plane of the stair pressed, and how far they are moved now.
 */
let moving: { z: number; from: CellPos; by: CellPos } | null = null;

/** A drag with a drawing tool under way (or selected stairs being moved). */
export const drawing = (): boolean => tools3d.active || !!moving;

/**
 * The selection last made in the 3D view (the store makes a new one on every change). In Map + 3D, Delete
 * with the pointer off the 3D half still deletes it the 3D view's way (Q3D-1: it took the map's rule, so a
 * wall selected in 3D became empty space, which 3D draws as the edge of the level: "another wall").
 */
let madeIn3d: object | null = null;
const noteSelection = () => {
  if (store.getState().tool === 'select') madeIn3d = store.getState().selection;
};
export function selectedIn3d(): boolean {
  const s = store.getState().selection;
  return s === madeIn3d && s.cells.length + s.things.length > 0;
}

/**
 * Del, Backspace and the Erase buttons (the Select bar's, Properties'): in the 3D view (or what was selected in
 * the 3D half of Map + 3D) the 3D view's rule, else the map's. Q3D-3: the buttons took the map's rule in 3D, so a
 * wall selected there became empty space, drawn in 3D as the edge of the level (a "wall" that cannot be deleted).
 */
export function deleteHere(): boolean {
  const mode = store.getState().viewMode;
  return mode === '3d' || (mode === 'split' && selectedIn3d()) ? deleteSelection() : commands.eraseSelection();
}

/** The ghost of the stairs moved by `by`: where they would go, green, or red with why not. */
function stairsGhost(by: CellPos): MapGhost {
  const r = stairsPreview({ move: by });
  const n = Math.abs(by.x) + Math.abs(by.y);
  const way = [by.y < 0 ? `${-by.y} north` : by.y > 0 ? `${by.y} south` : '', by.x > 0 ? `${by.x} east` : by.x < 0 ? `${-by.x} west` : '']
    .filter(Boolean)
    .join(', ');
  const label = !r
    ? ''
    : !n
      ? 'Drag to move the stairs'
      : !r.ok
        ? `Can't move them there: ${r.why}`
        : `Move stairs ${way} (still climbing ${climbsToward(r.shape)})`;
  return { cells: r?.cells ?? [], label, labelAt: r?.cells.at(-1), tone: r && !r.ok && n ? 'invalid' : 'normal' };
}

/** A press with a drawing tool (or Select): the tool starts there, as a press on the map. */
export function startDrawing(t: Target, keys: ToolKeys): void {
  const floor = store.level?.floors[t.floor];
  if (!t.cell || !floor || (!t.ok && !t.act)) {
    // Select on nothing (the sky, outside the map, the edge of the level): nothing is selected any more.
    if (store.getState().tool === 'select') store.clearSelection();
    if (t.why) store.log('info', t.why, true);
    return;
  }
  drawn.floor = t.floor;
  drawn.z = t.kind === 'wall' && t.face ? t.face.bottom : t.z;
  // A press on stairs already selected, with Select: a drag moves them (a click leaves them as they are).
  const sel = store.getState().tool === 'select' && t.kind !== 'object' && !isCeiling(t) ? selectedStairs() : null;
  if (sel && sel.f === t.floor && sel.run.cells.includes(t.cell.y * floor.width + t.cell.x)) {
    moving = { z: t.z, from: t.cell, by: { x: 0, y: 0 } };
    drawn.z = sel.run.base;
    drawn.level = null;
    drawn.ghost = stairsGhost(moving.by);
    view3d.changed();
    return;
  }
  picked =
    store.getState().tool === 'select' && t.kind !== 'object' ? { floorId: floor.id, i: t.cell.y * floor.width + t.cell.x, ceiling: isCeiling(t) } : null;
  tools3d.press({ floorId: floor.id, mx: t.hx, my: t.hy, cell: t.cell, thing: t.kind === 'object' ? (t.id ?? undefined) : undefined }, 0, keys);
  noteSelection();
  view3d.changed();
}

/** The pointer moved with the press held: painting follows the surfaces of that storey; a shape, its floor's plane. */
export function drawTo(level: Level, space: Space, ray: Ray, keys: ToolKeys): void {
  const floor = level.floors[drawn.floor];
  if (moving && floor) {
    // On the plane of the stair pressed, so the stairs stay under the pointer as it goes.
    const t = (moving.z * UNIT - ray.o[1]) / ray.d[1];
    if (!(t > 0) || !Number.isFinite(t)) return;
    const by = { x: Math.floor(ray.o[0] + ray.d[0] * t) - moving.from.x, y: Math.floor(ray.o[2] + ray.d[2] * t) - moving.from.y };
    if (by.x === moving.by.x && by.y === moving.by.y) return;
    moving.by = by;
    drawn.ghost = stairsGhost(by);
    view3d.changed();
    return;
  }
  if (!tools3d.active || !floor) return;
  const tool = store.getState().tool;
  // (ARCH-1: a Select drag follows the surface under the pointer too, not the plane of the face pressed: from a door or a
  // wall, that plane, the wall's foot, is met far behind it.)
  let hit = PAINT_TOOLS.has(tool) || tool === 'stairs' || tool === 'select' ? pickFace(level, space, ray, undefined, editingIn(level)) : null;
  // Stairs end on the floor under the pointer (a raised platform, the far end of a room), not where the pointer's line
  // meets the plane they start on, which lies beyond anything higher; off a floor of that storey, that plane.
  if (tool === 'stairs' && hit && hit.face !== 'floor') hit = null;
  let x: number;
  let y: number;
  if (hit && hit.floor === drawn.floor) ({ x, y } = hit);
  else {
    const t = (drawn.z * UNIT - ray.o[1]) / ray.d[1];
    if (!(t > 0) || !Number.isFinite(t)) return;
    x = ray.o[0] + ray.d[0] * t;
    y = ray.o[2] + ray.d[2] * t;
  }
  const cell = hit && hit.floor === drawn.floor ? hit.cell : { x: Math.floor(x), y: Math.floor(y) };
  tools3d.move({ floorId: floor.id, mx: x, my: y, cell }, keys);
}

/** Let go (`done` false: the drag was dropped; what was painted stays, a room not let go is not built). */
export function endDrawing(done: boolean): void {
  if (moving) {
    const { by, from } = moving;
    moving = null;
    drawn.level = null;
    drawn.ghost = null;
    // Let go where they fit: moved, one undo step (where they do not, editStairs says why and nothing changes).
    if (done && (by.x || by.y)) editStairs({ move: by });
    // A click on them (not moved): the step clicked, as a second click on stairs on the map (STAIR S5).
    else if (done && commands.selectStairs(from)) noteSelection();
    view3d.refresh?.();
    view3d.changed();
    return;
  }
  if (!tools3d.active) return;
  tools3d.release(done);
  noteSelection();
  drawn.level = null;
  drawn.ghost = null;
  view3d.refresh?.();
  view3d.changed();
}

/** A click in Build mode: pick up the object pointed at, put down what is in hand, or use the active tool there. */
export function click(t: Target): void {
  const b = view3d.build;
  if (!b.held && store.getState().tool === 'erase') return eraseAt(t);
  if (t.kind === 'object' && !b.held && t.id) return pickUp(t.id);
  const level = store.level;
  const floor = level?.floors[t.floor];
  if (!t.cell || !floor || (!t.ok && !t.act)) {
    if (t.why) store.log('info', t.why, true);
    return;
  }
  if (b.held?.kind === 'move') return drop(t);
  if (b.held?.kind === 'copy') return putCopy(t, floor.id);
  // The active tool, as a press and a release on the map.
  const tool = store.getState().tool;
  const p: ToolPoint = {
    floorId: floor.id,
    mx: t.hx,
    my: t.hy,
    cell: t.cell,
    angle: tool === 'start' || (tool === 'thing' && b.placeAngle !== null) ? t.angle : undefined,
    exact: !b.snap && tool !== 'start',
  };
  tools3d.press(p, 0, { shift: false, ctrl: false, alt: false });
  tools3d.release(true);
  view3d.refresh?.();
  view3d.changed();
}

/** Pick an object up: it follows the pointer until a click puts it down (or Esc puts it back). */
export function pickUp(id: string): void {
  const level = store.level;
  const found = level && findThing(level, id);
  if (!level || !found) return;
  const { f, thing } = found;
  const floorId = level.floors[f].id;
  store.switchFloor(floorId);
  store.setSelection({ things: [id] });
  madeIn3d = store.getState().selection;
  view3d.build.held = { kind: 'move', id, floorId, type: thing.type, props: thing.props, angle: thing.angle };
  view3d.changed();
}

/** Esc: what is in hand goes back (a picked-up object stays where it was; a copy is dropped). */
export function cancel(): void {
  if (!view3d.build.held) return;
  view3d.build.held = null;
  view3d.changed();
}

/** Put a picked-up object down at the target: one "Move" step (it may change floors). */
function drop(t: Target): void {
  const level = store.level;
  const held = view3d.build.held;
  if (!level || held?.kind !== 'move') return;
  const found = findThing(level, held.id);
  if (!found) return cancel();
  const to = level.floors[t.floor];
  const angle = t.angle;
  const thing = found.thing;
  const same = found.f === t.floor && thing.x === t.x && thing.y === t.y;
  const label = `${same ? 'Turn' : 'Move'} ${nameOf(held.type)}`;
  const ok = store.editLevel(label, (l) => {
    const placed = { ...thing, x: t.x, y: t.y, angle };
    if (found.f === t.floor) return editFloor(l, to.id, (f) => updateThing(f, thing.id, { x: t.x, y: t.y, angle }));
    // To another floor: off this one, onto that (a player start is only ever on one floor).
    const off = editFloor(l, held.floorId, (f) => removeThings(f, [thing.id]));
    return editFloor(off, to.id, (f) => ({ ...f, things: [...f.things, placed] }));
  });
  view3d.build.held = null;
  if (ok) {
    store.switchFloor(to.id);
    store.setSelection({ things: [thing.id] });
    madeIn3d = store.getState().selection;
  }
  view3d.changed();
}

/** Put down a copy (C): as a copy pasted, without a new document or Properties opening; off the grid if Snap is off. */
function putCopy(t: Target, floorId: string): void {
  const held = view3d.build.held;
  if (held?.kind !== 'copy' || !t.cell) return;
  store.switchFloor(floorId);
  const opts = { toward: t.angle, props: { ...held.props }, hand: false };
  const p: ToolPoint = { floorId, mx: t.x, my: t.y, cell: t.cell };
  const ok = !view3d.build.snap && !isWallThing(held.type) ? placeExactly(p, held.type, opts) : commands.placeThing(t.cell, held.type, opts);
  if (ok) view3d.build.held = null;
  view3d.changed();
}

/**
 * Del or Backspace in 3D: delete what is in hand (picked up), else what is selected, through the one rule
 * the 3D view deletes by (deleteSelection). What the pointer is only over is not deleted: hovering is not
 * selecting (the owner's spec: "Delete removes the selected object"). With nothing selected, it says how.
 */
export function remove(_t: Target | null): void {
  const level = store.level;
  const held = view3d.build.held;
  if (held?.kind === 'copy') return cancel();
  if (held?.kind === 'move') {
    const found = level ? findThing(level, held.id) : null;
    if (!level || !found) return cancel();
    if (found.thing.type === 'player_start') {
      store.log('info', 'The map needs its player start: put it somewhere else instead.', true);
      return;
    }
    const floorId = level.floors[found.f].id;
    const ok = store.editLevel(`Delete ${nameOf(found.thing.type)}`, (l) => editFloor(l, floorId, (f) => removeThings(f, [found.thing.id])));
    if (ok) {
      view3d.build.held = null;
      store.setSelection({ things: [] });
    }
    view3d.refresh?.();
    view3d.changed();
    return;
  }
  deleteSelection();
}

/**
 * Delete what is selected, the 3D view's way (Del, Backspace, the menu's Delete): one undo step.
 *   - the objects selected go (never the player start: it is moved instead);
 *   - each cell selected loses its top layer as the 3D Eraser takes it (map/peel.ts, view '3d'): a door, a
 *     window or a lift goes (a doorway, an opening, plain floor are left), stairs flatten, a wall between open
 *     floor opens up to floor, an outer wall and bare floor become empty space (the edge of the level).
 * Nothing is ever built in its place. Returns whether anything changed.
 */
export function deleteSelection(): boolean {
  const level = store.level;
  const floor = store.floor;
  const sel = store.getState().selection;
  if (!level || !floor || (!sel.cells.length && !sel.things.length)) {
    store.log('info', 'Nothing is selected. Click something with the Select tool, then press Delete (or click it with the Eraser).', true);
    return false;
  }
  // One step of a staircase selected (a second click on it): only that step goes, as on the map (STAIR S5).
  if (!sel.things.length && selectedStep(floor, sel.cells)) return commands.deleteStep();
  const f = level.floors.indexOf(floor);
  const notes: string[] = [];
  const things = floor.things.filter((t) => sel.things.includes(t.id));
  if (things.some((t) => t.type === 'player_start')) notes.push('The map needs its player start: move it instead.');
  const ids = things.filter((t) => t.type !== 'player_start').map((t) => t.id);
  const edits: ((l: Level) => Level)[] = [];
  let label = ids.length === 1 && !sel.cells.length ? `Delete ${nameOf(things.find((t) => t.id === ids[0])!.type)}` : 'Delete';
  if (ids.length) edits.push((l) => editFloor(l, floor.id, (fl) => removeThings(fl, ids)));
  // Each cell's top layer, worked out on the map as it is now (a staircase once, however many of its cells are selected).
  const taken = new Set<number>();
  const brush = store.getState().brush;
  let cellLabel: string | null = null;
  for (const i of sel.cells) {
    if (taken.has(i)) continue;
    const at = { x: i % floor.width, y: Math.floor(i / floor.width) };
    const start = floor.things.find((t) => t.type === 'player_start' && Math.floor(t.x) === at.x && Math.floor(t.y) === at.y);
    // A ceiling clicked with Select: the ceiling goes, not the floor under it.
    if (picked?.ceiling && picked.floorId === floor.id && picked.i === i && sel.cells.length === 1) {
      const c = ceilingPeel(level, f, at);
      if (c.refuse || !c.edit) {
        notes.push(c.text);
        continue;
      }
      taken.add(i);
      edits.push(c.edit);
      cellLabel = c.label ?? 'Remove ceiling';
      continue;
    }
    const p = peelCell(level, f, at, brush, null, '3d', false);
    if (!p) continue;
    if (start && (p.kind === 'floor' || p.kind === 'wall')) {
      notes.push('The player start stands there: move it first.');
      continue;
    }
    for (const c of p.cells ?? [i]) taken.add(c);
    taken.add(i);
    edits.push(p.edit);
    cellLabel = cellLabel === null ? p.label : 'Delete';
  }
  if (cellLabel) label = ids.length ? 'Delete' : cellLabel;
  const ok = edits.length > 0 && store.editLevel(label, (l) => edits.reduce((acc, e) => e(acc), l));
  if (ok) store.clearSelection();
  if (notes.length) store.log('info', notes[0], true);
  else if (!ok) store.log('info', 'Nothing there to delete: what is selected is empty space (the edge of the level).', true);
  view3d.refresh?.();
  view3d.changed();
  return ok;
}

// ---------------------------------------------------------------- the Eraser, one layer at a time

type Peel = { text: string; refuse?: boolean; label?: string; edit?: (l: Level) => Level };

/**
 * What the Eraser takes in 3D: an object pointed at, or the top layer of the cell pointed at, as the
 * map's Eraser takes it (map/peel.ts, shared): objects, a wall (opened up to floor like the floor in
 * front), a door, a window or a lift, stairs (flattened), and only then bare floor, to empty space.
 */
function peel(level: Level, t: Target): Peel | null {
  if (t.kind === 'object' && t.id) {
    const found = findThing(level, t.id);
    if (!found) return null;
    const { thing } = found;
    if (thing.type === 'player_start') return { text: 'The map needs its player start: pick it up and move it instead.', refuse: true };
    const id = level.floors[found.f].id;
    return {
      text: `Erase: ${thingInfo(thing.type).name}`,
      label: `Delete ${nameOf(thing.type)}`,
      edit: (l) => editFloor(l, id, (f) => removeThings(f, [thing.id])),
    };
  }
  if (!t.cell) return null;
  if (t.edge) return { text: EDGE_TEXT, refuse: true };
  if (isCeiling(t)) return ceilingPeel(level, t.floor, t.cell);
  return peelCell(level, t.floor, t.cell, brushNow(), t.face?.front ?? null, '3d');
}

/** A ceiling pointed at: from below, or a room's roof from above (the top of a wall is the wall). */
function isCeiling(t: Target): boolean {
  if (t.kind === 'ceiling') return true;
  if (t.kind !== 'floor' || !t.roof || !t.cell) return false;
  const floor = store.level?.floors[t.floor];
  return floor?.cells[t.cell.y * floor.width + t.cell.x]?.kind === 'floor';
}

/** A ceiling goes by itself (never the floor under it): the room opens to the sky. */
function ceilingPeel(level: Level, f: number, at: CellPos): Peel {
  return (
    peelCeiling(level, f, at) ?? {
      text: 'This ceiling is the underside of the floor above (or the sky): delete that from above.',
      refuse: true,
    }
  );
}

/** The face the last Select click in 3D was on, for its cell (a ceiling selected is deleted by itself). */
let picked: { floorId: string; i: number; ceiling: boolean } | null = null;

/** The one cell selected is a ceiling clicked in 3D (its selection is drawn on the ceiling, what Delete takes: Q3D-2). */
export function pickedCeiling(floorId: string, i: number): boolean {
  const sel = store.getState().selection;
  return !!picked?.ceiling && picked.floorId === floorId && picked.i === i && sel.cells.length === 1 && sel.cells[0] === i;
}

/** The right-click menu in 3D acts on a cell by the face it was opened on (a ceiling: the ceiling alone). */
export function markPicked(floorId: string, i: number, ceiling: boolean): void {
  picked = { floorId, i, ceiling };
}

/** The menu's words and deed for deleting the cell a right-click in 3D was on (the ceiling, if that was it). */
export function menuDelete(level: Level, f: number, cell: CellPos, ceiling: boolean): { label: string; run: (() => void) | null } {
  const floor = level.floors[f];
  const p = ceiling ? ceilingPeel(level, f, cell) : peelCell(level, f, cell, store.getState().brush, null, '3d', false);
  if (!floor || !p || ('refuse' in p && p.refuse)) return { label: p?.text ?? EDGE_TEXT, run: null };
  return {
    label: p.text.replace(/^Erase: /, 'Delete '),
    run: () => {
      markPicked(floor.id, cell.y * floor.width + cell.x, ceiling);
      deleteSelection();
    },
  };
}

/** The Eraser's click (and a right-click, when right-click erases): one layer, one undo step. */
export function eraseAt(t: Target): void {
  const level = store.level;
  const p = level && t.kind !== 'none' ? peel(level, t) : null;
  if (!level || !p || p.refuse || !p.edit) {
    store.log('info', p?.text ?? 'Nothing to erase there.', true);
    return;
  }
  store.editLevel(p.label ?? 'Erase', p.edit);
  // What the click took is gone from the picture at once: a second click meets what is there now.
  view3d.refresh?.();
  view3d.changed();
}

/** C: take a copy of the object pointed at (or of the one in hand, which then stays where it was), to put down with a click. */
export function copy(t: Target | null): void {
  const level = store.level;
  const held = view3d.build.held;
  const id = held?.kind === 'move' ? held.id : t?.kind === 'object' ? t.id : null;
  const found = level && id ? findThing(level, id) : null;
  if (!found) {
    store.log('info', 'Point at an object to copy it.', true);
    return;
  }
  const { thing } = found;
  if (thing.type === 'player_start') {
    store.log('info', 'A map has one player start: it cannot be copied.', true);
    return;
  }
  view3d.build.held = { kind: 'copy', type: thing.type, props: { ...thing.props }, angle: thing.angle };
  view3d.changed();
}

/** [ and ] (dir −1, +1), or the wheel (deltaY): turn what is in hand, or the next object to put down. */
export function turn(dir: 1 | -1 | { deltaY: number; carry: number }): number {
  const b = view3d.build;
  const now = b.held ? b.held.angle : (b.placeAngle ?? 0);
  let angle: number;
  let carry = 0;
  if (typeof dir === 'number') angle = turnStep(now, dir, b.snap);
  else ({ angle, carry } = wheelTurn(now, dir.deltaY, b.snap, dir.carry));
  if (b.held) b.held = { ...b.held, angle } as Held;
  else b.placeAngle = angle;
  view3d.changed();
  return carry;
}

/** Build mode on or off. Off, nothing is held. On with Grab (which only looks): Place Object. */
export function setBuild(on: boolean): void {
  const b = view3d.build;
  if (b.on === on) return;
  endDrawing(false);
  b.on = on;
  b.held = null;
  if (on && store.getState().tool === 'hand') store.setTool('thing');
  view3d.changed();
}

/** The tool Build mode goes back to when it is turned on again in 3D (turning it off there picks Grab). */
let lastTool: ToolId | null = null;

/**
 * The Build button and B. In the 3D view every tool but Grab is Build mode (the owner, build 3e19165: a
 * tool picked in the strip did nothing in 3D until B was pressed, a click only looked round), so there
 * they pick Grab (off) or the tool there was (on). In Map + 3D the 3D view is a preview: B turns its
 * tools on and off as before.
 */
export function toggleBuild(): void {
  const s = store.getState();
  if (s.viewMode === 'map') return setBuild(!view3d.build.on);
  if (view3d.build.on) store.setTool('hand');
  else store.setTool(lastTool && lastTool !== 'hand' ? lastTool : 'thing');
}

/**
 * In the 3D view, Build mode follows the tool: on for any tool but Grab. In Map + 3D too (the owner, build
 * 2892f05: there a tool picked did nothing in the 3D half until its own Build switch was found).
 */
export function followTool(): void {
  const s = store.getState();
  if (s.tool !== 'hand') lastTool = s.tool;
  if (s.viewMode !== 'map') setBuild(s.tool !== 'hand');
}

/**
 * What a right-click in 3D opens the map's menu on: the object pointed at (whatever the tool), else the
 * cell of the face pointed at (a wall's or a door's own cell), with the spot in cells.
 */
export function menuAt(
  level: Level,
  space: Space,
  ray: Ray,
  pillars: readonly { id: string; floor: number; pillar: Pillar }[],
): { floor: number; cell: CellPos; mx: number; my: number; edge?: boolean; ceiling?: boolean } | null {
  const hit = pickFace(level, space, ray, undefined, editingIn(level));
  const p = pickPillar(
    ray,
    pillars.map((q) => q.pillar),
  );
  if (p && (!hit || p.t <= hit.t + 0.05)) {
    const q = pillars[p.index];
    return { floor: q.floor, cell: { x: Math.floor(q.pillar.x), y: Math.floor(q.pillar.y) }, mx: q.pillar.x, my: q.pillar.y };
  }
  if (!hit || !level.floors[hit.floor]) return null;
  // The edge of the level: a menu that says so (off the map, nothing else; in the map, what can be built there).
  if (!inMap(level.floors[hit.floor], hit.cell)) return hit.edge && hit.front ? { floor: hit.floor, cell: hit.cell, mx: -1, my: -1, edge: true } : null;
  const inCell = (v: number, c: number) => Math.min(c + 0.99, Math.max(c + 0.01, v));
  const fl = level.floors[hit.floor];
  const ceiling = hit.face === 'ceiling' || (hit.face === 'floor' && hit.roof && fl.cells[hit.cell.y * fl.width + hit.cell.x]?.kind === 'floor');
  return { floor: hit.floor, cell: hit.cell, mx: inCell(hit.x, hit.cell.x), my: inCell(hit.y, hit.cell.y), edge: !!hit.edge, ceiling };
}

/** Something undone or done elsewhere took the object in hand away: let go of it. */
export function checkHeld(level: Level | null): void {
  const held = view3d.build.held;
  if (held?.kind === 'move' && (!level || !findThing(level, held.id))) {
    view3d.build.held = null;
    view3d.changed();
  }
}

/** P: Playtest from the camera's spot and facing, on the floor under it. The project keeps its own player start. */
export function playFromHere(level: Level, space: Space | null, cam: ViewCamera): boolean {
  const cx = Math.floor(cam.x);
  const cy = Math.floor(cam.y);
  const s = space ? spanAt(space, cx, cy, cam.z) : -1;
  const inside = space && s >= 0 && cam.z < space.top[s] && (space.flags[s] & SPAN_ROOF) === 0;
  const f = inside ? space.floorOf[s] : -1;
  const floor = level.floors[f];
  const why = !floor
    ? 'Fly into a room first: Play from here starts where the camera is, on the floor under it.'
    : placeRefusal(floor.cells[cy * floor.width + cx] ?? null);
  if (why || !floor) {
    store.log('info', why ?? '', true);
    return false;
  }
  const angle = normAngle((cam.yaw * 180) / Math.PI);
  return store.startPlay(undefined, false, false, { floorId: floor.id, x: Math.round(cam.x * 100) / 100, y: Math.round(cam.y * 100) / 100, angle });
}
