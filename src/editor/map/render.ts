/**
 * Draws the top-down map of one floor: textures, walls with a raised look,
 * step and ledge edges, doors, stairs arrows, heights, problems, selection,
 * things and the preview of whatever tool is being dragged. The floor below
 * shows through faintly where nothing is built, and through openings.
 */
import { doorAxis } from '../../project/ops';
import { angleDir, isMarker, MARKER_COLORS, thingInfo } from '../../project/things';
import { isFoe } from '../../project/rules';
import { storedOrder } from '../../project/checkpoints';
import { checkpointMarks } from '../checkpointMarks';
import { spawnMarks } from '../spawnMarks';
import { getSprite } from '../../assets/builtin';
import { OPEN, SKY, type Cell, type CellPos, type Floor, type Level, type Rect, type Thing, type ThingType } from '../../project/types';
import type { Hover } from '../hover';
import type { Layers, Selection, View } from '../types';
import type { TextureCache } from './textureCache';
import { WADE_DEPTH } from '../../project/types';
import { WATER_LOOKS } from '../../project/water';
import { floorHazard } from '../../project/powers';
import { comesUpInto, floorStairs } from '../../project/stairs';

export interface Ghost {
  /** Dashed outline of the shape being drawn. */
  outline?: Rect;
  /** Cells the tool will affect (brush footprint, stairs). */
  cells?: CellPos[];
  /** Short text next to the cursor, e.g. "6 × 4 room". */
  label?: string;
  labelAt?: CellPos;
  /** Numbers to draw in cells (stair heights). */
  numbers?: { x: number; y: number; text: string }[];
  tone?: 'normal' | 'invalid';
  /** A second line under the label (stairs: how long and wide, where they start and end). */
  detail?: string;
  /**
   * Stairs: each stair as the 3D view draws it, its top at `top` (height steps, from the map's ground level), and a
   * riser on each side (0 east, 90 south, 180 west, 270 north) where the floor beside it is lower, down to `bottom`.
   * `n`: how far along the stairs it is (0 where they start); the first and last are marked.
   */
  steps?: { x: number; y: number; top: number; n: number; risers: { side: number; bottom: number }[] }[];
}

export interface DrawParams {
  /** The floor being drawn. */
  level: Floor;
  /** The floor under it, drawn faintly (or null). */
  below: Floor | null;
  /** The map's rain setting: rain is drawn on open-sky cells. */
  rain: boolean;
  view: View;
  width: number;
  height: number;
  layers: Layers;
  textures: TextureCache;
  selection: Selection;
  hover: Hover | null;
  /** 1 for cells to mark as problems (e.g. unreachable). */
  problemCells: Uint8Array | null;
  /** Cells to flash (a problem the user clicked on). */
  highlight: number[] | null;
  ghost: Ghost | null;
  /** Hide the hover outline (e.g. while panning). */
  hideHover?: boolean;
  /** A switch or button whose door links are being edited: door cells are marked to click. */
  linking?: string | null;
}

export const COLORS = {
  outside: '#08090b',
  mapBg: '#0e1013',
  grid: 'rgba(255,255,255,0.045)',
  gridMajor: 'rgba(255,255,255,0.11)',
  accent: '#f2a33a',
  accentFill: 'rgba(242,163,58,0.17)',
  step: 'rgba(242,190,90,0.75)',
  ledge: 'rgba(255,92,64,0.95)',
  ceilingStep: 'rgba(140,190,255,0.8)',
  start: '#46d98a',
  exit: '#ffcc33',
  key: { red: '#e5484d', blue: '#3e8ef7', yellow: '#f5c400' } as Record<string, string>,
};

let hatchPattern: CanvasPattern | null = null;
function hatch(ctx: CanvasRenderingContext2D): CanvasPattern | null {
  if (hatchPattern) return hatchPattern;
  const c = document.createElement('canvas');
  c.width = 8;
  c.height = 8;
  const g = c.getContext('2d')!;
  g.strokeStyle = 'rgba(255,70,60,0.55)';
  g.lineWidth = 2;
  g.beginPath();
  g.moveTo(-2, 10);
  g.lineTo(10, -2);
  g.moveTo(6, 10);
  g.lineTo(10, 6);
  g.moveTo(-2, 2);
  g.lineTo(2, -2);
  g.stroke();
  hatchPattern = ctx.createPattern(c, 'repeat');
  return hatchPattern;
}

function surface(cell: Cell, ceilings: boolean): string {
  return ceilings ? cell.ceiling : cell.floor;
}

