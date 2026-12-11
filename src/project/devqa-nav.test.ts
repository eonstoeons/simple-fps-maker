/**
 * DEVQA/NAVQA: the owner's navigation test for Straightforward maps (owner spec Stage 8 item 3: "measure the main path
 * length vs. total explored distance for the bot, and the max distance to the next goal; they must meet the
 * Straightforward limits; report the averages"). The limits are Stage 5 rules 1-4 and Part 7.2: a clear main path,
 * mostly forward, little or no long backtracking; 0-1 keys on small and medium maps, at most 2 on large; the next goal
 * never more than about 2 rooms from where the player has already been; "measure actual navigable distance, not just
 * the number of room objects".
 *
 * Opt-in (slow): DQA_NAV=1. A fixed sample (60 Straightforward campaign maps over small/medium/large/huge x complexity
 * 1-5 x themes, then 15 Complex maps as a contrast; codes from a seeded Rng). One JSON line per map is appended to
 * .agents/devqa/nav/<DQA_NAV_OUT or nav>.jsonl as soon as it is done. .agents/devqa/nav/summarize.mjs turns the file
 * into averages, worst cases and the list of maps that break a limit. Measurement only: a limit broken is reported,
 * not failed (DQA_NAV_STRICT=1 makes a Straightforward map that breaks a limit fail its test).
 *
 *   DQA_NAV_SLICE=0:5,60:62   only these sample entries (default all)
 *   DQA_NAV_OUT=name          output file name (default nav); DQA_NAV_APPEND=1 keeps what is in it (default: emptied)
 *   DQA_NAV_R=12              the explorer's sight radius in cells (default 12; it also runs at 6 and 24)
 *   DQA_NAV_MAX=900           the bot's game-seconds limit
 *
 * Per map (the game's own difficulty 'medium', default settings, the bot WALKING ONLY: playBot jump false):
 *  - The bot is played three times: with the default settings (jumps allowed; reported as botDefault, with
 *    keyDoorBypass when it finished through fewer key doors than walking needs), then walking only (the basis of
 *    every measure here: generated maps are designed and strictly checked without jumps, and with jumps the bot gets
 *    round key doors on some maps, so its path is then not the map's main path), then walking only again
 *    (bot.repeatSame: the same walk, cell for cell).
 *  - mainPath: the walking bot's `walked` (playable/bot.ts). NOTE: bot.ts counts a cell only the first time it is
 *    entered, so `walked` = distinct cells walked = `explored`; it does not include backtracking. The real game is
 *    watched (vi.mock of playable/headless, the game itself unchanged) to get the bot's full trail: botSteps = every
 *    change of cell, revisits included; botSteps4 = the same in 4-neighbour steps (a diagonal change counts 2), the
 *    unit of the searches and of the explorer.
 *  - goals: the order in which the game's own state says the bot picked up keys, opened key doors, used switches
 *    (levers and buttons) and finished. A switch-only door opening is recorded but is not a goal (its switch is).
 *  - next-goal distance: for each goal after the first, a breadth-first search over the walkable spans (space.ts, the
 *    bot's own step rules without jumping: step up MAX_STEP_UP, drop any height, PLAYER_HEIGHT headroom, teleporter
 *    pads lead to their destination, solid props in the way) from every span the
 *    bot had stood on when the previous goal was done, to the goal's cell, with the doors as the game had them then
 *    (plain doors open; key doors with the key held; switch-only doors once their lever is on, or when a button opens
 *    them, as the bot assumes). Distance in cells (= steps between 4-neighbour cells), and in rooms (below). The first
 *    goal is measured from the start too (fromStart), for context; the limit is judged on goals after the first.
 *  - explorer: a first-time player that only knows what it has seen (rules below); its steps, and the ratio
 *    explorer steps / mainPath.
 *  - directPath: the shortest walk from the start to the exit with every door open (the layout's own length).
 *
 * Rooms (how they are counted): the generator's own areas. generateMap() does not return them, so the map is built
 * again with the exported buildOnce() for the same attempt and options (what generateMap does for attempt n: n < 100
 * the options, 100+k simpler options, 200+k the safe layout) and used only if the rebuilt cells are identical to the
 * map's (roomsSource 'plan'). An area (room, yard or cave) owns cells (geometry.ts Built.owner); corridor cells belong
 * to no area. "Rooms to the next goal" = the distinct areas on the shortest path (in cells) that the bot had not yet
 * set foot in, the goal's own area included; corridors count 0 rooms (their length is in the cell distance). Of
 * those, sideRooms = the areas the plan did not put on the main way (Area.main false). If the rebuild ever differs,
 * rooms fall back to floor regions split at door cells (roomsSource 'doors').
 *
 * <out>-meta.json records when the run started and the modification times of the generator, bot, space and game
 * files it ran on (other agents change the code while runs are queued).
 *
 * The explorer (a measuring stick, not a product feature), on the same spans and step rules as above:
 *  1. Sight: rays every 1/(8R) of a turn out to R cells (default 12) from the middle of its cell; a ray stops at a
 *     wall, at a closed door (a door it has not gone through yet, or that no lever it pulled opens) and at a corner
 *     where both side cells block. Windows are seen through. Heights are ignored for sight. What it saw stays known.
 *  2. It plans only over cells it has seen, with doors as a player can open them: plain doors; a key door once it
 *     holds that key; a switch-only door once it pulled a linked lever, or that a button opens.
 *  3. Each time it picks the nearest (in steps) of, in this order: (a) a seen exit it can reach; (b) a seen key it
 *     lacks or a seen lever it has not pulled; (c) a seen key door or lever-opened door it can now open and has not
 *     been through, with unseen cells beyond; (d) the nearest frontier: a reachable seen cell next to an unseen cell.
 *  4. It walks the plan one cell at a time, looking after every step, and plans again when it reaches the target,
 *     when its frontier target stops being a frontier, or when something of kind (a)-(c) comes into view. Walking
 *     onto a key picks it up, onto a lever pulls it, onto the exit finishes. Teleporter pads take it to their end.
 *  5. It never uses the objective marker, the brighter main path, signs or breadcrumbs (no guidance at all), it does
 *     not fight, and it ignores story events and hidden things. It gives up after 40000 steps or with nothing left.
 *
 * Limits judged per map (raw numbers are in the row, so other thresholds can be applied later):
 *  - keys: key things on the map (difficulty medium, hidden ones included) <= 1 on small and medium, <= 2 on large;
 *    huge is not named by the spec, the generator gives it the large cap, and so does this test.
 *  - next goal: at most 2 rooms (as counted above) for every goal after the first. Reported both with and without the
 *    exit as a goal (nextGoalOk / nextGoalOkNoExit); nextGoalOk is the literal rule.
 *  - backtracking: the bot's longest run of steps over cells it had already walked <= 30 cells (about two rooms'
 *    width), and its revisit steps <= 25% of all its steps.
 *
 * Block 3 (the coordinator's ruling on the next-goal limit: owner spec 7.2 "approximately two or three connected
 * rooms... if a longer distance is necessary... provide clear navigation cues"), row.block3 and per leg:
 *  - strict: rooms <= 2 (the rule above); pass3: rooms <= 3; passCued: rooms > 3, every junction marked and
 *    signGap <= 2; pass: pass3 or passCued. A map passes when every leg after the first (exit leg included) passes;
 *    strictPass when every such leg is strict.
 *  - Areas for this walk: the rooms as above, plus each piece of walkable floor of no area (a corridor, 4-connected,
 *    door cells left out) and each group of joined door cells of no area (a doorway).
 *  - The leg's shortest path as a sequence of areas. A junction is an area on it (the one the leg starts in, or one it
 *    passes through; never the goal's own area) with 2 or more ways out, not counting the area the path came in from.
 *    A way out is a distinct neighbouring area reached by a step the bot's rules allow from a cell of the area, with
 *    the doors as the game had them when the previous goal was done.
 *  - A junction is marked when (a) brighter: the mean Cell.light of the area the path goes into next is strictly
 *    greater than that of every other way out, or (b) sign: a 'sign' thing stands in the junction area within 3 cells
 *    (Chebyshev) of the cell the path leaves it through. Both are recorded.
 *  - signGap: the new (not yet visited) rooms on the path, in order, from the leg's start to the goal; the longest run
 *    of them in a row with no sign in the room. A sign in a corridor or doorway on the path counts for the next new
 *    room on the path.
 *
 * Honest limits of the measurement: the bot is omniscient, so its visited set is the smallest a player could have,
 * which makes the next-goal distance an upper bound for a real player who looked round more; the explorer has no
 * guidance and goes to the nearest frontier, so its ratio is a pessimistic (unguided) estimate; sight is 2D; both
 * work on floor 0 only (every generated campaign map has one floor; a row says so if not). mainPath is counted by
 * the bot's free movement (a diagonal change of cell counts 1), the searches and the explorer in 4-neighbour steps,
 * so mainPath can come out a little under directPath; botSteps4 is the like-for-like figure.
 */
import { appendFileSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { resolve as resolvePath } from 'node:path';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import {
  buildOnce,
  codeFrom,
  DEFAULT_CONTEXT,
  generateMap,
  normalizeOptions,
  SETTING_IDS,
  type GenOptions,
  type GenResult,
  type RouteId,
  type SizeId,
} from './generator';
import { Rng } from '../music/rng';
import { playBot } from './playable/bot';
import { buildSpace, canStepSpans, cellSpan, columnIndex, spanAt, type Space } from './space';
import { thingInfo } from './things';
import { canTalk } from './conversation';
import { defaultSettings } from './defaults';
import { JUMP_HEIGHT } from '../runtime/player';
import { MAX_STEP_UP, PLAYER_HEIGHT, type KeyColor, type Level, type Thing } from './types';
import type { Story } from './story';

// ---------------------------------------------------------------------------------------------------------------
// Watching the bot's game (the game is the bot's own; only read after each simulate step).

interface DoorS {
  x: number;
  y: number;
  floor: number;
  key: KeyColor | null;
  remote: boolean;
  open: number;
}
interface SwitchS {
  id: string;
  type: 'switch' | 'button';
  x: number;
  y: number;
  floor: number;
  on: boolean;
  pressed: number;
}
interface Internals {
  simulate: (input: Record<string, unknown>, dt: number) => void;
  player: { x: number; y: number; z: number };
  keys: Set<KeyColor>;
  doors: DoorS[];
  switches: SwitchS[];
  finished: boolean;
}
type EvKind = 'key' | 'keydoor' | 'remotedoor' | 'switch' | 'button' | 'exit';
interface Snap {
  keys: KeyColor[];
  open: string[];
  levers: string[];
}
interface Ev {
  kind: EvKind;
  /** Index into the trail (the cell the player was in). */
  at: number;
  t: number;
  x: number;
  y: number;
  f: number;
  color?: KeyColor;
  snap: Snap;
}

const box = vi.hoisted(() => {
  const b = {
    trail: [] as { x: number; y: number; z: number }[],
    events: [] as unknown[],
    t: 0,
    keys: new Set<string>(),
    doorDone: new Set<number>(),
    swDone: new Set<number>(),
    fin: false,
    reset() {
      b.trail = [];
      b.events = [];
      b.t = 0;
      b.keys = new Set();
      b.doorDone = new Set();
      b.swDone = new Set();
      b.fin = false;
    },
  };
  return b;
});

function watch(g: Internals, dt: number): void {
  box.t += dt;
  const p = g.player;
  const x = Math.floor(p.x);
  const y = Math.floor(p.y);
  const last = box.trail[box.trail.length - 1];
  if (!last || last.x !== x || last.y !== y) box.trail.push({ x, y, z: p.z });
  const snap = (): Snap => ({
    keys: [...g.keys],
    open: g.doors.filter((d) => d.open >= 0.95).map((d) => `${d.floor}:${d.x}:${d.y}`),
    levers: g.switches.filter((s) => s.type === 'switch' && s.on).map((s) => s.id),
  });
  const ev = (kind: EvKind, ex: number, ey: number, f: number, color?: KeyColor) =>
    box.events.push({
      kind,
      at: box.trail.length - 1,
      t: Math.round(box.t * 100) / 100,
      x: ex,
      y: ey,
      f,
      ...(color ? { color } : {}),
      snap: snap(),
    } satisfies Ev);
  if (g.keys.size > box.keys.size)
    for (const k of g.keys)
      if (!box.keys.has(k)) {
        box.keys.add(k);
        ev('key', x, y, 0, k);
      }
  g.doors.forEach((d, i) => {
    if ((d.key || d.remote) && d.open >= 0.95 && !box.doorDone.has(i)) {
      box.doorDone.add(i);
      ev(d.remote ? 'remotedoor' : 'keydoor', d.x, d.y, d.floor, d.key ?? undefined);
    }
  });
  g.switches.forEach((s, i) => {
    const on = s.type === 'button' ? s.pressed > 0 : s.on;
    if (on && !box.swDone.has(i)) {
      box.swDone.add(i);
      ev(s.type, s.x, s.y, s.floor);
    }
  });
  if (g.finished && !box.fin) {
    box.fin = true;
    ev('exit', x, y, 0);
  }
}

vi.mock('./playable/headless', async (importOriginal) => {
  const m = (await importOriginal()) as { headlessGame: (...a: unknown[]) => Internals };
  return {
    ...m,
    headlessGame: (...a: unknown[]) => {
      const g = m.headlessGame(...a);
      box.reset();
      const sim = g.simulate.bind(g);
      g.simulate = (input, dt) => {
        sim(input, dt);
        watch(g, dt);
      };
      return g;
    },
  };
});

// ---------------------------------------------------------------------------------------------------------------
// The sample.

const ON = process.env.DQA_NAV === '1';
const DIR = resolvePath(process.cwd(), '.agents/devqa/nav');
const OUT = resolvePath(DIR, `${process.env.DQA_NAV_OUT ?? 'nav'}.jsonl`);
const R_MAIN = Number(process.env.DQA_NAV_R ?? 12);
const R_ALT = [6, 24].filter((r) => r !== R_MAIN);
const BOT_MAX = Number(process.env.DQA_NAV_MAX ?? 900);
const STRICT = process.env.DQA_NAV_STRICT === '1';
const BT_LONG = 30;
const BT_SHARE = 0.25;
const ROOMS_MAX = 2;
const KEY_CAP: Record<SizeId, number> = { small: 1, medium: 1, large: 2, huge: 2 };

const THEMES = [
  'horror',
  'zombie',
  'military',
  'scifi',
  'fantasy',
  'ancient',
  'prehistoric',
  'industrial',
  'postapoc',
  'urban',
  'western',
  'hell',
  'wilderness',
];
const SIZES: SizeId[] = ['small', 'medium', 'large', 'huge'];

type Opts = Partial<GenOptions> & { mode: 'campaign'; code: string; size: SizeId; route: RouteId; complexity: number; theme: string };
interface Entry {
  group: 'SF' | 'CX';
  o: Opts;
}
const SAMPLE: Entry[] = [];
{
  const rng = new Rng(80803);
  const one = (route: RouteId, size: SizeId, complexity: number): Opts => ({
    theme: rng.pick(THEMES),
    setting: rng.chance(0.35) ? rng.pick(SETTING_IDS) : 'random',
    size,
    complexity,
    route,
    difficulty: 'medium',
    code: codeFrom(rng.u32()),
    mode: 'campaign',
    music: false,
  });
  // Straightforward: every size x complexity pair three times.
  for (let i = 0; i < 60; i++) SAMPLE.push({ group: 'SF', o: one('straightforward', SIZES[i % 4], 1 + (Math.floor(i / 4) % 5)) });
  // Complex, the contrast.
  for (let i = 0; i < 15; i++) SAMPLE.push({ group: 'CX', o: one('complex', SIZES[i % 4], 1 + (i % 5)) });
}
const ranges = (process.env.DQA_NAV_SLICE ?? `0:${SAMPLE.length}`).split(',').map((r) => r.split(':').map(Number));
const picked = SAMPLE.map((e, i) => ({ e, i })).filter(({ i }) => ranges.some(([a, b]) => i >= a && i < b));

// ---------------------------------------------------------------------------------------------------------------
// The walking model (the bot's rules, on space.ts spans).

const N4 = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
] as const;

