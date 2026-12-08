/**
 * PROG checkpoint death test, the cases generated maps do not make (owner checkpoint spec block 4 part 7): a key taken
 * after the checkpoint, a lever pulled after it, a one-way drop, two floors, and a story event on the checkpoint. The
 * bot (bot.ts) plays each in the real game, dies on purpose after each checkpoint, comes back the game's own way, and
 * must finish, with Normal Checkpoints and with Persistent World Respawn. What comes back is checked by the bot
 * (RespawnCheck.problems); these tests also check that each case really happened (the key was taken before the death).
 */
import { describe, expect, it } from 'vitest';
import type { Floor, GameSettings, Level } from '../types';
import { createLevel, defaultSettings } from '../defaults';
import { createCorridor, createRoom, placeDoor, placeThing, updateCells } from '../ops';
import { createProjectFromTemplate } from '../templates';
import type { Story } from '../story';
import { playBot, type BotOptions, type BotResult } from './bot';

const LOOK = { wall: 'wall_concrete', floor: 'floor_concrete', ceiling: 'ceil_panels' };
const W = 40;
/** Room A (start) and room B (exit) joined by a corridor along y 5 with a door at (16, 5). */
function rooms(door: { key: 'red' | null; remote?: boolean }): Floor {
  let f: Floor = { ...createLevel('Test', W, 20).floors[0], things: [] };
  f = createRoom(f, { x: 2, y: 2, w: 10, h: 9 }, LOOK);
  f = createRoom(f, { x: 22, y: 2, w: 10, h: 9 }, LOOK);
  f = createCorridor(f, { x: 11, y: 5 }, { x: 22, y: 5 }, { ...LOOK, width: 1, bend: 'horizontal-first' });
  f = placeDoor(f, { x: 16, y: 5 }, { texture: 'door_metal', ...door });
  f = { ...f, things: [{ id: 'start', type: 'player_start', x: 4.5, y: 4.5, angle: 0, props: {} }] };
  return placeThing(f, 'exit', { x: 28, y: 7 }, 0, 'exit');
}
const checkpoint = (f: Floor, id: string, x: number, y: number, n: number): Floor => ({
  ...f,
  things: [...f.things, { id, type: 'checkpoint', x: x + 0.5, y: y + 0.5, angle: 0, props: { order: n } }],
});
const levelOf = (f: Floor, story?: Level['story']): Level => ({ ...createLevel('Test', f.width, f.height), floors: [f], ...(story ? { story } : {}) });
const BEHAVIORS: { name: string; settings: (id: string) => GameSettings }[] = [
  { name: 'Normal Checkpoints', settings: (id) => defaultSettings('', id) },
  { name: 'Persistent World Respawn', settings: (id) => ({ ...defaultSettings('', id), checkpointRespawn: 'persistent' }) },
];
function play(level: Level, settings: GameSettings, o: BotOptions = {}): BotResult {
  const r = playBot(level, { settings, deaths: 'normal', maxSeconds: 300, ...o });
  expect(r.finished, r.reason).toBe(true);
  for (const d of r.respawns) expect(d.problems, `checkpoint ${d.n}`).toEqual([]);
  return r;
}

describe('PROG death test: cases', () => {
  for (const b of BEHAVIORS) {
    const persistent = b.name !== 'Normal Checkpoints';

    it(`${b.name}: a key taken after the checkpoint (kept, or lying there again)`, () => {
      let f = checkpoint(rooms({ key: 'red' }), 'cp1', 7, 4, 1);
      f = placeThing(f, 'key_red', { x: 9, y: 8 }, 0, 'kr');
      const level = levelOf(f);
      const r = play(level, b.settings(level.id), { dieAfter: 2.5 });
      expect(r.respawns).toHaveLength(1);
      const d = r.respawns[0];
      expect(d.lit.keys).toEqual([]);
      expect(d.died.keys).toEqual(['red']);
      expect(d.back?.keys).toEqual(persistent ? ['red'] : []);
    });

    it(`${b.name}: a lever pulled after the checkpoint (its door kept open, or shut again)`, () => {
      let f = checkpoint(rooms({ key: null, remote: true }), 'cp1', 7, 4, 1);
      f = placeThing(f, 'switch', { x: 10, y: 3 }, 270, 'sw');
      f = { ...f, things: f.things.map((t) => (t.id === 'sw' ? { ...t, links: [{ x: 16, y: 5 }] } : t)) };
      const level = levelOf(f);
      const r = play(level, b.settings(level.id), { dieAfter: 4.5 });
      const d = r.respawns[0];
      expect(d.lit.doors).toEqual([]);
      expect(d.died.doors).toEqual(['0:16:5']);
      expect(d.back?.doors).toEqual(persistent ? ['0:16:5'] : []);
      expect(r.switchesUsed).toBe(persistent ? 1 : 2);
    });

    it(`${b.name}: checkpoints before and after a one-way drop`, () => {
      let f = rooms({ key: null });
      // Room B 6 steps down: the corridor drops into it, and there is no way back up (not even with a jump).
      const roomB = f.cells.map((_, i) => i).filter((i) => i % W >= 22 && i % W <= 31 && Math.floor(i / W) >= 2 && Math.floor(i / W) <= 10);
      f = updateCells(f, roomB, (c) => (c.kind === 'floor' ? { ...c, floorHeight: -6 } : c));
      f = checkpoint(checkpoint(f, 'cp1', 13, 5, 1), 'cp2', 24, 5, 2);
      const level = levelOf(f);
      const r = play(level, b.settings(level.id), { dieAfter: 2 });
      expect(r.checkpointOrder).toEqual([1, 2]);
      expect(r.respawns.map((d) => d.n)).toEqual([1, 2]);
    });

    it(`${b.name}: a checkpoint on the second floor (stairs up, back down to the exit)`, () => {
      const p = createProjectFromTemplate('Two floors', 'courtyard-house');
      const l0 = p.levels[0];
      expect(l0.floors.length).toBeGreaterThan(1);
      // The template has no exit: one in the courtyard, on the ground floor.
      const floors = l0.floors.map((fl, i) =>
        i === 1 ? checkpoint(fl, 'cp-up', 14, 15, 1) : i === 0 ? placeThing(fl, 'exit', { x: 32, y: 20 }, 0, 'exit') : fl,
      );
      const level: Level = { ...l0, floors };
      const r = play(level, b.settings(level.id), { story: p.story as Story });
      expect(r.checkpointOrder).toEqual([1]);
      expect(r.respawns[0].pad.floor).toBe(1);
    });

    it(`${b.name}: a story event on the checkpoint opens the way on`, () => {
      const f = checkpoint(rooms({ key: null, remote: true }), 'cp1', 8, 5, 1);
      const story: Level['story'] = {
        events: [
          {
            id: 'ev',
            name: 'Open up',
            trigger: { kind: 'checkpoint', thing: 'cp1' },
            actions: [{ do: 'door', floor: f.id, x: 16, y: 5, open: true }],
            once: true,
          },
        ],
      } as Level['story'];
      const level = levelOf(f, story);
      const r = play(level, b.settings(level.id), { dieAfter: 1 });
      // Open when it died. Persistent: still open on coming back. Normal: shut as at the checkpoint, and its event opens it
      // again (the bot can only finish through it open: no switch opens it).
      expect(r.respawns).toHaveLength(1);
      expect(r.respawns[0].died.doors).toEqual(['0:16:5']);
      expect(r.respawns[0].back?.doors).toEqual(persistent ? ['0:16:5'] : []);
    });
  }
});
