/**
 * The map generator's third step: what goes on the map, by the mode's rules. The start, keys and exit; enemies in
 * themed squads following a pacing curve (quiet start, fights that build, a climax near the exit); weapons that arrive
 * before the fights that need them; ammo and health from a budget worked out from the enemies; secrets behind walls
 * that look a little different; landmarks, lamps, staged scenes with a note to fill in; light pools at what matters.
 * Deathmatch, team and horde maps get their starts, entries and weapons by power instead.
 */
import type { Rng } from '../../music/rng';
import { decorationProps } from '../../assets/builtin';
import { getProp } from '../../assets/library';
import { placeThing, updateCells, wallSides } from '../ops';
import { ROOM_PRESETS, bodyReaches, solidRadius } from '../presets';
import { AMMO_PICKUP, DEFAULT_WEAPONS, WEAPON_AMMO, isFoe, packWeaponSettings } from '../rules';
import { bodyBlocked, byQuietPatch, foeHeadroom, foeRadius, foeSpotProblem, inSolidProp, seesPatchOn, START_NEAR } from './enemyCheck';
import { getPackWeapon } from '../../assets/weaponPacks';
import { chooseKinds, chooseSecretArm, REPEAT_GAP, spreadArms, weaponCategory, type MixLeanings } from './weaponMix';
import { EMPTY_CELL } from '../defaults';
import type { GameEvent } from '../story';
import { NEAR } from '../checkpointgen/analyse';
import {
  MAX_STEP_UP,
  type AmmoType,
  type Cell,
  type CellPos,
  type Difficulty,
  type EnemyId,
  type Floor,
  type Thing,
  type ThingType,
  type WeaponId,
} from '../types';
import { enemyDef } from '../../runtime/enemies';
import { leadFirst, type Arm, type Foe, type ThemeKit } from './catalog';
import { ENCOUNTERS, ROOM_ARCHETYPES, type EncounterId, type Personality, type Placement } from './archetypes';
import { plainWall, type Built } from './geometry';
import type { Plan } from './plan';
import { RULES, ammoShareFor, densityOf, enemyCapFor, healthRateFor, suppliesFor, thingBudget, type EnemyDensity, type GenMode } from './rules';
import type { BriefCharacter, BriefDocument } from './brief';
import { BODY_PROPS, type BriefTune } from './briefing';
import { writeNote, type NoteKind } from './notes';

export interface PopulateInput {
  plan: Plan;
  built: Built;
  /** GAMEPLAY: false: no notes or documents to read (absent: as always). */
  notes?: boolean;
  mode: GenMode;
  difficulty: Difficulty;
  complexity: number;
  size: keyof typeof RULES.sizes;
  /** The weapons that may be placed (already chosen: theme, the game's, or anything). */
  arms: Arm[];
  /** Weapons the player starts with (the game's settings). */
  startArms: string[];
  boss: boolean;
  monsters: boolean;
  /** Horde and deathmatch: also ready for the other (deathmatch starts on a horde map, horde entries on a deathmatch map). */
  hybrid?: boolean;
  rng: Rng;
  personality: Personality;
  /** A mission brief's tuning (absent: as always). */
  tune?: BriefTune | null;
  /** A mission brief's story to place: documents, people, the landmark's name, the boss's name. */
  story?: { documents: BriefDocument[]; characters: BriefCharacter[]; landmark?: string; bossName?: string } | null;
  /**
   * Campaign and co-op places: designed combat. The main route gets a rhythm of beats (quiet, skirmish, set piece,
   * rest, climax), the enemies are concentrated in the set pieces instead of sprinkled, encounters vary, and ambushes
   * are set off by different things (entering, taking a weapon, reading, opening a door, a key).
   */
  designed?: boolean;
  /** Campaign and co-op places: the walls' own stream (secret closets are walls too: the difficulty never moves them). */
  wallRng?: Rng;
  /** Campaign and co-op places: the place's name and what it is, for the notes written about it (notes.ts). */
  placeInfo?: { theme: string; where: string; noun: string } | null;
  /** LVL (owner spec 7, guidance): Straightforward campaign maps: a sign by the way on at the main route's junctions. */
  guide?: boolean;
  /** LVL (owner spec 7, guidance): a trail of small health vials along the way on (the Breadcrumbs option). */
  crumbs?: boolean;
  /** DENS (owner spec 2.C): how many enemies, apart from the difficulty (absent: Normal, the maps as always). Counts and groups only. */
  enemyDensity?: EnemyDensity;
  /** DENS (S6): where this mission sits in its campaign, 0 (the first) to 1 (the last); absent: a single map. */
  campaignStep?: number;
}

export interface Placed {
  floor: Floor;
  events: GameEvent[];
  /** Notes placed: thing id → its text (documents are made for them). */
  notes: { thing: string; title: string; text: string; brief?: BriefDocument; author?: string; date?: string }[];
  /** People placed from a brief: thing id → the character. */
  people: { thing: string; character: BriefCharacter }[];
  stats: {
    enemies: number;
    enemyHealth: number;
    ammoDamage: number;
    /** LVL: the smallest ammunition pickup's damage (one pickup is never a flood: it cannot be split). */
    ammoUnit?: number;
    health: number;
    secrets: number;
    keys: number;
    weapons: number;
    landmarks: number;
    scenes: number;
    lamps: number;
    /** Encounter intensity along the main path (for the scorer). */
    pacing: number[];
    /** Enemy types in the order they first appear. */
    order: string[];
    /** The encounter each area got. */
    encounters: { area: number; encounter: EncounterId }[];
    /** Designed combat: each main-route area's beat, in route order. */
    beats?: { area: number; beat: string }[];
    /** LVL: the quiet patches kept for checkpoints (centre cell and area), see `hushes`. */
    quiet?: { area: number; at: CellPos }[];
    /** DENS: the things budget of a denser map (Increased, Heavy: rules.ts thingBudget); absent: the size's usual one. */
    budget?: number;
    /** DENS (S2): why each enemy the safety pass moved had to move ('on stairs', 'inside a prop'…), in order. */
    moved?: string[];
    /** DENS (S2): enemies that failed a safety rule and had no free spot of their own area that passes: left where they were. */
    stuck?: number;
    /** LVX: small rewards put in dead ends and floors above that held nothing worth finding. */
    sideRewards?: number;
  };
  /** DENS (S7): the floors above the ground (built.upper) with what was put on them; absent: none, or UPSTAIRS off. */
  upper?: Floor[];
}

const N4: readonly [number, number][] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

let serial = 0;
const nid = () => `thg_gen${++serial}`;

/**
 * DENS (S2): the safety pass over every placed enemy (see the enemies section's end). Off only for tests and probes
 * that compare with the placement before it.
 */
export const PLACE_SAFETY = { on: true };
/** DNS-4: what keeps an enemy where it is when nowhere in reach is better (enemyCheck.ts foeSpotProblem's words, and the quiet patches'). */
const SOFT_FOE_PROBLEMS = ['too close to another enemy', 'by the start', 'by a quiet patch'];
/**
 * DENS (S7): enemies and supplies on the floors above (storeys.ts). On (2026-12-08, once the map check covered the
 * floors above and VQA found every thing up there reachable, no keys, maps without storeys unchanged). SFM_UPSTAIRS=0
 * turns it off for a whole run (tests and probes); a test may set it. A map without storeys never gets that far.
 */
export const UPSTAIRS = { on: !(typeof process !== 'undefined' && process.env?.SFM_UPSTAIRS === '0') };
/**
 * WPN (owner spec, 2026-12-09): weapons on campaign and co-op maps by the map's rooms, fights and progress (the weapons
 * section). SFM_WEAPONS=0 turns it off for a whole run (the placement before it); a test may set it. Deathmatch, team
 * and horde maps never use it.
 */
export const WEAPONS_V2 = { on: !(typeof process !== 'undefined' && process.env?.SFM_WEAPONS === '0') };
/**
 * WPN: the weapon pickups a campaign or co-op map aims for (its secret's and its floor above's counted in), by how many
 * areas it has (`from` … `to`): the fewest and the most. Where a map lands between them follows its rooms, its fights,
 * the enemy density, the difficulty (`WEAPON_LEAN`) and how big its rooms are. Targets, not hard limits.
 */
const WEAPON_BANDS = [
  { from: 1, to: 5, least: 3, most: 5 },
  { from: 6, to: 12, least: 5, most: 9 },
  { from: 13, to: 24, least: 9, most: 14 },
  { from: 25, to: 60, least: 13, most: 20 },
];
/**
 * WPV (owner, 2026-12-09: "make it spawn and generate more weapons … but keep it balanced"): the bands above are about a
 * quarter more than these, the bands before. Each pickup over what these would give brings a health pack in its room
 * (and a vial with Breadcrumbs on), so health keeps pace with the ammunition the extra weapons carry.
 */
const WEAPON_BANDS_BEFORE = [
  { from: 1, to: 5, least: 2, most: 4 },
  { from: 6, to: 12, least: 4, most: 7 },
  { from: 13, to: 24, least: 7, most: 11 },
  { from: 25, to: 60, least: 10, most: 16 },
];
const WEAPON_LEAN: Record<Difficulty, number> = { easy: 0.3, medium: 0, hard: -0.15, insane: -0.3 };

/** The pacing curve's height at t (0 start … 1 exit). */
export function pacingAt(t: number): number {
  const pts = RULES.pacing;
  for (let i = 1; i < pts.length; i++)
    if (t <= pts[i][0]) {
      const [x0, y0] = pts[i - 1];
      const [x1, y1] = pts[i];
      return y0 + ((y1 - y0) * (t - x0)) / Math.max(1e-6, x1 - x0);
    }
  return pts[pts.length - 1][1];
}

/** How much damage one round of a weapon's ammunition does (pellets counted for shotguns). */
function roundDamage(id: string): number {
  const p = getPackWeapon(id);
  const ws = p ? packWeaponSettings(p) : DEFAULT_WEAPONS[id as WeaponId];
  if (!ws) return 15;
  const base = p ? p.base : id;
  const pellets = p?.stats.pellets ?? (base === 'shotgun' ? 7 : base === 'double' ? 14 : 1);
  return ws.damage * pellets;
}

