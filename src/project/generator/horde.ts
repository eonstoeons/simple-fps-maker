/**
 * MPH: horde maps get their own pass after the things are placed. A horde map is built round a survival idea (its
 * style), not a deathmatch map with enemies added:
 *
 *   arena      Arena survival: entries all round an open middle; no wall to put your back to
 *   laststand  Last stand: the middle is the place to hold; entries on three sides, a quiet side with a fallback cache
 *   barricade  Barricade defense: many entries close in, one down every way into the middle: keep moving between them
 *   stages     Multi-stage: the fight spreads: a first side, then more entries open in later waves (wave 3, wave 6)
 *   boss       Boss survival: entries round the map plus a boss entry in the biggest open space
 *
 * Every style keeps the same fairness rules: entries spread round the map (no side left empty), far enough from the
 * players' start, out of sight of each other where it can, and never all in sight of one spot (no spot that watches
 * every approach). Supplies are not left in rooms with one way in (no safe turtle room). Entries carry `side` (north,
 * east…) for the director's one-side waves and `wave` (the first wave they are used in) for multi-stage maps.
 * Deterministic: everything comes from the map code's random numbers.
 */
import type { Rng } from '../../music/rng';
import type { Floor, Level, Thing } from '../types';
import { floorHazard } from '../powers';
import { buildSpace, cellSpan } from '../space';
import { progressReach } from '../validate';
import type { Plan } from './plan';
import { areaAt, cellSight, degree } from './spawns';
import type { SizeId } from './rules';

export type HordeStyle = 'arena' | 'laststand' | 'barricade' | 'stages' | 'boss';
export const HORDE_STYLES: readonly HordeStyle[] = ['arena', 'laststand', 'barricade', 'stages', 'boss'];
export const HORDE_STYLE_INFO: Record<HordeStyle, { name: string; hint: string }> = {
  arena: { name: 'Arena survival', hint: 'Enemies come in from all round an open middle: keep moving.' },
  laststand: { name: 'Last stand', hint: 'Hold the middle; they come from three sides, with a fallback spot on the quiet one.' },
  barricade: { name: 'Barricade defense', hint: 'Many ways in, close to the middle: run between them and hold each one.' },
  stages: { name: 'Multi-stage', hint: 'The fight spreads: more ways in open in later waves.' },
  boss: { name: 'Boss survival', hint: 'Waves lead up to bosses that come in through a big open space.' },
};

/** Tests turn the pass off to measure horde maps as populate left them (before and after). */
export const HORDE_PASS = { on: true };

/** Entries by size (one more on barricade maps). */
const ENTRIES: Record<SizeId, number> = { small: 3, medium: 4, large: 5, huge: 6 };
/** No more than this share of the entries in sight of any one spot (rounded up, at least 1). */
const WATCH = 0.5;
const SIDES = ['east', 'south-east', 'south', 'south-west', 'west', 'north-west', 'north', 'north-east'];

export interface HordeLayout {
  floor: Floor;
  style: HordeStyle;
  /** Entries placed, and the most of them one spot sees. */
  entries: number;
  watched: number;
  /** The largest angle round the middle with no entry (degrees). */
  gap: number;
  /** Supplies moved out of rooms with one way in. */
  moved: number;
  /** MPH (QA2): the nearest entry's walk from the start (cells), and entries in a straight line of sight of a start. */
  nearest: number;
  inSight: number;
}

/** The style for a map: as asked, else from the code. */
export function pickStyle(asked: string | undefined, rng: Rng): HordeStyle {
  return HORDE_STYLES.includes(asked as HordeStyle) ? (asked as HordeStyle) : rng.pick(['arena', 'laststand', 'barricade', 'stages', 'boss'] as HordeStyle[]);
}

