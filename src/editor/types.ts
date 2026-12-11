import type { Project, Rect, ThingType } from '../project/types';
import type { FillLayer } from '../project/ops';
import type { NewMapKind } from '../project/mapTypes';
import type { GenMode } from '../project/generator/rules';

export type ToolId =
  'select' | 'hand' | 'wall' | 'floor' | 'ceiling' | 'erase' | 'room' | 'corridor' | 'fill' | 'door' | 'window' | 'stairs' | 'start' | 'exit' | 'thing' | 'pick';

export type SidebarTab =
  'maps' | 'walls' | 'floors' | 'ceilings' | 'enemies' | 'weapons' | 'objects' | 'powerups' | 'decorations' | 'story' | 'multiplayer' | 'campaigns' | 'library';

export type BottomTab = 'problems' | 'activity' | 'info' | 'debug';

/** Textures and sizes the painting tools use. */
export interface Brush {
  wall: string;
  floor: string;
  ceiling: string;
  door: string;
  step: string;
  /** Brush size in cells for wall/floor/ceiling/eraser painting. */
  size: number;
  /** What the Place Object tool puts down. */
  thing: Exclude<ThingType, 'player_start'>;
  /** The pixel-art sprite a decoration shows (when thing is 'decoration'). */
  art?: string;
}

export interface ToolOptions {
  /** The Room tool's style: '' for a plain room, or a room preset id (its look and furniture). */
  roomPreset: string;
  roomFloorHeight: number;
  roomCeilingHeight: number;
  corridorWidth: number;
  corridorBend: 'horizontal-first' | 'vertical-first';
  stairsWidth: number;
  stairsStep: number;
  /**
   * 'auto' (the default): stairs dragged by hand meet a room at another height where they end, or
   * climb to the floor above when it has floor over the end of the drag; otherwise one stair up per
   * cell. 'up' and 'down' still meet a room, but never climb to the floor above. 'next-floor' (older
   * setting): climb exactly to the floor above, as many stairs as needed.
   */
  stairsDirection: 'auto' | 'up' | 'down' | 'next-floor';
  /** The Stairs tool: 'drag' (the default) drags out a whole staircase; 'steps' puts down one step a click (project/stairSteps.ts). */
  stairsMode: 'drag' | 'steps';
  fillLayer: FillLayer;
  doorKey: 'none' | 'red' | 'blue' | 'yellow';
  windowSize: 'small' | 'large';
}

export interface Selection {
  /** Selected cell indices on the current floor (sorted). */
  cells: number[];
  /** Selected thing ids on the current floor. */
  things: string[];
}

export interface View {
  /** Pixels per cell. */
  zoom: number;
  /** Screen position (CSS px) of the map's top-left corner. */
  x: number;
  y: number;
}

export interface Layers {
  grid: boolean;
  heights: boolean;
  /** Show ceilings instead of floors. */
  ceilings: boolean;
  problems: boolean;
  /** Show the floor below, faintly, under empty cells and openings. */
  below: boolean;
}

export interface Panels {
  left: boolean;
  right: boolean;
  bottom: boolean;
  sidebarTab: SidebarTab;
  bottomTab: BottomTab;
}

export interface EditorSettings {
  /** Keep a recovery copy of unsaved changes. */
  autosave: boolean;
  /**
   * TSAVE (owner, 2026-12-09): save the open project by itself every 15 minutes (TIMED_SAVE_MINUTES) when it has unsaved
   * changes; off for someone only trying things out. A new project is saved when it is made either way.
   */
  timedSave: boolean;
  /** Seconds after the last change before the recovery copy is written. */
  autosaveDelay: number;
  /** Ask before deleting maps and projects. */
  confirmDeletes: boolean;
  /** Open the last project when the app starts. */
  reopenLast: boolean;
  /**
   * Just the basics: hide the tabs a first game rarely needs (episodes, multiplayer,
   * debug; and in Game settings aiming, sounds, looks, phone controls, multiplayer).
   */
  basics: boolean;
  /**
   * Right-click erase: hold the right mouse button and drag on the map to erase cells (the
   * Eraser's brush size). Off (the default): a right-click opens the map's menu. When on,
   * Shift + right-click still opens the menu.
   */
  rightErase: boolean;
}

export type LogLevel = 'info' | 'success' | 'warning' | 'error';

export interface LogEntry {
  id: number;
  time: number;
  level: LogLevel;
  message: string;
  /** Where it happened, for a Show button (what a script changed). */
  area?: { levelId: string; floorId: string; rect: Rect };
}

export interface Toast {
  id: number;
  level: LogLevel;
  message: string;
}