export function drawMap(ctx: CanvasRenderingContext2D, p: DrawParams): void {
  const { level, view, width, height, layers, textures } = p;
  const z = view.zoom;
  const W = level.width;
  ctx.imageSmoothingEnabled = false;
  ctx.fillStyle = COLORS.outside;
  ctx.fillRect(0, 0, width, height);

  // Map area.
  const mx = view.x;
  const my = view.y;
  ctx.fillStyle = COLORS.mapBg;
  ctx.fillRect(mx, my, level.width * z, level.height * z);

  const x0 = Math.max(0, Math.floor(-mx / z));
  const y0 = Math.max(0, Math.floor(-my / z));
  const x1 = Math.min(level.width - 1, Math.floor((width - mx) / z));
  const y1 = Math.min(level.height - 1, Math.floor((height - my) / z));
  if (x1 < x0 || y1 < y0) {
    drawBorder(ctx, p);
    return;
  }

  const detail = z >= 7;
  const cellAt = (x: number, y: number): Cell | null => (x < 0 || y < 0 || x >= level.width || y >= level.height ? null : level.cells[y * W + x]);

  const below = layers.below !== false ? p.below : null;
  const ghostBelow = (x: number, y: number, px: number, py: number, alpha: number) => {
    const b = below!.cells[y * W + x];
    if (b.kind === 'empty') return;
    ctx.globalAlpha = alpha;
    ctx.fillStyle = b.kind === 'wall' ? shade(textures.avg(b.wall), 0.55) : textures.avg(b.floor === OPEN ? b.wall : b.floor);
    ctx.fillRect(px, py, z + 0.5, z + 0.5);
    ctx.globalAlpha = 1;
  };

  // 1. Surfaces.
  for (let y = y0; y <= y1; y++)
    for (let x = x0; x <= x1; x++) {
      const c = level.cells[y * W + x];
      const px = mx + x * z;
      const py = my + y * z;
      if (c.kind === 'empty') {
        if (below) ghostBelow(x, y, px, py, 0.26);
        continue;
      }
      if (c.kind === 'floor' && c.floor === OPEN && !layers.ceilings) {
        // An opening: a dark hole with the floor below showing through.
        ctx.fillStyle = '#040506';
        ctx.fillRect(px, py, z + 0.5, z + 0.5);
        if (below) ghostBelow(x, y, px, py, 0.45);
        if (z >= 8) {
          ctx.strokeStyle = 'rgba(120,180,255,0.55)';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(px + z * 0.2, py + z * 0.8);
          ctx.lineTo(px + z * 0.8, py + z * 0.2);
          ctx.stroke();
        }
        continue;
      }
      if (c.kind === 'wall') {
        drawTex(ctx, textures, c.wall, px, py, z, detail);
        ctx.fillStyle = 'rgba(0,0,0,0.16)';
        ctx.fillRect(px, py, z, z);
        if (z >= 10) {
          const b = Math.max(1, Math.round(z / 14));
          ctx.fillStyle = 'rgba(255,255,255,0.16)';
          ctx.fillRect(px, py, z, b);
          ctx.fillRect(px, py, b, z);
          ctx.fillStyle = 'rgba(0,0,0,0.42)';
          ctx.fillRect(px, py + z - b, z, b);
          ctx.fillRect(px + z - b, py, b, z);
        }
        continue;
      }
      const tex = surface(c, layers.ceilings);
      drawTex(ctx, textures, tex, px, py, z, detail);
      // Height tint: higher floors lighter, lower floors darker.
      const h = layers.ceilings ? c.ceilingHeight - 8 : c.floorHeight;
      if (h > 0) {
        ctx.fillStyle = `rgba(255,236,200,${Math.min(0.3, h * 0.035)})`;
        ctx.fillRect(px, py, z, z);
      } else if (h < 0) {
        ctx.fillStyle = `rgba(0,0,0,${Math.min(0.5, -h * 0.06)})`;
        ctx.fillRect(px, py, z, z);
      }
      if (c.light < 100) {
        ctx.fillStyle = `rgba(0,0,0,${((100 - c.light) / 100) * 0.5})`;
        ctx.fillRect(px, py, z, z);
      }
      if (p.rain && c.ceiling === SKY && !layers.ceilings && z >= 6) drawRain(ctx, x, y, px, py, z);
    }

  // 2. Edges: room outlines, steps and ledges.
  const lw = Math.max(1, Math.round(z / 12));
  ctx.fillStyle = 'rgba(0,0,0,0.8)';
  for (let y = y0; y <= y1; y++)
    for (let x = x0; x <= x1; x++) {
      const c = level.cells[y * W + x];
      if (c.kind !== 'floor') continue;
      const px = mx + x * z;
      const py = my + y * z;
      const sides: [number, number, number, number, number, number][] = [
        [-1, 0, px, py, lw, z],
        [1, 0, px + z - lw, py, lw, z],
        [0, -1, px, py, z, lw],
        [0, 1, px, py + z - lw, z, lw],
      ];
      for (const [dx, dy, rx, ry, rw, rh] of sides) {
        const n = cellAt(x + dx, y + dy);
        if (!n || n.kind !== 'floor') {
          ctx.fillStyle = 'rgba(0,0,0,0.8)';
          ctx.fillRect(rx, ry, rw, rh);
          continue;
        }
        // Only draw shared edges once, from the lower side.
        const mine = layers.ceilings ? c.ceilingHeight : c.floorHeight;
        const theirs = layers.ceilings ? n.ceilingHeight : n.floorHeight;
        const diff = layers.ceilings ? mine - theirs : theirs - mine;
        if (diff <= 0) continue;
        ctx.fillStyle = layers.ceilings ? COLORS.ceilingStep : diff <= 2 ? COLORS.step : COLORS.ledge;
        ctx.fillRect(rx, ry, rw, rh);
      }
    }

  // 2b. The floor below, over the whole map: its rooms outlined and its stairs marked.
  if (below && !layers.ceilings) drawBelow(ctx, p, below, x0, y0, x1, y1);

  // 3. Doors, stairs arrows, heights.
  const fontPx = Math.max(8, Math.min(13, Math.round(z * 0.36)));
  ctx.font = `600 ${fontPx}px "JetBrains Mono", monospace`;
  ctx.textBaseline = 'top';
  for (let y = y0; y <= y1; y++)
    for (let x = x0; x <= x1; x++) {
      const c = level.cells[y * W + x];
      if (c.kind !== 'floor') continue;
      const px = mx + x * z;
      const py = my + y * z;
      if (c.water && !layers.ceilings) drawWater(ctx, c, px, py, z);
      if (c.window) drawWindow(ctx, p, c, x, y, px, py, z);
      else if (c.door) drawDoor(ctx, p, c, x, y, px, py, z);
      else if (!layers.ceilings && z >= 12 && !c.lift) drawStairArrow(ctx, cellAt, c, x, y, px, py, z);
      if (c.lift || c.secret || floorHazard(c) || c.lightFx) drawSpecial(ctx, c, px, py, z, layers.ceilings);
      if (layers.heights && z >= 16) {
        const text = layers.ceilings ? String(c.ceilingHeight) : String(c.floorHeight);
        ctx.fillStyle = 'rgba(0,0,0,0.65)';
        const tw = ctx.measureText(text).width;
        ctx.fillRect(px + 2, py + 2, tw + 4, fontPx + 2);
        ctx.fillStyle = '#ffe3b0';
        ctx.fillText(text, px + 4, py + 3);
      }
    }

  // 4. Problems.
  if (p.problemCells && layers.problems) {
    const pat = hatch(ctx);
    if (pat) {
      ctx.fillStyle = pat;
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (p.problemCells[y * W + x]) ctx.fillRect(mx + x * z, my + y * z, z, z);
    }
  }

  // 5. Grid.
  if (layers.grid && z >= 6) {
    ctx.lineWidth = 1;
    for (const major of [false, true]) {
      ctx.strokeStyle = major ? COLORS.gridMajor : COLORS.grid;
      ctx.beginPath();
      for (let x = x0; x <= x1 + 1; x++) {
        if ((x % 8 === 0) !== major) continue;
        const sx = Math.round(mx + x * z) + 0.5;
        ctx.moveTo(sx, Math.max(my, 0));
        ctx.lineTo(sx, Math.min(my + level.height * z, height));
      }
      for (let y = y0; y <= y1 + 1; y++) {
        if ((y % 8 === 0) !== major) continue;
        const sy = Math.round(my + y * z) + 0.5;
        ctx.moveTo(Math.max(mx, 0), sy);
        ctx.lineTo(Math.min(mx + level.width * z, width), sy);
      }
      ctx.stroke();
    }
  }
  drawBorder(ctx, p);

  // 6. Highlight (clicked problem), selection.
  if (p.highlight?.length) drawCellSet(ctx, p, p.highlight, 'rgba(255,92,64,0.28)', '#ff5c40');
  if (p.selection.cells.length) drawCellSet(ctx, p, p.selection.cells, COLORS.accentFill, COLORS.accent);

  // 7. Things, and the lines from switches to the doors they work.
  drawLinks(ctx, p);
  // Only the things on screen: a big map can have thousands. (A picture is at least 10 pixels, so it can
  // stick out of its cell into the next ones when zoomed out.)
  const m = 1 + Math.ceil(12 / z);
  const show = (t: Thing) => {
    if (t.x >= x0 - m && t.x <= x1 + 1 + m && t.y >= y0 - m && t.y <= y1 + 1 + m) drawThing(ctx, p, t, p.selection.things.includes(t.id));
  };
  // The player start last, so nothing placed on it (an exit, an object) hides it.
  for (const t of level.things) if (t.type !== 'player_start') show(t);
  for (const t of level.things) if (t.type === 'player_start') show(t);

  // 8. Tool preview and hover.
  if (p.ghost) drawGhost(ctx, p, p.ghost);
  if (p.hover && !p.hideHover && p.hover.x >= 0 && p.hover.y >= 0 && p.hover.x < level.width && p.hover.y < level.height) {
    ctx.strokeStyle = 'rgba(255,255,255,0.75)';
    ctx.lineWidth = 1;
    ctx.strokeRect(Math.round(mx + p.hover.x * z) + 0.5, Math.round(my + p.hover.y * z) + 0.5, Math.round(z) - 1, Math.round(z) - 1);
  }
}

