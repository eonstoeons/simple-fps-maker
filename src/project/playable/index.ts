/**
 * PROG: the one playability check ("can this map be finished?"), on the final map exactly as the game loads it.
 *
 *   checkPlayable(level, { mode, story })  → { ok, failures, warnings }   every map, every mode
 *
 * Walking: nav.ts (the game's space model and Mover, solid bodies, teleporters, each difficulty's things).
 * Progress: solve.ts (keys, levers, buttons, story events; forward and backward over every progress state).
 * Guarantees for campaign and co-op maps (owner spec Part 3.4, A–J): the map can be finished from the start (and
 * from every co-op start); no state the player can get into leaves them unable to finish (no softlocks: one-way
 * drops, doors that shut behind them, teleporters into sealed rooms); every key exists, is not in a wall and can be
 * got before its door is needed; every switch is wired and can be reached; every door opens or is clearly a secret;
 * no door opens onto an empty sealed closet; every objective can be done; the exit exists and can be reached.
 * Deathmatch, team and horde: every start is in the open and joined to every other; every item can be reached; no
 * place you can get into but not back out of; every horde entry leads into the play area.
 * Messages are plain words with where to look.
 */
import { appearsInMode } from '../multiplayer';
import { buildSpace, type Space } from '../space';
import { appearsOn, DIFFICULTIES, isFoe } from '../rules';
import { thingInfo } from '../things';
import { flagName } from '../dialogue';
import { triggerWords } from '../story-words';
import type { EventAction, Story } from '../story';
import type { Difficulty, Level, Thing } from '../types';
import { buildNav, navBodies, nodeAt, nodeCell, nodesTouching, seesFrom, type Nav, type NavBody } from './nav';
import { buildModel, deepActions, KEY_COLORS, optimisticReach, reachIn, solve, visible, type Model, type Solved } from './solve';

export type PlayMode = 'campaign' | 'coop' | 'deathmatch' | 'team' | 'horde';
export const PLAY_MODES: readonly PlayMode[] = ['campaign', 'coop', 'deathmatch', 'team', 'horde'];

export interface Where {
  floor: number;
  x: number;
  y: number;
}

export interface Finding {
  /** What kind of problem, for tests and repairs ('not-finishable', 'key-behind-own-door', 'trap'…). */
  code: string;
  message: string;
  /** Where to look. */
  at?: Where;
  /** Cells to highlight. */
  cells?: Where[];
  /** The things it is about (ids). */
  things?: string[];
  /** The difficulties it happens on (absent: all). */
  difficulties?: Difficulty[];
}

export interface PlayableResult {
  ok: boolean;
  mode: PlayMode;
  /** The exit (or the mode's goal) can be got to on every difficulty checked: false means a player would be stranded. */
  finishable: boolean;
  failures: Finding[];
  warnings: Finding[];
  /** What was checked, for reports. */
  stats: { nodes: number; states: number; keys: number; doors: number; switches: number; bodies: number; difficulties: number };
}

export interface PlayableOptions {
  mode?: PlayMode;
  story?: Story;
  /**
   * Generated maps: also fail what is only advice on a hand-made map (a door onto an empty sealed closet, a switch that
   * does nothing, an item that cannot be reached, a door nothing opens).
   */
  strict?: boolean;
  /**
   * The game lets players jump (the project's setting, on for new games): the jumps the game's own movement allows
   * count (nav.ts jumpEdges: a ledge up to 4 steps, a gap up to 3 cells). Ignored when strict (a generated map is
   * never made to need a jump; jumpBypasses in bypass.ts asks the other question, whether a jump skips a lock).
   */
  jump?: boolean;
  /** The game's running speed (Game settings, Player), for how far a running jump carries. Default: the default speed. */
  runSpeed?: number;
  /** Only these difficulties (default: every one whose things differ). */
  difficulties?: readonly Difficulty[];
  /**
   * Filled in by the check for a later check of the same map in the same mode to use (jumpBypasses' `reuse`): the space,
   * and the walking-only nav of each difficulty it checked. Pass an empty object; leave out to keep nothing.
   */
  reuse?: PlayableReuse;
  /**
   * What an earlier check of this map built (its `reuse`), for a check after only things that change no way through
   * were added, moved or removed (checkpoint pads): the space when every floor's cells and heights are the very same,
   * and each walking nav when the solid things and teleporters are the same too. Anything else is built again, and the
   * check itself always runs in full on the map given.
   */
  from?: PlayableReuse;
}

/** What one check of a map built that another check of the same map, in the same mode, can use (never edit the map in between). */
export interface PlayableReuse {
  /** The map (as checked, in its mode) they were built from. */
  level?: Level;
  space?: Space;
  /** Walking only (no jumps), with the solid things in, per difficulty. */
  navs?: Partial<Record<Difficulty, Nav>>;
}

/** Codes that fail only a generated map (strict); on a hand-made map they are warnings. */
const STRICT_ONLY = new Set([
  'needs-secret',
  'too-complex',
  'door-to-nowhere',
  'switch-does-nothing',
  'item-unreachable',
  'door-never-opens',
  'key-unreachable',
  'enemy-in-wall',
  'team-unfair',
]);

const KEY_WORD: Record<string, string> = { red: 'red', blue: 'blue', yellow: 'yellow' };

function where(nav: Nav, node: number): Where {
  return nodeCell(nav, node);
}
const at = (f: number, t: Thing): Where => ({ floor: f, x: Math.floor(t.x), y: Math.floor(t.y) });
const xy = (w: Where) => `(${w.x}, ${w.y})`;
const lowerFirst = (s: string): string => s.charAt(0).toLowerCase() + s.slice(1);
const nameOf = (t: Thing): string => {
  if (t.type === 'decoration') {
    const art = typeof t.props.art === 'string' ? t.props.art : 'object';
    return art.replace(/_/g, ' ');
  }
  return (thingInfo(t.type)?.name ?? t.type.replace(/_/g, ' ')).toLowerCase();
};

/** Which things matter to the check (so difficulties with the same ones are checked once). */
function signature(level: Level, d: Difficulty): string {
  const parts: string[] = [];
  for (const f of level.floors) for (const t of f.things) if (t.props[d] !== false) parts.push(t.id);
  return parts.join(',');
}

/**
 * The map as the game plays it in this mode: an object whose "Appears in" leaves out this mode is not there (the game
 * leaves it out too, game.ts appearsInMode). The same map when nothing is left out.
 */
export function inMode(level: Level, mode: PlayMode): Level {
  const m = mode === 'campaign' ? 'single' : mode;
  if (level.floors.every((f) => f.things.every((t) => appearsInMode(t, m)))) return level;
  return { ...level, floors: level.floors.map((f) => ({ ...f, things: f.things.filter((t) => appearsInMode(t, m)) })) };
}

