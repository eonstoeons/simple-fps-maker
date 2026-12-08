/**
 * VQA: multi-level buildings (owner spec "multi-level" 4, 8, 9, 13; round-final.md). For every generated map with
 * floors above the ground (VERT's storeys), judged in the REAL game, never from the generator's own idea of its layout:
 *
 *   reach      every walkable span of every floor layer: reached from the start (doors open, teleporters followed),
 *              and the start reached back from it (space.ts canStepSpans: step-up 2, headroom 6).
 *   stairs     every staircase on every floor: the real player (the game's Mover, radius 0.24, height 6) is put on
 *              the floor at its foot and steered cell by cell up to the floor at its top, then back down; each must
 *              end on the far span within the time, never stuck at a step and never below the stairs (fell through).
 *   things     enemies and pickups on each floor layer, and how many of them the player cannot reach
 *              (vqa-lib measureMap: the game's own space and collision).
 *   bot        PROG's bot walks to a spot on every storey band / floor layer and back to the exit (vqa-floors traverse).
 *   save/load  serializeProject -> parseProjectJson: no repairs, the same map (levelsFingerprint), the same space.
 *   export     what an exported game carries: forGame -> buildPackage -> readPackage: the same map and space.
 *   check      the map check (validateLevel): its errors.
 *
 * Batch: VQA_STOREYS=1 VQA_FROM=i VQA_N=n VQA_OUT=name VQA_BUDGET_S=s [VQA_SWITCH=1: turn VERT's storey switch on
 * for this run, as SFM_STOREYS=1 does] [VQA_TRAVERSE=0: skip the bot]. Maps from vqa-floors' floorsOptions(i).
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { generateMap, type GenOptions } from '../generator';
import { STOREY_SWITCH } from '../generator/storeys';
import { UPSTAIRS } from '../generator/populate';
import { FAR, type Nav } from '../../runtime/nav';
import { headlessGame } from '../playable/headless';
import { buildSpace, canStepSpans, cellSpan, columnIndex, spanAt, SPAN_ROOF, type Space } from '../space';
import { isFoe } from '../rules';
import { createProject } from '../defaults';
import { levelsFingerprint, parseProjectJson, serializeProject } from '../normalize';
import { forGame } from '../exporting';
import { buildPackage, readPackage } from '../package';
import { validateLevel } from '../validate';
import { textureExists } from '../../assets/builtin';
import type { Story } from '../story';
import { PLAYER_HEIGHT, type Difficulty, type Level } from '../types';
import { measureMap } from './vqa-lib.test';
import { floorsOptions, islands, startOf, stepsFrom, teleportEdges, traverse, twoStorey } from './vqa-floors.test';
import { editFloor } from '../maps';
import { updateCells } from '../ops';

const N4: readonly [number, number][] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

const isPickup = (type: string) => /^(pickup_|ammo_|weapon_|key_)/.test(type);

/** A span the player can stand in: a floor cell's own surface with headroom (not a roof, not a window). */
function walkable(level: Level, space: Space, s: number): boolean {
  const f = space.floorOf[s];
  const c = space.column[s];
  const cell = level.floors[f]?.cells[c];
  return (
    !(space.flags[s] & SPAN_ROOF) &&
    !!cell &&
    cell.kind === 'floor' &&
    !cell.window &&
    space.top[s] - space.bottom[s] >= PLAYER_HEIGHT &&
    cellSpan(space, f, c % space.width, Math.floor(c / space.width)) === s
  );
}

export interface StairWalk {
  f: number;
  id: number;
  steps: number;
  rise: number;
  up: boolean;
  down: boolean;
  why?: string;
  /** Arrived beside the end cell, not in it: something stands there (a solid decoration on a flight's foot or landing). */
  blockedEnd?: string[];
}

