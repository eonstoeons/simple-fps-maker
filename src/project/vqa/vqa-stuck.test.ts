/**
 * VQA: why woken enemies "made no progress" in the enemy-navigation baseline (coordinator, 2026-12-08).
 * Re-runs the maps of a VQA_SRC enav file whose runs had stuck enemies, in the REAL game (headless), for
 * VQA_SECONDS (default 90) and follows every enemy that was "stuck" at 30 s: how far it walked, whether its
 * distance was still falling, its mode, temper, speed, jam, the cells round it, and whether the game's own
 * distance map still gives it a next step. Each gets one cause:
 *   calm        not hostile (a grazing / skittish / defensive / friendly creature): it never chases. Measure artefact.
 *   slow-far    walking steadily the whole time (its distance falling at 30-60 s), just far away. Measure artefact.
 *   arrived-late got there (or saw the player) between 30 s and the end.
 *   jammed      stands still pressed against other enemies (a crowd at a chokepoint).
 *   no-step     stands still and the distance map gives it no next step although it has a way (a nav failure).
 *   blocked     stands still with a next step it cannot take (collision against the map: a nav failure).
 *   dithering   walks but its distance does not fall (back and forth).
 * And every woken enemy the game's own distance map gives NO way to the player (at the start of the run), split:
 *   beyond-400   a way exists but is longer than the game's 400-step limit (game.ts rebuildNav: nav.build(..., 400)).
 *   props        only solid props (navBlocked) close its way: with them gone there is a way.
 *   key-door / switch-door / key+switch   behind a closed locked door, a door worked by a switch, or both.
 *   deep-water   a non-swimmer with a way only through deep water.
 *   one-way      no way to the player even with every door open, but the player can get to it (drops, teleporters).
 *   cut-off      neither: nobody can get from one to the other.
 * Batch: VQA_STUCK=1 VQA_SRC=<enav jsonl> VQA_OUT=name [VQA_MAPS=8] [VQA_SECONDS=90]
 */
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { it } from 'vitest';
import { generateMap, type GenOptions } from '../generator';
import { headlessGame } from '../playable/headless';
import { FAR, Nav } from '../../runtime/nav';
import { spanAt, type Space } from '../space';
import { isHostile, type Enemy } from '../../runtime/enemies';
import { isFoe } from '../rules';
import type { Game } from '../../runtime/game';
import type { Story } from '../story';
import type { Difficulty, Level } from '../types';
import { navSpots } from './vqa-enav.test';
import { stepsFrom, teleportEdges } from './vqa-floors.test';

interface GameIn {
  enemies: Enemy[];
  nav: Nav;
  flyNav?: Nav;
  dryNav?: Nav;
  player: { x: number; y: number; z: number };
  mover: { probe(x: number, y: number, z: number, r: number): { floor: number } | null };
  space: Space;
  hasWater: boolean;
  doorsByColumn: Map<number, { key?: unknown; remote?: unknown; open: number; bottom: number }[]>;
  navBlocked: (column: number, k: number) => boolean;
  doorBlocked: (column: number, k: number) => boolean;
}
const gin = (g: Game) => g as unknown as GameIn;

interface Watch {
  e: Enemy;
  d0: number;
  minD: number;
  minD30: number;
  saw30: boolean;
  saw: boolean;
  walked: number;
  walkedLate: number;
  dAt: number[];
  lx: number;
  ly: number;
}

const BIG = 1 << 20;
function noWayCause(I: GameIn, level: Level, e: Enemy): { cause: string; dist?: number } {
  const sp = I.space;
  const p = I.player;
  const src = spanAt(sp, Math.floor(p.x), Math.floor(p.y), p.z + 0.01);
  const kind: boolean | 'dry' = e.def.moves === 'fly' ? true : !e.def.swims && I.hasWater ? 'dry' : false;
  const reach = (k: boolean | 'dry', blocked: (c: number, s: number) => boolean) => {
    const n = new Nav(sp, k);
    n.build(src, blocked, BIG, true);
    return n.dist[e.span];
  };
  const doorIs = (want: 'key' | 'remote' | 'both') => (c: number, k: number) => {
    const list = I.doorsByColumn.get(c);
    if (!list) return false;
    for (const d of list) {
      const hit = want === 'both' ? d.key || d.remote : want === 'key' ? d.key : d.remote && !d.key;
      if (hit && d.open < 0.99 && Math.abs(sp.bottom[k] - d.bottom) < 0.5) return true;
    }
    return false;
  };
  const none = () => false;
  const g = reach(kind, I.navBlocked);
  if (g < FAR) return { cause: 'beyond-400', dist: g };
  if (reach(kind, I.doorBlocked) < FAR) return { cause: 'props' };
  if (reach(kind, none) < FAR) {
    const keyOpen = reach(kind, doorIs('remote')) < FAR;
    const remoteOpen = reach(kind, doorIs('key')) < FAR;
    return { cause: keyOpen ? 'key-door' : remoteOpen ? 'switch-door' : 'key+switch' };
  }
  if (kind === 'dry' && reach(false, none) < FAR) return { cause: 'deep-water' };
  const tele = teleportEdges(level, sp);
  const fromPlayer = stepsFrom(sp, [src], tele);
  if (fromPlayer[e.span] >= 0) return { cause: stepsFrom(sp, [src], new Map())[e.span] >= 0 ? 'one-way' : 'one-way-teleport' };
  return { cause: 'cut-off' };
}

