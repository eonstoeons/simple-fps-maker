/**
 * Build a whole map from a short plan: named rooms (each a rectangle, optionally in a
 * room preset's style), links between them (a corridor, maybe a door, maybe locked with
 * a key that is put in the room you come from), objects by room, a start and an exit.
 * Meant for AI helpers and scripts (sfm.buildLevel), and for anyone who would rather
 * describe a map than draw it. It only uses the same operations as the editor tools.
 *
 *   buildLevel({
 *     rooms: [
 *       { id: 'lobby', x: 2, y: 2, w: 10, h: 8, preset: 'office' },
 *       { id: 'lab', x: 16, y: 2, w: 12, h: 10, preset: 'lab' },
 *     ],
 *     links: [{ from: 'lobby', to: 'lab', door: true, key: 'red' }],
 *     things: [{ type: 'enemy_zombie', room: 'lab', count: 3 }, { type: 'weapon_shotgun', room: 'lobby' }],
 *     start: 'lobby',
 *     exit: 'lab',
 *   })
 */
import { decorationProps, getSprite } from '../assets/builtin';
import { createLevel } from './defaults';
import { replaceFloor, setMapPlayerStart } from './maps';
import { createCorridor, createRoom, paintCells, placeDoor, placeThing, wallSides, MIN_ROOM_SIZE } from './ops';
import { bodyReaches, createPresetRoom, getRoomPreset, hangsOnWall, ROOM_PRESETS, solidRadius } from './presets';
import { floorHazard } from './powers';
import { isThingType } from './things';
import {
  KEY_COLORS,
  MAX_MAP_SIZE,
  MIN_MAP_SIZE,
  type CellPos,
  type Environment,
  type Floor,
  type KeyColor,
  type Level,
  type Rect,
  type ThingType,
} from './types';

export interface PlanRoom {
  /** A name for the room, used by links and objects. */
  id: string;
  /** The rectangle, walls included (like the Room tool). Rooms must not overlap. */
  x: number;
  y: number;
  w: number;
  h: number;
  /** A room preset (office, lab, ward, storage…): its look and its furniture. */
  preset?: string;
  /** Or (or as well) a look of its own. */
  wall?: string;
  floor?: string;
  ceiling?: string;
  light?: number;
  floorHeight?: number;
  ceilingHeight?: number;
}

export interface PlanLink {
  from: string;
  to: string;
  /** A door where the corridor meets `to`: true for the default door, or a door texture id. */
  door?: boolean | string;
  /** Locks the door; the key is put in the `from` room unless a key of that colour is placed already. */
  key?: KeyColor;
  /** Corridor width in cells (1–3). */
  width?: number;
  /** The corridor's look. */
  wall?: string;
  floor?: string;
  ceiling?: string;
}

export interface PlanThing {
  /** A thing type (enemy_zombie, weapon_shotgun, pickup_health, key_blue, barrel…) or a decoration picture (deco_crate). */
  type: string;
  /** The room it goes in; spread over the room's free cells. */
  room: string;
  /** How many (default 1). */
  count?: number;
  /** Extra settings (an enemy's health, ambush…). */
  props?: Record<string, string | number | boolean>;
}

export interface LevelPlan {
  name?: string;
  /** Map size in cells (default 48 × 48). */
  width?: number;
  height?: number;
  environment?: Partial<Environment>;
  rooms: PlanRoom[];
  links?: PlanLink[];
  things?: PlanThing[];
  /** The room the player starts in (in its middle, facing the first link out). */
  start: string;
  /** The room with the level exit, if any. */
  exit?: string;
}

export interface BuildResult {
  level: Level;
  /** Plain words about anything in the plan that could not be done as asked. Empty when all went well. */
  notes: string[];
}

const DEFAULT_LOOK = { wall: 'wall_concrete', floor: 'floor_concrete', ceiling: 'ceil_panels' };
const KEY_DOOR = 'door_security';

