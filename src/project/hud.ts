/**
 * The game's HUD (heads-up display), as the creator sets it in Game settings →
 * HUD: its look (one of eight styles: the same information in different
 * frames, colours and type), the crosshair, and which helpers are shown (hit
 * markers, damage direction, low health and ammo warnings, a compass strip, a minimap,
 * objectives, enemy health, the collectibles counter, the boss bar's look) and
 * the end credits.
 *
 * Players can still change some of it for themselves (their crosshair, HUD
 * size, colours for colour blindness, calmer screen): see src/player/prefs.ts.
 * Everything here is plain JSON with sensible defaults, so an old project
 * without HUD settings plays exactly as before plus the new helpers.
 */
import type { GameSettings } from './types';

export type HudStyle = 'standard' | 'boomer' | 'pixel' | 'military' | 'minimal' | 'scifi' | 'horror' | 'fantasy';

export const HUD_STYLES: readonly { id: HudStyle; name: string; about: string }[] = [
  { id: 'standard', name: 'Standard', about: 'Clean boxes in the corners, big numbers. The look games have had so far.' },
  { id: 'boomer', name: 'Classic shooter', about: 'A full-width status bar along the bottom, like the 90s shooters: riveted metal, big red numbers.' },
  { id: 'pixel', name: 'Retro pixel', about: 'Chunky pixel frames and blocky pixel numbers, like an old console.' },
  { id: 'military', name: 'Military', about: 'Thin olive lines, corner brackets and stencil letters.' },
  { id: 'minimal', name: 'Minimal', about: 'No frames at all: small numbers with a shadow, nothing else on screen.' },
  { id: 'scifi', name: 'Sci-fi', about: 'Glowing cyan panels with cut corners and segmented bars.' },
  { id: 'horror', name: 'Horror', about: 'Dark, worn and quiet: old serif letters, a dim red glow, a vignette round the edges.' },
  { id: 'fantasy', name: 'Fantasy', about: 'Gold-trimmed dark panels, serif letters and a red health orb.' },
];

export type CrosshairStyle = 'dot' | 'cross' | 'circle' | 'none';

export const CROSSHAIRS: readonly { id: CrosshairStyle; name: string }[] = [
  { id: 'dot', name: 'Dot' },
  { id: 'cross', name: 'Cross' },
  { id: 'circle', name: 'Circle' },
  { id: 'none', name: 'None' },
];

/** The boss health bar's look. 'auto' follows the HUD style. */
export type BossBarStyle = 'auto' | 'classic' | 'segmented' | 'thin' | 'ornate';

export const BOSS_BARS: readonly { id: BossBarStyle; name: string; about: string }[] = [
  { id: 'auto', name: 'Match the HUD', about: 'The boss bar takes the look of the HUD style.' },
  { id: 'classic', name: 'Classic', about: 'A red bar with the name above it.' },
  { id: 'segmented', name: 'Segmented', about: 'Ten blocks that go out one by one.' },
  { id: 'thin', name: 'Thin line', about: 'A thin line under the name; quiet.' },
  { id: 'ornate', name: 'Ornate', about: 'A thick bar in a gold frame, with the name on a banner.' },
];

export interface HudSettings {
  style: HudStyle;
  crosshair: CrosshairStyle;
  /** The crosshair's colour, '#rrggbb'. */
  crosshairColor: string;
  /** The crosshair's size, in percent (50 to 200). */
  crosshairSize: number;
  /** A small cross flashes on the crosshair when a shot hits (red when it kills). */
  hitMarkers: boolean;
  /** Red marks at the edge of the screen show which way an attack came from. */
  damageMarkers: boolean;
  /** Health and ammunition flash a warning when they run low. */
  warnings: boolean;
  /** A compass strip across the top of the screen (it also shows where objectives are). */
  compass: boolean;
  /** A small round map in the top right corner, turning with the player. */
  minimap: boolean;
  /** The map's objectives on screen (top left), with a marker on the one to do next. */
  objectives: boolean;
  /** A health bar over an enemy the player has just hit. */
  enemyHealth: boolean;
  /** "Collected 3 of 10" for the map's artifacts that can be taken. */
  collectibles: boolean;
  /** The screen shakes a little when the player is hurt (players can turn it off). */
  shake: boolean;
  bossBar: BossBarStyle;
  /** End credits, rolled when the player finishes the game (blank: none). One line per line. */
  credits: string;
}

