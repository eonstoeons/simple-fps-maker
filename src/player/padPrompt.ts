/**
 * "Controller detected": when a game controller shows up, a box asks how to play with it: on your own, or split-screen
 * with friends (and, in the editor, building with it). The game waits while the box is up, except online, where the
 * others play on. Each controller is asked about once while the page is open; "Don't ask again" turns the box off on
 * this computer (Options → Controller turns it back on).
 *
 * Whatever shows the box (a game, the title screen, the editor) calls usePadPrompt; when several are on screen (the
 * editor under a playtest), the one shown last asks. Browsers only show a controller to a page once one of its
 * buttons is pressed, so "plugged in" means plugged in and a button pressed.
 */
import { useEffect, useRef, useSyncExternalStore } from 'react';
import { holdPadNav } from './padNav';
import { connectedPads, localSeats, padLabel, padTaken } from './padSeats';

export interface DetectedPad {
  index: number;
  id: string;
  /** Its short name ("Xbox Wireless Controller"). */
  name: string;
}

const OFF_KEY = 'sfm.padPrompt';

/** "Don't ask again": the box is off on this computer. */
export function padPromptOff(): boolean {
  try {
    return localStorage.getItem(OFF_KEY) === 'off';
  } catch {
    return false;
  }
}

export function setPadPromptOff(off: boolean): void {
  try {
    if (off) localStorage.setItem(OFF_KEY, 'off');
    else localStorage.removeItem(OFF_KEY);
  } catch {
    // Private browsing: for this visit only.
  }
}

/** Controllers already asked about (or there before the box could ask) while the page is open. */
const seen = new Set<string>();
let pending: DetectedPad | null = null;
/** The places that can show the box, the last shown on top: only it shows the box. */
const hosts: number[] = [];
let nextHost = 1;
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setInterval> | null = null;
let release: (() => void) | null = null;

const keyOf = (p: { index: number; id: string }) => `${p.index}:${p.id}`;

/** Changes with every change (the controller asked about, or which place asks), so each place shows the box anew. */
let version = 0;

function emit(): void {
  version++;
  for (const l of listeners) l();
}

function setPending(p: DetectedPad | null): void {
  pending = p;
  // The menus' controller waits while the box reads the controllers itself.
  if (p && !release) release = holdPadNav();
  if (!p && release) {
    release();
    release = null;
  }
  emit();
}

/** Look for controllers that just showed up. */
export function scanPads(): void {
  if (!hosts.length) return;
  for (const p of connectedPads()) {
    const k = keyOf(p);
    if (seen.has(k)) continue;
    seen.add(k);
    // Players' own controllers in split-screen, a box already up, or the box turned off: not asked about.
    if (pending || padPromptOff() || padTaken(p) || localSeats()) continue;
    setPending({ index: p.index, id: p.id, name: padLabel(p.id) });
  }
  // The controller asked about was unplugged: the box goes.
  if (pending && !connectedPads().some((p) => keyOf(p) === keyOf(pending!))) setPending(null);
}

function start(): void {
  if (timer || typeof window === 'undefined') return;
  window.addEventListener('gamepadconnected', scanPads);
  window.addEventListener('gamepaddisconnected', scanPads);
  // Some browsers show a controller already plugged in without the event: look now and then too.
  timer = setInterval(scanPads, 400);
  scanPads();
}

function stop(): void {
  if (!timer) return;
  clearInterval(timer);
  timer = null;
  window.removeEventListener('gamepadconnected', scanPads);
  window.removeEventListener('gamepaddisconnected', scanPads);
}

/** The box was answered (or closed): it goes. `chosen`: the controller it asked about, for what was chosen (takeChosenPad). */
export function closePadPrompt(chosen: DetectedPad | null = null): void {
  lastChosen = chosen;
  setPending(null);
}

let lastChosen: DetectedPad | null = null;

/** The controller the box was answered for (split-screen's setup seats it as player 2), once. */
export function takeChosenPad(): DetectedPad | null {
  const p = lastChosen;
  lastChosen = null;
  return p;
}

/** The controller waiting for an answer, if any (for tests and the automation API). */
export function pendingPad(): DetectedPad | null {
  return pending;
}

/** Forget the controllers asked about (tests; and "ask again" in Options). */
export function forgetPads(): void {
  seen.clear();
}

function subscribe(l: () => void): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

/**
 * The controller to ask about now, for the place that shows the box (null: nothing to ask, or another place asks).
 * `on` false: this place doesn't ask now (a game it shows asks instead); a place shown after it asks.
 */
export function usePadPrompt(on = true): DetectedPad | null {
  const id = useRef(0);
  if (!id.current) id.current = nextHost++;
  useEffect(() => {
    if (!on) return;
    const me = id.current;
    hosts.push(me);
    start();
    emit();
    return () => {
      const i = hosts.indexOf(me);
      if (i >= 0) hosts.splice(i, 1);
      if (!hosts.length) {
        stop();
        if (pending) setPending(null);
      } else emit();
    };
  }, [on]);
  useSyncExternalStore(
    subscribe,
    () => version,
    () => 0,
  );
  const top = hosts[hosts.length - 1] === id.current;
  return on && top ? pending : null;
}
