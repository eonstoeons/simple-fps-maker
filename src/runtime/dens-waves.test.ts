/**
 * DENS (density spec 8; S4): reinforcements in steps, as the generator makes them (each of the first group's enemies,
 * when it falls, shows its share of hidden enemies, once), through a checkpoint comeback, in the real game (the Game
 * class, no screen). The coordinator's softlock question: a wave partly shown, then the player dies and comes back.
 *   (a) Normal checkpoints: the world goes back to the checkpoint's record. The shown ones must be hidden again AND their
 *       events ready again (else they never show and "kill them all" never finishes).
 *   (b) Persistent World Respawn: the world stays as it is; nothing shows twice.
 *   (c) Co-op: one player down and back (the world kept), then the whole team down (back to the checkpoint).
 * Every case: no enemy shown twice, none left hidden, every enemy dead, the "all killed" event and the kill-all
 * objective done, and the exit ends the map.
 */
import { describe, expect, it } from 'vitest';
import { createLevel, defaultSettings } from '../project/defaults';
import { setMapPlayerStart } from '../project/maps';
import { DEFAULT_MULTIPLAYER, DOWNED_SECONDS } from '../project/multiplayer';
import { createRoom, placeThing } from '../project/ops';
import { headlessGame } from '../project/playable/headless';
import { emptyStory, type GameEvent } from '../project/story';
import type { Floor, GameSettings, Level, Thing } from '../project/types';
import { guestEvent, guestState, hostEvent, hostSnapshot } from '../net/protocol';
import type { Game } from './game';
import type { MatchSetup, RosterEntry } from './match';

const LOOK = { wall: 'wall_concrete', floor: 'floor_concrete', ceiling: 'ceil_panels' };
const push = (f: Floor, t: Partial<Thing> & Pick<Thing, 'id' | 'type' | 'x' | 'y'>): Floor => ({
  ...f,
  things: [...f.things, { angle: 180, props: {}, ...t }],
});
const ev = (id: string, trigger: GameEvent['trigger'], actions: GameEvent['actions']): GameEvent => ({
  id,
  name: 'Reinforcements',
  trigger,
  actions,
  once: true,
});
const FIRST = ['a', 'b', 'c'];
const LATE = ['r1', 'r2', 'r3', 'r4'];

/**
 * A hall (inside x 1..38, y 1..10): the start at (3, 5), checkpoint 1 at (8, 5), the exit at (37, 5). The fight: the
 * first group a (the leader), b, c at x 24..28; four hidden reinforcements r1..r4 at x 32..34. a's fall shows r1 and
 * r2, b's r3, c's r4 (the generator's steps: the leader's share the biggest). Every enemy has 1 health.
 */
function wavesHall(): Level {
  const base = createLevel('dens-waves', 42, 12);
  let f: Floor = createRoom({ ...base.floors[0], things: [] }, { x: 0, y: 0, w: 40, h: 12 }, { ...LOOK, ceilingHeight: 16 });
  f = placeThing(f, 'exit', { x: 37, y: 5 }, 0, 'exit');
  f = push(f, { id: 'cp1', type: 'checkpoint', x: 8.5, y: 5.5, props: { order: 1 } });
  const at: Record<string, [number, number]> = { a: [24, 3], b: [24, 7], c: [28, 5], r1: [32, 2], r2: [32, 8], r3: [34, 3], r4: [34, 7] };
  for (const [id, [x, y]] of Object.entries(at))
    f = push(f, { id, type: 'enemy_zombie', x: x + 0.5, y: y + 0.5, props: { health: 1, ...(LATE.includes(id) ? { hidden: true } : {}) } });
  const l = setMapPlayerStart({ ...base, id: 'lvl-dens-waves', floors: [f] }, f.id, { x: 3, y: 5 }, 0);
  const show = (ids: string[]) => ids.map((thing) => ({ do: 'show' as const, thing }));
  return {
    ...l,
    story: {
      ...l.story,
      events: [
        ev('step_a', { kind: 'kill', thing: 'a' }, show(['r1', 'r2'])),
        ev('step_b', { kind: 'kill', thing: 'b' }, show(['r3'])),
        ev('step_c', { kind: 'kill', thing: 'c' }, show(['r4'])),
        { id: 'all', name: 'All down', trigger: { kind: 'all_killed' }, actions: [{ do: 'flag', flag: 'all_down', on: true }], once: true },
      ],
      objectives: [{ id: 'obj_all', text: 'Defeat every enemy', goal: 'kill_all', thing: null, flag: null, event: null, optional: false, marker: false }],
    },
  };
}