/**
 * Marks for special cells: a lift (cyan box with an up-down arrow and where it goes),
 * a secret (violet "?"), a floor that hurts (a warning triangle) and a light effect (a spark).
 */
/** Water: a tint in its colour; deep water also gets wave marks, and a current an arrow the way it flows. */
function drawWater(ctx: CanvasRenderingContext2D, c: Cell, px: number, py: number, z: number): void {
  const w = c.water!;
  ctx.fillStyle = WATER_LOOKS[w.color].map;
  ctx.fillRect(px, py, z, z);
  if (z < 10) return;
  ctx.strokeStyle = 'rgba(220, 240, 255, 0.75)';
  ctx.lineWidth = Math.max(1, z / 24);
  const waves = w.depth > WADE_DEPTH ? 2 : 1;
  for (let i = 0; i < waves; i++) {
    const y = py + z * (waves === 1 ? 0.62 : 0.52 + i * 0.2);
    ctx.beginPath();
    for (let k = 0; k <= 8; k++) {
      const x = px + z * (0.22 + (k / 8) * 0.56);
      const yy = y + Math.sin((k / 8) * Math.PI * 2) * z * 0.05;
      if (k) ctx.lineTo(x, yy);
      else ctx.moveTo(x, yy);
    }
    ctx.stroke();
  }
  if (w.current && z >= 14) {
    const a = (w.current.angle * Math.PI) / 180;
    const cx = px + z / 2;
    const cy = py + z * 0.3;
    const r = z * 0.2;
    const tx = cx + Math.cos(a) * r;
    const ty = cy + Math.sin(a) * r;
    ctx.beginPath();
    ctx.moveTo(cx - Math.cos(a) * r, cy - Math.sin(a) * r);
    ctx.lineTo(tx, ty);
    ctx.lineTo(tx + Math.cos(a + 2.6) * r * 0.55, ty + Math.sin(a + 2.6) * r * 0.55);
    ctx.moveTo(tx, ty);
    ctx.lineTo(tx + Math.cos(a - 2.6) * r * 0.55, ty + Math.sin(a - 2.6) * r * 0.55);
    ctx.stroke();
  }
}

function drawSpecial(ctx: CanvasRenderingContext2D, c: Cell, px: number, py: number, z: number, ceilings: boolean): void {
  if (z < 8) return;
  const s = z / 32;
  if (c.lift && !ceilings) {
    ctx.strokeStyle = 'rgba(90,215,235,0.95)';
    ctx.lineWidth = Math.max(1, 1.6 * s);
    ctx.strokeRect(px + z * 0.14, py + z * 0.14, z * 0.72, z * 0.72);
    const cx = px + z / 2;
    ctx.beginPath();
    ctx.moveTo(cx, py + z * 0.26);
    ctx.lineTo(cx, py + z * 0.74);
    for (const [ty, dy] of [
      [0.26, 1],
      [0.74, -1],
    ] as const) {
      ctx.moveTo(cx - z * 0.1, py + z * (ty + dy * 0.1));
      ctx.lineTo(cx, py + z * ty);
      ctx.lineTo(cx + z * 0.1, py + z * (ty + dy * 0.1));
    }
    ctx.stroke();
    if (z >= 22) {
      const text = `→${c.lift.to}`;
      ctx.fillStyle = 'rgba(0,0,0,0.65)';
      const tw = ctx.measureText(text).width;
      ctx.fillRect(px + z - tw - 6, py + z - 15 * Math.min(1, s * 1.2) - 3, tw + 4, 15 * Math.min(1, s * 1.2) + 1);
      ctx.fillStyle = '#9feaf7';
      ctx.fillText(text, px + z - tw - 4, py + z - 15 * Math.min(1, s * 1.2) - 2);
    }
  }
  if (c.secret) {
    const r = Math.max(4, z * 0.16);
    const cx = px + z - r - 2;
    const cy = py + r + 2;
    ctx.fillStyle = 'rgba(150,90,255,0.9)';
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
    if (r >= 5) {
      ctx.fillStyle = '#fff';
      ctx.font = `700 ${Math.round(r * 1.5)}px "JetBrains Mono", monospace`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('?', cx, cy + 0.5);
      ctx.textAlign = 'start';
      ctx.textBaseline = 'top';
    }
  }
  const hazard = floorHazard(c);
  if (hazard && !ceilings) {
    const h = Math.max(5, z * 0.22);
    const x0 = px + 3;
    const y0 = py + z - 3;
    ctx.fillStyle = hazard === 'lava' ? '#ff7a1a' : hazard === 'acid' ? '#c8ff2a' : '#6fd04a';
    ctx.strokeStyle = 'rgba(0,0,0,0.8)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x0 + h * 1.15, y0);
    ctx.lineTo(x0 + h * 0.575, y0 - h);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }
  if (c.lightFx) {
    const r = Math.max(3, z * 0.12);
    const cx = px + r + 3;
    const cy = py + r + 3;
    ctx.strokeStyle = '#ffe27a';
    ctx.lineWidth = Math.max(1, 1.4 * s);
    ctx.beginPath();
    for (let k = 0; k < 4; k++) {
      const a = (k * Math.PI) / 4;
      ctx.moveTo(cx - Math.cos(a) * r, cy - Math.sin(a) * r);
      ctx.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
    }
    ctx.stroke();
  }
}

