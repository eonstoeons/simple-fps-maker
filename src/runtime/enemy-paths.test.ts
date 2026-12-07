/**
 * Enemies finding their way: down "next-floor" stairs from the floor above,
 * round deep water (non-swimmers), and as close as they can get to a player
 * on a ledge they cannot climb.
 */
import { describe, expect, it } from 'vitest';
import { createLevel } from '../project/defaults';
import { addFloor, editFloor } from '../project/maps';
import { createRoom, createStairs, placeThing, updateCells } from '../project/ops';
import { newDialogue, newLine } from '../project/dialogue';
import { thinnedEnemies } from '../project/rules';
import { emptyLevelStory, emptyStory, newEvent, newObjective } from '../project/story';
import type { Thing, ThingType } from '../project/types';
import { CLASSIC_HEIGHTS, validateLevel, validateStory } from '../project/validate';
import { buildSpace, spanAt } from '../project/space';
import { ENEMY_DEFS, EnemyBrain, enemyEye, makeEnemy, type Enemy, type EnemyHost, type Target } from './enemies';
import { FAR, Nav } from './nav';
import { Mover, type Moving, type PlayerState } from './player';
import { makeBot, thinkBot, type BotHost } from './bots';
import { makeFighter } from './fighters';

const tex = { wall: 'wall_concrete', floor: 'floor_concrete', ceiling: 'ceil_panels' };

function stairsLevel() {
  let level = createLevel('t', 16, 16);
  level = addFloor(level, 'top').level;
  const [f0, f1] = level.floors;
  level = editFloor(level, f0.id, (f) =>
    createStairs(
      createRoom(f, { x: 0, y: 0, w: 16, h: 16 }, { ...tex, ceilingHeight: 8 }),
      { x: 3, y: 4 },
      { x: 7, y: 4 },
      { width: 1, stepHeight: 2, direction: 'up', step: 'trim_step', ...tex, targetHeight: f1.elevation },
    ),
  );
  level = editFloor(level, f1.id, (f) => createRoom(f, { x: 0, y: 0, w: 16, h: 16 }, { ...tex, ceilingHeight: 8 }));
  return level;
}

describe('enemies on next-floor stairs', () => {
  // Big creatures (the Warlord, library ones) walk 0.45 wide (see WALK_RADIUS in game.ts). The stairwell is x 3 to 7 on row 4.
  for (const [what, r, x0, y0] of [
    ['a zombie', 0.3, 12.5, 12.5],
    ['a zombie beside the stairwell', 0.3, 5.5, 6.5],
    ...(
      [
        [12.5, 12.5],
        [5.5, 6.5],
        [5.5, 2.5],
        [3.5, 6.5],
        [3.5, 2.5],
        [6.5, 5.5],
        [1.5, 4.5],
        [9.5, 4.5],
      ] as const
    ).map(([x, y]) => [`a big creature at (${x}, ${y})`, 0.45, x, y] as const),
  ] as const)
    it(`${what} on the upper floor walks down the stairs the distance map sends it to`, () => {
      const level = stairsLevel();
      const space = buildSpace(level);
      const up = level.floors[1].elevation;
      // The player waits downstairs at (12.5, 10.5).
      const nav = new Nav(space);
      nav.build(spanAt(space, 12, 10, 0.01), () => false);
      const mover = new Mover(space, () => []);
      // On the upper floor, walking the way the map says, as the game does.
      const e: Moving = { x: x0, y: y0, z: up, vz: 0, onGround: true };
      const body = { x: e.x, y: e.y, z: e.z, r, h: 6.2, solid: true };
      let reached = false;
      for (let i = 0; i < 60 * 30; i++) {
        const span = spanAt(space, Math.floor(e.x), Math.floor(e.y), e.z + 0.01);
        const goal = nav.next(span, e);
        if (!goal) {
          reached = nav.dist[span] === 0;
          break;
        }
        const dx = goal.x - e.x;
        const dy = goal.y - e.y;
        const len = Math.hypot(dx, dy);
        const step = Math.min(1.3 / 60, len);
        if (len > 1e-6) mover.move(e, (dx / len) * step, (dy / len) * step, 1 / 60, body);
        else mover.move(e, 0, 0, 1 / 60, body);
      }
      expect(reached || e.z < 1, `the zombie got downstairs within 30 s (it ended at ${e.x.toFixed(2)}, ${e.y.toFixed(2)}, z ${e.z.toFixed(1)})`).toBe(true);
    });
});

