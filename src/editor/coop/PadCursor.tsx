/**
 * PADC (owner, 2026-12-09): "in the controller editor mode make the dpad move a little virtual in app cursor they can
 * use to navigate stuff … when putting in notes or documents or whatever it brings up an in app virtual keyboard".
 *
 * A cursor the controller moves over the whole editor: the tabs, the panels, the menus and every window, the 2D map and
 * the 3D view. It comes up when the D-pad is pressed (building in the 3D view: the crosshair goes), or when the
 * controller is touched while a window is open or the 3D view is not showing (nothing else reads it there).
 *   D-pad / left stick   move it (held: faster)          A   click (held: drag)          X   right-click
 *   right stick          scroll what it points at        B   back (Esc)                  Y   build at the crosshair again
 *   View                 undo (View + A: redo)           Start   the controller menu (in the 3D view)
 * Using the mouse hides it. A click on a text box brings up the on-screen keyboard, which the controller works:
 *   D-pad picks a key, A types it, X deletes, Y is a space, LB / RB move along the text, LT is Shift, B or Start is Done.
 * The mouse and touch work the keyboard too, and the real keyboard still types. A list (a <select>) opens as buttons
 * the cursor can click.
 *
 * The page sees the cursor as a mouse: pointer and mouse events at the point (what the browser would send), so every
 * button, tab, map tool and window works as it does for the mouse, with nothing in them written for the controller.
 */
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { loadPadSettings, padDown, PAD_BUTTONS as B, stick } from '../../player/gamepad';
import { pendingPad } from '../../player/padPrompt';
import { connectedPads, localSeats } from '../../player/padSeats';
import { store } from '../store';
import { history } from './jobs';
import { aimWithController, openPadMenu, padCursorShown, padMenuOpen, padViewShown } from './padView';
import { onPadCursor, padCursorOn, setPadCursor } from './padCursorState';

type Field = HTMLInputElement | HTMLTextAreaElement;
type Dir = 'up' | 'down' | 'left' | 'right';

const TEXT_TYPES = new Set(['', 'text', 'search', 'email', 'url', 'tel', 'password', 'number']);
/** A text box the on-screen keyboard can type in. */
export function isTypeable(el: Element | null): el is Field {
  if (el instanceof HTMLTextAreaElement) return !el.readOnly && !el.disabled;
  return el instanceof HTMLInputElement && TEXT_TYPES.has(el.type) && !el.readOnly && !el.disabled;
}

// ---------------------------------------------------------------- the on-screen keyboard

type KeyAct = 'char' | 'back' | 'shift' | 'mode' | 'left' | 'right' | 'space' | 'enter' | 'done';
export interface PadKey {
  id: string;
  label: string;
  act: KeyAct;
  ch?: string;
  /** Width in key widths. */
  w: number;
}
const chars = (s: string): PadKey[] =>
  [...s].map((c) => ({ id: /[a-z0-9]/i.test(c) ? c.toLowerCase() : `u${c.charCodeAt(0)}`, label: c, act: 'char' as const, ch: c, w: 1 }));
const k = (id: KeyAct, label: string, w = 1.5): PadKey => ({ id, label, act: id, w });
const BOTTOM = (mode: string): PadKey[] => [k('mode', mode), k('left', '←', 1), { id: 'space', label: 'Space', act: 'space', w: 4 }, k('right', '→', 1), k('enter', 'Enter'), k('done', 'Done')];
export const LETTERS: PadKey[][] = [
  [...chars('1234567890'), k('back', '⌫')],
  chars('qwertyuiop-'),
  chars("asdfghjkl'"),
  [k('shift', '⇧ Shift'), ...chars('zxcvbnm,.?')],
  BOTTOM('?123'),
];
export const SYMBOLS: PadKey[][] = [
  [...chars('1234567890'), k('back', '⌫')],
  chars('!@#$%&*()_'),
  chars('+=/\\:;"[]'),
  chars('<>{}~`|^!?'),
  BOTTOM('ABC'),
];

