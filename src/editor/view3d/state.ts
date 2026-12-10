/**
 * What the 3D view shares with the rest of the editor: its camera (shown on the 2D map, set by
 * sfm.view), the last map cell clicked ("Jump to map spot"), whether it takes the flying keys,
 * and the live picture while it is open (sfm.view.sample). Nothing here touches the graphics card.
 */
import type { CellPos, Level, ThingType } from '../../project/types';
import { FLY_KEYS, RESET_KEY, settleCamera, type ViewCamera } from './camera';
import { DEFAULT_FIT_VIEW, fitCamera, type FitView } from './fit';

/** The 3D view's canvas as last measured (its size, and the bands its toolbar and help cover), for framing the map. */
let fitView: FitView = DEFAULT_FIT_VIEW;
export function setFitView(v: FitView): void {
  if (v.w > 0 && v.h > 0) fitView = v;
}

/** The picture while the 3D view is open. */
export interface LivePreview {
  sample(): { brightness: number; coverage: number; center: [number, number, number] };
  /** Times the map was built into 3D, and pictures drawn. */
  builds: number;
  frames: number;
  /** How long the last build took (ms). */
  buildMs: number;
}

/** Build mode: an object picked up to move it, or a copy of one to put down. */
export type Held =
  | { kind: 'move'; id: string; floorId: string; type: ThingType; props: Record<string, string | number | boolean>; angle: number }
  | { kind: 'copy'; type: Exclude<ThingType, 'player_start'>; props: Record<string, string | number | boolean>; angle: number };

/** Build mode's keys over the 3D view: B turns it on and off, P plays from the camera's spot (both always); the rest while it is on. */
export const BUILD_KEY = 'b';
export const PLAY_KEY = 'p';
export const SNAP_KEY = 'g';
export const COPY_KEY = 'c';
const WHILE_BUILDING = new Set([SNAP_KEY, COPY_KEY, 'delete', 'backspace', '[', ']']);

const LS_SNAP = 'sfm.build.snap';
function readSnap(): boolean {
  try {
    return localStorage.getItem(LS_SNAP) !== 'off';
  } catch {
    return true;
  }
}

type Listener = () => void;
const listeners = new Set<Listener>();
/** The camera of each map (by map id), for this visit to the editor. */
const cameras = new Map<string, ViewCamera>();

export const view3d = {
  /** The open 3D view's picture, or null when it is off (or resting during a playtest). */
  live: null as LivePreview | null,
  /** The pointer is over the 3D view. */
  hovered: false,
  /** The 3D view's picture element (it has focus: the flying keys are its). */
  canvas: null as HTMLElement | null,
  /** Build mode (placing and moving objects in 3D). Snap is kept on this computer; the rest is for this visit. */
  build: {
    on: false,
    snap: readSnap(),
    held: null as Held | null,
    /** Which way the next object put down faces (null: as on the map, where enemies face the player start). */
    placeAngle: null as number | null,
  },
  setSnap(on: boolean): void {
    this.build.snap = on;
    try {
      localStorage.setItem(LS_SNAP, on ? 'on' : 'off');
    } catch {
      // Not kept (private browsing): it still works now.
    }
    this.changed();
  },
  /** The map cell last clicked on the 2D map. */
  lastClick: null as { levelId: string; floorId: string; cell: CellPos } | null,
  /**
   * Draw the change just made at once (the open 3D view sets it). A change otherwise shows a moment later
   * (200 ms, up to 2 s on a big map); a second click in that moment met the old picture and took the next
   * layer (the owner, build 2892f05: a wall's floor went to empty space, which showed as a wall).
   */
  refresh: null as (() => void) | null,

  camera(levelId: string | null | undefined): ViewCamera | null {
    return (levelId && cameras.get(levelId)) || null;
  },
  setCamera(levelId: string, c: ViewCamera): void {
    const had = cameras.get(levelId);
    if (had && had.x === c.x && had.y === c.y && had.z === c.z && had.yaw === c.yaw && had.pitch === c.pitch) return;
    cameras.set(levelId, c);
    this.version++;
    for (const fn of listeners) fn();
  },
  subscribe(fn: Listener): () => void {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },
  /** Bumped on each change listeners hear of (for React: useSyncExternalStore). */
  version: 0,
  /** Something the 3D view shows changed (Build mode turned on, an object picked up): draw again. */
  changed(): void {
    this.version++;
    for (const fn of listeners) fn();
  },
  noteClick(levelId: string, floorId: string, cell: CellPos): void {
    this.lastClick = { levelId, floorId, cell: { x: cell.x, y: cell.y } };
    for (const fn of listeners) fn();
  },
};

/**
 * A map's camera: the first time the whole map framed on its ground floor (fitCamera; owner, 2026-12-10), back to the
 * overview when it is off the map, and never in the ground. `_f` (the floor being edited) no longer moves it.
 */
export function cameraFor(level: Level, _f = 0): ViewCamera {
  const had = view3d.camera(level.id);
  const c = had ? settleCamera(had, level) : fitCamera(level, fitView);
  if (!had || had.x !== c.x || had.y !== c.y || had.z !== c.z || had.yaw !== c.yaw || had.pitch !== c.pitch) view3d.setCamera(level.id, c);
  return c;
}

/**
 * The 3D view coming up (Map + 3D or 3D, from the map): the map framed whole on its ground floor, centred on what is
 * built, in the canvas as it is (owner, 2026-12-10: "centered within the map footprint", "ground floor as the
 * foundation", not empty space). `_f` (the floor being edited) is kept for callers; every floor is in the picture.
 */
export function frameGround(level: Level, _f: number, view: FitView = fitView): ViewCamera {
  const c = fitCamera(level, view);
  view3d.setCamera(level.id, c);
  return c;
}

/** Reset view: the same framing with a little more room round the map. */
export function resetCamera(level: Level, view: FitView = fitView): ViewCamera {
  const c = fitCamera(level, view, 1.12);
  view3d.setCamera(level.id, c);
  return c;
}

/** The 3D view takes this key (it flies its camera, or R resets it): the pointer is over it or it has focus, and no Ctrl, Alt or Cmd. */
export function view3dOwnsKey(e: KeyboardEvent): boolean {
  if (e.ctrlKey || e.metaKey || e.altKey || !view3d.live) return false;
  const key = e.key.toLowerCase();
  const b = view3d.build;
  const mine =
    Object.hasOwn(FLY_KEYS, key) ||
    key === RESET_KEY ||
    key === BUILD_KEY ||
    key === PLAY_KEY ||
    (b.on && (WHILE_BUILDING.has(key) || (key === 'escape' && !!b.held)));
  if (!mine) return false;
  return view3d.hovered || (!!view3d.canvas && document.activeElement === view3d.canvas);
}