/** Short slanted streaks marking cells that get rained on. */
function drawRain(ctx: CanvasRenderingContext2D, x: number, y: number, px: number, py: number, z: number): void {
  ctx.strokeStyle = 'rgba(170,205,255,0.5)';
  ctx.lineWidth = Math.max(1, z / 24);
  ctx.beginPath();
  for (let k = 0; k < 2; k++) {
    // Fixed pseudo-random spots so the pattern does not flicker while editing.
    const h = ((x * 73856093) ^ (y * 19349663) ^ (k * 83492791)) >>> 0;
    const fx = ((h % 1000) / 1000) * 0.7 + 0.1;
    const fy = (((h >>> 10) % 1000) / 1000) * 0.6 + 0.1;
    ctx.moveTo(px + fx * z, py + fy * z);
    ctx.lineTo(px + (fx - 0.08) * z, py + (fy + 0.25) * z);
  }
  ctx.stroke();
}

function drawBorder(ctx: CanvasRenderingContext2D, p: DrawParams): void {
  const z = p.view.zoom;
  ctx.strokeStyle = 'rgba(255,255,255,0.22)';
  ctx.lineWidth = 1;
  ctx.strokeRect(Math.round(p.view.x) - 0.5, Math.round(p.view.y) - 0.5, p.level.width * z + 1, p.level.height * z + 1);
}

function drawTex(ctx: CanvasRenderingContext2D, textures: TextureCache, id: string, px: number, py: number, z: number, detail: boolean): void {
  const img = detail ? textures.get(id) : null;
  if (img) {
    // Snap to whole pixels so neighbouring cells meet without seams.
    const x = Math.floor(px);
    const y = Math.floor(py);
    ctx.drawImage(img, x, y, Math.floor(px + z) - x, Math.floor(py + z) - y);
  } else {
    ctx.fillStyle = id === SKY ? '#22324d' : textures.avg(id);
    ctx.fillRect(px, py, z + 0.5, z + 0.5);
  }
}

function drawDoor(ctx: CanvasRenderingContext2D, p: DrawParams, c: Cell, x: number, y: number, px: number, py: number, z: number): void {
  const door = c.door!;
  const axis = doorAxis(p.level, { x, y });
  const img = p.textures.get(door.texture);
  const t = Math.max(3, z * 0.3);
  let r: [number, number, number, number];
  if (axis === 'y') r = [px, py + (z - t) / 2, z, t];
  else if (axis === 'x') r = [px + (z - t) / 2, py, t, z];
  else r = [px + z * 0.15, py + z * 0.15, z * 0.7, z * 0.7];
  if (img && z >= 7) ctx.drawImage(img, r[0], r[1], r[2], r[3]);
  else {
    ctx.fillStyle = p.textures.avg(door.texture);
    ctx.fillRect(...r);
  }
  ctx.strokeStyle = 'rgba(0,0,0,0.9)';
  ctx.lineWidth = 1;
  ctx.strokeRect(r[0] + 0.5, r[1] + 0.5, r[2] - 1, r[3] - 1);
  if (door.key) {
    const s = Math.max(3, z * 0.16);
    const cx = px + z / 2;
    const cy = py + z / 2;
    ctx.fillStyle = COLORS.key[door.key];
    ctx.beginPath();
    ctx.moveTo(cx, cy - s);
    ctx.lineTo(cx + s, cy);
    ctx.lineTo(cx, cy + s);
    ctx.lineTo(cx - s, cy);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#000';
    ctx.stroke();
  }
}

/** A window: the wall piece with a pane of glass across it. */
function drawWindow(ctx: CanvasRenderingContext2D, p: DrawParams, c: Cell, x: number, y: number, px: number, py: number, z: number): void {
  const img = p.textures.get(c.wall);
  if (img && z >= 7) ctx.drawImage(img, px, py, z, z);
  else {
    ctx.fillStyle = p.textures.avg(c.wall);
    ctx.fillRect(px, py, z, z);
  }
  const axis = doorAxis(p.level, { x, y });
  const t = Math.max(2, z * 0.22);
  const r: [number, number, number, number] = axis === 'x' ? [px + (z - t) / 2, py + z * 0.1, t, z * 0.8] : [px + z * 0.1, py + (z - t) / 2, z * 0.8, t];
  ctx.fillStyle = 'rgba(150, 215, 255, 0.85)';
  ctx.fillRect(...r);
  ctx.strokeStyle = 'rgba(0,0,0,0.9)';
  ctx.lineWidth = 1;
  ctx.strokeRect(r[0] + 0.5, r[1] + 0.5, r[2] - 1, r[3] - 1);
}

function drawStairArrow(
  ctx: CanvasRenderingContext2D,
  cellAt: (x: number, y: number) => Cell | null,
  c: Cell,
  x: number,
  y: number,
  px: number,
  py: number,
  z: number,
): void {
  // Point "up the stairs": towards a neighbour 1-2 steps higher, when the
  // opposite neighbour is not also higher.
  const dirs: [number, number][] = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ];
  for (const [dx, dy] of dirs) {
    const n = cellAt(x + dx, y + dy);
    const o = cellAt(x - dx, y - dy);
    if (!n || n.kind !== 'floor' || n.door) continue;
    const d = n.floorHeight - c.floorHeight;
    if (d < 1 || d > 2) continue;
    if (o && o.kind === 'floor' && o.floorHeight > c.floorHeight) continue;
    const cx = px + z / 2;
    const cy = py + z / 2;
    const s = z * 0.2;
    ctx.strokeStyle = 'rgba(255,240,210,0.7)';
    ctx.lineWidth = Math.max(1.5, z / 16);
    ctx.beginPath();
    // Chevron pointing along (dx, dy).
    ctx.moveTo(cx - dx * s * 0.5 + dy * s, cy - dy * s * 0.5 + dx * s);
    ctx.lineTo(cx + dx * s * 0.7, cy + dy * s * 0.7);
    ctx.lineTo(cx - dx * s * 0.5 - dy * s, cy - dy * s * 0.5 - dx * s);
    ctx.stroke();
    return;
  }
}

/** Colours of the floor below: its room outlines, and its stairs. */
export const BELOW_COLORS = { outline: 'rgba(110,205,255,0.85)', stairs: 'rgba(196,120,255,0.34)', stairsEdge: 'rgba(214,150,255,0.95)' };

/**
 * The floor below, drawn over this one so it is easy to line things up with it: the outline of its
 * rooms (dashed, cool blue, over the whole map) and its stairs (violet, with an arrow up them and
 * "stairs up from <floor>"). This floor's own cells stay solid under it.
 */
