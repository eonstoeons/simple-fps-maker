/**
 * Creature packs (docs/ASSET_PIPELINE.md, "Creatures"): reading and checking
 * src/assets/builtin/creatures/<pack>.json. Pure functions with no imports at
 * run time, so tools can use them too:
 *
 *   // node (24+ runs TypeScript files directly)
 *   import { creatureEntries } from '../src/assets/creatures.ts';
 *   creatureEntries(JSON.parse(text), 'animals-cats.json')  // [{ id, name, group, family, file, … }]
 *
 * A creature with a mistake (a missing frame, a number out of range) is left
 * out, and the mistake is reported with its pack and id. The game never sees it.
 */

export type CreatureGroup =
  'undead' | 'demons' | 'insects' | 'aliens' | 'mutants' | 'humans' | 'robots' | 'fantasy' | 'bosses' | 'animals' | 'dinosaurs' | 'people';

/** The editor's headings, in order. */
export const CREATURE_GROUPS: readonly { id: CreatureGroup; name: string }[] = [
  { id: 'undead', name: 'Undead' },
  { id: 'demons', name: 'Demons' },
  { id: 'insects', name: 'Insects' },
  { id: 'aliens', name: 'Aliens' },
  { id: 'mutants', name: 'Mutants' },
  { id: 'humans', name: 'Human enemies' },
  { id: 'robots', name: 'Robots' },
  { id: 'fantasy', name: 'Fantasy' },
  { id: 'bosses', name: 'Bosses' },
  { id: 'animals', name: 'Animals' },
  { id: 'dinosaurs', name: 'Dinosaurs' },
  { id: 'people', name: 'People' },
];

/** Genre packs a creature can belong to (the filter buttons above the list). */
export const GENRE_PACKS: readonly { id: string; name: string }[] = [
  { id: 'horror', name: 'Horror' },
  { id: 'boomer', name: 'Boomer shooter' },
  { id: 'military', name: 'Military' },
  { id: 'scifi', name: 'Sci-fi' },
  { id: 'fantasy', name: 'Fantasy' },
  { id: 'survival', name: 'Survival' },
  { id: 'ancient', name: 'Ancient' },
  { id: 'prehistoric', name: 'Prehistoric' },
  { id: 'urban', name: 'Urban' },
];

/**
 * hostile: attacks on sight. defensive: calm until hurt or crowded. skittish: runs from the player.
 * passive: wanders and grazes, runs when hurt. friendly: never attacks, runs from fights.
 */
export type Temper = 'hostile' | 'defensive' | 'skittish' | 'passive' | 'friendly';
export const TEMPERS: readonly Temper[] = ['hostile', 'defensive', 'skittish', 'passive', 'friendly'];
/** walk; fly (hovers, crosses gaps and water); swim (deep water only); static (never moves: turrets, plants). */
export type Moves = 'walk' | 'fly' | 'swim' | 'static';
export const MOVES: readonly Moves[] = ['walk', 'fly', 'swim', 'static'];
export type Blood = 'blood' | 'ichor' | 'oil' | 'none';
export type AttackKind = 'burst' | 'melee' | 'fireball' | 'leap' | 'volley';
const ATTACK_KINDS: readonly AttackKind[] = ['burst', 'melee', 'fireball', 'leap', 'volley'];
const MISSILES = ['fire', 'rocket', 'bolt'] as const;

/** Tempers that count as enemies: music tension, kill counts, "all killed" events. */
export const countsAsEnemy = (t: Temper): boolean => t === 'hostile' || t === 'defensive';

export interface CreatureSheet {
  file: string;
  cols: number;
  /** 1: 64 px cells, 2: 128 px, 3: 192 px. */
  tiles: number;
  /** The picture's width in the world, map units (1 = a person). */
  size: number;
  /** The sprite's visible height as a share of the cell. */
  height?: number;
  frames: string[];
  /** Pixels (in 64-pixel units) between the bottom of each picture and the ground. */
  ground: number[];
}

