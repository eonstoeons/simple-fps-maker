/**
 * The biggest maps (MAX_MAP_SIZE a side): they are kept when a project is saved and opened again,
 * buildLevel builds out to their far corner, copying a whole floor works, the story can point at
 * their far side, and enemies find their way there.
 */
import { describe, expect, it } from 'vitest';
import { buildLevel } from './build';
import { copyArea, pasteArea } from './clip';
import { createLevel } from './defaults';
import { addFloor, editFloor, maxFloorsFor } from './maps';
import { normalizeProject, serializeProject } from './normalize';
import { createRoom } from './ops';
import { buildSpace, spanAt } from './space';
import { newCutscene, newEvent, normalizeLevelStory } from './story';
import { createProjectFromTemplate } from './templates';
import { MAX_MAP_SIZE, MAX_TOTAL_CELLS, type Level } from './types';
import { FAR, Nav } from '../runtime/nav';

const M = MAX_MAP_SIZE;
const LOOK = { wall: 'wall_concrete', floor: 'floor_concrete', ceiling: 'ceil_panels' };

/** A MAX_MAP_SIZE map with a room at the top left and one at the far corner, joined by a long corridor. */
function bigLevel(): Level {
  const level = createLevel('Big', M, M);
  return editFloor(level, level.floors[0].id, (f) => {
    f = createRoom(f, { x: 1, y: 1, w: 10, h: 10 }, LOOK);
    f = createRoom(f, { x: M - 11, y: M - 11, w: 10, h: 10 }, LOOK);
    // A corridor along row 5 to the far column, then down it (3 wide, walls included).
    f = createRoom(f, { x: 9, y: 4, w: M - 13, h: 3 }, LOOK);
    f = createRoom(f, { x: M - 7, y: 4, w: 3, h: M - 13 }, LOOK);
    return f;
  });
}

