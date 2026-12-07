/**
 * Build mode: placing, picking up, moving, turning, copying and deleting objects in the 3D view.
 *
 * Every change goes through the editor's own commands and undo steps (one step each), on the floor
 * it happens on, so Ctrl+Z / Ctrl+Y and the map work as they do for changes made on the map.
 */
import { decorationProps } from '../../assets/builtin';
import { makeId } from '../../project/ids';
import { editFloor, findPlayerStart } from '../../project/maps';
import { normAngle, removeThings, updateThing, wallSides } from '../../project/ops';
import { SPAN_ROOF, spanAt, type Space } from '../../project/space';
import { isEnemy, isWallThing, thingInfo } from '../../project/things';
import type { Level, Thing, ThingType } from '../../project/types';
import { commands, placeRefusal } from '../commands';
import { store } from '../store';
import { UNIT } from '../../runtime/mesh';
import type { ViewCamera } from './camera';
import { at, pickPillar, pickSurface, snapSpot, turnStep, wheelTurn, type Pillar, type Ray } from './pick';
import { view3d, type Held } from './state';

/** What the pointer is on, and whether the object in hand could go there. */
export interface Target {
  kind: 'floor' | 'wall' | 'ceiling' | 'object' | 'none';
  /** The spot (cells), snapped as Snap says, and its height (height steps). */
  x: number;
  y: number;
  z: number;
  /** The floor it is on (index), for a floor or an object. */
  floor: number;
  /** The object pointed at. */
  id: string | null;
  /** Which way what is in hand would face there (degrees: 0 east, 90 south): a switch against its wall, an enemy toward the player start. */
  angle: number;
  ok: boolean;
  /** Why not, in plain words. */
  why: string | null;
}

/** What the next click puts down: the object picked up, a copy, or the one chosen in the library. */
export function inHand(): { type: Exclude<ThingType, 'player_start'> | 'player_start'; props: Thing['props']; angle: number | null; name: string } | null {
  const b = view3d.build;
  if (b.held) return { type: b.held.type, props: b.held.props, angle: b.held.angle, name: thingInfo(b.held.type).name };
  const brush = store.getState().brush;
  const props = brush.thing === 'decoration' && brush.art ? decorationProps(brush.art) : {};
  return { type: brush.thing, props, angle: b.placeAngle, name: brush.thing === 'decoration' ? 'Decoration' : thingInfo(brush.thing).name };
}

/** Where a thing is: its floor's index, and the thing. */
function findThing(level: Level, id: string): { f: number; thing: Thing } | null {
  for (let f = 0; f < level.floors.length; f++) {
    const thing = level.floors[f].things.find((t) => t.id === id);
    if (thing) return { f, thing };
  }
  return null;
}