export interface CreatureAttack {
  kind: AttackKind;
  steps: { frame: string; time: number; act?: boolean }[];
  minRange: number;
  maxRange: number;
  cooldown: number;
  missile?: 'fire' | 'rocket' | 'bolt';
}

export interface CreatureDef {
  radius: number;
  height: number;
  stride: number;
  painChance: number;
  keepAway: number;
  blood: Blood;
  attacks: CreatureAttack[];
  drop?: { type: string; amount: number };
  burst?: { damage: number; radius: number };
  swims?: boolean;
}

export interface CreatureStats {
  health: number;
  damage: number;
  speed: number;
  aggression: number;
  sight: number;
}

export interface CreatureData {
  id: string;
  name: string;
  group: CreatureGroup;
  family: string;
  tags: string[];
  packs: string[];
  sheet: CreatureSheet;
  def: CreatureDef;
  stats: CreatureStats;
  temper: Temper;
  moves: Moves;
  /** Fliers: hover height in height steps (8 = one wall). */
  flyHeight: number;
  voice: { preset: string; pitch: number };
  boss: boolean;
  notes: string;
  /** The pack it came from (its "pack" name). */
  pack: string;
  /** It has graze frames (eating, drinking, resting) for calm moments. */
  graze: boolean;
}

export interface PackProblem {
  /** The pack file (or its "pack" name). */
  pack: string;
  /** The creature or prop, when the problem is in one. */
  id?: string;
  message: string;
}

/** Frames every creature sheet has, in the contract's order. */
export const REQUIRED_FRAMES: readonly string[] = [
  ...[0, 1, 2, 3, 4].map((r) => `idle_r${r}`),
  ...[0, 1, 2, 3].flatMap((w) => [0, 1, 2, 3, 4].map((r) => `walk${w}_r${r}`)),
  'attack0',
  'attack1',
  'pain',
  ...[0, 1, 2, 3, 4].map((d) => `death${d}`),
];
export const GRAZE_FRAMES: readonly string[] = [0, 1].flatMap((g) => [0, 1, 2, 3, 4].map((r) => `graze${g}_r${r}`));

/** Lowercase a-z, 0-9 and _, starting with a letter. */
export const ID_PATTERN = /^[a-z][a-z0-9_]*$/;

/** Limits for a creature's numbers (stats match the Game settings limits). */
export const CREATURE_LIMITS = {
  radius: [0.05, 2.5],
  height: [0.1, 48],
  stride: [0.02, 5],
  painChance: [0, 1],
  keepAway: [0, 40],
  size: [0.1, 8],
  flyHeight: [0.5, 64],
  pitch: [0.25, 4],
  health: [1, 10000],
  damage: [0, 500],
  speed: [0, 12],
  aggression: [0, 100],
  sight: [1, 100],
} as const;

type Raw = Record<string, unknown>;
const isObj = (v: unknown): v is Raw => typeof v === 'object' && v !== null && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const strList = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x.trim() !== '').map((x) => x.trim()) : []);

/** Collects the mistakes in one creature or prop while reading it. */
export class Checker {
  readonly errors: string[] = [];
  num(v: unknown, what: string, [lo, hi]: readonly [number, number], fallback?: number): number {
    if (v === undefined && fallback !== undefined) return fallback;
    if (!isNum(v)) {
      this.errors.push(`${what} must be a number (${lo} to ${hi}), not ${JSON.stringify(v)}`);
      return fallback ?? lo;
    }
    if (v < lo || v > hi) this.errors.push(`${what} is ${v}; it must be between ${lo} and ${hi}`);
    return Math.max(lo, Math.min(hi, v));
  }
  oneOf<T extends string>(v: unknown, what: string, list: readonly T[], fallback?: T): T {
    if (v === undefined && fallback !== undefined) return fallback;
    if (typeof v === 'string' && (list as readonly string[]).includes(v)) return v as T;
    this.errors.push(`${what} must be one of ${list.join(', ')}, not ${JSON.stringify(v)}`);
    return fallback ?? list[0];
  }
  text(v: unknown, what: string, fallback?: string): string {
    if (typeof v === 'string' && v.trim()) return v.trim();
    if (fallback !== undefined) return fallback;
    this.errors.push(`${what} is missing`);
    return '';
  }
}