const inner = (r: Rect) => ({ x0: r.x + 1, y0: r.y + 1, x1: r.x + r.w - 2, y1: r.y + r.h - 2 });
const centre = (r: Rect): CellPos => ({ x: Math.floor(r.x + r.w / 2), y: Math.floor(r.y + r.h / 2) });

/** Two rooms overlap if their insides share a cell or one's inside runs into the other's wall. */
function overlaps(a: Rect, b: Rect): boolean {
  const ia = inner(a);
  const ib = inner(b);
  return (
    ia.x0 <= b.x + b.w - 1 &&
    b.x <= ia.x1 &&
    ia.y0 <= b.y + b.h - 1 &&
    b.y <= ia.y1 &&
    ib.x0 <= a.x + a.w - 1 &&
    a.x <= ib.x1 &&
    ib.y0 <= a.y + a.h - 1 &&
    a.y <= ib.y1
  );
}

/**
 * The corridor between two rooms: from a cell of `a`'s wall to a cell of `b`'s wall,
 * straight when the rooms face each other, else with one bend. Returns the two wall
 * cells and the bend.
 */
function route(a: Rect, b: Rect): { from: CellPos; to: CellPos; bend: 'horizontal-first' | 'vertical-first' } {
  const ia = inner(a);
  const ib = inner(b);
  const ox0 = Math.max(ia.x0, ib.x0);
  const ox1 = Math.min(ia.x1, ib.x1);
  const oy0 = Math.max(ia.y0, ib.y0);
  const oy1 = Math.min(ia.y1, ib.y1);
  if (oy0 <= oy1) {
    // Side by side: a straight corridor across, in the middle of the shared rows.
    const y = Math.floor((oy0 + oy1) / 2);
    return a.x < b.x
      ? { from: { x: a.x + a.w - 1, y }, to: { x: b.x, y }, bend: 'horizontal-first' }
      : { from: { x: a.x, y }, to: { x: b.x + b.w - 1, y }, bend: 'horizontal-first' };
  }
  if (ox0 <= ox1) {
    const x = Math.floor((ox0 + ox1) / 2);
    return a.y < b.y
      ? { from: { x, y: a.y + a.h - 1 }, to: { x, y: b.y }, bend: 'vertical-first' }
      : { from: { x, y: a.y }, to: { x, y: b.y + b.h - 1 }, bend: 'vertical-first' };
  }
  // Diagonal: out of a's side wall towards b, then up or down into b's top or bottom wall.
  const ca = centre(a);
  const cb = centre(b);
  const from = { x: b.x > a.x ? a.x + a.w - 1 : a.x, y: ca.y };
  const to = { x: cb.x, y: b.y > a.y ? b.y : b.y + b.h - 1 };
  return { from, to, bend: 'horizontal-first' };
}

/** A deterministic scatter: cells in a well-mixed order, the same every time. */
const mix = (p: CellPos) => ((p.x * 73856093) ^ (p.y * 19349663) ^ (p.x * p.y * 83492791)) >>> 0;

/** A player's radius in map cells (PLAYER_RADIUS in runtime/player.ts). */
const PLAYER_R = 0.24;

/**
 * Cells of a room where the start, a key, the exit or an object can go: open floor that is
 * dry and does not hurt, with nothing on it or reaching into it (a big tree or vehicle
 * reaches past its own cell), and not in a doorway.
 */
