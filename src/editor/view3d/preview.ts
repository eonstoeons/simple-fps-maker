/**
 * The 3D view's picture: the game's own renderer (src/runtime/renderer.ts) and mesh builders,
 * given a map the way the game gives it one (Game.create and the Game constructor), without a
 * game. Every floor is built; doors stand closed and lifts at rest; things stand as their
 * pictures; the player start and level exits are marked. It draws only when asked (render).
 */
import { SPRITE_UNITS, decorationSize, getSprite } from '../../assets/builtin';
import { propFrontView } from '../../assets/library';
import { DEFAULT_TEXTURES } from '../../project/defaults';
import { doorAxis } from '../../project/ops';
import { SPAN_ROOF, buildSpace, spanAt, standHeight, type Space } from '../../project/space';
import { MARKER_COLORS, angleDir, isMarker, thingInfo } from '../../project/things';
import { OPEN, SKY, type AssetMeta, type Level, type Thing, type WaterColor } from '../../project/types';
import { prefs } from '../../player/prefs';
import { enemySheet } from '../../runtime/enemies';
import { collectLifts } from '../../runtime/lifts';
import { MeshBuilder, UNIT, buildMapMesh } from '../../runtime/mesh';
import { Renderer, TEX_SIZE, type LayerImage } from '../../runtime/renderer';
import { fitSquare, loadEnemyImages, loadImage } from '../../runtime/textures';
import { buildWaterMesh, waterImages } from '../../runtime/water';
import { textureCache } from '../map/textureCache';
import { renderCamera, sameCells, type ViewCamera } from './camera';
import { builtBox } from './fit';
import type { Pillar } from './pick';

/** A picture standing on the floor, turned to face the camera. */
export interface Stand {
  /** The object it shows, and its floor (Build mode points at it). */
  id: string;
  floor: number;
  x: number;
  y: number;
  /** Bottom, world units. */
  y0: number;
  size: number;
  tex: string;
  light: number;
  outdoor: number;
}

/** Build mode's ghost: what an object would show, where it would stand. */
export interface Ghost {
  stands: Stand[];
  plates: Plate[];
}

/** A flat picture: on the floor (a pad) or on a wall (a switch). Corners [x, height, y] in world units. */
export interface Plate {
  id: string;
  floor: number;
  corners: [number, number, number, number, number][];
  tex: string;
  light: number;
  outdoor: number;
}

// ---------------------------------------------------------------- pictures

/** Pictures not in the editor's texture cache (library creatures and props, enemy frames), loaded once. */
const extra = new Map<string, LayerImage | null>();
const extraLoading = new Set<string>();
/** Own pictures that are not square, made square once (as the game does). */
const squared = new WeakMap<object, LayerImage>();
/** A number for each picture source, so a change of picture is seen (texture key). */
const sourceIds = new WeakMap<object, number>();
let nextSourceId = 1;
const idOf = (o: object) => {
  let n = sourceIds.get(o);
  if (!n) sourceIds.set(o, (n = nextSourceId++));
  return n;
};

function loadExtra(key: string, load: () => Promise<LayerImage | null>, ready: () => void): void {
  if (extra.has(key) || extraLoading.has(key)) return;
  extraLoading.add(key);
  void load()
    .catch(() => null)
    .then((img) => {
      extraLoading.delete(key);
      extra.set(key, img);
      ready();
    });
}

