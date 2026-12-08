/**
 * Pure Boomer Shooter passes over a map the generator built (generator/index.ts): each changes one thing, in place,
 * keeping everything else as it was.
 *
 * - look: the theme's sky, fog, light, weather, outdoor ground and walls, and its hazard floors;
 * - cast: every creature swapped for one of the theme's that fits the same spot (as tall, about as strong);
 * - economy: armour and health bonuses off the main way, a risky power-up in the biggest fight, armour to start with;
 * - secrets: a small bonus by each secret door, so a curious player looks twice at the wall;
 * - weapons: the strongest weapon never in the first room.
 *
 * All choices come from the seed: the same settings make the same map.
 */
import { BUILTIN_DECORATIONS, getTexture } from '../../assets/builtin';
import { getCreature, getProp } from '../../assets/library';
import { Rng, hashString } from '../../music/rng';
import { HAZARDS, HAZARD_TEXTURES } from '../powers';
import { CLASSIC_ENEMY_DEFAULTS } from '../rules';
import { buildSpace, cellSpan } from '../space';
import { SKY, type Cell, type ClassicEnemyId, type Floor, type Level, type Thing, type ThingType } from '../types';
import { CLASSIC_HEIGHTS, progressReach } from '../validate';
import { CLASSIC_POWERS, type BoomerTheme } from './themes';

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

// ---------------------------------------------------------------- creatures

export interface FoeInfo {
  id: string;
  health: number;
  height: number;
  flies: boolean;
  ranged: boolean;
}

/** A creature's numbers (a library creature or one of the game's own), or null for an unknown id. */
export function foeInfo(id: string): FoeInfo | null {
  if (id in CLASSIC_ENEMY_DEFAULTS) {
    const s = CLASSIC_ENEMY_DEFAULTS[id as ClassicEnemyId];
    return {
      id,
      health: s.health,
      height: CLASSIC_HEIGHTS[`enemy_${id}`] ?? 7,
      flies: false,
      ranged: ['soldier', 'gunner', 'demon', 'alien', 'boss'].includes(id),
    };
  }
  const c = getCreature(id);
  if (!c || c.temper !== 'hostile' || (c.moves !== 'walk' && c.moves !== 'fly')) return null;
  const ranged = c.def.attacks.some((a) => a.kind === 'burst' || a.kind === 'fireball' || a.kind === 'volley');
  return { id: c.id, health: c.stats.health, height: c.def.height, flies: c.moves === 'fly', ranged };
}

/** Every creature a theme may use (with a partner theme's common ones, on a Random Everything map). */
export function themeCast(theme: BoomerTheme, partner?: BoomerTheme | null): Set<string> {
  return new Set([...theme.creatures.common, ...theme.creatures.rare, ...theme.creatures.boss, ...(partner ? partner.creatures.common : [])]);
}

const cellAt = (f: Floor, x: number, y: number): Cell | undefined =>
  x >= 0 && y >= 0 && x < f.width && y < f.height ? f.cells[Math.floor(y) * f.width + Math.floor(x)] : undefined;

/** Headroom over a thing's spot, in height steps. */
const roomAt = (f: Floor, t: Thing) => {
  const c = cellAt(f, t.x, t.y);
  return c && c.kind === 'floor' ? c.ceilingHeight - c.floorHeight : 0;
};

export interface CastResult {
  level: Level;
  swapped: number;
  removed: number;
  healthBefore: number;
  healthAfter: number;
}

/**
 * Swap every creature for one of the theme's: bosses for its bosses, weak ones for its common ones, strong ones for
 * its rare ones. The new one fits under the ceiling there (as the generator's did) and is about as strong, so the
 * ammunition the generator placed still matches. One that nothing fits stays if it is the theme's, else it goes.
 */
