/**
 * SPWN: the universal spawn check and recovery search (spawnSafety.ts), on small maps made for each case (spec Phase
 * 14: geometry, environment, dynamic objects, recovery). The game's own pathways are tested through the real game in
 * spawnPaths.test.ts.
 */
import { describe, expect, it } from 'vitest';
import { createLevel } from '../project/defaults';
import { setMapPlayerStart } from '../project/maps';
import { createRoom, placeDoor, placeThing, updateCells } from '../project/ops';
import type { Floor, Level, Thing } from '../project/types';
import { findSafeSpot, spawnWorld, validateSpawn, walkRegion, type SpawnReason } from './spawnSafety';

const LOOK = { wall: 'wall_concrete', floor: 'floor_concrete', ceiling: 'ceil_panels' };
const push = (f: Floor, t: Thing): Floor => ({ ...f, things: [...f.things, t] });
const at = (f: Floor, x: number, y: number) => y * f.width + x;

/** Two rooms side by side: A inside x 1..8, B inside x 10..17 (y 1..6), the wall between them at x 9; start at (2, 3). */
function rooms(more: (f: Floor) => Floor = (f) => f): Level {
  const base = createLevel('spw', 22, 10);
  let f: Floor = createRoom({ ...base.floors[0], things: [] }, { x: 0, y: 0, w: 10, h: 8 }, LOOK);
  f = createRoom(f, { x: 9, y: 0, w: 10, h: 8 }, LOOK);
  f = more(f);
  return setMapPlayerStart({ ...base, floors: [f] }, f.id, { x: 2, y: 3 }, 0);
}
const codes = (v: { reasons: { code: SpawnReason }[] }) => v.reasons.map((r) => r.code);

