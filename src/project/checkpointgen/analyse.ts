/**
 * CKGEN: what a map's checkpoints are judged on, worked out once per map from the final map data (owner spec Parts 5
 * and 7). On PROG's progress solver (playable/solve.ts, read only):
 *
 *   route       the main way: the shortest walk from the player start to the exit through every progress state the
 *               map needs (keys, levers, story events), each step with the state the player is in there;
 *   milestones  the progress points on it: a key taken, a key or switch door passed, a lever pulled, a story step, a
 *               one-way drop, a teleporter, a lift ride, a new floor, a new zone, the boss in sight;
 *   need        for every place, the progress a player always has when standing there (whatever order they played in):
 *               a checkpoint saves at least that, so it is "forward only" when that equals the route's progress there;
 *   unsafe      places where a player could stand in some state and no longer finish (respawning there would trap);
 *   coopUnsafe  co-op: places a player respawning later (in a later state) could no longer finish from;
 *   bad         per cell, why a checkpoint may not stand there (spec 5.4): walls, doorways, hazards, water, lifts,
 *               secrets, teleporters, objects, cramped or narrow spots, enemies and their hidden spawns, ambush
 *               triggers, the boss's arena, next to the start or the exit, under or over a walkway, the start's
 *               open space (what the start sees within 16 cells, nothing between).
 *
 * The state a checkpoint saves follows the game (runtime/game.ts): alone, the whole game as it was when the player
 * walked onto it (keys, doors, levers, story events, enemies), restored on dying; co-op, no save: a player who dies
 * comes back on it in the team's current state. Checkpoints are not solid, so they never change the walking graph.
 */
import { buildSpace, cellSpan, columnIndex, SPAN_ROOF } from '../space';
import { floorHazard } from '../powers';
import { isFoe } from '../rules';
import { deepActions } from '../playable/solve';
import { inMode, navFrom, spaceFrom, type PlayableReuse } from '../playable';
import { buildNav, nodeAt, nodeCell, seesFrom, type Nav } from '../playable/nav';
import {
  actionsIn,
  buildModel,
  canEnter,
  goalNodes,
  KEY_COLORS,
  solve,
  stateGraph,
  type Action,
  type Model,
  type Solved,
  type StateGraph,
} from '../playable/solve';
import type { Story } from '../story';
import { STOREY_SWITCH } from '../generator/storeys';

/**
 * CKGEN's upper-floor checkpoints (patches 13 and 14): they follow VERT's storeys (STOREY_SWITCH.on). Switched on at
 * 15:37 on 2026-12-08, after their check passed (ck13p: tsc clean; upper.test.ts and the checkpoint suites green). Set
 * it false to turn them off again (every spot over or under a floor banned, as before).
 */
export const CK_UPPER = { on: true };
/**
 * The strict neck rule (patch12, spec Stage 2.4 read strictly): no checkpoint in a corridor less than two cells wide.
 * Off in the app since about 17:05 on 2026-12-08 (coordinator's ruling: it cost generated maps their checkpoints, some
 * all of them, so the last known good rule is back: a one-wide corridor walked straight through is allowed; a nook,
 * corner or dead end is not). true only in CKGEN's measures (SFM_CK_NECK=strict), to count what it costs.
 */
export const CK_NECK = { strict: false };
import type { Difficulty, Level, Thing } from '../types';
import { MAX_STEP_UP, OPEN, PLAYER_HEIGHT } from '../types';

export type CheckpointMode = 'campaign' | 'coop';

export interface RouteStep {
  node: number;
  floor: number;
  x: number;
  y: number;
  /** The progress state here (solver bits: keys, levers, story events). */
  state: number;
  /** Estimated seconds of play from the start to here (walking and fights). */
  t: number;
}

export type MilestoneKind = 'key' | 'lever' | 'event' | 'door' | 'drop' | 'teleport' | 'lift' | 'floor' | 'zone' | 'boss' | 'exit';

export interface Milestone {
  kind: MilestoneKind;
  /** Route index where it is done (the player is past it from here on; boss: the first step with the boss in sight). */
  index: number;
  /** Plain words: "the red key", "the red door", "a one-way drop". */
  label: string;
}

/** Generated maps: the generator's own areas (plan.ts), for "same room", side rooms, zones and the boss room. */
export interface AreaHint {
  /** Floor 0's cells: the area each belongs to (-1: none, such as a corridor between areas). */
  owner: Int16Array;
  width: number;
  areas: { role: string; main: boolean; zone: number }[];
  /**
   * Every floor's cells, by floor index (owners[0] is `owner`): the area each belongs to, an index into `areas` (VERT's
   * upper-floor parts are appended there like rooms). Not read yet: the placer's upper-floor step will use it.
   */
  owners?: Int16Array[];
  /** Stair tops and landings (VERT's upper floors): no checkpoint on one or next to it. Not read yet, as `owners`. */
  keep?: { floor: number; x: number; y: number }[];
}

export interface AnalyseOptions {
  mode?: CheckpointMode;
  story?: Story;
  difficulty?: Difficulty;
  hint?: AreaHint;
  /** Diagnostics only: false leaves out the start's open space rule (BAD.startSpace), to count what it costs. */
  startSpace?: boolean;
  /**
   * Upper floors (VERT's storeys; owner: checkpoints may sit upstairs when the way goes up): a spot on a floor over a
   * room is allowed (still never under one), enemies on other floors count, the hint's area map is read on every floor,
   * and its stair tops and landings are kept clear. Default: CK_UPPER.on and VERT's V2 switch (STOREY_SWITCH.on).
   */
  upperFloors?: boolean;
  /**
   * What a playability check of this very map, in this mode, built (LVL and PROG, DQA-31): its space and walking nav
   * are used instead of built again. Used only when it was built from the same map object (else built afresh).
   */
  reuse?: PlayableReuse;
  /**
   * What a playability check of this map built before only things that change no way through were moved (DQA-30: enemies
   * moved to make room for a checkpoint): its space and walking nav are used where they are the very same (PROG's own
   * `from` rules, playable spaceFrom and navFrom), else built afresh.
   */
  from?: PlayableReuse;
}

