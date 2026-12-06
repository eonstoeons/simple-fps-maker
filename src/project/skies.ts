/**
 * The four skies a map can have where its ceiling is open: what the sky looks
 * like, how it lights everything under it, and the fog colour that suits it.
 * Shared by the editor (the swatches) and the game (the sky shader and light).
 */

export type SkyId = 'sunny' | 'cloudy' | 'dusk' | 'night';

export const SKY_IDS: readonly SkyId[] = ['sunny', 'cloudy', 'dusk', 'night'];

type Rgb = readonly [number, number, number];

export interface SkyDef {
  id: SkyId;
  name: string;
  hint: string;
  /** Colour straight up and at the horizon. */
  zenith: Rgb;
  horizon: Rgb;
  /** The sun (or the moon at night): colour, height above the horizon (0 to 1), size, glow. */
  sun: Rgb;
  sunHeight: number;
  sunSize: number;
  sunGlow: number;
  /** How much of the sky the clouds cover (0 to 1) and their colour. */
  clouds: number;
  cloudColor: Rgb;
  /** How many stars show (0 to 1). */
  stars: number;
  /** Light on everything under the open sky (multiplies each cell's own light). */
  light: Rgb;
  /** Fog colour that blends far-away outdoor things into this sky. */
  fog: string;
}

export const SKIES: Record<SkyId, SkyDef> = {
  sunny: {
    id: 'sunny',
    name: 'Sunny',
    hint: 'A clear blue sky with a bright sun. Open areas are brightly lit.',
    zenith: [0.16, 0.38, 0.78],
    horizon: [0.62, 0.78, 0.93],
    sun: [1.0, 0.96, 0.82],
    sunHeight: 0.55,
    sunSize: 0.9994,
    sunGlow: 0.35,
    clouds: 0.22,
    cloudColor: [0.97, 0.97, 1.0],
    stars: 0,
    light: [1.12, 1.08, 0.98],
    fog: '#9fbbd8',
  },
  cloudy: {
    id: 'cloudy',
    name: 'Cloudy',
    hint: 'A grey, overcast sky. Open areas are evenly lit, a little dull.',
    zenith: [0.38, 0.41, 0.46],
    horizon: [0.6, 0.62, 0.65],
    sun: [0.75, 0.76, 0.78],
    sunHeight: 0.45,
    sunSize: 1,
    sunGlow: 0.12,
    clouds: 0.9,
    cloudColor: [0.5, 0.52, 0.56],
    stars: 0,
    light: [0.8, 0.82, 0.86],
    fog: '#7d838b',
  },
  dusk: {
    id: 'dusk',
    name: 'Dusk',
    hint: 'The sun is setting: an orange horizon under a darkening sky. Open areas are dim and warm.',
    zenith: [0.1, 0.09, 0.26],
    horizon: [0.93, 0.44, 0.2],
    sun: [1.0, 0.62, 0.3],
    sunHeight: 0.04,
    sunSize: 0.9986,
    sunGlow: 0.9,
    clouds: 0.38,
    cloudColor: [0.55, 0.27, 0.32],
    stars: 0.25,
    light: [0.82, 0.58, 0.48],
    fog: '#4e3036',
  },
  night: {
    id: 'night',
    name: 'Night',
    hint: 'A dark sky with stars and a pale moon. Open areas are dark: light them with bright cells.',
    zenith: [0.012, 0.018, 0.045],
    horizon: [0.045, 0.055, 0.095],
    sun: [0.78, 0.82, 0.95],
    sunHeight: 0.4,
    sunSize: 0.9996,
    sunGlow: 0.06,
    clouds: 0.18,
    cloudColor: [0.07, 0.08, 0.11],
    stars: 1,
    light: [0.3, 0.34, 0.5],
    fog: '#07090e',
  },
};

/** Older projects stored a picture name ("sky_night"); anything unknown becomes night, the old look. */
export function normalizeSky(raw: unknown): SkyId {
  return typeof raw === 'string' && (SKY_IDS as readonly string[]).includes(raw) ? (raw as SkyId) : 'night';
}

/** A CSS gradient of the sky, for the editor's swatches. */
export function skyGradient(id: SkyId): string {
  const s = SKIES[id];
  const css = (c: Rgb) => `rgb(${c.map((v) => Math.round(Math.min(1, v) * 255)).join(' ')})`;
  return `linear-gradient(to bottom, ${css(s.zenith)}, ${css(s.horizon)})`;
}
