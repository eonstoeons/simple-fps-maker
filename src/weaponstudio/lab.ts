/**
 * The Weapon Studio's balance lab: a weapon tried in the real game (a game with no screen and the same rules as play),
 * holding fire at a target standing near, at mid range and far, at one moving across, and at one wearing armor. Nothing
 * is estimated: every number is what the game did (its rate, reloads, spread, falloff, headshot-free body hits,
 * critical hits, damage over time). The armored target is the game's rule for players and bots in a match: armor takes
 * a third of each hit while it lasts (enemies have no armor in the game).
 */
import { PROJECT_WEAPON_LIST, setProjectWeapons } from '../assets/weaponPacks';
import { createLevel, defaultSettings } from '../project/defaults';
import { setMapPlayerStart } from '../project/maps';
import { createRoom, placeThing } from '../project/ops';
import { headlessGame } from '../project/playable/headless';
import { WEAPON_AMMO } from '../project/rules';
import type { WeaponId } from '../project/types';
import { makeFighter } from '../runtime/fighters';
import { UNIT } from '../runtime/mesh';
import { categoryOf, type WeaponDesign } from './def';
import { designToWeapon, type WeaponArtSource } from './engine';

export type LabTargetId = 'near' | 'mid' | 'far' | 'moving' | 'armored';

export interface LabResult {
  target: LabTargetId;
  /** What it was, in words ("standing 10 cells away"). */
  label: string;
  /** Seconds of held fire. */
  seconds: number;
  /** Shots fired (trigger pulls; a shotgun's pellets are one shot). */
  shots: number;
  /** Bullets, pellets, swings or shots that hit, out of those fired. */
  hits: number;
  fired: number;
  /** Damage done in all (with damage over time), and a second. */
  damage: number;
  dps: number;
  /** Seconds to take 100 health (armor first, for the armored one); null when it never did in the time. */
  ttk: number | null;
}

/** Pictures do not matter here. */
const NO_ART: WeaponArtSource = { frame: () => null, version: () => '' };
const TICK = 1 / 60;
export const LAB_HEALTH = 100;
/** How the lab shoots, in words (shown with its results). */
export const LAB_HOW =
  "Fire held (a bow drawn fully, a semi-automatic pressed as fast as it fires) for 8 seconds with its own reloads, aimed straight at the middle of the body: no lead on a moving target, no allowance for an arrow's drop, no headshots.";
export const LAB_ARMOR = 100;

interface Peek {
  enemies: { id: string; x: number; y: number; z: number; vz: number; health: number; mode: string; def: { height: number } }[];
  player: { x: number; y: number; z: number; yaw: number; pitch: number; eyeZ: number };
  hurtEnemy(e: unknown, amount: number, by?: unknown): void;
  enemyDot(e: unknown, dt: number): void;
  hurtFighter(f: unknown, amount: number, by: unknown, how: string): void;
}

/** Hold fire at one target for `seconds`; every hit on it, in order, with when it landed. */
function tryAt(d: WeaponDesign, kind: 'stand' | 'move', dist: number, seconds: number): { shots: number; fired: number; hits: { t: number; amount: number; bite: boolean }[]; game: unknown } {
  const base = createLevel('Balance lab', 64, 11);
  let f = createRoom({ ...base.floors[0], things: [] }, { x: 0, y: 0, w: 62, h: 9 }, { wall: 'wall_concrete', floor: 'floor_concrete', ceiling: 'ceil_panels' });
  f = placeThing(f, 'enemy_zombie', { x: 2 + Math.round(dist), y: 4 }, 180, 'target');
  f = placeThing(f, 'exit', { x: 60, y: 1 }, 0, 'exit');
  const level = setMapPlayerStart({ ...base, floors: [f] }, f.id, { x: 2, y: 4 }, 0);
  const g = headlessGame(level, { settings: { ...defaultSettings('', level.id), hazardEnemies: false } });
  const peek = g as unknown as Peek;
  const id = d.id as WeaponId;
  g.simulate({}, TICK);
  g.giveWeapon(id);
  g.simulate({ weapon: id }, 1.2);
  const target = peek.enemies.find((e) => e.id === 'target');
  if (!target || g.state().weapon !== id) return { shots: 0, fired: 0, hits: [], game: g };
  target.health = 1e9;
  // Every hit on the target (damage over time marked: it is no shot).
  const hits: { t: number; amount: number; bite: boolean }[] = [];
  let biting = false;
  let now = 0;
  const hurt = peek.hurtEnemy.bind(g);
  peek.hurtEnemy = (e, amount, by) => {
    if (e === target) hits.push({ t: now, amount, bite: biting });
    hurt(e, amount, by);
  };
  const dot = peek.enemyDot.bind(g);
  peek.enemyDot = (e, dt) => {
    biting = true;
    dot(e, dt);
    biting = false;
  };
  const fam = categoryOf(d.category).family;
  const ammo = WEAPON_AMMO[id];
  const start = g.state().shots;
  const x0 = 2.5 + dist;
  // A bow is drawn fully and let go; a semi-automatic weapon is pressed again each time it can fire; the rest are held.
  const drawFor = fam === 'bow' ? Math.max(0.1, d.stats.draw) + 0.05 : 0;
  let drawn = 0;
  let pressed = false;
  for (now = 0; now < seconds; now += TICK) {
    // The target: standing still, or walking across the room and back (3 cells a second at its fastest).
    target.x = x0;
    target.y = kind === 'move' ? 4.5 + 2.2 * Math.sin((now * 3) / 2.2) : 4.5;
    target.vz = 0;
    target.health = 1e9;
    // The player stays well and stocked, and aims at the middle of the target's body.
    g.setCondition(100, 100);
    if (ammo) g.setReserve(ammo, 999);
    const p = peek.player;
    const dx = target.x - p.x;
    const dy = target.y - p.y;
    const flat = Math.hypot(dx, dy);
    p.yaw = Math.atan2(dy, dx);
    p.pitch = Math.asin(Math.max(-1, Math.min(1, ((target.z + target.def.height * 0.45 - p.eyeZ) * UNIT) / Math.max(0.1, flat))));
    let fire: boolean;
    if (drawFor) {
      drawn += TICK;
      fire = drawn < drawFor;
      if (!fire) drawn = -TICK;
    } else if (d.stats.fireMode === 'semi' && fam !== 'melee') {
      pressed = !pressed;
      fire = pressed;
    } else fire = true;
    g.simulate({ fire }, TICK);
  }
  const shots = g.state().shots - start;
  const pellets = fam === 'shotgun' ? Math.max(1, d.stats.pellets) : 1;
  return { shots, fired: shots * pellets, hits, game: g };
}

