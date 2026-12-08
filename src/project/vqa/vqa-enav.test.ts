/**
 * VQA enemy navigation and enemy load (spec 5.D, 8 "enemy population", 10 performance). In the REAL game (headless:
 * the game's own enemy brain, its distance maps, its collision; only drawing and sound left out):
 *
 *   The player is put on a spot (the start, the highest storey reached, the lowest), kept alive, and stands still.
 *   Every enemy is woken (Game.wakeAll, as a map event does). The game runs SECONDS of game time. For each hostile
 *   enemy that moves (not a turret):
 *     reachable    the game's own distance map has a way from it to the player at the start;
 *     progressed   it got to within half its starting distance (or 4 steps), or it saw the player and attacked;
 *     stuck        reachable but never progressed and never saw the player;
 *     crossed      it changed storey (4+ steps of height) on the way: it really used stairs, ramps or lifts.
 *   Load: wall-clock ms per game second with everything awake (the game's tick on this CPU; no drawing).
 *
 * Batch: VQA_ENAV=1 VQA_FROM=i VQA_N=n VQA_OUT=name VQA_BUDGET_S=s [VQA_SECONDS=30] [VQA_EXTRA={...}]
 * Maps from vqa-floors' floorsOptions(i) (campaign and co-op, sizes in turn).
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { it } from 'vitest';
import { generateMap, type GenOptions } from '../generator';
import { headlessGame } from '../playable/headless';
import { FAR, type Nav } from '../../runtime/nav';
import { buildSpace } from '../space';
import { isFoe } from '../rules';
import type { Game } from '../../runtime/game';
import type { Story } from '../story';
import type { Difficulty, Level } from '../types';
import { floorsOptions, floorTargets, startOf, stepsFrom, teleportEdges, type Target } from './vqa-floors.test';

interface EnemyIn {
  id: string;
  x: number;
  y: number;
  z: number;
  span: number;
  mode: string;
  seesPlayer: boolean;
  awake: boolean;
  def: { moves?: string; swims?: boolean };
}
interface GameIn {
  enemies: EnemyIn[];
  nav: Nav;
  flyNav?: Nav;
  dryNav?: Nav;
  player: { x: number; y: number; z: number };
  dead: boolean;
  finished: boolean;
}
const gin = (g: Game) => g as unknown as GameIn;

export interface NavRun {
  spot: string;
  z: number;
  foes: number;
  movers: number;
  reachable: number;
  progressed: number;
  stuck: number;
  crossed: number;
  unreachable: number;
  msPerGameSecond: number;
  stuckList: string[];
  deadAtEnd: boolean;
}

export function enemyNavRun(level: Level, story: Story | undefined, d: Difficulty, spot: { name: string; f: number; x: number; y: number } | null, seconds = 30): NavRun {
  const g = headlessGame(level, { story, difficulty: d });
  const I = gin(g);
  if (spot) g.teleport(spot.x + 0.5, spot.y + 0.5, spot.f);
  g.setCondition(200, 100);
  g.wakeAll();
  g.simulate({}, 0.05);
  const levelFoe = new Set<string>();
  level.floors.forEach((fl) => fl.things.forEach((t) => isFoe(t) && levelFoe.add(t.id)));
  const navOf = (e: EnemyIn) => (e.def.moves === 'fly' && I.flyNav ? I.flyNav : !e.def.swims && I.dryNav ? I.dryNav : I.nav);
  const watch = I.enemies
    .filter((e) => levelFoe.has(e.id) && e.mode !== 'dead' && e.def.moves !== 'static')
    .map((e) => ({ e, z0: e.z, d0: navOf(e).dist[e.span], minD: navOf(e).dist[e.span], saw: false, crossed: false }));
  const t0 = performance.now();
  const step = 0.25;
  for (let t = 0; t < seconds; t += step) {
    g.setCondition(200, 100);
    g.simulate({}, step);
    for (const w of watch) {
      if (w.e.mode === 'dead') continue;
      const dd = navOf(w.e).dist[w.e.span];
      if (dd < w.minD) w.minD = dd;
      if (w.e.seesPlayer || w.e.mode === 'attack') w.saw = true;
      if (Math.abs(w.e.z - w.z0) >= 4) w.crossed = true;
    }
  }
  const ms = performance.now() - t0;
  const reach = watch.filter((w) => w.d0 < FAR);
  const progressed = reach.filter((w) => w.saw || w.minD <= Math.max(4, w.d0 / 2));
  const stuck = reach.filter((w) => !w.saw && w.minD > Math.max(4, w.d0 / 2));
  const out: NavRun = {
    spot: spot?.name ?? 'start',
    z: Math.round(I.player.z * 10) / 10,
    foes: I.enemies.filter((e) => levelFoe.has(e.id)).length,
    movers: watch.length,
    reachable: reach.length,
    progressed: progressed.length,
    stuck: stuck.length,
    crossed: watch.filter((w) => w.crossed).length,
    unreachable: watch.length - reach.length,
    msPerGameSecond: Math.round((ms / seconds) * 10) / 10,
    stuckList: stuck.slice(0, 6).map((w) => `${w.e.id} at (${w.e.x.toFixed(1)}, ${w.e.y.toFixed(1)}, z ${w.e.z.toFixed(1)}) from ${w.d0} steps, best ${w.minD}`),
    deadAtEnd: I.dead,
  };
  try {
    g.stop();
  } catch {
    /* headless */
  }
  return out;
}

