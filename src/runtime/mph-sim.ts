/**
 * MPH playtest harness: bot matches and horde runs with no browser, for measuring fairness and finding exploits.
 *
 * Uses the real pieces: the map generator, the space (walls, floors, heights), the Mover (walking and falling), the
 * bots (thinkBot), the enemy brain and its distance maps (Nav), the spawn picker (pickSpawn) and the match rules
 * (Match). Only what needs a screen, sound or the network is faked:
 *   - shots: bullets as in the game (rayHitsBody against bodies, walls stop them); rockets, grenades, plasma and arrows
 *     fly straight at their speed and burst on the first wall or body (grenades do not bounce or arc);
 *   - enemy fireballs fly straight at FIREBALL_SPEED; a soldier's hit is the brain's own;
 *   - doors count as open, lifts stay where they rest, water is walked through (no swimming), floors do not hurt;
 *   - bots have endless ammunition (as in the game); pickups: weapons stay, health/armour/power-ups come back.
 *
 * Every random number comes from one seeded generator, so a run repeats exactly.
 *
 * Use (see mph-sim.test.ts):
 *   loadMap(options, mode)           a generated map with its starts, spare spots, horde entries and items
 *   runVersus(map, { bots, rule })   deathmatch / team bots; rule 'new' (pickSpawn) or 'old' (furthest + noise)
 *   runHorde(map, { bots, difficulty })  horde waves against bots (one is a stand-in for the person playing)
 *   auditMap(map)                    static checks: starts in sight of starts, dead-end starts, unreachable things,
 *                                    power weapons by starts, perches walkers cannot reach, one-door pockets
 *   parkTest(map, spot, ...)         horde with every fighter parked on one spot (camping exploits)
 */
import { generateMap, type GenOptions, type GenResult } from '../project/generator';
import { buildSpace, columnIndex, spanAt, standHeight, SPAN_SKY, type Space } from '../project/space';
import { MAX_STEP_UP, PLAYER_HEIGHT, type Difficulty, type EnemyId, type Level, type Thing, type WeaponId } from '../project/types';
import { findPlayerStart } from '../project/maps';
import { isMarker, isPower, thingInfo } from '../project/things';
import { appearsOn, enemyStats, startWeapons, weaponSettingsOf } from '../project/rules';
import { appearsInMode, DOWNED_SECONDS, normalizeMultiplayer, REVIVE_HEALTH, type MultiplayerSettings } from '../project/multiplayer';
import { defaultSettings } from '../project/defaults';
import { floorHazard } from '../project/powers';
import type { GameSettings } from '../project/types';
import { FAR, Nav } from './nav';
import { EYE_HEIGHT, JUMP_HEIGHT, Mover, PLAYER_RADIUS, type Body, type PlayerState } from './player';
import { makeBot, thinkBot, type BotHost, type BotItem, type BotState } from './bots';
import { makeFighter, type Fighter } from './fighters';
import { pickSpawn, SPAWN_MEMORY, SPAWN_SIGHT, type SpawnPerson, type SpawnSpot, type SpawnUse } from './spawnPick';
import { Match, type MatchHost, type MatchStatus, type RosterEntry, type SpawnHint } from './match';
import { pickEntry, type EntrySpot } from './hordeDirector';
import { EnemyBrain, enemyDef, enemyMiddle, makeEnemy, rayHitsBody, rayHitsEnemy, UNIT, type Enemy, type EnemyHost, type Target } from './enemies';
import { WEAPONS, type WeaponDef } from './weapons';
import { decorationSize } from '../assets/builtin';
import { getProp } from '../assets/library';

// ------------------------------------------------------------------ random numbers

/** A seeded random generator (the game's own kind): the same seed gives the same numbers. */
export function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A number from a word (map codes as seeds). */
export function seedOf(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

// ------------------------------------------------------------------ the map

export type SimMode = 'deathmatch' | 'team' | 'horde';

export interface SimItem {
  id: string;
  type: string;
  x: number;
  y: number;
  z: number;
  kind: BotItem['kind'];
  weapon?: WeaponId;
  taken: boolean;
  backAt: number;
}

export interface SimMap {
  /** "deathmatch small horror AB12-CD34". */
  label: string;
  options: Partial<GenOptions>;
  gen: GenResult;
  level: Level;
  space: Space;
  mode: SimMode;
  difficulty: Difficulty;
  settings: GameSettings;
  /** The mode's starts, as the game collects them (team: red 0, blue 1). */
  starts: SpawnSpot[];
  /** Deathmatch and team: open floor the new spawn rule falls back on. */
  spare: SpawnSpot[];
  /** Horde entries (horde_spawn with its wave/side/boss, else placed enemies' spots, else open floor). */
  hordeSpots: EntrySpot[];
  /** Pickups (weapons, health, armour, power-ups, ammunition). */
  items: SimItem[];
  /** Solid props and barrels (in the way of walking). */
  props: Body[];
  /** Spans players can walk to from the starts (doors open). */
  reach: Uint8Array;
}

const POWER_WEAPONS: readonly string[] = ['rocket', 'plasma', 'minigun', 'sniper', 'grenade', 'double'];

/** Generate a map and collect what a match needs from it, as the game does (collectStarts, openSpots). */
export function loadMap(options: Partial<GenOptions>, mode: SimMode = (options.mode as SimMode) ?? 'deathmatch'): SimMap {
  const opts: Partial<GenOptions> = { music: false, mode, ...options };
  const gen = generateMap(opts);
  return mapFromLevel(gen, opts, mode);
}

export function mapFromLevel(gen: GenResult, options: Partial<GenOptions>, mode: SimMode): SimMap {
  const level = gen.level;
  const space = buildSpace(level);
  const difficulty: Difficulty = (options.difficulty as Difficulty) ?? 'medium';
  const settings = defaultSettings('sim', level.id);
  const style = (gen.resolved as { hordeStyle?: string }).hordeStyle;
  const label = `${mode} ${options.size ?? 'medium'} ${gen.resolved.theme}${mode === 'horde' && style ? `/${style}` : ''} ${options.code ?? ''}`.trim();
  const markers: { t: Thing; f: number }[] = [];
  const enemySpots: { x: number; y: number; z: number }[] = [];
  const items: SimItem[] = [];
  const props: Body[] = [];
  level.floors.forEach((floor, f) => {
    for (const t of floor.things) {
      if (t.type === 'player_start' || !appearsOn(t, difficulty)) continue;
      if (isMarker(t.type)) {
        markers.push({ t, f });
        continue;
      }
      if (!appearsInMode(t, mode)) continue;
      const z = standHeight(space, f, t.x, t.y);
      if (t.type.startsWith('enemy_')) {
        enemySpots.push({ x: t.x, y: t.y, z });
        continue;
      }
      if (t.props.hidden === true) continue;
      if (t.type === 'barrel') {
        props.push({ x: t.x, y: t.y, z, r: 0.22, h: 3.8, solid: true });
        continue;
      }
      if (t.type === 'decoration') {
        // As the game sizes a solid decoration (only props standing on the floor are in the way).
        const art = typeof t.props.art === 'string' ? t.props.art : '';
        const prop = art ? getProp(art) : undefined;
        if (art && t.props.solid === true && (!prop || prop.mount === 'stand')) {
          const size = typeof t.props.size === 'number' ? Math.max(0.1, Math.min(prop ? 8 : 4, t.props.size)) : decorationSize(art);
          props.push({ x: t.x, y: t.y, z, r: Math.min(prop ? Math.max(0.45, size * 0.4) : 0.45, size * 0.3), h: size / UNIT, solid: true });
        }
        continue;
      }
      const info = thingInfo(t.type);
      if (!info || info.broken) continue;
      const isItem = t.type.startsWith('weapon_') || t.type.startsWith('pickup_') || t.type.startsWith('ammo_') || isPower(t.type);
      if (!isItem) continue;
      const weapon = info.weapon ? ((WEAPONS[info.weapon]?.base ?? info.weapon) as WeaponId) : undefined;
      const kind: BotItem['kind'] = info.weapon
        ? 'weapon'
        : t.type === 'pickup_health' || t.type === 'pickup_medkit' || t.type === 'pickup_vial'
          ? 'health'
          : t.type === 'pickup_armor' || t.type === 'pickup_helmet'
            ? 'armor'
            : isPower(t.type)
              ? 'power'
              : info.ammo
                ? 'ammo'
                : 'other';
      items.push({ id: t.id, type: t.type, x: t.x, y: t.y, z, kind, ...(weapon ? { weapon } : {}), taken: false, backAt: 0 });
    }
  });
  // Starts, as collectStarts.
  const at = (t: Thing, f: number, team = -1): SpawnSpot => ({ x: t.x, y: t.y, z: standHeight(space, f, t.x, t.y), floor: f, angle: t.angle, team });
  const found = findPlayerStart(level);
  const main = found ? at(found.thing, level.floors.indexOf(found.floor)) : null;
  const of = (type: string, team = -1) => markers.filter((m) => m.t.type === type).map((m) => at(m.t, m.f, team));
  let starts: SpawnSpot[] = [];
  if (mode === 'horde') starts = [...(main ? [main] : []), ...of('start_coop')];
  else if (mode === 'deathmatch') starts = of('start_dm');
  else {
    starts = [...of('start_red', 0), ...of('start_blue', 1)];
    if (!starts.length) starts = of('start_dm');
  }
  if (mode !== 'horde' && !starts.length) starts = [...of('start_coop'), ...of('start_red'), ...of('start_blue'), ...(main ? [main] : [])];
  const fromSpans = [...starts, ...(main ? [main] : [])].map((s) => spanAt(space, Math.floor(s.x), Math.floor(s.y), s.z + 0.01));
  const reach = walkReach(space, fromSpans);
  const map: SimMap = { label, options, gen, level, space, mode, difficulty, settings, starts, spare: [], hordeSpots: [], items, props, reach };
  const need = mode === 'horde' ? 1 : 6;
  if (starts.length < need && main) starts.push(...openSpots(map, need - starts.length, mode === 'horde' ? main : null, main.floor));
  if (mode !== 'horde') map.spare = openSpots(map, 10, null, main?.floor ?? starts[0]?.floor ?? 0);
  map.hordeSpots = markers
    .filter((m) => m.t.type === 'horde_spawn')
    .map((m) => {
      const a = at(m.t, m.f);
      const from = Math.max(1, Math.round(Number(m.t.props?.wave) || 1));
      const side = typeof m.t.props?.side === 'string' && m.t.props.side ? m.t.props.side : undefined;
      return { x: a.x, y: a.y, z: a.z, from, ...(side ? { side } : {}), ...(m.t.props?.boss === true ? { boss: true } : {}) };
    });
  if (!map.hordeSpots.length) map.hordeSpots = enemySpots;
  if (!map.hordeSpots.length && main) map.hordeSpots = openSpots(map, 8, null, main.floor).map(({ x, y, z }) => ({ x, y, z }));
  return map;
}

/** Open floor to stand on, as the game's openSpots: near `around` (closest first) or spread as far apart as possible. */
function openSpots(map: SimMap, n: number, around: { x: number; y: number } | null, floorIndex: number): SpawnSpot[] {
  const { level, space } = map;
  const floor = level.floors[floorIndex];
  let cells: { x: number; y: number; z: number }[] = [];
  for (let y = 0; y < floor.height; y++)
    for (let x = 0; x < floor.width; x++) {
      const c = floor.cells[y * floor.width + x];
      if (c.kind !== 'floor' || floorHazard(c) || c.window || c.door) continue;
      const z = standHeight(space, floorIndex, x + 0.5, y + 0.5);
      if (!Number.isFinite(z)) continue;
      cells.push({ x: x + 0.5, y: y + 0.5, z });
    }
  const used = map.starts.map((s) => ({ x: s.x, y: s.y }));
  const walkable = cells.filter((c) => map.reach[spanAt(space, Math.floor(c.x), Math.floor(c.y), c.z + 0.01)] === 1);
  if (walkable.filter((c) => used.every((u) => Math.hypot(u.x - c.x, u.y - c.y) >= 0.9)).length >= n) cells = walkable;
  const out: SpawnSpot[] = [];
  for (let i = 0; i < n && cells.length; i++) {
    let best = cells[0];
    let bestScore = around ? Infinity : -Infinity;
    for (const c of cells) {
      const near = used.reduce((m, u) => Math.min(m, Math.hypot(u.x - c.x, u.y - c.y)), Infinity);
      if (around) {
        if (near < 0.9) continue;
        const d = Math.hypot(c.x - around.x, c.y - around.y);
        if (d < bestScore) {
          bestScore = d;
          best = c;
        }
      } else if (near > bestScore) {
        bestScore = near;
        best = c;
      }
    }
    used.push(best);
    out.push({ ...best, floor: floorIndex, angle: 0, team: -1 });
  }
  return out;
}

// ------------------------------------------------------------------ geometry

/** As the game's pointAt (no lifts, doors open). */
export function pointAt(space: Space, x: number, y: number, z: number): 'open' | 'solid' | 'sky' {
  const c = columnIndex(space, Math.floor(x), Math.floor(y));
  if (c < 0) return 'solid';
  const end = space.first[c] + space.count[c];
  for (let k = space.first[c]; k < end; k++) {
    if (z < space.bottom[k]) return 'solid';
    if (z < space.top[k]) return 'open';
  }
  const last = end - 1;
  return last >= space.first[c] && space.flags[last] & SPAN_SKY ? 'sky' : 'solid';
}

/** Nothing solid on the straight line between two points (z in height steps): the game's lineClear. */
export function lineClear(space: Space, ax: number, ay: number, az: number, bx: number, by: number, bz: number): boolean {
  const len = Math.hypot(bx - ax, by - ay, (bz - az) * UNIT);
  const n = Math.max(1, Math.ceil(len / 0.1));
  for (let i = 1; i < n; i++) {
    const t = i / n;
    if (pointAt(space, ax + (bx - ax) * t, ay + (by - ay) * t, az + (bz - az) * t) === 'solid') return false;
  }
  return true;
}

/** Eye to eye, or eye to the middle of the body (as the spawn picker tests). */
function sees(space: Space, ax: number, ay: number, aEye: number, bx: number, by: number, bz: number): boolean {
  return lineClear(space, ax, ay, aEye, bx, by, bz + EYE_HEIGHT) || lineClear(space, ax, ay, aEye, bx, by, bz + EYE_HEIGHT * 0.5);
}

const N4 = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
] as const;

