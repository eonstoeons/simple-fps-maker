/**
 * SPWNQA baseline (owner spawn spec Phase 14): maps built on purpose to make an unsafe spawn, played in the REAL game
 * (the headless Game: the game's own start, restart, checkpoint, Persistent World Respawn, teleporter and match code).
 * Each test says what SHOULD happen (the player ends somewhere they can play from, judged by spwnqa-oracle.test.ts with
 * the game's own collision); a red test is a bug, logged in tests/BUGS.md as an SPW row.
 * Writes what each case did to .agents/spwnqa/baseline.jsonl (when that folder exists) for the record.
 */
import { appendFileSync, existsSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { defaultSettings } from '../project/defaults';
import { DEFAULT_MULTIPLAYER, type MatchMode } from '../project/multiplayer';
import { addFloor, editFloor, setMapPlayerStart } from '../project/maps';
import { createRoom, placeDoor } from '../project/ops';
import { headlessGame } from '../project/playable/headless';
import { floorHazard } from '../project/powers';
import { emptyStory, type GameEvent } from '../project/story';
import type { Floor, GameSettings, Level, ThingType } from '../project/types';
import type { Game } from './game';
import type { MatchSetup } from './match';
import { hall, inner, judgeAt, judgeFighters, judgeMe, LOOK, push, rock, setCells, where } from './spwnqa-oracle.test';

const LOG = '.agents/spwnqa/baseline.jsonl';
const record = (name: string, data: unknown) => {
  if (existsSync('.agents/spwnqa')) appendFileSync(LOG, JSON.stringify({ name, at: new Date().toISOString(), data }) + '\n');
};

const ev = (id: string, trigger: GameEvent['trigger'], actions: GameEvent['actions'], once = true): GameEvent => ({ id, name: id, trigger, actions, once });
const withEvents = (l: Level, events: GameEvent[]): Level => ({ ...l, story: { ...l.story, events } });
const cpAt = (id: string, x: number, y: number, order: number) => ({ id, type: 'checkpoint' as const, x: x + 0.5, y: y + 0.5, angle: 0, props: { order } });

function settings(mode: 'normal' | 'persistent'): GameSettings {
  const s: GameSettings = { ...defaultSettings('', 'x') };
  delete s.preventResourceSoftlocks;
  s.checkpointRespawn = mode;
  return s;
}
function game(level: Level, mode: 'normal' | 'persistent' = 'normal'): Game {
  const g = headlessGame(level, { settings: settings(mode), story: emptyStory() });
  g.simulate({}, 0.2);
  return g;
}
function stand(g: Game, x: number, y: number, secs = 0.2): void {
  g.teleport(x, y, 0);
  g.simulate({}, secs);
}
/** Die and take the game's own way back (the death screen's "Back to checkpoint", or "Play from the start" when none). */
function dieAndComeBack(g: Game): boolean {
  g.damage(100000);
  const back = g.backToCheckpoint();
  if (!back) g.restart();
  return back;
}

/** From where the player is, walking straight on (the game's own controls) in one of 4 headings reaches floor that does not hurt within 1.5 s. */
function walksOffHazard(g: Game): boolean {
  const I = inner(g);
  const x0 = I.player.x;
  const y0 = I.player.y;
  const z0 = I.player.z;
  for (let k = 0; k < 4; k++) {
    g.teleport(x0, y0, g.state().floor);
    I.player.z = z0;
    I.player.yaw = (k * Math.PI) / 2;
    for (let t = 0; t < 15; t++) {
      g.setCondition(100);
      g.simulate({ forward: 1 }, 0.1);
      const f = I.level.floors[g.state().floor];
      const c = f?.cells[Math.floor(I.player.y) * f.width + Math.floor(I.player.x)];
      if (c && c.kind === 'floor' && !floorHazard(c)) return true;
    }
  }
  return false;
}

/** Same seed for Math.random in every run (effects, spread). */
function seedRandom(seed: number) {
  let s = seed >>> 0;
  vi.spyOn(Math, 'random').mockImplementation(() => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  });
}
afterEach(() => vi.restoreAllMocks());

