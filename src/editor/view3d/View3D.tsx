/**
 * The 3D view beside (or instead of) the map, and the switch between Map, Map + 3D and 3D.
 *
 * It shows the whole map as the game draws it, built again a moment after each change, and draws
 * only when something changed (the map, a picture, the camera): never in a loop. Turned off, or
 * while a playtest runs, it gives its graphics context back.
 *
 * Build mode (B over the view, or its button) places, picks up, moves, turns, copies and deletes
 * objects right in the 3D view (build.ts); a flat layer over the picture shows where they would go.
 */
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { Box, Columns2, Copy, Grid3x3, Hammer, LocateFixed, Map as MapIcon, Move, RotateCcw, RotateCw, Trash2, Undo2, Users } from 'lucide-react';
import { standHeight } from '../../project/space';
import { thingInfo } from '../../project/things';
import { UNIT } from '../../runtime/mesh';
import { isTextEntry } from '../shortcuts';
import { store, useEditor } from '../store';
import type { SidebarTab } from '../types';
import type { CellPos, Floor } from '../../project/types';
import type { FitView } from './fit';
import { textureCache } from '../map/textureCache';
import { rightErases } from '../map/toolInput';
import { EDGE_TEXT } from '../map/peel';
import { contextItems } from '../map/MapCanvas';
import { findStairs, stairsJoin } from '../../project/stairs';
import { thingAt } from '../../project/ops';
import { commands } from '../commands';
import { stairsMenuItems } from '../stairsEdit';
import { ContextMenu, type MenuItem } from '../components/ContextMenu';
import {
  aim,
  cancel,
  checkHeld,
  click,
  copy,
  drawing,
  drawn,
  drawsWithDrag,
  drawTo,
  endDrawing,
  eraseAt,
  followTool,
  handText,
  inHand,
  menuAt,
  menuDelete,
  pickedCeiling,
  playFromHere,
  remove,
  startDrawing,
  toggleBuild,
  turn,
  type Target,
} from './build';
import {
  FLY_KEYS,
  RESET_KEY,
  anyHeld,
  cameraAtCell,
  clampCamera,
  flyStep,
  lookBy,
  rebuildNeed,
  rebuildWait,
  sameCells,
  waitEnds,
  wheelStep,
  type BuiltFrom,
  type FlyInput,
  type ViewCamera,
  type ViewMode,
} from './camera';
import { project, screenRay, type Vec3 } from './pick';
import { Preview, type Ghost } from './preview';
import { BUILD_KEY, COPY_KEY, PLAY_KEY, SNAP_KEY, cameraFor, frameGround, resetCamera, setFitView, view3d, view3dOwnsKey } from './state';
import { attachPadView, drawCrosshair, padAiming } from '../coop/padView';
import { useTogetherOn } from '../coop/togetherState';
import { startTogether } from '../coop/session';

const MODES: { mode: ViewMode; label: string; tip: string; icon: ReactNode }[] = [
  { mode: 'map', label: 'Map', tip: 'Map: build on the map from above', icon: <MapIcon size={14} /> },
  { mode: 'split', label: 'Map + 3D', tip: 'Map + 3D: build on the map and see it in 3D beside it as you go', icon: <Columns2 size={14} /> },
  { mode: '3d', label: '3D', tip: 'See the map in 3D, full size. Fly round it, and place objects in Build mode', icon: <Box size={14} /> },
];

/** Map, Map + 3D, 3D: three buttons over the top right of the view. */
export function ViewModeSwitch() {
  const mode = useEditor((s) => s.viewMode);
  return (
    <div className="view-mode" role="group" aria-label="View" data-testid="view-mode">
      {MODES.map((m) => (
        <button
          key={m.mode}
          className={`vm-btn${mode === m.mode ? ' on' : ''}`}
          aria-pressed={mode === m.mode}
          data-testid={`view-mode-${m.mode}`}
          data-tip={m.tip}
          data-key="3"
          onClick={() => store.setViewMode(m.mode)}
        >
          {m.icon}
          <span>{m.label}</span>
        </button>
      ))}
    </div>
  );
}

/** The camera of the map being edited: over the whole map the first time, and back there if it is ever off the map. */
function cameraNow(): ViewCamera | null {
  const level = store.level;
  return level ? cameraFor(level, store.floor ? level.floors.indexOf(store.floor) : 0) : null;
}

/**
 * The canvas as the camera framing needs it: its size, and how much of its top and bottom the view's toolbar and help
 * cover (overlays in its upper half count against the top, in its lower half against the bottom).
 */
function measureFitView(wrap: HTMLElement): FitView {
  const r = wrap.getBoundingClientRect();
  let top = 0;
  let bottom = 0;
  const root = wrap.closest('[data-testid="view3d"]');
  for (const el of root ? Array.from(root.querySelectorAll<HTMLElement>('.view3d-bar, .view3d-help')) : []) {
    const b = el.getBoundingClientRect();
    if (!b.width || !b.height || b.bottom <= r.top || b.top >= r.bottom) continue;
    if (b.top + b.height / 2 < r.top + r.height / 2) top = Math.max(top, b.bottom - r.top);
    else bottom = Math.max(bottom, r.bottom - b.top);
  }
  return { w: r.width, h: r.height, top: Math.min(r.height * 0.4, top + 8), bottom: Math.min(r.height * 0.3, bottom + 8) };
}

/** Reset view: the whole map framed on its ground floor, a little more room round it. */
function resetView(): void {
  const level = store.level;
  if (level) resetCamera(level);
}

function moveCamera(f: (c: ViewCamera) => ViewCamera): void {
  const level = store.level;
  const c = cameraNow();
  if (level && c) view3d.setCamera(level.id, clampCamera(f(c), level));
}

/** "Jump to map spot": the camera stands on the map cell last clicked, on the floor being edited, at eye height. */
function jumpToMapSpot(): void {
  const level = store.level;
  const floor = store.floor;
  const click = view3d.lastClick;
  if (!level || !floor) return;
  if (!click || click.levelId !== level.id) {
    store.log('info', 'Click a spot on the map first, then press Jump to map spot.', true);
    return;
  }
  const { x, y } = click.cell;
  if (x < 0 || y < 0 || x >= floor.width || y >= floor.height) return;
  moveCamera((c) => cameraAtCell(floor, x, y, c));
}