export function castPass(level: Level, theme: BoomerTheme, partner: BoomerTheme | null, rng: Rng): CastResult {
  const f = level.floors[0];
  const cast = themeCast(theme, partner);
  const info = (ids: readonly string[]) => ids.map(foeInfo).filter((x): x is FoeInfo => !!x);
  const common = info([...theme.creatures.common, ...(partner ? partner.creatures.common.slice(0, 3) : [])]);
  const rare = info(theme.creatures.rare);
  const bosses = info(theme.creatures.boss);
  const all = [...common, ...rare, ...bosses];
  let swapped = 0;
  let removed = 0;
  let healthBefore = 0;
  let healthAfter = 0;
  const things: Thing[] = [];
  for (const t of f.things) {
    if (!t.type.startsWith('enemy_') || t.props.friendly === true) {
      things.push(t);
      continue;
    }
    const was = foeInfo(t.type.slice(6));
    const wasHealth = was?.health ?? 60;
    healthBefore += wasHealth;
    const room = roomAt(f, t);
    const fits = (c: FoeInfo) => c.height + 1 <= room && (!was || c.height <= Math.max(was.height, 7.5) + (t.props.boss ? 40 : 0.6));
    const pool = t.props.boss === true ? bosses : wasHealth < 110 ? common : rare;
    // Weighted towards a creature about as strong, and one that fights the same way (shooting or not).
    const score = (c: FoeInfo) => 1 / (1 + 2 * Math.abs(Math.log(c.health / wasHealth))) + (was && c.ranged === was.ranged ? 0.25 : 0);
    const pickFrom = (list: FoeInfo[]) => {
      const ok = list.filter(fits);
      if (!ok.length) return null;
      const w = ok.map((c) => score(c) ** 2);
      let r = rng.next() * w.reduce((a, b) => a + b, 0);
      for (let k = 0; k < ok.length; k++) if ((r -= w[k]) <= 0) return ok[k];
      return ok[ok.length - 1];
    };
    // About as strong first (so the ammunition still matches), from the right group, then from any group.
    const close = (list: FoeInfo[], k: number) => list.filter((c) => Math.abs(Math.log(c.health / wasHealth)) < k);
    const pick = pickFrom(close(pool, 0.6)) ?? pickFrom(close(all, 0.6)) ?? pickFrom(pool) ?? pickFrom(close(all, 1.2)) ?? pickFrom(all);
    if (pick) {
      healthAfter += pick.health;
      if (`enemy_${pick.id}` !== t.type) swapped++;
      things.push({ ...t, type: `enemy_${pick.id}` as ThingType });
    } else if (cast.has(t.type.slice(6))) {
      healthAfter += wasHealth;
      things.push(t);
    } else removed++;
  }
  return { level: { ...level, floors: [{ ...f, things }, ...level.floors.slice(1)] }, swapped, removed, healthBefore, healthAfter };
}

// ---------------------------------------------------------------- the look

/** The theme's sky, fog, light and weather, its outdoor ground and boundary walls, and its hazard floors. */
export function lookPass(level: Level, theme: BoomerTheme, rng: Rng): Level {
  const look = theme.look ?? {};
  const e = level.environment;
  const env = { ...e };
  if (look.skies?.length) env.sky = rng.pick(look.skies);
  if (look.fog) env.fogColor = look.fog;
  if (look.fog2) env.fogDensity = clamp(Math.round(e.fogDensity + look.fog2), 0, 85);
  if (look.tint) env.lightTint = look.tint;
  if (look.ambient) env.ambientLight = clamp(e.ambientLight + look.ambient, 0, 40);
  if (look.weather?.length) {
    const w = rng.pick(look.weather);
    delete env.weather;
    delete env.weatherStrength;
    if (w !== 'none') Object.assign(env, { weather: w, weatherStrength: rng.int(35, 70) });
    if (w !== 'storm') env.rain = false;
  }
  const f = level.floors[0];
  const W = f.width;
  const ground = (look.ground ?? []).filter((id) => !!getTexture(id));
  const walls = (look.groundWall ?? []).filter((id) => !!getTexture(id));
  const hz = theme.hazard ? HAZARDS.find((h) => h.id === theme.hazard) : undefined;
  if (!ground.length && !walls.length && !hz) return { ...level, environment: env };
  const outdoorFloor = (c: Cell | undefined) => !!c && c.kind === 'floor' && c.ceiling === SKY;
  const indoorFloor = (c: Cell | undefined) => !!c && c.kind === 'floor' && c.ceiling !== SKY;
  const groundOf = new Map<string, string>();
  const cells = f.cells.map((c, i) => {
    const x = i % W;
    const y = Math.floor(i / W);
    // Hazard floors become the theme's hazard.
    const isHazard = (c.hazard && c.hazard !== 'none') || (!c.hazard && !!HAZARD_TEXTURES[c.floor]);
    if (hz && c.kind === 'floor' && isHazard) return { ...c, floor: hz.texture, ...(c.hazard && c.hazard !== 'none' ? { hazard: hz.id } : {}) };
    if (ground.length && outdoorFloor(c) && !c.water && !c.door && !c.secret && !c.window && c.stairs === undefined && !isHazard) {
      let g = groundOf.get(c.floor);
      if (!g) groundOf.set(c.floor, (g = ground[groundOf.size % ground.length]));
      return { ...c, floor: g };
    }
    if (walls.length && c.kind === 'wall') {
      const n = [cellAt(f, x + 1, y), cellAt(f, x - 1, y), cellAt(f, x, y + 1), cellAt(f, x, y - 1)];
      if (n.some(outdoorFloor) && !n.some(indoorFloor)) return { ...c, wall: walls[(hashString(`${x},${y}`) >>> 3) % walls.length] };
    }
    return c;
  });
  return { ...level, environment: env, floors: [{ ...f, cells }, ...level.floors.slice(1)] };
}