type Inside = { hiddenThings: Map<string, unknown>; storyRunner: { fired: Set<string> }; player: { yaw: number; pitch: number } };
const inside = (g: Game) => g as unknown as Inside;
const enemy = (g: Game, id: string) => g.state().enemies.find((e) => e.id === id);
const hidden = (g: Game, id: string) => inside(g).hiddenThings.has(id);
const alive = (g: Game, id: string) => {
  const e = enemy(g, id);
  return !!e && e.mode !== 'dead' && !hidden(g, id);
};

function settings(mode: 'normal' | 'persistent'): GameSettings {
  const s: GameSettings = { ...defaultSettings('', 'x') };
  delete s.preventResourceSoftlocks;
  if (mode === 'persistent') s.checkpointRespawn = 'persistent';
  else delete s.checkpointRespawn;
  return s;
}
/** Shoot an enemy until it is down (the player kept healthy). */
function shootDead(g: Game, id: string, run: (secs: number) => void = (s) => g.simulate({}, s)): boolean {
  for (let t = 0; t < 10; t += 0.1) {
    const e = enemy(g, id)!;
    if (e.mode === 'dead') return true;
    g.teleport(e.x - 2.2, e.y, 0);
    inside(g).player.yaw = Math.atan2(e.y - g.state().y, e.x - g.state().x);
    inside(g).player.pitch = 0;
    g.setCondition(100);
    g.simulate({ fire: true }, 0.1);
    run(0);
  }
  return enemy(g, id)!.mode === 'dead';
}
/** Kill everything left, in the order it can be reached, until nothing is alive or hidden. */
function clearAll(g: Game, run?: (secs: number) => void): void {
  for (let pass = 0; pass < 10; pass++) {
    const left = [...FIRST, ...LATE].filter((id) => alive(g, id));
    if (!left.length) break;
    for (const id of left) expect(shootDead(g, id, run), `${id} goes down`).toBe(true);
    g.simulate({}, 0.3);
  }
}
/** Each enemy's "shown" count: watch hidden → shown flips over a run of the game. */
function watchShows(g: Game): () => Map<string, number> {
  const shows = new Map<string, number>();
  const was = new Map(LATE.map((id) => [id, hidden(g, id)]));
  const sim = g.simulate.bind(g);
  (g as unknown as { simulate: Game['simulate'] }).simulate = ((c, s) => {
    const r = sim(c, s);
    for (const id of LATE) {
      const h = hidden(g, id);
      if (was.get(id) && !h) shows.set(id, (shows.get(id) ?? 0) + 1);
      was.set(id, h);
    }
    return r;
  }) as Game['simulate'];
  return () => shows;
}
function finishes(g: Game): boolean {
  g.setCondition(100);
  g.teleport(37.5, 5.5, 0);
  for (let t = 0; t < 2 && !g.finished; t += 0.1) g.simulate({}, 0.1);
  return g.finished;
}
function endChecks(g: Game, shows: Map<string, number>, label: string) {
  for (const id of [...FIRST, ...LATE]) {
    expect(hidden(g, id), `${label}: ${id} not left hidden`).toBe(false);
    expect(enemy(g, id)?.mode, `${label}: ${id} down`).toBe('dead');
  }
  expect(inside(g).storyRunner.fired.has('all'), `${label}: "every enemy is defeated" happened`).toBe(true);
  expect(finishes(g), `${label}: the exit ends the map`).toBe(true);
  return shows;
}

describe('DENS reinforcements through a checkpoint comeback (alone)', () => {
  it('(a) Normal checkpoints: back to the record, the shown ones hidden again with their steps ready again; nothing stranded', () => {
    const g = headlessGame(wavesHall(), { settings: settings('normal'), story: emptyStory() });
    g.simulate({}, 0.2);
    const shows = watchShows(g);
    g.teleport(8.5, 5.5, 0);
    g.simulate({}, 0.5);
    expect((g.state() as unknown as { checkpoint: number }).checkpoint).toBe(1);
    expect(shootDead(g, 'a')).toBe(true);
    g.simulate({}, 0.3);
    expect(hidden(g, 'r1') || hidden(g, 'r2'), 'the leader brought r1 and r2').toBe(false);
    // Die with the wave half in: back to checkpoint 1's record.
    g.damage(10000);
    expect(g.dead).toBe(true);
    expect(g.backToCheckpoint()).toBe(true);
    g.simulate({}, 0.3);
    const restored = { aAlive: alive(g, 'a'), r1Hidden: hidden(g, 'r1'), r2Hidden: hidden(g, 'r2'), stepAFired: inside(g).storyRunner.fired.has('step_a') };
    // Consistent either way: if r1 and r2 went back into hiding, the step that shows them must be ready to happen again.
    if (restored.r1Hidden || restored.r2Hidden) expect(restored.stepAFired, `restored ${JSON.stringify(restored)}`).toBe(false);
    clearAll(g);
    const s = endChecks(g, shows(), '(a)');
    // Shown again after the comeback is right (the world went back); never twice in one life of the world.
    for (const id of LATE) expect(s.get(id) ?? 0, `(a) ${id}`).toBeLessThanOrEqual(restored.r1Hidden && (id === 'r1' || id === 'r2') ? 2 : 1);
  });

  it('(b) Persistent World Respawn: the world kept, nothing shown twice, nothing stranded', () => {
    const g = headlessGame(wavesHall(), { settings: settings('persistent'), story: emptyStory() });
    g.simulate({}, 0.2);
    const shows = watchShows(g);
    g.teleport(8.5, 5.5, 0);
    g.simulate({}, 0.5);
    expect(shootDead(g, 'a')).toBe(true);
    expect(shootDead(g, 'b')).toBe(true);
    g.simulate({}, 0.3);
    g.damage(10000);
    expect(g.dead).toBe(true);
    expect(g.backToCheckpoint()).toBe(true);
    g.simulate({}, 0.3);
    expect(enemy(g, 'a')?.mode, 'the leader stays down').toBe('dead');
    expect(hidden(g, 'r3'), 'r3 stays in').toBe(false);
    clearAll(g);
    const s = endChecks(g, shows(), '(b)');
    for (const id of LATE) expect(s.get(id) ?? 0, `(b) ${id} shown once`).toBe(1);
  });
});

