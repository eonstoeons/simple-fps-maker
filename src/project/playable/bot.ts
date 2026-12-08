/**
 * PROG: the second, independent check: a bot that plays a map in the real game (headless.ts: the game's own Game class,
 * every rule its own) from the start to the exit, as a player would: it walks with the game's movement and
 * collision, picks up keys by walking onto them, opens doors and presses switches and buttons with Use, takes drops,
 * stairs, walkways, lifts and teleporters the way the game moves the player, jumps when the game allows it, and
 * finishes when the game says the map is complete. Before it uses anything it lets the game settle its height (the
 * game eases the player down a step, and a door can only be used from a height it fits under).
 *
 * What it knows (testing instrumentation): the map's geometry as the game builds it (space.ts: every walkable surface
 * of every column, walkways over rooms and storeys included), the placed things, and the game's state (where it is,
 * its keys, which doors are open, which exits are out). It plans on that geometry with the game's own step rules, not
 * on the playability solver's model (nav.ts, solve.ts), so where the two disagree one of them is wrong. It never moves
 * itself by hand (no teleport nudges). When the game's walking cannot follow a step of its plan, or a door does not
 * open from where it stands, it remembers that step and plans round it; with no way left it says where it got stuck.
 *
 * Dialogues: it reads every line (Next) and answers a question with its first answer (the next time it is asked, the
 * second). When it has no way on, it walks into the places that set off story events and talks to people, then
 * plans again.
 *
 * Honest limits: hostile enemies are left out (it plays the level, not the fights; friendly people stay, they are in
 * the way like the game makes them), so "every enemy defeated" happens at once and an event for one enemy's death
 * never does; health is kept topped up (floors that hurt do not end the run). Turning is set directly (aim), not by
 * mouse.
 */
import { headlessGame } from './headless';
import { angleDir, thingInfo } from '../things';
import { canTalk } from '../conversation';
import { defaultSettings } from '../defaults';
import { DEFAULT_MULTIPLAYER } from '../multiplayer';
import { buildSpace, canStepSpans, cellSpan, columnIndex, spanAt } from '../space';
import { JUMP_HEIGHT } from '../../runtime/player';
import type { MatchSetup } from '../../runtime/match';
import type { Game } from '../../runtime/game';
import type { Story } from '../story';
import { MAX_STEP_UP, PLAYER_HEIGHT, type Difficulty, type GameSettings, type KeyColor, type Level, type Thing } from '../types';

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
  /** Steps of its plan the game did not let it take (it went round them): "(x, y) to (x, y)". */
  detours: string[];
  /** Times it jumped (up a ledge too high to step, or to get unstuck). 0 when jumping is off. */
  jumps: number;
}

export interface BotOptions {
  story?: Story;
  settings?: GameSettings;
  difficulty?: Difficulty;
  /** Game seconds before it gives up (default 900). */
  maxSeconds?: number;
  /** Play it as a one-player offline co-op game (shared keys, co-op starts) instead of alone. */
  coop?: boolean;
  /** What it decides, step by step (for tests that need to see why). */
  trace?: (line: string) => void;
  /**
   * Jump when the game allows it (the default: the map's own setting, on for new games). Off: walking only, as the
   * strict check assumes (a generated map is never made to need a jump).
   */
  jump?: boolean;
}

const STEP = 0.05;
const N4 = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
] as const;

type G = Game & { player: { x: number; y: number; z: number; yaw: number } };
/** The game's exit pads as they are now (a hidden exit is not there until something shows it). */
type Exits = { exits: { x: number; y: number; z: number }[] };

interface DoorAt {
  f: number;
  x: number;
  y: number;
  key: KeyColor | null;
  remote: boolean;
  /** Buttons linked to it (pressed on the way: it opens for a while). */
  buttons: { t: Thing; f: number }[];
  /** Levers linked to it (pulled as things to do; once pulled, the door is a way through). */
  levers: string[];
}

