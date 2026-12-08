/**
 * Online games: what arrives from another computer is checked before the game
 * sees it, the lobby survives bad messages, and players who leave at awkward
 * moments are let go.
 */
import { describe, expect, it } from 'vitest';
import type { GameEvent } from '../project/story';
import { StoryRunner, type StoryHost } from '../runtime/storyRunner';
import { GuestLobby, HostLobby, packageHash, type NetGame } from './lobby';
import { pipePair } from './peer';
import {
  MAX_HIT,
  NET_PROTOCOL,
  guestEvent,
  guestState,
  hostEvent,
  hostSnapshot,
  type NetEvent,
  type NetLink,
  type NetSnapshot,
  type NetState,
} from './protocol';

class FakeGame implements NetGame {
  net: NetLink | null = null;
  events: [number, NetEvent][] = [];
  states: [number, NetState][] = [];
  left: number[] = [];
  onNetEvent(from: number, ev: NetEvent) {
    this.events.push([from, ev]);
  }
  onNetState(from: number, st: NetState) {
    this.states.push([from, st]);
  }
  onNetSnapshot(_snap: NetSnapshot) {}
  fighterLeft(slot: number) {
    this.left.push(slot);
  }
}

const until = async (ok: () => boolean, ms = 3000) => {
  const end = Date.now() + ms;
  while (!ok()) {
    if (Date.now() > end) throw new Error('timed out');
    await new Promise((r) => setTimeout(r, 2));
  }
};
const settle = () => new Promise((r) => setTimeout(r, 20));

const GOOD_STATE = { s: 1, x: 3, y: 4, z: 0, yaw: 0, pitch: 0, w: 1, hp: 100, ar: 0, d: 0, m: 0, n: 0 };

describe('what a guest may tell the host', () => {
  it('only the events a guest sends, never the host’s own (keys, items, messages, the end of the match)', () => {
    for (const ev of [
      { k: 'key', color: 'red' },
      { k: 'give', id: 'shotgun' },
      { k: 'msg', text: 'FORGED: Hosty was kicked' },
      { k: 'over', status: { result: 'Guesty wins' } },
      { k: 'hurt', a: 10, by: 0, how: '' },
      { k: 'revive' },
      { k: 'finish' },
      { k: 'sw', id: 'lever', on: true, pressed: 0 },
      { k: 'nonsense' },
    ])
      expect(guestEvent(ev), ev.k).toBeNull();
    expect(guestEvent({ k: 'take', id: 'pk1' })).toEqual({ k: 'take', id: 'pk1' });
    expect(guestEvent({ k: 'exit' })).toEqual({ k: 'exit' });
    expect(guestEvent({ k: 'story', id: 'idol', how: 'artifact' })).toEqual({ k: 'story', id: 'idol', how: 'artifact' });
    expect(guestEvent({ k: 'heal', id: 'st1', need: 80 })).toEqual({ k: 'heal', id: 'st1', need: 80 });
  });

  it('drops malformed events, and numbers that are not numbers', () => {
    for (const ev of [
      null,
      5,
      'hit',
      [],
      { k: 'rocket' },
      { k: 'rocket', x: 1, y: 1, z: 0, vx: 'fast', vy: 0, vz: 0 },
      { k: 'hit', what: 'fighter', id: '0', a: 'x', how: 'pistol' },
      { k: 'hit', what: 'fighter', id: '0', a: NaN, how: 'pistol' },
      { k: 'hit', what: 'fighter', id: '0', a: Infinity, how: 'pistol' },
      { k: 'hit', what: 'player', id: '0', a: 10, how: 'pistol', w: 'pistol', s: 1 },
      // A hit names the weapon and the shot it came from.
      { k: 'hit', what: 'fighter', id: '0', a: 10, how: 'pistol' },
      { k: 'hit', what: 'fighter', id: '0', a: 10, how: 'pistol', w: 'pistol', s: -1 },
      { k: 'hit', what: 'fighter', id: '0', a: 10, how: 'pistol', w: 5, s: 1 },
      { k: 'use', x: 1, y: null, z: 0, yaw: 0 },
      { k: 'take', id: 7 },
      { k: 'died', by: 'host', how: '' },
      { k: 'died', by: 0.5, how: '' },
      { k: 'story', id: 'idol', how: 'steal' },
      { k: 'heal', id: 'st1', need: '100' },
    ])
      expect(guestEvent(ev), JSON.stringify(ev)).toBeNull();
  });

  it('keeps damage between 0 and the most one hit may do, and passes on only the parts it knows', () => {
    expect(guestEvent({ k: 'hit', what: 'enemy', id: 'z1', a: 1e9, how: 'pistol', w: 'pistol', s: 3, extra: 'x' })).toEqual({
      k: 'hit',
      what: 'enemy',
      id: 'z1',
      a: MAX_HIT,
      how: 'pistol',
      w: 'pistol',
      s: 3,
    });
    expect(guestEvent({ k: 'hit', what: 'barrel', id: 'b1', a: -50, w: 'shotgun', s: 0 })).toEqual({
      k: 'hit',
      what: 'barrel',
      id: 'b1',
      a: 0,
      how: '',
      w: 'shotgun',
      s: 0,
    });
    const r = guestEvent({ k: 'rocket', x: 1, y: 2, z: 0, vx: 1e6, vy: 0, vz: 0, w: 'rocket', p: 9, b: 4 });
    expect(r).toMatchObject({ k: 'rocket', vx: 100, p: 1, b: 4 });
    // A weapon library weapon's long id comes through; a page of text does not.
    const long = 'pack_' + 'x'.repeat(60);
    expect(guestEvent({ k: 'hit', what: 'enemy', id: 'z1', a: 5, w: long, s: 1 })).toMatchObject({ w: long });
    expect(guestEvent({ k: 'rocket', x: 1, y: 2, z: 0, vx: 1, vy: 0, vz: 0, w: long })).toMatchObject({ w: long });
    expect(guestEvent({ k: 'hit', what: 'enemy', id: 'z1', a: 5, w: 'x'.repeat(500), s: 1 })).toBeNull();
  });

  it('a state with a text coordinate is dropped; health and armor are kept in range', () => {
    expect(guestState(null)).toBeNull();
    expect(guestState({ ...GOOD_STATE, x: 'x' })).toBeNull();
    expect(guestState({ ...GOOD_STATE, y: NaN })).toBeNull();
    expect(guestState({ ...GOOD_STATE, s: -1 })).toBeNull();
    expect(guestState({ ...GOOD_STATE, hp: 99999, ar: -3, d: 'yes' })).toEqual({ ...GOOD_STATE, hp: 1000, ar: 0, d: 0 });
  });

  it('a guest takes from the host only what the host sends', () => {
    expect(hostEvent({ k: 'take', id: 'pk1' })).toBeNull();
    expect(hostEvent({ k: 'hurt', a: 'lots', by: 0, how: '' })).toBeNull();
    expect(hostEvent({ k: 'light', level: 5 })).toEqual({ k: 'light', level: 5 });
    expect(hostEvent({ k: 'hide', id: 'z1' })).toEqual({ k: 'hide', id: 'z1' });
    expect(hostSnapshot({ t: 1, f: [], e: [], r: [], b: [], fx: [], snd: [] })).not.toBeNull();
    expect(hostSnapshot({ t: 1, f: null })).toBeNull();
  });
});

