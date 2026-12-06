/**
 * Water: how deep counts as shallow or deep, what each colour looks like, and
 * how a change from the editor or a script applies to a cell's water.
 */
import { HAZARD_KINDS, MAX_WATER_DEPTH, WADE_DEPTH, WATER_COLORS, type HazardKind, type Water, type WaterColor } from './types';

export { WADE_DEPTH };

/** The depth the editor gives new shallow and deep water (height steps; a wall is 8). */
export const SHALLOW_DEPTH = 3;
export const DEEP_DEPTH = 16;

export interface WaterLook {
  name: string;
  /** The surface's colour (0 … 1). */
  surface: [number, number, number];
  /** The colour of the view underwater. */
  under: [number, number, number];
  /** How thick the water is to see through underwater (fog density). */
  thick: number;
  /** How see-through the surface is: 0 (clear glass) … 1 (solid). */
  alpha: number;
  /** The 2D map's tint. */
  map: string;
}

export const WATER_LOOKS: Record<WaterColor, WaterLook> = {
  clear: { name: 'Clear', surface: [0.3, 0.58, 0.78], under: [0.1, 0.3, 0.42], thick: 0.09, alpha: 0.55, map: 'rgba(70, 150, 230, 0.45)' },
  murky: { name: 'Murky', surface: [0.36, 0.42, 0.26], under: [0.15, 0.19, 0.1], thick: 0.2, alpha: 0.75, map: 'rgba(110, 130, 70, 0.5)' },
  sewer: { name: 'Sewer', surface: [0.4, 0.38, 0.16], under: [0.17, 0.16, 0.05], thick: 0.26, alpha: 0.82, map: 'rgba(130, 120, 40, 0.55)' },
  blood: { name: 'Blood', surface: [0.55, 0.05, 0.05], under: [0.26, 0.01, 0.01], thick: 0.3, alpha: 0.86, map: 'rgba(170, 20, 20, 0.55)' },
};

export const isDeep = (w: Water | undefined | null): boolean => !!w && w.depth > WADE_DEPTH;

/**
 * A change to water. `depth` can be 'shallow', 'deep' or a number of height
 * steps. `current: null`, `hazard: null` and `sink: false` take those away.
 */
export interface WaterPatch {
  depth?: number | 'shallow' | 'deep';
  color?: WaterColor;
  current?: { angle: number; speed: number } | null;
  hazard?: HazardKind | null;
  sink?: boolean;
}

/** Water with the change made (a cell with no water gets shallow, clear water first). */
export function patchWater(cur: Water | undefined, patch: WaterPatch): Water {
  const w: Water = { ...(cur ?? { depth: SHALLOW_DEPTH, color: 'clear' }) };
  if (patch.depth !== undefined) {
    const d = patch.depth === 'shallow' ? SHALLOW_DEPTH : patch.depth === 'deep' ? DEEP_DEPTH : Math.round(patch.depth);
    w.depth = Math.max(1, Math.min(MAX_WATER_DEPTH, Number.isFinite(d) ? d : SHALLOW_DEPTH));
  }
  if (patch.color && WATER_COLORS.includes(patch.color)) w.color = patch.color;
  if (patch.current !== undefined) {
    const speed = patch.current ? Math.max(0, Math.min(8, Math.round(patch.current.speed * 10) / 10)) : 0;
    if (patch.current && speed > 0) w.current = { angle: ((Math.round(patch.current.angle) % 360) + 360) % 360, speed };
    else delete w.current;
  }
  if (patch.hazard !== undefined) {
    if (patch.hazard && HAZARD_KINDS.includes(patch.hazard)) w.hazard = patch.hazard;
    else delete w.hazard;
  }
  if (patch.sink !== undefined) {
    if (patch.sink) w.sink = true;
    else delete w.sink;
  }
  return w;
}

/** Compass names for a current's direction (0 east, 90 south, as angles on the map). */
export const CURRENT_DIRECTIONS: { angle: number; name: string }[] = [
  { angle: 0, name: 'East' },
  { angle: 90, name: 'South' },
  { angle: 180, name: 'West' },
  { angle: 270, name: 'North' },
];

/** A direction word ('north') or an angle, as an angle. */
export function currentAngle(v: unknown): number {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  const name = String(v ?? '').toLowerCase();
  const map: Record<string, number> = { east: 0, e: 0, south: 90, s: 90, west: 180, w: 180, north: 270, n: 270 };
  return map[name] ?? 0;
}