describe('distance maps', () => {
  /** A room 20 x 12 with a 2 x 2 ledge `ledge` steps high at (8, 8). */
  function ledgeLevel(ledge: number) {
    let level = createLevel('t', 24, 16);
    const f0 = level.floors[0];
    level = editFloor(level, f0.id, (f) => {
      const room = createRoom(f, { x: 4, y: 4, w: 20, h: 10 }, { ...tex, ceilingHeight: 16 });
      const cells = [8 + 8 * 24, 9 + 8 * 24, 8 + 9 * 24, 9 + 9 * 24];
      return updateCells(room, cells, (c) => ({ ...c, floorHeight: ledge }));
    });
    return level;
  }

  for (const [fx, fy] of [
    [15, 8],
    [18, 11],
    [12, 12],
  ] as const)
    it(`with "around" on, an enemy at (${fx}, ${fy}) that cannot climb onto the player's ledge comes round to the foot nearest them`, () => {
      const space = buildSpace(ledgeLevel(3));
      // The player at the north-west corner of the ledge (cell 8, 8).
      const player = spanAt(space, 8, 8, 3.01);
      const zombie = spanAt(space, fx, fy, 0.01);
      const plain = new Nav(space);
      plain.build(player, () => false);
      expect(plain.dist[zombie], 'no walking way up a 3-step ledge').toBe(FAR);
      const around = new Nav(space);
      around.build(player, () => false, 400, true);
      expect(around.dist[zombie]).toBeLessThan(FAR);
      let at = zombie;
      for (let i = 0; i < 40; i++) {
        const n = around.next(at);
        if (!n) break;
        at = n.span;
      }
      const c = space.column[at];
      const x = c % space.width;
      const y = (c - x) / space.width;
      // Right beside the player's own cell, not stuck by another side of the ledge.
      expect(`${x},${y}`).toMatch(/^(7,8|8,7)$/);
    });

  it('a flying (hearing) map ignores step heights', () => {
    const space = buildSpace(ledgeLevel(3));
    const hear = new Nav(space, true);
    hear.build(spanAt(space, 8, 8, 3.01), () => false, 18);
    expect(hear.dist[spanAt(space, 15, 8, 0.01)]).toBeLessThanOrEqual(18);
  });

  it('the dry map for non-swimmers goes round deep water, and still leads out of it', () => {
    // A room with a deep channel across it (x 10..12, y 5..11), dry at y 12..13.
    let level = createLevel('t', 24, 16);
    const f0 = level.floors[0];
    level = editFloor(level, f0.id, (f) => {
      const room = createRoom(f, { x: 4, y: 4, w: 14, h: 11 }, { ...tex, ceilingHeight: 16 });
      const cells: number[] = [];
      for (let y = 5; y <= 11; y++) for (let x = 10; x <= 12; x++) cells.push(y * 24 + x);
      return updateCells(room, cells, (c) => ({ ...c, floorHeight: -8, water: { depth: 8, color: 'murky' as const } }));
    });
    const space = buildSpace(level);
    const deep = (s: number) => !Number.isNaN(space.swimTop[s]);
    const pool = spanAt(space, 11, 8, -7.99);
    expect(deep(pool), 'the channel is deep water').toBe(true);
    const player = spanAt(space, 6, 8, 0.01);
    const dry = new Nav(space, 'dry');
    dry.build(player, () => false, 400, true);
    // From the far side: the first steps never go into the water.
    let at = spanAt(space, 15, 8, 0.01);
    expect(dry.dist[at]).toBeLessThan(FAR);
    for (let i = 0; i < 60; i++) {
      const n = dry.next(at);
      if (!n) break;
      expect(deep(n.span), 'a non-swimmer is never sent into deep water').toBe(false);
      at = n.span;
    }
    expect(dry.dist[at]).toBe(0);
    // One that fell in can climb out.
    expect(dry.dist[pool]).toBeLessThan(FAR);
  });
});

