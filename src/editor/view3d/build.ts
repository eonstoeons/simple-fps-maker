/**
 * Build mode: the map's tools in the 3D view, and picking up, moving, turning, copying and deleting
 * objects there.
 *
 * A click goes to the active tool through the same tool input as the map (map/toolInput.ts), so it
 * makes the same change, with the same undo step, message and refusal. Moving objects is the 3D view's
 * own (they follow the pointer); every change is one undo step, on the floor it happens on.
 */
import { editFloor, findPlayerStart } from '../../project/maps';
import { normAngle, removeThings, updateThing, wallSides } from '../../project/ops';
import { SPAN_ROOF, spanAt, type Space } from '../../project/space';
import { UNIT } from '../../runtime/mesh';
import { isEnemy, isWallThing, thingInfo } from '../../project/things';
import { findStairs } from '../../project/stairs';
import type { Cell, CellPos, Floor, Level, Thing, ThingType } from '../../project/types';
import { commands, placeRefusal } from '../commands';
import type { Ghost as MapGhost } from '../map/render';
import { brushProps, exitAt, inMap, placeExactly, START_ON_EXIT, ToolInput, towardFrom, type ToolKeys, type ToolPoint } from '../map/toolInput';
import { store } from '../store';
import { toolInfo } from '../tools';
import type { ToolId } from '../types';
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
}

type Hand = { type: ThingType; props: Thing['props']; angle: number | null; name: string };

