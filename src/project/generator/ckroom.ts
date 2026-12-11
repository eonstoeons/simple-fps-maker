/**
 * DQA-30 and QA2-6 (coordinator's ruling: a map type that wants checkpoints keeps a safe spot on the main way; make
 * room, never loosen the checkpoint rules): when CKGEN's placer finds a spot on the main way where a checkpoint is
 * wanted and the only rule against it is "too close to enemies" (PlaceResult.crowded), the generator moves the enemies
 * that crowd it, each to the nearest free spot of its own area by the enemy placer's own rules, where it no longer
 * crowds that spot, a checkpoint already placed or one of LVL's quiet patches. Then CKGEN places again (the caller).
 *
 * What a move keeps: the same enemy (id, kind, facing, props: hidden, easy, waves, all of it), on the ground floor it
 * stood on, in the same generator area (built.owner), on the same level of it (walked to without a step more than the
 * player's), within 12 cells, as populate's safety pass (settleFoes) moves one: the shared rules of enemyCheck.ts
 * (foeSpotProblem: a floor it can stand on, headroom, its body clear of walls, ledges and solid props, the gap to every
 * other enemy, not by the start), no other thing on the cell, not by an opening or a solid prop, not by a quiet patch.
 * The count of enemies, their kinds and their areas never change, so the density's totals stay. A boss never moves,
 * nor an enemy upstairs. A spot whose enemies cannot all move keeps them all where they were.
 */
import type { CrowdedSpot } from '../checkpointgen/place';
import { foeCrowds } from '../checkpointgen/analyse';
import { solidRadius } from '../presets';
import { isFoe } from '../rules';
import { enemyDef } from '../../runtime/enemies';
import { MAX_STEP_UP, type CellPos, type EnemyId, type Level, type Thing } from '../types';
import { byQuietPatch, foeHeadroom, foeRadius, foeSpotProblem } from './enemyCheck';
import type { Built } from './geometry';

/** Switch: off makes no room (the checkpoints as before), to compare (SFM_CK_ROOM=0 in a measure). */
export const CK_ROOM = { on: !(typeof process !== 'undefined' && process.env?.SFM_CK_ROOM === '0') };

/** How far (cells) an enemy may be moved: as far as populate's safety pass looks. */
const MOVE_REACH = 12;

export interface RoomMove {
  id: string;
  from: CellPos;
  to: CellPos;
}

export interface RoomResult {
  /** The map with the enemies moved (the same object when none moved). */
  level: Level;
  moved: RoomMove[];
  /** How many of the crowded spots were cleared. */
  cleared: number;
}

/**
 * Move the enemies crowding `crowded` (in order: the first ones matter most) where that clears a spot, by the enemy
 * placer's rules. `keepClear`: cells no moved enemy may crowd (the checkpoints already placed); `quiet`: LVL's quiet
 * patches (populate's stats.quiet); `upper`: whether the checkpoint rules count enemies on other floors (analyse's own).
 */
