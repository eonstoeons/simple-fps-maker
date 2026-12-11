/**
 * FXB-5 (OLDBUG): one big solid prop (a cargo container) filling a corridor two cells wide stops the player, and
 * the map check says so; where the player still fits past it (a wider corridor, a room), it says nothing.
 */
import { describe, expect, it } from 'vitest';
import { textureExists } from '../assets/builtin';
import { buildLevel } from './build';
import { createLevel } from './defaults';
import { cellAt, createCorridor, createRoom, placeThing } from './ops';
import { ROOM_PRESETS, solidRadius } from './presets';
import { type Floor, type Level } from './types';
import { validateLevel } from './validate';

const LOOK = { wall: 'wall_concrete', floor: 'floor_concrete', ceiling: 'ceil_panels' };
const container = { art: 'cargo_container', solid: true };

/** Two rooms (inside x 3..10 and 23..30) joined by a corridor `width` cells wide from row 5; start in the first, exit in the second. */
function joined(width: number): { level: Level; f: Floor } {
  const level = createLevel('Test', 40, 16);
  let f: Floor = { ...level.floors[0], things: [] };
  f = createRoom(f, { x: 2, y: 2, w: 10, h: 9 }, LOOK);
  f = createRoom(f, { x: 22, y: 2, w: 10, h: 9 }, LOOK);
  f = createCorridor(f, { x: 11, y: 5 }, { x: 22, y: 5 }, { ...LOOK, width, bend: 'horizontal-first' });
  f = { ...f, things: [{ id: 'start', type: 'player_start', x: 4.5, y: 4.5, angle: 0, props: {} }] };
  f = placeThing(f, 'exit', { x: 28, y: 7 });
  return { level, f };
}
const problems = (level: Level, f: Floor) => validateLevel({ ...level, floors: [f] }, textureExists).filter((p) => p.id.startsWith('exit-blocked'));
const rows = (f: Floor, x: number) => [...Array(f.height).keys()].filter((y) => cellAt(f, x, y)?.kind === 'floor');

describe('FXB-5: a big solid object in a corridor', () => {
  it('a cargo container (size 3.5) is wide enough to fill a corridor two cells wide', () => {
    expect(solidRadius({ type: 'decoration', props: container })).toBeCloseTo(1.05);
  });

  it('filling a corridor two cells wide: the check names it', () => {
    const { level, f: base } = joined(2);
    const [y0, y1] = rows(base, 16);
    expect(rows(base, 16)).toHaveLength(2);
    // On either row of the corridor: the player cannot get past it (the game's own bodies: see critic5-api-heldout C5-1).
    for (const y of [y0, y1]) {
      const f = placeThing(base, 'decoration', { x: 16, y }, 0, 'box', container);
      const p = problems(level, f);
      expect(p.map((x) => x.id)).toEqual(['exit-blocked:box']);
      expect(p[0].message).toBe(`Solid objects stand in the way: the player cannot get past the shipping container at (16, ${y}) to any exit.`);
    }
  });

  it('where the player still fits past it (beside it in a corridor three cells wide, a room), it says nothing', () => {
    const { level, f: wide } = joined(3);
    const three = rows(wide, 16);
    expect(three).toHaveLength(3);
    // In the middle row it fills even three cells (1.05 + 0.24 each way from the middle: 0.03 short of either wall);
    // on a side row the player gets past on the other side.
    for (const y of three)
      expect(
        problems(level, placeThing(wide, 'decoration', { x: 16, y }, 0, 'box', container)).map((p) => p.id),
        `three wide, row ${y}`,
      ).toEqual(y === three[1] ? ['exit-blocked:box'] : []);
    const { f: room } = joined(2);
    for (const [x, y] of [
      [6, 6],
      [4, 4],
      [9, 8],
      [25, 6],
    ])
      expect(problems(level, placeThing(room, 'decoration', { x, y }, 0, 'box', container)).map((p) => p.message), `${x}, ${y}`).toEqual([]);
  });

  it('an exit in the corner behind it is shut away; one cell further out, the player gets round it', () => {
    const { level, f: base } = joined(2);
    expect([cellAt(base, 30, 9)?.kind, cellAt(base, 31, 9)?.kind, cellAt(base, 30, 10)?.kind]).toEqual(['floor', 'wall', 'wall']);
    const corner = placeThing({ ...base, things: base.things.filter((t) => t.type !== 'exit') }, 'exit', { x: 30, y: 9 });
    expect(problems(level, placeThing(corner, 'decoration', { x: 29, y: 8 }, 0, 'box', container)).map((p) => p.id)).toEqual(['exit-blocked:box']);
    expect(problems(level, placeThing(corner, 'decoration', { x: 28, y: 7 }, 0, 'box', container))).toEqual([]);
  });
});