describe('validateSpawn: the whole body, with the game’s own collision', () => {
  it('open floor in the middle of a room is safe, feet on the floor', () => {
    const w = spawnWorld(rooms());
    const v = validateSpawn(w, { floor: 0, x: 4.5, y: 3.5 });
    expect(v.ok).toBe(true);
    expect(v.z).toBe(0);
  });

  it('inside a wall, partly inside a wall, in a corner: not safe', () => {
    const w = spawnWorld(rooms());
    expect(codes(validateSpawn(w, { floor: 0, x: 0.5, y: 3.5 }))).toContain('wall');
    // The middle is on open floor, but the body (radius 0.24) reaches into the wall at x = 1.
    expect(codes(validateSpawn(w, { floor: 0, x: 1.1, y: 3.5 }))).toContain('wall');
    expect(codes(validateSpawn(w, { floor: 0, x: 1.05, y: 1.05 }))).toContain('wall');
    expect(validateSpawn(w, { floor: 0, x: 1.3, y: 1.3 }).ok).toBe(true);
  });

  it('outside the map, and where nothing is built', () => {
    const w = spawnWorld(rooms());
    expect(codes(validateSpawn(w, { floor: 0, x: -3, y: 2 }))).toEqual(['outside']);
    expect(codes(validateSpawn(w, { floor: 0, x: 20.5, y: 8.5 }))).toEqual(['outside']);
  });

  it('a ceiling too low to stand under', () => {
    const w = spawnWorld(rooms((f) => updateCells(f, [at(f, 5, 3)], (c) => ({ ...c, ceilingHeight: 4 }))));
    expect(codes(validateSpawn(w, { floor: 0, x: 5.5, y: 3.5 }))).toContain('ceiling');
  });

  it('in a doorway, and touching a closed door', () => {
    const w = spawnWorld(rooms((f) => placeDoor(f, { x: 9, y: 3 }, { texture: 'door_metal', key: null })));
    expect(codes(validateSpawn(w, { floor: 0, x: 9.5, y: 3.5 }))).toContain('doorway');
    // In room A, the body reaching into the shut door's cell.
    expect(codes(validateSpawn(w, { floor: 0, x: 8.9, y: 3.5 }))).toContain('door');
  });

  it('a solid object, an enemy and a boss in the way; a decoration that is not solid is not', () => {
    let lv = rooms((f) => {
      f = push(f, { id: 'crate', type: 'decoration', x: 4.5, y: 3.5, angle: 0, props: { art: 'spr_barrel', solid: true } });
      f = push(f, { id: 'lamp', type: 'decoration', x: 6.5, y: 3.5, angle: 0, props: { art: 'spr_lamp' } });
      f = push(f, { id: 'b1', type: 'barrel', x: 4.5, y: 5.5, angle: 0, props: {} });
      return placeThing(f, 'enemy_soldier', { x: 7, y: 5 }, 0, 'e1');
    });
    const w = spawnWorld(lv);
    expect(codes(validateSpawn(w, { floor: 0, x: 4.5, y: 3.5 }))).toContain('prop');
    expect(codes(validateSpawn(w, { floor: 0, x: 4.5, y: 5.5 }))).toContain('prop');
    expect(validateSpawn(w, { floor: 0, x: 6.5, y: 3.5 }).ok).toBe(true);
    expect(codes(validateSpawn(w, { floor: 0, x: 7.5, y: 5.5 }))).toContain('enemy');
    // A teleporter landing crushes enemies: they do not count there.
    expect(validateSpawn(w, { floor: 0, x: 7.5, y: 5.5 }, { ignoreEnemies: true }).ok).toBe(true);
    // The spawn's own thing is not in its own way.
    expect(validateSpawn(w, { floor: 0, x: 4.5, y: 3.5 }, { ignoreThingId: 'crate' }).ok).toBe(true);
    // Deathmatch without enemies: the enemy is not there.
    lv = { ...lv };
    expect(validateSpawn(spawnWorld(lv, { mode: 'deathmatch' }), { floor: 0, x: 7.5, y: 5.5 }).ok).toBe(true);
  });

  it('a floor that hurts, deep water and an opening with no floor', () => {
    const w = spawnWorld(
      rooms((f) => {
        f = updateCells(f, [at(f, 3, 5)], (c) => ({ ...c, hazard: 'lava' }));
        f = updateCells(f, [at(f, 5, 5)], (c) => ({ ...c, water: { depth: 6, color: 'clear' } }));
        return updateCells(f, [at(f, 7, 5)], (c) => ({ ...c, floor: 'open' }));
      }),
    );
    expect(codes(validateSpawn(w, { floor: 0, x: 3.5, y: 5.5 }))).toContain('hazard');
    expect(codes(validateSpawn(w, { floor: 0, x: 5.5, y: 5.5 }))).toContain('deep_water');
    expect(codes(validateSpawn(w, { floor: 0, x: 7.5, y: 5.5 }))).toContain('no_floor');
  });

  it('shut in on every side: the player could not move on', () => {
    // A single open cell with walls all round it.
    const w = spawnWorld(
      rooms((f) => {
        const around: number[] = [];
        for (let y = 2; y <= 4; y++) for (let x = 3; x <= 5; x++) if (x !== 4 || y !== 3) around.push(at(f, x, y));
        return updateCells(f, around, (c) => ({ ...c, kind: 'wall' }));
      }),
    );
    expect(codes(validateSpawn(w, { floor: 0, x: 4.5, y: 3.5 }))).toContain('stuck');
  });

  it('a saved spot (feet height known) inside the floor above or a ceiling is not safe', () => {
    const w = spawnWorld(rooms());
    expect(codes(validateSpawn(w, { floor: 0, x: 4.5, y: 3.5, z: 9 }))).toContain('wall');
    // In mid-air (a jump saved): stood on the floor under it.
    const v = validateSpawn(w, { floor: 0, x: 4.5, y: 3.5, z: 2 });
    expect(v.ok).toBe(true);
    expect(v.z).toBe(0);
  });
});