/** Markers drawn in code: the player start (a green disc with an arrow), level exits (gold), and a stand-in for a thing with no picture. */
function markerImages(): LayerImage[] {
  const make = (id: string, draw: (g: CanvasRenderingContext2D) => void): LayerImage => {
    const c = document.createElement('canvas');
    c.width = TEX_SIZE;
    c.height = TEX_SIZE;
    draw(c.getContext('2d')!);
    return { id, source: c };
  };
  const disc = (g: CanvasRenderingContext2D, fill: string, edge: string) => {
    g.fillStyle = fill;
    g.strokeStyle = edge;
    g.lineWidth = 4;
    g.beginPath();
    g.arc(32, 32, 28, 0, Math.PI * 2);
    g.fill();
    g.stroke();
  };
  const pin = (g: CanvasRenderingContext2D, fill: string) => {
    g.fillStyle = '#0b0d10';
    g.beginPath();
    g.moveTo(32, 2);
    g.lineTo(52, 22);
    g.lineTo(32, 62);
    g.lineTo(12, 22);
    g.closePath();
    g.fill();
    g.fillStyle = fill;
    g.beginPath();
    g.moveTo(32, 7);
    g.lineTo(47, 22);
    g.lineTo(32, 55);
    g.lineTo(17, 22);
    g.closePath();
    g.fill();
  };
  // Facing east (+x): a pad is turned to the thing's angle.
  const arrow = (g: CanvasRenderingContext2D, ink: string) => {
    g.fillStyle = ink;
    g.beginPath();
    g.moveTo(54, 32);
    g.lineTo(22, 14);
    g.lineTo(30, 32);
    g.lineTo(22, 50);
    g.closePath();
    g.fill();
  };
  return [
    make('v3d/start', (g) => {
      disc(g, '#46d98a', '#0b2a18');
      arrow(g, '#0b2a18');
    }),
    make('v3d/checkpoint', (g) => {
      disc(g, '#4cc9ff', '#06283a');
      arrow(g, '#06283a');
    }),
    make('v3d/checkpoint_pin', (g) => pin(g, '#4cc9ff')),
    // Multiplayer starts and horde spawns: a pad and a pin in their own colour, as on the map.
    ...Object.entries(MARKER_COLORS).flatMap(([type, color]) => [
      make(`v3d/marker/${type}`, (g) => {
        disc(g, color!, '#101216');
        arrow(g, '#101216');
      }),
      make(`v3d/marker/${type}_pin`, (g) => pin(g, color!)),
    ]),
    make('v3d/start_pin', (g) => pin(g, '#46d98a')),
    make('v3d/exit', (g) => disc(g, '#ffcc33', '#3a2800')),
    make('v3d/exit_pin', (g) => pin(g, '#ffcc33')),
    make('v3d/thing', (g) => pin(g, '#f2a33a')),
    // A teleporter's destination: players never see it, but the editor shows it (to select, move or delete it).
    make('v3d/teleport_dest', (g) => {
      disc(g, '#b07cff', '#1e1030');
      arrow(g, '#1e1030');
    }),
    make('v3d/teleport_dest_pin', (g) => pin(g, '#b07cff')),
    // The edge of the level while building: dark, with diagonal hatching, never a wall's picture.
    make(EDGE_LOOK, (g) => {
      g.fillStyle = '#0d0f13';
      g.fillRect(0, 0, 64, 64);
      g.strokeStyle = '#4a3c18';
      g.lineWidth = 5;
      g.beginPath();
      for (let k = -64; k < 128; k += 16) {
        g.moveTo(k, 64);
        g.lineTo(k + 64, 0);
      }
      g.stroke();
      g.strokeStyle = '#7a6224';
      g.lineWidth = 2;
      g.strokeRect(1, 1, 62, 62);
    }),
    // The ground while building (owner, 2026-12-10): where nothing is built yet, a dark grid at the ground floor's 0,
    // one square a cell, so the map's footprint and where to build show (Preview.edges; never in the game).
    make(GROUND_LOOK, (g) => {
      g.fillStyle = '#15191f';
      g.fillRect(0, 0, 64, 64);
      g.strokeStyle = '#2f3a46';
      g.lineWidth = 2;
      g.strokeRect(1, 1, 62, 62);
      g.fillStyle = '#3c4a58';
      g.fillRect(30, 30, 4, 4);
    }),
  ];
}
/** The picture the empty ground of the map gets while building (Preview.edges). */
const GROUND_LOOK = 'v3d/ground';
/** The picture the edge of the level gets while building (Preview.edges). */
const EDGE_LOOK = 'v3d/edge';
let markers: LayerImage[] | null = null;

const wetLooks = new Map<WaterColor, LayerImage>();
function waterLook(c: WaterColor): LayerImage | null {
  let w = wetLooks.get(c);
  if (!w) {
    w = waterImages([c])[0];
    if (w) wetLooks.set(c, w);
  }
  return w ?? null;
}

// ---------------------------------------------------------------- the preview

