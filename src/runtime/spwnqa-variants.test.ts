/**
 * SPWNQA re-verify variants (owner spawn spec Phase 14, verification): cases NEAR the ones SPWN-RT fixed, so a fix that
 * only covers the exact repro shows up. Each is played in the REAL game (the headless Game) and judged by
 * spwnqa-oracle.test.ts. Writes what each case did to .agents/spwnqa/variants.jsonl (when that folder exists).
 *   A  starts in a bad patch (SPW-2, SPW-4, SPW-15): two rings of lava, acid, a hazard set on a plain floor, a dead-end
 *      crawl lower than the player, a room just too low, a wall start ringed by lava.
 *   B  checkpoint events that show a solid thing (SPW-8): in Persistent World Respawn, a rock half on the pad, the pad and
 *      every cell round it.
 *   C  Persistent World Respawn fallback (SPW-16): the later checkpoint buried; the earlier one keeps the world.
 *   D  teleporter arrivals (SPW-14, ruling 11:35): acid, a rock on a lava landing, two rings of lava, lava under a low roof,
 *      deep water (SPWN-RT 12:00: kept as the author's choice too).
 *   E  the fallback never strands the player behind a switch-only door an event shut (SPWN-RT 12:00, CKRT's warning).
 */
import { appendFileSync, existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { defaultSettings } from '../project/defaults';
import { placeDoor } from '../project/ops';
import { headlessGame } from '../project/playable/headless';
import { floorHazard } from '../project/powers';
import { emptyStory, type GameEvent } from '../project/story';
import type { Floor, GameSettings, Level } from '../project/types';
import type { Game } from './game';
import { hall, inner, judgeMe, push, rock, setCells, where } from './spwnqa-oracle.test';
// The SPW-17 verdict (spwnqa-grace.test.ts) also runs inside this file's run, so it rides a slot already queued.
import './spwnqa-grace.test';

const LOG = '.agents/spwnqa/variants.jsonl';
const record = (name: string, data: unknown) => {
  if (existsSync('.agents/spwnqa')) appendFileSync(LOG, JSON.stringify({ name, at: new Date().toISOString(), data }) + '\n');
};
const ev = (id: string, trigger: GameEvent['trigger'], actions: GameEvent['actions'], once = true): GameEvent => ({ id, name: id, trigger, actions, once });
const withEvents = (l: Level, events: GameEvent[]): Level => ({
  ...l,
  story: { ...l.story, events },
});
const cpAt = (id: string, x: number, y: number, order: number) => ({
  id,
  type: 'checkpoint' as const,
  x: x + 0.5,
  y: y + 0.5,
  angle: 0,
  props: { order },
});
const box = (x0: number, y0: number, x1: number, y1: number): [number, number][] => {
  const l: [number, number][] = [];
  for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) l.push([x, y]);
  return l;
};

function settings(mode: 'normal' | 'persistent'): GameSettings {
  const s: GameSettings = { ...defaultSettings('', 'x') };
  delete s.preventResourceSoftlocks;
  s.checkpointRespawn = mode;
  return s;
}
function game(level: Level, mode: 'normal' | 'persistent' = 'normal'): Game {
  const g = headlessGame(level, {
    settings: settings(mode),
    story: emptyStory(),
  });
  g.simulate({}, 0.2);
  return g;
}
function stand(g: Game, x: number, y: number, secs = 0.2): void {
  g.teleport(x, y, 0);
  g.simulate({}, secs);
}
function dieAndComeBack(g: Game): boolean {
  g.damage(100000);
  const back = g.backToCheckpoint();
  if (!back) g.restart();
  return back;
}
/** Walking straight on in one of 4 headings reaches floor that does not hurt within 1.5 s (kept alive meanwhile). */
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
const onPatch = (g: Game, cells: [number, number][]) => cells.some(([x, y]) => Math.floor(g.state().x) === x && Math.floor(g.state().y) === y);

// ------------------------------------------------------------------------------------------------ A: starts

