/**
 * Room presets: a room with a look (walls, floor, ceiling, light) and furniture that
 * fits it, made in one go. The furniture goes in the corners and along the walls, with
 * the middle of each wall kept clear for doors, and maybe one piece in the middle of a
 * big room, so the room can always be walked through. Everything placed is an ordinary
 * object and can be moved or deleted afterwards. All pictures are built-in.
 */
import { decorationProps } from '../assets/builtin';
import { createRoom, placeThing, updateCells, MIN_ROOM_SIZE, type RoomOptions } from './ops';
import { SKY, type CellPos, type Floor, type LightFx, type Rect } from './types';

export type RoomPresetId =
  | 'office'
  | 'lab'
  | 'ward'
  | 'morgue'
  | 'storage'
  | 'security'
  | 'warehouse'
  | 'bunker'
  | 'armory'
  | 'server'
  | 'engine'
  | 'cave'
  | 'hall'
  | 'cabin'
  | 'cellblock'
  | 'yard'
  | 'corridor';

export interface RoomPreset {
  id: RoomPresetId;
  name: string;
  description: string;
  wall: string;
  floor: string;
  ceiling: string;
  light: number;
  lightFx?: LightFx;
  /** Decorations for the four inside corners, used in turn. */
  corners: string[];
  /** Decorations along the walls, used in turn, one every `gap` cells. */
  edge: string[];
  gap: number;
  /** One piece in the middle, for rooms at least 5 × 5 inside. */
  middle?: string;
}

