// The environmental acoustics on built levels (owner's spatial audio spec, 2026-12-10, section 16): rooms of every
// size and shape tell apart, materials matter, walls, doors and floors muffle without silencing, and the expensive
// parts are cached.
import { describe, expect, it } from 'vitest';
import { BUILTIN_TEXTURES } from '../assets/builtin';
import { createLevel } from '../project/defaults';
import { addFloor, editFloor } from '../project/maps';
import { createRoom } from '../project/ops';
import { buildSpace } from '../project/space';
import { OPEN, SKY, type Cell, type Floor, type Level, type MapAcoustics } from '../project/types';
import {
  AcousticMap,
  CATEGORY,
  MATERIALS,
  ROOM_PRESETS,
  applyOverrides,
  materialOf,
  presetRoom,
  soundCategory,
  sourceTaps,
  stepSurfaceOf,
  type RoomType,
} from './acoustics';
import type { Blocker } from './player';
import { SOUND_PRESETS, WEAPON_SOUNDS } from './sound';

const CONCRETE = { wall: 'wall_concrete', floor: 'floor_concrete', ceiling: 'ceil_concrete' };
const METAL = { wall: 'wall_metal', floor: 'floor_metal', ceiling: 'ceil_metal' };
const WOOD = { wall: 'wall_wood', floor: 'floor_wood', ceiling: 'ceil_plaster' };
const OUTSIDE = { wall: 'wall_brick', floor: 'floor_grass', ceiling: SKY };

/** A level with rooms on floor 0: [x, y, w, h, textures, ceiling height]. */
function rooms(size: number, list: [number, number, number, number, { wall: string; floor: string; ceiling: string }, number?][]): Level {
  let l = createLevel('t', size, size);
  l = editFloor(l, l.floors[0].id, (f) => list.reduce((fl, [x, y, w, h, tex, ch]) => createRoom(fl, { x, y, w, h }, { ...tex, ceilingHeight: ch }), f));
  return l;
}

function setCell(l: Level, f: number, x: number, y: number, fn: (c: Cell) => Cell): Level {
  const floor = l.floors[f];
  const cells = floor.cells.slice();
  cells[y * floor.width + x] = fn(cells[y * floor.width + x]);
  const nf: Floor = { ...floor, cells };
  return { ...l, floors: l.floors.map((q, i) => (i === f ? nf : q)) };
}

const map = (l: Level, a?: MapAcoustics, blockers: Blocker[] = []) => new AcousticMap(buildSpace(l), a, {}, () => blockers);
/** The room where the player stands (feet at 0, ear at 5.5). */
const at = (m: AcousticMap, x: number, y: number, feet = 0) => m.room(x, y, feet, feet + 5.5);
const law = (range: number) => (d: number) => Math.pow(Math.max(0, 1 - d / range), 1.6);