function setNative(el: Field, v: string): void {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, v);
}
function caret(el: Field): [number, number] {
  let s: number | null = null;
  let e: number | null = null;
  try {
    s = el.selectionStart;
    e = el.selectionEnd;
  } catch {
    /* number boxes have none */
  }
  return s === null || e === null ? [el.value.length, el.value.length] : [s, e];
}
function place(el: Field, at: number): void {
  try {
    el.setSelectionRange(at, at);
  } catch {
    /* number boxes have none */
  }
}
/** Type into a box as the keyboard would: at the caret, through the box's own input event (React sees a change). */
export function typeInto(el: Field, text: string): void {
  const [s, e] = caret(el);
  const v = el.value.slice(0, s) + text + el.value.slice(e);
  if (el.maxLength > 0 && v.length > el.maxLength) return;
  setNative(el, v);
  place(el, s + text.length);
  el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }));
}
export function deleteBack(el: Field): void {
  const [s, e] = caret(el);
  if (s === e && s === 0) return;
  const from = s === e ? s - 1 : s;
  setNative(el, el.value.slice(0, from) + el.value.slice(e));
  place(el, from);
  el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'deleteContentBackward' }));
}
function key(el: Element, k: string, type: 'keydown' | 'keyup' = 'keydown'): void {
  el.dispatchEvent(new KeyboardEvent(type, { key: k, code: k, bubbles: true, cancelable: true }));
}

// ---------------------------------------------------------------- what the page shows

type Kb = { el: Field; shift: boolean; symbols: boolean; row: number; col: number };
type Choice = { el: HTMLSelectElement; x: number; y: number };
interface View {
  kb: Kb | null;
  choice: Choice | null;
}
let view: View = { kb: null, choice: null };
let version = 0;
const viewers = new Set<() => void>();
function setView(patch: Partial<View>): void {
  view = { ...view, ...patch };
  version++;
  for (const l of viewers) l();
}
const subscribe = (l: () => void) => {
  viewers.add(l);
  const off = onPadCursor(l);
  return () => {
    viewers.delete(l);
    off();
  };
};
const snapshot = () => `${version}:${padCursorOn()}`;

/** The on-screen keyboard is up (tests, and the cursor loop). */
export const padKeyboardOpen = (): boolean => !!view.kb;

export function openKeyboard(el: Field): void {
  el.focus({ preventScroll: true });
  el.scrollIntoView?.({ block: 'nearest' });
  setView({ kb: { el, shift: false, symbols: false, row: 1, col: 0 }, choice: null });
}
function closeKeyboard(done: boolean): void {
  const kb = view.kb;
  if (!kb) return;
  setView({ kb: null });
  // Done: boxes that keep what was typed when they lose focus (or on Enter) keep it.
  if (done && kb.el.isConnected) kb.el.blur();
}

function pressKey(kp: PadKey): void {
  const kb = view.kb;
  if (!kb || !kb.el.isConnected) return closeKeyboard(false);
  const el = kb.el;
  el.focus({ preventScroll: true });
  switch (kp.act) {
    case 'char': {
      const c = kb.shift ? kp.ch!.toUpperCase() : kp.ch!;
      typeInto(el, c);
      if (kb.shift) setView({ kb: { ...view.kb!, shift: false } });
      break;
    }
    case 'space':
      typeInto(el, ' ');
      break;
    case 'back':
      deleteBack(el);
      break;
    case 'shift':
      setView({ kb: { ...kb, shift: !kb.shift } });
      break;
    case 'mode': {
      const rows = kb.symbols ? LETTERS : SYMBOLS;
      setView({ kb: { ...kb, symbols: !kb.symbols, row: Math.min(kb.row, rows.length - 1), col: Math.min(kb.col, rows[Math.min(kb.row, rows.length - 1)].length - 1) } });
      break;
    }
    case 'left':
    case 'right': {
      const [s] = caret(el);
      place(el, Math.max(0, Math.min(el.value.length, s + (kp.act === 'left' ? -1 : 1))));
      break;
    }
    case 'enter':
      if (el instanceof HTMLTextAreaElement) typeInto(el, '\n');
      else {
        key(el, 'Enter');
        key(el, 'Enter', 'keyup');
      }
      break;
    case 'done':
      return closeKeyboard(true);
  }
  version++;
  for (const l of viewers) l();
}

