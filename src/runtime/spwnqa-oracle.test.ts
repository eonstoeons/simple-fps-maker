/**
 * SPWNQA (independent spawn tester): the judge every spwnqa-* test uses to say whether a player was put somewhere they can
 * play from. It reads the REAL game (the headless Game, src/project/playable/headless.ts) and asks the game's own
 * collision code (Mover.probe and Mover.move from player.ts, the game's own list of solid bodies, the floor hazards of
 * powers.ts); it never calls the spawn validator under test, so it can disagree with it.
 *
 * A spot is bad when any of these hold:
 *   in-wall       Mover.probe says the player's body does not fit there (wall, closed door, ceiling, below the floor);
 *   in-body       the body overlaps a solid body (enemy, other player, solid prop, barrel, computer);
 *   hazard        the floor under the player's middle hurts (lava, acid, slime);
 *   cannot-move   walking with the game's own Mover in each of 8 directions gets nowhere (stuck);
 *   hurt / died   standing still for 1.5 s (real game ticks) costs health, or kills.
 * The self-tests at the bottom prove the judge flags each kind and passes a plain open floor.
 */
import { describe, expect, it } from 'vitest';
import { createLevel } from '../project/defaults';
import { setMapPlayerStart } from '../project/maps';
import { createRoom, updateCells } from '../project/ops';
import { headlessGame } from '../project/playable/headless';
import { floorHazard } from '../project/powers';
import { bandAt } from '../project/space';
import type { Cell, Floor, Level, Thing } from '../project/types';
import type { Game } from './game';
import { PLAYER_RADIUS, type Body, type Mover } from './player';
import { PLAYER_HEIGHT } from '../project/types';

export const LOOK = { wall: 'wall_concrete', floor: 'floor_concrete', ceiling: 'ceil_panels' };

export interface Pos {
  x: number;
  y: number;
  z: number;
}
export interface Inner {
  player: Pos & { vz: number; yaw: number; pitch: number; onGround: boolean; eyeZ: number };
  mover: Mover;
  bodies: Body[];
  playerBody: Body;
  level: Level;
  dead: boolean;
  health: number;
  fighters: { slot: number; dead: boolean; left?: boolean; kind: string; team: number; p: Pos; body: Body }[];
  me: unknown;
}
export const inner = (g: Game) => g as unknown as Inner;

export const setCells = (f: Floor, list: [number, number][], patch: Partial<Cell>): Floor =>
  updateCells(
    f,
    list.map(([x, y]) => y * f.width + x),
    (c) => ({ ...c, ...patch }),
  );
export const push = (f: Floor, t: Partial<Thing> & Pick<Thing, 'id' | 'type' | 'x' | 'y'>): Floor => ({ ...f, things: [...f.things, { angle: 0, props: {}, ...t }] });
export const rock = (id: string, x: number, y: number, hidden = false): Partial<Thing> & Pick<Thing, 'id' | 'type' | 'x' | 'y'> => ({
  id,
  type: 'decoration',
  x: x + 0.5,
  y: y + 0.5,
  props: { art: 'deco_rock', solid: true, ...(hidden ? { hidden: true } : {}) },
});

/** One long hall (inside x 1..38, y 1..10), the start at (sx, sy) facing east, the exit at (37, 5). */
export function hall(more: (f: Floor) => Floor = (f) => f, start: [number, number] = [3, 5], ceiling = 16, id = 'spwnqa'): Level {
  const base = createLevel(id, 42, 12);
  let f: Floor = createRoom({ ...base.floors[0], things: [] }, { x: 0, y: 0, w: 40, h: 12 }, { ...LOOK, ceilingHeight: ceiling });
  f = { ...f, things: [...f.things, { id: 'exit', type: 'exit', x: 37.5, y: 5.5, angle: 0, props: {} }] };
  f = more(f);
  return setMapPlayerStart({ ...base, floors: [f] }, f.id, { x: start[0], y: start[1] }, 0);
}