describe('materials from the texture system', () => {
  it('reads what built-in textures are made of', () => {
    const want: [string, string][] = [
      ['wall_concrete', 'concrete'],
      ['floor_concrete', 'concrete'],
      ['wall_brick', 'brick'],
      ['wall_metal', 'metal'],
      ['wall_brushed_steel', 'metal'],
      ['floor_grate', 'grate'],
      ['wall_wood', 'wood'],
      ['door_wood', 'wood'],
      ['door_metal', 'metal'],
      ['floor_carpet', 'carpet'],
      ['floor_grass', 'grass'],
      ['floor_sand', 'sand'],
      ['floor_dirt', 'dirt'],
      ['wall_glass', 'glass'],
      ['floor_tile', 'tile'],
      ['floor_tile_dirty', 'tile'],
      ['wall_plaster', 'plaster'],
      ['wall_rock', 'rock'],
      ['floor_snow', 'snow'],
      ['wall_marble', 'tile'],
    ];
    for (const [tex, mat] of want) expect([tex, materialOf(tex)]).toEqual([tex, mat]);
  });

  it('gives every built-in texture a material, few of them unknown', () => {
    const neutral = BUILTIN_TEXTURES.filter((t) => materialOf(t.id) === 'neutral').map((t) => t.id);
    for (const t of BUILTIN_TEXTURES) expect(MATERIALS[materialOf(t.id)]).toBeTruthy();
    expect(neutral.length / BUILTIN_TEXTURES.length).toBeLessThan(0.08);
  });

  it("reads the creator's own textures by name, and a map's override wins", () => {
    expect(materialOf('tex_abc', undefined, { tex_abc: 'Rusty steel plate' })).toBe('metal');
    expect(materialOf('tex_abc', undefined, { tex_abc: 'Old oak planks' })).toBe('wood');
    expect(materialOf('tex_abc', undefined, { tex_abc: 'my picture' })).toBe('neutral');
    expect(materialOf('wall_concrete', { wall_concrete: 'carpet' })).toBe('carpet');
    expect(materialOf(null)).toBe('neutral');
    expect(materialOf('no_such_texture')).toBe('neutral');
  });

  it('picks footsteps by the floor', () => {
    expect(stepSurfaceOf('floor_metal')).toBe('metal');
    expect(stepSurfaceOf('floor_grate')).toBe('grate');
    expect(stepSurfaceOf('floor_wood')).toBe('wood');
    expect(stepSurfaceOf('floor_carpet')).toBe('carpet');
    expect(stepSurfaceOf('floor_grass')).toBe('grass');
    expect(stepSurfaceOf('floor_tile')).toBe('tile');
    expect(stepSurfaceOf('floor_concrete')).toBe('concrete');
    expect(stepSurfaceOf('floor_snow')).toBe('snow');
    expect(stepSurfaceOf('mine', undefined, { mine: 'sandy beach' })).toBe('sand');
  });

  it('reflects more off concrete than carpet, and lets more through wood than concrete', () => {
    expect(MATERIALS.concrete.absorb).toBeLessThan(MATERIALS.carpet.absorb);
    expect(MATERIALS.metal.hf).toBeLessThan(MATERIALS.wood.hf);
    expect(MATERIALS.wood.tl).toBeLessThan(MATERIALS.concrete.tl);
  });
});

describe('kinds of sound', () => {
  const catalog = {
    weaponGroup: (id: string) => WEAPON_SOUNDS.find((w) => w.id === id)?.group ?? null,
    presetGroup: (id: string) => SOUND_PRESETS.find((p) => p.id === id)?.group ?? null,
  };
  it('puts every weapon and sound in a kind', () => {
    expect(soundCategory('pistol')).toBe('gunshot');
    expect(soundCategory('sniper')).toBe('gunshot');
    expect(soundCategory('rocket')).toBe('heavy');
    expect(soundCategory('explosion')).toBe('explosion');
    expect(soundCategory('plasma')).toBe('energy');
    expect(soundCategory('longbow')).toBe('bow');
    expect(soundCategory('knife')).toBe('melee');
    expect(soundCategory('zombie_attack')).toBe('voice');
    expect(soundCategory('pickup')).toBe('ui');
    expect(soundCategory('step-metal', catalog)).toBe('footstep');
    expect(soundCategory('glass-break', catalog)).toBe('impact');
    expect(soundCategory('door-slam', catalog)).toBe('door');
    expect(soundCategory('shell-eject', catalog)).toBe('casing');
    const kinds = new Set(WEAPON_SOUNDS.map((w) => soundCategory(w.id, catalog)));
    for (const k of ['gunshot', 'heavy', 'energy', 'bow', 'melee']) expect(kinds).toContain(k);
    for (const p of SOUND_PRESETS) expect(CATEGORY[soundCategory(p.id, catalog)]).toBeTruthy();
  });
  it('keeps pickups dry and gives explosions the most reverb', () => {
    expect(CATEGORY.ui.reverb).toBe(0);
    expect(CATEGORY.explosion.reverb).toBeGreaterThan(CATEGORY.gunshot.reverb);
    expect(CATEGORY.footstep.reverb).toBeLessThan(CATEGORY.gunshot.reverb);
  });
});

