/**
 * The rules of a multiplayer game, run by the computer hosting it (an offline
 * game with bots is hosted by the player's own computer):
 *
 *   deathmatch   a kill scores 1 (killing yourself −1); first to the kill limit
 *                or the most kills when time runs out wins
 *   team         the same, for the red and blue teams together
 *   co-op        the map is played together; anyone at the exit ends it
 *   horde        waves of enemies; players who die are out until the wave ends;
 *                everyone down at once ends the game
 *
 * The match keeps the scores, the clock and the horde waves, and brings bots
 * back after they die. Players' own deaths and comebacks happen in their game
 * (src/runtime/game.ts) and are reported here.
 */
import { DOWNED_SECONDS, MODE_NAMES, TEAM_NAMES, enemyScale, type BotSkill, type MatchMode, type MultiplayerSettings } from '../project/multiplayer';
import type { EnemyId } from '../project/types';
import type { Fighter } from './fighters';

export interface RosterEntry {
  slot: number;
  name: string;
  color: number;
  team: number;
  /** A person (at this computer or another one) or a bot. */
  bot: boolean;
  skill?: BotSkill;
}

export interface MatchSetup {
  mode: MatchMode;
  /** host: this computer runs the game (also every offline game with bots). guest: joined someone else's. */
  role: 'host' | 'guest';
  /** Played with people on other computers (the game never pauses). */
  online: boolean;
  /** This computer's player. */
  localSlot: number;
  roster: RosterEntry[];
  settings: MultiplayerSettings;
  /** This player joined the map while it was being played: where the host put them (spec §7.2). */
  spawn?: { x: number; y: number; z: number; angle: number };
}

export type MatchPhase = 'playing' | 'break' | 'over';

export interface ScoreLine {
  slot: number;
  name: string;
  color: number;
  team: number;
  bot: boolean;
  frags: number;
  deaths: number;
  kills: number;
  dead: boolean;
  left: boolean;
  /** Co-op: down and can still be revived, for this many more seconds (spec §7.5). */
  down?: number;
}

export interface MatchStatus {
  mode: MatchMode;
  phase: MatchPhase;
  /** Seconds left (deathmatch and team games with a time limit), else null. */
  timeLeft: number | null;
  /** Horde: the wave now (1 …), how many there are (0: endless), enemies still to beat, seconds of rest left. */
  wave: number;
  waves: number;
  enemiesLeft: number;
  breakLeft: number;
  teamScores: [number, number];
  /** Who won, in words, once it is over. */
  result: string | null;
  scores: ScoreLine[];
  /** NET: time ran out on a tie: the next kill wins. */
  sudden?: boolean;
  /** NET: horde team lives left (null: unlimited). */
  livesLeft?: number | null;
}

/** What the match needs from the game. */
export interface MatchHost {
  readonly time: number;
  rand(): number;
  fighters(): readonly Fighter[];
  /** Enemies still standing. */
  enemiesAlive(): number;
  /** Horde: bring in one enemy (somewhere out of the players' sight if possible). False if there was nowhere. */
  spawnEnemy(kind: EnemyId): boolean;
  /** Bring a fighter (a bot, or everyone after a horde wave) back to life at a start. */
  revive(f: Fighter): void;
  /** Put the items taken back (horde: between waves). */
  restoreItems(): void;
  /** Something to tell everyone (kills, waves). */
  announce(text: string): void;
  /** The match is over. */
  over(): void;
  /** NET: horde, between waves: everyone's ammo (and health) back. */
  refill?(what: 'ammo' | 'all'): void;
}

/** Enemies join the horde from this wave on, and how common they are. */
const HORDE_MIX: Record<Exclude<EnemyId, 'boss'>, { from: number; weight: number }> = {
  zombie: { from: 1, weight: 4 },
  soldier: { from: 1, weight: 3 },
  skitter: { from: 2, weight: 2 },
  demon: { from: 3, weight: 2 },
  hound: { from: 2, weight: 2 },
  bloater: { from: 3, weight: 1.5 },
  gunner: { from: 4, weight: 1.5 },
  alien: { from: 4, weight: 1.5 },
};
/** QPL-2: "1 kill", "3 kills" (plain English in results and on the HUD). */
export const killsText = (n: number): string => `${n} ${n === 1 ? 'kill' : 'kills'}`;

/** Most horde enemies alive at once (the rest come in as these fall). */
const HORDE_AT_ONCE = 18;

