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
 *  - teleporters (pad → destination, one way).
 * Doors are nodes that a progress state opens or closes (see solve.ts).
 *
 * A node is a span, or a piece of a span cut by bodies. Edges are one way where the game is (drops).
 */
import { canStepSpans, cellSpan, columnIndex, standHeight, type Space } from '../space';
import { Mover, PLAYER_RADIUS } from '../../runtime/player';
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
 * Jumping (when the game allows it): a ledge up to JUMP_CLIMB steps above the floor, with room overhead to rise. Kept
 * at the jump's own height (3.2, so 3 whole steps), though the game's step-up at the top of a jump may reach a little
 * higher: the check never counts on more than it is sure of.
 */
export const JUMP_CLIMB = 3;

function canJumpSpans(space: Space, s: number, t: number): boolean {
  const up = space.bottom[t] - space.bottom[s];
  if (up <= MAX_STEP_UP || up > JUMP_CLIMB) return false;
  if (!Number.isNaN(space.liftTop[s]) || !Number.isNaN(space.liftTop[t])) return false;
  return space.top[s] - space.bottom[s] >= PLAYER_HEIGHT + up && Math.min(space.top[s], space.top[t]) - space.bottom[t] >= PLAYER_HEIGHT;
}

export function buildNav(level: Level, space: Space, difficulty: Difficulty, withBodies = true, jump = false): Nav {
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
        if (!spanCount[t] || !(canStepSpans(space, s, t) || (jump && canJumpSpans(space, s, t)))) continue;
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
  return { level, space, difficulty, jump, bodies, n, spanOf: Int32Array.from(spanOf), spanFirst, spanCount, samples, outStart, outTo, tele };
}

const N4 = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
] as const;

/** The node a point on floor f is in (the piece with a free sample nearest it), or -1. */
export function nodeAt(nav: Pick<Nav, 'space' | 'spanFirst' | 'spanCount' | 'samples'>, f: number, x: number, y: number): number {
  const s = cellSpan(nav.space, f, Math.floor(x), Math.floor(y));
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