/** Every span walkable from `from` (climb: how high a step up can be; a jumping player manages more). */
export function walkReach(space: Space, from: readonly number[], climb = MAX_STEP_UP, blocked?: Uint8Array): Uint8Array {
  const seen = new Uint8Array(space.spanCount);
  const stack: number[] = [];
  for (const s of from) if (s >= 0 && !seen[s]) ((seen[s] = 1), stack.push(s));
  while (stack.length) {
    const s = stack.pop()!;
    const c = space.column[s];
    const x = c % space.width;
    const y = (c - x) / space.width;
    for (const [dx, dy] of N4) {
      const nc = columnIndex(space, x + dx, y + dy);
      if (nc < 0) continue;
      for (let t = space.first[nc]; t < space.first[nc] + space.count[nc]; t++) {
        if (seen[t] || (blocked && blocked[t])) continue;
        const up = space.bottom[t] - space.bottom[s];
        if (up > climb) continue;
        if (Math.min(space.top[s], space.top[t]) - Math.max(space.bottom[s], space.bottom[t]) < PLAYER_HEIGHT) continue;
        seen[t] = 1;
        stack.push(t);
      }
    }
  }
  return seen;
}

const spanXY = (space: Space, k: number) => {
  const c = space.column[k];
  const x = c % space.width;
  return { x, y: (c - x) / space.width, z: space.bottom[k] };
};

// ------------------------------------------------------------------ the arena (one match)

const FIREBALL_SPEED = 8;
const AIM_HELP = 2.5;
const WALK_RADIUS = 0.45;
const MELEE: readonly string[] = ['knife', 'axe'];

interface Flying {
  owner: Fighter;
  def: WeaponDef;
  x: number;
  y: number;
  z: number;
  d: { x: number; y: number; z: number };
  speed: number;
  left: number;
}

interface Fireball {
  from: Enemy;
  x: number;
  y: number;
  z: number;
  d: { x: number; y: number; z: number };
  speed: number;
  left: number;
  damage: number;
}

export type SpawnRule = 'new' | 'old';

export interface Spot {
  x: number;
  y: number;
  z: number;
}

interface FighterLog {
  spawnedAt: number;
  lastStart: string;
  /** Position once a second (for stuck checks), with the time. */
  trail: { t: number; x: number; y: number }[];
  stuckUntil: number;
}

interface EnemyLog {
  wave: number;
  born: number;
  reached: boolean;
  trail: { t: number; x: number; y: number }[];
  stuck: boolean;
  stuckAt?: { x: number; y: number; z: number };
  /** Times the stuck rescue moved it. */
  rescued: number;
}

export interface ArenaOptions {
  seed: number;
  bots: number;
  skill?: 'easy' | 'normal' | 'hard';
  rule?: SpawnRule;
  /** Seconds per tick (the game: 1/60). */
  dt?: number;
  /** Horde: fighters that never walk (they still turn and shoot): the camping test. A list: one spot per fighter (by turns). */
  parkAt?: Spot | Spot[] | null;
  /** Multiplayer settings over the defaults. */
  mp?: Partial<MultiplayerSettings>;
  /** Spawn protection seconds (deathmatch and team; the game's default is 2). */
  protection?: number;
  /** Horde: the game's stuck rescue (default on; off measures the raw map). */
  rescue?: boolean;
  /** Bots' way-finding goes round cells a solid prop stands in (the game's bots do not: only enemies' maps do). */
  botsAvoidProps?: boolean;
}

class Arena {
  time = 0;
  readonly rand: () => number;
  readonly space: Space;
  readonly mover: Mover;
  readonly fighters: Fighter[] = [];
  readonly bots = new Map<Fighter, BotState>();
  enemies: Enemy[] = [];
  readonly match: Match;
  readonly defs: Record<string, WeaponDef> = {};
  readonly brain: EnemyBrain;
  readonly nav: Nav;
  flyNav: Nav | null = null;
  dryNav: Nav | null = null;
  readonly hasWater: boolean;
  private navTimer = 0;
  private bodies: Body[] = [];
  private flying: Flying[] = [];
  private fireballs: Fireball[] = [];
  private spawnLog: SpawnUse[] = [];
  readonly logs = new Map<Fighter, FighterLog>();
  readonly enemyLogs = new Map<Enemy, EnemyLog>();
  private botHost: BotHost;
  private enemyHost: EnemyHost;
  private hordeCount = 0;
  private entryWave = -1;
  private entryUsed: number[] = [];
  private stuckWatch = new Map<Enemy, { x: number; y: number; t: number }>();
  /** Horde: enemies the stuck rescue brought back to an entry; spawns refused (every entry too close to a player). */
  rescued = 0;
  noEntry = 0;
  readonly parked = new Set<Fighter>();
  /** This match's own pickups (taken, coming back): the map's list stays as it was. */
  readonly items: SimItem[];
  private readonly propCols = new Map<number, Body[]>();
  announcements: string[] = [];
  over = false;
  readonly startKit: WeaponId[];
  // Numbers.
  deaths = 0;
  spawnKills = 0;
  spawns = 0;
  spawnsSeen = 0;
  spawnsSeenClose = 0;
  repeatStarts = 0;
  firstContact: number | null = null;
  firstKill: number | null = null;
  kills = 0;
  stuckBots: { t: number; slot: number; x: number; y: number; z: number }[] = [];
  /** Horde: damage taken by fighters (all waves). */
  damageTaken = 0;
  /** Horde: per enemy, attacks it made. */
  attacks = 0;

