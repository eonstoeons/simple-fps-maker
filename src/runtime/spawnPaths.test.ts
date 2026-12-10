/**
 * SPWN: every pathway that puts a player somewhere, played in the real game with no screen (the game's own Game class:
 * src/project/playable/headless.ts), each shown to go through the universal check (game.spawnChecks()) and to end with the
 * player standing where the game's own collision lets them stand and move.
 */
import { describe, expect, it } from 'vitest';
import { createLevel, defaultSettings } from '../project/defaults';
import { setMapPlayerStart } from '../project/maps';
import { DEFAULT_MULTIPLAYER, type MatchMode } from '../project/multiplayer';
import { createRoom, placeDoor, placeThing, updateCells } from '../project/ops';
import { headlessGame } from '../project/playable/headless';
import { floorHazard } from '../project/powers';
import { emptyStory, type GameEvent } from '../project/story';
import type { Floor, GameSettings, Level, Thing } from '../project/types';
import type { ActiveCheckpoint, Game, SpawnPathway } from './game';
import type { Fighter } from './fighters';
import type { MatchSetup, RosterEntry } from './match';
import { spawnWorld, validateSpawn } from './spawnSafety';

const LOOK = { wall: 'wall_concrete', floor: 'floor_concrete', ceiling: 'ceil_panels' };
const push = (f: Floor, t: Thing): Floor => ({ ...f, things: [...f.things, t] });
const barrel = (id: string, x: number, y: number): Thing => ({ id, type: 'barrel', x, y, angle: 0, props: {} });

/** One long room (inside x 1..30, y 1..8); start at (2, 4); checkpoints 1 at (8, 4) and 2 at (14, 4); exit at (29, 7). */
const BASE = createLevel('spwn', 34, 10);
function hall(more: (f: Floor) => Floor = (f) => f, start = { x: 2, y: 4 }): Level {
  let f: Floor = createRoom({ ...BASE.floors[0], things: [] }, { x: 0, y: 0, w: 32, h: 10 }, LOOK);
  f = placeThing(f, 'checkpoint', { x: 8, y: 4 }, 90, 'cp1');
  f = placeThing(f, 'checkpoint', { x: 14, y: 4 }, 90, 'cp2');
  f = {
    ...f,
    things: f.things.map((t) => (t.id === 'cp1' ? { ...t, props: { ...t.props, order: 1 } } : t.id === 'cp2' ? { ...t, props: { ...t.props, order: 2 } } : t)),
  };
  f = placeThing(f, 'exit', { x: 29, y: 7 }, 0, 'exit');
  f = more(f);
  return setMapPlayerStart({ ...BASE, floors: [f] }, f.id, start, 0);
}
const settingsFor = (level: Level): GameSettings => defaultSettings('spwn', level.id);
const logOf = (g: Game, pathway: SpawnPathway) => g.spawnChecks().filter((r) => r.pathway === pathway);
const stand = (g: Game, x: number, y: number, secs = 0.2) => {
  g.teleport(x, y, 0);
  g.simulate({}, secs);
};
/** The player can stand where they are (the same check, on the map as it is) and walk off. */
function standsAndMoves(g: Game, level: Level): void {
  const s = g.state();
  const w = spawnWorld(level);
  const v = validateSpawn(w, { floor: 0, x: s.x, y: s.y, z: s.z }, { ignore: ['enemy'] });
  expect(v.reasons).toEqual([]);
  const before = { x: s.x, y: s.y };
  let moved = 0;
  for (const dir of [{ forward: 1 }, { forward: -1 }, { strafe: -1 }, { strafe: 1 }]) {
    g.simulate(dir, 0.15);
    moved = Math.max(moved, Math.hypot(g.state().x - before.x, g.state().y - before.y));
  }
  expect(moved).toBeGreaterThan(0.2);
}
function kept(g: Game): ActiveCheckpoint {
  const cp = (g as unknown as { checkpoint: ActiveCheckpoint }).checkpoint;
  return structuredClone({ ...cp, save: cp.save ? { ...cp.save, seen: [] } : null });
}

