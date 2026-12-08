import { describe, expect, it } from 'vitest';
import { DEFAULT_MULTIPLAYER } from '../project/multiplayer';
import { makeFighter, type Fighter } from '../runtime/fighters';
import { Match, type MatchHost, type MatchSetup, type RosterEntry } from '../runtime/match';
import { packCode, unpackCode } from './codes';
import { GuestLobby, HostLobby, packageHash, type NetGame } from './lobby';
import { pipePair } from './peer';
import { NET_PROTOCOL, type NetEvent, type NetLink, type NetSnapshot, type NetState } from './protocol';

// A description like the one Chrome makes for a game connection (addresses gathered).
const OFFER = [
  'v=0',
  'o=- 4611731400430051336 2 IN IP4 127.0.0.1',
  's=-',
  't=0 0',
  'a=group:BUNDLE 0',
  'a=extmap-allow-mixed',
  'a=msid-semantic: WMS',
  'm=application 9 UDP/DTLS/SCTP webrtc-datachannel',
  'c=IN IP4 0.0.0.0',
  'a=candidate:1467250027 1 udp 2122260223 192.168.1.20 53412 typ host generation 0 network-id 1',
  'a=candidate:1467250027 2 udp 2122260222 192.168.1.20 53413 typ host generation 0 network-id 1',
  'a=candidate:435653019 1 tcp 1518280447 192.168.1.20 9 typ host tcptype active generation 0 network-id 1',
  'a=candidate:842163049 1 udp 1686052607 203.0.113.7 53412 typ srflx raddr 192.168.1.20 rport 53412 generation 0 network-id 1',
  'a=ice-ufrag:aB3d',
  'a=ice-pwd:2vR9kLmNoPqRsTuVwXyZ0123',
  'a=ice-options:trickle',
  'a=fingerprint:sha-256 0A:1B:2C:3D:4E:5F:60:71:82:93:A4:B5:C6:D7:E8:F9:0A:1B:2C:3D:4E:5F:60:71:82:93:A4:B5:C6:D7:E8:F9',
  'a=setup:actpass',
  'a=mid:0',
  'a=sctp-port:5000',
  'a=max-message-size:262144',
  '',
].join('\r\n');

describe('join codes', () => {
  it('pack a connection description into a short code and back', () => {
    const code = packCode('invite', OFFER);
    expect(code).toMatch(/^SFM1-I-[A-Za-z0-9_-]+$/);
    expect(code.length).toBeLessThan(320);
    const back = unpackCode(` ${code.slice(0, 40)}\n${code.slice(40)} `);
    expect(back.kind).toBe('invite');
    expect(back.addresses).toBe(2);
    expect(back.sdp).toContain('a=ice-ufrag:aB3d');
    expect(back.sdp).toContain('a=ice-pwd:2vR9kLmNoPqRsTuVwXyZ0123');
    expect(back.sdp).toContain('a=fingerprint:sha-256 0A:1B:2C:3D:4E:5F:60:71:82:93:A4:B5:C6:D7:E8:F9:0A:1B:2C:3D:4E:5F:60:71:82:93:A4:B5:C6:D7:E8:F9');
    expect(back.sdp).toContain('a=setup:actpass');
    expect(back.sdp).toMatch(/a=candidate:\d+ 1 udp \d+ 192\.168\.1\.20 53412 typ host/);
    expect(back.sdp).toMatch(/a=candidate:\d+ 1 udp \d+ 203\.0\.113\.7 53412 typ srflx raddr 0\.0\.0\.0 rport 0/);
    // Only UDP, component 1.
    expect(back.sdp).not.toContain('tcp');
    expect(back.sdp).not.toContain('53413');
    const reply = packCode('reply', OFFER.replace('a=setup:actpass', 'a=setup:active'));
    expect(unpackCode(reply).kind).toBe('reply');
    expect(unpackCode(reply).sdp).toContain('a=setup:active');
  });

  it('explain bad codes in plain words', () => {
    expect(() => unpackCode('hello')).toThrow(/not a join code/);
    expect(() => unpackCode('SFM2-I-abc')).toThrow(/different version/);
    expect(() => unpackCode('SFM1-I-abc')).toThrow(/damaged/);
  });
});

/** A stand-in for the Game: records what the lobby hands it. */
class FakeGame implements NetGame {
  net: NetLink | null = null;
  events: [number, NetEvent][] = [];
  states: [number, NetState][] = [];
  snaps: NetSnapshot[] = [];
  left: number[] = [];
  onNetEvent(from: number, ev: NetEvent) {
    this.events.push([from, ev]);
  }
  onNetState(from: number, st: NetState) {
    this.states.push([from, st]);
  }
  onNetSnapshot(snap: NetSnapshot) {
    this.snaps.push(snap);
  }
  fighterLeft(slot: number) {
    this.left.push(slot);
  }
}