describe('the room around the player', () => {
  it('scenario 1: a small concrete room: short, dense, early reflections', () => {
    const m = map(rooms(20, [[2, 2, 5, 5, CONCRETE]]));
    const r = at(m, 4.5, 4.5);
    expect(r.type).toBe('small-room');
    expect(r.outdoor).toBe(false);
    expect(r.material).toBe('concrete');
    expect(r.early.length).toBeGreaterThanOrEqual(4);
    expect(r.early[0].delay).toBeLessThan(0.02);
    expect(r.rt60).toBeGreaterThan(0.3);
    expect(r.rt60).toBeLessThan(1.6);
    expect(r.wetDb).toBeGreaterThan(-12);
  });

  it('scenario 2: a narrow corridor: a corridor, with a delayed echo along it', () => {
    const m = map(rooms(64, [[2, 10, 40, 4, CONCRETE]]));
    const r = at(m, 6.5, 11.5);
    expect(['corridor', 'long-hallway']).toContain(r.type);
    expect(r.echoes.length).toBeGreaterThan(0);
    // The far end, about 35 cells away: an echo well after the sound.
    expect(Math.max(...r.echoes.map((e) => e.delay))).toBeGreaterThan(0.25);
  });

  it('scenario 3: a large warehouse decays much longer than a small room', () => {
    const big = at(map(rooms(64, [[2, 2, 34, 30, CONCRETE, 32]])), 18.5, 16.5);
    const small = at(map(rooms(20, [[2, 2, 5, 5, CONCRETE]])), 4.5, 4.5);
    expect(['warehouse', 'hangar']).toContain(big.type);
    expect(big.rt60).toBeGreaterThan(small.rt60 * 1.8);
    expect(big.preDelay).toBeGreaterThan(small.preDelay);
    expect(big.volume).toBeGreaterThan(5000);
  });

  it('scenario 4: outdoors: open air, very little reverb, no ceiling reflection', () => {
    const r = at(map(rooms(80, [[1, 1, 78, 78, OUTSIDE]])), 40.5, 40.5);
    expect(r.outdoor).toBe(true);
    expect(r.type).toBe('outdoor');
    expect(r.wetDb).toBeLessThan(-20);
    expect(r.ceiling).toBeNull();
    const court = at(map(rooms(30, [[2, 2, 12, 12, OUTSIDE]])), 7.5, 7.5);
    expect(court.type).toBe('courtyard');
    expect(court.wetDb).toBeGreaterThan(r.wetDb);
  });

  it('scenarios 5 and 6: a metal room rings brighter and longer than a wooden one', () => {
    const metal = at(map(rooms(30, [[2, 2, 10, 10, METAL]])), 6.5, 6.5);
    const wood = at(map(rooms(30, [[2, 2, 10, 10, WOOD]])), 6.5, 6.5);
    expect(metal.hfRatio).toBeGreaterThan(wood.hfRatio);
    expect(metal.rt60).toBeGreaterThan(wood.rt60);
    // Near the wall: the first reflection comes sooner, from that side.
    const m = map(rooms(30, [[2, 2, 10, 10, METAL]]));
    const nearWall = at(m, 3.5, 6.5);
    const middle = at(m, 6.5, 6.5);
    const wallTap = (r: typeof middle) => Math.min(...r.early.filter((t) => t.az !== null).map((t) => t.delay));
    expect(wallTap(nearWall)).toBeLessThan(wallTap(middle));
    expect(nearWall.early.find((t) => t.delay === wallTap(nearWall))!.az).toBeCloseTo(Math.PI, 5);
  });

  it('tells a metal container, a stairwell, a tunnel and a basement', () => {
    expect(at(map(rooms(20, [[2, 2, 4, 5, METAL]])), 3.5, 4.5).type).toBe('container');
    expect(at(map(rooms(20, [[2, 2, 5, 5, CONCRETE, 40]])), 4.5, 4.5).type).toBe('stairwell');
    const under = rooms(64, [[2, 10, 40, 4, { wall: 'wall_rock', floor: 'floor_rock', ceiling: 'wall_rock' }]]);
    const dug = editFloor(under, under.floors[0].id, (f) => ({
      ...f,
      cells: f.cells.map((c) => (c.kind === 'floor' ? { ...c, floorHeight: -16, ceilingHeight: -8 } : c)),
    }));
    expect(at(map(dug), 6.5, 11.5, -16).type).toBe('tunnel');
    const cellar = editFloor(rooms(30, [[2, 2, 9, 9, CONCRETE]]), '', (f) => f);
    const low = {
      ...cellar,
      floors: cellar.floors.map((f) => ({ ...f, cells: f.cells.map((c) => (c.kind === 'floor' ? { ...c, floorHeight: -12, ceilingHeight: -4 } : c)) })),
    };
    expect(at(map(low), 6.5, 6.5, -12).type).toBe('basement');
  });

  it("follows the map's manual room type and percentages", () => {
    const l = rooms(20, [[2, 2, 5, 5, CONCRETE]]);
    const auto = at(map(l), 4.5, 4.5);
    const hangar = at(map(l, { room: 'hangar' }), 4.5, 4.5);
    expect(hangar.type).toBe('hangar');
    expect(hangar.rt60).toBeGreaterThan(auto.rt60);
    const dry = applyOverrides(auto, { absorption: 300, reflections: 0 });
    expect(dry.rt60).toBeLessThan(auto.rt60);
    expect(dry.early).toEqual([]);
    expect(applyOverrides(auto, { decay: 200 }).rt60).toBeCloseTo(auto.rt60 * 2, 5);
  });

  it('has a typical place of every kind (the editor previews)', () => {
    for (const t of Object.keys(ROOM_PRESETS) as RoomType[]) {
      const r = presetRoom(t);
      expect(r.type).toBe(t);
      expect(r.rt60).toBe(ROOM_PRESETS[t].rt60);
    }
    expect(presetRoom('corridor').echoes.length).toBeGreaterThan(0);
    expect(presetRoom('small-room').early.length).toBeGreaterThanOrEqual(4);
    expect(presetRoom('outdoor').early.length).toBeLessThanOrEqual(1);
    expect(presetRoom('outdoor').ceiling).toBeNull();
  });

  it('caches the room per cell', () => {
    const m = map(rooms(20, [[2, 2, 8, 8, CONCRETE]]));
    at(m, 4.5, 4.5);
    at(m, 4.6, 4.4);
    expect(m.probes).toBe(1);
    at(m, 5.5, 4.5);
    expect(m.probes).toBe(2);
  });
});