/** What is wrong with standing at `p` (feet height p.z) as the body `self`: [] when nothing. Static: no time passes. */
export function judgeAt(g: Game, p: Pos, self: Body | null): string[] {
  const I = inner(g);
  const out: string[] = [];
  if (!Number.isFinite(p.x) || !Number.isFinite(p.y) || !Number.isFinite(p.z)) return ['not-a-place'];
  if (!I.mover.probe(p.x, p.y, p.z)) out.push('in-wall');
  for (const b of I.bodies) {
    if (!b.solid || b === self) continue;
    if (Math.hypot(b.x - p.x, b.y - p.y) < b.r + PLAYER_RADIUS - 0.02 && b.z < p.z + PLAYER_HEIGHT && b.z + b.h > p.z) {
      out.push('in-body');
      break;
    }
  }
  const fi = bandAt(I.level, p.z + 1);
  const floor = I.level.floors[fi];
  const cell = floor && floor.cells[Math.floor(p.y) * floor.width + Math.floor(p.x)];
  const hz = floorHazard(cell);
  if (hz) out.push(`hazard:${hz}`);
  if (!canMove(g, p, self)) out.push('cannot-move');
  return out;
}

/** Can a body at `p` walk at least 0.3 cells in one of 8 directions with the game's own Mover? (A copy: nothing moves.) */
export function canMove(g: Game, p: Pos, self: Body | null): boolean {
  const I = inner(g);
  for (let k = 0; k < 8; k++) {
    const a = (k * Math.PI) / 4;
    const q = { x: p.x, y: p.y, z: p.z, vz: 0, yaw: 0, pitch: 0, onGround: true, eyeZ: p.z + 5 };
    for (let i = 0; i < 20; i++) I.mover.move(q, Math.cos(a) * 0.05, Math.sin(a) * 0.05, 1 / 60, self);
    if (Math.hypot(q.x - p.x, q.y - p.y) >= 0.3) return true;
  }
  return false;
}

/** The local player now: the static judge, then 1.5 s of real game time standing still (hurt, died). */
export function judgeMe(g: Game, wait = 1.5): string[] {
  const I = inner(g);
  if (I.dead) return ['dead'];
  const out = judgeAt(g, I.player, I.playerBody);
  if (wait > 0) {
    const h0 = I.health;
    g.simulate({}, wait);
    if (I.dead) out.push('died');
    else if (I.health < h0) out.push('hurt');
  }
  return out;
}

/** Every fighter in a match (bots, and the local player as its own body), alive and in it, with what is wrong. */
export function judgeFighters(g: Game): { slot: number; at: string; bad: string[] }[] {
  const I = inner(g);
  return I.fighters
    .filter((f) => !f.dead && !f.left)
    .map((f) => {
      const local = f === I.me;
      const p = local ? I.player : f.p;
      return { slot: f.slot, at: `${p.x.toFixed(2)},${p.y.toFixed(2)},${p.z.toFixed(2)}`, bad: judgeAt(g, p, local ? I.playerBody : f.body) };
    });
}

export const where = (g: Game) => {
  const p = inner(g).player;
  return `${p.x.toFixed(2)},${p.y.toFixed(2)},${p.z.toFixed(2)}`;
};

describe('SPWNQA oracle self-test (the judge flags each kind of bad spot, passes open floor)', () => {
  it('open floor: nothing wrong', () => {
    const g = headlessGame(hall());
    g.simulate({}, 0.2);
    expect(judgeMe(g)).toEqual([]);
  });
  it('in a wall, inside a solid prop, on lava, boxed in: each flagged', () => {
    const g = headlessGame(hall((f) => push(setCells(setCells(f, [[20, 5]], { kind: 'wall' }), [[25, 5]], { floor: 'lava' }), rock('r', 30, 5))));
    g.simulate({}, 0.2);
    expect(judgeAt(g, { x: 20.5, y: 5.5, z: 0 }, inner(g).playerBody)).toContain('in-wall');
    expect(judgeAt(g, { x: 30.5, y: 5.5, z: 0 }, inner(g).playerBody)).toContain('in-body');
    expect(judgeAt(g, { x: 25.5, y: 5.5, z: 0 }, inner(g).playerBody)).toContain('hazard:lava');
    expect(judgeAt(g, { x: 12.5, y: 5.5, z: 0 }, inner(g).playerBody)).toEqual([]);
  });
});