// ------------------------------------------------------------------------------------------------ the map's own start

describe('SPWNQA geometry: the player start itself is unsafe (the game starts there and restarts there)', () => {
  const cases: [string, (f: Floor) => Floor, [number, number]?][] = [
    ['start inside a wall (a pillar on the start cell)', (f) => setCells(f, [[3, 5]], { kind: 'wall' })],
    ['start inside a corner (walls on the start cell and its neighbours)', (f) => setCells(f, [[3, 5], [2, 5], [3, 4], [2, 4]], { kind: 'wall' })],
    ['start in a room too low to stand in (ceiling 4 above the floor round the start)', (f) => setCells(f, [[2, 4], [3, 4], [4, 4], [2, 5], [3, 5], [4, 5], [2, 6], [3, 6], [4, 6]], { ceilingHeight: 4 })],
    ['start inside a solid prop (a rock on the start)', (f) => push(f, rock('rk', 3, 5))],
    ['start inside a barrel', (f) => push(f, { id: 'bar', type: 'barrel', x: 3.5, y: 5.5 })],
    ['start inside an enemy (a sleeping zombie on the start)', (f) => push(f, { id: 'z', type: 'enemy_zombie', x: 3.5, y: 5.5 })],
    ['start inside a boss', (f) => push(f, { id: 'boss', type: 'enemy_boss', x: 3.5, y: 5.5 })],
    ['start on lava (the start and every cell round it)', (f) => setCells(f, [[2, 4], [3, 4], [4, 4], [2, 5], [3, 5], [4, 5], [2, 6], [3, 6], [4, 6]], { floor: 'floor_lava' })],
    [
      'start in a closed locked doorway (a wall across the hall at x 3, red-key door on the start)',
      (f) => {
        const wall: [number, number][] = [];
        for (let y = 1; y <= 10; y++) if (y !== 5) wall.push([3, y]);
        return placeDoor(setCells(f, wall, { kind: 'wall' }), { x: 3, y: 5 }, { texture: 'door_metal', key: 'red' });
      },
    ],
    [
      'start in a closed switch-only doorway',
      (f) => {
        const wall: [number, number][] = [];
        for (let y = 1; y <= 10; y++) if (y !== 5) wall.push([3, y]);
        return placeDoor(setCells(f, wall, { kind: 'wall' }), { x: 3, y: 5 }, { texture: 'door_metal', key: null, remote: true });
      },
    ],
  ];
  for (const [name, more] of cases)
    it(name, () => {
      const g = game(hall(more));
      const at = where(g);
      const bad = judgeMe(g);
      record(`start: ${name}`, { at, bad });
      expect(bad).toEqual([]);
      // "Play from the start" after a death goes through the same start: it must be as safe.
      g.damage(100000);
      g.restart();
      const atAgain = where(g);
      const again = judgeMe(g);
      record(`restart: ${name}`, { at: atAgain, bad: again });
      expect(again).toEqual([]);
    });

  it('start half inside a wall (a start dragged to x 1.05, against the hall wall at x 0)', () => {
    let level = hall();
    level = { ...level, floors: level.floors.map((f) => ({ ...f, things: f.things.map((t) => (t.type === 'player_start' ? { ...t, x: 1.05 } : t)) })) };
    const g = game(level);
    const at = where(g);
    const bad = judgeMe(g);
    record('start: half inside a wall', { at, bad });
    expect(bad).toEqual([]);
  });

  it('start on a lift that rides off when stepped on (SPWN-ED item 3): the player stays where they can play', () => {
    const g = game(hall((f) => setCells(f, [[3, 5]], { lift: { to: 10, wait: 3, speed: 16, touch: true } })));
    const at = where(g);
    const bad = judgeMe(g, 3);
    record('start: on a touch lift', { at, bad });
    expect(bad).toEqual([]);
  });

  it('start on the upper floor over an Opening painted under it (SPWN-ED item 6): the player starts on the floor it is on, not the one below', () => {
    let level = addFloor(hall((f) => f, [3, 5], 8), 'top').level;
    const top = level.floors[1].id;
    level = editFloor(level, top, (f) => setCells(createRoom({ ...f, things: [] }, { x: 0, y: 0, w: 40, h: 12 }, { ...LOOK, ceilingHeight: 8 }), [[3, 5]], { kind: 'empty' }));
    level = setMapPlayerStart(level, top, { x: 3, y: 5 }, 0);
    const g = game(level);
    const at = where(g);
    const bad = judgeMe(g);
    const floor = g.state().floor;
    record('start: over an opening on the upper floor', { at, floor, bad });
    expect({ floor, bad }).toEqual({ floor: 1, bad: [] });
  });

  it('start at x 5.0 on a cell edge with a wall column at x 4 (the Alt-drag quarter-cell snap, SPWN-ED item 1)', () => {
    let level = hall((f) => setCells(f, [[4, 3], [4, 4], [4, 5], [4, 6], [4, 7]], { kind: 'wall' }));
    level = { ...level, floors: level.floors.map((f) => ({ ...f, things: f.things.map((t) => (t.type === 'player_start' ? { ...t, x: 5.0, y: 5.5 } : t)) })) };
    const g = game(level);
    const at = where(g);
    const bad = judgeMe(g);
    record('start: cell edge against a wall column', { at, bad });
    expect(bad).toEqual([]);
  });
});