describe('SPWNQA variants A: the start in a bad patch (SPW-2, SPW-4, SPW-15)', () => {
  const pool5 = box(8, 3, 12, 7);
  const ring3 = box(9, 4, 11, 6);
  const cases: [string, (f: Floor) => Floor, [number, number], [number, number][]][] = [
    ['A1 the start in the middle of a 5x5 lava pool (two rings of lava round it)', (f) => setCells(f, pool5, { floor: 'floor_lava' }), [10, 5], pool5],
    ['A2 the start on acid, every cell round it acid', (f) => setCells(f, ring3, { floor: 'floor_acid' }), [10, 5], ring3],
    [
      'A3 the start on a plain-looking floor set to hurt (hazard lava, texture unchanged), every cell round it too',
      (f) => setCells(f, ring3, { hazard: 'lava' }),
      [10, 5],
      ring3,
    ],
    [
      'A4 the start at the dead end of a 1-wide crawl lower than the player (ceiling 5, five cells long)',
      (f) =>
        setCells(
          setCells(f, [...box(1, 4, 6, 4), ...box(1, 6, 6, 6)], {
            kind: 'wall',
          }),
          box(1, 5, 5, 5),
          { ceilingHeight: 5 },
        ),
      [1, 5],
      box(1, 5, 5, 5),
    ],
    ['A5 the start in a room just too low (ceiling 5, one less than the player)', (f) => setCells(f, ring3, { ceilingHeight: 5 }), [10, 5], ring3],
    [
      'A6 the start inside a wall cell with lava on every cell round it',
      (f) =>
        setCells(setCells(f, ring3, { floor: 'floor_lava' }), [[10, 5]], {
          kind: 'wall',
        }),
      [10, 5],
      ring3,
    ],
  ];
  for (const [name, more, start, patch] of cases)
    it(name, () => {
      const g = game(hall(more, start));
      const at = where(g);
      const inPatch = onPatch(g, patch);
      const bad = judgeMe(g);
      g.damage(100000);
      g.restart();
      const atAgain = where(g);
      const inPatchAgain = onPatch(g, patch);
      const again = judgeMe(g);
      record(name, { at, inPatch, bad, atAgain, inPatchAgain, again });
      expect({ inPatch, bad, inPatchAgain, again }).toEqual({
        inPatch: false,
        bad: [],
        inPatchAgain: false,
        again: [],
      });
    });
});

// ------------------------------------------------------------------------------------------------ B: checkpoint events

describe('SPWNQA variants B: a checkpoint event shows a solid thing where the player comes back (SPW-8)', () => {
  it('B1 Persistent World Respawn: the checkpoint event shows a rock on the pad', () => {
    let level = hall((f) => push(push(f, cpAt('cp1', 12, 5, 1)), rock('rk', 12, 5, true)));
    level = withEvents(level, [ev('drop', { kind: 'checkpoint', thing: 'cp1' } as GameEvent['trigger'], [{ do: 'show', thing: 'rk' }], false)]);
    const g = game(level, 'persistent');
    stand(g, 12.5, 5.5, 0.05);
    stand(g, 20.5, 5.5);
    const back = dieAndComeBack(g);
    g.simulate({}, 0.1);
    const at = where(g);
    const bad = judgeMe(g);
    record('B1 pwr: checkpoint event shows a rock on the pad', {
      back,
      at,
      bad,
    });
    expect(bad).toEqual([]);
  });

  it('B2 Normal: the checkpoint event shows a rock half on the pad (the rock in the next cell, 0.6 from the pad middle)', () => {
    let level = hall((f) =>
      push(push(f, cpAt('cp1', 12, 5, 1)), {
        ...rock('rk', 13, 5, true),
        x: 13.1,
      }),
    );
    level = withEvents(level, [ev('drop', { kind: 'checkpoint', thing: 'cp1' } as GameEvent['trigger'], [{ do: 'show', thing: 'rk' }], false)]);
    const g = game(level);
    stand(g, 12.5, 5.5, 0.05);
    stand(g, 20.5, 5.5);
    const back = dieAndComeBack(g);
    g.simulate({}, 0.1);
    const at = where(g);
    const bad = judgeMe(g);
    record('B2 normal: checkpoint event shows a rock half on the pad', {
      back,
      at,
      bad,
    });
    expect(bad).toEqual([]);
  });

  it('B3 Normal: the checkpoint event shows rocks on the pad and on every cell round it (nowhere near is free)', () => {
    let level = hall((f) => {
      f = push(f, cpAt('cp1', 12, 5, 1));
      for (const [x, y] of box(11, 4, 13, 6)) f = push(f, rock(`r${x}_${y}`, x, y, true));
      return f;
    });
    const ids = box(11, 4, 13, 6).map(([x, y]) => ({
      do: 'show' as const,
      thing: `r${x}_${y}`,
    }));
    level = withEvents(level, [ev('drop', { kind: 'checkpoint', thing: 'cp1' } as GameEvent['trigger'], ids, false)]);
    const g = game(level);
    const msgs: string[] = [];
    g.onMessage = (t) => msgs.push(t);
    stand(g, 12.5, 5.5, 0.05);
    // (The player stood on the pad as the rocks came: walk out first, as a player would have to.)
    stand(g, 20.5, 5.5);
    const back = dieAndComeBack(g);
    g.simulate({}, 0.1);
    const at = where(g);
    const bad = judgeMe(g);
    record('B3 normal: checkpoint event buries the pad and every cell round it', { back, at, bad, msgs });
    expect(bad).toEqual([]);
  });
});

