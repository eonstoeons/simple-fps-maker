/**
 * PROG: the walking model of the playability check, built from the final map exactly as the game loads it.
 *
 * It starts from the game's own space model (space.ts: spans, step-up MAX_STEP_UP, drop any height, PLAYER_HEIGHT of
 * room, lifts at both ends of their travel, climbing out of water) and adds what that model leaves out:
 *  - solid bodies that never move out of the way: props marked solid, barrels, computers and the people the player
 *    talks to, with the game's own radii (runtime/game.ts spawn); a cell such a body reaches into is cut into pieces
 *    where the player's middle can be (the game's Mover.probe, PLAYER_RADIUS from every wall and body), so a crate in
 *    a corridor one cell wide closes it and a crate in a wide hall does not;
 *  - which things are there on each difficulty (props.easy … props.insane);
 *  - teleporters (pad → destination, one way);
 *  - jumps, when the game allows them (see jumpEdges): worked out by the game's own movement, not a rule of thumb.
 * Doors are nodes that a progress state opens or closes (see solve.ts).
 *
 * A node is a span, or a piece of a span cut by bodies. Edges are one way where the game is (drops).
 */
import { canStepSpans, cellSpan, columnIndex, spanAt, standHeight, type Space } from '../space';
import {
  bumpReach,
  JUMP_HEIGHT,
  MOVER_EPS,
  Mover,
  PHYSICS_TICK,
  PLAYER_RADIUS,
  RUN_SPEED,
  type Blocker,
  type Body,
  type PlayerState,
} from '../../runtime/player';
import { enemyDef, UNIT } from '../../runtime/enemies';
import { decorationSize } from '../../assets/builtin';
import { getProp } from '../../assets/library';
import { solidRadius } from '../presets';
import { appearsOn } from '../rules';
import { canTalk } from '../conversation';
import { thingInfo } from '../things';
import { MAX_STEP_UP, PLAYER_HEIGHT, type Difficulty, type Level, type Thing } from '../types';

/** Sample points across a cut cell, edge to edge (N + 1 per side). */
export const CUT = 8;
const SIDE = CUT + 1;
const ALL_SIDE = (1 << SIDE) - 1;

export type BodyKind = 'prop' | 'barrel' | 'person' | 'computer';

/** Something solid that stands still: the player walks round it. */
export interface NavBody {
  thing: Thing;
  floor: number;
  x: number;
  y: number;
  z: number;
  r: number;
  h: number;
  kind: BodyKind;
}

export interface Nav {
  /** Jumps count (the game allows them, and this is not a strict check). */
  jump: boolean;
  /** The running speed jumps were worked out at (map cells per second). */
  runSpeed: number;
  level: Level;
  space: Space;
  difficulty: Difficulty;
  bodies: NavBody[];
  /** Nodes. */
  n: number;
  /** The span of each node. */
  spanOf: Int32Array;
  /** The nodes of each span: spanFirst[s] … spanFirst[s] + spanCount[s] - 1 (0 nodes: a body fills it). */
  spanFirst: Int32Array;
  spanCount: Int32Array;
  /** Cut nodes: their free sample points (indices into the column's SIDE × SIDE grid), else null. */
  samples: (Int32Array | null)[];
  /** One-way edges, as lists: out[i] … */
  outStart: Int32Array;
  outTo: Int32Array;
  /** Teleporter edges, kept apart (pad node → destination node). */
  tele: { from: number; to: number }[];
}

/** The solid bodies standing on the map on this difficulty (as the game makes them). */
export function navBodies(level: Level, space: Space, difficulty: Difficulty): NavBody[] {
  const out: NavBody[] = [];
  level.floors.forEach((floor, f) => {
    for (const t of floor.things) {
      if (!appearsOn(t, difficulty) || t.props.hidden === true) continue;
      const body = bodyOf(t);
      if (!body) continue;
      out.push({ thing: t, floor: f, x: t.x, y: t.y, z: standHeight(space, f, t.x, t.y), ...body });
    }
  });
  return out;
}