/** The 3D view's own state (Build mode, the camera), for React. */
function useView3d(): number {
  return useSyncExternalStore(view3d.subscribe, () => view3d.version);
}

/** The library tab an object is chosen in. */
function tabFor(type: string): SidebarTab {
  if (type === 'decoration') return 'decorations';
  const tab = thingInfo(type as Parameters<typeof thingInfo>[0]).tab;
  return tab ?? 'objects';
}

export function View3D() {
  const playing = useEditor((s) => !!s.play);
  // Building together (editor/coop) has its own pictures: this one gives its graphics context back meanwhile.
  const together = useTogetherOn();
  const mode = useEditor((s) => s.viewMode);
  useView3d();
  useEditor((s) => s.brush);
  const tool = useEditor((s) => s.tool);
  const b = view3d.build;
  const hand = b.on ? inHand() : null;
  // In the 3D view any tool but Grab is Build mode: a tool picked in the strip works there at once.
  useEffect(() => followTool(), [mode, tool]);
  // Each time the 3D view comes up (Map + 3D or 3D, from the map; it stays up between those two): the whole map framed
  // on its ground floor, centred on what is built, in the canvas as it is (owner, 2026-12-10; earlier "not far away or up
  // in the sky": it is only as far back as it takes to show it all).
  useEffect(() => {
    const level = store.level;
    if (level) frameGround(level, store.floor ? level.floors.indexOf(store.floor) : 0);
  }, []);
  return (
    <div className={`view3d${b.on ? ' building' : ''}`} data-testid="view3d">
      {playing || together ? (
        <div className="view3d-note" data-testid="view3d-resting">
          {playing
            ? 'The 3D view rests while you play. It comes back when you return to the editor.'
            : 'The 3D view rests while you build together. It comes back when you go back to the editor.'}
        </div>
      ) : (
        <Live3D />
      )}
      <div className="view3d-bar">
        <button
          className={`mini-btn${b.on ? ' on' : ''}`}
          data-testid="view3d-build"
          aria-pressed={b.on}
          data-tip="Build mode: the map's tools in 3D. Click or drag with the tool chosen in the toolbar; with Place Object, click an object to pick it up and move it"
          data-key="B"
          onClick={toggleBuild}
        >
          <Hammer size={13} /> Build
        </button>
        {b.on && (
          <button
            className={`mini-btn${b.snap ? ' on' : ''}`}
            data-testid="view3d-snap"
            aria-pressed={b.snap}
            data-tip={
              b.snap
                ? 'Snap to the grid: objects go in the middle of a cell and turn in 45° steps. Click for free placing'
                : 'Free: objects go exactly where you point and turn smoothly. Click to snap to the grid'
            }
            data-key="G"
            onClick={() => view3d.setSnap(!b.snap)}
          >
            {b.snap ? <Grid3x3 size={13} /> : <Move size={13} />} {b.snap ? 'Snap: grid' : 'Snap: free'}
          </button>
        )}
        <button
          className="mini-btn"
          data-testid="view3d-reset"
          data-tip="Back over the middle of the map, high up, looking down on it"
          data-key="R"
          onClick={resetView}
        >
          <RotateCcw size={13} /> Reset view
        </button>
        <button
          className="mini-btn"
          data-testid="view3d-jump"
          data-tip="Put the 3D camera on the map spot you last clicked, at eye height"
          onClick={jumpToMapSpot}
        >
          <LocateFixed size={13} /> Jump to map spot
        </button>
        <button
          className="mini-btn"
          data-testid="view3d-together"
          data-tip="Build together: the 3D view split for 2 to 4 people, one with the keyboard and mouse and the others with controllers"
          onClick={() => startTogether()}
        >
          <Users size={13} /> Build together
        </button>
      </div>
      {b.on && (
        <div className="view3d-hand" data-testid="view3d-hand">
          <span data-testid="view3d-hand-name">{handText()}</span>
          {!b.held && tool === 'thing' && hand && (
            <button
              className="mini-btn"
              data-testid="view3d-choose"
              data-tip="Choose what to put down, in the library"
              onClick={() => store.setSidebarTab(tabFor(hand.type))}
            >
              Choose…
            </button>
          )}
          {b.held && (
            // The keys' jobs as buttons too (a phone or a tablet has no keys).
            <>
              <button
                className="mini-btn icon"
                data-testid="view3d-turn-left"
                aria-label="Turn left"
                data-tip="Turn it left"
                data-key="["
                onClick={() => turn(-1)}
              >
                <RotateCcw size={13} />
              </button>
              <button
                className="mini-btn icon"
                data-testid="view3d-turn-right"
                aria-label="Turn right"
                data-tip="Turn it right"
                data-key="]"
                onClick={() => turn(1)}
              >
                <RotateCw size={13} />
              </button>
              {b.held.kind === 'move' && (
                <button
                  className="mini-btn icon"
                  data-testid="view3d-copy"
                  aria-label="Copy"
                  data-tip="Put down a copy of it (it stays where it was)"
                  data-key="C"
                  onClick={() => copy(null)}
                >
                  <Copy size={13} />
                </button>
              )}
              {b.held.kind === 'move' && (
                <button
                  className="mini-btn icon danger"
                  data-testid="view3d-delete"
                  aria-label="Delete"
                  data-tip="Delete it"
                  data-key="Del"
                  onClick={() => remove(null)}
                >
                  <Trash2 size={13} />
                </button>
              )}
              <button className="mini-btn" data-testid="view3d-put-back" data-tip="Put it back where it was" data-key="Esc" onClick={cancel}>
                <Undo2 size={13} /> Put back
              </button>
            </>
          )}
        </div>
      )}
      <div className="view3d-help" data-testid="view3d-help">
        {b.on
          ? `${b.held ? 'Click floor: put down' : tool === 'pick' ? 'Click a wall, floor or ceiling: pick its textures' : drawsWithDrag(tool) ? 'Click or drag: use the tool (right-drag looks round)' : tool === 'thing' || tool === 'exit' || tool === 'start' ? 'Click floor: put down' : 'Click: use the tool'} · Click object: pick up, click to put down · [ ] or wheel: turn · Del delete · C copy · Esc put back · G grid/free · P play from here · B stop building · WASD E/Q fly · arrows look`
          : 'Drag or arrows to look · WASD move · E/Space up · Q down · Shift fast · R reset · B build · P play from here'}
        {mode === '3d' && !b.on ? ' · Pick a tool on the left (or press B) to build here.' : ''}
      </div>
    </div>
  );
}

