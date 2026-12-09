/**
 * Split-screen's players, joined the way an online game joins them, but inside this page: player 1's game hosts
 * (HostLobby), and players 2 to 4 each join it over a pipe in memory (pipePair) instead of a network connection. So
 * every mode online play has (co-op, deathmatch, team games, horde, bots, reviving, joining a map in progress) works on
 * one screen, with the same rules, and nothing leaves the computer.
 */
import { GuestLobby, HostLobby, type GameTarget, type StartInfo } from '../net/lobby';
import { pipePair } from '../net/peer';
import type { BotSkill } from '../project/multiplayer';
import type { Seat } from './padSeats';

/** Everyone here has the same copy of the game: nothing is ever sent. */
const SAME_COPY = 'split-screen: this computer';
const NOTHING = new Uint8Array(0);

interface Joined {
  seat: Seat;
  lobby: GuestLobby;
}

export class SplitLobby {
  readonly host: HostLobby;
  private joined: Joined[] = [];
  /** A player's map starts: their part of the screen plays it (player 0 is the host's start, from start()). */
  onStart: (player: number, info: StartInfo) => void = () => {};
  /** Someone joined or left. */
  onChange: () => void = () => {};
  private closed = false;

  constructor(seats: readonly Seat[]) {
    const first = seats[0];
    this.host = new HostLobby(first?.name ?? 'Player 1', NOTHING, SAME_COPY);
    if (this.host.roster[0] && first) this.host.roster[0].color = first.color;
    this.host.onChange = () => this.onChange();
    for (const s of seats.slice(1)) this.join(s);
  }

  /** The players on this screen now (player 1 first). */
  get seats(): Seat[] {
    const first = this.host.roster.find((r) => r.slot === 0);
    return [
      ...(first ? [{ player: 0, name: first.name, color: first.color, keyboard: true, pad: null } as Seat] : []),
      ...this.joined.map((j) => j.seat),
    ];
  }

  /** The host's slot (0 … 7) a player has in the game, once joined (−1: not yet). */
  slotOf(player: number): number {
    if (player === 0) return 0;
    return this.joined.find((j) => j.seat.player === player)?.lobby.slot ?? -1;
  }

  /** Every player has joined the host (a moment after they were added: the pipes deliver on the next turn). */
  get ready(): boolean {
    return this.joined.every((j) => j.lobby.state === 'ready' || j.lobby.state === 'playing');
  }

  /** Wait until everyone has joined (or `ms` went by). */
  async whenReady(ms = 3000): Promise<boolean> {
    const until = Date.now() + ms;
    while (!this.ready && Date.now() < until && !this.closed) await new Promise((r) => setTimeout(r, 10));
    return this.ready;
  }

  /** A player joins (also while a map is being played: they come into it, as online players joining late do). */
  join(seat: Seat): void {
    if (this.closed || this.joined.some((j) => j.seat.player === seat.player)) return;
    const [hostEnd, guestEnd] = pipePair();
    this.host.addGuest(hostEnd);
    const lobby = new GuestLobby(guestEnd, seat.name, SAME_COPY, async () => {
      // Never: the host sends its copy only to a player with another one.
      throw new Error('This computer already has the game.');
    });
    const entry: Joined = { seat: { ...seat }, lobby };
    let coloured = false;
    lobby.onChange = () => {
      // The player's own colour (the host gives each newcomer the first free one).
      if (!coloured && lobby.slot >= 0) {
        coloured = true;
        const r = this.host.roster.find((x) => x.slot === lobby.slot);
        if (r && r.color !== seat.color && !this.host.roster.some((x) => x !== r && x.color === seat.color)) {
          r.color = seat.color;
          this.host.broadcastLobby();
        }
      }
      if (lobby.state === 'closed') this.joined = this.joined.filter((j) => j !== entry);
      this.onChange();
    };
    lobby.onStart = (info) => this.onStart(seat.player, info);
    this.joined.push(entry);
    this.onChange();
  }

  /** A player leaves (their fighter leaves the game). */
  leave(player: number): void {
    const j = this.joined.find((x) => x.seat.player === player);
    if (!j) return;
    this.joined = this.joined.filter((x) => x !== j);
    j.lobby.leave();
    this.onChange();
  }

  /** The guest side of a player's game (players 2 to 4), for their part of the screen. */
  guest(player: number): GuestLobby | null {
    return this.joined.find((j) => j.seat.player === player)?.lobby ?? null;
  }

  /** Bots to play with (versus and horde): replaces the bots there were. */
  setBots(n: number, skill: BotSkill): void {
    for (const r of [...this.host.roster]) if (r.bot) this.host.remove(r.slot);
    for (let i = 0; i < n; i++) this.host.addBot(skill);
  }

  /** Start a map for everyone. Returns player 1's start; the others' come through onStart a moment later. */
  start(t: GameTarget): StartInfo {
    this.host.setTarget(t);
    return this.host.start(t);
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    for (const j of this.joined) j.lobby.leave();
    this.joined = [];
    this.host.close();
  }
}