function bodyOf(t: Thing): { r: number; h: number; kind: BodyKind } | null {
  if (t.type === 'decoration') {
    const r = solidRadius(t);
    if (r <= 0) return null;
    const art = typeof t.props.art === 'string' ? t.props.art : '';
    const prop = getProp(art);
    const size = typeof t.props.size === 'number' ? Math.max(0.1, Math.min(prop ? 8 : 4, t.props.size)) : decorationSize(art);
    return { r, h: size / UNIT, kind: 'prop' };
  }
  if (t.type === 'barrel') return { r: 0.22, h: 3.8, kind: 'barrel' };
  if (t.type === 'computer') return { r: 0.32, h: 1 / UNIT, kind: 'computer' };
  if (t.type === 'npc') return { r: 0.3, h: 1 / UNIT, kind: 'person' };
  // Friendly creatures (the people a generated map puts in): they stand where they are put.
  const info = thingInfo(t.type);
  if (info?.enemy && canTalk(t)) {
    const d = enemyDef(info.enemy);
    return { r: d?.radius ?? 0.3, h: d?.height ?? PLAYER_HEIGHT, kind: 'person' };
  }
  return null;
}

/** Does this body stand in the way of someone whose feet are at z? (Mover.bumps' height test.) */
const overlaps = (b: NavBody, z: number) => b.z < z + PLAYER_HEIGHT && b.z + b.h > z;

/** Build the walking graph for one difficulty. */
/**
 * Jumps (when the game allows them), worked out by the game's own movement rather than a rule of thumb (DQA-25): the
 * runtime's Mover (runtime/player.ts: its jump and the room it needs overhead, gravity, stepping up while in the air,
 * ceilings, walls, solid bodies and the player's size), ticked at the game's own rate (PHYSICS_TICK) and running at
 * the game's running speed. From the edge of every span with a ledge, a drop or a gap beside it, a running jump
 * straight ahead each way; the span it comes down on is a way on. So it gets up a ledge 4 steps high (the jump lifts
 * the feet 2.9 steps at the game's tick, and the player steps up 2 more in the air) and across a pit up to 3 cells
 * wide, as far as the game lets a player and no further. Doors count as shut (no jump goes over or into a door cell:
 * walking takes care of doors), lifts as at rest, and no jump starts in water or on a lift. Straight jumps only: a
 * jump at a slant can carry a little further, so this is what a player can surely do.
 *
 * DQA-31: the same jump is often tried many times on one map (every cell along a balcony edge or a pit's rim), so a
 * jump's outcome is kept and used again when it is certainly the same jump (`cache`, on unless asked; for this map's
 * check only, never kept beyond this call). Certainly the same: the same way (dx, dy), the same take-off point along
 * it (cell and offset) and height, and, in every column the game's movement looked at while working it out (recorded
 * from its own probe, at the same places relative to the take-off cell), the very same spans (floor and ceiling
 * heights) or the same edge of the map; and no door, and no solid body or its reach, in any of those columns (those
 * jumps are always worked out afresh). The take-off point across the way only picks which columns are looked at (its
 * offset within the cell is always the middle), so the arithmetic along the way and in height is the very same.
 * jumpcache.test.ts proves it edge for edge on generated maps and stacked-floor fixtures.
 */