/** The spans beside span s (4 ways): cell, floor, height, headroom, stairs number, and whether each way can be stepped. */
function around(level: Level, space: Space, s: number, stairs: Set<number>): string {
  const c = space.column[s];
  const x = c % space.width;
  const y = (c - x) / space.width;
  const out: string[] = [`at (${x}, ${y}) f${space.floorOf[s]} z ${space.bottom[s]}..${space.top[s]}`];
  for (const [dx, dy] of N4) {
    const nc = columnIndex(space, x + dx, y + dy);
    if (nc < 0) continue;
    for (let t = space.first[nc]; t < space.first[nc] + space.count[nc]; t++) {
      const f = space.floorOf[t];
      const cell = level.floors[f]?.cells[nc];
      out.push(
        `(${x + dx}, ${y + dy}) f${f} ${cell?.kind}${cell?.stairs !== undefined ? ` stairs ${cell.stairs}` : ''}${cell?.door ? ' door' : ''} z ${space.bottom[t]}..${space.top[t]}${stairs.has(t) ? ' [same stairs]' : ''} walk ${walkable(level, space, t) ? 'y' : 'n'} step ${canStepSpans(space, s, t) ? 'y' : 'n'}/${canStepSpans(space, t, s) ? 'y' : 'n'}`,
      );
    }
  }
  return out.join('; ');
}

/** Shortest walk (spans) from a to b by the game's own step rule; null when none within `max` spans. */
function spanPath(space: Space, a: number, b: number, max = 400, allowed?: Set<number>): number[] | null {
  const prev = new Map<number, number>([[a, -1]]);
  const q = [a];
  for (let h = 0; h < q.length && q.length < 20000; h++) {
    const s = q[h];
    if (s === b) break;
    const c = space.column[s];
    const x = c % space.width;
    const y = (c - x) / space.width;
    for (const [dx, dy] of N4) {
      const nc = columnIndex(space, x + dx, y + dy);
      if (nc < 0) continue;
      for (let t = space.first[nc]; t < space.first[nc] + space.count[nc]; t++)
        if (!prev.has(t) && (!allowed || allowed.has(t)) && canStepSpans(space, s, t)) {
          prev.set(t, s);
          q.push(t);
        }
    }
  }
  if (!prev.has(b)) return null;
  const path: number[] = [];
  for (let s = b; s >= 0; s = prev.get(s)!) path.unshift(s);
  return path.length <= max ? path : null;
}

/**
 * Every staircase walked up and down by the real player (the game's Mover). Enemies are left out of the copy walked
 * (they would fight or block), nothing else changes.
 */