export function populate(i: PopulateInput): Placed {
  serial = 0;
  const { plan, built, rng } = i;
  let f = built.floor;
  const W = f.width;
  const versus = i.mode === 'deathmatch' || i.mode === 'team' || i.mode === 'horde';
  /** THEMEV: deathmatch and team maps (their monsters keep the roster they had). */
  const arena = i.mode === 'deathmatch' || i.mode === 'team';
  const coop = i.mode === 'coop';
  const events: GameEvent[] = [];
  const notes: Placed['notes'] = [];
  const people: Placed['people'] = [];
  const tune = i.tune ?? null;
  const allowed = new Set(tune?.foes ?? []);
  // DESC: a description's enemy wishes: the ones left out never come; the ones asked for come instead (any theme's).
  const avoid = new Set(tune?.avoid ?? []);
  const preferIds = new Set((tune?.prefer ?? []).map((x) => x.id));
  const wished = (list: readonly Foe[], kitFoes: readonly Foe[]): Foe[] => {
    if (!avoid.size && !preferIds.size) return [...list];
    const ok = (x: Foe) => !avoid.has(x.id) && !avoid.has(x.type.replace(/^enemy_/, ''));
    const fromKit = kitFoes.filter((x) => preferIds.has(x.id) && ok(x));
    const preferred = fromKit.length ? fromKit : (tune?.prefer ?? []).filter(ok);
    if (preferred.length) return preferred;
    const kept = list.filter(ok);
    if (kept.length) return kept;
    const kitOk = kitFoes.filter(ok);
    return kitOk.length ? kitOk : [...list];
  };
  // An intact place has no dead yet: room furniture that shows death (a morgue's body bags) stays out too.
  if (tune?.noBodies) f = { ...f, things: f.things.filter((t) => !/body|corpse|bones|blood|skull/.test(String(t.props.art ?? ''))) };
  const stats: Placed['stats'] = {
    enemies: 0,
    enemyHealth: 0,
    ammoDamage: 0,
    health: 0,
    secrets: 0,
    keys: 0,
    weapons: 0,
    landmarks: 0,
    scenes: 0,
    lamps: 0,
    pacing: [],
    order: [],
    encounters: [],
  };
  const half = plan.mirrored ? Math.floor(W / 2) : W;

  const cell = (x: number, y: number) => f.cells[y * W + x];
  // Grids kept up to date as things go down (scanning every thing for every cell is far too slow on Huge maps).
  const H = f.height;
  const occ = new Uint8Array(W * H);
  /** LVL: the quiet patches' cells (see `hushes`): nothing is put on them. */
  const hushGrid = new Uint8Array(W * H);
  const solidGrid = new Uint8Array(W * H);
  const doorGrid = new Uint8Array(W * H);
  const mark = (t: Thing) => {
    const tx = Math.floor(t.x);
    const ty = Math.floor(t.y);
    if (tx >= 0 && ty >= 0 && tx < W && ty < H) occ[ty * W + tx] = 1;
    const r = solidRadius(t);
    if (r <= 0) return;
    const R = Math.ceil(r + 0.3);
    for (let y = ty - R; y <= ty + R; y++)
      for (let x = tx - R; x <= tx + R; x++)
        if (x >= 0 && y >= 0 && x < W && y < H && Math.hypot(t.x - (x + 0.5), t.y - (y + 0.5)) < r + 0.3) solidGrid[y * W + x] = 1;
  };
  f.things.forEach(mark);
  for (const o of built.openings)
    for (let y = o.at.y - 1; y <= o.at.y + 1; y++)
      for (let x = o.at.x - 1; x <= o.at.x + 1; x++) if (x >= 0 && y >= 0 && x < W && y < H) doorGrid[y * W + x] = 1;
  const thingAt = (x: number, y: number) => occ[y * W + x] === 1;
  const nearSolid = (x: number, y: number) => solidGrid[y * W + x] === 1;
  const nearOpening = (x: number, y: number) => doorGrid[y * W + x] === 1;
  const plain = (c: Cell | undefined) =>
    !!c && c.kind === 'floor' && !c.door && !c.window && !c.water && !c.lift && c.stairs === undefined && !c.secret && (!c.hazard || c.hazard === 'none');

  /** Free cells of an area: dry plain floor with nothing on it or in the way, away from doorways. */
  const spots = (area: number, o: { lane?: boolean; edge?: boolean } = {}): CellPos[] => {
    const a = plan.areas[area];
    const out: CellPos[] = [];
    for (let y = a.rect.y; y < a.rect.y + a.rect.h; y++)
      for (let x = a.rect.x; x < Math.min(half, a.rect.x + a.rect.w); x++) {
        const k = y * W + x;
        if (built.owner[k] !== area || !plain(cell(x, y)) || thingAt(x, y) || nearSolid(x, y) || nearOpening(x, y) || hushGrid[k]) continue;
        if (!o.lane && built.lane[k]) continue;
        if (o.edge && !N4.some(([dx, dy]) => cell(x + dx, y + dy)?.kind === 'wall')) continue;
        out.push({ x, y });
      }
    return out;
  };
  /** A clear line of sight between two cells (walls and closed doors block it). */
  const sees = (a: CellPos, b: CellPos) => {
    const n = Math.max(Math.abs(b.x - a.x), Math.abs(b.y - a.y));
    for (let k = 1; k < n; k++) {
      const c = cell(Math.round(a.x + ((b.x - a.x) * k) / n), Math.round(a.y + ((b.y - a.y) * k) / n));
      if (!c || c.kind !== 'floor' || c.door) return false;
    }
    return true;
  };
  /** Where the dominant positions are (power items, high ground): starts keep out of their sight. */
  const danger: CellPos[] = [];
  const centreOf = (area: number) => {
    const r = plan.areas[area].rect;
    return { x: r.x + r.w / 2, y: r.y + r.h / 2 };
  };
  const byDist = (ps: CellPos[], to: { x: number; y: number }, far = false) =>
    [...ps].sort((p, q) => (far ? -1 : 1) * (Math.hypot(p.x - to.x, p.y - to.y) - Math.hypot(q.x - to.x, q.y - to.y)) || p.y - q.y || p.x - q.x);
  const entryOf = (area: number): CellPos => {
    const o = built.openings.find((op) => op.area === area) ?? built.openings.find((op) => plan.links[op.link]?.a === area || plan.links[op.link]?.b === area);
    return o?.at ?? { x: Math.round(centreOf(area).x), y: Math.round(centreOf(area).y) };
  };
  const face = (from: CellPos, to: { x: number; y: number }) => {
    const a = (Math.atan2(to.y - from.y, to.x - from.x) * 180) / Math.PI;
    return (((Math.round(a / 45) * 45) % 360) + 360) % 360;
  };
  // LVL (owner spec 5.2, DQA-16): the cells round what must be reached (keys, the exit, switches, weapons, the start);
  // no solid decoration goes down on them later, so nothing can be walled in by props.
  const keep = new Uint8Array(W * H);
  const protect = (p: CellPos) => {
    for (let y = p.y - 1; y <= p.y + 1; y++) for (let x = p.x - 1; x <= p.x + 1; x++) if (x >= 0 && y >= 0 && x < W && y < H) keep[y * W + x] = 1;
  };
  const put = (type: string, p: CellPos, angle = 0, props: Thing['props'] = {}, id = nid()): string | null => {
    if (thingAt(p.x, p.y) || hushGrid[p.y * W + p.x]) return null;
    const before = f.things.length;
    f = placeThing(f, type as Exclude<ThingType, 'player_start'>, p, angle, id, props);
    if (f.things.length <= before) return null;
    mark(f.things[f.things.length - 1]);
    if (/^(key_|exit$|switch$|weapon_)/.test(type)) protect(p);
    return id;
  };
  /**
   * The cells of an area a player can walk to from its way in past the props already standing (walls, solid props
   * and windows stop it): a key or the exit goes only there, never into a corner closed off by furniture.
   */
  const walkIn = (area: number): Set<number> => {
    const from = entryOf(area);
    const seen = new Set<number>([from.y * W + from.x]);
    const q = [from];
    while (q.length) {
      const p = q.pop()!;
      for (const [dx, dy] of N4) {
        const x = p.x + dx;
        const y = p.y + dy;
        if (x < 0 || y < 0 || x >= W || y >= H) continue;
        const k = y * W + x;
        const c = f.cells[k];
        if (seen.has(k) || built.owner[k] !== area || !c || c.kind !== 'floor' || c.window || solidGrid[k]) continue;
        seen.add(k);
        q.push({ x, y });
      }
    }
    return seen;
  };
  // LVL (owner spec 5.2): the protected ways. No solid decoration reaches into a doorway (or a secret door, once
  // carved), a main-route lane, a stair or a lift; a later pass cannot block the route by dressing it.
  const guarded = (x: number, y: number) => {
    const k = y * W + x;
    const c = f.cells[k];
    return doorGrid[k] === 1 || built.lane[k] === 1 || (!!c && (c.stairs !== undefined || !!c.lift || !!c.door));
  };
  const deco = (art: string, p: CellPos, angle = 0) => {
    const r = solidRadius({ type: 'decoration', props: decorationProps(art) });
    if (r > 0 && keep[p.y * W + p.x]) return null;
    if (r > 0)
      for (let y = p.y - Math.ceil(r); y <= p.y + Math.ceil(r); y++)
        for (let x = p.x - Math.ceil(r); x <= p.x + Math.ceil(r); x++)
          if (
            x >= 0 &&
            y >= 0 &&
            x < W &&
            y < H &&
            (x !== p.x || y !== p.y ? bodyReaches(p.x + 0.5, p.y + 0.5, r, { x, y }) : true) &&
            (guarded(x, y) || keep[y * W + x])
          )
            return null;
    const prop = getProp(art);
    if (prop?.mount === 'wall') {
      const sides = wallSides(f, p);
      if (!sides.length) return null;
      angle = sides[0];
    }
    return put('decoration', p, angle, decorationProps(art));
  };
  /** Brighten the cells round a spot (a pool of light at what matters). */
  const pool = (p: CellPos, r = 2, add: number = RULES.light.pool) => {
    const idx: number[] = [];
    for (let y = p.y - r; y <= p.y + r; y++)
      for (let x = p.x - r; x <= p.x + r; x++) if (x >= 0 && y >= 0 && x < W && y < f.height && Math.hypot(x - p.x, y - p.y) <= r + 0.2) idx.push(y * W + x);
    f = updateCells(f, idx, (c) => (c.kind === 'floor' ? { ...c, light: Math.min(100, c.light + add) } : c));
  };

  const areas = plan.areas;
  const maxDepth = Math.max(1, ...areas.map((a) => a.depth));
  const mainOrder = areas.filter((a) => a.main).sort((a, b) => a.depth - b.depth || a.id - b.id);
  const startArea = plan.start;
  const kitOf = (area: number): ThemeKit => built.zoneLooks[built.lookOf[area]].kit;

  // ---------------------------------------------------------------- the start
  const startSpots = byDist(spots(startArea, { lane: true }), plan.mirrored ? { x: W / 2 - 1, y: centreOf(startArea).y } : centreOf(startArea));
  const start = startSpots[0] ?? { x: Math.floor(centreOf(startArea).x), y: Math.floor(centreOf(startArea).y) };
  protect(start);
  const firstOut = built.openings.find((o) => plan.links[o.link] && (plan.links[o.link].a === startArea || plan.links[o.link].b === startArea));
  // Facing the way on: the first doorway out, else (open ground has none) the next area, else the middle of the map.
  // Not straight at a wall close by: then the way with the longest clear view, the nearest to it first.
  const startFacing = () => {
    const link = plan.links.find((l) => l.a === startArea || l.b === startArea);
    const want = firstOut ? face(start, firstOut.at) : face(start, link ? centreOf(link.a === startArea ? link.b : link.a) : { x: W / 2, y: H / 2 });
    const clear = (deg: number) => {
      const a = (deg * Math.PI) / 180;
      let d = 0;
      for (; d < 12; d += 0.25) {
        const c = f.cells[Math.floor(start.y + 0.5 + Math.sin(a) * d) * W + Math.floor(start.x + 0.5 + Math.cos(a) * d)];
        if (!c || c.kind !== 'floor') break;
      }
      return d;
    };
    if (clear(want) >= 3) return want;
    const turn = (deg: number) => Math.min(Math.abs(deg - want), 360 - Math.abs(deg - want));
    return [0, 45, 90, 135, 180, 225, 270, 315].map((deg) => ({ deg, d: clear(deg) })).sort((a, b) => b.d - a.d || turn(a.deg) - turn(b.deg))[0].deg;
  };
  f = {
    ...f,
    things: [...f.things, { id: 'thg_start', type: 'player_start', x: start.x + 0.5, y: start.y + 0.5, angle: startFacing(), props: {} }],
  };
  occ[start.y * W + start.x] = 1;
  pool(start, 2, 8);
  if (coop)
    for (const p of byDist(spots(startArea, { lane: true }), start).slice(1, 1 + RULES.coop.starts)) put('start_coop', p, face(p, firstOut?.at ?? start));

  // ---------------------------------------------------------------- enemies
  // DENS: the density's cap (Increased and Heavy allow more); the never-near-empty floors below follow the size's own cap.
  const dens = densityOf(i.enemyDensity);
  const baseCap = enemyCapFor(i.size, i.mode);
  const enemyCap = enemyCapFor(i.size, i.mode, i.enemyDensity);
  if (enemyCap !== baseCap) stats.budget = thingBudget(i.size, i.mode, i.enemyDensity);
  const gentle = !versus && i.difficulty === 'easy';
  const foesFor = (area: number, step: number) => {
    const kit = kitOf(area);
    const a = areas[area];
    const room = a.kind === 'room' ? built.looks[area].ceilingHeight : a.kind === 'cave' ? 10 : 40;
    // Introduce, then combine: early areas use one or two types, later ones more.
    // A brief's enemy list: only those (when any of them fits here).
    const listed = allowed.size ? kit.foes.filter((x) => allowed.has(x.id) || allowed.has(x.type)) : [];
    const foes = wished(listed.length ? listed : kit.foes, kit.foes);
    const fits = foes.filter((x) => x.height + 1 <= room);
    let pool2 = fits.length ? fits : foes.filter((x) => x.height <= 7);
    // Easy: no big hitters at all, and no heavy enemies in the first fights (the two weakest when a theme has nothing gentler).
    if (gentle) {
      const early = step < RULES.easyFoes.gentleUntil;
      const ok = pool2.filter((x) => x.damage <= (early ? RULES.easyFoes.gentleDamage : RULES.easyFoes.damage) && (!early || x.tier !== 'heavy'));
      pool2 = ok.length >= 2 ? ok : [...pool2].sort((p, q) => p.damage - q.damage || p.health - q.health || p.id.localeCompare(q.id)).slice(0, 2);
    }
    // THEMEV (owner, 2026-12-11: more variety, relevant to the theme): up to seven kinds by the end (it was five), and
    // the theme's own creatures lead (a sci-fi map's aliens first, then about two of every three kinds). Deathmatch and
    // team maps' monsters stay as they were (their maps are kept the same).
    const n = Math.max(1, Math.min(pool2.length, arena ? 1 + Math.floor(step * 4) : 2 + Math.floor(step * 5)));
    const sorted = [...pool2].sort((p, q) => (hash(p.id + rngTag) % 997) - (hash(q.id + rngTag) % 997));
    const shuffled = arena ? sorted : leadFirst(sorted, kit.theme.creatures.lead);
    return shuffled.slice(0, Math.max(n, 2));
  };
  const rngTag = String(rng.u32());
  /** THEMEV: how many of each kind the map's squads have so far. */
  const usedKinds = new Map<string, number>();
  const pick = (list: Foe[], tier: string, lead?: readonly string[]): Foe | null => {
    const want =
      tier === 'ranged'
        ? list.filter((x) => x.ranged)
        : tier === 'tough'
          ? list.filter((x) => x.tier === 'tough' || x.tier === 'heavy')
          : list.filter((x) => x.tier === 'common');
    const from = want.length ? want : list;
    if (!from.length) return null;
    if (arena) return rng.pick(from);
    // THEMEV (owner, 2026-12-11): more variety: a kind the map has used less is likelier (one used three times is a
    // quarter as likely as a new one), and the theme's own creatures (a sci-fi map's aliens) twice as likely as the rest.
    const isLead = (x: Foe) => !!lead?.length && !!x.group && lead.includes(x.group);
    const leads = from.some(isLead) && from.some((x) => !isLead(x));
    const foe = rng.weighted(
      from,
      from.map((x) => (leads && isLead(x) ? 2 : 1) / (1 + (usedKinds.get(x.id) ?? 0))),
    );
    usedKinds.set(foe.id, (usedKinds.get(foe.id) ?? 0) + 1);
    return foe;
  };
  /** Does an area have what an encounter needs (a big floor, high ground, a long shape)? */
  const fitsNeeds = (id: EncounterId, a: (typeof areas)[number], high: boolean) => {
    const need = ENCOUNTERS[id].needs;
    const w = a.rect.w - 2;
    const h = a.rect.h - 2;
    if (need === 'big') return a.kind !== 'room' || (w >= 8 && h >= 8);
    if (need === 'high') return high;
    if (need === 'long') return a.kind === 'cave' || Math.max(w, h) >= 1.8 * Math.min(w, h);
    return true;
  };
  const encounterFor = (a: (typeof areas)[number], high: boolean): EncounterId => {
    if (a.role === 'key') return i.complexity >= 2 ? 'ambush' : 'surprise';
    if (a.role === 'boss') return 'boss';
    if (a.role === 'side' && !versus && rng.chance(0.4)) return 'secret';
    const arch = a.archetype ? ROOM_ARCHETYPES[a.archetype] : undefined;
    const base: EncounterId[] = arch?.encounters.length ? [...arch.encounters] : ['surprise', 'open', 'crossfire'];
    const options = base.filter((id) => id !== 'boss' && fitsNeeds(id, a, high));
    if (!options.length) return 'surprise';
    return rng.weighted(
      options,
      options.map((id) => Math.max(0.1, ENCOUNTERS[id].weight) * (i.personality.encounters[id] ?? 1) * (tune?.encounters[id] ?? 1)),
    );
  };
  /**
   * Up to n spots from cands, in loose groups as people would stand (not an even spread): most join someone already
   * there, a cell or three away; now and then one starts a new group elsewhere. Never two on top of each other.
   */
  const sample = (cands: CellPos[], n: number, taken: CellPos[] = []): CellPos[] => {
    const left = [...cands];
    const out: CellPos[] = [];
    const gap = (q: CellPos) => {
      const all = [...taken, ...out];
      return all.length ? Math.min(...all.map((r) => Math.hypot(r.x - q.x, r.y - q.y))) : Infinity;
    };
    while (out.length < n && left.length) {
      const d = left.map(gap);
      const near = d.map((v, j) => (v >= 1.4 && v <= 3.6 ? j : -1)).filter((j) => j >= 0);
      const apart = d.map((v, j) => (v >= 2.5 ? j : -1)).filter((j) => j >= 0);
      const roomy = d.map((v, j) => (v >= 1.4 ? j : -1)).filter((j) => j >= 0);
      const from = out.length && near.length && rng.chance(0.65) ? near : apart.length ? apart : roomy.length ? roomy : d.map((_, j) => j);
      out.push(left.splice(from[rng.int(0, from.length - 1)], 1)[0]);
    }
    return out;
  };
  /** Where an encounter's squad stands, by its placement rule. */
  const squadSpots = (placement: Placement, a: (typeof areas)[number], free: CellPos[], n: number, high: CellPos[]): CellPos[] => {
    const entry = entryOf(a.id);
    const c = centreOf(a.id);
    const away = free.filter((p) => Math.hypot(p.x - entry.x, p.y - entry.y) > 3 && Math.hypot(p.x - start.x, p.y - start.y) > 6);
    const pool4 = away.length >= n ? away : free.filter((p) => Math.hypot(p.x - start.x, p.y - start.y) > 6);
    const farHalf = byDist(pool4, entry, true).slice(0, Math.max(n, Math.ceil(pool4.length * 0.55)));
    // Which side of the line from the way in through the middle a spot is on.
    const side = (p: CellPos) => Math.sign((c.x - entry.x) * (p.y - entry.y) - (c.y - entry.y) * (p.x - entry.x));
    switch (placement) {
      case 'spread':
      case 'hidden':
        return sample(pool4, n);
      case 'flanks': {
        const l = farHalf.filter((p) => side(p) < 0);
        const r = farHalf.filter((p) => side(p) > 0);
        const a1 = sample(l, Math.ceil(n / 2));
        const b1 = sample(r, n - a1.length, a1);
        return [...a1, ...b1].length >= n
          ? [...a1, ...b1]
          : [
              ...a1,
              ...b1,
              ...sample(
                farHalf.filter((p) => ![...a1, ...b1].includes(p)),
                n - a1.length - b1.length,
                [...a1, ...b1],
              ),
            ];
      }
      case 'high': {
        const up = high.filter((p) => !thingAt(p.x, p.y));
        const top = sample(up, Math.min(up.length, Math.ceil(n * 0.6)));
        return [...top, ...sample(farHalf, n - top.length, top)];
      }
      case 'line': {
        // Down the length of the space, from the far end towards the way in.
        const dx = c.x - entry.x;
        const dy = c.y - entry.y;
        const len = Math.hypot(dx, dy) || 1;
        const onLine = pool4.filter((p) => Math.abs((p.x - entry.x) * dy - (p.y - entry.y) * dx) / len <= 1.6);
        const ordered = byDist(onLine.length >= n ? onLine : pool4, entry, true);
        const out: CellPos[] = [];
        for (const p of ordered) if (out.length < n && out.every((q) => Math.hypot(q.x - p.x, q.y - p.y) >= 2.5)) out.push(p);
        return out.length >= n ? out : [...out, ...sample(farHalf, n - out.length, out)];
      }
      case 'centre':
        return sample(byDist(pool4, c).slice(0, Math.max(n * 3, 6)), n);
      case 'doors': {
        // Coming in through the other ways in: near each doorway but the one the player uses.
        const doors = built.openings.filter((o) => o.area === a.id && (o.at.x !== entry.x || o.at.y !== entry.y)).map((o) => o.at);
        if (!doors.length) return sample(farHalf, n);
        const out: CellPos[] = [];
        for (let k = 0; out.length < n && k < n * 2; k++) {
          const d = doors[k % doors.length];
          const near = byDist(
            pool4.filter((p) => !out.includes(p)),
            d,
          ).slice(0, 4);
          if (near.length) out.push(near[0]);
        }
        return out;
      }
      case 'far':
      default:
        return sample(farHalf, n);
    }
  };
  const placeFoe = (foe: Foe, p: CellPos, area: number, props: Thing['props'] = {}) => {
    const c = cell(p.x, p.y);
    if (c.ceiling !== 'sky' && c.ceilingHeight - c.floorHeight < foe.height + 0.5) return null;
    const look = entryOf(area);
    const id = put(foe.type, p, face(p, look), props);
    if (id) {
      stats.enemies++;
      stats.enemyHealth += foe.health;
      if (!stats.order.includes(foe.id)) stats.order.push(foe.id);
    }
    return id;
  };
  const enemiesWanted = !versus || (i.monsters && i.mode !== 'horde');
  const areaHealth = new Map<number, number>();
  const areaCount = new Map<number, number>();
  const ambushes: { area: number; ids: string[]; enc?: EncounterId }[] = [];
  // Quiet rooms: some of the rooms on the way hold nobody (a breath between fights, a place that is just a place). Side
  // rooms keep their guards: what they hold is a reward.
  const quietPool = areas.filter((a) => a.id !== startArea && a.role === 'path' && !plan.keys.some((k) => k.area === a.id));
  const quiet = new Set(
    [...quietPool]
      .sort((p, q) => (hash(`${p.id}q${rngTag}`) % 997) - (hash(`${q.id}q${rngTag}`) % 997))
      .slice(0, quietPool.length >= 2 ? Math.max(1, Math.round(quietPool.length * (tune?.quiet ?? 0.25))) : 0)
      .map((a) => a.id),
  );
  // Designed combat (campaign and co-op places): a rhythm of beats along the main route, the enemies concentrated.
  const designed = !!i.designed && !versus;
  const brng = rng.fork('beats');
  type Beat = 'calm' | 'rest' | 'skirmish' | 'set' | 'climax' | 'guard';
  const beats = new Map<number, Beat>();
  const planned = new Map<number, number>();
  const usedEnc = new Map<EncounterId, number>();
  /** Hidden squads (an ambush, a holdout, waves) in rooms with no key: what sets them off varies (see the cues below). */
  let freeHidden = 0;
  const BEAT_WEIGHT: Record<Beat, number> = { calm: 0, rest: 0, skirmish: 0.55, guard: 0.45, set: 1, climax: 1 };
  if (designed && enemiesWanted) {
    const RHYTHMS: Beat[][] = [
      ['calm', 'skirmish', 'calm', 'set', 'rest', 'calm', 'set', 'rest', 'climax'],
      ['skirmish', 'calm', 'set', 'rest', 'calm', 'skirmish', 'rest', 'set', 'climax'],
      ['calm', 'calm', 'skirmish', 'rest', 'set', 'calm', 'set', 'rest', 'climax'],
      ['calm', 'set', 'rest', 'calm', 'skirmish', 'calm', 'set', 'rest', 'climax'],
      ['calm', 'skirmish', 'calm', 'set', 'rest', 'set', 'calm', 'rest', 'climax'],
    ];
    const rhythm = brng.pick(RHYTHMS);
    const route = mainOrder.filter((a) => a.id !== startArea);
    route.forEach((a, k) => {
      const t = route.length > 1 ? k / (route.length - 1) : 1;
      let b = rhythm[Math.min(rhythm.length - 1, Math.round(t * (rhythm.length - 1)))];
      if (a.role === 'exit' || a.role === 'boss') b = 'climax';
      // A key's room is never empty: its key is guarded (or the taking of it sets something off).
      else if (plan.keys.some((x) => x.area === a.id) && (b === 'calm' || b === 'rest')) b = 'skirmish';
      // A brief's mood: a calm one turns some skirmishes quiet, an action one some quiet rooms into skirmishes.
      else if (tune && b === 'skirmish' && brng.chance(Math.max(0, tune.quiet - 0.25))) b = 'calm';
      else if (tune && b === 'calm' && brng.chance(Math.max(0, (0.25 - tune.quiet) * 2))) b = 'skirmish';
      beats.set(a.id, b);
    });
    // The first fight comes early: a short route (four or five rooms) can land the rhythm's quiet start on most of it.
    const fight = (b: Beat | undefined) => b === 'skirmish' || b === 'set' || b === 'guard';
    const early = route.filter((_, k) => route.length <= 1 || k / (route.length - 1) <= 0.4);
    // (The last of the early rooms, so the first stays a quiet arrival.)
    if (route.length >= 4 && !early.some((a) => fight(beats.get(a.id)))) {
      const a = [...early].reverse().find((x) => x.role !== 'exit' && x.role !== 'boss');
      if (a) beats.set(a.id, 'skirmish');
    }
    // And a breather: a route with no quiet room gets one after its first fight (never a key's room, the exit or the boss).
    const calmOf = (b: Beat | undefined) => b === 'calm' || b === 'rest';
    if (route.length >= 3 && !route.some((a) => calmOf(beats.get(a.id)))) {
      const first = route.findIndex((a) => fight(beats.get(a.id)));
      const free = (x: (typeof route)[number]) => x.role !== 'exit' && x.role !== 'boss' && !plan.keys.some((k) => k.area === x.id);
      // (Else the first fight itself goes quiet, when the route has other fights.)
      const a = route.slice(first + 1).find(free) ?? (route.filter((x) => fight(beats.get(x.id))).length > 1 && free(route[first]) ? route[first] : undefined);
      if (a) beats.set(a.id, a === route[first] ? 'calm' : 'rest');
    }
    // Rooms off the route: some hold a guard and a reward, the others are quiet (exploring, not fighting).
    for (const a of areas) if (!a.main && a.id !== startArea) beats.set(a.id, plan.keys.some((x) => x.area === a.id) || brng.chance(0.35) ? 'guard' : 'calm');
    // How many in all: about what the density would give, never a near-empty map, never over the cap.
    const density0 = RULES.density[i.difficulty] * (coop ? RULES.coop.enemies : 1) * i.personality.enemies * (tune?.enemies ?? 1) * dens.count;
    const open = new Map(areas.map((a) => [a.id, a.id === startArea ? 0 : spots(a.id, { lane: true }).length]));
    const old = [...open.values()].reduce((s2, n) => s2 + (density0 * n * 0.5) / 100, 0);
    const floor0 = baseCap * 0.4 * (RULES.density[i.difficulty] / RULES.density.medium) * (tune?.enemies ?? 1) * dens.count;
    const total = Math.round(Math.min(enemyCap, Math.max(old, floor0)));
    const ws = areas.map((a) => (beats.has(a.id) ? BEAT_WEIGHT[beats.get(a.id)!] * Math.sqrt(open.get(a.id) ?? 0) : 0));
    const sum = ws.reduce((s2, w) => s2 + w, 0) || 1;
    for (const a of areas) {
      const b = beats.get(a.id);
      if (!b || !BEAT_WEIGHT[b]) continue;
      const few = (tune?.enemies ?? 1) < 0.8;
      const least = b === 'set' || b === 'climax' ? (few ? 2 : 3) : b === 'guard' || few ? 1 : 2;
      // The climax is the biggest fight, not most of the map's: at most about a fifth of the enemies.
      const share = Math.round((total * ws[a.id]) / sum);
      planned.set(a.id, Math.min(Math.floor((open.get(a.id) ?? 0) / 3), Math.max(least, b === 'climax' ? Math.min(share, Math.round(total * 0.2)) : share)));
    }
    // LVL (DQA-28): a Straightforward way on is short (the goals close together), so its fights alone can leave the map
    // near empty: the rest go to rooms off it, a guard and its reward each (quiet rooms on the way on stay quiet). Only
    // up to near the floor (never-near-empty), not the whole total: the supplies follow the enemies, and a big top-up
    // on Medium alone would leave Easy's supplies (already at their spacing limit) short of their lead.
    if (i.guide) {
      const room = (a: (typeof areas)[number]) => Math.floor((open.get(a.id) ?? 0) / 3) - (planned.get(a.id) ?? 0);
      // (Easy too: fewer in each fight, but never a near-empty map, so its floor here is Medium's.)
      const floorAll = baseCap * 0.4 * Math.max(1, RULES.density[i.difficulty] / RULES.density.medium) * (tune?.enemies ?? 1) * dens.count;
      let short = Math.round(Math.min(enemyCap, floorAll) * 0.8) - [...planned.values()].reduce((s2, n) => s2 + n, 0);
      for (const a of areas.filter((x) => !x.main && x.id !== startArea && beats.get(x.id) === 'calm' && room(x) >= 1)) {
        if (short <= 0) break;
        beats.set(a.id, 'guard');
        const n = Math.min(room(a), Math.max(1, Math.min(3, short)));
        planned.set(a.id, n);
        short -= n;
      }
    }
    // The quiet rooms are the calm and rest beats (people, notes and scenes look for them).
    quiet.clear();
    for (const [id, b] of beats) if (b === 'calm' || b === 'rest') quiet.add(id);
    stats.beats = mainOrder.map((a) => ({ area: a.id, beat: a.id === startArea ? 'start' : (beats.get(a.id) ?? 'calm') }));
  }
  /** Designed combat: the encounter for a beat, varied (one already used is less likely), suited to the room. */
  const designedEncounter = (a: (typeof areas)[number], high: boolean, beat: Beat): EncounterId => {
    if (a.role === 'boss') return 'boss';
    if (beat === 'guard') return 'secret';
    const arch = a.archetype ? ROOM_ARCHETYPES[a.archetype] : undefined;
    const pool3: EncounterId[] =
      beat === 'skirmish'
        ? ['surprise', 'pressure', 'crossfire', 'elevated', 'ambush']
        : ['open', 'waves', 'holdout', 'elevated', 'ambush', 'crossfire', 'pressure'];
    // (No holdout where a quiet patch is: its cue is the middle of the room.)
    const options = pool3.filter((id) => fitsNeeds(id, a, high) && !(id === 'holdout' && hushes.some((h) => h.area === a.id)));
    if (!options.length) return 'surprise';
    const keyRoom = plan.keys.some((x) => x.area === a.id);
    // LVL: a short way on has few fights, and a key's room sets its squad off by the key: until one room with no key
    // has a hidden squad, they are likelier, so the map has something else that sets a fight off (a door, a note, a
    // weapon, the middle of a room, a leader falling).
    const hidden = (id: EncounterId) => id === 'ambush' || id === 'holdout' || id === 'waves';
    return brng.weighted(
      options,
      options.map(
        (id) =>
          Math.max(0.1, ENCOUNTERS[id].weight) *
          (arch?.encounters.includes(id) ? 2 : 1) *
          (keyRoom && id === 'ambush' ? 1.5 : 1) *
          (i.personality.encounters[id] ?? 1) *
          (tune?.encounters[id] ?? 1) *
          Math.pow(0.3, usedEnc.get(id) ?? 0) *
          (!keyRoom && !freeHidden && hidden(id) ? 3 : 1),
      ),
    );
  };
  // LVL (CKGEN, DQA-29, DQA-30; checkpoint spec: Normal's count on every map, and a safe spot before any boss): quiet
  // patches on the main way where a checkpoint can go, as many as Normal's least for the size (the one before a boss
  // arena first), spread along the way. Each on the line the player walks through a main room (way in to way on),
  // not cramped (three of four cells beside it open), no doorway in its 3 by 3 and no water, hazard, lift or teleporter
  // by it, out of the boss's sight, well clear of the start and the exit, 14 or more steps from the next; no thing
  // goes on its 3 by 3, no foe near it or in sight of it, no hidden squad or trigger area over it. Campaign and
  // co-op, always (not only with checkpoints on), so a map code gives the same map whatever the checkpoint choice.
  // Where the boss will stand (it is put down after the fights, below): decided now, so the quiet patches keep out of
  // its sight, measured as the checkpoint placer measures it (from the boss, doors seen through, windows not).
  const bossArea0 = plan.boss ?? plan.exit;
  const bossPlaced = !versus && enemiesWanted && bossArea0 !== null && (i.boss || ((i.size === 'large' || i.size === 'huge') && !gentle));
  const bossAt = bossPlaced && bossArea0 !== null ? byDist(spots(bossArea0, { lane: true }), centreOf(bossArea0))[0] : undefined;
  /**
   * Does anything at `p` (a foe, the boss) see the 3 by 3 round `h`, within `r` cells? By the checkpoint placer's line
   * of sight (checkpointgen/analyse.ts: between cell points, floor cells only, doors open), on the floor as it is now.
   */
  const seesPatch = (p: CellPos, h: CellPos, r: number) => seesPatchOn(f, p, h, r);
  const hushes = ((): { area: number; at: CellPos }[] => {
    if (versus || (i.mode !== 'campaign' && i.mode !== 'coop')) return [];
    const want = ({ small: 1, medium: 2, large: 3, huge: 5 } as Record<string, number>)[i.size] ?? 2;
    // (The arena: the boss room, else the exit area when the boss stands there.)
    const bossTo = plan.boss ?? (bossPlaced ? plan.exit : null);
    /** Walking steps from some cells (doors open, windows shut). */
    const walk = (from: number[]) => {
      const dist = new Int32Array(W * H).fill(-1);
      for (const k of from) dist[k] = 0;
      const q = [...from];
      for (let h = 0; h < q.length; h++) {
        const x = q[h] % W;
        const y = (q[h] - x) / W;
        for (const [dx, dy] of N4) {
          const n = (y + dy) * W + x + dx;
          const c = x + dx >= 0 && y + dy >= 0 && x + dx < W && y + dy < H ? f.cells[n] : undefined;
          if (!c || dist[n] >= 0 || c.kind !== 'floor' || c.window) continue;
          dist[n] = dist[q[h]] + 1;
          q.push(n);
        }
      }
      return dist;
    };
    const cellsOf = (area: number) => {
      const out: number[] = [];
      for (let k = 0; k < W * H; k++) if (built.owner[k] === area && f.cells[k]?.kind === 'floor') out.push(k);
      return out;
    };
    // The exit is not down yet: it goes far from the exit area's way in (see below), so that is where it is counted from.
    const exitArea = plan.exit;
    if (exitArea === null) return [];
    const exitAt = byDist(spots(exitArea), entryOf(exitArea), true)[0] ?? entryOf(exitArea);
    const fromStart = walk([start.y * W + start.x]);
    const fromExit = walk([exitAt.y * W + exitAt.x]);
    const fromBoss = bossTo !== null ? walk(cellsOf(bossTo)) : null;
    const tele = new Set(f.things.filter((t) => t.type === 'teleporter').map((t) => Math.floor(t.y) * W + Math.floor(t.x)));
    // Nothing that harms or moves the player touches a patch (water, a hazard, a lift, a teleporter).
    const calm = (x: number, y: number) => {
      const c = cell(x, y);
      return !c || (!c.lift && !c.water && (!c.hazard || c.hazard === 'none') && !tele.has(y * W + x));
    };
    const fits = (a: (typeof areas)[number], x: number, y: number) => {
      const k = y * W + x;
      const c0 = cell(x, y);
      if (built.owner[k] !== a.id || !plain(c0) || thingAt(x, y) || solidGrid[k]) return false;
      // Not cramped: three of the four cells beside it are the room's own level open floor.
      const side = N4.filter(([dx, dy]) => {
        const n = (y + dy) * W + x + dx;
        const c = cell(x + dx, y + dy);
        return built.owner[n] === a.id && plain(c) && c.floorHeight === c0.floorHeight && !solidGrid[n] && !thingAt(x + dx, y + dy);
      }).length;
      if (side < 3) return false;
      for (let yy = y - 2; yy <= y + 2; yy++)
        for (let xx = x - 2; xx <= x + 2; xx++) {
          if (!calm(xx, yy)) return false;
          // No doorway in its 3 by 3, and nothing on it.
          if (Math.abs(xx - x) <= 1 && Math.abs(yy - y) <= 1 && (doorGrid[yy * W + xx] || cell(xx, yy)?.door || thingAt(xx, yy))) return false;
        }
      return true;
    };
    // On the way through: within a cell of the straight line from the room's way in (the nearest to the start) to its
    // way on (the nearest to the exit), where the player walks.
    const lineOf = (area: number): [CellPos, CellPos] | null => {
      let p = -1;
      let q = -1;
      for (let k = 0; k < W * H; k++)
        if (built.owner[k] === area && fromStart[k] >= 0 && fromExit[k] >= 0) {
          if (p < 0 || fromStart[k] < fromStart[p]) p = k;
          if (q < 0 || fromExit[k] < fromExit[q]) q = k;
        }
      return p < 0
        ? null
        : [
            { x: p % W, y: (p / W) | 0 },
            { x: q % W, y: (q / W) | 0 },
          ];
    };
    const offLine = (x: number, y: number, [p, q]: [CellPos, CellPos]) => {
      const vx = q.x - p.x;
      const vy = q.y - p.y;
      const l2 = vx * vx + vy * vy;
      const t = l2 ? Math.max(0, Math.min(1, ((x - p.x) * vx + (y - p.y) * vy) / l2)) : 0;
      return Math.hypot(x - (p.x + t * vx), y - (p.y + t * vy));
    };
    // Out of the boss's reach and sight (the game's boss sees 40 cells), from where it will stand.
    const inSight = (x: number, y: number) =>
      !!bossAt && (Math.hypot(bossAt.x - x, bossAt.y - y) <= NEAR.boss + 1.5 || seesPatch(bossAt, { x, y }, NEAR.bossSeen));
    type Spot = { area: number; at: CellPos; d: number; boss: number };
    const can: Spot[] = [];
    for (const a of areas) {
      if (!a.main || a.id === startArea || a.id === plan.exit || a.id === bossTo) continue;
      const line = lineOf(a.id);
      // (A key's room: the way goes in, to the key, which goes far from the way in, see below, and on.)
      const keyAt = plan.keys.some((k) => k.area === a.id) ? byDist(spots(a.id), entryOf(a.id), true)[0] : undefined;
      const lines: [CellPos, CellPos][] = line
        ? keyAt
          ? [
              [line[0], keyAt],
              [keyAt, line[1]],
            ]
          : [line]
        : [];
      if (!line) continue;
      for (let y = Math.max(2, a.rect.y); y < Math.min(H - 2, a.rect.y + a.rect.h); y++)
        for (let x = Math.max(2, a.rect.x); x < Math.min(W - 2, a.rect.x + a.rect.w); x++) {
          const k = y * W + x;
          if (fromStart[k] < 14 || fromExit[k] < 14 || Math.hypot(x - start.x, y - start.y) <= 6 || Math.hypot(x - exitAt.x, y - exitAt.y) <= 6) continue;
          if (keyAt && Math.hypot(x - keyAt.x, y - keyAt.y) < 3) continue;
          if (Math.min(...lines.map((l) => offLine(x, y, l))) > 0.9 || !fits(a, x, y) || inSight(x, y)) continue;
          can.push({ area: a.id, at: { x, y }, d: fromStart[k], boss: fromBoss ? fromBoss[k] : -1 });
        }
    }
    const chosen: Spot[] = [];
    const apart = (s: Spot, sameRoom: boolean) =>
      chosen.every((c) => Math.abs(c.d - s.d) >= 14 && (c.area !== s.area || (sameRoom && Math.hypot(c.at.x - s.at.x, c.at.y - s.at.y) >= 20)));
    // Before the boss: in the room joined to its arena, the nearest to the way on that is clear of the doorway.
    if (bossTo !== null) {
      const joined = (x: number) => plan.links.some((l) => (l.a === x && l.b === bossTo) || (l.b === x && l.a === bossTo));
      const ante = areas.find((a) => a.main && a.depth < areas[bossTo].depth && joined(a.id));
      const near = ante ? can.filter((s) => s.area === ante.id && s.boss >= 0) : [];
      const way = Math.min(...near.map((s) => s.boss));
      const best = near.filter((s) => s.boss >= way + 4).sort((p, q) => p.boss - q.boss || p.at.y - q.at.y || p.at.x - q.at.x)[0];
      if (best) chosen.push(best);
    }
    // The rest: spread evenly along the way (by walking steps from the start), one room each, then in big rooms again.
    const L = fromStart[exitAt.y * W + exitAt.x] > 0 ? fromStart[exitAt.y * W + exitAt.x] : Math.max(0, ...can.map((s) => s.d));
    for (let n = 0; n < want && chosen.length < want; n++) {
      const t = (L * (n + 1)) / (want + 1);
      if (chosen.some((c) => Math.abs(c.d - t) < 7)) continue;
      const ok = can.filter((s) => apart(s, false));
      const byT = (p: Spot, q: Spot) => Math.abs(p.d - t) - Math.abs(q.d - t) || p.at.y - q.at.y || p.at.x - q.at.x;
      // A quiet room first, so the fight rooms keep their fights and what sets them off; a fight room only when no
      // quiet one is about there.
      const calm = ok.filter((s) => quiet.has(s.area)).sort(byT)[0];
      const pick = calm && Math.abs(calm.d - t) <= Math.max(14, L / (want + 1) / 2) ? calm : ok.sort(byT)[0];
      if (pick) chosen.push(pick);
    }
    for (const sameRoom of [false, true])
      while (chosen.length < want) {
        const gap = (s: Spot) => Math.min(...chosen.map((c) => Math.abs(c.d - s.d)));
        const fights = (s: Spot) => (quiet.has(s.area) ? 0 : 1);
        const pick = can.filter((s) => apart(s, sameRoom)).sort((p, q) => fights(p) - fights(q) || gap(q) - gap(p) || p.at.y - q.at.y || p.at.x - q.at.x)[0];
        if (!pick) break;
        chosen.push(pick);
      }
    // Nothing goes on a patch, and no solid prop reaches into it or its ring.
    for (const s of chosen)
      for (let yy = s.at.y - 2; yy <= s.at.y + 2; yy++)
        for (let xx = s.at.x - 2; xx <= s.at.x + 2; xx++) {
          keep[yy * W + xx] = 1;
          if (Math.abs(xx - s.at.x) <= 1 && Math.abs(yy - s.at.y) <= 1) hushGrid[yy * W + xx] = 1;
        }
    return chosen.map((s) => ({ area: s.area, at: s.at }));
  })();
  if (hushes.length) stats.quiet = hushes;
  /** Spots for enemies, less those near a quiet patch or in sight of one (a key's room still gets its guard). */
  // (As the checkpoint placer counts them: none within 4.5 cells, a hidden one within 7.5, or one in sight within 7.5,
  // of any cell of the patch; and the boss's own spot is kept for it.)
  const hushed = (ps: CellPos[], area: number) => {
    if (!hushes.length && !bossAt) return ps;
    const out = ps.filter(
      (p) =>
        !(bossAt && p.x === bossAt.x && p.y === bossAt.y) &&
        hushes.every((h) => {
          const d = Math.hypot(p.x - h.at.x, p.y - h.at.y);
          return d >= NEAR.hidden + 1.5 && !seesPatch(p, h.at, NEAR.enemySeen);
        }),
    );
    return out.length >= 3 || !plan.keys.some((k) => k.area === area) ? out : ps;
  };
  const settleFoes = () => {
    const starts = f.things.filter((t) => t.type === 'player_start' || t.type === 'start_coop').map((t) => ({ x: t.x, y: t.y }));
    const foes = f.things.filter((t) => isFoe(t)).sort((p, q) => Number(q.props.boss === true) - Number(p.props.boss === true));
    const kept: { x: number; y: number; r: number }[] = [];
    let stuckNow = 0;
    const headroom = foeHeadroom;
    /**
     * What is wrong with an enemy of body r standing in the middle of cell (x, y), needing `head` headroom (empty:
     * nothing): the shared rules (enemyCheck.ts foeSpotProblem, which the checkpoints' room uses too), then the quiet patches.
     */
    const why = (x: number, y: number, r: number, head: number): string =>
      foeSpotProblem(f, x, y, r, head, kept, starts) || (hushGrid[y * W + x] || byQuietPatch(f, x, y, hushes) ? 'by a quiet patch' : '');
    for (const t of foes) {
      const r = foeRadius(t.type);
      const x0 = Math.floor(t.x);
      const y0 = Math.floor(t.y);
      // (Its own spot passed the headroom check when it was put down; a new one needs as much as it had, or enough.)
      const head = Math.min((enemyDef(t.type.slice(6) as EnemyId)?.height ?? 7) + 0.5, headroom(cell(x0, y0)));
      const bad = why(x0, y0, r, 0);
      if (!bad) {
        kept.push({ x: t.x, y: t.y, r });
        continue;
      }
      const owner = built.owner[y0 * W + x0];
      const cands: CellPos[] = [];
      for (let y = 0; y < H; y++)
        for (let x = 0; x < half; x++) {
          const k = y * W + x;
          if (built.owner[k] === owner && Math.hypot(x - x0, y - y0) <= 12 && !thingAt(x, y) && !nearOpening(x, y) && !nearSolid(x, y)) cands.push({ x, y });
        }
      let to = byDist(cands, { x: x0, y: y0 }).find((p) => !why(p.x, p.y, r, head));
      // DNS-4: an enemy whose own spot is broken (in a wall or a prop, on a door, stairs or lift, no headroom) and whose
      // own area has no spot that keeps every rule goes to the nearest such spot in a neighbouring area, within the same
      // reach (not the start's, a quiet one's, nor a boss, which keeps its own arena). One that only stands too close
      // to another or by the start stays as before.
      if (!to && SOFT_FOE_PROBLEMS.indexOf(bad) < 0 && t.props.boss !== true) {
        const near: CellPos[] = [];
        for (let y = 0; y < H; y++)
          for (let x = 0; x < half; x++) {
            const k = y * W + x;
            const o = built.owner[k];
            if (o < 0 || o === owner || o === startArea || quiet.has(o)) continue;
            if (Math.hypot(x - x0, y - y0) <= 12 && !thingAt(x, y) && !nearOpening(x, y) && !nearSolid(x, y)) near.push({ x, y });
          }
        to = byDist(near, { x: x0, y: y0 }).find((p) => !why(p.x, p.y, r, head));
      }
      if (!to) {
        // (Counted once however many passes find it: the last pass's number stands.)
        stuckNow++;
        kept.push({ x: t.x, y: t.y, r });
        continue;
      }
      f = { ...f, things: f.things.map((u) => (u.id === t.id ? { ...u, x: to.x + 0.5, y: to.y + 0.5 } : u)) };
      occ[y0 * W + x0] = 0;
      occ[to.y * W + to.x] = 1;
      kept.push({ x: to.x + 0.5, y: to.y + 0.5, r });
      (stats.moved ??= []).push(bad);
    }
    if (stuckNow) stats.stuck = stuckNow;
    else delete stats.stuck;
  };
  if (enemiesWanted) {
    const density =
      (versus ? RULES.versusDensity : RULES.density)[i.difficulty] *
      (coop ? RULES.coop.enemies : 1) *
      (versus ? 0.4 : 1) *
      i.personality.enemies *
      (tune?.enemies ?? 1) *
      dens.count;
    for (const a of [...areas].sort((p, q) => p.depth - q.depth || p.id - q.id)) {
      if (a.id === startArea || stats.enemies >= enemyCap || (!versus && !designed && quiet.has(a.id))) continue;
      if (plan.mirrored && a.rect.x >= half) continue;
      const t = a.depth / maxDepth;
      const intensity = versus ? 0.5 : (a.main ? pacingAt(t) : 0.45) + (a.role === 'exit' ? 0.3 : 0);
      if (designed ? !planned.get(a.id) : intensity <= 0.02) continue;
      const free = hushed(spots(a.id, { lane: true }), a.id);
      const open = free.length;
      let count = designed ? planned.get(a.id)! : Math.round((density * open * intensity) / 100);
      if (!designed && (a.role === 'side' || a.role === 'key')) count = Math.max(count, 2);
      count = Math.min(count, enemyCap - stats.enemies, Math.floor(open / 3));
      if (count <= 0) continue;
      const list = foesFor(a.id, t);
      // High ground: a balcony, or floor raised above the area's own.
      const high = [...(built.balconies.get(a.id) ?? []), ...free.filter((p) => cell(p.x, p.y).floorHeight >= a.floorHeight + 2)];
      const enc0 = versus ? 'spread' : designed ? designedEncounter(a, high.length >= 2, beats.get(a.id) ?? 'skirmish') : encounterFor(a, high.length >= 2);
      // (A room with a quiet patch: no holdout, whose cue is the middle of the room, and no ambush whose cue is the
      // whole room; a designed ambush there is set off another way, see below. Hidden squads keep clear of it.)
      const enc = hushes.some((h) => h.area === a.id) && (enc0 === 'holdout' || (!designed && enc0 === 'ambush')) ? 'open' : enc0;
      const e = ENCOUNTERS[enc as EncounterId] ?? ENCOUNTERS.open;
      stats.encounters.push({ area: a.id, encounter: enc as EncounterId });
      if (designed) usedEnc.set(enc as EncounterId, (usedEnc.get(enc as EncounterId) ?? 0) + 1);
      if (designed && (enc === 'ambush' || enc === 'holdout' || enc === 'waves') && !plan.keys.some((k) => k.area === a.id)) freeHidden++;
      const where = squadSpots(versus ? 'spread' : e.placement, a, free, count, high);
      let hp = 0;
      const ids: string[] = [];
      const second: string[] = [];
      let leader: string | null = null;
      where.forEach((p, k) => {
        const tier = e.squad[k % e.squad.length];
        const foe = pick(list, tier, kitOf(a.id).theme.creatures.lead);
        if (!foe) return;
        // (Designed: a holdout's enemies come in through the doorways once the player is in the room.)
        const hidden = (e.placement === 'hidden' || (designed && enc === 'holdout')) && k < Math.max(2, Math.ceil(where.length * 0.7));
        const wave2 = enc === 'waves' && k >= Math.ceil(where.length / 2);
        // Easy has fewer of them, but never one the story waits for (an ambush, a wave, a wave's leader).
        const named = hidden || enc === 'waves';
        const id = placeFoe(foe, p, a.id, {
          ...(hidden || wave2 ? { hidden: true } : {}),
          ...(k >= 4 && !named && i.difficulty !== 'easy' ? { easy: false } : {}),
        });
        if (!id) return;
        hp += foe.health;
        if (hidden) ids.push(id);
        if (wave2) second.push(id);
        else if (enc === 'waves' && (!leader || foe.tier !== 'common')) leader = id;
      });
      if (ids.length) ambushes.push({ area: a.id, ids, enc: enc as EncounterId });
      // Two waves: the second appears when the first wave's leader falls.
      if (second.length && leader)
        events.push({
          id: `evt_wave_${a.id}`,
          name: 'Second wave',
          trigger: { kind: 'kill', thing: leader },
          actions: second.map((t) => ({ do: 'show' as const, thing: t })),
          once: true,
        });
      areaHealth.set(a.id, hp);
      areaCount.set(a.id, where.length);
      if (a.main) stats.pacing.push(hp);
    }
    // The boss: in the boss room (or the exit area), on Large and Huge maps or when asked.
    const bossArea = plan.boss ?? plan.exit;
    // Never on Easy unless asked.
    if (!versus && bossArea !== null && (i.boss || ((i.size === 'large' || i.size === 'huge') && !gentle))) {
      const kit = kitOf(bossArea);
      const spot =
        bossAt && bossArea === bossArea0 && !thingAt(bossAt.x, bossAt.y)
          ? bossAt
          : byDist(hushed(spots(bossArea, { lane: true }), bossArea), centreOf(bossArea))[0];
      // The headroom where it stands (a cavern's ceiling rises and falls), not just the room's.
      const sc = spot ? cell(spot.x, spot.y) : null;
      const head = sc && sc.ceiling !== 'sky' ? sc.ceilingHeight - sc.floorHeight : 40;
      const room = Math.min(head, areas[bossArea].kind === 'room' ? built.looks[bossArea].ceilingHeight : 40);
      const fits0 = kit.bosses.filter((b) => b.height + 1 <= room && !avoid.has(b.id) && !avoid.has(b.type.replace(/^enemy_/, '')));
      // A brief's enemy list: its boss if it names one, else its toughest that fits.
      const named = allowed.size ? fits0.filter((b) => allowed.has(b.id) || allowed.has(b.type)) : [];
      const listedTough = allowed.size
        ? kit.foes.filter((x) => (allowed.has(x.id) || allowed.has(x.type)) && x.height + 1 <= room).sort((p, q) => q.health - p.health)
        : [];
      const fits = named.length ? named : allowed.size && listedTough.length ? [] : fits0;
      const tough = (listedTough.length ? listedTough : wished(kit.foes, kit.foes).filter((x) => (x.tier === 'heavy' || x.tier === 'tough' || avoid.size > 0) && x.height + 1 <= room)).sort(
        (p, q) => q.health - p.health,
      );
      const foe = fits.length ? rng.pick(fits) : tough[0];
      // Its health counts (for the supplies) only if it is really there.
      const bossProps = { boss: true, ...(i.story?.bossName ? { name: i.story.bossName.slice(0, 40) } : {}) };
      if (foe && spot && placeFoe(foe, spot, bossArea, bossProps)) areaHealth.set(bossArea, (areaHealth.get(bossArea) ?? 0) + foe.health);
    }
    // DENS (owner spec 2.D, 5.D; density spec 4, 10; S2): the safety pass. Every enemy placed above is checked with the
    // rules the tests use (enemyCheck.ts) and the quiet patches' own: not on a door, stairs, a lift, a window or a floor
    // that hurts; its body clear of walls, doors, windows, ledges and solid props; a gap from every other enemy (1.4
    // cells, more for big bodies); not by the start; never on or within sight of a quiet patch; headroom for it. Only
    // one that fails moves, to the nearest free spot of its own area that passes: nothing is left to chance here, so
    // every other enemy stays exactly where it was and the count never drops. The boss is settled first. One with
    // nowhere to go stays where it was and is counted (stats.stuck).
    if (PLACE_SAFETY.on) settleFoes();
  }

  // ---------------------------------------------------------------- the floors above (VERT: storeys.ts)
  // DENS (S7; multi-level buildings): a fight room with floors above it or a gallery over it has part of its fight up
  // there, by the size of each part and fewer the higher it is (never an even split by floor): on a gallery along its
  // edge, looking down on the room; on a floor above, away from the top of its stairs. Every storey part, on whatever
  // floor (stacks of three and four too). Only creatures that can take the stairs (a body no wider than half a cell, or
  // a flier); only on the part's own cells (never its landing, the cells next to it or a bridge), 1.4 cells apart at
  // least, with headroom; never over the start, nor at an open edge in sight of it (check.ts holds the same rule).
  // Their health counts for the room's supplies. Quiet rooms stay quiet.
  let upper: Floor[] | undefined;
  /** The cells of a part that are next to its keep (the landing, the stairwell): nothing goes there. */
  const byKeep = (keepCells: readonly number[]) => {
    const out = new Set<number>();
    for (const k of keepCells)
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const x = (k % W) + dx;
          const y = Math.floor(k / W) + dy;
          if (x >= 0 && y >= 0 && x < W && y < H) out.add(y * W + x);
        }
    return out;
  };
  const landingOf = (part: { keep: readonly number[]; area: number }) =>
    part.keep.length ? { x: part.keep[0] % W, y: Math.floor(part.keep[0] / W) } : centreOf(part.area);
  /** A cell of a floor above at an open edge (beside a cell with no floor: it looks down). */
  const openEdge = (uf: Floor, p: CellPos) =>
    N4.some(([dx, dy]) => {
      const x = p.x + dx;
      const y = p.y + dy;
      return x >= 0 && y >= 0 && x < W && y < H && uf.cells[y * W + x].kind === 'empty';
    });
  /** Far enough from the start for an enemy up there (one more cell than check.ts asks, to be sure). */
  const clearOfStart = (uf: Floor, p: CellPos) => {
    const d = Math.hypot(p.x - start.x, p.y - start.y);
    return d >= START_NEAR + 1 && (d >= 2 * START_NEAR + 1 || !openEdge(uf, p));
  };
  if (UPSTAIRS.on && built.storeys?.length && built.upper?.length && !versus) {
    upper = [...built.upper];
    const urng = rng.fork('upstairs');
    const fightUp = (area: number) => {
      const b = beats.get(area);
      return designed ? b === 'skirmish' || b === 'set' || b === 'climax' || b === 'guard' : (areaCount.get(area) ?? 0) > 0;
    };
    const fits = (x: Foe) => {
      const d = enemyDef(x.type.slice(6) as EnemyId);
      return !d || d.moves === 'fly' || ((d.moves === undefined || d.moves === 'walk') && d.radius <= 0.5);
    };
    for (const part of built.storeys) {
      let uf = upper[part.floor - 1];
      if (!uf || !enemiesWanted || part.area === startArea) continue;
      // A quiet room stays quiet down here; its floor above sometimes has a lone guard (never over a breather before
      // a big fight). A fight room's floor above has its share, by the density.
      const fight = fightUp(part.area);
      if (fight ? !(dens.count >= 1 || urng.chance(dens.count)) : beats.get(part.area) === 'rest' || !urng.chance(0.6 * Math.min(1, dens.count))) continue;
      // (Higher floors: not every one has a fight, and fewer on it.)
      if (part.floor >= 2 && !urng.chance(0.7)) continue;
      const near = byKeep(part.keep);
      const taken = new Set<number>(uf.things.map((t) => Math.floor(t.y) * W + Math.floor(t.x)));
      const here = uf;
      const cells = part.cells
        .filter((k) => !near.has(k) && !taken.has(k))
        .map((k) => ({ x: k % W, y: Math.floor(k / W) }))
        .filter((p) => clearOfStart(here, p));
      const list = foesFor(part.area, areas[part.area].depth / maxDepth).filter(fits);
      if (!cells.length || !list.length) continue;
      const landing = landingOf(part);
      const edge = cells.filter((p) => openEdge(here, p));
      const from = part.kind === 'gallery' && edge.length ? edge : byDist(cells, landing, true).slice(0, Math.max(4, Math.ceil(cells.length / 2)));
      const n = fight ? Math.max(1, Math.round(Math.min(dens.count > 1 ? 3 : 2, Math.max(1, Math.round((cells.length / 16) * dens.count))) / part.floor)) : 1;
      const look = part.kind === 'gallery' ? centreOf(part.over ?? part.area) : landing;
      // (Galleries: anywhere along the edge, spread out; a floor above: the far part first, from the landing.)
      const order =
        part.kind === 'gallery'
          ? from
              .map((p) => ({ p, r: urng.next() }))
              .sort((a, b) => a.r - b.r)
              .map((x) => x.p)
          : from;
      const ups: CellPos[] = [];
      let hp = 0;
      for (const p of order) {
        if (ups.length >= n || stats.enemies >= enemyCap) break;
        if (ups.some((q) => Math.hypot(q.x - p.x, q.y - p.y) < (part.kind === 'gallery' ? 2.5 : 1.4))) continue;
        const common = list.filter((x) => x.tier === 'common');
        const foe = urng.pick(common.length ? common : list);
        const c = uf.cells[p.y * W + p.x];
        if (c.ceiling !== 'sky' && c.ceilingHeight - c.floorHeight < foe.height + 0.5) continue;
        // (Its body clear of walls, ledges and solid props up there, as on the ground.)
        const r = foeRadius(foe.type);
        if (bodyBlocked(uf, p.x + 0.5, p.y + 0.5, r) || inSolidProp(uf.things, p.x + 0.5, p.y + 0.5, r)) continue;
        const before = uf.things.length;
        uf = placeThing(uf, foe.type as Exclude<ThingType, 'player_start'>, p, face(p, look), nid(), {});
        if (uf.things.length <= before) continue;
        ups.push(p);
        hp += foe.health;
        stats.enemies++;
        stats.enemyHealth += foe.health;
        if (!stats.order.includes(foe.id)) stats.order.push(foe.id);
      }
      if (ups.length) {
        areaHealth.set(part.area, (areaHealth.get(part.area) ?? 0) + hp);
        areaCount.set(part.area, (areaCount.get(part.area) ?? 0) + ups.length);
      }
      upper[part.floor - 1] = uf;
    }
  }

  // ---------------------------------------------------------------- keys, gates and their ambushes
  const keyIds = new Map<string, string>();
  for (const k of plan.keys) {
    const inn = walkIn(k.area);
    const can = (ps: CellPos[]) => (inn.size > 1 ? ps.filter((p) => inn.has(p.y * W + p.x)) : ps);
    const at = byDist(can(spots(k.area)), entryOf(k.area), true)[0] ?? byDist(can(spots(k.area, { lane: true })), entryOf(k.area), true)[0];
    if (!at) continue;
    const id = put(`key_${k.key}`, at);
    if (!id) continue;
    keyIds.set(k.key, id);
    stats.keys++;
    pool(at, 2);
    // Getting a key sets something off: the hidden squad of its room appears, and in horror the lights drop. (Designed
    // maps: only the first key; the other key rooms' squads come on other cues, set at the end, so a key is not always
    // the same trap.)
    const amb = designed && k !== plan.keys[0] ? undefined : ambushes.find((x) => x.area === k.area);
    const actions: GameEvent['actions'] = [];
    if (amb) for (const t of amb.ids) actions.push({ do: 'show', thing: t });
    if (kitOf(k.area).theme.id === 'horror' && (amb || !designed)) actions.push({ do: 'light', level: 45 });
    if (actions.length) events.push({ id: `evt_key_${k.key}`, name: `The ${k.key} key is taken`, trigger: { kind: 'pickup', thing: id }, actions, once: true });
  }
  // Ambush squads whose room got no key still appear: when the player first comes in.
  for (const amb of ambushes) {
    if (designed) break;
    if (events.some((e) => e.actions.some((a) => a.do === 'show' && amb.ids.includes((a as { thing: string }).thing)))) continue;
    const r = areas[amb.area].rect;
    events.push({
      id: `evt_ambush_${amb.area}`,
      name: 'Ambush',
      trigger: { kind: 'enter', area: { floor: f.id, x: r.x + 1, y: r.y + 1, w: Math.max(1, r.w - 2), h: Math.max(1, r.h - 2) } },
      actions: amb.ids.map((t) => ({ do: 'show' as const, thing: t })),
      once: true,
    });
  }
  // Light at every door that matters, and a switch for each shortcut (on its far side).
  for (const o of built.openings) {
    // (Straightforward: a shortcut's door is a side way: not lit up like the way on.)
    if (o.door === 'key' || (o.door === 'remote' && !i.guide)) pool(o.at, 2);
    if (o.door !== 'remote') continue;
    // On the far side: nearer the later zone's area than the door is (from the near side it would open the way round
    // its gate before the key is found).
    const sl = plan.links[o.link];
    const lateArea = sl ? (areas[sl.a].zone >= areas[sl.b].zone ? sl.a : sl.b) : o.area;
    const lc = centreOf(lateArea);
    const toLate = (p: CellPos) => Math.hypot(p.x + 0.5 - lc.x, p.y + 0.5 - lc.y);
    const near = o.corridor.filter(
      (p) =>
        Math.abs(p.x - o.at.x) + Math.abs(p.y - o.at.y) >= 1 &&
        Math.abs(p.x - o.at.x) + Math.abs(p.y - o.at.y) <= 3 &&
        wallSides(f, p).length &&
        toLate(p) < toLate(o.at),
    );
    // SWX (owner, 2026-12-11: switches "a little easier to find depending on the complexity of the map"): up to normal
    // complexity (3, the default) the switch is the free spot nearest its door, right by the door it opens; on simple maps
    // (1-2) it is lit more widely too. Complex maps (4-5) keep the first spot along the corridor (up to 3 cells away).
    const free = near.filter((p) => plain(cell(p.x, p.y)) && !thingAt(p.x, p.y));
    const doorSteps = (p: CellPos) => Math.abs(p.x - o.at.x) + Math.abs(p.y - o.at.y);
    const sp = i.complexity <= 3 ? [...free].sort((a, b) => doorSteps(a) - doorSteps(b))[0] : free[0];
    let wired = false;
    if (sp) {
      const id = put('switch', sp, 0, {});
      if (id) {
        f = { ...f, things: f.things.map((t) => (t.id === id ? { ...t, links: [o.at] } : t)) };
        pool(sp, i.complexity <= 2 ? 2 : 1);
        wired = true;
      }
    }
    // No switch could go in (PROG root cause 1: a door that never opens): the shortcut is walled up. (Not a plain door:
    // that would be a way round its zone's locked door, and the key would guard nothing.)
    if (!wired) {
      const k = o.at.y * W + o.at.x;
      const c = f.cells[k];
      const by = N4.map(([dx, dy]) => cell(o.at.x + dx, o.at.y + dy)).find((x) => x?.kind === 'wall');
      if (c?.door?.remote) f = { ...f, cells: f.cells.map((x, j) => (j === k ? { ...EMPTY_CELL, kind: 'wall', wall: by?.wall ?? c.wall } : x)) };
    }
  }

  // ---------------------------------------------------------------- the exit
  if (plan.exit !== null) {
    // Far from the way in, never in plain sight of the start, and on level floor (not at the foot of a dais or a step,
    // where a player coming off the higher floor stands too high to reach it).
    const level = (p: CellPos) => {
      const h = cell(p.x, p.y)!.floorHeight;
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const c = cell(p.x + dx, p.y + dy);
          if (c?.kind === 'floor' && c.floorHeight !== h) return false;
        }
      return true;
    };
    // Off the way through first; then level floor matters most, then being out of sight.
    const inn = walkIn(plan.exit);
    const can = (ps: CellPos[]) => (inn.size > 1 ? ps.filter((p) => inn.has(p.y * W + p.x)) : ps);
    const off = byDist(can(spots(plan.exit)), entryOf(plan.exit), true);
    const onLane = byDist(can(spots(plan.exit, { lane: true })), entryOf(plan.exit), true).filter((p) => !off.some((q) => q.x === p.x && q.y === p.y));
    const rank = (p: CellPos, k: number) => (level(p) ? 0 : 4) + (k >= off.length ? 2 : 0) + (sees(start, p) ? 1 : 0);
    const ex = [...off, ...onLane].map((p, k) => ({ p, k, r: rank(p, k) })).sort((a, b) => a.r - b.r || a.k - b.k)[0]?.p;
    if (ex) {
      put('exit', ex);
      pool(ex, 3);
      const sign = ['urban', 'military', 'scifi', 'horror', 'zombie', 'industrial', 'hell'].includes(kitOf(plan.exit).theme.id) ? 'sign_exit_pictogram' : null;
      const edge = byDist(spots(plan.exit, { edge: true }), ex)[0];
      if (sign && edge && getProp(sign)) deco(sign, edge);
    }
  }

  // ---------------------------------------------------------------- weapons
  const have = new Set(i.startArms);
  const arms = i.arms.filter((a) => !have.has(a.id));
  const ammoOf = (id: string): AmmoType | null => WEAPON_AMMO[id as WeaponId] ?? null;
  const given: Arm[] = i.arms.filter((a) => have.has(a.id));
  // Supplies follow the difficulty (deathmatch and team: null, placed as they always were): how many, and the least gap
  // between two of them (close together on Easy, far apart on Insane).
  const sup = suppliesFor(i.mode, i.difficulty);
  const supplyAt: CellPos[] = [];
  const spaced = (p: CellPos) => !sup || supplyAt.every((q) => Math.hypot(q.x - p.x, q.y - p.y) >= sup.gap);
  /** The first spot of a list that keeps the gap (taken out of the list). */
  const takeSpot = (list: CellPos[]): CellPos | undefined => {
    if (!sup) return list.shift();
    const k = list.findIndex(spaced);
    return k < 0 ? undefined : list.splice(k, 1)[0];
  };
  const putSupply = (type: string, p: CellPos) => {
    const id = put(type, p);
    if (id) supplyAt.push(p);
    return id;
  };
  // Secrets (below): how many, and the strongest weapon, which the first closet holds (the weapons count it in).
  const secretsWanted = versus
    ? 0
    : Math.round(
        RULES.complexity[i.complexity - 1].secrets *
          (i.size === 'small' ? 0.7 : i.size === 'huge' ? 1.6 : i.size === 'large' ? 1.3 : 1) *
          i.personality.secrets *
          (tune?.secrets ?? 1),
      );
  // WPV: weapon pickups over the bands before (health keeps pace with them, below), and where the weapons went.
  let bonusWeapons = 0;
  const weaponSites: { area: number; p: CellPos }[] = [];
  /** Breadcrumbs: the extra weapons' health spots that get a vial beside them, last (crumbVials). */
  const crumbSites: { area: number; p: CellPos }[] = [];
  // (WPV: on campaign and co-op maps, chosen again below once the map's weapons are known: a strong one not handed out.)
  let strongest = [...i.arms].sort((a, b) => b.tier - a.tier)[0];
  if (!versus && WEAPONS_V2.on) {
    // WPN (owner spec 2026-12-09: "players can end up exploring substantial portions of a map with nothing but their
    // starting pistol"). The ladder below gave one pickup per kind at most (capped by the complexity), its first a
    // pistol like the one the player has, and on designed maps put them all in the last quiet room before each set
    // piece: several in one room, where the supply gap turned all but the first away with no other room tried, and
    // the first past a third of the way. Now: how many from the map's rooms, fights, density and difficulty; the first a
    // real upgrade before the first hard fight, about a fifth of the way; the rest spread along the way on, one to a
    // room (a second only in a big arena), stronger as it goes, heavy ones later; a room with no good spot passes its
    // turn to the next best. No random draws: the same code, the same map.
    const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
    const startTier = Math.max(0, ...given.map((a) => a.tier));
    const shooters = arms.filter((a) => a.tier > 0);
    const upgrades = shooters.filter((a) => a.tier > startTier);
    const offer = upgrades.length ? upgrades : shooters;
    const lastDepth = Math.max(1, ...mainOrder.map((a) => a.depth));
    const progress = (id: number) => (id === startArea ? 0 : Math.min(1, areas[id].depth / lastDepth));
    // The fights: the enemies in each area; the demanding ones are the set pieces and the climax (designed combat),
    // else the biggest third of the fights on the way on.
    const foes = f.things.filter((t) => isFoe(t));
    const foesIn = new Map<number, number>();
    for (const t of foes) {
      const o = built.owner[Math.floor(t.y) * W + Math.floor(t.x)];
      if (o >= 0) foesIn.set(o, (foesIn.get(o) ?? 0) + 1);
    }
    const fightSizes = mainOrder.map((a) => foesIn.get(a.id) ?? 0).sort((p, q) => q - p);
    const bigFight = Math.max(3, fightSizes[Math.floor(fightSizes.length / 3)] ?? 0);
    const demanding = (id: number) =>
      id !== startArea && (designed && beats.size ? beats.get(id) === 'set' || beats.get(id) === 'climax' : (foesIn.get(id) ?? 0) >= bigFight);
    const firstFight = mainOrder.findIndex((a) => demanding(a.id));
    /** The last room on the way on before a demanding fight: where its weapon goes. */
    const eve = new Set(mainOrder.filter((a, k) => k + 1 < mainOrder.length && demanding(mainOrder[k + 1].id) && !demanding(a.id)).map((a) => a.id));
    // How many: the band for the map's rooms; where in it from the rooms, the fights, the density, the difficulty and
    // how big the rooms are.
    const band = WEAPON_BANDS.find((b) => areas.length <= b.to) ?? WEAPON_BANDS[WEAPON_BANDS.length - 1];
    // (How tough a typical enemy is: the middle of the areas' health per enemy, so the boss does not count; 60 is a
    // zombie's, 160 a gunner's.)
    const perFoe = areas
      .filter((a) => (areaCount.get(a.id) ?? 0) > 0)
      .map((a) => (areaHealth.get(a.id) ?? 0) / areaCount.get(a.id)!)
      .sort((p, q) => p - q);
    const tough = clamp(((perFoe[Math.floor(perFoe.length / 2)] ?? 60) - 60) / 80, 0, 1);
    const open = new Map(areas.map((a) => [a.id, spots(a.id).length]));
    const others = areas.filter((a) => a.id !== startArea);
    const roomy = others.reduce((s, a) => s + (open.get(a.id) ?? 0), 0) / Math.max(1, others.length);
    const lean =
      0.2 +
      0.4 * clamp((areas.length - band.from) / (band.to - band.from), 0, 1) +
      WEAPON_LEAN[i.difficulty] +
      (dens.count - 1) * 0.25 +
      (coop ? 0.1 : 0) +
      clamp((stats.enemies / Math.max(1, others.length) - 2.5) * 0.04, -0.1, 0.1) +
      // WPV: and the hard fights (set pieces, the climax, the biggest fights).
      clamp((others.filter((a) => demanding(a.id)).length - 2) * 0.03, -0.03, 0.1) +
      clamp((roomy - 50) / 500, -0.05, 0.1);
    // WPV (owner brief 2026-12-09: weapons "scale with the amount of combat the player is expected to face"; a small map
    // with few enemies not overloaded, a big one with many substantially more): the middle way (geometric mean) between
    // the count for the rooms and one weapon for every 2.5 enemies (a tough one counting up to half again), from the
    // band's least (fewer on a map with very few enemies: about one for two, and at most six for ten) to 1.3 times its most.
    const byRooms = band.least + clamp(lean, 0, 1) * (band.most - band.least);
    // (The difficulty counts here too, twice over, since harder maps have more enemies: Easy more, Hard and Insane fewer
    // and further apart, as the owner asked for supplies.)
    const level = (1 + WEAPON_LEAN[i.difficulty]) ** 2;
    const byFights = ((stats.enemies * (1 + 0.5 * tough)) / 2.5) * level;
    const fewest = Math.min(band.least, Math.max(2, Math.ceil(stats.enemies / 2)));
    const most = Math.max(fewest, Math.min(band.most * 1.3 * Math.max(1, level), Math.ceil(stats.enemies * 0.6 * level)));
    // (Easy: "much more" than Medium, as the owner asked for supplies: 30% again.)
    const total = Math.round(clamp(Math.sqrt(byRooms * Math.max(1, byFights)) * (1 + Math.max(0, WEAPON_LEAN[i.difficulty])), fewest, most));
    const was = WEAPON_BANDS_BEFORE[WEAPON_BANDS.indexOf(band)];
    bonusWeapons = Math.max(0, total - Math.round(was.least + clamp(lean, 0, 1) * (was.most - was.least)));
    // The first secret closet holds the strongest weapon, and a floor above may get one more (below): counted in.
    const later = (secretsWanted > 0 && strongest && strongest.tier >= 3 ? 1 : 0) + (UPSTAIRS.on && built.storeys?.length && built.upper?.length ? 1 : 0);
    const want = offer.length ? Math.max(Math.min(2, total), total - later) : 0;
    // Where: spots on the area's own floor that can be walked to from its way in, clear of enemies, the gap kept.
    const arena = (id: number) => areas[id].big || (open.get(id) ?? 0) >= 80;
    const used = new Map<number, number>();
    const sites: { area: number; p: CellPos }[] = [];
    const clearOfFoes = (p: CellPos) => foes.every((t) => Math.hypot(t.x - (p.x + 0.5), t.y - (p.y + 0.5)) >= 1.5);
    const take = (id: number, from: CellPos, ok: (p: CellPos) => boolean = () => true) => {
      const inn = walkIn(id);
      const free = (ps: CellPos[]) => ps.filter((p) => (inn.size <= 1 || inn.has(p.y * W + p.x)) && clearOfFoes(p) && spaced(p) && ok(p));
      const fits = free(spots(id));
      const p = byDist(fits.length ? fits : free(spots(id, { lane: true })), from)[0];
      if (!p) return false;
      sites.push({ area: id, p });
      supplyAt.push(p);
      used.set(id, (used.get(id) ?? 0) + 1);
      return true;
    };
    const awayFromStart = (d: number) => (p: CellPos) => Math.hypot(p.x - start.x, p.y - start.y) >= d;
    // Easy: the first lies near the start (as before).
    if (want && sup?.starter) take(startArea, start, awayFromStart(2));
    // The first upgrade: about a fifth of the way, before the first demanding fight. A way too short to have a room
    // that early, or a fight in its first room: in the start room, away from the start, towards the way on.
    if (want && !sites.length) {
      // (Closer to the start than that fight: a room as far in as it, by another way, may be reached after it.)
      const early = mainOrder
        .filter((a) => a.id !== startArea && progress(a.id) <= 0.34 && (firstFight < 0 || a.depth < mainOrder[firstFight].depth))
        .sort((a, b) => Math.abs(progress(a.id) - 0.2) - Math.abs(progress(b.id) - 0.2) || a.depth - b.depth || a.id - b.id);
      // (Else, a small start room: nearer the start; else the nearest room that is not a hard fight, then any.)
      const near = [...others].sort((a, b) => Number(demanding(a.id)) - Number(demanding(b.id)) || a.depth - b.depth || a.id - b.id);
      if (
        !early.some((a) => take(a.id, entryOf(a.id))) &&
        !take(startArea, firstOut?.at ?? start, awayFromStart(4)) &&
        !take(startArea, firstOut?.at ?? start, awayFromStart(2.5))
      )
        near.some((a) => take(a.id, entryOf(a.id)));
    }
    // The rest: spread over the way on to near its end, each to the best room for its stretch (the one before a hard
    // fight first, a side room now and then as a reward); one to a room, a second only in a big arena.
    const from = sites.length ? progress(sites[sites.length - 1].area) : 0.1;
    const rest = want - sites.length;
    for (let k = 0; k < rest; k++) {
      const aim = from + ((k + 1) / rest) * (0.95 - from);
      const score = (a: (typeof areas)[number]) =>
        Math.abs(progress(a.id) - aim) +
        (used.get(a.id) ? 0.3 : 0) +
        (a.main ? 0 : 0.1) +
        (demanding(a.id) ? 0.12 : 0) -
        (eve.has(a.id) ? 0.08 : 0) +
        ((open.get(a.id) ?? 0) < 8 ? 0.25 : 0) +
        (hash(`${a.id}w${k}${rngTag}`) % 100) / 2000;
      const cands = others
        .filter((a) => !used.get(a.id) || (arena(a.id) && used.get(a.id) === 1))
        .map((a) => ({ a, s: score(a) }))
        .sort((p, q) => p.s - q.s || p.a.id - q.a.id);
      cands.some(({ a }) => take(a.id, entryOf(a.id)));
    }
    // What: a few kinds (not every map needs every one), the first a shotgun- or rifle-class upgrade, the strongest
    // last; in the order the player reaches them. A pickup that brings no new kind repeats the one given longest ago
    // (its ammunition again). On a bigger map a room off the way on may hold the next kind early, as a reward.
    const order = sites.map((s, k) => ({ ...s, k })).sort((p, q) => progress(p.area) - progress(q.area) || p.k - q.k);
    const n = order.length;
    // WPV (owner brief 2026-12-09, weapon variety): the kinds by category and weight along the ladder of strength
    // (weaponMix.ts): automatic weapons regularly, one explosive at most and late, precision rifles on open maps,
    // shotguns on close ones, few repeats of a category; up to 6 kinds on a big map (was 5). Before: the nearest tier
    // only, so the top tier (the launcher) came on nearly every map and machine guns hardly ever.
    const kinds = Math.min(n, Math.max(Math.min(2, n), Math.min(6, Math.round(n * 0.55) + 1)));
    const mix: MixLeanings = {
      seed: (key) => hash(`${key}w${rngTag}`),
      open: others.filter((a) => arena(a.id)).length / Math.max(1, others.length),
      crowd: dens.count - 1 + clamp(stats.enemies / Math.max(1, others.length) / 4 - 0.5, 0, 1),
      tough,
    };
    const types = chooseKinds(offer, kinds, mix);
    // The secret closet's weapon: a strong one the way on does not hand out (a find), not always the strongest.
    if (strongest && strongest.tier >= 3) strongest = chooseSecretArm(i.arms, types, strongest, mix) ?? strongest;
    // (The first two kinds one after the other, early; the others spread over the rest, the strongest at the last.)
    const due = types.map((_, j) => (j < 2 ? j : 1 + Math.round(((j - 1) * (n - 2)) / Math.max(1, types.length - 2))));
    const lastGiven = new Map<Arm, number>();
    const lastAt = new Map<Arm, CellPos>();
    const placedOf = new Map<string, number>();
    let next = 0;
    order.forEach((s, k) => {
      const reward = next > 0 && !areas[s.area].main && areas.length > 12;
      // (A repeat: the kind given longest ago; once three kinds are out, not the weakest. WPV: never an explosive (its
      // ammunition stays scarce) nor a sidearm (pistols do not take over), and not within REPEAT_GAP of the last one like it.)
      const again = (a: Arm) => weaponCategory(a.id) !== 'explosive' && weaponCategory(a.id) !== 'sidearm';
      const far = (a: Arm) => {
        const q = lastAt.get(a);
        return !q || Math.hypot(q.x - s.p.x, q.y - s.p.y) >= REPEAT_GAP;
      };
      // (Of those, the category handed out least so far first, so no one kind of weapon takes over the repeats.)
      const out = [...lastGiven.keys()]
        .filter((a) => (lastGiven.size < 3 || a !== types[0]) && again(a))
        .sort((a, b) => (placedOf.get(weaponCategory(a.id)) ?? 0) - (placedOf.get(weaponCategory(b.id)) ?? 0) || lastGiven.get(a)! - lastGiven.get(b)!);
      const arm = next < types.length && (k >= due[next] || reward) ? types[next++] : (out.find(far) ?? out[0] ?? types.find(again) ?? types[0]);
      if (arm && put(`weapon_${arm.id}`, s.p)) {
        stats.weapons++;
        if (!given.includes(arm)) given.push(arm);
        lastGiven.set(arm, k);
        lastAt.set(arm, s.p);
        placedOf.set(weaponCategory(arm.id), (placedOf.get(weaponCategory(arm.id)) ?? 0) + 1);
        weaponSites.push(s);
        pool(s.p, 1, 10);
      }
    });
  } else if (!versus) {
    // One weapon per stretch of the main path, stronger as it goes, just before the fights that need them. Fewer on
    // Hard and Insane.
    const ladderLength = Math.min(arms.length, Math.max(1, Math.round(mainOrder.length / 2)), 1 + i.complexity);
    const want = Math.min(ladderLength, Math.max(1, Math.round(ladderLength * Math.min(1, sup?.amount ?? 1))));
    const ladder = [...arms].sort((a, b) => a.tier - b.tier || a.id.localeCompare(b.id));
    const chosen: Arm[] = [];
    for (let k = 0; k < want; k++) {
      const tierWanted = 1 + Math.round((k / Math.max(1, want - 1)) * 3);
      const c = ladder.filter((a) => !chosen.includes(a) && a.tier > 0);
      const best = c.sort(
        (a, b) => Math.abs(a.tier - tierWanted) - Math.abs(b.tier - tierWanted) || (hash(a.id + rngTag) % 101) - (hash(b.id + rngTag) % 101),
      )[0];
      if (best) chosen.push(best);
    }
    chosen.sort((a, b) => a.tier - b.tier);
    // Easy: the first weapon also lies near the start.
    if (sup?.starter && chosen.length) {
      const p = byDist(spots(startArea), start).find((q) => Math.hypot(q.x - start.x, q.y - start.y) >= 2 && spaced(q));
      if (p && putSupply(`weapon_${chosen[0].id}`, p)) {
        stats.weapons++;
        given.push(chosen[0]);
      }
    }
    // Designed combat: each weapon lies in the last quiet room before the set piece it is for (stronger ones before
    // the bigger fights later on).
    const fights = mainOrder.filter((a) => beats.get(a.id) === 'set' || beats.get(a.id) === 'climax');
    const before = (k: number) => {
      const target = fights[Math.min(fights.length - 1, Math.floor((k / chosen.length) * fights.length))];
      const idx = mainOrder.indexOf(target);
      const calm = mainOrder
        .slice(0, idx)
        .reverse()
        .find((a) => a.id !== startArea && beats.get(a.id) !== 'set' && beats.get(a.id) !== 'climax');
      return calm ?? mainOrder[Math.max(0, idx - 1)];
    };
    chosen.forEach((arm, k) => {
      const at =
        designed && fights.length ? before(k) : mainOrder[Math.min(mainOrder.length - 1, Math.floor(((k + 0.5) / chosen.length) * mainOrder.length * 0.85))];
      const area = at.id === startArea && mainOrder.length > 1 ? mainOrder[1].id : at.id;
      const p = takeSpot(byDist(spots(area), entryOf(area)));
      if (p && putSupply(`weapon_${arm.id}`, p)) {
        stats.weapons++;
        given.push(arm);
        pool(p, 1, 10);
      }
    });
    // Easy: second copies along the way (each brings its ammunition again).
    const copies = Math.round(want * (sup?.amount ?? 1)) - want - (sup?.starter ? 1 : 0);
    for (let k = 0; k < copies && chosen.length; k++) {
      const at = mainOrder[Math.min(mainOrder.length - 1, Math.floor(((k + 1) / (copies + 1)) * mainOrder.length))];
      if (at.id === startArea) continue;
      const p = takeSpot(byDist(spots(at.id), entryOf(at.id)));
      if (p && putSupply(`weapon_${chosen[k % chosen.length].id}`, p)) stats.weapons++;
    }
  } else {
    // Versus: basic weapons near the starts; strong ones each in a different place that is fought over (the middle,
    // high ground, a far loop), never all in one spot that is easy to hold.
    const middle = areas.filter((a) => a.role === 'hub' || a.role === 'mid' || a.role === 'start');
    const outer = areas.filter((a) => !middle.includes(a));
    // WPV, horde: which ones by weight and category, seeded by the map's code (was the theme's first three strong ones
    // and its basic ones in list order: the same set on every horde map of a theme). Deathmatch and team: as before.
    const vmix: MixLeanings = { seed: (key) => hash(`${key}v${rngTag}`), open: 0, crowd: 1 };
    const horde = i.mode === 'horde';
    const strongAll = arms.filter((a) => a.tier >= 3);
    const strong = horde ? spreadArms(strongAll, 3, vmix, 'strong') : strongAll.slice(0, 3);
    const basicAll = arms.filter((a) => a.tier >= 1 && a.tier <= 2);
    const basic = horde ? spreadArms(basicAll, basicAll.length, vmix, 'basic') : basicAll;
    const high = areas.filter((a) => (built.balconies.get(a.id)?.length ?? 0) > 0 && !middle.includes(a));
    const far = [...outer].sort((p, q) => q.depth - p.depth || p.id - q.id);
    const places = [...new Set([...middle.slice(0, 1), ...high, ...far, ...middle.slice(1)])].filter((a) => !plan.mirrored || a.rect.x < half);
    strong.forEach((arm, k) => {
      const area = places[k % Math.max(1, places.length)];
      if (!area) return;
      const bal = (built.balconies.get(area.id) ?? []).filter((q) => !thingAt(q.x, q.y));
      const p = bal.length ? bal[bal.length - 1] : byDist(spots(area.id, { lane: true }), centreOf(area.id))[0];
      if (p && putSupply(`weapon_${arm.id}`, p)) {
        stats.weapons++;
        given.push(arm);
        danger.push(p);
      }
    });
    // Horde: as many as its difficulty's supplies (deathmatch and team: one each, as always).
    let spare = 0;
    for (const [k, a] of outer.entries()) {
      const arm = basic[k % Math.max(1, basic.length)];
      for (spare += sup?.amount ?? 1; spare >= 1 - 1e-9; spare--) {
        const p = sup ? spots(a.id).find(spaced) : spots(a.id)[0];
        if (arm && p && putSupply(`weapon_${arm.id}`, p)) {
          stats.weapons++;
          given.push(arm);
        }
      }
    }
  }

  // ---------------------------------------------------------------- ammo and health, from the budget
  const ammoTypes = [...new Set(given.map((a) => ammoOf(a.id)).filter((x): x is AmmoType => !!x))];
  const dmgPer = (t: AmmoType) => Math.max(...given.filter((a) => ammoOf(a.id) === t).map((a) => roundDamage(a.id)), 5);
  // ERA: a theme whose ammunition is scarce (post-apocalyptic) gets less of it (never below the map check's minimum).
  const scarce = Math.max(0.7, Math.min(1, built.zoneLooks[0]?.kit.theme.scarceAmmo ?? 1));
  const supplies = versus ? 1 : ammoShareFor(i.mode, i.difficulty) * (coop ? RULES.coop.supplies : 1) * scarce;
  const healthRate = healthRateFor(i.mode, i.difficulty) * (coop ? RULES.coop.supplies : 1);
  // Horde: how many ammunition and health pickups each area gets follows the difficulty (deathmatch and team: as always).
  const horde = i.mode === 'horde' && !!sup;
  const versusAmount = sup?.amount ?? 1;
  let spareAmmo = 0;
  let spareHealth = 0;
  const ammoKinds = ammoTypes.map((t) => ({ t, d: AMMO_PICKUP[t] * dmgPer(t) })).sort((a, b) => a.d - b.d || a.t.localeCompare(b.t));
  if (ammoKinds.length) stats.ammoUnit = ammoKinds[0].d;
  let carry = 0;
  // Supplies that found no room keeping the gap: placed at the end, wherever there is room (see below).
  let owedAmmo = 0;
  let owedHealth = 0;
  const supplyAreas = [...areas].filter((a) => !plan.mirrored || a.rect.x < half).sort((p, q) => p.depth - q.depth || p.id - q.id);
  for (const a of supplyAreas) {
    const hp = areaHealth.get(a.id) ?? 0;
    const fight = hp > 0;
    if (!fight && !versus && a.role !== 'side' && a.role !== 'key') continue;
    // Supplies just before the fight: near the way in.
    const here = byDist(spots(a.id), entryOf(a.id));
    if (horde) {
      const n = Math.floor((spareAmmo += versusAmount) + 1e-9);
      spareAmmo -= n;
      for (let k = 0; k < n && ammoKinds.length; k++) {
        const p = takeSpot(here);
        if (!p) {
          owedAmmo += n - k;
          break;
        }
        const kind = ammoKinds[(a.id + k) % ammoKinds.length];
        if (putSupply(`ammo_${kind.t}`, p)) stats.ammoDamage += kind.d;
      }
    } else {
      // One budget for the whole map: what one area got too much of, the next gets less of.
      let need = (versus ? 60 : hp * supplies) + carry;
      let guard = 0;
      // Small needs wait for the next fight (a pickup is not split): so many small fights do not add up to a flood.
      const least = versus || !ammoKinds.length ? 0 : ammoKinds[0].d * 0.5;
      while (need > least && here.length && ammoKinds.length && guard++ < 8) {
        const fit = ammoKinds.filter((k) => k.d <= Math.max(need * 1.3, ammoKinds[0].d));
        const k = fit[guard % fit.length];
        const p = takeSpot(here);
        if (!p) break;
        if (putSupply(`ammo_${k.t}`, p)) {
          stats.ammoDamage += k.d;
          need -= k.d;
        }
      }
      if (!versus) carry = need;
    }
    // Health: by how many enemies the fight has (what they can deal before they fall), a few at most per area.
    const foesHere = areaCount.get(a.id) ?? 0;
    const most = Math.round(5 * Math.max(1, versusAmount));
    const packs = versus
      ? Math.floor((spareHealth += versusAmount) + 1e-9)
      : Math.min(most, Math.round(foesHere * healthRate * 0.55)) + (a.role === 'side' ? 1 : 0);
    if (versus) spareHealth -= packs;
    let placed = 0;
    for (; placed < packs && here.length; placed++) {
      const p = takeSpot(here);
      if (!p) break;
      const big = hp > 600 && placed === 0;
      if (putSupply(big ? 'pickup_medkit' : 'pickup_health', p)) stats.health += big ? 50 : 25;
    }
    if (sup) owedHealth += packs - placed;
    if ((a.role === 'side' || a.role === 'boss') && here.length) {
      const p = takeSpot(here);
      if (p) putSupply('pickup_armor', p);
    }
  }
  // What found no room keeping the gap (and the campaign budget's last part): in the first areas with room.
  if (sup && ammoKinds.length) {
    const least = horde ? 0 : ammoKinds[0].d * 0.5;
    let need = horde ? 0 : carry;
    for (const a of supplyAreas) {
      if (need <= least && owedAmmo <= 0 && owedHealth <= 0) break;
      const here = byDist(spots(a.id), entryOf(a.id));
      for (let p = need > least || owedAmmo > 0 ? takeSpot(here) : undefined; p; p = need > least || owedAmmo > 0 ? takeSpot(here) : undefined) {
        const fit = horde ? ammoKinds : ammoKinds.filter((k) => k.d <= Math.max(need * 1.3, ammoKinds[0].d));
        const k = fit[(p.x + p.y) % fit.length];
        if (putSupply(`ammo_${k.t}`, p)) {
          stats.ammoDamage += k.d;
          need -= k.d;
          owedAmmo--;
        }
      }
      for (let p = owedHealth > 0 ? takeSpot(here) : undefined; p; p = owedHealth > 0 ? takeSpot(here) : undefined)
        if (putSupply('pickup_health', p)) {
          stats.health += 25;
          owedHealth--;
        }
    }
  }
  // WPV: health for the extra weapons (their ammunition): a health pack in the room of each of the last ones placed (the
  // later, harder part of the way), and a small vial beside it with Breadcrumbs on.
  if (!versus && bonusWeapons > 0)
    for (const s of weaponSites.slice(-bonusWeapons)) {
      const here = byDist(spots(s.area), s.p);
      // (The supply gap first; a small room with no such spot: the nearest free one a step or more from the weapon.)
      const near = () => {
        const k = here.findIndex((q) => Math.hypot(q.x - s.p.x, q.y - s.p.y) >= 1.5 && !thingAt(q.x, q.y));
        return k < 0 ? undefined : here.splice(k, 1)[0];
      };
      const p = takeSpot(here) ?? near();
      if (p && putSupply('pickup_health', p)) stats.health += 25;
      // (Breadcrumbs: its vial is put down last, crumbVials below, so turning Breadcrumbs on moves nothing else.)
      if (i.crumbs) crumbSites.push(s);
    }
  // Horde and deathmatch: a power-up somewhere exposed (risk and reward).
  if (versus) {
    const hub = areas.find((a) => a.role === 'hub' || a.role === 'start')!;
    const p = byDist(spots(hub.id, { lane: true }), centreOf(hub.id))[0];
    if (p && put(i.mode === 'horde' ? 'power_damage' : 'power_mega', p)) danger.push(p);
  }
  // Breadcrumbs: small health along the main way's corridors, leading on.
  if (!versus)
    for (const o of built.openings) {
      const l = plan.links[o.link];
      if (!l || !areas[l.a].main || !areas[l.b].main || o.corridor.length < 4) continue;
      const mid = o.corridor[Math.floor(o.corridor.length / 2)];
      if (plain(cell(mid.x, mid.y)) && !thingAt(mid.x, mid.y) && rng.chance(Math.min(1, 0.5 * (sup?.amount ?? 1))) && spaced(mid))
        putSupply('pickup_vial', mid);
    }

  // DENS (S7): a room with two or more supplies (ammunition, health, armour) down here sends one up to each of its
  // floors above (a reason to climb, and the fight up there has its own): moved, not added, so the map's totals stay as
  // the budget made them; on the part's own cells, the far side from the landing first. And once a map, a floor above
  // may hold a weapon as a reward for exploring: one the player has been given by then (the newest of those placed in
  // that room or before it), never one ahead of its place in the plan.
  if (upper && built.storeys) {
    const srng = rng.fork('upstairs-supplies');
    let rewarded = false;
    const groundWeapons = f.things
      .filter((t) => t.type.startsWith('weapon_'))
      .map((t) => ({ t, depth: areas[built.owner[Math.floor(t.y) * W + Math.floor(t.x)]]?.depth ?? Infinity }))
      .filter((w) => Number.isFinite(w.depth));
    for (const part of built.storeys) {
      let uf = upper[part.floor - 1];
      if (!uf || !part.cells.length) continue;
      if (!rewarded && srng.chance(0.6)) {
        const given = groundWeapons.filter((w) => w.depth <= areas[part.area].depth).sort((a, b) => b.depth - a.depth || a.t.type.localeCompare(b.t.type))[0];
        const near = byKeep(part.keep);
        const taken = new Set<number>(uf.things.map((t) => Math.floor(t.y) * W + Math.floor(t.x)));
        const at = given
          ? byDist(
              part.cells.filter((k) => !near.has(k) && !taken.has(k)).map((k) => ({ x: k % W, y: Math.floor(k / W) })),
              landingOf(part),
              true,
            )[0]
          : undefined;
        if (given && at) {
          const before = uf.things.length;
          uf = placeThing(uf, given.t.type as Exclude<ThingType, 'player_start'>, at, 0, nid(), {});
          if (uf.things.length > before) {
            rewarded = true;
            stats.weapons++;
            upper[part.floor - 1] = uf;
          }
        }
      }
      const mine = f.things.filter(
        (t) =>
          (t.type.startsWith('ammo_') || t.type === 'pickup_health' || t.type === 'pickup_medkit' || t.type === 'pickup_armor') &&
          built.owner[Math.floor(t.y) * W + Math.floor(t.x)] === part.area,
      );
      if (mine.length < 2) continue;
      const near = byKeep(part.keep);
      const taken = new Set<number>(uf.things.map((t) => Math.floor(t.y) * W + Math.floor(t.x)));
      const at = byDist(
        part.cells.filter((k) => !near.has(k) && !taken.has(k)).map((k) => ({ x: k % W, y: Math.floor(k / W) })),
        landingOf(part),
        true,
      )[0];
      if (!at) continue;
      const t = srng.pick(mine);
      const before = uf.things.length;
      uf = placeThing(uf, t.type as Exclude<ThingType, 'player_start'>, at, t.angle, t.id, t.props);
      if (uf.things.length <= before) continue;
      f = { ...f, things: f.things.filter((x) => x.id !== t.id) };
      upper[part.floor - 1] = uf;
    }
  }

  // ---------------------------------------------------------------- versus starts, horde entries
  if (i.mode === 'deathmatch' || i.mode === 'team' || (i.mode === 'horde' && i.hybrid)) {
    const n = plan.mirrored ? Math.ceil(RULES.deathmatchStarts / 2) : RULES.deathmatchStarts;
    placeSpread('start_dm', n);
    if (i.mode === 'team') placeSpread('start_red', RULES.teamStarts, true);
  }
  if (i.mode === 'horde' || (i.mode === 'deathmatch' && i.hybrid)) {
    // Entries round the edge, far from the middle and from each other.
    const n = RULES.hordeEntries[i.size];
    const edge = [...areas].sort((p, q) => q.depth - p.depth || p.id - q.id);
    const chosen: CellPos[] = [];
    for (const a of edge) {
      if (chosen.length >= n) break;
      const p = byDist(spots(a.id), centreOf(startArea), true)[0];
      if (p && chosen.every((q) => Math.hypot(q.x - p.x, q.y - p.y) > 8) && put('horde_spawn', p)) chosen.push(p);
    }
  }
  function placeSpread(type: string, n: number, sideOnly = false) {
    const pool2 = areas
      .filter((a) => (!sideOnly || a.side === 0) && (!plan.mirrored || a.rect.x < half))
      .flatMap((a) => spots(a.id, { lane: true }))
      .filter((p) => !plan.mirrored || p.x < half - 1);
    const taken: CellPos[] = [start];
    // Spawn safety: far from the other starts, and out of sight of the power items and high ground.
    for (const b of built.balconies.values()) if (b.length) danger.push(b[Math.floor(b.length / 2)]);
    for (let k = 0; k < n && pool2.length; k++) {
      let best = 0;
      let bestD = -Infinity;
      pool2.forEach((p, j) => {
        const near = Math.min(...taken.map((q) => Math.hypot(q.x - p.x, q.y - p.y)));
        const seen = danger.filter((q) => Math.hypot(q.x - p.x, q.y - p.y) < 14 && sees(p, q)).length;
        const seenBy = taken.filter((q) => Math.hypot(q.x - p.x, q.y - p.y) < 10 && sees(p, q)).length;
        const d = near - 6 * seen - 4 * seenBy;
        if (d > bestD) {
          bestD = d;
          best = j;
        }
      });
      const p = pool2.splice(best, 1)[0];
      if (put(type, p, face(p, { x: W / 2, y: f.height / 2 }))) taken.push(p);
    }
  }

  // ---------------------------------------------------------------- secrets: a closet behind a wall that looks a little different
  // (How many, and the strongest weapon the first may hold: worked out before the weapons, which count that one in.)
  const rewards = ['pickup_armor', 'power_mega', 'power_berserk', 'pickup_medkit', 'power_invuln'];
  /** The middle of each secret closet carved (a brief's optional documents may go there). */
  const closets: CellPos[] = [];
  const secretTag = designed && i.wallRng ? String(i.wallRng.u32()) : rngTag;
  /** The room each secret closet opens off (notes can point at it). */
  const closetRooms: number[] = [];
  for (let s = 0; s < secretsWanted; s++) {
    const done = carveSecret(s);
    if (!done) break;
  }
  function carveSecret(n: number): boolean {
    const rngTag = secretTag;
    const cands = areas
      .filter((a) => a.kind === 'room' && a.id !== startArea && !(designed && closetRooms.includes(a.id)) && !(i.guide && a.role === 'exit'))
      .sort((p, q) => (hash(`${p.id}:${n}:${rngTag}`) % 991) - (hash(`${q.id}:${n}:${rngTag}`) % 991));
    for (const a of cands) {
      const r = a.rect;
      const sides: { wall: CellPos; dx: number; dy: number }[] = [];
      for (let x = r.x + 2; x < r.x + r.w - 2; x++) sides.push({ wall: { x, y: r.y }, dx: 0, dy: -1 }, { wall: { x, y: r.y + r.h - 1 }, dx: 0, dy: 1 });
      for (let y = r.y + 2; y < r.y + r.h - 2; y++) sides.push({ wall: { x: r.x, y }, dx: -1, dy: 0 }, { wall: { x: r.x + r.w - 1, y }, dx: 1, dy: 0 });
      for (const sd of sides.sort((p, q) => (hash(`${p.wall.x},${p.wall.y}${rngTag}`) % 997) - (hash(`${q.wall.x},${q.wall.y}${rngTag}`) % 997))) {
        const w = cell(sd.wall.x, sd.wall.y);
        const inside = cell(sd.wall.x - sd.dx, sd.wall.y - sd.dy);
        if (!w || w.kind !== 'wall' || !plain(inside) || built.lane[(sd.wall.y - sd.dy) * W + sd.wall.x - sd.dx]) continue;
        // (Nothing solid standing in front of it: PROG root cause 2, a closet sealed behind a prop.)
        // (Solid props only: enemies and pickups differ by difficulty, and the difficulty never moves a wall.)
        if (nearSolid(sd.wall.x - sd.dx, sd.wall.y - sd.dy)) continue;
        if (plan.mirrored && sd.wall.x >= half - 2) continue;
        // A 3 × 3 closet beyond the wall, with its own wall ring, all where nothing is now.
        const cxx = sd.wall.x + sd.dx * 2;
        const cyy = sd.wall.y + sd.dy * 2;
        let ok = true;
        for (let y = cyy - 2; y <= cyy + 2 && ok; y++)
          for (let x = cxx - 2; x <= cxx + 2 && ok; x++) {
            if (x === sd.wall.x && y === sd.wall.y) continue;
            if (Math.abs(x - sd.wall.x) + Math.abs(y - sd.wall.y) === 0) continue;
            const c = cell(x, y);
            const onRing = Math.abs(x - cxx) === 2 || Math.abs(y - cyy) === 2;
            if (!c || x <= 0 || y <= 0 || x >= W - 1 || y >= f.height - 1) ok = false;
            else if (c.kind === 'floor' && !(onRing && x === sd.wall.x && y === sd.wall.y)) ok = false;
          }
        if (!ok) continue;
        const look = built.looks[a.id];
        const z = built.zoneLooks[built.lookOf[a.id]];
        const h = inside!.floorHeight;
        const edits = new Map<number, Cell>();
        for (let y = cyy - 2; y <= cyy + 2; y++)
          for (let x = cxx - 2; x <= cxx + 2; x++) {
            if (x === sd.wall.x && y === sd.wall.y) continue;
            const ring = Math.abs(x - cxx) === 2 || Math.abs(y - cyy) === 2;
            const k = y * W + x;
            edits.set(
              k,
              ring
                ? { ...EMPTY_CELL, kind: 'wall', wall: plainWall(z, look.wall) }
                : {
                    ...EMPTY_CELL,
                    kind: 'floor',
                    wall: z.kit.trim,
                    floor: z.alt,
                    ceiling: look.ceiling,
                    floorHeight: h,
                    ceilingHeight: h + 8,
                    light: Math.max(10, look.light + RULES.light.secret),
                    door: null,
                    secret: true,
                  },
            );
          }
        f = { ...f, cells: f.cells.map((c, k) => edits.get(k) ?? c) };
        // The way in: a door that looks like the wall, but in the accent texture (the hint).
        f = updateCells(f, [sd.wall.y * W + sd.wall.x], (c) => ({
          ...c,
          kind: 'floor',
          floor: inside!.floor,
          ceiling: look.ceiling,
          floorHeight: h,
          ceilingHeight: h + 8,
          wall: look.wall,
          light: inside!.light,
          door: { key: null, texture: z.accent !== look.wall ? z.accent : z.kit.trim },
          secret: true,
        }));
        const reward = n === 0 && strongest && strongest.tier >= 3 && !versus ? `weapon_${strongest.id}` : rewards[n % rewards.length];
        put(reward, { x: cxx, y: cyy });
        if (n % 2 === 1) {
          put('pickup_health', { x: cxx + (sd.dx === 0 ? 1 : 0), y: cyy + (sd.dy === 0 ? 1 : 0) });
        }
        stats.secrets++;
        // Keep the way in clear of everything placed after (landmarks, lamps, scenes use doorGrid).
        for (const p of [sd.wall, { x: sd.wall.x - sd.dx, y: sd.wall.y - sd.dy }])
          for (let y = p.y - 1; y <= p.y + 1; y++) for (let x = p.x - 1; x <= p.x + 1; x++) if (x >= 0 && y >= 0 && x < W && y < H) doorGrid[y * W + x] = 1;
        closets.push({ x: cxx, y: cyy });
        closetRooms.push(a.id);
        // Designed maps: a visible clue, light spilling round the odd panel.
        if (designed) pool({ x: sd.wall.x - sd.dx, y: sd.wall.y - sd.dy }, 1, 12);
        // (Straightforward: the panel itself stays as dim as the closet: a side way is never lit brighter than the way on.)
        if (i.guide)
          f = updateCells(f, [sd.wall.y * W + sd.wall.x], (c) => ({ ...c, light: Math.min(c.light, Math.max(10, look.light + RULES.light.secret)) }));
        return true;
      }
    }
    return false;
  }

  // ---------------------------------------------------------------- landmarks, lamps, scenes and notes
  const landmarkAt: { area: number; at: CellPos }[] = [];
  for (let z = 0; z < plan.zones; z++) {
    const inZone = areas.filter((a) => a.zone === z && (!plan.mirrored || a.rect.x < half));
    const hub = inZone.find((a) => a.role === 'hub') ?? [...inZone].sort((p, q) => q.rect.w * q.rect.h - p.rect.w * p.rect.h || p.id - q.id)[0];
    if (!hub) continue;
    const kit = built.zoneLooks[z].kit;
    const big = kit.landmarks.filter((x) => !getProp(x) || getProp(x)!.mount === 'stand');
    // In the hub and every other big room: off the middle (a third of the way to a corner), never dead centre.
    // (Straightforward: the rooms on the way on from 8 cells across as well: landmarks to steer by, owner spec 7.)
    const roomy = inZone.filter(
      (a) => a === hub || a.big || (a.kind === 'room' && ((a.rect.w >= 10 && a.rect.h >= 10) || (!!i.guide && a.main && a.rect.w >= 8 && a.rect.h >= 8))),
    );
    for (const a of roomy) {
      const c = centreOf(a.id);
      const toward = {
        x: c.x + (rng.chance(0.5) ? -1 : 1) * a.rect.w * rng.range(0.15, 0.3),
        y: c.y + (rng.chance(0.5) ? -1 : 1) * a.rect.h * rng.range(0.15, 0.3),
      };
      // (The nearest spot where it keeps clear of the ways through: a big piece is turned away from a doorway or lane.)
      // (Versus maps keep their one try: their layouts are pinned.)
      const first = byDist(spots(a.id), toward);
      const art = big.length && first.length ? rng.pick(big) : null;
      const p = art ? first.slice(0, versus ? 1 : 12).find((q) => deco(art, q)) : undefined;
      if (p) {
        stats.landmarks++;
        pool(p, 2, 10);
        landmarkAt.push({ area: a.id, at: p });
      }
    }
  }
  // Lamps: one or two per room against a wall, in pools of light.
  for (const a of areas) {
    if (plan.mirrored && a.rect.x >= half) continue;
    const kit = kitOf(a.id);
    if (!kit.lamps.length) continue;
    const n = (a.kind === 'room' ? (a.big || a.role === 'hub' ? 2 : 1) : 1) + (tune?.lamps ?? 0);
    const edge = spots(a.id, { edge: true });
    for (let k = 0; k < n && edge.length; k++) {
      const p = edge.splice(rng.int(0, edge.length - 1), 1)[0];
      const lamp = rng.pick(kit.lamps);
      if (getProp(lamp)?.mount === 'ceiling' || getProp(lamp)?.mount === 'ceiling_flat') {
        if (!deco(lamp, p)) continue;
      } else if (!deco(lamp, p)) continue;
      stats.lamps++;
      pool(p, 2, 14);
    }
  }
  // Dark corners: rooms are dimmer where two walls meet, away from their lamps (light and dark taking turns).
  {
    const idx: number[] = [];
    for (const a of areas) {
      if (a.kind !== 'room') continue;
      const r = a.rect;
      for (const [cx2, cy2, sx, sy] of [
        [r.x + 1, r.y + 1, 1, 1],
        [r.x + r.w - 2, r.y + 1, -1, 1],
        [r.x + 1, r.y + r.h - 2, 1, -1],
        [r.x + r.w - 2, r.y + r.h - 2, -1, -1],
      ])
        for (let dy = 0; dy < 2; dy++)
          for (let dx = 0; dx < 2 - dy; dx++) {
            const x = cx2 + dx * sx;
            const y = cy2 + dy * sy;
            if (built.owner[y * W + x] === a.id) idx.push(y * W + x);
          }
    }
    f = updateCells(f, idx, (c) => (c.kind === 'floor' && !c.door ? { ...c, light: Math.max(6, c.light - 14) } : c));
  }
  // Notes written about the place (designed maps): their kinds, a room's name, a room near one, the landmark's name.
  const nrng = rng.fork('notes');
  const noteKinds: NoteKind[] = nrng.chance(0.5) ? ['log', 'letter', 'log', 'order'] : ['log', 'order', 'log', 'letter'];
  const roomName = (a: (typeof areas)[number]) => {
    const pr = ROOM_PRESETS.find((x) => x.id === built.looks[a.id]?.preset);
    return (pr?.name ?? (a.kind === 'yard' ? 'yard' : a.kind === 'cave' ? 'caves' : 'room')).replace(/\s*\(.*?\)/g, '').toLowerCase();
  };
  const sideOf = (a: (typeof areas)[number]) => {
    const near = plan.links.filter((l) => l.a === a.id || l.b === a.id).map((l) => areas[l.a === a.id ? l.b : l.a]);
    return near.length ? near[nrng.int(0, near.length - 1)] : undefined;
  };
  const landmarkName = () => {
    const t = landmarkAt.length
      ? f.things.find((x) => x.type === 'decoration' && Math.floor(x.x) === landmarkAt[0].at.x && Math.floor(x.y) === landmarkAt[0].at.y)
      : undefined;
    const nm = t ? getProp(String(t.props.art ?? ''))?.name : undefined;
    return nm ? nm.toLowerCase() : undefined;
  };
  // Designed maps: a note that points at a real secret (in a room on the way, not the secret's own), and one that
  // warns of the first set piece (in the quiet room before it).
  if (designed && i.placeInfo && !i.story?.documents.length && i.notes !== false) {
    const lay = (a: (typeof areas)[number], kind: NoteKind, about: (typeof areas)[number]) => {
      const free = spots(a.id, { edge: true });
      const p = free.length ? free[nrng.int(0, free.length - 1)] : undefined;
      const id = p ? put('document', p, 0, {}) : null;
      if (id && p) {
        notes.push({ thing: id, ...writeNote(kind, { ...i.placeInfo!, room: roomName(a), about: roomName(about), landmark: landmarkName() }, nrng) });
        pool(p, 1, 8);
      }
    };
    const room0 = closetRooms[0];
    if (room0 !== undefined) {
      const sec = areas[room0];
      const host =
        mainOrder.find((a) => a.id !== room0 && a.id !== startArea && a.depth <= sec.depth && quiet.has(a.id)) ?? mainOrder.find((a) => a.id !== room0);
      if (host) lay(host, 'secret', sec);
    }
    const fight = mainOrder.find((a) => beats.get(a.id) === 'set');
    if (fight) {
      const idx = mainOrder.indexOf(fight);
      const host = mainOrder
        .slice(0, idx)
        .reverse()
        .find((a) => a.id !== startArea && quiet.has(a.id));
      if (host) lay(host, 'warning', fight);
    }
  }
  // Staged scenes: a cluster of the theme's scene pieces, with a note to read (campaign and co-op).
  if (!versus) {
    const sceneAreas = areas.filter((a) => (a.role === 'side' || a.role === 'path' || a.role === 'key') && a.id !== startArea);
    const wanted = Math.min(sceneAreas.length, Math.max(1, plan.zones + (i.complexity >= 3 ? 1 : 0)));
    const chosen = [...sceneAreas].sort((p, q) => (hash(`${p.id}${rngTag}`) % 997) - (hash(`${q.id}${rngTag}`) % 997)).slice(0, wanted);
    for (const a of chosen) {
      const kit = kitOf(a.id);
      const free = spots(a.id);
      if (free.length < 4) continue;
      const centre = rng.pick(free);
      const near = byDist(free, centre).slice(0, RULES.detail.scene);
      // An intact place has no bodies yet; a brief with its own documents gets no generic note.
      const scene = tune?.noBodies ? kit.scene.filter((x) => !BODY_PROPS.test(x)) : kit.scene;
      near.forEach((p, k) => {
        if (k === 0 && !i.story?.documents.length && i.notes !== false) {
          const id = put('document', p, 0, {});
          if (id && i.placeInfo) {
            // Designed maps: a note about this place and its rooms, each a different kind.
            const kind = noteKinds[notes.length % noteKinds.length];
            const about = kind === 'order' ? (areas[plan.exit ?? a.id] ?? a) : (sideOf(a) ?? a);
            notes.push({ thing: id, ...writeNote(kind, { ...i.placeInfo, room: roomName(a), about: roomName(about), landmark: landmarkName() }, nrng) });
          } else if (id) notes.push({ thing: id, title: `${kit.theme.name} note`, text: rng.pick(kit.theme.notes) });
        } else if (scene.length) deco(scene[k % scene.length], p);
      });
      pool(centre, 1, 8);
      stats.scenes++;
    }
  }

  if (i.guide && !versus) signTheWay();
  if (tune && !versus) dressForBrief();
  if (designed) triggerAmbushes();
  // LVL (PROG's 10,401-map run: one campaign refused for too little ammunition): the ammunition never ends below the
  // check's minimum. What the budget could not place (no room near a fight, the last fights' share) goes in the main
  // route's areas near their way in, the gap kept where it can be.
  if (!versus && stats.enemyHealth > 0 && ammoKinds.length) {
    const want = RULES.ammoRange[0] * (ammoShareFor(i.mode, i.difficulty) / RULES.ammoShare) * stats.enemyHealth * 1.05;
    // (The smallest pickup: the least over the minimum, never a flood.)
    const k = ammoKinds[0];
    for (const a of [...mainOrder, ...supplyAreas]) {
      if (stats.ammoDamage >= want) break;
      const here = byDist(spots(a.id), entryOf(a.id));
      for (let p = takeSpot(here) ?? here.shift(); p && stats.ammoDamage < want; p = takeSpot(here) ?? here.shift())
        if (putSupply(`ammo_${k.t}`, p)) stats.ammoDamage += k.d;
    }
  }
  // LVX (owner's level-design brief: a dead end has a reason to go there; floors above are never left empty): a room off
  // the way on with only one way in that still holds nothing worth finding gets one small reward at its far end
  // (ammunition for a weapon the player has, a health vial or a helmet, in turn), and so does a part of a floor above
  // with nothing on it. From their own random stream, after everything else, so nothing else on the map moves.
  if (!versus) {
    const sr = rng.fork('side-rewards');
    const WORTH = /^(pickup_|ammo_|weapon_|power_|key_|document$|artifact$|charger$|medic_station$|npc$|terminal$)/;
    const kinds = ['ammo', 'pickup_vial', 'pickup_helmet'];
    let turn = sr.int(0, kinds.length - 1);
    const nextReward = () => {
      const k = kinds[turn++ % kinds.length];
      return k !== 'ammo' ? k : ammoKinds.length ? `ammo_${sr.pick(ammoKinds).t}` : 'pickup_vial';
    };
    const account = (type: string) => {
      stats.sideRewards = (stats.sideRewards ?? 0) + 1;
      if (type === 'pickup_vial') stats.health += 10;
      else if (type.startsWith('ammo_')) stats.ammoDamage += ammoKinds.find((k) => `ammo_${k.t}` === type)?.d ?? 0;
    };
    const ways = (id: number) => plan.links.filter((l) => l.a === id || l.b === id).length;
    const held = new Set<number>();
    for (const t of f.things) if (WORTH.test(t.type)) held.add(built.owner[Math.floor(t.y) * W + Math.floor(t.x)]);
    for (const a of areas) {
      if (a.main || a.id === startArea || a.id === plan.exit || a.role === 'boss' || ways(a.id) !== 1 || held.has(a.id)) continue;
      const here = byDist(spots(a.id), entryOf(a.id), true);
      const p = takeSpot(here) ?? here[0];
      if (!p) continue;
      const type = nextReward();
      if (putSupply(type, p)) account(type);
    }
    if (upper && built.storeys)
      for (const part of built.storeys) {
        const uf = upper[part.floor - 1];
        if (!uf || !part.cells.length) continue;
        const mine = new Set(part.cells);
        if (uf.things.some((t) => WORTH.test(t.type) && mine.has(Math.floor(t.y) * W + Math.floor(t.x)))) continue;
        const near = byKeep(part.keep);
        const taken = new Set<number>(uf.things.map((t) => Math.floor(t.y) * W + Math.floor(t.x)));
        const at = byDist(
          part.cells.filter((k) => !near.has(k) && !taken.has(k)).map((k) => ({ x: k % W, y: Math.floor(k / W) })),
          landingOf(part),
          true,
        )[0];
        if (!at) continue;
        const type = nextReward();
        const before = uf.things.length;
        const nf = placeThing(uf, type as Exclude<ThingType, 'player_start'>, at, 0, nid(), {});
        if (nf.things.length <= before) continue;
        upper[part.floor - 1] = nf;
        account(type);
      }
  }
  if (i.crumbs && !versus) {
    crumbVials();
    dropCrumbs();
  }
  // DENS (S2): the safety pass once more at the end: a solid prop put down after it (a scene, a landmark, a secret's
  // reward) may stand where an enemy's body is. As above, only an enemy that now fails a rule moves.
  if (PLACE_SAFETY.on && enemiesWanted) settleFoes();
  return { floor: f, events, notes, people, stats, ...(upper ? { upper } : {}) };

  /**
   * Designed combat: what sets each hidden squad off, varied. A holdout starts once the player is well into the room;
   * an ambush when a weapon or supply in its room is taken, a note there is read, a door into it is opened, or the
   * player reaches its middle. In horror (or a dread brief) the lights drop as well.
   */
  /**
   * LVL (owner spec 7, guidance): where the main route has a side way, a sign on the wall beside the way on, its arrow
   * pointing at it; the last one before the exit says so. In the theme's own style (stencilled boards in a base, a
   * scrawl in a ruin, carved stone in a castle); none in the wild. A few per map, not a theme park.
   */
  function signTheWay(): void {
    const NONE = new Set(['wilderness']);
    const RUIN = new Set(['horror', 'zombie', 'postapoc']);
    const OLD = new Set(['fantasy', 'ancient']);
    const most = i.size === 'small' ? 2 : i.size === 'medium' ? 3 : 4;
    const signed = new Set<number>();
    // The places a walk goes through, as the nav test sees them (DQA-28): each area, each piece of floor of no area
    // (a corridor) and each run of door cells of no area (a doorway).
    const CORRIDOR = 100000;
    const DOORWAY = 200000;
    const placeOf = new Int32Array(W * H).fill(-1);
    {
      const walk = (k: number) => f.cells[k].kind === 'floor' && !f.cells[k].window;
      for (let k = 0; k < W * H; k++) if (walk(k) && built.owner[k] >= 0) placeOf[k] = built.owner[k];
      let corridors = 0;
      let doorways = 0;
      for (let k0 = 0; k0 < W * H; k0++) {
        if (!walk(k0) || placeOf[k0] >= 0) continue;
        const door = !!f.cells[k0].door;
        const id = door ? DOORWAY + doorways++ : CORRIDOR + corridors++;
        placeOf[k0] = id;
        for (const stack = [k0]; stack.length;) {
          const k = stack.pop()!;
          const x = k % W;
          const y = (k / W) | 0;
          for (const [dx, dy] of N4) {
            const nx = x + dx;
            const ny = y + dy;
            const n = ny * W + nx;
            if (nx < 0 || ny < 0 || nx >= W || ny >= H || placeOf[n] >= 0 || !walk(n) || built.owner[n] >= 0 || !!f.cells[n].door !== door) continue;
            placeOf[n] = id;
            stack.push(n);
          }
        }
      }
    }
    const placeLight = new Map<number, [number, number]>();
    for (let k = 0; k < W * H; k++)
      if (placeOf[k] >= 0) {
        const s0 = placeLight.get(placeOf[k]) ?? [0, 0];
        placeLight.set(placeOf[k], [s0[0] + f.cells[k].light, s0[1] + 1]);
      }
    const lightOf = (z: number) => {
      const s0 = placeLight.get(z);
      return s0 ? s0[0] / s0[1] : 0;
    };
    const signedPlaces = new Set<number>();
    /** Where the signs are, by place (a junction is marked only by a sign near its own way out). */
    const signsAt: { z: number; p: CellPos }[] = [];
    /**
     * A sign in place `z` near the cell the walk leaves it by (`inside`, going `d`), on a wall, its arrow along the way
     * on: in a room on the wall beside the way out, in a corridor on a side wall. `theme` from area `ta`.
     */
    const hang = (z: number, ta: number, inside: CellPos, d: readonly [number, number], last: boolean, edge: CellPos[] = [inside]): boolean => {
      const theme = kitOf(ta).theme.id;
      const [dx, dy] = d;
      const right = [-dy, dx];
      const spots0: { p: CellPos; w: readonly [number, number]; icon: string }[] = [];
      // Beside the way out, facing the wall it is in (rooms).
      for (const k of [1, -1, 2, -2])
        spots0.push({ p: { x: inside.x + k * right[0], y: inside.y + k * right[1] }, w: d, icon: k > 0 ? 'arrow_left' : 'arrow_right' });
      // On a side wall a step or two before the way out (corridors and narrow rooms): the arrow along the way on.
      for (const back of [0, 1, 2])
        for (const sgn of [1, -1]) {
          const w = [sgn * right[0], sgn * right[1]] as const;
          // (The reader faces the wall: the way on is to their left when it runs opposite to their right hand.)
          const rr = [-w[1], w[0]];
          spots0.push({ p: { x: inside.x - back * dx, y: inside.y - back * dy }, w, icon: rr[0] === dx && rr[1] === dy ? 'arrow_right' : 'arrow_left' });
        }
      // Else any wall within three cells of it: beside the way out (the arrow to its side), or a side wall (along the way on).
      for (let yy = -3; yy <= 3; yy++)
        for (let xx = -3; xx <= 3; xx++) {
          const p = { x: inside.x + xx, y: inside.y + yy };
          const side = xx * right[0] + yy * right[1];
          if (side) spots0.push({ p, w: d, icon: side > 0 ? 'arrow_left' : 'arrow_right' });
          for (const sgn of [1, -1]) {
            const w = [sgn * right[0], sgn * right[1]] as const;
            spots0.push({ p, w, icon: -w[1] === dx && w[0] === dy ? 'arrow_right' : 'arrow_left' });
          }
        }
      // (In the wild: a carved trail stone.)
      const stone = OLD.has(theme) || NONE.has(theme);
      const words = NONE.has(theme)
        ? 'TRAIL'
        : OLD.has(theme)
          ? last
            ? 'THE WAY OUT'
            : 'ONWARD'
          : last && !RUIN.has(theme)
            ? 'EXIT'
            : last
              ? 'OUT'
              : 'THIS WAY';
      const template = stone ? 'stone' : RUIN.has(theme) ? 'scrawl' : last ? 'exit' : theme === 'scifi' ? 'sector' : 'arrow';
      const near = (p: CellPos, all: boolean) => !(all ? edge : [inside]).some((e) => Math.max(Math.abs(p.x - e.x), Math.abs(p.y - e.y)) > 3);
      const free = (p: CellPos) =>
        p.x >= 1 && p.y >= 1 && p.x < W - 1 && p.y < H - 1 && placeOf[p.y * W + p.x] === z && plain(cell(p.x, p.y)) && !thingAt(p.x, p.y);
      // (Within 3 cells of every cell of the way out near it, `edge`, so a walk leaving by any of them passes it (DQA-28:
      // a wide opening); else within 3 of the cell this walk leaves by.)
      for (const { p, w, icon, all } of [...spots0.map((s) => ({ ...s, all: true })), ...spots0.map((s) => ({ ...s, all: false }))]) {
        if (!free(p) || !near(p, all)) continue;
        const wall = cell(p.x + w[0], p.y + w[1]);
        if (!wall || wall.kind === 'floor' || wall.door) continue;
        const angle = w[0] === 1 ? 0 : w[1] === 1 ? 90 : w[0] === -1 ? 180 : 270;
        if (!put('sign', p, angle, { template, text: words, icon, size: 'medium' })) continue;
        signedPlaces.add(z);
        signsAt.push({ z, p });
        if (z < CORRIDOR) signed.add(z);
        return true;
      }
      // DQA-28: open ground with no wall near the way out (a cave floor, a yard): the same sign on a post beside the
      // opening, its arrow straight on (a post is seen from every side, and never blocks the way).
      for (const all of [true, false])
        for (const k of [1, -1, 2, -2, 3, -3])
          for (const back of [0, 1, 2]) {
            const p = { x: inside.x + k * right[0] - back * dx, y: inside.y + k * right[1] - back * dy };
            if (!free(p) || !near(p, all)) continue;
            const angle = dx === -1 ? 0 : dy === -1 ? 90 : dx === 1 ? 180 : 270;
            if (!put('sign_post', p, angle, { template, text: words, icon: 'arrow_up', size: 'medium' })) continue;
            signedPlaces.add(z);
            signsAt.push({ z, p });
            if (z < CORRIDOR) signed.add(z);
            return true;
          }
      return false;
    };
    // DQA-28 (owner spec Block 3: the next goal within about three rooms, or clear cues all the way): the legs of the
    // way on as a player walks them, from everywhere walked so far to the next goal (each key, its door, then the
    // exit) with the keys held by then. On a long leg (more than two new rooms, a room's margin under the limit of
    // three) every junction is marked, by a brighter way on or a sign at it, and no two new rooms in a row go without
    // a sign (one a place at most; in the wild a trail stone).
    {
      /** `opened`: the switch-only doors open by then (their switches pulled). */
      const legGoals: { cells: number[]; held: number; door?: boolean; opened: Set<number> }[] = [];
      const areaCells = (a: number) => {
        const out: number[] = [];
        for (let k = 0; k < W * H; k++) if (built.owner[k] === a && cell(k % W, (k / W) | 0)?.kind === 'floor') out.push(k);
        return out;
      };
      const thingCell = (type: string) => {
        const t = f.things.find((q) => q.type === type);
        return t ? [Math.floor(t.y) * W + Math.floor(t.x)] : null;
      };
      // Switch legs (DQA-28): with no way to the exit yet, a player (and the nav measure's bot, bot.ts) goes for the
      // nearest of the key it lacks and the switches not yet pulled, so a shortcut's switch nearer than the next key is
      // a goal of its own, signed like a key's leg, and its door is open from then on.
      const switches = f.things
        .filter((t) => t.type === 'switch' && (t.links ?? []).length)
        .map((t) => ({ id: t.id, k: Math.floor(t.y) * W + Math.floor(t.x), doors: (t.links ?? []).map((p) => Math.floor(p.y) * W + Math.floor(p.x)) }));
      const exitCells = thingCell('exit') ?? (plan.exit !== null ? areaCells(plan.exit) : []);
      const opened = new Set<number>();
      const pulled = new Set<string>();
      let at0 = start.y * W + start.x;
      /** Walking steps from `src` with these keys and switch-only doors open (the legs' own rules, below). */
      const stepsFrom = (src: number, held: Set<string>) => {
        const d = new Int32Array(W * H).fill(-1);
        d[src] = 0;
        const q = [src];
        for (let h = 0; h < q.length; h++) {
          const k = q[h];
          const x = k % W;
          for (const n of [x + 1 < W ? k + 1 : -1, x > 0 ? k - 1 : -1, k + W < W * H ? k + W : -1, k >= W ? k - W : -1]) {
            if (n < 0 || d[n] >= 0) continue;
            const c = f.cells[n];
            if (!c || c.kind !== 'floor' || c.window || c.secret || (c.door && ((c.door.remote && !opened.has(n)) || (c.door.key && !held.has(c.door.key)))))
              continue;
            if (!f.cells[k].lift && !c.lift && c.floorHeight - f.cells[k].floorHeight > MAX_STEP_UP) continue;
            d[n] = d[k] + 1;
            q.push(n);
          }
        }
        return d;
      };
      const detours = (held: Set<string>, target: number[]) => {
        if (!switches.length) return;
        for (let tries = 0; tries < switches.length; tries++) {
          const d = stepsFrom(at0, held);
          if (exitCells.some((k) => d[k] >= 0)) return;
          const far = Math.min(...target.map((k) => (d[k] >= 0 ? d[k] : Infinity)));
          const sw = switches.filter((s) => !pulled.has(s.id) && d[s.k] >= 0 && d[s.k] < far).sort((p, q) => d[p.k] - d[q.k])[0];
          if (!sw) return;
          pulled.add(sw.id);
          legGoals.push({ cells: [sw.k], held: held.size, opened: new Set(opened) });
          for (const k of sw.doors) opened.add(k);
          at0 = sw.k;
        }
      };
      plan.keys.forEach((k, z) => {
        const cells = thingCell(`key_${k.key}`) ?? areaCells(k.area);
        detours(new Set(plan.keys.slice(0, z).map((q) => q.key)), cells);
        legGoals.push({ cells, held: z, opened: new Set(opened) });
        if (cells.length) at0 = cells[0];
        const door = built.openings.find((o) => o.link === k.gate);
        if (door) legGoals.push({ cells: [door.at.y * W + door.at.x], held: z + 1, door: true, opened: new Set(opened) });
      });
      if (plan.exit !== null) legGoals.push({ cells: exitCells, held: plan.keys.length, opened: new Set(opened) });
      const walkedCells = new Uint8Array(W * H);
      walkedCells[start.y * W + start.x] = 1;
      const waysOf = new Map<number, Set<number>>();
      for (const g of legGoals) {
        const held = new Set(plan.keys.slice(0, g.held).map((k) => k.key));
        const open = (k: number) => {
          const c = f.cells[k];
          return (
            !!c && c.kind === 'floor' && !c.window && !c.secret && (!c.door || ((!c.door.remote || g.opened.has(k)) && (!c.door.key || held.has(c.door.key))))
          );
        };
        // (A step from one cell to the next: up at most a step-up, down any drop; lifts either way.)
        const step = (from: number, to: number) =>
          !!f.cells[from].lift || !!f.cells[to].lift || f.cells[to].floorHeight - f.cells[from].floorHeight <= MAX_STEP_UP;
        // (In N4's order. DQA-31: no arrays made per step, the walks here are hot.)
        const near4 = (k: number) => {
          const x = k % W;
          const out: number[] = [];
          if (x + 1 < W) out.push(k + 1);
          if (x > 0) out.push(k - 1);
          if (k + W < W * H) out.push(k + W);
          if (k >= W) out.push(k - W);
          return out;
        };
        const dist = new Int32Array(W * H).fill(-1);
        const q = [...g.cells];
        for (const k of q) dist[k] = 0;
        for (let h = 0; h < q.length; h++) for (const n of near4(q[h])) if (dist[n] < 0 && open(n) && step(n, q[h])) ((dist[n] = dist[q[h]] + 1), q.push(n));
        const been = new Set<number>();
        let from = -1;
        for (let k = 0; k < W * H; k++)
          if (walkedCells[k]) {
            if (built.owner[k] >= 0) been.add(built.owner[k]);
            if (dist[k] >= 0 && (from < 0 || dist[k] < dist[from])) from = k;
          }
        if (from < 0) continue;
        // The walk, down the distances to the goal.
        const trail = [from];
        for (let k = from; dist[k] > 0;) {
          const nx = near4(k).find((n) => dist[n] === dist[k] - 1 && step(k, n));
          if (nx === undefined) break;
          trail.push((k = nx));
        }
        // (A door is opened from the cell before it: the next walk starts there, where the player stands, DQA-28.)
        for (const k of g.door ? trail.slice(0, -1) : trail) walkedCells[k] = 1;
        const segs: { z: number; last: number }[] = [];
        trail.forEach((k, t) => {
          const z = placeOf[k];
          const top = segs[segs.length - 1];
          if (top && top.z === z) top.last = t;
          else segs.push({ z, last: t });
        });
        const fresh = new Set(segs.map((sg) => sg.z).filter((z) => z >= 0 && z < CORRIDOR && !been.has(z)));
        // (Two new rooms: its junctions are marked as well, the nav measure's walk can find three where this one finds two.)
        if (fresh.size <= 1) continue;
        const long = fresh.size > 2;
        const goalPlace = segs[segs.length - 1].z;
        const toExit = plan.exit !== null && g.cells.some((k) => built.owner[k] === plan.exit);
        // (Every place next to it counts as a way out, open now or not, a step up or not: a junction is never missed,
        // and the way on is called brighter only when it is brighter than all of them.)
        const waysOut = (z: number) => {
          let ways = waysOf.get(z);
          if (!ways) {
            ways = new Set<number>();
            for (let k = 0; k < W * H; k++) if (placeOf[k] === z) for (const n of near4(k)) if (placeOf[n] >= 0 && placeOf[n] !== z) ways.add(placeOf[n]);
            waysOf.set(z, ways);
          }
          return new Set(ways);
        };
        /** The cells of place `z` by the way out to `nz` within 2 of `inside` (a wide opening is left by any of them). */
        const edgeOf = (z: number, nz: number, inside: CellPos): CellPos[] => {
          const out: CellPos[] = [];
          for (let y = Math.max(0, inside.y - 2); y <= Math.min(H - 1, inside.y + 2); y++)
            for (let x = Math.max(0, inside.x - 2); x <= Math.min(W - 1, inside.x + 2); x++)
              if (placeOf[y * W + x] === z && near4(y * W + x).some((n) => placeOf[n] === nz)) out.push({ x, y });
          return out.length ? out : [inside];
        };
        /** A sign of place `z` within 3 of every cell of the way out. */
        const signedAt = (z: number, edge: CellPos[]) =>
          signsAt.some((s0) => s0.z === z && edge.every((e) => Math.max(Math.abs(s0.p.x - e.x), Math.abs(s0.p.y - e.y)) <= 3));
        // The area a sign takes its look from: the place's own, else the last area walked through.
        let lastArea = built.owner[from] >= 0 ? built.owner[from] : startArea;
        let run = 0;
        let pending = false;
        const counted = new Set<number>();
        segs.forEach((sg, j) => {
          if (sg.z < 0) return;
          if (sg.z < CORRIDOR) lastArea = sg.z;
          const isLast = j === segs.length - 1;
          const k0 = trail[sg.last];
          const k1 = trail[sg.last + 1];
          const inside = { x: k0 % W, y: (k0 / W) | 0 };
          const d = k1 !== undefined ? ([(k1 % W) - inside.x, ((k1 / W) | 0) - inside.y] as const) : null;
          const edge = k1 !== undefined ? edgeOf(sg.z, placeOf[k1], inside) : [inside];
          const sign = (): boolean => !!d && hang(sg.z, lastArea, inside, d, toExit && dist[k1] <= 40, edge);
          // A junction: two or more ways on, besides the way in; marked by a clearly brighter way on, else a sign.
          if (!isLast && sg.z !== goalPlace && d) {
            const ways = waysOut(sg.z);
            if (j > 0) ways.delete(segs[j - 1].z);
            const next = segs[j + 1].z;
            const others = [...ways].filter((w) => w !== next);
            // (A sign the place already has for another way out does not mark this one: one within 3 of it does.)
            const near = signedAt(sg.z, edge);
            if (ways.size >= 2 && !others.every((o) => lightOf(next) > lightOf(o) + 2) && !near) sign();
          }
          // No more than two new rooms in a row without a sign (one in a corridor counts for the next room).
          if (sg.z >= CORRIDOR) {
            if (signedPlaces.has(sg.z)) pending = true;
            return;
          }
          if (been.has(sg.z) || counted.has(sg.z)) return;
          counted.add(sg.z);
          if (long && !signedPlaces.has(sg.z) && !pending && run >= 1 && !isLast) sign();
          run = signedPlaces.has(sg.z) || pending ? 0 : run + 1;
          pending = false;
        });
        // Not only this walk: every way about as short (a player, or the nav measure, can take another where two ways
        // are as long) has the junctions on it marked too, at each way out towards the goal.
        const fromD = new Int32Array(W * H).fill(-1);
        fromD[from] = 0;
        const q2 = [from];
        for (let h = 0; h < q2.length; h++)
          for (const n of near4(q2[h])) if (fromD[n] < 0 && open(n) && step(q2[h], n)) ((fromD[n] = fromD[q2[h]] + 1), q2.push(n));
        const outs = new Map<string, { z: number; k0: number; k1: number }>();
        for (let k = 0; k < W * H; k++) {
          const z = placeOf[k];
          if (z < 0 || z === goalPlace || fromD[k] < 0 || dist[k] < 0 || fromD[k] + dist[k] > dist[from] + 6) continue;
          for (const n of near4(k)) {
            if (dist[n] !== dist[k] - 1 || placeOf[n] < 0 || placeOf[n] === z || !step(k, n)) continue;
            const tag = `${z}>${placeOf[n]}`;
            const o = outs.get(tag);
            if (!o || dist[k] < dist[o.k0]) outs.set(tag, { z, k0: k, k1: n });
          }
        }
        for (const { z, k0, k1 } of outs.values()) {
          const ways = waysOut(z);
          if (ways.size < (placeOf[from] === z ? 2 : 3)) continue;
          const next = placeOf[k1];
          if ([...ways].every((o) => o === next || lightOf(next) > lightOf(o) + 2)) continue;
          const inside = { x: k0 % W, y: (k0 / W) | 0 };
          const edge = edgeOf(z, next, inside);
          if (signedAt(z, edge)) continue;
          const d = [(k1 % W) - inside.x, ((k1 / W) | 0) - inside.y] as const;
          hang(z, z < CORRIDOR ? z : ([...ways].find((w) => w < CORRIDOR) ?? startArea), inside, d, toExit && dist[k1] <= 40, edge);
        }
      }
    }
    let placed = 0;
    const sides = (a: number) => plan.links.filter((l) => (l.a === a || l.b === a) && l.kind === 'open' && !areas[l.a === a ? l.b : l.a].main).length;
    // The walk to each goal (a zone's key, else the exit), with the keys held by then: the sign marks the shortest way
    // there, which is the way the player should take (QA2: not the plan's way when a shorter one exists).
    const walks = new Map<string, Int32Array>();
    const walkTo = (goal: number, zone: number): Int32Array => {
      const tag = `${goal}|${zone}`;
      const had = walks.get(tag);
      if (had) return had;
      const held = new Set(plan.keys.slice(0, zone).map((k) => k.key));
      const open = (k: number) => {
        const c = f.cells[k];
        return !!c && c.kind === 'floor' && !c.secret && (!c.door || (!c.door.remote && (!c.door.key || held.has(c.door.key))));
      };
      const dist = new Int32Array(W * H).fill(-1);
      const q: number[] = [];
      for (let k = 0; k < W * H; k++) if (built.owner[k] === goal && open(k)) ((dist[k] = 0), q.push(k));
      for (let h = 0; h < q.length; h++) {
        const k = q[h];
        const x = k % W;
        const y = (k / W) | 0;
        for (const [dx, dy] of N4) {
          const nx = x + dx;
          const ny = y + dy;
          const n = ny * W + nx;
          if (nx < 0 || ny < 0 || nx >= W || ny >= H || dist[n] >= 0 || !open(n)) continue;
          dist[n] = dist[k] + 1;
          q.push(n);
        }
      }
      walks.set(tag, dist);
      return dist;
    };
    const route = mainOrder.filter((a) => a.role !== 'exit');
    for (const a of route) {
      if (placed >= most || !sides(a.id) || signed.has(a.id)) continue;
      const theme = kitOf(a.id).theme.id;
      if (NONE.has(theme)) continue;
      const keyHere = plan.keys[a.zone]?.area;
      const goal = keyHere !== undefined && keyHere !== a.id ? keyHere : plan.exit;
      if (goal === null || goal === undefined || goal === a.id) continue;
      const dist = walkTo(goal, a.zone);
      const inRoom = (x: number, y: number) => x >= 0 && y >= 0 && x < W && y < H && built.owner[y * W + x] === a.id && cell(x, y)?.kind === 'floor';
      // The room's ways out (a doorway or a corridor's first cell next to its floor); the one nearest the goal.
      let at: CellPos | null = null;
      let d: readonly [number, number] | undefined;
      let ways = 0;
      let best = Infinity;
      const r = a.rect;
      for (let y = Math.max(0, r.y - 1); y <= Math.min(H - 1, r.y + r.h); y++)
        for (let x = Math.max(0, r.x - 1); x <= Math.min(W - 1, r.x + r.w); x++) {
          if (inRoom(x, y) || dist[y * W + x] < 0) continue;
          const from = N4.find(([dx, dy]) => inRoom(x - dx, y - dy));
          if (!from) continue;
          ways++;
          if (dist[y * W + x] < best) ((best = dist[y * W + x]), (at = { x, y }), (d = from));
        }
      // (Only where there is a choice: one way out needs no sign.)
      if (!at || !d || ways < 2) continue;
      if (hang(a.id, a.id, { x: at.x - d[0], y: at.y - d[1] }, d, goal === plan.exit && best <= 40)) placed++;
    }
  }

  /**
   * LVL (owner spec 7, the Breadcrumbs option): a trail to follow: a small health vial just inside each room on the way
   * on, and halfway along a long corridor to it. No dice: the rest of the map is the same with it or without.
   */
  /**
   * THEMEV (found 2026-12-11: Breadcrumbs "changes nothing else" failed when a vial took a cell a decoration would
   * have had): the small vial beside each extra weapon's health pack, put down after everything else, beside it.
   */
  function crumbVials(): void {
    for (const s of crumbSites) {
      const here = byDist(spots(s.area), s.p);
      const q = takeSpot(here) ?? here.find((r) => Math.hypot(r.x - s.p.x, r.y - s.p.y) >= 1.5 && !thingAt(r.x, r.y));
      if (q && putSupply('pickup_vial', q)) stats.health += 10;
    }
  }

  function dropCrumbs(): void {
    let left = 12;
    for (const b of mainOrder) {
      if (b.id === startArea || left <= 0) continue;
      const li = plan.links.findIndex((l) => {
        const a = l.a === b.id ? l.b : l.b === b.id ? l.a : -1;
        return a >= 0 && l.kind !== 'shortcut' && areas[a].main && areas[a].depth < b.depth;
      });
      const o = li >= 0 ? built.openings.find((op) => op.link === li) : undefined;
      if (!o) continue;
      const mid = o.corridor[Math.floor(o.corridor.length / 2)];
      if (o.corridor.length >= 6 && mid && plain(cell(mid.x, mid.y)) && !nearSolid(mid.x, mid.y) && put('pickup_vial', mid)) left--;
      const p = byDist(spots(b.id), o.at).find((q) => Math.hypot(q.x - o.at.x, q.y - o.at.y) <= 4);
      if (p && left > 0 && put('pickup_vial', p)) left--;
    }
  }

  function triggerAmbushes() {
    const trng = rng.fork('triggers');
    const inside = (t: { x: number; y: number }, area: number) => {
      const k = Math.floor(t.y) * W + Math.floor(t.x);
      return built.owner[k] === area;
    };
    for (const amb of ambushes) {
      if (events.some((e) => e.actions.some((a) => a.do === 'show' && amb.ids.includes((a as { thing: string }).thing)))) continue;
      const a = areas[amb.area];
      const r = a.rect;
      const mid = {
        floor: f.id,
        x: r.x + Math.floor(r.w / 4),
        y: r.y + Math.floor(r.h / 4),
        w: Math.max(1, Math.ceil(r.w / 2)),
        h: Math.max(1, Math.ceil(r.h / 2)),
      };
      const item = f.things.find((t) => inside(t, a.id) && /^(weapon_|pickup_|ammo_)/.test(t.type));
      const doc = f.things.find((t) => inside(t, a.id) && t.type === 'document');
      const door = built.openings.find((o) => o.area === a.id && cell(o.at.x, o.at.y)?.door);
      // (LVL: never a trigger area over a quiet patch, when the room has another cue.)
      const overPatch = hushes.some(
        (h) => h.area === a.id && h.at.x + 1 >= mid.x && h.at.x - 1 < mid.x + mid.w && h.at.y + 1 >= mid.y && h.at.y - 1 < mid.y + mid.h,
      );
      const ways: [string, number][] = [
        ['middle', overPatch && ((item && amb.enc !== 'holdout') || doc || (door && amb.enc !== 'holdout')) ? 0 : amb.enc === 'holdout' ? 4 : 1.5],
        ['item', item && amb.enc !== 'holdout' ? 2 : 0],
        ['read', doc ? 2.5 : 0],
        ['door', door && amb.enc !== 'holdout' ? 1.5 : 0],
      ];
      // (LVL: what already sets something off on this map is less likely again, a key taken above all: one map, several
      // kinds of cue.)
      const had = new Set<string>(events.map((e) => e.trigger.kind));
      const kindOf: Record<string, string> = { middle: 'enter', item: 'pickup', read: 'read', door: 'door' };
      const how = trng.weighted(
        ways.map((w) => w[0]),
        ways.map((w) => w[1] * (had.has(kindOf[w[0]]) ? 0.25 : 1)),
      );
      const show = amb.ids.map((t) => ({ do: 'show' as const, thing: t }));
      const dark = kitOf(a.id).theme.id === 'horror' || (tune?.light ?? 0) <= -10;
      const actions: GameEvent['actions'] = dark && trng.chance(0.6) ? [...show, { do: 'light', level: 40 }] : show;
      const trigger: GameEvent['trigger'] =
        how === 'item' && item
          ? { kind: 'pickup', thing: item.id }
          : how === 'read' && doc
            ? { kind: 'read', thing: doc.id }
            : how === 'door' && door
              ? { kind: 'door', door: { floor: f.id, x: door.at.x, y: door.at.y } }
              : { kind: 'enter', area: mid };
      const name =
        how === 'item'
          ? 'Taking it sets them off'
          : how === 'read'
            ? 'Reading it sets them off'
            : how === 'door'
              ? 'The door wakes them'
              : amb.enc === 'holdout'
                ? 'Holdout: they come through the doors'
                : 'Ambush in the middle of the room';
      events.push({ id: `evt_ambush_${amb.area}`, name, trigger, actions, once: true });
    }
  }

  /** A mission brief's part: the place's condition, its documents, its people and the landmark's name. */
  function dressForBrief(): void {
    const br = rng.fork('brief');
    // The place's condition: decay, debris or overgrowth, a few pieces a room, away from the ways through.
    if (tune && tune.decay.length && tune.decayPerRoom > 0)
      for (const a of areas) {
        if (plan.mirrored && a.rect.x >= half) continue;
        const free = spots(a.id);
        for (let k = 0; k < tune.decayPerRoom + (a.big ? 1 : 0) && free.length; k++) {
          const p = free.splice(br.int(0, free.length - 1), 1)[0];
          deco(br.pick(tune.decay), p);
        }
      }
    const story = i.story;
    if (!story) return;
    const exitArea = plan.exit;
    // Essential documents on the main route, spread from the start towards the exit; optional ones in side rooms and
    // secret closets (never needed to finish the map).
    const essential = story.documents.filter((d) => d.essential);
    const optional = story.documents.filter((d) => !d.essential);
    const route = mainOrder.filter((a) => a.id !== exitArea || mainOrder.length === 1);
    const placeDoc = (d: BriefDocument, p: CellPos | undefined) => {
      if (!p) return false;
      const id = put('document', p, 0, {});
      if (!id) return false;
      notes.push({ thing: id, title: d.title, text: d.text, brief: d });
      pool(p, 1, 10);
      return true;
    };
    const near = (area: number) => {
      const e = entryOf(area);
      const edge = byDist(spots(area, { edge: true }), e);
      return [...edge.filter((q) => Math.hypot(q.x - e.x, q.y - e.y) >= 2), ...byDist(spots(area), e)];
    };
    essential.forEach((d, k) => {
      const a = route[Math.min(route.length - 1, Math.floor(((k + 0.5) / Math.max(1, essential.length)) * route.length))] ?? areas[startArea];
      if (!placeDoc(d, near(a.id)[0])) placeDoc(d, near(startArea)[0]);
    });
    const sideAreas = [...areas]
      .filter((a) => !a.main && a.id !== startArea)
      .sort((p, q) => Number(q.role === 'side') - Number(p.role === 'side') || p.depth - q.depth || p.id - q.id);
    const secretSpots = closets.flatMap((c) => [
      { x: c.x + 1, y: c.y },
      { x: c.x - 1, y: c.y },
    ]);
    optional.forEach((d, k) => {
      const side = sideAreas.length ? sideAreas[k % sideAreas.length] : null;
      const inSecret = k % 2 === 1 || !side ? secretSpots.find((q) => !thingAt(q.x, q.y)) : undefined;
      if (inSecret && placeDoc(d, inSecret)) return;
      if (side && placeDoc(d, near(side.id)[0])) return;
      placeDoc(d, near(route[route.length - 1]?.id ?? startArea)[0]);
    });
    // Friendly people: the first by the start, the others in quiet rooms on the way (else any room on it).
    const friends = story.characters.filter((c) => c.friendly && c.lines.length);
    const calm = [...quiet].map((id) => areas[id]).sort((p, q) => p.depth - q.depth || p.id - q.id);
    const homes = [areas[startArea], ...calm, ...mainOrder.filter((a) => a.id !== startArea && !calm.includes(a))];
    friends.forEach((c, k) => {
      const a = homes[Math.min(homes.length - 1, k)];
      const c0 = centreOf(a.id);
      const p = byDist(spots(a.id), c0).find((q) => Math.hypot(q.x - start.x, q.y - start.y) >= 2);
      if (!p) return;
      const id = put('npc', p, face(p, a.id === startArea ? start : entryOf(a.id)), { name: c.name.slice(0, 40), dialogue: '', color: k % 8 });
      if (id) {
        people.push({ thing: id, character: c });
        pool(p, 1, 8);
      }
    });
    // The landmark the map is built round: its name on a sign by the start zone's big piece.
    if (story.landmark) {
      const lm = landmarkAt[0];
      const area = lm?.area ?? mainOrder[Math.floor(mainOrder.length / 2)]?.id ?? startArea;
      const at = lm?.at ?? centreOf(area);
      const p = byDist(spots(area), at).find((q) => Math.hypot(q.x - at.x, q.y - at.y) >= 1.5);
      if (p && put('sign_post', p, face(p, entryOf(area)), { template: 'custom', text: story.landmark.slice(0, 60) })) pool(p, 1, 8);
    }
  }
}

/** A small stable hash of a string (for orders that must not depend on anything else). */
export function hash(s: string): number {
  let h = 2166136261;
  for (let k = 0; k < s.length; k++) {
    h ^= s.charCodeAt(k);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}
