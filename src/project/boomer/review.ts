/**
 * The ten review passes over a finished Pure Boomer Shooter map (the spec's §8), each a plain list of what is wrong.
 * They judge the map as built; generate.ts repairs what it can in place and tries the next variation (a bounded
 * number of times) when something essential is broken.
 *
 * 1 theme, 2 structure, 3 flow, 4 resources, 5 encounters, 6 detail, 7 secrets, 8 technical, 9 originality, 10 final.
 */
import { getTexture } from '../../assets/builtin';
import { SKIES } from '../skies';
import { checkMap } from '../generator/check';
import type { Placed } from '../generator/populate';
import { POWER_IDS } from '../powers';
import { ALL_WEAPON_IDS, WEAPON_AMMO } from '../rules';
import { SKY, type Level, type WeaponId } from '../types';
import { foeInfo, isRealArt, reachOf, themeCast, themePowers } from './passes';
import type { BoomerTheme } from './themes';

export interface PassReport {
  n: number;
  name: string;
  ok: boolean;
  /** What is wrong (empty when ok), in plain words. */
  notes: string[];
}

export interface Review {
  passes: PassReport[];
  /** Problems that make the map unfit to hand out (the next variation is tried). */
  fatal: string[];
  /** 0 … 100: the share of checks passed. */
  score: number;
  /** The weakest pass (the final review's finding). */
  weakest: string;
}

export interface ReviewInput {
  level: Level;
  theme: BoomerTheme;
  partner: BoomerTheme | null;
  /** Weapon ids that fit (the base kit's, the partner's). */
  arms: Set<string>;
  size: 'small' | 'medium' | 'large';
  difficulty: 'easy' | 'medium' | 'hard' | 'insane';
  budget: number;
  /** The creatures' total health over what the generator placed (its ammunition was worked out for that). */
  healthRatio: number;
  /** The most alike this map is to one made before in the project (0 … 1). */
  alike: number;
  boss: boolean;
  /** PROG's strict playability gate on this map (playable/gate.ts checkGenerated): a failure is fatal. */
  playable: { ok: boolean; failures: string[] };
}

/** No numbers: checkMap's own supply check is skipped (the generator made it; healthRatio keeps it true). */
const STATS0 = {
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
} as Placed['stats'];
const PICKUP = /^(pickup_|ammo_|power_|weapon_|key_)/;