function drawBelow(ctx: CanvasRenderingContext2D, p: DrawParams, below: Floor, x0: number, y0: number, x1: number, y1: number): void {
  const z = p.view.zoom;
  const mx = p.view.x;
  const my = p.view.y;
  const W = below.width;
  const open = (x: number, y: number) => x >= 0 && y >= 0 && x < W && y < below.height && below.cells[y * W + x].kind === 'floor';
  ctx.strokeStyle = BELOW_COLORS.outline;
  ctx.lineWidth = Math.max(1.5, z / 12);
  ctx.setLineDash([Math.max(3, z / 4), Math.max(2, z / 6)]);
  ctx.beginPath();
  for (let y = y0; y <= y1; y++)
    for (let x = x0; x <= x1; x++) {
      if (!open(x, y)) continue;
      const px = mx + x * z;
      const py = my + y * z;
      const edge = (ax: number, ay: number, bx: number, by: number) => {
        ctx.moveTo(ax, ay);
        ctx.lineTo(bx, by);
      };
      if (!open(x - 1, y)) edge(px, py, px, py + z);
      if (!open(x + 1, y)) edge(px + z, py, px + z, py + z);
      if (!open(x, y - 1)) edge(px, py, px + z, py);
      if (!open(x, y + 1)) edge(px, py + z, px + z, py + z);
    }
  ctx.stroke();
  ctx.setLineDash([]);

  for (const run of floorStairs(below).runs) {
    // Only stairs that come up to this floor: stairs that stay in a room below are part of that room.
    if (!comesUpInto(below, p.level, run)) continue;
    let ax = Infinity;
    let ay = Infinity;
    let bx = -Infinity;
    let by = -Infinity;
    for (const i of run.cells) {
      const x = i % W;
      const y = (i - x) / W;
      ax = Math.min(ax, x);
      ay = Math.min(ay, y);
      bx = Math.max(bx, x);
      by = Math.max(by, y);
    }
    if (bx < x0 || ax > x1 || by < y0 || ay > y1) continue;
    ctx.fillStyle = BELOW_COLORS.stairs;
    for (const i of run.cells) ctx.fillRect(mx + (i % W) * z, my + Math.floor(i / W) * z, z, z);
    ctx.strokeStyle = BELOW_COLORS.stairsEdge;
    ctx.lineWidth = Math.max(2, z / 10);
    ctx.strokeRect(mx + ax * z, my + ay * z, (bx - ax + 1) * z, (by - ay + 1) * z);
    // An arrow up the stairs, from the bottom stair to the top one.
    const mid = (row: number[]) => row[Math.floor(row.length / 2)];
    const from = mid(run.rows[0]);
    const to = mid(run.rows[run.rows.length - 1]);
    const fx = mx + ((from % W) + 0.5) * z;
    const fy = my + (Math.floor(from / W) + 0.5) * z;
    const tx = mx + ((to % W) + 0.5) * z;
    const ty = my + (Math.floor(to / W) + 0.5) * z;
    const a = Math.atan2(ty - fy, tx - fx);
    const head = Math.max(5, z * 0.35);
    ctx.lineWidth = Math.max(2, z / 8);
    ctx.beginPath();
    ctx.moveTo(fx, fy);
    ctx.lineTo(tx, ty);
    ctx.moveTo(tx - Math.cos(a - 0.5) * head, ty - Math.sin(a - 0.5) * head);
    ctx.lineTo(tx, ty);
    ctx.lineTo(tx - Math.cos(a + 0.5) * head, ty - Math.sin(a + 0.5) * head);
    ctx.stroke();
    if (z >= 8) {
      const text = `stairs up from ${below.name}`;
      const fontPx = Math.max(10, Math.min(13, Math.round(z * 0.4)));
      ctx.font = `600 ${fontPx}px "JetBrains Mono", monospace`;
      ctx.textBaseline = 'top';
      const tw = ctx.measureText(text).width;
      const lx = Math.min(fx, tx) - 2;
      const ly = my + ay * z - fontPx - 8;
      ctx.fillStyle = 'rgba(20,10,32,0.85)';
      ctx.fillRect(lx, ly, tw + 8, fontPx + 6);
      ctx.fillStyle = '#e8ccff';
      ctx.fillText(text, lx + 4, ly + 3);
    }
  }
}

function drawCellSet(ctx: CanvasRenderingContext2D, p: DrawParams, cells: number[], fill: string, edge: string): void {
  const { level, view } = p;
  const z = view.zoom;
  const W = level.width;
  const set = new Set(cells);
  ctx.fillStyle = fill;
  for (const i of cells) {
    const x = i % W;
    const y = (i - x) / W;
    ctx.fillRect(view.x + x * z, view.y + y * z, z, z);
  }
  ctx.strokeStyle = edge;
  ctx.lineWidth = 2;
  ctx.beginPath();
  for (const i of cells) {
    const x = i % W;
    const y = (i - x) / W;
    const px = view.x + x * z;
    const py = view.y + y * z;
    if (x === 0 || !set.has(i - 1)) {
      ctx.moveTo(px, py);
      ctx.lineTo(px, py + z);
    }
    if (x === W - 1 || !set.has(i + 1)) {
      ctx.moveTo(px + z, py);
      ctx.lineTo(px + z, py + z);
    }
    if (!set.has(i - W)) {
      ctx.moveTo(px, py);
      ctx.lineTo(px + z, py);
    }
    if (!set.has(i + W)) {
      ctx.moveTo(px, py + z);
      ctx.lineTo(px + z, py + z);
    }
  }
  ctx.stroke();
}

const ENEMY_RING = '#e5483b';
/** STY-58: a creature that is no enemy (made friendly, a friend or an animal): a green ring, not the red one. */
const FRIEND_RING = '#3fb950';
const TELE = '#b078ff';
const CHECKPOINT = '#35d6c1';
const LINK = '#5fd3ff';

/** Where a switch or button is drawn: against the wall it hangs on. */
function wallSpot(p: DrawParams, t: Thing): { x: number; y: number } {
  const z = p.view.zoom;
  const { dx, dy } = angleDir(t.angle);
  return { x: p.view.x + (Math.floor(t.x) + 0.5 + dx * 0.3) * z, y: p.view.y + (Math.floor(t.y) + 0.5 + dy * 0.3) * z };
}