// ------------------------------------------------------------------------------------------------ C: PWR fallback

describe('SPWNQA variants C: Persistent World Respawn fallback keeps the world (SPW-16)', () => {
  it('C1 two checkpoints, the later one buried by a cave-in: back near the earlier one, rocks still there, the key still held', () => {
    let level = hall((f) => {
      f = push(f, cpAt('cp1', 8, 5, 1));
      f = push(f, cpAt('cp2', 24, 5, 2));
      f = push(f, { id: 'key', type: 'key_red', x: 16.5, y: 5.5 });
      for (const [x, y] of box(22, 2, 26, 8)) f = push(f, rock(`r${x}_${y}`, x, y, true));
      return f;
    });
    const fid = level.floors[0].id;
    const rocks = box(22, 2, 26, 8).map(([x, y]) => ({
      do: 'show' as const,
      thing: `r${x}_${y}`,
    }));
    level = withEvents(level, [ev('cave-in', { kind: 'enter', area: { floor: fid, x: 32, y: 1, w: 2, h: 10 } }, rocks)]);
    const g = game(level, 'persistent');
    const msgs: string[] = [];
    g.onMessage = (t) => msgs.push(t);
    stand(g, 8.5, 5.5, 0.05);
    stand(g, 16.5, 5.5, 0.1);
    const keyTaken = g.state().pickups.find((p) => p.type === 'key_red')?.taken;
    stand(g, 24.5, 5.5, 0.05);
    const cpHeld = g.state().checkpoint;
    stand(g, 32.5, 5.5, 0.3); // the cave-in
    const hidden = (g as unknown as { hiddenThings: Map<string, unknown> }).hiddenThings;
    const shownBefore = !hidden.has('r24_5');
    dieAndComeBack(g);
    const at = where(g);
    const bad = judgeMe(g);
    const s = g.state();
    const kept = {
      rocks: !hidden.has('r24_5'),
      key: s.pickups.find((p) => p.type === 'key_red')?.taken,
    };
    record('C1 pwr: later checkpoint buried, the earlier one keeps the world', {
      keyTaken,
      cpHeld,
      shownBefore,
      at,
      bad,
      kept,
      cp: s.checkpoint,
      msgs,
    });
    expect({ keyTaken, cpHeld, shownBefore }).toEqual({
      keyTaken: true,
      cpHeld: 2,
      shownBefore: true,
    });
    expect({
      bad,
      rocks: kept.rocks,
      key: kept.key,
      told: msgs.length > 0,
    }).toEqual({ bad: [], rocks: true, key: true, told: true });
  });
});

// ------------------------------------------------------------------------------------------------ D: teleporters