export function walkStairs(level: Level, space: Space): StairWalk[] {
  const quiet: Level = { ...level, floors: level.floors.map((fl) => ({ ...fl, things: fl.things.filter((t) => !isFoe(t)) })) };
  const g = headlessGame(quiet, { difficulty: 'easy' });
  const P = (g as unknown as { player: { x: number; y: number; z: number; yaw: number } }).player;
  const out: StairWalk[] = [];
  level.floors.forEach((fl, f) => {
    const runs = new Map<number, number[]>();
    fl.cells.forEach((c, i) => {
      if (c.kind === 'floor' && c.stairs !== undefined) {
        const r = runs.get(c.stairs) ?? [];
        r.push(i);
        runs.set(c.stairs, r);
      }
    });
    for (const [id, cells] of runs) {
      const stairSpans = new Set(cells.map((i) => cellSpan(space, f, i % fl.width, Math.floor(i / fl.width))).filter((s) => s >= 0));
      const isDoor = (q: number) => !!level.floors[space.floorOf[q]]?.cells[space.column[q]]?.door;
      const res: StairWalk = { f, id, steps: cells.length, rise: 0, up: false, down: false };
      const blockedEnds: string[] = [];
      out.push(res);
      if (!stairSpans.size) {
        res.why = 'no span on its cells';
        continue;
      }
      const list = [...stairSpans];
      const low = list.reduce((a, b) => (space.bottom[b] < space.bottom[a] ? b : a));
      const high = list.reduce((a, b) => (space.bottom[b] > space.bottom[a] ? b : a));
      // The floor beside each end, both ways walkable: the lowest beside the lowest stair, the highest beside the top one.
      const beside = (s: number) => {
        const c = space.column[s];
        const x = c % space.width;
        const y = (c - x) / space.width;
        const o: number[] = [];
        for (const [dx, dy] of N4) {
          const nc = columnIndex(space, x + dx, y + dy);
          if (nc < 0) continue;
          for (let t = space.first[nc]; t < space.first[nc] + space.count[nc]; t++)
            if (!stairSpans.has(t) && walkable(level, space, t) && canStepSpans(space, s, t) && canStepSpans(space, t, s)) o.push(t);
        }
        return o;
      };
      // Beside ANY of the lowest (highest) stair cells: a flight 2 wide has two (balcony stairs: one is against the wall).
      const lows = list.filter((q) => space.bottom[q] === space.bottom[low]);
      const highs = list.filter((q) => space.bottom[q] === space.bottom[high]);
      const feet = [...new Set(lows.flatMap(beside))];
      const tops = [...new Set(highs.flatMap(beside))];
      if (!feet.length || !tops.length) {
        const end = !feet.length ? low : high;
        res.why = `${!feet.length ? 'no floor to walk onto at its foot' : 'no floor to walk onto at its top'} (${(!feet.length ? lows : highs).map((q) => around(level, space, q, stairSpans)).join(' | ')})`;
        void end;
        continue;
      }
      // A door cell is a poor place to start or end (the player would stand inside a closed door): others first.
      const pick = (l: number[], better: (a: number, b: number) => boolean) => {
        const plain = l.filter((q) => !isDoor(q));
        return (plain.length ? plain : l).reduce((a, b) => (better(b, a) ? b : a));
      };
      const foot = pick(feet, (b, a) => space.bottom[b] < space.bottom[a]);
      const top = pick(tops, (b, a) => space.bottom[b] > space.bottom[a]);
      res.rise = Math.round((space.bottom[top] - space.bottom[foot]) * 10) / 10;
      /** Stuck on the way to (tx, ty): can a person get off? Sidestep either way, jump, or walk to another cell beside the end. */
      const escape = (tx: number, ty: number, others: number[]): string => {
        const reach = (x: number, y: number, secs: number) => {
          for (let t = 0; t < secs; t += 0.05) {
            if (Math.hypot(x - P.x, y - P.y) <= 0.35) return true;
            P.yaw = Math.atan2(y - P.y, x - P.x);
            g.setCondition(200, 100);
            g.simulate({ forward: 1 }, 0.05);
          }
          return Math.hypot(x - P.x, y - P.y) <= 0.35;
        };
        for (const side of [-1, 1]) {
          P.yaw = Math.atan2(ty - P.y, tx - P.x);
          g.simulate({ strafe: side }, 0.4);
          if (reach(tx, ty, 2)) return `sidestep ${side < 0 ? 'left' : 'right'} then on`;
        }
        P.yaw = Math.atan2(ty - P.y, tx - P.x);
        g.simulate({ forward: 1, jump: true }, 0.05);
        if (reach(tx, ty, 2)) return 'jump then on';
        for (const o of others) {
          const c = space.column[o];
          const ox = (c % space.width) + 0.5;
          const oy = Math.floor(c / space.width) + 0.5;
          if (reach(ox, oy, 2.5)) return `walked off to the other cell beside the end (${ox - 0.5}, ${oy - 0.5})`;
        }
        return 'none: truly stuck';
      };
      const walk = (from: number, to: number, others: number[] = []): string | null => {
        // Along the flight itself (as a player uses stairs), not dropping off its side; any way only if there is none.
        const along = new Set([...stairSpans, ...feet, ...tops]);
        const path = spanPath(space, from, to, 400, along) ?? spanPath(space, from, to);
        if (!path) return `no way by the step rule from (${cx(from)}) to (${cx(to)})`;
        const c0 = space.column[from];
        g.teleport((c0 % space.width) + 0.5, Math.floor(c0 / space.width) + 0.5, space.floorOf[from]);
        g.setCondition(200, 100);
        g.simulate({}, 0.1);
        const floorZ = Math.min(space.bottom[from], space.bottom[to]);
        for (let k = 1; k < path.length; k++) {
          const c = space.column[path[k]];
          const tx = (c % space.width) + 0.5;
          const ty = Math.floor(c / space.width) + 0.5;
          let t = 0;
          // A door on the way (or the one it stands in): face it and use it, as a player does, and let it open.
          if (isDoor(path[k]) || (k === 1 && isDoor(path[0]))) {
            P.yaw = Math.atan2(ty - P.y, tx - P.x);
            g.simulate({ use: true }, 0.1);
            g.simulate({}, 0.8);
          }
          while (Math.hypot(tx - P.x, ty - P.y) > 0.3 && t < 3) {
            P.yaw = Math.atan2(ty - P.y, tx - P.x);
            g.setCondition(200, 100);
            g.simulate({ forward: 1 }, 0.05);
            t += 0.05;
            if (P.z < floorZ - 1) return `fell to z ${P.z.toFixed(1)} at (${P.x.toFixed(1)}, ${P.y.toFixed(1)})`;
          }
          if (t >= 3 && k === path.length - 1) {
            // Off the stairs, on the far floor's height, beside the end cell (something stands in it): arrived, if the
            // player can then walk on to another cell.
            const here = spanAt(space, Math.floor(P.x), Math.floor(P.y), P.z + 0.01);
            if (here >= 0 && !stairSpans.has(here) && Math.abs(space.bottom[here] - space.bottom[to]) < 0.5 && Math.hypot(tx - P.x, ty - P.y) < 1.5) {
              const hc = space.column[here];
              const hx = hc % space.width;
              const hy = (hc - hx) / space.width;
              for (const [dx, dy] of N4) {
                const nc = columnIndex(space, hx + dx, hy + dy);
                if (nc < 0 || nc === space.column[to]) continue;
                for (let q = space.first[nc]; q < space.first[nc] + space.count[nc]; q++) {
                  if (stairSpans.has(q) || !walkable(level, space, q) || !canStepSpans(space, here, q) || Math.abs(space.bottom[q] - space.bottom[here]) > 0.5) continue;
                  const ox = hx + dx + 0.5;
                  const oy = hy + dy + 0.5;
                  for (let w = 0; w < 2.5 && Math.hypot(ox - P.x, oy - P.y) > 0.35; w += 0.05) {
                    P.yaw = Math.atan2(oy - P.y, ox - P.x);
                    g.setCondition(200, 100);
                    g.simulate({ forward: 1 }, 0.05);
                  }
                  if (Math.hypot(ox - P.x, oy - P.y) <= 0.35) {
                    const near = level.floors
                      .flatMap((fl2, f2) => fl2.things.filter((q2) => Math.abs(q2.x - tx) < 0.8 && Math.abs(q2.y - ty) < 0.8).map((q2) => `${q2.type}@f${f2}(${q2.x},${q2.y})`))
                      .slice(0, 4);
                    blockedEnds.push(`(${tx - 0.5}, ${ty - 0.5}) f${space.floorOf[to]}: ${near.join(' ') || 'nothing listed'}`);
                    return null;
                  }
                }
              }
            }
          }
          if (t >= 3) {
            const near = level.floors
              .flatMap((fl2, f2) => fl2.things.filter((q) => Math.abs(q.x - tx) < 1.5 && Math.abs(q.y - ty) < 1.5).map((q) => `${q.type}@f${f2}(${q.x},${q.y})`))
              .slice(0, 6);
            const where = `stuck at (${P.x.toFixed(2)}, ${P.y.toFixed(2)}, z ${P.z.toFixed(1)}) going to (${tx}, ${ty}, z ${space.bottom[path[k]]})`;
            const esc = escape(tx, ty, k === path.length - 1 ? others : []);
            return `${where}; escape: ${esc}; things there: ${near.join(' ') || 'none'}; ${around(level, space, path[k], stairSpans)}`;
          }
        }
        g.simulate({}, 0.3);
        const end = spanAt(space, Math.floor(P.x), Math.floor(P.y), P.z + 0.01);
        return end === to ? null : `ended on span ${end} (z ${P.z.toFixed(1)}), not the far floor (z ${space.bottom[to]})`;
      };
      const cx = (s: number) => {
        const c = space.column[s];
        return `${c % space.width}, ${Math.floor(c / space.width)}, z ${space.bottom[s]}`;
      };
      const u = walk(foot, top, tops.filter((q) => q !== top));
      const d = walk(top, foot, feet.filter((q) => q !== foot));
      res.up = !u;
      res.down = !d;
      if (u || d) res.why = [u && `up: ${u}`, d && `down: ${d}`].filter(Boolean).join('; ');
      if (blockedEnds.length) res.blockedEnd = blockedEnds;
    }
  });
  try {
    g.stop();
  } catch {
    /* headless */
  }
  return out;
}