export type DialogState =
  | {
      kind: 'game-settings';
      tab?:
        'difficulty' | 'weapons' | 'enemies' | 'powerups' | 'player' | 'hands' | 'sounds' | 'looks' | 'touch' | 'multiplayer' | 'flashlight' | 'aiming' | 'hud' | 'endless';
    }
  /** Story editors: a document, a story sequence (slides), and the current map's events and cutscenes. */
  /** `back`: the window it was opened from (an event's "Edit lines"): Done goes back there. */
  | { kind: 'story-doc'; id: string; back?: DialogState }
  | { kind: 'story-seq'; id: string; back?: DialogState }
  /** `episode`: an event of that episode (it runs on each of its maps) instead of the current map's. */
  | { kind: 'story-event'; id: string; episode?: string }
  | { kind: 'story-cutscene'; id: string; back?: DialogState }
  | { kind: 'story-dialogue'; id: string; back?: DialogState }
  | { kind: 'story-speaker'; id: string }
  | { kind: 'episode'; id: string }
  | { kind: 'campaign'; id: string }
  | { kind: 'export' }
  /** Export pictures and animations: sprite sheets, frames, GIF, BMP, JSON (assetId: the one to start with). */
  | { kind: 'asset-export'; assetId?: string }
  /** Take maps, episodes and story from another project or exported game. */
  | { kind: 'import-parts'; source: import('../project/importing').ImportSource; fileName: string }
  /** Import from Another Project: choose a project saved in this browser or a backup file (.sfm). */
  | { kind: 'import-source' }
  | {
      kind: 'sprite-sheet';
      /** Edit this sheet of the project's; absent for a new one. */
      assetId?: string;
      /** The imported picture, for a new sheet. */
      source?: HTMLCanvasElement;
      name?: string;
      /** Its frame size and animations, when a description came with it. */
      sheet?: import('../project/media').SpriteSheet;
    }
  | {
      kind: 'adjust-texture';
      /** Change this adjusted texture of the project's; absent for a new one. */
      assetId?: string;
      /** Start from this texture (built-in or the project's own). */
      from?: string;
    }
  | { kind: 'copy-assets' }
  /** The Animation studio: draw sprites, enemies and weapons frame by frame. What it shows is in studio/session.ts. */
  | { kind: 'studio' }
  /** The Asset Studio: describe or pick assets, make them (built-in generators or the user's image provider), approve, add. */
  | { kind: 'asset-studio' }
  | { kind: 'weapon-studio'; id?: string }
  /** A 3D model (GLB/glTF, OBJ, STL) drawn into sprite frames from the chosen views, added as a sprite sheet. */
  | { kind: 'model-import' }
  | {
      kind: 'pixel-art';
      /** Edit this picture of the project's; absent for a new one. */
      assetId?: string;
      art: 'texture' | 'sprite';
      size?: 16 | 32 | 64;
      /** Start from this picture (an imported image already turned into pixel art). */
      source?: HTMLCanvasElement;
      name?: string;
      category?: 'wall' | 'floor' | 'ceiling';
    }
  | { kind: 'new-project' }
  | { kind: 'new-map'; mapKind?: NewMapKind; episode?: string }
  /** Generate a map (src/project/generator): `mode` pre-set from a Maps panel section; `episode`: keep it into that episode. */
  | { kind: 'generate'; mode?: GenMode; episode?: string }
  /** CMP: Generate a campaign (src/project/campaigngen); `record`: open a campaign plan saved in the project. */
  | { kind: 'campaign-gen'; record?: string }
  /** CMP: Generate a game pack (src/project/pack): a campaign, horde and arena maps in one go. */
  | { kind: 'pack-gen' }
  | { kind: 'settings'; tab?: 'editor' | 'keys' }
  /** Find a command (Ctrl+K). */
  | { kind: 'commands' }
  /** The music window: the built-in tunes, making your own, variations (see MusicDialog). */
  | { kind: 'music' }
  | { kind: 'resize-map' }
  /** Swap one texture for another on a surface of this map or every map (SurfaceTools.tsx). */
  | { kind: 'replace-texture'; part?: 'floor' | 'ceiling' | 'wall'; from?: string; to?: string }
  /** Give the selected rooms a room style's floor, ceiling and walls. */
  | { kind: 'restyle-rooms' }
  | {
      kind: 'confirm';
      title: string;
      message: string;
      confirmLabel: string;
      danger?: boolean;
      onConfirm: () => void;
      /** Optional third button, e.g. "Don't Save". */
      altLabel?: string;
      /** The third button loses work (shown red). */
      altDanger?: boolean;
      onAlt?: () => void;
      /** Optional fourth button. */
      moreLabel?: string;
      onMore?: () => void;
    }
  | {
      kind: 'prompt';
      title: string;
      label: string;
      value: string;
      confirmLabel: string;
      onConfirm: (value: string) => void;
    }
  /**
   * Unsaved changes left behind, offered back. `key`, `tab`: the recovery copy (one per browser tab),
   * `base`: when the saved version they began from was saved; `next`: the next copy to offer.
   */
  | {
      kind: 'recover';
      projectName: string;
      savedAt: number;
      recovered: Project;
      key?: string;
      tab?: string;
      base?: number | null;
      /** Left by this page: another project was opened here before the changes were saved (not a closed page). */
      here?: boolean;
      /** RECOV: copied while this AI or script request was still running (it may hold only part of it). */
      during?: string;
      /** RECOV-LOOP: which copy of how many (only when more than one is offered). */
      n?: number;
      of?: number;
      /** RECOV-LOOP: offered after a newer copy was recovered: it can be kept as a project of its own, not recovered over it. */
      after?: boolean;
      next?: DialogState;
    }
  /** `next`: the window shown when this one is closed (e.g. the recovery offer after the repairs). */
  /** late: shown over a window the owner works in (store.noticeOver): it leaves the keyboard where it is. */
  | { kind: 'notice'; title: string; message: string; items?: string[]; next?: DialogState; late?: boolean }
  | { kind: 'load-error'; projectId: string; message: string; hasBackup: boolean }
  /** RECOV: Version History (components/VersionHistory.tsx); no projectId: the open project, or Recover a project. */
  | { kind: 'versions'; projectId?: string; tab?: 'versions' | 'recover' | 'storage' }
  | {
      kind: 'import-conflict';
      existingName: string;
      onReplace: () => void;
      onCopy: () => void;
    };

export interface HistoryEntry {
  project: Project;
  levelId: string;
  /** The floor that was being edited, so undo can show it again. */
  floorId?: string | null;
  label: string;
}