export const ROOM_PRESETS: readonly RoomPreset[] = [
  {
    id: 'office',
    name: 'Office',
    description: 'Desks, chairs, cabinets and a plant.',
    wall: 'wall_white_panel',
    floor: 'floor_tile',
    ceiling: 'ceil_panels',
    light: 75,
    corners: ['deco_plant', 'deco_cabinet'],
    edge: ['deco_desk', 'deco_chair', 'deco_cabinet', 'deco_trash'],
    gap: 2,
    middle: 'deco_table',
  },
  {
    id: 'lab',
    name: 'Laboratory',
    description: 'Workbenches, terminals, gas tanks and specimen tanks.',
    wall: 'wall_lab',
    floor: 'floor_lab',
    ceiling: 'ceil_light_panel',
    light: 80,
    corners: ['deco_specimen_tank', 'deco_server_rack'],
    edge: ['deco_workbench', 'deco_holo_terminal', 'deco_gas_tanks'],
    gap: 2,
    middle: 'deco_specimen_tank',
  },
  {
    id: 'ward',
    name: 'Hospital ward',
    description: 'Beds along the walls, drip stands, a wheelchair and a gurney.',
    wall: 'wall_hospital',
    floor: 'floor_linoleum',
    ceiling: 'ceil_tiles',
    light: 70,
    corners: ['deco_medicine_cabinet', 'deco_iv_stand'],
    edge: ['deco_hospital_bed', 'deco_iv_stand', 'deco_hospital_bed', 'deco_wheelchair'],
    gap: 2,
    middle: 'deco_gurney',
  },
  {
    id: 'morgue',
    name: 'Morgue',
    description: 'Cold tiles, body bags and an operating table. Dim, flickering light.',
    wall: 'wall_morgue',
    floor: 'floor_tile_dirty',
    ceiling: 'ceil_tiles',
    light: 45,
    lightFx: 'flicker',
    corners: ['deco_medicine_cabinet'],
    edge: ['deco_body_bag', 'deco_gurney'],
    gap: 2,
    middle: 'deco_operating_table',
  },
  {
    id: 'storage',
    name: 'Storage room',
    description: 'Crates, boxes and barrels.',
    wall: 'wall_concrete',
    floor: 'floor_concrete',
    ceiling: 'ceil_concrete',
    light: 55,
    corners: ['deco_crates', 'deco_pallet_boxes'],
    edge: ['deco_crate', 'deco_barrel', 'deco_pallet_boxes'],
    gap: 2,
  },
  {
    id: 'security',
    name: 'Security office',
    description: 'Desks, a radio, a weapon rack and an electric cabinet.',
    wall: 'wall_steel_painted',
    floor: 'floor_rubber',
    ceiling: 'ceil_panels',
    light: 65,
    corners: ['deco_electric_cabinet', 'deco_weapon_rack'],
    edge: ['deco_desk', 'deco_radio_set', 'deco_chair'],
    gap: 2,
    middle: 'deco_table',
  },
  {
    id: 'warehouse',
    name: 'Warehouse',
    description: 'A big shed: pallets, oil drums and a tool cart.',
    wall: 'wall_corrugated',
    floor: 'floor_concrete_oily',
    ceiling: 'ceil_catwalk',
    light: 60,
    corners: ['deco_pallet_boxes', 'deco_crates'],
    edge: ['deco_pallet_boxes', 'deco_oil_drum', 'deco_crates'],
    gap: 3,
    middle: 'deco_tool_cart',
  },
  {
    id: 'bunker',
    name: 'Bunker',
    description: 'Army cots, footlockers, sandbags, ammo crates and a radio.',
    wall: 'wall_bunker',
    floor: 'floor_concrete',
    ceiling: 'ceil_bunker',
    light: 60,
    corners: ['deco_sandbags', 'deco_ammo_crates'],
    edge: ['deco_army_cot', 'deco_footlocker', 'deco_jerry_cans', 'deco_radio_set'],
    gap: 2,
    middle: 'deco_table',
  },
  {
    id: 'armory',
    name: 'Armory',
    description: 'Weapon racks, ammo crates and a workbench.',
    wall: 'wall_armory',
    floor: 'floor_painted',
    ceiling: 'ceil_metal',
    light: 70,
    corners: ['deco_weapon_rack'],
    edge: ['deco_ammo_crates', 'deco_weapon_rack', 'deco_footlocker'],
    gap: 2,
    middle: 'deco_workbench',
  },
  {
    id: 'server',
    name: 'Server room',
    description: 'Rows of server racks and a terminal, in a soft pulsing light.',
    wall: 'wall_computer',
    floor: 'floor_deck',
    ceiling: 'ceil_duct',
    light: 55,
    lightFx: 'pulse',
    corners: ['deco_electric_cabinet'],
    edge: ['deco_server_rack'],
    gap: 1,
    middle: 'deco_holo_terminal',
  },
  {
    id: 'engine',
    name: 'Engine room',
    description: 'Generators, pipes and gas tanks around a reactor core.',
    wall: 'wall_machinery',
    floor: 'floor_grate',
    ceiling: 'ceil_pipes',
    light: 60,
    corners: ['deco_generator'],
    edge: ['deco_pipes', 'deco_gas_tanks', 'deco_electric_cabinet'],
    gap: 2,
    middle: 'deco_reactor_core',
  },
  {
    id: 'cave',
    name: 'Cave',
    description: 'Rough rock, rocks and old bones, lit by firelight.',
    wall: 'wall_rock',
    floor: 'floor_dirt',
    ceiling: 'wall_rock',
    light: 40,
    lightFx: 'fire',
    corners: ['deco_rock'],
    edge: ['deco_bones', 'deco_rock'],
    gap: 3,
    middle: 'deco_brazier',
  },
  {
    id: 'hall',
    name: 'Stone hall',
    description: 'A castle hall: candelabras, braziers and a long table.',
    wall: 'wall_stone',
    floor: 'floor_marble',
    ceiling: 'ceil_beams',
    light: 65,
    corners: ['deco_candelabra'],
    edge: ['deco_brazier', 'deco_pillar'],
    gap: 3,
    middle: 'deco_table',
  },
  {
    id: 'cabin',
    name: 'Log cabin',
    description: 'Log walls, a lamp, a table and chairs, a footlocker.',
    wall: 'wall_logs',
    floor: 'floor_wood',
    ceiling: 'ceil_beams',
    light: 55,
    corners: ['deco_lamp', 'deco_footlocker'],
    edge: ['deco_chair', 'deco_table'],
    gap: 3,
  },
  {
    id: 'cellblock',
    name: 'Cell block',
    description: 'Bare concrete, cots, cages and rubbish.',
    wall: 'wall_concrete_rebar',
    floor: 'floor_concrete',
    ceiling: 'ceil_concrete',
    light: 45,
    corners: ['deco_rusty_cage'],
    edge: ['deco_army_cot', 'deco_trash'],
    gap: 2,
  },
  {
    id: 'yard',
    name: 'Yard (open sky)',
    description: 'Outdoors: grass under the sky, trees and rocks along the walls.',
    wall: 'wall_brick',
    floor: 'floor_grass',
    ceiling: SKY,
    light: 85,
    corners: ['deco_tree'],
    edge: ['deco_rock', 'deco_plant', 'deco_tree'],
    gap: 3,
  },
  {
    id: 'corridor',
    name: 'Corridor',
    description: 'A plain hallway with emergency lights in the corners. No furniture in the way.',
    wall: 'wall_concrete_panels',
    floor: 'floor_marked',
    ceiling: 'ceil_light_panel',
    light: 65,
    corners: ['deco_emergency_light'],
    edge: [],
    gap: 1,
  },
];

const byId = new Map(ROOM_PRESETS.map((p) => [p.id, p]));

export const getRoomPreset = (id: string): RoomPreset | undefined => byId.get(id as RoomPresetId);

/** Cells along the inside of the walls, going round clockwise from the top-left corner, corners left out. */
function ring(x0: number, y0: number, x1: number, y1: number): { pos: CellPos; side: 'n' | 'e' | 's' | 'w' }[] {
  const out: { pos: CellPos; side: 'n' | 'e' | 's' | 'w' }[] = [];
  for (let x = x0 + 1; x < x1; x++) out.push({ pos: { x, y: y0 }, side: 'n' });
  for (let y = y0 + 1; y < y1; y++) out.push({ pos: { x: x1, y }, side: 'e' });
  for (let x = x1 - 1; x > x0; x--) out.push({ pos: { x, y: y1 }, side: 's' });
  for (let y = y1 - 1; y > y0; y--) out.push({ pos: { x: x0, y }, side: 'w' });
  return out;
}