/** Walkable spans of each floor layer: how many, reached from the start, and leading back to it. */
export function floorReach(level: Level, space: Space) {
  const start = startOf(level, space);
  if (!start || start.span < 0) return null;
  const tele = teleportEdges(level, space);
  const fwd = stepsFrom(space, [start.span], tele);
  const back = stepsFrom(space, [start.span], tele, true);
  const per = level.floors.map(() => ({ walkable: 0, reached: 0, leadsBack: 0 }));
  for (let s = 0; s < space.spanCount; s++) {
    if (!walkable(level, space, s)) continue;
    const p = per[space.floorOf[s]];
    p.walkable++;
    if (fwd[s] >= 0) p.reached++;
    if (fwd[s] >= 0 && back[s] >= 0) p.leadsBack++;
  }
  return { per, islands: islands(level, space, fwd).filter((i) => i.cells >= 4 || i.things.length) };
}

const kindOf = (type: string, foe: boolean): string | null =>
  foe
    ? 'enemy'
    : type.startsWith('weapon_')
      ? 'weapon'
      : type.startsWith('ammo_') || type === 'power_backpack'
        ? 'ammo'
        : ['pickup_health', 'pickup_vial', 'pickup_medkit', 'power_health_bonus', 'power_mega', 'medic_station'].includes(type)
          ? 'health'
          : type === 'pickup_armor' || type === 'pickup_helmet' || type === 'power_armor_bonus'
            ? 'armor'
            : type === 'checkpoint'
              ? 'checkpoint'
              : type.startsWith('key_')
                ? 'key'
                : null;

