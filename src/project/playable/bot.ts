/**
 * PROG: the second, independent check: a bot that plays a map in the real game (headless.ts: the game's own Game class,
 * every rule its own) from the start to the exit, as a player would: it walks with the game's movement and
 * collision, picks up keys by walking onto them, opens doors and presses switches with Use, takes drops, stairs,
 * lifts and teleporters the way the game moves the player, and finishes when the game says the map is complete.
 *
 * What it knows (testing instrumentation): the map's cells and placed things, and the game's state (where it is, its
 * keys, which doors are open). It plans on its own simple grid of cells (not the playability solver's model), so where
 * the two disagree one of them is wrong. It never moves itself by hand (no teleport nudges): when the game's own
 * walking cannot follow its plan it is stuck, and says where.
 *
 * Dialogues: it reads every line (Next) and answers a question with its first answer (the next time it is asked, the
 * second). When it has no way on, it walks into the places that set off story events and talks to people, then
 * plans again.
 *
 * Honest limits: hostile enemies are left out (it plays the level, not the fights; friendly people stay, they are in
 * the way like the game makes them); health is kept topped up (floors that hurt do not end the run). Turning is set
 * directly (aim), not by mouse.
 */
import { headlessGame } from './headless';
import { angleDir, thingInfo } from '../things';
import { canTalk } from '../conversation';
import { defaultSettings } from '../defaults';
import { DEFAULT_MULTIPLAYER } from '../multiplayer';
import type { MatchSetup } from '../../runtime/match';
import type { Game } from '../../runtime/game';
import type { Story } from '../story';
import type { Cell, Difficulty, GameSettings, KeyColor, Level, Thing } from '../types';

export interface BotResult {
  finished: boolean;
  /** Plain words: how it went. */
  reason: string;
  /** Game seconds played. */
  seconds: number;
  keys: KeyColor[];
  doorsOpened: number;
  switchesUsed: number;
  /** Cells walked (each change of cell counts). */
  walked: number;
  /** Times it was moved by hand: always 0 (the bot never does). */
  nudges: 0;
  stuckAt?: { x: number; y: number };
  /** Distinct cells visited. */
  explored: number;
}

export interface BotOptions {
  story?: Story;
  settings?: GameSettings;
  difficulty?: Difficulty;
  /** Game seconds before it gives up (default 900). */
  maxSeconds?: number;
  /** Play it as a one-player offline co-op game (shared keys, co-op starts) instead of alone. */
  coop?: boolean;
}

const STEP = 0.05;
const N4 = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
] as const;

type G = Game & { player: { x: number; y: number; z: number; yaw: number } };

