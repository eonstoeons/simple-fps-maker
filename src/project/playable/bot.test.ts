/**
 * PROG: the bot plays generated maps in the real game (no screen) from the start to the exit, and the playability
 * check must agree with it. Always: a few maps. With SFM_PROG_BOT=N: N maps from random options, one line each to
 * .agents/prog/bot-<seed>.jsonl (solver verdict, bot verdict, seconds, cells walked and explored).
 */
import { appendFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Rng } from '../../music/rng';
import { codeFrom, generateMap, SETTING_IDS, type GenResult } from '../generator';
import { allThemes } from '../generator/catalog';
import { checkPlayable } from './index';
import { playBot } from './bot';
import type { Difficulty, Floor, Level } from '../types';
import { createLevel } from '../defaults';
import { createCorridor, createRoom, placeDoor, placeThing, updateCells } from '../ops';

const storyOf = (r: GenResult) => ({ sequences: r.sequences ?? [], documents: r.documents, speakers: r.speakers ?? [], dialogues: r.dialogues ?? [] });

describe('PROG bot: generated maps played in the real game', () => {
  for (const o of [
    { theme: 'industrial', size: 'small', complexity: 3, code: 'PROG-B001' },
    { theme: 'horror', size: 'medium', complexity: 4, code: 'PROG-B002' },
    { theme: 'fantasy', size: 'small', complexity: 5, code: 'PROG-B003' },
  ] as const)
    it(`${o.theme} ${o.size} complexity ${o.complexity} (${o.code}): the solver and the bot both say finishable`, () => {
      const r = generateMap({ ...o, mode: 'campaign' });
      const check = checkPlayable(r.level, { mode: 'campaign', story: storyOf(r), strict: true });
      const bot = playBot(r.level, { story: storyOf(r), difficulty: r.options.difficulty });
      expect(check.failures.filter((f) => f.code === 'not-finishable' || f.code.startsWith('key') || f.code === 'trap')).toEqual([]);
      expect(bot.reason).toBe('Reached the exit: the map is complete.');
      expect(bot.nudges).toBe(0);
    }, 120000);
});

// Hand-made controls: the bot must finish what can be finished, and must not finish what can't (it never cheats).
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

describe('PROG bot: hand-made controls', () => {
  it('fetches the key, opens its door, pulls a lever for a switch-only door, and finishes', () => {
    let f = placeDoor(twoRooms(), { x: 14, y: 5 }, { texture: 'door_metal', key: 'red' });
    f = placeDoor(f, { x: 18, y: 5 }, { texture: 'door_metal', key: null, remote: true });
    f = placeThing(f, 'key_red', { x: 5, y: 8 }, 0, 'kr');
    f = placeThing(f, 'switch', { x: 16, y: 5 }, 270, 'sw');
    f = { ...f, things: f.things.map((t) => (t.id === 'sw' ? { ...t, links: [{ x: 18, y: 5 }] } : t)) };
    const level = levelOf(f);
    expect(checkPlayable(level, { strict: true }).failures).toEqual([]);
    const bot = playBot(level);
    expect(bot.reason).toBe('Reached the exit: the map is complete.');
    expect(bot.keys).toEqual(['red']);
    expect(bot.doorsOpened).toBeGreaterThanOrEqual(1);
    expect(bot.switchesUsed).toBe(1);
  }, 60000);

  it('does not finish a map whose exit is walled off, nor one whose key is behind its own door', () => {
    const walled = updateCells(twoRooms(), [5 * 40 + 16], (c) => ({ ...c, kind: 'wall' as const, door: null }));
    expect(playBot(levelOf(walled), { maxSeconds: 60 }).finished).toBe(false);
    let f = placeDoor(twoRooms(), { x: 16, y: 5 }, { texture: 'door_metal', key: 'red' });
    f = placeThing(f, 'key_red', { x: 26, y: 4 }, 0, 'kr');
    expect(playBot(levelOf(f), { maxSeconds: 60 }).finished).toBe(false);
  }, 60000);
});

const N = Number(process.env.SFM_PROG_BOT ?? 0);
const SEED = Number(process.env.SFM_PROG_SEED ?? 1);

it.skipIf(!N)(
  `bot plays ${N} generated campaign and co-op maps`,
  () => {
    if (!existsSync('.agents/prog')) mkdirSync('.agents/prog', { recursive: true });
    const file = `.agents/prog/bot-${process.env.SFM_PROG_OUT ?? SEED}.jsonl`;
    writeFileSync(file, '');
    const rng = new Rng(777 + SEED * 104729);
    const themes = allThemes().map((t) => t.id);
    for (let k = 0; k < N; k++) {
      const o = {
        theme: rng.pick(themes),
        mode: rng.chance(0.2) ? ('coop' as const) : ('campaign' as const),
        setting: rng.chance(0.3) ? ('random' as const) : rng.pick(SETTING_IDS),
        size: rng.pick(['small', 'small', 'medium', 'medium', 'large'] as const),
        complexity: rng.int(1, 5),
        difficulty: rng.pick(['easy', 'medium', 'hard', 'insane'] as Difficulty[]),
        boss: rng.chance(0.3),
        maze: rng.chance(0.1),
        code: codeFrom(rng.u32()),
      };
      const r = generateMap(o);
      const check = checkPlayable(r.level, { mode: o.mode, story: storyOf(r), strict: true });
      const t = performance.now();
      const bot = playBot(r.level, { story: storyOf(r), difficulty: o.difficulty });
      appendFileSync(
        file,
        JSON.stringify({
          opts: o,
          genOk: r.ok,
          solverOk: check.ok,
          finishable: !check.failures.some(
            (f) => !['door-to-nowhere', 'door-never-opens', 'item-unreachable', 'switch-does-nothing', 'team-unfair'].includes(f.code),
          ),
          failures: check.failures.map((f) => f.code),
          bot: bot.finished,
          reason: bot.reason,
          seconds: bot.seconds,
          walked: bot.walked,
          explored: bot.explored,
          ms: Math.round(performance.now() - t),
        }) + '\n',
      );
    }
  },
  3_600_000,
);