// ------------------------------------------------------------------------------------------------ checkpoints, Normal

describe('SPWNQA checkpoints (Normal Checkpoints): coming back to an unsafe checkpoint', () => {
  it('a checkpoint on lava: dying brings the player back onto the lava', () => {
    const lava: [number, number][] = [];
    for (let x = 11; x <= 13; x++) for (let y = 4; y <= 6; y++) lava.push([x, y]);
    const g = game(hall((f) => push(setCells(f, lava, { floor: 'floor_lava' }), cpAt('cp1', 12, 5, 1))));
    expect(floorHazard(inner(g).level.floors[0].cells[5 * 42 + 12])).toBe('lava'); // (the fixture really is lava)
    stand(g, 12.5, 5.5, 0.05);
    expect(g.state().checkpoint).toBe(1);
    stand(g, 20.5, 5.5);
    const back = dieAndComeBack(g);
    const at = where(g);
    const bad = judgeMe(g);
    const near = Math.hypot(g.state().x - 12.5, g.state().y - 5.5) <= 4;
    record('normal: checkpoint on lava', { back, at, bad, cp: g.state().checkpoint, near });
    expect(bad).toEqual([]);
    // Recovery stays with the checkpoint (safe floor is two cells away): its number kept, not the map's start.
    expect({ cp: g.state().checkpoint, near }).toEqual({ cp: 1, near: true });
  });

  it('a checkpoint whose own events show a solid prop on it (events run again on coming back)', () => {
    let level = hall((f) => push(push(f, cpAt('cp1', 12, 5, 1)), rock('rk', 12, 5, true)));
    level = withEvents(level, [ev('drop', { kind: 'checkpoint', thing: 'cp1' } as GameEvent['trigger'], [{ do: 'show', thing: 'rk' }], false)]);
    const g = game(level);
    stand(g, 12.5, 5.5, 0.05);
    stand(g, 20.5, 5.5);
    const back = dieAndComeBack(g);
    g.simulate({}, 0.1);
    const at = where(g);
    const bad = judgeMe(g);
    record('normal: checkpoint event shows a prop on the pad', { back, at, bad });
    expect(bad).toEqual([]);
  });

  it('ten deaths in a row at a checkpoint on lava: each comeback safe, never a death loop', () => {
    const lava: [number, number][] = [];
    for (let x = 11; x <= 13; x++) for (let y = 4; y <= 6; y++) lava.push([x, y]);
    const g = game(hall((f) => push(setCells(f, lava, { floor: 'floor_lava' }), cpAt('cp1', 12, 5, 1))));
    expect(floorHazard(inner(g).level.floors[0].cells[5 * 42 + 12])).toBe('lava'); // (the fixture really is lava)
    stand(g, 12.5, 5.5, 0.05);
    stand(g, 20.5, 5.5);
    const all: string[][] = [];
    for (let i = 0; i < 10; i++) {
      dieAndComeBack(g);
      all.push(judgeMe(g, 3));
    }
    record('normal: ten deaths at a lava checkpoint', all);
    expect(all.filter((b) => b.length)).toEqual([]);
  });
});