/** The key nearest across in the next row (keys differ in width). */
function nearest(rows: PadKey[][], from: number, col: number, to: number): number {
  const centre = (row: PadKey[], c: number) => row.slice(0, c).reduce((a, x) => a + x.w, 0) + row[c].w / 2;
  const x = centre(rows[from], col);
  let best = 0;
  let bestD = Infinity;
  rows[to].forEach((_, c) => {
    const d = Math.abs(centre(rows[to], c) - x);
    if (d < bestD) {
      bestD = d;
      best = c;
    }
  });
  return best;
}
function moveKey(d: Dir): void {
  const kb = view.kb;
  if (!kb) return;
  const rows = kb.symbols ? SYMBOLS : LETTERS;
  let { row, col } = kb;
  if (d === 'left' || d === 'right') col = (col + (d === 'left' ? -1 : 1) + rows[row].length) % rows[row].length;
  else {
    const to = Math.max(0, Math.min(rows.length - 1, row + (d === 'up' ? -1 : 1)));
    if (to !== row) {
      col = nearest(rows, row, col, to);
      row = to;
    }
  }
  setView({ kb: { ...kb, row, col } });
}

// ---------------------------------------------------------------- the page as a mouse

function mouse(type: string, at: Element, x: number, y: number, button = 0, buttons = 0): boolean {
  const init = { bubbles: true, cancelable: true, composed: true, clientX: x, clientY: y, button, buttons, view: window };
  if (type.startsWith('pointer')) return at.dispatchEvent(new PointerEvent(type, { ...init, pointerId: 1, pointerType: 'mouse', isPrimary: true }));
  return at.dispatchEvent(new MouseEvent(type, { ...init, detail: type === 'click' ? 1 : 0 }));
}
const FOCUSABLE = 'input, textarea, select, button, a[href], [tabindex]:not([tabindex="-1"]), [contenteditable="true"]';
/** The nearest scrolling box at a point, or null. */
function scroller(from: Element | null, dx: number, dy: number): Element | null {
  for (let el = from; el && el !== document.documentElement; el = el.parentElement) {
    const st = getComputedStyle(el);
    if (dy && /(auto|scroll)/.test(st.overflowY) && el.scrollHeight > el.clientHeight + 1) return el;
    if (dx && /(auto|scroll)/.test(st.overflowX) && el.scrollWidth > el.clientWidth + 1) return el;
  }
  return null;
}
function rangeTo(el: HTMLInputElement, x: number): void {
  const r = el.getBoundingClientRect();
  const min = Number(el.min || 0);
  const max = Number(el.max || 100);
  const step = Number(el.step || 1) || 1;
  const f = Math.max(0, Math.min(1, (x - r.left) / Math.max(1, r.width)));
  const v = Math.round((min + f * (max - min)) / step) * step;
  if (String(v) === el.value) return;
  setNative(el, String(v));
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
}
function pickOption(el: HTMLSelectElement, value: string): void {
  Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(el, value);
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
  setView({ choice: null });
  el.focus({ preventScroll: true });
}

/** Seconds a direction is held before it repeats, then between repeats (the keyboard's keys). */
const FIRST_REPEAT = 0.38;
const REPEAT = 0.12;
/** Pixels a second the cursor moves: the D-pad from SLOW (a tap nudges it NUDGE) speeding up to FAST; the stick up to STICK. */
const NUDGE = 4;
const SLOW = 240;
const FAST = 1100;
const STICK_SPEED = 1300;
/** Pixels a second the right stick scrolls at full tilt. */
const SCROLL = 1100;