// ---------------------------------------------------------------- where the player can go

export interface Reach {
  /** Steps from the start to each cell (-1: not reachable). */
  fromStart: Int32Array;
  /** Steps from the exit to each cell (-1: not reachable). */
  fromExit: Int32Array;
  /** Steps from the start to the exit (-1: none). */
  route: number;
  /** Is the cell's spot reachable (opening doors as the game allows)? */
  reachable: (x: number, y: number) => boolean;
}

/** Walking distances over the map's cells (an estimate for placing things; the generator's own checks are exact). */
export function reachOf(level: Level): Reach {
  const f = level.floors[0];
  const W = f.width;
  const N = f.cells.length;
  const space = buildSpace(level);
  const start = f.things.find((t) => t.type === 'player_start');
  const exit = f.things.find((t) => t.type === 'exit');
  const s0 = start ? cellSpan(space, 0, Math.floor(start.x), Math.floor(start.y)) : -1;
  const reach = s0 >= 0 ? progressReach(level, space, s0).reach : new Uint8Array(space.spanCount);
  const ok = new Uint8Array(N);
  for (let i = 0; i < N; i++) {
    const c = f.cells[i];
    if (c.kind !== 'floor' || c.window) continue;
    const sp = cellSpan(space, 0, i % W, Math.floor(i / W));
    if (sp >= 0 && reach[sp]) ok[i] = 1;
  }
  const bfs = (from: Thing | undefined) => {
    const d = new Int32Array(N).fill(-1);
    if (!from) return d;
    const s = Math.floor(from.y) * W + Math.floor(from.x);
    if (!ok[s]) return d;
    const q = [s];
    d[s] = 0;
    for (let h = 0; h < q.length; h++) {
      const i = q[h];
      const x = i % W;
      for (const j of [i + 1, i - 1, i + W, i - W]) {
        if (j < 0 || j >= N || d[j] >= 0 || !ok[j] || ((j === i + 1 || j === i - 1) && Math.floor(j / W) !== Math.floor(i / W))) continue;
        if (Math.abs(f.cells[j].floorHeight - f.cells[i].floorHeight) > 4) continue;
        d[j] = d[i] + 1;
        q.push(j);
        void x;
      }
    }
    return d;
  };
  const fromStart = bfs(start);
  const fromExit = bfs(exit);
  const route = exit ? fromStart[Math.floor(exit.y) * W + Math.floor(exit.x)] : -1;
  return {
    fromStart,
    fromExit,
    route,
    reachable: (x, y) => {
      const sp = cellSpan(space, 0, Math.floor(x), Math.floor(y));
      return sp >= 0 && !!reach[sp];
    },
  };
}

// ---------------------------------------------------------------- supplies, power-ups and secrets

export interface EconomyResult {
  level: Level;
  added: string[];
}

/** A plain spot for a pickup: open floor, nothing on or next to it, room to stand. */
function freeSpots(f: Floor, reach: Reach): number[] {
  const W = f.width;
  const taken = new Set<number>();
  for (const t of f.things) {
    const x = Math.floor(t.x);
    const y = Math.floor(t.y);
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) taken.add((y + dy) * W + x + dx);
  }
  const out: number[] = [];
  f.cells.forEach((c, i) => {
    if (c.kind !== 'floor' || c.door || c.window || c.water || c.lift || c.secret || c.stairs !== undefined) return;
    if ((c.hazard && c.hazard !== 'none') || (!c.hazard && HAZARD_TEXTURES[c.floor])) return;
    if (c.ceilingHeight - c.floorHeight < 6 || taken.has(i) || reach.fromStart[i] < 0) return;
    // Away from walls a little (not in a doorway's way).
    const x = i % W;
    const y = Math.floor(i / W);
    const near = [cellAt(f, x + 1, y), cellAt(f, x - 1, y), cellAt(f, x, y + 1), cellAt(f, x, y - 1)];
    if (near.some((n) => !n || n.kind !== 'floor' || n.door)) return;
    out.push(i);
  });
  return out;
}

