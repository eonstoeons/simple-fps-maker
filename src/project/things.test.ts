import { describe, expect, it } from 'vitest';
import { createLevel } from './defaults';
import { editFloor, setMapPlayerStart } from './maps';
import { normalizeProject } from './normalize';
import { createRoom, paintCells, placeThing } from './ops';
import { createProjectFromTemplate } from './templates';
import { PLACEABLE, THINGS, WEAPON_IDS, isThingType, thingInfo } from './things';
import { OPEN, type Floor, type Level } from './types';
import { validateLevel } from './validate';

const tex = { wall: 'wall_concrete', floor: 'floor_concrete', ceiling: 'ceil_panels' };
const on = (l: Level, fn: (f: Floor) => Floor) => editFloor(l, l.floors[0].id, fn);

describe('things catalogue', () => {
  it('has every weapon (classic ones first), nine enemies, the pickups, keys, switches, exit and specials, and twelve power-ups', () => {
    expect(WEAPON_IDS.slice(0, 3)).toEqual(['knife', 'axe', 'pistol']);
    expect(WEAPON_IDS).toHaveLength(28);
    const placed = PLACEABLE.filter((t) => t.tab === 'weapons').map((t) => t.weapon);
    expect(placed.slice(0, 6)).toEqual(['knife', 'pistol', 'shotgun', 'rifle', 'minigun', 'rocket']);
    expect([...placed].sort()).toEqual([...WEAPON_IDS].sort());
    expect(PLACEABLE.filter((t) => t.tab === 'enemies').map((t) => t.enemy)).toEqual([
      'soldier',
      'zombie',
      'demon',
      'skitter',
      'boss',
      'alien',
      'gunner',
      'hound',
      'bloater',
    ]);
    expect(PLACEABLE.filter((t) => t.tab === 'objects').map((t) => t.type)).toEqual([
      'pickup_health',
      'pickup_armor',
      'ammo_bullets',
      'ammo_shells',
      'ammo_rockets',
      'pickup_vial',
      'pickup_medkit',
      'pickup_helmet',
      'pickup_battery',
      'ammo_heavy',
      'ammo_grenades',
      'ammo_cells',
      'ammo_arrows',
      'ammo_bolts',
      'ammo_all',
      'ammo_pack',
      'charger',
      'medic_station',
      'key_red',
      'key_blue',
      'key_yellow',
      'switch',
      'button',
      'exit',
      'checkpoint',
      'barrel',
      'teleporter',
      'teleport_dest',
    ]);
    expect(PLACEABLE.filter((t) => t.tab === 'powerups')).toHaveLength(12);
    for (const t of THINGS) expect(isThingType(t.type)).toBe(true);
    expect(isThingType('enemy_from_the_future')).toBe(false);
    expect(thingInfo('weapon_rocket').sprite).toBe('pickup_rocket');
    expect(thingInfo('switch').wall).toBe(true);
  });
});

describe('placeThing', () => {
  const room = () => on(createLevel('t', 12, 12), (f) => createRoom(f, { x: 0, y: 0, w: 8, h: 8 }, tex)).floors[0];

  it('puts an object in the middle of an open floor cell', () => {
    const f = placeThing(room(), 'weapon_shotgun', { x: 3, y: 4 });
    expect(f.things).toHaveLength(1);
    expect(f.things[0]).toMatchObject({ type: 'weapon_shotgun', x: 3.5, y: 4.5, angle: 0 });
  });

  it('refuses walls, empty space and openings', () => {
    const f = room();
    expect(placeThing(f, 'pickup_health', { x: 0, y: 0 })).toBe(f); // wall
    expect(placeThing(f, 'pickup_health', { x: 10, y: 10 })).toBe(f); // empty
    const hole = paintCells(f, [{ x: 2, y: 2 }], { mode: 'floor', texture: OPEN, ceiling: tex.ceiling });
    expect(placeThing(hole, 'pickup_health', { x: 2, y: 2 })).toBe(hole);
  });

  it('keeps one object per cell: placing again replaces it', () => {
    let f = placeThing(room(), 'pickup_health', { x: 3, y: 3 });
    const id = f.things[0].id;
    expect(placeThing(f, 'pickup_health', { x: 3, y: 3 })).toBe(f);
    f = placeThing(f, 'pickup_armor', { x: 3, y: 3 });
    expect(f.things).toHaveLength(1);
    expect(f.things[0]).toMatchObject({ id, type: 'pickup_armor' });
  });

  it('is removed when a wall is painted over it', () => {
    const f = placeThing(room(), 'pickup_armor', { x: 3, y: 3 });
    expect(paintCells(f, [{ x: 3, y: 3 }], { mode: 'wall', texture: tex.wall }).things).toEqual([]);
  });
});

describe('saving and loading objects', () => {
  it('keeps weapons and pickups, drops unknown kinds, and remembers the jump setting', () => {
    const p = createProjectFromTemplate('Load', 'starter-room');
    const raw = JSON.parse(JSON.stringify(p));
    raw.levels[0].floors[0].things.push(
      { id: 'a', type: 'weapon_minigun', x: 20.5, y: 20.5, angle: 0, props: {} },
      { id: 'b', type: 'pickup_health', x: 21.5, y: 20.5, angle: 0, props: {} },
      { id: 'c', type: 'enemy_from_the_future', x: 22.5, y: 20.5, angle: 0, props: {} },
    );
    let { project } = normalizeProject(raw);
    expect(project.levels[0].floors[0].things.map((t) => t.type).sort()).toEqual(['pickup_health', 'player_start', 'weapon_minigun']);
    expect(project.settings.allowJump).toBe(true);
    raw.settings.allowJump = false;
    ({ project } = normalizeProject(raw));
    expect(project.settings.allowJump).toBe(false);
    delete raw.settings.allowJump; // older saves
    ({ project } = normalizeProject(raw));
    expect(project.settings.allowJump).toBe(true);
  });
});

describe('map checks for objects', () => {
  it('reports an object left in a wall and one the player cannot walk to', () => {
    let l = on(createLevel('t', 20, 12), (f) => createRoom(f, { x: 0, y: 0, w: 6, h: 6 }, tex));
    l = on(l, (f) => createRoom(f, { x: 10, y: 0, w: 6, h: 6 }, tex));
    l = setMapPlayerStart(l, l.floors[0].id, { x: 2, y: 2 });
    l = on(l, (f) => placeThing(f, 'weapon_pistol', { x: 3, y: 3 }));
    l = on(l, (f) => placeThing(f, 'pickup_health', { x: 12, y: 2 }));
    // An object moved into a wall (the Select tool can drag it anywhere).
    l = on(l, (f) => ({ ...f, things: [...f.things, { id: 'w', type: 'pickup_armor', x: 0.5, y: 3.5, angle: 0, props: {} }] }));
    const problems = validateLevel(l, () => true);
    const ids = problems.map((p) => p.id);
    expect(ids).toContain('thing-in-wall:w');
    expect(problems.find((p) => p.id.startsWith('thing-unreachable'))?.message).toMatch(/health pack cannot be reached/);
    expect(problems.some((p) => p.message.includes('pistol'))).toBe(false);
  });
});