function cursorLoop(el: HTMLElement): () => void {
  let x = innerWidth / 2;
  let y = innerHeight / 2;
  let raf = 0;
  let lastT = 0;
  let stopped = false;
  let settings = loadPadSettings();
  let settingsAt = 0;
  const was = new Map<string, boolean[]>();
  let dirHeld: Dir | null = null;
  let dirSince = 0;
  let dirNext = 0;
  let downAt: Element | null = null;
  let hover: Element | null = null;
  let viewUsed = false;
  let wheel = 0;

  const show = () => {
    const visible = padCursorOn() && !view.kb;
    el.style.display = visible ? 'block' : 'none';
    el.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
    el.dataset.x = String(Math.round(x));
    el.dataset.y = String(Math.round(y));
  };
  const at = () => document.elementFromPoint(x, y);
  const startAt = () => {
    // The 3D view's middle (where the crosshair was), or the middle of the page.
    const c = document.querySelector('[data-testid="view3d"] canvas, .view3d canvas');
    const r = c?.getBoundingClientRect();
    if (r && r.width) {
      x = r.left + r.width / 2;
      y = r.top + r.height / 2;
    }
  };
  let shownOnce = false;
  const turnOn = () => {
    if (!shownOnce) startAt();
    shownOnce = true;
    setPadCursor(true);
  };

  const tick = (t: number) => {
    raf = 0;
    if (stopped) return;
    const pads = connectedPads();
    if (!pads.length) {
      lastT = 0;
      if (padCursorOn()) setPadCursor(false);
      if (view.kb) closeKeyboard(false);
      show();
      return;
    }
    raf = requestAnimationFrame(tick);
    const dt = lastT ? Math.min(0.1, (t - lastT) / 1000) : 1 / 60;
    lastT = t;
    const s = store.getState();
    // Pressed this frame (on any controller), held now, and the sticks (the one pushed furthest).
    const pressed = new Set<number>();
    const released = new Set<number>();
    const held = new Set<number>();
    let ls = { x: 0, y: 0, m: 0 };
    let rs = { x: 0, y: 0, m: 0 };
    for (const p of pads) {
      const keyOf = `${p.index}:${p.id}`;
      const now = p.buttons.map((_, i) => padDown(p, i));
      const before = was.get(keyOf);
      now.forEach((d, i) => {
        if (d) held.add(i);
        if (before && d && !before[i]) pressed.add(i);
        if (before && !d && before[i]) released.add(i);
      });
      was.set(keyOf, now);
      const l = stick(p.axes[0] ?? 0, p.axes[1] ?? 0, settings.deadZone);
      const r = stick(p.axes[2] ?? 0, p.axes[3] ?? 0, settings.deadZone);
      if (l.m > ls.m) ls = l;
      if (r.m > rs.m) rs = r;
    }
    // Nothing for the cursor during a playtest (the game's own menus read the controller), while the controller box asks,
    // while building together, or while the controller menu is open.
    const blocked = !!s.play || !!pendingPad() || !!localSeats() || document.hidden || padMenuOpen();
    if (blocked) {
      if (padCursorOn()) setPadCursor(false);
      if (view.kb) closeKeyboard(false);
      downAt = null;
      return show();
    }
    const dpad: Dir | null = held.has(B.up) ? 'up' : held.has(B.down) ? 'down' : held.has(B.left) ? 'left' : held.has(B.right) ? 'right' : null;
    const dpadPressed = [B.up, B.down, B.left, B.right].some((b) => pressed.has(b));
    if (!padCursorOn()) {
      const touched = pressed.size > 0 || ls.m > 0 || rs.m > 0;
      // The D-pad alone (View + D-pad steps the tool), or anything while a window is open or no 3D view reads it.
      if ((dpadPressed && !held.has(B.back)) || (touched && (!!s.dialog || !padViewShown()))) {
        turnOn();
        dirHeld = dpad;
        dirSince = t;
      }
      return show();
    }
    if (t - settingsAt > 2000) {
      settings = loadPadSettings();
      settingsAt = t;
    }

    // ---- the on-screen keyboard has the controller
    if (view.kb) {
      if (!view.kb.el.isConnected) closeKeyboard(false);
      else {
        const rows = view.kb.symbols ? SYMBOLS : LETTERS;
        const stickDir: Dir | null = ls.m > 0.6 ? (Math.abs(ls.x) > Math.abs(ls.y) ? (ls.x < 0 ? 'left' : 'right') : ls.y < 0 ? 'up' : 'down') : null;
        const d = dpad ?? stickDir;
        if (d !== dirHeld) {
          dirHeld = d;
          if (d) {
            moveKey(d);
            dirNext = t + FIRST_REPEAT * 1000;
          }
        } else if (d && t >= dirNext) {
          moveKey(d);
          dirNext = t + REPEAT * 1000;
        }
        const kb = view.kb;
        if (kb && pressed.has(B.a)) pressKey(rows[kb.row][kb.col]);
        if (pressed.has(B.x)) pressKey(k('back', '⌫'));
        if (pressed.has(B.y)) pressKey({ id: 'space', label: ' ', act: 'space', w: 1 });
        if (pressed.has(B.lb)) pressKey(k('left', '←'));
        if (pressed.has(B.rb)) pressKey(k('right', '→'));
        if (pressed.has(B.lt)) pressKey(k('shift', '⇧'));
        if (pressed.has(B.b) || pressed.has(B.start)) closeKeyboard(true);
      }
      return show();
    }

    // ---- the cursor moves
    let vx = 0;
    let vy = 0;
    if (dpad) {
      if (dpad !== dirHeld || dpadPressed) {
        dirSince = t;
        const n = NUDGE;
        if (dpad === 'left') x -= n;
        if (dpad === 'right') x += n;
        if (dpad === 'up') y -= n;
        if (dpad === 'down') y += n;
      }
      const sp = Math.min(FAST, SLOW + ((t - dirSince) / 1000) * 1400);
      if ((t - dirSince) / 1000 > 0.15) {
        if (dpad === 'left') vx = -sp;
        if (dpad === 'right') vx = sp;
        if (dpad === 'up') vy = -sp;
        if (dpad === 'down') vy = sp;
      }
    }
    dirHeld = dpad;
    if (ls.m > 0) {
      const sp = STICK_SPEED * Math.pow(ls.m, 1.5);
      vx += (ls.x / ls.m) * sp;
      vy += (ls.y / ls.m) * sp;
    }
    const ox = x;
    const oy = y;
    x = Math.max(0, Math.min(innerWidth - 2, x + vx * dt));
    y = Math.max(0, Math.min(innerHeight - 2, y + vy * dt));
    const moved = x !== ox || y !== oy;
    if (moved) {
      const now = at();
      if (now !== hover) {
        if (hover) {
          mouse('pointerout', hover, x, y);
          mouse('mouseout', hover, x, y);
        }
        if (now) {
          mouse('pointerover', now, x, y);
          mouse('mouseover', now, x, y);
        }
        hover = now;
      }
      // A drag (A held) goes to where it began, as the mouse's does.
      const to = downAt ?? now;
      if (to) {
        mouse('pointermove', to, x, y, 0, downAt ? 1 : 0);
        mouse('mousemove', to, x, y, 0, downAt ? 1 : 0);
        if (downAt instanceof HTMLInputElement && downAt.type === 'range') rangeTo(downAt, x);
      }
    }

    // ---- the buttons
    if (pressed.has(B.back)) viewUsed = false;
    const viewHeld = held.has(B.back);
    if (pressed.has(B.a)) {
      if (viewHeld) {
        viewUsed = true;
        if (!s.dialog) history(true);
      } else {
        const target = at();
        if (view.choice && !target?.closest('.pad-choice')) setView({ choice: null });
        if (target) {
          downAt = target;
          mouse('pointerdown', target, x, y, 0, 1);
          mouse('mousedown', target, x, y, 0, 1);
          const f = target.closest(FOCUSABLE);
          if (f instanceof HTMLElement && !f.closest('[data-pad-keyboard]')) f.focus({ preventScroll: true });
          if (target instanceof HTMLInputElement && target.type === 'range') rangeTo(target, x);
        }
      }
    }
    if (released.has(B.a) && downAt) {
      const from = downAt;
      downAt = null;
      const target = at() ?? from;
      const up = from instanceof HTMLCanvasElement ? from : target;
      mouse('pointerup', up, x, y);
      mouse('mouseup', up, x, y);
      const common = from === target || from.contains(target) ? from : target.contains(from) ? target : null;
      if (common && common.isConnected) {
        const sel = common.closest('select');
        if (sel instanceof HTMLSelectElement && !sel.disabled) {
          // A list: its choices as buttons the cursor clicks (a page cannot open the browser's own list).
          const r = sel.getBoundingClientRect();
          setView({ choice: { el: sel, x: r.left, y: r.bottom } });
        } else {
          mouse('click', common, x, y);
          const field = isTypeable(common) ? common : common instanceof HTMLLabelElement && isTypeable(common.control) ? common.control : null;
          if (field) openKeyboard(field);
        }
      }
    }
    if (pressed.has(B.x) && !viewHeld) {
      const target = at();
      if (target) mouse('contextmenu', target, x, y, 2, 2);
    }
    if (pressed.has(B.b)) {
      if (view.choice) setView({ choice: null });
      else {
        const to = document.activeElement instanceof HTMLElement ? document.activeElement : document.body;
        key(to, 'Escape');
        key(to, 'Escape', 'keyup');
      }
    }
    if (pressed.has(B.y) && !viewHeld && !s.dialog && padViewShown()) {
      aimWithController();
      return show();
    }
    if (pressed.has(B.start) && !s.dialog && padViewShown()) {
      setPadCursor(false);
      openPadMenu();
      return show();
    }
    for (const b of pressed) if (viewHeld && b !== B.back) viewUsed = true;
    if (released.has(B.back) && !viewHeld) {
      if (!viewUsed && !s.dialog) history(false);
      viewUsed = false;
    }
    // ---- the right stick scrolls what it points at (a list, a window, a panel); over the map it zooms, as the wheel.
    if (rs.m > 0) {
      const dx = rs.x * SCROLL * dt;
      const dy = rs.y * SCROLL * dt;
      const target = at();
      const box = scroller(target, dx, dy);
      if (box) box.scrollBy(dx, dy);
      else if (target) {
        wheel += dy;
        if (Math.abs(wheel) >= 100) {
          target.dispatchEvent(new WheelEvent('wheel', { deltaY: Math.sign(wheel) * 100, clientX: x, clientY: y, bubbles: true, cancelable: true }));
          wheel = 0;
        }
      }
    } else wheel = 0;
    show();
  };

  const start = () => {
    if (!raf && !stopped && connectedPads().length) {
      lastT = 0;
      raf = requestAnimationFrame(tick);
    }
  };
  const look = setInterval(start, 500);
  window.addEventListener('gamepadconnected', start);
  // The real mouse moved: it has the page again (the cursor goes; the keyboard stays, the mouse can use it).
  const real = (e: PointerEvent) => {
    if (e.isTrusted && e.pointerType === 'mouse' && padCursorOn() && Math.abs(e.movementX) + Math.abs(e.movementY) > 3) {
      setPadCursor(false);
      downAt = null;
      show();
    }
  };
  window.addEventListener('pointermove', real, true);
  // However it came up (the D-pad, a window, the controller menu's "Show the cursor"), the crosshair goes.
  const off = onPadCursor(() => {
    if (padCursorOn()) padCursorShown();
    show();
  });
  start();
  show();
  return () => {
    stopped = true;
    clearInterval(look);
    cancelAnimationFrame(raf);
    window.removeEventListener('gamepadconnected', start);
    window.removeEventListener('pointermove', real, true);
    off();
    setPadCursor(false);
    if (view.kb) closeKeyboard(false);
    if (view.choice) setView({ choice: null });
  };
}