const until = async (ok: () => boolean, ms = 2000) => {
  const end = Date.now() + ms;
  while (!ok()) {
    if (Date.now() > end) throw new Error('timed out');
    await new Promise((r) => setTimeout(r, 2));
  }
};

describe('online lobby', () => {
  it('a guest with another version gets the host’s copy, then both start the same map and talk', async () => {
    const pkg = new Uint8Array(70_000).map((_, i) => (i * 7) % 251);
    const host = new HostLobby('Ana', pkg, await packageHash(pkg));
    const [a, b] = pipePair();
    host.addGuest(a);
    let loaded: Uint8Array | null = null;
    const guest = new GuestLobby(b, '  Ben  ', 'another-version', async (bytes) => {
      loaded = bytes;
    });
    await until(() => guest.state === 'ready');
    expect(loaded).toEqual(pkg);
    expect(host.roster.map((r) => r.name)).toEqual(['Ana', 'Ben']);
    await until(() => host.allReady);
    await until(() => guest.roster.length === 2);
    expect(guest.slot).toBe(1);
    expect(guest.hostName).toBe('Ana');

    host.addBot('hard');
    const started: unknown[] = [];
    guest.onStart = (info) => started.push(info);
    const mine = host.start({ mode: 'deathmatch', levelId: 'map1', difficulty: 'medium', campaign: false });
    expect(mine.slot).toBe(0);
    expect(mine.roster).toHaveLength(3);
    await until(() => started.length === 1);
    expect(started[0]).toMatchObject({ slot: 1, levelId: 'map1', mode: 'deathmatch', seed: mine.seed });

    // Events from before the guest's game is ready are kept for it.
    const hg = new FakeGame();
    host.attach(hg);
    hg.net!.event({ k: 'msg', text: 'early' });
    await new Promise((r) => setTimeout(r, 10));
    const gg = new FakeGame();
    guest.attach(gg);
    expect(gg.events).toEqual([[0, { k: 'msg', text: 'early' }]]);
    // Both ways.
    gg.net!.event({ k: 'take', id: 'pk1' });
    gg.net!.state({ s: 1, x: 3, y: 4, z: 0, yaw: 0, pitch: 0, w: 1, hp: 100, ar: 0, d: 0, m: 0, n: 0 });
    hg.net!.event({ k: 'hurt', a: 10, by: 0, how: 'pistol' }, 1);
    hg.net!.snapshot({ t: 1, f: [], e: [], r: [], b: [], fx: [], snd: [] });
    await until(() => hg.events.length === 1 && hg.states.length === 1 && gg.events.length === 2 && gg.snaps.length === 1);
    expect(hg.events[0]).toEqual([1, { k: 'take', id: 'pk1' }]);
    expect(hg.states[0][0]).toBe(1);

    // The guest leaves during the game: the host's game is told.
    guest.leave();
    await until(() => hg.left.length === 1);
    expect(hg.left).toEqual([1]);
    host.back();
    expect(host.roster.map((r) => r.name)).toEqual(['Ana', 'Viper']);
  });

  it('refuses a guest with an older or newer game', async () => {
    const host = new HostLobby('Ana', new Uint8Array(10), 'h');
    const [a, b] = pipePair();
    host.addGuest(a);
    let closed = false;
    b.onmessage = () => {};
    b.onclose = () => (closed = true);
    b.send(JSON.stringify({ t: 'hello', name: 'Old', proto: NET_PROTOCOL + 1, hash: 'x' }));
    await until(() => closed, 3000);
    expect(host.roster).toHaveLength(1);
  });

  it('a guest with the same version starts straight away', async () => {
    const pkg = new Uint8Array([1, 2, 3]);
    const hash = await packageHash(pkg);
    const host = new HostLobby('Ana', pkg, hash);
    const [a, b] = pipePair();
    host.addGuest(a);
    let loads = 0;
    const guest = new GuestLobby(b, 'Ben', hash, async () => {
      loads++;
    });
    await until(() => guest.state === 'ready');
    expect(loads).toBe(0);
  });
});

