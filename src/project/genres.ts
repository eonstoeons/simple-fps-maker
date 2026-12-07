/**
 * Genre templates: a small ready-to-play game in a style (horror, classic shooter,
 * military, sci-fi, fantasy, survival). Each is three rooms joined by corridors:
 * the start with a weapon, a big middle room with enemies, supplies and a red key,
 * and a last room behind a red-key door with more enemies and the exit. The game
 * settings fit the style too (flashlight, hands). Everything is built with the same
 * operations as the editor tools, so it can all be changed afterwards.
 */
import { decorationProps } from '../assets/builtin';
import { applyFlashlightPreset, type FlashlightPreset } from './flashlight';
import { DEFAULT_HANDS, type HandSettings } from './hands';
import { createLevel } from './defaults';
import { replaceFloor, setMapPlayerStart } from './maps';
import { createCorridor, createRoom, paintCells, placeDoor, placeThing, updateCells } from './ops';
import { SKY, type CellPos, type Environment, type Floor, type GameSettings, type Level, type LightFx, type ThingType } from './types';

export type GenreId = 'horror' | 'classic' | 'military' | 'scifi' | 'fantasy' | 'survival';

interface Look {
  wall: string;
  floor: string;
  ceiling: string;
  light: number;
}

/** [type, x, y, angle (degrees), props]; a decoration's type is its picture, e.g. 'deco_crate'. */
type Put = [string, number, number, number?, Record<string, string | number | boolean>?];

interface GenreSpec {
  id: GenreId;
  name: string;
  description: string;
  env: Partial<Environment>;
  /** The start room, the middle hall, the last room, and the corridors. */
  rooms: [Look, Look, Look];
  corridor: Look;
  doors: [string, string];
  things: Put[];
  /** Cells of the hall to paint (pits, puddles, rubble), with a texture. */
  patches?: { cells: CellPos[]; floor: string; lightFx?: LightFx }[];
  pillars?: { cells: CellPos[]; wall: string };
  flashlight?: FlashlightPreset;
  hands?: Partial<HandSettings>;
}

const rect = (x0: number, y0: number, x1: number, y1: number): CellPos[] => {
  const out: CellPos[] = [];
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) out.push({ x, y });
  return out;
};

/*
 * The layout (inside the walls): the start room x 5…12, y 18…27; the hall x 19…30,
 * y 14…31; the last room x 37…44, y 18…27. Corridors run along y 22, with a door
 * into the hall at x 18 and the red-key door at x 36. The player starts at (6, 22)
 * facing east.
 */
const START = { x: 4, y: 17, w: 10, h: 12 };
const HALL = { x: 18, y: 13, w: 14, h: 20 };
const LAST = { x: 36, y: 17, w: 10, h: 12 };

