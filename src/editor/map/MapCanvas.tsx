/**
 * The map workspace: draws the current map and turns mouse input into tool
 * actions. Drawing happens on requestAnimationFrame whenever the store,
 * the hover cell or a texture changes.
 */
import { clipboard } from '../clipboard';
import { useOrderStatus } from '../checkpointOrder';
import { CheckpointOrderNote } from '../components/CheckpointPanel';
import { pasteArea } from '../../project/clip';
import { decorationProps } from '../../assets/builtin';
import { useEffect, useRef, useState } from 'react';
import { brushFootprint, cellAt, roomArea, roomWalls, floodRegion, thingAt, indicesToPositions } from '../../project/ops';
import { OPEN, type CellPos, type Floor, type ThingType } from '../../project/types';
import { thingInfo } from '../../project/things';
import { commands, selectedStep, wayToolSpot } from '../commands';
import { stairsAt, stairsJoin } from '../../project/stairs';
import { hoverStore } from '../hover';
import { keyState } from '../keys';
import { problemCells } from '../problems';
import { onSpawnMarks } from '../spawnMarks';
import { store, useEditor } from '../store';
import { MapScrollbars } from './MapScrollbars';
import { drawMap, type Ghost } from './render';
import { textureCache } from './textureCache';
import { ContextMenu, type MenuItem } from '../components/ContextMenu';
import { bandAt } from '../../project/space';
import { EYE_HEIGHT } from '../../runtime/player';
import { drawCameraMark } from '../view3d/mapMark';
import { view3d } from '../view3d/state';
import { erasePeel, inMap, rightErases, ToolInput, type ToolKeys, type ToolPoint } from './toolInput';

/** Moving the view (the tools' own presses and drags are in ToolInput). */
type Drag =
  | { kind: 'pan'; sx: number; sy: number; vx: number; vy: number }
  /** Two fingers on a touch screen: zoom and move the view. */
  | { kind: 'pinch'; dist: number; mx: number; my: number; zoom: number }
  /** A pinch ended with one finger still down: ignore it until it lifts. */
  | { kind: 'idle' };

/** How long a finger must rest on the map to open the menu (like a right click). */
const LONG_PRESS_MS = 500;

export const TEXTURE_DRAG_TYPE = 'application/x-sfm-texture';

const keysOf = (e: { shiftKey: boolean; ctrlKey: boolean; altKey: boolean }): ToolKeys => ({ shift: e.shiftKey, ctrl: e.ctrlKey, alt: e.altKey });

