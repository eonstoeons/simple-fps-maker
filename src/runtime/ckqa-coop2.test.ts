/**
 * CKQA (independent checkpoint bug hunter), round 3: co-op checkpoint STATE (spawn spots are SPWNQA's), with two real
 * games (the game's own Game class, no screen) joined by an in-memory link carrying the online lobby's messages through
 * JSON and the protocol's own checks, as ckqa-coop.test.ts does.
 *   COOP-06 a guest drops out after a checkpoint update and comes back (the host keeps the team's checkpoint; the rejoiner
 *           comes in alive and knows it).
 *   COOP-07 an arena lock-in on a hand-made map in co-op: the whole team down inside, and a team split by the door.
 *   COOP-08 shared progress: a guest's checkpoint runs its map event once at the host; a guest at the exit ends the map
 *           for everyone.
 * SIMULATED network (no WebRTC); the game logic on both ends is real. Writes what it saw to .agents/ckqa/coop2.txt.
 */
import { appendFileSync, existsSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createLevel, defaultSettings } from '../project/defaults';
import { setMapPlayerStart } from '../project/maps';
import { DEFAULT_MULTIPLAYER, DOWNED_SECONDS } from '../project/multiplayer';
import { createRoom, placeDoor, placeThing, updateCells } from '../project/ops';
import { headlessGame } from '../project/playable/headless';
import { emptyStory, type GameEvent } from '../project/story';
import type { Cell, Floor, Level, Thing } from '../project/types';
import { guestEvent, guestState, hostEvent, hostSnapshot } from '../net/protocol';
import type { Game } from './game';
import type { MatchSetup, RosterEntry } from './match';

const LOG = '.agents/ckqa/coop2.txt';
const note = (s: string) => existsSync('.agents/ckqa') && appendFileSync(LOG, s + '\n');
if (existsSync('.agents/ckqa')) writeFileSync(LOG, '');

const LOOK = { wall: 'wall_concrete', floor: 'floor_concrete', ceiling: 'ceil_panels' };
const BASE = createLevel('ckqa-coop2', 42, 12);
const FID = BASE.floors[0].id;
const setCells = (f: Floor, list: [number, number][], patch: Partial<Cell>): Floor =>
  updateCells(
    f,
    list.map(([x, y]) => y * f.width + x),
    (c) => ({ ...c, ...patch }),
  );
const push = (f: Floor, t: Partial<Thing> & Pick<Thing, 'id' | 'type' | 'x' | 'y'>): Floor => ({ ...f, things: [...f.things, { angle: 0, props: {}, ...t }] });
const ev = (id: string, trigger: GameEvent['trigger'], actions: GameEvent['actions'], once = true): GameEvent => ({ id, name: id, trigger, actions, once });

/**
 * One hall (inside x 1..38, y 1..10), the start at (3, 5) facing east, checkpoint 1 at (10, 5) (its own event says
 * "cp1 event"), checkpoint 2 at (14, 5); a wall at x 18 with a switch-only door at (18, 5) that opens when anyone walks
 * up to it (x 16, y 4..6). Beyond it the arena (x 22..29, y 1..6): walking in shuts the door and shows a hidden zombie
 * at (26.5, 3.5); killing it opens the door. The exit at (37, 9).
 */
function arenaHall(): Level {
  let f: Floor = createRoom({ ...BASE.floors[0], things: [] }, { x: 0, y: 0, w: 40, h: 12 }, LOOK);
  const wall: [number, number][] = [];
  for (let y = 1; y <= 10; y++) if (y !== 5) wall.push([18, y]);
  f = setCells(f, wall, { kind: 'wall' });
  f = placeDoor(f, { x: 18, y: 5 }, { texture: 'door_metal', key: null, remote: true });
  f = push(f, { id: 'cp1', type: 'checkpoint', x: 10.5, y: 5.5, props: { order: 1 } });
  f = push(f, { id: 'cp2', type: 'checkpoint', x: 14.5, y: 5.5, props: { order: 2 } });
  f = push(f, { id: 'boss', type: 'enemy_zombie', x: 26.5, y: 3.5, props: { hidden: true } });
  f = placeThing(f, 'exit', { x: 37, y: 9 }, 0, 'exit');
  const level = setMapPlayerStart({ ...BASE, floors: [f] }, f.id, { x: 3, y: 5 }, 0);
  return {
    ...level,
    story: {
      ...level.story,
      events: [
        ev('gate', { kind: 'enter', area: { floor: FID, x: 16, y: 4, w: 1, h: 3 } }, [{ do: 'door', floor: FID, x: 18, y: 5, open: true }]),
        ev('cpSays', { kind: 'checkpoint', thing: 'cp1' }, [{ do: 'message', text: 'cp1 event' }]),
        ev('lock', { kind: 'enter', area: { floor: FID, x: 22, y: 1, w: 8, h: 6 } }, [
          { do: 'door', floor: FID, x: 18, y: 5, open: false },
          { do: 'show', thing: 'boss' },
        ]),
        ev('free', { kind: 'kill', thing: 'boss' }, [{ do: 'door', floor: FID, x: 18, y: 5, open: true }]),
      ],
    },
  };
}