  constructor(
    readonly map: SimMap,
    readonly o: ArenaOptions,
  ) {
    this.rand = seeded(o.seed);
    this.items = map.items.map((i) => ({ ...i, taken: false, backAt: 0 }));
    for (const p of map.props) {
      const c = columnIndex(map.space, Math.floor(p.x), Math.floor(p.y));
      if (c >= 0) this.propCols.set(c, [...(this.propCols.get(c) ?? []), p]);
    }
    this.space = map.space;
    this.hasWater = Array.from(map.space.swimTop).some((v) => !Number.isNaN(v));
    this.mover = new Mover(
      map.space,
      () => [],
      () => this.bodies,
    );
    for (const w of Object.keys(WEAPONS) as WeaponId[]) {
      const s = weaponSettingsOf(map.settings, w);
      this.defs[w] = { ...WEAPONS[w], damage: s.damage, rate: 1 / s.shotsPerSecond, range: s.range };
    }
    const kit = (map.level.startWeapons?.length ? map.level.startWeapons : startWeapons(map.settings)).map((w) => (WEAPONS[w]?.base ?? w) as WeaponId);
    this.startKit = kit.length ? kit : ['pistol'];
    const mode = map.mode;
    const prot = o.protection ?? 2;
    const raw = normalizeMultiplayer({});
    const settings: MultiplayerSettings = {
      ...raw,
      ...o.mp,
      deathmatch: { ...raw.deathmatch, fragLimit: 0, timeLimit: 0, spawnProtection: prot, ...o.mp?.deathmatch },
      team: { ...raw.team, fragLimit: 0, timeLimit: 0, spawnProtection: prot, ...o.mp?.team },
      horde: { ...raw.horde, ...o.mp?.horde },
    };
    const n = mode === 'horde' ? o.bots + 1 : o.bots;
    const roster: RosterEntry[] = [];
    for (let i = 0; i < n; i++) {
      const team = mode === 'team' ? i % 2 : -1;
      // Horde: the first one stands in for the person playing (bots follow them).
      const kind = mode === 'horde' && i === 0 ? 'local' : 'bot';
      const f = makeFighter(i, kind === 'local' ? 'Person' : `Bot ${i}`, i % 8, team, kind);
      f.body.solid = true;
      this.fighters.push(f);
      this.bots.set(f, makeBot(o.skill ?? 'normal', this.startKit));
      this.logs.set(f, { spawnedAt: 0, lastStart: '', trail: [], stuckUntil: 0 });
      roster.push({ slot: i, name: f.name, color: i % 8, team, bot: kind === 'bot', skill: o.skill ?? 'normal' });
    }
    this.botHost = this.makeBotHost();
    this.enemyHost = this.makeEnemyHost();
    this.brain = new EnemyBrain(this.enemyHost);
    this.nav = new Nav(map.space);
    this.match = new Match({ mode, role: 'host', online: false, localSlot: 0, roster, settings }, this.makeMatchHost());
    if (o.parkAt) for (const f of this.fighters) this.parked.add(f);
    // Everyone to a start, as placeFighters (where the others stood before does not count).
    const unplaced = new Set(this.fighters);
    for (const f of this.fighters) {
      this.placeAt(f, this.pickStart(f, unplaced));
      unplaced.delete(f);
      this.kit(f);
    }
    this.updateBodies();
  }

  // ---------------------------------------------------------------- hosts

  private makeBotHost(): BotHost {
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    const a = this;
    return {
      space: a.space,
      mode: a.map.mode,
      get time() {
        return a.time;
      },
      rand: () => a.rand(),
      fighters: () => a.fighters,
      enemies: () => a.enemies,
      isFoe: (x, y) => a.match.isFoe(x, y),
      lineClear: (ax, ay, az, bx, by, bz) => lineClear(a.space, ax, ay, az, bx, by, bz),
      move: (f, dx, dy, dt) => {
        if (a.parked.has(f)) dx = dy = 0;
        a.mover.move(f.p, dx, dy, dt, f.body);
        a.mover.settleEye(f.p, dt);
        f.body.x = f.p.x;
        f.body.y = f.p.y;
        f.body.z = f.p.z;
      },
      jump: (f) => {
        if (!a.parked.has(f)) a.mover.jump(f.p);
      },
      spanAt: (x, y, z) => spanAt(a.space, Math.floor(x), Math.floor(y), z),
      blocked: (column, k) => !!a.o.botsAvoidProps && a.propBlocked(column, k),
      openDoorAt: () => {},
      items: () => a.items.filter((i) => !i.taken),
      fire: (f, w, yaw, pitch) => a.fire(f, w, yaw, pitch),
      rate: (w) => a.defs[w]?.rate ?? 0.5,
      roamSpots: () => [...a.map.starts, ...a.items.filter((i) => !i.taken)],
      catchUp: (f, to) => {
        if (a.parked.has(f)) return false;
        const spot = openSpots(a.map, 1, to.p, 0)[0];
        if (!spot || Math.hypot(spot.x - to.p.x, spot.y - to.p.y) > 6) return false;
        a.placeAt(f, { ...spot, angle: (to.p.yaw * 180) / Math.PI });
        return true;
      },
      downed: () => (a.match.reviveOn() ? a.fighters.filter((f) => f.dead && !f.left && f.deadTime < DOWNED_SECONDS && a.match.downable(f)) : []),
      revive: (f, mate) => a.reviveMate(mate, f),
    };
  }

  private makeEnemyHost(): EnemyHost {
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    const a = this;
    let moved = false;
    const host: EnemyHost & { moved: () => boolean; reset: () => void } = {
      moved: () => moved,
      reset: () => {
        moved = false;
      },
      target: (e) => a.enemyTarget(e),
      get nav() {
        return a.nav;
      },
      get flyNav() {
        return a.flyNav;
      },
      get dryNav() {
        return a.dryNav;
      },
      ceilingOf: (e) => {
        const s = spanAt(a.space, Math.floor(e.x), Math.floor(e.y), e.z + 0.01);
        return s >= 0 ? a.space.top[s] : Infinity;
      },
      rand: () => a.rand(),
      lineClear: (ax, ay, az, bx, by, bz) => lineClear(a.space, ax, ay, az, bx, by, bz),
      moveEnemy: (e, dx, dy, dt, squeeze) => {
        moved = true;
        const others = squeeze ? a.enemies.filter((q) => q !== e && q.body.solid) : [];
        for (const q of others) q.body.solid = false;
        const r = e.body.r;
        if (r > WALK_RADIUS) e.body.r = WALK_RADIUS;
        try {
          return a.mover.move(e, dx, dy, dt, e.body);
        } finally {
          e.body.r = r;
          for (const q of others) q.body.solid = true;
          e.body.x = e.x;
          e.body.y = e.y;
          e.body.z = e.z;
        }
      },
      crowded: (e, dx, dy) => {
        const r = Math.min(e.body.r, WALK_RADIUS) + 0.15;
        const near = (b: Body) =>
          b !== e.body &&
          b.solid &&
          b.z < e.z + PLAYER_HEIGHT &&
          b.z + b.h > e.z &&
          Math.hypot(b.x - e.x, b.y - e.y) < r + b.r &&
          (b.x - e.x) * dx + (b.y - e.y) * dy > 0;
        return a.enemies.some((q) => near(q.body)) || a.map.props.some(near);
      },
      walkable: (e, dx, dy) => a.mover.probe(e.x + dx, e.y + dy, e.z, Math.min(e.body.r, WALK_RADIUS)) !== null,
      spanOf: (e) => spanAt(a.space, Math.floor(e.x), Math.floor(e.y), e.z + 0.01),
      openDoorFor: () => {},
      columnAt: (x, y) => columnIndex(a.space, Math.floor(x), Math.floor(y)),
      hurtTarget: (e, t, amount) => {
        a.noteAttack(e);
        a.hurtFighter(t as Fighter, amount, null, 'enemy');
      },
      bullet: (e) => a.noteAttack(e),
      throwFireball: (e, t, spread = 0, missile = 'fire') => {
        a.noteAttack(e);
        const p = (t as Fighter).p;
        const line = a.brain.shootFrom(e, p, 0.7, p.z + PLAYER_HEIGHT * 0.55);
        const fromZ = line?.from ?? e.z + e.def.height * 0.7;
        const toZ = line?.to ?? p.z + PLAYER_HEIGHT * 0.55;
        const flat = Math.max(0.01, Math.hypot(p.x - e.x, p.y - e.y));
        const yaw = Math.atan2(p.y - e.y, p.x - e.x) + spread;
        const pitch = Math.atan2((toZ - fromZ) * UNIT, flat);
        const d = aim(yaw, pitch);
        const speed = missile === 'rocket' ? FIREBALL_SPEED * 1.35 : missile === 'bolt' ? FIREBALL_SPEED * 1.7 : FIREBALL_SPEED;
        const off = e.def.radius + 0.15;
        a.fireballs.push({
          from: e,
          x: e.x + d.x * off,
          y: e.y + d.y * off,
          z: fromZ + d.z * off,
          d,
          speed,
          left: 40,
          damage: Math.round(e.stats.damage * (0.8 + a.rand() * 0.4)),
        });
      },
      missChance: () => 0,
      sound: () => {},
    };
    return host;
  }

  private makeMatchHost(): MatchHost {
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    const a = this;
    return {
      get time() {
        return a.time;
      },
      rand: () => a.rand(),
      fighters: () => a.fighters,
      enemiesAlive: () => a.enemies.filter((e) => e.mode !== 'dead').length,
      spawnEnemy: (kind, hint) => a.spawnHordeEnemy(kind, hint),
      difficulty: () => a.map.difficulty,
      entryCount: () => a.map.hordeSpots.length,
      revive: (f) => a.revive(f),
      restoreItems: () => {
        for (const i of a.items) i.taken = false;
      },
      announce: (text) => {
        a.announcements.push(`${a.time.toFixed(1)} ${text}`);
      },
      over: () => {
        a.over = true;
      },
      refill: (what) => {
        if (what === 'all') for (const f of a.fighters) if (!f.dead) f.health = Math.max(f.health, 100);
      },
    };
  }

  // ---------------------------------------------------------------- starts