/** Check one map. */
export function checkPlayable(level0: Level, opts: PlayableOptions = {}): PlayableResult {
  const mode = opts.mode ?? 'campaign';
  const level = inMode(level0, mode);
  const space = spaceFrom(opts.from, level) ?? buildSpace(level);
  if (opts.reuse) {
    opts.reuse.level = level;
    opts.reuse.space = space;
  }
  const byDiff = new Map<string, Difficulty[]>();
  for (const d of opts.difficulties ?? DIFFICULTIES) {
    const sig = signature(level, d);
    byDiff.set(sig, [...(byDiff.get(sig) ?? []), d]);
  }
  const failures: Finding[] = [];
  const warnings: Finding[] = [];
  const stats = { nodes: 0, states: 0, keys: 0, doors: 0, switches: 0, bodies: 0, difficulties: byDiff.size };
  const seen = new Map<string, Finding>();
  let finishable = true;
  for (const diffs of byDiff.values()) {
    const jumps = !!opts.jump && !opts.strict;
    const nav = (!jumps && navFrom(opts.from, level, space, diffs[0])) || buildNav(level, space, diffs[0], true, jumps, opts.runSpeed);
    if (opts.reuse && !nav.jump) for (const d of diffs) (opts.reuse.navs ??= {})[d] = nav;
    let model = buildModel(nav, opts.story);
    // 'Every enemy defeated' can happen only if every enemy that counts can be got at (else solved without it).
    let noAllKilled = false;
    if ((mode === 'campaign' || mode === 'coop') && model.events.some((e) => e.allKilled) && !allFoesReachable(level, model, opts.story)) {
      noAllKilled = true;
      model = buildModel(nav, opts.story, { noAllKilled: true });
    }
    const found =
      mode === 'campaign' || mode === 'coop' ? checkCampaign(level, space, model, mode, opts) : { ...checkVersus(level, model, mode), finishable: true };
    if (!found.finishable) finishable = false;
    // Jumping counts: a map only a jump gets through says so (advice: a player who doesn't jump is stuck there).
    if (nav.jump && found.finishable && (mode === 'campaign' || mode === 'coop')) found.list.push(...onlyWithAJump(level, space, model, noAllKilled, opts));
    stats.nodes = Math.max(stats.nodes, nav.n);
    stats.states = Math.max(stats.states, found.states);
    stats.keys = model.keys.length;
    stats.doors = model.doors.length;
    stats.switches = model.switches.length;
    stats.bodies = nav.bodies.length;
    for (const f of found.list) {
      const key = `${f.code}|${f.message}`;
      const had = seen.get(key);
      if (had) {
        if (had.difficulties) for (const d of diffs) if (!had.difficulties.includes(d)) had.difficulties.push(d);
        continue;
      }
      const item = { ...f, ...(byDiff.size > 1 ? { difficulties: [...diffs] } : {}) };
      seen.set(key, item);
      (f.warn || (!opts.strict && STRICT_ONLY.has(f.code) && !f.blocks) ? warnings : failures).push(strip(item));
    }
  }
  // A finding on every difficulty needs no list of them.
  for (const f of [...failures, ...warnings]) if (f.difficulties && f.difficulties.length === (opts.difficulties ?? DIFFICULTIES).length) delete f.difficulties;
  for (const f of [...failures, ...warnings])
    if (f.difficulties) {
      f.difficulties = DIFFICULTIES.filter((d) => f.difficulties!.includes(d));
      f.message += ` (on ${f.difficulties.join(', ')})`;
    }
  return { ok: failures.length === 0, mode, finishable, failures, warnings, stats };
}

/** warn: advice only; blocks: it is why the exit can't be reached (a failure even on a hand-made map). */
type Raw = Finding & { warn?: boolean; blocks?: boolean };

/** The earlier check's space, when the map's shape is the very same (every floor the same but for its things). */
export function spaceFrom(from: PlayableReuse | undefined, level: Level): Space | null {
  const old = from?.level;
  if (!old || !from.space || old.width !== level.width || old.height !== level.height || old.floors.length !== level.floors.length) return null;
  for (let f = 0; f < level.floors.length; f++) {
    const a = old.floors[f] as unknown as Record<string, unknown>;
    const b = level.floors[f] as unknown as Record<string, unknown>;
    const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
    for (const k of keys) if (k !== 'things' && a[k] !== b[k]) return null;
  }
  return from.space;
}

/** The earlier check's walking nav on this space, when the solid things and teleporters are the same (with this map in it). */
export function navFrom(from: PlayableReuse | undefined, level: Level, space: Space, d: Difficulty): Nav | null {
  const kept = from?.navs?.[d];
  if (!kept || kept.jump || kept.space !== space) return null;
  const bodies = navBodies(level, space, d);
  const sig = (bs: NavBody[]) => bs.map((b) => `${b.thing.id}:${b.floor}:${b.x}:${b.y}:${b.z}:${b.r}:${b.h}:${b.kind}`).join('|');
  if (sig(bodies) !== sig(kept.bodies)) return null;
  const tele = (l: Level, dd: Difficulty) =>
    l.floors
      .flatMap((fl, f) =>
        fl.things
          .filter((t) => (t.type === 'teleporter' || t.type === 'teleport_dest') && appearsOn(t, dd))
          .map((t) => `${f}:${t.id}:${t.type}:${t.x}:${t.y}:${String(t.props.to ?? '')}`),
      )
      .join('|');
  if (tele(level, d) !== tele(kept.level, kept.difficulty)) return null;
  return { ...kept, level, bodies, difficulty: d };
}

/**
 * Jumping on: the exit can be reached, but walking alone (no jumps) can't get there. Advice naming the first jump
 * needed (from where a walker gets to, onto somewhere only a jump reaches). Nothing when walking also finishes, or
 * when walking can't be solved to the end (too complex: no guess).
 */
function onlyWithAJump(level: Level, space: Space, jm: Model, noAllKilled: boolean, opts: PlayableOptions): Raw[] {
  const jumpNav = jm.nav;
  const walkNav = buildNav(level, space, jumpNav.difficulty, true, false, opts.runSpeed);
  const wm = buildModel(walkNav, opts.story, noAllKilled ? { noAllKilled: true } : undefined);
  const s0 = level.floors.flatMap((fl, f) => fl.things.filter((t) => t.type === 'player_start').map((t) => ({ f, t })))[0];
  const start = s0 ? nodeAt(walkNav, s0.f, s0.t.x, s0.t.y) : -1;
  if (start < 0) return [];
  const w = solve(wm, start, 'exit');
  if (w.finishable || w.incomplete) return [];
  const j = solve(jm, start, 'exit');
  for (let a = 0; a < jumpNav.n; a++) {
    if (!w.ever[a]) continue;
    const walks = new Set(walkNav.outTo.subarray(walkNav.outStart[a], walkNav.outStart[a + 1]));
    for (const b of jumpNav.outTo.subarray(jumpNav.outStart[a], jumpNav.outStart[a + 1])) {
      if (walks.has(b) || w.ever[b] || !j.ever[b]) continue;
      const from = nodeCell(jumpNav, a);
      return [
        {
          code: 'needs-jump',
          message: `The exit can only be reached with a jump (the first from ${xy(from)} to ${xy(nodeCell(jumpNav, b))}). A player who doesn't jump is stuck, and so is everyone if jumping is turned off in Game settings.`,
          at: from,
          warn: true,
        },
      ];
    }
  }
  return [
    {
      code: 'needs-jump',
      message: "The exit can only be reached with a jump. A player who doesn't jump is stuck, and so is everyone if jumping is turned off in Game settings.",
      warn: true,
    },
  ];
}

/**
 * Every enemy that counts towards 'every enemy defeated' (as the game counts them: foes on this difficulty, hidden
 * ones too until killed) can be got at: within shooting distance (6 cells) of somewhere the player can ever get to
 * without that event, and a hidden one only if some story event shows it.
 */
function allFoesReachable(level: Level, m: Model, story?: Story): boolean {
  return foeOutOfReach(level, m, story) === null;
}

/** The first enemy the player can never get at (sealed in, behind a wall, hidden for good), 'unsure', or null. */
function foeOutOfReach(level: Level, m: Model, story?: Story): { f: number; t: Thing } | 'unsure' | null {
  const nav = m.nav;
  const starts = level.floors.flatMap((fl, f) => fl.things.filter((t) => t.type === 'player_start').map((t) => nodeAt(nav, f, t.x, t.y)));
  if (!starts.length || starts[0] < 0) return 'unsure';
  const without = buildModel(nav, story, { noAllKilled: true });
  const s = solve(without, starts[0], 'exit');
  if (s.incomplete) return 'unsure';
  const shown = new Set((level.story?.events ?? []).flatMap((e) => deepActions(e.actions, level, story)).flatMap((a) => (a.do === 'show' ? [a.thing] : [])));
  for (let f = 0; f < level.floors.length; f++)
    for (const t of level.floors[f].things) {
      if (!isFoe(t) || t.props[nav.difficulty] === false) continue;
      if (t.props.hidden === true && !shown.has(t.id)) return { f, t };
      if (!nodesTouching(nav, f, t.x, t.y, 6, 8, 8).some((a) => s.ever[a] && seesFrom(nav, a, f, t.x, t.y))) return { f, t };
    }
  return null;
}