describe('the lobby and bad messages', () => {
  it('a hello whose name is not text does not break the host, and the player gets a plain name', async () => {
    const host = new HostLobby('Ana', new Uint8Array([1]), 'h');
    const [a, b] = pipePair();
    host.addGuest(a);
    b.onmessage = () => {};
    expect(() => a.onmessage(JSON.stringify({ t: 'hello', name: 5, proto: NET_PROTOCOL, hash: 'h' }), true)).not.toThrow();
    expect(host.roster.map((r) => r.name)).toEqual(['Ana', 'Player']);
  });

  it('a player with another version is refused, and the host is told', async () => {
    const host = new HostLobby('Ana', new Uint8Array([1]), 'h');
    const notes: string[] = [];
    host.onNote = (t) => notes.push(t);
    const [a, b] = pipePair();
    host.addGuest(a);
    const said: string[] = [];
    b.onmessage = (m) => said.push(m);
    a.onmessage(JSON.stringify({ t: 'hello', name: 'Old Ben', proto: NET_PROTOCOL - 1, hash: 'x' }), true);
    await until(() => said.length > 0);
    expect(said.map((m) => JSON.parse(m).t)).toEqual(['refuse']);
    expect(host.roster.map((r) => r.name)).toEqual(['Ana']);
    expect(notes).toEqual(['Old Ben could not join: their copy of the game is another version. Both players need the same Simple FPS Maker - Retro version.']);
  });

  it('malformed or host-only messages from a guest never reach the game, and never throw', async () => {
    const pkg = new Uint8Array([1, 2, 3]);
    const hash = await packageHash(pkg);
    const host = new HostLobby('Ana', pkg, hash);
    const [a, b] = pipePair();
    host.addGuest(a);
    new GuestLobby(b, 'Ben', hash, async () => {});
    await until(() => host.allReady && host.roster.length === 2);
    host.start({ mode: 'deathmatch', levelId: 'map1', difficulty: 'medium', campaign: false });
    const game = new FakeGame();
    host.attach(game);
    const raw = (m: unknown, reliable = true) => expect(() => a.onmessage(typeof m === 'string' ? m : JSON.stringify(m), reliable)).not.toThrow();
    raw('{not json');
    raw('null');
    raw({ t: 'st', st: null });
    raw({ t: 'ev', ev: null });
    raw({ t: 'ev', ev: { k: 'rocket' } });
    raw({ t: 'st', st: { ...GOOD_STATE, x: 'x' } });
    raw({ t: 'ev', ev: { k: 'key', color: 'red' } });
    raw({ t: 'ev', ev: { k: 'over', status: {} } });
    raw({ t: 'ev', ev: { k: 'hit', what: 'fighter', id: '0', a: 'x', how: 'pistol' } });
    // Events come on the reliable channel only.
    raw({ t: 'ev', ev: { k: 'noise' } }, false);
    expect(game.events).toEqual([]);
    expect(game.states).toEqual([]);
    raw({ t: 'ev', ev: { k: 'take', id: 'pk1' } });
    raw({ t: 'st', st: GOOD_STATE }, false);
    expect(game.events).toEqual([[1, { k: 'take', id: 'pk1' }]]);
    expect(game.states).toEqual([[1, GOOD_STATE]]);
  });

  it('a guest who leaves while the host is still loading the map is let go when the host’s game is ready', async () => {
    const pkg = new Uint8Array([1, 2, 3]);
    const hash = await packageHash(pkg);
    const host = new HostLobby('Ana', pkg, hash);
    const [a, b] = pipePair();
    host.addGuest(a);
    const guest = new GuestLobby(b, 'Ben', hash, async () => {});
    await until(() => host.allReady && host.roster.length === 2);
    host.addBot('easy');
    const info = host.start({ mode: 'horde', levelId: 'map1', difficulty: 'medium', campaign: false });
    expect(info.roster.map((r) => r.slot)).toEqual([0, 1, 2]);
    guest.leave();
    await until(() => !a.open);
    const game = new FakeGame();
    host.attach(game);
    expect(host.roster.map((r) => r.slot)).toEqual([0, 2]);
    // The guest's fighter goes (in horde it would count as alive forever); the bot stays.
    expect(game.left).toEqual([1]);
  });

  it('a closed lobby says nothing more (no stale "Ben left." in the next lobby)', async () => {
    const pkg = new Uint8Array([4, 5]);
    const hash = await packageHash(pkg);
    const host = new HostLobby('Ana', pkg, hash);
    const notes: string[] = [];
    host.onNote = (t) => notes.push(t);
    const [a, b] = pipePair();
    host.addGuest(a);
    new GuestLobby(b, 'Ben', hash, async () => {});
    await until(() => host.roster.length === 2);
    expect(notes).toEqual(['Ben joined.']);
    host.close();
    await until(() => !a.open, 2000);
    await settle();
    expect(notes).toEqual(['Ben joined.']);
  });

  it('a guest ignores host-only events that are malformed, and keeps playing', async () => {
    const pkg = new Uint8Array([9]);
    const hash = await packageHash(pkg);
    const host = new HostLobby('Ana', pkg, hash);
    const [a, b] = pipePair();
    host.addGuest(a);
    const guest = new GuestLobby(b, 'Ben', hash, async () => {});
    await until(() => host.allReady && guest.state === 'ready');
    host.start({ mode: 'coop', levelId: 'map1', difficulty: 'medium', campaign: false });
    await until(() => guest.state === 'playing');
    const game = new FakeGame();
    guest.attach(game);
    for (const m of [
      { t: 'ev', ev: null },
      { t: 'ev', ev: { k: 'take', id: 'pk1' } },
      { t: 'ev', ev: { k: 'hurt', a: 'x', by: 0, how: '' } },
      { t: 'sn', sn: null },
      { t: 'pkg', i: 1e9, d: 5 },
    ])
      a.send(JSON.stringify(m));
    a.send(JSON.stringify({ t: 'ev', ev: { k: 'light', level: 5 } }));
    await until(() => game.events.length > 0);
    expect(game.events).toEqual([[0, { k: 'light', level: 5 }]]);
  });
});