/**
 * The map's right-click menu for what a right-click in 3D is on, with its Erase as the 3D view deletes
 * (build.ts deleteSelection: one rule for the Eraser, Delete and this menu). On the edge of the level, it
 * says there is nothing there to delete.
 */
function menuItems(floor: Floor, m: { floor: number; cell: CellPos; mx: number; my: number; edge?: boolean; ceiling?: boolean }): MenuItem[] {
  if (m.mx < 0) return [{ label: EDGE_TEXT, disabled: true }];
  const level = store.level;
  const erase = level && !m.edge ? menuDelete(level, m.floor, m.cell, !!m.ceiling) : { label: EDGE_TEXT, run: null };
  const items = contextItems(floor, m.cell, m.mx, m.my, erase);
  // Stairs: turned, wider or narrower, or sent up, from here too (the owner's spec 7, §13).
  const run = level && !m.edge ? findStairs(floor, m.cell) : null;
  if (level && run) {
    const last = items.reduce((k, it, i) => (!it.separator && /stairs/i.test(it.label) ? i : k), -1);
    items.splice(last + 1, 0, ...stairsMenuItems(level, m.floor, run));
  }
  return refreshed(items);
}

/** What a menu item changes shows at once (a second click then meets what is there now). */
function refreshed(items: MenuItem[]): MenuItem[] {
  return items.map((it) =>
    !it.separator && it.action
      ? {
          ...it,
          action: () => {
            it.action!();
            view3d.refresh?.();
          },
        }
      : it,
  );
}

/**
 * A right-click on a staircase in 3D (STAIRS): a small menu for that staircase only. Select it (it is outlined, and
 * Properties changes it), delete just it (rooms, floors, walls and other stairs stay; one undo step), turn it, make it
 * wider or narrower or send it up, and More… for the map's whole menu there. Null where it is not a staircase's stair
 * (an object on it, a ceiling, the edge of the level): the map's menu, as before.
 */
function staircaseItems(
  floor: Floor,
  m: { floor: number; cell: CellPos; mx: number; my: number; edge?: boolean; ceiling?: boolean },
  more: () => void,
): MenuItem[] | null {
  const level = store.level;
  if (!level || m.mx < 0 || m.edge || m.ceiling || thingAt(floor, m.mx, m.my)) return null;
  const run = findStairs(floor, m.cell);
  if (!run) return null;
  return refreshed([
    { label: 'Select staircase', action: () => store.setSelection({ cells: run.cells }) },
    {
      label: 'Delete staircase',
      danger: true,
      action: () => {
        if (commands.removeStairs(m.cell, m.floor)) store.clearSelection();
      },
    },
    // Turn it around, as the map's menu does (stacked stairs turn about the stair they stand on): on the floor being
    // edited, and not for stairs joining two floors (those keep their way up).
    ...(level.floors[m.floor] === store.floor && !stairsJoin(level, m.floor, run)
      ? [{ label: 'Turn staircase around', action: () => commands.turnStairs(m.cell) }]
      : []),
    { separator: true },
    ...stairsMenuItems(level, m.floor, run),
    { separator: true },
    { label: 'More…', action: more },
  ]);
}

