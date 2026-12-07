/**
 * NET builder (spec §7): the lobby's rules with two ends of a pipe in one page. These check the lobby's own logic
 * (caps, bots making room, joining a map in progress, pings, plain refusals); the real two-browser games are in
 * tests/e2e/mpx-online.spec.ts.
 */
import { describe, expect, it } from 'vitest';
import { DEFAULT_MULTIPLAYER, enemyScale, normalizeMultiplayer } from '../project/multiplayer';
import { PLAYER_CAP } from '../project/mapTypes';
import type { RosterEntry } from '../runtime/match';
import { packCode, unpackCode } from './codes';
import { FULL, GuestLobby, HOST_LEFT, HostLobby, packageHash, type NetGame } from './lobby';
import { pipePair } from './peer';
import { guestEvent, hostEvent, type NetEvent, type NetLink, type NetSnapshot, type NetState } from './protocol';

class FakeGame implements NetGame {
  net: NetLink | null = null;
  events: [number, NetEvent][] = [];
  left: number[] = [];
  joined: RosterEntry[] = [];
  finished = false;
  onNetEvent(from: number, ev: NetEvent) {
    this.events.push([from, ev]);
  }
  onNetState(_from: number, _st: NetState) {}
  onNetSnapshot(_snap: NetSnapshot) {}
  fighterLeft(slot: number) {
    this.left.push(slot);
  }
  fighterJoined(entry: RosterEntry) {
    this.joined.push(entry);
    return {
      spawn: { x: 5.5, y: 6.5, z: 0, angle: 90 },
      sync: {
        k: 'sync',
        s: { keys: ['red'], hidden: [], taken: [], dead: [], gone: [], sw: [], charge: [], light: null, cp: null, enemies: [], drops: [] },
      } as NetEvent,
    };
  }
}

const until = async (ok: () => boolean, ms = 2000) => {
  const end = Date.now() + ms;
  while (!ok()) {
    if (Date.now() > end) throw new Error('timed out');
    await new Promise((r) => setTimeout(r, 5));
  }
};

async function join(host: HostLobby, name: string, hash: string, onStart?: GuestLobby['onStart']) {
  const [a, b] = pipePair();
  host.addGuest(a);
  const guest = new GuestLobby(b, name, hash, async () => {});
  if (onStart) guest.onStart = onStart;
  await until(() => guest.state === 'ready' || guest.state === 'playing' || guest.state === 'closed');
  return guest;
}

describe('player caps (spec §7.8)', () => {
  it('co-op takes 4, the other modes 8', () => {
    expect(PLAYER_CAP).toEqual({ coop: 4, deathmatch: 8, team: 8, horde: 8 });
  });

  it('bots make room for people; a game full of people turns the next one away plainly', async () => {
    const pkg = new Uint8Array([1]);
    const hash = await packageHash(pkg);
    const host = new HostLobby('Ana', pkg, hash);
    host.setTarget({ mode: 'coop', levelId: 'm', difficulty: 'medium', campaign: false });
    for (let i = 0; i < 6; i++) host.addBot('normal');
    // Co-op: 4 at most, people and bots together.
    expect(host.roster).toHaveLength(4);
    expect(host.full).toBe(true);
    expect(host.peopleFull).toBe(false);
    const ben = await join(host, 'Ben', hash);
    expect(ben.state).toBe('ready');
    expect(host.roster).toHaveLength(4);
    expect(host.roster.filter((r) => r.bot)).toHaveLength(2);
    await join(host, 'Cy', hash);
    await join(host, 'Di', hash);
    expect(
      host.roster
        .filter((r) => !r.bot)
        .map((r) => r.name)
        .sort(),
    ).toEqual(['Ana', 'Ben', 'Cy', 'Di']);
    expect(host.peopleFull).toBe(true);
    const ed = await join(host, 'Ed', hash);
    await until(() => ed.state === 'closed');
    expect(ed.closedWhy).toBe(FULL);
    expect(host.roster).toHaveLength(4);
    // Switching to deathmatch: room for 8.
    host.setTarget({ mode: 'deathmatch', levelId: 'm', difficulty: 'medium', campaign: false });
    expect(host.cap).toBe(8);
    expect(host.peopleFull).toBe(false);
    host.close();
  });

  it('choosing co-op with too many bots takes the newest bots out', () => {
    const host = new HostLobby('Ana', new Uint8Array(1), 'h');
    host.setTarget({ mode: 'deathmatch', levelId: 'm', difficulty: 'medium', campaign: false });
    for (let i = 0; i < 7; i++) host.addBot('easy');
    expect(host.roster).toHaveLength(8);
    host.setTarget({ mode: 'coop', levelId: 'm', difficulty: 'medium', campaign: false });
    expect(host.roster.map((r) => r.slot)).toEqual([0, 1, 2, 3]);
  });
});