export function stuckDiagnosis(level: Level, story: Story | undefined, d: Difficulty, spot: { f: number; x: number; y: number } | null, seconds: number) {
  const g = headlessGame(level, { story, difficulty: d });
  const I = gin(g);
  if (spot) g.teleport(spot.x + 0.5, spot.y + 0.5, spot.f);
  g.setCondition(200, 100);
  g.wakeAll();
  g.simulate({}, 0.05);
  const levelFoe = new Set<string>();
  level.floors.forEach((fl) => fl.things.forEach((t) => isFoe(t) && levelFoe.add(t.id)));
  const navOf = (e: Enemy) => (e.def.moves === 'fly' && I.flyNav ? I.flyNav : !e.def.swims && I.dryNav ? I.dryNav : I.nav);
  const ws: Watch[] = I.enemies
    .filter((e) => levelFoe.has(e.id) && e.mode !== 'dead' && e.def.moves !== 'static')
    .map((e) => {
      const d0 = navOf(e).dist[e.span];
      return { e, d0, minD: d0, minD30: d0, saw30: false, saw: false, walked: 0, walkedLate: 0, dAt: [], lx: e.x, ly: e.y };
    });
  const noWay = ws
    .filter((w) => w.d0 >= FAR)
    .map((w) => {
      const c = noWayCause(I, level, w.e);
      return { ...c, id: w.e.id, type: w.e.def.id ?? '?', moves: w.e.def.moves ?? 'walk', at: [Math.round(w.e.x * 10) / 10, Math.round(w.e.y * 10) / 10, Math.round(w.e.z * 10) / 10] };
    });
  const step = 0.25;
  for (let t = 0; t < seconds; t += step) {
    g.setCondition(200, 100);
    g.simulate({}, step);
    for (const w of ws) {
      if (w.e.mode === 'dead') continue;
      const dd = navOf(w.e).dist[w.e.span];
      if (dd < w.minD) w.minD = dd;
      if (w.e.seesPlayer || w.e.mode === 'attack') w.saw = true;
      const mv = Math.hypot(w.e.x - w.lx, w.e.y - w.ly);
      w.walked += mv;
      if (t >= seconds - 5) w.walkedLate += mv;
      w.lx = w.e.x;
      w.ly = w.e.y;
      if (t + step >= 30 && t < 30) {
        w.minD30 = w.minD;
        w.saw30 = w.saw;
      }
      if (Math.abs(((t + step) % 15) - 0) < 1e-6) w.dAt.push(dd);
    }
  }
  const out = [];
  for (const w of ws) {
    if (w.d0 >= FAR || w.saw30 || w.minD30 <= Math.max(4, w.d0 / 2)) continue; // not "stuck" at 30 s
    const e = w.e;
    const nav = navOf(e);
    const dEnd = nav.dist[e.span];
    const speed = e.stats.speed;
    const near = I.enemies.filter((q) => q !== e && q.mode !== 'dead' && Math.hypot(q.x - e.x, q.y - e.y) < e.def.radius + q.def.radius + 0.35 && Math.abs(q.z - e.z) < 3).length;
    const next = nav.next(e.span, e);
    const hostile = isHostile(e);
    let cause: string;
    if (!hostile) cause = 'calm';
    else if (w.saw || w.minD <= Math.max(4, w.d0 / 2)) cause = 'arrived-late';
    else if (w.walkedLate > 0.5 && w.dAt.length >= 4 && w.dAt[3] < w.dAt[1]) cause = 'slow-far';
    else if (w.walkedLate <= 0.5 && near >= 1) cause = 'jammed';
    else if (w.walkedLate <= 0.5 && !next && dEnd < FAR && dEnd > 0) cause = 'no-step';
    else if (w.walkedLate <= 0.5) cause = 'blocked';
    else cause = 'dithering';
    const col = (x: number, y: number) => {
      const fl = level.floors[0];
      const c = fl.cells[Math.floor(y) * fl.width + Math.floor(x)];
      return c ? `${c.kind}${c.door ? '+door' : ''}${c.window ? '+window' : ''}${c.lift ? '+lift' : ''}${c.water ? '+water' : ''}${c.stairs !== undefined ? '+stairs' : ''} f${c.floorHeight} c${c.ceilingHeight}` : 'none';
    };
    out.push({
      cause,
      id: e.id,
      type: e.def.id ?? '?',
      temper: e.def.temper ?? 'hostile',
      moves: e.def.moves ?? 'walk',
      speed: Math.round(speed * 100) / 100,
      r: e.def.radius,
      keepAway: e.def.keepAway,
      mode: e.mode,
      awake: e.awake,
      at: [Math.round(e.x * 10) / 10, Math.round(e.y * 10) / 10, Math.round(e.z * 10) / 10],
      d0: w.d0,
      best30: w.minD30,
      best: w.minD,
      dEnd,
      dAt: w.dAt,
      walked: Math.round(w.walked),
      walkedLast5s: Math.round(w.walkedLate * 10) / 10,
      jam: Math.round((e as unknown as { jam: number }).jam * 10) / 10,
      near,
      next: next ? [next.x, next.y, nav.dist[next.span]] : null,
      fitsHere: !!I.mover.probe(e.x, e.y, e.z, Math.min(e.def.radius, 0.45)),
      cell: col(e.x, e.y),
      nextCell: next ? col(next.x, next.y) : null,
    });
  }
  try {
    g.stop();
  } catch {
    /* headless */
  }
  return { stuck: out, noWay };
}