export class Preview {
  readonly renderer: Renderer;
  private level: Level | null = null;
  /** The map's space model, kept while its cells stay the same (moving a thing needs no new one). */
  private space: Space | null = null;
  private scaleKey = '';
  private stands: Stand[] = [];
  private plates: Plate[] = [];
  private readonly dyn = new MeshBuilder(256);
  /** Kept and filled again on each build: a big map's mesh is large. */
  private readonly solid = new MeshBuilder(8192);
  private texKey = '';
  /** Build mode: the object picked up (not drawn where it was), and the kind of object the ghost shows (its pictures are loaded). */
  hidden: string | null = null;
  ghostKind: Pick<Thing, 'type' | 'props'> | null = null;
  /** The highest ceiling (height steps): over it, the fog thins so the whole map shows from above. */
  private top = 0;
  /**
   * Build mode: the faces at the edge of the level (towards empty space or the map's border) get a look of
   * their own, so they never pass for a wall that could be selected or deleted. Off, the view is as the game.
   */
  edges = false;
  private builtEdges = false;
  /** Called when a picture the map needs has loaded: build again. */
  onPictures: () => void = () => {};
  builds = 0;
  frames = 0;
  /** How long the last build took, and the last that built the solid world (ms). */
  lastBuildMs = 0;
  solidMs = 0;

  constructor(readonly canvas: HTMLCanvasElement) {
    this.renderer = new Renderer(canvas);
    this.renderer.setPreset(prefs().preset);
  }

  /** A picture the renderer has: else the checkerboard, without the renderer's console note (a picture may still be loading). */
  private layerOf = (id: string): number => (this.renderer.hasLayer(id) ? this.renderer.layerOf(id) : 0);

  /** A picture for a layer id: from the editor's texture cache (built-in and own pictures), or loaded here. undefined: still loading. */
  private picture(id: string): LayerImage | null | undefined {
    const cache = textureCache();
    const src = cache.get(id);
    if (src === null) return undefined;
    if (src !== cache.missing) {
      const w = (src as { width: number }).width;
      const h = (src as { height: number }).height;
      // A library prop: the cache holds its whole sheet (every view side by side; the map cuts its front view out with
      // the sprite's box). Only that front view stands here, as in the game: the whole sheet stood as a row of small
      // copies, one per view (owner, 2026-12-11: vehicles "spawn 4").
      const front = propFrontView(id, w, h);
      if (front) {
        let cut = squared.get(src);
        if (!cut || cut.id !== id) squared.set(src, (cut = { id, source: src, rect: front }));
        return cut;
      }
      if (w === h) return { id, source: src };
      let sq = squared.get(src);
      if (!sq || sq.id !== id) squared.set(src, (sq = fitSquare({ id, source: src })));
      return sq;
    }
    // A library creature's or prop's picture: its front view, cut from its sheet.
    const s = getSprite(id);
    if (!s?.url) return null;
    if (extra.has(id)) return extra.get(id) ?? null;
    loadExtra(
      id,
      async () => {
        const img = await loadImage(s.url);
        return img ? { id, source: img, rect: s.box } : null;
      },
      this.onPictures,
    );
    return undefined;
  }

  /** An enemy's standing picture (its first frame), loaded once: [layer id, sheet] or null (not yet, or none). */
  private enemyFrame(enemy: string): { tex: string; size: number; ground: number } | null {
    const sheet = enemySheet(enemy);
    if (!sheet) return null;
    const frame = `enemy/${enemy}/${sheet.frames[0]}`;
    // Under a name of the preview's own: the renderer puts "enemy/" pictures before the map's textures, and the textures' layers should stay put.
    const tex = `v3d/${frame}`;
    if (!extra.has(tex))
      loadExtra(
        tex,
        async () => {
          const img = (await loadEnemyImages([enemy], new Set([enemy]))).find((i) => i.id === frame);
          return img ? { ...img, id: tex } : null;
        },
        this.onPictures,
      );
    return extra.get(tex) ? { tex, size: sheet.size, ground: sheet.ground[0] ?? 0 } : null;
  }

  /** The map's fog, thinner the higher the camera is over the highest ceiling (from above, the fog would hide the map). */
  private fogThinned(env: Level['environment'], z: number): Level['environment'] {
    const over = z - this.top;
    if (over <= 0 || !env.fogDensity) return env;
    return { ...env, fogDensity: env.fogDensity * Math.max(0.15, 1 - over / 160) };
  }

