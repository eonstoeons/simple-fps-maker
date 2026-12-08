/**
 * SPWN-ED: the spawn gate (spawnGate.ts) on hand-built maps, judged by the shared validator (runtime/spawnSafety.ts,
 * the game's own Mover, space and bodies). Each unsafe case the audit found is flagged with the right reason, the
 * repair moves it to a spot the validator passes (checked again, and by a real step with the game's movement), never
 * through a wall or door, team starts stay on their side, checkpoints keep their numbers, and a map whose spawns are
 * all safe comes back as the same object.
 */
import { describe, expect, it } from 'vitest';
import { createLevel } from '../defaults';
import { addFloor, editFloor, setMapPlayerStart } from '../maps';
import { createCorridor, createRoom, placeDoor, placeThing, updateCells, updateThing } from '../ops';
import { OPEN, type Floor, type Level } from '../types';
import { spawnWorld, validateSpawn } from '../../runtime/spawnSafety';
import { checkSpawns, repairGeneratedSpawns, repairSpawns, safeSpotText, spawnFindings, spawnPointsOf } from './spawnGate';
import { checkGenerated } from './gate';

const LOOK = { wall: 'wall_concrete', floor: 'floor_concrete', ceiling: 'ceil_panels' };
const f0 = (l: Level, fn: (f: Floor) => Floor) => editFloor(l, l.floors[0].id, fn);

/** A room from (4, 4) to (19, 13), walls included (open floor 5..18 × 5..12), the start in the middle, an exit. */
function base(): Level {
  let l = createLevel('Spawn test', 32, 24);
  l = f0(l, (f) => createRoom(f, { x: 4, y: 4, w: 16, h: 10 }, LOOK));
  l = setMapPlayerStart(l, l.floors[0].id, { x: 10, y: 8 }, 0);
  l = f0(l, (f) => placeThing(f, 'exit', { x: 17, y: 11 }));
  return l;
}

const startOf = (l: Level) => l.floors[0].things.find((t) => t.type === 'player_start')!;
const moveStart = (l: Level, x: number, y: number) => f0(l, (f) => updateThing(f, startOf(l).id, { x, y }));
const codes = (l: Level, id: string) =>
  checkSpawns(l)
    .all.find((v) => v.id === id)!
    .reasons.map((r) => r.code);