describe('FXB-6: buildLevel keeps furnished rooms open from every way in', () => {
  // As critic5-api-heldout C5-2 and critic5-api-probe-furniture P3: rooms off-line, so corridors meet them at a corner.
  const plans = (preset: string) => [
    {
      rooms: [
        { id: 'a', x: 2, y: 2, w: 10, h: 8, preset },
        { id: 'b', x: 16, y: 7, w: 10, h: 10, preset },
        { id: 'c', x: 30, y: 14, w: 9, h: 9, preset },
      ],
      links: [
        { from: 'a', to: 'b', key: 'red' as const },
        { from: 'b', to: 'c', door: true },
      ],
      start: 'a',
      exit: 'c',
    },
    {
      rooms: [
        { id: 'a', x: 2, y: 2, w: 9, h: 9, preset },
        { id: 'b', x: 10, y: 2, w: 12, h: 6, preset },
        { id: 'c', x: 26, y: 12, w: 8, h: 8, preset },
      ],
      links: [
        { from: 'a', to: 'b', width: 3 },
        { from: 'b', to: 'c', key: 'blue' as const, width: 2 },
      ],
      start: 'a',
      exit: 'c',
    },
    {
      rooms: [
        { id: 'a', x: 10, y: 2, w: 8, h: 7, preset },
        { id: 'b', x: 12, y: 12, w: 5, h: 5, preset },
        { id: 'c', x: 22, y: 13, w: 10, h: 8, preset },
      ],
      links: [
        { from: 'a', to: 'b' },
        { from: 'b', to: 'c', key: 'yellow' as const },
      ],
      start: 'a',
      exit: 'c',
    },
  ];
  it('with every preset, no solid object stands in the way of the exit or a key', () => {
    const bad: string[] = [];
    for (const p of ROOM_PRESETS)
      plans(p.id).forEach((plan, k) => {
        const { level } = buildLevel({ ...plan, name: 'P', width: 48, height: 32 });
        const stuck = validateLevel(level, textureExists).filter((x) => /^(exit-blocked|exit-unreachable|locked-no-key)/.test(x.id));
        if (stuck.length) bad.push(`${p.id} ${k}: ${stuck.map((x) => x.message).join(' / ')}`);
      });
    expect(bad).toEqual([]);
  });

  // GEN-15: corridors that open both walls at a room's corner take down the sign, mirror or hose reel hung there
  // (found by a sweep of 7956 layouts: 176 left one hanging, e.g. fire_station, bathroom and subway rooms).
  it('with every preset, no wall prop is left hanging with no wall beside it', () => {
    const bad: string[] = [];
    for (const p of ROOM_PRESETS)
      for (const dy of [2, 4, 5])
        for (const width of [1, 2, 3]) {
          const { level } = buildLevel({
            rooms: [
              { id: 'a', x: 2, y: 10, w: 9, h: 8, preset: p.id },
              { id: 'b', x: 16, y: 10 + dy, w: 9, h: 8, preset: p.id },
              { id: 'c', x: 18 + dy, y: 22, w: 8, h: 7, preset: p.id },
            ],
            links: [
              { from: 'a', to: 'b', width },
              { from: 'b', to: 'c', width },
              { from: 'a', to: 'c' },
            ],
            start: 'a',
            exit: 'c',
            name: 'P',
            width: 48,
            height: 34,
          });
          const off = validateLevel(level, textureExists).filter((x) => x.id.startsWith('prop-off-wall'));
          if (off.length) bad.push(`${p.id} dy ${dy} width ${width}: ${off.map((x) => x.message).join(' / ')}`);
        }
    expect(bad).toEqual([]);
  });
});