export function PadCursor() {
  const ref = useRef<HTMLDivElement>(null);
  useSyncExternalStore(subscribe, snapshot);
  useEffect(() => cursorLoop(ref.current!), []);
  return createPortal(
    <>
      <div className="pad-cursor" ref={ref} data-testid="pad-cursor" aria-hidden style={{ display: 'none' }}>
        <svg width="22" height="22" viewBox="0 0 22 22">
          <path d="M2 2 L2 18 L6.5 13.8 L9.6 20.5 L12.6 19.2 L9.6 12.6 L16 12.4 Z" fill="#f1ede4" stroke="#111" strokeWidth="1.6" strokeLinejoin="round" />
        </svg>
      </div>
      {view.choice && <ChoiceList choice={view.choice} />}
      {view.kb && <Keyboard kb={view.kb} />}
    </>,
    document.body,
  );
}

function ChoiceList({ choice }: { choice: Choice }) {
  const opts = [...choice.el.options];
  const top = Math.min(choice.y + 4, innerHeight - Math.min(360, opts.length * 30 + 12));
  return (
    <div className="pad-choice" data-testid="pad-choice" style={{ left: Math.max(4, Math.min(choice.x, innerWidth - 300)), top: Math.max(4, top) }} onPointerDown={(e) => e.preventDefault()}>
      {opts.map((o) => (
        <button
          key={o.value + o.index}
          className={`pad-choice-item${o.value === choice.el.value ? ' on' : ''}`}
          disabled={o.disabled}
          data-testid={`pad-choice-${o.index}`}
          onClick={() => pickOption(choice.el, o.value)}
        >
          {o.label || o.text}
        </button>
      ))}
    </div>
  );
}