/**
 * The owner's ask (2026-12-08): the floors above hold enemies, weapons, health, ammo and maybe checkpoints, all
 * reachable. Each upper AREA (a connected walkable part of a floor layer above the ground: one storey or gallery) and
 * what stands on it, and whether the player can get to each thing and back (doors open, teleporters followed).
 */
export function upstairs(level: Level, space: Space) {
  const start = startOf(level, space);
  const tele = teleportEdges(level, space);
  const fwd = start && start.span >= 0 ? stepsFrom(space, [start.span], tele) : new Int32Array(space.spanCount).fill(-1);
  const back = start && start.span >= 0 ? stepsFrom(space, [start.span], tele, true) : new Int32Array(space.spanCount).fill(-1);
  const area = new Int32Array(space.spanCount).fill(-1);
  const areas: { f: number; spans: number; z: number; has: Record<string, number>; unreachable: string[] }[] = [];
  for (let s0 = 0; s0 < space.spanCount; s0++) {
    if (area[s0] >= 0 || space.floorOf[s0] === 0 || !walkable(level, space, s0)) continue;
    const id = areas.length;
    const f = space.floorOf[s0];
    const comp = [s0];
    area[s0] = id;
    for (let h = 0; h < comp.length; h++) {
      const s = comp[h];
      const c = space.column[s];
      const x = c % space.width;
      const y = (c - x) / space.width;
      for (const [dx, dy] of N4) {
        const nc = columnIndex(space, x + dx, y + dy);
        if (nc < 0) continue;
        for (let t = space.first[nc]; t < space.first[nc] + space.count[nc]; t++)
          if (area[t] < 0 && space.floorOf[t] === f && walkable(level, space, t) && canStepSpans(space, s, t) && canStepSpans(space, t, s)) {
            area[t] = id;
            comp.push(t);
          }
      }
    }
    areas.push({ f, spans: comp.length, z: space.bottom[s0], has: {}, unreachable: [] });
  }
  level.floors.forEach((fl, f) => {
    if (f === 0) return;
    for (const t of fl.things) {
      const k = kindOf(t.type, isFoe(t));
      if (!k) continue;
      const s = cellSpan(space, f, Math.floor(t.x), Math.floor(t.y));
      const a = s >= 0 ? area[s] : -1;
      if (a < 0) {
        areas.push({ f, spans: 0, z: s >= 0 ? space.bottom[s] : NaN, has: { [k]: 1 }, unreachable: [`${t.type} (${t.x}, ${t.y}) not on a walkable upper area`] });
        continue;
      }
      areas[a].has[k] = (areas[a].has[k] ?? 0) + 1;
      if (fwd[s] < 0 || back[s] < 0) areas[a].unreachable.push(`${t.type} (${t.x}, ${t.y}) ${fwd[s] < 0 ? 'not reached' : 'no way back'}`);
    }
  });
  const real = areas.filter((a) => a.spans >= 4);
  const n = (k: string) => real.filter((a) => a.has[k]).length;
  return {
    upperAreas: real.length,
    withEnemy: n('enemy'),
    withPickup: real.filter((a) => a.has.weapon || a.has.health || a.has.ammo).length,
    withWeapon: n('weapon'),
    withHealth: n('health'),
    withAmmo: n('ammo'),
    withCheckpoint: n('checkpoint'),
    empty: real.filter((a) => !Object.keys(a.has).length).length,
    things: Object.fromEntries(['enemy', 'weapon', 'health', 'ammo', 'armor', 'checkpoint', 'key'].map((k) => [k, areas.reduce((x, a) => x + (a.has[k] ?? 0), 0)])),
    unreachable: areas.flatMap((a) => a.unreachable),
    areas: areas.map((a) => ({ f: a.f, spans: a.spans, z: a.z, has: a.has })),
  };
}