  /**
   * Build the map again. The solid world (walls, floors, ceilings, water, doors, lifts) only when its
   * cells, floor heights or texture sizes changed, or its pictures moved in the texture arrays; the
   * things every time (they are quick). Pictures are uploaded again only when the set changed.
   */
  build(level: Level, assets: readonly AssetMeta[]): void {
    const t0 = performance.now();
    const prev = this.level;
    this.level = level;
    markers ??= markerImages();
    const scales: Record<string, number> = {};
    for (const a of assets) if (a.kind === 'texture' && a.scale && a.scale !== 1) scales[a.id] = a.scale;
    const scaleKey = JSON.stringify(scales);
    let solid = !this.space || !prev || !sameCells(prev, level) || scaleKey !== this.scaleKey || this.edges !== this.builtEdges;
    this.scaleKey = scaleKey;
    if (solid) this.space = buildSpace(level);
    const space = this.space!;

    // What stands in the map and what lies flat (worked out first: they name pictures too).
    const stands: Stand[] = [];
    const plates: Plate[] = [];
    const named = new Set<string>();
    level.floors.forEach((floor, f) => {
      for (const t of floor.things) if (t.id !== this.hidden) this.placeThing(level, space, f, t, stands, plates, named);
    });
    // Build mode's ghost: its pictures too (worked out at the map's corner; only the names are kept).
    if (this.ghostKind) this.placeThing(level, space, 0, { id: 'ghost', x: 0.5, y: 0.5, angle: 0, ...this.ghostKind }, [], [], named, { z: 0 });

    // The pictures: the textures the map paints first (their layers then stay put when things change), water, markers, what things show.
    const painted = new Set<string>(Object.values(DEFAULT_TEXTURES));
    const wet = new Set<WaterColor>();
    let top = -Infinity;
    for (const floor of level.floors)
      for (const c of floor.cells) {
        if (c.kind !== 'empty' && floor.elevation + c.ceilingHeight > top) top = floor.elevation + c.ceilingHeight;
        painted.add(c.wall).add(c.floor).add(c.ceiling);
        if (c.door) painted.add(c.door.texture);
        if (c.kind === 'floor' && c.water) wet.add(c.water.color);
      }
    this.top = Number.isFinite(top) ? top : 0;
    painted.delete(OPEN);
    painted.delete(SKY);
    const images: LayerImage[] = [];
    for (const id of painted) {
      const p = this.picture(id);
      if (p) images.push(p);
    }
    for (const c of wet) {
      const w = waterLook(c);
      if (w) images.push(w);
    }
    images.push(...markers);
    for (const id of named) {
      if (painted.has(id) || (id.startsWith('v3d/') && !id.startsWith('v3d/enemy/'))) continue;
      const p = id.startsWith('v3d/enemy/') ? extra.get(id) : this.picture(id);
      if (p) images.push(p);
    }
    const key = images.map((i) => `${i.id}:${idOf(i.source as object)}:${i.rect?.join(',') ?? ''}`).join('|');
    if (key !== this.texKey) {
      this.texKey = key;
      const solidIds = [...painted, ...[...wet].map((c) => `water_${c}`)];
      const before = solidIds.map(this.layerOf);
      this.renderer.setTextures(images);
      if (solidIds.some((id, i) => this.layerOf(id) !== before[i])) solid = true;
    }

    // The solid world, as the game builds it, then what the game draws as it goes: closed doors and lifts at rest.
    if (solid) {
      const mesh = this.solid;
      mesh.reset();
      this.builtEdges = this.edges;
      buildMapMesh(space, this.layerOf, mesh, (id) => scales[id] ?? 1, this.edges && this.renderer.hasLayer(EDGE_LOOK) ? this.layerOf(EDGE_LOOK) : undefined);
      this.addDoors(level, mesh);
      this.addLifts(level, space, mesh);
      if (this.edges && this.renderer.hasLayer(GROUND_LOOK)) this.addGround(level, mesh);
      this.renderer.setStaticMesh(mesh);
      const water = new MeshBuilder(64);
      buildWaterMesh(space, this.layerOf, water);
      this.renderer.setWaterMesh(water);
    }
    this.stands = stands.filter((s) => this.renderer.hasLayer(s.tex));
    this.plates = plates.filter((p) => this.renderer.hasLayer(p.tex));
    this.builds++;
    this.lastBuildMs = performance.now() - t0;
    if (solid) this.solidMs = this.lastBuildMs;
  }