describe('SPWNQA variants D: teleporter arrivals (SPW-14, ruling 11:35: a hazard there is the author choice)', () => {
  const tp = (f: Floor) =>
    push(
      push(f, {
        id: 'tp',
        type: 'teleporter',
        x: 8.5,
        y: 5.5,
        props: { to: 'dst' },
      }),
      { id: 'dst', type: 'teleport_dest', x: 25.5, y: 5.5 },
    );
  const ring = box(24, 4, 26, 6);
  const cases: [string, (f: Floor) => Floor, boolean][] = [
    ['D1 the arrival on acid, every cell round it acid', (f) => setCells(f, ring, { floor: 'floor_acid' }), false],
    ['D2 the arrival on lava with a solid rock on the landing', (f) => push(setCells(f, ring, { floor: 'floor_lava' }), rock('rk', 25, 5)), true],
    ['D3 the arrival in the middle of a 5x5 lava pool (two rings)', (f) => setCells(f, box(23, 3, 27, 7), { floor: 'floor_lava' }), false],
    ['D4 the arrival on lava under a roof too low to stand under (ceiling 4)', (f) => setCells(f, ring, { floor: 'floor_lava', ceilingHeight: 4 }), true],
  ];
  for (const [name, more, mustMove] of cases)
    it(name, () => {
      const g = game(hall((f) => more(tp(f))));
      stand(g, 8.5, 5.5, 0.2);
      const s = g.state();
      const arrived = Math.abs(s.x - 8.5) > 1;
      const moved = Math.hypot(s.x - 25.5, s.y - 5.5) > 0.3;
      const at = where(g);
      const bad = judgeMe(g, 0.5).filter((b) => !/^(hazard|hurt):/.test(b));
      const off = walksOffHazard(g);
      record(name, { arrived, moved, at, bad, off });
      expect({ arrived, bad, off }).toEqual({
        arrived: true,
        bad: [],
        off: true,
      });
      // A wall, a solid thing or no head room is recovered (moved); a hazard alone is the author's choice (not moved).
      expect(moved).toBe(mustMove);
    });
});

describe('SPWNQA variants D: deep water at a teleporter arrival (SPWN-RT 12:00: the author choice, like a hazard)', () => {
  it('D5 the arrival in a deep pool (depth 10, 3x3): lands in it, not refused, and swims out alive', () => {
    const pool = box(24, 4, 26, 6);
    const g = game(
      hall((f) =>
        setCells(
          push(push(f, { id: 'tp', type: 'teleporter', x: 8.5, y: 5.5, props: { to: 'dst' } }), { id: 'dst', type: 'teleport_dest', x: 25.5, y: 5.5 }),
          pool,
          { water: { depth: 10, color: 'clear' } },
        ),
      ),
    );
    stand(g, 8.5, 5.5, 0.2);
    const s = g.state();
    const arrived = Math.abs(s.x - 8.5) > 1;
    const at = where(g);
    // Out of the pool: swimming straight on in one of 4 headings reaches a dry cell within 3 s, alive.
    const I = inner(g);
    let out = false;
    for (let k = 0; k < 4 && !out; k++) {
      g.teleport(s.x, s.y, s.floor);
      I.player.z = s.z;
      I.player.yaw = (k * Math.PI) / 2;
      for (let t = 0; t < 30 && !out; t++) {
        g.simulate({ forward: 1 }, 0.1);
        out = !onPatch(g, pool) && !g.state().dead;
      }
    }
    record('D5 teleport: arrival in a deep pool', { arrived, at, out });
    expect({ arrived, out }).toEqual({ arrived: true, out: true });
  });
});