describe('findSafeSpot: the nearest safe floor by walking, never through a door, a wall or into a secret', () => {
  it('a crate on the spot: the nearest cell beside it, the same answer every time', () => {
    const w = spawnWorld(rooms((f) => push(f, { id: 'b1', type: 'barrel', x: 4.5, y: 3.5, angle: 0, props: {} })));
    const a = findSafeSpot(w, { floor: 0, x: 4.5, y: 3.5 });
    const b = findSafeSpot(w, { floor: 0, x: 4.5, y: 3.5 });
    expect(a).not.toBeNull();
    expect(a!.moved).toBe(true);
    expect(Math.hypot(a!.x - 4.5, a!.y - 3.5)).toBeCloseTo(1, 5);
    expect(validateSpawn(w, a!).ok).toBe(true);
    expect(b).toEqual(a);
  });

  it('a spot inside a wall comes out on the open side, not across it', () => {
    const w = spawnWorld(rooms());
    const s = findSafeSpot(w, { floor: 0, x: 1.02, y: 3.5 });
    expect(s).not.toBeNull();
    expect(s!.x).toBeCloseTo(1.5, 5);
  });

  it('never through a door: walled in beside a locked door, nothing (room B is not offered)', () => {
    const w = spawnWorld(
      rooms((f) => {
        f = placeDoor(f, { x: 9, y: 3 }, { texture: 'door_metal', key: 'red' });
        const fill: number[] = [];
        for (let y = 1; y <= 6; y++) for (let x = 1; x <= 8; x++) if (x !== 8 || y !== 3) fill.push(at(f, x, y));
        f = updateCells(f, fill, (c) => ({ ...c, kind: 'wall' }));
        return push(f, { id: 'b1', type: 'barrel', x: 8.5, y: 3.5, angle: 0, props: {} });
      }),
    );
    expect(findSafeSpot(w, { floor: 0, x: 8.5, y: 3.5 }, { maxSteps: 40 })).toBeNull();
  });

  it('never into a secret area', () => {
    const w = spawnWorld(
      rooms((f) => {
        // A corridor of one cell at y = 3 from x = 3 to 6, the cell at x = 4 secret; a crate on (5, 3).
        const fill: number[] = [];
        for (let y = 1; y <= 6; y++) for (let x = 1; x <= 8; x++) if (y !== 3 || x < 3 || x > 6) fill.push(at(f, x, y));
        f = updateCells(f, fill, (c) => ({ ...c, kind: 'wall' }));
        f = updateCells(f, [at(f, 4, 3)], (c) => ({ ...c, secret: true }));
        return push(f, { id: 'b1', type: 'barrel', x: 5.5, y: 3.5, angle: 0, props: {} });
      }),
    );
    const s = findSafeSpot(w, { floor: 0, x: 5.5, y: 3.5 });
    expect(s).not.toBeNull();
    expect(Math.floor(s!.x)).toBe(6);
  });

  it('team games: a spot found nearby stays on the player’s own side', () => {
    const w = spawnWorld(rooms((f) => push(f, { id: 'b1', type: 'barrel', x: 5.5, y: 3.5, angle: 0, props: {} })));
    const red = [{ x: 2, y: 3 }];
    const blue = [{ x: 8, y: 3 }];
    const s = findSafeSpot(w, { floor: 0, x: 5.5, y: 3.5 }, { team: { own: blue, other: red } });
    expect(s).not.toBeNull();
    expect(s!.x).toBeGreaterThan(5);
  });

  it('a whole room full: nothing safe is ever reported as safe', () => {
    const w = spawnWorld(
      rooms((f) => {
        for (let y = 1; y <= 6; y++)
          for (let x = 1; x <= 8; x++) f = push(f, { id: `b${x}-${y}`, type: 'barrel', x: x + 0.5, y: y + 0.5, angle: 0, props: {} });
        return placeDoor(f, { x: 9, y: 3 }, { texture: 'door_metal', key: null });
      }),
    );
    expect(findSafeSpot(w, { floor: 0, x: 4.5, y: 3.5 }, { maxSteps: 40 })).toBeNull();
  });

  // SPW-15: a bad patch round the spot (every cell within 1 unusable) is walked through to the open floor beyond it.
  const patch = (f: Floor, cx: number, cy: number) => {
    const list: number[] = [];
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) list.push(at(f, cx + dx, cy + dy));
    return list;
  };

  it('SPW-15: a spot in the middle of a lava pool: out through the lava to the nearest floor that does not hurt', () => {
    const w = spawnWorld(rooms((f) => updateCells(f, patch(f, 4, 3), (c) => ({ ...c, hazard: 'lava' }))));
    const s = findSafeSpot(w, { floor: 0, x: 4.5, y: 3.5 });
    expect(s).not.toBeNull();
    // Two cells away (the nearest by walking; ties: the nearer in a straight line, then the row above).
    expect([s!.x, s!.y]).toEqual([4.5, 1.5]);
    expect(s!.steps).toBe(2);
    expect(validateSpawn(w, s!).ok).toBe(true);
    expect(findSafeSpot(w, { floor: 0, x: 4.5, y: 3.5 })).toEqual(s);
  });

  it('SPW-15: a spot in a room too low to stand in: out to where the player fits', () => {
    const w = spawnWorld(rooms((f) => updateCells(f, patch(f, 4, 3), (c) => ({ ...c, ceilingHeight: 4 }))));
    const s = findSafeSpot(w, { floor: 0, x: 4.5, y: 3.5 });
    expect(s).not.toBeNull();
    expect(Math.hypot(s!.x - 4.5, s!.y - 3.5)).toBeCloseTo(2, 5);
    expect(validateSpawn(w, s!).ok).toBe(true);
  });

  it('SPW-15: never walked through: solid things (a barricade), and open floor never leads back into a bad patch', () => {
    // A ring of rocks round the spot: nothing (the caller falls back to an earlier checkpoint or the map start).
    const rocks = rooms((f) => {
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) f = push(f, { id: `r${dx}${dy}`, type: 'barrel', x: 4.5 + dx, y: 3.5 + dy, angle: 0, props: {} });
      return f;
    });
    expect(findSafeSpot(spawnWorld(rocks), { floor: 0, x: 4.5, y: 3.5 }, { maxSteps: 40 })).toBeNull();
    // Open floor (x 1..3) full of enemies, a lava moat at x 4, open floor beyond: open floor never leads into the lava,
    // so the far side is not offered (only a spot standing IN a bad patch walks out through it).
    const moat = rooms((f) => {
      const lava: number[] = [];
      for (let y = 1; y <= 6; y++) lava.push(at(f, 4, y));
      f = updateCells(f, lava, (c) => ({ ...c, hazard: 'lava' }));
      for (let y = 1; y <= 6; y++)
        for (let x = 1; x <= 3; x++) f = push(f, { id: `e${x}${y}`, type: 'enemy_soldier', x: x + 0.5, y: y + 0.5, angle: 0, props: {} });
      return f;
    });
    expect(findSafeSpot(spawnWorld(moat), { floor: 0, x: 2.5, y: 3.5 }, { maxSteps: 40 })).toBeNull();
  });

  it('walkRegion: not past a locked door without its key; with the key, yes', () => {
    const lv = rooms((f) => placeDoor(f, { x: 9, y: 3 }, { texture: 'door_metal', key: 'red' }));
    const w = spawnWorld(lv);
    const from = [{ floor: 0, x: 2.5, y: 3.5 }];
    const b = validateSpawn(w, { floor: 0, x: 14.5, y: 3.5 }, { region: walkRegion(w, from) });
    expect(codes(b)).toContain('cut_off');
    expect(validateSpawn(w, { floor: 0, x: 14.5, y: 3.5 }, { region: walkRegion(w, from, { keys: new Set(['red']) }) }).ok).toBe(true);
  });
});

