/**
 * The map workspace: draws the current map and turns mouse input into tool
 * actions. Drawing happens on requestAnimationFrame whenever the store,
 * the hover cell or a texture changes.
 */
import { clipboard } from '../clipboard';
import { pasteArea } from '../../project/clip';
import { decorationProps } from '../../assets/builtin';
import { useEffect, useRef, useState } from 'react';
import {
  brushFootprint,
  cellAt,
  createCorridor,
  createRoom,
  createStairs,
  lineCells,
  MIN_ROOM_SIZE,
  normRect,
  paintCells,
  playerStart,
  roomArea,
  roomWalls,
  floodRegion,
  thingAt,
  updateThing,
  indicesToPositions,
  type Paint,
} from '../../project/ops';
import { OPEN, type CellPos, type Floor, type ThingType } from '../../project/types';
import { isWallThing, thingInfo } from '../../project/things';
import { setMapPlayerStart } from '../../project/maps';
import { commands, corridorOptions, handStairs, placeRefusal, roomOptions } from '../commands';
import { eraseWithStairs, findStairs, stairsAt, stairsJoin } from '../../project/stairs';
import { hoverStore } from '../hover';
import { keyState } from '../keys';
import { problemCells } from '../problems';
import { store, useEditor } from '../store';
import { MapScrollbars } from './MapScrollbars';
import { drawMap, type Ghost } from './render';
import { textureCache } from './textureCache';
import { ContextMenu, type MenuItem } from '../components/ContextMenu';
import { bandAt } from '../../project/space';
import { EYE_HEIGHT } from '../../runtime/player';
import { drawCameraMark } from '../view3d/mapMark';
import { view3d } from '../view3d/state';

type Drag =
  | { kind: 'pan'; sx: number; sy: number; vx: number; vy: number }
  /** `spared`: erasing, the cells of stairs this stroke made plain floor (they are not erased again in the same stroke). */
  | { kind: 'paint'; last: CellPos; paint: Paint; spared?: Set<number> }
  | { kind: 'shape'; tool: 'room' | 'corridor' | 'stairs' | 'select'; start: CellPos; cur: CellPos; add: boolean }
  | { kind: 'thing'; id: string; moved: boolean }
  | { kind: 'start'; at: CellPos }
  /** Two fingers on a touch screen: zoom and move the view. */
  | { kind: 'pinch'; dist: number; mx: number; my: number; zoom: number }
  /** A pinch ended with one finger still down: ignore it until it lifts. */
  | { kind: 'idle' };

/** How long a finger must rest on the map to open the menu (like a right click). */
const LONG_PRESS_MS = 500;

export const TEXTURE_DRAG_TYPE = 'application/x-sfm-texture';

function paintFor(tool: string): Paint | null {
  const { brush } = store.getState();
  switch (tool) {
    case 'wall':
      return { mode: 'wall', texture: brush.wall };
    case 'floor':
      return { mode: 'floor', texture: brush.floor, ceiling: brush.ceiling };
    case 'ceiling':
      return { mode: 'ceiling', texture: brush.ceiling };
    case 'erase':
      return { mode: 'erase' };
    default:
      return null;
  }
}

const PAINT_LABEL: Record<string, string> = {
  wall: 'Paint walls',
  floor: 'Paint floor',
  ceiling: 'Paint ceiling',
  erase: 'Erase',
};

const snap45 = (deg: number) => (Math.round(deg / 45) * 45 + 360) % 360;