function fieldName(el: Field): string {
  const own = el.getAttribute('aria-label') || el.placeholder;
  if (own) return own;
  const lab = el.labels?.[0]?.textContent;
  if (lab) return lab.trim();
  return el.closest('.field')?.querySelector('.field-label')?.textContent?.trim() ?? 'Typing';
}

function Keyboard({ kb }: { kb: Kb }) {
  const [, redraw] = useState(0);
  const rows = kb.symbols ? SYMBOLS : LETTERS;
  const [s] = caret(kb.el);
  const v = kb.el instanceof HTMLInputElement && kb.el.type === 'password' ? '•'.repeat(kb.el.value.length) : kb.el.value;
  const before = v.slice(Math.max(0, s - 80), s);
  const after = v.slice(s, s + 40);
  return (
    <div
      className="pad-keyboard"
      data-pad-keyboard
      data-testid="pad-keyboard"
      // The box keeps the focus: a click on a key must not take it.
      onPointerDown={(e) => e.preventDefault()}
      onMouseDown={(e) => e.preventDefault()}
    >
      <div className="pad-kb-head">
        <span className="pad-kb-name">{fieldName(kb.el)}</span>
        <span className="pad-kb-text" data-testid="pad-keyboard-text">
          {before}
          <i className="pad-kb-caret" />
          {after}
        </span>
      </div>
      {rows.map((row, r) => (
        <div className="pad-kb-row" key={r}>
          {row.map((kp, c) => (
            <button
              key={kp.id + c}
              className={`pad-kb-key${r === kb.row && c === kb.col ? ' on' : ''}${kp.act === 'shift' && kb.shift ? ' lit' : ''}`}
              style={{ flexGrow: kp.w }}
              data-testid={`pad-key-${kp.id}`}
              tabIndex={-1}
              onClick={() => {
                pressKey(kp);
                redraw((n) => n + 1);
              }}
            >
              {kp.act === 'char' && kb.shift ? kp.label.toUpperCase() : kp.label}
            </button>
          ))}
        </div>
      ))}
      <div className="pad-kb-help">A types · X deletes · Y space · LB / RB move · LT Shift · B Done</div>
    </div>
  );
}
