/**
 * PWR (owner spec, 2026-12-11): the map and campaign generators' Power-ups option.
 *
 * Off (the default) the map is made exactly as without it. On, a few timed power-ups are placed once the map is made,
 * from their own random stream (so they never move a wall, an enemy or another object, and the same code always
 * places the same ones), each carrying the chosen duration as its own (`props.lasts`, which the game reads first):
 *
 * - Campaign and co-op: along the way through that the solver proved (checkpointgen's analysis, the very one the
 *   checkpoints use). A defensive one shortly before the boss or the hardest fight (invulnerability; the hazard suit
 *   before floors that hurt), an offensive one at the start of the big fights (damage boost, berserk), a utility one
 *   where it helps (speed boots before a long walk, night-vision goggles on the darkest stretch, invisibility before a
 *   crowd), and about a third off the main way (side rooms and branches) as a reward for exploring.
 * - Deathmatch, team and horde (no way through): spread over the arena, far from every start and from one another.
 *
 * Never on or beside an enemy, a door, a lift, a teleporter, water or a floor that hurts, stairs or an opening, the
 * player start (nothing taken by just starting or coming back), a checkpoint, the exit, a key, another pickup or a prop;
 * never in a secret, an ambush, the boss's arena, a cramped nook or a place a player could be trapped; only on open
 * floor the way through reaches. How long they last changes how many: shorter ones a few more, longer ones fewer (never
 * none), and no invulnerability that lasts the round or the game (nor invisibility for the entire game): a power-up
 * that lasts that long must not make the rest of the game a walk.
 */
import { hashString, Rng } from '../../music/rng';
import { analyse, BAD, badCells, nodeOfSpot, type AnalyseOptions, type Analysis, type AreaHint } from '../checkpointgen/analyse';
import type { PlayableReuse } from '../playable';
import { buildNav, nodeAt } from '../playable/nav';
import { floorHazard, type PowerDuration } from '../powers';
import { buildSpace } from '../space';
import { isEnemy } from '../things';
import type { Difficulty, Level, Thing, ThingType } from '../types';
import type { GenMode, SizeId } from './rules';

export interface PowerPlaceOptions {
  mode: GenMode;
  /** How long each lasts (kept on each as its own `props.lasts`). */
  lasts: PowerDuration;
  size: SizeId;
  /** The map's seed text: the placements' own random stream comes from it. */
  seed: string;
  difficulty: Difficulty;
  story?: AnalyseOptions['story'];
  hint?: AreaHint;
  /** What the playability gate built for this very map (its space and walking nav), used again. */
  reuse?: PlayableReuse;
  /** The most objects the map may have (the generator's budget). */
  budget?: number;
}

export type PowerRole = 'defensive' | 'offensive' | 'utility' | 'explore';

export interface PlacedPower {
  type: ThingType;
  floor: number;
  x: number;
  y: number;
  role: PowerRole;
  /** Why there, in plain words: "before the boss", "at a big fight", "off the main way". */
  why: string;
  /** Campaign and co-op: the step of the way through it is nearest (-1: deathmatch, team, horde). */
  at: number;
  /** How many steps off the way through (0: on it; -1: deathmatch, team, horde). */
  off: number;
}

export interface PowerPlaceResult {
  level: Level;
  placed: PlacedPower[];
  /** Plain notes: fewer than aimed for and why. */
  notes: string[];
}

/** How many a map of each size gets for 30 or 60 seconds. */
const BASE: Record<SizeId, number> = { small: 2, medium: 3, large: 4, huge: 5 };

/** How many power-ups: shorter durations a few more, longer ones fewer, never none. */
export function powerCount(size: SizeId, lasts: PowerDuration): number {
  const n = BASE[size] ?? 3;
  if (lasts === '15') return n + 1;
  if (lasts === 'round') return Math.max(1, n - 1);
  if (lasts === 'game') return Math.max(1, Math.ceil(n / 2));
  return n;
}

/** Seconds it lasts, for how far before a fight it may lie (the round and the game: as long as a minute). */
const leadSeconds = (lasts: PowerDuration) => (lasts === 'round' || lasts === 'game' ? 60 : Number(lasts));

/** Cells a pickup stands clear of. */
const MASK =
  BAD.wall |
  BAD.door |
  BAD.hazard |
  BAD.water |
  BAD.lift |
  BAD.secret |
  BAD.teleporter |
  BAD.thing |
  BAD.cramped |
  BAD.ambush |
  BAD.boss |
  BAD.start |
  BAD.exit |
  BAD.stacked |
  BAD.stair |
  BAD.opening;