function freeCells(f: Floor, r: Rect, avoid: CellPos[]): CellPos[] {
  const { x0, y0, x1, y1 } = inner(r);
  const taken = new Set(f.things.map((t) => Math.floor(t.y) * f.width + Math.floor(t.x)));
  const bodies = f.things.map((t) => ({ x: t.x, y: t.y, r: solidRadius(t) })).filter((b) => b.r > 0);
  const out: CellPos[] = [];
  for (let y = y0; y <= y1; y++)
    for (let x = x0; x <= x1; x++) {
      const c = f.cells[y * f.width + x];
      if (!c || c.kind !== 'floor' || c.door || taken.has(y * f.width + x)) continue;
      if (c.water || floorHazard(c)) continue;
      // Room for the player to stand in the middle of the cell.
      if (bodies.some((b) => Math.hypot(b.x - (x + 0.5), b.y - (y + 0.5)) < b.r + PLAYER_R)) continue;
      // Not in a doorway: no door or opening right beside it in the room's wall.
      let doorway = false;
      for (const [dx, dy] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]) {
        const nx = x + dx;
        const ny = y + dy;
        const onWall = nx === r.x || nx === r.x + r.w - 1 || ny === r.y || ny === r.y + r.h - 1;
        const n = f.cells[ny * f.width + nx];
        if (n?.door || (onWall && n?.kind === 'floor')) doorway = true;
      }
      if (doorway) continue;
      if (avoid.some((a) => Math.abs(a.x - x) <= 1 && Math.abs(a.y - y) <= 1)) continue;
      out.push({ x, y });
    }
  return out.sort((p, q) => mix(p) - mix(q));
}

const facing = (from: CellPos, to: CellPos) => {
  const a = (Math.atan2(to.y - from.y, to.x - from.x) * 180) / Math.PI;
  return (((Math.round(a / 45) * 45) % 360) + 360) % 360;
};