describe('SPWNQA variants E: the fallback never strands the player behind a door an event shut (SPWN-RT 12:00)', () => {
  /**
   * A wall across the hall at x 15 with a switch-only door at (15, 5), opened by an event as the player walks in. Checkpoint 1
   * at (10, 5) on the near side, checkpoint 2 at (22, 5) beyond the door. `shutBy` 'cp2': checkpoint 2's own event shuts the
   * door and buries the pad and the 8 cells round it in rocks (Normal: it runs again on coming back). 'later': an event at
   * x 32 does the same after checkpoint 2 (Persistent World Respawn keeps it). Coming back to checkpoint 1 or the map's start
   * would leave the player behind a door only a switch opens, with no switch: never that.
   */
  function doorMap(shutBy: 'cp2' | 'later'): Level {
    let level = hall((f) => {
      const wall: [number, number][] = [];
      for (let y = 1; y <= 10; y++) if (y !== 5) wall.push([15, y]);
      f = placeDoor(setCells(f, wall, { kind: 'wall' }), { x: 15, y: 5 }, { texture: 'door_metal', key: null, remote: true });
      f = push(f, cpAt('cp1', 10, 5, 1));
      f = push(f, cpAt('cp2', 22, 5, 2));
      for (const [x, y] of box(21, 4, 23, 6)) f = push(f, rock(`r${x}_${y}`, x, y, true));
      return f;
    });
    const fid = level.floors[0].id;
    const shut = [
      { do: 'door' as const, floor: fid, x: 15, y: 5, open: false },
      ...box(21, 4, 23, 6).map(([x, y]) => ({ do: 'show' as const, thing: `r${x}_${y}` })),
    ];
    const events: GameEvent[] = [
      ev('open', { kind: 'enter', area: { floor: fid, x: 12, y: 1, w: 1, h: 10 } }, [{ do: 'door', floor: fid, x: 15, y: 5, open: true }]),
    ];
    if (shutBy === 'cp2') events.push(ev('shut', { kind: 'checkpoint', thing: 'cp2' } as GameEvent['trigger'], shut, false));
    else events.push(ev('shut', { kind: 'enter', area: { floor: fid, x: 32, y: 1, w: 1, h: 10 } }, shut));
    return withEvents(level, events);
  }
  const door = (g: Game) => g.state().doors.find((d) => d.x === 15 && d.y === 5)?.open as number | undefined;
  const play = (shutBy: 'cp2' | 'later', mode: 'normal' | 'persistent') => {
    const g = game(doorMap(shutBy), mode);
    const msgs: string[] = [];
    g.onMessage = (t) => msgs.push(t);
    stand(g, 10.5, 5.5, 0.05);
    stand(g, 12.5, 5.5, 1.5); // the door opens (state().doors[].open: 0 shut .. 1 open)
    const opened = (door(g) ?? 0) > 0.9;
    stand(g, 18.5, 5.5, 0.1);
    stand(g, 22.5, 5.5, 0.05);
    const cp = g.state().checkpoint;
    stand(g, 32.5, 5.5, 1.5);
    const shutNow = (door(g) ?? 1) < 0.1;
    const back = dieAndComeBack(g);
    g.simulate({}, 0.1);
    const s = g.state();
    const doorOpen = (door(g) ?? 0) > 0.5;
    const at = where(g);
    const bad = judgeMe(g);
    // Stranded: on the near side of the door, and walking up to it (where the map's own event opens it, unless that event
    // has already run in the world as it is) leaves it shut: no switch on the map opens it.
    let stranded = false;
    if (s.x < 15 && !doorOpen) {
      stand(g, 12.5, 5.5, 1.5);
      stranded = (door(g) ?? 0) < 0.5;
    }
    const farAway = Math.hypot(s.x - 22.5, s.y - 5.5) > 4;
    return { opened, cp, shutNow, back, at, cpAfter: s.checkpoint, doorOpen, stranded, farAway, bad, msgs };
  };
  for (const [shutBy, mode] of [
    ['cp2', 'normal'],
    ['later', 'persistent'],
    ['cp2', 'persistent'],
  ] as const)
    it(`E ${mode}: the door shut ${shutBy === 'cp2' ? "by checkpoint 2's own event" : 'by an event after checkpoint 2'} and checkpoint 2 buried`, () => {
      const r = play(shutBy, mode);
      record(`E ${mode}, shut by ${shutBy}`, r);
      expect({ opened: r.opened, cp: r.cp, shutNow: r.shutNow }).toEqual({ opened: true, cp: 2, shutNow: true });
      // Wherever the player comes back: not inside anything, not stranded behind the shut door, and told when sent away from the pad.
      const told = !r.farAway || r.msgs.some((m) => /blocked|starts again/i.test(m));
      expect({ bad: r.bad, stranded: r.stranded, told }).toEqual({ bad: [], stranded: false, told: true });
    });

  // Fallback policy step 1 (owner spec): a safe place in the same progression region first. Open floor 2 cells from the
  // buried pad, on its side of the door and reachable from it, before an earlier checkpoint, the map's start or a restart.
  for (const mode of ['normal', 'persistent'] as const)
    it(`F ${mode}: the pad buried with its 8 neighbours, open floor 2 cells away on its side: back there, not a restart`, () => {
      const r = play('later', mode);
      record(`F ${mode}, buried pad, near floor`, r);
      expect({ farAway: r.farAway, bad: r.bad }).toEqual({ farAway: false, bad: [] });
    });
});