/** Things a power-up keeps well away from: where players start or come back, keys, ways out, objectives. */
const KEEP_FAR = /^(player_start|start_|horde_spawn)/;
const KEEP_CLEAR = /^(key_|checkpoint|switch|button|exit|teleport|artifact|document|terminal|computer|npc)/;

/** Room round a spot: none of the map's objects too close (enemies 3 cells, starts 6, keys and the like 2.5, else 1.5). */
function clearOf(things: readonly Thing[], x: number, y: number): boolean {
  for (const t of things) {
    const d = Math.hypot(t.x - x, t.y - y);
    if (d < 1.5) return false;
    if (d < 6 && KEEP_FAR.test(t.type)) return false;
    if (d < 3 && (isEnemy(t.type) || t.type === 'checkpoint')) return false;
    if (d < 2.5 && KEEP_CLEAR.test(t.type)) return false;
  }
  return true;
}

interface Cand {
  floor: number;
  x: number;
  y: number;
  node: number;
  at: number;
  off: number;
  /** The generator's area (hint): a side room, a key room, off the main way. */
  side: boolean;
}

/** The kinds a role uses with this duration, in the order wanted. */
function kindsFor(role: PowerRole, lasts: PowerDuration, dark: boolean): ThingType[] {
  const long = lasts === 'round' || lasts === 'game';
  switch (role) {
    case 'defensive':
      return long ? ['power_berserk', 'power_damage'] : ['power_invuln', 'power_berserk'];
    case 'offensive':
      return ['power_damage', 'power_berserk'];
    case 'utility':
      return [...(dark ? (['power_goggles'] as ThingType[]) : []), 'power_speed', ...(lasts === 'game' ? [] : (['power_invis'] as ThingType[]))];
    case 'explore':
      return ['power_berserk', 'power_speed', 'power_damage', ...(dark ? (['power_goggles'] as ThingType[]) : []), ...(lasts === 'game' ? [] : (['power_invis'] as ThingType[]))];
  }
}

/** Place the generators' power-ups on a finished map. Never throws: an odd map gets none, with a note. */
export function placePowerups(level: Level, o: PowerPlaceOptions): PowerPlaceResult {
  const rng = new Rng(hashString(`${o.seed}|powerups`));
  let want = powerCount(o.size, o.lasts);
  const notes: string[] = [];
  if (o.budget !== undefined) {
    const things = level.floors.reduce((s, f) => s + f.things.length, 0);
    const room = Math.max(0, o.budget - things);
    if (room < want) {
      notes.push(`The map is near its object limit, so it has ${room} power-up${room === 1 ? '' : 's'} instead of ${want}.`);
      want = room;
    }
  }
  if (want <= 0) return { level, placed: [], notes };
  const placed = o.mode === 'campaign' || o.mode === 'coop' ? alongTheWay(level, o, want, rng, notes) : overTheArena(level, o, want, rng, notes);
  if (!placed.length) return { level, placed, notes };
  if (placed.length < want) notes.push(`Placed ${placed.length} power-up${placed.length === 1 ? '' : 's'} of ${want}: no other spot was safe and well spaced.`);
  // The new things, with ids from the map's seed (the same code: the same ids).
  const used = new Set(level.floors.flatMap((f) => f.things.map((t) => t.id)));
  const floors = level.floors.map((f) => ({ ...f, things: [...f.things] }));
  placed.forEach((p, k) => {
    let id = '';
    for (let n = 0; !id || used.has(id); n++) id = `thg_${hashString(`${o.seed}|power|${k}|${n}`).toString(36).padStart(7, '0').slice(0, 10)}`;
    used.add(id);
    floors[p.floor].things.push({ id, type: p.type, x: p.x + 0.5, y: p.y + 0.5, angle: 0, props: { lasts: o.lasts } });
  });
  return { level: { ...level, floors }, placed, notes };
}

