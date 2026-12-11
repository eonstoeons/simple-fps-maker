/**
 * Loading untrusted project data (imports, old saves, damaged storage).
 *
 * normalizeProject() turns anything project-shaped into a valid Project and
 * lists every repair it had to make, so the editor can tell the user what
 * happened instead of failing or silently changing their work. It throws
 * ProjectError only when there is nothing recognisable to recover.
 */
import { normalizeSpec } from '../charstudio/templates';
import { normalizeEndless } from './endlessSettings';
import { TEXTURE_SCALES, normalizeAdjust, normalizeSheet, normalizeStudioLayers } from './media';
import { normalizeSky } from './skies';
import { DEFAULT_LIGHT, DEFAULT_TEXTURES, EMPTY_CELL, createLevel, defaultEnvironment, defaultFloorName } from './defaults';
import { makeId } from './ids';
import { renameOldIds } from '../assets/renamed';
import { maxFloorsFor } from './maps';
import { clampHeight, normAngle } from './ops';
import { ALL_WEAPON_IDS, normalizeRules } from './rules';
import { normalizeMapCard, normalizeMapTypes } from './mapTypes';
import { normalizeCampaigns, normalizeEpisodes, storyHolders } from './campaign';
import { normalizeExportSettings } from './exporting';
import {
  dropMissingDialogueRefs,
  dropMissingGotos,
  dropMissingScopes,
  dropMissingStoryRefs,
  episodeStoryAsLevel,
  normalizeEpisodeStory,
  normalizeLevelStory,
  normalizeStory,
  type AssetCheck,
} from './story';
import { normalizeTouchSettings } from './touch';
import { normalizeController } from './controller';
import { normalizeHud } from './hud';
import { normalizeAudioSettings, normalizeMapAcoustics } from './audioSettings';
import { readRecipe } from './music';
import { isThingType, npcCreature } from './things';
import { normalizeWeapons } from '../weaponstudio/engine';
import { CLASSIC_WEAPON_IDS } from '../assets/weaponPacks';

/**
 * While a file is read: its own Weapon Studio weapons' ids. Its maps' pickups of them and its start weapons are kept
 * whatever project the game has registered (the file may not be the open one: an import, a backup).
 */
let fileWeapons: ReadonlySet<string> = new Set();
const isFileWeaponThing = (t: unknown): boolean => typeof t === 'string' && t.startsWith('weapon_ws_') && fileWeapons.has(t.slice(7));
import { numberCheckpoints } from './checkpoints';
import { normalizeHistory, withGeneratedRecord } from './boomer/record';
import { normalizeOriginalityMemory } from './originality/memory';
import { dropMissingCampaignRefs, normalizeCampaignPlans } from './campaigngen/save';
import { dropMissingPackRefs, normalizePacks } from './pack/save';
import { normalizeCredit } from './originality/credits';
import {
  FLOOR_SPACING,
  HAZARD_KINDS,
  KEY_COLORS,
  LIFT_DEFAULTS,
  LIGHT_FX,
  MAX_ELEVATION,
  MAX_WATER_DEPTH,
  MIN_ELEVATION,
  WATER_COLORS,
  WEATHER_KINDS,
  MAX_MAP_SIZE,
  MAX_TOTAL_CELLS,
  MIN_MAP_SIZE,
  PLAYER_HEIGHT,
  PROJECT_FORMAT,
  PROJECT_VERSION,
  type AssetKind,
  type AssetMeta,
  type Cell,
  type CellKind,
  type Environment,
  type Floor,
  type HazardKind,
  type KeyColor,
  type Level,
  type LightFx,
  type Project,
  type Water,
  type WaterColor,
  type WeatherKind,
  type WeaponId,
  type Thing,
} from './types';

export class ProjectError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ProjectError';
  }
}

export interface NormalizeResult {
  project: Project;
  /** Plain-language notes about anything that had to be fixed. */
  repairs: string[];
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown, fallback: string) => (typeof v === 'string' && v.trim() ? v : fallback);
const num = (v: unknown, fallback: number) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const HEX = /^#[0-9a-fA-F]{6}$/;
const color = (v: unknown, fallback: string) => (typeof v === 'string' && HEX.test(v) ? v : fallback);

/** The most maps a project can have, and the most cells in all its maps (sixteen of the biggest). */
export const MAX_LEVELS = 500;
export const MAX_PROJECT_CELLS = 16 * MAX_TOTAL_CELLS;
/**
 * What a file may hold before maps are left out when it is opened: well past what the app lets a
 * project grow to (above), so a project the app saved always opens whole. Only a damaged or made-up
 * file goes past it.
 */
export const FILE_MAX_LEVELS = 2 * MAX_LEVELS;
/** The most episodes and campaigns a project keeps (a file with more has the rest left out). */
export const MAX_EPISODES = 200;
export const MAX_CAMPAIGNS = 100;
export const FILE_MAX_CELLS = 2 * MAX_PROJECT_CELLS;