/** Build a map from a plan. Never throws for a bad plan: what could not be done is in `notes`. */
export function buildLevel(plan: LevelPlan): BuildResult {
  const notes: string[] = [];
  const width = Math.max(MIN_MAP_SIZE, Math.min(MAX_MAP_SIZE, Math.round(plan.width ?? 48)));
  const height = Math.max(MIN_MAP_SIZE, Math.min(MAX_MAP_SIZE, Math.round(plan.height ?? 48)));
  let level = createLevel(plan.name ?? 'Map 1', width, height);
  if (plan.environment) level = { ...level, environment: { ...level.environment, ...plan.environment } };
  let f = level.floors[0];

  // Rooms.
  const rooms = new Map<string, Rect>();
  for (const r of plan.rooms ?? []) {
    const rect = { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.w), h: Math.round(r.h) };
    if (!r.id) {
      notes.push('A room has no id; it was left out.');
      continue;
    }
    if (rooms.has(r.id)) {
      notes.push(`There are two rooms called "${r.id}"; the second was left out.`);
      continue;
    }
    if (rect.w < MIN_ROOM_SIZE || rect.h < MIN_ROOM_SIZE) {
      notes.push(`Room "${r.id}" is too small (at least ${MIN_ROOM_SIZE} × ${MIN_ROOM_SIZE}, walls included); it was left out.`);
      continue;
    }
    if (rect.x < 0 || rect.y < 0 || rect.x + rect.w > width || rect.y + rect.h > height) {
      notes.push(`Room "${r.id}" does not fit on the ${width} × ${height} map; it was left out.`);
      continue;
    }
    const clash = [...rooms].find(([, o]) => overlaps(rect, o));
    if (clash) {
      notes.push(`Room "${r.id}" overlaps room "${clash[0]}"; it was left out. Rooms may share a wall but not overlap.`);
      continue;
    }
    const look = { wall: r.wall, floor: r.floor, ceiling: r.ceiling, light: r.light, floorHeight: r.floorHeight, ceilingHeight: r.ceilingHeight };
    if (r.preset && !getRoomPreset(r.preset))
      notes.push(`Room "${r.id}": there is no room preset "${r.preset}" (try ${ROOM_PRESETS.map((p) => p.id).join(', ')}).`);
    const preset = r.preset ? getRoomPreset(r.preset) : undefined;
    f = preset
      ? createPresetRoom(f, rect, preset.id, look)
      : createRoom(f, rect, {
          ...look,
          wall: r.wall ?? DEFAULT_LOOK.wall,
          floor: r.floor ?? DEFAULT_LOOK.floor,
          ceiling: r.ceiling ?? DEFAULT_LOOK.ceiling,
        });
    rooms.set(r.id, rect);
  }

  // Links: corridors first, then furniture (so it keeps out of the doorways), then doors.
  const doors: { at: CellPos; texture: string; key: KeyColor | null; from: string; beside: CellPos[] }[] = [];
  for (const l of plan.links ?? []) {
    const a = rooms.get(l.from);
    const b = rooms.get(l.to);
    if (!a || !b) {
      notes.push(`The link from "${l.from}" to "${l.to}" names a room that is not there; it was left out.`);
      continue;
    }
    const { from, to, bend } = route(a, b);
    const look = { wall: l.wall ?? DEFAULT_LOOK.wall, floor: l.floor ?? DEFAULT_LOOK.floor, ceiling: l.ceiling ?? DEFAULT_LOOK.ceiling };
    const wide = Math.max(1, Math.min(3, Math.round(l.width ?? 1)));
    f = createCorridor(f, from, to, { width: wide, bend, ...look });
    if (l.key && !KEY_COLORS.includes(l.key))
      notes.push(`The link from "${l.from}" to "${l.to}": there is no "${l.key}" key (red, blue or yellow); the door is not locked.`);
    const key = l.key && KEY_COLORS.includes(l.key) ? l.key : null;
    // GEO-5: a corridor wider than one cell opens the room's wall wider than a door. The cells beside the
    // door in that wall go back to wall, so the door is set in a wall (the corridor stays wide up to it).
    const side = to.x === b.x || to.x === b.x + b.w - 1;
    const beside = wide > 1 ? [-1, 1].map((d) => (side ? { x: to.x, y: to.y + d } : { x: to.x + d, y: to.y })) : [];
    if (l.door || key) doors.push({ at: to, texture: typeof l.door === 'string' ? l.door : key ? KEY_DOOR : 'door_metal', key, from: l.from, beside });
  }
  for (const r of plan.rooms ?? []) {
    const rect = rooms.get(r.id);
    const preset = r.preset ? getRoomPreset(r.preset) : undefined;
    // A preset room is furnished when it is made; the corridors cut in later may have
    // opened its walls next to a piece of furniture. Take out any that blocks a way in,
    // or shuts part of the room off from it (FXB-6: a corridor that meets the room at
    // its corner, two pieces round the cell inside it).
    if (rect && preset) f = clearDoorways(keepWaysOpen(f, rect), rect);
  }
  for (const d of doors) {
    const reopened = d.beside.filter((p) => f.cells[p.y * f.width + p.x]?.kind === 'floor');
    if (reopened.length) {
      const along = d.beside.map((p) => ({ x: 2 * p.x - d.at.x, y: 2 * p.y - d.at.y }));
      const wall = along.map((p) => f.cells[p.y * f.width + p.x]).find((c) => c?.kind === 'wall')?.wall ?? DEFAULT_LOOK.wall;
      f = paintCells(f, reopened, { mode: 'wall', texture: wall });
    }
    f = placeDoor(f, d.at, { texture: d.texture, key: d.key });
  }
  // GEN-15: a sign, mirror or hose reel whose wall the corridors opened (both walls, at a corner) is taken down.
  for (const r of plan.rooms ?? []) {
    const rect = rooms.get(r.id);
    if (rect && r.preset && getRoomPreset(r.preset)) f = dropHangingFree(f, rect);
  }

  // The start.
  const startRoom = rooms.get(plan.start);
  let start: CellPos | null = null;
  if (!startRoom) notes.push(`The start room "${plan.start}" is not there, so the map has no player start.`);
  else {
    const c = centre(startRoom);
    const spots = freeCells(f, startRoom, []);
    start = spots.sort((p, q) => Math.hypot(p.x - c.x, p.y - c.y) - Math.hypot(q.x - c.x, q.y - c.y))[0] ?? c;
    if (!spots.length) notes.push(`Room "${plan.start}" has no free, dry and safe spot, so the player start is in its middle. Check it.`);
    const out = (plan.links ?? []).find((l) => l.from === plan.start || l.to === plan.start);
    const other = out ? rooms.get(out.from === plan.start ? out.to : out.from) : undefined;
    const angle = other ? facing(start, centre(other)) : 0;
    level = replaceFloor(level, f);
    level = setMapPlayerStart(level, level.floors[0].id, start, angle);
    f = level.floors[0];
  }
  const avoid = start ? [start] : [];

  // Keys for locked doors, in the room you come from, unless the plan places them itself.
  const planned = new Set((plan.things ?? []).map((t) => t.type));
  for (const d of doors) {
    if (!d.key || planned.has(`key_${d.key}`)) continue;
    const room = rooms.get(d.from)!;
    const spot = freeCells(f, room, avoid)[0];
    if (spot) {
      f = placeThing(f, `key_${d.key}`, spot);
      planned.add(`key_${d.key}`);
    } else notes.push(`There was no free spot for the ${d.key} key in "${d.from}".`);
  }

  // Objects.
  for (const t of plan.things ?? []) {
    const room = rooms.get(t.room);
    if (!room) {
      notes.push(`"${t.type}" was meant for room "${t.room}", which is not there.`);
      continue;
    }
    const deco = t.type.startsWith('deco_');
    if (deco ? getSprite(t.type)?.kind !== 'decoration' : !isThingType(t.type) || t.type === 'player_start' || t.type === 'decoration') {
      notes.push(`There is no object called "${t.type}"; it was left out.`);
      continue;
    }
    const count = Math.max(1, Math.min(50, Math.round(t.count ?? 1)));
    const spots = freeCells(f, room, avoid);
    if (spots.length < count) notes.push(`Room "${t.room}" had room for only ${spots.length} of ${count} × ${t.type}.`);
    for (const spot of spots.slice(0, count)) {
      const angle = start && t.type.startsWith('enemy_') ? facing(spot, start) : 0;
      f = deco
        ? placeThing(f, 'decoration', spot, 0, undefined, { ...decorationProps(t.type), ...t.props })
        : placeThing(f, t.type as Exclude<ThingType, 'player_start'>, spot, angle, undefined, t.props ?? {});
    }
  }

  // The exit: the free spot in its room farthest from the start.
  if (plan.exit) {
    const room = rooms.get(plan.exit);
    if (!room) notes.push(`The exit room "${plan.exit}" is not there, so the map has no exit.`);
    else {
      const from = start ?? centre(room);
      const spot = freeCells(f, room, avoid).sort((p, q) => Math.hypot(q.x - from.x, q.y - from.y) - Math.hypot(p.x - from.x, p.y - from.y))[0];
      if (spot) f = placeThing(f, 'exit', spot);
      else notes.push(`There was no free spot for the exit in "${plan.exit}".`);
    }
  }
  return { level: replaceFloor(level, f), notes };
}

