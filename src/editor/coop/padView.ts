/**
 * One player building with a controller in the editor's 3D view (Map + 3D, or 3D), alongside the mouse and keyboard:
 * the sticks fly and look, a crosshair in the middle aims, the buttons do Build mode's jobs (padBuildControls.ts).
 * The open 3D view starts it (View3D's Live3D, attachPadView); while the 3D view is not showing, a controller does
 * nothing in the editor. It waits while a window is open, during a playtest, while the controller box asks, and while
 * building together (that reads the controllers itself).
 */
import { useSyncExternalStore } from 'react';
import { loadPadSettings, padDown } from '../../player/gamepad';
import { pendingPad } from '../../player/padPrompt';
import { connectedPads, localSeats, stickDir } from '../../player/padSeats';
import { store } from '../store';
import type { ViewCamera } from '../view3d/camera';
import { drawing, endDrawing, setBuild, toggleBuild } from '../view3d/build';
import { view3d } from '../view3d/state';
import { crosshairJob, dragTo, history, stepItem, stepTool, type BuildView } from './jobs';
import { freshMemory, padCamera, padMoves, readBuildPad, readMenuPad, step, type BuildAction, type PadMemory } from './padBuild';
import { padCursorOn, setPadCursor } from './padCursorState';

/** The 3D view, as the controller drives it. */
export interface PadViewHost extends BuildView {
  canvas: HTMLCanvasElement;
  /** Move the camera (kept over the map). */
  setCamera(c: ViewCamera): void;
  /** The controller aims: what a click acts on is in the middle of the picture. Returns whether that changed. */
  centre(): boolean;
  /** Draw again. */
  request(): void;
  playFromHere(): void;
}

// ---------------------------------------------------------------- what the page shows (the crosshair, the menu)

export interface PadMenuItem {
  id: string;
  label: string;
  /** The controller's button for it. */
  keys?: string;
  run: () => void;
}

type Ui = { aiming: boolean; menu: { index: number; help: boolean } | null };
let ui: Ui = { aiming: false, menu: null };
let version = 0;
const listeners = new Set<() => void>();
function setUi(patch: Partial<Ui>): void {
  ui = { ...ui, ...patch };
  version++;
  for (const l of listeners) l();
}
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

/** The controller is the last thing used over the 3D view: the crosshair shows and aims. */
export const padAiming = (): boolean => ui.aiming;

export function usePadView(): Ui {
  useSyncExternalStore(subscribe, () => version);
  return ui;
}

let host: PadViewHost | null = null;
let dragging = false;

/** Build together, from the controller menu (set by the editor's controller host, EditorPads). */
export const padViewLinks: { together: (() => void) | null } = { together: null };

/** The controller menu's choices (each also has a button: `keys`). */
export function padMenuItems(): PadMenuItem[] {
  const b = view3d.build;
  const items: PadMenuItem[] = [
    { id: 'grab', label: b.held ? 'Put it down' : 'Pick up the object at the crosshair', keys: 'A', run: () => job('grab') },
    { id: 'copy', label: 'Copy the object at the crosshair', keys: 'X', run: () => job('copy') },
    { id: 'turn', label: 'Turn it', keys: 'Y', run: () => job('turn') },
    { id: 'cancel', label: 'Put back / cancel', keys: 'B', run: () => job('cancel') },
    { id: 'tool-next', label: 'Next tool', keys: 'View + D-pad right', run: () => stepTool(1) },
    { id: 'tool-prev', label: 'Previous tool', keys: 'View + D-pad left', run: () => stepTool(-1) },
    { id: 'item-next', label: 'Next item (object, texture)', keys: 'View + D-pad up', run: () => stepItem(1) },
    { id: 'item-prev', label: 'Previous item', keys: 'View + D-pad down', run: () => stepItem(-1) },
    { id: 'undo', label: 'Undo', keys: 'View', run: () => history(false) },
    { id: 'redo', label: 'Redo', keys: 'View + A', run: () => history(true) },
    { id: 'build', label: b.on ? 'Build mode: turn off' : 'Build mode: turn on', keys: 'View + Y', run: () => buildSwitch() },
    { id: 'snap', label: b.snap ? 'Snap: grid (switch to free)' : 'Snap: free (switch to grid)', keys: 'R3', run: () => view3d.setSnap(!view3d.build.snap) },
    { id: 'play', label: 'Play from here', keys: 'View + X', run: () => host?.playFromHere() },
    // PADC: the cursor, for the tabs, menus and windows (and the on-screen keyboard in a text box).
    { id: 'cursor', label: 'Show the cursor (tabs, menus, windows, typing)', keys: 'D-pad', run: () => setPadCursor(true) },
  ];
  if (padViewLinks.together) items.push({ id: 'together', label: 'Build together (split-screen)…', run: () => padViewLinks.together?.() });
  items.push({ id: 'help', label: 'Controller buttons', run: () => setUi({ menu: { index: ui.menu?.index ?? 0, help: !ui.menu?.help } }) });
  items.push({ id: 'close', label: 'Close', keys: 'B or Start', run: () => closePadMenu() });
  return items;
}

