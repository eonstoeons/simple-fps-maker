/**
 * Loading untrusted project data (imports, old saves, damaged storage).
 *
 * normalizeProject() turns anything project-shaped into a valid Project and
 * lists every repair it had to make, so the editor can tell the user what
 * happened instead of failing or silently changing their work. It throws
 * ProjectError only when there is nothing recognisable to recover.
 */
import { DEFAULT_LIGHT, DEFAULT_TEXTURES, EMPTY_CELL, createLevel, defaultEnvironment } from './defaults';
import { makeId } from './ids';
import { clampHeight, normAngle } from './ops';
import {
  KEY_COLORS,
  MAX_MAP_SIZE,
  MIN_MAP_SIZE,
  PLAYER_HEIGHT,
  PROJECT_FORMAT,
  PROJECT_VERSION,
  type AssetKind,
  type AssetMeta,
  type Cell,
  type CellKind,
  type Environment,
  type KeyColor,
  type Level,
  type Project,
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

const CELL_KINDS: readonly CellKind[] = ['empty', 'wall', 'floor'];
const ASSET_KINDS: readonly AssetKind[] = ['texture', 'sky', 'sprite', 'sound', 'music'];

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
  }
  return {
    kind,
    wall: str(raw.wall, DEFAULT_TEXTURES.wall),
    floor: str(raw.floor, DEFAULT_TEXTURES.floor),
    ceiling: str(raw.ceiling, DEFAULT_TEXTURES.ceiling),
    floorHeight,
    ceilingHeight,
    light: clamp(Math.round(num(raw.light, DEFAULT_LIGHT)), 0, 100),
    door,
  };
}

function normEnvironment(raw: unknown): Environment {
  const d = defaultEnvironment();
  if (!isObj(raw)) return d;
  return {
    sky: str(raw.sky, d.sky),
    fogColor: color(raw.fogColor, d.fogColor),
    fogDensity: clamp(num(raw.fogDensity, d.fogDensity), 0, 100),
    ambientLight: clamp(num(raw.ambientLight, d.ambientLight), 0, 100),
    lightTint: color(raw.lightTint, d.lightTint),
    music: typeof raw.music === 'string' ? raw.music : null,
  };
}

function normThing(raw: unknown, level: { width: number; height: number }, usedIds: Set<string>): Thing | null {
  if (!isObj(raw)) return null;
  if (raw.type !== 'player_start') return null; // only type known in this version
  const x = num(raw.x, NaN);
  const y = num(raw.y, NaN);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  if (x < 0 || y < 0 || x >= level.width || y >= level.height) return null;
  let id = str(raw.id, '');
  if (!id || usedIds.has(id)) id = makeId('thg');
  usedIds.add(id);
  const props: Thing['props'] = {};
  if (isObj(raw.props))
    for (const [k, v] of Object.entries(raw.props))
      if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') props[k] = v;
  return { id, type: 'player_start', x, y, angle: normAngle(num(raw.angle, 0)), props };
}