  /** The game's pickStart for deathmatch, team and horde, with the old or the new rule for versus. */
  private pickStart(f: Fighter, unplaced: Set<Fighter> = new Set()): SpawnSpot {
    const starts = this.map.starts;
    const mode = this.map.mode;
    if (this.o.parkAt) {
      // Side by side round the spot (somewhere each fits).
      const all = this.o.parkAt;
      const order = this.fighters.indexOf(f);
      const p = Array.isArray(all) ? all[order % all.length] : all;
      const i = Array.isArray(all) ? Math.floor(order / all.length) : order;
      for (const r of [0.55, 0.3, 0.8, 0]) {
        const a = (i / Math.max(1, this.fighters.length)) * Math.PI * 2;
        const x = p.x + (i ? Math.cos(a) * r : 0);
        const y = p.y + (i ? Math.sin(a) * r : 0);
        if (this.mover.probe(x, y, p.z)) return { x, y, z: p.z, floor: 0, angle: 0, team: -1 };
      }
      return { ...p, floor: 0, angle: 0, team: -1 };
    }
    let list = mode === 'team' ? starts.filter((s) => s.team === f.team) : starts;
    if (!list.length) list = starts.filter((s) => s.team === -1);
    if (!list.length) list = starts;
    const alive = (o: Fighter) => o !== f && !o.dead && !o.left && !unplaced.has(o);
    const taken = (s: { x: number; y: number }) => this.fighters.some((o) => alive(o) && Math.hypot(o.p.x - s.x, o.p.y - s.y) < 0.6);
    if (mode === 'team' && list.every(taken)) list = [...list, ...starts.filter((s) => s.team === -1)];
    if (mode === 'horde') {
      const order = this.fighters.indexOf(f);
      const s = list[Math.max(0, order) % list.length];
      if (!taken(s)) return s;
    }
    if (mode !== 'horde' && (this.o.rule ?? 'new') === 'new') {
      const fair = this.fairStart(f, list, unplaced);
      if (fair) return fair;
    }
    // The old rule: furthest from everyone else alive (capped at 40), plus 0..3 at random.
    let best = list[0];
    let bestScore = -Infinity;
    for (const s of list) {
      let near = Infinity;
      for (const o of this.fighters) if (alive(o)) near = Math.min(near, Math.hypot(o.p.x - s.x, o.p.y - s.y));
      const score = Math.min(near, 40) + this.rand() * 3;
      if (score > bestScore) {
        bestScore = score;
        best = s;
      }
    }
    return best;
  }

  /** The game's fairStart (spawnPick.ts). */
  private fairStart(f: Fighter, list: SpawnSpot[], unplaced: Set<Fighter>): SpawnSpot | null {
    const people: SpawnPerson[] = [];
    for (const o of this.fighters) {
      if (o === f || o.dead || o.left || unplaced.has(o)) continue;
      people.push({ x: o.p.x, y: o.p.y, eyeZ: o.p.eyeZ || o.p.z + EYE_HEIGHT, foe: this.match.isFoe(f, o), fighting: o.shotAge < 2 || o.painAge < 2 });
    }
    let spare = this.map.spare;
    if (this.map.mode === 'team') {
      const near = (s: SpawnSpot, team: number) =>
        this.map.starts.reduce((m, q) => (q.team === team ? Math.min(m, Math.hypot(q.x - s.x, q.y - s.y)) : m), Infinity);
      spare = spare.filter((s) => near(s, f.team) < near(s, 1 - f.team));
    }
    const now = this.time;
    this.spawnLog = this.spawnLog.filter((u) => now - u.at <= SPAWN_MEMORY);
    const got = pickSpawn({
      spots: list,
      spare,
      people,
      enemies: this.enemies.filter((e) => e.mode !== 'dead'),
      history: this.spawnLog,
      now,
      slot: f.slot,
      teams: this.map.mode === 'team',
      eye: EYE_HEIGHT,
      lineClear: (ax, ay, az, bx, by, bz) => lineClear(this.space, ax, ay, az, bx, by, bz),
      rand: () => this.rand(),
    });
    if (!got) return null;
    this.spawnLog.push({ x: got.spot.x, y: got.spot.y, at: now, slot: f.slot });
    return got.spot;
  }

  private placeAt(f: Fighter, s: { x: number; y: number; z: number; angle: number }): void {
    const p = f.p;
    p.x = s.x;
    p.y = s.y;
    p.z = s.z;
    p.vz = 0;
    p.yaw = (s.angle * Math.PI) / 180;
    p.pitch = 0;
    p.onGround = true;
    p.eyeZ = p.z + EYE_HEIGHT;
    f.body.x = p.x;
    f.body.y = p.y;
    f.body.z = p.z;
  }

  /** Came in at a start: the spawn numbers. */
  private cameIn(f: Fighter): void {
    const log = this.logs.get(f)!;
    const key = `${f.p.x.toFixed(1)},${f.p.y.toFixed(1)}`;
    if (this.map.mode !== 'horde') {
      this.spawns++;
      if (log.lastStart === key) this.repeatStarts++;
      let seen = false;
      let close = false;
      for (const o of this.fighters) {
        if (o === f || o.dead || o.left || !this.match.isFoe(f, o)) continue;
        const d = Math.hypot(o.p.x - f.p.x, o.p.y - f.p.y);
        if (d >= SPAWN_SIGHT) continue;
        if (sees(this.space, o.p.x, o.p.y, o.p.eyeZ, f.p.x, f.p.y, f.p.z)) {
          seen = true;
          if (d < 20) close = true;
        }
      }
      if (seen) this.spawnsSeen++;
      if (close) this.spawnsSeenClose++;
    }
    log.lastStart = key;
    log.spawnedAt = this.time;
    log.trail = [];
    this.match.noteSpawn(f);
  }

  private kit(f: Fighter): void {
    f.health = 100;
    f.armor = 0;
    f.respawnIn = 0;
    f.dead = false;
    f.deadTime = 0;
    f.body.solid = true;
    const b = this.bots.get(f)!;
    b.owned = new Set(this.startKit);
    b.foe = null;
    b.goal = null;
    const prot = this.map.mode === 'horde' ? 0 : (this.o.protection ?? 2);
    f.safeUntil = prot > 0 ? this.time + prot : 0;
    this.cameIn(f);
  }

  private revive(f: Fighter): void {
    f.dead = false;
    f.deadTime = 0;
    this.placeAt(f, this.pickStart(f));
    this.kit(f);
  }

  private reviveMate(t: Fighter, by: Fighter): boolean {
    if (t === by || by.dead || by.left || !t.dead || t.left || !this.match.downable(t)) return false;
    if (t.deadTime > DOWNED_SECONDS) return false;
    t.dead = false;
    t.deadTime = 0;
    t.respawnIn = 0;
    t.health = REVIVE_HEALTH;
    t.body.solid = true;
    const b = this.bots.get(t);
    if (b) {
      b.foe = null;
      b.goal = null;
    }
    return true;
  }

  // ---------------------------------------------------------------- fighting

  fire(f: Fighter, w: WeaponId, yaw: number, pitch: number): void {
    const def = this.defs[w] ?? this.defs.pistol;
    f.shotAge = 0;
    f.shots++;
    f.safeUntil = 0;
    const eye = { x: f.p.x, y: f.p.y, z: f.p.eyeZ };
    if (def.projectile) {
      this.flying.push({ owner: f, def, ...eye, d: aim(yaw, pitch), speed: def.projectile.speed, left: def.range + 2 });
      return;
    }
    for (let i = 0; i < def.pellets; i++) {
      const d = aim(yaw + (this.rand() * 2 - 1) * def.spread, pitch + (this.rand() * 2 - 1) * def.spread * 0.6);
      this.resolveShot(f, def, eye, d);
    }
  }

  private wallDist(o: { x: number; y: number; z: number }, d: { x: number; y: number; z: number }, range: number): number {
    for (let t = 0.05; t <= range; t += 0.05) if (pointAt(this.space, o.x + d.x * t, o.y + d.y * t, o.z + d.z * t) !== 'open') return t;
    return range;
  }

  private resolveShot(shooter: Fighter, def: WeaponDef, eye: { x: number; y: number; z: number }, d: { x: number; y: number; z: number }): void {
    const melee = MELEE.includes(def.id) || def.range < 2;
    let at = this.wallDist(eye, d, def.range);
    let enemy: Enemy | null = null;
    for (const e of this.enemies) {
      const t = rayHitsEnemy(e, eye, d, at, melee ? 4 : AIM_HELP);
      if (t !== null && t < at) {
        at = t;
        enemy = e;
      }
    }
    let foe: Fighter | null = null;
    for (const f of this.fighters) {
      if (f === shooter || f.dead || f.left) continue;
      const t = rayHitsBody(f.p.x, f.p.y, f.p.z, PLAYER_RADIUS + 0.04, PLAYER_HEIGHT, eye, d, at, melee ? 3 : 1.5);
      if (t !== null && t < at) {
        at = t;
        foe = f;
      }
    }
    const amount = Math.round(def.damage * (0.85 + this.rand() * 0.3));
    if (foe) this.hurtFighter(foe, amount, shooter, def.name.toLowerCase());
    else if (enemy) this.hurtEnemy(enemy, amount, shooter);
  }

  private hurtEnemy(e: Enemy, amount: number, by: Fighter | null): void {
    if (this.brain.hurt(e, amount)) this.match.killedEnemy(by);
  }

  hurtFighter(f: Fighter, amount: number, by: Fighter | null, how: string): void {
    if (!(amount > 0) || f.dead || f.left || this.over) return;
    if (by && by !== f && !this.match.canHurt(by, f)) return;
    f.painAge = 0;
    if (f.safeUntil && this.time < f.safeUntil) return;
    const soaked = Math.min(f.armor, Math.round(amount / 3));
    f.armor -= soaked;
    f.health -= amount - soaked;
    if (this.map.mode === 'horde' && !by) this.damageTaken += amount - soaked;
    f.lastHurtBy = by ? by.slot : -1;
    if (f.health > 0) return;
    f.dead = true;
    f.health = 0;
    f.deadTime = 0;
    f.body.solid = false;
    const log = this.logs.get(f)!;
    if (this.map.mode !== 'horde') {
      this.deaths++;
      if (by && by !== f) {
        this.kills++;
        if (this.firstKill === null) this.firstKill = this.time;
        if (this.time - log.spawnedAt < 3) this.spawnKills++;
      }
    }
    this.match.died(f, by, by === f ? 'blew themselves up' : how);
  }

  private blast(x: number, y: number, z: number, def: WeaponDef, owner: Fighter): void {
    const r = def.projectile?.radius ?? 0;
    if (r <= 0) return;
    for (const e of this.enemies) {
      if (e.mode === 'dead') continue;
      const d = Math.max(0, Math.hypot(e.x - x, e.y - y, (enemyMiddle(e) - z) * UNIT) - e.def.radius);
      if (d >= r || !lineClear(this.space, x, y, z, e.x, e.y, enemyMiddle(e))) continue;
      this.hurtEnemy(e, Math.round(def.damage * (1 - d / r)), owner);
    }
    for (const f of this.fighters) {
      if (f.dead || f.left) continue;
      const fm = f.p.z + PLAYER_HEIGHT / 2;
      const fd = Math.hypot(f.p.x - x, f.p.y - y, (fm - z) * UNIT);
      if (fd >= r || !(fd < 0.6 || lineClear(this.space, x, y, z, f.p.x, f.p.y, fm))) continue;
      const k = 1 - fd / r;
      this.hurtFighter(f, Math.round((owner === f ? def.damage * 0.5 : def.damage) * k), owner, def.name.toLowerCase());
    }
  }