export function openPadMenu(): void {
  setUi({ menu: { index: 0, help: false } });
}

export function closePadMenu(): void {
  if (ui.menu) setUi({ menu: null });
}

/** A menu choice (by click, or A on the controller): the menu closes first, except for the buttons' list. */
export function choosePadMenu(id: string): void {
  const item = padMenuItems().find((i) => i.id === id);
  if (!item) return;
  if (id !== 'help') closePadMenu();
  item.run();
  host?.request();
}

function buildSwitch(): void {
  if (dragging) finishDrag(false);
  toggleBuild();
}

function finishDrag(done: boolean): void {
  if (!dragging) return;
  dragging = false;
  endDrawing(done);
  host?.request();
}

function job(j: 'use' | 'erase' | 'grab' | 'copy' | 'turn' | 'cancel'): void {
  if (!host) return;
  if (j === 'cancel' && dragging) return finishDrag(false);
  // Only one drag at a time: the mouse's (or a press of the controller's own) is under way.
  if (drawing() && j !== 'turn') {
    if (dragging) return;
    store.log('info', 'Let go of the mouse first.', true);
    return;
  }
  host.centre();
  if (crosshairJob(j, host)) dragging = true;
  host.request();
}

function act(a: BuildAction): void {
  switch (a) {
    case 'use':
    case 'erase':
    case 'grab':
    case 'copy':
    case 'turn':
    case 'cancel':
      return job(a);
    case 'use-end':
      return finishDrag(true);
    case 'tool-next':
    case 'tool-prev':
      if (dragging) finishDrag(false);
      return stepTool(a === 'tool-next' ? 1 : -1);
    case 'item-next':
    case 'item-prev':
      return stepItem(a === 'item-next' ? 1 : -1);
    case 'undo':
    case 'redo':
      return history(a === 'redo');
    case 'build':
      return buildSwitch();
    case 'snap':
      return view3d.setSnap(!view3d.build.snap);
    case 'play':
      if (dragging) finishDrag(false);
      return host?.playFromHere();
    case 'menu':
      if (dragging) finishDrag(false);
      return ui.menu ? closePadMenu() : openPadMenu();
  }
}

/** The controller works here now: nothing else has it (a window, a playtest, the controller box, building together, its cursor). */
function free(): boolean {
  const s = store.getState();
  return !s.dialog && !s.play && !pendingPad() && !localSeats() && !document.hidden && !padCursorOn();
}

/** PADC: the controller menu (Start) is open: its D-pad and A are the menu's. */
export const padMenuOpen = (): boolean => !!ui.menu;

/** PADC: the 3D view is open and reads the controller (the cursor's Y goes back to building at the crosshair here). */
export const padViewShown = (): boolean => !!host;

/** PADC: back to building at the crosshair (the cursor's Y): the cursor goes and the crosshair aims. */
export function aimWithController(): void {
  setPadCursor(false);
  if (host) setUi({ aiming: true });
}

/** PADC: the cursor came up: the crosshair goes and a drag the controller had going stops. */
export function padCursorShown(): void {
  finishDrag(false);
  if (ui.aiming) setUi({ aiming: false });
}

/**
 * Start reading the controllers for the open 3D view. Returns what stops it. Cheap while no controller is connected:
 * it looks for one twice a second, and reads them every frame only while one is.
 */