/** What a click puts down: the object picked up, a copy, or what the active tool places (null: the tool places nothing). */
export function inHand(): Hand | null {
  const b = view3d.build;
  if (b.held) return { type: b.held.type, props: b.held.props, angle: b.held.angle, name: thingInfo(b.held.type).name };
  const s = store.getState();
  if (s.tool === 'thing')
    return {
      type: s.brush.thing,
      props: brushProps() ?? {},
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
  const b = view3d.build;
  const hand = inHand();
  if (b.held?.kind === 'move') return `Holding: ${hand!.name}`;
  if (b.held?.kind === 'copy') return `Copy of: ${hand!.name}`;
  const tool = store.getState().tool;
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
  if (store.getState().tool !== 'erase' || view3d.build.held || t.kind === 'none') return t;
  const p = peel(level, t);
  if (!p) return { ...t, ok: false, act: false, why: 'Nothing to erase there.', does: null };
  return { ...t, ok: !p.refuse, act: !p.refuse, why: p.refuse ? p.text : null, does: p.text };
}

function aimAt(level: Level, space: Space, ray: Ray, pillars: readonly { id: string; floor: number; pillar: Pillar }[]): Target {
  const b = view3d.build;
  const tool = store.getState().tool;
  const hit = pickFace(level, space, ray);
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
    const floor = store.floor;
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

/** A drag with a drawing tool under way. */
export const drawing = (): boolean => tools3d.active;

/** A press with a drawing tool (or Select): the tool starts there, as a press on the map. */
export function startDrawing(t: Target, keys: ToolKeys): void {
  const floor = store.level?.floors[t.floor];
  if (!t.cell || !floor || (!t.ok && !t.act)) {
    if (t.why) store.log('info', t.why, true);
    return;
  }
  drawn.floor = t.floor;
  drawn.z = t.kind === 'wall' && t.face ? t.face.bottom : t.z;
  tools3d.press({ floorId: floor.id, mx: t.hx, my: t.hy, cell: t.cell, thing: t.kind === 'object' ? (t.id ?? undefined) : undefined }, 0, keys);
  view3d.changed();
}

/** The pointer moved with the press held: painting follows the surfaces of that storey; a shape, its floor's plane. */
export function drawTo(level: Level, space: Space, ray: Ray, keys: ToolKeys): void {
  const floor = level.floors[drawn.floor];
  if (!tools3d.active || !floor) return;
  const hit = PAINT_TOOLS.has(store.getState().tool) ? pickFace(level, space, ray) : null;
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
  if (!tools3d.active) return;
  tools3d.release(done);
  drawn.level = null;
  drawn.ghost = null;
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

/** Del: delete what is in hand (picked up), or the object pointed at. */
export function remove(t: Target | null): void {
  const level = store.level;
  const held = view3d.build.held;
  if (held?.kind === 'copy') return cancel();
  if (!held && store.getState().tool === 'select') {
    // The Select tool: what is selected goes, exactly as Del on the map.
    commands.eraseSelection();
    view3d.changed();
    return;
  }
  const id = held?.kind === 'move' ? held.id : t?.kind === 'object' ? t.id : null;
  const found = level && id ? findThing(level, id) : null;
  const sel = store.getState().selection;
  if (!found && (sel.cells.length || sel.things.length)) {
    // Not pointing at an object: what is selected goes, as Del does on the map.
    commands.eraseSelection();
    view3d.changed();
    return;
  }
  if (!level || !found) {
    store.log('info', 'Point at an object to delete it (or pick it up first).', true);
    return;
  }
  if (found.thing.type === 'player_start') {
    store.log('info', 'The map needs its player start: pick it up and put it somewhere else instead.', true);
    return;
  }
  const floorId = level.floors[found.f].id;
  const ok = store.editLevel(`Delete ${nameOf(found.thing.type)}`, (l) => editFloor(l, floorId, (f) => removeThings(f, [found.thing.id])));
  if (ok) {
    view3d.build.held = null;
    store.setSelection({ things: [] });
  }
  view3d.changed();
}

// ---------------------------------------------------------------- the Eraser, one layer at a time

type Peel = { text: string; refuse?: boolean; label?: string; edit?: (l: Level) => Level };

/** The open floor beside a cell (the one in front first): what a wall or a window opened up takes after. */
function openBeside(floor: Floor, at: CellPos, first: CellPos | null): Cell | null {
  for (const q of [first, { x: at.x + 1, y: at.y }, { x: at.x - 1, y: at.y }, { x: at.x, y: at.y + 1 }, { x: at.x, y: at.y - 1 }]) {
    if (!q || !inMap(floor, q)) continue;
    const c = floor.cells[q.y * floor.width + q.x];
    if (c.kind === 'floor' && !c.door && !c.window) return c;
  }
  return null;
}

/**
 * What the Eraser takes in 3D, top first: an object (the floor stays), then a door, a window or a lift
 * (a doorway, an opening, plain floor), stairs (flattened, as on the map), a wall pointed at (opened up
 * to floor like the floor beside it). Only bare floor goes to empty space, as the map's eraser does it.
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
  const floor = level.floors[t.floor];
  const at = t.cell;
  if (!floor || !at || !inMap(floor, at)) return null;
  const i = at.y * floor.width + at.x;
  const c = floor.cells[i];
  const id = floor.id;
  const change = (label: string, patch: (c: Cell) => Cell) => ({
    label,
    edit: (l: Level) => editFloor(l, id, (f) => ({ ...f, cells: f.cells.map((x, j) => (j === i ? patch(x) : x)) })),
  });
  const here = floor.things.filter((x) => x.type !== 'player_start' && Math.floor(x.x) === at.x && Math.floor(x.y) === at.y);
  if (c.kind !== 'wall' && here.length) {
    const ids = here.map((x) => x.id);
    return {
      text: `Erase: ${here.length === 1 ? thingInfo(here[0].type).name : `${here.length} objects`}`,
      label: 'Erase objects',
      edit: (l) => editFloor(l, id, (f) => removeThings(f, ids)),
    };
  }
  const beside = openBeside(floor, at, t.face?.front ?? null);
  if (c.kind === 'wall') {
    const { brush } = store.getState();
    return {
      text: 'Erase: this wall (it opens up to floor)',
      ...change('Open up wall', (x) => ({
        ...x,
        kind: 'floor',
        door: null,
        floor: beside?.floor ?? brush.floor,
        ceiling: beside?.ceiling ?? brush.ceiling,
        floorHeight: beside?.floorHeight ?? 0,
        ceilingHeight: beside?.ceilingHeight ?? 8,
      })),
    };
  }
  if (c.door) return { text: 'Erase: this door (leaves a doorway)', ...change('Remove door', (x) => ({ ...x, door: null })) };
  if (c.window)
    return {
      text: 'Erase: this window (leaves an opening)',
      ...change('Remove window', ({ window: _w, ...x }) => ({
        ...x,
        floorHeight: beside?.floorHeight ?? x.floorHeight,
        ceilingHeight: beside?.ceilingHeight ?? x.ceilingHeight,
      })),
    };
  if (c.lift) return { text: 'Erase: this lift (leaves plain floor)', ...change('Remove lift', ({ lift: _l, ...x }) => x) };
  if (findStairs(floor, at)) return { text: 'Erase: these stairs (they flatten to floor)' };
  if (c.kind === 'floor') return { text: 'Erase: removes this floor (it becomes solid)' };
  return null;
}

/** The Eraser's click (and a right-click, when right-click erases): one layer, one undo step. */
export function eraseAt(t: Target): void {
  const level = store.level;
  const p = level && t.kind !== 'none' ? peel(level, t) : null;
  if (!level || !p || p.refuse) {
    store.log('info', p?.text ?? 'Nothing to erase there.', true);
    return;
  }
  if (p.edit) store.editLevel(p.label!, p.edit);
  else if (t.cell) {
    // Stairs and bare floor: the map's eraser, as a press and a release there.
    tools3d.press({ floorId: level.floors[t.floor].id, mx: t.hx, my: t.hy, cell: t.cell }, 2, { shift: false, ctrl: false, alt: false });
    tools3d.release(true);
  }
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
