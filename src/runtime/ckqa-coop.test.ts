/**
 * CKQA (independent checkpoint bug hunter): co-op checkpoints with two real games (the game's own Game class, no screen)
 * joined by an in-memory link that carries the same messages the online lobby does (src/net/lobby.ts attach): events
 * always arrive in order, states and snapshots may be dropped. Every message goes through JSON and the protocol's own
 * checks (guestEvent, guestState, hostEvent, hostSnapshot) as on the wire.
 *
 * SIMULATED, not a real two-browser game: no WebRTC, no lobby, no package exchange. The game logic on both ends is real.
 */
import { describe, expect, it } from 'vitest';
import { createLevel } from '../project/defaults';
import { setMapPlayerStart } from '../project/maps';
import { DEFAULT_MULTIPLAYER, DOWNED_SECONDS } from '../project/multiplayer';
import { createRoom, placeThing } from '../project/ops';
import { headlessGame } from '../project/playable/headless';
import type { Floor, Level } from '../project/types';
import { guestEvent, guestState, hostEvent, hostSnapshot } from '../net/protocol';
import type { Game } from './game';
import type { MatchSetup, RosterEntry } from './match';

const LOOK = { wall: 'wall_concrete', floor: 'floor_concrete', ceiling: 'ceil_panels' };

/** One long room (inside x 1..38, y 1..8), the start at (2, 4) facing east, checkpoints where asked. */
function hall(cps: { id: string; x: number; y: number; order: number; angle?: number }[]): Level {
  const base = createLevel('ckqa-coop', 42, 10);
  let f: Floor = createRoom({ ...base.floors[0], things: [] }, { x: 0, y: 0, w: 40, h: 10 }, LOOK);
  for (const c of cps) {
    f = placeThing(f, 'checkpoint', { x: Math.floor(c.x), y: Math.floor(c.y) }, c.angle ?? 0, c.id);
    f = { ...f, things: f.things.map((t) => (t.id === c.id ? { ...t, props: { ...t.props, order: c.order } } : t)) };
  }
  f = placeThing(f, 'exit', { x: 37, y: 8 }, 0, 'exit');
  const l: Level = { ...base, floors: [f] };
  return setMapPlayerStart(l, f.id, { x: 2, y: 4 }, 0);
}

const person = (slot: number, name: string): RosterEntry => ({ slot, name, color: slot, team: -1, bot: false });
const settings = () => ({ ...structuredClone(DEFAULT_MULTIPLAYER), enabled: true });
const clone = <T>(v: T): unknown => JSON.parse(JSON.stringify(v));

type Cp = { checkpoint: number };
const cpOf = (g: Game) => (g.state() as Cp).checkpoint;