/** Why a cell is no place for a checkpoint (bits of Analysis.bad). */
export const BAD = {
  wall: 1 << 0,
  door: 1 << 1,
  hazard: 1 << 2,
  water: 1 << 3,
  lift: 1 << 4,
  secret: 1 << 5,
  teleporter: 1 << 6,
  thing: 1 << 7,
  cramped: 1 << 8,
  enemy: 1 << 9,
  ambush: 1 << 10,
  boss: 1 << 11,
  start: 1 << 12,
  exit: 1 << 13,
  stacked: 1 << 14,
  startSpace: 1 << 15,
  stair: 1 << 16,
  opening: 1 << 17,
} as const;
export type BadReason = keyof typeof BAD;

/** Plain words for each reason (a checkpoint "is …"). */
export const BAD_WORDS: Record<BadReason, string> = {
  wall: 'not on open floor',
  door: 'in or right next to a doorway',
  hazard: 'on or beside a floor that hurts',
  water: 'in or beside water',
  lift: 'on or beside a lift',
  secret: 'in a secret area',
  teleporter: 'on or beside a teleporter',
  thing: 'on top of another object',
  cramped: 'in a narrow or cramped spot (the player needs room to stand and move away)',
  enemy: 'too close to enemies (or where hidden enemies appear)',
  ambush: 'inside an ambush or trap area',
  boss: "inside the boss's arena",
  start: 'right next to the player start',
  exit: 'right next to the exit',
  stacked: 'under or over a walkway',
  stair: 'at the top of stairs or on a landing',
  opening: 'within 2 cells of stairs or an opening in a floor',
  startSpace: 'in the start room (in plain sight of the player start, with no door, wall or step down between)',
};

/**
 * Generated maps: a checkpoint stands on a cell the main way runs through or one walkable step from it (a nav edge, so
 * the line to it is clear), so a player on the way passes it within the game's reach (CHECKPOINT_NEAR, 1.5 cells with a
 * clear line; QA2-4/5). The placer still much prefers the way's own cell, and a spot every way past must cross.
 * Coordinator's ruling: kept at 1 only if the game takes every pad on a plain run on 95% of maps (PROG's plain count,
 * measured by the game's own record).
 */
export const ON_WAY = 1;

/** Distances (cells) the rules use. */
export const NEAR = {
  /** No enemy this close. */
  enemy: 4.5,
  /** No enemy that can see the spot this close. */
  enemySeen: 7.5,
  /** No hidden enemy (an ambush spawn) this close. */
  hidden: 7.5,
  /** No boss this close, or in sight this close (its sight: the game's boss sees 40 cells, QA2-7). */
  boss: 8,
  bossSeen: 40,
  /** Ambush and trap areas, widened by this much. */
  ambush: 2,
  /** Player starts and exits. */
  start: 6,
  exit: 6,
  /** The start's own open space: what a player start sees this far, with no door, wall or step down between (QA2-4). */
  startSpace: 16,
  /** Upper floors: an enemy on another floor (no line of sight test: through a stairwell or a gallery it may see). */
  otherFloor: 7.5,
  otherFloorBoss: 16,
};

/** Seconds per cell walked, and per enemy met (a boss: more), for spacing checkpoints by play time. */
const WALK_SECONDS = 0.3;
const FIGHT_SECONDS = 3;
const BOSS_SECONDS = 25;

export interface Analysis {
  /** Upper floors on (AnalyseOptions.upperFloors). */
  upper?: boolean;
  level: Level;
  mode: CheckpointMode;
  nav: Nav;
  model: Model;
  solved: Solved;
  start: number;
  /** The route was found (the map can be finished and the solver proved it). */
  ok: boolean;
  /** Why not, in plain words. */
  why: string;
  route: RouteStep[];
  milestones: Milestone[];
  /** Total estimated seconds along the route. */
  seconds: number;
  /** Bits of the state that only grow (keys, story events): levers and doors held by events excluded. */
  monoMask: number;
  /** Per node: the progress always held there (-1 for a node never reached). */
  need: Int32Array;
  reached: Uint8Array;
  unsafe: Uint8Array;
  coopUnsafe: Uint8Array;
  /** Per floor, per cell: BAD bits. */
  bad: Uint32Array[];
  /** Per node: the nearest route index (walking), and how many steps away (-1: none). */
  nearIdx: Int32Array;
  nearDist: Int32Array;
  hint?: AreaHint;
  /** Words for each progress bit (for messages): "the red key", "the story step 'Power restored'". */
  bitWords: Map<number, string>;
}

const key = (f: number, x: number, y: number) => `${f}:${x}:${y}`;

/** The node a checkpoint at (x, y) on floor f stands on (its cell's own floor), or -1. */
export function nodeOfSpot(nav: Nav, f: number, x: number, y: number): number {
  return nodeAt(nav, f, Math.floor(x) + 0.5, Math.floor(y) + 0.5);
}

/** Popcount-free subset test: every bit of a is in b. */
export const within = (a: number, b: number) => (a & ~b) === 0;