/** What the ray under the pointer meets, and whether what is in hand could go there. */
export function aim(level: Level, space: Space, ray: Ray, pillars: readonly { id: string; floor: number; pillar: Pillar }[]): Target {
  const b = view3d.build;
  const surface = pickSurface(space, ray);
  const none: Target = { kind: 'none', x: 0, y: 0, z: 0, floor: -1, id: null, angle: 0, ok: false, why: 'Point at a floor inside the map.' };
  if (!b.held) {
    const p = pickPillar(
      ray,
      pillars.map((q) => q.pillar),
    );
    if (p && (!surface || p.t <= surface.t + 0.05)) {
      const q = pillars[p.index];
      return { kind: 'object', x: q.pillar.x, y: q.pillar.y, z: q.pillar.y0 * 8, floor: q.floor, id: q.id, angle: 0, ok: true, why: null };
    }
  }
  if (!surface) return none;
  const hand = inHand();
  if (surface.kind === 'wall' && hand && isWallThing(hand.type)) {
    // A switch or a sign pointed at a wall: on the floor in front of it, against it (as clicking a wall on the map does).
    const [px, py, pz] = at(ray, Math.max(0, surface.t - 0.02));
    const [wx, , wz] = at(ray, surface.t + 0.02);
    const cx = Math.floor(px);
    const cy = Math.floor(pz);
    const s = spanAt(space, cx, cy, py / UNIT);
    const f = s >= 0 ? space.floorOf[s] : -1;
    const dx = Math.floor(wx) - cx;
    const dy = Math.floor(wz) - cy;
    const face = dx > 0 ? 0 : dx < 0 ? 180 : dy > 0 ? 90 : 270;
    if (f >= 0 && (dx === 0) !== (dy === 0) && (space.flags[s] & SPAN_ROOF) === 0) {
      const why = whyNot(level, f, cx, cy, hand.type, hand.props);
      return { kind: 'floor', x: cx + 0.5, y: cy + 0.5, z: space.bottom[s], floor: f, id: null, angle: wallFacing(level, f, cx, cy, face), ok: !why, why };
    }
  }
  // A switch or a sign stays in the middle of its cell, against its wall, even when placing freely.
  const spot = snapSpot(surface.x, surface.y, b.snap || (!!hand && isWallThing(hand.type)));
  const base = { x: spot.x, y: spot.y, z: surface.z, floor: -1, id: null, angle: normAngle(hand?.angle ?? 0) };
  if (surface.kind === 'wall')
    return { ...base, x: surface.x, y: surface.y, kind: 'wall', ok: false, why: 'Objects cannot go inside a wall. Point at open floor inside a room.' };
  if (surface.kind === 'ceiling') return { ...base, x: surface.x, y: surface.y, kind: 'ceiling', ok: false, why: 'That is a ceiling. Point at a floor.' };
  if (surface.roof || (space.flags[surface.span] & SPAN_ROOF) !== 0)
    return { ...base, kind: 'floor', ok: false, why: 'That is the top of a building. Objects go on a floor inside a room.' };
  const f = space.floorOf[surface.span];
  const floor = level.floors[f];
  const cx = Math.floor(spot.x);
  const cy = Math.floor(spot.y);
  const cell = floor?.cells[cy * floor.width + cx] ?? null;
  const why = whyNot(level, f, cx, cy, hand?.type ?? null, hand?.props ?? {}) ?? (cell ? placeRefusal(cell, hand?.type) : placeRefusal(null));
  let angle = hand?.angle ?? null;
  if (hand && floor && isWallThing(hand.type)) {
    // Against the wall the camera looks toward (or the one nearest the way it was turned).
    angle = wallFacing(level, f, cx, cy, angle ?? (Math.atan2(ray.d[2], ray.d[0]) * 180) / Math.PI);
  } else if (hand && angle === null && isEnemy(hand.type)) {
    // As on the map: a new enemy faces the player start.
    const start = findPlayerStart(level)?.thing;
    if (start) angle = Math.round(Math.atan2(start.y - spot.y, start.x - spot.x) / (Math.PI / 4)) * 45;
  }
  return { ...base, kind: 'floor', floor: f, angle: normAngle(angle ?? 0), ok: !why, why };
}

/** The editor's own refusals for this object in this cell, beyond the cell itself (placeRefusal). */
function whyNot(level: Level, f: number, cx: number, cy: number, type: ThingType | null, props: Thing['props']): string | null {
  const floor = level.floors[f];
  if (!floor || !type) return null;
  const cell = floor.cells[cy * floor.width + cx];
  const refusal = placeRefusal(cell ?? null, type);
  if (refusal) return refusal;
  if (type === 'decoration' && !props.art) return 'Pick one of your sprites in the Decorations tab first.';
  if (isWallThing(type) && !wallSides(floor, { x: cx, y: cy }).length)
    return `A ${thingInfo(type).name.toLowerCase()} goes on a wall: point at a floor cell right next to one.`;
  if (type === 'exit' && floor.things.some((t) => t.type === 'player_start' && Math.floor(t.x) === cx && Math.floor(t.y) === cy))
    return 'The player starts here, so the map would end at once. Put the Level Exit where the map should end.';
  return null;
}