export class Match {
  readonly mode: MatchMode;
  readonly settings: MultiplayerSettings;
  phase: MatchPhase = 'playing';
  /** Seconds played. */
  clock = 0;
  teamScores: [number, number] = [0, 0];
  result: string | null = null;
  wave = 0;
  /** NET: time ran out on a tie and sudden death is on: the next kill wins. */
  sudden = false;
  /** NET: horde team lives used, and who has already used one (until they are back). */
  livesUsed = 0;
  private outCounted = new Set<Fighter>();
  /** Horde: enemies of this wave still to come in, and the rest before the next wave. */
  toSpawn = 0;
  private spawnTimer = 0;
  private bossDue = false;
  breakLeft = 0;
  /** Guests copy the host's status here. */
  remote: MatchStatus | null = null;

  constructor(
    readonly setup: MatchSetup,
    private host: MatchHost,
  ) {
    this.mode = setup.mode;
    this.settings = setup.settings;
    if (this.mode === 'horde') {
      this.phase = 'break';
      this.breakLeft = 5;
    }
  }

  get isHost(): boolean {
    return this.setup.role === 'host';
  }

  /** Seconds a match lasts (deathmatch and team games), or 0. */
  private limitSeconds(): number {
    if (this.mode === 'deathmatch') return this.settings.deathmatch.timeLimit * 60;
    if (this.mode === 'team') return this.settings.team.timeLimit * 60;
    return 0;
  }

  /** Is `b` someone `a` may hurt? */
  canHurt(a: Fighter, b: Fighter): boolean {
    if (a === b) return true;
    if (this.mode === 'deathmatch') return true;
    if (this.mode === 'team') return a.team !== b.team || this.settings.team.friendlyFire;
    return this.settings.coop.friendlyFire;
  }

  /** Is `b` on the other side from `a` (for bots choosing whom to shoot)? */
  isFoe(a: Fighter, b: Fighter): boolean {
    if (a === b) return false;
    if (this.mode === 'deathmatch') return true;
    if (this.mode === 'team') return a.team !== b.team;
    return false;
  }

  /** Seconds a fighter waits after dying before coming back (Infinity: not until the wave ends). */
  respawnDelay(f: Fighter): number {
    if (this.mode === 'horde') return Infinity;
    if (this.mode === 'coop') return this.downable(f) ? DOWNED_SECONDS : this.settings.coop.respawnTime;
    // NET: the game's "Back after dying" (at least as quick as before: 1.2 s, bots 2.5 s).
    const t = Math.max(1.2, (this.mode === 'team' ? this.settings.team : this.settings.deathmatch).respawnTime);
    return f.kind === 'bot' ? Math.max(2.5, t + 1.3) : t;
  }

  /** NET: deathmatch and team: are the leaders level (for sudden death)? */
  private tied(): boolean {
    if (this.mode === 'team') return this.teamScores[0] === this.teamScores[1];
    const list = [...this.host.fighters()].filter((f) => !f.left).sort((a, b) => b.frags - a.frags);
    return list.length > 1 && list[0].frags === list[1].frags;
  }

  /** Down, not out is on in this game: co-op (spec §7.5) or horde (the owner's request), each with its own switch. */
  reviveOn(): boolean {
    return (this.mode === 'coop' && this.settings.coop.revive) || (this.mode === 'horde' && this.settings.horde.revive);
  }

  /**
   * "Down, not out" on: a player or bot whose health runs out is down for DOWNED_SECONDS, and a team mate (a person or
   * a bot) can revive them. Only with a team mate in the game; an online guest always has the host. Not revived in time:
   * co-op comes back (checkpoint or by the host), horde is out until the wave is beaten.
   */
  downable(f: Fighter): boolean {
    if (!this.reviveOn() || f.left) return false;
    if (!this.isHost) return this.setup.online;
    return this.host.fighters().some((o) => o !== f && !o.left);
  }

  /** People in the game now (bots do not count): enemy scaling (spec §7.3). */
  people(): number {
    return this.host.fighters().filter((f) => f.kind !== 'bot' && !f.left).length;
  }