function readSheet(raw: unknown, c: Checker): CreatureSheet {
  if (!isObj(raw)) {
    c.errors.push('sheet is missing');
    return { file: '', cols: 8, tiles: 1, size: 1, frames: [], ground: [] };
  }
  const file = c.text(raw.file, 'sheet.file');
  if (file && !/^[a-z0-9_.-]+\.png$/i.test(file)) c.errors.push(`sheet.file "${file}" must be a .png file name in the pack's folder`);
  const cols = Math.round(c.num(raw.cols, 'sheet.cols', [1, 64], 8));
  const tiles = Math.round(c.num(raw.tiles, 'sheet.tiles', [1, 3], 1));
  const size = c.num(raw.size, 'sheet.size', CREATURE_LIMITS.size, 1);
  const height = raw.height === undefined ? undefined : c.num(raw.height, 'sheet.height', [0, 4]);
  const frames = Array.isArray(raw.frames) ? raw.frames.filter((f): f is string => typeof f === 'string') : [];
  if (!Array.isArray(raw.frames) || frames.length !== raw.frames.length) c.errors.push('sheet.frames must be a list of frame names');
  const seen = new Set<string>();
  for (const f of frames) {
    if (seen.has(f)) c.errors.push(`sheet.frames has "${f}" twice`);
    seen.add(f);
  }
  const missing = REQUIRED_FRAMES.filter((f) => !seen.has(f));
  if (missing.length)
    c.errors.push(`sheet.frames is missing ${missing.length > 6 ? `${missing.slice(0, 6).join(', ')}… (${missing.length} in all)` : missing.join(', ')}`);
  const grazes = GRAZE_FRAMES.filter((f) => seen.has(f));
  if (grazes.length && grazes.length < GRAZE_FRAMES.length)
    c.errors.push(`sheet.frames has some graze frames but not all (missing ${GRAZE_FRAMES.filter((f) => !seen.has(f)).join(', ')})`);
  const ground = Array.isArray(raw.ground) ? raw.ground : [];
  if (ground.length !== frames.length) c.errors.push(`sheet.ground has ${ground.length} numbers for ${frames.length} frames`);
  const g = ground.map((v, i) => c.num(v, `sheet.ground[${i}]`, [-8, 64 * tiles], 1.5));
  return { file, cols, tiles, size, ...(height !== undefined ? { height } : {}), frames, ground: g };
}