function result(target: LabTargetId, label: string, seconds: number, run: ReturnType<typeof tryAt>, taken?: (amounts: number[]) => number[]): LabResult {
  const amounts = run.hits.map((h) => h.amount);
  const counted = taken ? taken(amounts) : amounts;
  let sum = 0;
  let ttk: number | null = null;
  counted.forEach((a, i) => {
    sum += a;
    if (ttk === null && sum >= LAB_HEALTH) ttk = Math.round(run.hits[i].t * 100) / 100;
  });
  const shotHits = run.hits.filter((h) => !h.bite).length;
  return { target, label, seconds, shots: run.shots, fired: run.fired, hits: Math.min(shotHits, run.fired), damage: Math.round(sum), dps: Math.round((sum / seconds) * 10) / 10, ttk };
}

/**
 * Try a design in the lab. `others`: the project's other Weapon Studio weapons stay as the game knows them; the game's
 * list of them is put back exactly as it was afterwards.
 */
export function runBalanceLab(d: WeaponDesign, opts: { seconds?: number } = {}): LabResult[] {
  const seconds = opts.seconds ?? 8;
  const before = [...PROJECT_WEAPON_LIST];
  try {
    setProjectWeapons([...before.filter((p) => p.id !== d.id), designToWeapon(d, [], NO_ART)]);
    const melee = categoryOf(d.category).family === 'melee';
    const out: LabResult[] = [];
    const reach = melee ? Math.max(0.6, Math.min(d.stats.range, 1.2) - 0.1) : 0;
    const near = melee ? reach : 4;
    const standing = melee ? [['near', `standing ${near.toFixed(1)} cells away (in reach)`, near]] : [['near', 'standing 4 cells away', 4], ['mid', 'standing 10 cells away', 10], ['far', 'standing 25 cells away', 25]];
    let mid: ReturnType<typeof tryAt> | null = null;
    for (const [id, label, dist] of standing as [LabTargetId, string, number][]) {
      const run = tryAt(d, 'stand', dist, seconds);
      if (id === (melee ? 'near' : 'mid')) mid = run;
      out.push(result(id, label, seconds, run));
    }
    const moveAt = melee ? near : 10;
    out.push(result('moving', `walking across at up to 3 cells a second, ${moveAt === 10 ? '10 cells' : `${moveAt.toFixed(1)} cells`} away`, seconds, tryAt(d, 'move', moveAt, seconds)));
    // The same hits on a target wearing armor, through the game's own rule for players and bots (fighters.ts, game.ts hurtFighter).
    if (mid) {
      const g = mid.game;
      const armored = (amounts: number[]): number[] => {
        const bot = makeFighter(9, 'Target', 0, -1, 'bot');
        bot.health = 1e9;
        bot.armor = LAB_ARMOR;
        return amounts.map((a) => {
          const was = bot.health;
          (g as unknown as Peek).hurtFighter(bot, a, null, 'the balance lab');
          return was - bot.health;
        });
      };
      out.push(result('armored', `wearing ${LAB_ARMOR} armor, ${melee ? 'in reach' : '10 cells away'}`, seconds, mid, armored));
    }
    return out;
  } finally {
    setProjectWeapons(before);
  }
}