describe('SPWN-ED spawn gate: unsafe spawns are found', () => {
  it('a start in the middle of a room is safe', () => {
    const c = checkSpawns(base());
    expect(c.ok).toBe(true);
    expect(c.checked).toBeGreaterThan(0);
  });

  it('gap 1: a start on the edge of a cell beside a wall overlaps the wall (the cell alone looks fine)', () => {
    const l = moveStart(base(), 5.0, 8.5);
    expect(l.floors[0].cells[8 * 32 + 5].kind).toBe('floor');
    expect(codes(l, startOf(l).id)).toContain('wall');
  });

  it('gap 2: a start in a doorway', () => {
    let l = base();
    l = f0(l, (f) => createRoom(f, { x: 19, y: 4, w: 8, h: 10 }, LOOK));
    l = f0(l, (f) => placeDoor(f, { x: 19, y: 8 }, { texture: 'door_metal', key: 'red', remote: false }));
    expect(l.floors[0].cells[8 * 32 + 19].kind).toBe('floor');
    l = moveStart(l, 19.5, 8.5);
    const c = codes(l, startOf(l).id);
    expect(c.some((x) => x === 'door' || x === 'doorway')).toBe(true);
  });

  it('gap 4: a solid barrel on the exact start point', () => {
    let l = base();
    l = f0(l, (f) => ({ ...f, things: [...f.things, { id: 'thg_barrel', type: 'barrel', x: 10.6, y: 8.5, angle: 0, props: {} }] }));
    expect(codes(l, startOf(l).id)).toContain('prop');
  });

  it('gap 6: the floor under the start painted as an opening', () => {
    let l = base();
    l = f0(l, (f) => updateCells(f, [8 * 32 + 10], (c) => ({ ...c, floor: OPEN })));
    const c = codes(l, startOf(l).id);
    expect(c.some((x) => x === 'no_floor' || x === 'pit' || x === 'wall' || x === 'outside')).toBe(true);
  });

  it('an enemy on the start counts; on a checkpoint it does not (enemies move once play starts)', () => {
    let l = base();
    l = f0(l, (f) => ({ ...f, things: [...f.things, { id: 'thg_foe', type: 'enemy_zombie', x: 10.5, y: 8.5, angle: 0, props: {} }] }));
    expect(codes(l, startOf(l).id)).toContain('enemy');
    let m = base();
    m = f0(m, (f) => placeThing(f, 'checkpoint', { x: 14, y: 8 }, 0, 'thg_cp', { order: 1 }));
    m = f0(m, (f) => ({ ...f, things: [...f.things, { id: 'thg_foe', type: 'enemy_zombie', x: 14.5, y: 8.5, angle: 0, props: {} }] }));
    expect(codes(m, 'thg_cp')).not.toContain('enemy');
  });

  it('every mode uses its own starts, the way the game picks them', () => {
    let l = base();
    l = f0(l, (f) => placeThing(f, 'start_dm', { x: 6, y: 6 }, 0, 'thg_dm'));
    l = f0(l, (f) => placeThing(f, 'start_coop', { x: 7, y: 6 }, 0, 'thg_co'));
    l = f0(l, (f) => placeThing(f, 'checkpoint', { x: 14, y: 8 }, 0, 'thg_cp', { order: 1 }));
    const ids = (modes: Parameters<typeof spawnPointsOf>[1]) =>
      spawnPointsOf(l, modes)
        .map((p) => p.id)
        .sort();
    const start = startOf(l).id;
    expect(ids(['campaign'])).toEqual([start, 'thg_cp'].sort());
    expect(ids(['coop'])).toEqual([start, 'thg_co', 'thg_cp'].sort());
    expect(ids(['deathmatch'])).toEqual(['thg_dm']);
    // Team with no red or blue starts: the deathmatch starts (game.ts collectStarts).
    expect(ids(['team'])).toEqual(['thg_dm']);
    expect(ids(['horde'])).toEqual([start, 'thg_co'].sort());
  });
});