describe('joining a map in progress (spec §7.1, §7.2)', () => {
  it('a guest who joins while the host plays starts that map where the host says, with the catch-up, and the other guests see them', async () => {
    const pkg = new Uint8Array([1, 2]);
    const hash = await packageHash(pkg);
    const host = new HostLobby('Ana', pkg, hash);
    host.setTarget({ mode: 'deathmatch', levelId: 'm', difficulty: 'medium', campaign: false });
    host.addBot('normal');
    const ben = await join(host, 'Ben', hash);
    const benStarts: unknown[] = [];
    ben.onStart = (info) => benStarts.push(info);
    host.start({ mode: 'deathmatch', levelId: 'm', difficulty: 'medium', campaign: false });
    const hg = new FakeGame();
    host.attach(hg);
    await until(() => benStarts.length === 1);
    const bg = new FakeGame();
    ben.attach(bg);
    // Cy comes in during the map.
    const cyStarts: { slot: number; late?: unknown; roster: RosterEntry[] }[] = [];
    const cy = await join(host, 'Cy', hash, (info) => cyStarts.push(info));
    await until(() => cyStarts.length === 1);
    expect(hg.joined.map((r) => r.name)).toEqual(['Cy']);
    expect(cyStarts[0].late).toEqual({ x: 5.5, y: 6.5, z: 0, angle: 90 });
    expect(cyStarts[0].roster.map((r) => r.name).sort()).toEqual(['Ana', 'Ben', 'Cy', 'Viper']);
    // The catch-up waits for Cy's game.
    const cg = new FakeGame();
    cy.attach(cg);
    expect(cg.events.some(([, e]) => e.k === 'sync')).toBe(true);
    // Ben's game gets Cy's fighter.
    await until(() => bg.joined.length === 1);
    expect(bg.joined[0].name).toBe('Cy');
    // Cy leaves: Ben's game loses the fighter, the host's too.
    cy.leave();
    await until(() => bg.left.includes(cyStarts[0].slot) && hg.left.includes(cyStarts[0].slot), 3000);
    host.close();
  });

  it('a map that is over takes nobody in: they wait for the next one', async () => {
    const pkg = new Uint8Array([3]);
    const hash = await packageHash(pkg);
    const host = new HostLobby('Ana', pkg, hash);
    host.start({ mode: 'coop', levelId: 'm', difficulty: 'medium', campaign: false });
    const hg = new FakeGame();
    hg.finished = true;
    host.attach(hg);
    let started = 0;
    await join(host, 'Ben', hash, () => started++);
    await new Promise((r) => setTimeout(r, 50));
    expect(started).toBe(0);
    expect(hg.joined).toEqual([]);
    host.back();
    host.start({ mode: 'coop', levelId: 'm', difficulty: 'medium', campaign: false });
    await until(() => started === 1);
    host.close();
  });

  it('a bot taken out to make room during the map leaves the host game', async () => {
    const pkg = new Uint8Array([4]);
    const hash = await packageHash(pkg);
    const host = new HostLobby('Ana', pkg, hash);
    host.setTarget({ mode: 'coop', levelId: 'm', difficulty: 'medium', campaign: false });
    host.addBot('easy');
    host.addBot('easy');
    host.addBot('easy');
    host.start({ mode: 'coop', levelId: 'm', difficulty: 'medium', campaign: false });
    const hg = new FakeGame();
    host.attach(hg);
    await join(host, 'Ben', hash);
    expect(hg.left).toEqual([3]);
    expect(hg.joined.map((r) => r.slot)).toEqual([3]);
    host.close();
  });
});

describe('team games (spec §7.2)', () => {
  it('a late joiner goes to the smaller team, and the host game gets them with that team', async () => {
    const pkg = new Uint8Array([8]);
    const hash = await packageHash(pkg);
    const host = new HostLobby('Ana', pkg, hash);
    host.setTarget({ mode: 'team', levelId: 'm', difficulty: 'medium', campaign: false });
    for (let i = 0; i < 3; i++) host.addBot('easy');
    for (const r of host.roster.filter((r) => r.bot)) host.setTeam(r.slot, 1);
    host.start({ mode: 'team', levelId: 'm', difficulty: 'medium', campaign: false });
    const hg = new FakeGame();
    host.attach(hg);
    await join(host, 'Ben', hash, () => {});
    await until(() => hg.joined.length === 1);
    expect(hg.joined[0]).toMatchObject({ name: 'Ben', team: 0 });
    host.close();
  });
});

