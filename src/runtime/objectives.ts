/**
 * MPH: team objectives, run by the host (guests only show what the host sends in the match status).
 *  - King of the Hill (goal 'hill'): one zone. A team alone in it scores a point a second; both teams in it: contested.
 *  - Domination ('points'): control points. A team alone on a point turns it its way in CAPTURE_SECONDS (faster with
 *    more of them, up to three); each point a team holds scores it a point every POINT_SECONDS.
 *  - Capture the Flag ('flag'): each team's flag at its base. Touch the other team's flag to carry it; bring it to your
 *    own flag while yours is at home to score. A carrier who dies drops it; the owners touch a dropped flag to send it
 *    home, the other team picks it up again; a dropped flag goes home by itself after FLAG_RETURN_SECONDS.
 * Pure: no game, no network; the game passes who is where.
 */
import type { TeamGoal } from '../project/multiplayer';

export const HILL_RADIUS = 3;
export const POINT_RADIUS = 2.5;
export const CAPTURE_SECONDS = 4;
export const POINT_SECONDS = 1;
export const FLAG_REACH = 1.2;
export const FLAG_RETURN_SECONDS = 25;
/** Height difference (cells of world height, as fighters' z) still counted as standing in a zone. */
const ZONE_HEIGHT = 4;

export type Side = 0 | 1;

export interface Zone {
  id: string;
  name: string;
  x: number;
  y: number;
  z: number;
  r: number;
  /** The team holding it (-1: nobody). */
  owner: -1 | Side;
  /** Domination: -1 (blue's) … 1 (red's); a point changes hands at ±1 and is neutral again at 0. */
  turn: number;
  /** Both teams are in it now. */
  contested: boolean;
  /** People of each team in it now. */
  inside: [number, number];
}

export type FlagState = 'home' | 'carried' | 'dropped';

export interface Flag {
  team: Side;
  homeX: number;
  homeY: number;
  homeZ: number;
  x: number;
  y: number;
  z: number;
  state: FlagState;
  /** The carrier's slot (-1: none). */
  carrier: number;
  /** Seconds since it was dropped. */
  down: number;
}

export interface ObjectiveState {
  goal: Exclude<TeamGoal, 'kills'>;
  zones: Zone[];
  flags: Flag[];
  /** Points (hill and points) or captures (flag), red then blue. */
  score: [number, number];
  /** Seconds held towards the next point, red then blue. */
  acc: [number, number];
}

export interface ObjPerson {
  slot: number;
  team: number;
  x: number;
  y: number;
  z: number;
  alive: boolean;
  name: string;
}

export interface ObjSpot {
  x: number;
  y: number;
  z: number;
}

/** What happened this tick, for the game to tell everyone. */
export interface ObjEvent {
  text: string;
  /** A capture or a point scored by a team (for sounds). */
  team?: Side;
}

const TEAM = ['Red', 'Blue'] as const;
const LETTERS = 'ABCDE';

/** Start the objectives: the hill, the control points or the two flags (red first, then blue). */
export function makeObjectives(
  goal: Exclude<TeamGoal, 'kills'>,
  spots: { hill?: ObjSpot | null; points?: readonly ObjSpot[]; flags?: readonly [ObjSpot, ObjSpot] | null },
): ObjectiveState {
  const zone = (s: ObjSpot, k: number, r: number, name: string): Zone => ({
    id: `${goal}-${k}`,
    name,
    x: s.x,
    y: s.y,
    z: s.z,
    r,
    owner: -1,
    turn: 0,
    contested: false,
    inside: [0, 0],
  });
  const zones =
    goal === 'hill' && spots.hill
      ? [zone(spots.hill, 0, HILL_RADIUS, 'The hill')]
      : goal === 'points'
        ? (spots.points ?? []).slice(0, 5).map((s, k) => zone(s, k, POINT_RADIUS, `Point ${LETTERS[k]}`))
        : [];
  const flags: Flag[] =
    goal === 'flag' && spots.flags
      ? spots.flags.map((s, k) => ({
          team: k as Side,
          homeX: s.x,
          homeY: s.y,
          homeZ: s.z,
          x: s.x,
          y: s.y,
          z: s.z,
          state: 'home' as FlagState,
          carrier: -1,
          down: 0,
        }))
      : [];
  return { goal, zones, flags, score: [0, 0], acc: [0, 0] };
}