/** Cells in all the project's maps (width × height × floors). */
export function projectCells(p: Pick<Project, 'levels'>): number {
  let n = 0;
  for (const l of p.levels) n += l.width * l.height * l.floors.length;
  return n;
}

/**
 * Why a change would take the project past what it can hold (MAX_LEVELS maps, MAX_PROJECT_CELLS
 * cells), or null. A change that does not add maps or cells is always fine, even in a project that
 * is already past it.
 */
export function projectTooBig(
  before: (Pick<Project, 'levels'> & Partial<Pick<Project, 'episodes' | 'campaigns'>>) | null,
  after: Pick<Project, 'levels'> & Partial<Pick<Project, 'episodes' | 'campaigns'>>,
): string | null {
  // Episodes and campaigns: as many as a file keeps (campaign.ts normalizeEpisodes / normalizeCampaigns), so
  // none made here is cut when the project is opened again (C5-13, FXB). Copying an episode adds one too.
  const eps = after.episodes?.length ?? 0;
  const hadEps = before?.episodes?.length ?? 0;
  if (eps > MAX_EPISODES && eps > hadEps)
    return `A project can have up to ${MAX_EPISODES} episodes, and this one has ${hadEps}. Delete an episode first, or start another project.`;
  const camps = after.campaigns?.length ?? 0;
  const hadCamps = before?.campaigns?.length ?? 0;
  if (camps > MAX_CAMPAIGNS && camps > hadCamps)
    return `A project can have up to ${MAX_CAMPAIGNS} campaigns, and this one has ${hadCamps}. Delete a campaign first, or start another project.`;
  if (before && after.levels === before.levels) return null;
  const had = before?.levels.length ?? 0;
  if (after.levels.length > MAX_LEVELS && after.levels.length > had)
    return `A project can have up to ${MAX_LEVELS} maps, and this one has ${had}. Delete a map first, or start another project.`;
  const cells = projectCells(after);
  if (cells > MAX_PROJECT_CELLS && cells > (before ? projectCells(before) : 0))
    return `That would make the project too big: all its maps together can have up to ${MAX_PROJECT_CELLS / MAX_TOTAL_CELLS} times the cells of the biggest map (${MAX_PROJECT_CELLS / MAX_TOTAL_CELLS} maps of 256 × 256 with 16 floors). Make maps smaller, delete floors or maps, or start another project.`;
  return null;
}

const CELL_KINDS: readonly CellKind[] = ['empty', 'wall', 'floor'];
const ASSET_KINDS: readonly AssetKind[] = ['texture', 'sky', 'sprite', 'sound', 'music'];

/**
 * Identical cells share one object. Big multi-floor maps have up to a million
 * cells but only a few hundred different ones, so this keeps memory small.
 */
export function cellKey(c: Cell): string {
  return `${c.kind}|${c.wall}|${c.floor}|${c.ceiling}|${c.floorHeight}|${c.ceilingHeight}|${c.light}|${c.door ? `${c.door.key}|${c.door.texture}|${c.door.remote ? 1 : 0}` : ''}${c.window ? '|w' : ''}${c.lift ? `|l${c.lift.to},${c.lift.wait},${c.lift.speed},${c.lift.touch ? 1 : 0}` : ''}${c.secret ? '|s' : ''}${c.hazard ? `|h${c.hazard}` : ''}${c.lightFx ? `|f${c.lightFx}` : ''}${c.water ? `|W${JSON.stringify(c.water)}` : ''}${c.stairs ? `|S${c.stairs}` : ''}`;
}

class CellInterner {
  private map = new Map<string, Cell>();
  get(c: Cell): Cell {
    if (c.kind === 'empty') return EMPTY_CELL;
    const key = cellKey(c);
    const hit = this.map.get(key);
    if (hit) return hit;
    this.map.set(key, c);
    return c;
  }
}