export function MapCanvas() {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drag = useRef<Drag | null>(null);
  /** End the owner's gesture whose release never came (see the hold below). Set once finishDrag is made. */
  const dropGesture = useRef<() => void>(() => store.holdPointer(false));
  const preview = useRef<{ level: Floor | null; ghost: Ghost | null }>({ level: null, ghost: null });
  const dropGhost = useRef<Ghost | null>(null);
  const raf = useRef(0);
  const redraw = useRef<() => void>(() => {});
  const [menu, setMenu] = useState<{ x: number; y: number; items: MenuItem[] } | null>(null);
  const [cursor, setCursor] = useState('crosshair');
  const tool = useEditor((s) => s.tool);
  const levelId = useEditor((s) => s.levelId);

  // ------------------------------------------------------------ drawing
  useEffect(() => {
    const canvas = canvasRef.current!;
    const wrap = wrapRef.current!;
    const textures = textureCache();

    const draw = () => {
      raf.current = 0;
      const s = store.getState();
      const level = store.floor;
      const ctx = canvas.getContext('2d');
      if (!ctx || !level) return;
      const dpr = window.devicePixelRatio || 1;
      const w = wrap.clientWidth;
      const h = wrap.clientHeight;
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const pv = preview.current;
      const map = store.level!;
      // A paste waiting for a click: show the copy where it would land.
      const hov = hoverStore.get();
      const clip = clipboard.pasting && hov ? clipboard.get() : null;
      const pasted = clip && hov ? pasteArea(level, clip, hov).floor : null;
      drawMap(ctx, {
        level: pv.level ?? pasted ?? level,
        below: map.floors[map.floors.indexOf(level) - 1] ?? null,
        rain: map.environment.rain,
        view: store.view,
        width: w,
        height: h,
        layers: s.layers,
        textures,
        selection: s.selection,
        hover: hoverStore.get(),
        problemCells: pv.level ? null : problemCells(map, level.id),
        linking: s.linking,
        highlight: s.highlight,
        ghost:
          dropGhost.current ??
          pv.ghost ??
          (clip && hov ? { outline: { x: hov.x, y: hov.y, w: clip.w, h: clip.h }, label: 'Click to paste · Esc cancels', labelAt: hov } : hoverGhost()),
        hideHover: drag.current?.kind === 'pan' || s.tool === 'hand',
      });
      // Map + 3D: where the 3D camera stands and which way it looks.
      const cam = s.viewMode === 'split' ? view3d.camera(map.id) : null;
      if (cam) drawCameraMark(ctx, store.view, cam, bandAt(map, cam.z - EYE_HEIGHT) === map.floors.indexOf(level));
    };
    const request = () => {
      if (!raf.current) raf.current = requestAnimationFrame(draw);
    };
    redraw.current = request;
    const ro = new ResizeObserver(() => {
      store.canvasSize = { w: wrap.clientWidth, h: wrap.clientHeight };
      request();
    });
    ro.observe(wrap);
    store.canvasSize = { w: wrap.clientWidth, h: wrap.clientHeight };
    const offs = [store.subscribe(request), hoverStore.subscribe(request), textures.onChange(request), clipboard.subscribe(request), view3d.subscribe(request)];
    request();
    return () => {
      ro.disconnect();
      offs.forEach((f) => f());
      cancelAnimationFrame(raf.current);
      raf.current = 0;
    };
  }, []);

  // Fit the view the first time each map is shown, at the canvas's real size
  // (the size effect above has already run).
  useEffect(() => {
    if (levelId && store.canvasSize.w > 0 && !store.getState().views[levelId]) store.fitView();
  }, [levelId]);

  // Wheel zoom needs a non-passive listener to stop the page scrolling.
  useEffect(() => {
    const canvas = canvasRef.current!;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = canvas.getBoundingClientRect();
      const delta = e.deltaMode === 1 ? e.deltaY * 30 : e.deltaY;
      store.zoomAt(Math.exp(-delta * 0.0016), e.clientX - r.left, e.clientY - r.top);
    };
    canvas.addEventListener('wheel', onWheel, { passive: false });
    return () => canvas.removeEventListener('wheel', onWheel);
  }, []);

  useEffect(() => setCursor(toolCursor(tool)), [tool]);

  // ------------------------------------------------------------ helpers
  const toMap = (e: { clientX: number; clientY: number }) => {
    const r = canvasRef.current!.getBoundingClientRect();
    const v = store.view;
    const mx = (e.clientX - r.left - v.x) / v.zoom;
    const my = (e.clientY - r.top - v.y) / v.zoom;
    return { mx, my, cell: { x: Math.floor(mx), y: Math.floor(my) } };
  };

  function hoverGhost(): Ghost | null {
    const h = hoverStore.get();
    const s = store.getState();
    if (!h || drag.current) return null;
    if (['wall', 'floor', 'ceiling', 'erase'].includes(s.tool) && s.brush.size > 1) return { cells: brushFootprint(h, s.brush.size) };
    return null;
  }

  const setPreview = (level: Floor | null, ghost: Ghost | null) => {
    preview.current = { level, ghost };
    redraw.current();
  };

  function updateShapePreview(d: Extract<Drag, { kind: 'shape' }>) {
    const level = store.floor!;
    if (d.tool === 'select') {
      setPreview(null, { outline: normRect(d.start, d.cur) });
      return;
    }
    if (!inMap(level, d.start) || !inMap(level, d.cur)) {
      setPreview(null, { outline: d.tool === 'room' ? normRect(d.start, d.cur) : undefined, label: OUTSIDE_LABEL, labelAt: d.cur, tone: 'invalid' });
      return;
    }
    if (d.tool === 'room') {
      const r = normRect(d.start, d.cur);
      const ok = r.w >= MIN_ROOM_SIZE && r.h >= MIN_ROOM_SIZE;
      setPreview(ok ? createRoom(level, r, roomOptions()) : null, {
        outline: r,
        label: ok ? `${r.w - 2} × ${r.h - 2} room` : 'Rooms need at least 3 × 3 cells',
        labelAt: d.cur,
        tone: ok ? 'normal' : 'invalid',
      });
      return;
    }
    if (d.tool === 'corridor') {
      const next = createCorridor(level, d.start, d.cur, corridorOptions());
      const len = Math.abs(d.cur.x - d.start.x) + Math.abs(d.cur.y - d.start.y) + 1;
      setPreview(next, { label: `Corridor · ${len} cells`, labelAt: d.cur });
      return;
    }
    // Stairs drawn by hand fit themselves: they meet a room at another height or the floor above where they end.
    const { opts, plan, label } = handStairs(d.start, d.cur);
    if (!plan || plan.needs) {
      setPreview(null, { outline: normRect(d.start, d.cur), label, labelAt: d.cur, tone: 'invalid' });
      return;
    }
    setPreview(createStairs(level, d.start, d.cur, opts), {
      cells: plan.cells,
      numbers: plan.cells.map((c) => ({ x: c.x, y: c.y, text: String(c.floorHeight) })),
      label,
      labelAt: d.cur,
    });
  }

  /**
   * Paint (or erase) the cells of a stroke. Erasing, a stair cell takes the whole staircase back to
   * plain floor first, like taking away the top thing, and those cells are spared for the rest of
   * the stroke: erasing them again (another stroke) makes empty space.
   */
  function strokePaint(d: Extract<Drag, { kind: 'paint' }>, pts: CellPos[]) {
    if (d.paint.mode !== 'erase') {
      store.strokeFloor((l) => paintCells(l, pts, d.paint));
      return;
    }
    const floor = store.floor!;
    const level = store.level!;
    const f = level.floors.indexOf(floor);
    const spared = (d.spared ??= new Set());
    const stairs: CellPos[] = [];
    const plain: CellPos[] = [];
    const below: CellPos[] = [];
    for (const p of pts) {
      if (!inMap(floor, p) || spared.has(p.y * floor.width + p.x)) continue;
      const run = findStairs(floor, p);
      // Over the opening that stairs from the floor below come up through: those stairs go first.
      const under = !run && cellAt(floor, p.x, p.y)?.floor === OPEN ? stairsAt(level, f, p).find((s) => s.floor === f - 1)?.run : undefined;
      if (run && !stairs.some((q) => run.cells.includes(q.y * floor.width + q.x))) {
        stairs.push(p);
        for (const i of run.cells) spared.add(i);
      } else if (under) {
        below.push(p);
        for (const i of under.cells) spared.add(i);
      } else if (!run) plain.push(p);
    }
    if (!stairs.length && !plain.length && !below.length) return;
    const id = floor.id;
    store.strokeLevel((l) =>
      eraseWithStairs(
        l,
        l.floors.findIndex((x) => x.id === id),
        stairs,
        plain,
        below,
      ),
    );
  }

  // Dragging a texture or an object from a list onto the map lands on the drop: the API waits meanwhile
  // too. Letting go anywhere, or the map closing, always ends the hold, so it can never stay stuck. The
  // browser does not always say the button was let go (Alt+Tab or a system dialog while it is held): the
  // window losing focus or being hidden, a release anywhere off the map, or the mouse moving with no
  // button held ends the owner's gesture too (what was painted stays; a room not let go is not built).
  useEffect(() => {
    const on = () => store.holdPointer(true);
    const off = () => store.holdPointer(!!drag.current);
    const up = (e: PointerEvent) => {
      if (drag.current && e.target !== canvasRef.current) dropGesture.current();
      else off();
    };
    const away = () => dropGesture.current();
    const hidden = () => document.hidden && dropGesture.current();
    document.addEventListener('dragstart', on);
    document.addEventListener('dragend', off);
    document.addEventListener('drop', off);
    window.addEventListener('pointerup', up);
    window.addEventListener('blur', away);
    document.addEventListener('visibilitychange', hidden);
    return () => {
      document.removeEventListener('dragstart', on);
      document.removeEventListener('dragend', off);
      document.removeEventListener('drop', off);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('blur', away);
      document.removeEventListener('visibilitychange', hidden);
      store.holdPointer(false);
    };
  }, []);

  // The right-click menu acts on what is selected: while it is open, nothing else may change that (a script waits).
  useEffect(() => {
    store.holdPointer(!!menu, 'menu');
    return () => store.holdPointer(false, 'menu');
  }, [menu]);

  // ------------------------------------------------------------ touch gestures
  const touches = useRef(new Map<number, { x: number; y: number; sx: number; sy: number }>());
  const longPress = useRef<{ timer: ReturnType<typeof setTimeout>; id: number } | null>(null);

  const clearLongPress = () => {
    if (longPress.current) clearTimeout(longPress.current.timer);
    longPress.current = null;
  };

  /** Drop whatever the first finger had started (paint, shape, move). */
  const abandonDrag = () => {
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    if (d.kind === 'paint' || d.kind === 'thing' || d.kind === 'start') store.cancelStroke();
    if (d.kind === 'shape') setPreview(null, null);
  };

  const pinchInfo = () => {
    const [a, b] = [...touches.current.values()];
    const r = canvasRef.current!.getBoundingClientRect();
    return { dist: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)), cx: (a.x + b.x) / 2 - r.left, cy: (a.y + b.y) / 2 - r.top };
  };

  /** Returns true when the touch was taken over by a gesture. */
  const touchDown = (e: React.PointerEvent<HTMLCanvasElement>): boolean => {
    touches.current.set(e.pointerId, { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY });
    canvasRef.current!.setPointerCapture(e.pointerId);
    if (touches.current.size === 2) {
      clearLongPress();
      abandonDrag();
      const p = pinchInfo();
      const v = store.view;
      drag.current = { kind: 'pinch', dist: p.dist, mx: (p.cx - v.x) / v.zoom, my: (p.cy - v.y) / v.zoom, zoom: v.zoom };
      return true;
    }
    if (touches.current.size > 2) return true;
    clearLongPress();
    const at = { x: e.clientX, y: e.clientY };
    longPress.current = {
      id: e.pointerId,
      timer: setTimeout(() => {
        longPress.current = null;
        const level = store.floor;
        if (!level || touches.current.size !== 1) return;
        abandonDrag();
        const { mx, my, cell } = toMap({ clientX: at.x, clientY: at.y });
        setMenu({ x: at.x, y: at.y, items: contextItems(level, cell, mx, my) });
        navigator.vibrate?.(15);
      }, LONG_PRESS_MS),
    };
    return false;
  };

  /** Returns true when the move belonged to a gesture. */
  const touchMove = (e: React.PointerEvent<HTMLCanvasElement>): boolean => {
    const t = touches.current.get(e.pointerId);
    if (!t) return false;
    t.x = e.clientX;
    t.y = e.clientY;
    if (longPress.current?.id === e.pointerId && Math.hypot(t.x - t.sx, t.y - t.sy) > 10) clearLongPress();
    const d = drag.current;
    if (d?.kind === 'pinch' && touches.current.size >= 2) {
      const p = pinchInfo();
      const zoom = Math.max(3, Math.min(96, d.zoom * (p.dist / d.dist)));
      store.setView({ zoom, x: p.cx - d.mx * zoom, y: p.cy - d.my * zoom });
      return true;
    }
    return touches.current.size > 1;
  };

  const touchUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    touches.current.delete(e.pointerId);
    if (longPress.current?.id === e.pointerId) clearLongPress();
    // Lifting one finger of a pinch ends it; the other finger does nothing more.
    const d = drag.current;
    if (d?.kind === 'pinch' || d?.kind === 'idle') drag.current = touches.current.size ? { kind: 'idle' } : null;
  };

  useEffect(() => clearLongPress, []);

  // ------------------------------------------------------------ pointer input
  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (menu) setMenu(null);
    const level = store.floor;
    if (!level) return;
    const canvas = canvasRef.current!;
    canvas.focus();
    if (e.pointerType === 'touch' && touchDown(e)) return;
    // "Pick doors" ends once its switch is not on this floor (deleted, undone, or another floor shown),
    // rather than taking every click on the map.
    const linking = store.getState().linking;
    if (linking && !level.things.some((t) => t.id === linking)) store.setLinking(null);
    const s = store.getState();
    // Move the view: the middle button or Space + drag at any time; the Grab tool
    // unless a switch or a story window is waiting for a click on the map.
    if (e.button === 1 || (e.button === 0 && (keyState.space || (s.tool === 'hand' && !s.linking && !s.picking)))) {
      const v = store.view;
      drag.current = { kind: 'pan', sx: e.clientX, sy: e.clientY, vx: v.x, vy: v.y };
      canvas.setPointerCapture(e.pointerId);
      setCursor('grabbing');
      e.preventDefault();
      return;
    }
    // Right-click erase (switched on in the bar under the map): hold the right button and drag to erase
    // cells with the brush size. Shift + right-click still opens the menu.
    if (e.button === 2 && s.settings.rightErase && !e.shiftKey && !clipboard.pasting && !s.linking && !s.picking) {
      canvas.setPointerCapture(e.pointerId);
      const { cell } = toMap(e);
      const d: Drag = { kind: 'paint', last: cell, paint: { mode: 'erase' } };
      store.beginStroke('Erase');
      strokePaint(d, brushFootprint(cell, s.brush.size));
      drag.current = d;
      e.preventDefault();
      return;
    }
    if (e.button !== 0) return;
    canvas.setPointerCapture(e.pointerId);
    const { mx, my, cell } = toMap(e);
    // The 3D view's "Jump to map spot" goes here.
    if (inMap(level, cell) && s.levelId) view3d.noteClick(s.levelId, level.id, cell);
    if (clipboard.pasting) {
      commands.pasteAt(cell);
      return;
    }
    if (s.linking) {
      // Picking doors for a switch: a click links or unlinks the door there.
      commands.toggleLink(s.linking, cell);
      return;
    }
    if (s.picking) {
      // A story window asked for a place, an object or an area on the map.
      const base = { floorId: level.id, x: cell.x, y: cell.y, fx: mx, fy: my, w: 1, h: 1, thing: null };
      if (s.picking.kind === 'cell') {
        if (cell.x < 0 || cell.y < 0 || cell.x >= level.width || cell.y >= level.height) return;
        store.finishPick(base);
      } else if (s.picking.kind === 'thing') {
        const t = thingAt(level, mx, my);
        if (t) store.finishPick({ ...base, thing: t });
        else store.log('info', 'Click right on an object or enemy.', true);
      } else {
        const d: Drag = { kind: 'shape', tool: 'select', start: cell, cur: cell, add: false };
        drag.current = d;
        updateShapePreview(d);
      }
      return;
    }
    const paint = paintFor(s.tool);
    if (paint) {
      const d: Drag = { kind: 'paint', last: cell, paint };
      store.beginStroke(PAINT_LABEL[s.tool]);
      strokePaint(d, brushFootprint(cell, s.brush.size));
      drag.current = d;
      return;
    }
    switch (s.tool) {
      case 'room':
      case 'corridor':
      case 'stairs': {
        const d: Drag = { kind: 'shape', tool: s.tool, start: cell, cur: cell, add: false };
        drag.current = d;
        updateShapePreview(d);
        return;
      }
      case 'select': {
        const t = thingAt(level, mx, my);
        if (t) {
          store.setSelection({ things: [t.id] });
          store.beginStroke('Move object');
          drag.current = { kind: 'thing', id: t.id, moved: false };
          return;
        }
        const d: Drag = { kind: 'shape', tool: 'select', start: cell, cur: cell, add: e.shiftKey || e.ctrlKey };
        drag.current = d;
        updateShapePreview(d);
        return;
      }
      case 'fill':
        if (!commands.fill(cell)) store.log('info', fillHint(level, cell, s.options.fillLayer), true);
        return;
      case 'door': {
        const c = cellAt(level, cell.x, cell.y);
        // On a door that is already there: give it the chosen key and texture, and show it in Properties.
        commands.door(cell, { hand: true });
        if (c?.door) {
          store.setSelection({ cells: [cell.y * level.width + cell.x] });
          store.focusProperties();
        }
        return;
      }
      case 'window':
        commands.window(cell);
        return;
      case 'start':
        if (!inMap(level, cell)) {
          store.log('info', "That's outside the map. Click inside a room for the player start.", true);
          return;
        }
        store.beginStroke('Place player start');
        store.strokeLevel((l) => setMapPlayerStart(l, store.floor!.id, cell));
        drag.current = { kind: 'start', at: cell };
        return;
      case 'exit': {
        // On an exit already there: select it, and a drag moves it. Elsewhere: put a level exit down.
        const t = thingAt(level, mx, my);
        if (t?.type === 'exit') {
          store.setSelection({ things: [t.id] });
          store.beginStroke('Move object');
          drag.current = { kind: 'thing', id: t.id, moved: false };
          return;
        }
        commands.placeThing(cell, 'exit', { hand: true });
        return;
      }
      case 'thing': {
        const type = s.brush.thing;
        // A switch goes on the wall nearest the click.
        const fx = mx - cell.x - 0.5;
        const fy = my - cell.y - 0.5;
        const toward = Math.abs(fx) > Math.abs(fy) ? (fx > 0 ? 0 : 180) : fy > 0 ? 90 : 270;
        commands.placeThing(cell, type, {
          toward: isWallThing(type) ? toward : undefined,
          props: type === 'decoration' && s.brush.art ? decorationProps(s.brush.art) : undefined,
          hand: true,
        });
        return;
      }
      case 'pick':
        commands.pick(cell);
        return;
    }
  };

  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const level = store.floor;
    if (!level) return;
    if (e.pointerType === 'touch' && touchMove(e)) return;
    const { mx, my, cell } = toMap(e);
    hoverStore.set(cell);
    // The mouse moves with no button held: its release was never reported. Moving draws nothing.
    if (drag.current && e.pointerType === 'mouse' && e.buttons === 0) dropGesture.current();
    const d = drag.current;
    if (!d) return;
    switch (d.kind) {
      case 'pan':
        store.setView({ ...store.view, x: d.vx + e.clientX - d.sx, y: d.vy + e.clientY - d.sy });
        return;
      case 'paint': {
        if (cell.x === d.last.x && cell.y === d.last.y) return;
        const size = store.getState().brush.size;
        strokePaint(
          d,
          lineCells(d.last, cell).flatMap((p) => brushFootprint(p, size)),
        );
        d.last = cell;
        return;
      }
      case 'shape':
        if (cell.x === d.cur.x && cell.y === d.cur.y) return;
        d.cur = cell;
        updateShapePreview(d);
        return;
      case 'thing': {
        const x = e.altKey ? Math.round(mx * 4) / 4 : Math.floor(mx) + 0.5;
        const y = e.altKey ? Math.round(my * 4) / 4 : Math.floor(my) + 0.5;
        if (x < 0 || y < 0 || x >= level.width || y >= level.height) return;
        // Only where the Place Object tool could put it: not into a wall, a window or empty space (an enemy not into a doorway).
        if (placeRefusal(cellAt(level, Math.floor(x), Math.floor(y)), level.things.find((t) => t.id === d.id)?.type)) return;
        d.moved = true;
        store.strokeFloor((l) => updateThing(l, d.id, { x, y }));
        return;
      }
      case 'start': {
        const ps = playerStart(level);
        if (!ps) return;
        const dx = mx - ps.x;
        const dy = my - ps.y;
        if (dx * dx + dy * dy < 0.5 * 0.5) return;
        const angle = snap45((Math.atan2(dy, dx) * 180) / Math.PI);
        if (angle !== ps.angle) store.strokeFloor((l) => updateThing(l, ps.id, { angle }));
        return;
      }
    }
  };

  dropGesture.current = () => {
    const d = drag.current;
    if (d && d.kind !== 'pinch' && d.kind !== 'idle') finishDrag(null);
    store.holdPointer(!!drag.current);
  };

  const finishDrag = (e: React.PointerEvent<HTMLCanvasElement> | null) => {
    if (!e) {
      touches.current.clear();
      clearLongPress();
    } else if (e.pointerType === 'touch') {
      const kind = drag.current?.kind;
      const gesture = kind === 'pinch' || kind === 'idle' || touches.current.size > 1;
      touchUp(e);
      if (gesture) return;
    }
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    if (d.kind === 'pinch' || d.kind === 'idle') return;
    if (d.kind === 'pan') {
      setCursor(toolCursor(store.getState().tool));
      return;
    }
    if (d.kind === 'paint' || d.kind === 'thing' || d.kind === 'start') {
      store.endStroke();
      return;
    }
    setPreview(null, null);
    if (!e) return; // cancelled
    const floor = store.floor;
    if (d.tool !== 'select' && floor && (!inMap(floor, d.start) || !inMap(floor, d.cur))) {
      store.log('info', 'Nothing was built: the drag went outside the map. Start and finish inside the map.', true);
      return;
    }
    if (d.tool === 'select') {
      const level = store.floor!;
      const r = normRect(d.start, d.cur);
      if (store.getState().picking?.kind === 'area') {
        const x = Math.max(0, r.x);
        const y = Math.max(0, r.y);
        const w = Math.min(level.width, r.x + r.w) - x;
        const h = Math.min(level.height, r.y + r.h) - y;
        if (w > 0 && h > 0) store.finishPick({ floorId: level.id, x, y, fx: x + w / 2, fy: y + h / 2, w, h, thing: null });
        return;
      }
      // A click (no drag) on stairs selects the whole staircase.
      if (!d.add && r.w === 1 && r.h === 1 && commands.selectStairs(d.start)) return;
      const cells: number[] = [];
      for (let y = Math.max(0, r.y); y < Math.min(level.height, r.y + r.h); y++)
        for (let x = Math.max(0, r.x); x < Math.min(level.width, r.x + r.w); x++) cells.push(y * level.width + x);
      const prev = store.getState().selection.cells;
      if (d.add) {
        const set = new Set(prev);
        const allIn = cells.every((i) => set.has(i));
        for (const i of cells) allIn ? set.delete(i) : set.add(i);
        store.setSelection({ cells: [...set].sort((a, b) => a - b) });
      } else store.setSelection({ cells });
      return;
    }
    if (d.tool === 'room') {
      const r = normRect(d.start, d.cur);
      if (r.w < MIN_ROOM_SIZE || r.h < MIN_ROOM_SIZE) {
        store.log('info', 'Rooms need at least 3 × 3 cells, walls included. Drag a bigger rectangle.', true);
        return;
      }
      commands.room(r, { hand: true });
    } else if (d.tool === 'corridor') commands.corridor(d.start, d.cur, { hand: true });
    else commands.stairs(d.start, d.cur, { hand: true });
  };

  const onDoubleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const level = store.floor;
    if (!level || store.getState().tool !== 'select') return;
    const { mx, my, cell } = toMap(e);
    const t = thingAt(level, mx, my);
    if (t && !e.shiftKey) store.setSelection({ things: [t.id] });
    // On stairs: the whole staircase. Shift+double-click adds the room to what is selected, so several rooms can be restyled at once.
    else if (!commands.selectStairs(cell, e.shiftKey)) commands.selectRoom(cell, e.shiftKey);
    store.focusProperties();
  };

  const onContextMenu = (e: React.MouseEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const level = store.floor;
    if (!level || drag.current) return;
    // With right-click erase on, the right button erases; Shift + right-click opens the menu.
    if (store.getState().settings.rightErase && !e.shiftKey) return;
    const { mx, my, cell } = toMap(e);
    setMenu({ x: e.clientX, y: e.clientY, items: contextItems(level, cell, mx, my) });
  };

  // ------------------------------------------------------------ texture drag and drop
  const dropTarget = (e: React.DragEvent): { cell: CellPos; use: string; id: string } | null => {
    const raw = e.dataTransfer.types.includes(TEXTURE_DRAG_TYPE) ? currentDrag : null;
    if (!raw) return null;
    return { cell: toMap(e).cell, ...raw };
  };

  const onDragOver = (e: React.DragEvent) => {
    const t = dropTarget(e);
    if (!t) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    const level = store.floor!;
    hoverStore.set(t.cell);
    if (t.use === 'thing') {
      const c = cellAt(level, t.cell.x, t.cell.y);
      const ok = c?.kind === 'floor' && c.floor !== OPEN;
      dropGhost.current = ok
        ? { cells: [t.cell], label: `Place ${thingInfo(t.id as ThingType).name.toLowerCase()}`, labelAt: t.cell }
        : { label: 'Drop on open floor', labelAt: t.cell, tone: 'invalid' };
      redraw.current();
      return;
    }
    const cells = dropRegion(level, t.cell, t.use);
    dropGhost.current = cells.length
      ? { cells: indicesToPositions(level, cells), label: dropLabel(t.use), labelAt: t.cell }
      : { label: 'Drop on a room, wall or empty area', labelAt: t.cell, tone: 'invalid' };
    redraw.current();
  };

  const onDragLeave = () => {
    dropGhost.current = null;
    redraw.current();
  };

  const onDrop = (e: React.DragEvent) => {
    // The drop is the owner's own change: the hold that kept the API off during the drag ends first.
    store.holdPointer(false);
    const t = dropTarget(e);
    dropGhost.current = null;
    if (!t) return;
    e.preventDefault();
    if (t.use === 'thing') {
      // The dropped object also becomes the one the Place Object tool puts down.
      store.setBrush({ thing: t.id as Exclude<ThingType, 'player_start'> });
      commands.placeThing(t.cell, t.id as Exclude<ThingType, 'player_start'>, { hand: true });
    } else commands.dropTexture(t.cell, t.use as 'wall' | 'floor' | 'ceiling', t.id, { hand: true });
  };

  return (
    <>
      <div className="map-wrap" ref={wrapRef}>
        <canvas
          ref={canvasRef}
          id="map-canvas"
          className="map-canvas"
          data-testid="map-canvas"
          tabIndex={0}
          style={{ cursor }}
          onPointerDown={(e) => {
            onPointerDown(e);
            // Any drag the owner starts here (room, corridor, select, move, pan…) holds the API off until it ends.
            store.holdPointer(!!drag.current);
          }}
          onPointerMove={onPointerMove}
          onPointerUp={(e) => {
            // Let go first: what the drag makes on release is the owner's own change, not one made while drawing.
            store.holdPointer(false);
            finishDrag(e);
            store.holdPointer(!!drag.current);
          }}
          onPointerCancel={() => {
            store.holdPointer(false);
            finishDrag(null);
            store.holdPointer(!!drag.current);
          }}
          onLostPointerCapture={(e) => {
            // A mouse or pen that lost the map without a release (touch gestures end on their own).
            if (e.pointerType !== 'touch' && drag.current) dropGesture.current();
          }}
          onPointerLeave={() => !drag.current && hoverStore.set(null)}
          onDoubleClick={onDoubleClick}
          onContextMenu={onContextMenu}
          onDragOver={onDragOver}
          onDragLeave={onDragLeave}
          onDrop={onDrop}
        />
        {menu && <ContextMenu x={menu.x} y={menu.y} items={menu.items} onClose={() => setMenu(null)} />}
        <LinkBanner />
        <PickBanner />
      </div>
      <MapScrollbars viewport={wrapRef} />
    </>
  );
}