/** The exit is out of reach even in the best case: name the shut door at the edge (the way on is behind it). */
function surelyStuck(m: Model, best: { doors: number[] }): Raw[] {
  const dr = best.doors.map((k) => m.doors[k]).find((d) => !d.secret) ?? (best.doors.length ? m.doors[best.doors[0]] : null);
  if (!dr) return [{ code: 'no-way', message: "The exit can't be reached from the start, whatever the player does.", blocks: true }];
  const w = { floor: dr.floor, x: dr.x, y: dr.y };
  if (dr.key)
    return [
      {
        code: 'door-locked',
        message: `The ${KEY_WORD[dr.key]} door at ${xy(w)} is in the way to the exit, and the player can never get the ${KEY_WORD[dr.key]} key before it.`,
        at: w,
        blocks: true,
      },
    ];
  if (dr.remote) {
    const sw = [...dr.levers, ...dr.buttons].map((k) => m.switches[k]);
    const says = sw.length ? `its switch at ${xy(at(sw[0].floor, sw[0].thing))} can't be reached first` : 'no switch or button is linked to it';
    return [{ code: 'door-never-opens', message: `The switch-only door at ${xy(w)} is in the way to the exit, and ${says}.`, at: w, blocks: true }];
  }
  return [
    {
      code: 'no-way',
      message: `The exit can't be reached: the way on is shut at the door at ${xy(w)}, and nothing the player can reach opens it.`,
      at: w,
      blocks: true,
    },
  ];
}

/** The check could not finish its search: never approved (a generated map with this fails), never guessed. */
const tooComplex = (m: Model): Raw => ({
  code: 'too-complex',
  message: `The checker can't prove this map can be finished: it has too many switches, story events or ways through to follow${m.notes.length ? ` (${m.notes[0]})` : ''}. Play it through to be sure.`,
});
const strip = (f: Raw): Finding => {
  const { warn: _w, blocks: _b, ...rest } = f;
  return rest;
};

// ------------------------------------------------------------------ campaign and co-op

function checkCampaign(level: Level, space: Space, m: Model, mode: PlayMode, opts: PlayableOptions): { list: Raw[]; states: number; finishable: boolean } {
  const nav = m.nav;
  const out: Raw[] = [];
  const starts: { f: number; t: Thing }[] = [];
  const coop: { f: number; t: Thing }[] = [];
  level.floors.forEach((fl, f) => {
    for (const t of fl.things) {
      if (t.type === 'player_start') starts.push({ f, t });
      if (t.type === 'start_coop' && t.props[nav.difficulty] !== false) coop.push({ f, t });
    }
  });
  if (!starts.length) return { list: [{ code: 'no-start', message: 'The map has no player start.' }], states: 0, finishable: false };
  const s0 = starts[0];
  const start = nodeAt(nav, s0.f, s0.t.x, s0.t.y);
  if (start < 0)
    return {
      list: [{ code: 'start-blocked', message: `The player start at ${xy(at(s0.f, s0.t))} is inside a wall or a solid object.`, at: at(s0.f, s0.t) }],
      states: 0,
      finishable: false,
    };
  const hasGoal = m.exits.length || m.switches.some((s) => s.exit) || m.events.some((e) => e.finishes);
  if (!hasGoal) out.push({ code: 'no-exit', message: 'The map has no exit (place an Exit, or a switch that finishes the map).' });
  const solved = solve(m, start, 'exit');
  if (solved.incomplete) {
    // Too big to search in full: if even the best case never gets to the exit, it is stuck for sure (DQA-11).
    const best = hasGoal ? optimisticReach(m, start) : null;
    if (best && !best.goal) return { list: [...out, ...surelyStuck(m, best)], states: solved.reach.size, finishable: false };
    return { list: [...out, tooComplex(m)], states: solved.reach.size, finishable: false };
  }
  // What keeps the player from the exit is a failure on every map, generated or hand-made (DQA-11).
  if (hasGoal && !solved.finishable) out.push(...whyNotFinishable(level, space, m, solved).map((f) => ({ ...f, blocks: true })));
  if (solved.finishable) out.push(...hazardOnlyWay(m, start, solved));
  if (solved.finishable) out.push(...secretOnlyWay(m, start, solved));
  if (solved.finishable) out.push(...describeTraps(m, solved, 'exit'));
  // Co-op: every co-op start can finish too.
  if (mode === 'coop')
    for (const c of coop) {
      const n = nodeAt(nav, c.f, c.t.x, c.t.y);
      if (n < 0) {
        out.push({ code: 'start-blocked', message: `The co-op start at ${xy(at(c.f, c.t))} is inside a wall or a solid object.`, at: at(c.f, c.t) });
        continue;
      }
      if (!solved.good.get(solved.c0)?.[n]) {
        const s2 = solve(m, n, 'exit');
        if (!s2.finishable)
          out.push({ code: 'start-cut-off', message: `A player starting at the co-op start ${xy(at(c.f, c.t))} cannot finish the map.`, at: at(c.f, c.t) });
      }
    }
  out.push(...checkThings(level, m, solved, mode, opts));
  // Stranded: no way to the goal from the start, or from a co-op start.
  return {
    list: out,
    states: solved.reach.size,
    finishable: !!hasGoal && !!solved.finishable && !out.some((f) => f.code === 'start-cut-off' || f.code === 'start-blocked'),
  };
}

