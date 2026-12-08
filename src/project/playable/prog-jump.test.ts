// PROG temporary probe (to be deleted): how far does the game's own jump reach (runtime/player.ts Mover, ticked at
// the game's step), next to the checker's jump model and the bot playing the real game?
import { writeFileSync } from 'node:fs';
import { it } from 'vitest';
import { checkPlayable } from './index';
import { playBot } from './bot';
import { buildSpace } from '../space';
import { Mover, PHYSICS_TICK, RUN_SPEED, type PlayerState } from '../../runtime/player';
import type { Floor, Level } from '../types';
import { createLevel } from '../defaults';
import { createCorridor, createRoom, placeThing, updateCells } from '../ops';

const LOOK = { wall: 'wall_concrete', floor: 'floor_concrete', ceiling: 'ceil_panels' };
function twoRooms(): Floor {
  const level = createLevel('Test', 40, 20);
  let f: Floor = { ...level.floors[0], things: [] };
  f = createRoom(f, { x: 2, y: 2, w: 10, h: 9 }, LOOK);
  f = createRoom(f, { x: 22, y: 2, w: 10, h: 9 }, LOOK);
  f = createCorridor(f, { x: 11, y: 5 }, { x: 22, y: 5 }, { ...LOOK, width: 1, bend: 'horizontal-first' });
  f = { ...f, things: [{ id: 'start', type: 'player_start', x: 4.5, y: 4.5, angle: 0, props: {} }] };
  return placeThing(f, 'exit', { x: 28, y: 7 }, 0, 'exit');
}
const levelOf = (f: Floor): Level => ({ ...createLevel('Test', f.width, f.height), floors: [f] });
const all = (f: Floor) => f.cells.map((_, i) => i);

/** The runtime's Mover: a running jump from (x, 5.5) towards +x; where it ends up. */
function simJump(level: Level, x: number, z: number): { maxZ: number; x: number; z: number } {
  const space = buildSpace(level);
  const mover = new Mover(space, () => []);
  const p = { x, y: 5.5, z, vz: 0, onGround: true, yaw: 0, pitch: 0, eyeZ: z } as PlayerState;
  let maxZ = z;
  mover.jump(p);
  for (let i = 0; i < 90; i++) {
    mover.move(p, RUN_SPEED * PHYSICS_TICK, 0, PHYSICS_TICK);
    maxZ = Math.max(maxZ, p.z);
    if (p.onGround && i > 2) break;
  }
  return { maxZ: Math.round(maxZ * 1000) / 1000, x: Math.round(p.x * 100) / 100, z: Math.round(p.z * 100) / 100 };
}

it('jump reach: game, checker, bot', () => {
  const out: string[] = [];
  for (const h of [2, 3, 4, 5]) {
    // A ledge h steps up from x 16 on (the corridor's far part and room B), ceilings high everywhere.
    let f = updateCells(twoRooms(), all(twoRooms()), (c) => (c.kind === 'floor' ? { ...c, ceilingHeight: 24 } : c));
    f = updateCells(
      f,
      all(f).filter((i) => i % 40 >= 16),
      (c) => (c.kind === 'floor' ? { ...c, floorHeight: h } : c),
    );
    const level = levelOf(f);
    const loose = checkPlayable(level, { jump: true });
    const walk = checkPlayable(level, { jump: false });
    const bot = playBot(level, { maxSeconds: 60 });
    out.push(
      `ledge ${h}: game Mover from x 15.7: ${JSON.stringify(simJump(level, 15.7, 0))}; checker jump ${loose.finishable} walk ${walk.finishable}; bot finished ${bot.finished} jumps ${bot.jumps}`,
    );
  }
  for (const gap of [1, 2, 3, 4]) {
    // A pit `gap` cells wide in the corridor from x 14, 12 steps deep (no climbing out), ceilings high.
    let f = updateCells(twoRooms(), all(twoRooms()), (c) => (c.kind === 'floor' ? { ...c, ceilingHeight: 24 } : c));
    f = updateCells(
      f,
      all(f).filter((i) => i % 40 >= 14 && i % 40 < 14 + gap && Math.floor(i / 40) === 5),
      (c) => (c.kind === 'floor' ? { ...c, floorHeight: -12 } : c),
    );
    const level = levelOf(f);
    const loose = checkPlayable(level, { jump: true });
    const bot = playBot(level, { maxSeconds: 60 });
    out.push(
      `gap ${gap}: game Mover from x 13.99: ${JSON.stringify(simJump(level, 13.99, 0))}; from 13.74: ${JSON.stringify(simJump(level, 13.74, 0))}; checker jump finishable ${loose.finishable}; bot finished ${bot.finished} jumps ${bot.jumps}`,
    );
  }
  writeFileSync('.agents/prog/jump-probe.txt', out.join('\n'));
}, 300000);
