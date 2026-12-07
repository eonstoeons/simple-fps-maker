/**
 * The map generator's first step: plan the map as a graph, before any geometry. The map is cut into a grid of plots;
 * each used plot holds an area (a room, outdoor ground or a cavern). Areas are joined into zones split by key doors
 * (campaign), each zone with loops of its own; later zones get a shortcut back (a door a switch opens from the far
 * side). Deathmatch, team and horde maps are one zone with loops everywhere and no dead ends.
 *
 * Pure: plain data in, plain data out, every choice from the seeded generator.
 */
import type { Rng } from '../../music/rng';
import { KEY_COLORS, type KeyColor, type Rect } from '../types';
import type { SettingId } from './themes';
import { RULES, type GenMode, type SizeId } from './rules';
import type { LayoutId, Personality } from './archetypes';

export type AreaKind = 'room' | 'yard' | 'cave';
export type Role = 'start' | 'hub' | 'exit' | 'boss' | 'key' | 'side' | 'path' | 'base' | 'mid';

export interface Plot {
  c: number;
  r: number;
}

export interface Area {
  id: number;
  kind: AreaKind;
  plots: Plot[];
  /** Rooms: the room with its walls. Yards and caverns: the ground they may use. Set by placeRects. */
  rect: Rect;
  zone: number;
  role: Role;
  /** Graph distance from the start. */
  depth: number;
  /** On the way from the start to the exit (or the middle, in versus maps). */
  main: boolean;
  big: boolean;
  floorHeight: number;
  /** Team maps: which half (0 red, 1 blue, 2 the middle). */
  side?: number;
  /** What the space is for (a key of ROOM_ARCHETYPES), set after planning. */
  archetype?: string;
}

export type LinkKind = 'open' | 'gate' | 'shortcut';

export interface Link {
  a: number;
  b: number;
  kind: LinkKind;
  /** Gates: the key. */
  key?: KeyColor;
  /** Corridor width in cells. */
  width: number;
}

export interface Plan {
  W: number;
  H: number;
  cols: number;
  rows: number;
  P: number;
  margin: number;
  /** Plot columns and rows are not all the same size (so rooms do not sit on an even grid): where each starts, and how big. */
  colX: number[];
  colW: number[];
  rowY: number[];
  rowH: number[];
  /** Corridor axes: the column x of each plot column, the row y of each plot row. */
  ax: number[];
  ay: number[];
  setting: SettingId;
  areas: Area[];
  links: Link[];
  zones: number;
  start: number;
  exit: number | null;
  /** Keys: colour → the area it lies in. */
  keys: { key: KeyColor; area: number; gate: number }[];
  boss: number | null;
  /** Team maps are built from one half and mirrored. */
  mirrored: boolean;
}

const key = (p: Plot) => `${p.c},${p.r}`;

/** What kind of ground a plot has in each setting. */
function plotKind(setting: SettingId, c: number, r: number, cols: number, rows: number, rng: Rng): AreaKind {
  const edge = c === 0 || r === 0 || c === cols - 1 || r === rows - 1;
  const mid = Math.abs(c - (cols - 1) / 2) <= 0.6 && Math.abs(r - (rows - 1) / 2) <= 0.6;
  switch (setting) {
    case 'indoor':
      return rng.chance(0.08) && !edge ? 'yard' : 'room';
    case 'arena':
      return mid ? 'room' : rng.chance(0.35) ? 'yard' : 'room';
    case 'caves':
      return 'cave';
    case 'town':
      return rng.chance(0.45) ? 'room' : 'yard';
    case 'wilderness':
      return rng.chance(0.12) ? 'room' : rng.chance(0.12) ? 'cave' : 'yard';
    case 'fortress':
      // Towers and halls round the edge, the courtyard inside, the keep in the middle.
      return mid ? 'room' : edge ? (rng.chance(0.7) ? 'room' : 'yard') : 'yard';
    case 'ruins':
      return mid ? 'room' : edge && rng.chance(0.3) ? 'room' : rng.chance(0.15) ? 'cave' : 'yard';
    case 'mixed':
    default:
      // Buildings in two blocks (left top, right bottom), outdoors between them.
      return c < cols / 2 === r < rows / 2 ? (rng.chance(0.75) ? 'room' : 'yard') : rng.chance(0.2) ? 'room' : 'yard';
  }
}