export function MapCanvas() {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drag = useRef<Drag | null>(null);
  /** The tools' presses, strokes and drags (shared with the 3D view's Build mode). */
  const tools = useRef<ToolInput | null>(null);
  tools.current ??= new ToolInput((level, ghost) => {
    preview.current = { level, ghost };
    redraw.current();
  });
  /** A gesture is under way: moving the view, or a tool's. */
  const busy = () => !!drag.current || !!tools.current?.active;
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
    // Map + 3D coming up or going (owner, 2026-12-10): the map pane changes width; the map stays centred where it was
    // (before, it kept its left edge, so half of it went under the 3D view). Other resizes behave as before.
    let modeSeen = store.getState().viewMode;
    const ro = new ResizeObserver(() => {
      const was = store.canvasSize;
      const now = { w: wrap.clientWidth, h: wrap.clientHeight };
      store.canvasSize = now;
      const mode = store.getState().viewMode;
      if (mode !== modeSeen && was.w > 0 && now.w > 0 && (was.w !== now.w || was.h !== now.h)) {
        const v = store.view;
        store.setView({ ...v, x: v.x + (now.w - was.w) / 2, y: v.y + (now.h - was.h) / 2 });
      }
      modeSeen = mode;
      request();
    });
    ro.observe(wrap);
    {
      // Back from the 3D view (the map pane was gone) at another size: the map stays centred where it was.
      const was = store.canvasSize;
      const now = { w: wrap.clientWidth, h: wrap.clientHeight };
      if (was.w > 0 && now.w > 0 && (was.w !== now.w || was.h !== now.h) && store.level && store.getState().views[store.level.id]) {
        const v = store.view;
        store.setView({ ...v, x: v.x + (now.w - was.w) / 2, y: v.y + (now.h - was.h) / 2 });
      }
      store.canvasSize = now;
    }
    // SPWN-ED: the spawn check's rings (spawnMarks.ts) redraw the map when they change.
    const offs = [store.subscribe(request), hoverStore.subscribe(request), textures.onChange(request), clipboard.subscribe(request), view3d.subscribe(request), onSpawnMarks(request)];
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
  /** The spot under the pointer, for the tools: on the floor being edited. */
  const pointOf = (e: { clientX: number; clientY: number }): ToolPoint => ({ floorId: store.floor!.id, ...toMap(e) });

  function hoverGhost(): Ghost | null {
    const h = hoverStore.get();
    const s = store.getState();
    // The Eraser says what a click takes from the cell under the pointer, as in the 3D view (map/peel.ts);
    // the last layer, bare floor to solid empty space, in red. Tests read it from data-does.
    const peel = h && !busy() && s.tool === 'erase' ? erasePeel(h) : null;
    // ARCH-4: the Door and Window tools say what a click would do there, or why not (red), as the 3D view does.
    const way = h && !busy() && (s.tool === 'door' || s.tool === 'window') && store.floor && inMap(store.floor, h) ? wayToolSpot(s.tool, store.floor, h) : null;
    const canvas = canvasRef.current;
    if (peel) canvas?.setAttribute('data-does', peel.text);
    else if (way) canvas?.setAttribute('data-does', way.text);
    else canvas?.removeAttribute('data-does');
    if (!h || busy()) return null;
    if (way) return { cells: way.cells, label: way.text, labelAt: h, tone: way.ok ? 'normal' : 'invalid' };
    const cells = s.brush.size > 1 ? brushFootprint(h, s.brush.size) : null;
    if (peel) {
      const w = store.floor!.width;
      const lot = peel.cells?.map((i) => ({ x: i % w, y: Math.floor(i / w) }));
      return { cells: lot ?? cells ?? [h], label: peel.text, labelAt: h, tone: peel.kind === 'floor' ? 'invalid' : 'normal' };
    }
    if (['wall', 'floor', 'ceiling', 'erase'].includes(s.tool) && cells) return { cells };
    return null;
  }


  // Dragging a texture or an object from a list onto the map lands on the drop: the API waits meanwhile
  // too. Letting go anywhere, or the map closing, always ends the hold, so it can never stay stuck. The
  // browser does not always say the button was let go (Alt+Tab or a system dialog while it is held): the
  // window losing focus or being hidden, a release anywhere off the map, or the mouse moving with no
  // button held ends the owner's gesture too (what was painted stays; a room not let go is not built).
  useEffect(() => {
    const on = () => store.holdPointer(true);
    const off = () => store.holdPointer(busy());
    const up = (e: PointerEvent) => {
      if (busy() && e.target !== canvasRef.current) dropGesture.current();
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
    drag.current = null;
    tools.current!.abandon();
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
    if (e.button === 2 && rightErases(keysOf(e))) {
      canvas.setPointerCapture(e.pointerId);
      tools.current!.press(pointOf(e), 2, keysOf(e));
      e.preventDefault();
      return;
    }
    if (e.button !== 0) return;
    canvas.setPointerCapture(e.pointerId);
    const p = pointOf(e);
    // The 3D view's "Jump to map spot" goes here.
    if (inMap(level, p.cell) && s.levelId) view3d.noteClick(s.levelId, level.id, p.cell);
    tools.current!.press(p, 0, keysOf(e));
  };

  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const level = store.floor;
    if (!level) return;
    if (e.pointerType === 'touch' && touchMove(e)) return;
    const { mx, my, cell } = toMap(e);
    hoverStore.set(cell);
    // The mouse moves with no button held: its release was never reported. Moving draws nothing.
    if (busy() && e.pointerType === 'mouse' && e.buttons === 0) dropGesture.current();
    const d = drag.current;
    if (d?.kind === 'pan') {
      store.setView({ ...store.view, x: d.vx + e.clientX - d.sx, y: d.vy + e.clientY - d.sy });
      return;
    }
    if (tools.current!.active) tools.current!.move({ floorId: level.id, mx, my, cell }, keysOf(e));
  };

  dropGesture.current = () => {
    const d = drag.current;
    if ((d && d.kind !== 'pinch' && d.kind !== 'idle') || tools.current!.active) finishDrag(null);
    store.holdPointer(busy());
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
    if (d?.kind === 'pinch' || d?.kind === 'idle') return;
    if (d?.kind === 'pan') {
      setCursor(toolCursor(store.getState().tool));
      return;
    }
    // A tool's: what a stroke painted stays; a shape is made only when it was let go (not cancelled).
    tools.current!.release(!!e);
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
    if (!level || busy()) return;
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
            store.holdPointer(busy());
          }}
          onPointerMove={onPointerMove}
          onPointerUp={(e) => {
            // Let go first: what the drag makes on release is the owner's own change, not one made while drawing.
            store.holdPointer(false);
            finishDrag(e);
            store.holdPointer(busy());
          }}
          onPointerCancel={() => {
            store.holdPointer(false);
            finishDrag(null);
            store.holdPointer(busy());
          }}
          onLostPointerCapture={(e) => {
            // A mouse or pen that lost the map without a release (touch gestures end on their own).
            if (e.pointerType !== 'touch' && busy()) dropGesture.current();
          }}
          onPointerLeave={() => !busy() && hoverStore.set(null)}
          onDoubleClick={onDoubleClick}
          onContextMenu={onContextMenu}
          onDragOver={onDragOver}
          onDragLeave={onDragLeave}
          onDrop={onDrop}
        />
        {menu && <ContextMenu x={menu.x} y={menu.y} items={menu.items} onClose={() => setMenu(null)} />}
        <LinkBanner />
        <PickBanner />
        <CheckpointOrderBadge />
      </div>
      <MapScrollbars viewport={wrapRef} />
    </>
  );
}

