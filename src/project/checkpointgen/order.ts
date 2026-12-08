/**
 * CKGEN (owner checkpoint spec Block 7): the one authoritative checkpoint order. A checkpoint's number is where it
 * comes on the player's way through the map, never when or where it was placed. Everything uses this: the editor's
 * live numbering, "Renumber checkpoints by player progression", "Check checkpoint order", the generators, the
 * checker and sfm.renumberCheckpoints. The numbers are written into each checkpoint's props.order, so saves, exports
 * and the game (activation and coming back after dying) read the same numbers.
 *
 * The rule, deterministic and documented:
 *  1. The way through is PROG's solver's: from the player start to the exit, keys, locked doors, switches, story
 *     steps, stairs, lifts, drops and teleporters included; the main route is the shortest way that finishes.
 *  2. A checkpoint gets the place on that route where the player first passes it. One off the route takes the place
 *     where its branch leaves the route (the nearest route step by walking), but never before the progress needed to
 *     reach it (a checkpoint behind the red door comes after the red key is taken).
 *  3. Ties: nearer the route first, then floor, row and column (never placement order).
 *  4. More than BRANCH steps off the route: numbered as in 2, with an "on a side branch" warning; or, when it is on a
 *     second way to the exit (a loop's longer way round, not a dead end), a "longer way round" warning (CKQA).
 *  5. Unreachable from the start: numbered last, with an "unreachable" warning.
 *  6. No way through (no start, no exit, the exit cut off, or too complex to follow): the numbers are left as they
 *     are, and `why` says what needs fixing. An order is never guessed.
 * Each map numbers its own checkpoints 1..N (all floors together), starting at 1 on every map.
 */
import { checkpointsOf, storedOrder } from '../checkpoints';
import { appearsInMode, MODE_NAMES } from '../multiplayer';
import type { Level, Thing } from '../types';
import { analyse, nodeOfSpot, phaseIndex, type AnalyseOptions, type Analysis } from './analyse';

/** Walking steps off the main route past which a checkpoint is "on a side branch" (the checker's "off the main way": the same). */
export const BRANCH = 6;

export interface OrderedCheckpoint {
  id: string;
  /** Its number by the player's path. */
  n: number;
  /** Its number before (as stored). */
  was: number;
  floor: number;
  x: number;
  y: number;
  /** On the main way, on a side branch, not reachable from the start, or set not to appear in this map's mode. */
  place: 'main' | 'branch' | 'unreachable' | 'unused';
  /** Where it comes on the route (-1: unreachable). */
  routeIndex: number;
}

export interface CheckpointOrder {
  /** The way through was found and the numbers follow it. false: the numbers were left as they are (see why). */
  ok: boolean;
  /** Why the order could not be worked out, in plain words ('' when ok). */
  why: string;
  /** The map's checkpoints in their new order (when not ok: as they are). */
  order: OrderedCheckpoint[];
  /** How many numbers changed. */
  changed: number;
  /** The map with the numbers written (the same object when nothing changed). */
  level: Level;
  /** Plain warnings: side branches, unreachable checkpoints. */
  warnings: string[];
}

export interface OrderOptions extends AnalyseOptions {
  analysis?: Analysis;
}

/** Why there is no way through, in plain words for "Checkpoint order needs fixing: …". */
function noWay(level: Level, an: Analysis): string {
  const things = level.floors.flatMap((f) => f.things);
  if (!things.some((t) => t.type === 'player_start' || t.type === 'start_coop')) return 'the map has no player start.';
  if (!things.some((t) => t.type === 'exit')) return 'the map has no exit, so there is no way through to follow.';
  if (an.start < 0) return 'the player start is not on open floor.';
  if (/too complex/.test(an.why)) return 'the map has too many switches and story steps for the checker to follow every way through.';
  return 'the exit cannot be reached from the player start.';
}

/** Walking distance (any direction the nav allows) from the route to every node, and the route step it comes from. */
function fromRoute(an: Analysis): { idx: Int32Array; dist: Int32Array } {
  const nav = an.nav;
  const idx = new Int32Array(nav.n).fill(-1);
  const dist = new Int32Array(nav.n).fill(-1);
  const q: number[] = [];
  an.route.forEach((s, i) => {
    if (idx[s.node] < 0) {
      idx[s.node] = i;
      dist[s.node] = 0;
      q.push(s.node);
    }
  });
  for (let h = 0; h < q.length; h++) {
    const a = q[h];
    for (let e = nav.outStart[a]; e < nav.outStart[a + 1]; e++) {
      const b = nav.outTo[e];
      if (idx[b] >= 0) continue;
      idx[b] = idx[a];
      dist[b] = dist[a] + 1;
      q.push(b);
    }
  }
  return { idx, dist };
}