/** How many things a map of this size may hold (the generator's frame-rate budget). */
export function thingBudget(size: 'small' | 'medium' | 'large', props: number, enemies: number): number {
  void size;
  return props + enemies * 2;
}

/**
 * Armour and health bonuses off the main way (exploring pays), armour early on, a backpack on big maps, and one
 * power-up in the middle of the biggest fight (grab it and win, or die trying). Within the map's thing budget.
 */
export function economyPass(
  level: Level,
  theme: BoomerTheme,
  o: { size: 'small' | 'medium' | 'large'; difficulty: string; intensity: string; budget: number },
  rng: Rng,
): EconomyResult {
  let f = level.floors[0];
  const W = f.width;
  const reach = reachOf(level);
  const added: string[] = [];
  let room = Math.max(0, o.budget - f.things.length);
  const spots = new Set(freeSpots(f, reach));
  const put = (type: string, i: number, why: string): boolean => {
    if (room <= 0 || !spots.has(i)) return false;
    const x = i % W;
    const y = Math.floor(i / W);
    const id = `thg_pbs${hashString(`${type}|${i}|${f.things.length}`).toString(36)}`;
    f = { ...f, things: [...f.things, { id, type: type as ThingType, x: x + 0.5, y: y + 0.5, angle: 0, props: {} }] };
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) spots.delete((y + dy) * W + x + dx);
    room--;
    added.push(`${type.replace(/^power_|^pickup_/, '')}: ${why}`);
    return true;
  };
  const route = reach.route > 0 ? reach.route : 0;
  const offRoute = (i: number) => (reach.fromExit[i] >= 0 && route ? reach.fromStart[i] + reach.fromExit[i] - route : reach.fromStart[i]);
  const list = () => [...spots];

  // Armour early on (a second on Hard and Insane), if the generator left none in the first half.
  const armours = f.things.filter((t) => t.type === 'pickup_armor');
  const early = (t: Thing) => route && reach.fromStart[Math.floor(t.y) * W + Math.floor(t.x)] < route * 0.5;
  const wantArmour = (o.difficulty === 'hard' || o.difficulty === 'insane' ? 2 : 1) - armours.filter(early).length;
  for (let k = 0; k < wantArmour; k++) {
    const c = list()
      .filter((i) => reach.fromStart[i] > 6 && (!route || reach.fromStart[i] < route * 0.5))
      .sort((a, b) => offRoute(b) - offRoute(a) || a - b);
    if (c.length) put('pickup_armor', c[Math.min(c.length - 1, rng.int(0, 2))], 'armour in the first half, off the main way');
  }

  // Bonuses off the main way: the further off it, the likelier.
  const bonusCount = Math.round({ small: 3, medium: 5, large: 7 }[o.size] * (o.difficulty === 'easy' ? 1.3 : o.difficulty === 'insane' ? 0.7 : 1));
  const off = list()
    .filter((i) => offRoute(i) >= 6)
    .sort((a, b) => offRoute(b) - offRoute(a) || a - b);
  for (let k = 0, j = 0; k < bonusCount && j < off.length; j++) {
    if (!spots.has(off[j])) continue;
    if (put(k % 2 === 0 ? 'power_armor_bonus' : 'power_health_bonus', off[j], 'a reward for looking off the main way')) k++;
  }

  // The risky power-up: in the middle of the biggest fight, away from the start.
  if (o.size !== 'small' || o.intensity === 'intense') {
    const foes = f.things.filter((t) => t.type.startsWith('enemy_'));
    const risky = theme.powers.filter((p) => ['damage', 'berserk', 'speed', 'invuln', 'invis'].includes(p));
    const choice = risky.length ? rng.pick(risky) : 'berserk';
    let best = -1;
    let bestN = 0;
    for (const i of list()) {
      if (reach.fromStart[i] < 12) continue;
      const x = (i % W) + 0.5;
      const y = Math.floor(i / W) + 0.5;
      const n = foes.filter((t) => (t.x - x) ** 2 + (t.y - y) ** 2 < 49).length;
      if (n > bestN) [best, bestN] = [i, n];
    }
    if (best >= 0 && bestN >= 3) put(`power_${choice}`, best, `in the middle of the biggest fight (${bestN} creatures)`);
  }

  // A backpack on big maps, somewhere off the way.
  if (o.size === 'large' && !f.things.some((t) => t.type === 'power_backpack')) {
    const c = list()
      .filter((i) => offRoute(i) >= 4)
      .sort((a, b) => offRoute(b) - offRoute(a) || a - b);
    if (c.length) put('power_backpack', c[0], 'a backpack off the main way');
  }
  return { level: { ...level, floors: [f, ...level.floors.slice(1)] }, added };
}

