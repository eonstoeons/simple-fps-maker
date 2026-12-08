/**
 * PROG (DQA-31): the jump cache in nav.ts jumpEdges keeps a jump's outcome and uses it again only when it is certainly
 * the same jump. Proof, edge for edge: the jump graph with the cache is the very same as with every jump worked out
 * afresh, on 320 generated maps (every mode, size and many themes and codes; two running speeds) and on hand-built
 * stacked floors (stairs and a lift between floors, a courtyard open to the sky, a balcony). Also says how much faster.
 */
import { describe, expect, it } from 'vitest';
import { codeFrom, generateMap, type GenOptions } from '../generator';
import { allThemes } from '../generator/catalog';
import { Rng } from '../../music/rng';
import { buildSpace } from '../space';
import { createProjectFromTemplate } from '../templates';
import { createRoom, placeThing, updateCells } from '../ops';
import { addFloor } from '../maps';
import { RUN_SPEED } from '../../runtime/player';
import { OPEN, type Cell, type Difficulty, type Level } from '../types';
import { buildNav, type Nav } from './nav';

/** The first difference between two jump graphs, or null when they are the very same. */
function differs(a: Nav, b: Nav): string | null {
  if (a.n !== b.n) return `nodes ${a.n} / ${b.n}`;
  if (a.outStart.length !== b.outStart.length) return 'edge lists';
  for (let i = 0; i < a.outStart.length; i++) if (a.outStart[i] !== b.outStart[i]) return `node ${i}: ways out start ${a.outStart[i]} / ${b.outStart[i]}`;
  for (let i = 0; i < a.outTo.length; i++) if (a.outTo[i] !== b.outTo[i]) return `edge ${i}: to ${a.outTo[i]} / ${b.outTo[i]}`;
  if (JSON.stringify(a.tele) !== JSON.stringify(b.tele)) return 'teleporters';
  return null;
}
const times = { kept: 0, fresh: 0, graphs: 0, edges: 0 };
function same(level: Level, d: Difficulty = 'medium', runSpeed = RUN_SPEED): string | null {
  const space = buildSpace(level);
  let t = performance.now();
  const fresh = buildNav(level, space, d, true, true, runSpeed, false);
  times.fresh += performance.now() - t;
  t = performance.now();
  const kept = buildNav(level, space, d, true, true, runSpeed, true);
  times.kept += performance.now() - t;
  times.graphs++;
  times.edges += fresh.outTo.length;
  return differs(kept, fresh);
}

describe('PROG jump cache: the very same jumps as working each out afresh', () => {
  it('320 generated maps: every mode and size, many themes and codes, two running speeds', () => {
    const rng = new Rng(31031);
    const themes = allThemes().map((t) => t.id);
    const modes = ['campaign', 'campaign', 'coop', 'deathmatch', 'team', 'horde'] as const;
    const sizes = ['small', 'medium', 'large'] as const;
    const bad: string[] = [];
    for (let k = 0; k < 320; k++) {
      const o: Partial<GenOptions> = {
        theme: rng.pick(themes),
        mode: modes[k % modes.length],
        size: sizes[k % sizes.length],
        complexity: 1 + (k % 5),
        boss: k % 7 === 0,
        hybrid: k % 9 === 0,
        music: false,
        code: codeFrom(rng.u32()),
      };
      const r = generateMap(o);
      const d: Difficulty = (['easy', 'medium', 'hard', 'insane'] as const)[k % 4];
      const why = same(r.level, d, k % 5 === 0 ? RUN_SPEED * 1.3 : RUN_SPEED);
      if (why) bad.push(`${o.mode} ${o.size} ${o.theme} ${o.code}: ${why}`);
    }
    expect(bad).toEqual([]);
    // How much the cache saves (not a test: the machine it runs on decides).
    console.log(
      `jump graphs, 320 maps (${times.graphs} graphs, ${times.edges} edges each way): ${Math.round(times.fresh)} ms worked out afresh, ${Math.round(times.kept)} ms with the cache`,
    );
  }, 600000);

  it('stacked floors: stairs between floors, a lift up through an opening, a courtyard under the sky, a balcony, ledges, a pit', () => {
    // The courtyard house: stairs up to Floor 2 (9..13, 28), a balcony (25..26, 9..30) over a courtyard open to the sky.
    const house = createProjectFromTemplate('Stacked', 'courtyard-house').levels[0];
    expect(house.floors.length).toBe(2);
    expect(same(house)).toBeNull();
    const W = house.floors[0].width;
    const at = (pts: [number, number][]) => pts.map(([x, y]) => y * W + x);
    const box = (x0: number, y0: number, x1: number, y1: number) => {
      const out: [number, number][] = [];
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) out.push([x, y]);
      return out;
    };
    const floorOnly = (fn: (c: Cell) => Cell) => (c: Cell) => (c.kind === 'floor' ? fn(c) : c);
    let ground = house.floors[0];
    // A lift in the hall that rises to Floor 2, through an opening cut in Floor 2 above it.
    ground = updateCells(
      ground,
      at(box(16, 14, 17, 15)),
      floorOnly((c) => ({ ...c, lift: { to: 10, wait: 2, speed: 8 } })),
    );
    // In the courtyard: a row of ledges 3 and 4 steps high, a pit 6 deep and 2 wide, and a barrel on its rim.
    ground = updateCells(
      ground,
      at(box(29, 18, 31, 18)),
      floorOnly((c) => ({ ...c, floorHeight: c.floorHeight + 3 })),
    );
    ground = updateCells(
      ground,
      at(box(29, 22, 31, 22)),
      floorOnly((c) => ({ ...c, floorHeight: c.floorHeight + 4 })),
    );
    ground = updateCells(
      ground,
      at(box(32, 11, 37, 12)),
      floorOnly((c) => ({ ...c, floorHeight: c.floorHeight - 6 })),
    );
    ground = placeThing(ground, 'barrel', { x: 34, y: 13 }, 0, 'barrel1');
    let upper = updateCells(
      house.floors[1],
      at(box(16, 14, 17, 15)),
      floorOnly((c) => ({ ...c, floor: OPEN })),
    );
    // A step down off the balcony's south end.
    upper = updateCells(
      upper,
      at(box(25, 29, 26, 30)),
      floorOnly((c) => ({ ...c, floorHeight: c.floorHeight - 2 })),
    );
    const built: Level = { ...house, floors: [ground, upper] };
    expect(ground.cells[15 * W + 16].lift).toBeTruthy();
    expect(ground.cells[11 * W + 33].floorHeight).toBeLessThan(house.floors[0].cells[11 * W + 33].floorHeight);
    expect(upper.cells[14 * W + 16].floor).toBe(OPEN);
    expect(same(built)).toBeNull();
    // A third storey on top, with a room over the hall.
    const third = addFloor(built, 'top', 'Floor 3').level;
    expect(third.floors.length).toBe(3);
    const roof = createRoom(third.floors[2], { x: 6, y: 10, w: 16, h: 20 }, { wall: 'wall_brick', floor: 'floor_tile', ceiling: 'ceil_concrete' });
    expect(same({ ...third, floors: [third.floors[0], third.floors[1], roof] })).toBeNull();
    for (const t of ['two-rooms', 'starter-room'] as const) expect(same(createProjectFromTemplate('T', t).levels[0]), t).toBeNull();
    console.log(
      `jump graphs, all (${times.graphs} graphs, ${times.edges} edges each way): ${Math.round(times.fresh)} ms worked out afresh, ${Math.round(times.kept)} ms with the cache`,
    );
  });
});