// ------------------------------------------------------------------------------------------------ Persistent World Respawn

describe('SPWNQA checkpoints (Persistent World Respawn): the world changed since the checkpoint', () => {
  /**
   * The hall cut by a wall at x 13 with a WINDOW at (13, 5): beyond it (x 14..18) a sealed room with no way in or out.
   * The checkpoint at (12, 5) beside the window. After it is reached, an event drops rocks on it and on every cell
   * round it on the player's side (x 9..12): the nearest free floor in sight is through the window, in the sealed room.
   */
  function windowMap(): Level {
    let level = hall((f) => {
      const wall: [number, number][] = [];
      for (let y = 1; y <= 10; y++) if (y !== 5) wall.push([13, y]);
      for (let y = 1; y <= 10; y++) wall.push([19, y]);
      f = setCells(f, wall, { kind: 'wall' });
      f = setCells(f, [[13, 5]], { kind: 'floor', window: true, floorHeight: 3, ceilingHeight: 9 });
      f = push(f, cpAt('cp1', 12, 5, 1));
      for (let x = 9; x <= 12; x++) for (let y = 2; y <= 9; y++) f = push(f, rock(`r${x}_${y}`, x, y, true));
      return f;
    });
    const fid = level.floors[0].id;
    const rocks = level.floors[0].things.filter((t) => t.id.startsWith('r') && t.type === 'decoration').map((t) => ({ do: 'show' as const, thing: t.id }));
    level = withEvents(level, [ev('cave-in', { kind: 'enter', area: { floor: fid, x: 5, y: 1, w: 2, h: 10 } }, rocks)]);
    return level;
  }

  it('a cave-in buries the checkpoint: the comeback is not through a window into a sealed room', () => {
    const g = game(windowMap(), 'persistent');
    stand(g, 12.5, 5.5, 0.05);
    expect(g.state().checkpoint).toBe(1);
    stand(g, 5.5, 5.5, 0.3); // the cave-in
    const back = dieAndComeBack(g);
    const s = g.state();
    const at = where(g);
    const bad = judgeMe(g);
    record('pwr: buried checkpoint beside a window', { back, at, bad, side: s.x < 13 ? 'player side' : 'sealed room' });
    // Never on the far side of the window (a room with no way out), and never inside the rocks.
    expect({ sealedRoom: s.x > 13, bad }).toEqual({ sealedRoom: false, bad: [] });
  });

  it('the same cave-in: when nothing near the checkpoint is safe, the fallback keeps the world (no silent full restart)', () => {
    const g = game(windowMap(), 'persistent');
    const msgs: string[] = [];
    g.onMessage = (t) => msgs.push(t);
    stand(g, 12.5, 5.5, 0.05);
    stand(g, 5.5, 5.5, 0.3); // the cave-in
    const hidden = (g as unknown as { hiddenThings: Map<string, unknown> }).hiddenThings;
    expect(hidden.has('r9_2')).toBe(false);
    dieAndComeBack(g);
    const at = where(g);
    const bad = judgeMe(g);
    const kept = !hidden.has('r9_2');
    record('pwr: buried checkpoint fallback keeps the world', { at, bad, kept, cp: g.state().checkpoint, msgs });
    // Brief rule 3: earlier checkpoint, then the map start (world as it is), then an honest restart.
    expect({ bad, kept, told: msgs.length > 0 }).toEqual({ bad: [], kept: true, told: true });
  });

  it('the same cave-in with Normal Checkpoints switched on during play: still not into the sealed room', () => {
    const g = game(windowMap(), 'persistent');
    stand(g, 12.5, 5.5, 0.05);
    stand(g, 5.5, 5.5, 0.3);
    // Persistent once (the record is now the world with the rocks), then switched to Normal.
    dieAndComeBack(g);
    g.setCheckpointRespawn('normal');
    stand(g, 6.5, 2.5);
    const back = dieAndComeBack(g);
    const s = g.state();
    const at = where(g);
    const bad = judgeMe(g);
    record('pwr->normal: buried checkpoint beside a window', { back, at, bad });
    expect({ sealedRoom: s.x > 13, bad }).toEqual({ sealedRoom: false, bad: [] });
  });

  /** A pit (floor 12 down, no way up) beside the checkpoint at (12, 5); the cave-in buries the walkway round it. */
  function pitMap(): Level {
    let level = hall((f) => {
      const pit: [number, number][] = [];
      for (let x = 11; x <= 13; x++) for (let y = 7; y <= 9; y++) pit.push([x, y]);
      f = setCells(f, pit, { floorHeight: -12 });
      f = push(f, cpAt('cp1', 12, 5, 1));
      for (let x = 9; x <= 15; x++) for (let y = 1; y <= 6; y++) f = push(f, rock(`r${x}_${y}`, x, y, true));
      return f;
    });
    const fid = level.floors[0].id;
    const rocks = level.floors[0].things.filter((t) => t.id.startsWith('r') && t.type === 'decoration').map((t) => ({ do: 'show' as const, thing: t.id }));
    level = withEvents(level, [ev('cave-in', { kind: 'enter', area: { floor: fid, x: 20, y: 1, w: 2, h: 10 } }, rocks)]);
    return level;
  }

  it('a cave-in buries the checkpoint by a pit: the comeback is not the bottom of a pit with no way out', () => {
    const g = game(pitMap(), 'persistent');
    stand(g, 12.5, 5.5, 0.05);
    expect(g.state().checkpoint).toBe(1);
    stand(g, 20.5, 5.5, 0.3);
    const back = dieAndComeBack(g);
    const s = g.state();
    const at = where(g);
    const bad = judgeMe(g);
    record('pwr: buried checkpoint beside a pit', { back, at, z: s.z, bad });
    expect({ inPit: s.z < -6, bad }).toEqual({ inPit: false, bad: [] });
  });

  it('a checkpoint on lava (Persistent World Respawn): not back onto the lava', () => {
    const lava: [number, number][] = [];
    for (let x = 11; x <= 13; x++) for (let y = 4; y <= 6; y++) lava.push([x, y]);
    const g = game(hall((f) => push(setCells(f, lava, { floor: 'floor_lava' }), cpAt('cp1', 12, 5, 1))), 'persistent');
    expect(floorHazard(inner(g).level.floors[0].cells[5 * 42 + 12])).toBe('lava'); // (the fixture really is lava)
    stand(g, 12.5, 5.5, 0.05);
    stand(g, 20.5, 5.5);
    const back = dieAndComeBack(g);
    const at = where(g);
    const bad = judgeMe(g);
    record('pwr: checkpoint on lava', { back, at, bad });
    expect(bad).toEqual([]);
  });

  it('before any checkpoint, the start is buried by an event: the player is not put inside the rocks ("the map starts again")', () => {
    let level = hall((f) => {
      for (let x = 1; x <= 6; x++) for (let y = 2; y <= 8; y++) f = push(f, rock(`r${x}_${y}`, x, y, true));
      return f;
    });
    const fid = level.floors[0].id;
    const rocks = level.floors[0].things.filter((t) => t.id.startsWith('r') && t.type === 'decoration').map((t) => ({ do: 'show' as const, thing: t.id }));
    level = withEvents(level, [ev('cave-in', { kind: 'enter', area: { floor: fid, x: 20, y: 1, w: 2, h: 10 } }, rocks)]);
    const g = game(level, 'persistent');
    const msgs: string[] = [];
    g.onMessage = (t) => msgs.push(t);
    stand(g, 20.5, 5.5, 0.3);
    const back = dieAndComeBack(g);
    const at = where(g);
    const bad = judgeMe(g);
    record('pwr: start buried, no checkpoint', { back, at, bad, msgs });
    expect(bad).toEqual([]);
  });

  it('an enemy standing on the checkpoint (Persistent): the comeback is beside it, not inside it', () => {
    const g = game(
      hall((f) => push(push(f, cpAt('cp1', 12, 5, 1)), { id: 'z', type: 'enemy_zombie', x: 30.5, y: 5.5 })),
      'persistent',
    );
    stand(g, 12.5, 5.5, 0.05);
    stand(g, 20.5, 5.5);
    g.moveEnemy('z', 12.5, 5.5);
    const back = dieAndComeBack(g);
    const at = where(g);
    const bad = judgeAt(g, inner(g).player, inner(g).playerBody);
    record('pwr: enemy on the checkpoint', { back, at, bad });
    expect(bad).toEqual([]);
  });
});