function normCell(raw: unknown, note: (msg: string) => void): Cell {
  if (!isObj(raw)) {
    note('cell');
    return EMPTY_CELL;
  }
  const kind = CELL_KINDS.includes(raw.kind as CellKind) ? (raw.kind as CellKind) : 'empty';
  if (kind === 'empty' && raw.kind !== 'empty') note('cell');
  if (kind === 'empty') return EMPTY_CELL;
  const floorHeight = clampHeight(num(raw.floorHeight, 0));
  let ceilingHeight = clampHeight(num(raw.ceilingHeight, floorHeight + 8));
  if (ceilingHeight < floorHeight) {
    ceilingHeight = clampHeight(floorHeight + PLAYER_HEIGHT);
    note('height');
  }
  let door: Cell['door'] = null;
  if (isObj(raw.door) && kind === 'floor') {
    const key = KEY_COLORS.includes(raw.door.key as KeyColor) ? (raw.door.key as KeyColor) : null;
    door = { key, texture: str(raw.door.texture, DEFAULT_TEXTURES.door) };
    if (raw.door.remote === true) door.remote = true;
  }
  const cell: Cell = {
    kind,
    wall: str(raw.wall, DEFAULT_TEXTURES.wall),
    floor: str(raw.floor, DEFAULT_TEXTURES.floor),
    ceiling: str(raw.ceiling, DEFAULT_TEXTURES.ceiling),
    floorHeight,
    ceilingHeight,
    light: clamp(Math.round(num(raw.light, DEFAULT_LIGHT)), 0, 100),
    door,
  };
  if (raw.window === true && kind === 'floor' && !door) cell.window = true;
  if (kind === 'floor' && !door && !cell.window && isObj(raw.lift)) {
    const to = clampHeight(Math.round(num(raw.lift.to, floorHeight)));
    if (to !== floorHeight) {
      cell.lift = { to, wait: clamp(num(raw.lift.wait, LIFT_DEFAULTS.wait), 0, 60), speed: clamp(num(raw.lift.speed, LIFT_DEFAULTS.speed), 1, 64) };
      if (raw.lift.touch === true) cell.lift.touch = true;
    }
  }
  if (raw.secret === true && kind === 'floor') cell.secret = true;
  if (kind === 'floor' && (HAZARD_KINDS.includes(raw.hazard as HazardKind) || raw.hazard === 'none')) cell.hazard = raw.hazard as HazardKind | 'none';
  if (LIGHT_FX.includes(raw.lightFx as LightFx)) cell.lightFx = raw.lightFx as LightFx;
  if (kind === 'floor' && Number.isInteger(raw.stairs) && (raw.stairs as number) > 0) cell.stairs = raw.stairs as number;
  if (kind === 'floor' && !door && !cell.window && !cell.lift) {
    const w = normWater(raw.water);
    if (w) cell.water = w;
  }
  return cell;
}

/** Water from a file: a depth of 1 to MAX_WATER_DEPTH, a known colour, a current and hazard only when they make sense. */
export function normWater(raw: unknown): Water | null {
  if (!isObj(raw)) return null;
  const depth = Math.round(num(raw.depth, 0));
  if (depth < 1) return null;
  const w: Water = {
    depth: Math.min(MAX_WATER_DEPTH, depth),
    color: WATER_COLORS.includes(raw.color as WaterColor) ? (raw.color as WaterColor) : 'clear',
  };
  if (isObj(raw.current)) {
    const speed = clamp(num(raw.current.speed, 0), 0, 8);
    if (speed > 0) w.current = { angle: ((Math.round(num(raw.current.angle, 0)) % 360) + 360) % 360, speed: Math.round(speed * 10) / 10 };
  }
  if (HAZARD_KINDS.includes(raw.hazard as HazardKind)) w.hazard = raw.hazard as HazardKind;
  if (raw.sink === true) w.sink = true;
  return w;
}

function normEnvironment(raw: unknown): Environment {
  const d = defaultEnvironment();
  if (!isObj(raw)) return d;
  return {
    sky: normalizeSky(raw.sky),
    fogColor: color(raw.fogColor, d.fogColor),
    fogDensity: clamp(num(raw.fogDensity, d.fogDensity), 0, 100),
    ambientLight: clamp(num(raw.ambientLight, d.ambientLight), 0, 100),
    lightTint: color(raw.lightTint, d.lightTint),
    music: typeof raw.music === 'string' ? raw.music : null,
    rain: raw.rain === true,
    // Weather is kept only when set, so maps without it stay exactly as they were.
    ...(typeof raw.weather === 'string' && raw.weather !== 'none' && (WEATHER_KINDS as readonly string[]).includes(raw.weather)
      ? { weather: raw.weather as WeatherKind }
      : {}),
    ...(typeof raw.weatherStrength === 'number' && Number.isFinite(raw.weatherStrength)
      ? { weatherStrength: clamp(Math.round(raw.weatherStrength), 0, 100) }
      : {}),
    // Kept only when set (older maps stay as they were); a picture since deleted just shows the drawn sky.
    ...(typeof raw.skyPicture === 'string' && raw.skyPicture.trim() ? { skyPicture: raw.skyPicture.trim().slice(0, 120) } : {}),
    // Acoustic overrides: kept only when set (older maps: all automatic).
    ...((a) => (a ? { acoustics: a } : {}))(normalizeMapAcoustics(raw.acoustics)),
  };
}