  private tickFlying(dt: number): void {
    const keep: Flying[] = [];
    for (const s of this.flying) {
      let go = s.speed * dt;
      let done = false;
      while (go > 0 && !done) {
        const step = Math.min(0.1, go);
        go -= step;
        s.left -= step;
        s.x += s.d.x * step;
        s.y += s.d.y * step;
        s.z += s.d.z * step;
        if (s.left <= 0) {
          done = true;
          break;
        }
        if (pointAt(this.space, s.x, s.y, s.z) !== 'open') {
          this.blast(s.x - s.d.x * 0.1, s.y - s.d.y * 0.1, s.z - s.d.z * 0.1, s.def, s.owner);
          done = true;
          break;
        }
        for (const f of this.fighters) {
          if (f === s.owner || f.dead || f.left) continue;
          if (Math.hypot(f.p.x - s.x, f.p.y - s.y) < PLAYER_RADIUS + 0.12 && s.z >= f.p.z && s.z <= f.p.z + PLAYER_HEIGHT) {
            if ((s.def.projectile?.radius ?? 0) > 0) this.blast(s.x, s.y, s.z, s.def, s.owner);
            else this.hurtFighter(f, Math.round(s.def.damage * (0.85 + this.rand() * 0.3)), s.owner, s.def.name.toLowerCase());
            done = true;
            break;
          }
        }
        if (done) break;
        for (const e of this.enemies) {
          if (e.mode === 'dead') continue;
          if (Math.hypot(e.x - s.x, e.y - s.y) < e.def.radius + 0.12 && s.z >= e.z && s.z <= e.z + e.def.height) {
            if ((s.def.projectile?.radius ?? 0) > 0) this.blast(s.x, s.y, s.z, s.def, s.owner);
            else this.hurtEnemy(e, Math.round(s.def.damage * (0.85 + this.rand() * 0.3)), s.owner);
            done = true;
            break;
          }
        }
      }
      if (!done) keep.push(s);
    }
    this.flying = keep;
  }

  private tickFireballs(dt: number): void {
    const keep: Fireball[] = [];
    for (const b of this.fireballs) {
      let go = b.speed * dt;
      let done = false;
      while (go > 0 && !done) {
        const step = Math.min(0.1, go);
        go -= step;
        b.left -= step;
        b.x += b.d.x * step;
        b.y += b.d.y * step;
        b.z += b.d.z * step;
        if (b.left <= 0 || pointAt(this.space, b.x, b.y, b.z) !== 'open') {
          done = true;
          break;
        }
        for (const f of this.fighters) {
          if (f.dead || f.left) continue;
          if (Math.hypot(f.p.x - b.x, f.p.y - b.y) < PLAYER_RADIUS + 0.2 && b.z >= f.p.z - 0.5 && b.z <= f.p.z + PLAYER_HEIGHT + 0.5) {
            this.hurtFighter(f, b.damage, null, 'enemy');
            done = true;
            break;
          }
        }
      }
      if (!done) keep.push(b);
    }
    this.fireballs = keep;
  }

  /** Bots pick up what they walk over (weapons stay for the others). */
  private collect(f: Fighter): void {
    const b = this.bots.get(f)!;
    for (const i of this.items) {
      if (i.taken || Math.hypot(i.x - f.p.x, i.y - f.p.y) > 0.7 || Math.abs(i.z - f.p.z) > 2.5) continue;
      if (i.kind === 'weapon' && i.weapon) {
        if (!b.owned.has(i.weapon)) b.owned.add(i.weapon);
        continue;
      }
      if (i.kind === 'health') {
        if (f.health >= 100 && i.type !== 'pickup_vial') continue;
        f.health = Math.min(i.type === 'pickup_vial' ? 200 : 100, f.health + (i.type === 'pickup_medkit' ? 50 : i.type === 'pickup_vial' ? 5 : 25));
      } else if (i.kind === 'armor') {
        if (f.armor >= 100) continue;
        f.armor = i.type === 'pickup_helmet' ? Math.min(200, f.armor + 5) : Math.max(f.armor, 100);
      } else if (i.kind === 'power') {
        if (i.type === 'power_mega') f.health = Math.max(f.health, 200);
      } else continue;
      i.taken = true;
      i.backAt = this.time + 30;
    }
  }

  // ---------------------------------------------------------------- horde enemies

  private enemyTarget(e: Enemy): Target {
    const cur = e.foe as Fighter | null | undefined;
    if (cur && !cur.dead && !cur.left && this.time < (e.foeCheck ?? 0)) return cur;
    e.foeCheck = this.time + 0.6 + this.rand() * 0.5;
    let best: Fighter | null = null;
    let bestD = Infinity;
    let bestSeen = false;
    for (const f of this.fighters) {
      if (f.dead || f.left) continue;
      const d = Math.hypot(f.p.x - e.x, f.p.y - e.y);
      const seen = d < e.stats.sight && this.brain.sees(e, f.p);
      if ((seen && !bestSeen) || (seen === bestSeen && d < bestD)) {
        best = f;
        bestD = d;
        bestSeen = seen;
      }
    }
    e.foe = best ?? cur ?? this.fighters[0];
    return e.foe as Fighter;
  }

  private noteAttack(e: Enemy): void {
    this.attacks++;
    const log = this.enemyLogs.get(e);
    if (log) log.reached = true;
  }

  /** As the game's spawnHordeEnemy: the entry the horde director's wave wants (pickEntry). */
  private spawnHordeEnemy(kind: EnemyId, hint?: SpawnHint): boolean {
    const spots = this.map.hordeSpots;
    if (!spots.length) return false;
    const alive = this.fighters.filter((f) => !f.dead && !f.left);
    const wave = hint?.wave ?? this.match.wave ?? 1;
    if (this.entryWave !== wave || this.entryUsed.length !== spots.length) {
      this.entryWave = wave;
      this.entryUsed = spots.map(() => 0);
    }
    const pick = pickEntry({
      spots,
      wave,
      style: hint?.entries ?? 'spread',
      main: hint?.main ?? 0,
      players: alive.map((f) => ({ x: f.p.x, y: f.p.y, yaw: f.p.yaw })),
      seen: (s) => alive.some((f) => lineClear(this.space, s.x, s.y, s.z + 4, f.p.x, f.p.y, f.p.eyeZ)),
      used: this.entryUsed,
      rand: () => this.rand(),
      boss: kind === 'boss' || !!enemyDef(kind)?.boss,
    });
    if (pick < 0) {
      this.noEntry++;
      return false;
    }
    this.entryUsed[pick]++;
    const best = spots[pick];
    const a = this.rand() * Math.PI * 2;
    const r = this.rand() * 0.45;
    let x = best.x + Math.cos(a) * r;
    let y = best.y + Math.sin(a) * r;
    if (!this.mover.probe(x, y, best.z, Math.min(enemyDef(kind)?.radius ?? 0.3, WALK_RADIUS))) {
      x = best.x;
      y = best.y;
    }
    let stats = enemyStats(this.map.settings, kind, null, this.map.difficulty);
    const tough = 1 + ((this.match.settings.horde.toughen ?? 0) * Math.max(0, this.match.wave - 1)) / 100;
    if (tough !== 1) stats = { ...stats, health: Math.max(1, Math.round(stats.health * tough)) };
    const e = makeEnemy(`horde-${++this.hordeCount}`, kind, stats, x, y, best.z, (a * 180) / Math.PI, false);
    this.enemies.push(e);
    this.enemyLogs.set(e, { wave: this.match.wave, born: this.time, reached: false, trail: [], stuck: false, rescued: 0 });
    this.brain.wake(e);
    return true;
  }

  /** As the game's tickStuck: an enemy that has not moved for 12 s with no player near or in sight comes back in at an entry. */
  private tickStuck(): void {
    if (this.match.phase !== 'playing') {
      this.stuckWatch.clear();
      return;
    }
    const alive = this.fighters.filter((f) => !f.dead && !f.left);
    for (const e of this.enemies) {
      if (e.mode === 'dead') {
        this.stuckWatch.delete(e);
        continue;
      }
      const w = this.stuckWatch.get(e);
      if (!w || Math.hypot(e.x - w.x, e.y - w.y) > 0.75) {
        this.stuckWatch.set(e, { x: e.x, y: e.y, t: this.time });
        continue;
      }
      if (this.time - w.t < 12) continue;
      w.t = this.time;
      if (alive.some((f) => Math.hypot(f.p.x - e.x, f.p.y - e.y) < 4 || lineClear(this.space, e.x, e.y, e.z + 4, f.p.x, f.p.y, f.p.eyeZ))) continue;
      let to: EntrySpot | null = null;
      let toD = Infinity;
      for (const s of this.map.hordeSpots) {
        if ((s.from ?? 1) > this.match.wave || Math.hypot(s.x - e.x, s.y - e.y) < 2) continue;
        const d = alive.reduce((m, f) => Math.min(m, Math.hypot(f.p.x - s.x, f.p.y - s.y)), Infinity);
        if (d < 6 || alive.some((f) => lineClear(this.space, s.x, s.y, s.z + 4, f.p.x, f.p.y, f.p.eyeZ))) continue;
        if (d < toD) {
          toD = d;
          to = s;
        }
      }
      if (!to) continue;
      e.x = e.body.x = to.x;
      e.y = e.body.y = to.y;
      e.z = e.body.z = to.z;
      e.vz = 0;
      this.brain.wake(e);
      this.stuckWatch.set(e, { x: e.x, y: e.y, t: this.time });
      this.rescued++;
      const log = this.enemyLogs.get(e);
      if (log) log.rescued++;
    }
  }

  /** A solid prop stands in this span (the game's navBlocked, doors aside). */
  propBlocked(column: number, k: number): boolean {
    const b = this.space.bottom[k];
    for (const p of this.propCols.get(column) ?? []) if (p.z < b + PLAYER_HEIGHT && p.z + p.h > b + 0.01) return true;
    return false;
  }