function drawLinks(ctx: CanvasRenderingContext2D, p: DrawParams): void {
  const z = p.view.zoom;
  const level = p.level;
  if (p.linking) {
    // Show every door that can be clicked.
    ctx.strokeStyle = LINK;
    ctx.lineWidth = 2;
    ctx.setLineDash([5, 4]);
    level.cells.forEach((c, i) => {
      if (!c.door && !c.lift) return;
      const x = i % level.width;
      const y = (i - x) / level.width;
      ctx.strokeRect(p.view.x + x * z + 2, p.view.y + y * z + 2, z - 4, z - 4);
    });
    ctx.setLineDash([]);
  }
  // Teleporters: a dashed violet line to their destination (when it is on this floor).
  for (const t of level.things) {
    if (t.type !== 'teleporter' || typeof t.props.to !== 'string') continue;
    const d = level.things.find((q) => q.id === t.props.to);
    if (!d) continue;
    ctx.strokeStyle = p.selection.things.includes(t.id) || p.selection.things.includes(d.id) ? TELE : 'rgba(176,120,255,0.4)';
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 5]);
    ctx.beginPath();
    ctx.moveTo(p.view.x + t.x * z, p.view.y + t.y * z);
    ctx.lineTo(p.view.x + d.x * z, p.view.y + d.y * z);
    ctx.stroke();
    ctx.setLineDash([]);
  }
  for (const t of level.things) {
    if (!t.links?.length) continue;
    const strong = p.selection.things.includes(t.id) || p.linking === t.id;
    const from = wallSpot(p, t);
    ctx.strokeStyle = strong ? LINK : 'rgba(95,211,255,0.38)';
    ctx.lineWidth = strong ? 2.5 : 1.5;
    ctx.setLineDash(strong ? [] : [6, 5]);
    ctx.beginPath();
    for (const l of t.links) {
      ctx.moveTo(from.x, from.y);
      ctx.lineTo(p.view.x + (l.x + 0.5) * z, p.view.y + (l.y + 0.5) * z);
    }
    ctx.stroke();
    ctx.setLineDash([]);
    if (strong)
      for (const l of t.links) {
        ctx.strokeStyle = LINK;
        ctx.lineWidth = 2.5;
        ctx.strokeRect(p.view.x + l.x * z + 1.5, p.view.y + l.y * z + 1.5, z - 3, z - 3);
      }
  }
}

/** Draws only the visible part of a 64 × 64 picture, as large as `size`, centred on (cx, cy). */
function drawPicture(ctx: CanvasRenderingContext2D, img: CanvasImageSource, box: [number, number, number, number], cx: number, cy: number, size: number): void {
  const [bx, by, bw, bh] = box;
  const k = size / Math.max(bw, bh);
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(img, bx, by, bw, bh, cx - (bw * k) / 2, cy - (bh * k) / 2, bw * k, bh * k);
}