// ------------------------------------------------------------------------------------------------ teleporters

describe('SPWNQA teleporters: the arrival spot is unsafe', () => {
  const cases: [string, (f: Floor) => Floor][] = [
    ['arrival inside a wall', (f) => setCells(f, [[25, 5]], { kind: 'wall' })],
    ['arrival inside a solid prop', (f) => push(f, rock('rk', 25, 5))],
    ['arrival on lava', (f) => setCells(f, [[24, 4], [25, 4], [26, 4], [24, 5], [25, 5], [26, 5], [24, 6], [25, 6], [26, 6]], { floor: 'floor_lava' })],
  ];
  for (const [name, more] of cases)
    it(name, () => {
      const g = game(
        hall((f) =>
          more(
            push(push(f, { id: 'tp', type: 'teleporter', x: 8.5, y: 5.5, props: { to: 'dst' } }), {
              id: 'dst',
              type: 'teleport_dest',
              x: 25.5,
              y: 5.5,
            }),
          ),
        ),
      );
      stand(g, 8.5, 5.5, 0.2);
      const arrived = Math.abs(g.state().x - 8.5) > 1;
      const at = where(g);
      // Coordinator ruling (11:35): an arrival on a hazard is the author's choice: the player lands there (never refused)
      // and can walk off; only walls, solid things and stuck spots are recovered.
      const lava = name.includes('lava');
      const bad = judgeMe(g).filter((b) => !(lava && /^(hazard|hurt):/.test(b)));
      const off = lava ? walksOffHazard(g) : true;
      record(`teleport: ${name}`, { arrived, at, bad, off });
      expect({ arrived, bad, off }).toEqual({ arrived: true, bad: [], off: true });
    });
});

