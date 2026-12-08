/**
 * CKP-31 (co-op lock-ins, SPWN-RT): a door an event shut that nobody can open opens again (its event set to go again)
 * as soon as no living player is inside what it shut, on every death and comeback, not only when the whole team is down.
 * CKQA's own repro is src/runtime/ckqa-coop2.test.ts 'a team split by the door'; these are the rule's other sides:
 * a living player inside keeps it shut, a door shut ahead of the team stays shut, and the fight starts again on walking
 * back in. Two real games joined by the online lobby's messages (the harness is CKQA's, from ckqa-coop2.test.ts).
 */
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

const LOOK = { wall: 'wall_concrete', floor: 'floor_concrete', ceiling: 'ceil_panels' };
const BASE = createLevel('lockins-coop', 42, 12);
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
 * CKQA's arena hall: one hall (x 1..38, y 1..10), the start at (3, 5), checkpoints at (10, 5) and (14, 5); a wall at x 18
 * with a switch-only door at (18, 5) that opens when anyone walks up to it (x 16). Walking into the arena (x 22..29,
 * y 1..6) shuts it and shows a hidden zombie; killing it opens it. `ahead`: also a trap that shuts the door again when
 * anyone walks to the alcove at (15, 8..9), off the way in (a door shut ahead of the team, not a lock-in).
 */
function arenaHall(ahead = false): Level {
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
  const events = [
    ev('gate', { kind: 'enter', area: { floor: FID, x: 16, y: 4, w: 1, h: 3 } }, [{ do: 'door', floor: FID, x: 18, y: 5, open: true }]),
    ev('lock', { kind: 'enter', area: { floor: FID, x: 22, y: 1, w: 8, h: 6 } }, [
      { do: 'door', floor: FID, x: 18, y: 5, open: false },
      { do: 'show', thing: 'boss' },
    ]),
    ev('free', { kind: 'kill', thing: 'boss' }, [{ do: 'door', floor: FID, x: 18, y: 5, open: true }]),
  ];
  if (ahead) events.push(ev('trap', { kind: 'enter', area: { floor: FID, x: 15, y: 8, w: 1, h: 2 } }, [{ do: 'door', floor: FID, x: 18, y: 5, open: false }]));
  return { ...level, story: { ...level.story, events } };
}

const person = (slot: number, name: string): RosterEntry => ({ slot, name, color: slot, team: -1, bot: false });
const mp = () => ({ ...structuredClone(DEFAULT_MULTIPLAYER), enabled: true });
const clone = <T>(v: T): unknown => JSON.parse(JSON.stringify(v));
const gate = (g: Game) => g.state().doors.find((d) => d.x === 18 && d.y === 5)!.open;
type Inside = { enemies: { id: string; health: number; mode: string; stats: { damage: number } }[] };
const inside = (g: Game) => g as unknown as Inside;

/** A host and one guest on one map, with an in-order link (CKQA's harness, cut down). */
class Coop {
  host: Game;
  guest: Game;
  private queue: (() => void)[] = [];
  constructor(level: Level) {
    const roster = [person(0, 'Host'), person(1, 'Guest 1')];
    const settings = () => {
      const s = defaultSettings('lockins-coop', level.id);
      delete s.preventResourceSoftlocks;
      return s;
    };
    const hm: MatchSetup = { mode: 'coop', role: 'host', online: true, localSlot: 0, roster, settings: mp() };
    this.host = headlessGame(level, { match: hm, story: emptyStory(), settings: settings() });
    const gm: MatchSetup = { mode: 'coop', role: 'guest', online: true, localSlot: 1, roster, settings: mp() };
    this.guest = headlessGame(level, { match: gm, story: emptyStory(), settings: settings() });
    this.host.net = {
      role: 'host',
      event: (e, to) => {
        const raw = clone(e);
        if (to === undefined || to === 1)
          this.queue.push(() => {
            const x = hostEvent(raw);
            if (x) this.guest.onNetEvent(0, x);
          });
      },
      state: () => {},
      snapshot: (sn) => {
        const raw = clone(sn);
        this.queue.push(() => {
          const s = hostSnapshot(raw);
          if (s) this.guest.onNetSnapshot(s);
        });
      },
    };
    this.guest.net = {
      role: 'guest',
      event: (e) => {
        const raw = clone(e);
        this.queue.push(() => {
          const x = guestEvent(raw);
          if (x) this.host.onNetEvent(1, x);
        });
      },
      state: (st) => {
        const raw = clone(st);
        this.queue.push(() => {
          const s = guestState(raw);
          if (s) this.host.onNetState(1, s);
        });
      },
      snapshot: () => {},
    };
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
      this.guest.simulate({}, 0.05);
      this.flush();
    }
  }
  walkTo(g: Game, x: number, y: number) {
    const p = g.state();
    const n = Math.max(1, Math.ceil(Math.hypot(x - p.x, y - p.y) / 0.35));
    for (let i = 1; i <= n; i++) {
      g.teleport(p.x + ((x - p.x) * i) / n, p.y + ((y - p.y) * i) / n, 0);
      this.run(0.05);
    }
  }
  /** The zombie does no harm (only the test decides who dies). */
  freeze() {
    for (const e of inside(this.host).enemies) e.stats = { ...e.stats, damage: 0 };
  }
}

