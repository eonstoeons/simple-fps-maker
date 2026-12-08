/** STAIR audit probe (temporary): prints what today's stairs code does in the cases the owner's spec lists. */
import { describe, expect, it } from 'vitest';
import { createLevel } from './defaults';
import { addFloor, editFloor, setMapPlayerStart } from './maps';
import { cellAt, createRoom, createStairs, planStairs, updateCells, type StairsOptions } from './ops';
import { buildSpace, spanAt } from './space';
import { buildStairs, findStairs, floorStairs, stairsUpTo } from './stairs';
import { parseProjectJson, serializeProject } from './normalize';
import { createProject } from './defaults';
import { peelCell } from '../editor/map/peel';
import { Mover, type PlayerState } from '../runtime/player';
import type { Floor, Level } from './types';
import { validateLevel } from './validate';

const tex = { wall: 'wall_concrete', floor: 'floor_concrete', ceiling: 'ceil_panels' };
const S: StairsOptions = { width: 1, stepHeight: 1, direction: 'up', floor: 'floor_tile', ceiling: 'ceil_panels', wall: 'wall_brick', step: 'trim_step' };
const on = (l: Level, f: number, fn: (fl: Floor) => Floor) => editFloor(l, l.floors[f].id, fn);
const log: string[] = [];
const say = (s: string) => log.push(s);

function twoStoreys(): Level {
  let l = addFloor(createLevel('t', 30, 16), 'top', 'Floor 2').level;
  l = on(l, 0, (f) => createRoom(f, { x: 0, y: 0, w: 28, h: 14 }, tex));
  l = on(l, 1, (f) => createRoom(f, { x: 0, y: 0, w: 28, h: 14 }, tex));
  return setMapPlayerStart(l, l.floors[0].id, { x: 2, y: 2 }, 0);
}

/** Walk the Mover from (x, y) at speed (cells/s) along (dx, dy) for secs; returns the end and the highest z. */
function walk(level: Level, x: number, y: number, z: number, dx: number, dy: number, speed: number, secs: number) {
  const m = new Mover(buildSpace(level), () => []);
  const p: PlayerState = { x, y, z, vz: 0, yaw: 0, pitch: 0, onGround: true, eyeZ: z + 5 };
  const n = Math.hypot(dx, dy);
  let top = z;
  let stuck = 0;
  for (let i = 0; i < secs * 60; i++) {
    const bx = p.x;
    const by = p.y;
    m.move(p, (dx / n) * speed / 60, (dy / n) * speed / 60, 1 / 60);
    if (Math.hypot(p.x - bx, p.y - by) < 1e-6) stuck++;
    top = Math.max(top, p.z);
  }
  return { x: +p.x.toFixed(2), y: +p.y.toFixed(2), z: +p.z.toFixed(2), top, stuck };
}

