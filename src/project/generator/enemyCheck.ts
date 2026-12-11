/**
 * DENS (owner spec 2.D, 5.D, 8; density spec 4, 10, 14): where an enemy may stand, and what is wrong with where a
 * map's enemies stand. One set of rules for the generator's safety pass (populate.ts) and for the tests and stress
 * probes, measured with each creature's own body radius and the game's own space and stepping rule (space.ts:
 * canStepSpans through reachableSpans):
 *   close: pairs nearer than foeGap (1.4 cells, more for big bodies); touch: pairs whose bodies overlap
 *   badCell: not floor, a hole, a door, stairs, a lift, a window, or a floor or water that hurts
 *   inProp: overlapping a solid prop's body
 *   wall: a body reaching a wall, a door, a window or a ledge more than a step up or down
 *   nearStart: within START_CLOSE cells of a start, or within START_NEAR with a clear line to it
 *   cutOff: walkers (not fliers) whose walk, lifts left out, never meets the player's walk from the start
 */
import { isFoe } from '../rules';
import { bodyReaches, solidRadius } from '../presets';
import { buildSpace, cellSpan, reachableSpans, type Space } from '../space';
import { enemyDef } from '../../runtime/enemies';
import { NEAR, seesAcross } from '../checkpointgen/analyse';
import { MAX_STEP_UP, OPEN, type Cell, type CellPos, type EnemyId, type Floor, type Level, type Thing } from '../types';

/** Nearer than this to a start is always too near. */
export const START_CLOSE = 3;
/** Nearer than this to a start with a clear line to it is too near. */
export const START_NEAR = 6;

/** An enemy thing type's body radius (cells). */
export const foeRadius = (type: string): number => enemyDef(type.slice(6) as EnemyId)?.radius ?? 0.4;
/** It flies (stairs, gaps and heights do not stop it). */
export const foeFlies = (type: string): boolean => enemyDef(type.slice(6) as EnemyId)?.moves === 'fly';
/** The least distance between two enemies' middles: 1.4 cells, or their bodies plus a little when they are big. */
export const foeGap = (r1: number, r2: number): number => Math.max(1.4, r1 + r2 + 0.2);

/** A cell no enemy may stand on. */
export function badFoeCell(c: Cell | undefined): boolean {
  return (
    !c ||
    c.kind !== 'floor' ||
    c.floor === OPEN ||
    !!c.door ||
    !!c.window ||
    !!c.lift ||
    c.stairs !== undefined ||
    (!!c.hazard && c.hazard !== 'none') ||
    !!c.water?.hazard
  );
}

/** A body of radius r standing at (x, y) reaches a wall, a door, a window or a ledge more than a step up or down. */
export function bodyBlocked(floor: Floor, x: number, y: number, r: number): boolean {
  const cx = Math.floor(x);
  const cy = Math.floor(y);
  const c0 = floor.cells[cy * floor.width + cx];
  if (!c0 || c0.kind !== 'floor') return true;
  const R = Math.ceil(r);
  for (let yy = cy - R; yy <= cy + R; yy++)
    for (let xx = cx - R; xx <= cx + R; xx++) {
      if ((xx === cx && yy === cy) || !bodyReaches(x, y, r, { x: xx, y: yy })) continue;
      const n = xx >= 0 && yy >= 0 && xx < floor.width && yy < floor.height ? floor.cells[yy * floor.width + xx] : undefined;
      if (!n || n.kind !== 'floor' || !!n.door || !!n.window || Math.abs(n.floorHeight - c0.floorHeight) > MAX_STEP_UP) return true;
    }
  return false;
}

/** A clear line between two cells of a floor (walls and closed doors block it). */
export function clearLine(floor: Floor, a: CellPos, b: CellPos): boolean {
  const n = Math.max(Math.abs(b.x - a.x), Math.abs(b.y - a.y));
  for (let k = 1; k < n; k++) {
    const x = Math.round(a.x + ((b.x - a.x) * k) / n);
    const y = Math.round(a.y + ((b.y - a.y) * k) / n);
    const c = floor.cells[y * floor.width + x];
    if (!c || c.kind !== 'floor' || c.door) return false;
  }
  return true;
}

/** Too near a start: within START_CLOSE cells, or within START_NEAR with a clear line to it. */
export function nearAStart(floor: Floor, x: number, y: number, starts: readonly { x: number; y: number }[]): boolean {
  return starts.some((s) => {
    const d = Math.hypot(s.x - x, s.y - y);
    return d < START_CLOSE || (d < START_NEAR && clearLine(floor, { x: Math.floor(x), y: Math.floor(y) }, { x: Math.floor(s.x), y: Math.floor(s.y) }));
  });
}

/** Overlapping a solid prop's body. */
export function inSolidProp(things: readonly Thing[], x: number, y: number, r: number): boolean {
  return things.some((p) => {
    const pr = solidRadius(p);
    return pr > 0 && Math.hypot(p.x - x, p.y - y) < pr + r;
  });
}

/** The headroom over a cell (open sky: no limit). */
export const foeHeadroom = (c: Cell): number => (c.ceiling === 'sky' ? Infinity : c.ceilingHeight - c.floorHeight);

/**
 * What is wrong with an enemy of body r standing in the middle of cell (x, y) of `floor`, needing `head` headroom, with
 * `others` (the other enemies kept: their middles and bodies) and `starts` (empty: nothing). The generator's safety pass
 * (populate.ts settleFoes) and the room it makes for checkpoints (ckroom.ts, DQA-30) both judge a spot by this, so both
 * hold the same rules. (x, y) must be on the floor.
 */