const ON = process.env.VQA_STUCK === '1';
const SRC = process.env.VQA_SRC ?? '';
const DIR = process.env.VQA_DIR ?? '.agents/vqa';
const OUT = `${DIR}/${process.env.VQA_OUT ?? 'stuck'}.jsonl`;
const MAPS = Number(process.env.VQA_MAPS ?? 8);
const SECONDS = Number(process.env.VQA_SECONDS ?? 90);
const BUDGET = Number(process.env.VQA_BUDGET_S ?? 400) * 1000;

it.skipIf(!ON || !SRC)(
  'VQA stuck-enemy diagnosis: the cause for each woken enemy that made no progress',
  () => {
    const have = new Set<string>();
    if (existsSync(OUT))
      for (const line of readFileSync(OUT, 'utf8').split('\n'))
        try {
          if (line.trim()) have.add(JSON.parse(line).key);
        } catch {
          /* cut line */
        }
    const src = readFileSync(SRC, 'utf8')
      .split('\n')
      .filter((l) => l.trim())
      .map((l) => JSON.parse(l) as { i: number; opts: GenOptions; runs?: { spot: string; stuck: number; unreachable: number }[] });
    // Maps with stuck enemies, sizes in turn (small, medium, large, huge), the first MAPS of them.
    const withStuck = src.filter((s) => s.runs?.some((r) => r.stuck > 0 || r.unreachable > 0));
    const bySize = ['small', 'medium', 'large', 'huge'].map((z) => withStuck.filter((s) => s.opts.size === z));
    const pick: typeof src = [];
    for (let k = 0; pick.length < MAPS && k < 50; k++) for (const b of bySize) if (b[k] && pick.length < MAPS) pick.push(b[k]);
    const t0 = performance.now();
    for (const s of pick) {
      const r = generateMap(s.opts);
      const story = { sequences: r.sequences ?? [], documents: r.documents, speakers: r.speakers ?? [], dialogues: r.dialogues ?? [] } as Story;
      const spots = [null, ...navSpots(r.level)];
      for (const run of s.runs ?? []) {
        if (!run.stuck && !run.unreachable) continue;
        const key = `${s.i}/${run.spot}`;
        if (have.has(key)) continue;
        if (performance.now() - t0 > BUDGET) return;
        const sp = run.spot === 'start' ? null : spots.find((q) => q && run.spot.startsWith(q.name.split(' ')[0]) && run.spot === q.name);
        if (run.spot !== 'start' && !sp) {
          appendFileSync(OUT, JSON.stringify({ key, i: s.i, code: s.opts.code, size: s.opts.size, spot: run.spot, error: 'spot not found again' }) + '\n');
          continue;
        }
        const t1 = performance.now();
        const { stuck: enemies, noWay } = stuckDiagnosis(r.level, story, s.opts.difficulty!, sp ?? null, SECONDS);
        appendFileSync(
          OUT,
          JSON.stringify({ key, i: s.i, code: s.opts.code, size: s.opts.size, mode: s.opts.mode, diff: s.opts.difficulty, spot: run.spot, stuck30Before: run.stuck, ms: Math.round(performance.now() - t1), enemies, noWay }) + '\n',
        );
      }
    }
  },
  60 * 60 * 1000,
);