  private outdoorAt(space: Space, x: number, y: number, z: number): number {
    const s = spanAt(space, Math.floor(x), Math.floor(y), z);
    return s >= 0 && (!Number.isFinite(space.top[s]) || (space.flags[s] & SPAN_ROOF) !== 0) ? 1 : 0;
  }

  /**
   * One placed thing: a standing picture, a pad on the floor or a plate on a wall (and the pictures it names).
   * `at`: Build mode's ghost, standing at that height (height steps), wherever it is.
   */
  private placeThing(level: Level, space: Space, f: number, t: Thing, stands: Stand[], plates: Plate[], named: Set<string>, at?: { z: number }): void {
    const floor = level.floors[f];
    const cell = at ? null : floor?.cells[Math.floor(t.y) * floor.width + Math.floor(t.x)];
    if (!at && !cell) return;
    const z = at ? at.z : standHeight(space, f, t.x, t.y);
    const light = at ? 1.3 : Math.max(0.45, cell?.kind === 'floor' ? cell.light / 100 : 1);
    const outdoor = at ? 1 : this.outdoorAt(space, t.x, t.y, z + 1);
    const info = thingInfo(t.type);
    const id = t.id;
    const stand = (tex: string, size: number, y0 = z * UNIT, lit = light) => {
      named.add(tex);
      stands.push({ id, floor: f, x: t.x, y: t.y, y0, size, tex, light: lit, outdoor });
    };
    const flat = (tex: string, r: number, angle: number, lit: number) => {
      named.add(tex);
      const h = z * UNIT + 0.012;
      const ca = Math.cos(angle) * r;
      const sa = Math.sin(angle) * r;
      plates.push({
        id,
        floor: f,
        corners: [
          [t.x - ca + sa, h, t.y - sa - ca, 0, 0],
          [t.x + ca + sa, h, t.y + sa - ca, 1, 0],
          [t.x + ca - sa, h, t.y + sa + ca, 1, 1],
          [t.x - ca - sa, h, t.y - sa + ca, 0, 1],
        ],
        tex,
        light: lit,
        outdoor,
      });
    };
    if (t.type === 'player_start') {
      flat('v3d/start', 0.45, (t.angle * Math.PI) / 180, 1.6);
      stand('v3d/start_pin', 0.45, z * UNIT + 0.35, 1.6);
      return;
    }
    if (isMarker(t.type)) {
      flat(`v3d/marker/${t.type}`, 0.42, (t.angle * Math.PI) / 180, 1.5);
      stand(`v3d/marker/${t.type}_pin`, 0.4, z * UNIT + 0.35, 1.6);
      return;
    }
    if (t.type === 'checkpoint') {
      flat('v3d/checkpoint', 0.45, (t.angle * Math.PI) / 180, 1.5);
      stand('v3d/checkpoint_pin', 0.45, z * UNIT + 0.35, 1.6);
      return;
    }
    if (t.type === 'exit') {
      flat(info.sprite || 'v3d/exit', 0.45, 0, 1.5);
      stand('v3d/exit_pin', 0.45, z * UNIT + 0.35, 1.6);
      return;
    }
    if (t.type === 'teleport_dest') {
      // Not seen in the game: shown here so it can be found, selected and deleted in 3D as on the map.
      flat('v3d/teleport_dest', 0.42, (t.angle * Math.PI) / 180, 1.5);
      stand('v3d/teleport_dest_pin', 0.4, z * UNIT + 0.35, 1.6);
      return;
    }
    if (t.type === 'teleporter') {
      flat(info.sprite || 'v3d/thing', 0.48, 0, 1.3);
      return;
    }
    if (info.wall) {
      // A plate on the wall it faces, about chest high.
      const { dx, dy } = angleDir(t.angle);
      const cx = Math.floor(t.x) + 0.5 + dx * (0.5 - 0.014);
      const cy = Math.floor(t.y) + 0.5 + dy * (0.5 - 0.014);
      const b = z * UNIT + 0.3;
      const r = 0.22;
      const ux = -dy;
      const uy = dx;
      const tex = info.sprite || 'v3d/thing';
      named.add(tex);
      plates.push({
        id,
        floor: f,
        corners: [
          [cx - ux * r, b + 2 * r, cy - uy * r, 0, 0],
          [cx + ux * r, b + 2 * r, cy + uy * r, 1, 0],
          [cx + ux * r, b, cy + uy * r, 1, 1],
          [cx - ux * r, b, cy - uy * r, 0, 1],
        ],
        tex,
        light: Math.max(light, 0.7),
        outdoor,
      });
      return;
    }
    const art = typeof t.props.art === 'string' ? t.props.art : '';
    // An enemy (or a person who looks like a library creature): its own standing picture, as in the game.
    const creature = info.enemy ?? (t.type.startsWith('enemy_') ? t.type.slice(6) : t.type === 'npc' && art.startsWith('creature:') ? art.slice(9) : '');
    if (creature) {
      const e = this.enemyFrame(creature);
      if (e) return stand(e.tex, e.size, z * UNIT - (e.size * e.ground) / TEX_SIZE);
    }
    if (t.type === 'decoration') {
      if (!art) return;
      const size = typeof t.props.size === 'number' ? Math.max(0.1, Math.min(8, t.props.size)) : decorationSize(art);
      return stand(art, size);
    }
    if (t.type === 'npc' && art && !art.startsWith('creature:')) return stand(art, 1);
    const tex = info.sprite;
    if (!tex) return stand('v3d/thing', 0.4, z * UNIT + 0.2, 1.4);
    const big = t.type === 'barrel' || t.type === 'computer' || t.type === 'npc' || !!info.enemy || t.type.startsWith('enemy_');
    stand(tex, big ? 1 : SPRITE_UNITS);
  }