/**
 * Is a place off the route on a longer way round to the exit (a loop), not on a dead-end branch? Plain walking steps
 * (doors open, as `fromRoute` counts): from the start to it plus from it to the exit, against going there and back
 * from where it joins the route. A dead end costs the walk there and back; a way round saves much of that.
 */
function wayRound(an: Analysis): (node: number, attach: number, off: number) => boolean {
  const nav = an.nav;
  const n = nav.n;
  const walk = (from: number, back: boolean) => {
    const d = new Int32Array(n).fill(-1);
    // Walking to the exit: the edges taken backwards (drops and one-way steps count the right way round).
    let inStart: Int32Array | null = null;
    let inFrom: Int32Array | null = null;
    if (back) {
      inStart = new Int32Array(n + 1);
      for (let e = 0; e < nav.outStart[n]; e++) inStart[nav.outTo[e] + 1]++;
      for (let k = 0; k < n; k++) inStart[k + 1] += inStart[k];
      inFrom = new Int32Array(nav.outStart[n]);
      const fill = inStart.slice(0, n);
      for (let a = 0; a < n; a++) for (let e = nav.outStart[a]; e < nav.outStart[a + 1]; e++) inFrom[fill[nav.outTo[e]]++] = a;
    }
    d[from] = 0;
    const q = [from];
    for (let h = 0; h < q.length; h++) {
      const a = q[h];
      const lo = back ? inStart![a] : nav.outStart[a];
      const hi = back ? inStart![a + 1] : nav.outStart[a + 1];
      for (let e = lo; e < hi; e++) {
        const b = back ? inFrom![e] : nav.outTo[e];
        if (d[b] >= 0) continue;
        d[b] = d[a] + 1;
        q.push(b);
      }
    }
    return d;
  };
  let got: { s: Int32Array; e: Int32Array } | null = null;
  return (node, attach, off) => {
    got ??= { s: walk(an.route[0].node, false), e: walk(an.route[an.route.length - 1].node, true) };
    const { s, e } = got;
    if (s[node] < 0 || e[node] < 0 || s[attach] < 0 || e[attach] < 0) return false;
    return s[node] + e[node] < s[attach] + e[attach] + 2 * off - 2 * BRANCH;
  };
}

/**
 * The checkpoints of a map in the order the player reaches them, numbered 1..N, and the map with those numbers
 * written into props.order (positions, ids and everything else stay). See the rule at the top of this file.
 */
export function checkpointOrder(level: Level, o: OrderOptions = {}): CheckpointOrder {
  const list = checkpointsOf(level);
  const keep = (why: string, warnings: string[] = []): CheckpointOrder => ({
    ok: false,
    why,
    order: list.map((c) => ({
      id: c.thing.id,
      n: c.n,
      was: storedOrder(c.thing),
      floor: c.floor,
      x: Math.floor(c.thing.x),
      y: Math.floor(c.thing.y),
      place: 'main',
      routeIndex: -1,
    })),
    changed: 0,
    level,
    warnings,
  });
  if (!list.length) return { ok: true, why: '', order: [], changed: 0, level, warnings: [] };
  const an = o.analysis ?? analyse(level, o);
  if (!an.ok) return keep(noWay(level, an));
  const { idx, dist } = fromRoute(an);
  const rows = list.map((c) => {
    const x = Math.floor(c.thing.x);
    const y = Math.floor(c.thing.y);
    const node = nodeOfSpot(an.nav, c.floor, x, y);
    // Set by "Appears in" not to be on this map in its mode: never used here, so numbered last (CKP-27).
    const used = appearsInMode(c.thing, an.mode === 'coop' ? 'coop' : 'single');
    const reach = used && node >= 0 && !!an.reached[node] && idx[node] >= 0;
    const at = reach ? Math.max(idx[node], phaseIndex(an, an.need[node])) : -1;
    const place: OrderedCheckpoint['place'] = !used ? 'unused' : !reach ? 'unreachable' : dist[node] > BRANCH ? 'branch' : 'main';
    return { c, x, y, at, d: reach ? dist[node] : 0, place };
  });
  rows.sort(
    (a, b) =>
      (a.at < 0 ? 1 : 0) - (b.at < 0 ? 1 : 0) ||
      a.at - b.at ||
      a.d - b.d ||
      (a.at < 0 ? a.c.n - b.c.n : 0) ||
      a.c.floor - b.c.floor ||
      a.y - b.y ||
      a.x - b.x ||
      (a.c.thing.id < b.c.thing.id ? -1 : a.c.thing.id > b.c.thing.id ? 1 : 0),
  );
  const want = new Map<Thing, number>();
  const order: OrderedCheckpoint[] = rows.map((r, k) => {
    const was = storedOrder(r.c.thing);
    if (was !== k + 1) want.set(r.c.thing, k + 1);
    return { id: r.c.thing.id, n: k + 1, was, floor: r.c.floor, x: r.x, y: r.y, place: r.place, routeIndex: r.at };
  });
  const flr = (f: number) => (level.floors.length > 1 ? ` (${level.floors[f]?.name || `floor ${f + 1}`})` : '');
  const warnings: string[] = [];
  const round = wayRound(an);
  for (const r of order) {
    if (r.place === 'branch') {
      const node = nodeOfSpot(an.nav, r.floor, r.x, r.y);
      // A loop's longer way round is a way to the exit too, not a branch off it (CKQA).
      warnings.push(
        node >= 0 && r.routeIndex >= 0 && round(node, an.route[idx[node]].node, dist[node])
          ? `Checkpoint ${r.n}${flr(r.floor)} at (${r.x}, ${r.y}) is on the longer way round to the exit, and the numbers follow the shorter way: it is numbered by the nearest point on the shorter way.`
          : `Checkpoint ${r.n}${flr(r.floor)} at (${r.x}, ${r.y}) is on a side branch, off the way to the exit: it is numbered where its branch leaves the way through.`,
      );
    }
    if (r.place === 'unreachable')
      warnings.push(`Checkpoint ${r.n}${flr(r.floor)} at (${r.x}, ${r.y}) cannot be reached from the player start, so it is numbered last.`);
    if (r.place === 'unused')
      warnings.push(
        `Checkpoint ${r.n}${flr(r.floor)} at (${r.x}, ${r.y}) is set to appear only in other modes ("Appears in"), so it is never used on this ${an.mode === 'coop' ? MODE_NAMES.coop : 'Campaign'} map: it is numbered last.`,
      );
  }
  warnings.push(...ambiguities(an, order));
  const out: Level = !want.size
    ? level
    : {
        ...level,
        floors: level.floors.map((f) =>
          f.things.some((t) => want.has(t))
            ? { ...f, things: f.things.map((t) => (want.has(t) ? { ...t, props: { ...t.props, order: want.get(t)! } } : t)) }
            : f,
        ),
      };
  return { ok: true, why: '', order, changed: want.size, level: out, warnings };
}