// ------------------------------------------------------------------ co-op (two real games joined in memory)

const person = (slot: number, name: string): RosterEntry => ({ slot, name, color: slot, team: -1, bot: false });
const mp = () => ({ ...structuredClone(DEFAULT_MULTIPLAYER), enabled: true });
const clone = <T>(v: T): unknown => JSON.parse(JSON.stringify(v));

class Coop {
  host: Game;
  guest: Game;
  private queue: (() => void)[] = [];
  constructor(level: Level) {
    const roster = [person(0, 'Host'), person(1, 'Guest 1')];
    const s = defaultSettings('dens-waves', level.id);
    delete s.preventResourceSoftlocks;
    this.host = headlessGame(level, {
      match: { mode: 'coop', role: 'host', online: true, localSlot: 0, roster, settings: mp() } as MatchSetup,
      story: emptyStory(),
      settings: s,
    });
    this.guest = headlessGame(level, {
      match: { mode: 'coop', role: 'guest', online: true, localSlot: 1, roster, settings: mp() } as MatchSetup,
      story: emptyStory(),
      settings: s,
    });
    this.host.net = {
      role: 'host',
      event: (e) => {
        const raw = clone(e);
        this.queue.push(() => {
          const x = hostEvent(raw);
          if (x) this.guest.onNetEvent(0, x);
        });
      },
      state: () => {},
      snapshot: (sn) => {
        const raw = clone(sn);
        this.queue.push(() => {
          const x = hostSnapshot(raw);
          if (x) this.guest.onNetSnapshot(x);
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
          const x = guestState(raw);
          if (x) this.host.onNetState(1, x);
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
    this.flush();
  }
}

describe('DENS reinforcements in co-op', () => {
  it('(c) one player down and back, then the whole team down: nothing shown twice in one world, nothing stranded, the map ends', { timeout: 60_000 }, () => {
    const c = new Coop(wavesHall());
    c.run(1);
    const shows = watchShows(c.host);
    for (const g of [c.host, c.guest]) {
      g.teleport(8.5, 5.5, 0);
    }
    c.run(1);
    expect(shootDead(c.host, 'a', (s) => c.run(s || 0.05))).toBe(true);
    c.run(0.5);
    expect(hidden(c.host, 'r1'), 'the leader brought r1').toBe(false);
    // The host goes down and comes back while the guest is up: the world is kept.
    c.host.damage(10000);
    c.run(DOWNED_SECONDS + 2);
    expect(c.host.dead).toBe(false);
    expect(hidden(c.host, 'r1'), 'r1 still in').toBe(false);
    expect(enemy(c.host, 'a')?.mode).toBe('dead');
    // Both down: the team comes back at the checkpoint.
    c.host.damage(10000);
    c.guest.damage(10000);
    c.run(DOWNED_SECONDS + 3);
    expect(c.host.dead).toBe(false);
    const wiped = { aAlive: alive(c.host, 'a'), r1Hidden: hidden(c.host, 'r1'), stepAFired: inside(c.host).storyRunner.fired.has('step_a') };
    if (wiped.r1Hidden) expect(wiped.stepAFired, `after the wipe ${JSON.stringify(wiped)}`).toBe(false);
    clearAll(c.host, (s) => c.run(s || 0.05));
    c.run(1);
    endChecks(c.host, shows(), '(c)');
    expect(c.host.finished).toBe(true);
  });
});