/** Work a map out for checkpoints. Never throws on odd maps: `ok` false with a reason instead. */
export function analyse(level0: Level, o: AnalyseOptions = {}): Analysis {
  const mode = o.mode ?? 'campaign';
  const level = inMode(level0, mode);
  const same = o.reuse && o.reuse.level === level ? o.reuse : undefined;
  const space = same?.space ?? (!same && o.from ? spaceFrom(o.from, level) : null) ?? buildSpace(level);
  const kept = same?.navs?.[o.difficulty ?? 'medium'];
  const nav =
    kept && !kept.jump && kept.space === space
      ? kept
      : ((!same && o.from ? navFrom(o.from, level, space, o.difficulty ?? 'medium') : null) ?? buildNav(level, space, o.difficulty ?? 'medium'));
  const model = buildModel(nav, o.story);
  const starts: { f: number; t: Thing }[] = [];
  level.floors.forEach((fl, f) =>
    fl.things.forEach((t) => (t.type === 'player_start' || (mode === 'coop' && t.type === 'start_coop')) && starts.push({ f, t })),
  );
  const main = starts.find((s) => s.t.type === 'player_start') ?? starts[0];
  const upper = o.upperFloors ?? (CK_UPPER.on && STOREY_SWITCH.on);
  const start = main ? nodeAt(nav, main.f, main.t.x, main.t.y) : -1;
  const n = nav.n;
  const empty = (why: string, solved?: Solved): Analysis => ({
    level,
    mode,
    nav,
    model,
    solved:
      solved ??
      ({ reach: new Map(), good: new Map(), graphs: new Map(), ever: new Uint8Array(n), finishable: false, traps: [], incomplete: true } as unknown as Solved),
    start,
    ok: false,
    why,
    route: [],
    milestones: [],
    seconds: 0,
    monoMask: 0,
    need: new Int32Array(n).fill(-1),
    reached: new Uint8Array(n),
    unsafe: new Uint8Array(n),
    coopUnsafe: new Uint8Array(n),
    bad: badCells(level, nav, mode, o.startSpace !== false, upper, o.hint?.keep),
    upper,
    nearIdx: new Int32Array(n).fill(-1),
    nearDist: new Int32Array(n).fill(-1),
    hint: o.hint,
    bitWords: new Map(),
  });
  if (start < 0) return empty('The map has no player start on open floor.');
  const solved = solve(model, start, 'exit');
  if (solved.incomplete) return empty('The map is too complex for the checker to follow every way through.', solved);
  if (!solved.finishable) return empty('The map cannot be finished from the start, so there is no way to the exit to put checkpoints on.', solved);

  // Bits that only grow: keys and story events (levers toggle; a door held by events can shut again).
  let toggles = 0;
  for (const s of model.switches) if (s.bit >= 0) toggles |= 1 << s.bit;
  for (const d of model.doors) if (d.holdBit >= 0) toggles |= 1 << d.holdBit;
  const monoMask = ~toggles;
  const bitWords = new Map<number, string>();
  KEY_COLORS.forEach((c, i) => bitWords.set(i, `the ${c} key`));
  model.events.forEach((e) => {
    if (e.bit >= 0) bitWords.set(e.bit, e.name ? `"${e.name}"` : 'a story step');
  });

  // Progress always held at each node; places a player could be trapped at.
  const need = new Int32Array(n).fill(-1);
  const reached = new Uint8Array(n);
  const unsafe = new Uint8Array(n);
  for (const [c, r] of solved.reach) {
    const mc = c & monoMask;
    const gd = solved.good.get(c)!;
    for (let i = 0; i < n; i++)
      if (r[i]) {
        need[i] &= mc;
        reached[i] = 1;
        if (!gd[i]) unsafe[i] = 1;
      }
  }
  for (let i = 0; i < n; i++) if (!reached[i]) need[i] = -1;
  // Co-op: a player comes back on the checkpoint in the team's state now, which can be any state with at least the
  // progress the checkpoint saw.
  const coopUnsafe = new Uint8Array(n);
  if (mode === 'coop')
    for (const [c, gd] of solved.good) {
      const mc = c & monoMask;
      for (let i = 0; i < n; i++) if (reached[i] && !gd[i] && within(need[i], mc)) coopUnsafe[i] = 1;
    }

  const found = findRoute(model, solved, start);
  if (!found)
    return { ...empty('The checker found no way from the start to the exit to follow.', solved), need, reached, unsafe, coopUnsafe, monoMask, bitWords };
  const { route, milestones } = describeRoute(level, nav, model, found, o.hint, upper);
  const seconds = route.length ? route[route.length - 1].t : 0;
  const { nearIdx, nearDist } = nearestRoute(nav, route);
  return {
    level,
    mode,
    nav,
    model,
    solved,
    start,
    ok: true,
    why: '',
    route,
    milestones,
    seconds,
    monoMask,
    need,
    reached,
    unsafe,
    coopUnsafe,
    bad: badCells(level, nav, mode, o.startSpace !== false, upper, o.hint?.keep),
    upper,
    nearIdx,
    nearDist,
    hint: o.hint,
    bitWords,
  };
}

interface Found {
  nodes: number[];
  states: number[];
  /** The action taken at each step (null: walked). */
  acts: (Action | null)[];
}

/**
 * The main way: the fewest steps from the start (in its first state) to a goal, walking in each state and taking
 * actions (a key, a lever, a story step) where they are, only through places and states from which the map can still
 * be finished. Breadth first over (state, node).
 */
