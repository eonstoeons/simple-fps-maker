/**
 * The 3D staircase overhaul (STAIR, owner's stairs spec): geometry fixes for stairs built by a drag.
 * S1: stairs that stay on their floor under a solid floor above stop their ceilings at it (no unseen hole upstairs),
 * and stairs with too little headroom there are found (the editor refuses them).
 */
import { describe, expect, it } from 'vitest';
import { createLevel } from './defaults';
import { addFloor, editFloor, setMapPlayerStart } from './maps';
import { cellAt, createRoom, updateCells, type StairsOptions } from './ops';
import { buildSpace, spanAt, type Space } from './space';
import { buildStairs, capUnderFloorAbove, endsLevelWithAbove, findStairs, removeStairs, stairsTooLow } from './stairs';
import { changeStairs } from './stairsEdit';
import { Mover, type PlayerState } from '../runtime/player';
import type { Floor, Level } from './types';

const tex = { wall: 'wall_concrete', floor: 'floor_concrete', ceiling: 'ceil_panels' };
const S: StairsOptions = { width: 1, stepHeight: 1, direction: 'up', floor: 'floor_tile', ceiling: 'ceil_panels', wall: 'wall_brick', step: 'trim_step' };
const on = (l: Level, f: number, fn: (fl: Floor) => Floor) => editFloor(l, l.floors[f].id, fn);

/** A ground room and the same room on Floor 2 (10 up), with a platform at `h` on the ground floor at x 20..25, y 6. */
function underFloor2(h = 4): Level {
  let l = addFloor(createLevel('t', 30, 16), 'top', 'Floor 2').level;
  l = on(l, 0, (f) => createRoom(f, { x: 0, y: 0, w: 28, h: 14 }, tex));
  l = on(l, 1, (f) => createRoom(f, { x: 0, y: 0, w: 28, h: 14 }, tex));
  l = on(l, 0, (f) =>
    updateCells(
      f,
      [...Array(6)].map((_, k) => 6 * 30 + 20 + k),
      (c) => ({ ...c, floorHeight: h, ceilingHeight: 10 }),
    ),
  );
  return setMapPlayerStart(l, l.floors[0].id, { x: 2, y: 2 }, 0);
}

/** Floor 2's floor (height 10) is there, solid, over each of these columns, in the space the game walks in. */
function floor2Missing(space: Space, xs: number[], y: number): number[] {
  return xs.filter((x) => {
    const s = spanAt(space, x, y, 10);
    return s < 0 || space.bottom[s] !== 10;
  });
}

function walk(level: Level, x: number, y: number, z: number, dx: number, secs: number): PlayerState {
  const m = new Mover(buildSpace(level), () => []);
  const p: PlayerState = { x, y, z, vz: 0, yaw: 0, pitch: 0, onGround: true, eyeZ: z + 5 };
  for (let i = 0; i < secs * 60; i++) m.move(p, (dx * 4.4) / 60, 0, 1 / 60);
  return p;
}

