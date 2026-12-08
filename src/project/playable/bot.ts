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
  /**
   * Checkpoint numbers in the order it first stepped on their pads (the game's reach, on the pad's own floor): the
   * actual encounter order (spec 3.5). A lower number stepped on after a higher one is listed too (the game does not
   * save it then: checkpointSaved), so a checkpoint met out of order shows.
   */
  checkpointOrder: number[];
  /** The highest checkpoint the game had saved at the end (its own record). */
  checkpointSaved: number;
  /**
   * Checkpoint numbers in the order the GAME took them (its own record changing: its reach, 1.5 cells with a clear
   * line, and only a higher number than the one it has). The authority on which pads a player gets; checkpointOrder is
   * the bot's own stepping-on record (0.6 of a cell), kept as it was.
   */
  checkpointsTaken: number[];
  /** The death test (BotOptions.deaths): one entry per death on purpose, and what came back. */
  respawns: RespawnCheck[];
}

/** One death on purpose after a checkpoint, the game's own respawn, and what was checked. */
export interface RespawnCheck {
  /** The checkpoint's number and where its pad is. */
  n: number;
  pad: { floor: number; x: number; y: number };
  /** The moment the game saved it: where the bot was, keys held, switch-only doors open. */
  lit: { t: number; x: number; y: number; keys: string[]; doors: string[] };
  /** Just before it died (a second or so later). */
  died: { t: number; x: number; y: number; keys: string[]; doors: string[] };
  /** After the respawn (null: the game did not bring it back). */
  back: { x: number; y: number; z: number; facing: number; keys: string[]; doors: string[]; health: number; ammo: number; moved: boolean } | null;
  /** What was wrong, in plain words (empty: as it should be). */
  problems: string[];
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
  /**
   * The checkpoint death test (owner checkpoint spec 11.4 and block 4 part 7). A second or so after the game saves each
   * new checkpoint, the bot dies on purpose (the game's own damage, Game.damage) and comes back the game's own way:
   * alone, Game.backToCheckpoint (what the death screen's "Back to checkpoint" button calls); in co-op, the game's
   * own respawn after its wait. It checks where it came back, facing which way, with which keys and switch-only doors
   * open (as at the checkpoint with Normal Checkpoints; as at the death with Persistent World Respawn and in co-op),
   * that it can move, and with 'starved' that the respawn safeguard gave it enough; then it plays on to the exit.
   * 'starved': the whole run at 25 health with no armor and every weapon emptied. Hostile enemies are left out (as in
   * every bot run), so nothing else hurts it and ammo is never needed to get on.
   */
  deaths?: 'normal' | 'starved';
  /** The death test: seconds after the game saves a checkpoint before the bot dies (default 1). */
  dieAfter?: number;
}

const STEP = 0.05;
const N4 = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
] as const;

