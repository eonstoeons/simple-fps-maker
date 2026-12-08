import { describe, expect, it } from 'vitest';
import { textureExists } from '../assets/builtin';
import { createLevel } from './defaults';
import { cellAt, cellIndex, createCorridor, createRoom, paintCells, placeDoor, placeThing, setHeights, updateCells } from './ops';
import { ROOM_PRESETS, getRoomPreset, solidRadius } from './presets';
import { replaceTextures, restyleRooms, roomArea, roomCells, searchTextures, selectionCells, SURFACE_DEFAULTS, textureSurfaces } from './surfaces';
import { OPEN, SKY, type Floor, type Level } from './types';
import { validateLevel } from './validate';

const LOOK = { wall: 'wall_concrete', floor: 'floor_concrete', ceiling: 'ceil_panels' };

/** Two rooms side by side joined by a door at (10, 4), and a third room on its own. */
function rooms(): Floor {
  let f = createLevel('Test', 32, 24).floors[0];
  f = createRoom(f, { x: 2, y: 2, w: 9, h: 6 }, LOOK);
  f = createRoom(f, { x: 10, y: 2, w: 8, h: 6 }, LOOK);
  f = placeDoor(f, { x: 10, y: 4 }, { texture: 'door_metal', key: null }) as Floor;
  f = createRoom(f, { x: 2, y: 12, w: 6, h: 6 }, LOOK);
  return f;
}

/** Two rooms (inside x 3..10 and 21..28, y 3..8) joined by a corridor `width` wide at row `y`, as sfm.connect cuts it; start in the first, exit in the second. */
function joined(y = 5, width = 1): { level: Level; f: Floor } {
  const level = createLevel('Test', 40, 16);
  let f: Floor = { ...level.floors[0], things: [] };
  f = createRoom(f, { x: 2, y: 2, w: 10, h: 8 }, LOOK);
  f = createRoom(f, { x: 20, y: 2, w: 10, h: 8 }, LOOK);
  f = createCorridor(f, { x: 10, y }, { x: 21, y }, { ...LOOK, width, bend: 'horizontal-first' });
  f = { ...f, things: [{ id: 'start', type: 'player_start', x: 4.5, y: 4.5, angle: 0, props: {} }] };
  f = placeThing(f, 'exit', { x: 27, y: 7 });
  return { level, f };
}
const at = (f: Floor, ...cells: [number, number][]) => cells.map(([x, y]) => cellIndex(f, x, y));

describe('texture search', () => {
  it('finds textures by words, surface, category and pack, from the library data only', () => {
    const cracked = searchTextures({ surface: 'floor', search: 'cracked concrete' }).map((t) => t.id);
    expect(cracked).toContain('floor_concrete_cracked');
    expect(searchTextures({ surface: 'floor', search: 'cracked concrete' }).every((t) => t.category === 'floor')).toBe(true);
    expect(searchTextures({ category: 'ceiling' }).every((t) => t.category === 'ceiling')).toBe(true);
    expect(searchTextures({ pack: 'medieval', surface: 'ceiling' }).every((t) => t.packs?.includes('medieval') && t.category === 'ceiling')).toBe(true);
    expect(searchTextures({ search: 'no such words anywhere' })).toEqual([]);
    expect(searchTextures().length).toBeGreaterThan(400);
  });

  it('puts the best match first, so the guide’s searches find what the owner asked for', () => {
    const first = (surface: 'floor' | 'ceiling' | 'wall', search: string) => searchTextures({ surface, search })[0]?.id;
    expect(first('floor', 'cracked concrete')).toBe('floor_concrete_cracked');
    expect(first('ceiling', 'stained suspended')).toBe('ceil_panels');
    expect(first('ceiling', 'suspended')).toBe('ceil_panels'); // stained tiles, not the bare grid with tiles missing
    expect(first('floor', 'sterile white epoxy')).toBe('floor_epoxy_white');
    expect(first('ceiling', 'illuminated modular')).toBe('ceil_light_panel');
    expect(first('ceiling', 'light panel')).toBe('ceil_light_panel'); // the words together in its name
    expect(first('floor', 'damaged damp concrete')).toBe('floor_concrete_damp');
    expect(first('ceiling', 'exposed concrete')).toBe('ceil_concrete');
    expect(first('wall', 'cracked concrete')).toBe('wall_concrete_cracked');
    expect(first('floor', 'stone dungeon')).toBe('floor_dungeon');
    expect(first('ceiling', 'vaulted stone')).toBe('ceil_vault');
    expect(first('floor', 'metal grating')).toBe('floor_grate');
    expect(searchTextures({ surface: 'ceiling', search: 'industrial steel' })[0].tags).toContain('steel');
    // Every word must match, unless any will do: then the most words first.
    expect(searchTextures({ surface: 'ceiling', search: 'exposed marble' })).toEqual([]);
    const any = searchTextures({ surface: 'ceiling', search: 'exposed concrete marble', match: 'any' });
    expect(any[0].id).toBe('ceil_concrete');
    expect(any.length).toBeGreaterThan(5);
  });

  it('says which surfaces a texture suits, as the editor offers them', () => {
    expect(textureSurfaces('wall_concrete')).toEqual(['wall', 'step']);
    expect(textureSurfaces('floor_concrete')).toEqual(['floor']);
    expect(textureSurfaces('ceil_panels')).toEqual(['ceiling']);
    expect(textureSurfaces('door_metal')).toEqual(['wall', 'door']);
    expect(textureSurfaces('no_such_texture')).toEqual([]);
  });
});

