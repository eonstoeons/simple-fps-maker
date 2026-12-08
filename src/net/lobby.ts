/**
 * The online game's lobby: who is in, which copy of the game everyone plays,
 * and starting each map together. One computer hosts; each other player has
 * a direct connection to the host (see peer.ts) and none to each other.
 *
 * Joining: the guest says hello with its name and a fingerprint (hash) of its
 * copy of the game. When the host's copy is different (another version of the
 * same game, or another game), the host sends its copy over the connection
 * first, so everyone always plays the host's version. Nothing is installed:
 * the guest keeps it only while the game is open.
 *
 * Playing: the lobby carries the game's messages (protocol.ts) between the
 * host's Game and the guests' Games.
 */
import { PLAYER_CAP } from '../project/mapTypes';
import { BOT_NAMES, MAX_PLAYERS, PLAYER_COLORS, type BotSkill, type MatchMode, type MatchRules } from '../project/multiplayer';
import type { Difficulty } from '../project/types';
import type { RosterEntry } from '../runtime/match';
import type { Pipe } from './peer';
import { NET_PROTOCOL, guestEvent, guestState, hostEvent, hostSnapshot, type NetEvent, type NetLink, type NetSnapshot, type NetState } from './protocol';

/** What the host chose to play. */
export interface GameTarget {
  mode: MatchMode;
  levelId: string;
  difficulty: Difficulty;
  /** Co-op: go on to the next map after this one (the whole campaign), or stop after it (one mission). */
  campaign: boolean;
  /** NET: the host's rules for this match (deathmatch, team, horde); missing: the game's own. */
  rules?: MatchRules;
}

/** NET: "Auto-balance teams": people spread over the two teams first, then bots fill in, so the teams are even. */
export function balanceTeams(roster: RosterEntry[]): void {
  const order = [...roster.filter((r) => !r.bot), ...roster.filter((r) => r.bot)];
  order.forEach((r, i) => (r.team = i % 2));
}

/** Everything a computer needs to start the same map as everyone else. */
export interface StartInfo extends GameTarget {
  roster: RosterEntry[];
  /** This computer's player. */
  slot: number;
  seed: number;
  /** Counts the maps played in this lobby (each start is a new one). */
  round: number;
  /** This player joined the map while it was being played: where the host put them (spec §7.2). */
  late?: Spawn;
}

/** Where a player comes in: a place on the map and the way they face (degrees). */
export interface Spawn {
  x: number;
  y: number;
  z: number;
  angle: number;
}

/** The part of the Game the lobby talks to. */
export interface NetGame {
  net: NetLink | null;
  onNetEvent(from: number, ev: NetEvent): void;
  onNetState(from: number, st: NetState): void;
  onNetSnapshot(snap: NetSnapshot): void;
  fighterLeft(slot: number): void;
  /**
   * Someone joined the map being played (spec §7.2). Host: their fighter comes in; returns where (null: it could
   * not) and the catch-up event that tells them what has happened on the map so far. Guests: the fighter appears.
   */
  fighterJoined?(entry: RosterEntry): { spawn: Spawn; sync: NetEvent } | null;
  /** The map is over: nobody joins it now (they wait for the next one). */
  readonly finished?: boolean;
}

type Msg =
  | { t: 'hello'; name: string; proto: number; hash: string }
  | { t: 'welcome'; slot: number; size: number; chunks: number }
  | { t: 'refuse'; why: string }
  | { t: 'pkg'; i: number; d: string }
  | { t: 'have' }
  | { t: 'lobby'; roster: RosterEntry[]; waiting: number[]; target: GameTarget | null; host: string; inMap?: number[] }
  | { t: 'start'; info: StartInfo }
  | { t: 'back' }
  | { t: 'ev'; ev: NetEvent }
  | { t: 'st'; st: NetState }
  | { t: 'sn'; sn: NetSnapshot }
  | { t: 'bye'; why: string }
  /** How long a message takes there and back (spec §7.6): the host asks, the guest answers, the host tells everyone. */
  | { t: 'ping'; n: number }
  | { t: 'pong'; n: number }
  | { t: 'pings'; p: [number, number][] };