function normThing(raw: unknown, level: { width: number; height: number }, usedIds: Set<string>): Thing | null {
  if (!isObj(raw)) return null;
  if (!isThingType(raw.type) && !isFileWeaponThing(raw.type)) return null; // unknown (newer) object types are dropped
  const x = num(raw.x, NaN);
  const y = num(raw.y, NaN);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  if (x < 0 || y < 0 || x >= level.width || y >= level.height) return null;
  let id = str(raw.id, '');
  if (!id || usedIds.has(id)) id = makeId('thg');
  usedIds.add(id);
  const props: Thing['props'] = {};
  if (isObj(raw.props))
    for (const [k, v] of Object.entries(raw.props)) if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') props[k] = v;
  const thing: Thing = { id, type: raw.type as Thing['type'], x, y, angle: normAngle(num(raw.angle, 0)), props };
  if (Array.isArray(raw.links)) {
    const links: Thing['links'] = [];
    const seen = new Set<string>();
    for (const l of raw.links) {
      if (!isObj(l)) continue;
      const lx = Math.round(num(l.x, -1));
      const ly = Math.round(num(l.y, -1));
      if (lx < 0 || ly < 0 || lx >= level.width || ly >= level.height || seen.has(`${lx},${ly}`)) continue;
      seen.add(`${lx},${ly}`);
      links.push({ x: lx, y: ly });
      if (links.length >= 64) break;
    }
    if (links.length) thing.links = links;
  }
  return thing;
}

/** Cells as stored: a plain array (version 1 and old saves) or packed as a palette plus runs. */
function unpackCells(raw: unknown): unknown[] | null {
  if (Array.isArray(raw)) return raw;
  if (!isObj(raw) || !Array.isArray(raw.palette) || !Array.isArray(raw.runs)) return null;
  const out: unknown[] = [];
  const { palette, runs } = raw;
  for (let k = 0; k + 1 < runs.length; k += 2) {
    const n = Math.max(0, Math.min(Math.round(num(runs[k + 1], 0)), 1 << 20));
    const cell = palette[Math.round(num(runs[k], -1))];
    if (out.length + n > 1 << 20) break;
    for (let m = 0; m < n; m++) out.push(cell);
  }
  return out;
}

function normFloor(
  raw: Obj,
  index: number,
  map: { name: string; width: number; height: number; multi: boolean },
  usedIds: Set<string>,
  intern: CellInterner,
  repairs: string[],
): Floor {
  const elevation = clamp(Math.round(num(raw.elevation, index * FLOOR_SPACING)), MIN_ELEVATION, MAX_ELEVATION);
  const name = str(raw.name, defaultFloorName(elevation, index));
  const where = map.multi ? `"${map.name}", ${name}` : `"${map.name}"`;
  let id = str(raw.id, '');
  if (!id || usedIds.has(id)) id = makeId('flr');
  usedIds.add(id);

  const { width, height } = map;
  const cellsRaw = unpackCells(raw.cells);
  const count = width * height;
  const cells: Cell[] = new Array(count);
  let badCells = 0;
  let badHeights = 0;
  const note = (what: string) => (what === 'height' ? badHeights++ : badCells++);
  for (let i = 0; i < count; i++) cells[i] = cellsRaw && i < cellsRaw.length ? intern.get(normCell(cellsRaw[i], note)) : EMPTY_CELL;
  if (!cellsRaw) repairs.push(`${where} was missing its map grid; it starts empty.`);
  else if (cellsRaw.length !== count) repairs.push(`${where} had ${cellsRaw.length} cells instead of ${count}; the grid was fixed to fit.`);
  if (badCells) repairs.push(`${where}: ${badCells} damaged cell${badCells === 1 ? ' was' : 's were'} cleared.`);
  if (badHeights) repairs.push(`${where}: ${badHeights} ceiling${badHeights === 1 ? ' was' : 's were'} below the floor and were raised.`);

  const thingsRaw = Array.isArray(raw.things) ? raw.things : [];
  const things: Thing[] = [];
  let dropped = 0;
  for (const t of thingsRaw) {
    const n = normThing(t, { width, height }, usedIds);
    if (n) things.push(n);
    else dropped++;
  }
  if (dropped) repairs.push(`${where}: ${dropped} unreadable object${dropped === 1 ? ' was' : 's were'} removed.`);
  return { id, name, elevation, width, height, cells, things };
}