/** The start, the highest and the lowest storey spots the player can reach. */
export function navSpots(level: Level): { name: string; f: number; x: number; y: number }[] {
  const space = buildSpace(level);
  const start = startOf(level, space);
  if (!start || start.span < 0) return [];
  const steps = stepsFrom(space, [start.span], teleportEdges(level, space));
  const t = floorTargets(level, space, start, steps).filter((q) => q.kind.startsWith('band') || q.kind.startsWith('floor'));
  const spots: { name: string; f: number; x: number; y: number }[] = [];
  if (!t.length) return spots;
  const hi = t.reduce((a: Target, b: Target) => (b.z > a.z ? b : a));
  const lo = t.reduce((a: Target, b: Target) => (b.z < a.z ? b : a));
  if (hi.z - start.z >= 4) spots.push({ name: `high z${hi.z}`, f: hi.f, x: hi.x, y: hi.y });
  if (start.z - lo.z >= 4) spots.push({ name: `low z${lo.z}`, f: lo.f, x: lo.x, y: lo.y });
  return spots;
}

const ON = process.env.VQA_ENAV === '1';
const FROM = Number(process.env.VQA_FROM ?? 0);
const N = Number(process.env.VQA_N ?? 0);
const BUDGET = Number(process.env.VQA_BUDGET_S ?? 470) * 1000;
const SECONDS = Number(process.env.VQA_SECONDS ?? 30);
const DIR = process.env.VQA_DIR ?? '.agents/vqa';
const OUT = `${DIR}/${process.env.VQA_OUT ?? 'enav'}.jsonl`;
const EXTRA = process.env.VQA_EXTRA ? (JSON.parse(process.env.VQA_EXTRA) as Partial<GenOptions>) : {};

it.skipIf(!ON || !N)(
  'VQA enemy navigation batch: woken enemies walk to the player on every storey',
  () => {
    mkdirSync(DIR, { recursive: true });
    const have = new Set<number>();
    if (existsSync(OUT))
      for (const line of readFileSync(OUT, 'utf8').split('\n'))
        try {
          if (line.trim()) have.add(JSON.parse(line).i);
        } catch {
          /* cut line */
        }
    const t0 = performance.now();
    for (let i = FROM; i < FROM + N; i++) {
      if (have.has(i)) continue;
      if (performance.now() - t0 > BUDGET) break;
      const o = { ...floorsOptions(i), ...EXTRA };
      let line: Record<string, unknown>;
      try {
        const r = generateMap(o);
        const story = { sequences: r.sequences ?? [], documents: r.documents, speakers: r.speakers ?? [], dialogues: r.dialogues ?? [] } as Story;
        const runs = r.ok ? [null, ...navSpots(r.level)].map((s) => enemyNavRun(r.level, story, o.difficulty!, s, SECONDS)) : [];
        line = { i, opts: o, ok: r.ok, floors: r.level.floors.length, runs };
      } catch (err) {
        line = { i, opts: o, crash: String((err as Error)?.stack ?? err).slice(0, 800) };
      }
      appendFileSync(OUT, JSON.stringify(line) + '\n');
    }
  },
  60 * 60 * 1000,
);