/**
 * A room's furniture again, without the pieces that would block it: each piece is kept only if every open cell of
 * the room is still joined to every way in (a corridor, an opening), so the start, the exit or a key put in the room
 * later can be got to, and nothing solid stands just inside a way in. Pieces earlier in the list are kept first.
 */
function keepWaysOpen(f: Floor, r: Rect): Floor {
  const { x0, y0, x1, y1 } = inner(r);
  const W = f.width;
  const inRoom = (t: Floor['things'][number]) => t.type === 'decoration' && t.x >= x0 && t.x < x1 + 1 && t.y >= y0 && t.y < y1 + 1;
  const pieces = f.things.filter((t) => inRoom(t) && solidRadius(t) > 0);
  if (!pieces.length) return f;
  const walkable = (i: number) => f.cells[i]?.kind === 'floor' && !f.cells[i].window;
  const near = (i: number) => {
    const x = i % W;
    return [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, i - W, i + W].filter((j) => j >= 0 && j < f.cells.length);
  };
  const area = new Set<number>();
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (walkable(y * W + x)) area.add(y * W + x);
  const ways = new Set<number>();
  for (const i of area) for (const j of near(i)) if (!area.has(j) && walkable(j)) ways.add(j);
  if (!ways.size) return f;
  const doorstep = new Set<number>();
  for (const w of ways) for (const j of near(w)) if (area.has(j)) doorstep.add(j);
  // The cells a solid thing stands in or reaches into.
  const taken = (t: Floor['things'][number]) => {
    const rad = solidRadius(t);
    const out: number[] = [];
    const reach = Math.ceil(rad);
    for (let y = Math.floor(t.y) - reach; y <= Math.floor(t.y) + reach; y++)
      for (let x = Math.floor(t.x) - reach; x <= Math.floor(t.x) + reach; x++)
        if (x >= 0 && y >= 0 && x < W && y < f.height && ((x === Math.floor(t.x) && y === Math.floor(t.y)) || bodyReaches(t.x, t.y, rad, { x, y }))) out.push(y * W + x);
    return out;
  };
  const blocked = new Set<number>();
  for (const t of f.things) if (!pieces.includes(t) && solidRadius(t) > 0) for (const i of taken(t)) blocked.add(i);
  // Every open cell of the room, and every way in, joined from the first way in.
  const whole = () => {
    const first = [...ways].find((w) => !blocked.has(w));
    if (first === undefined) return true;
    const seen = new Set([first]);
    const stack = [first];
    while (stack.length)
      for (const j of near(stack.pop()!))
        if ((area.has(j) || ways.has(j)) && !blocked.has(j) && !seen.has(j)) {
          seen.add(j);
          stack.push(j);
        }
    return [...area, ...ways].every((i) => blocked.has(i) || seen.has(i));
  };
  // A room cut up already (other things, a pit): left as it is.
  if (!whole()) return f;
  const out = new Set<Floor['things'][number]>();
  for (const t of pieces) {
    const takes = taken(t).filter((i) => !blocked.has(i));
    if (takes.some((i) => ways.has(i) || doorstep.has(i))) {
      out.add(t);
      continue;
    }
    for (const i of takes) blocked.add(i);
    if (whole()) continue;
    for (const i of takes) blocked.delete(i);
    out.add(t);
  }
  return out.size ? { ...f, things: f.things.filter((t) => !out.has(t)) } : f;
}

