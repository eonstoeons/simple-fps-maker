/** PROG (DQA-25): jumpBypasses finds a lock a jumping player can get round, and says where the jump is. */
import { describe, expect, it } from 'vitest';
import { jumpBypasses } from './bypass';
import { checkPlayable, type PlayableReuse } from './index';
import type { Floor, Level } from '../types';
import { createLevel } from '../defaults';
import { createCorridor, createRoom, placeDoor, placeThing, updateCells } from '../ops';

const LOOK = { wall: 'wall_concrete', floor: 'floor_concrete', ceiling: 'ceil_panels' };
const W = 40;
/** Room A (start, red key) and room B (exit) joined by a corridor with a red door; ceilings high everywhere. */
function locked(): Floor {
  let f: Floor = { ...createLevel('Test', W, 20).floors[0], things: [] };
  f = createRoom(f, { x: 2, y: 2, w: 10, h: 9 }, LOOK);
  f = createRoom(f, { x: 22, y: 2, w: 10, h: 9 }, LOOK);
  f = createCorridor(f, { x: 11, y: 5 }, { x: 22, y: 5 }, { ...LOOK, width: 1, bend: 'horizontal-first' });
  f = updateCells(
    f,
    f.cells.map((_, i) => i),
    (c) => (c.kind === 'floor' ? { ...c, ceilingHeight: 16 } : c),
  );
  f = placeDoor(f, { x: 16, y: 5 }, { texture: 'door_metal', key: 'red' });
  f = { ...f, things: [{ id: 'start', type: 'player_start', x: 4.5, y: 4.5, angle: 0, props: {} }] };
  f = placeThing(f, 'key_red', { x: 5, y: 8 }, 0, 'kr');
  return placeThing(f, 'exit', { x: 28, y: 7 }, 0, 'exit');
}
const levelOf = (f: Floor): Level => ({ ...createLevel('Test', f.width, f.height), floors: [f] });
/** A second way from room A to room B along y 9, raised `h` steps (a ledge from room A, a drop into room B). */
function withLedge(f: Floor, h: number): Floor {
  f = createCorridor(f, { x: 11, y: 9 }, { x: 22, y: 9 }, { ...LOOK, width: 1, bend: 'horizontal-first' });
  const row = f.cells.map((_, i) => i).filter((i) => Math.floor(i / W) === 9 && i % W >= 11 && i % W <= 22);
  f = updateCells(f, row, (c) => ({ ...c, ceilingHeight: 16 }));
  return updateCells(
    f,
    row.filter((i) => i % W >= 12 && i % W <= 21),
    (c) => ({ ...c, floorHeight: h }),
  );
}

describe('PROG jumpBypasses', () => {
  it('a red door with no other way: every lock holds', () => {
    expect(jumpBypasses(levelOf(locked()))).toEqual([]);
  });

  it('a ledge a jump gets up: the red door can be got round, and it says where the jump is', () => {
    const level = levelOf(withLedge(locked(), 3));
    // Walking alone the red key is still needed (the strict check is happy), but a jumper can skip it.
    expect(checkPlayable(level, { strict: true }).failures).toEqual([]);
    const found = jumpBypasses(level);
    expect(found).toHaveLength(1);
    expect(found[0].lock).toEqual({ key: 'red' });
    expect(found[0].doors).toEqual([{ floor: 0, x: 16, y: 5 }]);
    expect(found[0].walkAround).toBe(false);
    // A running jump off room A's floor at the foot of the ledge (it carries on past the ledge's first cell).
    expect(found[0].jumps.some((j) => j.from.x === 11 && j.from.y === 9 && j.to.y === 9 && j.to.x >= 12 && j.to.x <= 14)).toBe(true);
  });

  it('a second way that needs no jump: the lock guards nothing', () => {
    const found = jumpBypasses(levelOf(withLedge(locked(), 1)));
    expect(found).toEqual([{ lock: { key: 'red' }, doors: [{ floor: 0, x: 16, y: 5 }], walkAround: true, jumps: [] }]);
  });

  it('a ledge 4 steps up (the jump and the step-up in the air): got round; 5 steps: the lock holds', () => {
    const four = jumpBypasses(levelOf(withLedge(locked(), 4)));
    expect(four.map((b) => b.lock)).toEqual([{ key: 'red' }]);
    expect(four[0].jumps.some((j) => j.from.x === 11 && j.from.y === 9 && j.to.y === 9 && j.to.x >= 12 && j.to.x <= 14)).toBe(true);
    expect(jumpBypasses(levelOf(withLedge(locked(), 5)))).toEqual([]);
  });
});

/** The checker's jumps are the game's own (runtime Mover at the game's tick): how high and how far, no more. */
describe('PROG jump reach (checkPlayable with jump on, as the game allows)', () => {
  /** Room A to room B by the corridor only, with a pit `gap` cells wide in it, 12 steps deep (no way out of it). */
  const pit = (gap: number): Level => {
    let f = locked();
    f = { ...f, things: f.things.filter((t) => t.type !== 'key_red') };
    f = updateCells(f, [16 + 5 * W], (c) => ({ ...c, door: null }));
    return levelOf(
      updateCells(
        f,
        f.cells.map((_, i) => i).filter((i) => Math.floor(i / W) === 5 && i % W >= 14 && i % W < 14 + gap),
        (c) => ({ ...c, floorHeight: -12 }),
      ),
    );
  };
  it('a running jump crosses a pit 3 cells wide, not 4; walking falls in', () => {
    for (const gap of [1, 2, 3]) {
      expect(checkPlayable(pit(gap), { jump: true }).finishable, `gap ${gap}`).toBe(true);
      expect(checkPlayable(pit(gap), { jump: false }).finishable, `gap ${gap} walking`).toBe(false);
    }
    expect(checkPlayable(pit(4), { jump: true }).finishable).toBe(false);
  });
});

describe('PROG jumpBypasses reuses the strict check of the same map', () => {
  it('same answer with what checkPlayable built, and its walking nav is used, not built again', () => {
    for (const h of [1, 3, 4, 5]) {
      const level = levelOf(withLedge(locked(), h));
      const reuse: PlayableReuse = {};
      expect(checkPlayable(level, { strict: true, reuse }).ok).toBe(true);
      expect(reuse.space).toBeDefined();
      expect(reuse.navs?.medium?.jump).toBe(false);
      expect(jumpBypasses(level, { reuse }), `ledge ${h}`).toEqual(jumpBypasses(level));
    }
  });
});
