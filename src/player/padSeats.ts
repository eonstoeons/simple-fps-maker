/**
 * Players on one computer (split-screen play, and building together in the editor): which game controller belongs to
 * which player. Player 1 has the keyboard and mouse; players 2 to 4 each have a controller of their own. Only
 * controllers the browser shows count: browsers show one to a page once one of its buttons is pressed.
 *
 * While players have their seats (setLocalSeats), a controller that belongs to someone works only for them: the
 * keyboard-and-mouse player's game leaves it alone, and the menus' controller (padNav.ts) is any of them.
 */
import { PAD_BUTTONS, padDown } from './gamepad';
import { padName } from './padNav';

/** Most players on one screen. */
export const MAX_LOCAL = 4;

/** A controller, as the browser lists it: its place in navigator.getGamepads() and its name. */
export interface PadRef {
  index: number;
  id: string;
}

/** A player on this computer. */
export interface Seat {
  /** 0 … 3: player 1 … 4. */
  player: number;
  name: string;
  /** Index into PLAYER_COLORS. */
  color: number;
  /** Player 1 plays with the keyboard and mouse. */
  keyboard: boolean;
  /** The player's own controller (player 1 may have one too, or none). */
  pad: PadRef | null;
}

/** The browser's list of controllers (empty where there is no Gamepad API). */
export function listPads(): readonly (Gamepad | null)[] {
  return typeof navigator !== 'undefined' && navigator.getGamepads ? navigator.getGamepads() : [];
}

/**
 * A controller a player can hold: the standard layout, or at least 12 buttons. Windows can also list devices that never
 * send anything (a headset, a virtual device): those are left out.
 */
export function usablePad(p: Gamepad | null | undefined): p is Gamepad {
  return !!p && p.connected && (p.mapping === 'standard' || p.buttons.length >= 12);
}

/** The controllers players can hold, connected now. */
export function connectedPads(list: readonly (Gamepad | null)[] = listPads()): Gamepad[] {
  return list.filter(usablePad);
}

export const padRef = (p: Gamepad): PadRef => ({ index: p.index, id: p.id });
export const samePad = (p: Gamepad | null | undefined, r: PadRef | null | undefined): boolean => !!p && !!r && p.index === r.index && p.id === r.id;
/** A controller's short name ("Xbox Wireless Controller"), without the browser's numbers. */
export const padLabel = (id: string): string => padName(id);

/** The controller `r` stands for, if it is still connected. */
export function findPad(r: PadRef | null | undefined, list: readonly (Gamepad | null)[] = listPads()): Gamepad | null {
  if (!r) return null;
  return list.find((p): p is Gamepad => !!p && p.connected && samePad(p, r)) ?? null;
}

/** For a player's own game (Gamepads): a list holding only their controller (or nothing). */
export function padSourceFor(r: PadRef | null): () => readonly (Gamepad | null)[] {
  return () => {
    const p = findPad(r);
    return p ? [p] : [];
  };
}

// ------------------------------------------------------------------ the seats taken now

let seats: Seat[] | null = null;
const listeners = new Set<() => void>();

/** Players are on this computer together now (split-screen or building together), or null. */
export function localSeats(): readonly Seat[] | null {
  return seats;
}

export function setLocalSeats(s: Seat[] | null): void {
  seats = s && s.length ? s.map((x) => ({ ...x, pad: x.pad ? { ...x.pad } : null })) : null;
  for (const l of listeners) l();
}

export function onSeats(l: () => void): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

/** Does this controller belong to a player now? */
export function padTaken(p: Gamepad): boolean {
  return !!seats?.some((s) => samePad(p, s.pad));
}

// ------------------------------------------------------------------ presses

/**
 * Buttons pressed since the last read, on every controller (a press is a button that was up and is now down). The
 * first read of a controller takes what it holds as already down, so the press that showed it to the page (or a button
 * still held from the screen before) is not a press here.
 */
export class PadPresses {
  private before = new Map<string, boolean[]>();

  read(list: readonly (Gamepad | null)[] = listPads()): { pad: Gamepad; pressed: Set<number>; down: (i: number) => boolean }[] {
    const out: { pad: Gamepad; pressed: Set<number>; down: (i: number) => boolean }[] = [];
    const seen = new Set<string>();
    for (const p of connectedPads(list)) {
      const key = `${p.index}:${p.id}`;
      seen.add(key);
      const now = p.buttons.map((_, i) => padDown(p, i));
      const was = this.before.get(key);
      this.before.set(key, now);
      const pressed = new Set<number>();
      if (was) now.forEach((d, i) => d && !was[i] && pressed.add(i));
      out.push({ pad: p, pressed, down: (i) => !!now[i] });
    }
    for (const k of [...this.before.keys()]) if (!seen.has(k)) this.before.delete(k);
    return out;
  }
}

/** A stick's direction as a D-pad press, for menus: 'left' | 'right' | 'up' | 'down' | null. */
export function stickDir(p: Gamepad, threshold = 0.6): 'left' | 'right' | 'up' | 'down' | null {
  const x = p.axes[0] ?? 0;
  const y = p.axes[1] ?? 0;
  if (Math.abs(x) < threshold && Math.abs(y) < threshold) return null;
  return Math.abs(x) > Math.abs(y) ? (x < 0 ? 'left' : 'right') : y < 0 ? 'up' : 'down';
}

export { PAD_BUTTONS };