/** Campaign and co-op: by the way through, before the challenges it helps with, and off it for explorers. */
function alongTheWay(level: Level, o: PowerPlaceOptions, want: number, rng: Rng, notes: string[]): PlacedPower[] {
  const mode = o.mode === 'coop' ? 'coop' : 'campaign';
  let an: Analysis;
  try {
    an = analyse(level, { mode, story: o.story, difficulty: o.difficulty, hint: o.hint, reuse: o.reuse });
  } catch {
    notes.push('Power-ups left out: the way through could not be worked out.');
    return [];
  }
  if (!an.ok || an.route.length < 2) {
    notes.push(`Power-ups left out: ${an.why || 'there is no way through to place them by'}`);
    return [];
  }
  const route = an.route;
  const L = route.length;
  // Every spot a power-up may stand on, with the step of the way it is nearest and how far off the way.
  const cands: Cand[] = [];
  level.floors.forEach((fl, f) => {
    const bad = an.bad[f];
    const owners = an.hint?.owners?.[f] ?? (f === 0 ? an.hint?.owner : undefined);
    for (let y = 1; y < fl.height - 1; y++)
      for (let x = 1; x < fl.width - 1; x++) {
        const i = y * fl.width + x;
        if (!bad || bad[i] & MASK) continue;
        const node = nodeOfSpot(an.nav, f, x + 0.5, y + 0.5);
        if (node < 0 || !an.reached[node] || an.unsafe[node] || (mode === 'coop' && an.coopUnsafe[node])) continue;
        const at = an.nearIdx[node];
        if (at < 0) continue;
        if (!clearOf(fl.things, x + 0.5, y + 0.5)) continue;
        const area = owners ? owners[i] : -1;
        const info = area >= 0 ? an.hint?.areas[area] : undefined;
        cands.push({ floor: f, x, y, node, at, off: an.nearDist[node], side: !!info && !info.main && (info.role === 'side' || info.role === 'key') });
      }
  });
  if (!cands.length) {
    notes.push('Power-ups left out: no open, safe spot by the way through.');
    return [];
  }
  // The challenges along the way. Fights: the play time a step adds beyond walking (checkpointgen's own measure).
  const fight = new Float64Array(L);
  for (let i = 1; i < L; i++) fight[i] = Math.max(0, route[i].t - route[i - 1].t - 0.31);
  // The boss: first in sight (the analysis' milestone, where its fight time counts) and where the way reaches it (the
  // step nearest the boss itself, after it comes in sight): the defensive power-up goes just before the latter.
  const boss = an.milestones.find((m) => m.kind === 'boss')?.index ?? -1;
  let bossNear = boss;
  if (boss >= 0) {
    let best = Infinity;
    level.floors.forEach((fl, f) =>
      fl.things.forEach((t) => {
        if (!(t.type === 'enemy_boss' || t.props.boss === true)) return;
        for (let i = boss; i < L; i++) {
          const d = route[i].floor === f ? Math.hypot(route[i].x + 0.5 - t.x, route[i].y + 0.5 - t.y) : Infinity;
          if (d < best) {
            best = d;
            bossNear = i;
          }
        }
      }),
    );
  }
  // Fights grouped: steps with fighting no more than 10 steps apart are one fight.
  const fights: { from: number; to: number; weight: number }[] = [];
  for (let i = 1; i < L; i++) {
    if (fight[i] <= 0) continue;
    const last = fights[fights.length - 1];
    if (last && i - last.to <= 10) {
      last.to = i;
      last.weight += fight[i];
    } else fights.push({ from: i, to: i, weight: fight[i] });
  }
  // Floors that hurt on (or right beside) the way; the darkest stretch; the longest walk with no fight.
  let hazardAt = -1;
  for (let i = 0; i < L && hazardAt < 0; i++) {
    const fl = level.floors[route[i].floor];
    for (let dy = -1; dy <= 1 && hazardAt < 0; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        const c = fl?.cells[(route[i].y + dy) * fl.width + route[i].x + dx];
        if (c && floorHazard(c)) {
          hazardAt = i;
          break;
        }
      }
  }
  const lightAt = (i: number) => {
    const fl = level.floors[route[i].floor];
    return fl?.cells[route[i].y * fl.width + route[i].x]?.light ?? 100;
  };
  let darkAt = -1;
  let darkest = Infinity;
  for (let i = 0; i + 20 <= L; i += 5) {
    let s = 0;
    for (let j = i; j < i + 20; j++) s += lightAt(j);
    if (s / 20 < darkest) {
      darkest = s / 20;
      darkAt = i;
    }
  }
  const dark = darkest < 45;
  let walkAt = -1;
  let walkLen = 0;
  for (let i = 1, run = 0; i < L; i++) {
    run = fight[i] > 0 ? 0 : run + 1;
    if (run > walkLen) {
      walkLen = run;
      walkAt = i - run + 1;
    }
  }
  // The slots wanted, most useful first: the boss, floors that hurt, the biggest fights, then a long walk or the dark.
  type Slot = { role: PowerRole; at: number; why: string; kinds: ThingType[]; lead: number };
  const lead = Math.max(6, Math.round((leadSeconds(o.lasts) * 0.4) / 0.3));
  const slots: Slot[] = [];
  const explore = want >= 2 ? Math.max(1, Math.round(want / 3)) : 0;
  const main = want - explore;
  if (bossNear > 0) slots.push({ role: 'defensive', at: bossNear, why: 'before the boss', kinds: kindsFor('defensive', o.lasts, dark), lead });
  if (hazardAt > 0) slots.push({ role: 'defensive', at: hazardAt, why: 'before floors that hurt', kinds: ['power_suit'], lead });
  const big = fights.filter((g) => g.weight >= 6 && !(boss >= g.from - 3 && boss <= g.to + 3)).sort((a, b) => b.weight - a.weight || a.from - b.from);
  big.forEach((g, k) =>
    slots.push(
      k % 2 === 0
        ? { role: 'offensive', at: g.from, why: 'at a big fight', kinds: kindsFor('offensive', o.lasts, dark), lead: Math.max(4, Math.round(lead / 2)) }
        : { role: 'defensive', at: g.from, why: 'before a big fight', kinds: kindsFor('defensive', o.lasts, dark), lead },
    ),
  );
  if (dark && darkAt >= 0) slots.push({ role: 'utility', at: darkAt + 2, why: 'before the darkest stretch', kinds: ['power_goggles'], lead });
  if (walkLen >= 40) slots.push({ role: 'utility', at: walkAt + 2, why: 'at the start of a long walk', kinds: ['power_speed'], lead: 6 });
  // Then (for too few challenges, or a slot with no safe spot) evenly along the way.
  for (let k = 0; k < main + 2; k++) {
    const at = Math.round(((k + 1) * L) / (main + 3));
    slots.push({ role: k % 2 ? 'utility' : 'offensive', at, why: 'along the way', kinds: kindsFor(k % 2 ? 'utility' : 'offensive', o.lasts, dark), lead: 10 });
  }
  const picks: PlacedPower[] = [];
  const minGap = Math.max(8, Math.round(L / (want + 2) / 2));
  const spaced = (c: Cand, stepGap: boolean) =>
    picks.every((p) => (p.floor !== c.floor || Math.hypot(p.x - c.x, p.y - c.y) >= 8) && (!stepGap || p.off > 3 || Math.abs(p.at - c.at) >= minGap));
  const used = new Map<ThingType, number>();
  const kindOf = (kinds: ThingType[]) => {
    // The first kind wanted not used yet (the entire game: each kind once a map), else the least used.
    const cap = o.lasts === 'game' ? 1 : Math.ceil(want / 2);
    const free = kinds.filter((k) => (used.get(k) ?? 0) < cap);
    if (!free.length) return null;
    const k = free.reduce((a, b) => ((used.get(b) ?? 0) < (used.get(a) ?? 0) ? b : a), free[0]);
    used.set(k, (used.get(k) ?? 0) + 1);
    return k;
  };
  for (const s of slots) {
    if (picks.filter((p) => p.role !== 'explore').length >= main) break;
    // On the way or a step or two beside it (seen, and taken on purpose), within `lead` steps before the challenge.
    let best: Cand | null = null;
    let bestV = -Infinity;
    for (const widen of [1, 2]) {
      const lo = s.at - s.lead * widen;
      const hi = s.role === 'offensive' ? s.at + 2 : s.at - 2;
      for (const c of cands) {
        if (c.at < Math.max(1, lo) || c.at > Math.min(L - 2, hi) || c.off > 3 || !spaced(c, true)) continue;
        const ideal = s.at - Math.min(s.lead, s.role === 'offensive' ? 3 : 8);
        const v = -Math.abs(c.at - ideal) / Math.max(1, s.lead) - 0.25 * Math.abs(c.off - 1.5) + rng.next() * 0.05;
        if (v > bestV) {
          bestV = v;
          best = c;
        }
      }
      if (best) break;
    }
    if (!best) continue;
    const type = kindOf(s.kinds);
    if (!type) continue;
    picks.push({ type, floor: best.floor, x: best.x, y: best.y, role: s.role, why: s.why, at: best.at, off: best.off });
  }
  // Off the main way: side rooms and branches (or 4+ steps off it), spread along the way, away from the rest.
  const away = cands.filter((c) => c.off >= 4 || (c.side && c.off >= 2));
  for (let k = 0; k < explore + (main - picks.length); k++) {
    let best: Cand | null = null;
    let bestV = -Infinity;
    for (const c of away) {
      if (c.at < L * 0.15 || c.at > L * 0.95 || !spaced(c, false)) continue;
      const near = picks.reduce((m, p) => Math.min(m, p.floor === c.floor ? Math.hypot(p.x - c.x, p.y - c.y) : 40), 40);
      const v = Math.min(near, 30) / 30 + (c.side ? 0.3 : 0) + Math.min(c.off, 8) / 16 + rng.next() * 0.25;
      if (v > bestV) {
        bestV = v;
        best = c;
      }
    }
    if (!best) break;
    const type = kindOf(kindsFor('explore', o.lasts, dark));
    if (!type) break;
    picks.push({ type, floor: best.floor, x: best.x, y: best.y, role: 'explore', why: 'off the main way', at: best.at, off: best.off });
  }
  return picks;
}

