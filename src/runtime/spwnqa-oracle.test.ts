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
import { PLAYER_HEIGHT, SKY } from '../project/types';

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
export function judgeAt(g: Game, p: Pos, self: Body | null, ignoreFighters = false): string[] {
  const I = inner(g);
  const out: string[] = [];
  if (!Number.isFinite(p.x) || !Number.isFinite(p.y) || !Number.isFinite(p.z)) return ['not-a-place'];
  if (!I.mover.probe(p.x, p.y, p.z)) out.push('in-wall');
  for (const b of I.bodies) {
    if (!b.solid || b === self || (ignoreFighters && b.fighter)) continue;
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
export function judgeMe(g: Game, wait = 1.5, walk = true): string[] {
  const I = inner(g);
  if (I.dead) return ['dead'];
  const out = judgeAt(g, I.player, I.playerBody);
  if (wait > 0) {
    // Tick by tick (the game forgets how it was hurt at the next tick): only what the place itself does counts (a floor
    // that hurts, water); an enemy's attack is the game going on.
    const hows = new Set<string>();
    for (let t = 0; t < Math.round(wait * 60) && !I.dead; t++) {
      const h = I.health;
      g.simulate({}, 1 / 60);
      const how = (g as unknown as { hurtHow: string }).hurtHow ?? '';
      if (I.health < h && /lava|acid|slime|drown|swam|fell|crush/.test(how)) hows.add(how);
    }
    if (hows.size) out.push(`${I.dead ? 'died' : 'hurt'}:${[...hows].join('+')}`);
  }
  if (I.dead) return out;
  // Second opinion from the map's own cells (not the game's collision): see cellTruth.
  for (const t of cellTruth(I.level, I.player)) if (!out.some((o) => o.startsWith(t.split(':')[0]))) out.push(t);
  // Outcome: driven by the game's own controls (forward, four headings), the player gets somewhere.
  if (walk && !walks(g)) out.push('cannot-walk');
  return out;
}

/** Walk forward a little in each of four headings with the game's own controls: does the player get 0.25 cells anywhere? */
export function walks(g: Game): boolean {
  const p = inner(g).player;
  const yaw = p.yaw;
  for (let k = 0; k < 4; k++) {
    const x0 = p.x;
    const y0 = p.y;
    p.yaw = yaw + (k * Math.PI) / 2;
    g.simulate({ forward: 1 }, 0.3);
    if (Math.hypot(p.x - x0, p.y - y0) >= 0.25) return true;
  }
  return false;
}

/**
 * What the map's cells alone say of standing at `p` (no game code): every cell under the body's footprint must be open
 * floor (not wall, not empty, not a window) with room to stand (ceiling minus floor at least the player's height), the
 * feet must be on the highest of those floors (not sunk into it, not hanging in the air), and not below the map.
 * Lifts and closed doors are left to the game's judge (they move).
 */
export function cellTruth(level: Level, p: Pos): string[] {
  const out: string[] = [];
  // Below the lowest floor anywhere on the map (sunken floors go below their storey's elevation).
  let lowest = Infinity;
  for (const f of level.floors) for (const c of f.cells) if (c.kind === 'floor') lowest = Math.min(lowest, f.elevation + c.floorHeight);
  if (p.z < lowest - 0.5) return ['below-map'];
  const fi = bandAt(level, p.z + 1);
  const floor = level.floors[fi];
  if (!floor) return ['no-floor'];
  let top = -Infinity;
  let lift = false;
  const roofs: number[] = [];
  for (const [dx, dy] of [
    [-1, -1],
    [1, -1],
    [-1, 1],
    [1, 1],
  ]) {
    const cx = Math.floor(p.x + dx * (PLAYER_RADIUS - 0.01));
    const cy = Math.floor(p.y + dy * (PLAYER_RADIUS - 0.01));
    const c = cx >= 0 && cy >= 0 && cx < floor.width && cy < floor.height ? floor.cells[cy * floor.width + cx] : null;
    if (!c || c.kind !== 'floor' || c.window) {
      out.push(`cell-not-floor:${c ? (c.window ? 'window' : c.kind) : 'outside'}`);
      return out;
    }
    if (c.lift) lift = true;
    // (Under the sky the ceiling height does not bound the room: the game's space leaves it open.)
    if (!c.door && c.ceiling !== SKY && c.ceilingHeight - c.floorHeight < PLAYER_HEIGHT) out.push(`cell-too-low:${c.ceilingHeight - c.floorHeight}`);
    top = Math.max(top, floor.elevation + c.floorHeight);
    roofs.push(floor.elevation + c.ceilingHeight);
  }
  // Feet on the top of a low block (a roof under the sky) is told apart from hanging in the air.
  if (!lift && Math.abs(p.z - top) > 0.05) out.push(roofs.some((r) => Math.abs(p.z - r) <= 0.05) ? `cell-on-block-top:${(p.z - top).toFixed(2)}` : `cell-feet-off-floor:${(p.z - top).toFixed(2)}`);
  return [...new Set(out)];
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

/** What was going on round the player when a judge said no (for the failure records): not a verdict. */
export function context(g: Game): Record<string, unknown> {
  const I = inner(g);
  const p = I.player;
  const G = g as unknown as { storyRunner?: { cutscene: unknown }; spawnChecks?: () => readonly unknown[]; enemies: { x: number; y: number; mode: string }[] };
  const near = (G.enemies ?? []).filter((e) => e.mode !== 'dead' && Math.hypot(e.x - p.x, e.y - p.y) < 1.5).length;
  const f = I.level.floors[g.state().floor];
  const c = f?.cells[Math.floor(p.y) * f.width + Math.floor(p.x)];
  return {
    at: `${g.state().floor}:${p.x.toFixed(2)},${p.y.toFixed(2)},${p.z.toFixed(2)}`,
    dead: I.dead,
    cutscene: !!G.storyRunner?.cutscene,
    enemiesNear: near,
    cell: c ? { kind: c.kind, fh: c.floorHeight, ch: c.ceilingHeight, sky: c.ceiling === SKY, lift: !!c.lift, door: !!c.door, water: !!c.water } : null,
    lastCheck: G.spawnChecks?.().slice(-1)[0] ?? null,
  };
}

export const where = (g: Game) => {
  const p = inner(g).player;
  return `${p.x.toFixed(2)},${p.y.toFixed(2)},${p.z.toFixed(2)}`;
};

// The self-test runs only in this file's own run, not in every test file that imports the judge (vitest's current file).
const running = (globalThis as unknown as { __vitest_worker__?: { filepath?: string } }).__vitest_worker__?.filepath;
const ownRun = !running || running.split('\\').join('/').endsWith('spwnqa-oracle.test.ts');

describe.runIf(ownRun)('SPWNQA oracle self-test (the judge flags each kind of bad spot, passes open floor)', () => {
  it('open floor: nothing wrong', () => {
    const g = headlessGame(hall());
    g.simulate({}, 0.2);
    expect(judgeMe(g)).toEqual([]);
  });
  it('in a wall, inside a solid prop, on lava, boxed in: each flagged', () => {
    const g = headlessGame(hall((f) => push(setCells(setCells(f, [[20, 5]], { kind: 'wall' }), [[25, 5]], { floor: 'floor_lava' }), rock('r', 30, 5))));
    g.simulate({}, 0.2);
    expect(judgeAt(g, { x: 20.5, y: 5.5, z: 0 }, inner(g).playerBody)).toContain('in-wall');
    expect(judgeAt(g, { x: 30.5, y: 5.5, z: 0 }, inner(g).playerBody)).toContain('in-body');
    expect(judgeAt(g, { x: 25.5, y: 5.5, z: 0 }, inner(g).playerBody)).toContain('hazard:lava');
    expect(judgeAt(g, { x: 12.5, y: 5.5, z: 0 }, inner(g).playerBody)).toEqual([]);
  });
  it('known answers without the game: the cells alone say wall, too low, hazard floor, open middle (pins Mover.probe down too)', () => {
    const level = hall((f) => setCells(setCells(setCells(f, [[20, 5]], { kind: 'wall' }), [[25, 5]], { floor: 'floor_lava' }), [[30, 5]], { ceilingHeight: 4 }));
    const g = headlessGame(level);
    const I = inner(g);
    const at = (x: number) => ({ x: x + 0.5, y: 5.5, z: 0 });
    // The cells' own verdicts (no game code).
    expect(cellTruth(level, at(20))).toEqual(['cell-not-floor:wall']);
    expect(cellTruth(level, at(30))).toEqual(['cell-too-low:4']);
    expect(cellTruth(level, at(12))).toEqual([]);
    expect(cellTruth(level, { x: 12.5, y: 5.5, z: 3 })).toEqual(['cell-feet-off-floor:3.00']);
    // The game's probe agrees with them.
    expect([!!I.mover.probe(20.5, 5.5, 0), !!I.mover.probe(30.5, 5.5, 0), !!I.mover.probe(12.5, 5.5, 0), !!I.mover.probe(1.1, 5.5, 0)]).toEqual([false, false, true, false]);
    expect(judgeAt(g, at(25), I.playerBody)).toEqual(['hazard:lava']);
    // Outcome: the player put on lava and left there is hurt by it; in the open middle, walks.
    g.teleport(25.5, 5.5, 0);
    expect(judgeMe(g).some((b) => b.startsWith('hurt:') || b.startsWith('died:'))).toBe(true);
    g.teleport(12.5, 5.5, 0);
    g.setCondition(100);
    expect(judgeMe(g)).toEqual([]);
  });
});
