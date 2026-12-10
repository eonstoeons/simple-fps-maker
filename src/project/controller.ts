/**
 * The game creator's controller choices (Controller support spec, 2026-12-10), kept in the project's game settings and
 * carried into exported games: whether controller aim assist exists in this game and how it starts, and whether
 * mouse aiming gets the same help (off unless the creator says so). Players set their own look speeds, dead zones and
 * buttons on their device (src/player/gamepad.ts) and may turn aim assist off, or on when the creator allows it.
 *
 * Optional in the project: absent means the defaults below, so projects saved before read back exactly as they were.
 */

export type AssistMode = 'on' | 'optional' | 'off';

export interface ControllerSettings {
  /** on: aim assist starts on (players may turn it off); optional: starts off (players may turn it on); off: none. */
  aimAssist: AssistMode;
  /** Starting strength, 0 to 100. */
  strength: number;
  /** Turning slows as the crosshair comes near an enemy. */
  slowdown: boolean;
  /** Turning slows a little more while the crosshair is on an enemy (gentle friction while tracking). */
  friction: boolean;
  /** While the player moves or turns, the view follows a moving enemy a little (subtle; off unless chosen). */
  rotation: boolean;
  /** Give mouse aiming the slowdown and friction too (never the following). Off unless chosen. */
  mouse: boolean;
}

export const DEFAULT_CONTROLLER: ControllerSettings = { aimAssist: 'on', strength: 50, slowdown: true, friction: true, rotation: false, mouse: false };

export const ASSIST_MODES: readonly { value: AssistMode; label: string }[] = [
  { value: 'on', label: 'On (players can turn it off)' },
  { value: 'optional', label: 'Off (players can turn it on)' },
  { value: 'off', label: 'None in this game' },
];

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** The creator's choices, repaired; undefined when there is nothing (the defaults apply). */
export function normalizeController(raw: unknown): ControllerSettings | undefined {
  if (!isObj(raw)) return undefined;
  const d = DEFAULT_CONTROLLER;
  const b = (v: unknown, def: boolean) => (typeof v === 'boolean' ? v : def);
  return {
    aimAssist: raw.aimAssist === 'optional' || raw.aimAssist === 'off' ? raw.aimAssist : 'on',
    strength: typeof raw.strength === 'number' && Number.isFinite(raw.strength) ? Math.max(0, Math.min(100, Math.round(raw.strength))) : d.strength,
    slowdown: b(raw.slowdown, d.slowdown),
    friction: b(raw.friction, d.friction),
    rotation: b(raw.rotation, d.rotation),
    mouse: b(raw.mouse, d.mouse),
  };
}

/** The game's controller settings (the defaults when the project has none). */
export const controllerOf = (s: { controller?: ControllerSettings }): ControllerSettings => s.controller ?? DEFAULT_CONTROLLER;

/**
 * Is aim assist on for this player, and how strong (0..1)? The creator's "None" wins; otherwise the player's own choice
 * (null: the creator's starting choice) and strength (null: the creator's).
 */
export function assistFor(c: ControllerSettings, player: { on: boolean | null; strength: number | null }): { on: boolean; strength: number } {
  if (c.aimAssist === 'off') return { on: false, strength: 0 };
  const on = player.on ?? c.aimAssist === 'on';
  const strength = Math.max(0, Math.min(100, player.strength ?? c.strength)) / 100;
  return { on: on && strength > 0, strength };
}