interface DoorM {
  id: string;
  x: number;
  y: number;
  f: number;
  key: KeyColor | null;
  remote: boolean;
  buttons: boolean;
  levers: string[];
}
interface NavM {
  level: Level;
  space: Space;
  W: number;
  H: number;
  n: number;
  adjStart: Int32Array;
  adjTo: Int32Array;
  solid: Uint8Array;
  doors: Map<number, DoorM>;
  tele: Map<number, number>;
  /** Key things (span → colour), placed on 'medium' and not hidden. */
  keyAt: Map<number, KeyColor>;
  leverAt: Map<number, { id: string; doors: string[] }>;
  exitAt: Set<number>;
  start: number;
  jump: boolean;
  /** Area id of each cell of floor 0 (-1: none). */
  owner: Int16Array;
}
interface DoorState {
  keys: Set<KeyColor>;
  levers: Set<string>;
  open: Set<string>;
}

function navModel(level: Level, owner: Int16Array, jump: boolean): NavM {
  const space = buildSpace(level);
  const W = space.width;
  const placed = level.floors.flatMap((fl, f) =>
    fl.things.filter((t) => (!thingInfo(t.type)?.enemy || canTalk(t)) && t.props.medium !== false).map((t) => ({ t, f })),
  );
  const here = placed.filter(({ t }) => t.props.hidden !== true);
  const spanOf = (f: number, x: number, y: number) => cellSpan(space, f, Math.floor(x), Math.floor(y));
  const n = space.spanCount;
  const solid = new Uint8Array(n);
  for (const { t, f } of here)
    if ((t.type === 'decoration' && t.props.solid === true) || t.type === 'barrel' || t.type === 'computer' || t.type === 'npc' || canTalk(t)) {
      const s = spanOf(f, t.x, t.y);
      if (s >= 0) solid[s] = 1;
    }
  const doors = new Map<number, DoorM>();
  level.floors.forEach((fl, f) => {
    for (let y = 0; y < fl.height; y++)
      for (let x = 0; x < fl.width; x++) {
        const c = fl.cells[y * fl.width + x];
        if (c.kind !== 'floor' || !c.door) continue;
        const s = cellSpan(space, f, x, y);
        if (s >= 0) doors.set(s, { id: `${f}:${x}:${y}`, x, y, f, key: c.door.key ?? null, remote: !!c.door.remote, buttons: false, levers: [] });
      }
  });
  const leverAt = new Map<number, { id: string; doors: string[] }>();
  for (const { t, f } of here) {
    if ((t.type !== 'switch' && t.type !== 'button') || !(t.links ?? []).length) continue;
    const linked: string[] = [];
    for (const l of t.links ?? []) {
      const d = doors.get(cellSpan(space, f, l.x, l.y));
      if (!d) continue;
      linked.push(d.id);
      if (t.type === 'button') d.buttons = true;
      else d.levers.push(t.id);
    }
    const s = spanOf(f, t.x, t.y);
    if (t.type === 'switch' && s >= 0) leverAt.set(s, { id: t.id, doors: linked });
  }
  const dests = new Map(placed.filter(({ t }) => t.type === 'teleport_dest').map((q) => [q.t.id, q]));
  const tele = new Map<number, number>();
  for (const { t, f } of here) {
    if (t.type !== 'teleporter' || typeof t.props.to !== 'string') continue;
    const to = dests.get(t.props.to);
    const a = spanOf(f, t.x, t.y);
    const b = to ? spanOf(to.f, to.t.x, to.t.y) : -1;
    if (a >= 0 && b >= 0) tele.set(a, b);
  }
  const keyAt = new Map<number, KeyColor>();
  for (const { t, f } of here) {
    const k = thingInfo(t.type)?.key;
    const s = spanOf(f, t.x, t.y);
    if (k && s >= 0) keyAt.set(s, k);
  }
  const exitAt = new Set<number>();
  for (const { t, f } of here)
    if (t.type === 'exit' || ((t.type === 'switch' || t.type === 'button') && t.props.exit === true)) {
      const s = spanOf(f, t.x, t.y);
      if (s >= 0) exitAt.add(s);
    }
  const st = here.find(({ t }) => t.type === 'player_start');
  const start = st ? spanOf(st.f, st.t.x, st.t.y) : -1;
  const canGo = (a: number, b: number) => {
    if (canStepSpans(space, a, b)) return true;
    if (!jump) return false;
    const up = space.bottom[b] - space.bottom[a];
    return up > MAX_STEP_UP && up < JUMP_HEIGHT && Math.min(space.top[a], space.top[b]) - space.bottom[b] >= PLAYER_HEIGHT;
  };
  const adjStart = new Int32Array(n + 1);
  const to: number[] = [];
  for (let a = 0; a < n; a++) {
    adjStart[a] = to.length;
    const c = space.column[a];
    const x = c % W;
    const y = (c - x) / W;
    for (const [dx, dy] of N4) {
      const nc = columnIndex(space, x + dx, y + dy);
      if (nc < 0) continue;
      for (let b = space.first[nc]; b < space.first[nc] + space.count[nc]; b++) if (canGo(a, b)) to.push(b);
    }
  }
  adjStart[n] = to.length;
  return { level, space, W, H: space.height, n, adjStart, adjTo: Int32Array.from(to), solid, doors, tele, keyAt, leverAt, exitAt, start, jump, owner };
}