const SPECS: Record<GenreId, GenreSpec> = {
  horror: {
    id: 'horror',
    name: 'Horror: the abandoned hospital',
    description: 'Dark wards, flickering lights and the dead walking. A flashlight, a pistol and a shotgun.',
    env: { sky: 'night', fogColor: '#0a0c0d', fogDensity: 55, ambientLight: 4, lightTint: '#d8e4dc' },
    rooms: [
      { wall: 'wall_hospital', floor: 'floor_tile_dirty', ceiling: 'ceil_tiles', light: 45 },
      { wall: 'wall_mold', floor: 'floor_linoleum', ceiling: 'ceil_broken', light: 30 },
      { wall: 'wall_morgue', floor: 'floor_tile_dirty', ceiling: 'ceil_tiles', light: 35 },
    ],
    corridor: { wall: 'wall_hospital', floor: 'floor_linoleum', ceiling: 'ceil_tiles', light: 25 },
    doors: ['door_hospital_old', 'door_hospital'],
    patches: [{ cells: rect(23, 17, 26, 19), floor: 'floor_tile_dirty', lightFx: 'flicker' }],
    things: [
      ['weapon_pistol', 9, 20],
      ['pickup_battery', 9, 25],
      ['deco_wheelchair', 5, 18],
      ['deco_iv_stand', 12, 27],
      ['deco_hospital_bed', 20, 15],
      ['deco_hospital_bed', 23, 15],
      ['deco_gurney', 29, 29],
      ['deco_body_bag', 21, 28],
      ['deco_medicine_cabinet', 30, 15],
      ['weapon_shotgun', 24, 22],
      ['ammo_shells', 20, 30],
      ['pickup_health', 29, 18],
      ['enemy_zombie', 27, 16, 180],
      ['enemy_zombie', 22, 29, 180],
      ['enemy_zombie', 29, 24, 180],
      ['key_red', 26, 30],
      ['deco_operating_table', 40, 22],
      ['deco_specimen_tank', 44, 18],
      ['enemy_bloater', 41, 25, 180],
      ['enemy_zombie', 43, 20, 180],
      ['pickup_medkit', 38, 18],
      ['exit', 43, 26],
    ],
    flashlight: 'horror',
    hands: { skin: 'skin3', sleeve: 'white' },
  },
  classic: {
    id: 'classic',
    name: 'Classic shooter: the demon base',
    description: 'Fast and loud. A brick base over lava, demons and hounds, a double-barrel and a rocket launcher.',
    env: { sky: 'dusk', fogColor: '#2a0f08', fogDensity: 20, ambientLight: 18, lightTint: '#ffe2c8' },
    rooms: [
      { wall: 'wall_brick_red', floor: 'floor_stone', ceiling: 'ceil_metal', light: 80 },
      { wall: 'wall_rock', floor: 'floor_damaged', ceiling: SKY, light: 85 },
      { wall: 'wall_riveted', floor: 'floor_metal', ceiling: 'ceil_light_panel', light: 75 },
    ],
    corridor: { wall: 'wall_brick_red', floor: 'floor_grate', ceiling: 'ceil_metal', light: 65 },
    doors: ['door_metal', 'door_blast'],
    patches: [{ cells: [...rect(22, 17, 24, 19), ...rect(25, 26, 27, 28)], floor: 'floor_lava', lightFx: 'fire' }],
    pillars: { cells: [...rect(29, 18, 29, 19), ...rect(20, 27, 20, 28)], wall: 'wall_rock' },
    things: [
      ['weapon_shotgun', 9, 22],
      ['ammo_shells', 11, 19],
      ['pickup_armor', 11, 26],
      ['weapon_double', 25, 22],
      ['ammo_shells', 21, 15],
      ['weapon_rocket', 29, 30],
      ['ammo_rockets', 21, 30],
      ['pickup_health', 30, 15],
      ['barrel', 27, 15],
      ['barrel', 28, 16],
      ['enemy_demon', 27, 21, 180],
      ['enemy_demon', 23, 29, 180],
      ['enemy_skitter', 28, 25, 180],
      ['enemy_hound', 24, 15, 180],
      ['key_red', 30, 31],
      ['power_mega', 40, 19],
      ['enemy_demon', 43, 21, 180],
      ['enemy_demon', 42, 25, 180],
      ['enemy_hound', 39, 26, 180],
      ['exit', 44, 27],
    ],
    hands: { skin: 'skin5', gloves: 'military', sleeve: 'olive' },
  },
  military: {
    id: 'military',
    name: 'Military: the bunker',
    description: 'Concrete and sandbags. Soldiers and a heavy gunner hold the bunker; take a rifle and grenades.',
    env: { sky: 'cloudy', fogColor: '#4a4f52', fogDensity: 25, ambientLight: 14, lightTint: '#f2f0e6' },
    rooms: [
      { wall: 'wall_bunker', floor: 'floor_concrete', ceiling: 'ceil_bunker', light: 70 },
      { wall: 'wall_concrete_panels', floor: 'floor_marked', ceiling: 'ceil_bunker', light: 75 },
      { wall: 'wall_armory', floor: 'floor_concrete_oily', ceiling: 'ceil_bunker', light: 65 },
    ],
    corridor: { wall: 'wall_camo', floor: 'floor_concrete', ceiling: 'ceil_vent', light: 55 },
    doors: ['door_metal', 'door_security'],
    pillars: { cells: [...rect(22, 18, 22, 19), ...rect(27, 26, 27, 27)], wall: 'wall_sandbags' },
    things: [
      ['weapon_rifle', 9, 22],
      ['ammo_bullets', 11, 19],
      ['deco_army_cot', 5, 18],
      ['deco_footlocker', 5, 27],
      ['deco_sandbags', 24, 18],
      ['deco_sandbags', 25, 27],
      ['deco_ammo_crates', 30, 14],
      ['deco_radio_set', 19, 14],
      ['weapon_grenade', 21, 30],
      ['ammo_grenades', 22, 31],
      ['pickup_helmet', 30, 31],
      ['pickup_health', 19, 22],
      ['enemy_soldier', 26, 19, 180],
      ['enemy_soldier', 28, 25, 180],
      ['enemy_soldier', 24, 30, 180],
      ['key_red', 29, 14],
      ['deco_weapon_rack', 44, 18],
      ['deco_crates', 37, 27],
      ['weapon_smg', 38, 18],
      ['enemy_gunner', 42, 22, 180],
      ['enemy_soldier', 43, 26, 180],
      ['exit', 44, 27],
    ],
    flashlight: 'standard',
    hands: { skin: 'skin6', gloves: 'tactical', sleeve: 'olive' },
  },
  scifi: {
    id: 'scifi',
    name: 'Sci-fi: the research station',
    description: 'Glowing labs, cryo pods and something that got loose. Aliens, skitters and a plasma rifle.',
    env: { sky: 'night', fogColor: '#08121c', fogDensity: 30, ambientLight: 10, lightTint: '#cfe6ff' },
    rooms: [
      { wall: 'wall_scifi', floor: 'floor_scifi', ceiling: 'ceil_scifi', light: 70 },
      { wall: 'wall_lab', floor: 'floor_lab', ceiling: 'ceil_light_panel', light: 75 },
      { wall: 'wall_reactor', floor: 'floor_glow_grid', ceiling: 'ceil_scifi', light: 60 },
    ],
    corridor: { wall: 'wall_bulkhead', floor: 'floor_steel_deck', ceiling: 'ceil_pipes', light: 55 },
    doors: ['door_airlock', 'door_scifi'],
    patches: [{ cells: rect(23, 21, 26, 24), floor: 'floor_glow_grid', lightFx: 'pulse' }],
    things: [
      ['weapon_pistol', 9, 22],
      ['deco_holo_terminal', 5, 18],
      ['deco_server_rack', 12, 18],
      ['weapon_plasma', 24, 22],
      ['ammo_cells', 20, 15],
      ['ammo_cells', 29, 30],
      ['deco_cryo_pod', 19, 14],
      ['deco_cryo_pod', 21, 14],
      ['deco_specimen_tank', 30, 14],
      ['deco_energy_pylon', 19, 31],
      ['pickup_armor', 30, 22],
      ['enemy_alien', 27, 17, 180],
      ['enemy_skitter', 22, 28, 180],
      ['enemy_skitter', 28, 29, 180],
      ['key_red', 19, 26],
      ['deco_reactor_core', 41, 22],
      ['pickup_medkit', 38, 18],
      ['enemy_alien', 43, 19, 180],
      ['enemy_alien', 43, 25, 180],
      ['exit', 37, 27],
    ],
    flashlight: 'futuristic',
    hands: { skin: 'skin2', gloves: 'scifi', sleeve: 'navy' },
  },
  fantasy: {
    id: 'fantasy',
    name: 'Fantasy: the old keep',
    description: 'Stone halls, an open courtyard at dusk, braziers and bones. A longbow, an axe and a crossbow.',
    env: { sky: 'dusk', fogColor: '#2b2330', fogDensity: 25, ambientLight: 14, lightTint: '#ffd9a8' },
    rooms: [
      { wall: 'wall_stone', floor: 'floor_wood', ceiling: 'ceil_beams', light: 65 },
      { wall: 'wall_stone_old', floor: 'floor_stone', ceiling: SKY, light: 80 },
      { wall: 'wall_masonry', floor: 'floor_marble', ceiling: 'ceil_beams', light: 60 },
    ],
    corridor: { wall: 'wall_stone', floor: 'floor_stone', ceiling: 'ceil_beams', light: 50 },
    doors: ['door_wood', 'door_wood'],
    pillars: { cells: [...rect(22, 17, 22, 17), ...rect(27, 17, 27, 17), ...rect(22, 28, 22, 28), ...rect(27, 28, 27, 28)], wall: 'wall_stone_old' },
    things: [
      ['weapon_longbow', 9, 22],
      ['ammo_arrows', 11, 19],
      ['weapon_axe', 11, 26],
      ['deco_table', 6, 19],
      ['deco_chair', 7, 19],
      ['deco_candelabra', 12, 18],
      ['deco_brazier', 20, 15],
      ['deco_brazier', 29, 15],
      ['deco_brazier', 20, 30],
      ['deco_brazier', 29, 30],
      ['deco_tree', 24, 22],
      ['deco_bones', 26, 29],
      ['deco_rusty_cage', 30, 19], // not at 30, 22: there it stood in the only way to the exit
      ['weapon_medievalxbow', 19, 22],
      ['ammo_bolts', 21, 26],
      ['pickup_health', 28, 22],
      ['enemy_zombie', 26, 16, 180],
      ['enemy_skitter', 23, 27, 180],
      ['enemy_demon', 28, 26, 180],
      ['key_red', 25, 31],
      ['deco_candelabra', 44, 18],
      ['deco_bones', 39, 26],
      ['pickup_vial', 38, 18],
      ['enemy_demon', 42, 21, 180],
      ['enemy_zombie', 43, 25, 180],
      ['exit', 44, 27],
    ],
    flashlight: 'standard',
    hands: { skin: 'skin4', gloves: 'leather', sleeve: 'brown' },
  },
  survival: {
    id: 'survival',
    name: 'Survival: the frozen outpost',
    description: 'A snowed-in outpost at night. Little ammo, a crossbow and an axe, hounds outside. Keep the flashlight charged.',
    env: { sky: 'night', fogColor: '#c8d2dc', fogDensity: 60, ambientLight: 10, lightTint: '#dbe6f5' },
    rooms: [
      { wall: 'wall_logs', floor: 'floor_wood', ceiling: 'ceil_beams', light: 55 },
      { wall: 'wall_logs', floor: 'floor_snow', ceiling: SKY, light: 45 },
      { wall: 'wall_wood_old', floor: 'floor_wood', ceiling: 'ceil_beams', light: 40 },
    ],
    corridor: { wall: 'wall_wood', floor: 'floor_dirt', ceiling: 'ceil_beams', light: 35 },
    doors: ['door_wood', 'door_loading'],
    pillars: { cells: [...rect(23, 19, 24, 20), ...rect(26, 25, 27, 26)], wall: 'wall_rock' },
    things: [
      ['weapon_axe', 9, 22],
      ['weapon_crossbow', 11, 19],
      ['ammo_bolts', 6, 26],
      ['deco_lamp', 5, 18],
      ['deco_jerry_cans', 12, 27],
      ['deco_tree', 20, 15],
      ['deco_tree', 30, 16],
      ['deco_tree', 21, 29],
      ['deco_rock', 29, 29],
      ['deco_oil_drum', 19, 23],
      ['pickup_battery', 30, 22],
      ['ammo_bolts', 25, 15],
      ['enemy_hound', 27, 17, 180],
      ['enemy_hound', 22, 26, 180],
      ['enemy_zombie', 29, 31, 180],
      ['key_red', 24, 31],
      ['deco_work_light', 44, 18],
      ['deco_generator', 37, 18],
      ['pickup_health', 38, 27],
      ['enemy_zombie', 42, 22, 180],
      ['enemy_hound', 43, 26, 180],
      ['exit', 44, 27],
    ],
    flashlight: 'rechargeable',
    hands: { skin: 'skin1', gloves: 'work', sleeve: 'red' },
  },
};