function findRoute(m: Model, s: Solved, start: number): Found | null {
  const nav = m.nav;
  const n = nav.n;
  const states = [...s.reach.keys()];
  const idx = new Map<number, number>();
  states.forEach((c, i) => idx.set(c, i));
  const prev = new Map<number, Int32Array>();
  const prevOf = (si: number) => {
    let p = prev.get(si);
    if (!p) prev.set(si, (p = new Int32Array(n).fill(-2)));
    return p;
  };
  const graphs = new Map<number, StateGraph>();
  const graphOf = (c: number) => {
    let g = s.graphs.get(c) ?? graphs.get(c);
    if (!g) graphs.set(c, (g = stateGraph(m, c, s.inn)));
    return g;
  };
  const acts = new Map<number, { at: Map<number, Action[]>; anywhere: Action[] }>();
  const actsOf = (c: number) => {
    let a = acts.get(c);
    if (!a) {
      a = { at: new Map(), anywhere: [] };
      for (const x of actionsIn(m, c)) {
        if (x.touch === 'anywhere') a.anywhere.push(x);
        else for (const t of x.touch) (a.at.get(t) ?? a.at.set(t, []).get(t)!).push(x);
      }
      acts.set(c, a);
    }
    return a;
  };
  const goals = new Map<number, Set<number> | 'anywhere'>();
  const goalOf = (c: number) => {
    let g = goals.get(c);
    if (!g) {
      const x = goalNodes(m, c);
      goals.set(c, (g = x === 'anywhere' ? 'anywhere' : new Set(x)));
    }
    return g;
  };
  const si0 = idx.get(s.c0);
  if (si0 === undefined || !s.good.get(s.c0)?.[start]) return null;
  const q: number[] = [si0 * n + start];
  prevOf(si0)[start] = -1;
  let end = -1;
  for (let h = 0; h < q.length; h++) {
    const code = q[h];
    const si = Math.floor(code / n);
    const a = code - si * n;
    const c = states[si];
    const goal = goalOf(c);
    if (goal === 'anywhere' || goal.has(a)) {
      end = code;
      break;
    }
    const gd = s.good.get(c)!;
    const g = graphOf(c);
    const p = prevOf(si);
    if (a === start || !g.sink?.[a])
      for (let e = nav.outStart[a]; e < nav.outStart[a + 1]; e++) {
        const b = nav.outTo[e];
        if (p[b] !== -2 || !gd[b] || !canEnter(g, a, b)) continue;
        p[b] = code;
        q.push(si * n + b);
      }
    const here = actsOf(c);
    for (const x of [...(here.at.get(a) ?? []), ...here.anywhere]) {
      const sj = idx.get(x.to);
      if (sj === undefined || sj === si) continue;
      if (!s.good.get(x.to)?.[a]) continue;
      const g2 = graphOf(x.to);
      if (g2.blocked[a] && !g2.gates.has(a)) continue;
      const p2 = prevOf(sj);
      if (p2[a] !== -2) continue;
      p2[a] = code;
      q.push(sj * n + a);
    }
  }
  if (end < 0) return null;
  const nodes: number[] = [];
  const st: number[] = [];
  for (let code = end; code >= 0;) {
    const si = Math.floor(code / n);
    const a = code - si * n;
    nodes.push(a);
    st.push(states[si]);
    code = prev.get(si)![a];
  }
  nodes.reverse();
  st.reverse();
  straighten(m, s, nodes, st, graphOf, actsOf);
  const out: (Action | null)[] = nodes.map(() => null);
  for (let i = 1; i < nodes.length; i++)
    if (st[i] !== st[i - 1]) {
      const here = actsOf(st[i - 1]);
      out[i] = [...(here.at.get(nodes[i]) ?? []), ...here.anywhere].find((x) => x.to === st[i]) ?? null;
    }
  return { nodes, states: st, acts: out };
}

/**
 * Straighten each stretch of the route walked in one state (QA2-5): breadth first takes any of many equally short ways
 * across a hall, often out to one side and back, while a player walks the straight line. A step jumps ahead to a later
 * step of the same stretch when the straight line between them can be walked cell by cell in that state (the same
 * moves, places and doors the search allowed, and no key, switch or story step on the way), so the route is never
 * longer and keeps every progress point where it was.
 */
function straighten(
  m: Model,
  s: Solved,
  nodes: number[],
  st: number[],
  graphOf: (c: number) => StateGraph,
  actsOf: (c: number) => { at: Map<number, Action[]> },
): void {
  const nav = m.nav;
  const LOOK = 48;
  /** The nodes after `a` up to `b` along the straight line, or null when it cannot be walked. */
  const line = (a: number, b: number, c: number): number[] | null => {
    const A = nodeCell(nav, a);
    const B = nodeCell(nav, b);
    if (A.floor !== B.floor) return null;
    const g = graphOf(c);
    const gd = s.good.get(c)!;
    const acts = actsOf(c).at;
    const out: number[] = [];
    let cur = a;
    let x = A.x;
    let y = A.y;
    const dx = Math.abs(B.x - A.x);
    const dy = Math.abs(B.y - A.y);
    const sx = Math.sign(B.x - A.x);
    const sy = Math.sign(B.y - A.y);
    let ix = 0;
    let iy = 0;
    while (x !== B.x || y !== B.y) {
      // The nav's own steps are to the four cells beside (LVL, DQA-29): along x or along y, whichever keeps nearer the
      // straight line, so a diagonal way through a room is walked as the player walks it (a fine staircase), not as an L
      // round its walls. As long as the shortest way (dx + dy steps), so the check below still takes it.
      const alongX = iy >= dy || (ix < dx && (1 + 2 * ix) * dy < (1 + 2 * iy) * dx);
      const nx = alongX ? x + sx : x;
      const ny = alongX ? y : y + sy;
      if (alongX) ix++;
      else iy++;
      if (cur !== a && g.sink?.[cur]) return null;
      let next = -1;
      for (let e = nav.outStart[cur]; e < nav.outStart[cur + 1]; e++) {
        const t = nav.outTo[e];
        const w = nodeCell(nav, t);
        if (w.floor === A.floor && w.x === nx && w.y === ny) {
          next = t;
          break;
        }
      }
      if (next < 0 || !gd[next] || !canEnter(g, cur, next)) return null;
      if (next !== b && acts.has(next)) return null;
      out.push(next);
      cur = next;
      x = nx;
      y = ny;
    }
    return cur === b ? out : null;
  };
  let i = 0;
  while (i < nodes.length - 2) {
    // The stretch in this state from step i.
    let end = i;
    while (end + 1 < nodes.length && st[end + 1] === st[i]) end++;
    let jumped = false;
    const tries = [...new Set([LOOK, 32, 24, 16, 12, 8, 6, 4, 3, 2].map((k) => Math.min(end, i + k)))].filter((j) => j >= i + 2);
    for (const j of tries) {
      const way = line(nodes[i], nodes[j], st[i]);
      if (!way || way.length > j - i) continue;
      nodes.splice(i + 1, j - i, ...way);
      st.splice(i + 1, j - i, ...way.map(() => st[i]));
      i += way.length;
      jumped = true;
      break;
    }
    if (!jumped) i++;
  }
}

