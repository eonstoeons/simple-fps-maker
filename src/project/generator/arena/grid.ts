/**
 * ARENA: grid arenas, the second family of arena forms (hub arenas and the three-lane team arena are the first).
 *
 * The ground is cut into a grid of blocks of different sizes, one-cell walls between them. Some blocks stay solid
 * (a building, a rock, a machine hall), some pairs join into one bigger space, and every block beside another gets a
 * doorway to it, so there are loops everywhere and no dead end. The middle is a block off the map's centre (team
 * maps: on the centre line), with a raised or sunken core. Three forms:
 * - warren: rooms and halls, few solid blocks (labs, bunkers, shopping centres, castles);
 * - blocks: yards and streets round solid blocks, the walls between yards broken into short pieces (cities, camps);
 * - terraces: bands of ground a step apart (stairs in every doorway between them), rising across the map (ruins,
 *   hillsides, hell's ledges, factory floors).
 * Team maps are drawn on the left half and mirrored; the right-hand column crosses the centre line. Horde maps (and
 * deathmatch maps that are horde maps too) get gates at the edges, as hub arenas do.
 */
import type { Rng } from '../../../music/rng';
import { Board, STOREY, type P } from './board';
import {
  DM_SIZE,
  HORDE_SIZE,
  SUPPLY,
  TEAM_SIZE,
  bowl,
  buttresses,
  connect,
  cover,
  crossings,
  gate,
  gateEdges,
  gateRoom,
  lookout,
  neighbours,
  noDeadEnds,
  platform,
  supplyPoints,
  type Layout,
  type LayoutInput,
  type Side,
} from './layouts';

export type GridForm = 'warren' | 'blocks' | 'terraces';

/** The list in an order from the code (shuffled in place). */
function shuffle<T>(rng: Rng, list: T[]): T[] {
  for (let k = list.length - 1; k > 0; k--) {
    const j = rng.int(0, k);
    [list[k], list[j]] = [list[j], list[k]];
  }
  return list;
}

/** Block sizes along a length (one-cell walls between), each about lo to hi, from the code. */
function split(len: number, lo: number, hi: number, rng: Rng): number[] {
  const n = Math.max(1, Math.round((len + 1) / ((lo + hi) / 2 + 1)));
  const free = len - (n - 1);
  const out = Array.from({ length: n }, (_, k) => Math.floor(free / n) + (k < free % n ? 1 : 0));
  for (let t = 0; t < n * 3; t++) {
    const a = rng.int(0, n - 1);
    const c = rng.int(0, n - 1);
    const m = rng.int(1, 3);
    if (a !== c && out[a] - m >= lo && out[c] + m <= hi) {
      out[a] -= m;
      out[c] += m;
    }
  }
  return out;
}

/**
 * Node-disjoint routes between two sets of nodes of a graph (`through`: nodes a route may pass; each node of `to`
 * takes `toCap` routes at most). Up to 8.
 */
function disjoint(nb: Map<number, Set<number>>, n: number, from: Set<number>, to: Set<number>, through: (r: number) => boolean, toCap: number): number {
  // Node splitting: in = 2r, out = 2r + 1; source 2n, sink 2n + 1.
  const S = 2 * n;
  const T = 2 * n + 1;
  const cap = new Map<number, number>();
  const adj: number[][] = Array.from({ length: 2 * n + 2 }, () => []);
  const key = (u: number, v: number) => u * (2 * n + 2) + v;
  const add = (u: number, v: number, c: number) => {
    if (!cap.has(key(u, v))) {
      adj[u].push(v);
      adj[v].push(u);
      cap.set(key(v, u), cap.get(key(v, u)) ?? 0);
    }
    cap.set(key(u, v), (cap.get(key(u, v)) ?? 0) + c);
  };
  for (let r = 0; r < n; r++) if (through(r) || from.has(r) || to.has(r)) add(2 * r, 2 * r + 1, from.has(r) || to.has(r) ? 99 : 1);
  for (const r of from) add(S, 2 * r, 99);
  for (const r of to) add(2 * r + 1, T, toCap);
  for (const [r, set] of nb) for (const o of set) if (!to.has(r)) add(2 * r + 1, 2 * o, 1);
  let flow = 0;
  for (; flow < 8; flow++) {
    const prev = new Int32Array(2 * n + 2).fill(-1);
    prev[S] = S;
    const q = [S];
    while (q.length && prev[T] < 0) {
      const u = q.shift()!;
      for (const v of adj[u]) if (prev[v] < 0 && (cap.get(key(u, v)) ?? 0) > 0) ((prev[v] = u), q.push(v));
    }
    if (prev[T] < 0) break;
    for (let v = T; v !== S; v = prev[v]) {
      const u = prev[v];
      cap.set(key(u, v), cap.get(key(u, v))! - 1);
      cap.set(key(v, u), (cap.get(key(v, u)) ?? 0) + 1);
    }
  }
  return flow;
}