describe('stairs under a solid floor above (S1)', () => {
  it('stairs up to a platform at 4 leave Floor 2 whole, keep a player headroom, and are walked up and down', () => {
    const l0 = underFloor2(4);
    expect(floor2Missing(buildSpace(l0), [16, 17, 18, 19], 6)).toEqual([]);
    const { level, plan } = buildStairs(l0, 0, { x: 10, y: 6 }, { x: 20, y: 6 }, { ...S, meet: true });
    expect(plan).toMatchObject({ meets: true, steps: 4, endHeight: 4 });
    const g = level.floors[0];
    const xs = [16, 17, 18, 19];
    expect(xs.map((x) => cellAt(g, x, 6)!.floorHeight)).toEqual([1, 2, 3, 4]);
    // Before the fix the top two stairs had ceilings of 11 and 12: Floor 2 had a hole over them in 3D and the game.
    for (const x of xs) expect(cellAt(g, x, 6)!.ceilingHeight).toBeLessThanOrEqual(10);
    expect(floor2Missing(buildSpace(level), xs, 6)).toEqual([]);
    expect(stairsTooLow(l0, 0, plan)).toEqual([]);
    // The real Mover: up from the floor onto the platform, and back down.
    expect(walk(level, 14.5, 6.5, 0, 1, 1.6).z).toBe(4);
    expect(walk(level, 22.5, 6.5, 4, -1, 3).z).toBe(0);
    // Removed: the room is as it was (ceilings back to the room's).
    expect(findStairs(level.floors[0], { x: 18, y: 6 })).not.toBeNull();
  });

  it('a ceiling that already went past the floor above before the stairs keeps its height', () => {
    let l0 = underFloor2(4);
    l0 = on(l0, 0, (f) => updateCells(f, [6 * 30 + 18], (c) => ({ ...c, ceilingHeight: 14 })));
    const { level } = buildStairs(l0, 0, { x: 10, y: 6 }, { x: 20, y: 6 }, { ...S, meet: true });
    expect(cellAt(level.floors[0], 18, 6)!.ceilingHeight).toBe(14);
    expect(cellAt(level.floors[0], 19, 6)!.ceilingHeight).toBe(10);
  });

  it('stairs too high to fit under Floor 2 are found, cell by cell', () => {
    const l0 = underFloor2(4);
    // Direction Up, nothing to meet: one stair up per cell, 1..7.
    const { plan } = buildStairs(l0, 0, { x: 4, y: 9 }, { x: 10, y: 9 }, S);
    expect(plan.cells.map((c) => c.floorHeight)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(stairsTooLow(l0, 0, plan).map((p) => p.x)).toEqual([8, 9, 10]);
    // With no floor above, nothing is too low.
    const one = { ...l0, floors: [l0.floors[0]] };
    expect(stairsTooLow(one, 0, plan)).toEqual([]);
  });

  it('stairs that climb up to Floor 2 are not capped: the opening is cut over them, as before', () => {
    const l0 = underFloor2(4);
    const { level, plan } = buildStairs(l0, 0, { x: 4, y: 9 }, { x: 15, y: 9 }, { ...S, meet: true, upTo: 10 });
    expect(plan.above).toBe(true);
    expect(cellAt(level.floors[1], 13, 9)!.floor).toBe('open');
    expect(cellAt(level.floors[0], 13, 9)!.ceilingHeight).toBeGreaterThan(10);
  });

  it('changing stairs under Floor 2 (made wider) caps the new stairs too', () => {
    const l0 = underFloor2(4);
    const { level } = buildStairs(l0, 0, { x: 10, y: 6 }, { x: 20, y: 6 }, { ...S, meet: true });
    const run = findStairs(level.floors[0], { x: 18, y: 6 })!;
    const r = changeStairs(level, 0, run, { width: 2 }, 'wall_brick');
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    for (const p of r.cells) expect(cellAt(r.level.floors[0], p.x, p.y)!.ceilingHeight).toBeLessThanOrEqual(10);
    expect(floor2Missing(buildSpace(r.level), [16, 17, 18, 19], 6)).toEqual([]);
    expect(floor2Missing(buildSpace(r.level), [16, 17, 18, 19], 7)).toEqual([]);
  });

  it('capUnderFloorAbove leaves a map with no floor above untouched', () => {
    const l0 = underFloor2(4);
    const one = { ...l0, floors: [l0.floors[0]] };
    expect(capUnderFloorAbove(one, one, 0, [{ x: 5, y: 5 }])).toBe(one);
  });
});

describe('removing and moving stairs dragged longer than their climb (S6: STAIR-8, STAIR-9)', () => {
  /** One room (x 1..38, y 1..14), raised to 8 from x 27; stairs dragged from x 12 to 26 on y 7, 2 wide. */
  function dragged(): Level {
    let l = createLevel('t', 40, 16);
    l = on(l, 0, (f) => createRoom(f, { x: 0, y: 0, w: 39, h: 15 }, { ...tex }));
    l = on(l, 0, (f) =>
      updateCells(
        f,
        [...Array(12 * 11)].map((_, k) => (2 + Math.floor(k / 11)) * 40 + 27 + (k % 11)),
        (c) => ({ ...c, floorHeight: 8, ceilingHeight: 16 }),
      ),
    );
    l = on(l, 0, (f) => updateCells(f, f.cells.map((_, i) => i), (c) => (c.kind === 'floor' ? { ...c, ceilingHeight: 16 } : c)));
    return buildStairs(l, 0, { x: 12, y: 7 }, { x: 26, y: 7 }, { ...S, width: 2, meet: true }).level;
  }
  const numbered = (f: Floor) => f.cells.flatMap((c, i) => (c.stairs ? [i] : []));

  it('removed, no cell keeps their number (the level floor drawn with them neither); nothing else changes', () => {
    const l = dragged();
    const f = l.floors[0];
    const run = findStairs(f, { x: 24, y: 7 })!;
    expect(numbered(f).length).toBeGreaterThan(run.cells.length);
    const out = removeStairs(l, 0, run).floors[0];
    expect(numbered(out)).toEqual([]);
    // Only the stairs' cells changed height; the drawn level floor only lost its number.
    out.cells.forEach((c, i) => {
      if (!run.cells.includes(i)) expect({ ...c, stairs: undefined }, `cell ${i % 40}, ${Math.floor(i / 40)}`).toEqual({ ...f.cells[i], stairs: undefined });
    });
  });

  it('removing one part of stairs with a gap leaves the other part its number', () => {
    let l = dragged();
    // A gap: the 4th stair (x 22) back down at 0, its number kept (as Delete step leaves a middle step).
    l = on(l, 0, (f) => updateCells(f, [7 * 40 + 22, 8 * 40 + 22], (c) => ({ ...c, floorHeight: 0 })));
    const f = l.floors[0];
    const lowPart = findStairs(f, { x: 20, y: 7 })!;
    const highPart = findStairs(f, { x: 24, y: 7 })!;
    expect(lowPart.cells.some((i) => highPart.cells.includes(i))).toBe(false);
    const out = removeStairs(l, 0, lowPart).floors[0];
    const still = findStairs(out, { x: 24, y: 7 })!;
    expect(still.cells.sort()).toEqual([...highPart.cells].sort());
    for (const i of still.cells) expect(out.cells[i].stairs).toBe(f.cells[i].stairs);
  });

  it('moved sideways, they keep their top stair (level with the raised floor) and still climb onto it', () => {
    const l = dragged();
    const run = findStairs(l.floors[0], { x: 24, y: 7 })!;
    const r = changeStairs(l, 0, run, { move: { x: 0, y: 3 } }, 'wall_brick');
    expect(r.ok, r.ok ? '' : r.why).toBe(true);
    const f = (r as { level: Level }).level.floors[0];
    expect([...Array(9)].map((_, k) => cellAt(f, 18 + k, 10)!.floorHeight)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8]);
    expect([...Array(9)].map((_, k) => cellAt(f, 18 + k, 11)!.floorHeight)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8]);
    const moved = findStairs(f, { x: 26, y: 10 })!;
    expect(moved).not.toBeNull();
    expect([moved.top, moved.steps]).toEqual([8, 8]);
    // Where they were: plain floor, no number.
    expect([...Array(9)].map((_, k) => cellAt(f, 18 + k, 7)!.floorHeight)).toEqual([0, 0, 0, 0, 0, 0, 0, 0, 0]);
    expect(numbered(f).filter((i) => Math.floor(i / 40) === 7 || Math.floor(i / 40) === 8)).toEqual([]);
  });
});