function toolCursor(tool: string): string {
  const cursors: Record<string, string> = { select: 'default', hand: 'grab', pick: 'copy', start: 'crosshair' };
  return cursors[tool] ?? 'crosshair';
}

/** Shown while picking the doors a switch or button works. */
function LinkBanner() {
  const linking = useEditor((s) => s.linking);
  const thing = useEditor((s) => (s.linking ? store.floor?.things.find((t) => t.id === s.linking) : null));
  if (!linking || !thing) return null;
  const name = thingInfo(thing.type).name.toLowerCase();
  const n = thing.links?.length ?? 0;
  return (
    <div className="map-banner" data-testid="link-banner">
      <span>
        Click doors to link them to this {name}. Click a linked door again to unlink it. <b>{n}</b> linked.
      </span>
      <button className="btn btn-primary" data-testid="link-done" onClick={() => store.setLinking(null)}>
        Done
      </button>
    </div>
  );
}

/** Shown while a story window waits for a click on the map. */
function PickBanner() {
  const picking = useEditor((s) => s.picking);
  if (!picking) return null;
  return (
    <div className="map-banner pick" data-testid="pick-banner">
      <span>{picking.prompt} You can switch floors first.</span>
      <button className="btn" data-testid="pick-cancel" onClick={() => store.finishPick(null)}>
        Cancel
      </button>
    </div>
  );
}

