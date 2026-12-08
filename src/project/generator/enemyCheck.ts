/**
 * DENS (owner spec 2.D, 5.D, 8): what is wrong with where a map's enemies stand, measured with the game's own space
 * and stepping rule (space.ts: canStepSpans through reachableSpans) and each creature's own body radius:
 *   close: pairs nearer than max(1.4, r1 + r2 + 0.2) cells; touch: pairs whose bodies overlap
 *   badCell: on a wall, door, stairs, lift, window or a floor that hurts; inProp: overlapping a solid prop's body
 *   wall: a body reaching a wall or a ledge more than a step up or down; nearStart: within 6 cells of a start
 *   cutOff: walkers (not fliers) whose walk, lifts left out, never meets the player's walk from the start
 * For tests and the stress probe; it changes nothing.
 */
import { isFoe } from '../rules';
import { bodyReaches, solidRadius } from '../presets';
import { buildSpace, cellSpan, reachableSpans, type Space } from '../space';
import { enemyDef } from '../../runtime/enemies';
import { MAX_STEP_UP, type EnemyId, type Level, type Thing } from '../types';

export function enemyFindings(level: Level, given?: Space) {
  const fl = level.floors;
  const space = given ?? buildSpace(level);
  const foes: { t: Thing; f: number; r: number; fly: boolean }[] = [];
  fl.forEach((floor, f) =>
    floor.things.forEach((t) => {
      if (!isFoe(t)) return;
      const def = enemyDef(t.type.slice(6) as EnemyId);
      foes.push({ t, f, r: def?.radius ?? 0.4, fly: def?.moves === 'fly' });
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
      if (d < Math.max(1.4, p.r + q.r + 0.2)) close++;
    }
  let badCell = 0;
  let inProp = 0;
  let wall = 0;
  let nearStart = 0;
  const starts = fl.flatMap((floor, f) => floor.things.filter((t) => t.type === 'player_start' || t.type === 'start_coop').map((t) => ({ t, f })));
  const props = fl.flatMap((floor, f) => floor.things.filter((t) => solidRadius(t) > 0).map((t) => ({ t, f, r: solidRadius(t) })));
  for (const e of foes) {
    const floor = fl[e.f];
    const x = Math.floor(e.t.x);
    const y = Math.floor(e.t.y);
    const c = floor.cells[y * floor.width + x];
    if (!c || c.kind !== 'floor' || c.door || c.stairs !== undefined || c.lift || c.window || (c.hazard && c.hazard !== 'none') || c.water?.hazard) badCell++;
    if (props.some((p) => p.f === e.f && Math.hypot(p.t.x - e.t.x, p.t.y - e.t.y) < p.r + e.r)) inProp++;
    if (starts.some((s) => s.f === e.f && Math.hypot(s.t.x - e.t.x, s.t.y - e.t.y) < 6)) nearStart++;
    if (c && c.kind === 'floor') {
      const R = Math.ceil(e.r);
      let bad = false;
      for (let yy = y - R; yy <= y + R && !bad; yy++)
        for (let xx = x - R; xx <= x + R && !bad; xx++) {
          if ((xx === x && yy === y) || !bodyReaches(e.t.x, e.t.y, e.r, { x: xx, y: yy })) continue;
          const n = xx >= 0 && yy >= 0 && xx < floor.width && yy < floor.height ? floor.cells[yy * floor.width + xx] : undefined;
          if (!n || n.kind !== 'floor' || Math.abs(n.floorHeight - c.floorHeight) > MAX_STEP_UP) bad = true;
        }
      if (bad) wall++;
    }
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