export const GENRES: readonly { id: GenreId; name: string; description: string }[] = (Object.keys(SPECS) as GenreId[]).map((id) => ({
  id,
  name: SPECS[id].name,
  description: SPECS[id].description,
}));

export const isGenre = (id: string): id is GenreId => id in SPECS;

/** How many things a genre template puts on its map (besides the player start). */
export const genreThingCount = (id: GenreId): number => SPECS[id].things.length;

function put(f: Floor, [type, x, y, angle = 0, props]: Put): Floor {
  if (type.startsWith('deco_')) return placeThing(f, 'decoration', { x, y }, angle, undefined, decorationProps(type));
  return placeThing(f, type as Exclude<ThingType, 'player_start'>, { x, y }, angle, undefined, props ?? {});
}

/** The map of a genre template. */
export function buildGenreLevel(id: GenreId, name = 'Map 1'): Level {
  const g = SPECS[id];
  let level = createLevel(name, 48, 48);
  level = { ...level, environment: { ...level.environment, ...g.env } };
  const ground = level.floors[0].id;
  const [a, b, c] = g.rooms;
  const corridor = (from: CellPos, to: CellPos) => (f: Floor) => createCorridor(f, from, to, { width: 1, bend: 'horizontal-first', ...g.corridor });
  let f = level.floors[0];
  f = createRoom(f, START, a);
  f = createRoom(f, HALL, b);
  f = createRoom(f, LAST, c);
  f = corridor({ x: 12, y: 22 }, { x: 17, y: 22 })(f);
  f = corridor({ x: 30, y: 22 }, { x: 35, y: 22 })(f);
  // The corridors' first and last cells are inside the rooms: give them the rooms' look back.
  for (const [at, look] of [
    [{ x: 12, y: 22 }, a],
    [{ x: 30, y: 22 }, b],
  ] as const) {
    f = paintCells(f, [at], { mode: 'floor', texture: look.floor, ceiling: look.ceiling });
    f = paintCells(f, [at], { mode: 'ceiling', texture: look.ceiling });
    f = updateCells(f, [at.y * f.width + at.x], (cell) => ({ ...cell, light: look.light }));
  }
  f = placeDoor(f, { x: 18, y: 22 }, { texture: g.doors[0], key: null });
  f = placeDoor(f, { x: 36, y: 22 }, { texture: g.doors[1], key: 'red' });
  if (g.pillars) f = paintCells(f, g.pillars.cells, { mode: 'wall', texture: g.pillars.wall });
  for (const p of g.patches ?? []) {
    f = paintCells(f, p.cells, { mode: 'floor', texture: p.floor, ceiling: b.ceiling });
    if (p.lightFx) {
      const fx = p.lightFx;
      const at = new Set(p.cells.map((q) => q.y * f.width + q.x));
      f = updateCells(f, [...at], (cell) => ({ ...cell, lightFx: fx }));
    }
  }
  for (const t of g.things) f = put(f, t);
  level = replaceFloor(level, f);
  return setMapPlayerStart(level, ground, { x: 6, y: 22 }, 0);
}

/** The game settings a genre template starts with: its flashlight and hands. */
export function genreSettings(id: GenreId, s: GameSettings): GameSettings {
  const g = SPECS[id];
  const hands: HandSettings = { ...DEFAULT_HANDS, ...s.hands, ...g.hands };
  const flashlight = g.flashlight ? applyFlashlightPreset({ ...s.flashlight, enabled: true }, g.flashlight) : s.flashlight;
  return { ...s, hands, flashlight };
}