  private updateNav(dt: number): void {
    this.navTimer -= dt;
    if (this.navTimer > 0 || !this.enemies.length) return;
    this.navTimer = 0.5;
    const src = this.fighters
      .filter((f) => !f.dead && !f.left)
      .map((f) => spanAt(this.space, Math.floor(f.p.x), Math.floor(f.p.y), f.p.z + 0.01))
      .filter((s) => s >= 0);
    if (!src.length) return;
    const blocked = (column: number, k: number) => this.propBlocked(column, k);
    this.nav.build(src, blocked, 400, true);
    if (this.enemies.some((e) => e.def.moves === 'fly' && e.mode !== 'dead')) {
      this.flyNav ??= new Nav(this.space, true);
      this.flyNav.build(src, blocked);
    }
    if (this.hasWater && this.enemies.some((e) => !e.def.swims && e.def.moves !== 'fly' && e.mode !== 'dead')) {
      this.dryNav ??= new Nav(this.space, 'dry');
      this.dryNav.build(src, blocked, 400, true);
    }
  }

  private updateBodies(): void {
    this.bodies = [...this.fighters.map((f) => f.body), ...this.enemies.filter((e) => e.mode !== 'dead').map((e) => e.body), ...this.map.props];
  }

  // ---------------------------------------------------------------- one step

  tick(dt: number): void {
    this.time += dt;
    for (const f of this.fighters) {
      f.shotAge += dt;
      f.painAge += dt;
      if (f.dead) f.deadTime += dt;
    }
    this.match.tick(dt);
    if (this.over) return;
    for (const i of this.items) if (i.taken && this.map.mode !== 'horde' && this.time >= i.backAt) i.taken = false;
    this.updateBodies();
    for (const f of this.fighters) {
      if (f.dead || f.left) continue;
      const b = this.bots.get(f)!;
      // The stand-in for the person thinks as a bot would (leading: no one to follow).
      const kind = f.kind;
      if (kind === 'local') f.kind = 'bot';
      try {
        thinkBot(this.botHost, f, b, dt);
      } finally {
        f.kind = kind;
      }
      this.collect(f);
    }
    this.tickFlying(dt);
    if (this.map.mode === 'horde') {
      this.updateNav(dt);
      const h = this.enemyHost as EnemyHost & { moved: () => boolean; reset: () => void };
      for (const e of this.enemies) {
        h.reset();
        this.brain.update(e, dt);
        if (!h.moved()) {
          this.mover.move(e, 0, 0, dt, e.body);
          e.body.z = e.z;
        }
      }
      this.tickFireballs(dt);
      if (this.o.rescue !== false) this.tickStuck();
      // Bodies gone after a while.
      if (this.enemies.length > 30) this.enemies = this.enemies.filter((e) => e.mode !== 'dead' || e.modeTime < 1);
    }
  }
}

function aim(yaw: number, pitch: number): { x: number; y: number; z: number } {
  const cp = Math.cos(pitch);
  return { x: Math.cos(yaw) * cp, y: Math.sin(yaw) * cp, z: Math.sin(pitch) / UNIT };
}

// ------------------------------------------------------------------ versus runs

export interface VersusResult {
  label: string;
  rule: SpawnRule;
  bots: number;
  seconds: number;
  deaths: number;
  kills: number;
  spawnKills: number;
  /** Spawn kills per 100 deaths. */
  spawnKillRate: number;
  spawns: number;
  /** Share of spawns in a foe's clear sight (within 40), and within 20 cells. */
  seenRate: number;
  seenCloseRate: number;
  repeatStarts: number;
  firstContact: number | null;
  firstKill: number | null;
  killsPerMinute: number;
  /** Times a bot moved under 1 cell in 10 s while alive (with where). */
  stuck: { t: number; slot: number; x: number; y: number; z: number }[];
  /** The match's own numbers (spawn kills it counted with noteSpawn). */
  play: MatchStatus['play'];
}

export interface VersusOptions {
  bots: number;
  rule: SpawnRule;
  seconds?: number;
  seed?: number;
  skill?: 'easy' | 'normal' | 'hard';
  dt?: number;
  protection?: number;
  botsAvoidProps?: boolean;
}

export function runVersus(map: SimMap, o: VersusOptions): VersusResult {
  const seconds = o.seconds ?? 120;
  const dt = o.dt ?? 1 / 60;
  const a = new Arena(map, {
    seed: o.seed ?? seedOf(map.label),
    bots: o.bots,
    skill: o.skill,
    rule: o.rule,
    protection: o.protection,
    botsAvoidProps: o.botsAvoidProps,
  });
  let nextLook = 0;
  let nextTrail = 0;
  while (a.time < seconds && !a.over) {
    a.tick(dt);
    if (a.firstContact === null && a.time >= nextLook) {
      nextLook = a.time + 0.25;
      const alive = a.fighters.filter((f) => !f.dead && !f.left);
      outer: for (let i = 0; i < alive.length; i++)
        for (let j = i + 1; j < alive.length; j++) {
          const p = alive[i].p;
          const q = alive[j].p;
          if (!a.match.isFoe(alive[i], alive[j]) || Math.hypot(p.x - q.x, p.y - q.y) > 30) continue;
          if (lineClear(map.space, p.x, p.y, p.eyeZ, q.x, q.y, q.eyeZ)) {
            a.firstContact = a.time;
            break outer;
          }
        }
    }
    if (a.time >= nextTrail) {
      nextTrail = a.time + 1;
      trackStuck(a);
    }
  }
  const st = a.match.status();
  return {
    label: map.label,
    rule: o.rule,
    bots: o.bots,
    seconds: Math.round(a.time),
    deaths: a.deaths,
    kills: a.kills,
    spawnKills: a.spawnKills,
    spawnKillRate: a.deaths ? (100 * a.spawnKills) / a.deaths : 0,
    spawns: a.spawns,
    seenRate: a.spawns ? a.spawnsSeen / a.spawns : 0,
    seenCloseRate: a.spawns ? a.spawnsSeenClose / a.spawns : 0,
    repeatStarts: a.repeatStarts,
    firstContact: a.firstContact === null ? null : Math.round(a.firstContact * 10) / 10,
    firstKill: a.firstKill === null ? null : Math.round(a.firstKill * 10) / 10,
    killsPerMinute: a.kills / (a.time / 60),
    stuck: a.stuckBots,
    play: st.play,
  };
}

/** Once a second: a fighter alive for 10 s that stayed within 1 cell of where it was 10 s ago is stuck (counted once per 10 s). */
function trackStuck(a: Arena): void {
  for (const f of a.fighters) {
    const log = a.logs.get(f)!;
    if (f.dead || f.left) {
      log.trail = [];
      continue;
    }
    log.trail.push({ t: a.time, x: f.p.x, y: f.p.y });
    while (log.trail.length && log.trail[0].t < a.time - 10.5) log.trail.shift();
    const first = log.trail[0];
    if (!first || a.time - first.t < 9.5 || a.time < log.stuckUntil) continue;
    const far = log.trail.reduce((m, q) => Math.max(m, Math.hypot(q.x - first.x, q.y - first.y)), 0);
    if (far < 1) {
      a.stuckBots.push({ t: Math.round(a.time), slot: f.slot, x: Math.round(f.p.x * 10) / 10, y: Math.round(f.p.y * 10) / 10, z: Math.round(f.p.z * 10) / 10 });
      log.stuckUntil = a.time + 10;
    }
  }
}

// ------------------------------------------------------------------ horde runs

export interface WaveResult {
  wave: number;
  /** The horde director's purpose for it (intro, speed, flank…), when the match has one. */
  kind: string;
  seconds: number;
  spawned: number;
  /** Creatures awake, alive, more than 4 cells from every fighter, that moved under 0.5 cells in 8 s. */
  stuck: number;
  stuckAt: { x: number; y: number; z: number }[];
  /** Creatures that died or were still alive at the end without ever getting to a fighter (within 2.5 cells) or attacking. */
  neverReached: number;
  /** Of those, still alive when the wave was cut off (a wave that never ends). */
  aliveUnreached: number;
  /** The wave was still going at the time limit. */
  hung: boolean;
  /** Every creature of it was beaten. */
  beaten: boolean;
  /** Damage the fighters took from creatures in this wave. */
  damage: number;
  /** Creatures the game's stuck rescue moved back to an entry (times). */
  rescued: number;
}

export interface HordeResult {
  label: string;
  bots: number;
  difficulty: Difficulty;
  /** Waves beaten. */
  survived: number;
  result: string | null;
  waves: WaveResult[];
  seconds: number;
  /** Spawns refused because every open entry had a fighter within 3 cells. */
  refused: number;
}

export interface HordeOptions {
  bots: number;
  /** Stop after this many waves are beaten (default 5). */
  waves?: number;
  /** Simulated seconds at most (default 900). */
  seconds?: number;
  /** A wave still going after this many seconds counts as hung (default 240). */
  waveLimit?: number;
  seed?: number;
  skill?: 'easy' | 'normal' | 'hard';
  dt?: number;
  parkAt?: Spot | Spot[] | null;
  mp?: Partial<MultiplayerSettings>;
  /** The game's stuck rescue (default on). */
  rescue?: boolean;
}