/** A flat open world with no walls: the brain's view of the game. */
function world(player: { x: number; y: number }, lineClear: EnemyHost['lineClear'] = () => true, walledIn = false) {
  const p: PlayerState = { x: player.x, y: player.y, z: 0, vz: 0, yaw: 0, pitch: 0, onGround: true, eyeZ: 5 };
  const target: Target = { p, dead: false };
  let seed = 11;
  const hits: number[] = [];
  const thrown: string[] = [];
  const host: EnemyHost = {
    target: () => target,
    nav: { dist: new Int32Array([5]), next: () => null, away: () => null } as unknown as Nav,
    rand: () => (seed = (seed * 16807) % 2147483647) / 2147483647,
    lineClear,
    moveEnemy: (e, dx, dy) => {
      if (walledIn) return false;
      e.x += dx;
      e.y += dy;
      return dx !== 0 || dy !== 0;
    },
    spanOf: () => 0,
    openDoorFor: () => {},
    columnAt: () => 0,
    hurtTarget: (_e, _t, amount) => hits.push(amount),
    bullet: () => {},
    throwFireball: (_e, _t, _s, missile) => thrown.push(missile ?? 'fire'),
    missChance: () => 0,
    sound: () => {},
  };
  const brain = new EnemyBrain(host);
  return { p, brain, hits, thrown };
}

const stats = (speed: number) => ({ health: 100, damage: 10, speed, aggression: 50, sight: 20 });

