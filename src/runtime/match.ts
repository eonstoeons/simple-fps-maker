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
import { DOWNED_SECONDS, GOAL_NAMES, MODE_NAMES, TEAM_NAMES, enemyScale, type BotSkill, type MatchMode, type MultiplayerSettings, type TeamGoal } from '../project/multiplayer';
import type { Difficulty, EnemyId } from '../project/types';
import type { Fighter } from './fighters';
import { CLASSIC_ROLE, pickRole, planWave, type EntryStyle, type Role, type WaveKind, type WavePlan } from './hordeDirector';
import { goalUnit, tickObjectives, type ObjectiveState } from './objectives';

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
  /** MPH: how the match is playing (for tests and the playtest numbers). */
  play?: MatchPlayStats;
  /** MPH: horde: what this wave is about, in plain words ("Fast ones: keep moving"). */
  waveName?: string;
  /** MPH: team games: what the teams play for (missing: kills), and the hill, points or flags as the host has them. */
  goal?: TeamGoal;
  objectives?: ObjectiveState;
}

/** MPH: play numbers the host keeps: fairness (deathmatch and team) and the horde director's (horde). */
export interface MatchPlayStats {
  /** Kills of a fighter within SPAWN_KILL_SECONDS of coming in. */
  spawnKills: number;
  /** Kills of fighters by fighters. */
  kills: number;
  /** Seconds into the match of the first kill of a fighter by a fighter (null: none yet). */
  firstKillAt: number | null;
  /** Horde: enemies found stuck and brought back to an entry near the players. */
  stuck?: number;
  /** Horde: each wave played: its purpose, enemies and seconds it took (the last 50). */
  waves?: { n: number; kind: WaveKind; count: number; seconds: number }[];
}

/** MPH: how the horde director wants an enemy brought in. */
export interface SpawnHint {
  wave: number;
  /** What the enemy is for in this wave (the game may bring a library creature of the same kind of role). */
  role: Role;
  entries: EntryStyle;
  /** Side waves: the entry (index) they mostly come from. */
  main: number;
}

/** MPH: team objectives: sudden death that stays level this long ends in a draw. */
export const SUDDEN_MAX = 120;

/** MPH: a kill this soon after coming in counts as a spawn kill. */
export const SPAWN_KILL_SECONDS = 3;

/** What the match needs from the game. */
export interface MatchHost {
  readonly time: number;
  rand(): number;
  fighters(): readonly Fighter[];
  /** Enemies still standing. */
  enemiesAlive(): number;
  /** Horde: bring in one enemy (somewhere out of the players' sight if possible). False if there was nowhere. */
  spawnEnemy(kind: EnemyId, hint?: SpawnHint): boolean;
  /** MPH: the game's difficulty (the horde director shapes waves by it). Absent: Medium. */
  difficulty?(): Difficulty;
  /** MPH: the roles the chosen enemies cover, library creatures too. Absent: the classic enemies' roles. */
  hordeRoles?(): ReadonlySet<Role>;
  /** MPH: horde entries on the map (for side waves). */
  entryCount?(): number;
  /** Bring a fighter (a bot, or everyone after a horde wave) back to life at a start. */
  revive(f: Fighter): void;
  /** Put the items taken back (horde: between waves). */
  restoreItems(): void;
  /** PWR: the round ended (a wave was beaten): power-ups that last until the end of the round wear off. */
  roundOver?(): void;
  /** Something to tell everyone (kills, waves). */
  announce(text: string): void;
  /** The match is over. */
  over(): void;
  /** NET: horde, between waves: everyone's ammo (and health) back. */
  refill?(what: 'ammo' | 'all'): void;
}