describe('SPWN-ED spawn gate: repair', () => {
  it('moves an unsafe start to a spot the validator passes, revalidated, by walking (not through the wall)', () => {
    const l = moveStart(base(), 5.0, 8.5);
    const r = repairSpawns(l);
    expect(r.moved.length).toBe(1);
    expect(r.after.ok).toBe(true);
    const s = startOf(r.level);
    // The nearest open cell middle inside the same room.
    expect(s.x).toBeGreaterThanOrEqual(5);
    expect(s.x).toBeLessThan(19);
    const v = validateSpawn(spawnWorld(r.level), { floor: 0, x: s.x, y: s.y }, { ignoreThingId: s.id });
    expect(v.ok).toBe(true);
    // The original map is untouched (pure).
    expect(startOf(l).x).toBe(5.0);
  });

  it('a map whose spawns are all safe comes back as the very same object (same map codes, same maps)', () => {
    const l = base();
    expect(repairSpawns(l).level).toBe(l);
    expect(repairGeneratedSpawns(l, 'coop').level).toBe(l);
  });

  it('is deterministic: the same unsafe map is repaired the same way every time', () => {
    const l = moveStart(base(), 5.0, 8.5);
    const a = repairSpawns(l).moved.map((m) => m.to);
    const b = repairSpawns(l).moved.map((m) => m.to);
    expect(a).toEqual(b);
  });

  it('never moves a spawn through a locked door into another room', () => {
    // A closet behind a red door; the start squeezed into the closet's doorway edge.
    let l = base();
    l = f0(l, (f) => createRoom(f, { x: 19, y: 7, w: 4, h: 3 }, LOOK));
    l = f0(l, (f) => placeDoor(f, { x: 19, y: 8 }, { texture: 'door_metal', key: 'red', remote: false }));
    l = moveStart(l, 18.9, 8.5);
    expect(checkSpawns(l).ok).toBe(false);
    const r = repairSpawns(l);
    const s = startOf(r.level);
    expect(s.x).toBeLessThan(19);
  });

  it('keeps checkpoint numbers and moves no checkpoint in the generator step', () => {
    let l = base();
    l = f0(l, (f) => placeThing(f, 'checkpoint', { x: 14, y: 8 }, 0, 'thg_cp', { order: 1 }));
    l = f0(l, (f) => updateThing(f, 'thg_cp', { x: 18.95, y: 8.5 }));
    expect(checkSpawns(l).bad.map((b) => b.id)).toContain('thg_cp');
    // Generator: checkpoints are the checkpoint placer's; not moved here.
    expect(repairGeneratedSpawns(l, 'coop').moved.map((m) => m.id)).not.toContain('thg_cp');
    // Editor fix: moved, number kept.
    const r = repairSpawns(l);
    const cp = r.level.floors[0].things.find((t) => t.id === 'thg_cp')!;
    expect(cp.props.order).toBe(1);
    expect(cp.x).not.toBe(18.95);
  });

  it('a team start moved stays nearer its own side', () => {
    let l = createLevel('Team', 40, 16);
    l = { ...l, modes: { ...l.modes!, team: true } };
    l = f0(l, (f) => createRoom(f, { x: 2, y: 2, w: 36, h: 10 }, LOOK));
    l = f0(l, (f) => placeThing(f, 'start_red', { x: 4, y: 5 }, 0, 'thg_r1'));
    l = f0(l, (f) => placeThing(f, 'start_red', { x: 4, y: 8 }, 0, 'thg_r2'));
    l = f0(l, (f) => placeThing(f, 'start_blue', { x: 34, y: 5 }, 0, 'thg_b1'));
    l = f0(l, (f) => placeThing(f, 'start_blue', { x: 34, y: 8 }, 0, 'thg_b2'));
    l = f0(l, (f) => updateThing(f, 'thg_r1', { x: 3.0, y: 5.5 }));
    const r = repairSpawns(l, { modes: ['team'] });
    const red = r.level.floors[0].things.find((t) => t.id === 'thg_r1')!;
    expect(r.moved.map((m) => m.id)).toEqual(['thg_r1']);
    expect(red.x).toBeLessThan(20);
  });

  it('the gate fails a generated map with an unsafe spawn, in plain words, and passes it once repaired', () => {
    let l = moveStart(base(), 5.0, 8.5);
    l = { ...l, modes: { ...l.modes!, coop: false, campaign: true } };
    const f = spawnFindings(l, 'campaign');
    expect(f.length).toBe(1);
    expect(f[0].code).toBe('spawn-unsafe');
    expect(f[0].message).toMatch(/^The player start at \(5, 8\) is not safe\. /);
    expect(checkGenerated(l, 'campaign').ok).toBe(false);
    const fixed = repairGeneratedSpawns(l, 'campaign');
    expect(spawnFindings(fixed.level, 'campaign')).toEqual([]);
  });

  it('corridor spawns (narrow but walkable) stay valid', () => {
    let l = base();
    l = f0(l, (f) => createCorridor(f, { x: 19, y: 8 }, { x: 28, y: 8 }, { ...LOOK, width: 1, bend: 'horizontal-first' }));
    l = f0(l, (f) => placeThing(f, 'start_coop', { x: 24, y: 8 }, 0, 'thg_co'));
    expect(codes(l, 'thg_co')).toEqual([]);
  });
});