const inZone = (z: Zone, p: ObjPerson) => p.alive && Math.hypot(p.x - z.x, p.y - z.y) <= z.r && Math.abs(p.z - z.z) < ZONE_HEIGHT;

/** One step of the objectives. Changes `st`; returns what to announce. */
export function tickObjectives(st: ObjectiveState, people: readonly ObjPerson[], dt: number): ObjEvent[] {
  const out: ObjEvent[] = [];
  for (const z of st.zones) {
    const inside: [number, number] = [0, 0];
    for (const p of people) if ((p.team === 0 || p.team === 1) && inZone(z, p)) inside[p.team]++;
    z.inside = inside;
    z.contested = inside[0] > 0 && inside[1] > 0;
    if (st.goal === 'hill') {
      const was = z.owner;
      z.owner = z.contested ? -1 : inside[0] ? 0 : inside[1] ? 1 : -1;
      if (z.owner !== was && z.owner !== -1) out.push({ text: `${TEAM[z.owner]} team holds the hill.` });
      // (PT2-4) a team that lost the hill starts its next second afresh
      if (was !== -1 && z.owner !== was) st.acc[was] = 0;
      if (z.owner !== -1) st.acc[z.owner] += dt;
    } else {
      // Domination: a team alone on the point turns it towards itself; nobody or both: it stays as it is.
      const alone: -1 | Side = z.contested ? -1 : inside[0] ? 0 : inside[1] ? 1 : -1;
      if (alone !== -1) {
        const rate = (Math.min(3, inside[alone]) ** 0.5 * dt) / CAPTURE_SECONDS;
        const before = z.turn;
        z.turn = Math.max(-1, Math.min(1, z.turn + (alone === 0 ? rate : -rate)));
        if (z.owner !== -1 && z.owner !== alone && Math.sign(z.turn) !== Math.sign(before) && before !== 0) {
          out.push({ text: `${z.name} is neutral again.` });
          z.owner = -1;
        }
        if (Math.abs(z.turn) >= 1 && z.owner !== alone) {
          z.owner = alone;
          out.push({ text: `${TEAM[alone]} team took ${z.name}.`, team: alone });
        }
      }
      if (z.owner !== -1) st.acc[z.owner] += dt / POINT_SECONDS;
    }
  }
  for (const t of [0, 1] as const)
    // (a hair under 1 counts: ten steps of 0.1 s add up to a little less than a second)
    while (st.acc[t] >= 1 - 1e-9) {
      st.acc[t] -= 1;
      st.score[t]++;
    }
  if (st.goal === 'flag') tickFlags(st, people, dt, out);
  return out;
}

function tickFlags(st: ObjectiveState, people: readonly ObjPerson[], dt: number, out: ObjEvent[]): void {
  const bySlot = new Map(people.map((p) => [p.slot, p]));
  for (const f of st.flags) {
    if (f.state === 'carried') {
      const c = bySlot.get(f.carrier);
      if (!c || !c.alive) {
        // The carrier died or left: the flag lies where they last were.
        f.state = 'dropped';
        f.carrier = -1;
        f.down = 0;
        out.push({ text: `The ${TEAM[f.team].toLowerCase()} flag is down!` });
      } else {
        f.x = c.x;
        f.y = c.y;
        f.z = c.z;
      }
    }
    if (f.state === 'dropped') {
      f.down += dt;
      if (f.down >= FLAG_RETURN_SECONDS) {
        home(f);
        out.push({ text: `The ${TEAM[f.team].toLowerCase()} flag went back to base.` });
      }
    }
  }
  const playing = people.filter((p) => p.alive && (p.team === 0 || p.team === 1));
  const near = (f: Flag, p: ObjPerson) => Math.hypot(f.x - p.x, f.y - p.y) <= FLAG_REACH && Math.abs(f.z - p.z) < ZONE_HEIGHT;
  // (PT2-3) its own team's touch comes first: a dropped flag both teams reach in the same moment goes home.
  for (const p of playing) {
    const mine = st.flags.find((f) => f.team === p.team);
    if (mine?.state === 'dropped' && near(mine, p)) {
      home(mine);
      out.push({ text: `${p.name} sent the ${TEAM[mine.team].toLowerCase()} flag home.` });
    }
  }
  for (const p of playing) {
    const mine = st.flags.find((f) => f.team === p.team);
    const theirs = st.flags.find((f) => f.team !== p.team);
    if (!mine || !theirs) continue;
    // Their flag, at home or dropped: take it.
    if (theirs.state !== 'carried' && near(theirs, p)) {
      theirs.state = 'carried';
      theirs.carrier = p.slot;
      theirs.down = 0;
      out.push({ text: `${p.name} has the ${TEAM[theirs.team].toLowerCase()} flag!` });
    }
    // Carrying theirs to my flag at home (on its level: PT2-2): a capture.
    if (
      theirs.state === 'carried' &&
      theirs.carrier === p.slot &&
      mine.state === 'home' &&
      Math.hypot(mine.homeX - p.x, mine.homeY - p.y) <= FLAG_REACH + 0.3 &&
      Math.abs(mine.homeZ - p.z) < ZONE_HEIGHT
    ) {
      st.score[p.team as Side]++;
      home(theirs);
      out.push({ text: `${p.name} captured the ${TEAM[theirs.team].toLowerCase()} flag! ${TEAM[p.team as Side]} team scores.`, team: p.team as Side });
    }
  }
}