describe('the enemy brain', () => {
  for (const [kind, gap] of [
    ['demon', 1.3],
    ['boss', 1.7],
    ['alien', 0.9],
  ] as const)
    it(`a ${kind} with no attack that fits ${gap} units away moves until one does, and attacks`, () => {
      const w = world({ x: 10, y: 10 });
      const e = makeEnemy('e', kind, stats(3), 10 + gap, 10, 0, 180, false);
      w.brain.wake(e);
      let closest = Infinity;
      let farthest = 0;
      for (let i = 0; i < 60 * 8 && !w.hits.length && !w.thrown.length; i++) {
        w.brain.update(e, 1 / 60);
        const d = Math.hypot(e.x - 10, e.y - 10);
        closest = Math.min(closest, d);
        farthest = Math.max(farthest, d);
      }
      expect(w.hits.length + w.thrown.length, `it attacked (came to ${closest.toFixed(2)}, went back to ${farthest.toFixed(2)})`).toBeGreaterThan(0);
    });

  it('an enemy left chasing without having noticed anyone (after a cutscene walk) stands still', () => {
    const w = world({ x: 30, y: 10 });
    const e = makeEnemy('e', 'zombie', stats(3), 10, 10, 0, 180, true);
    e.mode = 'chase';
    for (let i = 0; i < 60; i++) w.brain.update(e, 1 / 60);
    expect(e.mode).toBe('idle');
    expect(e.x).toBe(10);
  });

  it('a hound set to speed 0 does not pounce', () => {
    const w = world({ x: 10, y: 10 });
    const e = makeEnemy('e', 'hound', stats(0), 12.5, 10, 0, 180, false);
    w.brain.wake(e);
    let leapt = false;
    for (let i = 0; i < 60 * 5; i++) {
      w.brain.update(e, 1 / 60);
      leapt ||= !!e.leap;
    }
    expect(leapt).toBe(false);
    expect(e.x).toBe(12.5);
  });

  // A wall from x 12 to 13, with a large window in it from height 3 to 7 (the only way through).
  const windowLine: EnemyHost['lineClear'] = (ax, _ay, az, bx, _by, bz) => {
    for (let i = 0; i <= 400; i++) {
      const x = ax + ((bx - ax) * i) / 400;
      const z = az + ((bz - az) * i) / 400;
      if (x >= 12 && x < 13 && (z < 3 || z >= 7)) return false;
    }
    return true;
  };

  it('the Warlord behind a window sees the player through it, and shoots through it rather than over it', () => {
    const w = world({ x: 9.5, y: 8.5 }, windowLine);
    const e = makeEnemy('e', 'boss', stats(3), 17.5, 8.5, 0, 180, false);
    expect(windowLine(e.x, e.y, enemyEye(e, 0.85), w.p.x, w.p.y, w.p.eyeZ), 'its eyes (11 steps up) are above the window').toBe(false);
    expect(w.brain.sees(e, w.p)).toBe(true);
    const chest = w.p.z + 6 * 0.55;
    const line = w.brain.shootFrom(e, w.p, 0.7, chest);
    expect(line).not.toBeNull();
    expect(windowLine(e.x, e.y, line!.from, w.p.x, w.p.y, line!.to), `the shot from height ${line!.from} goes through the window`).toBe(true);
    w.brain.wake(e);
    for (let i = 0; i < 60 * 10 && !w.thrown.length; i++) w.brain.update(e, 1 / 60);
    expect(w.thrown.length, 'it fired at the player').toBeGreaterThan(0);
  });

  it('a short one (the hell crawler, 2.4 steps) behind the window fires over the sill, at the head', () => {
    const w = world({ x: 9.5, y: 8.5 }, windowLine);
    const e = makeEnemy('e', 'demon_hell_crawler', stats(3), 17.5, 8.5, 0, 180, false);
    const line = w.brain.shootFrom(e, w.p, 0.7, w.p.z + 6 * 0.55);
    expect(line, 'a clear line over the sill').not.toBeNull();
    expect(windowLine(e.x, e.y, line!.from, w.p.x, w.p.y, line!.to)).toBe(true);
    w.brain.wake(e);
    for (let i = 0; i < 60 * 10 && !w.thrown.length; i++) w.brain.update(e, 1 / 60);
    expect(w.thrown.length, 'it fired at the player').toBeGreaterThan(0);
  });

  for (const [kind, gap] of [
    ['alien', 0.7],
    ['alien_sniper', 1.5],
    ['ppl_rocket_soldier', 0.8],
    ['robot_missile_turret', 0.8],
  ] as const)
    it(`a ${kind} that cannot step back (walled in, or never moves) fires at a player ${gap} away, inside its least range`, () => {
      const w = world({ x: 10, y: 10 }, () => true, true);
      const e = makeEnemy('e', kind, stats(3), 10 + gap, 10, 0, 180, false);
      w.brain.wake(e);
      for (let i = 0; i < 60 * 10 && !w.thrown.length && !w.hits.length; i++) w.brain.update(e, 1 / 60);
      expect(w.thrown.length + w.hits.length, 'it fought').toBeGreaterThan(0);
    });

  it('a hound does not pounce at a player behind a window (it would only hit the wall)', () => {
    const w = world({ x: 10.5, y: 8.5 }, windowLine);
    const e = makeEnemy('e', 'hound', stats(0.01), 13.6, 8.5, 0, 180, false);
    w.brain.wake(e);
    let leapt = false;
    for (let i = 0; i < 60 * 5; i++) {
      w.brain.update(e, 1 / 60);
      leapt ||= !!e.leap;
    }
    expect(leapt).toBe(false);
  });

  it('a tall enemy looks and shoots from under the ceiling', () => {
    const boss = makeEnemy('b', 'boss', stats(3), 5, 5, 0, 0, false);
    expect(enemyEye(boss, 0.85)).toBeCloseTo(13 * 0.85);
    expect(enemyEye(boss, 0.85, 8)).toBeLessThan(8);
    expect(enemyEye(boss, 0.7, 6)).toBeLessThan(6);
    const zombie: Enemy = makeEnemy('z', 'zombie', stats(3), 5, 5, 0, 0, false);
    expect(enemyEye(zombie, 0.85, 8)).toBeCloseTo(6.2 * 0.85);
  });
});