/** A host and guests on one map, with a link that can drop the unreliable messages. */
class Coop {
  host: Game;
  guests = new Map<number, Game>();
  /** Drop guests' states (lost on the way) while true. */
  dropStates = false;
  dropSnapshots = false;
  private queue: (() => void)[] = [];
  readonly roster: RosterEntry[];
  constructor(
    readonly level: Level,
    people = 2,
  ) {
    this.roster = Array.from({ length: people }, (_, i) => person(i, i ? `Guest ${i}` : 'Host'));
    const m: MatchSetup = { mode: 'coop', role: 'host', online: true, localSlot: 0, roster: this.roster, settings: settings() };
    this.host = headlessGame(level, { match: m });
    this.host.net = {
      role: 'host',
      event: (ev, to) => {
        const raw = clone(ev);
        for (const [slot, g] of this.guests) if (to === undefined || to === slot) this.queue.push(() => this.toGuest(g, raw));
      },
      state: () => {},
      snapshot: (sn) => {
        if (this.dropSnapshots) return;
        const raw = clone(sn);
        for (const g of this.guests.values())
          this.queue.push(() => {
            const s = hostSnapshot(raw);
            if (s) g.onNetSnapshot(s);
          });
      },
    };
    for (let slot = 1; slot < people; slot++) this.addGuest(slot);
  }
  private toGuest(g: Game, raw: unknown) {
    const e = hostEvent(raw);
    if (e) g.onNetEvent(0, e);
  }
  addGuest(slot: number, spawn?: MatchSetup['spawn']): Game {
    const m: MatchSetup = { mode: 'coop', role: 'guest', online: true, localSlot: slot, roster: this.roster, settings: settings(), ...(spawn ? { spawn } : {}) };
    const g = headlessGame(this.level, { match: m });
    g.net = {
      role: 'guest',
      event: (ev) => {
        const raw = clone(ev);
        this.queue.push(() => {
          const e = guestEvent(raw);
          if (e) this.host.onNetEvent(slot, e);
        });
      },
      state: (st) => {
        if (this.dropStates) return;
        const raw = clone(st);
        this.queue.push(() => {
          const s = guestState(raw);
          if (s) this.host.onNetState(slot, s);
        });
      },
      snapshot: () => {},
    };
    this.guests.set(slot, g);
    return g;
  }
  /** A player joins the map in progress (the lobby's lateStart): the host places them and sends the catch-up. */
  join(slot: number): { game: Game; spawn: { x: number; y: number; z: number; angle: number } } {
    const entry = person(slot, `Late ${slot}`);
    this.roster.push(entry);
    const joined = this.host.fighterJoined(entry);
    if (!joined) throw new Error('the host refused the join');
    const g = this.addGuest(slot, joined.spawn);
    this.queue.push(() => this.toGuest(g, clone(joined.sync)));
    return { game: g, spawn: joined.spawn };
  }
  /** A guest's connection is lost: its game is gone, the host and the others let its fighter go. */
  leave(slot: number) {
    this.guests.delete(slot);
    const i = this.roster.findIndex((r) => r.slot === slot);
    if (i >= 0) this.roster.splice(i, 1);
    this.host.fighterLeft(slot);
    for (const g of this.guests.values()) g.fighterLeft(slot);
  }
  flush() {
    for (let i = 0; i < 50 && this.queue.length; i++) {
      const q = this.queue;
      this.queue = [];
      for (const f of q) f();
    }
  }
  /** Everyone plays `secs` (each with its own controls), messages delivered between steps. */
  run(secs: number, input: (g: Game) => Parameters<Game['simulate']>[0] = () => ({})) {
    for (let t = 0; t < secs - 1e-9; t += 0.05) {
      this.host.simulate(input(this.host), 0.05);
      this.flush();
      for (const g of this.guests.values()) g.simulate(input(g), 0.05);
      this.flush();
    }
  }
}

/** Put a game's own player somewhere (its next state tells the others). */
function put(g: Game, x: number, y: number) {
  g.teleport(x, y, 0);
}

/** Walk a game's player from where it is to (x, y) in small steps, a little under running speed (7 cells a second; RUN_SPEED is 7.2). */
function walkTo(c: Coop, g: Game, x: number, y: number) {
  const p = g.state();
  const d = Math.hypot(x - p.x, y - p.y);
  const n = Math.max(1, Math.ceil(d / 0.35));
  for (let i = 1; i <= n; i++) {
    put(g, p.x + ((x - p.x) * i) / n, p.y + ((y - p.y) * i) / n);
    c.run(0.05);
  }
}