describe('CKP-31: a co-op lock-in opens as soon as no living player is inside', () => {
  it(
    'the guest goes down alone inside: the door opens at once (the host can walk in to help), and walking in starts the fight again',
    { timeout: 60_000 },
    () => {
      const c = new Coop(arenaHall());
      c.run(1);
      c.walkTo(c.host, 14.5, 5.5);
      c.walkTo(c.guest, 16.5, 5.5);
      c.run(1.5);
      c.walkTo(c.guest, 24.5, 4.5);
      c.run(2);
      expect(c.host.storyRunner.fired.has('lock')).toBe(true);
      expect(gate(c.host)).toBeLessThan(0.1);
      c.freeze();
      c.walkTo(c.host, 16.5, 5.5);
      c.guest.damage(1000);
      c.run(1.5);
      // Still down (not back yet): nobody alive is inside, so it is open already and set to go again.
      expect(c.guest.dead).toBe(true);
      expect(gate(c.host)).toBeGreaterThan(0.9);
      expect(gate(c.guest)).toBeGreaterThan(0.9);
      expect(c.host.storyRunner.fired.has('lock')).toBe(false);
      // The host walks in: it shuts behind them again, the zombie still there.
      c.walkTo(c.host, 24.5, 3.5);
      c.run(1.5);
      expect(c.host.storyRunner.fired.has('lock')).toBe(true);
      expect(gate(c.host)).toBeLessThan(0.1);
      expect(inside(c.host).enemies.find((e) => e.id === 'boss')!.mode).not.toBe('dead');
    },
  );

  it('a living player inside keeps it shut: the host goes down outside while the guest fights on inside', { timeout: 60_000 }, () => {
    const c = new Coop(arenaHall());
    c.run(1);
    c.walkTo(c.host, 14.5, 5.5);
    c.walkTo(c.guest, 16.5, 5.5);
    c.run(1.5);
    c.walkTo(c.guest, 24.5, 4.5);
    c.run(2);
    expect(gate(c.host)).toBeLessThan(0.1);
    c.freeze();
    c.walkTo(c.host, 16.5, 5.5);
    c.host.damage(1000);
    c.run(1.5);
    expect(c.host.dead).toBe(true);
    expect(gate(c.host)).toBeLessThan(0.1);
    // Back at the checkpoint (outside): still shut, the fight still on.
    c.run(DOWNED_SECONDS + 3);
    expect(c.host.dead).toBe(false);
    expect(c.guest.dead).toBe(false);
    expect(gate(c.host)).toBeLessThan(0.1);
    expect(c.host.storyRunner.fired.has('lock')).toBe(true);
  });

  it('both inside, one goes down and comes back outside: shut while the other is alive inside, open once they go down too', { timeout: 60_000 }, () => {
    const c = new Coop(arenaHall());
    c.run(1);
    c.walkTo(c.host, 14.5, 5.5);
    c.walkTo(c.guest, 16.5, 5.5);
    c.run(1.5);
    c.walkTo(c.guest, 21.5, 5.5);
    c.walkTo(c.host, 21.5, 4.5);
    c.walkTo(c.host, 24.5, 3.5);
    c.walkTo(c.guest, 24.5, 4.5);
    c.run(2);
    expect(gate(c.host)).toBeLessThan(0.1);
    c.freeze();
    c.guest.damage(1000);
    c.run(DOWNED_SECONDS + 3);
    // The guest is back at the checkpoint, outside; the host is alive inside: shut.
    expect(c.guest.dead).toBe(false);
    expect(c.guest.state().x).toBeLessThan(18);
    expect(gate(c.host)).toBeLessThan(0.1);
    // The host goes down inside: nobody alive is inside any more (the guest is up outside): it opens.
    c.host.damage(1000);
    c.run(1.5);
    expect(c.host.dead).toBe(true);
    expect(gate(c.host)).toBeGreaterThan(0.9);
    expect(c.host.storyRunner.fired.has('lock')).toBe(false);
  });

  it('a door shut ahead of the team (a trap, nobody beyond it) stays shut when someone goes down on the near side', { timeout: 60_000 }, () => {
    const c = new Coop(arenaHall(true));
    c.run(1);
    c.walkTo(c.host, 14.5, 5.5);
    c.walkTo(c.guest, 16.5, 5.5);
    c.run(1.5);
    expect(gate(c.host)).toBeGreaterThan(0.9);
    // The guest walks to the alcove: the trap shuts the door ahead of both.
    c.walkTo(c.guest, 15.5, 8.5);
    c.run(2);
    expect(c.host.storyRunner.fired.has('trap')).toBe(true);
    expect(gate(c.host)).toBeLessThan(0.1);
    c.guest.damage(1000);
    c.run(DOWNED_SECONDS + 3);
    expect(c.guest.dead).toBe(false);
    expect(gate(c.host)).toBeLessThan(0.1);
    expect(c.host.storyRunner.fired.has('trap')).toBe(true);
  });
});