/** A stretch of the main route where two or more steps of progress can be done in either order (route indices from..to]. */
export interface EitherOrder {
  from: number;
  to: number;
  /** The steps, in plain words ("the blue key"). */
  what: string[];
}

/**
 * Rule 7 (reported, not guessed): steps of progress the main route takes one after the other (keys, switches, story
 * steps) that could be done in either order: the next can be reached before the one before it is done. From the step
 * before them up to the last of them, a player who goes the other way meets checkpoints in another order; in Normal
 * Checkpoints a lower number met after a higher one does nothing, so dying could lose the progress in between. The
 * placer puts no checkpoint in such a stretch (one goes after it); on a hand-made map the checker says so (coordinator
 * ruling 2026-12-08). Overlapping stretches are joined.
 */
export function eitherOrderSections(an: Analysis): EitherOrder[] {
  if (!an.ok) return [];
  const route = an.route;
  const gains: number[] = [];
  for (let i = 1; i < route.length; i++) if ((route[i].state & an.monoMask & ~route[i - 1].state) !== 0) gains.push(i);
  const what = (i: number) => {
    const m = an.milestones.find((x) => Math.abs(x.index - i) <= 1 && (x.kind === 'key' || x.kind === 'lever' || x.kind === 'event'));
    return m?.label ?? 'a step of progress';
  };
  const out: EitherOrder[] = [];
  for (let k = 0; k + 1 < gains.length; k++) {
    const g1 = gains[k];
    const g2 = gains[k + 1];
    if (!an.solved.reach.get(route[g1 - 1].state)?.[route[g2].node]) continue;
    const from = k > 0 ? gains[k - 1] : 0;
    const last = out[out.length - 1];
    if (last && from < last.to) {
      last.to = g2;
      if (!last.what.includes(what(g2))) last.what.push(what(g2));
    } else out.push({ from, to: g2, what: [...new Set([what(g1), what(g2)])] });
  }
  return out;
}

const words = (list: (string | number)[]) => (list.length < 2 ? String(list[0] ?? '') : `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}`);

/** The either-order stretches with two or more checkpoints in them, in plain words (the owner's text). */
function ambiguities(an: Analysis, order: OrderedCheckpoint[]): string[] {
  const out: string[] = [];
  for (const s of eitherOrderSections(an)) {
    const met = order.filter((r) => r.routeIndex > s.from && r.routeIndex <= s.to && (r.place === 'main' || r.place === 'branch'));
    if (met.length < 2) continue;
    out.push(
      `These checkpoints can be reached in either order: ${words(met.map((r) => r.n))} (${words(s.what)} can be done in either order). A player who goes the other way can lose progress on death. Put one checkpoint after ${s.what.length > 2 ? 'all of them' : 'both'}.`,
    );
  }
  return out;
}