function home(f: Flag): void {
  f.state = 'home';
  f.carrier = -1;
  f.down = 0;
  f.x = f.homeX;
  f.y = f.homeY;
  f.z = f.homeZ;
}

/** The flag a player carries (null: none). */
export function carriedBy(st: ObjectiveState | null, slot: number): Flag | null {
  return st?.flags.find((f) => f.state === 'carried' && f.carrier === slot) ?? null;
}

/**
 * Where a bot of `team` should go for the objective, or null (fight and roam as usual). `role`: 0 … 1, fixed per bot
 * (CTF: under 0.5 attacks, the rest defend; hill and points: which point to go for).
 */
export function botObjective(
  st: ObjectiveState,
  me: { slot: number; team: number; x: number; y: number },
  role: number,
): { x: number; y: number; z: number; r: number } | null {
  if (me.team !== 0 && me.team !== 1) return null;
  const team = me.team as Side;
  if (st.goal === 'hill') {
    const z = st.zones[0];
    return z ? { x: z.x, y: z.y, z: z.z, r: z.r * 0.6 } : null;
  }
  if (st.goal === 'points') {
    if (!st.zones.length) return null;
    // Points not ours first (the nearest, with a bit of spread by role); all ours: guard the one most at risk.
    const notOurs = st.zones.filter((z) => z.owner !== team || z.contested);
    const list = notOurs.length ? notOurs : st.zones;
    const sorted = [...list].sort((a, b) => Math.hypot(a.x - me.x, a.y - me.y) - Math.hypot(b.x - me.x, b.y - me.y));
    const z = sorted[Math.min(sorted.length - 1, role < 0.6 ? 0 : 1)];
    return { x: z.x, y: z.y, z: z.z, r: z.r * 0.6 };
  }
  const mine = st.flags.find((f) => f.team === team);
  const theirs = st.flags.find((f) => f.team !== team);
  if (!mine || !theirs) return null;
  // Carrying: home (my own flag lying dropped: send it home first, then come back). My flag taken: defenders, anyone
  // near it, and everyone while a team mate waits at home with theirs, chase the carrier; dropped: send it home.
  const iCarry = theirs.state === 'carried' && theirs.carrier === me.slot;
  if (iCarry && mine.state === 'dropped') return { x: mine.x, y: mine.y, z: mine.z, r: 0.3 };
  if (iCarry) return { x: mine.homeX, y: mine.homeY, z: mine.homeZ, r: 0.3 };
  if (mine.state !== 'home' && (role >= 0.5 || theirs.state === 'carried' || Math.hypot(mine.x - me.x, mine.y - me.y) < 15))
    return { x: mine.x, y: mine.y, z: mine.z, r: 0.3 };
  if (role < 0.5 || theirs.state === 'dropped') {
    // Attackers: their flag; a team mate already has it: go with them (their flag's place).
    return { x: theirs.x, y: theirs.y, z: theirs.z, r: theirs.state === 'carried' ? 2 : 0.3 };
  }
  // Defenders: near the own flag.
  return { x: mine.homeX, y: mine.homeY, z: mine.homeZ, r: 3 };
}

/** The score text for the HUD and the end ("Red 42 — Blue 37"). */
export function goalUnit(goal: Exclude<TeamGoal, 'kills'>, n: number): string {
  if (goal === 'flag') return n === 1 ? '1 capture' : `${n} captures`;
  return n === 1 ? '1 point' : `${n} points`;
}
