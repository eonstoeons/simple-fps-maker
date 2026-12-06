/**
 * The player's flashlight: a light the player carries and turns on and off
 * (F on a keyboard, its own button on a phone, a controller button). The
 * creator decides whether the game has one, how it looks (brightness, reach,
 * beam width and softness, colour, flicker) and whether its battery runs down.
 * Unlimited battery is the default.
 *
 * Presets set all the numbers at once; the creator can change any of them
 * afterwards (the preset then shows as "Custom").
 */

export type FlashlightPreset =
  | 'standard'
  | 'narrow'
  | 'wide'
  | 'weak'
  | 'bright'
  | 'futuristic'
  | 'colored'
  | 'horror'
  | 'damaged'
  | 'rechargeable';

export interface FlashlightSettings {
  /** Players have a flashlight. */
  enabled: boolean;
  /** It is on when a map starts. */
  startOn: boolean;
  /** How bright, 10 to 200 (100 = normal). */
  brightness: number;
  /** How far it reaches, in map cells. */
  range: number;
  /** How wide the beam is, in degrees. */
  width: number;
  /** How soft the beam's edge is, 0 (sharp) to 100 (very soft). */
  softness: number;
  /** The light's colour. */
  color: string;
  /** How much it flickers, 0 (steady) to 100. */
  flicker: number;
  /** The battery runs down (off: it never runs out). */
  battery: boolean;
  /** Seconds of light from a full battery. */
  capacity: number;
  /** How much a battery pickup puts back, in percent of a full battery. */
  pickup: number;
  /** How fast a recharge station fills the battery, in percent a second. */
  recharge: number;
  /** A click when it is turned on or off. */
  sound: boolean;
  /** It stays on during cutscenes (off: it goes out while a cutscene plays). */
  inCutscenes: boolean;
  /** It stays on when the player dies. */
  onDeath: boolean;
}

export const FLASHLIGHT_LIMITS = {
  brightness: [10, 200],
  range: [3, 40],
  width: [10, 100],
  softness: [0, 100],
  flicker: [0, 100],
  capacity: [10, 1800],
  pickup: [5, 100],
  recharge: [1, 100],
} as const satisfies Record<string, readonly [number, number]>;

type Look = Pick<FlashlightSettings, 'brightness' | 'range' | 'width' | 'softness' | 'color' | 'flicker'>;

export const FLASHLIGHT_PRESETS: Record<FlashlightPreset, { name: string; hint: string; look: Look; battery?: Partial<FlashlightSettings> }> = {
  standard: { name: 'Standard', hint: 'A good all-round torch.', look: { brightness: 100, range: 14, width: 38, softness: 45, color: '#fff4dc', flicker: 0 } },
  narrow: { name: 'Narrow spotlight', hint: 'A tight beam that reaches far.', look: { brightness: 120, range: 24, width: 18, softness: 25, color: '#fff8e8', flicker: 0 } },
  wide: { name: 'Wide', hint: 'Lights a lot of the room, but not far.', look: { brightness: 85, range: 10, width: 72, softness: 60, color: '#fff2d6', flicker: 0 } },
  weak: { name: 'Weak emergency light', hint: 'Dim and yellow: just enough to find the way.', look: { brightness: 45, range: 7, width: 34, softness: 70, color: '#ffd9a0', flicker: 6 } },
  bright: { name: 'High-intensity', hint: 'Very bright white light.', look: { brightness: 170, range: 28, width: 42, softness: 35, color: '#ffffff', flicker: 0 } },
  futuristic: { name: 'Futuristic', hint: 'A cold blue-white light with a crisp edge.', look: { brightness: 120, range: 18, width: 40, softness: 15, color: '#bfe8ff', flicker: 0 } },
  colored: { name: 'Coloured', hint: 'A red light; pick any colour below.', look: { brightness: 95, range: 14, width: 40, softness: 45, color: '#ff5a4a', flicker: 0 } },
  horror: { name: 'Flickering horror', hint: 'Warm, a little weak, and it flickers now and then.', look: { brightness: 75, range: 11, width: 36, softness: 55, color: '#fff0d0', flicker: 35 } },
  damaged: { name: 'Damaged', hint: 'Dim and unreliable: it flickers a lot.', look: { brightness: 60, range: 9, width: 30, softness: 65, color: '#ffe0b0', flicker: 70 } },
  rechargeable: {
    name: 'Rechargeable',
    hint: 'A standard torch whose battery runs down. Batteries and recharge stations fill it.',
    look: { brightness: 100, range: 14, width: 38, softness: 45, color: '#fff4dc', flicker: 0 },
    battery: { battery: true, capacity: 180 },
  },
};

export const FLASHLIGHT_PRESET_IDS = Object.keys(FLASHLIGHT_PRESETS) as FlashlightPreset[];

export const DEFAULT_FLASHLIGHT: FlashlightSettings = {
  enabled: true,
  startOn: false,
  ...FLASHLIGHT_PRESETS.standard.look,
  battery: false,
  capacity: 180,
  pickup: 35,
  recharge: 20,
  sound: true,
  inCutscenes: true,
  onDeath: false,
};

/** The preset these numbers match, or null ("Custom"). */
export function flashlightPreset(s: FlashlightSettings): FlashlightPreset | null {
  for (const id of FLASHLIGHT_PRESET_IDS) {
    const p = FLASHLIGHT_PRESETS[id];
    const look = (Object.keys(p.look) as (keyof Look)[]).every((k) => s[k] === p.look[k]);
    if (look && s.battery === !!p.battery?.battery) return id;
  }
  return null;
}

/** The settings with a preset's look (and battery choice) applied. */
export function applyFlashlightPreset(s: FlashlightSettings, id: FlashlightPreset): FlashlightSettings {
  const p = FLASHLIGHT_PRESETS[id];
  return { ...s, ...p.look, battery: false, ...p.battery };
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const num = (v: unknown, [lo, hi]: readonly [number, number], fallback: number): number =>
  Math.max(lo, Math.min(hi, typeof v === 'number' && Number.isFinite(v) ? v : fallback));
const bool = (v: unknown, fallback: boolean): boolean => (typeof v === 'boolean' ? v : fallback);

/** Repair flashlight settings read from a file. */
export function normalizeFlashlight(raw: unknown): FlashlightSettings {
  const d = DEFAULT_FLASHLIGHT;
  const r = isObj(raw) ? raw : {};
  const L = FLASHLIGHT_LIMITS;
  return {
    enabled: bool(r.enabled, d.enabled),
    startOn: bool(r.startOn, d.startOn),
    brightness: Math.round(num(r.brightness, L.brightness, d.brightness)),
    range: Math.round(num(r.range, L.range, d.range) * 2) / 2,
    width: Math.round(num(r.width, L.width, d.width)),
    softness: Math.round(num(r.softness, L.softness, d.softness)),
    color: typeof r.color === 'string' && /^#[0-9a-f]{6}$/i.test(r.color) ? r.color.toLowerCase() : d.color,
    flicker: Math.round(num(r.flicker, L.flicker, d.flicker)),
    battery: bool(r.battery, d.battery),
    capacity: Math.round(num(r.capacity, L.capacity, d.capacity)),
    pickup: Math.round(num(r.pickup, L.pickup, d.pickup)),
    recharge: Math.round(num(r.recharge, L.recharge, d.recharge)),
    sound: bool(r.sound, d.sound),
    inCutscenes: bool(r.inCutscenes, d.inCutscenes),
    onDeath: bool(r.onDeath, d.onDeath),
  };
}