describe('rooms', () => {
  it('a cell names the open floor round it up to doors; a rectangle names exactly its cells', () => {
    const f = rooms();
    const a = roomCells(f, { x: 4, y: 4 })!;
    expect(a.area).toHaveLength(7 * 4);
    expect(a.area).not.toContain(cellIndex(f, 10, 4)); // the door
    expect(a.walls).toContain(cellIndex(f, 2, 2)); // a corner
    expect(a.rect).toEqual({ x: 2, y: 2, w: 9, h: 6 });
    const r = roomCells(f, { x: 2, y: 12, w: 6, h: 6 })!;
    expect(r.area).toHaveLength(16);
    expect(r.walls).toHaveLength(20);
    expect(roomCells(f, { x: 2, y: 2 })).toBeNull(); // a wall
    expect(roomCells(f, { x: 10, y: 4 })).toBeNull(); // the door
    expect(roomCells(f, { x: 25, y: 20 })).toBeNull(); // empty space
    expect(roomCells(f, { x: 40, y: 40, w: 3, h: 3 })).toBeNull();
  });

  it('selected cells are a room: their open floor and the walls touching it', () => {
    const f = rooms();
    const sel = selectionCells(f, [cellIndex(f, 4, 4), cellIndex(f, 5, 4)])!;
    expect(sel.area).toHaveLength(2);
    expect(sel.walls).toEqual([]);
    const edge = selectionCells(f, [cellIndex(f, 3, 3)])!;
    expect(edge.walls).toHaveLength(5);
    expect(selectionCells(f, [cellIndex(f, 25, 20)])).toBeNull();
  });
});

describe('what a room is (roomArea, shared by the editor and the API)', () => {
  it('a room ends at a corridor or an opening one or two cells wide; three wide joins the two sides', () => {
    for (const width of [1, 2]) {
      const { f } = joined(5, width);
      const one = roomArea(f, { x: 4, y: 4 });
      expect(one.length, `corridor ${width} wide`).toBe(48); // 8 × 6 inside, no corridor cell
      expect(one).not.toContain(cellIndex(f, 11, 5));
      expect(roomArea(f, { x: 25, y: 4 }).length).toBe(48);
      const passage = roomArea(f, { x: 15, y: 5 });
      expect(passage).toContain(cellIndex(f, 11, 5));
      expect(passage.some((i) => one.includes(i))).toBe(false);
    }
    const wide = joined(5, 3).f;
    expect(roomArea(wide, { x: 4, y: 4 })).toContain(cellIndex(wide, 25, 4));
  });

  it('pillars, stairs, water, holes and a raised centre stay inside the room; doors and walls bound it', () => {
    let f = createRoom(createLevel('Test', 32, 24).floors[0], { x: 2, y: 2, w: 13, h: 11 }, LOOK);
    f = updateCells(f, at(f, [4, 5]), (c) => ({ ...c, kind: 'wall' })); // a pillar one cell from the wall
    f = setHeights(f, at(f, [8, 7], [9, 7], [8, 8], [9, 8]), { floorHeight: 2 });
    f = setHeights(f, at(f, [5, 10], [6, 10], [7, 10]), { floorHeight: 1 });
    f = updateCells(f, at(f, [11, 9]), (c) => ({ ...c, water: { depth: 'shallow', color: 'clear' } as never }));
    f = paintCells(f, [{ x: 12, y: 4 }], { mode: 'floor', texture: OPEN, ceiling: 'ceil_panels' });
    const area = roomArea(f, { x: 8, y: 8 });
    expect(area.length).toBe(11 * 9 - 1);
    for (const i of at(f, [3, 5], [8, 7], [5, 10], [11, 9], [12, 4])) expect(area).toContain(i);
    f = placeDoor(f, { x: 14, y: 6 }, { texture: 'door_metal', key: null }) as Floor;
    expect(roomArea(f, { x: 14, y: 6 })).toEqual(at(f, [14, 6]));
    expect(roomArea(f, { x: 2, y: 2 })).toEqual([]);
  });

  it('a small room or a passage with nothing three cells across is one area, as far as it goes', () => {
    const f = createRoom(createLevel('Test', 32, 24).floors[0], { x: 2, y: 2, w: 4, h: 6 }, LOOK);
    expect(roomArea(f, { x: 3, y: 3 }).length).toBe(8);
  });
});