/**
 * Secrets the generator did not make (it makes none on some maps): a closet behind a plain wall of an indoor room, a
 * door in that wall that looks like the wall but in another texture (the hint), and a reward inside. Only where
 * nothing is built behind the wall; never in the start room.
 */
export function secretPass(level: Level, want: number, reward: string[], rng: Rng): { level: Level; made: number } {
  // A roomy closet (3 × 3 inside) where there is space, else a nook (1 cell) on tight maps.
  let out = closets(level, want, reward, rng, 2);
  if (out.made < want) {
    const more = closets(out.level, want, reward, rng, 1);
    out = { level: more.level, made: out.made + more.made };
  }
  return out;
}

function closets(level: Level, want: number, reward: string[], rng: Rng, r: number): { level: Level; made: number } {
  let f = level.floors[0];
  const W = f.width;
  const H = f.height;
  const have = f.cells.filter((c) => c.secret && c.door).length;
  if (have >= want) return { level, made: 0 };
  const reach = reachOf(level);
  const start = f.things.find((t) => t.type === 'player_start');
  // Indoors or out (outdoors, an open-air nook behind the wall).
  const plain = (c: Cell | undefined) => !!c && c.kind === 'floor' && !c.door && !c.window && !c.water && !c.lift && !c.secret && c.stairs === undefined;
  const textures = [...new Set(f.cells.filter((c) => c.kind === 'wall').map((c) => c.wall))];
  // Wall cells something hangs on (a wall light, a sign): never made into a secret door, or it would hang in the air.
  const hung = new Set<string>();
  for (const t of f.things)
    if (t.type === 'decoration' && typeof t.props.art === 'string' && getProp(t.props.art)?.mount === 'wall')
      for (const [dx, dy] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ])
        hung.add(`${Math.floor(t.x) + dx},${Math.floor(t.y) + dy}`);
  const cands: { x: number; y: number; dx: number; dy: number }[] = [];
  for (let y = 2; y < H - 2; y++)
    for (let x = 2; x < W - 2; x++) {
      const w = f.cells[y * W + x];
      if (w.kind !== 'wall' || hung.has(`${x},${y}`)) continue;
      for (const [dx, dy] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]) {
        const inside = cellAt(f, x - dx, y - dy);
        if (!plain(inside) || reach.fromStart[(y - dy) * W + x - dx] < 0) continue;
        if (start && (start.x - x) ** 2 + (start.y - y) ** 2 < 100) continue;
        // A straight wall (walls each side of the door), and nothing built in the square behind it.
        if (cellAt(f, x + dy, y + dx)?.kind !== 'wall' || cellAt(f, x - dy, y - dx)?.kind !== 'wall') continue;
        const cx = x + dx * r;
        const cy = y + dy * r;
        let ok = cx - r >= 1 && cy - r >= 1 && cx + r <= W - 2 && cy + r <= H - 2;
        for (let yy = cy - r; yy <= cy + r && ok; yy++)
          for (let xx = cx - r; xx <= cx + r && ok; xx++) if (!(xx === x && yy === y) && f.cells[yy * W + xx].kind === 'floor') ok = false;
        if (ok && !f.things.some((t) => Math.abs(t.x - cx) < r + 1 && Math.abs(t.y - cy) < r + 1)) cands.push({ x, y, dx, dy });
      }
    }
  let made = 0;
  const used: { x: number; y: number }[] = [];
  for (const c of [...cands].sort(
    (a, b) => (hashString(`${a.x},${a.y},${a.dx}`) % 997) - (hashString(`${b.x},${b.y},${b.dx}`) % 997) || a.x - b.x || a.y - b.y,
  )) {
    if (have + made >= want) break;
    if (used.some((u) => Math.abs(u.x - c.x) < 8 && Math.abs(u.y - c.y) < 8)) continue;
    const cx = c.x + c.dx * r;
    const cy = c.y + c.dy * r;
    // Still free (an earlier closet may have taken the space).
    let ok = true;
    for (let yy = cy - r; yy <= cy + r && ok; yy++)
      for (let xx = cx - r; xx <= cx + r && ok; xx++) if (!(xx === c.x && yy === c.y) && f.cells[yy * W + xx].kind === 'floor') ok = false;
    if (!ok) continue;
    const inside = f.cells[(c.y - c.dy) * W + c.x - c.dx];
    const wall = f.cells[c.y * W + c.x];
    const h = inside.floorHeight;
    const top = h + Math.max(6, Math.min(8, inside.ceilingHeight - h));
    const other = textures.filter((t) => t !== wall.wall);
    const hint = other.length ? other[hashString(`${c.x},${c.y}`) % other.length] : wall.wall;
    const cells = [...f.cells];
    for (let yy = cy - r; yy <= cy + r; yy++)
      for (let xx = cx - r; xx <= cx + r; xx++) {
        if (xx === c.x && yy === c.y) continue;
        const ring = Math.abs(xx - cx) === r || Math.abs(yy - cy) === r;
        cells[yy * W + xx] = ring
          ? { ...wall, kind: 'wall', door: null }
          : {
              ...inside,
              kind: 'floor',
              floorHeight: h,
              ceilingHeight: top,
              light: Math.max(10, inside.light - 18),
              door: null,
              secret: true,
              lightFx: undefined,
            };
        if (!ring) delete (cells[yy * W + xx] as Partial<Cell>).lightFx;
      }
    cells[c.y * W + c.x] = { ...inside, kind: 'floor', wall: wall.wall, floorHeight: h, ceilingHeight: top, door: { key: null, texture: hint }, secret: true };
    delete (cells[c.y * W + c.x] as Partial<Cell>).lightFx;
    f = { ...f, cells };
    const id = `thg_pbssecret${r}${made}${(c.y * W + c.x).toString(36)}`;
    f = { ...f, things: [...f.things, { id, type: rng.pick(reward) as ThingType, x: cx + 0.5, y: cy + 0.5, angle: 0, props: {} }] };
    used.push(c);
    made++;
  }
  return { level: { ...level, floors: [f, ...level.floors.slice(1)] }, made };
}