function normLevel(raw: unknown, index: number, usedIds: Set<string>, repairs: string[], asset: AssetCheck): Level | null {
  if (!isObj(raw)) {
    repairs.push(`Map ${index + 1} was unreadable and has been left out.`);
    return null;
  }
  const name = str(raw.name, `Map ${index + 1}`);
  // Version 1 maps had one grid; they become a map with one floor.
  const floorsRaw: Obj[] = Array.isArray(raw.floors) ? raw.floors.filter(isObj) : [{ id: '', name: '', elevation: 0, cells: raw.cells, things: raw.things }];
  if (Array.isArray(raw.floors) && floorsRaw.length < raw.floors.length)
    repairs.push(`"${name}": ${raw.floors.length - floorsRaw.length} unreadable floor(s) were left out.`);

  let width = Math.round(num(raw.width, 0));
  let height = Math.round(num(raw.height, 0));
  if (width < MIN_MAP_SIZE || height < MIN_MAP_SIZE || width > MAX_MAP_SIZE || height > MAX_MAP_SIZE) {
    const sample = unpackCells(floorsRaw[0]?.cells);
    if (!sample || !sample.length) {
      repairs.push(`"${name}" had no usable map grid and has been left out.`);
      return null;
    }
    const side = clamp(Math.round(Math.sqrt(sample.length)), MIN_MAP_SIZE, MAX_MAP_SIZE);
    repairs.push(`"${name}" had an invalid size; it was set to ${side} × ${side}.`);
    width = side;
    height = side;
  }
  let id = str(raw.id, '');
  if (!id || usedIds.has(id)) {
    if (id) repairs.push(`"${name}" shared its id with another map and was given a new one.`);
    id = makeId('lvl');
  }
  usedIds.add(id);

  const max = maxFloorsFor(width, height);
  if (floorsRaw.length > max) {
    repairs.push(`"${name}" had ${floorsRaw.length} floors; a map this size can have ${max}, so the top ones were left out.`);
    floorsRaw.length = max;
  }
  const intern = new CellInterner();
  const multi = floorsRaw.length > 1;
  let floors = floorsRaw.map((f, i) => normFloor(f, i, { name, width, height, multi }, usedIds, intern, repairs));
  if (!floors.length) {
    repairs.push(`"${name}" had no floors; an empty one was added.`);
    floors = createLevel(name, width, height).floors;
  }
  // Floors are kept bottom to top with strictly increasing heights.
  const sorted = floors.slice().sort((a, b) => a.elevation - b.elevation);
  let fixed = sorted.some((f, i) => f !== floors[i]);
  for (let i = 1; i < sorted.length; i++)
    if (sorted[i].elevation <= sorted[i - 1].elevation) {
      sorted[i] = { ...sorted[i], elevation: sorted[i - 1].elevation + 1 };
      fixed = true;
    }
  // Pushed above the height limit: the top floors move down again, still one step apart.
  for (let i = sorted.length - 1; i >= 0; i--) {
    const top = MAX_ELEVATION - (sorted.length - 1 - i);
    if (sorted[i].elevation > top) {
      sorted[i] = { ...sorted[i], elevation: top };
      fixed = true;
    }
  }
  if (fixed) repairs.push(`"${name}": the floors were out of order and have been sorted from bottom to top.`);

  const level: Level = { id, name, width, height, floors: sorted, environment: normEnvironment(raw.environment), story: normalizeLevelStory(raw.story, asset) };
  // What the map is for (absent in maps saved before map types: every type, as they played), and its menu card.
  const modes = normalizeMapTypes(raw.modes);
  if (modes) level.modes = modes;
  // The map's own start weapons (themed generated maps); absent in older maps: the game's start weapons, as they played.
  if (Array.isArray(raw.startWeapons)) {
    const known = new Set<string>([...ALL_WEAPON_IDS, ...fileWeapons]);
    const ws = [...new Set(raw.startWeapons.filter((w): w is WeaponId => typeof w === 'string' && known.has(w)))];
    if (ws.length) level.startWeapons = ws;
  }
  Object.assign(level, normalizeMapCard(raw, (v) => asset(v, 'picture')));
  // CKGEN (Block 7): checkpoint numbers as the creator set them; absent (every map before it): by the player's path.
  if (raw.checkpointNumbers === 'manual') level.checkpointNumbers = 'manual';
  // Checkpoints numbered 1..N with no gaps (an edited file may have lost or repeated a number).
  // PBS: a Pure Boomer Shooter map's settings and lock (absent in every other map: unchanged), sealed as loaded.
  return withGeneratedRecord(numberCheckpoints(level), raw.generated);
}