  /** Doors, standing closed (the game draws them as they move). */
  private addDoors(level: Level, mesh: MeshBuilder): void {
    level.floors.forEach((floor) => {
      floor.cells.forEach((c, i) => {
        if (c.kind !== 'floor' || !c.door) return;
        const x = i % floor.width;
        const y = Math.floor(i / floor.width);
        const b = (floor.elevation + c.floorHeight) * UNIT;
        const t = (floor.elevation + c.ceilingHeight) * UNIT;
        const layer = this.layerOf(c.door.texture);
        const light = (c.light / 100) * 0.95;
        const axis = doorAxis(floor, { x, y });
        const sides: [number, number][] =
          axis === 'y'
            ? [
                [0, 1],
                [0, -1],
              ]
            : axis === 'x'
              ? [
                  [1, 0],
                  [-1, 0],
                ]
              : [
                  [1, 0],
                  [-1, 0],
                  [0, 1],
                  [0, -1],
                ];
        for (const [sx, sy] of sides) {
          let ax: number, az: number, bx: number, bz: number;
          if (sx === 1) [ax, az, bx, bz] = [x + 1, y + 1, x + 1, y];
          else if (sx === -1) [ax, az, bx, bz] = [x, y, x, y + 1];
          else if (sy === 1) [ax, az, bx, bz] = [x, y + 1, x + 1, y + 1];
          else [ax, az, bx, bz] = [x + 1, y, x, y];
          const vt = 1 - (t - b);
          mesh.quad(
            [
              [ax, t, az, 0, vt],
              [bx, t, bz, 1, vt],
              [bx, b, bz, 1, 1],
              [ax, b, az, 0, 1],
            ],
            layer,
            light * (sx !== 0 ? 0.84 : 1),
          );
        }
      });
    });
  }

  /** Lifts at rest (the game draws them as they move). */
  /** The ground grid: every cell of the map with nothing built on any floor, flat at the ground floor's 0. */
  private addGround(level: Level, mesh: MeshBuilder): void {
    const ground = builtBox(level).ground * UNIT;
    const layer = this.layerOf(GROUND_LOOK);
    for (let y = 0; y < level.height; y++)
      for (let x = 0; x < level.width; x++)
        if (level.floors.every((f) => x >= f.width || y >= f.height || f.cells[y * f.width + x].kind === 'empty')) mesh.flat(x, y, ground, layer, 0.9);
  }

  private addLifts(level: Level, space: Space, mesh: MeshBuilder): void {
    for (const l of collectLifts(level, space)) {
      const top = l.pos * UNIT;
      const floor = level.floors[l.floor];
      const layer = this.layerOf(l.floorTexture);
      const side = this.layerOf(l.wallTexture);
      for (const c of l.cells) {
        const outdoor = this.outdoorAt(space, c.x + 0.5, c.y + 0.5, l.pos + 1);
        mesh.flat(c.x, c.y, top, layer, l.light, outdoor);
        if (l.pos <= l.low) continue;
        for (const [dx, dy] of [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ] as const) {
          const nx = c.x + dx;
          const ny = c.y + dy;
          if (l.cells.some((q) => q.x === nx && q.y === ny)) continue;
          if (nx < 0 || ny < 0 || nx >= floor.width || ny >= floor.height) continue;
          mesh.face(nx, ny, -dx, -dy, l.low * UNIT, top, side, l.light * (dx !== 0 ? 0.84 : 1), outdoor);
        }
      }
    }
  }