/** The live picture: made when shown, let go when hidden. */
function Live3D() {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const overlayRef = useRef<HTMLCanvasElement>(null);
  const [failed, setFailed] = useState<string | null>(null);
  /** The map's right-click menu, opened in 3D on what is under the pointer. */
  const [menu, setMenu] = useState<{ x: number; y: number; items: MenuItem[]; full?: boolean } | null>(null);
  useEffect(() => {
    store.holdPointer(!!menu, 'menu3d');
    return () => store.holdPointer(false, 'menu3d');
  }, [menu]);

  useEffect(() => {
    const canvas = canvasRef.current!;
    const overlay = overlayRef.current!;
    const wrap = wrapRef.current!;
    let preview: Preview;
    try {
      preview = new Preview(canvas);
    } catch (e) {
      setFailed(e instanceof Error ? e.message : String(e));
      return;
    }
    let disposed = false;
    let raf = 0;
    let lastT = 0;
    let built: BuiltFrom | null = null;
    let pictures = 0;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let firstChange = 0;
    let lastChange = 0;
    /** A change came while the page was hidden: build when it shows again. */
    let owed = false;
    const keys: FlyInput = {};
    /** A press on the view: a drag looks round; in Build mode a press that hardly moves is a click. */
    let drag: { id: number; x: number; y: number; sx: number; sy: number; click: boolean; moved: boolean; draw: boolean; erase: boolean; menu: boolean } | null =
      null;
    /** The pointer over the view (CSS pixels from its top left), for Build mode. */
    let pointer: { x: number; y: number } | null = null;
    let target: Target | null = null;
    let wheelCarry = 0;
    let ghostKey = '';

    /** What the pointer is on now (Build mode). */
    const aimNow = (c: ViewCamera): Target | null => {
      const level = store.level;
      const space = preview.spaceNow;
      if (!view3d.build.on || !pointer || !level || !space) return null;
      const w = canvas.clientWidth || 1;
      const h = canvas.clientHeight || 1;
      return aim(level, space, screenRay(c, pointer.x, pointer.y, w, h), preview.pillars());
    };

    /** Build mode's ghost and hidden object match what is in hand (its pictures are loaded with the map's). */
    const syncHand = (): boolean => {
      const b = view3d.build;
      const hand = b.on ? inHand() : null;
      const hidden = b.held?.kind === 'move' ? b.held.id : null;
      const key = hand ? `${hand.type}|${JSON.stringify(hand.props)}` : '';
      if (hidden === preview.hidden && key === ghostKey) return false;
      preview.hidden = hidden;
      preview.ghostKind = hand ? { type: hand.type, props: hand.props } : null;
      ghostKey = key;
      return true;
    };

    const frame = (t: number) => {
      raf = 0;
      if (disposed || document.hidden) return;
      const level = store.level;
      let c = cameraNow();
      if (!level || !c) return;
      if (anyHeld(keys)) {
        const dt = lastT ? Math.min(0.1, (t - lastT) / 1000) : 1 / 60;
        lastT = t;
        c = clampCamera(flyStep(c, keys, dt), level);
        view3d.setCamera(level.id, c);
        request();
      } else lastT = 0;
      // While building, the edge of the level gets its own look (never a wall's): off, the view is as the game.
      const edges = preview.edges !== view3d.build.on;
      preview.edges = view3d.build.on;
      if (syncHand() || edges) build();
      target = aimNow(c);
      let ghost: Ghost | null = null;
      const hand = view3d.build.on ? inHand() : null;
      if (target && hand && target.kind !== 'object' && target.kind !== 'none')
        ghost = preview.ghost({ type: hand.type, props: hand.props, x: target.x, y: target.y, angle: target.angle }, Math.max(0, target.floor), target.z);
      preview.render(c, ghost);
      drawOverlay(c, ghost);
      // A controller aims (editor/coop/padView.ts): its crosshair, in the middle.
      if (view3d.build.on && padAiming()) drawCrosshair(overlay, canvas.clientWidth, canvas.clientHeight);
      wrap.dataset.aim = target?.kind ?? '';
      wrap.dataset.ok = target ? String(target.ok) : '';
      // What a click acts on, for tests and scripts: "floor:x,y", and a wall's face the way to it.
      wrap.dataset.cell = target?.cell ? `${target.floor}:${target.cell.x},${target.cell.y}` : '';
      wrap.dataset.face = target?.face?.toward != null ? String(target.face.toward) : '';
      wrap.dataset.does = target?.does ?? '';
      wrap.dataset.edge = target?.edge ? '1' : '';
      // What a drag with a drawing tool would make, in words ("10 steps up to Floor 2 …"), as drawn by the pointer.
      wrap.dataset.preview = drawing() ? (drawn.ghost?.label ?? '') : '';
      wrap.dataset.previewOk = drawing() && drawn.ghost?.tone === 'invalid' ? '0' : '1';
      wrap.dataset.previewDetail = drawing() ? (drawn.ghost?.detail ?? '') : '';
    };
    const request = () => {
      if (!raf && !disposed) raf = requestAnimationFrame(frame);
    };

    /** Over the picture: what a click acts on (green, or red where the tool would refuse), the grid, and the object pointed at. */
    const drawOverlay = (c: ViewCamera, ghost: Ghost | null) => {
      const g = overlay.getContext('2d');
      if (!g) return;
      const dpr = overlay.width / Math.max(1, canvas.clientWidth);
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.clearRect(0, 0, overlay.width, overlay.height);
      const t = target;
      // What is selected shows while building, wherever the pointer is; what the pointer is over, only while it is over the view.
      if (!view3d.build.on) return;
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      const pt = (p: Vec3) => project(c, p, w, h);
      const good = '#46d98a';
      const bad = '#ff4d4d';
      const line = (a: Vec3, b: Vec3) => {
        const p = pt(a);
        const q = pt(b);
        if (!p || !q) return;
        g.moveTo(p.x, p.y);
        g.lineTo(q.x, q.y);
      };
      // An upright box round something (world units), as the screen shows it.
      const box = (x: number, y: number, r: number, y0: number, y1: number) => {
        const rx = -Math.sin(c.yaw) * r;
        const rz = Math.cos(c.yaw) * r;
        const ps = [pt([x - rx, y0, y - rz]), pt([x + rx, y0, y + rz]), pt([x - rx, y1, y - rz]), pt([x + rx, y1, y + rz])];
        if (ps.some((p) => !p)) return null;
        const xs = ps.map((p) => p!.x);
        const ys = ps.map((p) => p!.y);
        return { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
      };
      const shape = (pts: Vec3[], stroke: string, fill: string | null, width = 2.5) => {
        const ps = pts.map(pt);
        if (ps.some((q) => !q)) return;
        g.beginPath();
        ps.forEach((q, k) => (k ? g.lineTo(q!.x, q!.y) : g.moveTo(q!.x, q!.y)));
        g.closePath();
        if (fill) {
          g.fillStyle = fill;
          g.fill();
        }
        g.lineWidth = width;
        g.strokeStyle = stroke;
        g.stroke();
      };
      const cellAt = (cx: number, cy: number, z: number): Vec3[] => [
        [cx, z, cy],
        [cx + 1, z, cy],
        [cx + 1, z, cy + 1],
        [cx, z, cy + 1],
      ];
      const level = store.level;
      const floor = store.floor;
      const fi = level && floor ? level.floors.indexOf(floor) : -1;
      // What is selected (Select tool), on its floor: solid cyan, and it stays when the pointer moves on.
      // (What the pointer is over is drawn differently: dashed white with Select, yellow round an object.)
      const SELECTED = 'rgba(76, 201, 255, 0.95)';
      const { cells: sel, things: selThings } = store.getState().selection;
      if (floor && preview.spaceNow && sel.length && sel.length <= 4000)
        for (const i of sel) {
          const cx = i % floor.width;
          const cy = Math.floor(i / floor.width);
          const cell = floor.cells[i];
          if (cell?.kind === 'wall') {
            // A wall: its block, outlined on all four sides, from its floor up one storey.
            const y0 = floor.elevation * UNIT;
            const y1 = (floor.elevation + 8) * UNIT;
            for (const [ax, ay, bx, by] of [
              [cx, cy, cx + 1, cy],
              [cx + 1, cy, cx + 1, cy + 1],
              [cx + 1, cy + 1, cx, cy + 1],
              [cx, cy + 1, cx, cy],
            ])
              shape(
                [
                  [ax, y0, ay],
                  [bx, y0, by],
                  [bx, y1, by],
                  [ax, y1, ay],
                ],
                SELECTED,
                'rgba(76, 201, 255, 0.12)',
                2.5,
              );
            continue;
          }
          // A ceiling clicked from below: on the ceiling, what Delete takes (Q3D-2), not on the floor under it.
          const sz =
            floor && cell?.kind === 'floor' && pickedCeiling(floor.id, i)
              ? (floor.elevation + cell.ceilingHeight) * UNIT - 0.025
              : standHeight(preview.spaceNow, fi, cx + 0.5, cy + 0.5) * UNIT + 0.025;
          shape(cellAt(cx, cy, sz), SELECTED, 'rgba(76, 201, 255, 0.16)', 1.5);
        }
      if (selThings.length)
        for (const q of preview.pillars()) {
          if (!selThings.includes(q.id)) continue;
          const r = box(q.pillar.x, q.pillar.y, q.pillar.r * 1.3, q.pillar.y0, q.pillar.y1);
          if (!r) continue;
          g.strokeStyle = SELECTED;
          g.lineWidth = 3;
          g.strokeRect(r.x - 5, r.y - 5, r.w + 10, r.h + 10);
          g.fillStyle = 'rgba(76, 201, 255, 0.12)';
          g.fillRect(r.x - 5, r.y - 5, r.w + 10, r.h + 10);
        }
      if (!t || !pointer) return;
      // A drag with a drawing tool: what it would make, on its floor's plane (red where the tool would refuse).
      if (drawing() && floor) {
        const gz = drawn.z * UNIT + 0.03;
        const no = drawn.ghost?.tone === 'invalid';
        const ink = no ? bad : good;
        const wash = no ? 'rgba(255, 70, 70, 0.22)' : 'rgba(70, 217, 138, 0.2)';
        const cells = [...(drawn.ghost?.cells ?? [])];
        const next = drawn.level;
        if (next && next.cells.length === floor.cells.length)
          for (let i = 0; i < floor.cells.length; i++) {
            const a = floor.cells[i];
            const b2 = next.cells[i];
            if (a !== b2 && (a.kind !== b2.kind || a.floorHeight !== b2.floorHeight || a.floor !== b2.floor || a.wall !== b2.wall))
              cells.push({ x: i % floor.width, y: Math.floor(i / floor.width) });
          }
        // Stairs: each stair at its own height, with its risers (the staircase itself, not its footprint).
        const steps = drawn.ghost?.steps;
        if (steps?.length) {
          const mine = new Set(steps.map((q) => `${q.x},${q.y}`));
          const riserWash = no ? 'rgba(255, 70, 70, 0.3)' : 'rgba(70, 217, 138, 0.3)';
          for (const q of steps)
            for (const rz of q.risers) {
              const [ax, ay, bx, by] =
                rz.side === 0
                  ? [q.x + 1, q.y, q.x + 1, q.y + 1]
                  : rz.side === 90
                    ? [q.x, q.y + 1, q.x + 1, q.y + 1]
                    : rz.side === 180
                      ? [q.x, q.y, q.x, q.y + 1]
                      : [q.x, q.y, q.x + 1, q.y];
              const y0 = rz.bottom * UNIT + 0.03;
              const y1 = q.top * UNIT + 0.03;
              shape(
                [
                  [ax, y0, ay],
                  [bx, y0, by],
                  [bx, y1, by],
                  [ax, y1, ay],
                ],
                ink,
                riserWash,
                1,
              );
            }
          for (const q of steps) shape(cellAt(q.x, q.y, q.top * UNIT + 0.03), ink, wash, 1.5);
          // Where they start (an open square) and where they end (a filled one).
          const last = Math.max(...steps.map((q) => q.n));
          for (const q of steps)
            if (q.n === 0 || q.n === last) {
              const z = q.top * UNIT + 0.04;
              const mark: Vec3[] = [
                [q.x + 0.32, z, q.y + 0.32],
                [q.x + 0.68, z, q.y + 0.32],
                [q.x + 0.68, z, q.y + 0.68],
                [q.x + 0.32, z, q.y + 0.68],
              ];
              shape(mark, '#f1ede4', q.n === last ? '#f1ede4' : null, 2);
            }
          for (const q of cells) if (!mine.has(`${q.x},${q.y}`)) shape(cellAt(q.x, q.y, gz), ink, wash, 1);
        } else for (const q of cells) shape(cellAt(q.x, q.y, gz), ink, wash, 1);
        const r = drawn.ghost?.outline;
        if (r)
          shape(
            [
              [r.x, gz, r.y],
              [r.x + r.w, gz, r.y],
              [r.x + r.w, gz, r.y + r.h],
              [r.x, gz, r.y + r.h],
            ],
            ink,
            null,
          );
        const label = drawn.ghost?.label;
        const la = drawn.ghost?.labelAt;
        const lp = label && la ? pt([la.x + 1, gz, la.y + 1]) : null;
        if (label && lp) {
          g.font = '600 13px system-ui, sans-serif';
          // Stairs: a second line, how long and wide they are and where they start and end.
          const detail = drawn.ghost?.detail ?? '';
          const tw = Math.max(g.measureText(label).width, detail ? g.measureText(detail).width : 0);
          const extra = detail ? 18 : 0;
          // Kept inside the view, so all of it can be read wherever the drag ends.
          const lx = Math.max(4, Math.min(lp.x + 8, w - tw - 16));
          // Moved left to fit: it goes above the end, clear of the pointer.
          const ly = Math.max(22, Math.min(lx < lp.x + 8 ? lp.y - 26 - extra : lp.y, h - 6 - extra));
          g.fillStyle = 'rgba(11, 13, 16, 0.85)';
          g.fillRect(lx, ly - 18, tw + 12, 22 + extra);
          g.fillStyle = no ? '#ff8a8a' : '#e8f5ee';
          g.fillText(label, lx + 6, ly - 3);
          if (detail) {
            g.fillStyle = '#b9c0c8';
            g.fillText(detail, lx + 6, ly + 15);
          }
        }
      }
      // The Eraser: what a click takes away, by the pointer.
      if (t.does) {
        g.font = '600 13px system-ui, sans-serif';
        const tw = g.measureText(t.does).width;
        g.fillStyle = 'rgba(11, 13, 16, 0.85)';
        g.fillRect(pointer.x + 14, pointer.y + 10, tw + 12, 22);
        g.fillStyle = t.ok ? '#ffd27a' : '#ff8a8a';
        g.fillText(t.does, pointer.x + 20, pointer.y + 25);
      }
      g.lineWidth = 2;
      if (t.kind === 'object') {
        const p = preview.pillars().find((q) => q.id === t.id)?.pillar;
        const r = p && box(p.x, p.y, p.r * 1.3, p.y0, p.y1);
        if (r) {
          g.strokeStyle = '#ffcc33';
          g.setLineDash([5, 4]);
          g.strokeRect(r.x - 3, r.y - 3, r.w + 6, r.h + 6);
          g.setLineDash([]);
        }
        return;
      }
      if (t.kind === 'none') {
        g.strokeStyle = 'rgba(255,255,255,0.6)';
        g.beginPath();
        g.arc(pointer.x, pointer.y, 8, 0, Math.PI * 2);
        g.stroke();
        return;
      }
      // What a click acts on, outlined and tinted: green where it goes, red where the tool would refuse
      // (Pick Textures: blue): the floor's cell, the wall's face, or the ceiling's cell.
      const placing = !!inHand();
      const tool = store.getState().tool;
      const look = !placing && tool === 'pick';
      const hover = !placing && tool === 'select';
      const tone = !t.ok ? bad : hover ? 'rgba(255, 255, 255, 0.9)' : look ? '#4cc9ff' : good;
      const tint = !t.ok ? 'rgba(255, 70, 70, 0.22)' : hover ? null : look ? 'rgba(76, 201, 255, 0.2)' : 'rgba(70, 217, 138, 0.2)';
      if (hover) g.setLineDash([6, 4]);
      const f = t.face;
      if (f && f.toward !== null) {
        // The wall's face: on the side of the wall cell the pointer sees.
        const y0 = f.bottom * UNIT;
        const y1 = f.top * UNIT;
        const { x: wx, y: wy } = f.cell;
        const ns = f.toward === 90 || f.toward === 270;
        const at = f.toward === 0 ? wx : f.toward === 180 ? wx + 1 : f.toward === 90 ? wy : wy + 1;
        const a: [number, number] = ns ? [wx, at] : [at, wy];
        const b2: [number, number] = ns ? [wx + 1, at] : [at, wy + 1];
        shape(
          [
            [a[0], y0, a[1]],
            [b2[0], y0, b2[1]],
            [b2[0], y1, b2[1]],
            [a[0], y1, a[1]],
          ],
          tone,
          tint,
        );
      }
      const hz = t.z * UNIT + (t.kind === 'ceiling' ? -0.02 : 0.02);
      if ((t.kind === 'floor' || t.kind === 'ceiling') && t.cell) {
        const { x: cx, y: cy } = t.cell;
        if (view3d.build.snap && placing && t.kind === 'floor') {
          // The grid round the spot.
          g.strokeStyle = 'rgba(255,255,255,0.3)';
          g.lineWidth = 1;
          g.beginPath();
          for (let i = -3; i <= 4; i++) {
            line([cx + i, hz, cy - 3], [cx + i, hz, cy + 4]);
            line([cx - 3, hz, cy + i], [cx + 4, hz, cy + i]);
          }
          g.stroke();
        }
        shape(cellAt(cx, cy, hz), tone, tint);
        if (!view3d.build.snap && placing && t.kind === 'floor' && (t.x !== cx + 0.5 || t.y !== cy + 0.5)) {
          // Placing freely: a ring where it goes.
          g.strokeStyle = tone;
          g.lineWidth = 2.5;
          g.beginPath();
          for (let i = 0; i <= 24; i++) {
            const a = (i / 24) * Math.PI * 2;
            const p = pt([t.x + Math.cos(a) * 0.3, hz, t.y + Math.sin(a) * 0.3]);
            if (!p) continue;
            if (i === 0) g.moveTo(p.x, p.y);
            else g.lineTo(p.x, p.y);
          }
          g.stroke();
        }
      }
      g.setLineDash([]);
      // Where it cannot go: the ghost turns red (or a red ring where there is no ghost to show).
      if (!t.ok && !t.edge) {
        const s = ghost?.stands[0];
        const r = s && box(s.x, s.y, s.size / 2, s.y0, s.y0 + s.size);
        g.strokeStyle = bad;
        g.fillStyle = 'rgba(255, 60, 60, 0.38)';
        if (r) {
          g.fillRect(r.x, r.y, r.w, r.h);
          g.strokeRect(r.x, r.y, r.w, r.h);
        } else {
          const p = pt([t.x, hz, t.y]) ?? pointer;
          g.beginPath();
          g.arc(p.x, p.y, 14, 0, Math.PI * 2);
          g.fill();
          g.stroke();
        }
      }
    };

    const build = () => {
      timer = null;
      if (disposed) return;
      if (document.hidden) {
        owed = true;
        return;
      }
      const s = store.getState();
      const level = store.level;
      built = { level, assets: s.project?.assets ?? null, pictures };
      if (!level || !s.project) return;
      preview.build(level, s.project.assets);
      request();
    };
    const check = () => {
      if (disposed) return;
      checkHeld(store.level);
      const next: BuiltFrom = { level: store.level, assets: store.getState().project?.assets ?? null, pictures };
      const need = rebuildNeed(built, next);
      if (need === 'none') {
        // The library's choice may have changed: Build mode's ghost shows it.
        if (view3d.build.on) request();
        return;
      }
      if (need === 'now') {
        if (timer) clearTimeout(timer);
        build();
        return;
      }
      const now = performance.now();
      if (!timer) firstChange = now;
      lastChange = now;
      if (timer) clearTimeout(timer);
      // Only things moved (or the sky changed): quick, so soon (at once in Build mode). The walls changed: longer on a big map.
      const thingsOnly = sameCells(built?.level ?? null, next.level);
      // While building on a map quick to build (an undo, say), at once: what is drawn is what a click meets.
      if (view3d.build.on && !drawing() && preview.solidMs < 40) {
        if (timer) clearTimeout(timer);
        build();
        return;
      }
      const wait = thingsOnly ? (view3d.build.on ? 0 : rebuildWait(0)) : rebuildWait(preview.solidMs);
      timer = setTimeout(build, Math.max(0, waitEnds(firstChange, lastChange, wait) - now));
    };
    const picturesChanged = () => {
      pictures++;
      check();
    };
    preview.onPictures = picturesChanged;

    const fit = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = Math.max(1, Math.round(wrap.clientWidth * dpr));
      const h = Math.max(1, Math.round(wrap.clientHeight * dpr));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
        overlay.width = w;
        overlay.height = h;
      }
      setFitView(measureFitView(wrap));
      request();
    };
    const ro = new ResizeObserver(fit);
    ro.observe(wrap);
    fit();

    const keysOf = (e: PointerEvent) => ({ shift: e.shiftKey, ctrl: e.ctrlKey || e.metaKey, alt: e.altKey });
    const at = (e: PointerEvent | WheelEvent) => {
      const r = canvas.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    };

    // Looking: drag (a mouse, a pen or one finger). Focus from a click lasts while the pointer stays over the view
    // (then W over the map picks the Window tool again); focus from the Tab key stays.
    let clickFocus = false;
    const down = (e: PointerEvent) => {
      canvas.focus({ preventScroll: true });
      clickFocus = true;
      if (e.pointerType === 'mouse' && e.button !== 0 && e.button !== 2) return;
      // In Build mode a left press (or a finger) may be a click: it only looks round once it moves.
      // With a drawing tool (Room, Wall, Select…) it starts the tool there instead, and a drag draws.
      const left = view3d.build.on && (e.pointerType !== 'mouse' || e.button === 0);
      pointer = at(e);
      let pressed = false;
      if (left && !view3d.build.held && drawsWithDrag(store.getState().tool)) {
        // The picture is behind the map (a big map, a change made on the map a moment ago): a Select press would
        // pick what was there before, and Delete then take what is there now (Q3D-4). Draw it as it is and let this press go.
        if (caughtUp()) {
          e.preventDefault();
          return void request();
        }
        const c = cameraNow();
        const t = c && aimNow(c);
        if (t) startDrawing(t, keysOf(e));
        pressed = !!t;
      }
      const draw = pressed && drawing();
      // A right-click that does not move erases (when right-click erases, as on the map); a right-drag looks round.
      const erase = view3d.build.on && e.pointerType === 'mouse' && e.button === 2 && !view3d.build.held && rightErases(keysOf(e));
      // Otherwise a right-click that does not move opens the map's menu on what is under the pointer (as on the map).
      const menu = e.pointerType === 'mouse' && e.button === 2 && !view3d.build.held && !rightErases(keysOf(e));
      drag = { id: e.pointerId, x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, click: left && !pressed, moved: false, draw, erase, menu };
      try {
        canvas.setPointerCapture(e.pointerId);
      } catch {
        // The pointer is already gone (a very quick tap): looking still works while it is over the view.
      }
      e.preventDefault();
    };
    const move = (e: PointerEvent) => {
      pointer = at(e);
      if (!drag || drag.id !== e.pointerId) {
        if (view3d.build.on) request();
        return;
      }
      if (drag.draw) {
        // ARCH-1 (owner, 2026-12-09: "sometimes it will highlight the door sometimes everything around it"): a Select
        // press is a click until it moves as far as a click may (6 px): a hand's wobble of a pixel or two made a box from
        // the door to cells behind it. Past that it is a drag, as before.
        if (!drag.moved && store.getState().tool === 'select' && Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) < 6) return request();
        drag.moved = true;
        const c = cameraNow();
        const level = store.level;
        if (c && level && preview.spaceNow)
          drawTo(level, preview.spaceNow, screenRay(c, pointer.x, pointer.y, canvas.clientWidth || 1, canvas.clientHeight || 1), keysOf(e));
        return request();
      }
      if ((drag.click || drag.erase || drag.menu) && !drag.moved && Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) < 6) return request();
      drag.moved = true;
      const dx = e.clientX - drag.x;
      const dy = e.clientY - drag.y;
      drag.x = e.clientX;
      drag.y = e.clientY;
      if (dx || dy) moveCamera((c) => lookBy(c, dx, dy));
      request();
    };
    /**
     * The picture is behind the map (a change made elsewhere, or undone, shows a moment later): a click now
     * would meet what was there before. Draw it as it is now and let this click go, saying why.
     */
    const caughtUp = (): boolean => {
      if (store.level === built?.level) return false;
      if (timer) clearTimeout(timer);
      build();
      store.log('info', 'The 3D view was still showing the last change. It is up to date now: click again.', true);
      return true;
    };
    const up = (e: PointerEvent) => {
      if (drag?.id !== e.pointerId) return;
      const d = drag;
      drag = null;
      if (d.draw) {
        endDrawing(e.type === 'pointerup');
        return request();
      }
      if (e.type === 'pointerup' && !d.moved && (d.erase || d.menu || d.click) && view3d.build.on && caughtUp()) return request();
      if (e.type === 'pointerup' && d.erase && !d.moved && view3d.build.on) {
        pointer = at(e);
        const c = cameraNow();
        const t = c && aimNow(c);
        if (t) eraseAt(t);
        return request();
      }
      if (e.type === 'pointerup' && d.menu && !d.moved) {
        pointer = at(e);
        const c = cameraNow();
        const level = store.level;
        const space = preview.spaceNow;
        const m = c && level && space && menuAt(level, space, screenRay(c, pointer.x, pointer.y, canvas.clientWidth || 1, canvas.clientHeight || 1), preview.pillars());
        if (m && level) {
          // The menu acts on the floor being edited, as on the map: that is the floor pointed at.
          const id = level.floors[m.floor].id;
          if (store.floor?.id !== id) store.switchFloor(id);
          const floor = store.floor;
          const at = { x: e.clientX, y: e.clientY };
          // On a staircase: its own small menu first (More… opens the map's whole menu there).
          const more = () => floor && setMenu({ ...at, items: menuItems(floor, m), full: true });
          if (floor) setMenu({ ...at, items: staircaseItems(floor, m, more) ?? menuItems(floor, m) });
        }
        return request();
      }
      if (e.type === 'pointerup' && d.click && !d.moved && view3d.build.on) {
        pointer = at(e);
        const c = cameraNow();
        const t = c && aimNow(c);
        if (t) click(t);
        request();
      }
    };
    const enter = () => (view3d.hovered = true);
    const leave = () => {
      view3d.hovered = false;
      if (!drag) pointer = null;
      if (clickFocus && !drag && document.activeElement === canvas) canvas.blur();
      clickFocus = false;
      request();
    };
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const dy = e.deltaMode === 1 ? e.deltaY * 33 : e.deltaY;
      // In Build mode, with something in hand: the wheel turns it.
      if (view3d.build.on && view3d.build.held) {
        wheelCarry = turn({ deltaY: dy, carry: wheelCarry });
        return;
      }
      moveCamera((c) => wheelStep(c, dy, e.shiftKey));
    };
    const noMenu = (e: Event) => e.preventDefault();
    // Flying: W A S D, E or Space up, Q down, R resets; Build mode's keys; while the pointer is over the view or it
    // has focus (never while typing or with a window open).
    const held = new Set<string>();
    const fromHeld = () => {
      for (const k of Object.values(FLY_KEYS)) keys[k] = false;
      for (const key of held) keys[FLY_KEYS[key]] = true;
    };
    const keyDown = (e: KeyboardEvent) => {
      if (e.key === 'Shift') keys.fast = true;
      if (!view3dOwnsKey(e) || isTextEntry(e.target) || store.getState().dialog || store.getState().play) return;
      // A slider or a drop-down with focus keeps its own arrow keys.
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (e.key.startsWith('Arrow') && (tag === 'INPUT' || tag === 'SELECT')) return;
      e.preventDefault();
      const key = e.key.toLowerCase();
      const once = !e.repeat;
      const level = store.level;
      const c = cameraNow();
      if (key === RESET_KEY) return void (once && resetView());
      if (key === BUILD_KEY) return void (once && toggleBuild());
      if (key === PLAY_KEY) return void (once && level && c && playFromHere(level, preview.spaceNow, c));
      if (view3d.build.on && !Object.hasOwn(FLY_KEYS, key)) {
        const t = c ? aimNow(c) : null;
        if (key === SNAP_KEY && once) view3d.setSnap(!view3d.build.snap);
        else if (key === COPY_KEY && once) copy(t);
        else if ((key === 'delete' || key === 'backspace') && once) remove(t);
        else if (key === '[' || key === ']') turn(key === ']' ? 1 : -1);
        else if (key === 'escape') cancel();
        request();
        return;
      }
      held.add(key);
      fromHeld();
      keys.fast = e.shiftKey;
      request();
    };
    const keyUp = (e: KeyboardEvent) => {
      if (e.key === 'Shift') keys.fast = false;
      if (held.delete(e.key.toLowerCase())) fromHeld();
    };
    const letGo = () => {
      endDrawing(false);
      held.clear();
      for (const k of Object.keys(keys) as (keyof FlyInput)[]) keys[k] = false;
      drag = null;
    };
    const shown = () => {
      if (document.hidden) return letGo();
      if (owed) {
        owed = false;
        build();
      }
      check();
      request();
    };
    const restored = () => setTimeout(request, 0);

    canvas.addEventListener('pointerdown', down);
    canvas.addEventListener('pointermove', move);
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('pointercancel', up);
    canvas.addEventListener('pointerenter', enter);
    canvas.addEventListener('pointerleave', leave);
    canvas.addEventListener('wheel', wheel, { passive: false });
    canvas.addEventListener('contextmenu', noMenu);
    canvas.addEventListener('webglcontextrestored', restored);
    window.addEventListener('keydown', keyDown);
    window.addEventListener('keyup', keyUp);
    window.addEventListener('blur', letGo);
    document.addEventListener('visibilitychange', shown);
    const offs = [store.subscribe(check), view3d.subscribe(request), textureCache().onChange(picturesChanged)];
    view3d.canvas = canvas;
    // A game controller flies and builds here too, alongside the mouse and keyboard (editor/coop/padView.ts).
    const stopPad = attachPadView({
      canvas,
      camera: cameraNow,
      setCamera: (c) => moveCamera(() => c),
      space: () => preview.spaceNow,
      pillars: () => preview.pillars(),
      size: () => ({ w: canvas.clientWidth || 1, h: canvas.clientHeight || 1 }),
      refresh: () => view3d.refresh?.(),
      centre: () => {
        const at = { x: (canvas.clientWidth || 1) / 2, y: (canvas.clientHeight || 1) / 2 };
        if (pointer && pointer.x === at.x && pointer.y === at.y) return false;
        pointer = at;
        return true;
      },
      request,
      playFromHere: () => {
        const level = store.level;
        const c = cameraNow();
        if (level && c) playFromHere(level, preview.spaceNow, c);
      },
    });
    view3d.refresh = () => {
      if (disposed || store.level === built?.level) return;
      if (timer) clearTimeout(timer);
      build();
    };
    view3d.live = {
      sample: () => preview.sample(),
      get builds() {
        return preview.builds;
      },
      get frames() {
        return preview.frames;
      },
      get buildMs() {
        return Math.round(preview.lastBuildMs);
      },
    };
    check();

    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
      if (timer) clearTimeout(timer);
      ro.disconnect();
      offs.forEach((f) => f());
      canvas.removeEventListener('pointerdown', down);
      canvas.removeEventListener('pointermove', move);
      canvas.removeEventListener('pointerup', up);
      canvas.removeEventListener('pointercancel', up);
      canvas.removeEventListener('pointerenter', enter);
      canvas.removeEventListener('pointerleave', leave);
      canvas.removeEventListener('wheel', wheel);
      canvas.removeEventListener('contextmenu', noMenu);
      canvas.removeEventListener('webglcontextrestored', restored);
      window.removeEventListener('keydown', keyDown);
      window.removeEventListener('keyup', keyUp);
      window.removeEventListener('blur', letGo);
      document.removeEventListener('visibilitychange', shown);
      view3d.live = null;
      view3d.canvas = null;
      view3d.refresh = null;
      view3d.hovered = false;
      stopPad();
      preview.dispose();
    };
  }, []);

  return (
    <div className="view3d-wrap" ref={wrapRef} data-testid="view3d-wrap">
      <canvas ref={canvasRef} className="view3d-canvas" data-testid="view3d-canvas" tabIndex={0} aria-label="3D view of the map" />
      <canvas ref={overlayRef} className="view3d-overlay" data-testid="view3d-overlay" aria-hidden="true" />
      {menu && (
        <ContextMenu
          key={menu.full ? 'full' : 'menu'}
          x={menu.x}
          y={menu.y}
          items={menu.items}
          bounds={wrapRef.current?.getBoundingClientRect()}
          onClose={() => setMenu(null)}
        />
      )}
      {failed && (
        <div className="view3d-note" data-testid="view3d-failed">
          The 3D view cannot open here: {failed}
        </div>
      )}
    </div>
  );
}