/**
 * Where furniture may stand: an open cell of the room with nothing on it, and not in
 * front of a way in or out (an opening or a door in the wall beside it).
 */
function canFurnish(f: Floor, p: CellPos): boolean {
  const cell = f.cells[p.y * f.width + p.x];
  if (!cell || cell.kind !== 'floor' || cell.door) return false;
  if (f.things.some((t) => Math.floor(t.x) === p.x && Math.floor(t.y) === p.y)) return false;
  for (const [dx, dy] of [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ]) {
    const n = f.cells[(p.y + dy) * f.width + p.x + dx];
    if (n?.door) return false;
  }
  return true;
}

/** Is the cell next to the wall on this side open to the outside of the room (a doorway or a corridor)? */
function opensOutward(f: Floor, p: CellPos, side: 'n' | 'e' | 's' | 'w'): boolean {
  const [dx, dy] = side === 'n' ? [0, -1] : side === 's' ? [0, 1] : side === 'e' ? [1, 0] : [-1, 0];
  const wall = f.cells[(p.y + dy) * f.width + p.x + dx];
  return !!wall && wall.kind === 'floor';
}

/**
 * Make a room in a preset style: walls, floor, ceiling and light from the preset
 * (or from `o`, where given), then its furniture. `rect` includes the walls, like the
 * Room tool. Returns the floor unchanged if the room is too small or the preset is unknown.
 */
export function createPresetRoom(f: Floor, rect: Rect, presetId: string, o: Partial<RoomOptions> = {}): Floor {
  const p = getRoomPreset(presetId);
  if (!p || rect.w < MIN_ROOM_SIZE || rect.h < MIN_ROOM_SIZE) return f;
  let out = createRoom(f, rect, {
    wall: o.wall ?? p.wall,
    floor: o.floor ?? p.floor,
    ceiling: o.ceiling ?? p.ceiling,
    light: o.light ?? p.light,
    floorHeight: o.floorHeight,
    ceilingHeight: o.ceilingHeight,
  });
  if (p.lightFx) {
    const fx = p.lightFx;
    const inside: number[] = [];
    for (let y = rect.y + 1; y < rect.y + rect.h - 1; y++) for (let x = rect.x + 1; x < rect.x + rect.w - 1; x++) inside.push(y * out.width + x);
    out = updateCells(out, inside, (cell) => ({ ...cell, lightFx: fx }));
  }
  return furnishRoom(out, rect, p.id);
}

/**
 * Put a preset's furniture in a room that is already there (`rect` includes the walls).
 * Rooms less than 3 cells across inside get only their corner pieces, if any fit.
 */
export function furnishRoom(f: Floor, rect: Rect, presetId: string): Floor {
  const p = getRoomPreset(presetId);
  if (!p) return f;
  const x0 = rect.x + 1;
  const y0 = rect.y + 1;
  const x1 = rect.x + rect.w - 2;
  const y1 = rect.y + rect.h - 2;
  const iw = x1 - x0 + 1;
  const ih = y1 - y0 + 1;
  if (iw < 1 || ih < 1) return f;
  let out = f;
  const put = (pos: CellPos, art: string) => {
    if (canFurnish(out, pos)) out = placeThing(out, 'decoration', pos, 0, undefined, decorationProps(art));
  };
  // A narrow room is a passage: furniture would block it.
  const roomy = iw >= 3 && ih >= 3;
  if (p.corners.length && (roomy || p.edge.length === 0)) {
    const corners: [CellPos, 'n' | 's', 'e' | 'w'][] = [
      [{ x: x0, y: y0 }, 'n', 'w'],
      [{ x: x1, y: y0 }, 'n', 'e'],
      [{ x: x1, y: y1 }, 's', 'e'],
      [{ x: x0, y: y1 }, 's', 'w'],
    ];
    const seen = new Set<string>();
    corners.forEach(([pos, a, b], i) => {
      const key = `${pos.x},${pos.y}`;
      if (seen.has(key)) return;
      seen.add(key);
      if (!roomy && iw * ih < 4) return;
      if (opensOutward(out, pos, a) || opensOutward(out, pos, b)) return;
      put(pos, p.corners[i % p.corners.length]);
    });
  }
  if (!roomy || !p.edge.length) return out;
  // Along the walls, leaving the middle of each wall clear for a door.
  const midX = (x0 + x1) / 2;
  const midY = (y0 + y1) / 2;
  let k = 0;
  let step = 0;
  for (const { pos, side } of ring(x0, y0, x1, y1)) {
    const along = side === 'n' || side === 's' ? Math.abs(pos.x - midX) : Math.abs(pos.y - midY);
    const half = side === 'n' || side === 's' ? iw / 2 : ih / 2;
    if (along <= Math.max(1, half / 3)) continue;
    if (step++ % p.gap !== 0) continue;
    if (opensOutward(out, pos, side)) continue;
    put(pos, p.edge[k++ % p.edge.length]);
  }
  if (p.middle && iw >= 5 && ih >= 5) put({ x: Math.floor(midX), y: Math.floor(midY) }, p.middle);
  return out;
}