export function foeSpotProblem(
  floor: Floor,
  x: number,
  y: number,
  r: number,
  head: number,
  others: readonly { x: number; y: number; r: number }[],
  starts: readonly { x: number; y: number }[],
): string {
  const c = floor.cells[y * floor.width + x];
  if (badFoeCell(c))
    return c?.stairs !== undefined
      ? 'on stairs'
      : c?.door
        ? 'in a doorway'
        : c?.lift
          ? 'on a lift'
          : c?.window
            ? 'in a window'
            : 'on a floor it cannot stand on';
  if (foeHeadroom(c) < head) return 'no headroom';
  if (bodyBlocked(floor, x + 0.5, y + 0.5, r)) return 'its body in a wall or over a ledge';
  if (inSolidProp(floor.things, x + 0.5, y + 0.5, r)) return 'inside a prop';
  if (others.some((q) => Math.hypot(q.x - x - 0.5, q.y - y - 0.5) < foeGap(q.r, r))) return 'too close to another enemy';
  if (nearAStart(floor, x + 0.5, y + 0.5, starts)) return 'by the start';
  return '';
}

/**
 * LVL's quiet patches (populate.ts `hushes`, kept for checkpoints): does something at cell `p` see the 3 by 3 round `h`
 * within `r` cells, by the checkpoint placer's own line of sight (checkpointgen seesAcross)?
 */
export function seesPatchOn(floor: Floor, p: CellPos, h: CellPos, r: number): boolean {
  for (let dy = -1; dy <= 1; dy++)
    for (let dx = -1; dx <= 1; dx++)
      if (Math.hypot(h.x + dx - p.x, h.y + dy - p.y) <= r && seesAcross(floor, h.x + dx + 0.5, h.y + dy + 0.5, p.x + 0.5, p.y + 0.5)) return true;
  return false;
}

/** An enemy at cell (x, y) is by a quiet patch: nearer its middle than a hidden enemy may be (and a cell more), or in sight of it (NEAR.enemySeen). */
export function byQuietPatch(floor: Floor, x: number, y: number, patches: readonly { at: CellPos }[]): boolean {
  return !patches.every((h) => Math.hypot(x - h.at.x, y - h.at.y) >= NEAR.hidden + 1.5 && !seesPatchOn(floor, { x, y }, h.at, NEAR.enemySeen));
}

export function enemyFindings(level: Level, given?: Space) {
  const fl = level.floors;
  const space = given ?? buildSpace(level);
  const foes: { t: Thing; f: number; r: number; fly: boolean }[] = [];
  fl.forEach((floor, f) =>
    floor.things.forEach((t) => {
      if (isFoe(t)) foes.push({ t, f, r: foeRadius(t.type), fly: foeFlies(t.type) });
    }),
  );
  let close = 0;
  let touch = 0;
  for (let a = 0; a < foes.length; a++)
    for (let b = a + 1; b < foes.length; b++) {
      const p = foes[a];
      const q = foes[b];
      if (p.f !== q.f) continue;
      const d = Math.hypot(p.t.x - q.t.x, p.t.y - q.t.y);
      if (d < p.r + q.r) touch++;
      if (d < foeGap(p.r, q.r)) close++;
    }
  let badCell = 0;
  let inProp = 0;
  let wall = 0;
  let nearStart = 0;
  const starts = fl.flatMap((floor, f) => floor.things.filter((t) => t.type === 'player_start' || t.type === 'start_coop').map((t) => ({ t, f })));
  for (const e of foes) {
    const floor = fl[e.f];
    const c = floor.cells[Math.floor(e.t.y) * floor.width + Math.floor(e.t.x)];
    if (badFoeCell(c)) badCell++;
    if (inSolidProp(floor.things, e.t.x, e.t.y, e.r)) inProp++;
    if (
      nearAStart(
        floor,
        e.t.x,
        e.t.y,
        starts.filter((s) => s.f === e.f).map((s) => s.t),
      )
    )
      nearStart++;
    if (c && c.kind === 'floor' && bodyBlocked(floor, e.t.x, e.t.y, e.r)) wall++;
  }
  // Walkers: their walk (lifts left out) must meet the player's walk from the start.
  const noLift = new Uint8Array(space.spanCount);
  for (let s = 0; s < space.spanCount; s++) if (!Number.isNaN(space.liftTop[s])) noLift[s] = 1;
  const st = starts.find((s) => s.t.type === 'player_start');
  let cutOff = 0;
  if (st) {
    const player = reachableSpans(space, cellSpan(space, st.f, Math.floor(st.t.x), Math.floor(st.t.y)), noLift);
    for (const e of foes) {
      if (e.fly) continue;
      const s = cellSpan(space, e.f, Math.floor(e.t.x), Math.floor(e.t.y));
      if (s < 0) {
        cutOff++;
        continue;
      }
      if (player[s]) continue;
      const mine = reachableSpans(space, s, noLift);
      let meets = false;
      for (let k = 0; k < mine.length && !meets; k++) meets = mine[k] === 1 && player[k] === 1;
      if (!meets) cutOff++;
    }
  }
  return { foes: foes.length, hidden: foes.filter((e) => e.t.props.hidden === true).length, close, touch, badCell, inProp, wall, nearStart, cutOff };
}