function normLevel(raw: unknown, index: number, usedIds: Set<string>, repairs: string[]): Level | null {
  if (!isObj(raw)) {
    repairs.push(`Map ${index + 1} was unreadable and has been left out.`);
    return null;
  }
  const name = str(raw.name, `Map ${index + 1}`);
  let width = Math.round(num(raw.width, 0));
  let height = Math.round(num(raw.height, 0));
  const cellsRaw = Array.isArray(raw.cells) ? raw.cells : null;
  if (width < MIN_MAP_SIZE || height < MIN_MAP_SIZE || width > MAX_MAP_SIZE || height > MAX_MAP_SIZE) {
    if (!cellsRaw) {
      repairs.push(`"${name}" had no usable map grid and has been left out.`);
      return null;
    }
    const side = clamp(Math.round(Math.sqrt(cellsRaw.length)), MIN_MAP_SIZE, MAX_MAP_SIZE);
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

  const count = width * height;
  const cells: Cell[] = new Array(count);
  let badCells = 0;
  let badHeights = 0;
  const note = (what: string) => (what === 'height' ? badHeights++ : badCells++);
  for (let i = 0; i < count; i++) cells[i] = cellsRaw && i < cellsRaw.length ? normCell(cellsRaw[i], note) : EMPTY_CELL;
  if (!cellsRaw) repairs.push(`"${name}" was missing its map grid; it starts empty.`);
  else if (cellsRaw.length !== count)
    repairs.push(`"${name}" had ${cellsRaw.length} cells instead of ${count}; the grid was fixed to fit.`);
  if (badCells) repairs.push(`"${name}": ${badCells} damaged cell${badCells === 1 ? ' was' : 's were'} cleared.`);
  if (badHeights) repairs.push(`"${name}": ${badHeights} ceiling${badHeights === 1 ? ' was' : 's were'} below the floor and were raised.`);

  const thingsRaw = Array.isArray(raw.things) ? raw.things : [];
  const things: Thing[] = [];
  let dropped = 0;
  for (const t of thingsRaw) {
    const n = normThing(t, { width, height }, usedIds);
    if (n) things.push(n);
    else dropped++;
  }
  if (dropped) repairs.push(`"${name}": ${dropped} unreadable object${dropped === 1 ? ' was' : 's were'} removed.`);

  return { id, name, width, height, cells, things, environment: normEnvironment(raw.environment) };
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
  return meta;
}

export function normalizeProject(raw: unknown): NormalizeResult {
  if (!isObj(raw)) throw new ProjectError('This file does not contain a Simple FPS Maker project.');
  const repairs: string[] = [];
  if (raw.format !== undefined && raw.format !== PROJECT_FORMAT)
    throw new ProjectError('This file is not a Simple FPS Maker project.');
  if (raw.format === undefined && !Array.isArray(raw.levels))
    throw new ProjectError('This file does not contain a Simple FPS Maker project.');
  const version = num(raw.version, PROJECT_VERSION);
  if (version > PROJECT_VERSION)
    throw new ProjectError(
      'This project was made with a newer version of Simple FPS Maker. Update the app to open it.',
    );

  const usedIds = new Set<string>();
  const levels: Level[] = [];
  const levelsRaw = Array.isArray(raw.levels) ? raw.levels : [];
  levelsRaw.forEach((l, i) => {
    const lvl = normLevel(l, i, usedIds, repairs);
    if (lvl) levels.push(lvl);
  });
  if (!levels.length) {
    repairs.push('The project had no readable maps, so an empty map was added.');
    levels.push(createLevel('Map 1'));
  }

  const assets: AssetMeta[] = [];
  const assetIds = new Set<string>();
  if (Array.isArray(raw.assets))
    for (const a of raw.assets) {
      const m = normAsset(a, assetIds);
      if (m) assets.push(m);
      else repairs.push('An unreadable imported-asset entry was removed.');
    }

  const name = str(raw.name, 'Untitled Project');
  const settingsRaw = isObj(raw.settings) ? raw.settings : {};
  let startLevelId = str(settingsRaw.startLevelId, '');
  if (!levels.some((l) => l.id === startLevelId)) {
    if (startLevelId) repairs.push('The start map was missing; the first map is now the start map.');
    startLevelId = levels[0].id;
  }
  const now = Date.now();
  const project: Project = {
    format: PROJECT_FORMAT,
    version: PROJECT_VERSION,
    id: str(raw.id, '') || makeId('prj'),
    name,
    createdAt: num(raw.createdAt, now),
    updatedAt: num(raw.updatedAt, now),
    settings: { title: str(settingsRaw.title, name), startLevelId },
    levels,
    assets,
  };
  return { project, repairs };
}

/** Parse project JSON text. Throws ProjectError with a readable message. */
export function parseProjectJson(text: string): NormalizeResult {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new ProjectError('The project file is damaged (it is not valid JSON).');
  }
  return normalizeProject(raw);
}

export function serializeProject(project: Project): string {
  return JSON.stringify(project);
}