function normAsset(raw: unknown, usedIds: Set<string>): AssetMeta | null {
  if (!isObj(raw)) return null;
  const id = str(raw.id, '');
  if (!id || usedIds.has(id)) return null;
  usedIds.add(id);
  const kind = ASSET_KINDS.includes(raw.kind as AssetKind) ? (raw.kind as AssetKind) : null;
  if (!kind) return null;
  const meta: AssetMeta = {
    id,
    name: str(raw.name, id),
    kind,
    mime: str(raw.mime, 'application/octet-stream'),
    size: Math.max(0, num(raw.size, 0)),
  };
  if (typeof raw.width === 'number') meta.width = raw.width;
  if (typeof raw.height === 'number') meta.height = raw.height;
  if (typeof raw.file === 'string' && raw.file) meta.file = raw.file;
  if (raw.category === 'wall' || raw.category === 'floor' || raw.category === 'ceiling') meta.category = raw.category;
  if (raw.pixelArt === true) meta.pixelArt = true;
  if (kind === 'sound' || kind === 'music') {
    if (typeof raw.duration === 'number' && Number.isFinite(raw.duration) && raw.duration >= 0) meta.duration = raw.duration;
  }
  if (kind === 'music' && raw.recipe !== undefined) {
    // A tune made in the app: its recipe is all there is (no file).
    const recipe = readRecipe(raw.recipe);
    if (!recipe) return null;
    meta.recipe = recipe;
  }
  if (kind === 'sprite' && raw.sheet !== undefined) {
    const sheet = normalizeSheet(raw.sheet, meta.width, meta.height);
    if (sheet) meta.sheet = sheet;
    const studio = meta.sheet ? normalizeStudioLayers(raw.studio) : null;
    if (studio) meta.studio = studio;
  }
  if (kind === 'texture') {
    const adjust = normalizeAdjust(raw.adjust);
    if (adjust) meta.adjust = adjust;
    if (typeof raw.scale === 'number' && (TEXTURE_SCALES as readonly number[]).includes(raw.scale) && raw.scale !== 1) meta.scale = raw.scale;
  }
  // ORIG: source, creator and license of an imported file (absent in older projects: not given).
  const credit = normalizeCredit(raw.credit);
  if (credit) meta.credit = credit;
  // Asset Studio: how it was made (absent in older projects).
  if (isObj(raw.gen) && typeof raw.gen.route === 'string' && raw.gen.route) {
    const g = raw.gen;
    const short = (v: unknown, n: number) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, n) : undefined);
    meta.gen = { route: String(g.route).slice(0, 20) };
    const collection = short(g.collection, 80);
    if (collection) meta.gen.collection = collection;
    const provider = short(g.provider, 80);
    if (provider) meta.gen.provider = provider;
    const prompt = short(g.prompt, 600);
    if (prompt) meta.gen.prompt = prompt;
    const item = short(g.item, 60);
    if (item) meta.gen.item = item;
    if (typeof g.at === 'number' && Number.isFinite(g.at) && g.at > 0) meta.gen.at = Math.round(g.at);
    // Character Studio settings: repaired field by field (an older or edited file never breaks loading).
    if (isObj(g.character)) meta.gen.character = normalizeSpec(g.character);
  }
  return meta;
}