// Whole maps of a million cells: give them time on a busy computer.
describe('maps of the biggest size', { timeout: 60_000 }, () => {
  it('is 512 cells a side, and such a map can have 4 floors', () => {
    expect(M).toBe(512);
    expect(maxFloorsFor(M, M)).toBe(4);
    expect(M * M * maxFloorsFor(M, M)).toBeLessThanOrEqual(MAX_TOTAL_CELLS);
  });

  it('is kept as it is when the project is saved and opened again; a bigger one is cut down to it', () => {
    const project = createProjectFromTemplate('Big', 'empty');
    // In place of the template's map (keeping its id, so it stays the start map).
    const level = { ...bigLevel(), id: project.levels[0].id };
    const saved = serializeProject({ ...project, levels: [level] });
    const { project: back, repairs } = normalizeProject(JSON.parse(saved));
    const got = back.levels[0];
    expect(repairs).toEqual([]);
    expect([got.width, got.height]).toEqual([M, M]);
    expect(got.floors[0].cells.length).toBe(M * M);
    // The far corner room is still there.
    expect(got.floors[0].cells[(M - 6) * M + (M - 6)].kind).toBe('floor');
    expect(got.floors[0].cells[(M - 11) * M + (M - 9)].kind).toBe('wall');
    // One cell too wide: not a size the app makes, so it is repaired.
    const raw = JSON.parse(saved);
    raw.levels[0].width = M + 1;
    const fixed = normalizeProject(raw);
    expect(fixed.project.levels[0].width).toBeLessThanOrEqual(M);
    expect(fixed.repairs.join()).toMatch(/invalid size/);
  });

  it('a project made before (a 256 × 256 map with its 16 floors) opens unchanged', () => {
    const project = createProjectFromTemplate('Old', 'empty');
    let level: Level = { ...createLevel('Tall', 256, 256), id: project.levels[0].id };
    for (let i = 1; i < 16; i++) level = addFloor(level, 'top').level;
    expect(level.floors).toHaveLength(16);
    const saved = serializeProject({ ...project, levels: [level] });
    const { project: back, repairs } = normalizeProject(JSON.parse(saved));
    expect(repairs).toEqual([]);
    expect(serializeProject(back)).toBe(saved);
  });

  it('buildLevel builds right out to the far corner, and no wider than the biggest size', () => {
    const { level, notes } = buildLevel({
      width: M,
      height: M,
      rooms: [
        { id: 'near', x: 2, y: 2, w: 10, h: 10 },
        { id: 'far', x: M - 12, y: 2, w: 10, h: 10 },
      ],
      links: [{ from: 'near', to: 'far', door: true }],
      things: [{ type: 'enemy_zombie', room: 'far', count: 2 }],
      start: 'near',
      exit: 'far',
    });
    expect(notes).toEqual([]);
    expect([level.width, level.height]).toEqual([M, M]);
    const things = level.floors[0].things;
    expect(things.filter((t) => t.type === 'enemy_zombie').every((t) => t.x > M - 12)).toBe(true);
    expect(things.find((t) => t.type === 'exit')!.x).toBeGreaterThan(M - 12);
    expect(buildLevel({ width: 5000, height: 5000, rooms: [{ id: 'a', x: 2, y: 2, w: 8, h: 8 }], start: 'a' }).level.width).toBe(M);
  });

  it('a whole floor of the biggest map can be copied and pasted (too many cells to count with one Math.min call)', () => {
    const level = bigLevel();
    const f = level.floors[0];
    const all = Array.from({ length: M * M }, (_, i) => i);
    const clip = copyArea(f, all)!;
    expect(clip).not.toBeNull();
    expect([clip.w, clip.h]).toEqual([M, M]);
    const pasted = pasteArea(createLevel('Copy', M, M).floors[0], clip, { x: 0, y: 0 });
    expect(pasted.floor.cells[(M - 6) * M + (M - 6)].kind).toBe('floor');
    expect(pasted.floor.cells[5 * M + 300].kind).toBe('floor');
  });

  it('the story can point at the far side of the map: an area, a door and camera and walk positions there are kept', () => {
    const enter = newEvent('Far', 'enter');
    enter.trigger.area = { floor: 'f', x: M - 20, y: M - 30, w: M - 40, h: 300 };
    const door = newEvent('Door', 'door');
    door.trigger.door = { floor: 'f', x: M - 3, y: M - 4 };
    const scene = newCutscene('Look');
    scene.steps = [
      { do: 'camera', floor: 'f', x: M - 0.5, y: M - 10.5, angle: 0, pitch: 0, seconds: 1 },
      { do: 'walk', thing: 'thg_x', x: M - 2.5, y: M - 3.5 },
    ];
    const story = normalizeLevelStory({ intro: null, outro: null, events: [enter, door], cutscenes: [scene] }, () => null);
    expect(story.events[0].trigger.area).toEqual({ floor: 'f', x: M - 20, y: M - 30, w: M - 40, h: 300 });
    expect(story.events[1].trigger.door).toEqual({ floor: 'f', x: M - 3, y: M - 4 });
    expect(story.cutscenes[0].steps[0]).toMatchObject({ x: M - 0.5, y: M - 10.5 });
    expect(story.cutscenes[0].steps[1]).toMatchObject({ x: M - 2.5, y: M - 3.5 });
  });

  it('enemies find their way to the player across the far side of the map', () => {
    const space = buildSpace(bigLevel());
    // The player in the far corner room; an enemy far up the corridor along the far column.
    const nav = new Nav(space);
    nav.build(spanAt(space, M - 6, M - 6, 0.01), () => false);
    const enemy = spanAt(space, M - 6, 200, 0.01);
    expect(nav.dist[enemy]).toBeLessThan(FAR);
    expect(nav.dist[enemy]).toBe(M - 6 - 200);
    // Each step leads one cell nearer.
    const n = nav.next(enemy)!;
    expect(nav.dist[n.span]).toBe(nav.dist[enemy] - 1);
  });
});