/** A small bonus on the floor in front of each secret door: a clue that the wall is worth a look. */
export function secretCluePass(level: Level, budget: number): { level: Level; clues: number } {
  let f = level.floors[0];
  const W = f.width;
  let clues = 0;
  const has = (x: number, y: number) => f.things.some((t) => Math.floor(t.x) === x && Math.floor(t.y) === y);
  f.cells.forEach((c, i) => {
    if (!c.secret || !c.door || f.things.length >= budget) return;
    const x = i % W;
    const y = Math.floor(i / W);
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      const n = cellAt(f, x + dx, y + dy);
      if (!n || n.kind !== 'floor' || n.secret || n.door || n.water || has(x + dx, y + dy)) continue;
      if (Math.abs(n.floorHeight - c.floorHeight) > 1) continue;
      const id = `thg_pbsclue${i.toString(36)}`;
      f = { ...f, things: [...f.things, { id, type: 'power_health_bonus', x: x + dx + 0.5, y: y + dy + 0.5, angle: 0, props: {} }] };
      clues++;
      return;
    }
  });
  return { level: { ...level, floors: [f, ...level.floors.slice(1)] }, clues };
}

/** Tiers of weapons, from the generator's catalog numbers (0 melee … 5 strongest). */
export function weaponPass(level: Level, tierOf: (id: string) => number): { level: Level; moved: string | null } {
  const f = level.floors[0];
  const W = f.width;
  const reach = reachOf(level);
  const weapons = f.things.filter((t) => t.type.startsWith('weapon_'));
  if (!weapons.length || reach.route <= 0) return { level, moved: null };
  const strongest = [...weapons].sort((a, b) => tierOf(b.type.slice(7)) - tierOf(a.type.slice(7)) || a.id.localeCompare(b.id))[0];
  const at = (t: Thing) => Math.floor(t.y) * W + Math.floor(t.x);
  const inSecret = !!cellAt(f, strongest.x, strongest.y)?.secret;
  if (tierOf(strongest.type.slice(7)) < 3 || inSecret || reach.fromStart[at(strongest)] > Math.max(8, reach.route * 0.25)) return { level, moved: null };
  // Too close to the start: trade places with a supply pickup past the middle of the way.
  const later = f.things
    .filter((t) => /^(ammo_|pickup_health|pickup_medkit)/.test(t.type) && reach.fromStart[at(t)] > reach.route * 0.45 && !cellAt(f, t.x, t.y)?.secret)
    .sort((a, b) => reach.fromStart[at(a)] - reach.fromStart[at(b)] || a.id.localeCompare(b.id));
  const swap = later[0];
  if (!swap) return { level, moved: null };
  const things = f.things.map((t) => (t === strongest ? { ...t, x: swap.x, y: swap.y } : t === swap ? { ...t, x: strongest.x, y: strongest.y } : t));
  return { level: { ...level, floors: [{ ...f, things }, ...level.floors.slice(1)] }, moved: strongest.type.slice(7) };
}