export function normalizeProject(raw: unknown): NormalizeResult {
  fileWeapons = new Set();
  // Built-in creatures and weapons that were given new ids: old ones become new ones first (src/assets/renamed.ts).
  raw = renameOldIds(raw);
  if (!isObj(raw)) throw new ProjectError('This file does not contain a Simple FPS Maker - Retro project.');
  const repairs: string[] = [];
  if (raw.format !== undefined && raw.format !== PROJECT_FORMAT) throw new ProjectError('This file is not a Simple FPS Maker - Retro project.');
  if (raw.format === undefined && !Array.isArray(raw.levels)) throw new ProjectError('This file does not contain a Simple FPS Maker - Retro project.');
  const version = num(raw.version, PROJECT_VERSION);
  if (version > PROJECT_VERSION) throw new ProjectError('This project was made with a newer version of Simple FPS Maker - Retro. Update the app to open it.');

  const assets: AssetMeta[] = [];
  const assetIds = new Set<string>();
  if (Array.isArray(raw.assets))
    for (const a of raw.assets) {
      const m = normAsset(a, assetIds);
      if (m) assets.push(m);
      else repairs.push('An unreadable imported-asset entry was removed.');
    }
  const kindOf = new Map(assets.map((a) => [a.id, a.kind]));
  // Weapon Studio weapons, read before the maps that place them; pictures and sounds since deleted are let go.
  const weapons = normalizeWeapons(raw.weapons, CLASSIC_WEAPON_IDS);
  for (const w of weapons) {
    const pic = (id: string | undefined, sheetOnly = false) => !!id && (kindOf.get(id) === 'sprite' || (!sheetOnly && kindOf.get(id) === 'texture'));
    if (!pic(w.look.sheet, true)) delete w.look.sheet;
    if (!pic(w.look.pickup)) delete w.look.pickup;
    if (!pic(w.effects.muzzle, true)) delete w.effects.muzzle;
    if (!pic(w.effects.impact, true)) delete w.effects.impact;
    for (const [k, s] of Object.entries(w.sounds)) if (s?.asset && kindOf.get(s.asset) !== 'sound') delete w.sounds[k as keyof typeof w.sounds];
  }
  fileWeapons = new Set(weapons.map((w) => w.id));
  /** An own picture or sound reference, kept only when it points at an asset of that kind. */
  const asset: AssetCheck = (v, want) => {
    if (typeof v !== 'string' || !v) return null;
    const k = kindOf.get(v);
    const ok = want === 'picture' ? k === 'texture' || k === 'sprite' || k === 'sky' : k === 'sound' || k === 'music';
    return ok ? v : null;
  };

  const usedIds = new Set<string>();
  const levels: Level[] = [];
  const levelsRaw = Array.isArray(raw.levels) ? raw.levels : [];
  // A damaged (or crafted) file cannot ask for more maps and cells than a browser can hold.
  let cellsLeft = FILE_MAX_CELLS;
  let leftOut = 0;
  levelsRaw.forEach((l, i) => {
    if (levels.length >= FILE_MAX_LEVELS || cellsLeft <= 0) {
      leftOut++;
      return;
    }
    const lvl = normLevel(l, i, usedIds, repairs, asset);
    if (!lvl) return;
    const cells = lvl.width * lvl.height * lvl.floors.length;
    if (cells > cellsLeft) {
      leftOut++;
      cellsLeft = 0;
      return;
    }
    cellsLeft -= cells;
    levels.push(lvl);
  });
  if (leftOut)
    repairs.push(
      `${leftOut} map${leftOut === 1 ? ' was' : 's were'} left out: this file has more maps than Simple FPS Maker - Retro can make (a project can have up to ${MAX_LEVELS} maps, and ${MAX_PROJECT_CELLS / MAX_TOTAL_CELLS} times the cells of the biggest map in all).`,
    );
  if (!levels.length) {
    repairs.push('The project had no readable maps, so an empty map was added.');
    levels.push(createLevel('Map 1'));
  }

  const name = str(raw.name, 'Untitled Project');
  const settingsRaw = isObj(raw.settings) ? raw.settings : {};
  let startLevelId = str(settingsRaw.startLevelId, '');
  if (!levels.some((l) => l.id === startLevelId)) {
    if (startLevelId) repairs.push('The start map was missing; the first map is now the start map.');
    startLevelId = levels[0].id;
  }
  // Own sounds and looks chosen in Game settings must still be in the project.
  const rules = normalizeRules(settingsRaw);
  for (const [k, v] of Object.entries(rules.sounds)) {
    const kind = kindOf.get(v!);
    if (kind !== 'sound' && kind !== 'music') delete rules.sounds[k as keyof typeof rules.sounds];
  }
  for (const [k, v] of Object.entries(rules.looks)) if (kindOf.get(v!) !== 'sprite') delete rules.looks[k as keyof typeof rules.looks];
  for (const l of levels) {
    const m = l.environment.music;
    if (m && kindOf.get(m) !== 'sound' && kindOf.get(m) !== 'music') l.environment.music = null;
  }
  const story = normalizeStory(raw.story, asset);
  for (const l of levels) dropMissingStoryRefs(l.story, story);
  // A line can play a cutscene: one of a map's (the map it is said on plays it).
  dropMissingDialogueRefs(story, new Set(levels.flatMap((l) => l.story.cutscenes.map((c) => c.id))));
  // People to talk to (and friendly creatures given something to say): a dialogue and an own picture that still exist.
  const talkIds = new Set(story.dialogues.map((d) => d.id));
  for (const l of levels)
    for (const f of l.floors)
      for (const t of f.things) {
        // STY-55: kept on one who cannot talk now (a friend made an enemy), so made friendly again they have their line back.
        if (typeof t.props.dialogue === 'string' && !talkIds.has(t.props.dialogue)) delete t.props.dialogue;
        if (t.type !== 'npc') continue;
        if (typeof t.props.art === 'string' && t.props.art && kindOf.get(t.props.art) !== 'sprite' && !npcCreature(t.props.art)) delete t.props.art;
      }
  const seqIds = new Set(story.sequences.map((q) => q.id));
  const refs = {
    picture: (v: unknown) => asset(v, 'picture'),
    sound: (v: unknown) => asset(v, 'sound'),
    sequence: (v: unknown) => (typeof v === 'string' && seqIds.has(v) ? v : null),
    // An episode's own events, with their dialogues, documents and sequences still there.
    episodeStory: (v: unknown) => {
      const es = normalizeEpisodeStory(v, asset);
      if (es) dropMissingStoryRefs(episodeStoryAsLevel(es), story);
      return es;
    },
  };
  const episodes = normalizeEpisodes(raw.episodes, new Set(levels.map((l) => l.id)), refs);
  dropMissingGotos(storyHolders({ levels, episodes }), story, new Set(episodes.map((e) => e.id)), new Set(levels.map((l) => l.id)));
  // Story items for a deleted episode are shared again.
  dropMissingScopes(story, new Set(episodes.map((e) => e.id)));
  const campaigns = normalizeCampaigns(raw.campaigns, new Set(episodes.map((e) => e.id)), refs, rules.difficulty.default);
  const now = Date.now();
  const project: Project = {
    format: PROJECT_FORMAT,
    version: PROJECT_VERSION,
    id: str(raw.id, '') || makeId('prj'),
    name,
    createdAt: num(raw.createdAt, now),
    updatedAt: num(raw.updatedAt, now),
    settings: {
      title: str(settingsRaw.title, name),
      ...(refs.sound(settingsRaw.titleMusic) ? { titleMusic: refs.sound(settingsRaw.titleMusic) } : {}),
      startLevelId,
      allowJump: settingsRaw.allowJump !== false,
      ...rules,
      touch: normalizeTouchSettings(settingsRaw.touch),
      // Controller aim assist: kept only when the creator set it (missing: the defaults, as before it existed).
      ...((c) => (c ? { controller: c } : {}))(normalizeController(settingsRaw.controller)),
      export: normalizeExportSettings(settingsRaw.export, str(settingsRaw.title, name), refs.picture),
      ...(settingsRaw.hud !== undefined ? { hud: normalizeHud(settingsRaw.hud) } : {}),
      ...(settingsRaw.endless !== undefined ? { endless: normalizeEndless(settingsRaw.endless) } : {}),
      // Help when stuck: on unless turned off (only "off" is kept).
      ...(settingsRaw.stuckHelp === false ? { stuckHelp: false } : {}),
      // CKRT: prevent resource softlocks: kept only when on (missing: a project saved before it, which plays as before).
      ...(settingsRaw.preventResourceSoftlocks === true ? { preventResourceSoftlocks: true } : {}),
      // CKRT: Persistent World Respawn only when chosen; anything else (older projects: missing) is Normal Checkpoints.
      ...(settingsRaw.checkpointRespawn === 'persistent' ? { checkpointRespawn: 'persistent' as const } : {}),
      // Shots kick the view: on unless turned off (only "off" is kept; older projects: on, with each weapon's own recoil).
      ...(settingsRaw.viewKick === false ? { viewKick: false } : {}),
      // Environmental audio: kept only what the creator set (missing: all automatic, as projects saved before it).
      ...((a) => (a ? { audio: a } : {}))(normalizeAudioSettings(settingsRaw.audio)),
    },
    levels,
    assets,
    story,
    episodes,
    campaigns,
  };
  // PBS: the Pure Boomer Shooter generation history (absent in older projects: none).
  const generationHistory = normalizeHistory(raw.generationHistory);
  if (generationHistory) project.generationHistory = generationHistory;
  // ORIG: the originality memory (absent in older projects: none yet).
  const originality = normalizeOriginalityMemory(raw.originality);
  if (originality) project.originality = originality;
  // CMP: the campaign generator's records (absent in older projects: none).
  const campaignPlans = normalizeCampaignPlans(raw.campaignPlans);
  if (campaignPlans) {
    dropMissingCampaignRefs(campaignPlans, new Set(levels.map((l) => l.id)), new Set(episodes.map((e) => e.id)), new Set(campaigns.map((c) => c.id)));
    project.campaignPlans = campaignPlans;
  }
  // Weapon Studio weapons (absent in older projects: none).
  if (weapons.length) project.weapons = weapons;
  fileWeapons = new Set();
  // CMP: game packs (absent in older projects: none).
  const packs = normalizePacks(raw.packs);
  if (packs) {
    const have = (xs: { id: string }[]) => new Set(xs.map((x) => x.id));
    dropMissingPackRefs(packs, { levels: have(levels), episodes: have(episodes), campaigns: have(campaigns), assets: have(assets) });
    project.packs = packs;
  }
  return { project, repairs };
}

