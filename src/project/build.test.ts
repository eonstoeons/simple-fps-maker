import { describe, expect, it } from 'vitest';
import { getTexture } from '../assets/builtin';
import { buildLevel, type LevelPlan } from './build';
import { findPlayerStart } from './maps';
import { validateLevel } from './validate';
import { OPEN, SKY } from './types';

const textureExists = (id: string) => id === OPEN || id === SKY || !!getTexture(id);
const check = (plan: LevelPlan) => {
  const { level, notes } = buildLevel(plan);
  return { level, notes, problems: validateLevel(level, textureExists).map((p) => `${p.severity}: ${p.message}`), things: level.floors[0].things };
};

describe('buildLevel', () => {
  it('two rooms, a locked door, enemies, a start and an exit: a map the checker is happy with', () => {
    const { level, notes, problems, things } = check({
      rooms: [
        { id: 'lobby', x: 2, y: 2, w: 10, h: 8, preset: 'office' },
        { id: 'lab', x: 16, y: 2, w: 12, h: 10, preset: 'lab' },
      ],
      links: [{ from: 'lobby', to: 'lab', door: true, key: 'red' }],
      things: [
        { type: 'enemy_zombie', room: 'lab', count: 3 },
        { type: 'weapon_shotgun', room: 'lobby' },
        { type: 'deco_barrel', room: 'lab' },
      ],
      start: 'lobby',
      exit: 'lab',
    });
    expect(notes).toEqual([]);
    expect(problems).toEqual([]);
    const start = findPlayerStart(level)!.thing;
    expect(start.x).toBeGreaterThan(2);
    expect(start.x).toBeLessThan(12);
    expect(start.angle).toBe(0); // facing the lab, to the east
    const zombies = things.filter((t) => t.type === 'enemy_zombie');
    expect(zombies).toHaveLength(3);
    for (const z of zombies) expect(z.x).toBeGreaterThan(16);
    const key = things.find((t) => t.type === 'key_red')!;
    expect(key.x).toBeLessThan(12); // in the lobby, before the door
    expect(things.filter((t) => t.type === 'exit')).toHaveLength(1);
    expect(level.floors[0].cells.filter((c) => c.door?.key === 'red')).toHaveLength(1);
  });

  it('rooms that do not face each other get a corridor with a bend, and stacked rooms a straight one', () => {
    const { notes, problems } = check({
      width: 64,
      height: 64,
      rooms: [
        { id: 'a', x: 2, y: 2, w: 8, h: 8 },
        { id: 'b', x: 20, y: 20, w: 10, h: 10, preset: 'storage' },
        { id: 'c', x: 20, y: 40, w: 10, h: 8, preset: 'ward' },
        { id: 'd', x: 40, y: 4, w: 9, h: 9, preset: 'yard' },
      ],
      links: [
        { from: 'a', to: 'b', door: true },
        { from: 'b', to: 'c', key: 'blue' },
        { from: 'a', to: 'd', width: 2 },
      ],
      things: [{ type: 'enemy_hound', room: 'c', count: 2 }],
      start: 'a',
      exit: 'c',
    });
    expect(notes).toEqual([]);
    expect(problems).toEqual([]);
  });

  it('rooms sharing a wall get a doorway in it', () => {
    const { notes, problems, level } = check({
      rooms: [
        { id: 'west', x: 2, y: 2, w: 8, h: 8 },
        { id: 'east', x: 9, y: 2, w: 8, h: 8 },
      ],
      links: [{ from: 'west', to: 'east', door: 'door_wood' }],
      start: 'west',
      exit: 'east',
    });
    expect(notes).toEqual([]);
    expect(problems).toEqual([]);
    expect(level.floors[0].cells.filter((c) => c.door?.texture === 'door_wood')).toHaveLength(1);
  });

  it('says in plain words what it could not do, and still builds the rest', () => {
    const { notes, things } = check({
      rooms: [
        { id: 'a', x: 2, y: 2, w: 8, h: 8, preset: 'castle' },
        { id: 'b', x: 5, y: 5, w: 8, h: 8 },
        { id: 'c', x: 2, y: 2, w: 2, h: 2 },
        { id: 'd', x: 40, y: 40, w: 20, h: 20 },
      ],
      links: [{ from: 'a', to: 'nowhere' }],
      things: [
        { type: 'enemy_dragon', room: 'a' },
        { type: 'pickup_health', room: 'b' },
        { type: 'pickup_health', room: 'a', count: 500 },
      ],
      start: 'a',
      exit: 'zz',
    });
    const text = notes.join('\n');
    expect(text).toMatch(/no room preset "castle"/);
    expect(text).toMatch(/"b" overlaps room "a"/);
    expect(text).toMatch(/"c" is too small/);
    expect(text).toMatch(/"d" does not fit/);
    expect(text).toMatch(/"nowhere"/);
    expect(text).toMatch(/no object called "enemy_dragon"/);
    expect(text).toMatch(/room "b", which is not there/);
    expect(text).toMatch(/had room for only \d+ of 50/);
    expect(text).toMatch(/exit room "zz" is not there/);
    expect(things.filter((t) => t.type === 'pickup_health').length).toBeGreaterThan(10);
  });
});

describe('buildLevel: doors on wide corridors (GEO-5)', () => {
  it('a door where a 2- or 3-wide corridor meets a room is set in a wall: the wall beside it closes up again', () => {
    for (const width of [2, 3])
      for (const [b, wall] of [
        [{ id: 'b', x: 20, y: 2, w: 10, h: 10 }, 'east'],
        [{ id: 'b', x: 2, y: 18, w: 10, h: 10 }, 'south'],
      ] as const) {
        const { level, notes, problems } = check({
          rooms: [{ id: 'a', x: 2, y: 2, w: 10, h: 10 }, b],
          links: [{ from: 'a', to: 'b', width, door: true }],
          start: 'a',
          exit: 'b',
        });
        expect(notes, `${width} wide, ${wall}`).toEqual([]);
        expect(problems, `${width} wide, ${wall}`).toEqual([]);
        expect(level.floors[0].cells.filter((c) => c.door).length).toBe(1);
      }
  });
});
