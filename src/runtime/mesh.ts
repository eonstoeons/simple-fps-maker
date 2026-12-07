/**
 * Builds the 3D geometry of a map from its space model (project/space.ts).
 *
 * World coordinates: X = map x, Z = map y (south), Y = up. One map cell is
 * one world unit wide and HEIGHT_STEPS_PER_WALL height steps tall, so walls
 * are square, like the classic games.
 *
 * Every span of open space gets a floor surface at its bottom, a ceiling at
 * its top (unless the sky shows), and a wall face wherever a neighbouring
 * column is solid beside it. Faces are split at floor-band boundaries, so
 * each storey's walls take the texture painted on that storey.
 */
import { NO_FLOOR, SPAN_PIT, SPAN_ROOF, SPAN_SKY, SPAN_UNDERSIDE, bandAt, type Space } from '../project/space';
import { DEFAULT_TEXTURES } from '../project/defaults';
import { floorHazard } from '../project/powers';
import { FLOOR_SPACING, HEIGHT_STEPS_PER_WALL, OPEN, SKY, type Cell, type Level, type LightFx } from '../project/types';

/** World units per height step. */
export const UNIT = 1 / HEIGHT_STEPS_PER_WALL;
/** Floats per vertex: position (3), uv (2), texture layer, light, outdoor (1 = lit by the sky), light effect (lightFxCode). */
export const VERTEX_FLOATS = 9;

const FX_KIND: Record<LightFx, number> = { flicker: 1, pulse: 2, strobe: 3, fire: 4 };
/** Gentle glow, used by floors that hurt. */
const FX_GLOW = 5;
/** Added for a flowing liquid (the texture drifts). */
const FX_FLOW = 8;

/**
 * The light effect value for a cell's surfaces: its kind, whether it flows,
 * and a phase from its position so neighbouring lights do not blink together.
 * Lights in one room share a phase when they are painted together (same x+y parity is fine).
 */
export function lightFxCode(cell: Cell | null, x: number, y: number, floorSurface = false): number {
  if (!cell || cell.kind !== 'floor') return 0;
  let kind = cell.lightFx ? FX_KIND[cell.lightFx] : 0;
  let flow = 0;
  if (floorSurface && floorHazard(cell)) {
    flow = FX_FLOW;
    if (!kind) kind = FX_GLOW;
  }
  if (!kind && !flow) return 0;
  // Flickering lights in one room should flicker together: phase from a coarse 4 x 4 block.
  const phase = (((Math.floor(x / 4) * 7 + Math.floor(y / 4) * 13) % 64) + 64) % 64;
  return kind + flow + phase * 16;
}

export type LayerOf = (textureId: string) => number;