  /** One step of the host's match: the clock, horde waves and bots coming back. */
  tick(dt: number): void {
    if (!this.isHost || this.phase === 'over') return;
    this.clock += dt;
    const h = this.host;
    const limit = this.limitSeconds();
    if (limit && !this.sudden && this.clock >= limit) {
      // NET: a tie, with sudden death on: play on until the next kill.
      if ((this.mode === 'deathmatch' || this.mode === 'team') && this.tied() && (this.mode === 'team' ? this.settings.team : this.settings.deathmatch).tie === 'sudden') {
        this.sudden = true;
        this.host.announce("Time's up on a tie: sudden death! The next kill wins.");
      } else {
        this.end(this.leaderText(true));
        return;
      }
    }
    for (const f of h.fighters()) {
      if (!f.dead || f.left || f.kind !== 'bot') continue;
      f.respawnIn -= dt;
      if (f.respawnIn <= 0 && Number.isFinite(f.respawnIn)) h.revive(f);
    }
    if (this.mode === 'horde') this.tickHorde(dt);
  }

  private tickHorde(dt: number): void {
    const h = this.host;
    const hz = this.settings.horde;
    if (this.phase === 'break') {
      this.breakLeft -= dt;
      if (this.breakLeft <= 0) this.startWave();
      return;
    }
    // Everyone down at once: the horde wins.
    const alive = h.fighters().filter((f) => !f.left && !f.dead);
    if (!alive.length) {
      this.end(`Overrun on wave ${this.wave}.`);
      return;
    }
    // NET: team lives: each player or bot out (not revived in time) uses one; none left, the horde wins.
    for (const f of h.fighters()) {
      if (!f.dead || f.left) {
        this.outCounted.delete(f);
        continue;
      }
      if (this.outCounted.has(f) || (this.downable(f) && f.deadTime < DOWNED_SECONDS)) continue;
      this.outCounted.add(f);
      if (hz.lives <= 0) continue;
      this.livesUsed++;
      if (this.livesUsed > hz.lives) {
        this.end(`Out of lives on wave ${this.wave}.`);
        return;
      }
      const left = hz.lives - this.livesUsed;
      h.announce(left ? `${f.name} is out: ${left} team ${left === 1 ? 'life' : 'lives'} left.` : `${f.name} is out: no team lives left!`);
    }
    if (this.toSpawn > 0 || this.bossDue) {
      this.spawnTimer -= dt;
      if (this.spawnTimer <= 0 && h.enemiesAlive() < HORDE_AT_ONCE) {
        this.spawnTimer = 0.7;
        if (this.bossDue) {
          if (h.spawnEnemy('boss')) this.bossDue = false;
        } else if (h.spawnEnemy(this.pickKind())) this.toSpawn--;
      }
      return;
    }
    if (h.enemiesAlive() > 0) return;
    // The wave is beaten.
    if (hz.waves > 0 && this.wave >= hz.waves) {
      this.end(`All ${hz.waves} waves beaten!`);
      return;
    }
    this.phase = 'break';
    this.breakLeft = hz.breakTime;
    h.restoreItems();
    // NET: "Refill between waves".
    if (hz.refill !== 'none') h.refill?.(hz.refill);
    for (const f of h.fighters()) if (f.dead && !f.left) h.revive(f);
    h.announce(`Wave ${this.wave} beaten. The next one comes in ${hz.breakTime} seconds.`);
  }

  private startWave(): void {
    const hz = this.settings.horde;
    this.wave++;
    this.phase = 'playing';
    // A little bigger with more people (spec §7.3: "Scale enemies").
    const more = enemyScale(this.settings, this.mode, this.people(), 'count');
    this.toSpawn = Math.min(120, Math.round(hz.firstWave * Math.pow(1 + hz.growth / 100, this.wave - 1) * more));
    this.bossDue = hz.bossEvery > 0 && this.wave % hz.bossEvery === 0;
    this.spawnTimer = 0;
    this.host.announce(this.bossDue ? `Wave ${this.wave}: a boss is coming!` : `Wave ${this.wave}!`);
  }

  private pickKind(): EnemyId {
    const kinds = this.settings.horde.enemies.filter((k): k is Exclude<EnemyId, 'boss'> => k !== 'boss');
    const open = kinds.filter((k) => HORDE_MIX[k].from <= this.wave);
    const list = open.length ? open : kinds.length ? [kinds[0]] : (['zombie'] as const);
    const total = list.reduce((n, k) => n + HORDE_MIX[k].weight, 0);
    let r = this.host.rand() * total;
    for (const k of list) {
      r -= HORDE_MIX[k].weight;
      if (r <= 0) return k;
    }
    return list[0];
  }

