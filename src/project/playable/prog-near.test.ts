// PROG temporary debug (to be deleted).
import { writeFileSync } from 'node:fs';
import { it } from 'vitest';
import { createLevel } from '../defaults';
import { createCorridor, createRoom, placeDoor, placeThing } from '../ops';
import { buildSpace } from '../space';
import type { Floor, Level } from '../types';
import { buildModel, buildNav, nodeAt, solve } from './index';
import { nodeCell } from './nav';

const LOOK = { wall: 'wall_concrete', floor: 'floor_concrete', ceiling: 'ceil_panels' };
it('near lever debug', () => {
  const level0 = createLevel('Test', 40, 20);
  let f: Floor = { ...level0.floors[0], things: [] };
  f = createRoom(f, { x: 2, y: 2, w: 10, h: 9 }, LOOK);
  f = createRoom(f, { x: 22, y: 2, w: 10, h: 9 }, LOOK);
  f = createCorridor(f, { x: 11, y: 5 }, { x: 22, y: 5 }, { ...LOOK, width: 1, bend: 'horizontal-first' });
  f = { ...f, things: [{ id: 'start', type: 'player_start', x: 4.5, y: 4.5, angle: 0, props: {} }] };
  f = placeThing(f, 'exit', { x: 28, y: 7 }, 0, 'exit');
  f = placeDoor(f, { x: 16, y: 5 }, { texture: 'door_metal', key: null, remote: true });
  f = placeThing(f, 'switch', { x: 10, y: 3 }, 270, 'sw');
  f = { ...f, things: f.things.map((t) => (t.id === 'sw' ? { ...t, links: [{ x: 16, y: 5 }] } : t)) };
  const level: Level = { ...createLevel('Test', 40, 20), floors: [f] };
  const nav = buildNav(level, buildSpace(level), 'medium');
  const m = buildModel(nav);
  const st = nodeAt(nav, 0, 4.5, 4.5);
  const s = solve(m, st, 'exit');
  const out = {
    things: f.things.map((t) => `${t.type}@${t.x},${t.y} a${t.angle} ${JSON.stringify(t.links ?? [])}`),
    switches: m.switches.map((x) => ({ bit: x.bit, doors: x.doors, touch: x.touch.map((n) => nodeCell(nav, n)) })),
    doors: m.doors.map((d) => ({ id: d.id, remote: d.remote, levers: d.levers, nodes: d.nodes.length })),
    exits: m.exits.map((x) => x.touch.length),
    reach: [...s.reach.keys()],
    finishable: s.finishable,
    incomplete: s.incomplete,
    good: [...s.good].map(([c, g]) => [c, g.reduce((a, b) => a + b, 0)]),
  };
  writeFileSync('.agents/prog/near.json', JSON.stringify(out, null, 1));
});