/** A level exit: a gold disc with a doorway and an arrow going out, as easy to see as the player start. */
function drawExitMark(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number): void {
  ctx.fillStyle = 'rgba(0,0,0,0.5)';
  ctx.beginPath();
  ctx.arc(cx + 1, cy + 2, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = COLORS.exit;
  ctx.strokeStyle = '#3a2800';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.lineWidth = Math.max(1.5, r / 4.5);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  // The doorway, open on the right…
  ctx.moveTo(cx + r * 0.05, cy - r * 0.55);
  ctx.lineTo(cx - r * 0.5, cy - r * 0.55);
  ctx.lineTo(cx - r * 0.5, cy + r * 0.55);
  ctx.lineTo(cx + r * 0.05, cy + r * 0.55);
  // …and the arrow going out of it.
  ctx.moveTo(cx - r * 0.2, cy);
  ctx.lineTo(cx + r * 0.6, cy);
  ctx.moveTo(cx + r * 0.3, cy - r * 0.3);
  ctx.lineTo(cx + r * 0.6, cy);
  ctx.lineTo(cx + r * 0.3, cy + r * 0.3);
  ctx.stroke();
  ctx.lineCap = 'butt';
  ctx.lineJoin = 'miter';
}

/** A checkpoint: a teal disc with its number on it, and a notch showing which way the player faces on coming back there. */
export function drawCheckpointMark(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, angle: number, n: number): void {
  const a = (angle * Math.PI) / 180;
  ctx.fillStyle = 'rgba(0,0,0,0.5)';
  ctx.beginPath();
  ctx.arc(cx + 1, cy + 2, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = CHECKPOINT;
  ctx.beginPath();
  ctx.moveTo(cx + Math.cos(a) * (r + Math.max(3, r * 0.45)), cy + Math.sin(a) * (r + Math.max(3, r * 0.45)));
  ctx.lineTo(cx + Math.cos(a + 0.55) * r, cy + Math.sin(a + 0.55) * r);
  ctx.lineTo(cx + Math.cos(a - 0.55) * r, cy + Math.sin(a - 0.55) * r);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = '#06302b';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  if (n <= 0) return;
  const label = String(n);
  ctx.fillStyle = '#04201c';
  ctx.font = `bold ${Math.max(7, Math.round(r * (label.length > 1 ? 1.05 : 1.35)))}px system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, cx, cy + 0.5);
  ctx.textAlign = 'start';
  ctx.textBaseline = 'alphabetic';
}

function drawThing(ctx: CanvasRenderingContext2D, p: DrawParams, t: Thing, selected: boolean): void {
  const z = p.view.zoom;
  let cx = p.view.x + t.x * z;
  let cy = p.view.y + t.y * z;
  const r = Math.max(4, z * 0.34);
  const info = thingInfo(t.type);
  if (info.wall) {
    // A small plate against its wall.
    const spot = wallSpot(p, t);
    cx = spot.x;
    cy = spot.y;
    const sprite = getSprite(info.sprite);
    const img = sprite ? p.textures.get(sprite.id) : null;
    if (img && sprite) drawPicture(ctx, img, sprite.box, cx, cy, Math.max(9, z * 0.62));
    if (t.props.exit === true) drawBadge(ctx, cx + z * 0.2, cy - z * 0.2, Math.max(5, z * 0.16), '#4fe07a');
  } else if (t.type === 'exit' || t.type === 'teleporter') {
    const sprite = getSprite(info.sprite);
    const img = sprite ? p.textures.get(sprite.id) : null;
    if (img && sprite) drawPicture(ctx, img, sprite.box, cx, cy, Math.max(10, z * 0.95));
    if (t.type === 'exit') drawExitMark(ctx, cx, cy, r);
  } else if (t.type === 'checkpoint') {
    drawCheckpointMark(ctx, cx, cy, r, t.angle, storedOrder(t));
    // CKGEN: a ring round one the last checkpoint check found a problem with (red) or advice for (amber).
    const ring = checkpointMarks.bad.has(t.id) ? '#ff5c48' : checkpointMarks.warn.has(t.id) ? '#f2c14a' : null;
    if (ring) {
      ctx.strokeStyle = ring;
      ctx.lineWidth = Math.max(2, z / 14);
      ctx.beginPath();
      ctx.arc(cx, cy, r + Math.max(3, z * 0.12), 0, Math.PI * 2);
      ctx.stroke();
    }
  } else if (t.type === 'teleport_dest') {
    // A violet ring with a notch showing which way the player will face.
    const a = (t.angle * Math.PI) / 180;
    const ring = Math.max(5, z * 0.36);
    ctx.strokeStyle = TELE;
    ctx.lineWidth = Math.max(1.5, z / 20);
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.arc(cx, cy, ring, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = TELE;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * (ring + Math.max(3, z * 0.16)), cy + Math.sin(a) * (ring + Math.max(3, z * 0.16)));
    ctx.lineTo(cx + Math.cos(a + 0.5) * ring, cy + Math.sin(a + 0.5) * ring);
    ctx.lineTo(cx + Math.cos(a - 0.5) * ring, cy + Math.sin(a - 0.5) * ring);
    ctx.closePath();
    ctx.fill();
  } else if (t.type === 'decoration') {
    const art = typeof t.props.art === 'string' ? t.props.art : '';
    const img = art ? p.textures.get(art) : null;
    const size = Math.max(10, z * 0.92);
    const builtin = getSprite(art);
    if (img && builtin) drawPicture(ctx, img, builtin.box, cx, cy, size);
    else if (img) {
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(img, cx - size / 2, cy - size / 2, size, size);
    } else {
      ctx.strokeStyle = COLORS.accent;
      ctx.strokeRect(cx - size / 3, cy - size / 3, (size * 2) / 3, (size * 2) / 3);
    }
  } else if (info.enemy) {
    // A red ring marks enemies, with a notch showing which way they face (green: a creature that is no enemy).
    const a = (t.angle * Math.PI) / 180;
    const ring = Math.max(5, z * 0.42);
    const foe = isFoe(t);
    const ringColor = foe ? ENEMY_RING : FRIEND_RING;
    ctx.fillStyle = foe ? 'rgba(120,10,10,0.35)' : 'rgba(20,90,40,0.35)';
    ctx.beginPath();
    ctx.arc(cx, cy, ring, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = ringColor;
    ctx.lineWidth = Math.max(1.5, z / 22);
    if (t.props.ambush === true) ctx.setLineDash([3, 3]);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = ringColor;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * (ring + Math.max(3, z * 0.14)), cy + Math.sin(a) * (ring + Math.max(3, z * 0.14)));
    ctx.lineTo(cx + Math.cos(a + 0.45) * ring, cy + Math.sin(a + 0.45) * ring);
    ctx.lineTo(cx + Math.cos(a - 0.45) * ring, cy + Math.sin(a - 0.45) * ring);
    ctx.closePath();
    ctx.fill();
    const sprite = getSprite(info.sprite);
    const img = sprite ? p.textures.get(sprite.id) : null;
    if (img && sprite) drawPicture(ctx, img, sprite.box, cx, cy, Math.max(10, z * 0.8));
  } else if (isMarker(t.type)) {
    drawMarker(ctx, cx, cy, r, t);
  } else if (t.type !== 'player_start') {
    // The object's own picture, standing on a small shadow, sized to the cell.
    const sprite = getSprite(thingInfo(t.type).sprite);
    const img = sprite ? p.textures.get(sprite.id) : null;
    const size = Math.max(10, z * 0.92);
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.beginPath();
    ctx.ellipse(cx, cy + size * 0.32, size * 0.36, size * 0.1, 0, 0, Math.PI * 2);
    ctx.fill();
    if (img && sprite) {
      // Only the visible part of the picture, as large as fits in the cell.
      drawPicture(ctx, img, sprite.box, cx, cy, size);
    } else {
      ctx.fillStyle = COLORS.accent;
      ctx.fillRect(cx - r / 2, cy - r / 2, r, r);
    }
  }
  if (t.type === 'player_start') {
    const a = (t.angle * Math.PI) / 180;
    ctx.fillStyle = 'rgba(0,0,0,0.5)';
    ctx.beginPath();
    ctx.arc(cx + 1, cy + 2, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = COLORS.start;
    ctx.strokeStyle = '#0b2a18';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    // Facing arrow.
    ctx.fillStyle = '#0b2a18';
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * r * 0.85, cy + Math.sin(a) * r * 0.85);
    ctx.lineTo(cx + Math.cos(a + 2.4) * r * 0.6, cy + Math.sin(a + 2.4) * r * 0.6);
    ctx.lineTo(cx + Math.cos(a - 2.4) * r * 0.6, cy + Math.sin(a - 2.4) * r * 0.6);
    ctx.closePath();
    ctx.fill();
  }
  // SPWN-ED: a spawn point the spawn check found unsafe (a red ring), or one "Fix spawn points" just moved (amber, dashed).
  const spawnRing = spawnMarks.bad.has(t.id) ? '#ff5c48' : spawnMarks.moved.has(t.id) ? '#f2c14a' : null;
  if (spawnRing) {
    ctx.strokeStyle = spawnRing;
    ctx.lineWidth = Math.max(2, z / 12);
    if (!spawnMarks.bad.has(t.id)) ctx.setLineDash([5, 3]);
    ctx.beginPath();
    ctx.arc(cx, cy, r + Math.max(5, z * 0.18), 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
  }
  if (selected) {
    ctx.strokeStyle = COLORS.accent;
    ctx.lineWidth = 2;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.arc(cx, cy, r + 4, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
  }
}

/** A multiplayer start (a coloured disc with an arrow) or a horde entry (a dashed ring with a skull mark). */
export function drawMarker(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, t: { type: ThingType; angle: number }): void {
  const color = MARKER_COLORS[t.type] ?? '#ffffff';
  if (t.type === 'horde_spawn') {
    ctx.strokeStyle = color;
    ctx.lineWidth = Math.max(1.5, r / 4);
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(cx, cy - r * 0.12, r * 0.42, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillRect(cx - r * 0.26, cy + r * 0.12, r * 0.52, r * 0.32);
    ctx.fillStyle = '#0b0d10';
    ctx.fillRect(cx - r * 0.26, cy - r * 0.2, r * 0.18, r * 0.16);
    ctx.fillRect(cx + r * 0.08, cy - r * 0.2, r * 0.18, r * 0.16);
    return;
  }
  const a = (t.angle * Math.PI) / 180;
  ctx.fillStyle = 'rgba(0,0,0,0.5)';
  ctx.beginPath();
  ctx.arc(cx + 1, cy + 2, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = color;
  ctx.strokeStyle = '#0b0d10';
  ctx.lineWidth = 2;
  ctx.setLineDash([]);
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#0b0d10';
  ctx.beginPath();
  ctx.moveTo(cx + Math.cos(a) * r * 0.85, cy + Math.sin(a) * r * 0.85);
  ctx.lineTo(cx + Math.cos(a + 2.4) * r * 0.6, cy + Math.sin(a + 2.4) * r * 0.6);
  ctx.lineTo(cx + Math.cos(a - 2.4) * r * 0.6, cy + Math.sin(a - 2.4) * r * 0.6);
  ctx.closePath();
  ctx.fill();
  // A small ring inside marks it as a multiplayer start, not the player start.
  ctx.strokeStyle = '#0b0d10';
  ctx.lineWidth = Math.max(1, r / 6);
  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.62, 0, Math.PI * 2);
  ctx.stroke();
}

/** A small coloured dot with a dark edge (e.g. "this switch ends the map"). */
function drawBadge(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, color: string): void {
  ctx.fillStyle = color;
  ctx.strokeStyle = '#0b0d10';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
}

function drawGhost(ctx: CanvasRenderingContext2D, p: DrawParams, g: Ghost): void {
  const z = p.view.zoom;
  const color = g.tone === 'invalid' ? '#ff5c40' : COLORS.accent;
  if (g.cells) {
    ctx.fillStyle = g.tone === 'invalid' ? 'rgba(255,92,64,0.2)' : 'rgba(255,255,255,0.14)';
    for (const c of g.cells) ctx.fillRect(p.view.x + c.x * z, p.view.y + c.y * z, z, z);
  }
  if (g.outline) {
    const r = g.outline;
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 4]);
    ctx.strokeRect(p.view.x + r.x * z + 1, p.view.y + r.y * z + 1, r.w * z - 2, r.h * z - 2);
    ctx.setLineDash([]);
  }
  if (g.numbers && z >= 14) {
    ctx.font = `700 ${Math.max(9, Math.min(14, Math.round(z * 0.4)))}px "JetBrains Mono", monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const n of g.numbers) {
      const cx = p.view.x + (n.x + 0.5) * z;
      const cy = p.view.y + (n.y + 0.5) * z;
      ctx.fillStyle = 'rgba(0,0,0,0.7)';
      ctx.fillRect(cx - z * 0.32, cy - z * 0.22, z * 0.64, z * 0.44);
      ctx.fillStyle = '#ffe3b0';
      ctx.fillText(n.text, cx, cy + 1);
    }
    ctx.textAlign = 'start';
    ctx.textBaseline = 'top';
  }
  if (g.label && g.labelAt) {
    ctx.font = '600 12px "Barlow", sans-serif';
    const w = Math.max(ctx.measureText(g.label).width, g.detail ? ctx.measureText(g.detail).width : 0) + 14;
    const bh = g.detail ? 38 : 22;
    // Right of and below the cell, or left of and above it when that would run off the map view.
    let tx = p.view.x + (g.labelAt.x + 1) * z + 8;
    let ty = p.view.y + (g.labelAt.y + 1) * z + 6;
    if (tx + w > p.width - 4) tx = Math.max(4, Math.min(p.view.x + g.labelAt.x * z - 8, p.width - 4) - w);
    if (ty + bh > p.height - 4) ty = Math.max(4, p.view.y + g.labelAt.y * z - bh - 6);
    ctx.fillStyle = 'rgba(10,11,13,0.92)';
    ctx.fillRect(tx, ty, w, bh);
    ctx.fillStyle = color;
    ctx.fillRect(tx, ty, 3, bh);
    ctx.fillStyle = '#f1ede4';
    ctx.textBaseline = 'middle';
    ctx.fillText(g.label, tx + 9, ty + 11);
    if (g.detail) {
      ctx.fillStyle = '#b9c0c8';
      ctx.fillText(g.detail, tx + 9, ty + 27);
    }
    ctx.textBaseline = 'top';
  }
}