function jumpEdges(
  level: Level,
  space: Space,
  bodies: NavBody[],
  runSpeed: number,
  spanCount: Int32Array,
  nodeOf: (s: number, x: number, y: number) => number,
  outs: number[][],
  cache = true,
): void {
  const blockers: Blocker[] = [];
  level.floors.forEach((fl, f) => {
    for (let y = 0; y < fl.height; y++)
      for (let x = 0; x < fl.width; x++) {
        const c = fl.cells[y * fl.width + x];
        if (c.kind !== 'floor' || !c.door) continue;
        const s = cellSpan(space, f, x, y);
        if (s >= 0) blockers.push({ column: space.column[s], bottom: space.bottom[s], top: space.top[s] });
      }
  });
  const solid: Body[] = bodies.map((b) => ({ x: b.x, y: b.y, z: b.z, r: b.r, h: b.h, solid: true }));
  const mover = new Mover(
    space,
    () => blockers,
    () => solid,
  );
  const W = space.width;
  const step = runSpeed * PHYSICS_TICK;
  // Columns a jump must not be kept for: a door in it, or a solid body (with the player's radius) reaching into it.
  const busy = new Uint8Array(space.width * space.height);
  for (const bl of blockers) busy[bl.column] = 1;
  for (const b of solid) {
    const r = bumpReach(PLAYER_RADIUS, b.r) + 0.05;
    for (let y = Math.floor(b.y - r); y <= Math.floor(b.y + r); y++)
      for (let x = Math.floor(b.x - r); x <= Math.floor(b.x + r); x++) {
        const c = columnIndex(space, x, y);
        if (c >= 0) busy[c] = 1;
      }
  }
  // The columns the game's movement looks at while one jump is worked out (relative to the take-off cell).
  let seen: Set<number> | null = null;
  let sx0 = 0;
  let sy0 = 0;
  const probe = mover.probe.bind(mover);
  mover.probe = (x: number, y: number, z: number, r = PLAYER_RADIUS) => {
    if (seen)
      for (let cy = Math.floor(y - r); cy <= Math.floor(y + r - MOVER_EPS); cy++)
        for (let cx = Math.floor(x - r); cx <= Math.floor(x + r - MOVER_EPS); cx++) seen.add((cy - sy0 + 512) * 1024 + (cx - sx0 + 512));
    return probe(x, y, z, r);
  };
  // A column, as the jump sees it: its spans, or the edge of the map; null: busy (never kept).
  const colSig = (x: number, y: number): string | null => {
    const c = columnIndex(space, x, y);
    if (c < 0) return 'X';
    if (busy[c]) return null;
    let out = '';
    for (let k = space.first[c]; k < space.first[c] + space.count[c]; k++) out += `${space.bottom[k]}/${space.top[k]},`;
    return out;
  };
  type Outcome = { refused: true } | { refused: false; land: { dx: number; dy: number; idx: number; along: number; z: number } | null };
  const kept = new Map<string, { cols: number[]; sig: string; out: Outcome }[]>();
  const sigOf = (cols: number[], x0: number, y0: number): string | null => {
    let out = '';
    for (const k of cols) {
      const one = colSig(x0 + ((k % 1024) - 512), y0 + (Math.floor(k / 1024) - 512));
      if (one === null) return null;
      out += `${one}|`;
    }
    return out;
  };
  for (let s = 0; s < space.spanCount; s++) {
    if (!spanCount[s] || !Number.isNaN(space.liftTop[s]) || !Number.isNaN(space.climbTop[s])) continue;
    const b = space.bottom[s];
    const c = space.column[s];
    const x0 = c % W;
    const y0 = (c - x0) / W;
    for (const [dx, dy] of N4) {
      const nc = columnIndex(space, x0 + dx, y0 + dy);
      if (nc < 0 || !space.count[nc]) continue;
      // Level ground ahead: walk on and jump from there.
      let level = false;
      for (let t = space.first[nc]; t < space.first[nc] + space.count[nc]; t++)
        if (Math.abs(space.bottom[t] - b) <= MAX_STEP_UP && canStepSpans(space, s, t)) level = true;
      if (level) continue;
      // Nothing ahead low enough to land on or pass through (a wall's top under the sky, a high ledge): the jump comes
      // back down where it started, so there is nothing to try (the same answer, without the run).
      let reach = false;
      for (let t = space.first[nc]; t < space.first[nc] + space.count[nc]; t++) if (space.bottom[t] <= b + JUMP_HEIGHT + MAX_STEP_UP + 0.5) reach = true;
      if (!reach) continue;
      // Take off as far forward as the player can stand on this span: over the edge of a drop, short of a ledge.
      for (const [oi, o] of [0.5 + PLAYER_RADIUS - 0.02, 0.5 - PLAYER_RADIUS - 0.01].entries()) {
        const px = x0 + 0.5 + dx * o;
        const py = y0 + 0.5 + dy * o;
        const pr = mover.probe(px, py, b);
        if (!pr || Math.abs(pr.floor - b) > 1e-3) continue;
        // The same jump worked out before on this map?
        const along0 = dx ? x0 : y0;
        const head = `${dx},${dy}|${along0}|${b}|${oi}`;
        let out: Outcome | null = null;
        let hit = false;
        if (cache)
          for (const e of kept.get(head) ?? [])
            if (sigOf(e.cols, x0, y0) === e.sig) {
              out = e.out;
              hit = true;
              break;
            }
        const p = { x: px, y: py, z: b, vz: 0, onGround: true, yaw: 0, pitch: 0, eyeZ: b } as PlayerState;
        if (!out) {
          seen = cache ? new Set<number>() : null;
          sx0 = x0;
          sy0 = y0;
          if (!mover.jump(p)) out = { refused: true };
          else {
            let land: { dx: number; dy: number; idx: number; along: number; z: number } | null = null;
            for (let i = 0, after = 0; i < 90 && after < 15; i++) {
              mover.move(p, dx * step, dy * step, PHYSICS_TICK);
              if (!p.onGround) continue;
              // Down, and standing on the span under its middle (not still hanging over the edge it came from).
              after++;
              const under = spanAt(space, Math.floor(p.x), Math.floor(p.y), p.z + 0.01);
              if (under >= 0 && Math.abs(space.bottom[under] - p.z) < 1e-3) {
                const uc = space.column[under];
                const ux = uc % W;
                land = { dx: ux - x0, dy: (uc - ux) / W - y0, idx: under - space.first[uc], along: dx ? p.x : p.y, z: p.z };
                break;
              }
            }
            out = { refused: false, land };
          }
          // Kept only when it stayed on its line (it always should) and nothing busy was looked at.
          const look = seen;
          seen = null;
          if (look && (dx ? p.y === py : p.x === px)) {
            const cols = [...look].sort((a, c) => a - c);
            const sig = sigOf(cols, x0, y0);
            if (sig !== null) kept.set(head, [...(kept.get(head) ?? []).slice(-7), { cols, sig, out }]);
          }
        }
        if (out.refused) break;
        const land = out.land;
        const lc = land ? columnIndex(space, x0 + land.dx, y0 + land.dy) : -1;
        const t = land && lc >= 0 && land.idx < space.count[lc] ? space.first[lc] + land.idx : -1;
        // Kept: where it came down, along its line (worked out just now: p is already there).
        if (hit && land) {
          p.x = dx ? land.along : px;
          p.y = dx ? py : land.along;
          p.z = land.z;
        }
        if (t >= 0 && t !== s && spanCount[t]) {
          const a = nodeOf(s, px, py);
          const to = nodeOf(t, p.x, p.y);
          if (a >= 0 && to >= 0 && !outs[a].includes(to)) outs[a].push(to);
        }
        break;
      }
    }
  }
}