describe('the map start (restart): checked like every spawn', () => {
  it('a clear start: as placed, logged safe', () => {
    const level = hall();
    const g = headlessGame(level, { settings: settingsFor(level) });
    const s = g.state();
    expect([s.x, s.y]).toEqual([2.5, 4.5]);
    const log = logOf(g, 'start');
    expect(log.length).toBeGreaterThan(0);
    expect(log.at(-1)!.result).toBe('safe');
  });

  it('a barrel on the start: the nearest open floor by walking, said, and the player can walk off', () => {
    const level = hall((f) => push(f, barrel('b1', 2.5, 4.5)));
    const g = headlessGame(level, { settings: settingsFor(level) });
    const s = g.state();
    expect(Math.hypot(s.x - 2.5, s.y - 4.5)).toBeCloseTo(1, 5);
    const r = logOf(g, 'start').at(-1)!;
    expect(r.result).toBe('moved');
    expect(r.reasons).toContain('prop');
    standsAndMoves(g, level);
  });

  it('a start half in a wall (placed at a cell edge): moved into the room', () => {
    const base = hall();
    const f0 = base.floors[0];
    const level: Level = {
      ...base,
      floors: [{ ...f0, things: f0.things.map((t) => (t.type === 'player_start' ? { ...t, x: 1.05, y: 4.5 } : t)) }],
    };
    const g = headlessGame(level, { settings: settingsFor(level) });
    expect(g.state().x).toBeGreaterThanOrEqual(1.24);
    expect(logOf(g, 'start').at(-1)!.reasons).toContain('wall');
    standsAndMoves(g, level);
  });
});

describe('quick load (restore): the saved spot checked against the map as it is now', () => {
  it('a spot still safe comes back exactly as saved', () => {
    const level = hall();
    const g = headlessGame(level, { settings: settingsFor(level) });
    stand(g, 5.3, 3.7);
    const save = g.snapshot()!;
    stand(g, 20.5, 6.5);
    expect(g.restore(save)).toBe(true);
    const s = g.state();
    expect([s.x, s.y, s.z]).toEqual([save.player.x, save.player.y, save.player.z]);
    expect(logOf(g, 'quickload').at(-1)!.result).toBe('safe');
  });

  it('the map changed since (a wall where the player stood): the nearest open floor, keeping what they carry', () => {
    const level = hall();
    const g = headlessGame(level, { settings: settingsFor(level) });
    stand(g, 5.5, 4.5);
    g.giveWeapon('shotgun');
    const save = g.snapshot()!;
    const changed = hall((f) => updateCells(f, [4 * f.width + 5], (c) => ({ ...c, kind: 'wall' })));
    const g2 = headlessGame({ ...changed, id: level.id }, { settings: settingsFor(level) });
    const said: string[] = [];
    g2.onMessage = (t) => said.push(t);
    expect(g2.restore(save)).toBe(true);
    const s = g2.state();
    expect(Math.hypot(s.x - 5.5, s.y - 4.5)).toBeCloseTo(1, 5);
    expect(g2.carryOut().owned).toContain('shotgun');
    expect(logOf(g2, 'quickload').at(-1)!.result).toBe('moved');
    expect(said.join(' ')).toContain('The saved spot is blocked now');
    standsAndMoves(g2, changed);
  });
});