/** Set by the library when a texture drag starts (dataTransfer data is unreadable during dragover). */
let currentDrag: { use: string; id: string } | null = null;
export function setTextureDrag(d: { use: string; id: string } | null): void {
  currentDrag = d;
}

/** The cells a dropped texture paints: the walls, floor or ceiling of the one room under it (or an enclosed empty area). */
function dropRegion(level: Floor, cell: CellPos, use: string): number[] {
  const c = cellAt(level, cell.x, cell.y);
  if (!c) return [];
  if (use === 'wall') return roomWalls(level, cell);
  if (use === 'floor' && c.kind === 'empty') return floodRegion(level, cell, (n) => n.kind === 'empty');
  return roomArea(level, cell);
}

const inMap = (level: Floor, p: CellPos) => p.x >= 0 && p.y >= 0 && p.x < level.width && p.y < level.height;
const OUTSIDE_LABEL = 'Outside the map: let go inside it';

function dropLabel(use: string): string {
  return use === 'wall' ? 'Paint these walls' : use === 'floor' ? 'Paint this floor' : 'Paint this ceiling';
}

function fillHint(level: Floor, cell: CellPos, layer: string): string {
  const c = cellAt(level, cell.x, cell.y);
  if (!c) return 'Click inside the map to fill.';
  if (layer === 'wall') return 'Wall fill repaints walls: click on a wall.';
  if (layer === 'ceiling') return 'Ceiling fill works on floor cells: click inside a room.';
  return c.kind === 'wall' ? 'Floor fill works on floors and empty space, not walls.' : 'Nothing to change here.';
}