/** The route as cells with play time, and its progress points. */
function describeRoute(level: Level, nav: Nav, m: Model, r: Found, hint?: AreaHint, upper = false): { route: RouteStep[]; milestones: Milestone[] } {
  const space = nav.space;
  const route: RouteStep[] = [];
  const milestones: Milestone[] = [];
  const tele = new Set(nav.tele.map((e) => `${e.from}>${e.to}`));
  const hasEdge = (a: number, b: number) => {
    for (let e = nav.outStart[a]; e < nav.outStart[a + 1]; e++) if (nav.outTo[e] === b) return true;
    return false;
  };
  const onLift = (node: number) => !Number.isNaN(space.liftTop[nav.spanOf[node]]);
  let t = 0;
  let wasLift = false;
  let zone = -1;
  let doorPending: string | null = null;
  for (let i = 0; i < r.nodes.length; i++) {
    const a = r.nodes[i];
    const w = nodeCell(nav, a);
    const last = route[route.length - 1];
    const act = r.acts[i];
    if (act) {
      const label =
        act.kind === 'key'
          ? `the ${m.keys[act.index].color} key`
          : act.kind === 'lever'
            ? 'a switch'
            : m.events[act.index].name
              ? `"${m.events[act.index].name}"`
              : 'a story step';
      milestones.push({ kind: act.kind, index: Math.max(0, route.length - 1), label });
    }
    if (last && last.floor === w.floor && last.x === w.x && last.y === w.y) {
      last.state = r.states[i];
      continue;
    }
    if (last) {
      t += WALK_SECONDS;
      const b0 = r.nodes[i - 1];
      if (tele.has(`${b0}>${a}`)) milestones.push({ kind: 'teleport', index: route.length, label: 'a teleporter' });
      else if (!hasEdge(a, b0)) milestones.push({ kind: 'drop', index: route.length, label: 'a one-way drop' });
      if (w.floor !== last.floor) milestones.push({ kind: 'floor', index: route.length, label: 'a new floor' });
    }
    // A locked or switch door passed: done once the player is through it.
    const k = m.doorOfNode[a];
    if (k >= 0 && (m.doors[k].key || m.doors[k].remote)) doorPending = m.doors[k].key ? `the ${m.doors[k].key} door` : 'a switch door';
    else if (doorPending) {
      milestones.push({ kind: 'door', index: route.length, label: doorPending });
      doorPending = null;
    }
    const lift = onLift(a);
    if (wasLift && !lift) milestones.push({ kind: 'lift', index: route.length, label: 'a lift ride' });
    wasLift = lift;
    const grid = areaGrid({ hint, upper }, w.floor);
    if (hint && grid) {
      const ar = grid[w.y * hint.width + w.x];
      const z = ar >= 0 ? hint.areas[ar]?.zone : undefined;
      if (z !== undefined && z !== zone) {
        if (zone >= 0) milestones.push({ kind: 'zone', index: route.length, label: 'a new part of the map' });
        zone = z;
      }
    }
    route.push({ node: a, floor: w.floor, x: w.x, y: w.y, state: r.states[i], t });
  }
  // Fights: each foe adds its time where the route first comes in sight of it; the boss is a progress point (a
  // checkpoint is wanted before it).
  const foes: { f: number; t: Thing; boss: boolean }[] = [];
  level.floors.forEach((fl, f) => fl.things.forEach((x) => isFoe(x) && foes.push({ f, t: x, boss: x.type === 'enemy_boss' || x.props.boss === true })));
  const add = new Float64Array(route.length);
  let bossAt = -1;
  for (const e of foes) {
    for (let i = 0; i < route.length; i++) {
      const s = route[i];
      if (s.floor !== e.f || Math.hypot(s.x + 0.5 - e.t.x, s.y + 0.5 - e.t.y) > (e.boss ? NEAR.bossSeen : 7)) continue;
      if (!seesFrom(nav, s.node, e.f, e.t.x, e.t.y)) continue;
      add[i] += e.boss ? BOSS_SECONDS : FIGHT_SECONDS;
      if (e.boss && (bossAt < 0 || i < bossAt)) bossAt = i;
      break;
    }
  }
  let extra = 0;
  for (let i = 0; i < route.length; i++) {
    extra += add[i];
    route[i].t += extra;
  }
  if (bossAt >= 0) milestones.push({ kind: 'boss', index: bossAt, label: 'the boss' });
  if (route.length) milestones.push({ kind: 'exit', index: route.length - 1, label: 'the exit' });
  milestones.sort((p, q) => p.index - q.index);
  void level;
  return { route, milestones };
}