describe('checkpoints: Normal and Persistent World Respawn use the same check', () => {
  const settingsCk = (level: Level) => ({ ...settingsFor(level), preventResourceSoftlocks: true });

  it('Normal: back to a checkpoint is checked (logged), and a clear pad is used as it is', () => {
    const level = hall();
    const g = headlessGame(level, { settings: settingsCk(level) });
    stand(g, 8.5, 4.5);
    expect(g.state().checkpoint).toBe(1);
    g.setCondition(0);
    expect(g.backToCheckpoint()).toBe(true);
    expect(Math.hypot(g.state().x - 8.5, g.state().y - 4.5)).toBeLessThan(0.05);
    expect(logOf(g, 'checkpoint').at(-1)!.result).toBe('safe');
  });

  it('Normal: checkpoint 2 boxed in by barrels (one on it too): back at checkpoint 1, still checkpoint 2', () => {
    const level = hall();
    const g = headlessGame(level, { settings: settingsCk(level) });
    stand(g, 8.5, 4.5);
    stand(g, 14.5, 4.5);
    expect(g.state().checkpoint).toBe(2);
    const cp = kept(g);
    // Solid things are never walked through (they may be a barricade), so nothing near the pad can be reached.
    const changed = hall((f) => {
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) f = push(f, barrel(`b${dx}${dy}`, 14.5 + dx, 4.5 + dy));
      return f;
    });
    const g2 = headlessGame({ ...changed, id: level.id }, { settings: settingsCk(level) });
    const said: string[] = [];
    g2.onMessage = (t) => said.push(t);
    expect(g2.backToCheckpoint(cp)).toBe(true);
    const s = g2.state();
    expect(s.checkpoint).toBe(2);
    expect(Math.hypot(s.x - 8.5, s.y - 4.5)).toBeLessThan(0.05);
    expect(said.join(' ')).toContain('Checkpoint 2 is blocked, so you are back at checkpoint 1.');
    expect(logOf(g2, 'checkpoint').some((r) => r.result === 'fallback' && r.note === 'earlier checkpoint 1')).toBe(true);
  });

  it('Persistent: a barrel moved onto the pad since: the nearest open floor beside it, logged', () => {
    const level = hall((f) => push(f, barrel('b1', 20.5, 6.5)));
    const g = headlessGame(level, { settings: settingsCk(level), checkpointRespawn: 'persistent' });
    stand(g, 8.5, 4.5);
    expect(g.state().checkpoint).toBe(1);
    stand(g, 18.5, 4.5);
    // The world changed since it was reached: the barrel now stands on the pad.
    const inner = g as unknown as { barrels: { x: number; y: number; body: { x: number; y: number } }[]; updateBodies(): void };
    const b = inner.barrels[0];
    b.x = b.body.x = 8.5;
    b.y = b.body.y = 4.5;
    inner.updateBodies();
    g.setCondition(0);
    expect(g.backToCheckpoint()).toBe(true);
    const s = g.state();
    expect(s.checkpoint).toBe(1);
    const d = Math.hypot(s.x - 8.5, s.y - 4.5);
    expect(d).toBeGreaterThan(0.5);
    expect(d).toBeLessThanOrEqual(1.5);
    expect(logOf(g, 'persistent').at(-1)!.result).toBe('moved');
  });
});

describe('teleporter pads: the landing checked (enemies there are still crushed)', () => {
  const withPad = (more: (f: Floor) => Floor = (f) => f) =>
    hall((f) => {
      f = placeThing(f, 'teleporter', { x: 4, y: 2 }, 0, 'pad', { to: 'dest' });
      f = placeThing(f, 'teleport_dest', { x: 22, y: 4 }, 0, 'dest');
      return more(f);
    });

  it('a barrel on the landing: the player lands beside it, not inside it', () => {
    const level = withPad((f) => push(f, barrel('b1', 22.5, 4.5)));
    const g = headlessGame(level, { settings: settingsFor(level) });
    stand(g, 4.5, 2.5, 0.3);
    const s = g.state();
    expect(Math.hypot(s.x - 22.5, s.y - 4.5)).toBeCloseTo(1, 5);
    expect(logOf(g, 'teleporter').at(-1)!.result).toBe('moved');
    standsAndMoves(g, level);
  });

  it('an enemy on the landing: crushed as before, the player lands on the spot', () => {
    // (Added directly: placeThing would replace the landing marker in the same cell.)
    const level = withPad((f) => push(f, { id: 'e1', type: 'enemy_soldier', x: 22.5, y: 4.5, angle: 0, props: {} }));
    const g = headlessGame(level, { settings: settingsFor(level) });
    const said: string[] = [];
    g.onMessage = (t) => said.push(t);
    stand(g, 4.5, 2.5, 0.3);
    const s = g.state();
    const got = { at: [s.x, s.y], health: s.health, said, log: logOf(g, 'teleporter').at(-1) };
    expect(got, JSON.stringify(got)).toMatchObject({ at: [22.5, 4.5], log: { result: 'safe' } });
  });
});