export function runHorde(map: SimMap, o: HordeOptions): HordeResult {
  const dt = o.dt ?? 1 / 60;
  const maxWaves = o.waves ?? 5;
  const limit = o.seconds ?? 900;
  const waveLimit = o.waveLimit ?? 240;
  const a = new Arena(map, {
    seed: o.seed ?? seedOf(map.label + map.difficulty),
    bots: o.bots,
    skill: o.skill,
    parkAt: o.parkAt ?? null,
    mp: o.mp,
    rescue: o.rescue,
  });
  const waves: WaveResult[] = [];
  let cur: WaveResult | null = null;
  let waveStart = 0;
  let dmgStart = 0;
  let nextTrail = 0;
  const closeWave = (hung: boolean, beaten: boolean) => {
    if (!cur) return;
    cur.seconds = Math.round(a.time - waveStart);
    cur.hung = hung;
    cur.beaten = beaten;
    cur.damage = Math.round(a.damageTaken - dmgStart);
    for (const [e, log] of a.enemyLogs) {
      if (log.wave !== cur.wave) continue;
      cur.spawned++;
      cur.rescued += log.rescued;
      if (log.stuck) {
        cur.stuck++;
        if (log.stuckAt && cur.stuckAt.length < 6) cur.stuckAt.push(log.stuckAt);
      }
      if (!log.reached) {
        cur.neverReached++;
        if (e.mode !== 'dead') cur.aliveUnreached++;
      }
    }
    waves.push(cur);
    cur = null;
  };
  while (a.time < limit && !a.over) {
    const before = a.match.wave;
    const phase = a.match.phase;
    a.tick(dt);
    if (a.match.wave !== before) {
      closeWave(false, true);
      const kind = a.match.plan?.kind ?? '';
      cur = {
        wave: a.match.wave,
        kind,
        seconds: 0,
        spawned: 0,
        stuck: 0,
        stuckAt: [],
        neverReached: 0,
        aliveUnreached: 0,
        hung: false,
        beaten: false,
        damage: 0,
        rescued: 0,
      };
      waveStart = a.time;
      dmgStart = a.damageTaken;
    }
    if (cur && phase === 'playing' && a.match.phase === 'break') {
      closeWave(false, true);
      if (waves.length >= maxWaves) break;
    }
    if (a.time >= nextTrail) {
      nextTrail = a.time + 1;
      trackCreatures(a);
    }
    if (cur && a.time - waveStart > waveLimit) {
      closeWave(true, false);
      break;
    }
  }
  const st = a.match.status();
  if (cur) closeWave(false, /beaten/.test(st.result ?? ''));
  return {
    label: map.label,
    bots: o.bots,
    difficulty: map.difficulty,
    survived: waves.filter((w) => w.beaten).length,
    result: st.result,
    waves,
    seconds: Math.round(a.time),
    refused: a.noEntry,
  };
}

function trackCreatures(a: Arena): void {
  const alive = a.fighters.filter((f) => !f.dead && !f.left);
  for (const e of a.enemies) {
    const log = a.enemyLogs.get(e);
    if (!log || e.mode === 'dead') continue;
    const near = alive.some((f) => Math.hypot(f.p.x - e.x, f.p.y - e.y) < 2.5 && Math.abs(f.p.z - e.z) < 4);
    if (near) log.reached = true;
    const close = alive.some((f) => Math.hypot(f.p.x - e.x, f.p.y - e.y) < 4);
    if (!e.awake || close) {
      log.trail = [];
      continue;
    }
    log.trail.push({ t: a.time, x: e.x, y: e.y });
    while (log.trail.length && log.trail[0].t < a.time - 8.5) log.trail.shift();
    const first = log.trail[0];
    if (log.stuck || !first || a.time - first.t < 7.5) continue;
    const far = log.trail.reduce((m, q) => Math.max(m, Math.hypot(q.x - first.x, q.y - first.y)), 0);
    if (far < 0.5) {
      log.stuck = true;
      log.stuckAt = { x: Math.round(e.x * 10) / 10, y: Math.round(e.y * 10) / 10, z: Math.round(e.z * 10) / 10 };
    }
  }
}

// ------------------------------------------------------------------ the map audit

export interface MapAudit {
  label: string;
  starts: number;
  /** Starts with a clear eye-to-eye line to another start within 20 cells (team: the other team's). */
  sightPairs: { a: number; b: number; dist: number }[];
  /** Starts in a pocket with one way out (a choke 3 cells wide at most) holding under a quarter of the map. */
  deadEnds: { start: number; x: number; y: number; pocket: number; choke: { x: number; y: number } }[];
  /** Pickups nobody can walk to from the starts. */
  unreachableItems: { type: string; x: number; y: number }[];
  /** Horde entries from which walking creatures cannot get to the starts. */
  unreachableEntries: { x: number; y: number }[];
  /** Power weapons and power-ups within 6 steps' walk of a start (deathmatch) or of one team's starts only (team). */
  powerByStart: { type: string; x: number; y: number; start: number; steps: number }[];
  /** Team: power items much nearer one team (walking steps red vs blue). */
  teamBias: { type: string; x: number; y: number; red: number; blue: number }[];
  /** Spans a jumping player reaches that walking creatures cannot (horde perches), as cells. */
  perches: { x: number; y: number; z: number }[];
  /** Horde: pockets behind a one-cell door (holdable), with their door. */
  pockets: { x: number; y: number; z: number; pocket: number; door: { x: number; y: number } }[];
  /** Walkable cells reachable from the starts. */
  walkable: number;
}

/** Steps from each span to the nearest of `src` (walking, doors open). */
function stepsFrom(space: Space, src: number[]): Int32Array {
  const nav = new Nav(space);
  nav.build(
    src.filter((s) => s >= 0),
    () => false,
    100000,
  );
  return nav.dist;
}

/**
 * The pocket a span is in when one choke (a 1x1 or 3x3 block of cells within `within` steps) is shut: the smallest
 * one under `share` of the walkable map, or null.
 */
function pocketOf(map: SimMap, s: number, within: number, share: number, wide: boolean): { size: number; choke: { x: number; y: number } } | null {
  const space = map.space;
  const total = map.reach.reduce((n, v) => n + v, 0);
  const near = stepsFrom(space, [s]);
  const here = spanXY(space, s);
  let best: { size: number; choke: { x: number; y: number } } | null = null;
  const tried = new Set<number>();
  for (let k = 0; k < space.spanCount; k++) {
    if (!map.reach[k] || near[k] > within || near[k] < 2) continue;
    const c = space.column[k];
    if (tried.has(c)) continue;
    tried.add(c);
    const at = spanXY(space, k);
    if (Math.hypot(at.x - here.x, at.y - here.y) < 1.5) continue;
    const shut = new Uint8Array(space.spanCount);
    const r = wide ? 1 : 0;
    for (let dy = -r; dy <= r; dy++)
      for (let dx = -r; dx <= r; dx++) {
        const cc = columnIndex(space, at.x + dx, at.y + dy);
        if (cc < 0) continue;
        for (let t = space.first[cc]; t < space.first[cc] + space.count[cc]; t++) if (Math.abs(space.bottom[t] - at.z) < 3) shut[t] = 1;
      }
    if (shut[s]) continue;
    const got = walkReach(space, [s], MAX_STEP_UP, shut);
    let size = 0;
    for (let t = 0; t < got.length; t++) if (got[t] && map.reach[t]) size++;
    if (size >= 9 && size < total * share && (!best || size < best.size)) best = { size, choke: { x: at.x, y: at.y } };
  }
  return best;
}

export function auditMap(map: SimMap): MapAudit {
  const { space, starts, mode } = map;
  const spanOf = (p: { x: number; y: number; z: number }) => spanAt(space, Math.floor(p.x), Math.floor(p.y), p.z + 0.01);
  const total = map.reach.reduce((n, v) => n + v, 0);
  const out: MapAudit = {
    label: map.label,
    starts: starts.length,
    sightPairs: [],
    deadEnds: [],
    unreachableItems: [],
    unreachableEntries: [],
    powerByStart: [],
    teamBias: [],
    perches: [],
    pockets: [],
    walkable: total,
  };
  if (mode !== 'horde') {
    for (let i = 0; i < starts.length; i++)
      for (let j = i + 1; j < starts.length; j++) {
        const a = starts[i];
        const b = starts[j];
        if (mode === 'team' && a.team === b.team) continue;
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        if (d > 20) continue;
        if (sees(space, a.x, a.y, a.z + EYE_HEIGHT, b.x, b.y, b.z)) out.sightPairs.push({ a: i, b: j, dist: Math.round(d * 10) / 10 });
      }
    starts.forEach((s, i) => {
      const k = spanOf(s);
      if (k < 0) return;
      const p = pocketOf(map, k, 10, 0.25, false) ?? pocketOf(map, k, 10, 0.25, true);
      if (p) out.deadEnds.push({ start: i, x: s.x, y: s.y, pocket: p.size, choke: p.choke });
    });
  }
  for (const it of map.items) {
    const k = spanOf(it);
    if (k < 0 || !map.reach[k]) out.unreachableItems.push({ type: it.type, x: it.x, y: it.y });
  }
  const power = map.items.filter((i) => (i.weapon && POWER_WEAPONS.includes(i.weapon)) || i.kind === 'power');
  if (mode === 'deathmatch')
    starts.forEach((s, si) => {
      const d = stepsFrom(space, [spanOf(s)]);
      for (const it of power) {
        const k = spanOf(it);
        if (k >= 0 && d[k] <= 6) out.powerByStart.push({ type: it.type, x: it.x, y: it.y, start: si, steps: d[k] });
      }
    });
  if (mode === 'team') {
    const red = stepsFrom(space, starts.filter((s) => s.team === 0).map(spanOf));
    const blue = stepsFrom(space, starts.filter((s) => s.team === 1).map(spanOf));
    const sides = power.map((it) => {
      const k = spanOf(it);
      return { it, r: k < 0 || red[k] === FAR ? 999 : red[k], b: k < 0 || blue[k] === FAR ? 999 : blue[k] };
    });
    for (const { it, r, b } of sides) {
      // One-sided only when the other team has no copy of it as near its own starts (a mirrored map gives each its own).
      const lopsided = Math.abs(r - b) > Math.max(6, 0.35 * Math.min(r, b));
      const mirror = sides.some((o) => o.it !== it && o.it.type === it.type && Math.abs(o.r - b) <= 2 && Math.abs(o.b - r) <= 2);
      if (lopsided && !mirror) out.teamBias.push({ type: it.type, x: it.x, y: it.y, red: r, blue: b });
      if (Math.min(r, b) <= 6) out.powerByStart.push({ type: it.type, x: it.x, y: it.y, start: r < b ? 0 : 1, steps: Math.min(r, b) });
    }
  }
  if (mode === 'horde') {
    const toStarts = stepsFrom(space, starts.map(spanOf));
    for (const h of map.hordeSpots) {
      const k = spanOf(h);
      if (k < 0 || toStarts[k] === FAR) out.unreachableEntries.push({ x: h.x, y: h.y });
    }
    // Perches: a jumping player gets there; creatures walking from the entries cannot.
    const jump = walkReach(space, starts.map(spanOf), MAX_STEP_UP + JUMP_HEIGHT);
    const walkers = walkReach(space, map.hordeSpots.map(spanOf));
    for (let k = 0; k < space.spanCount && out.perches.length < 40; k++) if (jump[k] && !walkers[k]) out.perches.push(spanXY(space, k));
    // One-door pockets: every place behind a single cell whose loss cuts it off (an articulation point of the walking map).
    out.pockets = oneDoorPockets(map, spanOf(starts[0] ?? map.hordeSpots[0]), 0.2);
  }
  return out;
}