/**
 * Ammunition to match the creatures after the cast: `ratio` is their health now over what the generator placed
 * ammunition for. More pickups of the kinds already there (near those), or the ones furthest off the way taken out.
 * Returns the ammunition now over before (1: unchanged).
 */
export function ammoPass(level: Level, ratio: number, budget: number): { level: Level; ammoRatio: number } {
  let f = level.floors[0];
  const W = f.width;
  const ammo = f.things.filter((t) => t.type.startsWith('ammo_') && !cellAt(f, t.x, t.y)?.secret);
  if (!ammo.length || (ratio > 0.87 && ratio < 1.15)) return { level, ammoRatio: 1 };
  const want = Math.round(ammo.length * clamp(ratio, 0.6, 2.5));
  const reach = reachOf(level);
  const at = (t: Thing) => Math.floor(t.y) * W + Math.floor(t.x);
  if (want < ammo.length) {
    const route = Math.max(1, reach.route);
    const off = (t: Thing) => (reach.fromExit[at(t)] >= 0 ? reach.fromStart[at(t)] + reach.fromExit[at(t)] - route : 0);
    const drop = new Set([...ammo].sort((a, b) => off(b) - off(a) || a.id.localeCompare(b.id)).slice(0, ammo.length - want));
    f = { ...f, things: f.things.filter((t) => !drop.has(t)) };
  } else {
    const spots = freeSpots(f, reach);
    let room = Math.max(0, budget - f.things.length);
    const added: Thing[] = [];
    for (let k = 0; added.length < want - ammo.length && room > 0 && k < ammo.length * 3; k++) {
      const src = ammo[k % ammo.length];
      // The free spot nearest that pickup, not next to another.
      let best = -1;
      let bestD = 81;
      for (const i of spots) {
        const d = ((i % W) + 0.5 - src.x) ** 2 + (Math.floor(i / W) + 0.5 - src.y) ** 2;
        if (d < bestD && d >= 2 && !added.some((t) => (t.x - (i % W) - 0.5) ** 2 + (t.y - Math.floor(i / W) - 0.5) ** 2 < 2)) [best, bestD] = [i, d];
      }
      if (best < 0) continue;
      spots.splice(spots.indexOf(best), 1);
      added.push({
        id: `thg_pbsammo${added.length}${best.toString(36)}`,
        type: src.type,
        x: (best % W) + 0.5,
        y: Math.floor(best / W) + 0.5,
        angle: 0,
        props: { ...src.props },
      });
      room--;
    }
    f = { ...f, things: [...f.things, ...added] };
  }
  const now = f.things.filter((t) => t.type.startsWith('ammo_') && !cellAt(f, t.x, t.y)?.secret).length;
  return { level: { ...level, floors: [f, ...level.floors.slice(1)] }, ammoRatio: now / ammo.length };
}

/** Power-ups a theme's map may hold. */
export function themePowers(theme: BoomerTheme): Set<string> {
  return new Set([...CLASSIC_POWERS, ...theme.powers].map((p) => `power_${p}`));
}

/** Is a decoration's art a real library prop or built-in decoration? */
export const isRealArt = (id: string) => !!getProp(id) || BUILTIN_DECORATIONS.some((d) => d.id === id);

export { Rng };