describe('multiplayer: every start and comeback goes through the check', () => {
  const bot = (slot: number): RosterEntry => ({ slot, name: `Bot ${slot}`, color: slot, team: slot % 2, bot: true, skill: 'normal' });
  const me: RosterEntry = { slot: 0, name: 'Me', color: 0, team: 0, bot: false };
  const fighters = (g: Game) => (g as unknown as { fighters: Fighter[] }).fighters;

  for (const mode of ['deathmatch', 'team', 'coop', 'horde'] as MatchMode[])
    it(`${mode}: starts with a barrel on some of them: nobody starts inside anything`, () => {
      const level = hall((f) => {
        const kinds =
          mode === 'team'
            ? ['start_red', 'start_red', 'start_blue', 'start_blue']
            : mode === 'deathmatch'
              ? ['start_dm', 'start_dm', 'start_dm', 'start_dm']
              : ['start_coop', 'start_coop', 'start_coop', 'start_coop'];
        const at = [
          { x: 4, y: 2 },
          { x: 6, y: 6 },
          { x: 24, y: 2 },
          { x: 26, y: 6 },
        ];
        kinds.forEach((k, i) => (f = placeThing(f, k as 'start_dm', at[i], 0, `s${i}`)));
        f = push(f, barrel('b1', 4.5, 2.5));
        f = push(f, barrel('b2', 24.5, 2.5));
        return push(f, barrel('b3', 2.5, 4.5));
      });
      const settings = { ...structuredClone(DEFAULT_MULTIPLAYER), enabled: true };
      const m: MatchSetup = { mode, role: 'host', online: false, localSlot: 0, roster: [me, bot(1), bot(2), bot(3)], settings };
      const g = headlessGame(level, { match: m, settings: settingsFor(level) });
      const w = spawnWorld(level, { mode, enemies: false });
      const all = fighters(g);
      expect(all.length).toBe(4);
      for (const f of all) {
        const v = validateSpawn(w, { floor: 0, x: f.p.x, y: f.p.y, z: f.p.z });
        expect(v.reasons.filter((r) => r.code !== 'player')).toEqual([]);
      }
      // Nobody inside anybody.
      for (let i = 0; i < all.length; i++)
        for (let j = i + 1; j < all.length; j++) expect(Math.hypot(all[i].p.x - all[j].p.x, all[i].p.y - all[j].p.y)).toBeGreaterThanOrEqual(0.48);
      expect(logOf(g, 'match-start').length).toBeGreaterThanOrEqual(4);
    });
});

describe('the spawn log stays small (repeated deaths)', () => {
  it('at most 200 entries, counts kept per pathway', () => {
    const level = hall();
    const g = headlessGame(level, { settings: settingsFor(level) });
    for (let i = 0; i < 260; i++) g.restart();
    expect(g.spawnChecks().length).toBe(200);
    expect(g.spawnCheckCounts().start).toBeGreaterThanOrEqual(261);
  });
});

describe('bots: never frozen in the cell of a small solid prop (MPH open item)', () => {
  it('a bot beside a barrel, in its cell, with everything to go for on the far side: it steps out round it', () => {
    const level = hall((f) => {
      // A wall across the hall at x = 16 with a gap at the bottom, so the bot cannot see the player and fight instead.
      const wall: number[] = [];
      for (let y = 1; y <= 7; y++) wall.push(y * f.width + 16);
      f = updateCells(f, wall, (c) => ({ ...c, kind: 'wall' }));
      f = placeThing(f, 'start_dm', { x: 28, y: 2 }, 180, 's1');
      f = placeThing(f, 'start_dm', { x: 28, y: 7 }, 180, 's2');
      return push(f, barrel('b1', 10.5, 4.5));
    });
    const settings = { ...structuredClone(DEFAULT_MULTIPLAYER), enabled: true };
    const roster: RosterEntry[] = [
      { slot: 0, name: 'Me', color: 0, team: 0, bot: false },
      { slot: 1, name: 'Bot', color: 1, team: 1, bot: true, skill: 'normal' },
    ];
    const g = headlessGame(level, { match: { mode: 'deathmatch', role: 'host', online: false, localSlot: 0, roster, settings }, settings: settingsFor(level) });
    const bot = (g as unknown as { fighters: Fighter[] }).fighters.find((f) => f.kind === 'bot')!;
    g.teleport(25.5, 4.5, 0);
    bot.p.x = bot.body.x = 10.02;
    bot.p.y = bot.body.y = 4.2;
    g.simulate({}, 2.5);
    const out = Math.floor(bot.p.x) !== 10 || Math.floor(bot.p.y) !== 4;
    expect(out).toBe(true);
  });
});

