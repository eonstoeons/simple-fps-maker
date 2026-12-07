/**
 * What the 3D view shares with the rest of the editor: its camera (shown on the 2D map, set by
 * sfm.view), the last map cell clicked ("Jump to map spot"), whether it takes the flying keys,
 * and the live picture while it is open (sfm.view.sample). Nothing here touches the graphics card.
 */
import type { CellPos, Level } from '../../project/types';
import { FLY_KEYS, RESET_KEY, overviewCamera, settleCamera, type ViewCamera } from './camera';

/** The picture while the 3D view is open. */
export interface LivePreview {
  sample(): { brightness: number; coverage: number; center: [number, number, number] };
  /** Times the map was built into 3D, and pictures drawn. */
  builds: number;
  frames: number;
  /** How long the last build took (ms). */
  buildMs: number;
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
  /** The map cell last clicked on the 2D map. */
  lastClick: null as { levelId: string; floorId: string; cell: CellPos } | null,

  camera(levelId: string | null | undefined): ViewCamera | null {
    return (levelId && cameras.get(levelId)) || null;
  },
  setCamera(levelId: string, c: ViewCamera): void {
    const had = cameras.get(levelId);
    if (had && had.x === c.x && had.y === c.y && had.z === c.z && had.yaw === c.yaw && had.pitch === c.pitch) return;
    cameras.set(levelId, c);
    for (const fn of listeners) fn();
  },
  subscribe(fn: Listener): () => void {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },
  noteClick(levelId: string, floorId: string, cell: CellPos): void {
    this.lastClick = { levelId, floorId, cell: { x: cell.x, y: cell.y } };
    for (const fn of listeners) fn();
  },
};

/** A map's camera: the overview the first time, back to it when it is off the map, and never in the ground. */
export function cameraFor(level: Level): ViewCamera {
  const had = view3d.camera(level.id);
  const c = settleCamera(had, level);
  if (!had || had.x !== c.x || had.y !== c.y || had.z !== c.z || had.yaw !== c.yaw || had.pitch !== c.pitch) view3d.setCamera(level.id, c);
  return c;
}

/** Reset view: high over the middle of the map, looking down on it. */
export function resetCamera(level: Level): ViewCamera {
  const c = overviewCamera(level);
  view3d.setCamera(level.id, c);
  return c;
}

/** The 3D view takes this key (it flies its camera, or R resets it): the pointer is over it or it has focus, and no Ctrl, Alt or Cmd. */
export function view3dOwnsKey(e: KeyboardEvent): boolean {
  if (e.ctrlKey || e.metaKey || e.altKey || !view3d.live) return false;
  const key = e.key.toLowerCase();
  if (!Object.hasOwn(FLY_KEYS, key) && key !== RESET_KEY) return false;
  return view3d.hovered || (!!view3d.canvas && document.activeElement === view3d.canvas);
}