/** Node-disjoint routes between two sets of regions over the board's doorways. */
const routesBetween = (b: Board, from: Set<number>, to: Set<number>, through: (r: number) => boolean, toCap = 99) =>
  disjoint(neighbours(b), b.regions.length, from, to, through, toCap);

/** Grid arenas: deathmatch, team and horde. */
export function gridArena(i: LayoutInput, form: GridForm): Layout {
  const { rng, style } = i;
  const team = i.mode === 'team';
  const horde = i.mode === 'horde';
  const gated = !team && (horde || i.gates > 0);
  let W: number;
  let H: number;
  if (team) {
    const [W0, H0] = TEAM_SIZE[i.size];
    W = W0 + 2 * rng.int(-1, 1);
    H = H0 + 2 * rng.int(-1, 1);
  } else {
    const S = (horde ? HORDE_SIZE : DM_SIZE)[i.size];
    const stretch = rng.pick([0.8, 1, 1, 1.25]);
    W = Math.round(S * Math.sqrt(stretch));
    H = Math.round(S / Math.sqrt(stretch));
  }
  const b = new Board(W, H);
  const M = W / 2;
  const balconies = new Map<number, P[]>();
  const kindOf = (sky: boolean) => (sky ? ('yard' as const) : ('room' as const));
  const ceilFor = (base: number) => Math.max(base, i.ceil);

  // Gates: which edges (the arena keeps clear of those edges by the gate's depth).
  const cd = i.bigGate ? 5 : 3;
  const G = cd + 4;
  const gateSides: Side[] = gated ? gateEdges(Math.max(2, Math.min(6, i.gates)), (s) => gateRoom(s === 'north' || s === 'south' ? W : H, G), rng) : [];
  const m = (s: Side) => (gateSides.includes(s) ? G : 1);
  const x0 = m('west');
  const y0 = m('north');
  const x1 = team ? M : W - m('east');
  const y1 = H - m('south');

  // The grid.
  // (Team maps: bigger blocks, so fewer spaces, each with its own supplies twice over.)
  const [lo, hi] = (form === 'warren' ? [6, 11] : form === 'blocks' ? [7, 12] : [7, 13]).map((v) => v + (team ? 2 : 0));
  const colW = team
    ? (() => {
        const baseW = rng.int(8, 10);
        const lastW = rng.int(5, 7);
        return [baseW, ...split(x1 - x0 - baseW - lastW - 2, lo, hi, rng), lastW];
      })()
    : split(x1 - x0, lo, hi, rng);
  const rowH = split(y1 - y0, lo, hi, rng);
  const cols = colW.length;
  const rows = rowH.length;
  const bx: number[] = [];
  const by: number[] = [];
  for (let c = 0, x = x0; c < cols; x += colW[c] + 1, c++) bx.push(x);
  for (let r = 0, y = y0; r < rows; y += rowH[r] + 1, r++) by.push(y);
  const at = (c: number, r: number) => r * cols + c;
  const N = cols * rows;
  const gridNb = (k: number): number[] => {
    const c = k % cols;
    const r = Math.floor(k / cols);
    const out: number[] = [];
    if (c > 0) out.push(at(c - 1, r));
    if (c < cols - 1) out.push(at(c + 1, r));
    if (r > 0) out.push(at(c, r - 1));
    if (r < rows - 1) out.push(at(c, r + 1));
    return out;
  };
  const centre = (k: number) => ({ x: bx[k % cols] + colW[k % cols] / 2, y: by[Math.floor(k / cols)] + rowH[Math.floor(k / cols)] / 2 });

  // The middle: team maps, the right-hand block nearest the centre row; else a block off the map's centre (one of the
  // inner ones, from the code), not always the one in the very middle.
  const rowOf = (y: number) => {
    let best = 0;
    for (let r = 0; r < rows; r++) if (Math.abs(by[r] + rowH[r] / 2 - y) < Math.abs(by[best] + rowH[best] / 2 - y)) best = r;
    return best;
  };
  // The outline: often not a plain rectangle (a corner, two corners, all four, an edge's middle or the centre left
  // out; on team maps the top or bottom of the field, or a block in it), so arenas of one form differ in shape too.
  const solid = new Uint8Array(N);
  const edgeKept = (k: number) => {
    const c = k % cols;
    const r = Math.floor(k / cols);
    return gateSides.some(
      (s) => (s === 'north' && r === 0) || (s === 'south' && r === rows - 1) || (s === 'west' && c === 0) || (s === 'east' && c === cols - 1),
    );
  };
  const fc = Math.max(1, Math.floor(cols / 3));
  const fr = Math.max(1, Math.floor(rows / 3));
  const inC = (c: number, lo: number, hi: number) => c >= lo && c < hi;
  const shapeOut = (kind: string): number[] =>
    [...Array(N).keys()].filter((k) => {
      const c = k % cols;
      const r = Math.floor(k / cols);
      const left = c < fc;
      const right = c >= cols - fc;
      const top = r < fr;
      const bottom = r >= rows - fr;
      if (team) {
        // (A notch at the middle of the top or bottom edge: the centre column's end block and the one beside it, both
        // halves alike; the far corners of the bases' columns; or a block in the middle of the field.)
        const notchTop = c >= 1 && c >= cols - 2 && r === 0;
        const notchBottom = c >= 1 && c >= cols - 2 && r === rows - 1;
        const end = c === 0 && (r === 0 || r === rows - 1);
        if (kind === 'notch') return notchTop;
        if (kind === 'notches') return notchTop || notchBottom;
        if (kind === 'ends') return end;
        if (kind === 'notch+ends') return notchTop || end;
        if (kind === 'hole') return c === Math.floor(cols / 2) && r === Math.floor(rows / 2) && c >= 1 && c <= cols - 2;
        return false;
      }
      // (One corner: a quarter of the map or near it, so the arena is an L.)
      if (kind === 'corner') return c >= cols - Math.max(1, Math.round(cols * 0.45)) && r < Math.max(1, Math.round(rows * 0.45));
      if (kind === 'corners') return (left && top) || (right && bottom);
      if (kind === 'plus') return (left || right) && (top || bottom);
      if (kind === 'notch') return top && inC(c, fc, cols - fc);
      if (kind === 'centre') return cols >= 4 && rows >= 4 && inC(c, fc, cols - fc) && inC(r, fr, rows - fr);
      return false;
    });
  const outlines = team ? ['notch', 'notches', 'ends', 'notch+ends', 'hole', 'notch'] : ['corner', 'corners', 'plus', 'notch', 'centre', 'corner'];
  let outline = rng.pick(outlines);
  // (A corner or notch on a different side each time: the map is turned by flipping which blocks count as which.)
  const flipX = rng.chance(0.5);
  const flipY = rng.chance(0.5);
  const turned = (k: number) => {
    const c = k % cols;
    const r = Math.floor(k / cols);
    return at(flipX && !team ? cols - 1 - c : c, flipY ? rows - 1 - r : r);
  };
  let cut = shapeOut(outline)
    .map(turned)
    .filter((k) => !edgeKept(k));
  for (const k of cut) solid[k] = 1;
  const openNb = (k: number) => gridNb(k).filter((o) => !solid[o]).length;
  const connected = () => {
    const start = [...Array(N).keys()].find((k) => !solid[k]);
    if (start === undefined) return false;
    const seen = new Uint8Array(N);
    const q = [start];
    seen[start] = 1;
    while (q.length) for (const o of gridNb(q.shift()!)) if (!solid[o] && !seen[o]) ((seen[o] = 1), q.push(o));
    return [...Array(N).keys()].every((k) => solid[k] || seen[k]);
  };
  const sound = () => connected() && [...Array(N).keys()].every((k) => solid[k] || openNb(k) >= 2);
  if (!sound()) {
    for (const k of cut) solid[k] = 0;
    cut = [];
  }
  // The middle: team maps, the right-hand block nearest the centre row; else an open block off the map's centre (one
  // of the inner ones, from the code), not always the one in the very middle.
  const pickHub = () => {
    if (team) return at(cols - 1, rowOf(H / 2));
    const open = [...Array(N).keys()].filter((k) => !solid[k]);
    const inner = open.filter((k) => k % cols > 0 && k % cols < cols - 1 && Math.floor(k / cols) > 0 && Math.floor(k / cols) < rows - 1);
    const byCentre = [...open].sort(
      (p, q) => Math.hypot(centre(p).x - W / 2, centre(p).y - H / 2) - Math.hypot(centre(q).x - W / 2, centre(q).y - H / 2) || p - q,
    );
    return inner.length ? rng.pick(inner) : byCentre[0];
  };
  let hubK = pickHub();
  // Team: the red base on the left edge, at the top, the middle or the bottom (two blocks tall at an edge row).
  let baseKs: number[] = [];
  // Groups: the spaces blocks make (a block alone, or two joined); the base's blocks are one.
  const grp = new Int32Array(N);
  for (let k = 0; k < N; k++) grp[k] = k;
  /** Where the base may go: its column's first open row, its last, or the middle one (the outline may take corners). */
  const baseSpots = (): number[][] => {
    const open0 = [...Array(rows).keys()].filter((r) => !solid[at(0, r)]);
    if (!open0.length) return [];
    const first = open0[0];
    const last = open0[open0.length - 1];
    const two = (rb: number) =>
      open0.length >= 3 && (rb === first || rb === last) ? [at(0, rb), at(0, rb === first ? open0[1] : open0[open0.length - 2])] : [at(0, rb)];
    return [first, last, open0.includes(rowOf(H / 2)) ? rowOf(H / 2) : open0[Math.floor(open0.length / 2)]].map(two);
  };
  const setBase = (ks: number[]) => {
    for (const k of baseKs) grp[k] = k;
    baseKs = ks;
    for (const k of ks) grp[k] = ks[0];
  };
  if (team) setBase(rng.pick(baseSpots()));
  /**
   * Enough separate ways on the block graph (every two open blocks side by side get a doorway): team, from the base
   * to three spaces of the centre column at least; else three between the middle and each quarter of the map and
   * between any two quarters.
   */
  const routesOk = (): boolean => {
    const nb = new Map<number, Set<number>>();
    for (let k = 0; k < N; k++) {
      if (solid[k]) continue;
      for (const o of gridNb(k)) {
        if (solid[o] || grp[o] === grp[k]) continue;
        if (!nb.has(grp[k])) nb.set(grp[k], new Set());
        nb.get(grp[k])!.add(grp[o]);
      }
    }
    if (team) {
      const centreCol = new Set<number>();
      for (let r = 0; r < rows; r++) if (!solid[at(cols - 1, r)]) centreCol.add(grp[at(cols - 1, r)]);
      return disjoint(nb, N, new Set([grp[baseKs[0]]]), centreCol, (x) => !centreCol.has(x), 1) >= 3;
    }
    // (Each space's quarter by the middle of its bounding box, as the plan's areas are judged.)
    const box = new Map<number, { x0: number; y0: number; x1: number; y1: number }>();
    for (let k = 0; k < N; k++) {
      if (solid[k]) continue;
      const c = k % cols;
      const r = Math.floor(k / cols);
      const o = box.get(grp[k]);
      box.set(grp[k], {
        x0: Math.min(o?.x0 ?? 1e9, bx[c]),
        y0: Math.min(o?.y0 ?? 1e9, by[r]),
        x1: Math.max(o?.x1 ?? -1, bx[c] + colW[c]),
        y1: Math.max(o?.y1 ?? -1, by[r] + rowH[r]),
      });
    }
    const q = new Map<string, Set<number>>();
    // (A space near the line between two quarters can tip either way once its doorways are cut: it counts in neither;
    // where it could be all of a quarter, it needs three ways to the middle and to every quarter by itself.)
    const between: string[][] = [];
    for (const [g, s] of box) {
      if (g === grp[hubK]) continue;
      const x = (s.x0 + s.x1) / 2 - W / 2;
      const y = (s.y0 + s.y1) / 2 - H / 2;
      if (Math.abs(Math.abs(x) / W - Math.abs(y) / H) <= 1 / W + 1 / H) {
        between.push([String(g), x < 0 ? 'w' : 'e', y < 0 ? 'n' : 's']);
        continue;
      }
      const key = Math.abs(x) / W > Math.abs(y) / H ? (x < 0 ? 'w' : 'e') : y < 0 ? 'n' : 's';
      if (!q.has(key)) q.set(key, new Set());
      q.get(key)!.add(g);
    }
    const groups = [new Set([grp[hubK]]), ...q.values()];
    for (let a = 0; a < groups.length; a++)
      for (let c = a + 1; c < groups.length; c++) if (disjoint(nb, N, groups[a], groups[c], () => true, 99) < 3) return false;
    for (const [g, ka, kb] of between)
      if (!q.has(ka) || !q.has(kb)) for (const set of groups) if (disjoint(nb, N, new Set([Number(g)]), set, () => true, 99) < 3) return false;
    return true;
  };
  // An outline that costs a route (or leaves none) gives way to the others in turn (never over the middle or the base),
  // then to the plain rectangle.
  // (Team maps: the base may move along its column to make an outline work.)
  if (!cut.length || !routesOk()) {
    for (const k of cut) solid[k] = 0;
    cut = [];
    const was = baseKs;
    search: for (const kind of [
      outline,
      ...shuffle(
        rng,
        [...new Set(outlines)].filter((o) => o !== outline),
      ),
    ]) {
      const ks = shapeOut(kind)
        .map(turned)
        .filter((k) => !edgeKept(k) && k !== hubK && (team || !baseKs.includes(k)));
      if (!ks.length) continue;
      for (const k of ks) solid[k] = 1;
      for (const spot of team ? baseSpots() : [baseKs]) {
        if (team) setBase(spot);
        if (sound() && routesOk()) {
          cut = ks;
          outline = kind;
          break search;
        }
      }
      for (const k of ks) solid[k] = 0;
    }
    if (!cut.length) {
      outline = 'none';
      if (team) setBase(was);
    }
  }
  const strict = routesOk();
  /** Every space joins two others at least (no dead end). */
  const degreesOk = () => {
    const nb = new Map<number, Set<number>>();
    for (let k = 0; k < N; k++) {
      if (solid[k]) continue;
      if (!nb.has(grp[k])) nb.set(grp[k], new Set());
      for (const o of gridNb(k)) if (!solid[o] && grp[o] !== grp[k]) nb.get(grp[k])!.add(grp[o]);
    }
    return [...nb.values()].every((set) => set.size >= 2);
  };

  // Solid blocks (buildings, rocks, machine halls), sometimes two side by side: never the middle, the base or what
  // touches it, the team's centre column or a gate edge's outer blocks; never leaving a block with fewer than two open
  // neighbours, the open blocks in two, or too few separate ways.
  const keep = new Set<number>([hubK, ...baseKs]);
  if (team) {
    for (const k of baseKs) for (const o of gridNb(k)) keep.add(o);
    for (let r = 0; r < rows; r++) keep.add(at(cols - 1, r));
  }
  for (let k = 0; k < N; k++) if (edgeKept(k)) keep.add(k);
  const solidRate = form === 'blocks' ? 0.34 : form === 'warren' ? 0.14 : 0.2;
  const trySolid = (k: number) => {
    if (keep.has(k) || solid[k]) return false;
    solid[k] = 1;
    if (!sound() || !degreesOk() || (strict && !routesOk())) {
      solid[k] = 0;
      return false;
    }
    return true;
  };
  for (const k of shuffle(rng, [...Array(N).keys()])) {
    if (!rng.chance(solidRate) || !trySolid(k)) continue;
    if (rng.chance(0.35)) {
      const o = shuffle(rng, gridNb(k))[0];
      trySolid(o);
    }
  }

  // Terraces: bands across the map a step apart (team maps: columns, so the bases sit low or high and both halves match).
  const byRow = !team && rng.chance(0.5);
  const bands = Math.min(3, byRow ? rows : cols);
  const rising = rng.chance(0.5);
  const bandOf = (k: number) => {
    const t = byRow ? Math.floor(k / cols) : k % cols;
    const n = byRow ? rows : cols;
    const band = Math.min(bands - 1, Math.floor((t * bands) / n));
    return rising ? band : bands - 1 - band;
  };

  // Joins: some pairs of blocks side by side become one space; along the terraces' bands only (a join never spans two
  // levels); on team maps along a row only, never in the centre column or beside the base. Never costing a route.
  const mergeRate = form === 'warren' ? 0.28 : form === 'blocks' ? 0.2 : 0.3;
  const single = (k: number) => !solid[k] && grp[k] === k && [...Array(N).keys()].every((o) => o === k || grp[o] !== k);
  const joinable = (k: number, o: number) => {
    if (!single(o) || !single(k) || o === hubK || baseKs.includes(o)) return false;
    if (form === 'terraces' && bandOf(k) !== bandOf(o)) return false;
    if (team && (Math.floor(k / cols) !== Math.floor(o / cols) || k % cols === cols - 1 || o % cols === cols - 1)) return false;
    if (team && baseKs.some((bk) => gridNb(bk).includes(k) || gridNb(bk).includes(o))) return false;
    return true;
  };
  const tryJoin = (k: number, o: number) => {
    grp[o] = grp[k];
    if (!degreesOk() || (strict && !routesOk())) {
      grp[o] = o;
      return false;
    }
    return true;
  };
  // A small middle (not on team maps) takes a neighbour in.
  if (!team && colW[hubK % cols] * rowH[Math.floor(hubK / cols)] < 110) {
    for (const o of shuffle(rng, gridNb(hubK))) if (!solid[o] && (form !== 'terraces' || bandOf(o) === bandOf(hubK)) && single(o) && tryJoin(hubK, o)) break;
  }
  for (const k of shuffle(rng, [...Array(N).keys()])) {
    if (!single(k) || k === hubK || baseKs.includes(k) || !rng.chance(mergeRate)) continue;
    for (const o of shuffle(rng, gridNb(k))) if (joinable(k, o) && tryJoin(k, o)) break;
  }

  // Regions: the middle first (region 0), the base, then the rest.
  const regOf = new Int32Array(N).fill(-1);
  const blocksOf = new Map<number, number[]>();
  const word = (k: number, yard: boolean, big: boolean) => {
    const c = centre(k);
    const ns = c.y < H * 0.36 ? 'north' : c.y > H * 0.64 ? 'south' : '';
    const we = c.x < W * 0.36 ? 'west' : c.x > W * 0.64 ? 'east' : '';
    const where = ns && we ? `${ns}-${we}` : ns || we || 'inner';
    const what = yard ? (form === 'blocks' ? 'street' : form === 'terraces' ? 'terrace' : 'yard') : big ? 'hall' : 'room';
    return `${where} ${what}`;
  };
  const members = (g: number) => [...Array(N).keys()].filter((k) => !solid[k] && grp[k] === g);
  const hub = b.region({ role: 'hub', kind: kindOf(style.hubSky), label: 'the middle', ...(team ? { side: 2 } : {}), ceil: ceilFor(20) });
  blocksOf.set(hub, members(grp[hubK]));
  let base = -1;
  if (team) {
    base = b.region({ role: 'base', kind: 'room', label: 'red base', side: 0, ceil: 16 });
    blocksOf.set(base, members(grp[baseKs[0]]));
  }
  for (const k of [...Array(N).keys()]) {
    if (solid[k] || grp[k] !== k || k === grp[hubK] || (team && k === grp[baseKs[0]])) continue;
    const ks = members(k);
    const yard = form === 'blocks' ? rng.chance(0.75) : form === 'warren' ? false : style.beltSky;
    const cells = ks.reduce((t, x) => t + colW[x % cols] * rowH[Math.floor(x / cols)], 0);
    const corner = (k % cols === 0 || k % cols === cols - 1) && (Math.floor(k / cols) === 0 || Math.floor(k / cols) === rows - 1);
    const id = b.region({ role: corner ? 'side' : 'path', kind: kindOf(yard), label: word(k, yard, cells >= 110), ceil: ceilFor(yard ? 12 : 10) });
    blocksOf.set(id, ks);
  }
  for (const [id, ks] of blocksOf) for (const k of ks) regOf[k] = id;
  // Carve each region: the bounding box of its blocks (joined blocks share a row or a column).
  const rectOf = (ks: number[]) => {
    const xs = ks.map((k) => k % cols);
    const ys = ks.map((k) => Math.floor(k / cols));
    const c0 = Math.min(...xs);
    const c1 = Math.max(...xs);
    const r0 = Math.min(...ys);
    const r1 = Math.max(...ys);
    return { x: bx[c0], y: by[r0], w: bx[c1] + colW[c1] - bx[c0], h: by[r1] + rowH[r1] - by[r0] };
  };
  for (const [id, ks] of blocksOf) {
    const r = rectOf(ks);
    b.carveRect(r.x, r.y, r.w, r.h, id);
  }

  // Levels.
  const levelSet = rng.pick([
    [0, 4],
    [0, -4],
  ]);
  for (const [id, ks] of blocksOf) {
    if (id === hub && form !== 'terraces') continue;
    const dh = form === 'terraces' ? 4 * bandOf(ks[0]) - 4 : rng.chance(0.4) ? levelSet[1] : 0;
    if (dh) b.lift(id, dh);
  }

  // Horde gates on their edges, where both passages meet open ground: the gate takes the level of the ground its first
  // passage meets; where the second meets ground a step higher or lower, its last cells are a stair.
  const gateGroups: number[][] = [];
  if (gated) {
    const per = new Map<Side, number>();
    for (const s of gateSides) per.set(s, (per.get(s) ?? 0) + 1);
    for (const [s, k] of per) {
      const horiz = s === 'north' || s === 'south';
      const len = horiz ? W : H;
      const glo = (horiz ? m('west') : m('north')) + 9;
      const ghi = len - (horiz ? m('east') : m('south')) - 10;
      const put = (u: number, v: number): P =>
        s === 'north' ? { x: u, y: v } : s === 'south' ? { x: u, y: H - 1 - v } : s === 'west' ? { x: v, y: u } : { x: W - 1 - v, y: u };
      // The arena's first row or column on this edge.
      const meets = (u: number) => {
        const p = put(u, G);
        return b.isFloor(p.x, p.y) && !b.st[b.i(p.x, p.y)] ? b.h[b.i(p.x, p.y)] : null;
      };
      const ok: { u: number; ha: number; hb: number }[] = [];
      for (let u = glo; u <= ghi; u++) {
        const ha = [-7, -6, -5].map((d) => meets(u + d));
        const hb = [5, 6, 7].map((d) => meets(u + d));
        if (ha.some((h) => h === null || h !== ha[0]) || hb.some((h) => h === null || h !== hb[0])) continue;
        if (Math.abs(ha[0]! - hb[0]!) <= 4) ok.push({ u, ha: ha[0]!, hb: hb[0]! });
      }
      const chosen: { u: number; ha: number; hb: number }[] = [];
      for (let j = 0; j < k; j++) {
        const free = ok.filter((o) => chosen.every((c) => Math.abs(c.u - o.u) >= 19));
        if (!free.length) break;
        // Spread: the j-th of k along the edge, at a level spot if one is near.
        const want = k === 1 ? glo + (ghi - glo) * (0.25 + 0.5 * rng.next()) : glo + ((ghi - glo) * j) / (k - 1);
        chosen.push(free.sort((p, q) => Math.abs(p.u - want) + (p.ha !== p.hb ? 6 : 0) - Math.abs(q.u - want) - (q.ha !== q.hb ? 6 : 0) || p.u - q.u)[0]);
      }
      for (const c of chosen) {
        const ids = gate(b, s, c.u, cd, i.ceil, style.ringSky);
        if (c.ha) for (const id of ids) b.lift(id, c.ha);
        if (c.hb !== c.ha)
          b.ramp(
            [5, 6, 7].map((d) => put(c.u + d, cd + 3)),
            (c.ha + c.hb) / 2,
          );
        gateGroups.push(ids);
      }
    }
  }

  // The middle's core: raised (a tower or a dais), sunken (a bowl), or pillars round a low dais. Team maps: a platform
  // on the centre line (mirrored, it is one), stairs facing the lanes.
  const hr = rectOf(blocksOf.get(hub)!);
  const small = Math.min(hr.w, hr.h);
  // The middle's own level (terraces lift it with its band).
  const g0 = b.h[b.i(hr.x, hr.y)];
  const ccx = hr.x + (hr.w - 1) / 2;
  const ccy = hr.y + (hr.h - 1) / 2;
  let coreTop: P[] = [];
  if (team) {
    const th = Math.max(4, Math.min(8, Math.floor(hr.h / 3)));
    const tw = Math.min(3, hr.w - 3);
    coreTop = platform(b, hub, M - tw, Math.round(ccy - th / 2), tw, th, 4, ['west', 'north', 'south'], 2, g0);
    b.middle = { x: M - 1, y: Math.round(ccy) };
  } else {
    const core = rng.pick(style.cores);
    if (core === 'tower' && small >= 14) {
      const t = Math.max(3, Math.min(5, Math.round(small / 4)));
      coreTop = platform(b, hub, Math.round(ccx - t / 2 + 0.5), Math.round(ccy - t / 2 + 0.5), t, t, STOREY, ['north', 'south', 'west', 'east'], 2, g0);
    } else if ((core === 'dais' || core === 'tower') && small >= 8) {
      const dd = Math.max(4, Math.min(7, Math.round(small / 3)));
      coreTop = platform(b, hub, Math.round(ccx - dd / 2 + 0.5), Math.round(ccy - dd / 2 + 0.5), dd, dd, 4, ['north', 'south', 'west', 'east'], 3, g0);
    } else if (core === 'bowl' && small >= 10 && form !== 'terraces') {
      const dd = Math.max(5, Math.min(9, Math.round(small / 2.5)));
      bowl(b, hub, Math.round(ccx - dd / 2 + 0.5), Math.round(ccy - dd / 2 + 0.5), dd, dd, 4);
    } else if (small >= 12 && form !== 'terraces') {
      coreTop = platform(b, hub, Math.round(ccx - 1.5), Math.round(ccy - 1.5), 4, 4, 4, ['north', 'south', 'west', 'east'], 2);
      const r = Math.max(4, Math.round(small / 5));
      for (const [sx, sy] of [
        [-1, -1],
        [1, -1],
        [-1, 1],
        [1, 1],
      ])
        b.block(Math.round(ccx + sx * r - 0.5), Math.round(ccy + sy * r - 0.5), 2, 2);
    }
    b.middle = coreTop.length ? coreTop[Math.floor(coreTop.length / 2)] : { x: Math.round(ccx), y: Math.round(ccy) };
    if (!b.isFloor(b.middle.x, b.middle.y)) b.middle = b.cellsOf(hub)[0];
  }
  b.power.push(b.middle);
  if (coreTop.length) balconies.set(hub, coreTop);

  // Doorways: every two regions side by side get one (long walls two); between two yards of a street grid the wall is
  // broken into short pieces. Team maps keep doorways off the centre line (with its mirror, a doorway there would
  // open into one wide space).
  const off = team ? (p: P) => p.x <= M - 3 : undefined;
  const ids = [...blocksOf.keys()];
  const pairs: [number, number][] = [];
  for (let a = 0; a < ids.length; a++) for (let c = a + 1; c < ids.length; c++) if (crossings(b, ids[a], ids[c]).length) pairs.push([ids[a], ids[c]]);
  for (const [ra, rb] of shuffle(rng, pairs)) {
    const yards = b.regions[ra].kind === 'yard' && b.regions[rb].kind === 'yard' && ra !== hub && rb !== hub;
    if (form === 'blocks' && yards && !team) {
      let made = false;
      for (const run of crossings(b, ra, rb)) {
        if (run.length < 6) continue;
        let k = rng.int(1, 2);
        while (k < run.length - 1) {
          const open = rng.int(2, 3);
          b.doorway(run.slice(k, Math.min(run.length - 1, k + open)), ra);
          made = true;
          k += open + rng.int(3, 6);
        }
      }
      if (made) continue;
    }
    connect(b, ra, rb, 3, rng, off);
    if (crossings(b, ra, rb).some((run) => run.length >= 14)) connect(b, ra, rb, 2, rng, off);
  }
  noDeadEnds(b, rng);

  // Enough separate ways: team, from the base to the centre column three at least; else between the middle and each
  // quarter of the map. Where short, every wall still without a doorway gets one.
  const gateReg = new Set(gateGroups.flat());
  const through = (r: number) => !gateReg.has(r);
  const enough = () => {
    if (team) {
      const centreCol = new Set<number>();
      for (let r = 0; r < rows; r++) if (!solid[at(cols - 1, r)]) centreCol.add(regOf[at(cols - 1, r)]);
      return routesBetween(b, new Set([base]), centreCol, (r) => through(r) && !centreCol.has(r), 1) >= Math.min(3, centreCol.size);
    }
    const q = new Map<string, Set<number>>();
    for (const [id] of blocksOf) {
      if (id === hub) continue;
      // (By the middle of its cells' bounding box, as the map's areas are judged.)
      const c = b.cellsOf(id);
      const x = (Math.min(...c.map((p) => p.x)) + Math.max(...c.map((p) => p.x)) + 1) / 2 - W / 2;
      const y = (Math.min(...c.map((p) => p.y)) + Math.max(...c.map((p) => p.y)) + 1) / 2 - H / 2;
      const k = Math.abs(x) / W > Math.abs(y) / H ? (x < 0 ? 'w' : 'e') : y < 0 ? 'n' : 's';
      if (!q.has(k)) q.set(k, new Set());
      q.get(k)!.add(id);
    }
    const groups = [new Set([hub]), ...q.values()];
    for (let a = 0; a < groups.length; a++) for (let c = a + 1; c < groups.length; c++) if (routesBetween(b, groups[a], groups[c], through) < 3) return false;
    return true;
  };
  if (!enough()) for (const [ra, rb] of pairs) if (!neighbours(b).get(ra)!.has(rb)) connect(b, ra, rb, 3, rng, off);

  // Lookouts on big open ground; cover in the middle and on open ground; pillars in big rooms; blocks against the
  // walls of open ground.
  for (const [id] of blocksOf) {
    const cells = b.cellsOf(id).length;
    if (id === hub || id === base || b.regions[id].kind !== 'yard') continue;
    if (cells >= 140 && rng.chance(0.5)) {
      const top = lookout(b, id, rng, rng.chance(0.5));
      if (top.length) balconies.set(id, top);
    }
  }
  const keepCore = team ? (x: number) => x >= M - 6 : (x: number, y: number) => Math.hypot(x - ccx, y - ccy) < small / 4 + 2;
  cover(b, hub, Math.round((style.cover * b.cellsOf(hub).length) / (team ? 140 : 100)), rng, keepCore, b.middle!);
  for (const [id] of blocksOf) {
    if (id === hub || id === base) continue;
    const cells = b.cellsOf(id).length;
    if (b.regions[id].kind === 'yard') {
      cover(b, id, Math.round((style.cover * cells) / 100), rng, () => false, b.middle!);
      if (!team) buttresses(b, id, rng, b.middle!);
    } else if (cells >= 70) cover(b, id, 1 + (cells >= 120 ? 1 : 0), rng, () => false, b.middle!);
  }

  // The start: team, the base; horde, the room furthest from every gate; deathmatch, any room but the middle.
  const rooms = [...blocksOf.keys()].filter((id) => id !== hub && b.cellsOf(id).length >= 12);
  const far = (r: number) => {
    const c = b.cellsOf(r);
    const x = c.reduce((t, p) => t + p.x, 0) / c.length;
    const y = c.reduce((t, p) => t + p.y, 0) / c.length;
    return Math.min(...b.gates.map((g) => Math.hypot(g.x - x, g.y - y)));
  };
  const start = team ? base : !rooms.length ? hub : b.gates.length ? [...rooms].sort((p, q) => far(q) - far(p) || p - q)[0] : rng.pick(rooms);
  if (!team && start !== hub) b.regions[start].role = 'start';
  if (team) {
    const c = b.cellsOf(base);
    b.base = { x: Math.round(c.reduce((t, p) => t + p.x, 0) / c.length), y: Math.round(c.reduce((t, p) => t + p.y, 0) / c.length) };
  }
  const supply = horde ? supplyPoints(b, SUPPLY[i.size], new Set([start]), rng) : [];
  if (team) b.mirror();
  b.close();
  const solids = [...solid].filter(Boolean).length;
  return {
    board: b,
    start,
    hub,
    balconies,
    supply,
    shape: `${style.id}/${form}/${cols}x${rows}/${outline}${solids ? `/solid${solids}` : ''}${gateGroups.length ? `/gates${gateGroups.length}` : ''}`,
  };
}