describe('Direction Up stairs that end level with Floor 2 (owner spec E–G, kept through S1)', () => {
  it('are built: Floor 2 stays whole over them, in the game too (no unseen hole); opened there by hand, they are walked up onto Floor 2', () => {
    const l0 = underFloor2(0);
    const { level, plan } = buildStairs(l0, 0, { x: 4, y: 3 }, { x: 13, y: 3 }, S);
    expect(plan.cells.map((c) => c.floorHeight)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(endsLevelWithAbove(l0, 0, plan)).toBe(true);
    const g = level.floors[0];
    // Their ceilings stop at Floor 2's floor (10), and Floor 2 is left whole: no opening is cut for them.
    for (let x = 4; x <= 13; x++) expect(cellAt(g, x, 3)!.ceilingHeight).toBeLessThanOrEqual(10);
    expect(level.floors[1].cells.some((c) => c.kind === 'floor' && c.floor === 'open')).toBe(false);
    // Floor 2 holds over every stair in the game: standing on it there, a player stays at 10.
    expect(floor2Missing(buildSpace(level), [4, 5, 6, 7, 8, 9, 10, 11, 12, 13], 3)).toEqual([]);
    // The owner opens Floor 2 over them (the Eraser there: "it becomes their opening"), not over the top stair.
    const opened = on(level, 1, (f) =>
      updateCells(
        f,
        [...Array(9)].map((_, k) => 3 * 30 + 4 + k),
        (c) => ({ ...c, floor: 'open' }),
      ),
    );
    expect(walk(opened, 2.5, 3.5, 0, 1, 4).z).toBe(10);
  });

  it('stairs that would go past Floor 2 under it, or stay under it with too little headroom, are still found', () => {
    const l0 = underFloor2(0);
    const past = buildStairs(l0, 0, { x: 4, y: 3 }, { x: 15, y: 3 }, S).plan;
    expect(endsLevelWithAbove(l0, 0, past)).toBe(false);
    expect(stairsTooLow(l0, 0, past).length).toBeGreaterThan(0);
    const short = buildStairs(l0, 0, { x: 4, y: 3 }, { x: 11, y: 3 }, S).plan;
    expect(endsLevelWithAbove(l0, 0, short)).toBe(false);
    expect(stairsTooLow(l0, 0, short).length).toBeGreaterThan(0);
  });
});