/**
 * DENS S7: the enemies standing on floors above, woken with the player at the start (kept alive, standing still) for
 * `seconds`: does the game's own distance map give each a way to the player, does it come (half its distance, or sees
 * and fights), does it come down a storey; and does each stand on a cell of a storey part (GenResult.storeys).
 */
export function upstairsEnemies(level: Level, story: Story | undefined, d: Difficulty, parts: { floor: number; cells: number[] }[], seconds = 30) {
  const upIds = new Map<string, number>();
  const offPart: string[] = [];
  level.floors.forEach((fl, f) => {
    if (f === 0) return;
    const ok = new Set(parts.filter((q) => q.floor === f).flatMap((q) => q.cells));
    for (const t of fl.things)
      if (isFoe(t)) {
        upIds.set(t.id, f);
        if (!ok.has(Math.floor(t.y) * fl.width + Math.floor(t.x))) offPart.push(`${t.type} f${f} (${t.x}, ${t.y})`);
      }
  });
  if (!upIds.size) return null;
  const g = headlessGame(level, { story, difficulty: d });
  type E = { id: string; x: number; y: number; z: number; span: number; mode: string; seesPlayer: boolean; def: { id?: string; radius: number; moves?: string; swims?: boolean } };
  const I = g as unknown as { enemies: E[]; nav: Nav; flyNav?: Nav; dryNav?: Nav };
  g.setCondition(200, 100);
  g.wakeAll();
  g.simulate({}, 0.05);
  const navOf = (e: E) => (e.def.moves === 'fly' && I.flyNav ? I.flyNav : !e.def.swims && I.dryNav ? I.dryNav : I.nav);
  const ws = I.enemies
    .filter((e) => upIds.has(e.id) && e.mode !== 'dead')
    .map((e) => ({ e, z0: e.z, d0: navOf(e).dist[e.span], minD: navOf(e).dist[e.span], saw: false, down: false }));
  for (let t = 0; t < seconds; t += 0.25) {
    g.setCondition(200, 100);
    g.simulate({}, 0.25);
    for (const w of ws) {
      if (w.e.mode === 'dead') continue;
      const dd = navOf(w.e).dist[w.e.span];
      if (dd < w.minD) w.minD = dd;
      if (w.e.seesPlayer || w.e.mode === 'attack') w.saw = true;
      if (w.z0 - w.e.z >= 4) w.down = true;
    }
  }
  try {
    g.stop();
  } catch {
    /* headless */
  }
  const way = ws.filter((w) => w.d0 < FAR);
  const came = way.filter((w) => w.saw || w.minD <= Math.max(4, w.d0 / 2));
  const kinds = new Map<string, number>();
  for (const w of ws) {
    const k = `${w.e.def.id ?? '?'} r${w.e.def.radius} ${w.e.def.moves ?? 'walk'}`;
    kinds.set(k, (kinds.get(k) ?? 0) + 1);
  }
  return {
    enemies: ws.length,
    withWay: way.length,
    came: came.length,
    cameDown: ws.filter((w) => w.down).length,
    noWay: ws.filter((w) => w.d0 >= FAR).map((w) => `${w.e.def.id} at (${w.e.x.toFixed(1)}, ${w.e.y.toFixed(1)}, z ${w.e.z})`).slice(0, 6),
    notCome: way.filter((w) => !came.includes(w)).map((w) => `${w.e.def.id} at (${w.e.x.toFixed(1)}, ${w.e.y.toFixed(1)}, z ${w.e.z}) from ${w.d0}, best ${w.minD}`).slice(0, 6),
    maxRadius: Math.max(...ws.map((w) => w.e.def.radius)),
    kinds: Object.fromEntries(kinds),
    offPart,
  };
}