/** Deathmatch, team and horde: spread over the arena, far from every start and from one another. */
function overTheArena(level: Level, o: PowerPlaceOptions, want: number, rng: Rng, notes: string[]): PlacedPower[] {
  let nav;
  try {
    const space = o.reuse?.space && o.reuse.level === level ? o.reuse.space : buildSpace(level);
    nav = buildNav(level, space, o.difficulty);
  } catch {
    notes.push('Power-ups left out: the arena could not be worked out.');
    return [];
  }
  // Walking steps from the nearest start (every kind of start, horde entries too).
  const dist = new Int32Array(nav.n).fill(-1);
  const q: number[] = [];
  level.floors.forEach((fl, f) =>
    fl.things.forEach((t) => {
      if (!KEEP_FAR.test(t.type)) return;
      const n = nodeAt(nav, f, t.x, t.y);
      if (n >= 0 && dist[n] < 0) {
        dist[n] = 0;
        q.push(n);
      }
    }),
  );
  for (let h = 0; h < q.length; h++) {
    const a = q[h];
    for (let e = nav.outStart[a]; e < nav.outStart[a + 1]; e++) {
      const b = nav.outTo[e];
      if (dist[b] >= 0) continue;
      dist[b] = dist[a] + 1;
      q.push(b);
    }
  }
  const bad = badCells(level, nav, 'campaign', false, true);
  const cands: (Cand & { d: number })[] = [];
  level.floors.forEach((fl, f) => {
    for (let y = 1; y < fl.height - 1; y++)
      for (let x = 1; x < fl.width - 1; x++) {
        const i = y * fl.width + x;
        if (bad[f][i] & MASK) continue;
        const node = nodeAt(nav, f, x + 0.5, y + 0.5);
        if (node < 0 || dist[node] < 8 || !clearOf(fl.things, x + 0.5, y + 0.5)) continue;
        cands.push({ floor: f, x, y, node, at: -1, off: -1, side: false, d: dist[node] });
      }
  });
  if (!cands.length) {
    notes.push('Power-ups left out: no open spot far enough from the starts.');
    return [];
  }
  const kinds: ThingType[] =
    o.mode === 'horde'
      ? ['power_damage', 'power_berserk', o.lasts === 'round' || o.lasts === 'game' ? 'power_speed' : 'power_invuln', 'power_speed']
      : ['power_damage', 'power_speed', 'power_berserk', ...(o.lasts === 'game' ? [] : (['power_invis'] as ThingType[])), ...(o.lasts === 'round' || o.lasts === 'game' ? [] : (['power_invuln'] as ThingType[]))];
  const picks: PlacedPower[] = [];
  for (let k = 0; k < want; k++) {
    let best: (typeof cands)[number] | null = null;
    let bestV = -Infinity;
    for (const c of cands) {
      const near = picks.reduce((m, p) => Math.min(m, p.floor === c.floor ? Math.hypot(p.x - c.x, p.y - c.y) : 30), 30);
      if (near < 10) continue;
      // Contested ground: well away from the starts (not the farthest corner), and from the other power-ups.
      const v = Math.min(c.d, 24) / 24 + near / 30 + rng.next() * 0.2;
      if (v > bestV) {
        bestV = v;
        best = c;
      }
    }
    if (!best) break;
    picks.push({ type: kinds[k % kinds.length], floor: best.floor, x: best.x, y: best.y, role: k % 2 ? 'utility' : 'offensive', why: 'spread over the arena', at: -1, off: -1 });
  }
  return picks;
}