// ------------------------------------------------------------------------------------------------ SPWNQA rows (tests/BUGS.md)

describe("SPWNQA fixes: out of a bad patch (SPW-15), the author's lava at a teleporter (SPW-14), events (SPW-8), the map start (SPW-16)", () => {
  /** The 3 x 3 cells round (cx, cy). */
  const patch = (f: Floor, cx: number, cy: number) => {
    const list: number[] = [];
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) list.push((cy + dy) * f.width + cx + dx);
    return list;
  };
  const lavaAt = (f: Floor, cx: number, cy: number) => updateCells(f, patch(f, cx, cy), (c) => ({ ...c, hazard: 'lava' }));
  const onHazard = (g: Game, level: Level) => {
    const s = g.state();
    const f = level.floors[0];
    return floorHazard(f.cells[Math.floor(s.y) * f.width + Math.floor(s.x)]);
  };
  const rock = (id: string, x: number, y: number): Thing => ({
    id,
    type: 'decoration',
    x,
    y,
    angle: 0,
    props: { art: 'deco_rock', solid: true, hidden: true },
  });
  const withEvents = (l: Level, events: GameEvent[]): Level => ({ ...l, story: { ...l.story, events } });

  it('SPW-4 / SPW-15: a start on lava (the start and every cell round it): out through the lava onto floor that does not hurt, said', () => {
    const level = hall((f) => lavaAt(f, 2, 4));
    const said: string[] = [];
    const g = headlessGame(level, { settings: settingsFor(level) });
    g.onMessage = (t) => said.push(t);
    g.restart();
    expect(onHazard(g, level)).toBeNull();
    expect(Math.hypot(g.state().x - 2.5, g.state().y - 4.5)).toBeCloseTo(2, 5);
    expect(logOf(g, 'start').at(-1)!).toMatchObject({ result: 'moved', reasons: ['hazard'], steps: 2 });
    expect(said.join(' ')).toContain('The player start is blocked, so the game starts on the nearest open floor.');
    standsAndMoves(g, level);
  });

  it('SPW-2 / SPW-15: a start in a room too low to stand in: out to where the player fits', () => {
    const level = hall((f) => updateCells(f, patch(f, 3, 4), (c) => ({ ...c, ceilingHeight: 4 })), { x: 3, y: 4 });
    const g = headlessGame(level, { settings: settingsFor(level) });
    expect(Math.hypot(g.state().x - 3.5, g.state().y - 4.5)).toBeCloseTo(2, 5);
    expect(logOf(g, 'start').at(-1)!.reasons).toContain('ceiling');
    standsAndMoves(g, level);
  });

  it('SPW-6 / SPW-15: Normal, a checkpoint on lava: back on floor beside it (2 cells), still that checkpoint', () => {
    const level = hall((f) => lavaAt(f, 8, 4));
    const g = headlessGame(level, { settings: settingsFor(level) });
    stand(g, 8.5, 4.5, 0.05);
    expect(g.state().checkpoint).toBe(1);
    stand(g, 20.5, 4.5);
    for (let i = 0; i < 3; i++) {
      g.setCondition(0);
      expect(g.backToCheckpoint()).toBe(true);
      expect(g.state().checkpoint).toBe(1);
      expect(onHazard(g, level)).toBeNull();
      expect(Math.hypot(g.state().x - 8.5, g.state().y - 4.5)).toBeCloseTo(2, 5);
    }
    expect(logOf(g, 'checkpoint').at(-1)!.result).toBe('moved');
  });

  it('quick load on lava (saved standing in it): moved off it, keeping the rest of the save (coordinator ruling)', () => {
    const level = hall((f) => lavaAt(f, 20, 4));
    const g = headlessGame(level, { settings: settingsFor(level) });
    stand(g, 20.5, 4.5, 0.05);
    const save = g.snapshot()!;
    stand(g, 5.5, 4.5);
    expect(g.restore(save)).toBe(true);
    expect(onHazard(g, level)).toBeNull();
    expect(Math.hypot(g.state().x - 20.5, g.state().y - 4.5)).toBeCloseTo(2, 5);
    expect(logOf(g, 'quickload').at(-1)!.result).toBe('moved');
  });

  it("SPW-14 (ruling): a teleporter landing in a lava pool is the author's choice: the player lands on it, logged as kept", () => {
    const level = hall((f) => {
      f = placeThing(f, 'teleporter', { x: 4, y: 2 }, 0, 'pad', { to: 'dest' });
      f = placeThing(f, 'teleport_dest', { x: 22, y: 4 }, 0, 'dest');
      return lavaAt(f, 22, 4);
    });
    const said: string[] = [];
    const g = headlessGame(level, { settings: settingsFor(level) });
    g.onMessage = (t) => said.push(t);
    stand(g, 4.5, 2.5, 0.3);
    expect(Math.hypot(g.state().x - 22.5, g.state().y - 4.5)).toBeLessThan(0.05);
    expect(logOf(g, 'teleporter').at(-1)!).toMatchObject({ result: 'safe', reasons: ['hazard'], note: "hazard, kept (author's choice)" });
    expect(said.join(' ')).not.toContain('cannot be used');
  });

  it('SPW-14: a teleporter landing in a wall inside a lava pool: moved to floor that does not hurt (a recovery never lands on lava)', () => {
    const level = hall((f) => {
      f = placeThing(f, 'teleporter', { x: 4, y: 2 }, 0, 'pad', { to: 'dest' });
      f = placeThing(f, 'teleport_dest', { x: 22, y: 4 }, 0, 'dest');
      return updateCells(lavaAt(f, 22, 4), [4 * f.width + 22], (c) => ({ ...c, kind: 'wall' }));
    });
    const g = headlessGame(level, { settings: settingsFor(level) });
    stand(g, 4.5, 2.5, 0.3);
    expect(Math.abs(g.state().x - 4.5)).toBeGreaterThan(5);
    expect(onHazard(g, level)).toBeNull();
    expect(logOf(g, 'teleporter').at(-1)!.result).toBe('moved');
  });

  it('SPW-8: a checkpoint whose own events show a solid rock on it: never left inside the rock (on reaching it, and on coming back)', () => {
    const level = withEvents(
      hall((f) => push(f, rock('rk', 8.5, 4.5))),
      [
        {
          id: 'drop',
          name: 'drop',
          trigger: { kind: 'checkpoint', thing: 'cp1' } as GameEvent['trigger'],
          actions: [{ do: 'show', thing: 'rk' }],
          once: false,
        },
      ],
    );
    const g = headlessGame(level, { settings: settingsFor(level), story: emptyStory() });
    const inRock = () => Math.hypot(g.state().x - 8.5, g.state().y - 4.5) < 0.6;
    stand(g, 8.5, 4.5, 0.05);
    expect(g.state().checkpoint).toBe(1);
    expect(inRock()).toBe(false);
    stand(g, 20.5, 4.5);
    g.setCondition(0);
    expect(g.backToCheckpoint()).toBe(true);
    expect(inRock()).toBe(false);
    expect(logOf(g, 'event').at(-1)!).toMatchObject({ result: 'moved', reasons: ['prop'] });
    g.simulate({}, 0.1);
    expect(inRock()).toBe(false);
  });

  it("SPW-16: Persistent, the checkpoint buried by an event with nothing near it: the map's start, the world kept, the checkpoint kept, said", () => {
    let level = hall((f) => {
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) f = push(f, rock(`r${dx}${dy}`, 8.5 + dx, 4.5 + dy));
      return f;
    });
    const fid = level.floors[0].id;
    const show = level.floors[0].things.filter((t) => t.id.startsWith('r')).map((t) => ({ do: 'show' as const, thing: t.id }));
    level = withEvents(level, [
      { id: 'cave-in', name: 'cave-in', trigger: { kind: 'enter', area: { floor: fid, x: 20, y: 1, w: 2, h: 8 } }, actions: show, once: true },
    ]);
    const g = headlessGame(level, { settings: settingsFor(level), story: emptyStory(), checkpointRespawn: 'persistent' });
    const said: string[] = [];
    g.onMessage = (t) => said.push(t);
    stand(g, 8.5, 4.5, 0.05);
    expect(g.state().checkpoint).toBe(1);
    stand(g, 20.5, 4.5, 0.3);
    const hidden = (g as unknown as { hiddenThings: Map<string, unknown> }).hiddenThings;
    expect(hidden.has('r00')).toBe(false);
    g.setCondition(0);
    expect(g.backToCheckpoint()).toBe(true);
    expect(hidden.has('r00')).toBe(false);
    expect(g.state().checkpoint).toBe(1);
    expect(Math.hypot(g.state().x - 2.5, g.state().y - 4.5)).toBeLessThan(0.05);
    expect(said.join(' ')).toContain('Checkpoint 1 is blocked, so you are back at the start of the map.');
    expect(logOf(g, 'persistent').some((r) => r.result === 'fallback' && r.note === 'the start of the map')).toBe(true);
  });

  /**
   * CKRT's warning: the hall cut by a wall at x 11 with a door only a switch opens at (11, 4), between checkpoint 1 (8, 4)
   * and checkpoint 2 (14, 4); an event opens it at the start. `shut`: where the event that shuts it goes.
   */
  function doorMap(shut: 'cp2' | 'cave-in' | 'never'): Level {
    let level = hall((f) => {
      const wall: number[] = [];
      for (let y = 1; y <= 8; y++) if (y !== 4) wall.push(y * f.width + 11);
      f = placeDoor(
        updateCells(f, wall, (c) => ({ ...c, kind: 'wall' })),
        { x: 11, y: 4 },
        { texture: 'door_metal', key: null, remote: true },
      );
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) f = push(f, rock(`r${dx}${dy}`, 14.5 + dx, 4.5 + dy));
      return f;
    });
    const fid = level.floors[0].id;
    const door = (open: boolean) => ({ do: 'door' as const, floor: fid, x: 11, y: 4, open });
    const rocks = level.floors[0].things.filter((t) => t.id.startsWith('r')).map((t) => ({ do: 'show' as const, thing: t.id }));
    const events: GameEvent[] = [{ id: 'open', name: 'open', trigger: { kind: 'start' }, actions: [door(true)], once: true }];
    events.push({
      id: 'cave-in',
      name: 'cave-in',
      trigger: { kind: 'enter', area: { floor: fid, x: 20, y: 1, w: 2, h: 8 } },
      actions: [...rocks, ...(shut === 'cave-in' ? [door(false)] : [])],
      once: true,
    });
    if (shut === 'cp2') events.push({ id: 'behind', name: 'behind', trigger: { kind: 'checkpoint', thing: 'cp2' }, actions: [door(false)], once: false });
    return withEvents(level, events);
  }
  function playTo2(level: Level, persistent: boolean) {
    const g = headlessGame(level, { settings: settingsFor(level), story: emptyStory(), ...(persistent ? { checkpointRespawn: 'persistent' as const } : {}) });
    const said: string[] = [];
    g.onMessage = (t) => said.push(t);
    stand(g, 8.5, 4.5, 0.05);
    stand(g, 14.5, 4.5, 0.05);
    expect(g.state().checkpoint).toBe(2);
    stand(g, 20.5, 4.5, 0.3); // the cave-in buries checkpoint 2
    g.setCondition(0);
    expect(g.backToCheckpoint()).toBe(true);
    return { g, said: said.join(' ') };
  }

  it("CKRT's warning: never back at an earlier checkpoint behind a door an event has shut (Persistent and Normal)", () => {
    // The door still open: checkpoint 1, the way back to checkpoint 2 open.
    const open = playTo2(doorMap('never'), true);
    expect(open.said).toContain('Checkpoint 2 is blocked, so you are back at checkpoint 1.');
    expect(Math.hypot(open.g.state().x - 8.5, open.g.state().y - 4.5)).toBeLessThan(0.05);
    // The cave-in also shut the door (switch only): not checkpoint 1 nor the map's start (both behind it). SPW-18 (owner's
    // fallback order: a safe place in the same part of the map first): out of the rocks on checkpoint 2's own side of the
    // door, the world kept, not the map starting again.
    const shut = playTo2(doorMap('cave-in'), true);
    expect(shut.said).not.toContain('the map starts again');
    expect(shut.said).not.toContain('back at checkpoint 1');
    const out = shut.g.state();
    expect(out.x).toBeGreaterThan(11.5); // this side of the shut door
    expect(Math.hypot(out.x - 14.5, out.y - 4.5)).toBeLessThan(3.5);
    // Normal: checkpoint 2's own events shut the door behind the player, and they run again on coming back: checked
    // again after them, so not left at checkpoint 1 shut off from checkpoint 2.
    const level = doorMap('cp2');
    const g = headlessGame(level, { settings: settingsFor(level), story: emptyStory() });
    stand(g, 8.5, 4.5, 0.05);
    stand(g, 14.5, 4.5, 0.05);
    expect(g.state().checkpoint).toBe(2);
    const cp = kept(g);
    const buried = withEvents(
      hall((f) => {
        const wall: number[] = [];
        for (let y = 1; y <= 8; y++) if (y !== 4) wall.push(y * f.width + 11);
        f = placeDoor(
          updateCells(f, wall, (c) => ({ ...c, kind: 'wall' })),
          { x: 11, y: 4 },
          { texture: 'door_metal', key: null, remote: true },
        );
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) f = push(f, barrel(`b${dx}${dy}`, 14.5 + dx, 4.5 + dy));
        return f;
      }),
      level.story.events,
    );
    const g2 = headlessGame({ ...buried, id: level.id }, { settings: settingsFor(level), story: emptyStory() });
    const said: string[] = [];
    g2.onMessage = (t) => said.push(t);
    expect(g2.backToCheckpoint(cp)).toBe(true);
    const at1 = Math.hypot(g2.state().x - 8.5, g2.state().y - 4.5) < 1.5;
    expect({ at1, said: said.join(' ') }).toMatchObject({ at1: false, said: expect.stringContaining('Checkpoint 2 is blocked, so the map starts again.') });
  });
});

