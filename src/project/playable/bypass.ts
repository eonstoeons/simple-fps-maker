/**
 * PROG for LVL (DQA-25): can a jumping player get round a lock?
 *
 *   jumpBypasses(level, { story })  → one entry per lock a jumping player can finish the map without
 *
 * A lock is a key colour (every door needing that key) or one switch-only door. For each lock the map is solved with
 * that lock shut for good, twice: walking only, and with the game's jumps (nav.ts, as checkPlayable does with jump on
 * and strict off). A lock the exit can be reached without by jumping, but not by walking, can be got round: it is
 * listed with the jumps that do it (where from, where to), so the generator can raise, lower or roof that spot.
 * A lock the exit can be reached without even walking is listed too (walkAround: true): it guards nothing.
 * Generated maps are judged walking only (a map is never made to need a jump); this is the other half: a jump must
 * not skip what the map is built round.
 */
import { buildSpace } from '../space';
import { thingInfo } from '../things';
import type { Story } from '../story';
import type { Difficulty, KeyColor, Level } from '../types';
import { buildNav, nodeAt, nodeCell, type Nav } from './nav';
import { buildModel, solve, type Model } from './solve';
import { inMode, type PlayableReuse, type Where } from './index';

export interface JumpBypass {
  /** The lock: every door of a key colour, or one switch-only door. */
  lock: { key: KeyColor } | { door: Where };
  /** The doors it keeps shut. */
  doors: Where[];
  /** The exit can be reached without it by walking alone: it guards nothing. */
  walkAround: boolean;
  /** Jumps that get round it (from where, to where), at most 6: each lands somewhere walking alone can't get to. */
  jumps: { from: Where; to: Where }[];
}

export interface BypassOptions {
  mode?: 'campaign' | 'coop';
  story?: Story;
  /** The difficulty whose things count (default medium). */
  difficulty?: Difficulty;
  /** The game's running speed (Game settings, Player): how far a running jump carries. Default: the default speed. */
  runSpeed?: number;
  /** What checkPlayable built for the same map in the same mode (its `reuse` option): not built again. */
  reuse?: PlayableReuse;
}

/** Locks a jumping player can get round (or that guard nothing). Empty when every lock holds, or the map can't be solved. */
export function jumpBypasses(level0: Level, opts: BypassOptions = {}): JumpBypass[] {
  const level = inMode(level0, opts.mode ?? 'campaign');
  const shared = opts.reuse?.space;
  const space = shared ?? buildSpace(level);
  const d = opts.difficulty ?? 'medium';
  const kept = opts.reuse?.navs?.[d];
  const walkNav = shared && kept && !kept.jump && kept.space === space ? kept : buildNav(level, space, d, true, false);
  const jumpNav = buildNav(level, space, d, true, true, opts.runSpeed);
  const walk = buildModel(walkNav, opts.story);
  const jump = buildModel(jumpNav, opts.story);
  const s0 = level.floors.flatMap((fl, f) => fl.things.filter((t) => t.type === 'player_start').map((t) => ({ f, t })))[0];
  if (!s0) return [];
  const start = nodeAt(walkNav, s0.f, s0.t.x, s0.t.y);
  if (start < 0) return [];
  // Locks: each key colour that has doors (and a key on the map), each switch-only door.
  const keysHere = new Set(level.floors.flatMap((fl) => fl.things.map((t) => thingInfo(t.type)?.key).filter((k): k is KeyColor => !!k)));
  const locks: { lock: JumpBypass['lock']; doors: number[] }[] = [];
  for (const k of keysHere) {
    const doors = walk.doors.flatMap((dr, i) => (dr.key === k && !dr.remote ? [i] : []));
    if (doors.length) locks.push({ lock: { key: k }, doors });
  }
  walk.doors.forEach((dr, i) => {
    if (dr.remote) locks.push({ lock: { door: { floor: dr.floor, x: dr.x, y: dr.y } }, doors: [i] });
  });
  const out: JumpBypass[] = [];
  for (const l of locks) {
    const w = solve(shut(walk, l.doors), start, 'exit');
    const j = solve(shut(jump, l.doors), start, 'exit');
    if (w.incomplete || j.incomplete || !j.finishable) continue;
    const doors = l.doors.map((i) => ({ floor: walk.doors[i].floor, x: walk.doors[i].x, y: walk.doors[i].y }));
    if (w.finishable) {
      out.push({ lock: l.lock, doors, walkAround: true, jumps: [] });
      continue;
    }
    // The jumps: a step only the jump allows, from somewhere a jumper gets to, onto somewhere a walker never does.
    const jumps: JumpBypass['jumps'] = [];
    const seen = new Set<string>();
    for (let a = 0; a < jumpNav.n && jumps.length < 6; a++) {
      if (!j.ever[a]) continue;
      const walkTo = new Set(outs(walkNav, a));
      for (const b of outs(jumpNav, a)) {
        if (walkTo.has(b) || !j.ever[b] || w.ever[b]) continue;
        const from = nodeCell(jumpNav, a);
        const to = nodeCell(jumpNav, b);
        const key = `${from.floor}:${from.x}:${from.y}>${to.x}:${to.y}`;
        if (seen.has(key)) continue;
        seen.add(key);
        jumps.push({ from, to });
        if (jumps.length >= 6) break;
      }
    }
    out.push({ lock: l.lock, doors, walkAround: false, jumps });
  }
  return out;
}

/** The model with these doors shut for good (no key, switch, button or story event opens them). */
function shut(m: Model, doors: number[]): Model {
  const set = new Set(doors);
  return { ...m, doors: m.doors.map((dr, i) => (set.has(i) ? { ...dr, remote: true, levers: [], buttons: [], openedBy: [], holdBit: -1 } : dr)) };
}

function outs(nav: Nav, a: number): number[] {
  return Array.from(nav.outTo.subarray(nav.outStart[a], nav.outStart[a + 1]));
}