describe('stair audit probe', () => {
  it('runs the probes', () => {
    // P1: stairs that stay inside a ground room (meet a platform at 4) under a solid Floor 2.
    {
      let l = twoStoreys();
      l = on(l, 0, (f) => updateCells(f, [...Array(6)].map((_, k) => 6 * 30 + 20 + k), (c) => ({ ...c, floorHeight: 4 })));
      const { level, plan } = buildStairs(l, 0, { x: 10, y: 6 }, { x: 20, y: 6 }, { ...S, meet: true });
      const f0 = level.floors[0];
      const hs = [...Array(12)].map((_, k) => `${cellAt(f0, 10 + k, 6)!.floorHeight}/${cellAt(f0, 10 + k, 6)!.ceilingHeight}`);
      const sp = buildSpace(level);
      const holes: string[] = [];
      for (let x = 10; x < 22; x++) {
        const s = spanAt(sp, x, 6, 10); // Floor 2's floor height: is there a solid floor there?
        if (s >= 0 && sp.bottom[s] < 10) holes.push(`${x}(floor at ${sp.bottom[s]})`);
      }
      say(`P1 stairs to a platform at 4 under a solid Floor 2: plan steps ${plan.steps}, cells floor/ceiling ${hs.join(' ')}; Floor 2 floor missing in 3D/game at x ${holes.join(', ') || 'none'}; Floor 2 in 2D there: ${cellAt(level.floors[1], 19, 6)!.floor}`);
      const probs = validateLevel(level, () => true).filter((p) => p.severity !== 'info').map((p) => p.id);
      say(`P1 problems: ${probs.join(', ') || 'none'}`);
    }
    // P2: width 2: which side the second lane goes, dragged east vs west.
    {
      const f = createRoom(createLevel('t', 30, 16).floors[0], { x: 0, y: 0, w: 28, h: 14 }, tex);
      const east = planStairs(f, { x: 5, y: 6 }, { x: 10, y: 6 }, { ...S, width: 2 });
      const west = planStairs(f, { x: 10, y: 6 }, { x: 5, y: 6 }, { ...S, width: 2 });
      say(`P2 width 2 lanes: dragged east y=${[...new Set(east.cells.map((c) => c.y))]}, dragged west y=${[...new Set(west.cells.map((c) => c.y))]} (drag line y=6)`);
    }
    // P3: one single numbered step is not a staircase; two are.
    {
      const f = createRoom(createLevel('t', 30, 16).floors[0], { x: 0, y: 0, w: 28, h: 14 }, tex);
      const one = createStairs(f, { x: 5, y: 6 }, { x: 5, y: 6 }, S);
      const two = createStairs(f, { x: 5, y: 6 }, { x: 6, y: 6 }, S);
      say(`P3 one step: findStairs ${findStairs(one, { x: 5, y: 6 }) ? 'found' : 'NOT found'}; two steps: ${findStairs(two, { x: 5, y: 6 }) ? 'found' : 'NOT found'}`);
      const pl = { ...createLevel('t', 30, 16), floors: [one] };
      const peel = peelCell(pl, 0, { x: 5, y: 6 }, { floor: 'floor_concrete', ceiling: 'ceil_panels' });
      say(`P3 erasing the single step: ${peel?.kind} (${peel?.text})`);
    }
    // P4: a drag across a wall.
    {
      let f = createRoom(createLevel('t', 30, 16).floors[0], { x: 0, y: 0, w: 10, h: 10 }, tex);
      f = createRoom(f, { x: 9, y: 0, w: 10, h: 10 }, tex);
      const plan = planStairs(f, { x: 5, y: 5 }, { x: 14, y: 5 }, S);
      const walls = plan.cells.filter((c) => cellAt(f, c.x, c.y)!.kind === 'wall').map((c) => `${c.x},${c.y}`);
      const out = createStairs(f, { x: 5, y: 5 }, { x: 14, y: 5 }, S);
      say(`P4 drag through a wall: plan has ${plan.cells.length} cells, ${walls.length} of them walls (${walls.join(' ')}); built: wall cell 9,5 is now ${cellAt(out, 9, 5)!.kind} at height ${cellAt(out, 9, 5)!.floorHeight}`);
    }
    // P5: walking with the real Mover.
    {
      const l0 = twoStoreys();
      const upTo = stairsUpTo(l0, 0, { x: 4, y: 7 }, { x: 15, y: 7 });
      const variants: [string, StairsOptions][] = [
        ['w1 low', { ...S, meet: true, upTo }],
        ['w1 tall', { ...S, stepHeight: 2, meet: true, upTo }],
        ['w3 low', { ...S, width: 3, meet: true, upTo }],
      ];
      for (const [name, o] of variants) {
        const { level, plan } = buildStairs(l0, 0, { x: 4, y: 7 }, { x: 15, y: 7 }, o);
        const xs = plan.cells.map((c) => c.x);
        const x0 = Math.min(...xs);
        const x1 = Math.max(...xs);
        const res: string[] = [];
        for (const [lab, speed] of [
          ['walk', 4.4],
          ['run', 7.2],
        ] as const) {
          const up = walk(level, x0 - 1.5, 7.5, 0, 1, 0, speed, 4);
          res.push(`${lab} up z=${up.z} at x=${up.x} stuck ${up.stuck}`);
          const down = walk(level, x1 + 1.5, 7.5, 10, -1, 0, speed, 4);
          res.push(`${lab} down z=${down.z} at x=${down.x}`);
          const diag = walk(level, x0 - 1.2, 6.6, 0, 1, 0.35, speed, 4);
          res.push(`${lab} diagonal top=${diag.top.toFixed(1)} z=${diag.z} at ${diag.x},${diag.y}`);
        }
        say(`P5 ${name} (${plan.steps} steps, x ${x0}..${x1}, end height ${plan.endHeight}): ${res.join('; ')}`);
      }
    }
    // P6: save and load keeps the stairs (numbers and heights).
    {
      const l0 = twoStoreys();
      const { level } = buildStairs(l0, 0, { x: 4, y: 7 }, { x: 15, y: 7 }, { ...S, meet: true, upTo: 10 });
      const back = parseProjectJson(serializeProject(createProject('p', level))).project.levels[0];
      const a = floorStairs(level.floors[0]).runs.map((r) => r.cells.join(','));
      const b = floorStairs(back.floors[0]).runs.map((r) => r.cells.join(','));
      say(`P6 save/load: staircases before ${a.length}, after ${b.length}, same cells ${JSON.stringify(a) === JSON.stringify(b)}`);
    }
    // P7: extending stairs with a second drag from the top.
    {
      let f = createRoom(createLevel('t', 30, 16).floors[0], { x: 0, y: 0, w: 28, h: 14 }, tex);
      f = createStairs(f, { x: 4, y: 6 }, { x: 7, y: 6 }, S);
      f = createStairs(f, { x: 8, y: 6 }, { x: 10, y: 6 }, S);
      const runs = floorStairs(f).runs;
      const row = [...Array(9)].map((_, k) => cellAt(f, 3 + k, 6)!.floorHeight);
      say(`P7 second drag on from the top: heights ${row.join(' ')}; staircases found ${runs.length} (${runs.map((r) => r.steps).join('+')} steps)`);
    }
    // P8: a step two cells deep or a landing splits the staircase.
    {
      let f = createRoom(createLevel('t', 30, 16).floors[0], { x: 0, y: 0, w: 28, h: 14 }, tex);
      const hs = [1, 2, 3, 3, 4, 5, 6];
      f = updateCells(f, hs.map((_, k) => 6 * 30 + 5 + k), (c) => c);
      hs.forEach((h, k) => (f = updateCells(f, [6 * 30 + 5 + k], (c) => ({ ...c, floorHeight: h, stairs: 1 }))));
      const runs = floorStairs(f).runs;
      say(`P8 landing in the middle (1 2 3 3 4 5 6): staircases found ${runs.length} (${runs.map((r) => r.steps).join('+')})`);
    }
    console.log('\n' + log.join('\n'));
    expect(log.length).toBeGreaterThan(0);
  });
});