describe('restyling rooms', () => {
  it('gives several rooms a style: floor, ceiling, walls and light; doors, holes and objects stay', () => {
    let f = rooms();
    f = paintCells(f, [{ x: 5, y: 5 }], { mode: 'floor', texture: OPEN, ceiling: 'ceil_panels' });
    const p = getRoomPreset('abandoned_hospital')!;
    const list = [roomCells(f, { x: 4, y: 4 })!, roomCells(f, { x: 12, y: 4 })!];
    const r = restyleRooms(f, list, { wall: p.wall, floor: p.floor, ceiling: p.ceiling, light: p.light, lightFx: p.lightFx ?? null });
    const at = (x: number, y: number) => cellAt(r.floor, x, y)!;
    expect([at(4, 4).floor, at(4, 4).ceiling, at(4, 4).light, at(4, 4).lightFx]).toEqual([p.floor, p.ceiling, p.light, p.lightFx]);
    expect([at(12, 4).floor, at(2, 2).wall, at(17, 7).wall]).toEqual([p.floor, p.wall, p.wall]);
    expect(at(4, 4).wall).toBe(p.wall); // the face a step or raised floor would show
    expect(at(5, 5).floor).toBe(OPEN);
    expect(at(10, 4).door?.texture).toBe('door_metal');
    expect(at(4, 14).floor).toBe('floor_concrete'); // the third room is not named
    expect(r.cells).toBe(7 * 4 + 6 * 4);
    expect(r.furniture).toBe(0);
    expect(r.floor.things).toEqual(f.things);
    // The same again changes nothing.
    const again = restyleRooms(r.floor, [roomCells(r.floor, { x: 4, y: 4 })!], { wall: p.wall, floor: p.floor, ceiling: p.ceiling });
    expect([again.cells, again.walls]).toEqual([0, 0]);
    expect(again.floor).toBe(r.floor);
  });

  it('adds the style’s furniture only when asked, and only inside the room', () => {
    const f = rooms();
    const room = roomCells(f, { x: 2, y: 12, w: 6, h: 6 })!;
    const r = restyleRooms(f, [room], { floor: 'floor_lab' }, 'lab');
    expect(r.furniture).toBeGreaterThan(0);
    const inside = new Set(room.area);
    expect(r.floor.things.every((t) => inside.has(Math.floor(t.y) * f.width + Math.floor(t.x)))).toBe(true);
    expect(restyleRooms(f, [room], {}).floor).toBe(f);
  });

  it('furniture keeps off holes, steps, water, lifts and the player start', () => {
    let f = rooms();
    // The third room: inside x 3..6, y 13..16. Its four corners are where furniture goes first.
    f = paintCells(f, [{ x: 3, y: 13 }], { mode: 'floor', texture: OPEN, ceiling: 'ceil_panels' });
    f = setHeights(f, [cellIndex(f, 6, 16)], { floorHeight: 2 });
    f = { ...f, things: [...f.things, { id: 'start', type: 'player_start', x: 6.5, y: 13.5, angle: 0, props: {} }] };
    f = updateCells(f, [cellIndex(f, 3, 16)], (c) => ({ ...c, water: { depth: 'shallow', color: 'clear' } as never }));
    f = updateCells(f, [cellIndex(f, 4, 14)], (c) => ({ ...c, lift: { to: 8 } as never }));
    const room = roomCells(f, { x: 4, y: 15 })!;
    const r = restyleRooms(f, [room], {}, 'lab');
    const added = r.floor.things.filter((t) => !f.things.includes(t)).map((t) => `${Math.floor(t.x)},${Math.floor(t.y)}`);
    expect(added.length).toBe(r.furniture);
    for (const cell of ['3,13', '6,16', '5,16', '6,15', '6,13', '3,16', '4,14']) expect(added).not.toContain(cell);
  });

  it('furniture never stands in a corridor or blocks the way to the exit, in every room style', () => {
    for (const y of [3, 5, 8]) {
      const { level, f } = joined(y);
      const corridor = new Set(roomArea(f, { x: 15, y }));
      for (const style of ROOM_PRESETS) {
        const r = restyleRooms(f, [roomCells(f, { x: 4, y: 4 })!], LOOK, style.id);
        const solid = r.floor.things.filter((t) => solidRadius(t) > 0);
        expect(
          solid.filter((t) => corridor.has(Math.floor(t.y) * f.width + Math.floor(t.x))),
          `${style.id}, corridor at row ${y}`,
        ).toEqual([]);
        const problems = validateLevel({ ...level, floors: [r.floor] }, textureExists).map((p) => p.id.split(':')[0]);
        expect(
          problems.filter((p) => p.startsWith('exit') || p === 'unreachable'),
          `${style.id}, corridor at row ${y}`,
        ).toEqual([]);
      }
    }
  });

  it('the checker names solid objects that cut off the exit', () => {
    const { level, f } = joined();
    const blocked = placeThing(f, 'decoration', { x: 15, y: 5 }, 0, 'tank', { art: 'deco_barrel', solid: true });
    const problems = validateLevel({ ...level, floors: [blocked] }, textureExists);
    const p = problems.find((x) => x.id.startsWith('exit-blocked'));
    expect(p?.message).toMatch(/Solid objects stand in the way: the player cannot get past the .* at \(15, 5\) to any exit\./);
    expect(p?.cells).toEqual([cellIndex(f, 15, 5)]);
    expect(validateLevel({ ...level, floors: [f] }, textureExists).some((x) => x.id.startsWith('exit-blocked'))).toBe(false);
  });

  it('a floor that hurts keeps its look on a restyle or reset; replacing its picture takes the hurt with it', () => {
    let f = rooms();
    f = updateCells(f, at(f, [4, 4], [5, 4]), (c) => ({ ...c, hazard: 'lava', floor: 'floor_lava' }));
    f = updateCells(f, at(f, [6, 4]), (c) => ({ ...c, floor: 'floor_acid' })); // hurts by its picture alone
    const room = roomCells(f, { x: 4, y: 4 })!;
    for (const look of [{ ...LOOK, floor: 'floor_lab' }, { floor: SURFACE_DEFAULTS.floor }]) {
      const out = restyleRooms(f, [room], look).floor;
      expect([cellAt(out, 4, 4)!.floor, cellAt(out, 6, 4)!.floor, cellAt(out, 7, 4)!.floor]).toEqual(['floor_lava', 'floor_acid', look.floor]);
    }
    const swapped = replaceTextures(f, 'floor_lava', 'floor_concrete', textureExists).floor;
    expect([cellAt(swapped, 4, 4)!.floor, cellAt(swapped, 4, 4)!.hazard]).toEqual(['floor_concrete', undefined]);
    const acid = replaceTextures(f, 'floor_lava', 'floor_acid', textureExists).floor;
    expect([cellAt(acid, 4, 4)!.floor, cellAt(acid, 4, 4)!.hazard]).toEqual(['floor_acid', undefined]);
    // A floor that hurts without looking like it is pointed out.
    const hidden = updateCells(f, at(f, [8, 6]), (c) => ({ ...c, hazard: 'acid' }));
    const level = createLevel('Test', 32, 24);
    expect(validateLevel({ ...level, floors: [hidden] }, textureExists).find((p) => p.id.startsWith('hidden-hazard'))).toMatchObject({
      message: '1 floor cell hurts (lava, acid or slime) but looks like ordinary floor.',
      cells: at(f, [8, 6]),
    });
    expect(validateLevel({ ...level, floors: [f] }, textureExists).some((p) => p.id.startsWith('hidden-hazard'))).toBe(false);
  });

  it('a reset puts the default textures back', () => {
    let f = rooms();
    f = restyleRooms(f, [roomCells(f, { x: 4, y: 4 })!], { wall: 'wall_mold', floor: 'floor_tile_cracked', ceiling: 'ceil_grid_exposed' }).floor;
    const back = restyleRooms(f, [roomCells(f, { x: 4, y: 4 })!], {
      wall: SURFACE_DEFAULTS.wall,
      floor: SURFACE_DEFAULTS.floor,
      ceiling: SURFACE_DEFAULTS.ceiling,
    });
    expect(back.floor.cells).toEqual(rooms().cells.map((c, i) => (i === cellIndex(f, 10, 4) ? back.floor.cells[i] : c)));
  });
});