describe('SPWNQA teleporters: recovery must not block the way on', () => {
  it('the only way on is a teleporter whose arrival is in a lava pool: the player still gets across and can walk off the lava', () => {
    const pool: [number, number][] = [];
    for (let x = 24; x <= 26; x++) for (let y = 4; y <= 6; y++) pool.push([x, y]);
    const wall: [number, number][] = [];
    for (let y = 1; y <= 10; y++) wall.push([20, y]);
    const g = game(
      hall((f) =>
        push(push(setCells(setCells(f, wall, { kind: 'wall' }), pool, { floor: 'floor_lava' }), { id: 'tp', type: 'teleporter', x: 10.5, y: 5.5, props: { to: 'dst' } }), {
          id: 'dst',
          type: 'teleport_dest',
          x: 25.5,
          y: 5.5,
        }),
      ),
    );
    const msgs: string[] = [];
    g.onMessage = (t) => msgs.push(t);
    stand(g, 10.5, 5.5, 0.2);
    const across = g.state().x > 20;
    const at = where(g);
    // (Ruling 11:35: landing on the lava is the author's choice; the player must get across and be able to walk off it.)
    const bad = judgeMe(g, 0.5).filter((b) => !/^(hazard|hurt):/.test(b));
    const off = walksOffHazard(g);
    record('teleport: only way on, arrival in a lava pool', { across, at, bad, off, msgs });
    expect({ across, bad, off }).toEqual({ across: true, bad: [], off: true });
  });
});

// ------------------------------------------------------------------------------------------------ multiplayer