function readDef(raw: unknown, frames: ReadonlySet<string>, c: Checker): CreatureDef {
  const r = isObj(raw) ? raw : {};
  if (!isObj(raw)) c.errors.push('def is missing');
  const L = CREATURE_LIMITS;
  const attacks: CreatureAttack[] = [];
  if (r.attacks !== undefined && !Array.isArray(r.attacks)) c.errors.push('def.attacks must be a list');
  (Array.isArray(r.attacks) ? r.attacks : []).forEach((a, i) => {
    const at = `def.attacks[${i}]`;
    if (!isObj(a)) {
      c.errors.push(`${at} must be an object`);
      return;
    }
    const kind = c.oneOf(a.kind, `${at}.kind`, ATTACK_KINDS);
    const steps: CreatureAttack['steps'] = [];
    if (!Array.isArray(a.steps) || !a.steps.length) c.errors.push(`${at}.steps must be a list of frames`);
    (Array.isArray(a.steps) ? a.steps : []).forEach((s, j) => {
      if (!isObj(s) || typeof s.frame !== 'string') {
        c.errors.push(`${at}.steps[${j}] needs a frame`);
        return;
      }
      if (!frames.has(s.frame)) c.errors.push(`${at}.steps[${j}] uses frame "${s.frame}", which the sheet does not have`);
      steps.push({ frame: s.frame, time: c.num(s.time, `${at}.steps[${j}].time`, [0.01, 10]), ...(s.act === true ? { act: true } : {}) });
    });
    if (steps.length && !steps.some((s) => s.act)) c.errors.push(`${at} has no step with "act": true, so it never hits`);
    const minRange = c.num(a.minRange, `${at}.minRange`, [0, 1000], 0);
    const maxRange = c.num(a.maxRange, `${at}.maxRange`, [0, 1000]);
    if (maxRange < minRange) c.errors.push(`${at}.maxRange is less than its minRange`);
    const cooldown = c.num(a.cooldown, `${at}.cooldown`, [0, 60], 1);
    const missile = a.missile === undefined ? undefined : c.oneOf(a.missile, `${at}.missile`, MISSILES);
    attacks.push({ kind, steps, minRange, maxRange, cooldown, ...(missile ? { missile } : {}) });
  });
  const def: CreatureDef = {
    radius: c.num(r.radius, 'def.radius', L.radius),
    height: c.num(r.height, 'def.height', L.height),
    stride: c.num(r.stride, 'def.stride', L.stride, 0.4),
    painChance: c.num(r.painChance, 'def.painChance', L.painChance, 0.4),
    keepAway: c.num(r.keepAway, 'def.keepAway', L.keepAway, 0),
    blood: c.oneOf<Blood>(r.blood, 'def.blood', ['blood', 'ichor', 'oil', 'none'], 'blood'),
    attacks,
  };
  if (r.drop !== undefined) {
    const d = isObj(r.drop) ? r.drop : {};
    const type = typeof d.type === 'string' && /^(ammo|pickup)_[a-z_]+$/.test(d.type) ? d.type : '';
    if (!type) c.errors.push('def.drop.type must be an ammo or pickup object type, like "ammo_bullets"');
    else def.drop = { type, amount: Math.round(c.num(d.amount, 'def.drop.amount', [1, 500], 10)) };
  }
  if (r.burst !== undefined) {
    const b = isObj(r.burst) ? r.burst : {};
    def.burst = { damage: c.num(b.damage, 'def.burst.damage', [0, 20]), radius: c.num(b.radius, 'def.burst.radius', [0.1, 10]) };
  }
  if (r.swims === true) def.swims = true;
  return def;
}

/** Read one creature. Returns it and the mistakes found (it is only used when there are none). */
export function readCreature(id: string, raw: unknown, pack: string): { creature: CreatureData; errors: string[] } {
  const c = new Checker();
  const r = isObj(raw) ? raw : {};
  if (!isObj(raw)) c.errors.push('must be an object');
  if (!ID_PATTERN.test(id)) c.errors.push('its id must be lowercase letters, digits and _ (starting with a letter)');
  const sheet = readSheet(r.sheet, c);
  const frames = new Set(sheet.frames);
  const def = readDef(r.def, frames, c);
  const s = isObj(r.stats) ? r.stats : {};
  if (!isObj(r.stats)) c.errors.push('stats is missing');
  const L = CREATURE_LIMITS;
  const stats: CreatureStats = {
    health: Math.round(c.num(s.health, 'stats.health', L.health)),
    damage: c.num(s.damage, 'stats.damage', L.damage),
    speed: c.num(s.speed, 'stats.speed', L.speed),
    aggression: Math.round(c.num(s.aggression, 'stats.aggression', L.aggression)),
    sight: c.num(s.sight, 'stats.sight', L.sight),
  };
  const temper = c.oneOf<Temper>(r.temper, 'temper', TEMPERS, 'hostile');
  const moves = c.oneOf<Moves>(r.moves, 'moves', MOVES, 'walk');
  if (countsAsEnemy(temper) && !def.attacks.length) c.errors.push(`a ${temper} creature needs at least one attack in def.attacks`);
  const fly = isObj(r.fly) ? r.fly : {};
  const flyHeight = moves === 'fly' ? c.num(fly.height, 'fly.height', L.flyHeight, 4) : 0;
  const v = isObj(r.voice) ? r.voice : {};
  const voice = { preset: typeof v.preset === 'string' && v.preset.trim() ? v.preset.trim() : 'generic', pitch: c.num(v.pitch, 'voice.pitch', L.pitch, 1) };
  const group = c.oneOf<CreatureGroup>(
    r.group,
    'group',
    CREATURE_GROUPS.map((g) => g.id),
  );
  const creature: CreatureData = {
    id,
    name: c.text(r.name, 'name'),
    group,
    family: typeof r.family === 'string' && r.family.trim() ? r.family.trim() : (CREATURE_GROUPS.find((g) => g.id === group)?.name ?? ''),
    tags: strList(r.tags).map((t) => t.toLowerCase()),
    packs: strList(r.packs).map((t) => t.toLowerCase()),
    sheet,
    def,
    stats,
    temper,
    moves,
    flyHeight,
    voice,
    boss: r.boss === true,
    notes: typeof r.notes === 'string' ? r.notes : '',
    pack,
    graze: GRAZE_FRAMES.every((f) => frames.has(f)),
  };
  return { creature, errors: c.errors };
}