  /** Draw the picture from this camera. */
  /** The map's space model (Build mode points into it), or null before the first build. */
  get spaceNow(): Space | null {
    return this.space;
  }

  /** What Build mode can point at: each object drawn, as an upright cylinder round it. */
  pillars(): { id: string; floor: number; pillar: Pillar }[] {
    const out: { id: string; floor: number; pillar: Pillar }[] = [];
    for (const s of this.stands)
      // The whole picture (it is size wide, turned to face the camera), and never too small to point at.
      out.push({ id: s.id, floor: s.floor, pillar: { x: s.x, y: s.y, r: Math.max(0.2, s.size * 0.5), y0: s.y0, y1: s.y0 + Math.max(0.3, s.size) } });
    for (const p of this.plates) {
      const xs = p.corners.map((c) => c[0]);
      const hs = p.corners.map((c) => c[1]);
      const zs = p.corners.map((c) => c[2]);
      const x0 = Math.min(...xs);
      const x1 = Math.max(...xs);
      const z0 = Math.min(...zs);
      const z1 = Math.max(...zs);
      const h0 = Math.min(...hs);
      out.push({
        id: p.id,
        floor: p.floor,
        pillar: {
          x: (x0 + x1) / 2,
          y: (z0 + z1) / 2,
          r: Math.max(0.25, (x1 - x0) / 2, (z1 - z0) / 2),
          y0: h0 - 0.05,
          y1: Math.max(Math.max(...hs), h0 + 0.15),
        },
      });
    }
    return out;
  }

  /** Build mode's ghost: how an object would look standing at (t.x, t.y), `z` height steps up. */
  ghost(t: Pick<Thing, 'type' | 'props' | 'x' | 'y' | 'angle'>, f: number, z: number): Ghost | null {
    const level = this.level;
    const space = this.space;
    if (!level || !space) return null;
    const stands: Stand[] = [];
    const plates: Plate[] = [];
    this.placeThing(level, space, f, { id: 'ghost', ...t }, stands, plates, new Set(), { z });
    const out = { stands: stands.filter((s) => this.renderer.hasLayer(s.tex)), plates: plates.filter((p) => this.renderer.hasLayer(p.tex)) };
    return out.stands.length || out.plates.length ? out : null;
  }

  render(cam: ViewCamera, ghost: Ghost | null = null): void {
    const level = this.level;
    if (!level) return;
    const dyn = this.dyn;
    dyn.reset();
    const plates = ghost ? [...this.plates, ...ghost.plates] : this.plates;
    for (const p of plates) dyn.quad(p.corners, this.layerOf(p.tex), p.light, p.outdoor);
    // Things face the camera, as in the game.
    const rx = -Math.sin(cam.yaw);
    const rz = Math.cos(cam.yaw);
    for (const s of ghost ? [...this.stands, ...ghost.stands] : this.stands) {
      const h = s.size / 2;
      dyn.quad(
        [
          [s.x - rx * h, s.y0 + s.size, s.y - rz * h, 0, 0],
          [s.x + rx * h, s.y0 + s.size, s.y + rz * h, 1, 0],
          [s.x + rx * h, s.y0, s.y + rz * h, 1, 1],
          [s.x - rx * h, s.y0, s.y - rz * h, 0, 1],
        ],
        this.layerOf(s.tex),
        s.light,
        s.outdoor,
      );
    }
    this.renderer.render({
      camera: renderCamera(cam),
      env: this.fogThinned(level.environment, cam.z),
      time: 0,
      rain: null,
      rainCount: 0,
      overcast: !!level.environment.rain,
      dynamic: dyn,
    });
    this.frames++;
  }

  sample() {
    return this.renderer.sample();
  }

  /** Let the graphics card go (the 3D view is turned off, or a playtest needs it). */
  dispose(): void {
    this.renderer.dispose();
    this.level = null;
    this.space = null;
    this.stands = [];
    this.plates = [];
  }
}