function toolCursor(tool: string): string {
  const cursors: Record<string, string> = { select: 'default', hand: 'grab', pick: 'copy', start: 'crosshair' };
  return cursors[tool] ?? 'crosshair';
}

/** CKGEN (Block 7): while checkpoint numbers are being worked out, or can't be, the map says so (stale numbers never look right). */
function CheckpointOrderBadge() {
  const levelId = useEditor((s) => s.levelId);
  const st = useOrderStatus(levelId);
  if (!st || (st.state !== 'pending' && st.state !== 'stuck')) return null;
  return (
    <div className="map-cp-order" data-testid="map-cp-order">
      <CheckpointOrderNote compact />
    </div>
  );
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


function dropLabel(use: string): string {
  return use === 'wall' ? 'Paint these walls' : use === 'floor' ? 'Paint this floor' : 'Paint this ceiling';
}

/**
 * The right-click menu for a spot of a floor (the floor being edited): the map's, and the 3D view's (view3d/View3D.tsx).
 * `erase3d`: the 3D view's Erase, which deletes as the 3D view does (its words for this cell; run null: nothing to delete).
 */
export function contextItems(level: Floor, cell: CellPos, mx: number, my: number, erase3d?: { label: string; run: (() => void) | null }): MenuItem[] {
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
  // FXA: a door or window cell is part of no room, so no room items that would act on nothing ("Restyle 0 rooms"): a plain reason instead.
  const notRoom = c.kind === 'floor' && !inSel && (!!c.door || !!c.window);
  if (c.kind === 'floor' && !inSel && !notRoom) items.push({ label: 'Select this room', shortcut: 'Dbl-click', action: () => commands.selectRoom(cell) });
  if (c.kind === 'floor' && !inSel && !notRoom && s.selection.cells.length)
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
    if (notRoom)
      items.push({ label: `A ${c.door ? 'doorway' : 'window'} isn't part of a room. Right-click inside a room.`, disabled: true });
    else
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
  if (erase3d)
    items.push(
      { separator: true },
      erase3d.run
        ? { label: inSel ? `Delete ${what}` : erase3d.label, danger: true, shortcut: 'Del', action: () => (target(), erase3d.run!()) }
        : { label: erase3d.label, disabled: true },
    );
  else {
    // ARCH-5: a step the owner picked (a second click) stays one step; otherwise a stair here means the staircase.
    const stepPicked = s.selection.cells.includes(idx) && !!selectedStep(level, s.selection.cells);
    items.push({ separator: true }, { label: `Erase ${what}`, danger: true, shortcut: 'Del', action: () => (target(), commands.eraseSelection(false, !stepPicked)) });
  }
  return items;
}