/** Save and load, and what an exported game carries: the same map and the same space after each. */
export async function persistence(level: Level) {
  const fp = levelsFingerprint([level]);
  const sp0 = buildSpace(level);
  const sameSpace = (l: Level) => {
    const s = buildSpace(l);
    return s.spanCount === sp0.spanCount && s.bottom.every((v, i) => v === sp0.bottom[i]) && s.top.every((v, i) => v === sp0.top[i]);
  };
  const project = createProject('VQA storeys', level);
  const out: Record<string, unknown> = {};
  try {
    const back = parseProjectJson(serializeProject(project));
    const l = back.project.levels.find((x) => x.id === level.id);
    out.save = { repairs: back.repairs.length, same: !!l && levelsFingerprint([l]) === fp, sameSpace: !!l && sameSpace(l), floors: l?.floors.length };
  } catch (err) {
    out.save = { crash: String(err).slice(0, 300) };
  }
  try {
    const pkg = await buildPackage(forGame(project));
    const got = await readPackage(pkg);
    const l = got.project.levels.find((x) => x.id === level.id);
    out.export = { repairs: got.repairs.length, same: !!l && levelsFingerprint([l]) === fp, sameSpace: !!l && sameSpace(l), floors: l?.floors.length, bytes: pkg.length };
  } catch (err) {
    out.export = { crash: String(err).slice(0, 300) };
  }
  return out;
}

describe('VQA storey harness (self-tests)', () => {
  it('walks the stairs between two floor layers up and down with the real player', () => {
    const level = twoStorey(true);
    const space = buildSpace(level);
    const w = walkStairs(level, space);
    console.log('two-storey stairs:', JSON.stringify(w));
    expect(w.length).toBeGreaterThan(0);
    const main = w.reduce((a, b) => (b.rise > a.rise ? b : a));
    expect(main.rise).toBeGreaterThanOrEqual(6);
    expect(main.up, main.why).toBe(true);
    expect(main.down, main.why).toBe(true);
    const r = floorReach(level, space)!;
    expect(r.per[1].walkable).toBeGreaterThan(0);
    expect(r.per[1].reached).toBe(r.per[1].walkable);
  });
  it('reports stairs whose top is walled off (negative control)', () => {
    let level = twoStorey(true);
    const space0 = buildSpace(level);
    const before = walkStairs(level, space0).reduce((a, b) => (b.rise > a.rise ? b : a));
    // Wall in every cell of the floor above beside the stairs' line (y 3..5), from x 2 to 10.
    level = editFloor(level, level.floors[1].id, (f) =>
      updateCells(f, [3, 4, 5].flatMap((y) => [2, 3, 4, 5, 6, 7, 8, 9, 10].map((x) => y * f.width + x)), (c) => ({ ...c, kind: 'wall' as const })),
    );
    const space = buildSpace(level);
    const w = walkStairs(level, space);
    console.log('walled-off top:', JSON.stringify(w), 'before:', JSON.stringify(before));
    const main = w.find((q) => q.id === before.id && q.f === before.f);
    expect(main && main.up && main.rise >= 6).toBeFalsy();
    const r = floorReach(level, space)!;
    expect(r.per[1].reached).toBeLessThan(r.per[1].walkable);
  });
  it('save/load and the export package keep a two-floor map and its space', async () => {
    const p = await persistence(twoStorey(true));
    console.log('persistence:', JSON.stringify(p));
    expect(p.save).toMatchObject({ same: true, sameSpace: true, floors: 2 });
    expect(p.export).toMatchObject({ same: true, sameSpace: true, floors: 2 });
  });
});

const ON = process.env.VQA_STOREYS === '1';
const FROM = Number(process.env.VQA_FROM ?? 0);
const N = Number(process.env.VQA_N ?? 0);
const BUDGET = Number(process.env.VQA_BUDGET_S ?? 400) * 1000;
const DIR = process.env.VQA_DIR ?? '.agents/vqa';
const OUT = `${DIR}/${process.env.VQA_OUT ?? 'storeys'}.jsonl`;
const EXTRA = process.env.VQA_EXTRA ? (JSON.parse(process.env.VQA_EXTRA) as Partial<GenOptions>) : {};
const BOT = process.env.VQA_TRAVERSE !== '0';
/** VQA_OPTS: a JSON list of generator options to run instead of floorsOptions (items FROM, FROM+1, ...). */
const OPTS = process.env.VQA_OPTS ? (JSON.parse(process.env.VQA_OPTS) as Partial<GenOptions>[]) : null;