/** Take out the room's wall props (signs, mirrors…) left with no wall beside them, after the corridors and doors are in. */
function dropHangingFree(f: Floor, r: Rect): Floor {
  const things = f.things.filter((t) => {
    if (t.type !== 'decoration' || typeof t.props.art !== 'string' || !hangsOnWall(t.props.art)) return true;
    const x = Math.floor(t.x);
    const y = Math.floor(t.y);
    if (x < r.x || y < r.y || x >= r.x + r.w || y >= r.y + r.h) return true;
    return wallSides(f, { x, y }).length > 0;
  });
  return things.length === f.things.length ? f : { ...f, things };
}

/** Take out solid furniture standing right inside an opening in a room's wall, or reaching into that cell. */
function clearDoorways(f: Floor, r: Rect): Floor {
  const { x0, y0, x1, y1 } = inner(r);
  const blocked = new Set<number>();
  const check = (wx: number, wy: number, ix: number, iy: number) => {
    const w = f.cells[wy * f.width + wx];
    if (w && w.kind === 'floor') blocked.add(iy * f.width + ix);
  };
  for (let x = x0; x <= x1; x++) {
    check(x, r.y, x, y0);
    check(x, r.y + r.h - 1, x, y1);
  }
  for (let y = y0; y <= y1; y++) {
    check(r.x, y, x0, y);
    check(r.x + r.w - 1, y, x1, y);
  }
  if (!blocked.size) return f;
  const cells = [...blocked].map((i) => ({ x: i % f.width, y: Math.floor(i / f.width) }));
  const inTheWay = (t: Floor['things'][number]) =>
    t.type === 'decoration' &&
    t.props.solid === true &&
    (blocked.has(Math.floor(t.y) * f.width + Math.floor(t.x)) || cells.some((c) => bodyReaches(t.x, t.y, solidRadius(t), c)));
  const things = f.things.filter((t) => !inTheWay(t));
  return things.length === f.things.length ? f : { ...f, things };
}