export interface PlanInput {
  mode: GenMode;
  setting: SettingId;
  size: SizeId;
  complexity: number;
  maze: boolean;
  /** The layout pattern (resolved: not 'auto'). */
  layout: Exclude<LayoutId, 'auto'>;
  personality: Personality;
  /**
   * Designer-guided: the major layout drawn as rows of letters, one per plot. R room, Y outdoor ground, C cavern,
   * S the start (a room), E the exit (a room), B the boss room, '.' or a space for nothing.
   */
  sketch?: string[];
}

/**
 * Which plots a layout pattern uses. Branching grows at random from the middle; grid grows compactly; hub is a middle
 * with arms to the edges; ring is a loop round the middle; horseshoe is a ring with one side open (its two tips are the
 * start and the far end); lanes are three rows joined by crossings; line is one folded way (its plots in order).
 */
function layoutPlots(
  layout: Exclude<LayoutId, 'auto'>,
  cols: number,
  rows: number,
  want: number,
  centre: Plot,
  nbrs: (p: Plot) => Plot[],
  rng: Rng,
  mirrored: boolean,
  half: number,
): { used: Set<string>; snake: Plot[] | null; tips: [Plot, Plot] | null } {
  const used = new Set<string>();
  const add = (p: Plot) => {
    // Team maps use the left half and its mirror, so the left half hangs together by itself.
    const q = mirrored && p.c >= half ? { c: cols - 1 - p.c, r: p.r } : p;
    used.add(key(q));
    if (mirrored) used.add(key({ c: cols - 1 - q.c, r: q.r }));
  };
  const grow = (target: number, compact: boolean) => {
    const frontier: Plot[] = used.size ? [...used].map((k) => ({ c: Number(k.split(',')[0]), r: Number(k.split(',')[1]) })) : [centre];
    const seen = new Set<string>();
    while (used.size < target && frontier.length) {
      const p = frontier.splice(compact ? 0 : rng.int(0, frontier.length - 1), 1)[0];
      if (seen.has(key(p))) continue;
      seen.add(key(p));
      add(p);
      for (const n of nbrs(p)) if (!seen.has(key(n))) frontier.push(n);
    }
  };
  const ring = (inset: number) => {
    const c0 = Math.min(inset, Math.floor((cols - 1) / 2));
    const r0 = Math.min(inset, Math.floor((rows - 1) / 2));
    const c1 = cols - 1 - c0;
    const r1 = rows - 1 - r0;
    const out: Plot[] = [];
    for (let c = c0; c <= c1; c++) out.push({ c, r: r0 });
    for (let r = r0 + 1; r <= r1; r++) out.push({ c: c1, r });
    for (let c = c1 - 1; c >= c0; c--) out.push({ c, r: r1 });
    for (let r = r1 - 1; r > r0; r--) out.push({ c: c0, r });
    return out;
  };
  let snake: Plot[] | null = null;
  let tips: [Plot, Plot] | null = null;
  const inset = cols >= 6 && rows >= 6 ? 1 : 0;
  switch (layout) {
    case 'grid':
      grow(Math.max(want, Math.round(cols * rows * 0.85)), true);
      break;
    case 'hub': {
      add(centre);
      for (const [dc, dr] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ])
        for (let k = 1; ; k++) {
          const p = { c: centre.c + dc * k, r: centre.r + dr * k };
          if (p.c < 0 || p.r < 0 || p.c >= cols || p.r >= rows) break;
          add(p);
        }
      grow(Math.max(used.size, Math.round(want * 0.85)), false);
      break;
    }
    case 'ring': {
      for (const p of ring(inset)) add(p);
      // A middle space joined to the ring by a spoke or two, on bigger maps.
      if (cols >= 4 || rows >= 4) {
        add(centre);
        for (let c = centre.c - 1; c >= 0 && !used.has(key({ c, r: centre.r })); c--) add({ c, r: centre.r });
        if (rng.chance(0.5)) for (let c = centre.c + 1; c < cols && !used.has(key({ c, r: centre.r })); c++) add({ c, r: centre.r });
      }
      break;
    }
    case 'horseshoe': {
      const loop = ring(inset);
      // Open the bottom side's middle: the two ends of the U are the start and the far end.
      const bottom = rows - 1 - Math.min(inset, Math.floor((rows - 1) / 2));
      const c0 = Math.min(inset, Math.floor((cols - 1) / 2));
      const c1 = cols - 1 - c0;
      const gap = loop.filter((p) => p.r === bottom && p.c > c0 && p.c < c1);
      const open = gap.length ? gap.slice(Math.floor((gap.length - 1) / 2), Math.floor(gap.length / 2) + 1) : [];
      for (const p of loop) if (!open.some((q) => q.c === p.c && q.r === p.r)) add(p);
      const leftTip = { c: c0, r: bottom };
      const rightTip = { c: c1, r: bottom };
      tips = rng.chance(0.5) ? [leftTip, rightTip] : [rightTip, leftTip];
      if (gap.length > 1 && open.length) {
        // Bottom row cells either side of the gap stay; the tips are next to the gap.
        const lefts = gap.filter((p) => p.c < open[0].c);
        const rights = gap.filter((p) => p.c > open[open.length - 1].c);
        if (lefts.length) tips[0] = lefts[lefts.length - 1];
        if (rights.length) tips[1] = rights[0];
        if (rng.chance(0.5)) tips = [tips[1], tips[0]];
      }
      break;
    }
    case 'lanes': {
      const lr = rows >= 3 ? [0, Math.floor((rows - 1) / 2), rows - 1] : [0, rows - 1];
      const lc = cols >= 3 ? [0, Math.floor((cols - 1) / 2), cols - 1] : [0, cols - 1];
      for (const r of lr) for (let c = 0; c < cols; c++) add({ c, r });
      for (const c of lc) for (let r = 0; r < rows; r++) add({ c, r });
      break;
    }
    case 'line': {
      snake = [];
      for (let r = 0; r < rows; r++) for (let k = 0; k < cols; k++) snake.push({ c: r % 2 === 0 ? k : cols - 1 - k, r });
      snake = snake.slice(0, Math.max(3, want));
      for (const p of snake) add(p);
      break;
    }
    case 'branching':
    default:
      grow(want, false);
  }
  return { used, snake, tips };
}