it.skipIf(!ON || !N)(
  'VQA storeys batch: every floor reached both ways, every stair walked up and down, things reachable, saved, exported',
  async () => {
    if (process.env.VQA_SWITCH === '1') STOREY_SWITCH.on = true;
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
      const o = OPTS ? { ...OPTS[i - FROM] } : { ...floorsOptions(i), ...EXTRA };
      if (OPTS && !OPTS[i - FROM]) break;
      let line: Record<string, unknown>;
      try {
        const g0 = performance.now();
        const r = generateMap(o);
        const genMs = Math.round(performance.now() - g0);
        const level = r.level;
        let upSame: boolean | null = null;
        if (process.env.VQA_UPCMP === '1') {
          const was = UPSTAIRS.on;
          UPSTAIRS.on = !was;
          try {
            const r2 = generateMap(o);
            upSame = r2.level.floors.length === 1 && level.floors.length === 1 ? levelsFingerprint([r2.level]) === levelsFingerprint([level]) : null;
          } finally {
            UPSTAIRS.on = was;
          }
        }
        const floorsUsed = level.floors.filter((fl) => fl.cells.some((c) => c.kind === 'floor')).length;
        line = {
          i,
          opts: o,
          ok: r.ok,
          attempt: r.attempt,
          genMs,
          floors: level.floors.length,
          floorsUsed,
          upstairsOn: UPSTAIRS.on,
          stackOn: STOREY_SWITCH.stack,
          upSame,
          elevations: level.floors.map((fl) => fl.elevation),
          storeyNotes: (r as unknown as { summary?: { storeyNotes?: string[] } }).summary?.storeyNotes,
          parts: ((r as unknown as { storeys?: { floor: number; kind: string; z: number; cells: number[]; flight?: number[] }[] }).storeys ?? []).map((q) => ({
            floor: q.floor,
            kind: q.kind,
            z: q.z,
            cells: q.cells.length,
            flight: q.flight?.length,
          })),
        };
        if (r.ok && (floorsUsed >= 2 || process.env.VQA_ALLMAPS === '1')) {
          const story = { sequences: r.sequences ?? [], documents: r.documents, speakers: r.speakers ?? [], dialogues: r.dialogues ?? [] } as Story;
          const space = buildSpace(level);
          line.reach = floorReach(level, space);
          line.stairs = walkStairs(level, space);
          line.upstairs = upstairs(level, space);
          const parts = (r as unknown as { storeys?: { floor: number; cells: number[] }[] }).storeys ?? [];
          line.upEnemies = upstairsEnemies(level, story, o.difficulty!, parts);
          const m = measureMap(level, story, o.difficulty!);
          const perFloor = level.floors.map((fl) => ({ foes: fl.things.filter((t) => isFoe(t)).length, pickups: fl.things.filter((t) => isPickup(t.type)).length }));
          line.things = {
            perFloor,
            foesUnreachable: m.bad.unreachable,
            foesCannotWalkToStart: m.bad.cannotWalkToStart,
            foesInWall: m.bad.inWall,
            pickupsUnreachable: m.res.unreachable,
            pickupsInWall: m.res.inWall,
            bad: m.badList.filter((b) => b.why.some((w) => w === 'unreachable' || w === 'in-wall' || w === 'cannot-walk-to-start')).slice(0, 8),
          };
          line.check = validateLevel(level, textureExists, story)
            .filter((p) => p.severity === 'error')
            .map((p) => p.message)
            .slice(0, 8);
          line.persist = await persistence(level);
          if (BOT) {
            const tr = traverse(level, story, o.difficulty!, o.mode === 'coop', false, 8);
            line.bot = {
              targets: tr.targets.map((t) => ({ kind: t.kind, f: t.f, z: t.z, to: t.to.finished, back: t.back.finished, why: t.to.why ?? t.back.why })),
              traps: tr.traps.cells,
              ms: tr.ms,
            };
          }
        }
      } catch (err) {
        line = { i, opts: o, crash: String((err as Error)?.stack ?? err).slice(0, 800) };
      }
      appendFileSync(OUT, JSON.stringify(line) + '\n');
    }
  },
  60 * 60 * 1000,
);