describe('map events in co-op', () => {
  it('an area goes off when any player walks in, not only the host', () => {
    let others: { x: number; y: number; floor: number }[] = [];
    const did: string[] = [];
    const host: StoryHost = {
      playerAt: () => ({ x: 1, y: 1, floor: 0 }),
      othersAt: () => others,
      floorIndex: () => 0,
      enemiesLeft: () => 1,
      act: (a) => did.push(a.do === 'flag' ? a.flag : a.do),
      camera: () => ({ x: 0, y: 0, z: 0, yaw: 0, pitch: 0 }),
      eyeAt: () => 0,
      walk: () => {},
      talking: () => false,
      stopTalk: () => {},
    };
    const area: GameEvent = {
      id: 'ev1',
      name: 'Guest area',
      once: true,
      trigger: { kind: 'enter', area: { floor: 'f0', x: 20, y: 14, w: 2, h: 2 } },
      actions: [{ do: 'flag', flag: 'guest_area', on: true }],
    } as GameEvent;
    const story = new StoryRunner(host, [area], []);
    story.tick(0.1);
    expect(did).toEqual([]);
    others = [{ x: 20.5, y: 14.5, floor: 0 }];
    story.tick(0.1);
    expect(did).toEqual(['guest_area']);
    expect(story.fired.has('ev1')).toBe(true);
  });
});