describe('the match', () => {
  const roster: RosterEntry[] = [
    { slot: 0, name: 'Ana', color: 0, team: 0, bot: false },
    { slot: 1, name: 'Ben', color: 1, team: 1, bot: true },
    { slot: 2, name: 'Cy', color: 2, team: 0, bot: true },
  ];
  const setup = (mode: MatchSetup['mode'], patch: Partial<typeof DEFAULT_MULTIPLAYER> = {}): MatchSetup => ({
    mode,
    role: 'host',
    online: false,
    localSlot: 0,
    roster,
    settings: { ...structuredClone(DEFAULT_MULTIPLAYER), enabled: true, ...patch },
  });
  const world = (fighters: Fighter[]) => {
    const said: string[] = [];
    let enemies = 0;
    let spawned = 0;
    let over = 0;
    const host: MatchHost = {
      time: 0,
      rand: () => 0.5,
      fighters: () => fighters,
      enemiesAlive: () => enemies,
      spawnEnemy: () => {
        enemies++;
        spawned++;
        return true;
      },
      revive: (f) => {
        f.dead = false;
      },
      restoreItems: () => {},
      announce: (t) => said.push(t),
      over: () => over++,
    };
    return {
      host,
      said,
      kill: (n: number) => (enemies = Math.max(0, enemies - n)),
      get spawned() {
        return spawned;
      },
      get over() {
        return over;
      },
    };
  };
  const fighters = () => roster.map((r) => makeFighter(r.slot, r.name, r.color, r.team, r.slot ? 'bot' : 'local'));

  it('deathmatch: kills count, a suicide costs one, and the kill limit ends it', () => {
    const fs = fighters();
    const w = world(fs);
    const m = new Match(setup('deathmatch', { deathmatch: { ...DEFAULT_MULTIPLAYER.deathmatch, fragLimit: 2 } }), w.host);
    m.died(fs[1], fs[0], 'shotgun');
    expect(fs[0].frags).toBe(1);
    expect(fs[1].deaths).toBe(1);
    expect(w.said.at(-1)).toBe('Ana killed Ben (shotgun).');
    m.died(fs[0], fs[0], 'blew themselves up');
    expect(fs[0].frags).toBe(0);
    m.died(fs[2], fs[1], 'pistol');
    m.died(fs[0], fs[1], 'pistol');
    expect(m.phase).toBe('over');
    expect(w.over).toBe(1);
    expect(m.status().result).toMatch(/Ben wins/);
  });

  it('team deathmatch: team mates are safe without friendly fire, and team scores add up', () => {
    const fs = fighters();
    const m = new Match(setup('team'), world(fs).host);
    expect(m.canHurt(fs[0], fs[2])).toBe(false);
    expect(m.canHurt(fs[0], fs[1])).toBe(true);
    m.died(fs[1], fs[0], 'rifle');
    m.died(fs[1], fs[2], 'rifle');
    expect(m.status().teamScores).toEqual([2, 0]);
  });

  it('co-op: players cannot hurt each other, and come back after the wait', () => {
    const fs = fighters();
    // TDY: new games now have "down, not out" (revive) on, which makes a hit player wait to be revived instead; this is
    // about coming back after the wait, so it turns revive off as games made before it have it.
    const m = new Match(setup('coop', { coop: { ...DEFAULT_MULTIPLAYER.coop, revive: false } }), world(fs).host);
    expect(m.canHurt(fs[0], fs[1])).toBe(false);
    expect(m.respawnDelay(fs[0])).toBe(DEFAULT_MULTIPLAYER.coop.respawnTime);
  });

  it('horde: a rest, then waves that grow; the dead come back when a wave is beaten', () => {
    const fs = fighters();
    const w = world(fs);
    const m = new Match(setup('horde', { horde: { ...DEFAULT_MULTIPLAYER.horde, firstWave: 4, growth: 50, waves: 2, bossEvery: 2 } }), w.host);
    expect(m.phase).toBe('break');
    for (let i = 0; i < 6 * 60; i++) m.tick(1 / 60);
    expect(m.wave).toBe(1);
    for (let i = 0; i < 10 * 60; i++) m.tick(1 / 60);
    expect(w.spawned).toBe(4);
    fs[1].dead = true;
    m.died(fs[1], null, 'was killed by a zombie');
    expect(m.respawnDelay(fs[1])).toBe(Infinity);
    w.kill(99);
    m.tick(1 / 60);
    expect(m.phase).toBe('break');
    expect(fs[1].dead).toBe(false);
    // Wave 2: the horde director's plan (MPH: it shapes each wave's size and pace, so not simply 4 × 1.5), and a boss.
    for (let i = 0; i < 30 * 60; i++) m.tick(1 / 60);
    expect(m.wave).toBe(2);
    const plan = (m as unknown as { plan: { count: number; boss: boolean } }).plan;
    expect(plan.boss).toBe(true);
    for (let i = 0; i < 60 * 60 && w.spawned < 4 + plan.count + 1; i++) m.tick(1 / 60);
    expect(w.spawned).toBe(4 + plan.count + 1);
    w.kill(99);
    m.tick(1 / 60);
    expect(m.phase).toBe('over');
    expect(m.status().result).toMatch(/All 2 waves/);
  });
});
