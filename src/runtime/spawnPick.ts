/**
 * Where a player comes back in deathmatch and team games (and where everyone starts): a fair start, not just the one
 * furthest away. Each start is scored on what a level designer checks by hand:
 *
 *   distance   further from the nearest foe is safer (up to a point: past FAR cells it no longer matters)
 *   sight      a foe who can see the start (eye to eye, a clear line) costs a lot, more when close: no spawn kills
 *   fights     a fight going on nearby (someone just fired or was hurt) costs: nobody comes back into a crossfire
 *   history    a start used in the last seconds costs, the fighter's own last start more: no predictable rotation
 *   team mates team games: a start near (not on top of) a team mate is a little better (regroup together)
 *   monsters   an enemy close by costs a lot
 *
 * The best few starts within a small margin are then picked between at random, so two equally good starts take turns.
 * Small maps and few starts: when every start is seen by a foe, `spare` open spots (made by the game) are scored too.
 * Pure: the game gives the facts (positions, a sight test, its random numbers); the same facts give the same start.
 */

export interface SpawnSpot {
  x: number;
  y: number;
  /** The floor height there (steps). */
  z: number;
  floor: number;
  angle: number;
  /** 0 red, 1 blue, −1 shared. */
  team: number;
}

export interface SpawnPerson {
  x: number;
  y: number;
  /** Eye height (steps). */
  eyeZ: number;
  /** On the other side (deathmatch: everyone else). */
  foe: boolean;
  /** Fired or was hurt in the last couple of seconds. */
  fighting: boolean;
}

export interface SpawnUse {
  x: number;
  y: number;
  /** Game time it was used. */
  at: number;
  slot: number;
}

export interface SpawnAsk {
  spots: readonly SpawnSpot[];
  /** Open floor to fall back on when every start is in a foe's sight (small maps, few starts). */
  spare?: readonly SpawnSpot[];
  /** Everyone else alive and in the game. */
  people: readonly SpawnPerson[];
  /** Enemies alive (monsters on a deathmatch map). */
  enemies?: readonly { x: number; y: number }[];
  /** Recent starts used (any fighter), newest last. */
  history: readonly SpawnUse[];
  now: number;
  /** The fighter coming in. */
  slot: number;
  /** Team game: team mates near a start help a little. */
  teams: boolean;
  /** Eye height above the floor (steps). */
  eye: number;
  lineClear(ax: number, ay: number, az: number, bx: number, by: number, bz: number): boolean;
  rand(): number;
}

export interface SpawnScore {
  spot: SpawnSpot;
  score: number;
  /** Foes with a clear line to the start. */
  seen: number;
  /** Cells to the nearest foe (Infinity: none). */
  nearest: number;
}

/** Past this distance a foe no longer makes a start less safe. */
export const SPAWN_FAR = 24;
/** A foe further than this does not count as seeing a start (fog, small on screen). */
export const SPAWN_SIGHT = 40;
/** Seconds a used start stays "recent". */
export const SPAWN_MEMORY = 12;
/** Starts this close to the best score are picked between at random. */
export const SPAWN_MARGIN = 6;

const W = {
  seen: 34,
  seenClose: 1.5,
  fight: 9,
  fightRange: 12,
  used: 6,
  usedOwn: 10,
  mate: 5,
  enemy: 16,
  enemyRange: 6,
  noise: 2,
};

/** One start's score (higher is better). Taken (someone standing there): −Infinity. */
export function scoreSpawn(s: SpawnSpot, ask: SpawnAsk): SpawnScore {
  let nearest = Infinity;
  let seen = 0;
  let score = 0;
  let mateNear = Infinity;
  const eye = s.z + ask.eye;
  for (const o of ask.people) {
    const d = Math.hypot(o.x - s.x, o.y - s.y);
    if (d < 0.6) return { spot: s, score: -Infinity, seen: 0, nearest: d };
    if (o.fighting && d < W.fightRange) score -= W.fight * (1 - d / W.fightRange);
    if (!o.foe) {
      mateNear = Math.min(mateNear, d);
      continue;
    }
    nearest = Math.min(nearest, d);
    if (d < SPAWN_SIGHT && (ask.lineClear(o.x, o.y, o.eyeZ, s.x, s.y, eye) || ask.lineClear(o.x, o.y, o.eyeZ, s.x, s.y, s.z + ask.eye * 0.5))) {
      seen++;
      score -= W.seen + W.seenClose * Math.max(0, 20 - d);
    }
  }
  score += Math.min(nearest, SPAWN_FAR);
  if (ask.teams && mateNear >= 2 && mateNear <= 14) score += W.mate;
  for (const e of ask.enemies ?? []) {
    const d = Math.hypot(e.x - s.x, e.y - s.y);
    if (d < W.enemyRange) score -= W.enemy * (1 - d / W.enemyRange);
  }
  for (const u of ask.history) {
    const age = ask.now - u.at;
    if (age > SPAWN_MEMORY || age < 0 || Math.hypot(u.x - s.x, u.y - s.y) > 1.5) continue;
    score -= (u.slot === ask.slot ? W.usedOwn : W.used) * (1 - age / SPAWN_MEMORY);
  }
  return { spot: s, score, seen, nearest };
}

/** The start to use (null: no starts at all). */
export function pickSpawn(ask: SpawnAsk): SpawnScore | null {
  let scored = ask.spots.map((s) => scoreSpawn(s, ask)).filter((x) => x.score > -Infinity);
  // Every start in a foe's sight (or taken): open floor elsewhere may be safer.
  if (ask.spare?.length && (!scored.length || scored.every((x) => x.seen > 0))) {
    const more = ask.spare.map((s) => scoreSpawn(s, ask)).filter((x) => x.score > -Infinity && x.seen === 0);
    scored = [...scored, ...more];
  }
  if (!scored.length) return null;
  for (const x of scored) x.score += ask.rand() * W.noise;
  scored.sort((a, b) => b.score - a.score);
  const best = scored[0].score;
  const band = scored.filter((x) => x.score >= best - SPAWN_MARGIN && x.seen <= scored[0].seen).slice(0, 3);
  return band[Math.min(band.length - 1, Math.floor(ask.rand() * band.length))];
}