/** For each node, the nearest route step by walking (either way: plain adjacency), up to a few steps. */
function nearestRoute(nav: Nav, route: RouteStep[]): { nearIdx: Int32Array; nearDist: Int32Array } {
  const n = nav.n;
  const nearIdx = new Int32Array(n).fill(-1);
  const nearDist = new Int32Array(n).fill(-1);
  const q: number[] = [];
  route.forEach((s, i) => {
    if (nearIdx[s.node] < 0) {
      nearIdx[s.node] = i;
      nearDist[s.node] = 0;
      q.push(s.node);
    }
  });
  const LIMIT = 12;
  for (let h = 0; h < q.length; h++) {
    const a = q[h];
    if (nearDist[a] >= LIMIT) continue;
    for (let e = nav.outStart[a]; e < nav.outStart[a + 1]; e++) {
      const b = nav.outTo[e];
      if (nearIdx[b] >= 0) continue;
      nearIdx[b] = nearIdx[a];
      nearDist[b] = nearDist[a] + 1;
      q.push(b);
    }
  }
  return { nearIdx, nearDist };
}

/** Per floor and cell: the BAD reasons a checkpoint may not stand there (spec 5.4). */
export function badCells(level: Level, nav: Nav, mode: CheckpointMode, startSpace = true, upper = false, keep?: AreaHint['keep']): Uint32Array[] {
  const space = nav.space;
  return level.floors.map((fl, f) => {
    const W = fl.width;
    const H = fl.height;
    const bad = new Uint32Array(W * H);
    const cellAt = (x: number, y: number) => (x >= 0 && y >= 0 && x < W && y < H ? fl.cells[y * W + x] : null);
    const mark = (x0: number, y0: number, r: number, bit: number, keep?: (x: number, y: number) => boolean) => {
      const R = Math.ceil(r);
      for (let y = Math.floor(y0) - R; y <= Math.floor(y0) + R; y++)
        for (let x = Math.floor(x0) - R; x <= Math.floor(x0) + R; x++) {
          if (x < 0 || y < 0 || x >= W || y >= H) continue;
          if (Math.hypot(x + 0.5 - x0, y + 0.5 - y0) > r) continue;
          if (keep && !keep(x, y)) continue;
          bad[y * W + x] |= bit;
        }
    };
    // In plain sight across open floor: no door, wall or window between, and no step down on the way (the start's
    // own open space).
    // Upper floors (coordinator's ruling): under a solid floor only with the player's full head room on the spot and the
    // cells round it at its level (the spawn validator's measure: the space from the feet up at least PLAYER_HEIGHT)...
    const roomy = (x0: number, y0: number, s0: number) => {
      if (space.top[s0] - space.bottom[s0] < PLAYER_HEIGHT) return false;
      for (const [dx, dy] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]) {
        const s = cellSpan(space, f, x0 + dx, y0 + dy);
        if (s >= 0 && Math.abs(space.bottom[s] - space.bottom[s0]) <= MAX_STEP_UP && space.top[s] - space.bottom[s] < PLAYER_HEIGHT) return false;
      }
      return true;
    };
    // ...and no hole through that floor within 2 cells (a stairwell, a gallery's edge): a column whose space at this
    // level reaches up past the floor above.
    const holeNear = (x0: number, y0: number, feet: number, above: number) => {
      for (let dy = -2; dy <= 2; dy++)
        for (let dx = -2; dx <= 2; dx++) {
          const c = columnIndex(space, x0 + dx, y0 + dy);
          if (c < 0) continue;
          for (let s = space.first[c]; s < space.first[c] + space.count[c]; s++)
            if (!(space.flags[s] & SPAN_ROOF) && Math.abs(space.bottom[s] - feet) <= MAX_STEP_UP && space.top[s] > above + 0.01) return true;
        }
      return false;
    };
    // Stairs on any floor, or an open floor (an opening down), within 2 cells: never on or next to a stair's foot or top.
    const multi = upper && level.floors.length > 1;
    const stairsNear = (x0: number, y0: number) => {
      for (const other of level.floors)
        for (let dy = -2; dy <= 2; dy++)
          for (let dx = -2; dx <= 2; dx++) {
            const xx = x0 + dx;
            const yy = y0 + dy;
            if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue;
            const c = other.cells[yy * W + xx];
            if (c && c.kind === 'floor' && (c.stairs != null || c.floor === OPEN)) return true;
          }
      return false;
    };
    const openFrom = (x0: number, y0: number, x1: number, y1: number) => {
      const steps = Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 0.25);
      let h = cellAt(Math.floor(x0), Math.floor(y0))?.floorHeight ?? 0;
      for (let i = 1; i <= steps; i++) {
        const c = cellAt(Math.floor(x0 + ((x1 - x0) * i) / steps), Math.floor(y0 + ((y1 - y0) * i) / steps));
        if (!c || c.kind !== 'floor' || c.window || c.door) return false;
        if (c.floorHeight < h - 0.01) return false;
        h = c.floorHeight;
      }
      return true;
    };
    // Line of sight across this floor's cells (doors see-through, as the solver's seesFrom).
    const sees = (x0: number, y0: number, x1: number, y1: number) => seesAcross(fl, x0, y0, x1, y1);
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const i = y * W + x;
        const c = fl.cells[i];
        if (c.kind !== 'floor' || c.window) {
          bad[i] |= BAD.wall;
          continue;
        }
        // Under or over another walkway (CKP-24): count only spans a player can stand in, never the outdoor air
        // above a roof that every indoor column has.
        const col = columnIndex(space, x, y);
        if (col >= 0 && space.count[col] > 1) {
          let walk = 0;
          let above = Infinity;
          // Upper floors: over a room is fine (its enemies are counted across floors below); under a floor only under a
          // solid one with full head room and no hole within 2 cells (coordinator's ruling). Off: never over or under.
          // (On a one-floor map too, while storeys are on: an overhang or bridge is a solid floor overhead, and the
          // ruling's head room and no-hole checks apply to it the same. DEVQA 16:55: so a one-floor map can differ
          // with storeys on and off, e.g. DQSM-0025's pad 2; both spots pass. Kept as patch 14 had it and as checked.)
          const own = upper ? cellSpan(space, f, x, y) : -1;
          for (let s = space.first[col]; s < space.first[col] + space.count[col]; s++)
            if (!(space.flags[s] & SPAN_ROOF) && space.top[s] - space.bottom[s] >= PLAYER_HEIGHT) {
              walk++;
              if (own >= 0 && s !== own && space.bottom[s] > space.bottom[own]) above = Math.min(above, space.bottom[s]);
            }
          if (own < 0) {
            if (walk > 1) bad[i] |= BAD.stacked;
          } else if (above < Infinity && (!roomy(x, y, own) || holeNear(x, y, space.bottom[own], above))) bad[i] |= BAD.stacked;
        }
        if (multi && stairsNear(x, y)) bad[i] |= BAD.opening;
        for (let dy = -1; dy <= 1; dy++)
          for (let dx = -1; dx <= 1; dx++) {
            const d = cellAt(x + dx, y + dy);
            if (!d) continue;
            if (d.kind === 'floor' && d.door) bad[i] |= BAD.door;
            if (d.kind === 'floor' && (floorHazard(d) || d.water?.hazard)) bad[i] |= BAD.hazard;
            if (d.kind === 'floor' && d.water) bad[i] |= BAD.water;
            if (d.kind === 'floor' && d.lift) bad[i] |= BAD.lift;
          }
        if (c.secret) bad[i] |= BAD.secret;
        // Room to stand and move (the spec: the player's collision fits and they can move away): the cell whole (no
        // solid object cutting it), and of the four cells beside it, open (whole, within a step of its height, with head
        // room, walked straight into from it) either three, or two facing each other (a corridor the player walks
        // straight through: a checkpoint is not solid, so it never blocks the way). A nook, a corner or a dead end will
        // not do. (Coordinator, DQA-30 and QA2-5: the old rule, all eight cells round clear, was stricter than the spec
        // and left every corridor and room edge, where a player cannot walk round a pad, with no spot.) The strict
        // reading of Stage 2.4 (three of the four sides open: no one-wide corridor) is CK_NECK.strict, off in the app.
        const s0 = cellSpan(space, f, x, y);
        const a0 = s0 >= 0 && nav.spanCount[s0] === 1 && !nav.samples[nav.spanFirst[s0]] ? nav.spanFirst[s0] : -1;
        let sides = 0;
        let ew = 0;
        let ns = 0;
        if (a0 >= 0)
          for (const [dx, dy] of [
            [1, 0],
            [-1, 0],
            [0, 1],
            [0, -1],
          ]) {
            const d = cellAt(x + dx, y + dy);
            if (!d || d.kind !== 'floor' || d.window || d.door) continue;
            if (Math.abs(d.floorHeight - c.floorHeight) > MAX_STEP_UP || d.ceilingHeight - d.floorHeight < PLAYER_HEIGHT) continue;
            const s = cellSpan(space, f, x + dx, y + dy);
            if (s < 0 || nav.spanCount[s] !== 1 || nav.samples[nav.spanFirst[s]]) continue;
            const b = nav.spanFirst[s];
            for (let e = nav.outStart[a0]; e < nav.outStart[a0 + 1]; e++)
              if (nav.outTo[e] === b) {
                sides++;
                if (dx) ew++;
                else ns++;
                break;
              }
          }
        if (sides < 3 && (CK_NECK.strict || (ew < 2 && ns < 2))) bad[i] |= BAD.cramped;
      }
    for (const t of fl.things) {
      const ox = Math.floor(t.x);
      const oy = Math.floor(t.y);
      if (ox < 0 || oy < 0 || ox >= W || oy >= H) continue;
      if (t.type === 'checkpoint') continue;
      if (t.type === 'teleporter' || t.type === 'teleport_dest') mark(t.x, t.y, 1.6, BAD.teleporter);
      if (t.type === 'player_start' || t.type === 'start_coop') {
        mark(t.x, t.y, NEAR.start, BAD.start);
        // The start's own open space (QA2-4, coordinator: never in the start room, as the player sees it).
        if (startSpace) mark(t.x, t.y, NEAR.startSpace, BAD.startSpace, (x, y) => openFrom(t.x, t.y, x + 0.5, y + 0.5));
      }
      if (t.type === 'exit' || ((t.type === 'switch' || t.type === 'button') && t.props.exit === true)) mark(t.x, t.y, NEAR.exit, BAD.exit);
      if (isFoe(t)) {
        const boss = t.type === 'enemy_boss' || t.props.boss === true;
        mark(t.x, t.y, boss ? NEAR.boss : t.props.hidden === true ? NEAR.hidden : NEAR.enemy, boss ? BAD.boss : BAD.enemy);
        mark(t.x, t.y, boss ? NEAR.bossSeen : NEAR.enemySeen, boss ? BAD.boss : BAD.enemy, (x, y) => sees(x + 0.5, y + 0.5, t.x, t.y));
      } else if (t.type !== 'pickup_vial') bad[oy * W + ox] |= BAD.thing;
      // (A small health vial, as the Breadcrumbs trail lays, never moves a checkpoint: with Breadcrumbs on or off the
      // checkpoints are the same; one may stand on a vial's cell, which is picked up as the player crosses.)
      // Something standing just off its cell's middle still crowds the spot.
      if (!isFoe(t) && (t.type === 'decoration' || t.type === 'barrel' || t.type === 'npc' || t.type === 'computer' || t.type === 'terminal'))
        mark(t.x, t.y, 1.2, BAD.thing);
    }
    // Upper floors: enemies on the other floors (through a stairwell or a gallery), and the stair tops and landings.
    if (upper && level.floors.length > 1) {
      level.floors.forEach((other, g) => {
        if (g === f) return;
        for (const t of other.things)
          if (isFoe(t)) {
            const boss = t.type === 'enemy_boss' || t.props.boss === true;
            mark(t.x, t.y, boss ? NEAR.otherFloorBoss : NEAR.otherFloor, boss ? BAD.boss : BAD.enemy);
          }
      });
      for (const k of keep ?? []) if (k.floor === f) mark(k.x + 0.5, k.y + 0.5, 1.5, BAD.stair);
    }
    // Ambush and trap areas: entering them shows hidden enemies, shuts doors or hides things.
    for (const e of level.story.events) {
      const a = e.trigger.area;
      if (e.trigger.kind !== 'enter' || !a || a.floor !== fl.id) continue;
      const acts = deepActions(e.actions, level);
      const trap = acts.some((x) => x.do === 'show' || x.do === 'hide' || (x.do === 'door' && !x.open) || x.do === 'light');
      if (!trap) continue;
      const r = NEAR.ambush;
      for (let y = a.y - r; y < a.y + a.h + r; y++)
        for (let x = a.x - r; x < a.x + a.w + r; x++) if (x >= 0 && y >= 0 && x < W && y < H) bad[y * W + x] |= BAD.ambush;
    }
    void mode;
    return bad;
  });
}