const colOf = (nav: NavM, s: number) => nav.space.column[s];

/** The bot's door rule (bot.ts plan): can a player in this state walk into span b? */
function passable(nav: NavM, b: number, st: DoorState): boolean {
  if (nav.solid[b]) return false;
  const d = nav.doors.get(b);
  if (!d || st.open.has(d.id)) return true;
  if (d.remote) return d.buttons || d.levers.some((id) => st.levers.has(id));
  if (d.key) return st.keys.has(d.key);
  return true;
}

interface Bfs {
  prev: Int32Array;
  dist: Int32Array;
  order: number[];
  end: number;
}
/** Breadth-first from all `sources`; stops at the first span where `stop` holds (it may enter that span even if not ok). */
function bfs(nav: NavM, sources: Iterable<number>, ok: (b: number) => boolean, stop?: (b: number) => boolean): Bfs {
  const prev = new Int32Array(nav.n).fill(-2);
  const dist = new Int32Array(nav.n).fill(-1);
  const order: number[] = [];
  const src = new Set<number>();
  for (const s of sources)
    if (s >= 0 && prev[s] === -2) {
      prev[s] = -1;
      dist[s] = 0;
      order.push(s);
      src.add(s);
    }
  for (let h = 0; h < order.length; h++) {
    const a = order[h];
    if (stop?.(a)) return { prev, dist, order, end: a };
    const visit = (b: number) => {
      if (prev[b] !== -2 || (!ok(b) && !stop?.(b))) return;
      prev[b] = a;
      dist[b] = dist[a] + 1;
      order.push(b);
    };
    const tp = nav.tele.get(a);
    if (tp !== undefined && !src.has(a)) visit(tp);
    else for (let e = nav.adjStart[a]; e < nav.adjStart[a + 1]; e++) visit(nav.adjTo[e]);
  }
  return { prev, dist, order, end: -1 };
}

function pathTo(prev: Int32Array, end: number): number[] {
  const out: number[] = [];
  for (let k = end; k !== -1; k = prev[k]) out.push(k);
  return out.reverse();
}

/** Backtracking on a list of cells walked in order: steps onto a cell walked before, and the longest run of them. */
function backtrack(cols: number[]): { steps: number; distinct: number; revisits: number; longest: number; share: number } {
  const seen = new Set<number>();
  let revisits = 0;
  let run = 0;
  let longest = 0;
  cols.forEach((c, i) => {
    if (i > 0 && seen.has(c)) {
      revisits++;
      run++;
      longest = Math.max(longest, run);
    } else run = 0;
    seen.add(c);
  });
  const steps = Math.max(0, cols.length - 1);
  return { steps, distinct: seen.size, revisits, longest, share: steps ? Math.round((revisits / steps) * 1000) / 1000 : 0 };
}

// ---------------------------------------------------------------------------------------------------------------
// Rooms: the generator's own areas (buildOnce again for the same attempt), else floor regions split at doors.

interface AreaInfo {
  id: number;
  kind: string;
  role: string;
  main: boolean;
  w: number;
  h: number;
}
interface Rooms {
  source: 'plan' | 'doors';
  owner: Int16Array;
  areas: Map<number, AreaInfo>;
  note?: string;
}

function optionsForAttempt(raw: Partial<GenOptions>, attempt: number): GenOptions {
  const o = normalizeOptions(raw);
  if (attempt < 100) return o;
  if (attempt < 200) {
    const k = attempt - 100;
    return { ...o, complexity: Math.max(1, o.complexity - 1 - k), maze: false, mixIn: k >= 2 ? null : o.mixIn };
  }
  return { ...o, complexity: 1, maze: false, mixIn: null, route: 'straightforward', form: 'linear', sketch: null, layout: 'line', boss: false };
}

function sameCells(a: Level, b: Level): boolean {
  const fa = a.floors[0];
  const fb = b.floors[0];
  if (a.floors.length !== b.floors.length || fa.width !== fb.width || fa.height !== fb.height) return false;
  for (let i = 0; i < fa.cells.length; i++) {
    const p = fa.cells[i];
    const q = fb.cells[i];
    if (p.kind !== q.kind || p.floorHeight !== q.floorHeight || p.ceilingHeight !== q.ceilingHeight || !!p.window !== !!q.window) return false;
    if (!!p.door !== !!q.door || (p.door && q.door && (p.door.key !== q.door.key || !!p.door.remote !== !!q.door.remote))) return false;
  }
  const things = (l: Level) =>
    l.floors[0].things
      .map((t) => `${t.type}@${Math.floor(t.x)},${Math.floor(t.y)}`)
      .sort()
      .join(';');
  return things(a) === things(b);
}

function doorRooms(level: Level): Rooms {
  const f = level.floors[0];
  const W = f.width;
  const owner = new Int16Array(W * f.height).fill(-1);
  const areas = new Map<number, AreaInfo>();
  let id = 0;
  for (let c0 = 0; c0 < f.cells.length; c0++) {
    const c = f.cells[c0];
    if (c.kind !== 'floor' || c.door || c.window || owner[c0] >= 0) continue;
    const stack = [c0];
    owner[c0] = id;
    let x0 = W;
    let x1 = 0;
    let y0 = f.height;
    let y1 = 0;
    while (stack.length) {
      const k = stack.pop()!;
      const x = k % W;
      const y = (k - x) / W;
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      y0 = Math.min(y0, y);
      y1 = Math.max(y1, y);
      for (const [dx, dy] of N4) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= W || ny >= f.height) continue;
        const q = ny * W + nx;
        const cq = f.cells[q];
        if (owner[q] >= 0 || cq.kind !== 'floor' || cq.door || cq.window) continue;
        owner[q] = id;
        stack.push(q);
      }
    }
    areas.set(id, { id, kind: 'region', role: '?', main: false, w: x1 - x0 + 1, h: y1 - y0 + 1 });
    id++;
  }
  return { source: 'doors', owner, areas };
}

function roomsOf(raw: Partial<GenOptions>, r: GenResult): Rooms {
  let note = '';
  try {
    const again = buildOnce(optionsForAttempt(raw, r.attempt), DEFAULT_CONTEXT, r.attempt);
    if (sameCells(again.level, r.level)) {
      const areas = new Map<number, AreaInfo>(
        again.plan.areas.map((a) => [a.id, { id: a.id, kind: a.kind, role: a.role, main: a.main, w: a.rect?.w ?? 0, h: a.rect?.h ?? 0 }]),
      );
      return { source: 'plan', owner: again.built.owner, areas };
    }
    note = 'the rebuilt map differs from the generated one';
  } catch (err) {
    note = `rebuild failed: ${String(err).slice(0, 200)}`;
  }
  return { ...doorRooms(r.level), note };
}