export function reviewMap(i: ReviewInput): Review {
  const { level, theme } = i;
  const f = level.floors[0];
  const W = f.width;
  const things = f.things;
  const foes = things.filter((t) => t.type.startsWith('enemy_') && t.props.friendly !== true);
  const reach = reachOf(level);
  const at = (t: { x: number; y: number }) => Math.floor(t.y) * W + Math.floor(t.x);
  const passes: PassReport[] = [];
  const fatal: string[] = [];
  const pass = (n: number, name: string, notes: string[]) => passes.push({ n, name, ok: notes.length === 0, notes });

  // 1. Theme cohesion: creatures, weapons, ammunition and power-ups all of the theme.
  {
    const notes: string[] = [];
    const cast = themeCast(theme, i.partner);
    for (const t of foes) if (!cast.has(t.type.slice(6))) notes.push(`creature ${t.type.slice(6)} is not of the ${theme.name} theme`);
    const ammo = new Set([...i.arms].map((a) => WEAPON_AMMO[a as WeaponId]).filter(Boolean) as string[]);
    for (const w of level.startWeapons ?? []) {
      const a = WEAPON_AMMO[w];
      if (a) ammo.add(a);
    }
    const powers = themePowers(theme);
    for (const t of things) {
      if (t.type.startsWith('weapon_') && !i.arms.has(t.type.slice(7))) notes.push(`weapon ${t.type.slice(7)} does not fit the theme`);
      if (t.type.startsWith('ammo_') && t.type !== 'ammo_all' && t.type !== 'ammo_pack' && !ammo.has(t.type.slice(5))) notes.push(`${t.type} fits none of the map's weapons`);
      if (t.type.startsWith('power_') && !powers.has(t.type)) notes.push(`${t.type} does not fit the theme`);
    }
    pass(1, 'Theme cohesion', [...new Set(notes)]);
    if (notes.length) fatal.push('theme');
  }

  // 2. Structure: the editor's own map checks (walls, doors, stairs, heights, textures, the frame budget).
  const check = checkMap(level, 'campaign', STATS0, [], i.size, false, i.difficulty);
  {
    const notes = check.failures.filter((x) => !/^cannot reach/.test(x));
    pass(2, 'Structure', notes);
    if (notes.length) fatal.push('structure');
  }

  // 3. Flow: a way from the start to the exit, long enough to be a level; not every fight at the door.
  {
    const notes: string[] = [];
    const exit = things.find((t) => t.type === 'exit');
    const way = !!exit && reach.reachable(exit.x, exit.y);
    if (!way) notes.push('no way from the start to the exit');
    else if (reach.route > 0 && reach.route < { small: 18, medium: 28, large: 40 }[i.size]) notes.push(`the exit is only ${reach.route} steps from the start`);
    const atDoor = foes.filter((t) => reach.fromStart[at(t)] >= 0 && reach.fromStart[at(t)] <= 6).length;
    if (atDoor > 3) notes.push(`${atDoor} creatures within six steps of the start`);
    // The strict gate (owner spec Part 6): it must be proved finishable, every key, door, switch and item usable.
    if (!i.playable.ok) notes.push(...i.playable.failures.slice(0, 3).map((f) => `cannot be finished properly: ${f}`));
    pass(3, 'Gameplay flow', notes);
    if (!way) fatal.push('flow');
    if (!i.playable.ok) fatal.push('playable');
  }

  // 4. Resources: weapons beyond the start, health and armour for the fights, ammunition still matching the creatures.
  {
    const notes: string[] = [];
    const weapons = things.filter((t) => t.type.startsWith('weapon_'));
    const health = things.filter((t) => /^(pickup_health|pickup_medkit|pickup_vial|power_health_bonus|power_mega)$/.test(t.type)).length;
    const armour = things.filter((t) => /^(pickup_armor|power_armor_bonus|power_mega)$/.test(t.type)).length;
    if (!weapons.length) notes.push('no weapon to find');
    if (health < Math.max(2, Math.round(foes.length / 8))) notes.push(`only ${health} health pickups for ${foes.length} creatures`);
    if (!armour) notes.push('no armour');
    if (i.healthRatio < 0.7 || i.healthRatio > 1.35) notes.push(`the creatures are ${i.healthRatio.toFixed(2)}× as tough as the ammunition was placed for`);
    pass(4, 'Resource balance', notes);
  }

  // 5. Encounters: enough creatures, none waiting on the start, a boss when one was asked for.
  {
    const notes: string[] = [];
    if (foes.length < { small: 6, medium: 12, large: 20 }[i.size] * (i.difficulty === 'easy' ? 0.6 : 1)) notes.push(`only ${foes.length} creatures`);
    const start = things.find((t) => t.type === 'player_start');
    if (start && foes.some((t) => (t.x - start.x) ** 2 + (t.y - start.y) ** 2 < 16)) notes.push('a creature right by the start');
    if (i.boss && !foes.some((t) => t.props.boss === true)) notes.push('no boss');
    pass(5, 'Enemy encounters', notes);
  }

  // 6. Detail: decorations and lamps, several kinds, none of them made up.
  {
    const notes: string[] = [];
    const deco = things.filter((t) => t.type === 'decoration');
    const kinds = new Set(deco.map((t) => String(t.props.art ?? '')));
    if (deco.length < { small: 10, medium: 20, large: 30 }[i.size]) notes.push(`only ${deco.length} decorations`);
    if (kinds.size < 4) notes.push(`only ${kinds.size} kinds of decoration`);
    pass(6, 'Environmental detail', notes);
  }

  // 7. Secrets: there (on Medium and Large), reachable, with something in them.
  {
    const notes: string[] = [];
    const doors = f.cells.map((c, k) => (c.secret && c.door ? k : -1)).filter((k) => k >= 0);
    if (!doors.length && i.size !== 'small') notes.push('no secret');
    for (const k of doors) if (!reach.reachable(k % W, Math.floor(k / W))) notes.push(`the secret door at (${k % W}, ${Math.floor(k / W)}) cannot be reached`);
    const secretThings = things.filter((t) => f.cells[at(t)]?.secret && PICKUP.test(t.type));
    if (doors.length && !secretThings.length) notes.push('the secrets hold nothing');
    pass(7, 'Exploration and secrets', notes);
  }

  // 8. Technical: everything the player can pick up reachable, real assets only, inside the thing budget.
  {
    const notes: string[] = [];
    for (const t of things) {
      if (PICKUP.test(t.type) && !reach.reachable(t.x, t.y))
        notes.push(`cannot reach the ${t.type.replace(/_/g, ' ')} at (${Math.floor(t.x)}, ${Math.floor(t.y)})`);
      if (t.type.startsWith('enemy_') && !foeInfo(t.type.slice(6))) notes.push(`unknown creature ${t.type}`);
      if (t.type.startsWith('weapon_') && !ALL_WEAPON_IDS.includes(t.type.slice(7) as WeaponId)) notes.push(`unknown weapon ${t.type}`);
      if (t.type.startsWith('power_') && !POWER_IDS.includes(t.type.slice(6) as never)) notes.push(`unknown power-up ${t.type}`);
      if (t.type === 'decoration' && typeof t.props.art === 'string' && t.props.art && !isRealArt(t.props.art)) notes.push(`unknown decoration ${t.props.art}`);
    }
    const tex = new Set<string>();
    for (const c of f.cells) {
      tex.add(c.wall);
      if (c.kind === 'floor') {
        tex.add(c.floor);
        if (c.ceiling !== SKY) tex.add(c.ceiling);
        if (c.door) tex.add(c.door.texture);
      }
    }
    for (const id of tex) if (id && !getTexture(id)) notes.push(`unknown texture ${id}`);
    if (!(level.environment.sky in SKIES)) notes.push(`unknown sky ${level.environment.sky}`);
    if (things.length > i.budget) notes.push(`too many things (${things.length}, budget ${i.budget})`);
    const out = [...new Set(notes)];
    pass(8, 'Technical integrity', out);
    if (out.length) fatal.push('technical');
  }

  // 9. Originality: not too like a map made before in this project.
  pass(9, 'Originality', i.alike >= 0.8 ? [`${Math.round(i.alike * 100)}% like a map made before`] : []);

  // 10. Final: the weakest part.
  const worst = passes.filter((p) => !p.ok).sort((a, b) => b.notes.length - a.notes.length || a.n - b.n)[0];
  pass(10, 'Final review', fatal.length ? [`not fit to play: ${fatal.join(', ')}`] : []);
  const total = passes.length;
  const good = passes.filter((p) => p.ok).length;
  return { passes, fatal, score: Math.round((100 * good) / total), weakest: worst ? `${worst.name}: ${worst.notes[0]}` : 'nothing' };
}