export class MeshBuilder {
  vertices: Float32Array;
  indices: Uint32Array;
  vertexCount = 0;
  indexCount = 0;
  constructor(quads = 1024) {
    this.vertices = new Float32Array(quads * 4 * VERTEX_FLOATS);
    this.indices = new Uint32Array(quads * 6);
  }
  private grow(): void {
    const v = new Float32Array(this.vertices.length * 2);
    v.set(this.vertices);
    this.vertices = v;
    const i = new Uint32Array(this.indices.length * 2);
    i.set(this.indices);
    this.indices = i;
  }
  reset(): void {
    this.vertexCount = 0;
    this.indexCount = 0;
  }
  /** Four corners, each [x, y, z, u, v], in order around the quad. */
  quad(c: readonly (readonly number[])[], layer: number, light: number, outdoor = 0, fx = 0): void {
    if ((this.vertexCount + 4) * VERTEX_FLOATS > this.vertices.length || this.indexCount + 6 > this.indices.length) this.grow();
    const base = this.vertexCount;
    let o = base * VERTEX_FLOATS;
    const v = this.vertices;
    for (const p of c) {
      v[o++] = p[0];
      v[o++] = p[1];
      v[o++] = p[2];
      v[o++] = p[3];
      v[o++] = p[4];
      v[o++] = layer;
      v[o++] = light;
      v[o++] = outdoor;
      v[o++] = fx;
    }
    this.vertexCount += 4;
    const ix = this.indices;
    let k = this.indexCount;
    ix[k++] = base;
    ix[k++] = base + 1;
    ix[k++] = base + 2;
    ix[k++] = base;
    ix[k++] = base + 2;
    ix[k++] = base + 3;
    this.indexCount = k;
  }
  /** Horizontal quad over cell (x, z) at height h (world units). `scale`: cells per repeat of the texture. */
  flat(x: number, z: number, h: number, layer: number, light: number, outdoor = 0, scale = 1, fx = 0): void {
    const k = 1 / scale;
    this.quad(
      [
        [x, h, z, x * k, z * k],
        [x + 1, h, z, (x + 1) * k, z * k],
        [x + 1, h, z + 1, (x + 1) * k, (z + 1) * k],
        [x, h, z + 1, x * k, (z + 1) * k],
      ],
      layer,
      light,
      outdoor,
      fx,
    );
  }
  /**
   * Vertical face on the edge of cell (x, z) towards side (dx, dz), from
   * height y0 to y1 (world units), facing back into the cell.
   */
  face(x: number, z: number, dx: number, dz: number, y0: number, y1: number, layer: number, light: number, outdoor = 0, scale = 1, fx = 0): void {
    const k = 1 / scale;
    // Edge endpoints, ordered so the texture reads left to right from inside the cell.
    let ax: number, az: number, bx: number, bz: number;
    if (dx === 1) [ax, az, bx, bz] = [x + 1, z, x + 1, z + 1];
    else if (dx === -1) [ax, az, bx, bz] = [x, z + 1, x, z];
    else if (dz === 1) [ax, az, bx, bz] = [x + 1, z + 1, x, z + 1];
    else [ax, az, bx, bz] = [x, z, x + 1, z];
    const ua = dx !== 0 ? az * dx : -ax * dz;
    const ub = dx !== 0 ? bz * dx : -bx * dz;
    this.quad(
      [
        [ax, y1, az, ua * k, -y1 * k],
        [bx, y1, bz, ub * k, -y1 * k],
        [bx, y0, bz, ub * k, -y0 * k],
        [ax, y0, az, ua * k, -y0 * k],
      ],
      layer,
      light,
      outdoor,
      fx,
    );
  }
}

/** How far (world units) a floor or roof sits above a ceiling it touches; small enough not to show, big enough for the depth buffer. */
const SEAM = 0.004;

const SIDES = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
] as const;

function cellOf(level: Level, f: number, c: number): Cell | null {
  return f === NO_FLOOR ? null : (level.floors[f]?.cells[c] ?? null);
}

export interface MapMeshInfo {
  quads: number;
}

/**
 * Build the static geometry of a whole map. `edgeLayer`: the editor's 3D view while building draws the faces
 * towards empty space and the map's border (the edge of the level, nothing built there) with this picture
 * instead of a wall's, so they never pass for a wall that could be selected; the game leaves it out.
 */