  /** Someone died. `by`: the fighter who killed them, or null (an enemy, the map, themselves). */
  died(victim: Fighter, by: Fighter | null, how: string): void {
    if (!this.isHost) return;
    victim.deaths++;
    victim.respawnIn = this.respawnDelay(victim);
    const h = this.host;
    if (by && by !== victim) {
      const teamKill = this.mode === 'team' && by.team === victim.team;
      if (this.mode === 'deathmatch' || this.mode === 'team') by.frags += teamKill ? -1 : 1;
      if (this.mode === 'team' && !teamKill) this.teamScores[by.team as 0 | 1]++;
      h.announce(`${by.name} ${teamKill ? 'shot team mate' : 'killed'} ${victim.name}${how ? ` (${how})` : ''}.`);
    } else {
      if (this.mode === 'deathmatch' || this.mode === 'team') victim.frags--;
      h.announce(`${victim.name} ${how || 'died'}.`);
    }
    this.checkLimits();
    // NET: sudden death: the first kill that breaks the tie wins.
    if (this.sudden && this.phase !== 'over' && !this.tied()) this.end(this.leaderText(true));
  }

  /** An enemy was killed (co-op and horde scores). */
  killedEnemy(by: Fighter | null): void {
    if (by) by.kills++;
  }

  private checkLimits(): void {
    if (this.mode === 'deathmatch') {
      const lim = this.settings.deathmatch.fragLimit;
      const top = this.host.fighters().find((f) => lim > 0 && f.frags >= lim);
      if (top) this.end(`${top.name} wins with ${killsText(top.frags)}!`);
    } else if (this.mode === 'team') {
      const lim = this.settings.team.fragLimit;
      const t = this.teamScores.findIndex((s) => lim > 0 && s >= lim);
      if (t >= 0) this.end(`${TEAM_NAMES[t]} team wins, ${this.teamScores[t]} to ${this.teamScores[1 - t]}!`);
    }
  }

  private leaderText(timeUp: boolean): string {
    const lead = timeUp ? "Time's up. " : '';
    if (this.mode === 'team') {
      const [r, b] = this.teamScores;
      return r === b ? `${lead}A draw, ${r} each.` : `${lead}${r > b ? 'Red' : 'Blue'} team wins, ${Math.max(r, b)} to ${Math.min(r, b)}!`;
    }
    const list = [...this.host.fighters()].filter((f) => !f.left).sort((a, b) => b.frags - a.frags);
    if (!list.length) return `${lead}Game over.`;
    if (list.length > 1 && list[0].frags === list[1].frags) return `${lead}A draw at ${killsText(list[0].frags)}.`;
    return `${lead}${list[0].name} wins with ${killsText(list[0].frags)}!`;
  }

  end(result: string): void {
    if (this.phase === 'over') return;
    this.phase = 'over';
    this.result = result;
    this.host.announce(result);
    this.host.over();
  }

  status(): MatchStatus {
    if (this.remote) return this.remote;
    const limit = this.limitSeconds();
    return {
      mode: this.mode,
      phase: this.phase,
      timeLeft: limit && !this.sudden ? Math.max(0, Math.ceil(limit - this.clock)) : null,
      sudden: this.sudden,
      livesLeft: this.mode === 'horde' && this.settings.horde.lives > 0 ? Math.max(0, this.settings.horde.lives - this.livesUsed) : null,
      wave: this.wave,
      waves: this.settings.horde.waves,
      enemiesLeft: this.mode === 'horde' ? this.toSpawn + (this.bossDue ? 1 : 0) + this.host.enemiesAlive() : this.host.enemiesAlive(),
      breakLeft: Math.max(0, Math.ceil(this.breakLeft)),
      teamScores: [...this.teamScores] as [number, number],
      result: this.result,
      scores: this.host.fighters().map((f) => ({
        slot: f.slot,
        name: f.name,
        color: f.color,
        team: f.team,
        bot: f.kind === 'bot',
        frags: f.frags,
        deaths: f.deaths,
        kills: f.kills,
        dead: f.dead,
        left: f.left,
        ...(f.dead && this.downable(f) && f.deadTime < DOWNED_SECONDS ? { down: Math.max(0, Math.ceil(DOWNED_SECONDS - f.deadTime)) } : {}),
      })),
    };
  }

  /** The mode's name for the HUD. */
  get name(): string {
    return MODE_NAMES[this.mode];
  }
}