describe('SPW-17: Persistent World Respawn, awake enemies near the checkpoint: not hurt on arrival', () => {
  const inner = (g: Game) => g as unknown as { comebackSafe: number; time: number };
  function comeBack(d: number, mode: 'persistent' | 'normal') {
    const level = hall((f) => {
      f = placeThing(f, 'enemy_zombie', { x: 28, y: 2 }, 180, 'z');
      return placeThing(f, 'enemy_soldier', { x: 28, y: 7 }, 180, 's');
    });
    const g = headlessGame(level, { settings: settingsFor(level), checkpointRespawn: mode });
    stand(g, 8.5, 4.5);
    expect(g.state().checkpoint).toBe(1);
    stand(g, 3.5, 7.5);
    // The enemies came after the player and stand near the checkpoint, awake, when the player dies.
    g.moveEnemy('z', 8.5 + d, 4.5);
    g.moveEnemy('s', 9 + d, 5.5);
    g.wakeAll();
    g.damage(100000);
    const before = g.state().enemies.map((e) => [e.id, e.x, e.y, e.health]);
    expect(g.backToCheckpoint()).toBe(true);
    return { g, before };
  }

  for (const d of [2, 4, 6])
    it(`enemies ${d} cells from the pad: no damage in the first 3 seconds; the enemies are left as they were`, () => {
      const { g, before } = comeBack(d, 'persistent');
      const h0 = g.state().health;
      expect(g.state().enemies.map((e) => [e.id, e.x, e.y, e.health])).toEqual(before);
      expect(g.state().enemies.every((e) => !e.awake)).toBe(true);
      g.simulate({}, 3);
      expect(g.state().health).toBe(h0);
      expect(g.state().enemies.filter((e) => e.mode !== 'dead').length).toBe(2);
    });

  it('the protection ends when the player fires, and Normal Checkpoints do not have it', () => {
    const { g } = comeBack(4, 'persistent');
    expect(inner(g).comebackSafe).toBeGreaterThan(inner(g).time);
    g.simulate({ fire: true }, 0.6);
    expect(inner(g).comebackSafe).toBe(0);
    const normal = comeBack(4, 'normal');
    expect(inner(normal.g).comebackSafe).toBe(0);
  });

  it('only enemies are held off: the map (a fall, lava, a script, a test) can still hurt the player just back (CKQA tests die at once)', () => {
    const { g } = comeBack(4, 'persistent');
    expect(inner(g).comebackSafe).toBeGreaterThan(inner(g).time);
    g.damage(100000);
    expect(g.dead).toBe(true);
    // ...and dying again at once comes back again, as before.
    expect(g.backToCheckpoint()).toBe(true);
    expect(g.dead).toBe(false);
  });
});