/** `jumpCache` false: every jump worked out afresh (only to prove the kept ones are the same: jumpcache.test.ts). */
export function buildNav(level: Level, space: Space, difficulty: Difficulty, withBodies = true, jump = false, runSpeed = RUN_SPEED, jumpCache = true): Nav {
  const bodies = withBodies ? navBodies(level, space, difficulty) : [];
  const mover = new Mover(space, () => []);
  const S = space.spanCount;
  const W = space.width;
  // Which spans bodies reach into (as far as the player's middle can come).
  const near: (NavBody[] | undefined)[] = new Array(S);
  for (const b of bodies) {
    const R = b.r + PLAYER_RADIUS;
    for (let cy = Math.floor(b.y - R); cy <= Math.floor(b.y + R); cy++)
      for (let cx = Math.floor(b.x - R); cx <= Math.floor(b.x + R); cx++) {
        const c = columnIndex(space, cx, cy);
        if (c < 0) continue;
        const dx = Math.max(cx - b.x, 0, b.x - cx - 1);
        const dy = Math.max(cy - b.y, 0, b.y - cy - 1);
        if (Math.hypot(dx, dy) >= R) continue;
        for (let s = space.first[c]; s < space.first[c] + space.count[c]; s++) if (overlaps(b, space.bottom[s])) (near[s] ??= []).push(b);
      }
  }
  // Nodes: one per span, or the pieces of a cut span.
  const spanFirst = new Int32Array(S);
  const spanCount = new Int32Array(S);
  const spanOf: number[] = [];
  const samples: (Int32Array | null)[] = [];
  /** For cut nodes: which sample positions along each side are free (east, west, south, north as N4). */
  const sides: (Int32Array | null)[] = [];
  for (let s = 0; s < S; s++) {
    spanFirst[s] = spanOf.length;
    const by = near[s];
    if (!by) {
      spanOf.push(s);
      samples.push(null);
      sides.push(null);
      spanCount[s] = 1;
      continue;
    }
    const c = space.column[s];
    const x0 = c % W;
    const y0 = (c - x0) / W;
    const z = space.bottom[s];
    const free = new Uint8Array(SIDE * SIDE);
    for (let j = 0; j <= CUT; j++)
      for (let i = 0; i <= CUT; i++) {
        const px = x0 + i / CUT;
        const py = y0 + j / CUT;
        const pr = mover.probe(px, py, z);
        if (!pr) continue;
        if (by.some((b) => Math.hypot(px - b.x, py - b.y) < PLAYER_RADIUS + b.r)) continue;
        free[j * SIDE + i] = 1;
      }
    const seen = new Uint8Array(SIDE * SIDE);
    let pieces = 0;
    for (let p0 = 0; p0 < free.length; p0++) {
      if (!free[p0] || seen[p0]) continue;
      const list: number[] = [];
      const todo = [p0];
      seen[p0] = 1;
      const side = new Int32Array(4);
      while (todo.length) {
        const p = todo.pop()!;
        list.push(p);
        const i = p % SIDE;
        const j = (p - i) / SIDE;
        if (i === CUT) side[0] |= 1 << j;
        if (i === 0) side[1] |= 1 << j;
        if (j === CUT) side[2] |= 1 << i;
        if (j === 0) side[3] |= 1 << i;
        for (const [di, dj] of N4) {
          const ii = i + di;
          const jj = j + dj;
          if (ii < 0 || jj < 0 || ii > CUT || jj > CUT) continue;
          const q = jj * SIDE + ii;
          if (!free[q] || seen[q]) continue;
          seen[q] = 1;
          todo.push(q);
        }
      }
      spanOf.push(s);
      samples.push(Int32Array.from(list));
      sides.push(side);
      pieces++;
    }
    spanCount[s] = pieces;
  }
  const n = spanOf.length;
  // Edges: a step between neighbouring spans the game allows, joined where the pieces meet along the shared side.
  const outs: number[][] = Array.from({ length: n }, () => []);
  for (let s = 0; s < S; s++) {
    if (!spanCount[s]) continue;
    const c = space.column[s];
    const x = c % W;
    const y = (c - x) / W;
    N4.forEach(([dx, dy], k) => {
      const nc = columnIndex(space, x + dx, y + dy);
      if (nc < 0) return;
      const back = k ^ 1; // east ↔ west, south ↔ north
      for (let t = space.first[nc]; t < space.first[nc] + space.count[nc]; t++) {
        if (!spanCount[t] || !canStepSpans(space, s, t)) continue;
        for (let a = spanFirst[s]; a < spanFirst[s] + spanCount[s]; a++) {
          const ma = sides[a] ? sides[a]![k] : ALL_SIDE;
          if (!ma) continue;
          for (let b = spanFirst[t]; b < spanFirst[t] + spanCount[t]; b++) {
            const mb = sides[b] ? sides[b]![back] : ALL_SIDE;
            if (ma & mb) outs[a].push(b);
          }
        }
      }
    });
  }
  if (jump) jumpEdges(level, space, bodies, runSpeed, spanCount, (s, x, y) => nodeOfSpan({ spanFirst, spanCount, samples }, s, x, y), outs, jumpCache);
  // Teleporters: from the pad's node to the destination's (one way).
  const tele: { from: number; to: number }[] = [];
  const dests = new Map<string, number>();
  level.floors.forEach((floor, f) => {
    for (const t of floor.things) if (t.type === 'teleport_dest' && appearsOn(t, difficulty)) dests.set(t.id, -1 - f);
  });
  const navTmp = { space, spanFirst, spanCount, samples } as unknown as Nav;
  level.floors.forEach((floor, f) => {
    for (const t of floor.things) {
      if (t.type !== 'teleporter' || !appearsOn(t, difficulty) || typeof t.props.to !== 'string') continue;
      const destF = dests.get(t.props.to);
      if (destF === undefined) continue;
      const dest = level.floors[-1 - destF].things.find((d) => d.id === t.props.to)!;
      const to = nodeAt(navTmp, -1 - destF, dest.x, dest.y);
      if (to < 0) continue;
      for (const from of nodesTouching(navTmp, f, t.x, t.y, 0.5, 1)) {
        outs[from].push(to);
        tele.push({ from, to });
      }
    }
  });
  const outStart = new Int32Array(n + 1);
  for (let i = 0; i < n; i++) outStart[i + 1] = outStart[i] + outs[i].length;
  const outTo = new Int32Array(outStart[n]);
  for (let i = 0; i < n; i++) outTo.set(outs[i], outStart[i]);
  return { level, space, difficulty, jump, runSpeed, bodies, n, spanOf: Int32Array.from(spanOf), spanFirst, spanCount, samples, outStart, outTo, tele };
}