/** Plain words for what can go wrong (spec §7.7). */
export const FULL = 'The game is already full.';
export const HOST_LEFT = 'The host has left the game.';
export const INTERRUPTED = 'Your connection was interrupted. To play again, ask the host for a new invite code.';
const PING_EVERY = 2000;
/** A guest that has not answered for this long shows as "not answering". */
export const SILENT_AFTER = 6000;

const CHUNK = 16 * 1024;
const NAME_MAX = 16;

/** A short fingerprint of a game package: two copies match only when they are the same version. */
export async function packageHash(bytes: Uint8Array): Promise<string> {
  if (globalThis.crypto?.subtle) {
    const d = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes as Uint8Array<ArrayBuffer>));
    return [...d.slice(0, 12)].map((b) => b.toString(16).padStart(2, '0')).join('');
  }
  // FNV-1a when the browser has no crypto (very old browsers).
  let h = 0x811c9dc5;
  for (const b of bytes) h = Math.imul(h ^ b, 0x01000193);
  return `f${(h >>> 0).toString(16)}${bytes.length.toString(16)}`;
}

export const cleanName = (name: string): string => name.replace(/\s+/g, ' ').trim().slice(0, NAME_MAX) || 'Player';

function toB64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

function fromB64(text: string): Uint8Array {
  const s = atob(text);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

const parse = (data: unknown): Msg | null => {
  try {
    const m = typeof data === 'string' ? (JSON.parse(data) as Msg | null) : null;
    return m && typeof m === 'object' && typeof m.t === 'string' ? m : null;
  } catch {
    return null;
  }
};

/** Run a message handler: one bad message is dropped, and never breaks the game or the connection. */
const guarded = (run: () => void | Promise<void>): void => {
  try {
    const p = run();
    if (p) p.catch((e) => console.warn('Online game: a message could not be handled.', e));
  } catch (e) {
    console.warn('Online game: a message could not be handled.', e);
  }
};

export interface LobbyGuest {
  slot: number;
  name: string;
  pipe: Pipe;
  /** hello: just connected; download: getting the host's copy of the game; ready: can play. */
  state: 'hello' | 'download' | 'ready';
  progress: number;
  /** Milliseconds there and back (−1: not measured yet), and when it last answered (Date.now()). */
  ping: number;
  heard: number;
}

/** The host's side. */
export class HostLobby {
  roster: RosterEntry[];
  readonly guests = new Map<number, LobbyGuest>();
  target: GameTarget | null = null;
  playing = false;
  round = 0;
  /** Something changed (someone joined or left, a download moved on). */
  onChange: () => void = () => {};
  /** Something to tell the host ("Sam joined."). */
  onNote: (text: string) => void = () => {};
  private game: NetGame | null = null;
  private chunks: string[] | null = null;
  /** Who the map now playing was started with. */
  private started: RosterEntry[] = [];
  /** Closed: connections still closing say nothing more (no stale "Sam left." in the next lobby). */
  private closed = false;
  /** The map now playing: its seed, and the guests playing it (the others are still getting the game, or wait for the next map). */
  private seed = 0;
  private inGame = new Set<number>();
  private pingTimer: ReturnType<typeof setInterval> | null = null;

  constructor(
    name: string,
    readonly pkg: Uint8Array,
    readonly hash: string,
  ) {
    this.roster = [{ slot: 0, name: cleanName(name), color: 0, team: 0, bot: false }];
  }

  /** The most players (people and bots) the chosen mode takes (spec §7.8). */
  get cap(): number {
    return this.target ? PLAYER_CAP[this.target.mode] : MAX_PLAYERS;
  }

  /** No room for anyone more, not even a bot. */
  get full(): boolean {
    return this.roster.length >= this.cap;
  }

  /** No room for another person: everyone in is a person (a bot would make room). */
  get peopleFull(): boolean {
    return this.roster.filter((r) => !r.bot).length >= this.cap;
  }

  /** Slots playing the map now: the host, bots, and the guests it was started for. */
  get inMap(): number[] {
    return this.playing ? this.roster.filter((r) => r.slot === 0 || r.bot || this.inGame.has(r.slot)).map((r) => r.slot) : [];
  }

  /** Everyone connected has the game ready. */
  get allReady(): boolean {
    return [...this.guests.values()].every((g) => g.state === 'ready');
  }

  private freeSlot(): number {
    for (let s = 1; s < MAX_PLAYERS; s++) if (!this.roster.some((r) => r.slot === s)) return s;
    return -1;
  }

  private freeColor(): number {
    for (let c = 0; c < PLAYER_COLORS.length; c++) if (!this.roster.some((r) => r.color === c)) return c;
    return 0;
  }

  private smallerTeam(): number {
    const red = this.roster.filter((r) => r.team === 0).length;
    const blue = this.roster.filter((r) => r.team === 1).length;
    return red <= blue ? 0 : 1;
  }

  private uniqueName(name: string): string {
    const base = cleanName(name);
    let n = base;
    for (let i = 2; this.roster.some((r) => r.name.toLowerCase() === n.toLowerCase()); i++) n = `${base.slice(0, NAME_MAX - 2)} ${i}`;
    return n;
  }

  /** A player connected (their pipe is open): wait for their hello. */
  addGuest(pipe: Pipe): void {
    const send = (m: Msg) => pipe.send(JSON.stringify(m));
    // A game being played takes people too (they join the map in progress: spec §7.2).
    if (this.peopleFull) {
      send({ t: 'refuse', why: FULL });
      setTimeout(() => pipe.close(), 500);
      return;
    }
    let guest: LobbyGuest | null = null;
    pipe.onmessage = (data, reliable) => guarded(() => hear(data, reliable));
    const hear = (data: string, reliable: boolean) => {
      const m = parse(data);
      if (!m || this.closed) return;
      if (!guest) {
        if (m.t !== 'hello') return;
        if (m.proto !== NET_PROTOCOL) {
          send({
            t: 'refuse',
            why: 'Your copy of the game is too old or too new to play online with this host. Both players need a game made with the same Simple FPS Maker - Retro version.',
          });
          // The host hears of it too (otherwise nothing seems to happen).
          const who = cleanName(typeof m.name === 'string' ? m.name : '') || 'A player';
          this.onNote(`${who} could not join: their copy of the game is another version. Both players need the same Simple FPS Maker - Retro version.`);
          setTimeout(() => pipe.close(), 500);
          return;
        }
        // Full of people: no. Full with bots: the newest bot makes room (spec §7.8).
        if (!this.peopleFull && this.full) this.dropBot();
        const slot = this.freeSlot();
        if (slot < 0 || this.full) {
          send({ t: 'refuse', why: FULL });
          setTimeout(() => pipe.close(), 500);
          return;
        }
        const same = m.hash === this.hash;
        guest = {
          slot,
          name: this.uniqueName(typeof m.name === 'string' ? m.name : ''),
          pipe,
          state: same ? 'ready' : 'download',
          progress: same ? 1 : 0,
          ping: -1,
          heard: Date.now(),
        };
        this.guests.set(slot, guest);
        this.roster.push({ slot, name: guest.name, color: this.freeColor(), team: this.smallerTeam(), bot: false });
        this.roster.sort((a, b) => a.slot - b.slot);
        const chunks = same ? [] : this.packageChunks();
        send({ t: 'welcome', slot, size: same ? 0 : this.pkg.length, chunks: chunks.length });
        this.onNote(`${guest.name} joined${same ? '' : ' (getting your copy of the game)'}.`);
        if (!same) void this.sendPackage(guest, chunks);
        this.broadcastLobby();
        this.startPings();
        // A map is being played: in they come (once they have the game).
        if (same) this.lateStart(guest);
        return;
      }
      this.fromGuest(guest, m, reliable);
    };
    pipe.onclose = () => {
      if (!guest || this.closed) return;
      this.guests.delete(guest.slot);
      this.inGame.delete(guest.slot);
      this.onNote(`${guest.name} left.`);
      if (this.playing && this.game) this.game.fighterLeft(guest.slot);
      // Out of the roster at once (the other guests' games see them go too).
      this.roster = this.roster.filter((r) => r.slot !== guest!.slot);
      this.broadcastLobby();
    };
  }

  private packageChunks(): string[] {
    if (!this.chunks) {
      this.chunks = [];
      for (let i = 0; i < this.pkg.length; i += CHUNK) this.chunks.push(toB64(this.pkg.subarray(i, i + CHUNK)));
    }
    return this.chunks;
  }

  private async sendPackage(g: LobbyGuest, chunks: string[]): Promise<void> {
    for (let i = 0; i < chunks.length; i++) {
      if (!g.pipe.open) return;
      g.pipe.send(JSON.stringify({ t: 'pkg', i, d: chunks[i] } satisfies Msg));
      if (i % 8 === 7) {
        await g.pipe.drain();
        g.progress = (i + 1) / chunks.length;
        this.onChange();
      }
    }
  }

  private fromGuest(g: LobbyGuest, m: Msg, reliable: boolean): void {
    switch (m.t) {
      case 'have':
        g.state = 'ready';
        g.progress = 1;
        this.broadcastLobby();
        this.lateStart(g);
        return;
      case 'pong':
        if (typeof m.n === 'number' && Number.isFinite(m.n)) {
          g.ping = Math.max(0, Math.min(60_000, Date.now() - m.n));
          g.heard = Date.now();
        }
        return;
      case 'ev': {
        // Only what a guest may say, with its numbers checked (a buggy or changed copy of the game may send anything).
        const ev = reliable && this.game ? guestEvent(m.ev) : null;
        if (ev) this.game!.onNetEvent(g.slot, ev);
        return;
      }
      case 'st': {
        const st = this.game ? guestState(m.st) : null;
        if (st) this.game!.onNetState(g.slot, st);
        return;
      }
      case 'bye':
        g.pipe.close();
        return;
    }
  }

  private send(slot: number, m: Msg, reliable = true): void {
    this.guests.get(slot)?.pipe.send(JSON.stringify(m), reliable);
  }

  private broadcast(m: Msg, reliable = true): void {
    const data = JSON.stringify(m);
    for (const g of this.guests.values()) if (g.state === 'ready') g.pipe.send(data, reliable);
  }

  broadcastLobby(): void {
    const waiting = [...this.guests.values()].filter((g) => g.state !== 'ready').map((g) => g.slot);
    const host = this.roster.find((r) => r.slot === 0)!.name;
    const data = JSON.stringify({ t: 'lobby', roster: this.roster, waiting, target: this.target, host, inMap: this.inMap } satisfies Msg);
    for (const g of this.guests.values()) g.pipe.send(data);
    this.onChange();
  }

  setTarget(t: GameTarget): void {
    this.target = t;
    this.fitBots();
    this.broadcastLobby();
  }

  /** Take out the newest bot (to make room for a person). False when there is none. */
  private dropBot(): boolean {
    const bot = [...this.roster].reverse().find((r) => r.bot);
    if (!bot) return false;
    this.roster = this.roster.filter((r) => r !== bot);
    if (this.playing) this.game?.fighterLeft(bot.slot);
    this.onNote(`${bot.name} (a bot) made room for a player.`);
    return true;
  }

  /** No more people and bots than the mode takes: bots go first. */
  private fitBots(): void {
    while (this.roster.length > this.cap && this.dropBot());
  }

  /**
   * A guest who has the game, while a map is being played: they join it now, where the host's game puts them, with
   * what has happened so far (spec §7.1, §7.2). Still loading: attach() brings them in. The map is over: they wait for the next.
   */
  private lateStart(g: LobbyGuest): void {
    if (!this.playing || this.closed || g.state !== 'ready' || this.inGame.has(g.slot) || !this.target) return;
    const game = this.game;
    const entry = this.roster.find((r) => r.slot === g.slot);
    if (!game?.fighterJoined || game.finished || !entry) return;
    const joined = game.fighterJoined(entry);
    if (!joined) return;
    this.inGame.add(g.slot);
    const roster = this.roster.filter((r) => this.inMap.includes(r.slot));
    this.send(g.slot, { t: 'start', info: { ...this.target, roster, slot: g.slot, seed: this.seed, round: this.round, late: joined.spawn } });
    this.send(g.slot, { t: 'ev', ev: joined.sync });
    this.onNote(`${g.name} is in the game.`);
    this.broadcastLobby();
  }

  /** Ask every guest how long a message takes, and tell everyone the last answers (spec §7.6). */
  private startPings(): void {
    if (this.pingTimer || this.closed) return;
    this.pingTimer = setInterval(() => {
      if (this.closed || !this.guests.size) return;
      const n = Date.now();
      for (const g of this.guests.values()) g.pipe.send(JSON.stringify({ t: 'ping', n } satisfies Msg));
      const p: [number, number][] = [...this.guests.values()].filter((g) => g.ping >= 0).map((g) => [g.slot, g.ping]);
      this.broadcast({ t: 'pings', p });
    }, PING_EVERY);
  }

  addBot(skill: BotSkill): void {
    const slot = this.freeSlot();
    if (slot < 0 || this.full) return;
    const name = BOT_NAMES.find((n) => !this.roster.some((r) => r.name === n)) ?? `Bot ${slot}`;
    this.roster.push({ slot, name, color: this.freeColor(), team: this.smallerTeam(), bot: true, skill });
    this.roster.sort((a, b) => a.slot - b.slot);
    this.broadcastLobby();
  }

  /** Take a bot out, or send a player away. */
  remove(slot: number): void {
    if (slot === 0) return;
    const g = this.guests.get(slot);
    if (g) {
      g.pipe.send(JSON.stringify({ t: 'bye', why: 'The host removed you from the game.' } satisfies Msg));
      setTimeout(() => g.pipe.close(), 300);
      return;
    }
    if (!this.roster.some((r) => r.slot === slot)) return;
    this.roster = this.roster.filter((r) => r.slot !== slot);
    // A bot taken out during a map leaves it.
    if (this.playing) this.game?.fighterLeft(slot);
    this.broadcastLobby();
  }

  setTeam(slot: number, team: number): void {
    const r = this.roster.find((x) => x.slot === slot);
    if (!r) return;
    r.team = team;
    this.broadcastLobby();
  }

  /** Start a map for everyone who is ready. Returns the host's own start. */
  start(t: GameTarget): StartInfo {
    this.target = t;
    this.fitBots();
    if (t.mode === 'team' && t.rules?.team.autoBalance) balanceTeams(this.roster);
    this.round++;
    // Players still downloading come in once they have the game (lateStart).
    const roster = this.roster.filter((r) => r.bot || r.slot === 0 || this.guests.get(r.slot)?.state === 'ready');
    const seed = Math.floor(Math.random() * 2 ** 31);
    this.seed = seed;
    this.playing = true;
    this.game = null;
    this.started = roster;
    this.inGame = new Set(roster.filter((r) => !r.bot && r.slot !== 0).map((r) => r.slot));
    const info = (slot: number): StartInfo => ({ ...t, roster, slot, seed, round: this.round });
    for (const g of this.guests.values()) if (g.state === 'ready') this.send(g.slot, { t: 'start', info: info(g.slot) });
    return info(0);
  }

  /** The host's game for this map: it now sends and gets the game's messages. */
  attach(game: NetGame): void {
    this.game = game;
    game.net = {
      role: 'host',
      event: (ev, to) => {
        if (to === undefined) this.broadcast({ t: 'ev', ev });
        else if (to !== 0) this.send(to, { t: 'ev', ev });
      },
      state: () => {},
      snapshot: (sn) => this.broadcast({ t: 'sn', sn }, false),
    };
    // Players who left while the map was loading: their fighters go too (in horde they would count as alive forever).
    for (const r of this.started) if (!r.bot && r.slot !== 0 && !this.guests.has(r.slot)) game.fighterLeft(r.slot);
    // So do bots taken out meanwhile; players who got the game meanwhile come in.
    for (const r of this.started) if (r.bot && !this.roster.some((x) => x.slot === r.slot)) game.fighterLeft(r.slot);
    for (const g of this.guests.values()) this.lateStart(g);
  }

  /** Back to the lobby (the match or campaign is over). */
  back(): void {
    this.playing = false;
    this.inGame.clear();
    if (this.game) this.game.net = null;
    this.game = null;
    // Players who left during the game are gone now.
    this.roster = this.roster.filter((r) => r.bot || r.slot === 0 || this.guests.has(r.slot));
    this.broadcast({ t: 'back' });
    this.broadcastLobby();
  }

  close(): void {
    this.closed = true;
    if (this.pingTimer) clearInterval(this.pingTimer);
    this.pingTimer = null;
    this.onNote = () => {};
    this.onChange = () => {};
    if (this.game) this.game.net = null;
    this.game = null;
    for (const g of this.guests.values()) {
      g.pipe.send(JSON.stringify({ t: 'bye', why: HOST_LEFT } satisfies Msg));
      const p = g.pipe;
      setTimeout(() => p.close(), 300);
    }
    this.guests.clear();
  }
}

/** A player's side, after joining a host. */
export class GuestLobby {
  slot = -1;
  roster: RosterEntry[] = [];
  waiting: number[] = [];
  target: GameTarget | null = null;
  hostName = 'Host';
  /** hello: waiting for the host; download: getting the host's copy; loading: opening it; ready: in the lobby. */
  state: 'hello' | 'download' | 'loading' | 'ready' | 'playing' | 'closed' = 'hello';
  progress = 0;
  /** Why it closed, in plain words. */
  closedWhy = '';
  /** Milliseconds there and back to the host, for each guest (the host measures them: spec §7.6). */
  pings = new Map<number, number>();
  /** Slots playing the map now (the others in the roster are still getting the game, or wait for the next map). */
  inMap: number[] = [];
  /** Slots this computer's game has fighters for (it learns of players who join or leave the map from the roster). */
  private known = new Set<number>();
  onChange: () => void = () => {};
  /** The host started a map. */
  onStart: (info: StartInfo) => void = () => {};
  /** The host went back to the lobby. */
  onBack: () => void = () => {};
  private game: NetGame | null = null;
  private queue: NetEvent[] = [];
  private parts: string[] = [];
  private expect = 0;

  constructor(
    private readonly pipe: Pipe,
    name: string,
    hash: string,
    /** Open the host's copy of the game (when it differs from this one). Throws a plain-language Error. */
    private readonly load: (pkg: Uint8Array) => Promise<void>,
  ) {
    pipe.onmessage = (data, reliable) => {
      const m = parse(data);
      if (m) guarded(() => this.fromHost(m, reliable));
    };
    pipe.onclose = () => {
      if (this.state === 'closed') return;
      this.state = 'closed';
      this.closedWhy ||= INTERRUPTED;
      if (this.game) this.game.net = null;
      this.onChange();
    };
    pipe.send(JSON.stringify({ t: 'hello', name: cleanName(name), proto: NET_PROTOCOL, hash } satisfies Msg));
  }

  private async fromHost(m: Msg, reliable: boolean): Promise<void> {
    switch (m.t) {
      case 'welcome':
        this.slot = m.slot;
        if (m.size > 0) {
          this.state = 'download';
          this.expect = m.chunks;
          this.parts = [];
        } else this.state = 'ready';
        this.onChange();
        return;
      case 'refuse':
        this.closedWhy = m.why;
        this.pipe.close();
        return;
      case 'pkg': {
        if (this.state !== 'download' || !Number.isInteger(m.i) || m.i < 0 || m.i >= this.expect || typeof m.d !== 'string') return;
        this.parts[m.i] = m.d;
        const got = this.parts.filter(Boolean).length;
        this.progress = got / Math.max(1, this.expect);
        if (got % 8 === 0 || got === this.expect) this.onChange();
        if (got < this.expect) return;
        this.state = 'loading';
        this.onChange();
        const bytes = this.parts.map(fromB64);
        this.parts = [];
        const all = new Uint8Array(bytes.reduce((n, b) => n + b.length, 0));
        let at = 0;
        for (const b of bytes) {
          all.set(b, at);
          at += b.length;
        }
        try {
          await this.load(all);
        } catch (e) {
          this.closedWhy = `The host's game could not be opened: ${(e as Error).message}`;
          this.pipe.close();
          return;
        }
        this.state = 'ready';
        this.pipe.send(JSON.stringify({ t: 'have' } satisfies Msg));
        this.onChange();
        return;
      }
      case 'lobby':
        if (!Array.isArray(m.roster) || !Array.isArray(m.waiting)) return;
        this.roster = m.roster;
        this.waiting = m.waiting;
        this.target = m.target;
        this.hostName = m.host;
        this.inMap = Array.isArray(m.inMap) ? m.inMap.filter((n) => Number.isInteger(n)) : [];
        this.followRoster();
        this.onChange();
        return;
      case 'start':
        this.state = 'playing';
        this.game = null;
        this.queue = [];
        this.known = new Set(Array.isArray(m.info?.roster) ? m.info.roster.map((r) => r.slot) : []);
        this.inMap = [...this.known];
        this.onStart(m.info);
        this.onChange();
        return;
      case 'ping':
        if (typeof m.n === 'number') this.pipe.send(JSON.stringify({ t: 'pong', n: m.n } satisfies Msg));
        return;
      case 'pings':
        if (!Array.isArray(m.p)) return;
        this.pings = new Map(m.p.filter((x) => Array.isArray(x) && Number.isInteger(x[0]) && Number.isFinite(x[1])).map((x) => [x[0], x[1]]));
        return;
      case 'back':
        if (this.game) this.game.net = null;
        this.game = null;
        this.state = 'ready';
        this.onBack();
        this.onChange();
        return;
      case 'ev': {
        const ev = reliable ? hostEvent(m.ev) : null;
        if (!ev) return;
        if (this.game) this.game.onNetEvent(0, ev);
        else if (this.state === 'playing') this.queue.push(ev);
        return;
      }
      case 'sn': {
        const sn = this.game ? hostSnapshot(m.sn) : null;
        if (sn) this.game!.onNetSnapshot(sn);
        return;
      }
      case 'bye':
        this.closedWhy = m.why;
        this.pipe.close();
        return;
    }
  }

  /**
   * Players who joined the map being played, or left it (bots taken out to make room too): this computer's game
   * gets or loses their fighters, as the host's roster says.
   */
  private followRoster(): void {
    const game = this.game;
    if (!game || this.state !== 'playing') return;
    const now = new Set(this.roster.filter((r) => this.inMap.includes(r.slot)).map((r) => r.slot));
    for (const slot of this.known) if (!now.has(slot) && slot !== this.slot) game.fighterLeft(slot);
    for (const r of this.roster) if (now.has(r.slot) && !this.known.has(r.slot) && r.slot !== this.slot) game.fighterJoined?.(r);
    this.known = now;
    this.known.add(this.slot);
  }

  /** This computer's game for the map: it now sends and gets the game's messages. */
  attach(game: NetGame): void {
    this.game = game;
    game.net = {
      role: 'guest',
      event: (ev) => this.pipe.send(JSON.stringify({ t: 'ev', ev } satisfies Msg)),
      state: (st) => this.pipe.send(JSON.stringify({ t: 'st', st } satisfies Msg), false),
      snapshot: () => {},
    };
    const q = this.queue;
    this.queue = [];
    for (const ev of q) guarded(() => game.onNetEvent(0, ev));
    // Anyone who came or went while the map was loading.
    guarded(() => this.followRoster());
  }

  detach(game: NetGame): void {
    if (this.game !== game) return;
    game.net = null;
    this.game = null;
  }

  leave(): void {
    this.closedWhy = 'You left the game.';
    this.pipe.send(JSON.stringify({ t: 'bye', why: '' } satisfies Msg));
    const p = this.pipe;
    setTimeout(() => p.close(), 200);
  }
}