const SKETCH_KINDS: Record<string, AreaKind> = { R: 'room', S: 'room', E: 'room', B: 'room', Y: 'yard', C: 'cave' };

/** Plan a map: plots, areas, zones and links. */
export function planMap(o: PlanInput, rng: Rng): Plan {
  const s = RULES.sizes[o.size];
  const versus = o.mode === 'deathmatch' || o.mode === 'team' || o.mode === 'horde';
  const arena = o.setting === 'arena';
  const sketch = (o.sketch ?? []).map((row) => row.toUpperCase().slice(0, 12)).slice(0, 12);
  const sketched = sketch.some((row) => [...row].some((ch) => ch in SKETCH_KINDS));
  // At least 12: a room round a corridor band needs the band, a cell either side and its walls, inside the plot's margin.
  const P = Math.max(12, (arena || o.maze ? s.plot - 2 : s.plot) + o.personality.plot);
  const side = arena ? Math.round(s.map * 0.75) : s.map;
  const margin = 2;
  const mirrored = o.mode === 'team';
  // The plot grid: square, or a plot wider one way and narrower the other (about as many plots), so maps of one size
  // do not all have the same outline.
  const n0 = Math.max(2, Math.floor((side - margin * 2) / P));
  const shapes: [number, number][] = [
    [n0, n0],
    ...(n0 >= 3
      ? ([
          [n0 + 1, n0 - 1],
          [n0 - 1, n0 + 1],
        ] as [number, number][])
      : []),
  ];
  const [gc, gr] = rng.weighted(
    shapes,
    shapes.map((_, k) => (k === 0 ? 2 : 1)),
  );
  const cols = sketched ? Math.max(...sketch.map((row) => row.length)) : gc;
  const rows = sketched ? sketch.length : gr;
  // Each column and row its own size (12 at least: a room round its corridor band needs it); team maps mirror theirs.
  const sizes = (n: number, mirror: boolean) => {
    const out = Array.from({ length: n }, () => P + rng.int(-Math.min(3, P - 12), 3));
    if (mirror) for (let k = 0; k < Math.floor(n / 2); k++) out[n - 1 - k] = out[k];
    return out;
  };
  const colW = sizes(cols, mirrored);
  const rowH = sizes(rows, false);
  const starts = (ws: number[]) => ws.map((_, k) => margin + ws.slice(0, k).reduce((a, b) => a + b, 0));
  const colX = starts(colW);
  const rowY = starts(rowH);
  const W = colW.reduce((a, b) => a + b, 0) + margin * 2;
  const H = rowH.reduce((a, b) => a + b, 0) + margin * 2;

  // Corridor axes: somewhere round each plot's middle, often well off it (rooms and their doorways off-centre).
  const axis = (w: number) => Math.max(4, Math.min(w - 7, Math.floor(w / 2) - 1 + rng.int(-2, 2)));
  const ax = colX.map((x, c) => x + axis(colW[c]));
  const ay = rowY.map((y, r) => y + axis(rowH[r]));
  // Team maps with a middle column: its corridors run along the mirror line, so the mirrored half joins them up.
  if (mirrored && cols % 2 === 1) ax[(cols - 1) / 2] = W % 2 === 0 ? W / 2 - 2 : (W - 1) / 2 - 1;

  // Which plots are used: grown from the middle, more of them as complexity rises.
  const kinds = new Map<string, AreaKind>();
  const half = mirrored ? Math.ceil(cols / 2) : cols;
  const outdoorBias = o.personality.outdoor;
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < half; c++) {
      let k = plotKind(o.setting, c, r, cols, rows, rng);
      // A personality leans the mix of rooms and outdoor ground (never turning caverns into anything else).
      if (k === 'room' && outdoorBias > 0 && rng.chance(outdoorBias * 0.5) && o.setting !== 'indoor') k = 'yard';
      else if (k === 'yard' && outdoorBias < 0 && rng.chance(-outdoorBias * 0.6)) k = 'room';
      if (sketched) k = SKETCH_KINDS[sketch[r]?.[c] ?? '.'] ?? k;
      kinds.set(key({ c, r }), k);
      if (mirrored) kinds.set(key({ c: cols - 1 - c, r }), k);
    }
  const fill = versus ? Math.max(0.75, s.fill[o.complexity - 1]) : s.fill[o.complexity - 1];
  const want = Math.max(versus ? 4 : 3, Math.round(cols * rows * fill));
  // The middle a layout grows from: not always the exact middle (a hub off to one side, a T instead of a cross).
  const jitter = (n: number) =>
    n >= 3 && !mirrored && !sketched && (o.layout === 'hub' || o.layout === 'branching' || o.layout === 'grid') ? rng.int(-1, 1) : 0;
  const centre = {
    c: Math.max(0, Math.min(cols - 1, Math.floor((cols - 1) / 2) + jitter(cols))),
    r: Math.max(0, Math.min(rows - 1, Math.floor((rows - 1) / 2) + jitter(rows))),
  };
  const inGrid = (p: Plot) => p.c >= 0 && p.r >= 0 && p.c < cols && p.r < rows;
  const nbrs = (p: Plot): Plot[] =>
    [
      { c: p.c + 1, r: p.r },
      { c: p.c - 1, r: p.r },
      { c: p.c, r: p.r + 1 },
      { c: p.c, r: p.r - 1 },
    ].filter(inGrid);
  const layout = sketched ? 'branching' : o.layout;
  const { used, snake, tips } = sketched
    ? { used: new Set(sketch.flatMap((row, r) => [...row].map((ch, c) => (ch in SKETCH_KINDS ? key({ c, r }) : '')).filter(Boolean))), snake: null, tips: null }
    : layoutPlots(layout, cols, rows, want, centre, nbrs, rng, mirrored, half);
  // Versus maps: no dead ends. A plot with one neighbour gets a plot added that closes a loop, else it goes.
  if (versus && !sketched)
    for (let round = 0; round < 24; round++) {
      const at = (k: string) => ({ c: Number(k.split(',')[0]), r: Number(k.split(',')[1]) });
      const deg = (p: Plot) => nbrs(p).filter((n) => used.has(key(n))).length;
      const leaves = [...used].map(at).filter((p) => deg(p) < 2);
      if (!leaves.length) break;
      const p = leaves[0];
      const mirror = (q: Plot) => ({ c: cols - 1 - q.c, r: q.r });
      const closer = nbrs(p)
        .filter((n) => !used.has(key(n)) && nbrs(n).some((m) => used.has(key(m)) && key(m) !== key(p)))
        .sort((a, b) => a.c - b.c || a.r - b.r)[0];
      if (closer) {
        used.add(key(closer));
        if (mirrored) used.add(key(mirror(closer)));
      } else if (used.size > 4) {
        used.delete(key(p));
        if (mirrored) used.delete(key(mirror(p)));
      } else break;
    }

  // Areas: one per used plot; a big hall can take two plots side by side.
  const areas: Area[] = [];
  const areaAt = new Map<string, number>();
  const add = (kind: AreaKind, plots: Plot[]) => {
    const id = areas.length;
    areas.push({ id, kind, plots, rect: { x: 0, y: 0, w: 0, h: 0 }, zone: 0, role: 'path', depth: 0, main: false, big: plots.length > 1, floorHeight: 0 });
    for (const p of plots) areaAt.set(key(p), id);
  };
  const order = [...used].sort();
  // Two-plot halls (rooms and caverns), side by side or one above the other, not across the mirror line: the map's
  // anchor spaces, much bigger than the rest.
  const bigWanted = mirrored || sketched ? 0 : o.complexity >= 3 && (o.size === 'large' || o.size === 'huge') ? 2 : o.complexity >= 2 ? 1 : 0;
  const pairs: [Plot, Plot][] = [];
  for (const k of order) {
    const [c, r] = k.split(',').map(Number);
    const kind = kinds.get(k) ?? 'room';
    if (kind === 'yard') continue;
    for (const n of [
      { c: c + 1, r },
      { c, r: r + 1 },
    ])
      if (used.has(key(n)) && kinds.get(key(n)) === kind) pairs.push([{ c, r }, n]);
  }
  const bigPlots = new Map<string, Plot[]>();
  for (let k = 0; k < bigWanted && pairs.length; k++) {
    const [p, q] = pairs.splice(rng.int(0, pairs.length - 1), 1)[0];
    if (bigPlots.has(key(p)) || bigPlots.has(key(q))) continue;
    bigPlots.set(key(p), [p, q]);
    bigPlots.set(key(q), [p, q]);
  }
  for (const k of order) {
    if (areaAt.has(k)) continue;
    const [c, r] = k.split(',').map(Number);
    const kind = kinds.get(k) ?? 'room';
    const big = bigPlots.get(k);
    if (big && big.every((p) => !areaAt.has(key(p)))) add(kind, big);
    else add(kind, [{ c, r }]);
  }

  // Adjacency between areas.
  const adj = new Map<number, Set<number>>();
  for (const a of areas) adj.set(a.id, new Set());
  for (const a of areas)
    for (const p of a.plots)
      for (const n of nbrs(p)) {
        const b = areaAt.get(key(n));
        if (b !== undefined && b !== a.id) {
          adj.get(a.id)!.add(b);
          adj.get(b)!.add(a.id);
        }
      }
  const plotCentre = (a: Area) => ({
    c: a.plots.reduce((s2, p) => s2 + p.c, 0) / a.plots.length,
    r: a.plots.reduce((s2, p) => s2 + p.r, 0) / a.plots.length,
  });

  // The start: campaign on an edge, far from the middle; versus in the middle (or a base, for team).
  const dist = (a: Area, c: number, r: number) => Math.hypot(plotCentre(a).c - c, plotCentre(a).r - r);
  const mc = (cols - 1) / 2;
  const mr = (rows - 1) / 2;
  let start: number;
  const sketchAt = (ch: string): number | undefined => {
    for (let r = 0; r < sketch.length; r++) {
      const c = sketch[r].indexOf(ch);
      if (c >= 0) return areaAt.get(key({ c, r }));
    }
    return undefined;
  };
  const fixedStart = sketched ? sketchAt('S') : snake ? areaAt.get(key(snake[0])) : tips && !versus ? areaAt.get(key(tips[0])) : undefined;
  if (fixedStart !== undefined) start = fixedStart;
  else if (versus) start = [...areas].sort((a, b) => dist(a, mc, mr) - dist(b, mc, mr) || a.id - b.id)[0].id;
  else {
    const corner = rng.pick([
      [0, 0],
      [cols - 1, 0],
      [0, rows - 1],
      [cols - 1, rows - 1],
    ]);
    start = [...areas].sort((a, b) => dist(a, corner[0], corner[1]) - dist(b, corner[0], corner[1]) || a.id - b.id)[0].id;
  }

  // Graph distance from the start.
  const bfs = (from: number, ok: (id: number) => boolean = () => true): Map<number, number> => {
    const d = new Map<number, number>([[from, 0]]);
    const q = [from];
    while (q.length) {
      const x = q.shift()!;
      for (const y of [...adj.get(x)!].sort((p, q2) => p - q2))
        if (!d.has(y) && ok(y)) {
          d.set(y, d.get(x)! + 1);
          q.push(y);
        }
    }
    return d;
  };
  const fromStart = bfs(start);
  // Plots grown from one seed are always joined up; keep only what the start reaches, to be safe.
  const reached = areas.filter((a) => fromStart.has(a.id));
  for (const a of reached) a.depth = fromStart.get(a.id)!;

  // Zones (campaign and co-op): seeds far apart, each area joins the nearest seed, zones taken in an order where each
  // touches one before it.
  const keyCount = versus ? 0 : Math.min(RULES.complexity[o.complexity - 1].keys, Math.floor(reached.length / 3));
  let zones = 1;
  if (keyCount > 0) {
    const seeds = [start];
    while (seeds.length < keyCount + 1) {
      let best = -1;
      let bestD = -1;
      for (const a of reached) {
        if (seeds.includes(a.id)) continue;
        const d = Math.min(...seeds.map((sd) => bfs(sd).get(a.id) ?? 99));
        if (d > bestD) {
          bestD = d;
          best = a.id;
        }
      }
      if (best < 0) break;
      seeds.push(best);
    }
    const dists = seeds.map((sd) => bfs(sd));
    for (const a of reached) {
      let z = 0;
      for (let i = 1; i < seeds.length; i++) if ((dists[i].get(a.id) ?? 99) < (dists[z].get(a.id) ?? 99)) z = i;
      a.zone = z;
    }
    // Zones must hang together: an area cut off from its seed inside its zone goes to the start's zone.
    for (let z = 1; z < seeds.length; z++) {
      const inZone = bfs(seeds[z], (id) => areas[id].zone === z);
      for (const a of reached) if (a.zone === z && !inZone.has(a.id)) a.zone = 0;
    }
    // Order: each next zone touches one already taken.
    const taken = [0];
    while (taken.length < seeds.length) {
      const next = seeds
        .map((_, z) => z)
        .filter((z) => !taken.includes(z) && reached.some((a) => a.zone === z && [...adj.get(a.id)!].some((b) => taken.includes(areas[b].zone))))
        .sort((p, q) => (fromStart.get(seeds[p]) ?? 0) - (fromStart.get(seeds[q]) ?? 0))[0];
      if (next === undefined) break;
      taken.push(next);
    }
    const rename = new Map(taken.map((z, i) => [z, i]));
    for (const a of reached) a.zone = rename.get(a.zone) ?? 0;
    zones = taken.length;
  }

  // Links: a tree in each zone, then loops; one gate between zones; shortcuts back.
  const links: Link[] = [];
  const linked = new Set<string>();
  const lk = (a: number, b: number) => (a < b ? `${a}-${b}` : `${b}-${a}`);
  // Corridor widths: 1 to 3, varying from corridor to corridor (wider for co-op and versus, and into the halls).
  const width = (a: number, b: number) => {
    const wide = o.mode === 'coop' || versus;
    const base = Math.max(wide ? 2 : 1, Math.min(3, (wide ? 2 : 1) + o.personality.width + rng.pick([-1, 0, 0, 1])));
    return areas[a].kind === 'yard' && areas[b].kind === 'yard' ? 3 : areas[a].big || areas[b].big ? Math.min(3, base + 1) : base;
  };
  const link = (a: number, b: number, kind: LinkKind, k?: KeyColor) => {
    if (linked.has(lk(a, b))) return;
    linked.add(lk(a, b));
    links.push({ a, b, kind, width: kind === 'gate' || kind === 'shortcut' ? 1 : width(a, b), ...(k ? { key: k } : {}) });
  };
  const loopShare = versus
    ? 1
    : o.maze
      ? 0
      : Math.max(0, Math.min(1, RULES.complexity[o.complexity - 1].loops * (layout === 'line' ? 0.4 : 1) + o.personality.loops));
  // A line: its plots joined in order first (the folded way), so the tree below only adds what the line misses.
  if (snake)
    for (let i = 1; i < snake.length; i++) {
      const a = areaAt.get(key(snake[i - 1]));
      const b = areaAt.get(key(snake[i]));
      if (a !== undefined && b !== undefined && a !== b && areas[a].zone === areas[b].zone && fromStart.has(a) && fromStart.has(b)) link(a, b, 'open');
    }
  for (let z = 0; z < zones; z++) {
    const members = reached.filter((a) => a.zone === z).map((a) => a.id);
    if (!members.length) continue;
    const root = z === 0 ? start : members.sort((p, q) => (fromStart.get(p) ?? 0) - (fromStart.get(q) ?? 0))[0];
    // A random walk tree (depth first, so there are long branches to loop back); a line's links count as walked.
    const seen = new Set([root]);
    const stack = [root];
    const joined = (x: number, y: number) => linked.has(lk(x, y));
    while (stack.length) {
      const x = stack[stack.length - 1];
      const along = [...adj.get(x)!].filter((y) => !seen.has(y) && areas[y].zone === z && joined(x, y)).sort((p, q) => p - q);
      const next = along.length ? along : [...adj.get(x)!].filter((y) => !seen.has(y) && areas[y].zone === z).sort((p, q) => p - q);
      if (!next.length) {
        stack.pop();
        continue;
      }
      const y = rng.pick(next);
      seen.add(y);
      link(x, y, 'open');
      stack.push(y);
    }
    // Loops: outdoor ground next to outdoor ground is always open; other edges by the complexity's share.
    const extra: [number, number][] = [];
    for (const a of members)
      for (const b of adj.get(a)!)
        if (a < b && areas[b].zone === z && !linked.has(lk(a, b))) {
          if (areas[a].kind === 'yard' && areas[b].kind === 'yard') link(a, b, 'open');
          else extra.push([a, b]);
        }
    for (const [a, b] of extra) if (rng.chance(loopShare)) link(a, b, 'open');
    // A zone of four or more areas gets at least one loop (two ways round).
    if (!versus && members.length >= 4 && links.filter((l) => areas[l.a].zone === z && areas[l.b].zone === z).length < members.length && extra.length) {
      const [a, b] = extra.find(([p, q]) => !linked.has(lk(p, q))) ?? extra[0];
      link(a, b, 'open');
    }
  }
  // Versus maps: no dead ends.
  if (versus)
    for (const a of reached) {
      const deg = links.filter((l) => l.a === a.id || l.b === a.id).length;
      if (deg < 2) for (const b of [...adj.get(a.id)!].sort((p, q) => p - q)) link(a.id, b, 'open');
    }

  // Gates between zones, and keys.
  const keys: Plan['keys'] = [];
  for (let z = 1; z < zones; z++) {
    // Prefer the start zone's hub side (hub and spokes), else the zone just before.
    const pairs: [number, number][] = [];
    for (const a of reached) if (a.zone === z) for (const b of adj.get(a.id)!) if (areas[b].zone < z) pairs.push([b, a.id]);
    pairs.sort((p, q) => areas[q[0]].zone - areas[p[0]].zone || (fromStart.get(p[0]) ?? 0) - (fromStart.get(q[0]) ?? 0) || p[0] - q[0] || p[1] - q[1]);
    const [from, to] = pairs[0];
    const color = KEY_COLORS[z - 1];
    link(from, to, 'gate', color);
    // The key: deep in the zone before (a dead end there, if it has one), never in the start area itself.
    const before = reached.filter((a) => a.zone === z - 1 && a.id !== start);
    const deg = (id: number) => links.filter((l) => l.a === id || l.b === id).length;
    const pool = before.length ? before : reached.filter((a) => a.zone === z - 1);
    const keyArea = [...pool].sort((p, q) => Number(deg(p.id) > 1) - Number(deg(q.id) > 1) || q.depth - p.depth || p.id - q.id)[0];
    keys.push({ key: color, area: keyArea.id, gate: links.length - 1 });
    if (keyArea.id !== start) keyArea.role = 'key';
  }
  // Shortcuts back (loop back to the start zone), opened by a switch on the far side.
  if (!versus && o.complexity >= 3)
    for (let z = 1; z < zones; z++) {
      const pair = reached
        .filter((a) => a.zone === z)
        .flatMap((a) => [...adj.get(a.id)!].filter((b) => areas[b].zone < z && !linked.has(lk(a.id, b))).map((b) => [b, a.id] as [number, number]))
        .sort((p, q) => p[0] - q[0] || p[1] - q[1])[0];
      if (pair) link(pair[0], pair[1], 'shortcut');
    }

  // The exit (campaign): the area in the last zone farthest from the start; the boss room next to it on big maps.
  let exit: number | null = null;
  let boss: number | null = null;
  if (o.mode === 'campaign' || o.mode === 'coop') {
    const last = reached.filter((a) => a.zone === zones - 1 && a.id !== start);
    const pool = last.length ? last : reached.filter((a) => a.id !== start);
    const far = bfs(start);
    const drawnExit = sketched ? sketchAt('E') : undefined;
    exit =
      drawnExit !== undefined && drawnExit !== start
        ? drawnExit
        : ([...pool].sort((p, q) => (far.get(q.id) ?? 0) - (far.get(p.id) ?? 0) || q.id - p.id)[0]?.id ?? null);
    if (exit !== null) {
      areas[exit].role = 'exit';
      const bossPool = pool.filter((a) => a.id !== exit && a.kind !== 'yard' && adj.get(exit!)!.has(a.id));
      const drawnBoss = sketched ? sketchAt('B') : undefined;
      const bossArea =
        drawnBoss !== undefined && drawnBoss !== exit && drawnBoss !== start
          ? areas[drawnBoss]
          : [...bossPool].sort((p, q) => Number(q.big) - Number(p.big) || q.depth - p.depth || p.id - q.id)[0];
      if (bossArea) {
        boss = bossArea.id;
        bossArea.role = 'boss';
      }
    }
  }

  // The main path: the shortest way start → (keys, in order) → exit; for versus maps the start (hub) and its links.
  const path = (from: number, to: number): number[] => {
    const prev = new Map<number, number>([[from, -1]]);
    const q = [from];
    const usable = (l: Link) => l.kind !== 'shortcut';
    while (q.length) {
      const x = q.shift()!;
      if (x === to) break;
      for (const l of links.filter((l2) => usable(l2) && (l2.a === x || l2.b === x)).sort((p, q2) => p.a - q2.a || p.b - q2.b)) {
        const y = l.a === x ? l.b : l.a;
        if (!prev.has(y)) {
          prev.set(y, x);
          q.push(y);
        }
      }
    }
    const out: number[] = [];
    for (let x = to; x !== -1 && prev.has(x); x = prev.get(x)!) out.unshift(x);
    return out;
  };
  const stops = [start, ...keys.map((k) => k.area), ...(exit !== null ? [exit] : [])];
  for (let i = 1; i < stops.length; i++) for (const id of path(stops[i - 1], stops[i])) areas[id].main = true;
  areas[start].main = true;
  areas[start].role = 'start';

  // The hub: the area with the most links (versus maps: the start itself is the middle).
  const degree = (id: number) => links.filter((l) => l.a === id || l.b === id).length;
  const hub = [...reached].filter((a) => a.role === 'path').sort((p, q) => degree(q.id) - degree(p.id) || Number(q.big) - Number(p.big) || p.id - q.id)[0];
  if (hub && (degree(hub.id) >= 3 || versus)) hub.role = 'hub';
  // Dead ends off the main path are side rooms (each gets a reward).
  for (const a of reached) if (a.role === 'path' && !a.main) a.role = 'side';
  if (mirrored)
    for (const a of reached) {
      const c = plotCentre(a).c;
      a.side = c < (cols - 1) / 2 - 0.1 ? 0 : c > (cols - 1) / 2 + 0.1 ? 1 : 2;
      if (a.role !== 'start') a.role = a.side === 2 ? 'mid' : a.role;
    }

  // Only areas the start reaches are kept (renumbered).
  const keep = new Map(reached.map((a, i) => [a.id, i]));
  const outAreas = reached.map((a) => ({ ...a, id: keep.get(a.id)! }));
  const outLinks = links.filter((l) => keep.has(l.a) && keep.has(l.b)).map((l) => ({ ...l, a: keep.get(l.a)!, b: keep.get(l.b)! }));
  return {
    W,
    H,
    cols,
    rows,
    P,
    margin,
    colX,
    colW,
    rowY,
    rowH,
    ax,
    ay,
    setting: o.setting,
    areas: outAreas,
    links: outLinks,
    zones,
    start: keep.get(start)!,
    exit: exit === null ? null : (keep.get(exit) ?? null),
    keys: keys.filter((k) => keep.has(k.area)).map((k) => ({ ...k, area: keep.get(k.area)! })),
    boss: boss === null ? null : (keep.get(boss) ?? null),
    mirrored,
  };
}
