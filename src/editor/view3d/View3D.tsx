/**
 * The 3D view beside (or instead of) the map, and the switch between Map, Map + 3D and 3D.
 *
 * It shows the whole map as the game draws it, built again a moment after each change, and draws
 * only when something changed (the map, a picture, the camera): never in a loop. Turned off, or
 * while a playtest runs, it gives its graphics context back.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Box, Columns2, LocateFixed, Map as MapIcon, RotateCcw } from 'lucide-react';
import { isTextEntry } from '../shortcuts';
import { store, useEditor } from '../store';
import { textureCache } from '../map/textureCache';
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
import { Preview } from './preview';
import { cameraFor, resetCamera, view3d, view3dOwnsKey } from './state';

const MODES: { mode: ViewMode; label: string; tip: string; icon: ReactNode }[] = [
  { mode: 'map', label: 'Map', tip: 'Map: build on the map from above', icon: <MapIcon size={14} /> },
  { mode: 'split', label: 'Map + 3D', tip: 'Map + 3D: build on the map and see it in 3D beside it as you go', icon: <Columns2 size={14} /> },
  { mode: '3d', label: '3D', tip: 'See the map in 3D, full size. Fly round it to look (editing in 3D is coming)', icon: <Box size={14} /> },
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
  return level ? cameraFor(level) : null;
}

/** Reset view: back over the middle of the map, high up, looking down on it. */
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

export function View3D() {
  const playing = useEditor((s) => !!s.play);
  const mode = useEditor((s) => s.viewMode);
  return (
    <div className="view3d" data-testid="view3d">
      {playing ? (
        <div className="view3d-note" data-testid="view3d-resting">
          The 3D view rests while you play. It comes back when you return to the editor.
        </div>
      ) : (
        <Live3D />
      )}
      <div className="view3d-bar">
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
      </div>
      <div className="view3d-help" data-testid="view3d-help">
        Drag to look · WASD move · E/Space up · Q down · Shift fast · R reset
        {mode === '3d' ? ' · Editing in 3D is coming: build on the map for now.' : ''}
      </div>
    </div>
  );
}

/** The live picture: made when shown, let go when hidden. */
function Live3D() {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [failed, setFailed] = useState<string | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current!;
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
    let drag: { id: number; x: number; y: number } | null = null;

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
      preview.render(c);
    };
    const request = () => {
      if (!raf && !disposed) raf = requestAnimationFrame(frame);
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
      const next: BuiltFrom = { level: store.level, assets: store.getState().project?.assets ?? null, pictures };
      const need = rebuildNeed(built, next);
      if (need === 'none') return;
      if (need === 'now') {
        if (timer) clearTimeout(timer);
        build();
        return;
      }
      const now = performance.now();
      if (!timer) firstChange = now;
      lastChange = now;
      if (timer) clearTimeout(timer);
      // Only things moved (or the sky changed): quick, so soon. The walls changed: longer on a big map, whose build is slow.
      const wait = sameCells(built?.level ?? null, next.level) ? rebuildWait(0) : rebuildWait(preview.solidMs);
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
      }
      request();
    };
    const ro = new ResizeObserver(fit);
    ro.observe(wrap);
    fit();

    // Looking: drag (a mouse, a pen or one finger). Focus from a click lasts while the pointer stays over the view
    // (then W over the map picks the Window tool again); focus from the Tab key stays.
    let clickFocus = false;
    const down = (e: PointerEvent) => {
      canvas.focus({ preventScroll: true });
      clickFocus = true;
      if (e.pointerType === 'mouse' && e.button !== 0 && e.button !== 2) return;
      drag = { id: e.pointerId, x: e.clientX, y: e.clientY };
      try {
        canvas.setPointerCapture(e.pointerId);
      } catch {
        // The pointer is already gone (a very quick tap): looking still works while it is over the view.
      }
      e.preventDefault();
    };
    const move = (e: PointerEvent) => {
      if (!drag || drag.id !== e.pointerId) return;
      const dx = e.clientX - drag.x;
      const dy = e.clientY - drag.y;
      drag.x = e.clientX;
      drag.y = e.clientY;
      if (dx || dy) moveCamera((c) => lookBy(c, dx, dy));
    };
    const up = (e: PointerEvent) => {
      if (drag?.id === e.pointerId) drag = null;
    };
    const enter = () => (view3d.hovered = true);
    const leave = () => {
      view3d.hovered = false;
      if (clickFocus && !drag && document.activeElement === canvas) canvas.blur();
      clickFocus = false;
    };
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const dy = e.deltaMode === 1 ? e.deltaY * 33 : e.deltaY;
      moveCamera((c) => wheelStep(c, dy, e.shiftKey));
    };
    const noMenu = (e: Event) => e.preventDefault();
    // Flying: W A S D, E or Space up, Q down, R resets; while the pointer is over the view or it has focus (never while typing or with a window open).
    const held = new Set<string>();
    const fromHeld = () => {
      for (const k of ['forward', 'back', 'left', 'right', 'up', 'down'] as const) keys[k] = false;
      for (const key of held) keys[FLY_KEYS[key]] = true;
    };
    const keyDown = (e: KeyboardEvent) => {
      if (e.key === 'Shift') keys.fast = true;
      if (!view3dOwnsKey(e) || isTextEntry(e.target) || store.getState().dialog || store.getState().play) return;
      e.preventDefault();
      const key = e.key.toLowerCase();
      if (key === RESET_KEY) {
        if (!e.repeat) resetView();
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
      view3d.hovered = false;
      preview.dispose();
    };
  }, []);

  return (
    <div className="view3d-wrap" ref={wrapRef}>
      <canvas ref={canvasRef} className="view3d-canvas" data-testid="view3d-canvas" tabIndex={0} aria-label="3D view of the map" />
      {failed && (
        <div className="view3d-note" data-testid="view3d-failed">
          The 3D view cannot open here: {failed}
        </div>
      )}
    </div>
  );
}