describe('the enemy count leaving enemies out (Easy)', () => {
  /** A room with 16 zombies, z0 to z15. */
  function crowd(props: Thing['props'] = {}) {
    let level = createLevel('t', 24, 16);
    level = editFloor(level, level.floors[0].id, (f) => {
      let g = createRoom(f, { x: 2, y: 2, w: 20, h: 10 }, tex);
      for (let i = 0; i < 16; i++) g = placeThing(g, 'enemy_zombie', { x: 4 + i, y: 6 }, 0, `z${i}`, props);
      return g;
    });
    return level;
  }

  it('keeps every enemy a dialogue line waits for', () => {
    const level = crowd();
    const ids = level.floors[0].things.map((t) => t.id);
    expect(ids.length).toBe(16);
    expect(thinnedEnemies(level, null, 'easy', 75).size, 'without the dialogue, some are left out').toBeGreaterThan(0);
    const story = {
      ...emptyStory(),
      dialogues: [newDialogue('d', { lines: ids.map((thing) => newLine({ text: 'Got one', when: { if: 'killed', thing } })) })],
    };
    expect([...thinnedEnemies(level, story, 'easy', 75)]).toEqual([]);
  });

  it('never leaves out every enemy of a map whose story waits for every enemy to be defeated', () => {
    const level = crowd();
    expect(thinnedEnemies(level, null, 'easy', 0).size).toBe(16);
    const waits = { ...level, story: { ...emptyLevelStory(), events: [newEvent('Cleared', 'all_killed')] } };
    expect(thinnedEnemies(waits, null, 'easy', 0).size, 'one stays').toBe(15);
    const objective = { ...level, story: { ...emptyLevelStory(), objectives: [newObjective('Clear it', 'kill_all')] } };
    expect(thinnedEnemies(objective, null, 'easy', 0).size).toBe(15);
  });

  it('the map check warns about an enemy the story waits for that its own tick boxes leave out', () => {
    const level = crowd({ easy: false });
    const story = { ...emptyStory(), dialogues: [newDialogue('d', { lines: [newLine({ text: 'Got it', when: { if: 'killed', thing: 'z3' } })] })] };
    const ids = validateStory(level, story).map((p) => `${p.severity} ${p.id}`);
    expect(ids).toContain('warning story-enemy-left-out:z3');
    expect(ids.filter((id) => id.includes('story-enemy-left-out')).length, 'only the one the story names').toBe(1);
  });
});

describe('very tall creatures in low rooms (the map check)', () => {
  const check = (ceilingHeight: number, type: Exclude<ThingType, 'player_start'>) => {
    let level = createLevel('t', 16, 16);
    level = editFloor(level, level.floors[0].id, (f) =>
      placeThing(createRoom(f, { x: 1, y: 1, w: 12, h: 12 }, { ...tex, ceilingHeight }), type, { x: 6, y: 6 }, 0, 'big'),
    );
    return validateLevel(level, () => true).map((p) => `${p.severity} ${p.id}`);
  };

  it('points out a Warlord or a T-rex in a standard room, and not in a room tall enough', () => {
    expect(check(8, 'enemy_boss')).toContain('info enemy-too-tall:big');
    expect(check(14, 'enemy_boss')).not.toContain('info enemy-too-tall:big');
    expect(check(8, 'enemy_demon'), 'a demon (7.8 steps) fits a standard room').not.toContain('info enemy-too-tall:big');
    expect(check(8, 'enemy_trex')).toContain('info enemy-too-tall:big');
    expect(check(24, 'enemy_trex')).not.toContain('info enemy-too-tall:big');
    expect(check(8, 'enemy_zombie')).not.toContain('info enemy-too-tall:big');
  });

  it('says how tall to one decimal, "a" or "an", and a boss by its name', () => {
    const say = (type: Exclude<ThingType, 'player_start'>) => {
      let level = createLevel('t', 16, 16);
      level = editFloor(level, level.floors[0].id, (f) =>
        placeThing(createRoom(f, { x: 1, y: 1, w: 12, h: 12 }, { ...tex, ceilingHeight: 8 }), type, { x: 6, y: 6 }, 0, 'big'),
      );
      return validateLevel(level, () => true).find((p) => p.id === 'enemy-too-tall:big')?.message ?? '';
    };
    expect(say('enemy_boss')).toBe('A Warlord is 13 steps tall, but its room is only 8 steps high.');
    expect(say('enemy_fantasy_troll')).toMatch(/is 8\.4 steps tall, but its room is only 8 steps high/);
    expect(say('enemy_elephant')).toMatch(/^An elephant is/);
  });

  it('knows how tall every classic enemy is', () => {
    for (const [id, d] of Object.entries(ENEMY_DEFS)) expect(CLASSIC_HEIGHTS[`enemy_${id}`], id).toBe(d.height);
  });
});