export function makeRoomForCheckpoints(
  level: Level,
  built: Pick<Built, 'owner' | 'openings'>,
  crowded: readonly CrowdedSpot[],
  keepClear: readonly { floor: number; x: number; y: number }[],
  quiet: readonly { at: CellPos }[],
  upper: boolean,
): RoomResult {
  const ground = level.floors[0];
  if (!ground || !crowded.length) return { level, moved: [], cleared: 0 };
  const W = ground.width;
  const H = ground.height;
  let things = ground.things;
  // The grids populate's safety pass uses (its candidates): a thing on the cell, an opening's 3 by 3, a solid prop's reach.
  const occ = new Uint8Array(W * H);
  const solid = new Uint8Array(W * H);
  const opening = new Uint8Array(W * H);
  for (const t of things) {
    const tx = Math.floor(t.x);
    const ty = Math.floor(t.y);
    if (tx >= 0 && ty >= 0 && tx < W && ty < H) occ[ty * W + tx]++;
    const r = solidRadius(t);
    if (r <= 0) continue;
    const R = Math.ceil(r + 0.3);
    for (let y = ty - R; y <= ty + R; y++)
      for (let x = tx - R; x <= tx + R; x++)
        if (x >= 0 && y >= 0 && x < W && y < H && Math.hypot(t.x - (x + 0.5), t.y - (y + 0.5)) < r + 0.3) solid[y * W + x] = 1;
  }
  for (const o of built.openings)
    for (let y = o.at.y - 1; y <= o.at.y + 1; y++)
      for (let x = o.at.x - 1; x <= o.at.x + 1; x++) if (x >= 0 && y >= 0 && x < W && y < H) opening[y * W + x] = 1;
  // LVL's quiet patches: nothing on their 3 by 3 (populate's hushGrid).
  const hush = new Uint8Array(W * H);
  for (const q of quiet)
    for (let y = q.at.y - 1; y <= q.at.y + 1; y++) for (let x = q.at.x - 1; x <= q.at.x + 1; x++) if (x >= 0 && y >= 0 && x < W && y < H) hush[y * W + x] = 1;
  const starts = things.filter((t) => t.type === 'player_start' || t.type === 'start_coop').map((t) => ({ x: t.x, y: t.y }));
  const floorNow = () => ({ ...ground, things });
  /** The cells of `area` reached from (x0, y0) by walking at its level (no wall, door or window, no step up or down more than the player's). */
  const sameLevel = (x0: number, y0: number, area: number): Uint8Array => {
    const seen = new Uint8Array(W * H);
    const q = [y0 * W + x0];
    seen[q[0]] = 1;
    for (let h = 0; h < q.length; h++) {
      const x = q[h] % W;
      const y = (q[h] - x) / W;
      const c = ground.cells[q[h]];
      for (const [dx, dy] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= W || ny >= H || Math.hypot(nx - x0, ny - y0) > MOVE_REACH) continue;
        const k = ny * W + nx;
        const d = ground.cells[k];
        if (seen[k] || built.owner[k] !== area || d.kind !== 'floor' || d.door || d.window || Math.abs(d.floorHeight - c.floorHeight) > MAX_STEP_UP) continue;
        seen[k] = 1;
        q.push(k);
      }
    }
    return seen;
  };
  const moved: RoomMove[] = [];
  const guard: { floor: number; x: number; y: number }[] = [...keepClear];
  let cleared = 0;
  /** Clear one spot of every enemy that crowds it now (all or none of them move): true when done. */
  const clearSpot = (want: CrowdedSpot): boolean => {
    // (foeCrowds reads the floors' cells, which no move changes, and the enemy it is given.)
    const crowds = (g: number, u: Thing) => foeCrowds(level, upper, want.floor, want.x, want.y, g, u);
    // Only enemies on the ground floor move (the safety pass's own floor).
    if (level.floors.some((fl, g) => g > 0 && fl.things.some((u) => crowds(g, u)))) return false;
    const before = things;
    const mine: RoomMove[] = [];
    let ok = true;
    for (const t of things.filter((u) => crowds(0, u))) {
      const to = newSpot(t, [...guard, want]);
      if (!to) {
        ok = false;
        break;
      }
      const from = { x: Math.floor(t.x), y: Math.floor(t.y) };
      things = things.map((u) => (u.id === t.id ? { ...u, x: to.x + 0.5, y: to.y + 0.5 } : u));
      occ[from.y * W + from.x]--;
      occ[to.y * W + to.x]++;
      mine.push({ id: t.id, from, to });
    }
    // (And none crowds it now: a boss, say, never moves.)
    if (ok) ok = !things.some((u) => crowds(0, u));
    if (!ok) {
      for (const m of mine.reverse()) {
        occ[m.to.y * W + m.to.x]--;
        occ[m.from.y * W + m.from.x]++;
      }
      things = before;
      return false;
    }
    moved.push(...mine);
    return true;
  };
  // Each checkpoint still wanted (a group): its spots in order, the first that can be cleared.
  const groups = [...new Set(crowded.map((c) => c.group))];
  for (const g of groups)
    for (const want of crowded.filter((c) => c.group === g))
      if (clearSpot(want)) {
        guard.push(want);
        cleared++;
        break;
      }
  return moved.length ? { level: { ...level, floors: [floorNow(), ...level.floors.slice(1)] }, moved, cleared } : { level, moved, cleared };

  /** The nearest free spot for enemy `t` (populate's safety pass: same area, within reach, the shared rules) that crowds none of `clear`. */
  function newSpot(t: Thing, clear: readonly { floor: number; x: number; y: number }[]): CellPos | null {
    if (t.type === 'enemy_boss' || t.props.boss === true) return null;
    const x0 = Math.floor(t.x);
    const y0 = Math.floor(t.y);
    if (x0 < 0 || y0 < 0 || x0 >= W || y0 >= H) return null;
    const area = built.owner[y0 * W + x0];
    const r = foeRadius(t.type);
    const head = Math.min((enemyDef(t.type.slice(6) as EnemyId)?.height ?? 7) + 0.5, foeHeadroom(ground.cells[y0 * W + x0]));
    const walk = sameLevel(x0, y0, area);
    const others = things.filter((u) => u.id !== t.id && isFoe(u)).map((u) => ({ x: u.x, y: u.y, r: foeRadius(u.type) }));
    const fl = floorNow();
    const cands: CellPos[] = [];
    for (let y = Math.max(0, y0 - MOVE_REACH); y <= Math.min(H - 1, y0 + MOVE_REACH); y++)
      for (let x = Math.max(0, x0 - MOVE_REACH); x <= Math.min(W - 1, x0 + MOVE_REACH); x++) {
        const k = y * W + x;
        if ((x === x0 && y === y0) || !walk[k] || occ[k] || opening[k] || solid[k] || hush[k]) continue;
        cands.push({ x, y });
      }
    cands.sort((p, q) => Math.hypot(p.x - x0, p.y - y0) - Math.hypot(q.x - x0, q.y - y0) || p.y - q.y || p.x - q.x);
    for (const p of cands) {
      if (foeSpotProblem(fl, p.x, p.y, r, head, others, starts) || byQuietPatch(fl, p.x, p.y, quiet)) continue;
      const there = { ...t, x: p.x + 0.5, y: p.y + 0.5 };
      if (clear.some((c) => foeCrowds(level, upper, c.floor, c.x, c.y, 0, there))) continue;
      return p;
    }
    return null;
  }
}