describe('the guest hears plainly why it ended (spec §7.7)', () => {
  it('the host closing the game', async () => {
    const pkg = new Uint8Array([5]);
    const hash = await packageHash(pkg);
    const host = new HostLobby('Ana', pkg, hash);
    const ben = await join(host, 'Ben', hash);
    host.close();
    await until(() => ben.state === 'closed', 3000);
    expect(ben.closedWhy).toBe(HOST_LEFT);
  });

  it('being kicked', async () => {
    const pkg = new Uint8Array([6]);
    const hash = await packageHash(pkg);
    const host = new HostLobby('Ana', pkg, hash);
    const ben = await join(host, 'Ben', hash);
    host.remove(ben.slot);
    await until(() => ben.state === 'closed', 3000);
    expect(ben.closedWhy).toMatch(/removed you/);
    await until(() => host.roster.length === 1, 3000);
    host.close();
  });

  it('pings: the host measures each guest and tells everyone', async () => {
    const pkg = new Uint8Array([7]);
    const hash = await packageHash(pkg);
    const host = new HostLobby('Ana', pkg, hash);
    const ben = await join(host, 'Ben', hash);
    await until(() => (host.guests.get(ben.slot)?.ping ?? -1) >= 0, 5000);
    await until(() => ben.pings.has(ben.slot), 5000);
    host.close();
  });
});

describe('codes (spec §7.1, §7.7)', () => {
  const sdp = (u: string) =>
    [
      'v=0',
      'm=application 9 UDP/DTLS/SCTP webrtc-datachannel',
      'a=candidate:1 1 udp 2122260223 192.168.1.20 53412 typ host',
      `a=ice-ufrag:${u}`,
      'a=ice-pwd:2vR9kLmNoPqRsTuVwXyZ0123',
      'a=fingerprint:sha-256 0A:1B:2C:3D:4E:5F:60:71:82:93:A4:B5:C6:D7:E8:F9:0A:1B:2C:3D:4E:5F:60:71:82:93:A4:B5:C6:D7:E8:F9',
      'a=setup:actpass',
      '',
    ].join('\r\n');
  it('an invite carries when it was made; a reply carries which invite it answers', () => {
    const inv = unpackCode(packCode('invite', sdp('inv1')));
    expect(inv.id).toBe('inv1');
    expect(Math.abs((inv.made ?? 0) - Date.now() / 60_000)).toBeLessThan(2);
    const rep = unpackCode(packCode('reply', sdp('rep1'), 'inv1'));
    expect(rep.answers).toBe('inv1');
  });
});

describe('protocol: revive and catch-up messages are checked', () => {
  it('a guest may ask to revive a slot; only the host sends up and sync', () => {
    expect(guestEvent({ k: 'help', slot: 2 })).toEqual({ k: 'help', slot: 2 });
    expect(guestEvent({ k: 'help', slot: 'x' })).toBeNull();
    expect(guestEvent({ k: 'up', by: 0, hp: 50 })).toBeNull();
    expect(hostEvent({ k: 'up', by: 0, hp: 50 })).not.toBeNull();
    expect(hostEvent({ k: 'up', by: 0, hp: 'lots' })).toBeNull();
    expect(hostEvent({ k: 'sync', s: { keys: [] } })).toBeNull();
  });
});

describe('settings (spec §7.3, §7.5)', () => {
  it('new projects revive and scale; older files keep playing as before', () => {
    expect(DEFAULT_MULTIPLAYER.coop).toMatchObject({ revive: true, scaleEnemies: true, scaleHealth: 20, scaleCount: 15 });
    const old = normalizeMultiplayer({ enabled: true, coop: { friendlyFire: false, respawnTime: 5, keepWeapons: true } });
    expect(old.coop).toMatchObject({ revive: false, scaleEnemies: false });
    const back = normalizeMultiplayer(JSON.parse(JSON.stringify(DEFAULT_MULTIPLAYER)));
    expect(back.coop).toMatchObject({ revive: true, scaleEnemies: true, scaleHealth: 20, scaleCount: 15 });
    // Horde's revive (the owner's request): on for new games, off in older files, kept when saved.
    expect(DEFAULT_MULTIPLAYER.horde.revive).toBe(true);
    expect(normalizeMultiplayer({ enabled: true, horde: { waves: 5 } }).horde.revive).toBe(false);
    expect(back.horde.revive).toBe(true);
  });

  it('scaling numbers: people only, co-op and horde, as documented', () => {
    const s = structuredClone(DEFAULT_MULTIPLAYER);
    expect(enemyScale(s, 'coop', 1, 'health')).toBe(1);
    expect(enemyScale(s, 'coop', 2, 'health')).toBeCloseTo(1.2);
    expect(enemyScale(s, 'coop', 4, 'health')).toBeCloseTo(1.6);
    expect(enemyScale(s, 'coop', 4, 'count')).toBe(1);
    expect(enemyScale(s, 'horde', 3, 'count')).toBeCloseTo(1.3);
    expect(enemyScale(s, 'deathmatch', 8, 'health')).toBe(1);
    s.coop.scaleEnemies = false;
    expect(enemyScale(s, 'coop', 4, 'health')).toBe(1);
  });
});