/** Play a campaign map from the start to the exit. */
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
  const space = buildSpace(level);
  const W = space.width;
  const d = o.difficulty ?? 'medium';
  const jump = settings.allowJump === true && o.jump !== false;
  const placed = level.floors.flatMap((fl, f) => fl.things.filter((t) => t.props[d] !== false).map((t) => ({ t, f })));
  const here = placed.filter(({ t }) => t.props.hidden !== true);
  const spanOf = (f: number, x: number, y: number) => cellSpan(space, f, Math.floor(x), Math.floor(y));
  const colXY = (c: number) => ({ x: c % W, y: (c - (c % W)) / W });
  // Spans a solid thing stands on (the bot plans round them; the game's collision has the last word).
  const solid = new Set<number>();
  for (const { t, f } of here) {
    if ((t.type === 'decoration' && t.props.solid === true) || t.type === 'barrel' || t.type === 'computer' || t.type === 'npc' || canTalk(t)) {
      const s = spanOf(f, t.x, t.y);
      if (s >= 0) solid.add(s);
    }
  }
  // Doors, by the span of their cell.
  const doors = new Map<number, DoorAt>();
  level.floors.forEach((fl, f) => {
    for (let y = 0; y < fl.height; y++)
      for (let x = 0; x < fl.width; x++) {
        const c = fl.cells[y * fl.width + x];
        if (c.kind !== 'floor' || !c.door) continue;
        const s = cellSpan(space, f, x, y);
        if (s >= 0) doors.set(s, { f, x, y, key: c.door.key ?? null, remote: !!c.door.remote, buttons: [], levers: [] });
      }
  });
  const switches = here.filter(({ t }) => (t.type === 'switch' || t.type === 'button') && (t.links ?? []).length);
  for (const sw of switches)
    for (const l of sw.t.links ?? []) {
      const dr = doors.get(cellSpan(space, sw.f, l.x, l.y));
      if (dr && sw.t.type === 'button') dr.buttons.push(sw);
      else if (dr) dr.levers.push(sw.t.id);
    }
  // Teleporters: the pad's span leads to its destination's.
  const dests = new Map(placed.filter(({ t }) => t.type === 'teleport_dest').map((q) => [q.t.id, q]));
  const teleports = new Map<number, number>();
  for (const { t, f } of here) {
    if (t.type !== 'teleporter' || typeof t.props.to !== 'string') continue;
    const to = dests.get(t.props.to);
    const a = spanOf(f, t.x, t.y);
    const b = to ? spanOf(to.f, to.t.x, to.t.y) : -1;
    if (a >= 0 && b >= 0) teleports.set(a, b);
  }
  const keyThings = here.filter(({ t }) => thingInfo(t.type)?.key);
  const exitSwitches = here.filter(({ t }) => (t.type === 'switch' || t.type === 'button') && t.props.exit === true);
  const used = new Set<string>();
  const res: BotResult = {
    finished: false,
    reason: '',
    seconds: 0,
    keys: [],
    doorsOpened: 0,
    switchesUsed: 0,
    walked: 0,
    nudges: 0,
    explored: 0,
    detours: [],
    jumps: 0,
  };
  const visited = new Set<number>();
  const maxT = o.maxSeconds ?? 900;
  let t = 0;
  // A dialogue that holds the game: read on, or answer (the first answer, then the next one if asked again).
  let asked = 0;
  const say = (line: string) => o.trace?.(`${t.toFixed(1)}s (${Math.floor(game.player.x)}, ${Math.floor(game.player.y)}, ${game.player.z.toFixed(1)}): ${line}`);
  let lineAt = 0;
  const answer = () => {
    // A line that does not hold the game goes on by itself after a moment on screen (DialogueBox's reading time).
    if (game.talk.active && !game.talk.holds && t - lineAt > 2.5) {
      game.talk.next();
      lineAt = t;
    }
    for (let i = 0; i < 80 && game.talk.holds; i++) {
      if (game.talk.choose(asked % 2) || game.talk.choose(0)) {
        say(`answered a question (answer ${asked % 2 ? 2 : 1})`);
        asked++;
      } else game.talk.next();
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
  const spanNow = () => spanAt(space, Math.floor(game.player.x), Math.floor(game.player.y), game.player.z + 0.01);
  const doorOpen = (dr: DoorAt) => (st().doors.find((q) => q.x === dr.x && q.y === dr.y && q.floor === dr.f)?.open ?? 1) >= 0.95;
  const face = (x: number, y: number) => {
    game.player.yaw = Math.atan2(y - game.player.y, x - game.player.x);
  };
  // The game eases the player's height after a step or a drop: let it settle (up to a second) before using things.
  const settle = () => {
    for (let w = 0, z = NaN; w < 1 && Math.abs(game.player.z - z) > 0.005; w += STEP) {
      z = game.player.z;
      tick({});
    }
  };
  // Use, again now and then (a press can miss while something is in the way), until `done` or `secs` run out.
  const useUntil = (done: () => boolean, secs: number) => {
    for (let w = 0; !done() && w < secs; w += STEP) tick(Math.round(w / STEP) % 10 === 0 ? { use: true } : {});
  };
  const where = (s: number) => {
    const c = colXY(space.column[s]);
    return `(${c.x}, ${c.y})`;
  };
  // Steps the game did not let it take: never planned again.
  const failed = new Set<string>();
  const edge = (a: number, b: number) => `${a}>${b}`;
  const fail = (a: number, b: number, why: string) => {
    failed.add(edge(a, b));
    res.detours.push(`${where(a)} to ${where(b)}`);
    say(`could not go from ${where(a)} to ${where(b)} (${why}): planning round it`);
  };

  /** Can it step from span a into span b of a neighbouring column? The game's step rules, and a jump when allowed. */
  const canGo = (a: number, b: number) => {
    if (canStepSpans(space, a, b)) return true;
    if (!jump) return false;
    const up = space.bottom[b] - space.bottom[a];
    return up > MAX_STEP_UP && up < JUMP_HEIGHT && Math.min(space.top[a], space.top[b]) - space.bottom[b] >= PLAYER_HEIGHT;
  };

  // Plan: spans from here to one of `goals`, by the bot's own rules (keys it holds, doors as it can open them).
  const plan = (goals: Set<number>): number[] | null => {
    const held = new Set(st().keys);
    const start = spanNow();
    if (start < 0) return null;
    const prev = new Map<number, number>([[start, -1]]);
    const q = [start];
    for (let h = 0; h < q.length; h++) {
      const a = q[h];
      if (goals.has(a)) {
        const out: number[] = [];
        for (let k = a; k !== -1; k = prev.get(k)!) out.unshift(k);
        return out;
      }
      const next: number[] = [];
      // On a teleporter pad the game moves the player at once: its destination is the only way on.
      const tp = teleports.get(a);
      if (tp !== undefined && a !== start) next.push(tp);
      else {
        const { x, y } = colXY(space.column[a]);
        for (const [dx, dy] of N4) {
          const c = columnIndex(space, x + dx, y + dy);
          if (c < 0) continue;
          for (let b = space.first[c]; b < space.first[c] + space.count[c]; b++) if (canGo(a, b)) next.push(b);
        }
      }
      for (const b of next) {
        if (prev.has(b) || failed.has(edge(a, b))) continue;
        if (solid.has(b) && !goals.has(b)) continue;
        const dr = doors.get(b);
        if (dr && !doorOpen(dr)) {
          if (dr.remote && !dr.buttons.length && !dr.levers.some((id) => used.has(id))) continue;
          if (!dr.remote && dr.key && !held.has(dr.key)) continue;
        }
        prev.set(b, a);
        q.push(b);
      }
    }
    return null;
  };

  /**
   * Walk to a point (map units); false when the game's walking cannot get there. Jumps when stalled, if allowed. A
   * teleporter on the way ends the walk (teleported: true): the caller plans again from where it came out.
   */
  let teleported = false;
  let last = pos();
  const walkTo = (x: number, y: number, near = 0.2): boolean => {
    let best = Infinity;
    let since = 0;
    let tries = 0;
    while (t < maxT) {
      if (st().finished) return true;
      const p = pos();
      if (Math.hypot(p.x - last.x, p.y - last.y) > 1.5) {
        last = p;
        teleported = true;
        return true;
      }
      last = p;
      const dist = Math.hypot(x - p.x, y - p.y);
      if (dist < near) return true;
      if (dist < best - 0.02) {
        best = dist;
        since = 0;
      } else since += STEP;
      if (since > 1.2) {
        // Wiggle (and jump, if the game allows it): a step to each side, then try again; four times and it is stuck.
        if (++tries > 4) return false;
        face(x, y);
        if (jump && tries % 2) {
          res.jumps++;
          say(`jumps towards (${Math.floor(x)}, ${Math.floor(y)})`);
          tick({ forward: 1, jump: true }, 0.4);
          say('landed after the jump');
        } else tick({ strafe: tries % 4 < 2 ? 1 : -1 }, 0.25);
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

  /** Press a button linked to a door, the nearest it can plan a way to; false if none. */
  const pressButton = (dr: DoorAt): boolean => {
    let best: { path: number[]; b: { t: Thing; f: number } } | null = null;
    for (const b of dr.buttons) {
      const s = spanOf(b.f, b.t.x, b.t.y);
      const p = s >= 0 ? plan(new Set([s])) : null;
      if (p && (!best || p.length < best.path.length)) best = { path: p, b };
    }
    if (!best) return false;
    if (follow(best.path, { x: best.b.t.x, y: best.b.t.y }, true) !== 'ok') return false;
    settle();
    const { dx, dy } = angleDir(best.b.t.angle);
    game.player.yaw = Math.atan2(dy, dx);
    useUntil(() => doorOpen(dr), 0.3);
    res.switchesUsed++;
    say(`pressed the button at (${Math.floor(best.b.t.x)}, ${Math.floor(best.b.t.y)}) for the door at (${dr.x}, ${dr.y})`);
    return true;
  };

  /** Follow a planned path of spans, opening doors, riding lifts and taking teleporters on the way. */
  const follow = (path: number[], to?: { x: number; y: number }, noButtons = false): 'ok' | 'stuck' | 'replan' => {
    // Already where the target is: still walk up to the target itself.
    if (path.length === 1 && to && !walkTo(to.x, to.y, 0.15)) {
      res.stuckAt = cellNow();
      return 'stuck';
    }
    for (let k = 1; k < path.length; k++) {
      if (st().finished) return 'ok';
      const a = path[k - 1];
      const b = path[k];
      const { x, y } = colXY(space.column[b]);
      // A teleporter: it is standing on the pad; the game moves it (or not).
      if (teleports.get(a) === b && !N4.some(([dx, dy]) => columnIndex(space, x + dx, y + dy) === space.column[a])) {
        const from = pos();
        for (let w = 0; w < 2 && Math.hypot(game.player.x - from.x, game.player.y - from.y) < 1; w += STEP) tick({});
        if (spanNow() !== b) {
          fail(a, b, 'the teleporter did not take it there');
          return 'replan';
        }
        return 'replan';
      }
      // A lift up: stand on it, press Use, wait for the top.
      if (!Number.isNaN(space.liftTop[a]) && space.bottom[b] - game.player.z > MAX_STEP_UP) {
        tick({ use: true });
        for (let w = 0; w < 15 && space.bottom[b] - game.player.z > MAX_STEP_UP; w += STEP) tick({});
      }
      const dr = doors.get(b);
      if (dr && !doorOpen(dr)) {
        if (dr.remote) {
          // Pulled its lever: it is on its way open. Else a button beside it.
          for (let w = 0; dr.levers.some((id) => used.has(id)) && !doorOpen(dr) && w < 3; w += STEP) tick({});
          if (!doorOpen(dr)) {
            if (noButtons || !dr.buttons.length || !pressButton(dr)) {
              fail(a, b, 'a switch-only door it cannot open');
              return 'replan';
            }
            return 'replan';
          }
        } else {
          // Stand in front of it (settled), face it, Use, wait for it to open.
          settle();
          face(x + 0.5, y + 0.5);
          useUntil(() => doorOpen(dr), 2.5);
          say(`opened the ${dr.key ? `${dr.key} ` : ''}door at (${dr.x}, ${dr.y})${doorOpen(dr) ? '' : ' (it did not open)'}`);
          if (!doorOpen(dr)) {
            fail(a, b, 'the door did not open from there');
            return 'replan';
          }
          res.doorsOpened++;
        }
      }
      const end = k === path.length - 1 && to;
      teleported = false;
      if (!walkTo(end ? to.x : x + 0.5, end ? to.y : y + 0.5, end ? 0.15 : 0.3)) {
        res.stuckAt = cellNow();
        fail(a, b, "the game's walking could not get there");
        return 'stuck';
      }
      if (teleported) return 'replan';
      // Somewhere other than planned (a drop, a slide): plan again from where it is (once a step has settled).
      if (spanNow() !== b && !end) {
        tick({}, 0.3);
        if (spanNow() !== b) return 'replan';
      }
      // A door shut while it got here: plan again from where it is.
      if (k % 12 === 0) return 'replan';
    }
    return 'ok';
  };

  const spansOf = (list: { t: Thing; f: number }[]) => new Set(list.map(({ t, f }) => spanOf(f, t.x, t.y)).filter((s) => s >= 0));
  // The exits out now (the game's own list: a hidden one counts once something shows it), and exit switches.
  const exitsNow = (): { t: Thing; f: number }[] => {
    const pads = (game as unknown as Exits).exits.map((e) => {
      const s = spanAt(space, Math.floor(e.x), Math.floor(e.y), e.z + 0.01);
      const f = s >= 0 ? space.floorOf[s] : 0;
      return { t: { id: `exit@${e.x},${e.y}`, type: 'exit', x: e.x, y: e.y, angle: 0, props: {} } as Thing, f };
    });
    return [...pads, ...exitSwitches];
  };
  // Story spots: the places that set off an event when walked into, and people to talk to (each tried once).
  const spots: { id: string; goals: Set<number>; person?: Thing }[] = [
    ...(level.story?.events ?? []).flatMap((e) => {
      const a = e.trigger.kind === 'enter' ? e.trigger.area : undefined;
      const f = a ? level.floors.findIndex((fl) => fl.id === a.floor) : -1;
      if (!a || f < 0) return [];
      const goals = new Set<number>();
      for (let y = a.y; y < a.y + a.h; y++)
        for (let x = a.x; x < a.x + a.w; x++) {
          const s = cellSpan(space, f, x, y);
          if (s >= 0) goals.add(s);
        }
      return [{ id: e.id, goals }];
    }),
    ...here
      .filter(({ t }) => canTalk(t) && typeof t.props.dialogue === 'string' && t.props.dialogue)
      .map(({ t, f }) => {
        const cx = Math.floor(t.x);
        const cy = Math.floor(t.y);
        const goals = new Set(N4.map(([dx, dy]) => cellSpan(space, f, cx + dx, cy + dy)).filter((s) => s >= 0));
        return { id: t.id, person: t, goals };
      }),
  ];
  const triedSpots = new Set<string>();
  let waits = 0;
  let again = false;
  let atExit = 0;
  let rounds = 0;
  // The map's first moments: events at the start (and "every enemy defeated", with the enemies left out).
  tick({}, 0.5);
  while (t < maxT && rounds++ < 600) {
    if (st().finished) break;
    // The exit if it can plan a way there; else the nearest key it lacks or switch it has not used.
    const exits = exitsNow();
    let path = plan(spansOf(exits));
    let target: Thing | null = path ? (exits.find(({ t: e, f }) => spanOf(f, e.x, e.y) === path![path!.length - 1])?.t ?? null) : null;
    if (!path) {
      const held = new Set(st().keys);
      const wants = [...keyThings.filter(({ t: k }) => !held.has(thingInfo(k.type)!.key!)), ...switches.filter(({ t: s }) => !used.has(s.id) && s.type === 'switch')];
      let best: { path: number[]; t: Thing } | null = null;
      for (const w of wants) {
        const p = plan(spansOf([w]));
        if (p && (!best || p.length < best.path.length)) best = { path: p, t: w.t };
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
          say(`no way on: trying the story spot ${near.spot.id}`);
          if (follow(near.path) === 'stuck') continue;
          const who = near.spot.person;
          if (who) {
            face(who.x, who.y);
            tick({ use: true });
          }
          tick({}, 0.5);
          continue;
        }
        say(
          `no way on and no story spot left (talking: ${game.talk.active}; doors: ${st()
            .doors.map((q) => `${q.x},${q.y}=${q.open.toFixed(2)}`)
            .join(' ')})`,
        );
        // Someone is still talking (a question may be queued behind it): listen, then plan again.
        if (game.talk.active && waits++ < 8) {
          for (let w = 0; w < 30 && game.talk.active; w += 0.25) tick({}, 0.25);
          continue;
        }
        // Once more round the story spots (events that happen every time, people who say more later), after a wait
        // (something may still be on its way: a door opening, an event on a timer).
        if (!again) {
          again = true;
          triedSpots.clear();
          for (let w = 0; w < 5; w += 0.25) tick({}, 0.25);
          continue;
        }
        const s = res.stuckAt;
        res.reason = s
          ? `The game's walking could not follow the way at (${s.x}, ${s.y}), and it found no other way to the exit, a key, a switch or a story event.`
          : 'It could not find a way to the exit, a key it lacks, a switch it has not used, or a story event to set off.';
        break;
      }
      path = best.path;
      target = best.t;
    }
    const out = follow(path, target ? { x: target.x, y: target.y } : undefined);
    say(`went for the ${target?.type ?? 'nothing'}${target ? ` at (${target.x}, ${target.y})` : ''} (${path.length} steps): ${out}`);
    if (out !== 'ok' || st().finished || !target) continue;
    if (target.type === 'exit') {
      // At the exit: give the game a moment (a step down still settling), then say so if the map did not end.
      for (let w = 0; w < 2 && !st().finished; w += STEP) tick({});
      if (!st().finished && ++atExit >= 3) {
        res.reason = `It stood at the exit at (${Math.floor(target.x)}, ${Math.floor(target.y)}) but the map did not end.`;
        res.stuckAt = { x: Math.floor(target.x), y: Math.floor(target.y) };
        break;
      }
      continue;
    }
    // At the target: a switch is pressed (facing its wall); a key was picked up by walking onto it.
    if (target.type === 'switch' || target.type === 'button') {
      settle();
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
