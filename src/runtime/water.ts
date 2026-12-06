/**
 * Water in the game: where it is, its surface (a see-through, gently waving
 * layer drawn after the solid world), and its pictures. The water, splash and
 * bubble pictures are drawn here in code, so they are original to this project.
 */
import { WADE_DEPTH, WATER_COLORS, type Water, type WaterColor } from '../project/types';
import { columnIndex, spanAt, type Space } from '../project/space';
import { WATER_LOOKS } from '../project/water';
import { MeshBuilder, UNIT, lightFxCode, type LayerOf } from './mesh';
import type { GameImage } from './textures';

/** Seconds of breath underwater before drowning starts. */
export const AIR_TIME = 12;
/** Drowning: damage every DROWN_EVERY seconds once the breath runs out. */
export const DROWN_DAMAGE = 10;
export const DROWN_EVERY = 1;
/** Swimming up or down (Space / C), height steps per second. */
export const SWIM_RISE = 12;
/** Sinking slowly underwater with no controls held, height steps per second. */
export const SWIM_SINK = 1.2;
/** Swimming speed compared with walking. */
export const SWIM_SPEED = 0.6;
/** Projectiles in water fly this much slower. */
export const WATER_DRAG = 0.45;

/** The water at a point, for something whose feet are at height z. */
export interface WaterHere {
  span: number;
  /** Height of the surface (height steps). */
  top: number;
  /** Where a swimmer's feet are when floating at the top (NaN: too shallow to swim). */
  swimTop: number;
  water: Water;
  /** Deep enough to swim in. */
  deep: boolean;
}

/** The water at (x, y) around height z (feet), or null when that point is dry or above the surface. */
export function waterIn(space: Space, x: number, y: number, z: number): WaterHere | null {
  const cx = Math.floor(x);
  const cy = Math.floor(y);
  const s = spanAt(space, cx, cy, z + 0.01);
  if (s < 0) return null;
  const top = space.waterTop[s];
  if (Number.isNaN(top) || z >= top) return null;
  const water = space.level.floors[space.floorOf[s]]?.cells[columnIndex(space, cx, cy)]?.water;
  if (!water) return null;
  const swimTop = space.swimTop[s];
  return { span: s, top, swimTop, water, deep: water.depth > WADE_DEPTH && !Number.isNaN(swimTop) };
}

/** Is the point (x, y, z) under water (a camera, a projectile, a bubble)? */
export function underWater(space: Space, x: number, y: number, z: number): WaterHere | null {
  const cx = Math.floor(x);
  const cy = Math.floor(y);
  const c = columnIndex(space, cx, cy);
  if (c < 0) return null;
  for (let s = space.first[c]; s < space.first[c] + space.count[c]; s++) {
    const top = space.waterTop[s];
    if (Number.isNaN(top) || z < space.bottom[s] - 0.01 || z >= Math.min(top, space.top[s] + 0.01)) continue;
    const water = space.level.floors[space.floorOf[s]]?.cells[c]?.water;
    if (water) return { span: s, top, swimTop: space.swimTop[s], water, deep: water.depth > WADE_DEPTH && !Number.isNaN(space.swimTop[s]) };
  }
  return null;
}

/** Does the map have any water? Which colours? */
export function waterColors(space: Space): Set<WaterColor> {
  const out = new Set<WaterColor>();
  for (const f of space.level.floors) for (const c of f.cells) if (c.kind === 'floor' && c.water) out.add(c.water.color);
  return out;
}

const SIDES = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
] as const;

/**
 * The water's surfaces: a flat top in each cell (unless the water fills the
 * room to its ceiling), and sides where the water stands higher than the open
 * space beside it. Drawn see-through after the rest of the world.
 */
export function buildWaterMesh(space: Space, layerOf: LayerOf, out = new MeshBuilder(256)): number {
  const { level, width, height } = space;
  for (let z = 0; z < height; z++)
    for (let x = 0; x < width; x++) {
      const c = z * width + x;
      const end = space.first[c] + space.count[c];
      for (let s = space.first[c]; s < end; s++) {
        const top = space.waterTop[s];
        if (Number.isNaN(top)) continue;
        const cell = level.floors[space.floorOf[s]]?.cells[c];
        const w = cell?.water;
        if (!cell || !w) continue;
        const layer = layerOf(`water_${w.color}`);
        // Burning water glows a little in the dark.
        const light = Math.max(cell.light / 100, w.hazard === 'lava' ? 1.1 : w.hazard ? 0.7 : 0);
        const outdoor = Number.isFinite(space.top[s]) ? 0 : 1;
        const code = lightFxCode(cell, x, z);
        const fx = (code & 8 ? code : code + 8) || 8;
        const surf = Math.min(top, space.top[s]);
        if (top < space.top[s] - 1e-6) out.flat(x, z, top * UNIT, layer, light, outdoor, 1, fx);
        for (const [dx, dz] of SIDES) {
          const nx = x + dx;
          const nz = z + dz;
          if (nx < 0 || nz < 0 || nx >= width || nz >= height) continue;
          const nc = nz * width + nx;
          for (let t = space.first[nc]; t < space.first[nc] + space.count[nc]; t++) {
            const nTop = space.waterTop[t];
            const air = Number.isNaN(nTop) ? space.bottom[t] : Math.max(space.bottom[t], nTop);
            const lo = Math.max(space.bottom[s], air);
            const hi = Math.min(surf, space.top[t]);
            if (hi - lo > 1e-6) out.face(x, z, dx, dz, lo * UNIT, hi * UNIT, layer, light * (dx !== 0 ? 0.84 : 1), outdoor, 1, fx);
          }
        }
      }
    }
  return out.indexCount / 6;
}