describe('CKQA co-op checkpoints (two real games, simulated network)', () => {
  it('a guest crossing a checkpoint while its position updates are being lost still makes it the team checkpoint (CKP-1)', () => {
    const c = new Coop(hall([{ id: 'cp1', x: 14.5, y: 4.5, order: 1 }]));
    c.run(1);
    const g = c.guests.get(1)!;
    put(g, 10.5, 4.5);
    c.run(0.5);
    // A burst of lost packets while the guest runs over the pad (states are sent unreliably).
    c.dropStates = true;
    walkTo(c, g, 18.5, 4.5);
    c.run(0.3);
    c.dropStates = false;
    c.run(1);
    expect(cpOf(g)).toBe(1);
    expect(cpOf(c.host)).toBe(1);
  });

  it('the guest who dies comes back on the team checkpoint and the host agrees where it is (CKP-1)', () => {
    const c = new Coop(hall([{ id: 'cp1', x: 14.5, y: 4.5, order: 1 }]));
    c.run(1);
    const g = c.guests.get(1)!;
    put(g, 10.5, 4.5);
    c.run(0.5);
    c.dropStates = true;
    walkTo(c, g, 20.5, 4.5);
    c.dropStates = false;
    c.run(0.5);
    g.damage(500);
    expect(g.dead).toBe(true);
    c.run(DOWNED_SECONDS + 2);
    expect(g.dead).toBe(false);
    const gs = g.state();
    expect(Math.hypot(gs.x - 14.5, gs.y - 4.5)).toBeLessThan(1.5);
    // The host's idea of the guest follows it to the checkpoint (not stuck dead where it fell).
    const hostView = (c.host as unknown as { fighters: { slot: number; dead: boolean; p: { x: number; y: number } }[] }).fighters.find((f) => f.slot === 1)!;
    expect(hostView.dead).toBe(false);
    expect(Math.hypot(hostView.p.x - gs.x, hostView.p.y - gs.y)).toBeLessThan(1);
  });

  it('a lower checkpoint reached by one player never takes over a higher one reached by another', () => {
    const c = new Coop(
      hall([
        { id: 'cp1', x: 10.5, y: 4.5, order: 1 },
        { id: 'cp2', x: 24.5, y: 4.5, order: 2 },
      ]),
    );
    c.run(1);
    const g = c.guests.get(1)!;
    walkTo(c, c.host, 30.5, 4.5);
    c.run(1);
    expect(cpOf(c.host)).toBe(2);
    walkTo(c, g, 12.5, 6.5);
    c.run(1);
    expect(cpOf(c.host)).toBe(2);
    expect(cpOf(g)).toBe(2);
  });

  it('two players who die at the same moment both come back at the shared checkpoint, not inside each other', () => {
    const c = new Coop(hall([{ id: 'cp1', x: 14.5, y: 4.5, order: 1 }]));
    c.run(1);
    const g = c.guests.get(1)!;
    walkTo(c, c.host, 20.5, 4.5);
    walkTo(c, g, 20.5, 6.5);
    c.run(1);
    expect(cpOf(c.host)).toBe(1);
    expect(cpOf(g)).toBe(1);
    c.host.damage(500);
    g.damage(500);
    c.run(DOWNED_SECONDS + 2);
    expect(c.host.dead).toBe(false);
    expect(g.dead).toBe(false);
    const a = c.host.state();
    const b = g.state();
    expect(Math.hypot(a.x - 14.5, a.y - 4.5)).toBeLessThan(2.5);
    expect(Math.hypot(b.x - 14.5, b.y - 4.5)).toBeLessThan(2.5);
    expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(0.5);
  });

  it('a guest who drops out, misses a newer checkpoint and comes back joins at the newer one, knows it, and comes back there after dying', () => {
    const c = new Coop(
      hall([
        { id: 'cp1', x: 10.5, y: 4.5, order: 1 },
        { id: 'cp2', x: 24.5, y: 4.5, order: 2 },
      ]),
    );
    c.run(1);
    walkTo(c, c.guests.get(1)!, 12.5, 4.5);
    c.run(1);
    expect([cpOf(c.host), cpOf(c.guests.get(1)!)]).toEqual([1, 1]);
    c.leave(1);
    c.run(1);
    walkTo(c, c.host, 26.5, 4.5);
    walkTo(c, c.host, 34.5, 7.5);
    c.run(0.5);
    expect(cpOf(c.host)).toBe(2);
    const { game, spawn } = c.join(1);
    c.run(2);
    expect(Math.hypot(spawn.x - 24.5, spawn.y - 4.5)).toBeLessThan(2.5);
    expect(cpOf(game)).toBe(2);
    game.damage(500);
    expect(game.dead).toBe(true);
    c.run(DOWNED_SECONDS + 2);
    expect(game.dead).toBe(false);
    const s = game.state();
    expect(Math.hypot(s.x - 24.5, s.y - 4.5)).toBeLessThan(2.5);
  });

  it('a player joining the map in progress comes in at the team checkpoint (CKP-6), and knows it is the checkpoint', () => {
    const c = new Coop(hall([{ id: 'cp1', x: 20.5, y: 4.5, order: 1 }]), 1);
    c.run(1);
    walkTo(c, c.host, 22.5, 4.5);
    // The host walks on, far past the checkpoint.
    walkTo(c, c.host, 34.5, 7.5);
    c.run(0.5);
    expect(cpOf(c.host)).toBe(1);
    const { game, spawn } = c.join(1);
    c.run(2);
    expect(Math.hypot(spawn.x - 20.5, spawn.y - 4.5)).toBeLessThan(2.5);
    expect(cpOf(game)).toBe(1);
  });
});
