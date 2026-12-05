/**
 * The project data model. This is the contract between the editor, the
 * (Phase 2) game runtime, the exporter and any future AI tooling.
 *
 * Everything here is plain JSON-compatible data. The editor never stores
 * UI state in a Project, and the runtime only ever reads a Project.
 *
 * Map coordinates: x grows to the right (east), y grows downwards (south).
 * One grid cell is one map unit wide. Cell (x, y) covers [x, x+1) × [y, y+1).
 *
 * Heights are whole numbers of "height steps". HEIGHT_STEPS_PER_WALL (8)
 * steps make one standard wall, which is as tall as a cell is wide.
 */

export const PROJECT_FORMAT = 'simple-fps-maker/project';
export const PROJECT_VERSION = 1;

/** Ceiling texture id that means "open to the sky". */
export const SKY = 'sky';

/** Height steps in one standard wall (a wall as tall as a cell is wide). */
export const HEIGHT_STEPS_PER_WALL = 8;
/** Default room: floor at 0, ceiling at 8 (one standard wall tall). */
export const DEFAULT_FLOOR_HEIGHT = 0;
export const DEFAULT_CEILING_HEIGHT = 8;
/** The player can walk up a ledge this many steps high (stairs use 1 or 2). */
export const MAX_STEP_UP = 2;
/** The player needs this much room between floor and ceiling to fit. */
export const PLAYER_HEIGHT = 6;
export const MIN_HEIGHT = -64;
export const MAX_HEIGHT = 128;

export const MIN_MAP_SIZE = 8;
export const MAX_MAP_SIZE = 256;

/**
 * empty: nothing here, outside the level. The runtime treats it as solid.
 * wall:  a solid block painted with `wall`.
 * floor: open space the player can stand in.
 */
export type CellKind = 'empty' | 'wall' | 'floor';

export type KeyColor = 'red' | 'blue' | 'yellow';
export const KEY_COLORS: readonly KeyColor[] = ['red', 'blue', 'yellow'];

/**
 * A door sits in an open cell. In the runtime it is a block whose ceiling
 * drops to the floor when closed and rises to `ceilingHeight` when open
 * (classic raising door), so doors use the same height system as stairs.
 */
export interface Door {
  /** Key the player needs, or null for an ordinary door. */
  key: KeyColor | null;
  /** Texture of the door panel. */
  texture: string;
}

export interface Cell {
  kind: CellKind;
  /**
   * Wall texture. For a wall cell this covers the whole block. For a floor
   * cell it paints the faces this cell shows to its neighbours: the riser of
   * a raised floor (stairs, platforms) and the face under a lowered ceiling.
   */
  wall: string;
  floor: string;
  /** Ceiling texture, or SKY. */
  ceiling: string;
  floorHeight: number;
  ceilingHeight: number;
  /** Brightness, 0 (black) to 100 (full). */
  light: number;
  door: Door | null;
}

export type ThingType = 'player_start';

export interface Thing {
  id: string;
  type: ThingType;
  /** Position in map units; the centre of cell (3, 4) is (3.5, 4.5). */
  x: number;
  y: number;
  /** Facing in degrees: 0 = east, 90 = south, 180 = west, 270 = north. */
  angle: number;
  props: Record<string, string | number | boolean>;
}

/** Atmosphere settings, used by the runtime (Phase 2+). */
export interface Environment {
  /** Sky picture shown where ceilings are SKY. */
  sky: string;
  fogColor: string;
  /** 0 = no fog, 100 = very thick. */
  fogDensity: number;
  /** Darkest anything can get, 0 to 100. */
  ambientLight: number;
  /** Colour multiplied into all lighting. */
  lightTint: string;
  music: string | null;
}

export interface Level {
  id: string;
  name: string;
  width: number;
  height: number;
  /** Row-major: cells[y * width + x]. Length is always width * height. */
  cells: Cell[];
  things: Thing[];
  environment: Environment;
}

export type AssetKind = 'texture' | 'sky' | 'sprite' | 'sound' | 'music';

/** Metadata for an imported asset. The file itself is stored separately. */
export interface AssetMeta {
  id: string;
  name: string;
  kind: AssetKind;
  mime: string;
  size: number;
  width?: number;
  height?: number;
}

export interface GameSettings {
  /** Shown on the exported game's title screen and window. */
  title: string;
  /** The map the game starts on. */
  startLevelId: string;
}

export interface Project {
  format: typeof PROJECT_FORMAT;
  version: number;
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  settings: GameSettings;
  levels: Level[];
  assets: AssetMeta[];
}

export interface CellPos {
  x: number;
  y: number;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}