/** Line of sight across one floor's cells, from (x0, y0) to (x1, y1): no wall, window or edge of the map between (doors see-through, as the solver's seesFrom). */
export function seesAcross(fl: Level['floors'][number], x0: number, y0: number, x1: number, y1: number): boolean {
  const W = fl.width;
  const H = fl.height;
  const steps = Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 0.25);
  for (let i = 1; i < steps; i++) {
    const x = Math.floor(x0 + ((x1 - x0) * i) / steps);
    const y = Math.floor(y0 + ((y1 - y0) * i) / steps);
    const c = x >= 0 && y >= 0 && x < W && y < H ? fl.cells[y * W + x] : null;
    if (!c || c.kind !== 'floor' || c.window) return false;
  }
  return true;
}

/**
 * DQA-30: whether enemy `t` (standing on floor `g`) is one of those that make cell (x, y) of floor `f` "too close to
 * enemies" (BAD.enemy), by the very distances and sight badCells marks with (NEAR.enemy, NEAR.hidden, NEAR.enemySeen;
 * with upper floors on, NEAR.otherFloor from another floor). A boss never counts here: it marks BAD.boss, a rule of its
 * own. Read only: the generator uses it to know which enemies to move to make room for a checkpoint.
 */
export function foeCrowds(level: Level, upper: boolean, f: number, x: number, y: number, g: number, t: Thing): boolean {
  if (!isFoe(t) || t.type === 'enemy_boss' || t.props.boss === true) return false;
  const fl = level.floors[f];
  const own = level.floors[g];
  if (!fl || !own) return false;
  const d = Math.hypot(x + 0.5 - t.x, y + 0.5 - t.y);
  if (g !== f) return upper && level.floors.length > 1 && d <= NEAR.otherFloor;
  const ox = Math.floor(t.x);
  const oy = Math.floor(t.y);
  if (ox < 0 || oy < 0 || ox >= own.width || oy >= own.height) return false;
  if (d <= (t.props.hidden === true ? NEAR.hidden : NEAR.enemy)) return true;
  return d <= NEAR.enemySeen && seesAcross(fl, x + 0.5, y + 0.5, t.x, t.y);
}

