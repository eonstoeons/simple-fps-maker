/**
 * The player's own choices (not the creator's): picture style, keyboard
 * layout, volumes, narration and on-screen controls. Kept in the browser, so
 * they are the same next time.
 */
import { useSyncExternalStore } from 'react';
import { normalizeTouchLayout, type TouchLayout } from '../project/touch';
import type { Preset } from '../runtime/renderer';

/**
 * Keyboard layouts. Standard: Space jumps and the mouse shoots. Alternative:
 * Space shoots and V jumps. V jumps in both, left click shoots in both.
 */
export type ControlScheme = 'standard' | 'alternative';

export const SCHEMES: { id: ControlScheme; name: string; note: string }[] = [
  { id: 'standard', name: 'Standard', note: 'Space or V to jump, left click to shoot.' },
  { id: 'alternative', name: 'Alternative', note: 'Space or left click to shoot, V to jump.' },
];

export interface PlayerPrefs {
  preset: Preset;
  scheme: ControlScheme;
  /** The Music switch. */
  music: boolean;
  /** On-screen controls: true/false once the player chose, null to follow the game (and the device). */
  touch: boolean | null;
  /** 0 to 1. */
  volMusic: number;
  volSfx: number;
  volVoice: number;
  /** Play narration (recordings and the device voice). */
  narration: boolean;
  /** The player's own on-screen control layout (null: the creator's). */
  layout: TouchLayout | null;
  /** The view bobs while walking. */
  bob: boolean;
}

const LS = {
  preset: 'sfm.play.preset',
  touch: 'sfm.play.touch',
  scheme: 'sfm.play.controls',
  music: 'sfm.play.music',
  volumes: 'sfm.play.volumes',
  narration: 'sfm.play.narration',
  layout: 'sfm.play.layout',
  bob: 'sfm.play.bob',
};

function get(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function put(key: string, value: string | null): void {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    /* storage blocked: the choice lasts until the page closes */
  }
}

const clamp01 = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : d);

function read(): PlayerPrefs {
  const p = get(LS.preset);
  const t = get(LS.touch);
  let vol: Record<string, unknown> = {};
  try {
    vol = JSON.parse(get(LS.volumes) ?? '{}') ?? {};
  } catch {
    vol = {};
  }
  let layout: TouchLayout | null = null;
  try {
    const raw = get(LS.layout);
    layout = raw ? normalizeTouchLayout(JSON.parse(raw)) : null;
  } catch {
    layout = null;
  }
  return {
    preset: p === 'dos' || p === 'enhanced' || p === 'hires' ? p : 'enhanced',
    scheme: get(LS.scheme) === 'alternative' ? 'alternative' : 'standard',
    music: get(LS.music) !== 'off',
    touch: t === 'on' ? true : t === 'off' ? false : null,
    volMusic: clamp01(vol.music, 1),
    volSfx: clamp01(vol.sfx, 1),
    volVoice: clamp01(vol.voice, 1),
    narration: get(LS.narration) !== 'off',
    layout,
    bob: get(LS.bob) !== 'off',
  };
}

let current = read();
const listeners = new Set<() => void>();

export function prefs(): PlayerPrefs {
  return current;
}

export function setPrefs(patch: Partial<PlayerPrefs>): void {
  current = { ...current, ...patch };
  if ('preset' in patch) put(LS.preset, current.preset);
  if ('scheme' in patch) put(LS.scheme, current.scheme);
  if ('music' in patch) put(LS.music, current.music ? 'on' : 'off');
  if ('touch' in patch) put(LS.touch, current.touch === null ? null : current.touch ? 'on' : 'off');
  if ('volMusic' in patch || 'volSfx' in patch || 'volVoice' in patch)
    put(LS.volumes, JSON.stringify({ music: current.volMusic, sfx: current.volSfx, voice: current.volVoice }));
  if ('narration' in patch) put(LS.narration, current.narration ? 'on' : 'off');
  if ('layout' in patch) put(LS.layout, current.layout ? JSON.stringify(current.layout) : null);
  if ('bob' in patch) put(LS.bob, current.bob ? 'on' : 'off');
  for (const l of listeners) l();
}

export function usePrefs(): PlayerPrefs {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => current,
  );
}

/** Is this a touch screen (no mouse)? */
export function coarsePointer(): boolean {
  return typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches;
}