const N4 = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
] as const;

/** The node a point on floor f is in (the piece with a free sample nearest it), or -1. */
export function nodeAt(nav: Pick<Nav, 'space' | 'spanFirst' | 'spanCount' | 'samples'>, f: number, x: number, y: number): number {
  return nodeOfSpan(nav, cellSpan(nav.space, f, Math.floor(x), Math.floor(y)), x, y);
}

/** The node of span s a point is in (the piece with a free sample nearest it), or -1. */
function nodeOfSpan(nav: Pick<Nav, 'spanFirst' | 'spanCount' | 'samples'>, s: number, x: number, y: number): number {
  if (s < 0 || !nav.spanCount[s]) return -1;
  if (nav.spanCount[s] === 1 && !nav.samples[nav.spanFirst[s]]) return nav.spanFirst[s];
  let best = -1;
  let bestD = Infinity;
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  for (let a = nav.spanFirst[s]; a < nav.spanFirst[s] + nav.spanCount[s]; a++)
    for (const p of nav.samples[a]!) {
      const i = p % SIDE;
      const j = (p - i) / SIDE;
      const d = Math.hypot(x0 + i / CUT - x, y0 + j / CUT - y);
      if (d < bestD) {
        bestD = d;
        best = a;
      }
    }
  return best;
}