export function buildMapMesh(
  space: Space,
  layerOf: LayerOf,
  out = new MeshBuilder(4096),
  scaleOf: (textureId: string) => number = () => 1,
  edgeLayer?: number,
): MapMeshInfo {
  const { level, width, height } = space;
  const elevations = level.floors.map((f) => f.elevation);
  const lightOf = (cell: Cell | null) => (cell ? cell.light / 100 : 0.8);

  // Solid intervals of a neighbour column within [lo, hi] (height steps).
  const solids: number[] = [];
  const solidRanges = (nx: number, nz: number, lo: number, hi: number): number[] => {
    solids.length = 0;
    if (nx < 0 || nz < 0 || nx >= width || nz >= height) {
      solids.push(lo, hi);
      return solids;
    }
    const c = nz * width + nx;
    let cur = lo;
    const end = space.first[c] + space.count[c];
    for (let s = space.first[c]; s < end && cur < hi; s++) {
      const b = space.bottom[s];
      const t = space.top[s];
      if (t <= cur) continue;
      if (b > cur) solids.push(cur, Math.min(b, hi));
      cur = Math.max(cur, t);
    }
    if (cur < hi) solids.push(cur, hi);
    return solids;
  };

  for (let z = 0; z < height; z++)
    for (let x = 0; x < width; x++) {
      const c = z * width + x;
      const end = space.first[c] + space.count[c];
      for (let s = space.first[c]; s < end; s++) {
        const flags = space.flags[s];
        const bottom = space.bottom[s];
        const top = space.top[s];
        const fCell = cellOf(level, space.floorOf[s], c);
        const roof = (flags & SPAN_ROOF) !== 0;
        const light = roof ? 0.85 : lightOf(fCell);
        const fx = roof ? 0 : lightFxCode(fCell, x, z);
        // A lift's floor moves: the game draws it (and its sides) each frame.
        const lift = !Number.isNaN(space.liftTop[s]);
        // Open to the sky (or a rooftop): lit by the map's sky as well as the cell's own light.
        const outdoor = roof || !Number.isFinite(top) ? 1 : 0;

        // Floor surface.
        if (!(flags & SPAN_PIT) && fCell && !lift) {
          let tex: string;
          if (roof) tex = fCell.kind === 'floor' && fCell.ceiling !== SKY ? fCell.ceiling : fCell.wall;
          else tex = fCell.floor === OPEN ? fCell.wall : fCell.floor;
          // Lava glows in the dark; acid and slime a little.
          const hazard = !roof && floorHazard(fCell);
          const lit = hazard ? Math.max(light, hazard === 'lava' ? 1.15 : 0.8) : light;
          // Right on top of the ceiling below (a roof over a room as tall as its band, or a room on the floor above): a hair
          // higher, so that the ceiling shows from below and this from above (both are drawn both ways round).
          const onCeiling = s > space.first[c] && space.top[s - 1] >= bottom - 1e-6;
          const h = bottom * UNIT + (onCeiling ? SEAM : 0);
          out.flat(x, z, h, layerOf(tex), lit, outdoor, scaleOf(tex), roof ? 0 : lightFxCode(fCell, x, z, true));
        }
        // Ceiling surface.
        if (!(flags & SPAN_SKY) && Number.isFinite(top)) {
          const cCell = cellOf(level, space.ceilOf[s], c);
          let tex: string = DEFAULT_TEXTURES.ceiling;
          if (cCell) {
            if (flags & SPAN_UNDERSIDE) tex = cCell.kind === 'wall' ? cCell.wall : cCell.floor === OPEN ? cCell.wall : cCell.floor;
            else tex = cCell.ceiling;
          }
          out.flat(x, z, top * UNIT, layerOf(tex), light, 0, scaleOf(tex), fx);
        }

        // Walls towards each neighbour.
        const sky = !Number.isFinite(top);
        for (const [dx, dz] of SIDES) {
          const nx = x + dx;
          const nz = z + dz;
          const inside = nx >= 0 && nz >= 0 && nx < width && nz < height;
          const nc = inside ? nz * width + nx : -1;
          const voidSide = !inside || space.count[nc] === 0;
          let hi = top;
          if (sky) {
            // Open to the sky: neighbours are drawn up to their own roof.
            // Unbuilt space around the map gets one storey of wall, and none
            // around rooftops, so the sky shows over the edge.
            if (voidSide) {
              if (roof) continue;
              hi = bottom + FLOOR_SPACING;
            } else {
              const ne = space.first[nc] + space.count[nc];
              hi = space.bottom[ne - 1];
              if (hi <= bottom) continue;
            }
          }
          const ranges = solidRanges(nx, nz, bottom, hi);
          const shade = dx !== 0 ? 0.84 : 1;
          for (let k = 0; k < ranges.length; k += 2) {
            let a = ranges[k];
            const b = ranges[k + 1];
            if (b <= a) continue;
            // Split at floor boundaries so each storey paints its own walls.
            while (a < b) {
              const f = bandAt(level, a);
              const next = f + 1 < elevations.length ? Math.min(b, elevations[f + 1]) : b;
              const end2 = next > a ? next : b;
              const n = inside ? level.floors[f].cells[nc] : null;
              const mine = level.floors[f].cells[c];
              let tex: string = DEFAULT_TEXTURES.wall;
              if (n && n.kind !== 'empty') tex = n.wall;
              else if (mine.kind !== 'empty') tex = mine.wall;
              else if (fCell && fCell.kind !== 'empty') tex = fCell.wall;
              // The edge of the level: nothing built beside it on this storey (nor on the storey of the space in front).
              const sf = space.floorOf[s];
              const ns = inside && sf !== NO_FLOOR ? (level.floors[sf]?.cells[nc] ?? null) : null;
              const edge = !inside || ((!n || n.kind === 'empty') && (!ns || ns.kind === 'empty'));
              if (edge && edgeLayer !== undefined) out.face(x, z, dx, dz, a * UNIT, end2 * UNIT, edgeLayer, 1, 0, 1, 0);
              else out.face(x, z, dx, dz, a * UNIT, end2 * UNIT, layerOf(tex), light * shade, outdoor, scaleOf(tex), fx);
              a = end2;
            }
          }
        }
      }
    }
  return { quads: out.indexCount / 6 };
}