/** The area map for a floor: the ground's always; an upper floor's only with upper floors on (VERT's storeys). */
export function areaGrid(an: { hint?: AreaHint; upper?: boolean }, floor: number): Int16Array | undefined {
  const h = an.hint;
  if (!h) return undefined;
  return floor === 0 ? h.owner : an.upper ? h.owners?.[floor] : undefined;
}

/** The reasons in a BAD bit set, in plain words (most important first). */
export function badWords(bits: number): string[] {
  return (Object.keys(BAD) as BadReason[]).filter((k) => bits & BAD[k]).map((k) => BAD_WORDS[k]);
}

/** The first route index whose state holds `need` (the progress a spot always has), or -1. */
export function phaseIndex(an: Analysis, need: number): number {
  for (let i = 0; i < an.route.length; i++) if (within(need, an.route[i].state & an.monoMask)) return i;
  return -1;
}

/** Plain words for progress bits ("the red key and "Power restored""). */
export function progressWords(an: Analysis, bits: number): string {
  const out: string[] = [];
  for (let b = 0; b < 31; b++) if (bits & (1 << b)) out.push(an.bitWords.get(b) ?? 'a step of progress');
  return out.length <= 1 ? (out[0] ?? '') : `${out.slice(0, -1).join(', ')} and ${out[out.length - 1]}`;
}

export { key as cellKey };