/** Why the start cannot finish: the first locked door, missing key, unreachable switch, blocking object or ledge. */
function whyNotFinishable(level: Level, space: Space, m: Model, s: Solved): Raw[] {
  const nav = m.nav;
  const ever = s.ever;
  const out: Raw[] = [];
  // Doors the player gets to but never through.
  const frontier: number[] = [];
  m.doors.forEach((dr, k) => {
    if (dr.nodes.some((a) => ever[a])) return;
    const touched = dr.nodes.some((d) => {
      for (let e = s.inn.inStart[d]; e < s.inn.inStart[d + 1]; e++) if (ever[s.inn.inFrom[e]]) return true;
      return false;
    });
    if (touched) frontier.push(k);
  });
  const doorAt = (k: number): Where => ({ floor: m.doors[k].floor, x: m.doors[k].x, y: m.doors[k].y });
  const allOpen = reachIn(m, s, s.c0, [s.start], frontier);
  for (const k of frontier) {
    const dr = m.doors[k];
    const d = doorAt(k);
    if (dr.key && !dr.remote) {
      const color = KEY_WORD[dr.key];
      const keys = m.keys.filter((x) => x.color === dr.key);
      const given = m.events.some((e) => e.gives.includes(dr.key!));
      if (!keys.length && !given) {
        out.push({ code: 'door-no-key', message: `The ${color} door at ${xy(d)} needs the ${color} key, but the map has no ${color} key.`, at: d });
        continue;
      }
      const behind = reachIn(m, s, s.c0, [s.start], [k]);
      const key = keys.find((x) => x.touch.some((a) => behind[a])) ?? keys.find((x) => x.touch.some((a) => allOpen[a])) ?? keys[0];
      const states = [...s.reach.keys()];
      const first = s.reach.get(s.c0);
      // DQA-14: say what is really wrong. A key nothing ever shows; a key the player can get but not get back from.
      if (key && key.thing.props.hidden === true && !states.some((c) => visible(m, c, key))) {
        out.push({
          code: 'key-hidden',
          message: `The ${color} key at ${xy(at(key.floor, key.thing))} is hidden and nothing that happens ever shows it, so the ${color} door at ${xy(d)} can never open.`,
          at: at(key.floor, key.thing),
          cells: [d],
          things: [key.thing.id],
        });
        continue;
      }
      if (key && first && key.touch.some((a) => first[a])) {
        out.push({
          code: 'key-unreachable',
          message: `The ${color} key at ${xy(at(key.floor, key.thing))} can be picked up, but from there there is no way back to the ${color} door at ${xy(d)}.`,
          at: at(key.floor, key.thing),
          cells: [d],
          things: [key.thing.id],
        });
        continue;
      }
      if (key && !key.touch.length) {
        out.push({
          code: 'key-in-wall',
          message: `The ${color} key at ${xy(at(key.floor, key.thing))} is inside a wall or a solid object, so the ${color} door at ${xy(d)} can never open.`,
          at: at(key.floor, key.thing),
          things: [key.thing.id],
        });
      } else if (key && key.touch.some((a) => behind[a])) {
        out.push({
          code: 'key-behind-own-door',
          message: `The ${color} key at ${xy(at(key.floor, key.thing))} is behind the ${color} door at ${xy(d)} that it opens.`,
          at: at(key.floor, key.thing),
          cells: [d],
          things: [key.thing.id],
        });
      } else if (key && key.touch.some((a) => allOpen[a])) {
        out.push({
          code: 'key-behind-locked-door',
          message: `The ${color} key at ${xy(at(key.floor, key.thing))} is behind another locked door, so the ${color} door at ${xy(d)} can never open.`,
          at: at(key.floor, key.thing),
          cells: [d],
          things: [key.thing.id],
        });
      } else if (key) {
        out.push({
          code: 'key-unreachable',
          message: `The ${color} key at ${xy(at(key.floor, key.thing))} can't be reached, so the ${color} door at ${xy(d)} can never open.`,
          at: at(key.floor, key.thing),
          cells: [d],
          things: [key.thing.id],
        });
      } else
        out.push({
          code: 'door-locked',
          message: `The ${color} door at ${xy(d)} never opens (the ${color} key is only given by a story event that never happens).`,
          at: d,
        });
      continue;
    }
    if (dr.remote || dr.closedBy.length) {
      const sws = [...dr.levers, ...dr.buttons].map((i) => m.switches[i]);
      if (!sws.length && !dr.openedBy.length) {
        out.push({ code: 'door-never-opens', message: `The door at ${xy(d)} only opens with a switch, but no switch is linked to it.`, at: d });
        continue;
      }
      const sw = sws[0];
      if (sw) {
        const behind = reachIn(m, s, s.c0, [s.start], [k]);
        const swAt = at(sw.floor, sw.thing);
        if (!sw.touch.length)
          out.push({
            code: 'switch-in-wall',
            message: `The switch for the door at ${xy(d)} (at ${xy(swAt)}) can't be pressed: it is not on a wall the player can stand by.`,
            at: swAt,
            cells: [d],
          });
        else if (sw.touch.some((a) => behind[a]))
          out.push({
            code: 'switch-behind-door',
            message: `The switch for the door at ${xy(d)} is on the other side of that door (at ${xy(swAt)}), so the door can't be opened from the way the player comes.`,
            at: swAt,
            cells: [d],
          });
        else out.push({ code: 'switch-unreachable', message: `The switch for the door at ${xy(d)} (at ${xy(swAt)}) can't be reached.`, at: swAt, cells: [d] });
      } else out.push({ code: 'door-never-opens', message: `The door at ${xy(d)} is opened only by a story event that never happens.`, at: d });
      continue;
    }
    out.push({ code: 'door-cannot-open', message: `The door at ${xy(d)} can't be opened from the side the player reaches it.`, at: d });
  }
  if (out.length) return out;
  // No door explains it: solid objects, or the shape of the map.
  const fr = freeSolve(level, space, m, s);
  if (fr?.s.finishable && nav.bodies.length) {
    const list = objectsInTheWay(m, ever, fr);
    out.push({
      code: 'blocked-by-object',
      message: list.length
        ? `${list.length === 1 ? 'A solid object blocks' : 'Solid objects block'} the way to the exit: ${list.map((b) => `the ${nameOf(b.thing)} at ${xy({ floor: b.floor, x: Math.floor(b.x), y: Math.floor(b.y) })}`).join(', ')}.`
        : 'Solid objects block the way to the exit.',
      ...(list[0] ? { at: { floor: list[0].floor, x: Math.floor(list[0].x), y: Math.floor(list[0].y) } } : {}),
      things: list.map((b) => b.thing.id),
    });
    return out;
  }
  // An exit that never shows (hidden until a story event that never happens).
  const states = [...s.reach.keys()];
  const shownExit = m.exits.some((x) => states.some((c) => visible(m, c, x))) || m.switches.some((x) => x.exit) || m.events.some((e) => e.finishes);
  if (m.exits.length && !shownExit) {
    const w = at(m.exits[0].floor, m.exits[0].thing);
    const killAll = (level.story?.events ?? []).some((e) => e.trigger.kind === 'all_killed');
    const foe = killAll ? foeOutOfReach(level, m) : null;
    if (foe && foe !== 'unsure')
      out.push({
        code: 'no-way',
        message: `The exit at ${xy(w)} only shows when every enemy is defeated, and the ${nameOf(foe.t)} at ${xy(at(foe.f, foe.t))} can never be got at.`,
        at: at(foe.f, foe.t),
        cells: [w],
        things: [foe.t.id],
      });
    else {
      // Name the story event that would show it (it never happens), in the words the Story panel uses.
      const exitId = m.exits[0].thing.id;
      const ev = (level.story?.events ?? []).find((e) => deepActions(e.actions, level).some((a) => a.do === 'show' && a.thing === exitId));
      const said = ev ? ` (the story event "${ev.name}" shows it, ${lowerFirst(triggerWords(ev.trigger, level))}, and that never happens)` : '';
      out.push({ code: 'no-way', message: `The exit at ${xy(w)} is hidden, and nothing that happens ever shows it${said}.`, at: w });
    }
    return out;
  }
  // A teleporter the player can get to that leads nowhere (its destination is gone): name it.
  const dests = new Set(level.floors.flatMap((fl) => fl.things.filter((t) => t.type === 'teleport_dest').map((t) => t.id)));
  for (let f = 0; f < level.floors.length; f++)
    for (const t of level.floors[f].things) {
      if (t.type !== 'teleporter' || t.props[nav.difficulty] === false) continue;
      if (typeof t.props.to === 'string' && dests.has(t.props.to)) continue;
      if (!nodesTouching(nav, f, t.x, t.y, 0.6, 2, 2).some((a) => ever[a])) continue;
      out.push({
        code: 'no-way',
        message: `There is no way on to the exit: the teleporter at ${xy(at(f, t))} leads nowhere (it has no destination).`,
        at: at(f, t),
      });
      return out;
    }
  // The shape of the map: the nearest edge of where the player gets to, towards an exit.
  const ex = m.exits[0];
  const target = ex ? at(ex.floor, ex.thing) : null;
  let best: { a: Where; b: Where; up: number; low: boolean } | null = null;
  let bestD = Infinity;
  for (let a = 0; a < nav.n; a++) {
    if (!ever[a]) continue;
    const sa = nav.spanOf[a];
    const c = space.column[sa];
    const x = c % space.width;
    const y = (c - x) / space.width;
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= space.width || ny >= space.height) continue;
      const nc = ny * space.width + nx;
      for (let t = space.first[nc]; t < space.first[nc] + space.count[nc]; t++) {
        if (space.top[t] - space.bottom[t] < 1) continue;
        let reached = false;
        for (let q = nav.spanFirst[t]; q < nav.spanFirst[t] + nav.spanCount[t]; q++) if (ever[q]) reached = true;
        if (reached) continue;
        const up = space.bottom[t] - space.bottom[sa];
        if (up < 0 && Number.isFinite(space.top[t]) && space.top[t] - space.bottom[t] >= 6) continue; // a drop the player could take: not the cut
        if (!Number.isFinite(space.bottom[t]) || space.flags[t] & 2) continue;
        const d = target ? Math.abs(nx - target.x) + Math.abs(ny - target.y) : 0;
        if (d < bestD) {
          bestD = d;
          const low = Math.min(space.top[sa], space.top[t]) - Math.max(space.bottom[sa], space.bottom[t]) < 6;
          best = { a: { floor: space.floorOf[sa], x, y }, b: { floor: space.floorOf[t], x: nx, y: ny }, up, low };
        }
      }
    }
  }
  const cellOf = (w: Where) => level.floors[w.floor]?.cells[w.y * level.floors[w.floor].width + w.x];
  if (best && cellOf(best.b)?.window)
    out.push({
      code: 'no-way',
      message: `There is no way on towards the exit: the only opening that way is the window at ${xy(best.b)}, and windows can't be climbed through.`,
      at: best.b,
      cells: [best.a, best.b],
    });
  else if (best && best.up > 2)
    out.push({
      code: 'ledge-too-high',
      message: `There is no way on towards the exit: the ledge at ${xy(best.b)} is ${Math.round(best.up)} steps up, and the player can climb at most ${nav.jump ? '4 with a jump' : '2'}.`,
      at: best.b,
      cells: [best.a, best.b],
    });
  else if (best && best.low)
    out.push({
      code: 'gap-too-low',
      message: `There is no way on towards the exit: the opening at ${xy(best.b)} is too low to walk through.`,
      at: best.b,
      cells: [best.a, best.b],
    });
  else
    out.push({ code: 'no-way', message: `There is no way from the start to the exit${target ? ` at ${xy(target)}` : ''}.`, ...(target ? { at: target } : {}) });
  return out;
}