// ------------------------------------------------------------------ pictures

const SIZE = 64;

function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const rgba = (c: readonly number[], k: number, a: number) =>
  `rgba(${Math.round(Math.min(1, c[0] * k) * 255)}, ${Math.round(Math.min(1, c[1] * k) * 255)}, ${Math.round(Math.min(1, c[2] * k) * 255)}, ${a})`;

function canvas(): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const cv = document.createElement('canvas');
  cv.width = SIZE;
  cv.height = SIZE;
  return [cv, cv.getContext('2d')!];
}

/**
 * A tiling water surface: rings of ripples in four flat shades (retro, no
 * smooth gradients), with a few glints. Every wave repeats a whole number of
 * times across the picture, so the tiles join without seams.
 */
function drawWater(color: WaterColor): HTMLCanvasElement {
  const look = WATER_LOOKS[color];
  const [cv, g] = canvas();
  const rand = seeded(0x5eed + WATER_COLORS.indexOf(color) * 977);
  const T = Math.PI * 2;
  const shades = [0.62, 0.8, 1, 1.28];
  for (let y = 0; y < SIZE; y += 2)
    for (let x = 0; x < SIZE; x += 2) {
      const u = x / SIZE;
      const v = y / SIZE;
      const wave = Math.sin(T * (2 * u + 0.35 * Math.sin(T * v))) + Math.sin(T * (3 * v + 0.3 * Math.sin(T * 2 * u))) + 0.5 * Math.sin(T * (u + v) * 4);
      const k = Math.max(0, Math.min(3, Math.floor((wave + 2.5) / 1.4)));
      g.fillStyle = rgba(look.surface, shades[k], k === 3 ? Math.min(1, look.alpha + 0.15) : look.alpha);
      g.fillRect(x, y, 2, 2);
    }
  // Glints.
  for (let i = 0; i < 14; i++) {
    g.fillStyle = rgba(look.surface, 1.7, Math.min(1, look.alpha + 0.25));
    g.fillRect(Math.floor(rand() * 32) * 2, Math.floor(rand() * 32) * 2, 2 + (rand() < 0.3 ? 2 : 0), 2);
  }
  return cv;
}

/** A splash, three frames: a crown of drops rising, spreading, falling back. */
function drawSplash(color: WaterColor, frame: number): HTMLCanvasElement {
  const look = WATER_LOOKS[color];
  const [cv, g] = canvas();
  const rand = seeded(0xb10b + frame * 31);
  const pale = color === 'blood' ? look.surface : look.surface.map((v) => v * 0.45 + 0.55);
  const drops = 22 - frame * 4;
  for (let i = 0; i < drops; i++) {
    const a = (i / drops) * Math.PI + rand() * 0.4;
    const spread = 10 + frame * 7 + rand() * 6;
    const rise = (frame === 2 ? 14 : 22 + frame * 10) * (0.6 + rand() * 0.5);
    const x = 32 + Math.cos(a) * spread;
    const y = 62 - Math.sin(a) * rise * (frame === 2 ? 0.6 : 1);
    const s = rand() < 0.35 ? 4 : 2;
    g.fillStyle = rgba(pale, i % 4 === 0 ? 1.25 : 1, 1);
    g.fillRect(Math.round(x / 2) * 2, Math.round(y / 2) * 2, s, s);
  }
  // The column of water in the middle, on the first two frames.
  if (frame < 2) {
    g.fillStyle = rgba(pale, 1.1, 1);
    const h = frame === 0 ? 18 : 28;
    g.fillRect(28, 64 - h, 8, h);
    g.fillRect(26, 62, 12, 2);
  }
  return cv;
}

/** Bubbles, three frames: rings that wobble as they rise. */
function drawBubbles(frame: number): HTMLCanvasElement {
  const [cv, g] = canvas();
  const rand = seeded(0xbb1e5);
  g.lineWidth = 2;
  for (let i = 0; i < 5; i++) {
    const r = 3 + Math.floor(rand() * 4);
    const x = 14 + rand() * 36 + Math.sin(frame * 2 + i) * 3;
    const y = 50 - i * 9 - frame * 2;
    g.strokeStyle = 'rgba(225, 245, 255, 1)';
    g.beginPath();
    g.arc(Math.round(x), Math.round(y), r, 0, Math.PI * 2);
    g.stroke();
    g.fillStyle = 'rgba(255, 255, 255, 1)';
    g.fillRect(Math.round(x - r / 2), Math.round(y - r / 2), 2, 2);
  }
  return cv;
}

/** The pictures the map's water needs: its surfaces, splashes and bubbles. */
export function waterImages(colors: Iterable<WaterColor>): GameImage[] {
  const out: GameImage[] = [];
  const list = [...colors];
  if (!list.length || typeof document === 'undefined') return out;
  for (const c of list) {
    out.push({ id: `water_${c}`, source: drawWater(c) });
    for (let f = 0; f < 3; f++) out.push({ id: `fx_splash_${c}${f}`, source: drawSplash(c, f) });
  }
  for (let f = 0; f < 3; f++) out.push({ id: `fx_bubble${f}`, source: drawBubbles(f) });
  return out;
}