/** A small picture of a map for the project browser (PNG data URL). */
export function drawThumbnail(map: Level, textures: TextureCache, w = 192, h = 128): string | undefined {
  // Show the floor the player starts on (or the ground floor).
  const level = map.floors.find((f) => f.things.some((t) => t.type === 'player_start')) ?? map.floors.find((f) => f.elevation === 0) ?? map.floors[0];
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d');
  if (!g) return undefined;
  g.fillStyle = COLORS.mapBg;
  g.fillRect(0, 0, w, h);
  let x0 = level.width;
  let y0 = level.height;
  let x1 = -1;
  let y1 = -1;
  level.cells.forEach((cell, i) => {
    if (cell.kind === 'empty') return;
    const x = i % level.width;
    const y = Math.floor(i / level.width);
    x0 = Math.min(x0, x);
    y0 = Math.min(y0, y);
    x1 = Math.max(x1, x);
    y1 = Math.max(y1, y);
  });
  if (x1 < 0) {
    // Empty map: show the grid so the thumbnail reads as a blank map.
    g.strokeStyle = 'rgba(255,255,255,0.08)';
    g.lineWidth = 1;
    g.beginPath();
    for (let x = 0.5; x < w; x += 12) {
      g.moveTo(x, 0);
      g.lineTo(x, h);
    }
    for (let y = 0.5; y < h; y += 12) {
      g.moveTo(0, y);
      g.lineTo(w, y);
    }
    g.stroke();
    return c.toDataURL('image/png');
  }
  const bw = x1 - x0 + 3;
  const bh = y1 - y0 + 3;
  const s = Math.min(w / bw, h / bh);
  const ox = (w - bw * s) / 2 + s;
  const oy = (h - bh * s) / 2 + s;
  for (let y = y0; y <= y1; y++)
    for (let x = x0; x <= x1; x++) {
      const cell = level.cells[y * level.width + x];
      if (cell.kind === 'empty') continue;
      g.fillStyle = cell.kind === 'wall' ? shade(textures.avg(cell.wall), 0.75) : textures.avg(cell.floor);
      g.fillRect(ox + (x - x0) * s, oy + (y - y0) * s, Math.ceil(s), Math.ceil(s));
    }
  const start = level.things.find((t) => t.type === 'player_start');
  if (start) {
    g.fillStyle = COLORS.start;
    g.beginPath();
    g.arc(ox + (start.x - x0) * s, oy + (start.y - y0) * s, Math.max(2, s * 0.6), 0, Math.PI * 2);
    g.fill();
  }
  return c.toDataURL('image/png');
}

function shade(hex: string, k: number): string {
  const n = parseInt(hex.slice(1), 16);
  const r = Math.round(((n >> 16) & 255) * k);
  const gg = Math.round(((n >> 8) & 255) * k);
  const b = Math.round((n & 255) * k);
  return `rgb(${r},${gg},${b})`;
}