describe('performance: checks on a big map', () => {
  it('validateSpawn and findSafeSpot are quick on a 128 x 128 map with many things', () => {
    const base = createLevel('big', 128, 128);
    let f: Floor = { ...base.floors[0], things: [] };
    for (let ry = 0; ry < 8; ry++) for (let rx = 0; rx < 8; rx++) f = createRoom(f, { x: rx * 16, y: ry * 16, w: 15, h: 15 }, LOOK);
    for (let i = 0; i < 400; i++) f = push(f, { id: `b${i}`, type: 'barrel', x: 2.5 + ((i * 7) % 120), y: 2.5 + ((i * 13) % 120), angle: 0, props: {} });
    const lv = setMapPlayerStart({ ...base, floors: [f] }, f.id, { x: 3, y: 3 }, 0);
    const t0 = performance.now();
    const w = spawnWorld(lv);
    const built = performance.now() - t0;
    const times: number[] = [];
    for (let i = 0; i < 200; i++) {
      const x = 1.5 + ((i * 37) % 125);
      const y = 1.5 + ((i * 53) % 125);
      const t = performance.now();
      findSafeSpot(w, { floor: 0, x, y });
      times.push(performance.now() - t);
    }
    times.sort((a, b) => a - b);
    const median = times[100];
    const p95 = times[190];
    // eslint-disable-next-line no-console
    console.log(`SPWN perf (128x128, 400 barrels): world ${built.toFixed(1)} ms, findSafeSpot median ${median.toFixed(3)} ms, p95 ${p95.toFixed(3)} ms`);
    expect(p95).toBeLessThan(50);
  });
});