/**
 * The nodes standing in which the player can touch a point on floor f: within `reach` of it (map units), with feet no
 * more than `below` under its floor and no more than `above` over it. A whole (uncut) node counts with its middle part,
 * PLAYER_RADIUS in from every side; a piece with its free sample points.
 */
export function nodesTouching(
  nav: Pick<Nav, 'space' | 'spanFirst' | 'spanCount' | 'samples'>,
  f: number,
  x: number,
  y: number,
  reach: number,
  above: number,
  below = above,
): number[] {
  const space = nav.space;
  const fl = space.level.floors[f];
  if (!fl) return [];
  const cx = Math.floor(x);
  const cy = Math.floor(y);
  const c0 = columnIndex(space, cx, cy);
  if (c0 < 0) return [];
  const z = standHeight(space, f, x, y);
  const out: number[] = [];
  const R = Math.ceil(reach);
  for (let yy = cy - R; yy <= cy + R; yy++)
    for (let xx = cx - R; xx <= cx + R; xx++) {
      const c = columnIndex(space, xx, yy);
      if (c < 0) continue;
      for (let s = space.first[c]; s < space.first[c] + space.count[c]; s++) {
        const feet = space.bottom[s];
        const top = Number.isNaN(space.liftTop[s]) ? feet : space.liftTop[s];
        if (top < z - below - 1e-6 || feet > z + above + 1e-6) continue;
        if (space.top[s] - feet < PLAYER_HEIGHT - 1e-6) continue;
        for (let a = nav.spanFirst[s]; a < nav.spanFirst[s] + nav.spanCount[s]; a++) {
          const sm = nav.samples[a];
          if (!sm) {
            const m = PLAYER_RADIUS;
            const dx = Math.max(xx + m - x, 0, x - (xx + 1 - m));
            const dy = Math.max(yy + m - y, 0, y - (yy + 1 - m));
            if (Math.hypot(dx, dy) <= reach) out.push(a);
            continue;
          }
          for (const p of sm) {
            const i = p % SIDE;
            const j = (p - i) / SIDE;
            if (Math.hypot(xx + i / CUT - x, yy + j / CUT - y) <= reach) {
              out.push(a);
              break;
            }
          }
        }
      }
    }
  return out;
}

/**
 * Can a player standing at node a see the spot (x, y) on storey f, to shoot what stands there? A straight line from
 * the middle of the node's cell that crosses no wall (doors count as see-through: they open). Another storey: no.
 */
export function seesFrom(nav: Pick<Nav, 'space' | 'spanOf'>, a: number, f: number, x: number, y: number): boolean {
  const space = nav.space;
  const s = nav.spanOf[a];
  if (space.floorOf[s] !== f) return false;
  const floor = space.level.floors[f];
  if (!floor) return false;
  const c = space.column[s];
  const x0 = (c % space.width) + 0.5;
  const y0 = (c - (c % space.width)) / space.width + 0.5;
  const steps = Math.ceil(Math.hypot(x - x0, y - y0) / 0.2);
  for (let i = 1; i < steps; i++) {
    const px = Math.floor(x0 + ((x - x0) * i) / steps);
    const py = Math.floor(y0 + ((y - y0) * i) / steps);
    const cell = floor.cells[py * floor.width + px];
    if (!cell || cell.kind !== 'floor') return false;
  }
  return true;
}

/** Where a node is, for messages and the editor: its cell and floor. */
export function nodeCell(nav: Nav, node: number): { floor: number; x: number; y: number } {
  const s = nav.spanOf[node];
  const c = nav.space.column[s];
  const x = c % nav.space.width;
  return { floor: nav.space.floorOf[s], x, y: (c - x) / nav.space.width };
}

/** Step-up and drop limits the model uses (re-exported so tests can say what they assume). */
export const LIMITS = { stepUp: MAX_STEP_UP, height: PLAYER_HEIGHT, radius: PLAYER_RADIUS };