/** How common each classic enemy is within its role (the horde director picks the role). */
const HORDE_WEIGHT: Record<Exclude<EnemyId, 'boss'>, number> = {
  zombie: 4,
  soldier: 3,
  skitter: 2,
  demon: 2,
  hound: 2,
  bloater: 1.5,
  gunner: 1.5,
  alien: 1.5,
};
/** QPL-2: "1 kill", "3 kills" (plain English in results and on the HUD). */
export const killsText = (n: number): string => `${n} ${n === 1 ? 'kill' : 'kills'}`;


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
  /** MPH: when sudden death began (match clock). */
  private suddenAt = 0;
  /** NET: horde team lives used, and who has already used one (until they are back). */
  livesUsed = 0;
  private outCounted = new Set<Fighter>();
  /** Horde: enemies of this wave still to come in, and the rest before the next wave. */
  toSpawn = 0;
  private spawnTimer = 0;
  private bossDue = false;
  /** MPH: this wave's plan (horde director), its side entry, when it began and whether the supplies came back yet. */
  plan: WavePlan | null = null;
  private entryMain = 0;
  private waveStart = 0;
  private restocked = false;
  breakLeft = 0;
  /** Guests copy the host's status here. */
  remote: MatchStatus | null = null;
  /** MPH: play numbers, and when each fighter last came in (match clock). */
  readonly play: MatchPlayStats = { spawnKills: 0, kills: 0, firstKillAt: null };
  private spawnedAt = new Map<Fighter, number>();
  /** MPH: team objectives (King of the Hill, Domination, Capture the Flag), run by the host; null: kills only. */
  objectives: ObjectiveState | null = null;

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

  /** MPH: what a team match is played for ('kills' in every other mode). */
  get goal(): TeamGoal {
    return this.mode === 'team' ? (this.settings.team.goal ?? 'kills') : 'kills';
  }

  /** MPH: the host's objectives for this map (the game finds the hill, points or flags). */
  setObjectives(st: ObjectiveState | null): void {
    this.objectives = st;
  }

  /** MPH: the score that wins a team match with an objective (0: no limit). */
  private goalLimit(): number {
    const t = this.settings.team;
    return this.goal === 'hill' ? t.hillScore : this.goal === 'points' ? t.pointScore : this.goal === 'flag' ? t.flagScore : t.fragLimit;
  }

  /** MPH: one step of the objectives: who holds what, the team scores, a win at the goal's score. */
  private tickGoal(dt: number): void {
    const st = this.objectives;
    if (!st || this.phase !== 'playing') return;
    const people = this.host.fighters().map((f) => ({ slot: f.slot, team: f.team, x: f.p.x, y: f.p.y, z: f.p.z, alive: !f.dead && !f.left, name: f.name }));
    for (const e of tickObjectives(st, people, dt)) this.host.announce(e.text);
    this.teamScores = [st.score[0], st.score[1]];
    this.checkLimits();
    // Sudden death: the first point or capture that breaks the tie wins (checkLimits may have ended it already).
    const limit = this.limitSeconds();
    if (this.sudden && (this.phase as MatchPhase) !== 'over' && !this.tied()) this.end(this.leaderText(!!limit && this.clock >= limit));
    // MPH (PT2-1b): both teams scoring alike for ever (each holding as many points): a draw after SUDDEN_MAX seconds.
    if (this.sudden && (this.phase as MatchPhase) !== 'over' && this.clock - this.suddenAt >= SUDDEN_MAX) {
      const [r, b] = this.teamScores;
      this.end(`Still level after ${SUDDEN_MAX / 60} minutes of sudden death: a draw, ${goalUnit(this.goal as Exclude<TeamGoal, 'kills'>, r)} to ${b}.`);
    }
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
        this.suddenAt = this.clock;
        this.host.announce(`Time's up on a tie: sudden death! The next ${this.objectives ? (this.goal === 'flag' ? 'capture' : 'point') : 'kill'} wins.`);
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
    if (this.objectives) this.tickGoal(dt);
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
    const plan = this.plan;
    // A breather wave: the supplies come back once half of it is beaten.
    if (plan?.restock && !this.restocked && this.toSpawn + h.enemiesAlive() <= plan.count / 2) {
      this.restocked = true;
      h.restoreItems();
      h.announce('Supplies are back. Stock up!');
    }
    if (this.toSpawn > 0 || this.bossDue) {
      this.spawnTimer -= dt;
      if (this.spawnTimer <= 0 && h.enemiesAlive() < (plan?.atOnce ?? 18)) {
        this.spawnTimer = plan?.interval ?? 0.7;
        // The boss comes once half its escort is in.
        if (this.bossDue && (this.toSpawn <= (plan?.count ?? 0) / 2 || !this.toSpawn)) {
          if (h.spawnEnemy('boss', this.hint('heavy'))) this.bossDue = false;
        } else if (this.toSpawn > 0) {
          const role = plan ? pickRole(plan, h.rand()) : 'plain';
          if (h.spawnEnemy(this.pickKind(role), this.hint(role))) this.toSpawn--;
        }
      }
      return;
    }
    if (h.enemiesAlive() > 0) return;
    // MPH: the wave's numbers (for the playtest checks).
    if (plan) {
      const log = (this.play.waves ??= []);
      log.push({ n: plan.n, kind: plan.kind, count: plan.count, seconds: Math.round((this.clock - this.waveStart) * 10) / 10 });
      if (log.length > 50) log.shift();
    }
    // The wave is beaten.
    if (hz.waves > 0 && this.wave >= hz.waves) {
      this.end(`All ${hz.waves} waves beaten!`);
      return;
    }
    this.phase = 'break';
    this.breakLeft = hz.breakTime;
    h.roundOver?.();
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
    // MPH: the horde director plans the wave (hordeDirector.ts): its purpose, size, pace and where it comes from.
    // A little bigger with more people (spec §7.3: "Scale enemies"), as before.
    const more = enemyScale(this.settings, this.mode, this.people(), 'count');
    const players = this.host.fighters().filter((f) => !f.left).length;
    const plan = planWave(this.wave, hz, { difficulty: this.host.difficulty?.() ?? 'medium', players, scale: more, have: this.roles() });
    this.plan = plan;
    this.toSpawn = plan.count;
    this.bossDue = plan.boss;
    this.spawnTimer = 0;
    this.waveStart = this.clock;
    this.restocked = false;
    this.entryMain = Math.floor(this.host.rand() * Math.max(1, this.host.entryCount?.() ?? 1));
    this.host.announce(`Wave ${this.wave}: ${plan.name.charAt(0).toLowerCase()}${plan.name.slice(1)}!`);
  }

  /** The roles the chosen enemies cover. */
  private roles(): ReadonlySet<Role> {
    const own = this.host.hordeRoles?.();
    if (own && own.size) return own;
    const kinds = this.settings.horde.enemies.filter((k): k is Exclude<EnemyId, 'boss'> => k !== 'boss' && k in CLASSIC_ROLE);
    return new Set(kinds.length ? kinds.map((k) => CLASSIC_ROLE[k]) : (['plain'] as Role[]));
  }

  private hint(role: Role): SpawnHint {
    return { wave: this.wave, role, entries: this.plan?.entries ?? 'spread', main: this.entryMain };
  }

  /** A classic enemy for a role (by how common each is); none of that role chosen: any chosen one (the game may bring a library creature of the role). */
  private pickKind(role: Role): EnemyId {
    const kinds = this.settings.horde.enemies.filter((k): k is Exclude<EnemyId, 'boss'> => k !== 'boss' && k in HORDE_WEIGHT);
    const ofRole = kinds.filter((k) => CLASSIC_ROLE[k] === role);
    const list = ofRole.length ? ofRole : kinds.length ? kinds : (['zombie'] as const);
    const total = list.reduce((n, k) => n + HORDE_WEIGHT[k], 0);
    let r = this.host.rand() * total;
    for (const k of list) {
      r -= HORDE_WEIGHT[k];
      if (r <= 0) return k;
    }
    return list[0];
  }

  /** MPH: a fighter came in at a start now (for counting spawn kills). */
  noteSpawn(f: Fighter): void {
    this.spawnedAt.set(f, this.clock);
  }

  /** Someone died. `by`: the fighter who killed them, or null (an enemy, the map, themselves). */
  died(victim: Fighter, by: Fighter | null, how: string): void {
    if (!this.isHost) return;
    victim.deaths++;
    if (by && by !== victim) {
      this.play.kills++;
      if (this.play.firstKillAt === null) this.play.firstKillAt = Math.round(this.clock * 10) / 10;
      const at = this.spawnedAt.get(victim);
      if (at !== undefined && this.clock - at < SPAWN_KILL_SECONDS) this.play.spawnKills++;
    }
    victim.respawnIn = this.respawnDelay(victim);
    const h = this.host;
    if (by && by !== victim) {
      const teamKill = this.mode === 'team' && by.team === victim.team;
      if (this.mode === 'deathmatch' || this.mode === 'team') by.frags += teamKill ? -1 : 1;
      // MPH: with an objective the team score is the objective's (kills still count for each player).
      if (this.mode === 'team' && !teamKill && !this.objectives) this.teamScores[by.team as 0 | 1]++;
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
      const lim = this.objectives ? this.goalLimit() : this.settings.team.fragLimit;
      const [r, b] = this.teamScores;
      if (lim <= 0 || (r < lim && b < lim)) return;
      // MPH (PT2-1): both teams reach the score in the same moment, level (Domination: each holding as many points):
      // as a tie at the time limit: sudden death (the next point decides; a draw if it stays level a while), or a draw.
      if (r === b) {
        if (this.sudden) return;
        if (this.settings.team.tie === 'sudden') {
          this.sudden = true;
          this.suddenAt = this.clock;
          const next = !this.objectives ? 'kill' : this.goal === 'flag' ? 'capture' : 'point';
          this.host.announce(`Both teams reached the score together: sudden death! The next ${next} wins.`);
        } else this.end(`Both teams reached the score together: a draw, ${this.objectives ? goalUnit(this.goal as Exclude<TeamGoal, 'kills'>, r) : r} each.`);
        return;
      }
      const t = r > b ? 0 : 1;
      const won = this.objectives ? goalUnit(this.goal as Exclude<TeamGoal, 'kills'>, this.teamScores[t]) : String(this.teamScores[t]);
      this.end(`${TEAM_NAMES[t]} team wins, ${won} to ${this.teamScores[1 - t]}${this.objectives ? ` (${GOAL_NAMES[this.goal]})` : ''}!`);
    }
  }

  private leaderText(timeUp: boolean): string {
    const lead = timeUp ? "Time's up. " : '';
    if (this.mode === 'team') {
      const [r, b] = this.teamScores;
      if (this.objectives && this.goal !== 'kills') {
        const g = this.goal;
        return r === b ? `${lead}A draw, ${goalUnit(g, r)} each.` : `${lead}${r > b ? 'Red' : 'Blue'} team wins, ${goalUnit(g, Math.max(r, b))} to ${Math.min(r, b)}!`;
      }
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
      play: { ...this.play, ...(this.play.waves ? { waves: [...this.play.waves] } : {}) },
      ...(this.mode === 'horde' && this.plan ? { waveName: this.plan.name } : {}),
      ...(this.objectives ? { goal: this.goal, objectives: structuredClone(this.objectives) } : {}),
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