/** Lay out a horde map's entries and supplies by its style. `level`: the map, its first floor replaced by `floor`. */
export function hordeLayout(level: Level, floor: Floor, plan: Plan | null, size: SizeId, style: HordeStyle, rng: Rng): HordeLayout {
  const f = floor;
  const W = f.width;
  const H = f.height;
  const lv = { ...level, floors: [f, ...level.floors.slice(1)] };
  const space = buildSpace(lv);
  const start = f.things.find((t) => t.type === 'player_start');
  let reach: (x: number, y: number) => boolean = () => true;
  let walk: Int32Array | null = null;
  if (start) {
    const s = cellSpan(space, 0, Math.floor(start.x), Math.floor(start.y));
    if (s >= 0) {
      const got = progressReach(lv, space, s).reach;
      reach = (x, y) => {
        const sp = cellSpan(space, 0, x, y);
        return sp >= 0 && !!got[sp];
      };
    }
    walk = walkDistance(f, Math.floor(start.x), Math.floor(start.y));
  }
  const occupied = new Uint8Array(W * H);
  for (const t of f.things) if (t.type !== 'horde_spawn') occupied[Math.floor(t.y) * W + Math.floor(t.x)] = 1;
  // Open floor: reachable, plain, every neighbour open (enemies come in there and must not start in a wall).
  const open: { x: number; y: number; c: number }[] = [];
  const roomy = (x: number, y: number, r: number) => {
    for (let dy = -r; dy <= r; dy++)
      for (let dx = -r; dx <= r; dx++) {
        const n = f.cells[(y + dy) * W + x + dx];
        if (!n || n.kind !== 'floor' || n.door || n.window || floorHazard(n) || n.water || Math.abs(n.floorHeight - f.cells[y * W + x].floorHeight) > 1)
          return false;
      }
    return true;
  };
  for (let y = 2; y < H - 2; y++)
    for (let x = 2; x < W - 2; x++) {
      const c = f.cells[y * W + x];
      if (c.kind !== 'floor' || c.lift || c.stairs || occupied[y * W + x] || !roomy(x, y, 1) || !reach(x, y)) continue;
      open.push({ x, y, c: y * W + x });
    }
  // The middle: the centre of the walkable floor (where the fight is held).
  let cx = 0;
  let cy = 0;
  let n = 0;
  for (let i = 0; i < W * H; i++) if (f.cells[i].kind === 'floor') ((cx += i % W), (cy += Math.floor(i / W)), n++);
  cx = n ? cx / n : W / 2;
  cy = n ? cy / n : H / 2;
  // Spots to judge overwatch from: a coarse sample of the walkable floor.
  const samples: { x: number; y: number }[] = [];
  for (let y = 1; y < H - 1; y += 3)
    for (let x = 1; x < W - 1; x += 3) if (f.cells[y * W + x].kind === 'floor' && reach(x, y)) samples.push({ x: x + 0.5, y: y + 0.5 });
  // Distances are walked from the middle (where the fight is held), so the entries ring it on every side, wherever the
  // start is; none within 6 cells' walk of the start.
  const mid = open.reduce<(typeof open)[number] | null>((m, p) => (!m || Math.hypot(p.x - cx, p.y - cy) < Math.hypot(m.x - cx, m.y - cy) ? p : m), null);
  const fromMid = mid ? walkDistance(f, mid.x, mid.y) : null;
  if (walk) open.splice(0, open.length, ...open.filter((p) => walk![p.c] >= 6));
  const want = ENTRIES[size] + (style === 'barricade' ? 1 : 0);
  const far = fromMid ? Math.max(...open.map((p) => fromMid[p.c]).filter((d) => d < 1e8), 1) : Math.hypot(W, H) / 2;
  // Barricade entries come in close (a ring at 35-65% of the way out); the rest far out (55% and more).
  const [lo, hi] = style === 'barricade' ? [0.35, 0.65] : [0.55, 1.01];
  const dOf = (p: { x: number; y: number; c: number }) => (fromMid ? fromMid[p.c] : Math.hypot(p.x - cx, p.y - cy));
  // Far out in each direction (twelve slices round the middle), so a direction with less floor still gets candidates.
  const angleOf = (p: { x: number; y: number }) => Math.atan2(p.y + 0.5 - cy, p.x + 0.5 - cx);
  const slice = (p: { x: number; y: number }) => Math.min(11, Math.floor(((angleOf(p) + Math.PI) / (Math.PI * 2)) * 12));
  const sliceFar = new Array<number>(12).fill(0);
  for (const p of open) if (dOf(p) < 1e8) sliceFar[slice(p)] = Math.max(sliceFar[slice(p)], dOf(p));
  const farOf = (p: { x: number; y: number }) => Math.max(sliceFar[slice(p)], far * 0.4);
  // Last stand: one side (a fifth of the way round, by the code) gets no entry; its fallback cache goes there.
  const quiet = style === 'laststand' ? rng.next() * Math.PI * 2 : null;
  const diff = (a: number, b: number) => Math.abs(((a - b + Math.PI * 3) % (Math.PI * 2)) - Math.PI);
  const offset = rng.next() * Math.PI * 2;
  // How many sample spots see a cell (entries tucked out of sight are better), worked out only for the pool.
  const seenCount = new Map<number, number>();
  const seers = (p: { x: number; y: number; c: number }) => {
    let k = seenCount.get(p.c);
    if (k === undefined) {
      k = 0;
      for (const s of samples) if (Math.hypot(s.x - p.x - 0.5, s.y - p.y - 0.5) <= 25 && cellSight(f, s.x, s.y, p.x + 0.5, p.y + 0.5)) k++;
      seenCount.set(p.c, k);
    }
    return k;
  };

  type Spot = (typeof open)[number];
  // Greedy: each next entry as far round from the chosen ones as it can be, then far out, then little seen; never
  // letting one sample spot see more than WATCH of them. `src`: the open floor entries may use.
  const pickFrom = (src: Spot[], n = want): { chosen: Spot[]; watched: number; gap: number } => {
    const cap = Math.max(1, Math.ceil(n * WATCH));
    let pool = src.filter((p) => dOf(p) < 1e8 && dOf(p) >= lo * farOf(p) && dOf(p) <= hi * farOf(p));
    if (pool.length < want * 4) pool = src.filter((p) => dOf(p) >= 0.3 * far && dOf(p) < 1e8);
    if (quiet !== null) pool = pool.filter((p) => diff(angleOf(p), quiet) > Math.PI / 5);
    const watch = new Uint8Array(samples.length);
    const chosen: Spot[] = [];
    for (let k = 0; k < n; k++) {
      let best: { p: Spot; score: number; sees: number[] } | null = null;
      // The next entry goes in the widest empty arc left (its middle part) when that arc is wide and has floor in it.
      // (arena gates: one entry per gate)
      let cand = pool.filter((p) => chosen.every((q) => Math.hypot(q.x - p.x, q.y - p.y) >= 8 && (gateOf(p) < 0 || gateOf(q) !== gateOf(p))));
      // Small maps: closer in and closer together rather than fewer entries.
      const apart = (p: Spot, q: Spot, d: number) => Math.hypot(q.x - p.x, q.y - p.y) >= d && (gateOf(p) < 0 || gateOf(q) !== gateOf(p));
      if (!cand.length) cand = src.filter((p) => dOf(p) >= 0.25 * far && dOf(p) < 1e8 && chosen.every((q) => apart(p, q, 5)));
      if (!cand.length) cand = src.filter((p) => dOf(p) < 1e8 && chosen.every((q) => apart(p, q, 4)));
      if (chosen.length) {
        const angs = chosen.map(angleOf).sort((a, b) => a - b);
        let from = angs[angs.length - 1];
        let width = Math.PI * 2 - (angs[angs.length - 1] - angs[0]);
        for (let i = 1; i < angs.length; i++) if (angs[i] - angs[i - 1] > width) ((width = angs[i] - angs[i - 1]), (from = angs[i - 1]));
        const inArc = (p: { x: number; y: number }) => {
          const d = (((angleOf(p) - from) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
          return d > width * 0.2 && d < width * 0.8;
        };
        if (width > Math.PI * 0.75 && cand.some(inArc)) cand = cand.filter(inArc);
      }
      // Only a share of the pool is judged in full (the cheap score first).
      const ranked = cand
        .map((p) => {
          const a = angleOf(p);
          const spread = chosen.length ? Math.min(...chosen.map((q) => diff(a, angleOf(q)))) : Math.PI - diff(a, offset);
          return { p, cheap: spread * 30 + (dOf(p) / far) * 10 };
        })
        .sort((a, b) => b.cheap - a.cheap || a.p.c - b.p.c)
        .slice(0, 40);
      for (const { p, cheap } of ranked) {
        const sees: number[] = [];
        let over = 0;
        for (let i = 0; i < samples.length; i++) {
          const s = samples[i];
          if (Math.hypot(s.x - p.x - 0.5, s.y - p.y - 0.5) > 25 || !cellSight(f, s.x, s.y, p.x + 0.5, p.y + 0.5)) continue;
          sees.push(i);
          if (watch[i] + 1 > cap) over++;
        }
        const score = cheap - seers(p) * 0.15 - over * 4;
        if (!best || score > best.score) best = { p, score, sees };
      }
      if (!best) break;
      chosen.push(best.p);
      for (const i of best.sees) watch[i]++;
    }
    const angs = chosen.map(angleOf).sort((a, b) => a - b);
    let gap = angs.length ? 2 * Math.PI - (angs[angs.length - 1] - angs[0]) : 2 * Math.PI;
    for (let k = 1; k < angs.length; k++) gap = Math.max(gap, angs[k] - angs[k - 1]);
    return { chosen, watched: Math.max(0, ...watch), gap };
  };
  // MPH (QA2): entries keep away from the starts: at least a third of the longest walk from the start (8 to 14 cells)
  // and out of a straight line of sight of the player start and the co-op starts. A small open map where that leaves
  // the entries all on one side or all watched from one spot: 8 cells and out of sight; then out of the player
  // start's sight only; then 6 cells and out of sight; last, the distance alone. Supplies may still go anywhere open.
  // ARENA: a dedicated horde arena marks its entry chambers (areas with archetype 'gate', at the map's edge, out of the
  // arena's sight): entries come only from there, one per gate (the same scoring picks which). Other plans: as before.
  const gateAreas = new Set((plan?.areas ?? []).filter((a) => a.archetype === 'gate').map((a) => a.id));
  function gateOf(p: { x: number; y: number }): number {
    if (!gateAreas.size) return -1;
    const a = areaAt(plan, p.x, p.y);
    return gateAreas.has(a) ? a : -1;
  }
  const inGates = gateAreas.size ? open.filter((p) => gateOf(p) >= 0) : [];
  const startSpots = f.things.filter((t) => t.type === 'player_start' || t.type === 'start_coop');
  const seenFrom = (list: readonly Thing[], p: { x: number; y: number }) => list.some((t) => cellSight(f, t.x, t.y, p.x + 0.5, p.y + 0.5));
  const seenFromStart = (p: { x: number; y: number }) => seenFrom(startSpots, p);
  const tiers: Spot[][] = [];
  // Gates first (with the same start rules, then without), when there are enough of them for the entries.
  let gateTiers = 0;
  if (gateAreas.size >= Math.min(want, 3) && inGates.length >= want) {
    const ok = walk ? inGates.filter((p) => walk![p.c] >= 8 && walk![p.c] < 1e8) : inGates;
    // (last, any gate cell: entries stay in the gates)
    tiers.push(ok.filter((p) => !seenFromStart(p)), ok, inGates);
    gateTiers = 3;
  }
  if (walk) {
    const longest = Math.max(1, ...open.map((p) => walk![p.c]).filter((d) => d < 1e8));
    const minWalk = Math.min(14, Math.max(8, Math.round(longest / 3)));
    const main = startSpots.filter((t) => t.type === 'player_start');
    const away = (m: number, seen: ((p: Spot) => boolean) | null) => open.filter((p) => walk![p.c] >= m && walk![p.c] < 1e8 && !seen?.(p));
    // (a tiny map: 6 cells and out of sight comes before being in sight)
    tiers.push(away(minWalk, seenFromStart), away(8, seenFromStart), away(8, (p) => seenFrom(main, p)), away(6, seenFromStart), away(minWalk, null));
  }
  if (!walk) tiers.push(open);
  const weak = (got: ReturnType<typeof pickFrom>) => got.chosen.length < Math.min(want, 3) || got.watched >= got.chosen.length || got.gap > Math.PI;
  let picked: ReturnType<typeof pickFrom> | null = null;
  // ARENA: an arena's gate chambers are out of the whole arena's sight by construction, so entries never leave them:
  // a weak gate pick (the gates not spread round the middle) tries one gate more, and else is kept as it is.
  for (const t of tiers.slice(0, gateTiers)) {
    if (t.length < want) continue;
    let got = pickFrom(t);
    if (weak(got) && t.length > want) {
      const more = pickFrom(t, want + 1);
      if (!weak(more)) got = more;
    }
    if (!picked || !weak(got)) picked = got;
    if (!weak(got)) break;
  }
  for (const t of picked ? [] : tiers.slice(gateTiers)) {
    if (t.length < want) continue;
    const got = pickFrom(t);
    if (!picked) picked = got;
    if (!weak(got)) {
      picked = got;
      break;
    }
  }
  // Every way leaves them on one side or all in view of one spot (a small open map): one entry more, kept away from the
  // start, so no one spot watches them all.
  if (!gateTiers && picked && weak(picked) && tiers.length && tiers[0].length > want) {
    const more = pickFrom(tiers[0], want + 1);
    if (!weak(more)) picked = more;
  }
  const chosen = picked?.chosen ?? [];
  // The entries: populate's go, these come in, each with its side and (multi-stage) the wave it opens.
  const byAngle = [...chosen].sort((a, b) => angleOf(a) - angleOf(b));
  const openWave = (k: number) => (style !== 'stages' ? 1 : k === 0 || k === Math.floor(byAngle.length / 2) ? 1 : k % 2 === 1 ? 3 : 6);
  let things: Thing[] = f.things.filter((t) => t.type !== 'horde_spawn');
  const entryThing = (p: { x: number; y: number }, k: number, extra: Record<string, string | number | boolean> = {}): Thing => {
    const a = angleOf(p);
    const side = SIDES[((Math.round((a / (Math.PI * 2)) * 8) % 8) + 8) % 8];
    const face = Math.round(((((Math.atan2(cy - p.y - 0.5, cx - p.x - 0.5) * 180) / Math.PI) % 360) + 360) % 360);
    const wave = openWave(k);
    return {
      id: `thg_hordeentry${k}`,
      type: 'horde_spawn',
      x: p.x + 0.5,
      y: p.y + 0.5,
      angle: face,
      props: { side, ...(wave > 1 ? { wave } : {}), ...extra },
    } as Thing;
  };
  byAngle.forEach((p, k) => things.push(entryThing(p, k)));
  // Boss survival: a boss entry in the roomiest open space far from the start.
  if (style === 'boss') {
    // (arena gates: the roomiest gate with no entry yet, else the roomiest gate)
    const used = new Set(chosen.map(gateOf));
    const gatesFree = inGates.filter((p) => roomy(p.x, p.y, 2) && !used.has(gateOf(p)));
    const fromGates = gatesFree.length ? gatesFree : inGates.filter((p) => roomy(p.x, p.y, 2) && chosen.every((q) => Math.hypot(q.x - p.x, q.y - p.y) >= 5));
    const big = (fromGates.length ? fromGates : open)
      .filter((p) => (fromGates.length || dOf(p) >= 0.45 * far) && dOf(p) < 1e8 && roomy(p.x, p.y, 2) && chosen.every((q) => Math.hypot(q.x - p.x, q.y - p.y) >= 5))
      .sort((a, b) => dOf(b) - dOf(a) || a.c - b.c)[0];
    if (big) things.push(entryThing(big, byAngle.length, { boss: true }));
  }
  // Supplies out of rooms with one way in (nobody holds a supplied dead end for ever): to the nearest open floor in an
  // area with two ways in or more. Last stand: a fallback cache (armour and a medkit) on the quiet side.
  let moved = 0;
  const taken = new Uint8Array(W * H);
  for (const t of things) taken[Math.floor(t.y) * W + Math.floor(t.x)] = 1;
  const supply = (t: Thing) => /^(pickup_|ammo_|weapon_|power_)/.test(t.type);
  const goodArea = (x: number, y: number) => degree(plan, areaAt(plan, x, y)) >= 2;
  things = things.map((t) => {
    if (!supply(t) || goodArea(Math.floor(t.x), Math.floor(t.y))) return t;
    let best: { x: number; y: number } | null = null;
    let bestD = Infinity;
    for (const p of open) {
      if (taken[p.c] || !goodArea(p.x, p.y)) continue;
      const d = Math.hypot(p.x + 0.5 - t.x, p.y + 0.5 - t.y);
      if (d < bestD) {
        bestD = d;
        best = p;
      }
    }
    if (!best) return t;
    taken[best.y * W + best.x] = 1;
    moved++;
    return { ...t, x: best.x + 0.5, y: best.y + 0.5 };
  });
  if (quiet !== null) {
    const spot = open
      .filter((p) => !taken[p.c] && diff(angleOf(p), quiet) < Math.PI / 5 && dOf(p) > 0.25 * far && dOf(p) < 0.7 * far && goodArea(p.x, p.y))
      .sort((a, b) => diff(angleOf(a), quiet) - diff(angleOf(b), quiet) || a.c - b.c);
    const put = (type: string, p: { x: number; y: number; c: number } | undefined, k: number) => {
      if (!p) return;
      taken[p.c] = 1;
      things.push({ id: `thg_fallback${k}`, type, x: p.x + 0.5, y: p.y + 0.5, angle: 0, props: {} } as Thing);
    };
    put('pickup_armor', spot[0], 0);
    put(
      'pickup_medkit',
      spot.find((p) => spot[0] && Math.hypot(p.x - spot[0].x, p.y - spot[0].y) >= 2),
      1,
    );
  }
  // The result's numbers (for the checks and the tests).
  const entries = things.filter((t) => t.type === 'horde_spawn' && !t.props.boss);
  let watched = 0;
  for (const s of samples) {
    let k = 0;
    for (const e of entries) if (Math.hypot(s.x - e.x, s.y - e.y) <= 25 && cellSight(f, s.x, s.y, e.x, e.y)) k++;
    watched = Math.max(watched, k);
  }
  const angs = entries.map((e) => Math.atan2(e.y - cy, e.x - cx)).sort((a, b) => a - b);
  let gap = angs.length ? 2 * Math.PI - (angs[angs.length - 1] - angs[0]) : 2 * Math.PI;
  for (let k = 1; k < angs.length; k++) gap = Math.max(gap, angs[k] - angs[k - 1]);
  const nearest = walk ? Math.min(...entries.map((e) => walk![Math.floor(e.y) * W + Math.floor(e.x)])) : Infinity;
  const inSight = entries.filter((e) => seenFromStart({ x: Math.floor(e.x), y: Math.floor(e.y) })).length;
  return { floor: { ...f, things }, style, entries: entries.length, watched, gap: Math.round((gap * 180) / Math.PI), moved, nearest, inSight };
}

/** Walking distance in cells over the floor from (x, y) (4 ways, doors open, steps of up to 2 height). */
export function walkDistance(f: Floor, x0: number, y0: number): Int32Array {
  const W = f.width;
  const H = f.height;
  const d = new Int32Array(W * H).fill(1e9);
  const q = new Int32Array(W * H);
  let head = 0;
  let tail = 0;
  const s = y0 * W + x0;
  if (f.cells[s]?.kind !== 'floor') return d;
  d[s] = 0;
  q[tail++] = s;
  while (head < tail) {
    const c = q[head++];
    const x = c % W;
    const y = (c - x) / W;
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      const X = x + dx;
      const Y = y + dy;
      if (X < 0 || Y < 0 || X >= W || Y >= H) continue;
      const j = Y * W + X;
      const n = f.cells[j];
      if (d[j] < 1e9 || n.kind !== 'floor' || Math.abs(n.floorHeight - f.cells[c].floorHeight) > 2) continue;
      d[j] = d[c] + 1;
      q[tail++] = j;
    }
  }
  return d;
}