describe('hearing through walls, doors and floors', () => {
  /** Two rooms side by side sharing the wall at x = 12; a doorway at (12, 6) when asked; listener in A, source in B. */
  function twoRooms(doorway: 'none' | 'open' | 'door'): Level {
    let l = rooms(30, [
      [2, 2, 11, 10, CONCRETE],
      [12, 2, 11, 10, CONCRETE],
    ]);
    if (doorway !== 'none')
      l = setCell(l, 0, 12, 6, (c) => ({
        ...c,
        kind: 'floor',
        floor: 'floor_concrete',
        ceiling: 'ceil_concrete',
        floorHeight: 0,
        ceilingHeight: 8,
        door: doorway === 'door' ? { key: null, texture: 'door_wood' } : null,
      }));
    return l;
  }
  const lis = { x: 7.5, y: 6.5, z: 5.5, feet: 0 };
  const src = { x: 17.5, y: 6.5, z: 3 };

  it('scenario 7: through an open doorway it is clearer than through a wall, from the doorway', () => {
    const wall = map(twoRooms('none')).hear(src, lis, law(24));
    const door = map(twoRooms('open')).hear({ x: 17.5, y: 9.5, z: 3 }, lis, law(24));
    expect(wall.via).toBe('wall');
    expect(wall.occlusion).toBeGreaterThan(0.5);
    expect(wall.lowpass).toBeLessThan(3000);
    // Never silent: muffled, but there.
    expect(wall.vol).toBeGreaterThan(0);
    expect(door.via).toBe('opening');
    expect(door.vol).toBeGreaterThan(wall.vol * 1.5);
    expect(door.lowpass).toBeGreaterThan(wall.lowpass);
    // It seems to come from the doorway's side.
    expect(door.from.x).toBeGreaterThan(9);
  });

  it('scenario 8: a closed door between them muffles it, open it is clear', () => {
    const l = twoRooms('door');
    const closed = map(l, undefined, [{ column: 6 * 30 + 12, bottom: 0, top: 8 }]).hear(src, lis, law(24));
    const open = map(l, undefined, []).hear(src, lis, law(24));
    expect(open.occlusion).toBe(0);
    expect(closed.occlusion).toBeGreaterThan(0.3);
    expect(closed.vol).toBeLessThan(open.vol);
    expect(closed.vol).toBeGreaterThan(open.vol * 0.05);
    expect(closed.lowpass).toBeLessThan(open.lowpass);
  });

  it('scenario 9: another floor is muffled through the floor, clearer down a stairwell opening', () => {
    let l = rooms(30, [[2, 2, 12, 12, CONCRETE]]);
    const added = addFloor(l, 'top');
    l = editFloor(added.level, added.floor!.id, (f) => createRoom(f, { x: 2, y: 2, w: 12, h: 12 }, CONCRETE));
    const below = { x: 5.5, y: 5.5, z: 5.5, feet: 0 };
    const above = { x: 5.5, y: 6.5, z: 13 };
    const slab = map(l).hear(above, below, law(24));
    expect(slab.via).toBe('floor');
    expect(slab.occlusion).toBeGreaterThan(0.5);
    // A hole in the upper floor (a stairwell) near them.
    let holed = l;
    for (const [x, y] of [
      [8, 8],
      [9, 8],
      [8, 9],
      [9, 9],
    ])
      holed = setCell(holed, 1, x, y, (c) => ({ ...c, floor: OPEN }));
    const hole = map(holed).hear({ x: 8.5, y: 10.5, z: 13 }, below, law(24));
    const solid = map(l).hear({ x: 8.5, y: 10.5, z: 13 }, below, law(24));
    expect(hole.vol).toBeGreaterThan(solid.vol);
  });

  it('runs the path search once per listener cell and door state', () => {
    const m = map(twoRooms('none'));
    for (let i = 0; i < 20; i++) m.hear({ x: 14.5 + (i % 5), y: 4.5 + (i % 3), z: 3 }, lis, law(24));
    expect(m.searches).toBe(1);
    m.hear(src, { ...lis, x: 5.5 }, law(24));
    expect(m.searches).toBe(2);
  });

  it('gives a sound in the same room reflections after it, from the walls', () => {
    const m = map(rooms(30, [[2, 2, 12, 10, CONCRETE]]));
    const room = at(m, 4.5, 6.5);
    const taps = sourceTaps(room, { x: 10.5, y: 6.5, z: 3 }, { x: 4.5, y: 6.5, z: 5.5 });
    expect(taps.length).toBeGreaterThan(0);
    for (const t of taps) {
      expect(t.delay).toBeGreaterThan(0);
      expect(t.gain).toBeLessThan(1);
    }
  });

  it('hears nothing beyond its range, and an unoccluded sound as the old distance law', () => {
    const m = map(rooms(60, [[2, 2, 50, 10, CONCRETE]]));
    const near = m.hear({ x: 12.5, y: 6.5, z: 3 }, { x: 5.5, y: 6.5, z: 5.5, feet: 0 }, law(24));
    expect(near.occlusion).toBe(0);
    expect(near.vol).toBeCloseTo(law(24)(near.dist), 6);
    expect(m.hear({ x: 45.5, y: 6.5, z: 3 }, { x: 5.5, y: 6.5, z: 5.5, feet: 0 }, law(24)).vol).toBe(0);
  });
});