describe('SPWN-ED spawn gate: floors, heights and shapes (Phase 4, as the editor and generator see them)', () => {
  const at = (x: number, y: number) => y * 32 + x;
  const campaignOnly = (l: Level): Level => ({ ...l, modes: { ...l.modes!, coop: false, campaign: true } });

  it('a start touching a pillar, or tucked into a corner, overlaps the wall', () => {
    let l = f0(base(), (f) => updateCells(f, [at(12, 8)], (c) => ({ ...c, kind: 'wall' })));
    l = moveStart(l, 11.9, 8.5);
    expect(codes(l, startOf(l).id)).toContain('wall');
    const m = moveStart(base(), 5.05, 5.05);
    expect(codes(m, startOf(m).id)).toContain('wall');
  });

  it('a ceiling too low to stand under', () => {
    const l = f0(base(), (f) => updateCells(f, [at(10, 8)], (c) => ({ ...c, ceilingHeight: c.floorHeight + 3 })));
    expect(codes(l, startOf(l).id)).toContain('ceiling');
  });

  it('a low step under part of the body stands the player on it; a block too high to step onto is a wall', () => {
    const low = moveStart(
      f0(base(), (f) => updateCells(f, [at(11, 8)], (c) => ({ ...c, floorHeight: c.floorHeight + 1 }))),
      10.9,
      8.5,
    );
    const v = checkSpawns(low).all.find((x) => x.id === startOf(low).id)!;
    expect(v.reasons).toEqual([]);
    expect(v.z).toBe(low.floors[0].cells[at(11, 8)].floorHeight);
    const high = moveStart(
      f0(base(), (f) => updateCells(f, [at(11, 8)], (c) => ({ ...c, floorHeight: c.floorHeight + 4 }))),
      10.9,
      8.5,
    );
    expect(codes(high, startOf(high).id)).toContain('wall');
  });

  it('a start on an upper floor where nothing is built is not safe, and the gate fails the map; the same spot below is fine', () => {
    const { level: two, floor: up } = addFloor(base(), 'top');
    expect(up).toBeTruthy();
    const s = startOf(two);
    const l: Level = campaignOnly({
      ...two,
      floors: two.floors.map((f) =>
        f.id === up!.id ? { ...f, things: [...f.things, s] } : f.id === two.floors[0].id ? { ...f, things: f.things.filter((t) => t.id !== s.id) } : f,
      ),
    });
    const v = checkSpawns(l).all.find((x) => x.id === s.id)!;
    expect(v.floor).toBe(1);
    expect(v.ok).toBe(false);
    expect(v.reasons.some((r) => ['outside', 'no_floor', 'pit', 'wall'].includes(r.code))).toBe(true);
    expect(v.why).toMatch(/^The player start at \(10, 8\) on .+ is not safe\. /);
    expect(spawnFindings(l, 'campaign').length).toBe(1);
    expect(checkSpawns(base()).ok).toBe(true);
  });

  it('the generator step moves a start off a floor that hurts onto plain floor', () => {
    const l = campaignOnly(f0(base(), (f) => updateCells(f, [at(10, 8)], (c) => ({ ...c, floor: 'floor_lava', hazard: 'lava' }))));
    expect(codes(l, startOf(l).id)).toEqual(['hazard']);
    const fixed = repairGeneratedSpawns(l, 'campaign').level;
    const s = startOf(fixed);
    expect(fixed.floors[0].cells[at(Math.floor(s.x), Math.floor(s.y))].floor).not.toBe('floor_lava');
    expect(spawnFindings(fixed, 'campaign')).toEqual([]);
  });

  it('nowhere safe nearby: the repair leaves it where it is (no guess), says so, and the gate still fails the map', () => {
    const room: number[] = [];
    for (let y = 5; y <= 12; y++) for (let x = 5; x <= 18; x++) room.push(at(x, y));
    const l = campaignOnly(f0(base(), (f) => updateCells(f, room, (c) => ({ ...c, ceilingHeight: c.floorHeight + 1 }))));
    const rep = repairSpawns(l, { suggest: true });
    expect(rep.moved).toEqual([]);
    expect(rep.left.map((v) => v.id)).toEqual([startOf(l).id]);
    expect(rep.level).toBe(l);
    expect(safeSpotText(l, rep.left[0], rep.left[0].safe ?? null)).toMatch(/^There is no safe spot near it/);
    expect(repairGeneratedSpawns(l, 'campaign').level).toBe(l);
    expect(spawnFindings(l, 'campaign').length).toBe(1);
  });
});