/** Play a single-floor campaign map from the start to the exit. */
export function playBot(level0: Level, o: BotOptions = {}): BotResult {
  // Hostile enemies out; friendly people, props and everything else as placed.
  const level: Level = {
    ...level0,
    floors: level0.floors.map((f) => ({ ...f, things: f.things.filter((t) => !thingInfo(t.type)?.enemy || canTalk(t)) })),
  };
  const settings = o.settings ?? defaultSettings('', level.id);
  const match: MatchSetup | undefined = o.coop
    ? {
        mode: 'coop',
        role: 'host',
        online: false,
        localSlot: 0,
        roster: [{ slot: 0, name: 'Bot', color: 0, team: -1, bot: false }],
        settings: { ...structuredClone(DEFAULT_MULTIPLAYER), enabled: true },
      }
    : undefined;
  const game = headlessGame(level, { story: o.story, settings, difficulty: o.difficulty ?? 'medium', ...(match ? { match } : {}) }) as G;
  const f = level.floors[0];
  const W = f.width;
  const H = f.height;
  const cellOf = (x: number, y: number): Cell | null => (x < 0 || y < 0 || x >= W || y >= H ? null : f.cells[y * W + x]);
  const d = o.difficulty ?? 'medium';
  const here = (t: Thing) => t.props[d] !== false && t.props.hidden !== true;
  const things = f.things.filter(here);
  // Cells a solid thing stands in (the bot plans round them; the game's collision has the last word).
  const solidCell = new Uint8Array(W * H);
  for (const t of things) {
    const solid = (t.type === 'decoration' && t.props.solid === true) || t.type === 'barrel' || t.type === 'computer' || t.type === 'npc' || canTalk(t);
    if (solid) solidCell[Math.floor(t.y) * W + Math.floor(t.x)] = 1;
  }
  const exits = things.filter((t) => t.type === 'exit' || ((t.type === 'switch' || t.type === 'button') && t.props.exit === true));
  const keyThings = things.filter((t) => thingInfo(t.type)?.key);
  const switches = things.filter((t) => (t.type === 'switch' || t.type === 'button') && (t.links ?? []).length);
  const used = new Set<string>();
  const res: BotResult = { finished: false, reason: '', seconds: 0, keys: [], doorsOpened: 0, switchesUsed: 0, walked: 0, nudges: 0, explored: 0 };
  const visited = new Set<number>();
  const maxT = o.maxSeconds ?? 900;
  let t = 0;
  // A dialogue that holds the game: read on, or answer (the first answer, then the next one if asked again).
  let asked = 0;
  const answer = () => {
    for (let i = 0; i < 80 && game.talk.holds; i++) {
      if (game.talk.choose(asked % 2) || game.talk.choose(0)) asked++;
      else game.talk.next();
    }
  };
  const tick = (input: Parameters<Game['simulate']>[0], s = STEP) => {
    answer();
    game.simulate(input, s);
    game.setCondition(100, 100);
    t += s;
  };
  const st = () => game.state();
  const pos = () => ({ x: game.player.x, y: game.player.y });
  const cellNow = () => ({ x: Math.floor(game.player.x), y: Math.floor(game.player.y) });
  const doorOpen = (x: number, y: number) => (st().doors.find((q) => q.x === x && q.y === y && q.floor === 0)?.open ?? 1) >= 0.95;
  const face = (x: number, y: number) => {
    game.player.yaw = Math.atan2(y - game.player.y, x - game.player.x);
  };

  // Plan: cells from here to one of `goals`, by the bot's own rules (keys it holds, doors as it can open them).
  const plan = (goals: Set<number>): number[] | null => {
    const held = new Set(st().keys);
    const from = cellNow();
    const start = from.y * W + from.x;
    const prev = new Int32Array(W * H).fill(-2);
    prev[start] = -1;
    const q = [start];
    for (let h = 0; h < q.length; h++) {
      const i = q[h];
      if (goals.has(i)) {
        const out: number[] = [];
        for (let k = i; k !== -1; k = prev[k]) out.unshift(k);
        return out;
      }
      const x = i % W;
      const y = (i - x) / W;
      const a = cellOf(x, y)!;
      for (const [dx, dy] of N4) {
        const nx = x + dx;
        const ny = y + dy;
        const j = ny * W + nx;
        const b = cellOf(nx, ny);
        if (!b || prev[j] !== -2 || b.kind !== 'floor' || b.window) continue;
        if (b.floorHeight - a.floorHeight > 2) continue;
        if (Math.min(a.ceilingHeight, b.ceilingHeight) - Math.max(a.floorHeight, b.floorHeight) < 6) continue;
        if (solidCell[j] && !goals.has(j)) continue;
        if (b.door) {
          if (b.door.remote && !doorOpen(nx, ny) && !switches.some((s) => used.has(s.id) && s.type === 'switch' && (s.links ?? []).some((l) => l.x === nx && l.y === ny))) continue;
          if (!b.door.remote && b.door.key && !held.has(b.door.key)) continue;
        }
        prev[j] = i;
        q.push(j);
      }
    }
    return null;
  };

  /** Walk to a point (map units); false when the game's walking cannot get there. */
  const walkTo = (x: number, y: number, near = 0.2): boolean => {
    let best = Infinity;
    let since = 0;
    let tries = 0;
    while (t < maxT) {
      if (st().finished) return true;
      const p = pos();
      const dist = Math.hypot(x - p.x, y - p.y);
      if (dist < near) return true;
      if (dist < best - 0.02) {
        best = dist;
        since = 0;
      } else since += STEP;
      if (since > 1.2) {
        // Wiggle: a step to each side, then try again; three times and it is stuck.
        if (++tries > 3) return false;
        face(x, y);
        tick({ strafe: tries % 2 ? 1 : -1 }, 0.25);
        since = 0;
        best = Infinity;
        continue;
      }
      face(x, y);
      tick({ forward: dist < 0.6 ? 0.4 : 1, run: dist > 1.5 });
      const c = cellNow();
      const k = c.y * W + c.x;
      if (!visited.has(k)) {
        visited.add(k);
        res.walked++;
      }
    }
    return false;
  };

  /** Follow a planned path of cells, opening doors on the way. */
  const follow = (path: number[], last?: { x: number; y: number }): 'ok' | 'stuck' | 'replan' => {
    for (let k = 1; k < path.length; k++) {
      if (st().finished) return 'ok';
      const i = path[k];
      const x = i % W;
      const y = (i - x) / W;
      const c = cellOf(x, y)!;
      if (c.door && !doorOpen(x, y)) {
        // Stand in front of it, face it, Use, wait for it to open.
        face(x + 0.5, y + 0.5);
        tick({ use: true });
        let w = 0;
        while (!doorOpen(x, y) && w < 2.5) {
          tick({});
          w += STEP;
        }
        if (!doorOpen(x, y)) return 'replan';
        res.doorsOpened++;
      }
      const end = k === path.length - 1 && last;
      if (!walkTo(end ? last.x : x + 0.5, end ? last.y : y + 0.5, end ? 0.15 : 0.3)) {
        res.stuckAt = cellNow();
        return 'stuck';
      }
      // A door shut while it got here: plan again from where it is.
      if (k % 12 === 0) return 'replan';
    }
    return 'ok';
  };

  const cells = (list: Thing[]) => new Set(list.map((q) => Math.floor(q.y) * W + Math.floor(q.x)));
  // Story spots: the places that set off an event when walked into, and people to talk to (each tried once).
  const floorId = f.id;
  const spots: { id: string; goals: Set<number>; person?: Thing }[] = [
    ...(level.story?.events ?? []).flatMap((e) => {
      const a = e.trigger.kind === 'enter' ? e.trigger.area : undefined;
      if (!a || a.floor !== floorId) return [];
      const goals = new Set<number>();
      for (let y = a.y; y < a.y + a.h; y++) for (let x = a.x; x < a.x + a.w; x++) if (cellOf(x, y)?.kind === 'floor') goals.add(y * W + x);
      return [{ id: e.id, goals }];
    }),
    ...things
      .filter((q) => canTalk(q) && typeof q.props.dialogue === 'string' && q.props.dialogue)
      .map((q) => {
        const cx = Math.floor(q.x);
        const cy = Math.floor(q.y);
        return { id: q.id, person: q, goals: new Set(N4.map(([dx, dy]) => (cy + dy) * W + cx + dx).filter((j) => cellOf(j % W, Math.floor(j / W))?.kind === 'floor')) };
      }),
  ];
  const triedSpots = new Set<string>();
  let rounds = 0;
  while (t < maxT && rounds++ < 400) {
    if (st().finished) break;
    // The exit if it can plan a way there; else the nearest key it lacks or switch it has not used.
    let path = plan(cells(exits));
    let target: Thing | null = path ? (exits.find((e) => Math.floor(e.y) * W + Math.floor(e.x) === path![path!.length - 1]) ?? null) : null;
    if (!path) {
      const held = new Set(st().keys);
      const wants = [...keyThings.filter((q) => !held.has(thingInfo(q.type)!.key!)), ...switches.filter((s) => !used.has(s.id))];
      let best: { path: number[]; t: Thing } | null = null;
      for (const w of wants) {
        const p = plan(cells([w]));
        if (p && (!best || p.length < best.path.length)) best = { path: p, t: w };
      }
      if (!best) {
        // No way on that it knows of: a story spot it has not tried yet (an event to set off, someone to talk to).
        let near: { path: number[]; spot: (typeof spots)[number] } | null = null;
        for (const sp of spots) {
          if (triedSpots.has(sp.id)) continue;
          const p = plan(sp.goals);
          if (p && (!near || p.length < near.path.length)) near = { path: p, spot: sp };
        }
        if (near) {
          triedSpots.add(near.spot.id);
          if (follow(near.path) === 'stuck') {
            res.reason = `The game's walking could not follow the way at (${res.stuckAt!.x}, ${res.stuckAt!.y}).`;
            break;
          }
          const who = near.spot.person;
          if (who) {
            face(who.x, who.y);
            tick({ use: true });
          }
          tick({}, 0.5);
          continue;
        }
        res.reason = 'It could not find a way to the exit, a key it lacks, a switch it has not used, or a story event to set off.';
        break;
      }
      path = best.path;
      target = best.t;
    }
    const out = follow(path, target ? { x: target.x, y: target.y } : undefined);
    if (out === 'stuck') {
      res.reason = `The game's walking could not follow the way at (${res.stuckAt!.x}, ${res.stuckAt!.y}).`;
      break;
    }
    if (out === 'replan' || st().finished || !target) continue;
    // At the target: a switch is pressed (facing its wall); a key was picked up by walking onto it.
    if (target.type === 'switch' || target.type === 'button') {
      const { dx, dy } = angleDir(target.angle);
      game.player.yaw = Math.atan2(dy, dx);
      tick({ use: true });
      tick({}, 0.3);
      used.add(target.id);
      res.switchesUsed++;
    } else if (thingInfo(target.type)?.key && !st().keys.includes(thingInfo(target.type)!.key!)) {
      // Not picked up where it lies: the bot cannot get it (the game's reach decides).
      res.reason = `It stood by the ${thingInfo(target.type)!.key} key at (${Math.floor(target.x)}, ${Math.floor(target.y)}) but the game did not let it pick it up.`;
      res.stuckAt = { x: Math.floor(target.x), y: Math.floor(target.y) };
      break;
    }
  }
  const s = st();
  res.finished = s.finished;
  res.seconds = Math.round(t * 10) / 10;
  res.keys = [...s.keys];
  res.explored = visited.size;
  if (res.finished) res.reason = 'Reached the exit: the map is complete.';
  else if (!res.reason) res.reason = t >= maxT ? `Ran out of time (${maxT} seconds).` : 'Gave up.';
  try {
    game.stop();
  } catch {
    // nothing to stop without a screen
  }
  return res;
}