// ---------------------------------------------------------------------------------------------------------------
// The explorer (rules in the header).

interface ExploreResult {
  r: number;
  finished: boolean;
  steps: number;
  distinct: number;
  revisits: number;
  longestBacktrack: number;
  share: number;
  /** What it did, in order, with the step it did it at. */
  goals: string[];
  plans: number;
  stuck?: string;
}

function explore(nav: NavM, R: number, maxSteps = 40000): ExploreResult {
  const { W, H, level } = nav;
  const cells = level.floors[0].cells;
  const seen = new Uint8Array(W * H);
  const visited = new Uint8Array(W * H);
  const keys = new Set<KeyColor>();
  const levers = new Set<string>();
  const opened = new Set<string>();
  const st: DoorState = { keys, levers, open: opened };
  const goals: string[] = [];
  let pos = nav.start;
  let steps = 0;
  let revisits = 0;
  let run = 0;
  let longest = 0;
  let plans = 0;
  let done = false;
  let stuck: string | undefined;
  const K = Math.max(16, Math.ceil((8 * R) / 4) * 4);
  const cos = Float64Array.from({ length: K }, (_, k) => Math.cos((k / K) * Math.PI * 2));
  const sin = Float64Array.from({ length: K }, (_, k) => Math.sin((k / K) * Math.PI * 2));
  const blocks = (c: number) => {
    const cell = cells[c];
    if (cell.kind !== 'floor') return true;
    if (!cell.door) return false;
    const x = c % W;
    return !opened.has(`0:${x}:${(c - x) / W}`);
  };
  const look = () => {
    const c0 = colOf(nav, pos);
    const x0 = c0 % W;
    const y0 = (c0 - x0) / W;
    seen[c0] = 1;
    for (let k = 0; k < K; k++) {
      let px = x0;
      let py = y0;
      for (let d = 0.35; d <= R; d += 0.35) {
        const x = Math.floor(x0 + 0.5 + cos[k] * d);
        const y = Math.floor(y0 + 0.5 + sin[k] * d);
        if (x === px && y === py) continue;
        if (x < 0 || y < 0 || x >= W || y >= H) break;
        if (x !== px && y !== py && blocks(py * W + x) && blocks(y * W + px)) break;
        const c = y * W + x;
        seen[c] = 1;
        if (blocks(c)) break;
        px = x;
        py = y;
      }
    }
  };
  const unseenNbr = (s: number) => {
    const c = colOf(nav, s);
    const x = c % W;
    const y = (c - x) / W;
    for (const [dx, dy] of N4) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx >= 0 && ny >= 0 && nx < W && ny < H && !seen[ny * W + nx]) return true;
    }
    return false;
  };
  const unlocked = (d: DoorM) => (d.remote ? d.levers.some((id) => levers.has(id)) : !!d.key && keys.has(d.key));
  const interesting = () => {
    let k = 0;
    for (const [s, color] of nav.keyAt) if (!keys.has(color) && seen[colOf(nav, s)]) k++;
    for (const [s, lv] of nav.leverAt) if (!levers.has(lv.id) && seen[colOf(nav, s)]) k++;
    for (const s of nav.exitAt) if (seen[colOf(nav, s)]) k++;
    for (const [s, d] of nav.doors) if (!opened.has(d.id) && seen[colOf(nav, s)] && unlocked(d)) k++;
    return k;
  };
  const enter = (s: number) => {
    pos = s;
    const c = colOf(nav, s);
    if (visited[c]) {
      revisits++;
      run++;
      longest = Math.max(longest, run);
    } else {
      visited[c] = 1;
      run = 0;
    }
    const d = nav.doors.get(s);
    if (d && !opened.has(d.id)) {
      if (d.key || d.remote) goals.push(`${d.key ? `keydoor:${d.key}` : 'switchdoor'}@${steps}`);
      opened.add(d.id);
    }
    const k = nav.keyAt.get(s);
    if (k && !keys.has(k)) {
      keys.add(k);
      goals.push(`key:${k}@${steps}`);
    }
    const lv = nav.leverAt.get(s);
    if (lv && !levers.has(lv.id)) {
      levers.add(lv.id);
      for (const id of lv.doors) opened.add(id);
      goals.push(`switch@${steps}`);
    }
    if (nav.exitAt.has(s)) {
      done = true;
      goals.push(`exit@${steps}`);
    }
  };
  if (pos < 0) return { r: R, finished: false, steps: 0, distinct: 0, revisits: 0, longestBacktrack: 0, share: 0, goals, plans, stuck: 'no start' };
  visited[colOf(nav, pos)] = 1;
  look();
  while (!done && steps < maxSteps) {
    plans++;
    const res = bfs(nav, [pos], (b) => seen[colOf(nav, b)] === 1 && passable(nav, b, st));
    let target = -1;
    let why = '';
    const pick = (test: (s: number) => boolean, w: string) => {
      if (target >= 0) return;
      for (let h = 1; h < res.order.length; h++)
        if (test(res.order[h])) {
          target = res.order[h];
          why = w;
          return;
        }
    };
    pick((s) => nav.exitAt.has(s), 'exit');
    pick((s) => {
      const k = nav.keyAt.get(s);
      if (k && !keys.has(k)) return true;
      const lv = nav.leverAt.get(s);
      return !!lv && !levers.has(lv.id);
    }, 'item');
    pick((s) => {
      const d = nav.doors.get(s);
      return !!d && !opened.has(d.id) && unlocked(d) && unseenNbr(s);
    }, 'door');
    pick(unseenNbr, 'frontier');
    if (target < 0) {
      const lacking = [...new Set(nav.keyAt.values())].filter((k) => !keys.has(k));
      stuck = `nothing left to go to after ${steps} steps (keys lacking: ${lacking.join(',') || 'none'}; exit seen: ${[...nav.exitAt].some((s) => seen[colOf(nav, s)] === 1)})`;
      break;
    }
    const path = pathTo(res.prev, target);
    const sig = interesting();
    for (let k = 1; k < path.length && !done; k++) {
      steps++;
      enter(path[k]);
      const tp = nav.tele.get(path[k]);
      if (tp !== undefined) enter(tp);
      look();
      if (tp !== undefined) break;
      if (why === 'frontier' && !unseenNbr(target)) break;
      if (interesting() !== sig) break;
    }
  }
  if (!done && !stuck) stuck = `gave up after ${steps} steps`;
  let distinct = 0;
  for (let c = 0; c < visited.length; c++) distinct += visited[c];
  return {
    r: R,
    finished: done,
    steps,
    distinct,
    revisits,
    longestBacktrack: longest,
    share: steps ? Math.round((revisits / steps) * 1000) / 1000 : 0,
    goals,
    plans,
    ...(stuck ? { stuck } : {}),
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Block 3 (owner spec 7.2, as the coordinator ruled: "approximately two or three connected rooms... if a longer
// distance is necessary... provide clear navigation cues"): a leg passes with at most 3 rooms, or with more when it is
// cued (every junction on it marked, and no more than 2 new rooms in a row without a sign).

/** Area ids at or above this are not rooms: corridor pieces and door cells. */
const CORRIDOR = 100000;
const DOORWAY = 200000;

interface Cues {
  /**
   * The area of each cell of floor 0, rooms and corridors both: the generator's area id (owner) for its cells;
   * CORRIDOR + k for the k-th piece of walkable floor that belongs to no area (4-connected, door cells left out);
   * DOORWAY + k for the k-th group of joined door cells of no area; -1 for walls and windows.
   */
  zone: Int32Array;
  /** Mean Cell.light of each zone. */
  light: Map<number, number>;
  /** Sign things (on 'medium', not hidden), by the zone of their cell. */
  signs: Map<number, { x: number; y: number }[]>;
  signCount: number;
  /** The floor spans of each zone. */
  spans: Map<number, number[]>;
}

function cueModel(level: Level, nav: NavM, owner: Int16Array): Cues {
  const f = level.floors[0];
  const W = f.width;
  const H = f.height;
  const zone = new Int32Array(W * H).fill(-1);
  const walk = (c: number) => f.cells[c].kind === 'floor' && !f.cells[c].window;
  for (let c = 0; c < W * H; c++) if (walk(c) && owner[c] >= 0) zone[c] = owner[c];
  let corridors = 0;
  let doorways = 0;
  for (let c0 = 0; c0 < W * H; c0++) {
    if (!walk(c0) || zone[c0] >= 0) continue;
    const door = !!f.cells[c0].door;
    const id = door ? DOORWAY + doorways++ : CORRIDOR + corridors++;
    zone[c0] = id;
    const stack = [c0];
    while (stack.length) {
      const c = stack.pop()!;
      const x = c % W;
      const y = (c - x) / W;
      for (const [dx, dy] of N4) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const q = ny * W + nx;
        if (zone[q] >= 0 || !walk(q) || owner[q] >= 0 || !!f.cells[q].door !== door) continue;
        zone[q] = id;
        stack.push(q);
      }
    }
  }
  const sum = new Map<number, [number, number]>();
  const spans = new Map<number, number[]>();
  for (let c = 0; c < W * H; c++) {
    const z = zone[c];
    if (z < 0) continue;
    const s = sum.get(z) ?? [0, 0];
    s[0] += f.cells[c].light;
    s[1]++;
    sum.set(z, s);
    const sp = cellSpan(nav.space, 0, c % W, (c - (c % W)) / W);
    if (sp >= 0) {
      const l = spans.get(z) ?? [];
      l.push(sp);
      spans.set(z, l);
    }
  }
  const light = new Map([...sum].map(([z, [a, n]]) => [z, a / n]));
  const signs = new Map<number, { x: number; y: number }[]>();
  let signCount = 0;
  for (const t of f.things) {
    // A direction sign on a post counts as a sign (DQA-28: open ground with no wall); a landmark's name post does not.
    const post = t.type === 'sign_post' && typeof t.props.icon === 'string' && t.props.icon.startsWith('arrow');
    if ((t.type !== 'sign' && !post) || t.props.medium === false || t.props.hidden === true) continue;
    const x = Math.floor(t.x);
    const y = Math.floor(t.y);
    if (x < 0 || y < 0 || x >= W || y >= H) continue;
    signCount++;
    const z = zone[y * W + x];
    if (z < 0) continue;
    const l = signs.get(z) ?? [];
    l.push({ x, y });
    signs.set(z, l);
  }
  return { zone, light, signs, signCount, spans };
}

interface Junction {
  zone: number;
  kind: 'room' | 'corridor' | 'doorway';
  /** The cell the path leaves the area through. */
  at: { x: number; y: number };
  /** Ways out, not counting the one the path came in by. */
  ways: number;
  next: number;
  nextLight: number;
  otherLights: number[];
  brighter: boolean;
  sign: boolean;
  marked: boolean;
}

/** A leg's junctions and sign gap (rules in the Block 3 note of the header). */
function cueLeg(nav: NavM, cues: Cues, path: number[], st: DoorState, been: Set<number>): { junctions: Junction[]; signGap: number } {
  const W = nav.W;
  const zOf = (s: number) => cues.zone[colOf(nav, s)];
  const segs: { z: number; last: number }[] = [];
  path.forEach((s, i) => {
    const z = zOf(s);
    const top = segs[segs.length - 1];
    if (top && top.z === z) top.last = i;
    else segs.push({ z, last: i });
  });
  const goalZone = segs[segs.length - 1]?.z ?? -1;
  const waysOut = (z: number) => {
    const ways = new Set<number>();
    for (const s of cues.spans.get(z) ?? []) {
      if (!passable(nav, s, st)) continue;
      for (let e = nav.adjStart[s]; e < nav.adjStart[s + 1]; e++) {
        const t = nav.adjTo[e];
        const zt = zOf(t);
        if (zt >= 0 && zt !== z && passable(nav, t, st)) ways.add(zt);
      }
    }
    return ways;
  };
  const r1 = (v: number) => Math.round(v * 10) / 10;
  const junctions: Junction[] = [];
  for (let j = 0; j < segs.length - 1; j++) {
    const z = segs[j].z;
    if (z < 0 || z === goalZone) continue;
    const ways = waysOut(z);
    if (j > 0) ways.delete(segs[j - 1].z);
    if (ways.size < 2) continue;
    const next = segs[j + 1].z;
    const others = [...ways].filter((w) => w !== next);
    const nextLight = cues.light.get(next) ?? 0;
    const brighter = others.length > 0 && others.every((o) => nextLight > (cues.light.get(o) ?? 0));
    const lc = colOf(nav, path[segs[j].last]);
    const at = { x: lc % W, y: (lc - (lc % W)) / W };
    const sign = (cues.signs.get(z) ?? []).some((p) => Math.max(Math.abs(p.x - at.x), Math.abs(p.y - at.y)) <= 3);
    junctions.push({
      zone: z,
      kind: z >= DOORWAY ? 'doorway' : z >= CORRIDOR ? 'corridor' : 'room',
      at,
      ways: ways.size,
      next,
      nextLight: r1(nextLight),
      otherLights: others.map((o) => r1(cues.light.get(o) ?? 0)),
      brighter,
      sign,
      marked: brighter || sign,
    });
  }
  // The longest run of new rooms in path order with no sign in them (a sign in a corridor or doorway counts towards
  // the next new room on the path).
  let pending = false;
  let run = 0;
  let signGap = 0;
  const counted = new Set<number>();
  for (const { z } of segs) {
    if (z < 0) continue;
    const here = (cues.signs.get(z)?.length ?? 0) > 0;
    if (z >= CORRIDOR) {
      if (here) pending = true;
      continue;
    }
    if (been.has(z) || counted.has(z)) continue;
    counted.add(z);
    run = here || pending ? 0 : run + 1;
    pending = false;
    signGap = Math.max(signGap, run);
  }
  return { junctions, signGap };
}

// ---------------------------------------------------------------------------------------------------------------
// One map.

const GOAL_KINDS = new Set<EvKind>(['key', 'keydoor', 'switch', 'button', 'exit']);

function measure(e: Entry, i: number): Record<string, unknown> {
  const t0 = performance.now();
  const r = generateMap(e.o);
  const row: Record<string, unknown> = {
    i,
    group: e.group,
    opts: e.o,
    genOk: r.ok,
    attempt: r.attempt,
    simplified: r.simplified ?? null,
    resolved: r.resolved,
    genMs: Math.round(performance.now() - t0),
  };
  if (!r.ok) {
    row.skipped = 'the generator did not return an ok map';
    return row;
  }
  const level = r.level;
  const f0 = level.floors[0];
  const story = { sequences: r.sequences ?? [], documents: r.documents, speakers: r.speakers ?? [], dialogues: r.dialogues ?? [] } as Story;
  const rooms = roomsOf(e.o, r);
  // Walking only (no jumps): how generated maps are designed and strictly checked (bot.ts: "a generated map is never
  // made to need a jump"). With the default settings the bot also jumps, and on some maps jumps round key doors.
  const nav = navModel(level, rooms.owner, false);
  const W = nav.W;
  const areaOf = (s: number) => (s >= 0 ? rooms.owner[colOf(nav, s)] : -1);
  const cues = cueModel(level, nav, rooms.owner);

  // Context.
  const placedKeys = level.floors.flatMap((fl) => fl.things.filter((t: Thing) => thingInfo(t.type)?.key && t.props.medium !== false));
  let keyDoors = 0;
  let switchDoors = 0;
  for (const d of nav.doors.values()) {
    if (d.remote) switchDoors++;
    else if (d.key) keyDoors++;
  }
  const areaList = [...rooms.areas.values()];
  row.context = {
    w: f0.width,
    h: f0.height,
    floors: level.floors.length,
    theme: r.resolved.theme,
    setting: r.resolved.setting,
    layout: r.resolved.layout,
    place: r.resolved.place ?? null,
    form: r.resolved.form ?? null,
    keysOnMap: placedKeys.length,
    keyColors: placedKeys.map((t) => thingInfo(t.type)!.key),
    keyDoors,
    switchDoors,
    levers: nav.leverAt.size,
    exits: nav.exitAt.size,
    teleporters: nav.tele.size,
    roomsSource: rooms.source,
    ...(rooms.note ? { roomsNote: rooms.note } : {}),
    areas: areaList.length,
    mainAreas: areaList.filter((a) => a.main).length,
    medianAreaSide: (() => {
      const sides = areaList.map((a) => Math.max(a.w, a.h)).sort((a, b) => a - b);
      return sides.length ? sides[Math.floor(sides.length / 2)] : 0;
    })(),
    summary: r.summary.line,
    allowJumpByDefault: defaultSettings('', level.id).allowJump === true,
  };

  // The omniscient bot, watched: first with the default settings (jumps allowed: reported, not the basis), then
  // walking only (the basis of every measure below), then walking only again (is it the same walk?).
  const goalName = (v: Ev) => `${v.kind}${v.color ? `:${v.color}` : ''}`;
  const bd = playBot(level, { story, difficulty: 'medium', maxSeconds: BOT_MAX });
  const evD = (box.events as Ev[]).filter((v) => GOAL_KINDS.has(v.kind));
  const t1 = performance.now();
  const b = playBot(level, { story, difficulty: 'medium', maxSeconds: BOT_MAX, jump: false });
  const botMs = Math.round(performance.now() - t1);
  const trail = box.trail.slice();
  const events = (box.events as Ev[]).slice();
  const b2 = playBot(level, { story, difficulty: 'medium', maxSeconds: BOT_MAX, jump: false });
  const repeatSame = b2.walked === b.walked && box.trail.length === trail.length && box.trail.every((p, k) => p.x === trail[k].x && p.y === trail[k].y);
  const keyDoorsOpened = (list: Ev[]) => list.filter((v) => v.kind === 'keydoor').length;
  row.botDefault = {
    finished: bd.finished,
    reason: bd.reason,
    walked: bd.walked,
    keys: bd.keys,
    jumps: bd.jumps,
    goalOrder: evD.map(goalName),
    keyDoorBypass: bd.finished && b.finished && keyDoorsOpened(evD) < keyDoorsOpened(events),
  };
  const spanOfTrail = (p: { x: number; y: number; z: number }) => {
    const s = cellSpan(nav.space, 0, p.x, p.y);
    return s >= 0 && level.floors.length === 1 ? s : spanAt(nav.space, p.x, p.y, p.z + 0.01);
  };
  const tSpans = trail.map(spanOfTrail);
  const tCols = trail.map((p) => p.y * W + p.x);
  const bt = backtrack(tCols);
  // The bot moves freely, so one change of cell can be diagonal; in 4-neighbour steps (the unit of every search
  // here and of the explorer) a diagonal change counts 2.
  let steps4 = 0;
  for (let k = 1; k < trail.length; k++) steps4 += Math.abs(trail[k].x - trail[k - 1].x) + Math.abs(trail[k].y - trail[k - 1].y);
  row.bot = {
    walkOnly: true,
    repeatSame,
    trailSteps4: steps4,
    finished: b.finished,
    reason: b.reason,
    seconds: b.seconds,
    walked: b.walked,
    explored: b.explored,
    keys: b.keys,
    doorsOpened: b.doorsOpened,
    switchesUsed: b.switchesUsed,
    jumps: b.jumps,
    detours: b.detours.length,
    ms: botMs,
    trailSteps: bt.steps,
    trailDistinct: bt.distinct,
    revisits: bt.revisits,
    longestBacktrack: bt.longest,
    backtrackShare: bt.share,
    events: events.map((v) => `${v.kind}${v.color ? `:${v.color}` : ''}@(${v.x},${v.y}) t${v.t}`),
  };
  const mainPath = b.walked;

  // Goals and the distance to each from where the bot had been.
  const goals = events.filter((v) => GOAL_KINDS.has(v.kind));
  const goalSpan = (v: Ev) => {
    if (v.kind === 'keydoor' || v.kind === 'switch' || v.kind === 'button') {
      const s = cellSpan(nav.space, v.f, v.x, v.y);
      if (s >= 0) return s;
    }
    return tSpans[v.at] ?? -1;
  };
  const legs: Record<string, unknown>[] = [];
  goals.forEach((g, k) => {
    const target = goalSpan(g);
    const upTo = k === 0 ? 0 : goals[k - 1].at;
    const sources = new Set(tSpans.slice(0, upTo + 1).filter((s) => s >= 0));
    const st: DoorState =
      k === 0
        ? { keys: new Set(), levers: new Set(), open: new Set() }
        : { keys: new Set(goals[k - 1].snap.keys), levers: new Set(goals[k - 1].snap.levers), open: new Set(goals[k - 1].snap.open) };
    const beenAreas = new Set<number>();
    for (const s of sources) if (areaOf(s) >= 0) beenAreas.add(areaOf(s));
    const res =
      target >= 0
        ? bfs(
            nav,
            sources,
            (s) => passable(nav, s, st),
            (s) => s === target,
          )
        : null;
    const leg: Record<string, unknown> = { kind: g.kind, ...(g.color ? { color: g.color } : {}), x: g.x, y: g.y, from: k === 0 ? 'start' : 'visited' };
    const ga = areaOf(target);
    const info = rooms.areas.get(ga);
    leg.area = ga;
    if (info) {
      leg.areaRole = info.role;
      leg.areaMain = info.main;
    }
    if (res && res.end >= 0) {
      const path = pathTo(res.prev, res.end);
      const onPath = new Set(path.map(areaOf).filter((a) => a >= 0));
      leg.cells = res.dist[res.end];
      const fresh = [...onPath].filter((a) => !beenAreas.has(a));
      leg.rooms = fresh.length;
      // Of those, the areas the generator did not put on the main way (side rooms).
      leg.sideRooms = fresh.filter((a) => rooms.areas.get(a)?.main === false).length;
      leg.areasOnPath = onPath.size;
      // Block 3: strict (<= 2 rooms), pass3 (<= 3), or cued (> 3, every junction marked, sign gap <= 2).
      const cue = cueLeg(nav, cues, path, st, beenAreas);
      const unmarked = cue.junctions.filter((j) => !j.marked).length;
      leg.strict = fresh.length <= 2;
      leg.pass3 = fresh.length <= 3;
      leg.passCued = fresh.length > 3 && unmarked === 0 && cue.signGap <= 2;
      leg.pass = fresh.length <= 3 || (unmarked === 0 && cue.signGap <= 2);
      leg.signGap = cue.signGap;
      leg.unmarked = unmarked;
      leg.junctions = cue.junctions;
    } else {
      leg.cells = null;
      leg.rooms = null;
      leg.unreached = true;
    }
    legs.push(leg);
  });
  const after = legs.slice(1).filter((l) => l.cells !== null);
  const afterNoExit = after.filter((l) => l.kind !== 'exit');
  const maxOf = (ls: Record<string, unknown>[], f: string) => (ls.length ? Math.max(...ls.map((l) => Number(l[f]))) : null);
  const maxNextCells = maxOf(after, 'cells');
  const maxNextRooms = maxOf(after, 'rooms');
  const maxNextCellsNoExit = maxOf(afterNoExit, 'cells');
  const maxNextRoomsNoExit = maxOf(afterNoExit, 'rooms');

  // The layout's own start-to-exit length, every door open.
  const sp =
    nav.start >= 0
      ? bfs(
          nav,
          [nav.start],
          (s) => !nav.solid[s],
          (s) => nav.exitAt.has(s),
        )
      : null;
  const directPath = sp && sp.end >= 0 ? sp.dist[sp.end] : null;

  // The explorer.
  const t2 = performance.now();
  const ex = explore(nav, R_MAIN);
  const alt = R_ALT.map((R) => explore(nav, R));
  const exMs = Math.round(performance.now() - t2);

  const size = e.o.size;
  const keysOk = placedKeys.length <= KEY_CAP[size];
  const nextGoalOk = maxNextRooms === null || maxNextRooms <= ROOMS_MAX;
  const nextGoalOkNoExit = maxNextRoomsNoExit === null || maxNextRoomsNoExit <= ROOMS_MAX;
  const backtrackOk = bt.longest <= BT_LONG && bt.share <= BT_SHARE;
  row.nav = {
    mainPath,
    botSteps: bt.steps,
    directPath,
    explorer: ex,
    explorerAlt: alt,
    exploredRatio: mainPath ? Math.round((ex.steps / mainPath) * 100) / 100 : null,
    exploredRatioVsBotSteps: bt.steps ? Math.round((ex.steps / bt.steps) * 100) / 100 : null,
    botSteps4: steps4,
    exploredRatioVsBotSteps4: steps4 ? Math.round((ex.steps / steps4) * 100) / 100 : null,
    exploredOverDirect: directPath ? Math.round((ex.steps / directPath) * 100) / 100 : null,
    maxNextSideRooms: maxOf(after, 'sideRooms'),
    goalOrder: legs.map((l) => `${l.kind}${l.color ? `:${l.color}` : ''}`),
    legs,
    maxNextCells,
    maxNextRooms,
    maxNextCellsNoExit,
    maxNextRoomsNoExit,
    fromStartCells: legs[0]?.cells ?? null,
    fromStartRooms: legs[0]?.rooms ?? null,
    explorerMs: exMs,
  };
  row.limits = {
    keyCap: KEY_CAP[size],
    keysOk,
    nextGoalOk,
    nextGoalOkNoExit,
    nextGoalJudged: after.length > 0,
    backtrackOk,
    botFinished: b.finished,
    allOk: keysOk && nextGoalOk && backtrackOk && b.finished,
  };
  // Block 3, per map: judged on the legs after the first (the exit leg included).
  const judged = after as { pass?: boolean; strict?: boolean; junctions?: Junction[] }[];
  const js = judged.flatMap((l) => l.junctions ?? []);
  row.block3 = {
    judgedLegs: judged.length,
    pass: judged.every((l) => l.pass === true),
    strictPass: judged.every((l) => l.strict === true),
    signs: cues.signCount,
    junctions: js.length,
    markedByLight: js.filter((j) => j.brighter && !j.sign).length,
    markedBySign: js.filter((j) => j.sign && !j.brighter).length,
    markedByBoth: js.filter((j) => j.sign && j.brighter).length,
    unmarked: js.filter((j) => !j.marked).length,
  };
  row.totalMs = Math.round(performance.now() - t0);
  return row;
}

describe.skipIf(!ON)('DEVQA/NAVQA: navigation of Straightforward maps (main path, explored distance, next goal)', () => {
  beforeAll(() => {
    mkdirSync(DIR, { recursive: true });
    if (process.env.DQA_NAV_APPEND !== '1') writeFileSync(OUT, '');
    // Other agents may change the code while this runs: which versions of the files that shape the result it saw.
    const files = [
      ...readdirSync('src/project/generator')
        .filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts'))
        .map((f) => `src/project/generator/${f}`),
      'src/project/playable/bot.ts',
      'src/project/playable/headless.ts',
      'src/project/space.ts',
      'src/runtime/game.ts',
      'src/runtime/player.ts',
    ];
    const mtimes = Object.fromEntries(files.map((f) => [f, statSync(f).mtime.toISOString()]));
    writeFileSync(
      OUT.replace(/\.jsonl$/, '-meta.json'),
      JSON.stringify({ started: new Date().toISOString(), slice: process.env.DQA_NAV_SLICE ?? 'all', mtimes }, null, 2),
    );
  });
  for (const { e, i } of picked) {
    it(`${e.group} #${i} ${e.o.code} ${e.o.theme} ${e.o.size} c${e.o.complexity} ${e.o.route}`, { timeout: 600_000 }, () => {
      const row = measure(e, i);
      appendFileSync(OUT, JSON.stringify(row) + '\n');
      expect(row.genOk).toBeTypeOf('boolean');
      if (STRICT && e.group === 'SF') expect((row.limits as { allOk?: boolean } | undefined)?.allOk).toBe(true);
    });
  }
});