/**
 * Read a creatures pack file. `source` names it in messages (its file name).
 * `reserved`: ids that may not be used (the game's own enemies).
 */
export function parseCreaturePack(
  json: unknown,
  source: string,
  reserved: ReadonlySet<string> = new Set(),
): { pack: string; creatures: CreatureData[]; problems: PackProblem[] } {
  const problems: PackProblem[] = [];
  const base = source.replace(/^.*[\\/]/, '').replace(/\.json$/i, '');
  if (!isObj(json)) return { pack: base, creatures: [], problems: [{ pack: source, message: 'the file is not a JSON object' }] };
  const pack = typeof json.pack === 'string' && json.pack.trim() ? json.pack.trim() : base;
  if (!isObj(json.creatures)) return { pack, creatures: [], problems: [{ pack: source, message: 'it has no "creatures" object' }] };
  const creatures: CreatureData[] = [];
  for (const [id, raw] of Object.entries(json.creatures)) {
    if (reserved.has(id)) {
      problems.push({ pack: source, id, message: `"${id}" is one of the game's own enemies; pick another id` });
      continue;
    }
    const { creature, errors } = readCreature(id, raw, pack);
    if (errors.length) for (const message of errors) problems.push({ pack: source, id, message });
    else creatures.push(creature);
  }
  return { pack, creatures, problems };
}

/** One row for the asset tracker. `file` is the sheet's path inside src/assets/builtin/creatures/. */
export interface CreatureEntry {
  id: string;
  name: string;
  group: string;
  family: string;
  pack: string;
  file: string;
  packs: string[];
  temper: string;
  moves: string;
  /** It passes every check (otherwise the game leaves it out; see problems). */
  ok: boolean;
  problems: string[];
}

/** Every creature a pack file lists, with whether the game accepts it. For tools (tools/asset-catalog.mjs). */
export function creatureEntries(json: unknown, source: string): CreatureEntry[] {
  const base = source.replace(/^.*[\\/]/, '').replace(/\.json$/i, '');
  const raw = isObj(json) && isObj(json.creatures) ? json.creatures : {};
  const pack = isObj(json) && typeof json.pack === 'string' && json.pack.trim() ? json.pack.trim() : base;
  return Object.entries(raw).map(([id, r]) => {
    const { creature, errors } = readCreature(id, r, pack);
    return {
      id,
      name: creature.name,
      group: creature.group,
      family: creature.family,
      pack,
      file: `${base}/${creature.sheet.file}`,
      packs: creature.packs,
      temper: creature.temper,
      moves: creature.moves,
      ok: errors.length === 0,
      problems: errors,
    };
  });
}

/** Where frame `name` is in a sheet: its cell's left and top, in pixels. Null when the sheet has no such frame. */
export function frameCell(sheet: Pick<CreatureSheet, 'frames' | 'cols' | 'tiles'>, name: string): { x: number; y: number; size: number } | null {
  const i = sheet.frames.indexOf(name);
  if (i < 0) return null;
  const size = 64 * (sheet.tiles || 1);
  return { x: (i % sheet.cols) * size, y: Math.floor(i / sheet.cols) * size, size };
}