/** Places the player can get into but never finish from (or never get back from), described where they begin. */
/** The same map solved with no solid objects (to tell what objects block from what the walls do). */
function freeSolve(level: Level, space: Space, m: Model, s: Solved): { nav: Nav; s: Solved } | null {
  const free = buildNav(level, space, m.nav.difficulty, false, m.nav.jump, m.nav.runSpeed);
  const sc = nodeCell(m.nav, s.start);
  const fstart = nodeAt(free, sc.floor, sc.x + 0.5, sc.y + 0.5);
  return fstart >= 0 ? { nav: free, s: solve(buildModel(free, m.story), fstart, 'exit', s.c0) } : null;
}

/**
 * The solid objects in the way: those on the edge between where the player gets to and where they would get to if
 * no object were there (in such a place, or right beside it). Most in the way first; at most three.
 */
function objectsInTheWay(m: Model, ever: Uint8Array, fr: { nav: Nav; s: Solved }): NavBody[] {
  const nav = m.nav;
  const key = (f: number, x: number, y: number) => `${f}:${x}:${y}`;
  const got = new Set<string>();
  for (let a = 0; a < nav.n; a++)
    if (ever[a]) {
      const w = nodeCell(nav, a);
      got.add(key(w.floor, w.x, w.y));
    }
  const more = new Set<string>();
  for (let a = 0; a < fr.nav.n; a++)
    if (fr.s.ever[a]) {
      const w = nodeCell(fr.nav, a);
      const k = key(w.floor, w.x, w.y);
      if (!got.has(k)) more.add(k);
    }
  const score = (b: NavBody) => {
    const x = Math.floor(b.x);
    const y = Math.floor(b.y);
    let toMore = 0;
    let toGot = got.has(key(b.floor, x, y)) ? 1 : 0;
    for (const [dx, dy] of [
      [0, 0],
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      if (more.has(key(b.floor, x + dx, y + dy))) toMore++;
      if (got.has(key(b.floor, x + dx, y + dy))) toGot++;
    }
    return toMore && toGot ? toMore + toGot : 0;
  };
  return nav.bodies
    .map((b) => ({ b, n: score(b) }))
    .filter((x) => x.n > 0)
    .sort((p, q) => q.n - p.n)
    .slice(0, 3)
    .map((x) => x.b);
}

/**
 * The only way to the exit goes through a secret door (a door made to look like the wall): the solver finds it, a
 * player may never. A failure on a generated map, advice on a hand-made one.
 */
function secretOnlyWay(m: Model, start: number, s: Solved): Raw[] {
  const nav = m.nav;
  const avoid = new Uint8Array(nav.n);
  let any = false;
  for (const dr of m.doors)
    if (dr.secret && dr.nodes.some((a) => s.ever[a]))
      for (const a of dr.nodes) {
        avoid[a] = 1;
        any = true;
      }
  if (!any || avoid[start]) return [];
  const dry = solve({ ...m, avoid }, start, 'exit', s.c0);
  if (dry.finishable || dry.incomplete) return [];
  for (let a = 0; a < nav.n; a++) {
    if (!dry.ever[a]) continue;
    for (let e = nav.outStart[a]; e < nav.outStart[a + 1]; e++) {
      const b = nav.outTo[e];
      if (!avoid[b]) continue;
      const w = nodeCell(nav, b);
      return [
        {
          code: 'needs-secret',
          message: `The only way on goes through the secret door at ${xy(w)} (it looks like the wall): players may never find it.`,
          at: w,
        },
      ];
    }
  }
  return [];
}

/** Advice: the only way to the exit crosses floor that hurts (slime, acid, lava): the player must have the health for it. */
function hazardOnlyWay(m: Model, start: number, s: Solved): Raw[] {
  const nav = m.nav;
  const avoid = new Uint8Array(nav.n);
  let any = false;
  for (let a = 0; a < nav.n; a++) {
    if (!s.ever[a]) continue;
    const w = nodeCell(nav, a);
    const fl = nav.level.floors[w.floor];
    const h = fl.cells[w.y * fl.width + w.x]?.hazard;
    if (h && h !== 'none') {
      avoid[a] = 1;
      any = true;
    }
  }
  if (!any || avoid[start]) return [];
  const dry = solve({ ...m, avoid }, start, 'exit', s.c0);
  if (dry.finishable || dry.incomplete) return [];
  // The hurting floor at the edge of where the player gets to without it.
  for (let a = 0; a < nav.n; a++) {
    if (!dry.ever[a]) continue;
    for (let e = nav.outStart[a]; e < nav.outStart[a + 1]; e++) {
      const b = nav.outTo[e];
      if (!avoid[b]) continue;
      const w = nodeCell(nav, b);
      const fl = nav.level.floors[w.floor];
      const kind = fl.cells[w.y * fl.width + w.x]?.hazard;
      return [
        {
          code: 'hazard-path',
          message: `The only way to the exit crosses ${kind} at ${xy(w)}: the player has to walk through floor that hurts.`,
          at: w,
          warn: true,
        },
      ];
    }
  }
  return [];
}

function describeTraps(m: Model, s: Solved, goal: 'exit' | 'back'): Raw[] {
  if (!s.traps.length) return [];
  const nav = m.nav;
  const out: Raw[] = [];
  // One finding per stuck place (a pit entered at several cells is one trap).
  const told = new Map<number, Uint8Array>();
  for (const [c, r] of s.reach) {
    const gd = s.good.get(c)!;
    const g = s.graphs.get(c);
    for (let a = 0; a < nav.n && out.length < 3; a++) {
      if (!r[a] || !gd[a]) continue;
      for (let e = nav.outStart[a]; e < nav.outStart[a + 1]; e++) {
        const b = nav.outTo[e];
        if (!r[b] || gd[b] || (g && g.blocked[b] && !g.gates.get(b)?.[a])) continue;
        let seen = told.get(c);
        if (!seen) told.set(c, (seen = new Uint8Array(nav.n)));
        if (seen[b]) continue;
        const wa = where(nav, a);
        const wb = where(nav, b);
        const cells = trapCells(m, s, c, b, seen);
        const drop = nav.space.bottom[nav.spanOf[a]] - nav.space.bottom[nav.spanOf[b]];
        const tele = nav.tele.some((t) => t.from === a && t.to === b);
        const end = goal === 'exit' ? 'no way back and no way to the exit' : 'no way back to the rest of the map';
        // A story event set off by walking in (it shuts the way back): one finding for its whole area, named.
        const ev = g?.sink?.[b] ? m.events.find((x) => x.forced && x.touch !== 'anywhere' && x.touch.includes(b)) : undefined;
        if (ev && ev.touch !== 'anywhere') for (const n of ev.touch) seen[n] = 1;
        const message = ev
          ? `Walking into ${xy(wb)} sets off the story event "${ev.name}", and after it there is ${end}.`
          : tele
            ? `The teleporter at ${xy(wa)} sends the player to ${xy(wb)}, where there is ${end}.`
            : drop > 2
              ? `Dropping down at ${xy(wb)} (${Math.round(drop)} steps) leaves the player stuck: there is ${end}.`
              : `Going into ${xy(wb)} leaves the player stuck: there is ${end}.`;
        out.push({ code: 'trap', message, at: wb, cells });
        break;
      }
    }
    if (out.length >= 3) break;
  }
  if (!out.length) {
    // Stuck only after doing something (a lever pulled the wrong way, a key picked up that shuts a door).
    const t = s.traps[0];
    const w = where(nav, t.node);
    out.push({
      code: 'trap',
      message: `After a switch or event the player can be stuck near ${xy(w)}, with ${goal === 'exit' ? 'no way to the exit' : 'no way back'}.`,
      at: w,
    });
  }
  return out;
}

/** The cells of the stuck place that `node` is in (up to 60, for the editor to show). */
function trapCells(m: Model, s: Solved, c: number, node: number, mark: Uint8Array): Where[] {
  const r = reachIn(m, s, c, [node]);
  const gd = s.good.get(c)!;
  const out: Where[] = [];
  const cols = new Set<number>();
  for (let a = 0; a < m.nav.n; a++) {
    if (!r[a] || gd[a]) continue;
    mark[a] = 1;
    if (out.length >= 60) continue;
    const col = m.nav.space.column[m.nav.spanOf[a]];
    if (cols.has(col)) continue;
    cols.add(col);
    out.push(where(m.nav, a));
  }
  return out;
}

/** Keys, switches, doors, objectives and items: each one real and usable. */
function checkThings(level: Level, m: Model, s: Solved, mode: PlayMode, opts: PlayableOptions): Raw[] {
  const nav = m.nav;
  const space = nav.space;
  const ever = s.ever;
  const out: Raw[] = [];
  const got = (touch: number[]) => touch.some((a) => ever[a]);
  let fr: { nav: Nav; s: Solved } | false | undefined;
  // Keys.
  for (const k of m.keys) {
    const w = at(k.floor, k.thing);
    if (!k.touch.length)
      out.push({ code: 'key-in-wall', message: `The ${k.color} key at ${xy(w)} is inside a wall or a solid object.`, at: w, things: [k.thing.id] });
    else if (!got(k.touch) && !(k.thing.props.hidden === true && !k.showBy.length))
      out.push({ code: 'key-unreachable', message: `The ${k.color} key at ${xy(w)} can't be reached.`, at: w, things: [k.thing.id] });
  }
  // Key doors with no key anywhere; switch-only doors nothing opens.
  for (const dr of m.doors) {
    const w = { floor: dr.floor, x: dr.x, y: dr.y };
    const near = dr.nodes.some((d) => {
      for (let e = s.inn.inStart[d]; e < s.inn.inStart[d + 1]; e++) if (ever[s.inn.inFrom[e]]) return true;
      return false;
    });
    if (dr.key && !dr.remote && !m.keys.some((k) => k.color === dr.key) && !m.events.some((e) => e.gives.includes(dr.key!)))
      out.push({
        code: 'door-no-key',
        message: `The ${dr.key} door at ${xy(w)} needs the ${dr.key} key, but the map has no ${dr.key} key.`,
        at: w,
        ...(near ? {} : { warn: true }),
      });
    else if (dr.remote && !dr.levers.length && !dr.buttons.length && !dr.openedBy.length)
      out.push({
        code: 'door-never-opens',
        message: `The door at ${xy(w)} only opens with a switch, but no switch is linked to it.`,
        at: w,
        ...(near ? {} : { warn: true }),
      });
  }
  // Switches.
  for (const sw of m.switches) {
    const w = at(sw.floor, sw.thing);
    const word = sw.button ? 'button' : 'switch';
    const usedByStory = (level.story?.events ?? []).some((e) => e.trigger.kind === 'use' && (!e.trigger.thing || e.trigger.thing === sw.thing.id));
    if (!sw.doors.length && !sw.lifts && !sw.exit && !usedByStory)
      out.push({
        code: 'switch-does-nothing',
        message: `The ${word} at ${xy(w)} is not linked to a door or a lift, so it does nothing.`,
        at: w,
        things: [sw.thing.id],
      });
    else if (!sw.touch.length)
      out.push({
        code: 'switch-in-wall',
        message: `The ${word} at ${xy(w)} can't be pressed: the player can't stand in front of it.`,
        at: w,
        things: [sw.thing.id],
      });
    else if (!got(sw.touch) && (sw.doors.length || sw.exit) && sw.thing.props.hidden !== true)
      out.push({
        code: 'switch-unreachable',
        message: `The ${word} at ${xy(w)} can't be reached.`,
        at: w,
        things: [sw.thing.id],
        ...(sw.exit ? {} : { warn: !opts.strict }),
      });
  }
  // Exits that can't be reached (another one can: the map can be finished, but this one is a dead marker).
  if (s.finishable)
    for (const x of m.exits)
      if (!got(x.touch) && x.thing.props.hidden !== true)
        out.push({
          code: 'exit-unreachable',
          message: `The exit at ${xy(at(x.floor, x.thing))} can't be reached (another exit can).`,
          at: at(x.floor, x.thing),
          warn: !opts.strict,
        });
  // Doors onto empty sealed closets.
  out.push(...uselessDoors(level, m, s));
  // Objectives.
  out.push(...checkObjectives(level, m, s, opts.story));
  // Items that can't be reached (advice on a hand-made map).
  level.floors.forEach((fl, f) => {
    for (const t of fl.things) {
      if (t.props[nav.difficulty] === false || t.props.hidden === true) continue;
      if (!/^(weapon_|ammo_|pickup_|power_)/.test(t.type)) continue;
      const touch = nodesTouching(nav, f, t.x, t.y, 0.55, 2, 6);
      if (got(touch)) continue;
      // Would it be reached with no solid objects? Then say which are in the way.
      fr ??= freeSolve(level, space, m, s) ?? false;
      const free = fr && nodesTouching(fr.nav, f, t.x, t.y, 0.55, 2, 6).some((a) => fr && fr.s.ever[a]);
      const by = free && fr ? objectsInTheWay(m, s.ever, fr) : [];
      out.push({
        code: 'item-unreachable',
        message: by.length
          ? `The ${nameOf(t)} at ${xy(at(f, t))} can't be reached: the ${nameOf(by[0].thing)} at ${xy({ floor: by[0].floor, x: Math.floor(by[0].x), y: Math.floor(by[0].y) })} is in the way.`
          : `The ${nameOf(t)} at ${xy(at(f, t))} can't be reached.`,
        at: at(f, t),
        things: [t.id, ...by.map((b) => b.thing.id)],
      });
    }
  });
  void mode;
  return out;
}

/** A door (not a secret one) whose far side is a sealed place with nothing in it. */
function uselessDoors(level: Level, m: Model, s: Solved): Raw[] {
  const nav = m.nav;
  const out: Raw[] = [];
  const thingNodes = new Uint8Array(nav.n);
  level.floors.forEach((fl, f) => {
    for (const t of fl.things) {
      // Anything placed there on any difficulty (a room with enemies only on hard is still a room that matters).
      if (t.type === 'decoration') continue;
      for (const a of nodesTouching(nav, f, t.x, t.y, 0.6, 3, 6)) thingNodes[a] = 1;
    }
  });
  for (const dr of m.doors) {
    if (dr.secret || !dr.nodes.some((a) => s.ever[a])) continue;
    // Everything joined to the door without going back through it (either way: walls only, both directions).
    const sides: number[][] = [];
    const mark = new Int32Array(nav.n).fill(-1);
    const doorSet = new Set(dr.nodes);
    for (const d of dr.nodes)
      for (let e = nav.outStart[d]; e < nav.outStart[d + 1]; e++) {
        const b0 = nav.outTo[e];
        if (doorSet.has(b0) || mark[b0] >= 0) continue;
        const id = sides.length;
        const comp: number[] = [];
        const stack = [b0];
        mark[b0] = id;
        // Meeting a side already walked: the two sides join some other way round (the door is on a loop), so neither is a dead end.
        let joined = false;
        while (stack.length && comp.length < 400) {
          const a = stack.pop()!;
          comp.push(a);
          const next: number[] = [];
          for (let k = nav.outStart[a]; k < nav.outStart[a + 1]; k++) next.push(nav.outTo[k]);
          for (let k = s.inn.inStart[a]; k < s.inn.inStart[a + 1]; k++) next.push(s.inn.inFrom[k]);
          for (const b of next) {
            if (mark[b] >= 0 && mark[b] !== id) joined = true;
            if (doorSet.has(b) || mark[b] >= 0 || m.doorOfNode[b] >= 0) continue;
            mark[b] = id;
            stack.push(b);
          }
        }
        sides.push(stack.length || joined ? [] : comp);
      }
    for (const comp of sides) {
      if (!comp.length || comp.length > 60) continue;
      if (comp.includes(s.start)) continue;
      // Another door, a teleporter or anything placed there makes it a place that matters.
      const otherDoor = comp.some((a) => {
        for (let k = nav.outStart[a]; k < nav.outStart[a + 1]; k++) {
          const b = nav.outTo[k];
          if (m.doorOfNode[b] >= 0 && !dr.nodes.includes(b)) return true;
        }
        return false;
      });
      if (otherDoor || comp.some((a) => thingNodes[a]) || nav.tele.some((t) => comp.includes(t.from))) continue;
      const w = { floor: dr.floor, x: dr.x, y: dr.y };
      out.push({
        code: 'door-to-nowhere',
        message: `The door at ${xy(w)} opens onto an empty sealed room with nothing in it.`,
        at: w,
        cells: comp.slice(0, 30).map((a) => where(nav, a)),
      });
      break;
    }
  }
  return out;
}

/** Where an enemy can be shot from: a little way off, with no wall between (as the kill trigger in solve.ts). */
const shootFrom = (nav: Nav, f: number, t: Thing): number[] => nodesTouching(nav, f, t.x, t.y, 3, 8, 8).filter((a) => seesFrom(nav, a, f, t.x, t.y));

function checkObjectives(level: Level, m: Model, s: Solved, story?: Story): Raw[] {
  const nav = m.nav;
  const out: Raw[] = [];
  const things = new Map<string, { f: number; t: Thing }>();
  level.floors.forEach((fl, f) => fl.things.forEach((t) => things.set(t.id, { f, t })));
  const got = (touch: number[]) => touch.some((a) => s.ever[a]);
  for (const o of level.story?.objectives ?? []) {
    if (o.optional) continue;
    const say = (why: string, w?: Where): Raw => ({
      code: 'objective-impossible',
      message: `The objective “${o.text}” can't be done: ${why}.`,
      ...(w ? { at: w } : {}),
    });
    if (o.goal === 'take' || o.goal === 'kill' || o.goal === 'reach' || o.goal === 'read') {
      const h = o.thing ? things.get(o.thing) : undefined;
      if (!h || h.t.props[nav.difficulty] === false) {
        out.push(say('the object it is about is not on the map'));
        continue;
      }
      const w = at(h.f, h.t);
      const touch =
        o.goal === 'kill'
          ? shootFrom(nav, h.f, h.t)
          : o.goal === 'reach'
            ? nodesTouching(nav, h.f, h.t.x, h.t.y, 2, 4, 8)
            : nodesTouching(nav, h.f, h.t.x, h.t.y, 1.2, 3, 6);
      if (!got(touch) && h.t.props.hidden !== true) out.push(say(`the ${nameOf(h.t)} at ${xy(w)} can't be reached`, w));
    } else if (o.goal === 'kill_all') {
      level.floors.forEach((fl, f) => {
        for (const t of fl.things) {
          if (!isFoe(t) || t.props[nav.difficulty] === false) continue;
          if (!got(shootFrom(nav, f, t))) out.push(say(`the ${nameOf(t)} at ${xy(at(f, t))} can't be reached`, at(f, t)));
        }
      });
    } else if (o.goal === 'flag') {
      // Something on the map must turn the flag on: a story event, a cutscene or a conversation.
      const people: EventAction[] = level.floors.flatMap((fl) =>
        fl.things.flatMap((t) => (typeof t.props.dialogue === 'string' ? [{ do: 'dialogue' as const, id: t.props.dialogue }] : [])),
      );
      const all: EventAction[] = [...(level.story?.events ?? []).flatMap((e) => e.actions), ...people];
      const want = o.flag ? flagName(o.flag) : '';
      if (!want || !deepActions(all, level, story).some((a) => a.do === 'flag' && a.on && flagName(a.flag) === want))
        out.push(say('nothing on the map turns on the flag it waits for'));
    } else if (o.goal === 'event') {
      if (!o.event || !(level.story?.events ?? []).some((e) => e.id === o.event)) out.push(say('the event it waits for is not on the map'));
    } else if (o.goal === 'exit') {
      if (!m.exits.length && !m.switches.some((x) => x.exit)) out.push(say('the map has no exit'));
    }
  }
  return out;
}

// ------------------------------------------------------------------ deathmatch, team and horde

const START_TYPES: Record<PlayMode, string[]> = {
  campaign: ['player_start'],
  coop: ['player_start', 'start_coop'],
  deathmatch: ['start_dm'],
  team: ['start_red', 'start_blue'],
  horde: ['player_start', 'start_dm'],
};

function checkVersus(level: Level, m: Model, mode: PlayMode): { list: Raw[]; states: number } {
  const nav = m.nav;
  const out: Raw[] = [];
  const starts: { f: number; t: Thing; n: number }[] = [];
  const entries: { f: number; t: Thing; n: number }[] = [];
  level.floors.forEach((fl, f) => {
    for (const t of fl.things) {
      if (t.props[nav.difficulty] === false) continue;
      if (START_TYPES[mode].includes(t.type)) starts.push({ f, t, n: nodeAt(nav, f, t.x, t.y) });
      if (t.type === 'horde_spawn') entries.push({ f, t, n: nodeAt(nav, f, t.x, t.y) });
    }
  });
  for (const st of starts)
    if (st.n < 0)
      out.push({ code: 'spawn-blocked', message: `The ${nameOf(st.t)} at ${xy(at(st.f, st.t))} is inside a wall or a solid object.`, at: at(st.f, st.t) });
  const open = starts.filter((x) => x.n >= 0);
  if (!open.length) {
    out.push({ code: 'no-start', message: `The map has no ${mode === 'team' ? 'team' : mode === 'horde' ? 'player' : 'deathmatch'} start in the open.` });
    return { list: out, states: 0 };
  }
  // Everyone can get everywhere the first start can, and back.
  const first = open[0];
  const s = solve(m, first.n, [first.n]);
  if (s.incomplete) return { list: [...out, tooComplex(m)], states: s.reach.size };
  for (const st of open.slice(1)) {
    const w = at(st.f, st.t);
    if (!s.ever[st.n]) out.push({ code: 'start-cut-off', message: `The ${nameOf(st.t)} at ${xy(w)} can't be reached from the other starts.`, at: w });
    else if (!s.good.get(s.c0)?.[st.n])
      out.push({ code: 'start-cut-off', message: `A player starting at the ${nameOf(st.t)} at ${xy(w)} can't get to the rest of the map.`, at: w });
  }
  out.push(...describeTraps(m, s, 'back'));
  for (const en of entries) {
    const w = at(en.f, en.t);
    if (en.n < 0) out.push({ code: 'entry-blocked', message: `The horde entry at ${xy(w)} is inside a wall or a solid object.`, at: w });
    else {
      const r = reachIn(m, s, s.c0, [en.n]);
      if (!r[first.n]) out.push({ code: 'entry-cut-off', message: `The horde entry at ${xy(w)} doesn't lead into the play area.`, at: w });
    }
  }
  level.floors.forEach((fl, f) => {
    for (const t of fl.things) {
      if (t.props[nav.difficulty] === false || t.props.hidden === true) continue;
      if (!/^(weapon_|ammo_|pickup_|power_)/.test(t.type)) continue;
      if (!nodesTouching(nav, f, t.x, t.y, 0.55, 2, 6).some((a) => s.ever[a]))
        out.push({ code: 'item-unreachable', message: `The ${nameOf(t)} at ${xy(at(f, t))} can't be reached from the starts.`, at: at(f, t), things: [t.id] });
    }
  });
  if (mode === 'team') out.push(...teamFairness(m, s, open));
  return { list: out, states: s.reach.size };
}

/** Red and blue: how far each side's starts are from the middle and from the strong items (within 20%). */
function teamFairness(m: Model, s: Solved, starts: { f: number; t: Thing; n: number }[]): Raw[] {
  const nav = m.nav;
  const dist = (from: number[]) => {
    const d = new Int32Array(nav.n).fill(-1);
    const q = [...from];
    for (const a of from) d[a] = 0;
    for (let h = 0; h < q.length; h++) {
      const a = q[h];
      for (let e = nav.outStart[a]; e < nav.outStart[a + 1]; e++) {
        const b = nav.outTo[e];
        if (d[b] >= 0) continue;
        d[b] = d[a] + 1;
        q.push(b);
      }
    }
    return d;
  };
  const red = starts.filter((x) => x.t.type === 'start_red').map((x) => x.n);
  const blue = starts.filter((x) => x.t.type === 'start_blue').map((x) => x.n);
  if (!red.length || !blue.length) return [{ code: 'team-starts', message: 'A team map needs red and blue starts.' }];
  const dr = dist(red);
  const db = dist(blue);
  const lv = nav.level;
  const mid = nodeAt(nav, 0, lv.width / 2, lv.height / 2);
  const out: Raw[] = [];
  const cmp = (what: string, a: number, b: number, w?: Where) => {
    if (a < 0 || b < 0) return;
    const hi = Math.max(a, b);
    if (hi > 8 && Math.abs(a - b) / hi > 0.2)
      out.push({
        code: 'team-unfair',
        message: `${a < b ? 'Red' : 'Blue'} team has a much shorter way to ${what} (${Math.min(a, b)} steps against ${hi}).`,
        ...(w ? { at: w } : {}),
      });
  };
  if (mid >= 0) cmp('the middle', dr[mid], db[mid]);
  // Strong items by kind: each side's nearest one of that kind (a mirrored map has one on each side).
  const kinds = new Map<string, number[]>();
  nav.level.floors.forEach((fl, f) => {
    for (const t of fl.things) {
      if (!/^(weapon_(rocket|minigun|plasma|sniper)|power_)/.test(t.type) || t.props[nav.difficulty] === false) continue;
      kinds.set(t.type, [...(kinds.get(t.type) ?? []), ...nodesTouching(nav, f, t.x, t.y, 0.55, 2, 6)]);
    }
  });
  for (const [type, touch] of kinds) {
    const near = (d: Int32Array) => touch.reduce((b, a) => (d[a] >= 0 && (b < 0 || d[a] < b) ? d[a] : b), -1);
    cmp(`the nearest ${nameOf({ type, props: {} } as unknown as Thing)}`, near(dr), near(db));
  }
  void s;
  out.push(...teamMarkers(m, dr, db, dist));
  return out;
}

/**
 * Team goals (MPH's rules): King of the Hill (mp_hill), Domination (mp_point, 2 to 5 used) and Capture the Flag
 * (flag_red, flag_blue). Errors: a marker in a wall, one a team can't walk to, a flag its carrier can't run home from,
 * one flag without the other. Advice: a side much nearer than the other (the tolerances the generator keeps to).
 */
function teamMarkers(m: Model, dr: Int32Array, db: Int32Array, dist: (from: number[]) => Int32Array): Raw[] {
  const nav = m.nav;
  const out: Raw[] = [];
  const marks = (type: string) =>
    nav.level.floors.flatMap((fl, f) =>
      fl.things
        .filter((t) => t.type === type && t.props[nav.difficulty] !== false)
        .map((t) => ({ f, t, w: at(f, t), touch: nodesTouching(nav, f, t.x, t.y, 0.5, 4, 4) })),
    );
  type Mark = ReturnType<typeof marks>[number];
  const near = (d: Int32Array, mk: Mark) => mk.touch.reduce((b, a) => (d[a] >= 0 && (b < 0 || d[a] < b) ? d[a] : b), -1);
  const name = (mk: Mark) =>
    `the ${mk.t.type === 'mp_hill' ? 'hill' : mk.t.type === 'mp_point' ? 'control point' : mk.t.type === 'flag_red' ? 'red flag' : 'blue flag'} at ${xy(mk.w)}`;
  const advice = (message: string, w: Where) => out.push({ code: 'objective-unfair', message, at: w, warn: true });
  const both = (mk: Mark): boolean => {
    if (!mk.touch.length) {
      out.push({ code: 'marker-blocked', message: `${cap(name(mk))} is inside a wall or a solid object.`, at: mk.w });
      return false;
    }
    const r = near(dr, mk);
    const b = near(db, mk);
    if (r < 0 || b < 0) {
      out.push({
        code: 'marker-unreachable',
        message: `${cap(name(mk))} can't be walked to from the ${r < 0 && b < 0 ? 'red or the blue' : r < 0 ? 'red' : 'blue'} starts.`,
        at: mk.w,
      });
      return false;
    }
    return true;
  };
  const hill = marks('mp_hill')[0];
  if (hill && both(hill)) {
    const r = near(dr, hill);
    const b = near(db, hill);
    if (Math.abs(r - b) > 2)
      advice(`${cap(name(hill))} is nearer the ${r < b ? 'red' : 'blue'} starts (${Math.min(r, b)} steps against ${Math.max(r, b)}).`, hill.w);
    if (Math.min(r, b) <= 3) advice(`${cap(name(hill))} is right by a start (${Math.min(r, b)} steps).`, hill.w);
  }
  const points = marks('mp_point');
  if (points.length === 1) advice('There is only one control point: the game needs 2 or more, so it places its own 3.', points[0].w);
  if (points.length > 5) advice(`There are ${points.length} control points: the game uses the first 5.`, points[5].w);
  const used = points.length >= 2 ? points.slice(0, 5) : [];
  const fine = used.filter(both);
  if (fine.length === used.length && used.length) {
    const r = Math.min(...used.map((p) => near(dr, p)));
    const b = Math.min(...used.map((p) => near(db, p)));
    if (Math.abs(r - b) > 3)
      advice(`The nearest control point is nearer for the ${r < b ? 'red' : 'blue'} team (${Math.min(r, b)} steps against ${Math.max(r, b)}).`, used[0].w);
    for (let i = 0; i < used.length; i++)
      for (let j = i + 1; j < used.length; j++)
        if (used[i].f === used[j].f && Math.hypot(used[i].t.x - used[j].t.x, used[i].t.y - used[j].t.y) < 5)
          advice(`${cap(name(used[i]))} and ${name(used[j])} are so close their zones overlap.`, used[j].w);
  }
  const fr = marks('flag_red')[0];
  const fb = marks('flag_blue')[0];
  if (!!fr !== !!fb) {
    const one = (fr ?? fb)!;
    out.push({
      code: 'flag-single',
      message: `${cap(name(one))} has no ${fr ? 'blue' : 'red'} flag to go with it: the game ignores it and places both flags itself.`,
      at: one.w,
    });
  } else if (fr && fb && both(fr) && both(fb)) {
    // Each carrier can run home with the enemy flag (both ways: a drop may only go one way).
    const fromBlue = dist(fb.touch);
    const fromRed = dist(fr.touch);
    if (!fr.touch.some((a) => fromBlue[a] >= 0))
      out.push({ code: 'flag-route', message: `A red player holding the blue flag can't get from ${xy(fb.w)} back to the red flag at ${xy(fr.w)}.`, at: fb.w });
    if (!fb.touch.some((a) => fromRed[a] >= 0))
      out.push({
        code: 'flag-route',
        message: `A blue player holding the red flag can't get from ${xy(fr.w)} back to the blue flag at ${xy(fb.w)}.`,
        at: fr.w,
      });
    const own = [near(dr, fr), near(db, fb)];
    if (own[0] > 6) advice(`The red flag is ${own[0]} steps from the nearest red start.`, fr.w);
    if (own[1] > 6) advice(`The blue flag is ${own[1]} steps from the nearest blue start.`, fb.w);
    const run = [near(dr, fb), near(db, fr)];
    if (Math.abs(run[0] - run[1]) > 3)
      advice(
        `The run to the enemy flag is shorter for the ${run[0] < run[1] ? 'red' : 'blue'} team (${Math.min(...run)} steps against ${Math.max(...run)}).`,
        run[0] < run[1] ? fb.w : fr.w,
      );
  }
  return out;
}
const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

export type { Nav, Model, Solved };
export { buildNav, buildModel, solve, nodeAt };
export const KEYS = KEY_COLORS;