export function attachPadView(h: PadViewHost): () => void {
  host = h;
  const mems = new Map<string, PadMemory>();
  const menuMem = new Map<string, { stick: string | null }>();
  let raf = 0;
  let lastT = 0;
  let settings = loadPadSettings();
  let stopped = false;

  const tick = (t: number) => {
    raf = 0;
    if (stopped) return;
    const pads = connectedPads();
    if (!pads.length) {
      lastT = 0;
      if (ui.aiming) setUi({ aiming: false });
      return finishDrag(false);
    }
    raf = requestAnimationFrame(tick);
    const dt = lastT ? Math.min(0.1, (t - lastT) / 1000) : 1 / 60;
    lastT = t;
    const ok = free();
    if (!ok && dragging) finishDrag(false);
    let cam = h.camera();
    let moved = false;
    let active = false;
    const seen = new Set<string>();
    for (const p of pads) {
      const key = `${p.index}:${p.id}`;
      seen.add(key);
      let mem = mems.get(key);
      if (!mem) mems.set(key, (mem = freshMemory()));
      const before = mem.down;
      const buttons = p.buttons.map((_, i) => padDown(p, i));
      const r = readBuildPad(buttons, p.axes, mem, settings.deadZone, { dpadCursor: true });
      if (!ok) continue;
      if (ui.menu) {
        // The menu has the controller: the D-pad moves, A presses, B or Start closes.
        const pressed = new Set<number>();
        buttons.forEach((d, i) => d && before.length && !before[i] && pressed.add(i));
        let mm = menuMem.get(key);
        if (!mm) menuMem.set(key, (mm = { stick: null }));
        const m = readMenuPad(pressed, stickDir(p), mm);
        const items = padMenuItems();
        if (m === 'up' || m === 'down') setUi({ menu: { ...ui.menu, index: step(ui.menu.index, items.length, m === 'up' ? -1 : 1) } });
        else if (m === 'press') choosePadMenu(items[Math.min(ui.menu.index, items.length - 1)].id);
        else if (m === 'close') closePadMenu();
        continue;
      }
      if (r.active) active = true;
      if (cam && padMoves(r)) {
        cam = padCamera(cam, r, dt, settings);
        moved = true;
      }
      for (const a of r.actions) act(a);
    }
    for (const k of [...mems.keys()]) if (!seen.has(k)) mems.delete(k);
    if (!ok) return;
    if (moved && cam) h.setCamera(cam);
    if (active) {
      if (!ui.aiming) setUi({ aiming: true });
      settings = loadPadSettingsOnce(settings);
    }
    if (ui.aiming && (h.centre() || moved)) h.request();
    if (dragging) {
      if (!drawing()) dragging = false;
      else if (moved) {
        dragTo(h);
        h.request();
      }
    }
  };
  const start = () => {
    if (!raf && !stopped && connectedPads().length) {
      settings = loadPadSettings();
      raf = requestAnimationFrame(tick);
    }
  };
  const look = setInterval(start, 500);
  window.addEventListener('gamepadconnected', start);
  // The mouse moved over the view: it aims again (the crosshair goes).
  const mouse = (e: PointerEvent) => {
    if (ui.aiming && (Math.abs(e.movementX) + Math.abs(e.movementY) > 2 || e.type === 'pointerdown')) setUi({ aiming: false });
  };
  h.canvas.addEventListener('pointermove', mouse);
  h.canvas.addEventListener('pointerdown', mouse);
  start();
  return () => {
    stopped = true;
    clearInterval(look);
    cancelAnimationFrame(raf);
    window.removeEventListener('gamepadconnected', start);
    h.canvas.removeEventListener('pointermove', mouse);
    h.canvas.removeEventListener('pointerdown', mouse);
    finishDrag(false);
    if (host === h) host = null;
    setUi({ aiming: false, menu: null });
  };
}

/** The controller settings (dead zone, look speed, invert) as Options keeps them: read again now and then. */
let settingsRead = 0;
function loadPadSettingsOnce(s: ReturnType<typeof loadPadSettings>): ReturnType<typeof loadPadSettings> {
  const now = performance.now();
  if (now - settingsRead < 2000) return s;
  settingsRead = now;
  return loadPadSettings();
}

/** "Build with this controller" (the controller box): the 3D view, in Build mode. */
export function buildWithController(): void {
  const s = store.getState();
  if (s.viewMode === 'map') store.setViewMode('3d');
  if (store.getState().tool === 'hand') store.setTool('thing');
  setBuild(true);
  setUi({ aiming: true });
}

/** The crosshair, in the middle of the 3D view's flat layer (drawn while the controller aims, in Build mode). */
export function drawCrosshair(overlay: HTMLCanvasElement, cssW: number, cssH: number, color = '#f1ede4'): void {
  const g = overlay.getContext('2d');
  if (!g) return;
  const dpr = overlay.width / Math.max(1, cssW);
  g.save();
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  const x = cssW / 2;
  const y = cssH / 2;
  g.lineWidth = 4;
  g.strokeStyle = 'rgba(0, 0, 0, 0.7)';
  const arms = () => {
    g.beginPath();
    g.moveTo(x - 12, y);
    g.lineTo(x - 4, y);
    g.moveTo(x + 4, y);
    g.lineTo(x + 12, y);
    g.moveTo(x, y - 12);
    g.lineTo(x, y - 4);
    g.moveTo(x, y + 4);
    g.lineTo(x, y + 12);
    g.stroke();
  };
  arms();
  g.lineWidth = 2;
  g.strokeStyle = color;
  arms();
  g.restore();
}