// ---------------------------------------------------------------- changes (each one undo step)

const nameOf = (type: ThingType) => thingInfo(type).name.toLowerCase();

/** Objects that get their own writing when placed (a new document, or a sign's words): always through the map's tool. */
const WRITING = new Set<ThingType>(['document', 'terminal', 'computer', 'sign', 'sign_post']);

/** The way a switch or sign faces: the wall beside its cell nearest the way it was turned. */
function wallFacing(level: Level, f: number, cx: number, cy: number, angle: number): number {
  const sides = wallSides(level.floors[f], { x: cx, y: cy });
  if (!sides.length) return normAngle(angle);
  const off = (a: number) => Math.abs(((a - angle + 540) % 360) - 180);
  return sides.reduce((best, a) => (off(a) < off(best) ? a : best), sides[0]);
}

/** A click in Build mode: put down what is in hand, or pick up the object pointed at, or put down the library's choice. */
export function click(t: Target): void {
  const b = view3d.build;
  if (t.kind === 'object' && !b.held && t.id) return pickUp(t.id);
  if (!t.ok) {
    if (t.why) store.log('info', t.why, true);
    return;
  }
  if (b.held?.kind === 'move') return drop(t);
  putDown(t);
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

/** Put down a copy, or the object chosen in the library: as the map's Place Object tool does, then moved off the grid if Snap is off (one step). */
function putDown(t: Target): void {
  const level = store.level;
  const hand = inHand();
  if (!level || !hand || hand.type === 'player_start') return;
  const type = hand.type;
  const floor = level.floors[t.floor];
  const cell = { x: Math.floor(t.x), y: Math.floor(t.y) };
  const offGrid = t.x !== cell.x + 0.5 || t.y !== cell.y + 0.5;
  const copy = view3d.build.held?.kind === 'copy';
  store.switchFloor(floor.id);
  const shared = offGrid && floor.things.some((x) => x.type !== 'player_start' && Math.floor(x.x) === cell.x && Math.floor(x.y) === cell.y);
  if (shared && !WRITING.has(type)) {
    // Placing freely where another object already is: both stay (the map's tool keeps one object to a cell, and swaps it).
    const thing: Thing = { id: makeId('thg'), type, x: t.x, y: t.y, angle: t.angle, props: { ...hand.props } };
    const ok = store.editFloor(`Place ${nameOf(type)}`, (f) => ({ ...f, things: [...f.things, thing] }));
    if (ok) {
      store.setSelection({ things: [thing.id] });
      if (copy) view3d.build.held = null;
    }
    view3d.changed();
    return;
  }
  const batch = offGrid ? store.beginBatch(`Place ${nameOf(type)}`) : null;
  let ok = false;
  try {
    ok = commands.placeThing(cell, type, { toward: t.angle, props: { ...hand.props }, hand: !copy });
    if (ok && offGrid) {
      const placed = store.floor?.things.find((x) => x.type === type && Math.floor(x.x) === cell.x && Math.floor(x.y) === cell.y);
      if (placed) store.editFloor(`Place ${nameOf(type)}`, (f) => updateThing(f, placed.id, { x: t.x, y: t.y }));
    }
  } finally {
    if (batch) store.endBatch(true, batch);
  }
  if (ok && copy) view3d.build.held = null;
  view3d.changed();
}

/** Del: delete what is in hand (picked up), or the object pointed at. */
export function remove(t: Target | null): void {
  const level = store.level;
  const held = view3d.build.held;
  if (held?.kind === 'copy') return cancel();
  const id = held?.kind === 'move' ? held.id : t?.kind === 'object' ? t.id : null;
  const found = level && id ? findThing(level, id) : null;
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

/** Build mode on or off. Off, nothing is held. */
export function setBuild(on: boolean): void {
  const b = view3d.build;
  if (b.on === on) return;
  b.on = on;
  b.held = null;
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