describe('replacing textures', () => {
  it('one surface or all of them, and only in the cells given', () => {
    const f = rooms();
    const floorOnly = replaceTextures(f, 'floor_concrete', 'floor_grate', textureExists, { surfaces: ['floor'] });
    // Every floor: the three rooms and the doorway's.
    expect(floorOnly.counts).toEqual({ wall: 0, floor: 7 * 4 + 6 * 4 + 16 + 1, ceiling: 0, step: 0, door: 0 });
    const all = replaceTextures(f, 'wall_concrete', 'wall_brick', textureExists);
    // Wall blocks; every floor cell takes the new face texture too, but on a flat floor no face shows, so no step use is counted.
    expect(all.counts.wall).toBe(f.cells.filter((c) => c.kind === 'wall' && c.wall === 'wall_concrete').length);
    expect(all.counts.step).toBe(0);
    expect(all.floor.cells.filter((c) => c.kind === 'floor' && c.wall === 'wall_concrete')).toEqual([]);
    // A raised floor shows its face, with its own texture (not the floor beside it's, FXB-7): one use, a cell.
    const raised = replaceTextures(setHeights(f, at(f, [4, 4]), { floorHeight: 2 }), 'wall_concrete', 'wall_brick', textureExists);
    expect(raised.counts.step).toBe(1);
    const some = replaceTextures(f, 'floor_concrete', 'floor_grate', textureExists, { cells: roomCells(f, { x: 4, y: 14 })!.area });
    expect(some.counts.floor).toBe(16);
    expect(cellAt(some.floor, 4, 4)!.floor).toBe('floor_concrete');
    expect(replaceTextures(f, 'floor_nope', 'floor_grate', textureExists).floor).toBe(f);
  });

  it('broken references: every texture that does not exist, with the default of each surface', () => {
    let f = rooms();
    f = paintCells(f, [{ x: 4, y: 4 }], { mode: 'floor', texture: 'floor_gone', ceiling: 'ceil_panels' });
    f = paintCells(f, [{ x: 4, y: 4 }], { mode: 'ceiling', texture: 'ceil_gone' });
    f = paintCells(f, [{ x: 2, y: 3 }], { mode: 'wall', texture: 'wall_gone' });
    f = { ...f, cells: f.cells.map((c, i) => (i === cellIndex(f, 10, 4) ? { ...c, door: { ...c.door!, texture: 'door_gone' } } : c)) };
    const r = replaceTextures(f, null, (s) => SURFACE_DEFAULTS[s], textureExists);
    expect(r.counts).toEqual({ wall: 1, floor: 1, ceiling: 1, step: 0, door: 1 });
    expect([cellAt(r.floor, 4, 4)!.floor, cellAt(r.floor, 4, 4)!.ceiling, cellAt(r.floor, 2, 3)!.wall, cellAt(r.floor, 10, 4)!.door!.texture]).toEqual([
      'floor_concrete',
      'ceil_panels',
      'wall_concrete',
      'door_metal',
    ]);
    expect(replaceTextures(r.floor, null, 'wall_brick', textureExists).counts).toEqual({ wall: 0, floor: 0, ceiling: 0, step: 0, door: 0 });
    // A sky and a hole in the floor are not missing textures; a wall of 'open' or 'sky' is.
    const open = paintCells(r.floor, [{ x: 5, y: 5 }], { mode: 'floor', texture: OPEN, ceiling: SKY });
    expect(replaceTextures(open, null, (s) => SURFACE_DEFAULTS[s], textureExists).floor).toBe(open);
    const holes = paintCells(paintCells(open, [{ x: 2, y: 4 }], { mode: 'wall', texture: OPEN }), [{ x: 2, y: 5 }], { mode: 'wall', texture: SKY });
    const fixed = replaceTextures(holes, null, (s) => SURFACE_DEFAULTS[s], textureExists);
    expect(fixed.counts).toEqual({ wall: 2, floor: 0, ceiling: 0, step: 0, door: 0 });
    expect([cellAt(fixed.floor, 2, 4)!.wall, cellAt(fixed.floor, 2, 5)!.wall, cellAt(fixed.floor, 5, 5)!.floor]).toEqual([
      'wall_concrete',
      'wall_concrete',
      OPEN,
    ]);
  });
});