/**
 * Places that join the rest of the map through one cell only (cut vertices of the two-way walking map, Tarjan), holding
 * 9 cells up to `share` of the map. A one-wide corridor into a room counts once (the innermost door). The spot given
 * is a few cells inside, for parking on.
 */
export function oneDoorPockets(map: SimMap, root: number, share: number): MapAudit['pockets'] {
  const space = map.space;
  const n = space.spanCount;
  if (root < 0) return [];
  // Two-way steps only (a drop you cannot climb back up is not a way out).
  const adj: number[][] = Array.from({ length: n }, () => []);
  for (let s = 0; s < n; s++) {
    if (!map.reach[s]) continue;
    const { x, y } = spanXY(space, s);
    for (const [dx, dy] of N4) {
      const nc = columnIndex(space, x + dx, y + dy);
      if (nc < 0) continue;
      for (let t = space.first[nc]; t < space.first[nc] + space.count[nc]; t++) {
        if (!map.reach[t] || Math.abs(space.bottom[t] - space.bottom[s]) > MAX_STEP_UP) continue;
        if (Math.min(space.top[s], space.top[t]) - Math.max(space.bottom[s], space.bottom[t]) < PLAYER_HEIGHT) continue;
        adj[s].push(t);
      }
    }
  }
  const disc = new Int32Array(n).fill(-1);
  const low = new Int32Array(n);
  const size = new Int32Array(n);
  const parent = new Int32Array(n).fill(-1);
  const idx = new Int32Array(n);
  let time = 0;
  const cuts: { v: number; c: number; size: number }[] = [];
  const stack = [root];
  disc[root] = low[root] = time++;
  size[root] = 1;
  while (stack.length) {
    const v = stack[stack.length - 1];
    if (idx[v] < adj[v].length) {
      const t = adj[v][idx[v]++];
      if (disc[t] < 0) {
        parent[t] = v;
        disc[t] = low[t] = time++;
        size[t] = 1;
        stack.push(t);
      } else if (t !== parent[v]) low[v] = Math.min(low[v], disc[t]);
      continue;
    }
    stack.pop();
    const p = parent[v];
    if (p < 0) continue;
    low[p] = Math.min(low[p], low[v]);
    size[p] += size[v];
    if (p !== root && low[v] >= disc[p]) cuts.push({ v: p, c: v, size: size[v] });
  }
  const total = size[root];
  const doorOf = new Map<number, number>();
  for (const k of cuts) if (!doorOf.has(k.v) || doorOf.get(k.v)! > k.size) doorOf.set(k.v, k.size);
  const out: MapAudit['pockets'] = [];
  for (const k of cuts) {
    if (k.size < 9 || k.size >= total * share) continue;
    // A corridor cell leading to a smaller pocket: only the innermost door counts.
    if (doorOf.has(k.c) && doorOf.get(k.c) === k.size - 1) continue;
    // A spot 3 cells inside (or as deep as it goes).
    const dist = new Map<number, number>([[k.c, 0]]);
    const q = [k.c];
    let spot = k.c;
    for (let i = 0; i < q.length; i++) {
      const s = q[i];
      const d = dist.get(s)!;
      if (d <= 3) spot = s;
      if (d >= 3) continue;
      for (const t of adj[s]) if (t !== k.v && !dist.has(t)) (dist.set(t, d + 1), q.push(t));
    }
    const door = spanXY(space, k.v);
    out.push({ ...spanXY(space, spot), pocket: k.size, door: { x: door.x, y: door.y } });
  }
  return out.sort((a, b) => b.pocket - a.pocket);
}

// ------------------------------------------------------------------ camping test

export interface ParkResult {
  spot: Spot | Spot[];
  /** Spawns refused (every open entry had a fighter within 3 cells). */
  refused: number;
  waves: number;
  damagePerWave: number;
  stuckPerWave: number;
  neverReachedPerWave: number;
  hung: boolean;
  result: string | null;
}

/** Horde with every fighter parked on `spot` (they turn and shoot, never walk): can a spot be held for good? */
export function parkTest(map: SimMap, spot: Spot | Spot[], o: Omit<HordeOptions, 'parkAt'>): ParkResult {
  const r = runHorde(map, { ...o, parkAt: spot });
  const n = Math.max(1, r.waves.length);
  return {
    spot,
    waves: r.survived,
    damagePerWave: Math.round(r.waves.reduce((s, w) => s + w.damage, 0) / n),
    stuckPerWave: Math.round((10 * r.waves.reduce((s, w) => s + w.stuck, 0)) / n) / 10,
    neverReachedPerWave: Math.round((10 * r.waves.reduce((s, w) => s + w.neverReached, 0)) / n) / 10,
    hung: r.waves.some((w) => w.hung),
    refused: r.refused,
    result: r.result,
  };
}

// ------------------------------------------------------------------ tables

const pad = (v: unknown, n: number) => String(v).padStart(n);

export function versusTable(rows: VersusResult[]): string {
  const head = `${'map'.padEnd(36)} ${pad('rule', 4)} ${pad('bots', 4)} ${pad('deaths', 6)} ${pad('SK/100', 6)} ${pad('seen%', 5)} ${pad('<20%', 5)} ${pad('rep', 3)} ${pad('contact', 7)} ${pad('1stK', 5)} ${pad('K/min', 5)} ${pad('stuck', 5)}`;
  const lines = rows.map(
    (r) =>
      `${r.label.slice(0, 36).padEnd(36)} ${pad(r.rule, 4)} ${pad(r.bots, 4)} ${pad(r.deaths, 6)} ${pad(r.spawnKillRate.toFixed(1), 6)} ${pad(Math.round(r.seenRate * 100), 5)} ${pad(Math.round(r.seenCloseRate * 100), 5)} ${pad(r.repeatStarts, 3)} ${pad(r.firstContact ?? '-', 7)} ${pad(r.firstKill ?? '-', 5)} ${pad(r.killsPerMinute.toFixed(1), 5)} ${pad(r.stuck.length, 5)}`,
  );
  return [head, ...lines].join('\n');
}

export function hordeTable(rows: HordeResult[]): string {
  const head = `${'map'.padEnd(34)} ${pad('diff', 6)} ${pad('bots', 4)} ${pad('beat', 4)} ${'per wave kind:secs/spawned/stuck/rescued/unreached/damage'.padEnd(10)}`;
  const lines = rows.map(
    (r) =>
      `${r.label.slice(0, 34).padEnd(34)} ${pad(r.difficulty, 6)} ${pad(r.bots, 4)} ${pad(r.survived, 4)} ${r.waves.map((w) => `${w.kind.slice(0, 5)}:${w.seconds}s/${w.spawned}/${w.stuck}/${w.rescued}/${w.neverReached}/${w.damage}${w.hung ? ' HUNG' : ''}`).join('  ')}${r.result ? `  [${r.result}]` : ''}`,
  );
  return [head, ...lines].join('\n');
}

/** A plain PlayerState (for callers placing things by hand). */
export const standing = (x: number, y: number, z: number): PlayerState => ({ x, y, z, vz: 0, yaw: 0, pitch: 0, onGround: true, eyeZ: z + EYE_HEIGHT });

/** What is at and around a cell (for looking into a stuck spot): spans, cells on each floor, things and props within 2 cells. */
export function describeCell(map: SimMap, x: number, y: number): string {
  const { space, level } = map;
  const c = columnIndex(space, x, y);
  const out: string[] = [`cell ${x},${y}`];
  if (c < 0) return out.join(' ') + ' (outside)';
  for (let dy = -1; dy <= 1; dy++) {
    const row: string[] = [];
    for (let dx = -1; dx <= 1; dx++) {
      const cc = columnIndex(space, x + dx, y + dy);
      if (cc < 0) {
        row.push('out');
        continue;
      }
      const spans: string[] = [];
      for (let k = space.first[cc]; k < space.first[cc] + space.count[cc]; k++)
        spans.push(`${space.bottom[k]}-${space.top[k] === Infinity ? 'sky' : space.top[k]}`);
      row.push(`[${spans.join(' ') || 'solid'}]`);
    }
    out.push(`  row ${y + dy}: ${row.join(' ')}`);
  }
  level.floors.forEach((f, i) => {
    const cell = f.cells[c];
    if (!cell) return;
    const { kind, floorHeight, ceilingHeight, door, window: win, lift } = cell as unknown as Record<string, unknown>;
    out.push(`  floor ${i}: ${JSON.stringify({ kind, floorHeight, ceilingHeight, door, window: win, lift })}`);
    for (const t of f.things)
      if (Math.abs(t.x - (x + 0.5)) <= 2 && Math.abs(t.y - (y + 0.5)) <= 2) out.push(`    thing ${t.type} at ${t.x},${t.y} ${JSON.stringify(t.props)}`);
  });
  for (const p of map.props) if (Math.abs(p.x - (x + 0.5)) <= 2 && Math.abs(p.y - (y + 0.5)) <= 2) out.push(`  solid prop at ${p.x},${p.y} r ${p.r}`);
  return out.join('\n');
}

/** Somewhere a fighter can stand `dist` cells from `at` (same height, a clear line back to it), or null. */
export function standNear(map: SimMap, at: Spot, dist: number): Spot | null {
  const mover = new Mover(map.space, () => []);
  for (let k = 0; k < 16; k++) {
    const a = (k / 16) * Math.PI * 2;
    const x = at.x + Math.cos(a) * dist;
    const y = at.y + Math.sin(a) * dist;
    const s = spanAt(map.space, Math.floor(x), Math.floor(y), at.z + 0.01);
    if (s < 0 || Math.abs(map.space.bottom[s] - at.z) > MAX_STEP_UP || !map.reach[s]) continue;
    const z = map.space.bottom[s];
    if (!mover.probe(x, y, z) || !lineClear(map.space, x, y, z + EYE_HEIGHT, at.x, at.y, at.z + EYE_HEIGHT)) continue;
    return { x, y, z };
  }
  return null;
}