/** Parse project JSON text. Throws ProjectError with a readable message. */
export function parseProjectJson(text: string): NormalizeResult {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new ProjectError('The project file is damaged: it is not a valid Simple FPS Maker - Retro project file.');
  }
  return normalizeProject(raw);
}

/** A floor's cells packed as a palette of different cells plus [palette index, count] runs. */
export function packCells(cells: readonly Cell[]): { palette: Cell[]; runs: number[] } {
  const palette: Cell[] = [];
  const index = new Map<Cell, number>();
  const byKey = new Map<string, number>();
  const runs: number[] = [];
  for (const c of cells) {
    let k = index.get(c);
    if (k === undefined) {
      // Different objects with the same content still share one palette entry.
      const key = c.kind === 'empty' ? 'empty' : cellKey(c);
      k = byKey.get(key);
      if (k === undefined) {
        k = palette.length;
        palette.push(c);
        byKey.set(key, k);
      }
      index.set(c, k);
    }
    const n = runs.length;
    if (n && runs[n - 2] === k) runs[n - 1]++;
    else runs.push(k, 1);
  }
  return { palette, runs };
}

const packReplacer = (key: string, value: unknown) => (key === 'cells' && Array.isArray(value) ? packCells(value as Cell[]) : value);

/** A string that is equal for maps with equal content (cheap even for big maps). */
export function levelsFingerprint(levels: readonly Level[]): string {
  return JSON.stringify(levels, packReplacer);
}

/** A string that is equal for projects with equal content: maps, settings, story, art, episodes… (when it was saved is left out). */
export function projectFingerprint(project: Project): string {
  return JSON.stringify({ ...project, updatedAt: 0 }, packReplacer);
}

/** Project JSON for backup files. Cells are packed, which makes big maps far smaller. */
export function serializeProject(project: Project): string {
  return JSON.stringify(project, packReplacer);
}
