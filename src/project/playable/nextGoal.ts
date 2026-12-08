/**
 * PROG: what to do next, from where the player is now (for the in-game "I'm stuck" help, OLDBUG): the nearest thing
 * that keeps the map finishable (the exit if the way there is open; else the key, switch or story step that opens
 * the way), and the cells to walk there. It uses the playability solver, from the player's own state.
 *
 * Null when the player has nothing left to do here, when the map can no longer be finished from where they are, or
 * when the checker can't tell (too many switches and events): the caller then falls back to its own help.
 */
import { buildSpace } from '../space';
import type { Story } from '../story';
import type { Difficulty, Level } from '../types';
import { inMode } from './index';
import { buildNav, nodeAt, nodeCell, nodesTouching, type Nav } from './nav';
import { actionsIn, buildModel, canEnter, goalNodes, KEY_COLORS, solve, stateGraph, type Model, type Solved } from './solve';

export interface NextGoal {
  goal: { kind: 'key' | 'door' | 'switch' | 'exit' | 'objective'; floor: number; x: number; y: number; label: string };
  /** Walkable cells from the player's cell to the goal's, in order. */
  route: { floor: number; x: number; y: number }[];
}

export interface PlayerNow {
  floor: number;
  x: number;
  y: number;
  /** Key colours held. */
  keys: string[];
  /** Door cells as "floorIndex:x:y" standing open now, and ids of switches (levers) that are on. */
  opened: string[];
  difficulty?: Difficulty;
  /** Played alone (the default) or in co-op: objects whose "Appears in" leaves the mode out are not there. */
  mode?: 'campaign' | 'coop';
}

interface Cached {
  nav: Nav;
  model: Model;
  /** Solved once from the map's start: every state a player can get into, and from where each can still finish. */
  full?: Solved | null;
}
const cache = new WeakMap<Level, Map<string, Cached>>();

function modelFor(level0: Level, d: Difficulty, mode: 'campaign' | 'coop', story?: Story): Cached {
  let byD = cache.get(level0);
  if (!byD) cache.set(level0, (byD = new Map()));
  let got = byD.get(`${d}:${mode}`);
  if (!got) {
    const level = inMode(level0, mode);
    const nav = buildNav(level, buildSpace(level), d);
    got = { nav, model: buildModel(nav, story) };
    byD.set(`${d}:${mode}`, got);
  }
  return got;
}

export function nextGoal(level: Level, now: PlayerNow, story?: Story): NextGoal | null {
  const got = modelFor(level, now.difficulty ?? 'medium', now.mode ?? 'campaign', story);
  const { nav, model: m } = got;
  let node = nodeAt(nav, now.floor, now.x, now.y);
  if (node < 0) node = nodesTouching(nav, now.floor, now.x, now.y, 0.6, 3, 3)[0] ?? -1;
  if (node < 0) return null;
  // The player's state: keys held, levers they pulled, story events that opened doors they have been through.
  let c = 0;
  for (const k of now.keys) {
    const i = KEY_COLORS.indexOf(k as (typeof KEY_COLORS)[number]);
    if (i >= 0) c |= 1 << i;
  }
  const opened = new Set(now.opened);
  for (const s of m.switches) if (s.bit >= 0 && opened.has(s.thing.id)) c |= 1 << s.bit;
  // A switch-only door standing open with no lever holding it: a story event opened it.
  m.events.forEach((e) => {
    if (e.bit >= 0 && e.opens.some((k) => m.doors[k].remote && !m.doors[k].levers.some((l) => opened.has(m.switches[l].thing.id)) && opened.has(m.doors[k].id)))
      c |= 1 << e.bit;
  });
  // The map solved once from its start (asked about once a second while playing, so this is the quick way); a state
  // that solve never met (co-op, a story step it can't see) is solved again from here.
  if (got.full === undefined) {
    const st = level.floors.flatMap((fl, f) => fl.things.filter((t) => t.type === 'player_start').map((t) => nodeAt(nav, f, t.x, t.y)))[0];
    got.full = st !== undefined && st >= 0 ? solve(m, st, 'exit') : null;
  }
  const s = got.full && !got.full.incomplete && got.full.good.has(c) ? got.full : solve(m, node, 'exit', c);
  if (s.incomplete || !s.good.get(c)?.[node]) return null;
  const g = s.graphs.get(c) ?? stateGraph(m, c, s.inn);
  // Shortest walk in this state from the player to any of `targets`.
  const walk = (targets: Set<number>): number[] | null => {
    const prev = new Int32Array(nav.n).fill(-2);
    prev[node] = -1;
    const q = [node];
    for (let h = 0; h < q.length; h++) {
      const a = q[h];
      if (targets.has(a)) {
        const out: number[] = [];
        for (let k = a; k !== -1; k = prev[k]) out.push(k);
        return out.reverse();
      }
      if (a !== node && g.sink?.[a]) continue;
      for (let e = nav.outStart[a]; e < nav.outStart[a + 1]; e++) {
        const b = nav.outTo[e];
        if (prev[b] !== -2 || !canEnter(g, a, b)) continue;
        prev[b] = a;
        q.push(b);
      }
    }
    return null;
  };
  const route = (path: number[]) => {
    const out: { floor: number; x: number; y: number }[] = [];
    for (const n of path) {
      const w = nodeCell(nav, n);
      const last = out[out.length - 1];
      if (!last || last.floor !== w.floor || last.x !== w.x || last.y !== w.y) out.push(w);
    }
    return out;
  };
  const end = (path: number[]) => nodeCell(nav, path[path.length - 1]);
  // A locked or switch-only door on the way that is shut now: that door is the next goal (the player opens it).
  const doorFirst = (path: number[]): NextGoal | null => {
    for (let i = 0; i < path.length; i++) {
      const k = m.doorOfNode[path[i]];
      if (k < 0) continue;
      const d = m.doors[k];
      if ((!d.key && !d.remote) || opened.has(d.id)) continue;
      return { goal: { kind: 'door', floor: d.floor, x: d.x, y: d.y, label: d.key ? `the ${d.key} door` : 'the door' }, route: route(path.slice(0, i + 1)) };
    }
    return null;
  };
  // The exit, if it can be walked to now.
  const goal = goalNodes(m, c);
  if (goal !== 'anywhere') {
    const p = walk(new Set(goal));
    if (p) return doorFirst(p) ?? { goal: { kind: 'exit', ...end(p), label: 'the exit' }, route: route(p) };
  }
  // Else the nearest step that keeps the map finishable.
  let best: { p: number[]; kind: NextGoal['goal']['kind']; label: string } | null = null;
  for (const a of actionsIn(m, c)) {
    if (a.touch === 'anywhere') continue;
    const next = s.good.get(a.to);
    if (!next) continue;
    const p = walk(new Set(a.touch.filter((n) => next[n])));
    if (!p || (best && p.length >= best.p.length)) continue;
    if (a.kind === 'key') best = { p, kind: 'key', label: `the ${m.keys[a.index].color} key` };
    else if (a.kind === 'lever') best = { p, kind: 'switch', label: `the ${m.switches[a.index].button ? 'button' : 'switch'}` };
    else best = { p, kind: 'objective', label: m.events[a.index].name || 'the next step' };
  }
  if (!best) return null;
  return doorFirst(best.p) ?? { goal: { kind: best.kind, ...end(best.p), label: best.label }, route: route(best.p) };
}
