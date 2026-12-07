/**
 * Aiming down the sights (ADS). On for new games, and every ranged weapon can
 * aim: the player holds the right mouse button (or Q, the phone's aim button,
 * or a controller's left trigger) to raise the weapon: the view zooms in, shots
 * stray less, turning is finer and walking slower. Sniper rifles look through a
 * scope. The creator can turn it off for classic hip-fire only (Game settings →
 * Aiming), or set it to press-to-toggle.
 *
 * Every weapon has its own aiming: on or off, a style (how it looks) and how
 * much closer it brings things. These are part of the weapon, not attachments.
 */
import type { WeaponId } from './types';

export type AimMode = 'off' | 'hold' | 'toggle';

/** How aiming looks: sights over the weapon, or a scope that fills the screen. */
export type AimStyle = 'iron' | 'reflex' | 'holo' | 'precision' | 'zoom' | 'energy' | 'future' | 'scope' | 'longscope' | 'thermal';

export const AIM_STYLES: { id: AimStyle; name: string; hint: string; scope: boolean }[] = [
  { id: 'iron', name: 'Iron sights', hint: "The weapon's own sights, no extra mark.", scope: false },
  { id: 'reflex', name: 'Red dot', hint: 'A small red dot in the middle.', scope: false },
  { id: 'holo', name: 'Holographic', hint: 'A red ring with a dot.', scope: false },
  { id: 'precision', name: 'Precision', hint: 'A thin cross for careful shots (good for bows).', scope: false },
  { id: 'zoom', name: 'Simple zoom', hint: 'Only zooms in; the normal crosshair stays.', scope: false },
  { id: 'energy', name: 'Energy sight', hint: 'Glowing brackets, for energy weapons.', scope: false },
  { id: 'future', name: 'Targeting display', hint: 'A futuristic display with corner marks.', scope: false },
  { id: 'scope', name: 'Scope', hint: 'Looks through a round scope with a cross.', scope: true },
  { id: 'longscope', name: 'Long-range scope', hint: 'A scope with distance marks.', scope: true },
  {
    id: 'thermal',
    name: 'Thermal-look scope',
    hint: 'A scope that shows the view in hot greys, like a heat camera (a look only: it does not find hidden enemies).',
    scope: true,
  },
];
export const isScope = (s: AimStyle): boolean => AIM_STYLES.find((a) => a.id === s)?.scope ?? false;

/** One weapon's aiming. */
export interface WeaponAim {
  /** It can aim (when aiming is on for the game). */
  on: boolean;
  style: AimStyle;
  /** How many times closer things look while aiming (1.1 to 10). */
  zoom: number;
}

/** Aiming for the whole game (Game settings → Aiming). */
export interface AimSettings {
  /** off: hip-fire only. hold: aim while the button is held. toggle: press to aim, press again to stop. */
  mode: AimMode;
  /** Turning speed while aiming, in percent (100: the same feel as without zoom). */
  sensitivity: number;
  /** Seconds to raise the weapon to aim. */
  speed: number;
  /** Walking speed while aiming, in percent. */
  slow: number;
  /** How far shots stray while aiming, in percent of hip-fire (lower is more accurate). */
  spread: number;
  /** How much a scope sways, 0 (steady) to 100. */
  sway: number;
  /** Holding Shift (run) while looking through a scope steadies it for a few seconds. */
  breath: boolean;
  /** Where the weapon sits while aiming without its own aim picture: 0 (where it was) to 100 (the middle). */
  centre: number;
}

export const DEFAULT_AIM: AimSettings = { mode: 'hold', sensitivity: 100, speed: 0.15, slow: 60, spread: 40, sway: 30, breath: true, centre: 70 };

export const AIM_LIMITS = {
  sensitivity: [10, 300],
  speed: [0.02, 1],
  slow: [10, 100],
  spread: [0, 100],
  sway: [0, 100],
  centre: [0, 100],
  zoom: [1.1, 10],
} as const;

/** Each weapon's aiming as it comes: every ranged weapon aims; melee weapons do not. */
export function defaultWeaponAim(w: WeaponId): WeaponAim {
  const t: Partial<Record<WeaponId, [AimStyle, number]>> = {
    pistol: ['iron', 1.3],
    magnum: ['iron', 1.35],
    shotgun: ['iron', 1.25],
    double: ['iron', 1.2],
    rifle: ['reflex', 1.5],
    minigun: ['zoom', 1.2],
    smg: ['holo', 1.4],
    rocket: ['precision', 1.4],
    grenade: ['precision', 1.3],
    sniper: ['scope', 4],
    plasma: ['energy', 1.5],
    shortbow: ['precision', 1.25],
    longbow: ['precision', 1.5],
    recurve: ['precision', 1.35],
    compound: ['reflex', 1.6],
    huntbow: ['precision', 1.4],
    fantasybow: ['energy', 1.5],
    crudebow: ['precision', 1.2],
    crossbow: ['iron', 1.5],
    heavyxbow: ['iron', 1.6],
    repeater: ['iron', 1.35],
    handxbow: ['iron', 1.3],
    medievalxbow: ['iron', 1.5],
    huntxbow: ['scope', 3],
    fantasyxbow: ['future', 1.8],
    crudexbow: ['iron', 1.3],
  };
  const d = t[w];
  return d ? { on: true, style: d[0], zoom: d[1] } : { on: false, style: 'zoom', zoom: 1.3 };
}

const clamp = (v: unknown, [lo, hi]: readonly [number, number], d: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : d);
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

export function normalizeAim(raw: unknown): AimSettings {
  const r = isObj(raw) ? raw : {};
  const d = DEFAULT_AIM;
  // A game saved before aiming existed has no aim settings at all: it keeps playing as it did, without aiming.
  // New games get the default (on) because they are made with DEFAULT_AIM written in.
  const before = !isObj(raw);
  return {
    mode: r.mode === 'hold' || r.mode === 'toggle' || r.mode === 'off' ? r.mode : before ? 'off' : d.mode,
    sensitivity: clamp(r.sensitivity, AIM_LIMITS.sensitivity, d.sensitivity),
    speed: clamp(r.speed, AIM_LIMITS.speed, d.speed),
    slow: clamp(r.slow, AIM_LIMITS.slow, d.slow),
    spread: clamp(r.spread, AIM_LIMITS.spread, d.spread),
    sway: clamp(r.sway, AIM_LIMITS.sway, d.sway),
    breath: typeof r.breath === 'boolean' ? r.breath : d.breath,
    centre: clamp(r.centre, AIM_LIMITS.centre, d.centre),
  };
}

/** `d`: what is missing gets (a pack weapon's own aiming; the weapon's built-in aiming when absent). */
export function normalizeWeaponAim(raw: unknown, w: WeaponId, d: WeaponAim = defaultWeaponAim(w)): WeaponAim {
  const r = isObj(raw) ? raw : {};
  return {
    on: typeof r.on === 'boolean' ? r.on : d.on,
    style: AIM_STYLES.some((s) => s.id === r.style) ? (r.style as AimStyle) : d.style,
    zoom: clamp(r.zoom, AIM_LIMITS.zoom, d.zoom),
  };
}