type G = Game & { player: { x: number; y: number; z: number; yaw: number; onGround: boolean } };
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
    checkpointOrder: [],
    checkpointSaved: 0,
    checkpointsTaken: [],
    respawns: [],
  };
  const visited = new Set<number>();
  const maxT = o.maxSeconds ?? 900;
  let t = 0;
  // A dialogue that holds the game: read on, or answer (the first answer, then the next one if asked again).
  let asked = 0;
  const say = (line: string) =>
    o.trace?.(`${t.toFixed(1)}s (${Math.floor(game.player.x)}, ${Math.floor(game.player.y)}, ${game.player.z.toFixed(1)}): ${line}`);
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
  const starved = o.deaths === 'starved';
  const tick = (input: Parameters<Game['simulate']>[0], s = STEP) => {
    answer();
    game.simulate(input, s);
    game.setCondition(starved ? 25 : 100, starved ? 0 : 100);
    t += s;
    watchCheckpoints();
  };
  const st = () => game.state();
  // Checkpoints: the order it steps on their pads (the game's reach: 0.6 of a cell from the middle), and the game's
  // own record of the one saved (the highest reached).
  const pads = game.state().checkpoints;
  const cpNow = () => (game as unknown as { checkpoint: { n: number } | null }).checkpoint?.n ?? 0;
  const persistent = !!o.coop || settings.checkpointRespawn === 'persistent';
  const remoteDoors = new Set([...doors.values()].filter((d) => d.remote).map((d) => `${d.f}:${d.x}:${d.y}`));
  let savedN = 0;
  let dieAt = -1;
  let due: RespawnCheck | null = null;
  let usedThen: string[] = [];
  const openDoors = () =>
    st()
      .doors.filter((q) => q.open >= 0.95 && remoteDoors.has(`${q.floor}:${q.x}:${q.y}`))
      .map((q) => `${q.floor}:${q.x}:${q.y}`)
      .sort();
  const keysNow = () => [...st().keys].sort();
  const watchCheckpoints = () => {
    const p = game.player;
    const on = spanAt(space, Math.floor(p.x), Math.floor(p.y), p.z + 0.01);
    for (const c of pads)
      if (!res.checkpointOrder.includes(c.n) && Math.hypot(p.x - c.x, p.y - c.y) < 0.6 && on === spanOf(c.floor, c.x, c.y)) res.checkpointOrder.push(c.n);
    const n = cpNow();
    if (n > 0 && !res.checkpointsTaken.includes(n)) res.checkpointsTaken.push(n);
    if (n > savedN && o.deaths) {
      const pad = pads.find((c) => c.n === n);
      due = {
        n,
        pad: { floor: pad?.floor ?? 0, x: pad?.x ?? 0, y: pad?.y ?? 0 },
        lit: { t, x: p.x, y: p.y, keys: keysNow(), doors: openDoors() },
        died: { t, x: 0, y: 0, keys: [], doors: [] },
        back: null,
        problems: [],
      };
      usedThen = [...used];
      dieAt = t + (o.dieAfter ?? 1);
    }
    if (n > savedN) savedN = n;
  };
  const angleOf = (id: string) => level.floors.flatMap((f) => f.things).find((q) => q.id === id)?.angle ?? 0;
  /** Die on purpose and come back the game's own way; checks what came back. True: it came back (plan again from there). */
  const dieAndComeBack = (c: RespawnCheck): boolean => {
    due = null;
    dieAt = -1;
    const p = game.player;
    c.died = { t, x: p.x, y: p.y, keys: keysNow(), doors: openDoors() };
    say(`dies on purpose after checkpoint ${c.n}`);
    game.setCondition(1, 0);
    game.damage(1000);
    if (!game.dead) game.setCondition(0);
    let ok = false;
    if (o.coop) {
      // Co-op: the game brings the player back by itself after its wait.
      for (let w = 0; w < 30 && game.dead; w += STEP) {
        game.simulate({}, STEP);
        t += STEP;
      }
      ok = !game.dead;
    } else {
      game.simulate({}, 1);
      t += 1;
      ok = game.backToCheckpoint();
    }
    res.respawns.push(c);
    if (!ok) {
      c.problems.push('The game did not bring it back.');
      return false;
    }
    const s = st();
    const pad = pads.find((q) => q.n === c.n);
    const want = ((pad ? angleOf(pad.id) : 0) * Math.PI) / 180;
    const facing = Math.atan2(Math.sin(p.yaw - want), Math.cos(p.yaw - want));
    const from = { x: p.x, y: p.y, z: p.z };
    const health = s.health;
    const ammo = Object.values(s.reserve).reduce((a: number, b) => a + (b ?? 0), 0) + (s.ammo ?? 0);
    // Can it move? A short step each way with the game's own movement (then plan again from wherever it is).
    let moved = false;
    for (const dir of [{ forward: 1 }, { forward: -1 }, { strafe: 1 }, { strafe: -1 }]) {
      game.simulate(dir, 0.25);
      t += 0.25;
      if (Math.hypot(p.x - from.x, p.y - from.y) > 0.1) moved = true;
      if (moved) break;
    }
    c.back = { x: from.x, y: from.y, z: from.z, facing: Math.round(facing * 1000) / 1000, keys: [...s.keys].sort(), doors: openDoors(), health, ammo, moved };
    const off = Math.hypot(from.x - c.pad.x, from.y - c.pad.y);
    // On the pad; Persistent World Respawn: on it or the nearest free floor around it; co-op: the team's pad or beside it.
    if (off > (o.coop ? 2 : persistent ? 1.5 : 0.75))
      c.problems.push(`It came back at (${from.x.toFixed(1)}, ${from.y.toFixed(1)}), not at checkpoint ${c.n} (${c.pad.x}, ${c.pad.y}).`);
    if (!o.coop && Math.abs(facing) > 0.05) c.problems.push(`It came back facing ${Math.round((facing * 180) / Math.PI)} degrees off the checkpoint's arrow.`);
    if (!moved) c.problems.push('It came back unable to move.');
    // Normal Checkpoints: as at the checkpoint. Persistent World Respawn and co-op: as at the death.
    const then = persistent ? c.died : c.lit;
    const word = persistent ? 'it died' : 'the checkpoint was saved';
    if (c.back.keys.join() !== then.keys.join()) c.problems.push(`It came back with keys [${c.back.keys}], but had [${then.keys}] when ${word}.`);
    const shut = then.doors.filter((d) => !c.back!.doors.includes(d));
    if (shut.length) c.problems.push(`Switch-only doors open when ${word} were shut after: ${shut.join(', ')}.`);
    if (!persistent) {
      const opened = c.back.doors.filter((d) => !then.doors.includes(d));
      if (opened.length) c.problems.push(`Switch-only doors shut when the checkpoint was saved were open after: ${opened.join(', ')}.`);
    }
    if (starved && !o.coop && settings.preventResourceSoftlocks === true) {
      if (health < 50) c.problems.push(`"Prevent resource softlocks" is on, but it came back with ${health} health.`);
      if (ammo <= 0 && !s.weapon) c.problems.push('"Prevent resource softlocks" is on, but it came back with no ammo and no weapon.');
    }
    say(`came back at checkpoint ${c.n}${c.problems.length ? `: ${c.problems.join(' ')}` : ', as it should'}`);
    // Normal Checkpoints: switches pulled after the checkpoint are back as they were.
    if (!persistent) {
      used.clear();
      for (const id of usedThen) used.add(id);
    }
    return true;
  };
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

  /**
   * Can it step from span a into span b of a neighbouring column? The game's step rules, and a jump when allowed: a
   * ledge up to the jump's height plus the step-up the game allows in the air, with room to jump and to stand. Hopeful
   * by design: the game's own movement has the last word, and a jump it refuses is remembered and planned round.
   */
  const canGo = (a: number, b: number) => {
    if (canStepSpans(space, a, b)) return true;
    if (!jump) return false;
    const up = space.bottom[b] - space.bottom[a];
    return (
      up > MAX_STEP_UP &&
      up < JUMP_HEIGHT + MAX_STEP_UP &&
      space.top[a] - space.bottom[a] >= PLAYER_HEIGHT + 0.5 &&
      Math.min(space.top[a], space.top[b]) - space.bottom[b] >= PLAYER_HEIGHT
    );
  };
  /**
   * Running jumps across a gap (when jumping is allowed): from span a straight over 1 to 3 columns of pit (floors well
   * below, open above) onto a span about as high as a, 2 to 4 columns away. Hopeful, like canGo.
   */
  const gapJumps = (a: number): number[] => {
    const out: number[] = [];
    const ba = space.bottom[a];
    const { x, y } = colXY(space.column[a]);
    for (const [dx, dy] of N4)
      for (let k = 2; k <= 4; k++) {
        const mid = columnIndex(space, x + dx * (k - 1), y + dy * (k - 1));
        if (mid < 0 || !space.count[mid]) break;
        let pit = false;
        let inWay = false;
        for (let m = space.first[mid]; m < space.first[mid] + space.count[mid]; m++) {
          if (space.bottom[m] > ba - MAX_STEP_UP && space.bottom[m] <= ba + JUMP_HEIGHT + MAX_STEP_UP) inWay = true;
          // A pit: deeper than a step down (a dip it can step down into and up out of is walked).
          if (space.bottom[m] < ba - MAX_STEP_UP && space.top[m] >= ba + PLAYER_HEIGHT) pit = true;
        }
        if (inWay || !pit) break;
        const c = columnIndex(space, x + dx * k, y + dy * k);
        if (c < 0) break;
        for (let b = space.first[c]; b < space.first[c] + space.count[c]; b++)
          if (space.bottom[b] - ba <= MAX_STEP_UP && space.bottom[b] >= ba - MAX_STEP_UP && space.top[b] - space.bottom[b] >= PLAYER_HEIGHT) out.push(b);
      }
    return out;
  };
  const adjacent = (a: number, b: number) => {
    const p = colXY(space.column[a]);
    const q = colXY(space.column[b]);
    return Math.abs(p.x - q.x) + Math.abs(p.y - q.y) === 1;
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
        if (jump) next.push(...gapJumps(a));
      }
      for (const b of next) {
        if (prev.has(b) || failed.has(edge(a, b))) continue;
        // A cell with something solid in it is planned round, except to get out from among such things (the game's own
        // movement has the last word: a refused step is remembered).
        if (solid.has(b) && !goals.has(b) && a !== start) continue;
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
      if (due && t >= dieAt && !game.talk.active && dieAndComeBack(due)) {
        last = pos();
        teleported = true;
        return true;
      }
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
      // A running jump across a gap: run at the edge, jump there, and see where it comes down.
      if (teleports.get(a) !== b && !adjacent(a, b)) {
        const from = colXY(space.column[a]);
        const ux = Math.sign(x - from.x);
        const uy = Math.sign(y - from.y);
        const toEdge = () =>
          ux > 0 ? from.x + 1 - game.player.x : ux < 0 ? game.player.x - from.x : uy > 0 ? from.y + 1 - game.player.y : game.player.y - from.y;
        const TICK1 = 1 / 60;
        for (let w = 0; w < 1.5 && toEdge() > 0.12; w += TICK1) {
          face(x + 0.5, y + 0.5);
          tick({ forward: 1, run: true }, TICK1);
        }
        res.jumps++;
        say(`jumps across the gap towards (${x}, ${y})`);
        tick({ forward: 1, run: true, jump: true }, TICK1);
        // Run on until it comes down (not on past where it lands: a jump that falls short or long is planned again from there).
        let air = false;
        for (let w = 0; w < 1.2; w += TICK1) {
          if (!game.player.onGround) air = true;
          else if (air || spanNow() === b) break;
          tick({ forward: 1, run: true }, TICK1);
        }
        say('landed after the jump');
        last = pos();
        if (spanNow() !== b) {
          fail(a, b, 'the jump across did not get there');
          return 'replan';
        }
        continue;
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
  const padsTried = new Map<number, number>();
  let waits = 0;
  let again = false;
  let atExit = 0;
  let deathsSeen = 0;
  let rounds = 0;
  // The death test, starved: every weapon emptied (and health kept at 25 by tick).
  if (starved) {
    const g = game as unknown as { mags: Record<string, number> };
    for (const w of Object.keys(g.mags)) g.mags[w] = 0;
    for (const a of Object.keys(st().reserve)) game.setReserve(a as Parameters<Game['setReserve']>[0], 0);
  }
  // The map's first moments: events at the start (and "every enemy defeated", with the enemies left out).
  tick({}, 0.5);
  while (t < maxT && rounds++ < 600) {
    if (st().finished) break;
    // Back from a death: the world may have changed (Normal Checkpoints undo things), so waiting and trying are fresh.
    if (res.respawns.length !== deathsSeen) {
      deathsSeen = res.respawns.length;
      again = false;
      waits = 0;
      triedSpots.clear();
    }
    // The death test: every checkpoint is to be reached, so first the nearest one it can get to that is higher than the
    // one the game has saved (a checkpoint beside the way, not on it, is walked to). Given up after it got there or got
    // stuck 3 times (a long way is followed in legs: a leg ending is not a try).
    if (o.deaths) {
      let near: { path: number[]; c: (typeof pads)[number] } | null = null;
      for (const c of pads) {
        if (c.n <= cpNow() || (padsTried.get(c.n) ?? 0) >= 3) continue;
        const goal = spanOf(c.floor, c.x, c.y);
        const p = goal >= 0 ? plan(new Set([goal])) : null;
        if (p && (!near || p.length < near.path.length)) near = { path: p, c };
      }
      if (near) {
        const out = follow(near.path, { x: near.c.x, y: near.c.y });
        padsTried.set(near.c.n, (padsTried.get(near.c.n) ?? 0) + (out === 'replan' ? 0.05 : 1));
        say(`went for checkpoint ${near.c.n} at (${near.c.x}, ${near.c.y}): ${out}`);
        tick({}, 0.2);
        continue;
      }
    }
    // The exit if it can plan a way there; else the nearest key it lacks or switch it has not used.
    const exits = exitsNow();
    let path = plan(spansOf(exits));
    let target: Thing | null = path ? (exits.find(({ t: e, f }) => spanOf(f, e.x, e.y) === path![path!.length - 1])?.t ?? null) : null;
    if (!path) {
      const held = new Set(st().keys);
      const wants = [
        ...keyThings.filter(({ t: k }) => !held.has(thingInfo(k.type)!.key!)),
        ...switches.filter(({ t: s }) => !used.has(s.id) && s.type === 'switch'),
      ];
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
  res.checkpointSaved = cpNow();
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