const person = (slot: number, name: string): RosterEntry => ({ slot, name, color: slot, team: -1, bot: false });
const mp = () => ({ ...structuredClone(DEFAULT_MULTIPLAYER), enabled: true });
const clone = <T>(v: T): unknown => JSON.parse(JSON.stringify(v));
const cpOf = (g: Game) => (g.state() as unknown as { checkpoint: number }).checkpoint;
const gate = (g: Game) => g.state().doors.find((d) => d.x === 18 && d.y === 5)!.open;
type Inside = {
  fighters: { slot: number; dead: boolean; left: boolean; p: { x: number; y: number } }[];
  enemies: { id: string; health: number; mode: string }[];
};
const inside = (g: Game) => g as unknown as Inside;

/** A host and guests on one map (the level's own events), with an in-order link. */
class Coop {
  host: Game;
  guests = new Map<number, Game>();
  private queue: (() => void)[] = [];
  readonly roster: RosterEntry[];
  constructor(
    readonly level: Level,
    people = 2,
  ) {
    this.roster = Array.from({ length: people }, (_, i) => person(i, i ? `Guest ${i}` : 'Host'));
    const m: MatchSetup = { mode: 'coop', role: 'host', online: true, localSlot: 0, roster: this.roster, settings: mp() };
    this.host = headlessGame(level, { match: m, story: emptyStory(), settings: this.settings() });
    this.host.net = {
      role: 'host',
      event: (e, to) => {
        const raw = clone(e);
        for (const [slot, g] of this.guests) if (to === undefined || to === slot) this.queue.push(() => this.toGuest(g, raw));
      },
      state: () => {},
      snapshot: (sn) => {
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
  private settings() {
    const s = defaultSettings('ckqa-coop2', this.level.id);
    delete s.preventResourceSoftlocks;
    return s;
  }
  private toGuest(g: Game, raw: unknown) {
    const e = hostEvent(raw);
    if (e) g.onNetEvent(0, e);
  }
  addGuest(slot: number, spawn?: MatchSetup['spawn']): Game {
    const m: MatchSetup = { mode: 'coop', role: 'guest', online: true, localSlot: slot, roster: this.roster, settings: mp(), ...(spawn ? { spawn } : {}) };
    const g = headlessGame(this.level, { match: m, story: emptyStory(), settings: this.settings() });
    g.net = {
      role: 'guest',
      event: (e) => {
        const raw = clone(e);
        this.queue.push(() => {
          const x = guestEvent(raw);
          if (x) this.host.onNetEvent(slot, x);
        });
      },
      state: (st) => {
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
  join(slot: number, name: string): { game: Game; spawn: { x: number; y: number; z: number; angle: number } } {
    const entry = person(slot, name);
    this.roster.push(entry);
    const joined = this.host.fighterJoined(entry);
    if (!joined) throw new Error('the host refused the join');
    const g = this.addGuest(slot, joined.spawn);
    this.queue.push(() => this.toGuest(g, clone(joined.sync)));
    return { game: g, spawn: joined.spawn };
  }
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
  run(secs: number) {
    for (let t = 0; t < secs - 1e-9; t += 0.05) {
      this.host.simulate({}, 0.05);
      this.flush();
      for (const g of this.guests.values()) g.simulate({}, 0.05);
      this.flush();
    }
  }
}

/** Walk a game's player to (x, y) in small steps (a little under running speed), messages delivered between. */
function walkTo(c: Coop, g: Game, x: number, y: number) {
  const p = g.state();
  const d = Math.hypot(x - p.x, y - p.y);
  const n = Math.max(1, Math.ceil(d / 0.35));
  for (let i = 1; i <= n; i++) {
    g.teleport(p.x + ((x - p.x) * i) / n, p.y + ((y - p.y) * i) / n, 0);
    c.run(0.05);
  }
}
/** Hold the zombie still and out of the fight (so only the test decides who dies). */
function freeze(g: Game) {
  for (const e of inside(g).enemies) {
    const q = e as unknown as { cooldown: number; attack: unknown };
    q.cooldown = 1e9;
    q.attack = null;
  }
}

describe('CKQA COOP-06: dropping out after a checkpoint update and coming back', () => {
  it(
    'the host keeps the checkpoint a guest reached before dropping out, comes back there itself, and the rejoiner comes in there knowing it',
    { timeout: 60_000 },
    () => {
      const c = new Coop(arenaHall());
      c.run(1);
      const g = c.guests.get(1)!;
      // The guest alone reaches checkpoint 2; the host stays at the start.
      walkTo(c, g, 15.5, 5.5);
      c.run(0.5);
      expect(cpOf(c.host)).toBe(2);
      expect(cpOf(g)).toBe(2);
      // The guest's connection goes.
      c.leave(1);
      c.run(1);
      expect(cpOf(c.host)).toBe(2);
      // The host dies: back at checkpoint 2 (the team's), not the start.
      c.host.damage(1000);
      c.run(DOWNED_SECONDS + 2);
      const hp = c.host.state();
      note(`COOP-06 host back at ${hp.x.toFixed(1)},${hp.y.toFixed(1)} dead=${c.host.dead} cp=${cpOf(c.host)}`);
      expect(c.host.dead).toBe(false);
      expect(Math.hypot(hp.x - 14.5, hp.y - 5.5)).toBeLessThan(2);
      // The guest comes back (same name, same slot): at checkpoint 2, alive, and it knows checkpoint 2.
      const { game: back, spawn } = c.join(1, 'Guest 1');
      c.run(1.5);
      note(`COOP-06 rejoin spawn ${spawn.x.toFixed(1)},${spawn.y.toFixed(1)} cp=${cpOf(back)} dead=${back.dead}`);
      expect(Math.hypot(spawn.x - 14.5, spawn.y - 5.5)).toBeLessThan(2.5);
      expect(cpOf(back)).toBe(2);
      expect(back.dead).toBe(false);
      const hv = inside(c.host).fighters.find((f) => f.slot === 1)!;
      expect(hv.left).toBe(false);
      expect(hv.dead).toBe(false);
    },
  );

  it('a guest who drops out while down comes back up (not dead), at the checkpoint', { timeout: 60_000 }, () => {
    const c = new Coop(arenaHall());
    c.run(1);
    const g = c.guests.get(1)!;
    walkTo(c, g, 11.5, 5.5);
    c.run(0.5);
    expect(cpOf(c.host)).toBe(1);
    g.damage(1000);
    c.run(1);
    expect(inside(c.host).fighters.find((f) => f.slot === 1)!.dead).toBe(true);
    c.leave(1);
    c.run(2);
    const { game: back } = c.join(1, 'Guest 1');
    c.run(1.5);
    const bs = back.state();
    note(`COOP-06 down-then-rejoin: dead=${back.dead} at ${bs.x.toFixed(1)},${bs.y.toFixed(1)} health=${bs.health} cp=${cpOf(back)}`);
    expect(back.dead).toBe(false);
    expect(bs.health).toBeGreaterThan(0);
    expect(cpOf(back)).toBe(1);
    expect(Math.hypot(bs.x - 10.5, bs.y - 5.5)).toBeLessThan(2.5);
    expect(inside(c.host).fighters.find((f) => f.slot === 1)!.dead).toBe(false);
  });
});

describe('CKQA COOP-07: an arena that shuts behind the team (hand-made map)', () => {
  it(
    'both inside, one down: the door stays shut; both down: it opens, and walking back in starts the fight again; killing the zombie opens it',
    { timeout: 60_000 },
    () => {
      const c = new Coop(arenaHall());
      c.run(1);
      const g = c.guests.get(1)!;
      walkTo(c, c.host, 16.5, 5.5);
      walkTo(c, g, 16.5, 4.5);
      c.run(1.5);
      expect(gate(c.host)).toBeGreaterThan(0.9);
      // Both through the door before either walks into the arena.
      walkTo(c, g, 21.5, 5.5);
      walkTo(c, c.host, 21.5, 4.5);
      walkTo(c, c.host, 24.5, 3.5);
      walkTo(c, g, 24.5, 4.5);
      c.run(2);
      expect(c.host.storyRunner.fired.has('lock')).toBe(true);
      expect(gate(c.host)).toBeLessThan(0.1);
      freeze(c.host);
      // The host goes down; the guest is still up inside: nothing reopens.
      c.host.damage(1000);
      c.run(1);
      expect(gate(c.host)).toBeLessThan(0.1);
      // The guest goes down too: the whole team is down, the door opens and the lock is set to go again.
      g.damage(1000);
      c.run(1.5);
      note(`COOP-07 wipe: gate host=${gate(c.host).toFixed(2)} guest=${gate(g).toFixed(2)} lock fired=${c.host.storyRunner.fired.has('lock')}`);
      expect(gate(c.host)).toBeGreaterThan(0.9);
      expect(gate(g)).toBeGreaterThan(0.9);
      expect(c.host.storyRunner.fired.has('lock')).toBe(false);
      // Both come back at the checkpoint (outside), walk in again: it shuts again with the zombie there.
      c.run(DOWNED_SECONDS + 2);
      expect(c.host.dead).toBe(false);
      expect(g.dead).toBe(false);
      walkTo(c, c.host, 24.5, 3.5);
      c.run(1.5);
      expect(c.host.storyRunner.fired.has('lock')).toBe(true);
      expect(gate(c.host)).toBeLessThan(0.1);
      const boss = inside(c.host).enemies.find((e) => e.id === 'boss')!;
      expect(boss.mode).not.toBe('dead');
      // Killed: the door opens (the fight could be finished).
      (c.host as unknown as { hurtEnemy(e: unknown, n: number): void }).hurtEnemy(boss, 10000);
      c.run(1.5);
      expect(gate(c.host)).toBeGreaterThan(0.9);
    },
  );

  it(
    'a team split by the door: the guest walks into the arena alone, the door shuts behind them, they die inside: someone can still get in',
    { timeout: 60_000 },
    () => {
      const c = new Coop(arenaHall());
      c.run(1);
      const g = c.guests.get(1)!;
      // Both reach checkpoint 2; the guest opens the gate and walks into the arena alone; the host waits outside.
      walkTo(c, c.host, 14.5, 5.5);
      walkTo(c, g, 16.5, 5.5);
      c.run(1.5);
      expect(gate(c.host)).toBeGreaterThan(0.9);
      walkTo(c, g, 24.5, 4.5);
      c.run(2);
      expect(c.host.storyRunner.fired.has('lock')).toBe(true);
      expect(gate(c.host)).toBeLessThan(0.1);
      freeze(c.host);
      walkTo(c, c.host, 16.5, 5.5);
      // The guest dies inside; nobody can reach them to revive; they come back at checkpoint 2, outside.
      g.damage(1000);
      c.run(DOWNED_SECONDS + 3);
      const gs = g.state();
      const boss = inside(c.host).enemies.find((e) => e.id === 'boss')!;
      note(
        `COOP-07 split: guest dead=${g.dead} at ${gs.x.toFixed(1)},${gs.y.toFixed(1)}; host dead=${c.host.dead}; gate=${gate(c.host).toFixed(2)}; boss ${boss.mode} ${boss.health}; lock fired=${c.host.storyRunner.fired.has('lock')}`,
      );
      expect(g.dead).toBe(false);
      expect(gs.x).toBeLessThan(18);
      // Now nobody is inside the arena, its zombie is alive, and the only way in is the door the event shut.
      // Someone must be able to get back in: the door open (or open-able by walking up), as when the whole team is down.
      walkTo(c, c.host, 16.5, 5.5);
      walkTo(c, g, 17.2, 4.6);
      c.run(2);
      note(`COOP-07 split after walking up to the door: gate=${gate(c.host).toFixed(2)}`);
      expect(gate(c.host)).toBeGreaterThan(0.9);
    },
  );
});

describe('CKQA COOP-08: shared progress', () => {
  it("a guest reaching checkpoint 1 runs its map event once at the host (not again at the guest's own game)", { timeout: 60_000 }, () => {
    const c = new Coop(arenaHall());
    const said: string[] = [];
    c.host.onMessage = (m: string) => said.push(`host: ${m}`);
    c.run(1);
    const g = c.guests.get(1)!;
    g.onMessage = (m: string) => said.push(`guest: ${m}`);
    walkTo(c, g, 11.5, 5.5);
    c.run(1);
    // The host walks over it later: no second run.
    walkTo(c, c.host, 11.5, 5.5);
    c.run(1);
    note(`COOP-08 messages: ${JSON.stringify(said)}`);
    expect(c.host.storyRunner.fired.has('cpSays')).toBe(true);
    expect(g.storyRunner.fired.has('cpSays')).toBe(false);
    expect(said.filter((m) => m.startsWith('host') && m.includes('cp1 event')).length).toBe(1);
  });

  it('a guest at the exit ends the map for everyone, also while the host is down', { timeout: 60_000 }, () => {
    const c = new Coop(arenaHall());
    c.run(1);
    const g = c.guests.get(1)!;
    walkTo(c, c.host, 16.5, 5.5);
    walkTo(c, g, 16.5, 4.5);
    c.run(1.5);
    walkTo(c, g, 20.5, 5.5);
    walkTo(c, g, 20.5, 8.5);
    walkTo(c, g, 30.5, 9.5);
    c.host.damage(1000);
    c.run(0.5);
    expect(c.host.dead).toBe(true);
    walkTo(c, g, 37.5, 9.5);
    c.run(2);
    note(`COOP-08 exit by guest: host finished=${c.host.finished} guest finished=${g.finished}`);
    expect(c.host.finished).toBe(true);
    expect(g.finished).toBe(true);
  });
});