describe('bots on next-floor stairs', () => {
  for (const [x0, y0] of [
    [5.5, 6.5],
    [3.5, 2.5],
    [12.5, 12.5],
  ] as const)
    it(`a bot at (${x0}, ${y0}) on the upper floor walks down the stairs to a spot downstairs`, () => {
      const level = stairsLevel();
      const space = buildSpace(level);
      const up = level.floors[1].elevation;
      const mover = new Mover(space, () => []);
      const f = makeFighter(1, 'Bot', 0, -1, 'bot', { x: x0, y: y0, z: up, vz: 0, yaw: 0, pitch: 0, onGround: true, eyeZ: up });
      const b = makeBot('normal', ['pistol']);
      let time = 0;
      // Nothing to fight or pick up: it wanders to the one spot it knows, downstairs.
      const host: BotHost = {
        space,
        mode: 'deathmatch',
        get time() {
          return time;
        },
        rand: () => 0.5,
        fighters: () => [f],
        enemies: () => [],
        isFoe: () => false,
        lineClear: () => true,
        move: (g, dx, dy, dt) => {
          mover.move(g.p, dx, dy, dt, g.body);
          g.body.x = g.p.x;
          g.body.y = g.p.y;
          g.body.z = g.p.z;
        },
        jump: (g) => mover.jump(g.p),
        spanAt: (x, y, z) => spanAt(space, Math.floor(x), Math.floor(y), z),
        blocked: () => false,
        openDoorAt: () => {},
        items: () => [],
        fire: () => {},
        rate: () => 1,
        roamSpots: () => [{ x: 12.5, y: 10.5, z: 0 }],
        catchUp: () => false,
      };
      for (let i = 0; i < 60 * 30 && f.p.z > 1; i++) {
        thinkBot(host, f, b, 1 / 60);
        time += 1 / 60;
      }
      expect(f.p.z, `it got downstairs within 30 s (it ended at ${f.p.x.toFixed(2)}, ${f.p.y.toFixed(2)}, z ${f.p.z.toFixed(1)})`).toBeLessThan(1);
    });
});

describe('chasing down next-floor stairs (the whole brain, as in the game)', () => {
  for (const [kind, x0, y0] of [
    ['zombie', 12.5, 12.5],
    ['zombie', 5.5, 6.5],
    ['boss', 5.5, 6.5],
    ['boss', 5.5, 2.5],
    ['boss', 9.5, 4.5],
  ] as const)
    it(`a ${kind} at (${x0}, ${y0}) upstairs gets down to the player`, () => {
      const level = stairsLevel();
      const space = buildSpace(level);
      const p: PlayerState = { x: 12.5, y: 10.5, z: 0, vz: 0, yaw: 0, pitch: 0, onGround: true, eyeZ: 5 };
      const target: Target = { p, dead: false };
      const nav = new Nav(space);
      nav.build(spanAt(space, 12, 10, 0.01), () => false, 400, true);
      const mover = new Mover(space, () => []);
      // As the game moves them: big ones walk 0.45 wide, and one that did not walk still falls.
      const walk = (e: Enemy, dx: number, dy: number, dt: number) => {
        const r = e.body.r;
        e.body.r = Math.min(r, 0.45);
        const m = mover.move(e, dx, dy, dt, e.body);
        e.body.r = r;
        return m;
      };
      let moved = false;
      let seed = 7;
      const host: EnemyHost = {
        target: () => target,
        nav,
        rand: () => (seed = (seed * 16807) % 2147483647) / 2147483647,
        lineClear: () => false,
        moveEnemy: (e, dx, dy, dt) => {
          moved = true;
          return walk(e, dx, dy, dt);
        },
        crowded: () => false,
        spanOf: (e) => spanAt(space, Math.floor(e.x), Math.floor(e.y), e.z + 0.01),
        openDoorFor: () => {},
        columnAt: () => 0,
        hurtTarget: () => {},
        bullet: () => {},
        throwFireball: () => {},
        missChance: () => 0,
        sound: () => {},
      };
      const brain = new EnemyBrain(host);
      const e = makeEnemy('e', kind, stats(3), x0, y0, level.floors[1].elevation, 180, false);
      brain.wake(e);
      for (let i = 0; i < 60 * 30 && e.z > 0.5; i++) {
        moved = false;
        brain.update(e, 1 / 60);
        if (!moved) walk(e, 0, 0, 1 / 60);
      }
      expect(e.z, `it got downstairs within 30 s (it ended at ${e.x.toFixed(2)}, ${e.y.toFixed(2)}, height ${e.z.toFixed(1)})`).toBeLessThan(0.5);
    });
});