export const DEFAULT_HUD: HudSettings = {
  style: 'standard',
  crosshair: 'dot',
  crosshairColor: '#ffecc8',
  crosshairSize: 100,
  hitMarkers: true,
  damageMarkers: true,
  warnings: true,
  compass: false,
  minimap: false,
  objectives: true,
  enemyHealth: false,
  collectibles: true,
  shake: true,
  bossBar: 'auto',
  credits: '',
};

export const HUD_LIMITS = { crosshairSize: [50, 200] } as const;

/** Health at or below this is low (a warning, and the number pulses). */
export const LOW_HEALTH = 25;

/** Is the magazine low? A quarter or less of it left (at least 1 round short), or nothing left at all. */
export function ammoLow(ammo: number | null, magazine: number, reserve: number | null): 'empty' | 'low' | null {
  if (ammo === null) return null;
  if (ammo === 0 && (reserve ?? 0) === 0) return 'empty';
  if (magazine > 1 && ammo <= Math.max(1, Math.floor(magazine / 4))) return 'low';
  return null;
}

const HEX = /^#[0-9a-fA-F]{6}$/;
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const bool = (v: unknown, d: boolean) => (typeof v === 'boolean' ? v : d);
const oneOf = <T extends string>(v: unknown, list: readonly { id: T }[], d: T): T => (list.some((x) => x.id === v) ? (v as T) : d);

/** Repair HUD settings read from a file (anything missing or wrong gets its default). */
export function normalizeHud(raw: unknown): HudSettings {
  const r = isObj(raw) ? raw : {};
  const d = DEFAULT_HUD;
  const size = typeof r.crosshairSize === 'number' && Number.isFinite(r.crosshairSize) ? Math.round(r.crosshairSize) : d.crosshairSize;
  return {
    style: oneOf(r.style, HUD_STYLES, d.style),
    crosshair: oneOf(r.crosshair, CROSSHAIRS, d.crosshair),
    crosshairColor: typeof r.crosshairColor === 'string' && HEX.test(r.crosshairColor) ? r.crosshairColor.toLowerCase() : d.crosshairColor,
    crosshairSize: Math.max(HUD_LIMITS.crosshairSize[0], Math.min(HUD_LIMITS.crosshairSize[1], size)),
    hitMarkers: bool(r.hitMarkers, d.hitMarkers),
    damageMarkers: bool(r.damageMarkers, d.damageMarkers),
    warnings: bool(r.warnings, d.warnings),
    compass: bool(r.compass, d.compass),
    minimap: bool(r.minimap, d.minimap),
    objectives: bool(r.objectives, d.objectives),
    enemyHealth: bool(r.enemyHealth, d.enemyHealth),
    collectibles: bool(r.collectibles, d.collectibles),
    shake: bool(r.shake, d.shake),
    bossBar: oneOf(r.bossBar, BOSS_BARS, d.bossBar),
    credits: typeof r.credits === 'string' ? r.credits.slice(0, 6000) : d.credits,
  };
}

/** A game's HUD settings (projects made before the HUD tab have none: the defaults). */
export function hudOf(settings: Pick<GameSettings, 'hud'>): HudSettings {
  return settings.hud ?? DEFAULT_HUD;
}

/** The boss bar look to draw for a HUD. */
export function bossBarOf(h: HudSettings): Exclude<BossBarStyle, 'auto'> {
  if (h.bossBar !== 'auto') return h.bossBar;
  switch (h.style) {
    case 'scifi':
    case 'pixel':
      return 'segmented';
    case 'minimal':
    case 'military':
      return 'thin';
    case 'fantasy':
      return 'ornate';
    default:
      return 'classic';
  }
}

/** Compass points every 45 degrees (0 = east, turning right goes south: the map's y points down). */
export const COMPASS_POINTS: readonly { deg: number; label: string }[] = [
  { deg: 0, label: 'E' },
  { deg: 45, label: 'SE' },
  { deg: 90, label: 'S' },
  { deg: 135, label: 'SW' },
  { deg: 180, label: 'W' },
  { deg: 225, label: 'NW' },
  { deg: 270, label: 'N' },
  { deg: 315, label: 'NE' },
];

/** The angle from the view direction to a point, in degrees from -180 to 180 (positive: to the right). */
export function relativeAngle(fromX: number, fromY: number, yawDeg: number, toX: number, toY: number): number {
  const a = (Math.atan2(toY - fromY, toX - fromX) * 180) / Math.PI - yawDeg;
  return ((((a + 180) % 360) + 360) % 360) - 180;
}