function arena(marks: [ThingType, number, number][], more: (f: Floor) => Floor = (f) => f): Level {
  return hall((f) => {
    for (const [t, x, y] of marks) f = push(f, { id: `${t}_${x}_${y}`, type: t, x: x + 0.5, y: y + 0.5 });
    return more(f);
  }, [19, 5]);
}
function setup(mode: MatchMode, bots: number, teams: number[] = []): MatchSetup {
  const s = { ...structuredClone(DEFAULT_MULTIPLAYER), enabled: true };
  return {
    mode,
    role: 'host',
    online: false,
    localSlot: 0,
    roster: [
      { slot: 0, name: 'Me', color: 0, team: mode === 'team' ? (teams[0] ?? 0) : -1, bot: false },
      ...Array.from({ length: bots }, (_, i) => ({
        slot: i + 1,
        name: `Bot ${i + 1}`,
        color: i + 1,
        team: mode === 'team' ? (teams[i + 1] ?? (i + 1) % 2) : -1,
        bot: true,
        skill: 'normal' as const,
      })),
    ],
    settings: s,
  };
}

describe('SPWNQA multiplayer: starts that are unsafe or shared', () => {
  it('deathmatch: starts in a wall, in a prop and on lava are never where anyone appears', () => {
    seedRandom(7);
    const level = arena(
      [
        ['start_dm', 4, 3],
        ['start_dm', 34, 3],
        ['start_dm', 4, 8],
        ['start_dm', 34, 8],
        ['start_dm', 19, 2],
        ['start_dm', 19, 9],
      ],
      (f) => push(setCells(setCells(f, [[4, 3]], { kind: 'wall' }), [[33, 7], [34, 7], [35, 7], [33, 8], [34, 8], [35, 8], [33, 9], [34, 9], [35, 9]], { floor: 'floor_lava' }), rock('rk', 34, 3)),
    );
    const g = headlessGame(level, { match: setup('deathmatch', 5) });
    const seen: { slot: number; at: string; bad: string[] }[] = [];
    seen.push(...judgeFighters(g).filter((f) => f.bad.length));
    // The local player dies and comes back 12 times (the game's own comeback).
    for (let i = 0; i < 12; i++) {
      g.damage(100000);
      g.respawnLocal();
      const bad = judgeAt(g, inner(g).player, inner(g).playerBody);
      // AUD-8: where the player came back (as judgeFighters writes it); 'at' was never defined, so a bad start threw instead.
      const p = inner(g).player;
      if (bad.length) seen.push({ slot: 0, at: `${p.x.toFixed(2)},${p.y.toFixed(2)},${p.z.toFixed(2)}`, bad });
    }
    record('deathmatch: unsafe starts', seen);
    expect(seen).toEqual([]);
  });

  it('team: one red start, three red players: nobody appears inside a team mate', () => {
    seedRandom(8);
    const level = arena([
      ['start_red', 4, 5],
      ['start_blue', 34, 3],
      ['start_blue', 34, 5],
      ['start_blue', 34, 7],
    ]);
    const g = headlessGame(level, { match: setup('team', 5, [0, 0, 0, 1, 1, 1]) });
    const I = inner(g);
    const live = I.fighters.filter((f) => !f.dead);
    const pts = live.map((f) => ({ slot: f.slot, team: f.team, p: f === I.me ? I.player : f.p }));
    const overlaps: string[] = [];
    for (let i = 0; i < pts.length; i++)
      for (let j = i + 1; j < pts.length; j++) if (Math.hypot(pts[i].p.x - pts[j].p.x, pts[i].p.y - pts[j].p.y) < 0.5) overlaps.push(`${pts[i].slot}&${pts[j].slot}`);
    const bad = judgeFighters(g).filter((f) => f.bad.length);
    record('team: one red start for three', { overlaps, bad, at: pts.map((q) => `${q.slot}:${q.team}@${q.p.x.toFixed(1)},${q.p.y.toFixed(1)}`) });
    expect({ overlaps, bad }).toEqual({ overlaps: [], bad: [] });
  });

  it('deathmatch with too few starts: the made-up open-floor starts are never inside solid props', () => {
    seedRandom(9);
    const level = arena([['start_dm', 4, 5]], (f) => {
      for (let x = 2; x <= 37; x += 2) for (let y = 2; y <= 9; y += 2) if (!(x === 4 && y === 5)) f = push(f, rock(`p${x}_${y}`, x, y));
      return f;
    });
    const g = headlessGame(level, { match: setup('deathmatch', 5) });
    const bad = judgeFighters(g).filter((f) => f.bad.length);
    record('deathmatch: made-up starts among props', bad);
    expect(bad).toEqual([]);
  });

  it('co-op with no co-op starts: players placed round the start are never inside solid props', () => {
    seedRandom(10);
    const level = arena([], (f) => {
      for (const [x, y] of [
        [18, 5],
        [20, 5],
        [19, 4],
        [19, 6],
        [18, 4],
        [20, 6],
      ] as [number, number][])
        f = push(f, rock(`p${x}_${y}`, x, y));
      return f;
    });
    const g = headlessGame(level, { match: setup('coop', 3) });
    const bad = judgeFighters(g).filter((f) => f.bad.length);
    record('coop: made-up starts among props', bad);
    expect(bad).toEqual([]);
  });

  it('co-op late join: the player who joins beside the host is never put inside a solid prop next to the host', () => {
    seedRandom(12);
    const level = arena([], (f) => {
      for (const [x, y] of [
        [18, 4],
        [19, 4],
        [20, 4],
        [18, 5],
        [20, 5],
        [18, 6],
        [19, 6],
        [20, 6],
      ] as [number, number][])
        f = push(f, rock(`p${x}_${y}`, x, y));
      return f;
    });
    const m = { ...setup('coop', 0), online: true };
    const g = headlessGame(level, { match: m });
    g.simulate({}, 0.5);
    const got = g.fighterJoined({ slot: 1, name: 'Late', color: 1, team: -1, bot: false });
    const bad = got ? judgeAt(g, got.spawn, null) : ['no spawn'];
    record('coop: late join beside the host among props', { spawn: got?.spawn, bad });
    expect(bad).toEqual([]);
  });

  it('a bot taking a teleporter whose arrival faces a wall is not put inside the wall', () => {
    seedRandom(13);
    const level = arena(
      [
        ['start_dm', 4, 3],
        ['start_dm', 4, 8],
      ],
      (f) =>
        push(push(setCells(f, [[24, 4], [24, 5], [24, 6]], { kind: 'wall' }), { id: 'tp', type: 'teleporter', x: 10.5, y: 5.5, props: { to: 'dst' } }), {
          id: 'dst',
          type: 'teleport_dest',
          x: 25.5,
          y: 5.5,
          angle: 180,
        }),
    );
    const g = headlessGame(level, { match: setup('deathmatch', 1) });
    const I = inner(g);
    const bot = I.fighters.find((f) => f.slot === 1)!;
    bot.p.x = 10.5;
    bot.p.y = 5.5;
    bot.body.x = 10.5;
    bot.body.y = 5.5;
    g.simulate({}, 1 / 30);
    const moved = Math.hypot(bot.p.x - 10.5, bot.p.y - 5.5) > 3;
    const bad = judgeAt(g, bot.p, bot.body);
    record('bot teleport arrival facing a wall', { moved, at: `${bot.p.x.toFixed(2)},${bot.p.y.toFixed(2)},${bot.p.z.toFixed(2)}`, bad });
    expect({ moved, bad }).toEqual({ moved: true, bad: [] });
  });

  it('horde: an enemy standing on the start when the player comes back: not inside it', () => {
    seedRandom(11);
    const level = arena([
      ['horde_spawn', 34, 2],
      ['horde_spawn', 34, 9],
    ]);
    const g = headlessGame(level, { match: setup('horde', 0) });
    // Let the first wave come in.
    let id: string | null = null;
    for (let t = 0; t < 40 && !id; t += 0.5) {
      g.setCondition(100);
      g.simulate({}, 0.5);
      id = g.state().enemies.find((e) => e.mode !== 'dead')?.id ?? null;
    }
    expect(id).not.toBeNull();
    g.damage(100000);
    g.moveEnemy(id!, 19.5, 5.5);
    g.respawnLocal();
    const at = where(g);
    const bad = judgeAt(g, inner(g).player, inner(g).playerBody);
    record('horde: enemy on the start at comeback', { at, bad });
    expect(bad).toEqual([]);
  });
});