function contextItems(level: Floor, cell: CellPos, mx: number, my: number): MenuItem[] {
  const s = store.getState();
  const items: MenuItem[] = [];
  const t = thingAt(level, mx, my);
  if (t) {
    const name = thingInfo(t.type).name.toLowerCase();
    items.push({ label: `Select ${name}`, action: () => store.setSelection({ things: [t.id] }) });
    if (t.type === 'player_start')
      items.push(
        { label: 'Turn left 45°', action: () => commands.setThingAngle(t.id, t.angle - 45) },
        { label: 'Turn right 45°', action: () => commands.setThingAngle(t.id, t.angle + 45) },
      );
    items.push({ label: `Delete ${name}`, danger: true, action: () => commands.deleteThing(t.id) }, { separator: true });
  }
  const c = cellAt(level, cell.x, cell.y);
  if (!c) return items.length ? items : [{ label: 'Outside the map', disabled: true }];
  // Stairs here, on this floor or coming up from the floor below: take them away (back to plain floor).
  const map = store.level;
  const f = map ? map.floors.indexOf(level) : -1;
  const stairs = map && f >= 0 ? stairsAt(map, f, cell) : [];
  if (stairs.length) {
    for (const { floor: g, run } of stairs) {
      const label = g === f ? `Remove stairs${stairs.length > 1 ? ' (this floor)' : ''}` : `Remove stairs (from ${map!.floors[g].name})`;
      items.push({ label, action: () => commands.removeStairs(cell, g) });
      if (g === f && !stairsJoin(map!, f, run)) items.push({ label: 'Turn stairs around', action: () => commands.turnStairs(cell) });
    }
    items.push({ separator: true });
  }
  const idx = cell.y * level.width + cell.x;
  const inSel = s.selection.cells.includes(idx) && s.selection.cells.length > 1;
  // Commands apply to the selection when right-clicking inside it, otherwise to this cell.
  const target = () => {
    if (!inSel) store.setSelection({ cells: [idx] });
  };
  const what = inSel ? `${s.selection.cells.length} selected cells` : 'this cell';
  if (inSel || s.selection.things.length)
    items.push(
      { label: 'Copy', shortcut: 'Ctrl+C', action: () => commands.copySelection() },
      { label: 'Cut', shortcut: 'Ctrl+X', action: () => commands.cutSelection() },
    );
  if (clipboard.get()) items.push({ label: 'Paste here', shortcut: 'Ctrl+V', action: () => commands.pasteAt(cell) });
  if (inSel || s.selection.things.length || clipboard.get()) items.push({ separator: true });
  if (c.kind === 'floor' && !inSel) items.push({ label: 'Select this room', shortcut: 'Dbl-click', action: () => commands.selectRoom(cell) });
  if (c.kind === 'floor' && !inSel && s.selection.cells.length)
    items.push({ label: 'Add this room to the selection', shortcut: 'Shift+Dbl-click', action: () => commands.selectRoom(cell, true) });
  items.push(
    { label: `Make wall (${what})`, action: () => (target(), commands.paintSelection('wall')) },
    { label: `Make floor (${what})`, action: () => (target(), commands.paintSelection('floor')) },
  );
  if (c.kind === 'floor') {
    items.push(
      { separator: true },
      { label: 'Raise floor one step', shortcut: 'PgUp', action: () => (target(), commands.shiftSelectionFloors(1)) },
      { label: 'Lower floor one step', shortcut: 'PgDn', action: () => (target(), commands.shiftSelectionFloors(-1)) },
    );
    // The room's look: the selected rooms, or this cell's room.
    const rooms = () => {
      if (!inSel) commands.selectRoom(cell);
    };
    const which = inSel ? 'the selected rooms' : 'this room';
    items.push(
      { label: `Restyle ${which}…`, action: () => (rooms(), store.openDialog({ kind: 'restyle-rooms' })) },
      { label: `Reset ${which} to default textures`, action: () => (rooms(), commands.resetRoomTextures()) },
    );
  }
  items.push({ separator: true });
  if (c.door) items.push({ label: 'Remove door', action: () => commands.removeDoor(cell) });
  else items.push({ label: 'Put a door here', action: () => commands.door(cell, { hand: true }) });
  if (c.kind === 'floor') items.push({ label: 'Put player start here', action: () => commands.playerStart(cell) });
  if (c.kind === 'floor' && c.floor !== OPEN) {
    const pick = thingInfo(s.brush.thing);
    const props = s.brush.thing === 'decoration' && s.brush.art ? decorationProps(s.brush.art) : undefined;
    items.push({ label: `Put ${pick.name.toLowerCase()} here`, shortcut: 'O', action: () => commands.placeThing(cell, undefined, { props, hand: true }) });
  }
  if (c.kind !== 'empty') items.push({ label: 'Pick textures from here', shortcut: 'I', action: () => commands.pick(cell) });
  items.push({ separator: true }, { label: `Erase ${what}`, danger: true, shortcut: 'Del', action: () => (target(), commands.eraseSelection()) });
  return items;
}
