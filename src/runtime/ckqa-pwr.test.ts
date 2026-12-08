/**
 * CKQA: Persistent World Respawn (owner spec Blocks 5 and 6), attacked in the real game with no screen. Game settings
 * checkpointRespawn 'persistent': dying alone brings the player back to the latest checkpoint and leaves the world as
 * it is. What must hold (B5 §4-§7): nothing farmed by dying (pickups, rewards, ammo), nothing defeated comes back,
 * no lock-in left shut with the player outside, no door or lift or enemy trapping the player at the checkpoint, ten
 * rapid deaths leave nothing drifting, and Normal stays exactly as before when the setting is missing.
 *
 * Written against CKRT's setting (types.ts GameSettings.checkpointRespawn) before the runtime landed; the death and
 * comeback go through Game.backToCheckpoint as the death screen does.
 */
import { describe, expect, it } from 'vitest';
import { createLevel, defaultSettings } from '../project/defaults';
import { addFloor, editFloor, setMapPlayerStart } from '../project/maps';
import { createRoom, placeDoor, placeThing, updateCells } from '../project/ops';
import { headlessGame } from '../project/playable/headless';
import { emptyStory, type GameEvent } from '../project/story';
import type { Cell, Floor, GameSettings, Level, Project, Thing } from '../project/types';
import type { ActiveCheckpoint, Game, QuickSave } from './game';
import { normalizeProject } from '../project/normalize';
import { createProjectFromTemplate } from '../project/templates';
import { buildPackage, readPackage } from '../project/package';
import { GAME_TAG_ID, packageFromExport } from '../export/game';
import { toBase64 } from '../export/desktop/bytes';

const LOOK = { wall: 'wall_concrete', floor: 'floor_concrete', ceiling: 'ceil_panels' };
const setCells = (f: Floor, list: [number, number][], patch: Partial<Cell>): Floor =>
  updateCells(
    f,
    list.map(([x, y]) => y * f.width + x),
    (c) => ({ ...c, ...patch }),
  );
const push = (f: Floor, t: Partial<Thing> & Pick<Thing, 'id' | 'type' | 'x' | 'y'>): Floor => ({ ...f, things: [...f.things, { angle: 0, props: {}, ...t }] });
const cpAt = (id: string, x: number, y: number, order: number) => ({ id, type: 'checkpoint' as const, x: x + 0.5, y: y + 0.5, angle: 0, props: { order } });
const ev = (id: string, trigger: GameEvent['trigger'], actions: GameEvent['actions'], once = true): GameEvent => ({ id, name: id, trigger, actions, once });

/** One long hall (inside x 1..38, y 1..10), the start at (3, 5) facing east, the exit at (37, 5). */
function hall(more: (f: Floor) => Floor = (f) => f, ceiling = 16): Level {
  const base = createLevel('ckqa-pwr', 42, 12);
  let f: Floor = createRoom({ ...base.floors[0], things: [] }, { x: 0, y: 0, w: 40, h: 12 }, { ...LOOK, ceilingHeight: ceiling });
  f = placeThing(f, 'exit', { x: 37, y: 5 }, 0, 'exit');
  f = more(f);
  return setMapPlayerStart({ ...base, floors: [f] }, f.id, { x: 3, y: 5 }, 0);
}
const withEvents = (l: Level, events: GameEvent[]): Level => ({ ...l, story: { ...l.story, events } });

function settings(mode: 'normal' | 'persistent' | undefined, safeguard = false): GameSettings {
  const s: GameSettings = { ...defaultSettings('', 'x') };
  delete s.checkpointRespawn;
  delete s.preventResourceSoftlocks;
  if (mode) s.checkpointRespawn = mode;
  if (safeguard) s.preventResourceSoftlocks = true;
  return s;
}
function game(level: Level, mode: 'normal' | 'persistent' | undefined, safeguard = false): Game {
  const g = headlessGame(level, { settings: settings(mode, safeguard), story: emptyStory() });
  g.simulate({}, 0.2);
  return g;
}
function stand(g: Game, x: number, y: number, secs = 0.2): void {
  g.teleport(x, y, 0);
  g.simulate({}, secs);
}
const me = (g: Game) => g as unknown as { player: { yaw: number; pitch: number } };
/** Face enemy `id` and fire until it is dead (at most `secs`), kept alive meanwhile. */
function shootDead(g: Game, id: string, secs = 12): boolean {
  for (let t = 0; t < secs; t += 0.1) {
    const e = g.state().enemies.find((q) => q.id === id)!;
    if (e.mode === 'dead') return true;
    const s = g.state();
    me(g).player.yaw = Math.atan2(e.y - s.y, e.x - s.x);
    me(g).player.pitch = 0;
    g.setCondition(100);
    g.simulate({ fire: true }, 0.1);
  }
  return g.state().enemies.find((q) => q.id === id)!.mode === 'dead';
}
function die(g: Game): boolean {
  g.damage(10000);
  expect(g.dead).toBe(true);
  return g.backToCheckpoint();
}
const near = (g: Game, x: number, y: number) => Math.hypot(g.state().x - x, g.state().y - y) < 0.6;

describe('CKQA PWR: off by default and Normal unchanged', () => {
  it('a project without the setting rewinds the world (an enemy killed after the checkpoint is back)', () => {
    const level = hall((f) => push(push(f, { id: 'z', type: 'enemy_zombie', x: 20.5, y: 5.5 }), cpAt('cp1', 10, 5, 1)));
    for (const mode of [undefined, 'normal'] as const) {
      const g = game(level, mode);
      stand(g, 10.5, 5.5);
      g.teleport(15.5, 5.5, 0);
      expect(shootDead(g, 'z')).toBe(true);
      expect(die(g)).toBe(true);
      expect({ mode, z: g.state().enemies.find((e) => e.id === 'z')!.mode !== 'dead' }).toEqual({ mode, z: true });
    }
  });
});

describe('CKQA PWR: the world is not rolled back', () => {
  it('enemies killed stay dead; one hurt keeps its wounds; the player is on the checkpoint', () => {
    const level = hall((f) =>
      push(push(push(f, { id: 'z1', type: 'enemy_zombie', x: 20.5, y: 4.5 }), { id: 'z2', type: 'enemy_zombie', x: 30.5, y: 8.5 }), cpAt('cp1', 10, 5, 1)),
    );
    const g = game(level, 'persistent');
    stand(g, 10.5, 5.5);
    g.teleport(15.5, 5.5, 0);
    expect(shootDead(g, 'z1')).toBe(true);
    const z2before = g.state().enemies.find((e) => e.id === 'z2')!.health;
    expect(die(g)).toBe(true);
    const s = g.state();
    expect(near(g, 10.5, 5.5)).toBe(true);
    expect(s.enemies.find((e) => e.id === 'z1')!.mode).toBe('dead');
    expect(s.enemies.find((e) => e.id === 'z2')!.health).toBeLessThanOrEqual(z2before);
    expect(s.kills).toBe(1);
  });

  it('keys, doors and items taken after the checkpoint stay taken; nothing comes back to be taken again', () => {
    const level = hall((f) => {
      f = placeThing(f, 'key_red', { x: 14, y: 5 }, 0, 'kr');
      f = placeThing(f, 'pickup_health', { x: 16, y: 3 }, 0, 'hp');
      f = placeThing(f, 'ammo_bullets', { x: 16, y: 7 }, 0, 'am');
      const wall: [number, number][] = [];
      for (let y = 1; y <= 10; y++) if (y !== 5) wall.push([22, y]);
      f = setCells(f, wall, { kind: 'wall' } as Partial<Cell>);
      f = placeDoor(f, { x: 22, y: 5 }, { texture: 'door_metal', key: 'red' });
      return push(f, cpAt('cp1', 10, 5, 1));
    });
    const g = game(level, 'persistent');
    stand(g, 10.5, 5.5);
    stand(g, 14.5, 5.5);
    g.setCondition(40);
    stand(g, 16.5, 3.5);
    stand(g, 16.5, 7.5);
    g.teleport(21.5, 5.5, 0);
    me(g).player.yaw = 0;
    g.simulate({ use: true }, 0.1);
    g.simulate({}, 2);
    const before = g.state();
    expect(before.doors[0].open).toBeGreaterThan(0.9);
    expect(die(g)).toBe(true);
    const s = g.state();
    expect(s.keys).toEqual(['red']);
    expect(s.doors[0].open).toBeGreaterThan(0.9);
    expect(s.pickups.filter((p) => !p.taken).map((p) => p.type)).toEqual([]);
    expect(s.reserve).toEqual(before.reserve);
  });

  it('a switch thrown stays thrown and what it opened stays open', () => {
    const level = hall((f) => {
      const wall: [number, number][] = [];
      for (let y = 1; y <= 10; y++) if (y !== 5) wall.push([22, y]);
      f = setCells(f, wall, { kind: 'wall' } as Partial<Cell>);
      f = placeDoor(f, { x: 22, y: 5 }, { texture: 'door_metal', key: null, remote: true });
      f = placeThing(f, 'switch', { x: 18, y: 1 }, 270, 'sw');
      f = { ...f, things: f.things.map((t) => (t.id === 'sw' ? { ...t, links: [{ x: 22, y: 5 }] } : t)) };
      return push(f, cpAt('cp1', 10, 5, 1));
    });
    const g = game(level, 'persistent');
    stand(g, 10.5, 5.5);
    g.teleport(18.5, 1.6, 0);
    me(g).player.yaw = -Math.PI / 2;
    g.simulate({ use: true }, 0.1);
    g.simulate({}, 2);
    expect(g.state().switches[0]?.on).toBe(true);
    expect(die(g)).toBe(true);
    g.simulate({}, 1);
    expect(g.state().switches[0]?.on).toBe(true);
    expect(g.state().doors[0].open).toBeGreaterThan(0.9);
  });
});

describe('CKQA PWR: never trapped, never farmed', () => {
  it('dying inside an arena that shut behind the player: back at the checkpoint, the arena can be entered or the fight is reset', () => {
    // Hall A (cp1) | door at 19 opened at the start | arena B. Entering B shuts the door and shows the guard; killing it opens the door.
    let level = hall((f) => {
      const wall: [number, number][] = [];
      for (let y = 1; y <= 10; y++) if (y !== 5) wall.push([19, y]);
      f = setCells(f, wall, { kind: 'wall' } as Partial<Cell>);
      f = placeDoor(f, { x: 19, y: 5 }, { texture: 'door_metal', key: null, remote: true });
      f = push(f, { id: 'guard', type: 'enemy_zombie', x: 30.5, y: 8.5, props: { hidden: true } });
      return push(f, cpAt('cp1', 12, 5, 1));
    });
    const fid = level.floors[0].id;
    level = withEvents(level, [
      ev('open', { kind: 'start' }, [{ do: 'door', floor: fid, x: 19, y: 5, open: true }]),
      ev('lock', { kind: 'enter', area: { floor: fid, x: 22, y: 1, w: 12, h: 10 } }, [
        { do: 'door', floor: fid, x: 19, y: 5, open: false },
        { do: 'show', thing: 'guard' },
      ]),
      ev('free', { kind: 'kill', thing: 'guard' }, [{ do: 'door', floor: fid, x: 19, y: 5, open: true }]),
    ]);
    const g = headlessGame(level, { settings: settings('persistent'), story: emptyStory() });
    g.simulate({}, 2);
    stand(g, 12.5, 5.5);
    stand(g, 25.5, 5.5, 1.5);
    const door = () => g.state().doors.find((d) => d.x === 19)!.open;
    expect(door()).toBeLessThan(0.1);
    expect(die(g)).toBe(true);
    // Try the door from outside.
    g.teleport(18.5, 5.5, 0);
    me(g).player.yaw = 0;
    g.simulate({ use: true }, 0.1);
    g.simulate({}, 2);
    const inside = g.state().x > 19.5;
    expect({ door: door() > 0.9 || inside, dead: g.dead }).toEqual({ door: true, dead: false });
  });

  it('an enemy standing on the checkpoint: the player does not come back inside it', () => {
    const level = hall((f) => push(push(f, { id: 'z', type: 'enemy_zombie', x: 30.5, y: 8.5 }), cpAt('cp1', 10, 5, 1)));
    const g = game(level, 'persistent');
    stand(g, 10.5, 5.5);
    stand(g, 20.5, 5.5);
    expect(g.moveEnemy('z', 10.5, 5.5, 0)).toBe(true);
    expect(die(g)).toBe(true);
    const s = g.state();
    const z = s.enemies.find((e) => e.id === 'z')!;
    expect(Math.hypot(s.x - z.x, s.y - z.y)).toBeGreaterThan(0.6);
  });

  it('a checkpoint on a lift that has since gone up: the player comes back standing on it, not inside or under it', () => {
    const level = hall((f) => {
      const ledge: [number, number][] = [];
      for (let y = 1; y <= 10; y++) for (let x = 22; x <= 38; x++) ledge.push([x, y]);
      f = setCells(f, ledge, { floorHeight: 8 } as Partial<Cell>);
      f = setCells(f, [[21, 5]], { lift: { to: 8, wait: 30, speed: 4, touch: true } } as Partial<Cell>);
      return push(f, cpAt('cp1', 21, 5, 1));
    }, 24);
    const g = game(level, 'persistent');
    stand(g, 21.5, 5.5, 0.05);
    expect(g.state().checkpoint).toBe(1);
    g.simulate({}, 3);
    const lift = g.state().lifts[0];
    expect(lift.pos).toBeGreaterThan(lift.low);
    stand(g, 30.5, 5.5);
    expect(die(g)).toBe(true);
    g.simulate({}, 0.5);
    const s = g.state();
    const l = g.state().lifts[0];
    // On the lift (its floor where it is now), not fallen through or stuck in it.
    expect(Math.abs(s.z - l.pos)).toBeLessThan(0.6);
  });

  it('ten deaths in a row: nothing grows, nothing comes back, the kill count stays, health per the policy each time', () => {
    const level = hall((f) => {
      f = placeThing(f, 'ammo_bullets', { x: 16, y: 7 }, 0, 'am');
      f = push(f, { id: 'z', type: 'enemy_zombie', x: 20.5, y: 5.5 });
      return push(f, cpAt('cp1', 10, 5, 1));
    });
    const g = game(level, 'persistent');
    stand(g, 10.5, 5.5);
    g.teleport(15.5, 5.5, 0);
    expect(shootDead(g, 'z')).toBe(true);
    stand(g, 16.5, 7.5);
    const seen: string[] = [];
    for (let d = 0; d < 10; d++) {
      stand(g, 25.5, 5.5);
      expect(die(g)).toBe(true);
      const s = g.state();
      seen.push(
        JSON.stringify({
          x: Math.round(s.x * 100),
          y: Math.round(s.y * 100),
          hp: s.health,
          kills: s.kills,
          reserve: s.reserve,
          owned: s.owned,
          left: s.pickups.filter((p) => !p.taken).length,
          alive: s.enemies.filter((e) => e.mode !== 'dead').length,
        }),
      );
    }
    expect(new Set(seen).size).toBe(1);
    expect(JSON.parse(seen[0]).alive).toBe(0);
    expect(JSON.parse(seen[0]).left).toBe(0);
  });

  it('with the resource safeguard on (coordinator decision 3: the floor on every comeback): ammo never builds up past one top-up, and nothing is given above the floor', () => {
    const level = hall((f) => push(f, cpAt('cp1', 10, 5, 1)));
    const g = game(level, 'persistent', true);
    stand(g, 10.5, 5.5);
    const mags = () => (g as unknown as { mags: Record<string, number> }).mags;
    const held = () => ((g.state().reserve as Record<string, number>).bullets ?? 0) + (mags().pistol ?? 0);
    let floor = -1;
    for (let d = 0; d < 5; d++) {
      // Spend everything, then die: back with the floor, the same each time.
      g.setReserve('bullets', 0);
      mags().pistol = 0;
      expect(die(g)).toBe(true);
      if (floor < 0) floor = held();
      expect({ d, held: held() }).toEqual({ d, held: floor });
    }
    expect(floor).toBeGreaterThan(0);
    // Dying with more than the floor gives nothing.
    g.setReserve('bullets', floor + 30);
    const before = held();
    expect(die(g)).toBe(true);
    expect(held()).toBe(before);
    // Dying again and again without spending: never more than before.
    for (let d = 0; d < 5; d++) expect(die(g)).toBe(true);
    expect(held()).toBe(before);
  });

  it('dying before any checkpoint: back at the start with the world kept', () => {
    const level = hall((f) => push(push(f, { id: 'z', type: 'enemy_zombie', x: 9.5, y: 5.5 }), cpAt('cp1', 30, 5, 1)));
    const g = game(level, 'persistent');
    g.teleport(5.5, 5.5, 0);
    expect(shootDead(g, 'z')).toBe(true);
    g.damage(10000);
    expect(g.dead).toBe(true);
    expect(g.backToCheckpoint()).toBe(true);
    const s = g.state();
    expect(g.dead).toBe(false);
    expect(near(g, 3.5, 5.5)).toBe(true);
    expect(s.enemies.find((e) => e.id === 'z')!.mode).toBe('dead');
  });
});

// ------------------------------------------------------------------------------------------------------------- Block 6

/** Kills counted = enemies lying dead: no mix of a rolled-back world and a kept count, or the other way. */
function whole(g: Game): void {
  const s = g.state();
  expect({ kills: s.kills, dead: s.enemies.filter((e) => e.mode === 'dead').length }).toEqual({ kills: s.kills, dead: s.kills });
}
const alive = (g: Game, id: string) => g.state().enemies.find((e) => e.id === id)!.mode !== 'dead';
/** Two zombies past the checkpoint at (10, 5). */
const two = () =>
  hall((f) =>
    push(push(push(f, { id: 'z1', type: 'enemy_zombie', x: 16.5, y: 3.5 }), { id: 'z2', type: 'enemy_zombie', x: 26.5, y: 7.5 }), cpAt('cp1', 10, 5, 1)),
  );

/** Hall A (cp1 at 12) | door at 19 opened at the start | arena B with a guard shown when the player walks in; its death opens the door. */
function arenaLevel(lockExtra: GameEvent['actions'] = []): Level {
  let level = hall((f) => {
    const wall: [number, number][] = [];
    for (let y = 1; y <= 10; y++) if (y !== 5) wall.push([19, y]);
    f = setCells(f, wall, { kind: 'wall' } as Partial<Cell>);
    f = placeDoor(f, { x: 19, y: 5 }, { texture: 'door_metal', key: null, remote: true });
    f = push(f, { id: 'guard', type: 'enemy_zombie', x: 30.5, y: 8.5, props: { hidden: true } });
    return push(f, cpAt('cp1', 12, 5, 1));
  });
  const fid = level.floors[0].id;
  level = withEvents(level, [
    ev('open', { kind: 'start' }, [{ do: 'door', floor: fid, x: 19, y: 5, open: true }]),
    ev('lock', { kind: 'enter', area: { floor: fid, x: 22, y: 1, w: 12, h: 10 } }, [
      { do: 'door', floor: fid, x: 19, y: 5, open: false },
      { do: 'show', thing: 'guard' },
      ...lockExtra,
    ]),
    ev('free', { kind: 'kill', thing: 'guard' }, [{ do: 'door', floor: fid, x: 19, y: 5, open: true }]),
  ]);
  return level;
}
const enemyOf = (g: Game, id: string) => (g as unknown as { enemies: { id: string; health: number }[] }).enemies.find((e) => e.id === id);
const doorAt = (g: Game, x: number) => g.state().doors.find((d) => d.x === x)!.open;
/** From outside the arena door: use it, then walk in. True when the player got in. */
function walkIn(g: Game): boolean {
  g.teleport(18.5, 5.5, 0);
  me(g).player.yaw = 0;
  g.simulate({ use: true }, 0.1);
  g.simulate({}, 2);
  for (let t = 0; t < 3 && g.state().x < 20.5; t += 0.1) {
    me(g).player.yaw = 0;
    g.setCondition(100);
    g.simulate({ forward: 1 }, 0.1);
  }
  return g.state().x > 20.5;
}

describe('CKQA PWR Block 6: switching during play', () => {
  it('switching 20 times mid-play changes nothing by itself: no death, no checkpoint, nothing given or undone', () => {
    const g = game(two(), undefined);
    stand(g, 10.5, 5.5);
    g.teleport(14.5, 5.5, 0);
    expect(shootDead(g, 'z1')).toBe(true);
    const before = JSON.stringify(g.state());
    let calls = 0;
    const msgs: string[] = [];
    g.onCheckpoint = () => calls++;
    g.onMessage = (t) => msgs.push(t);
    for (let i = 0; i < 20; i++) expect(g.setCheckpointRespawn(i % 2 ? 'normal' : 'persistent')).toBe(true);
    expect(g.setCheckpointRespawn('Persistent' as never)).toBe(false);
    expect(g.checkpointRespawn).toBe('normal');
    expect({ state: JSON.stringify(g.state()), calls, msgs }).toEqual({ state: before, calls: 0, msgs: [] });
  });

  it('Normal → Persistent after a kill past the checkpoint: the next death keeps the world as it is now', () => {
    const g = game(two(), 'normal');
    stand(g, 10.5, 5.5);
    g.teleport(14.5, 5.5, 0);
    expect(shootDead(g, 'z1')).toBe(true);
    g.setCheckpointRespawn('persistent');
    expect(die(g)).toBe(true);
    expect({ near: near(g, 10.5, 5.5), z1: alive(g, 'z1'), kills: g.state().kills }).toEqual({ near: true, z1: false, kills: 1 });
    whole(g);
  });

  it('Persistent → Normal: the next death goes back to what was kept at the last comeback (a kill before it stays, one after it is undone)', () => {
    const g = game(two(), 'persistent');
    stand(g, 10.5, 5.5);
    g.teleport(14.5, 5.5, 0);
    expect(shootDead(g, 'z1')).toBe(true);
    expect(die(g)).toBe(true);
    g.teleport(22.5, 5.5, 0);
    expect(shootDead(g, 'z2')).toBe(true);
    g.setCheckpointRespawn('normal');
    expect(die(g)).toBe(true);
    expect({ near: near(g, 10.5, 5.5), z1: alive(g, 'z1'), z2: alive(g, 'z2') }).toEqual({ near: true, z1: false, z2: true });
    whole(g);
  });

  it('switching right before dying and right after coming back: each death follows the mode chosen then', () => {
    const g = game(two(), 'normal');
    stand(g, 10.5, 5.5);
    g.teleport(14.5, 5.5, 0);
    expect(shootDead(g, 'z1')).toBe(true);
    g.setCheckpointRespawn('persistent');
    expect(die(g)).toBe(true);
    expect(alive(g, 'z1')).toBe(false);
    g.setCheckpointRespawn('normal');
    g.teleport(22.5, 5.5, 0);
    expect(shootDead(g, 'z2')).toBe(true);
    expect(die(g)).toBe(true);
    expect({ z1: alive(g, 'z1'), z2: alive(g, 'z2') }).toEqual({ z1: false, z2: true });
    whole(g);
  });

  it('switching on the death screen (already dead): the comeback is whole, never a mix of the two', () => {
    for (const [from, to] of [
      ['normal', 'persistent'],
      ['persistent', 'normal'],
    ] as const) {
      const g = game(two(), from);
      stand(g, 10.5, 5.5);
      g.teleport(14.5, 5.5, 0);
      expect(shootDead(g, 'z1')).toBe(true);
      g.damage(10000);
      expect(g.dead).toBe(true);
      g.setCheckpointRespawn(to);
      expect(g.backToCheckpoint()).toBe(true);
      expect({ from, to, dead: g.dead, near: near(g, 10.5, 5.5) }).toEqual({ from, to, dead: false, near: true });
      whole(g);
    }
  });

  it('ten deaths, switching every time: every comeback whole, nothing taken comes back, the kill never undone after a Persistent comeback', () => {
    const level = hall((f) => {
      f = placeThing(f, 'ammo_bullets', { x: 16, y: 7 }, 0, 'am');
      f = placeThing(f, 'pickup_health', { x: 16, y: 3 }, 0, 'hp');
      return push(push(f, { id: 'z', type: 'enemy_zombie', x: 20.5, y: 5.5 }), cpAt('cp1', 10, 5, 1));
    });
    const g = game(level, 'persistent');
    stand(g, 10.5, 5.5);
    g.teleport(15.5, 5.5, 0);
    expect(shootDead(g, 'z')).toBe(true);
    stand(g, 16.5, 7.5);
    g.setCondition(40);
    stand(g, 16.5, 3.5);
    const reserve = JSON.stringify(g.state().reserve);
    for (let d = 0; d < 10; d++) {
      expect(die(g)).toBe(true);
      g.setCheckpointRespawn(d % 2 ? 'persistent' : 'normal');
      whole(g);
      const s = g.state();
      expect({ d, z: alive(g, 'z'), left: s.pickups.filter((p) => !p.taken).length, reserve: JSON.stringify(s.reserve), near: near(g, 10.5, 5.5) }).toEqual({
        d,
        z: false,
        left: 0,
        reserve,
        near: true,
      });
    }
  });

  it('mid-boss: the arena locked, the guard hurt; switched to Persistent and dying: the guard keeps its wounds, the arena can be entered and won', () => {
    const g = headlessGame(arenaLevel(), { settings: settings('normal'), story: emptyStory() });
    g.simulate({}, 2);
    stand(g, 12.5, 5.5);
    stand(g, 25.5, 5.5, 1.5);
    expect(doorAt(g, 19)).toBeLessThan(0.1);
    enemyOf(g, 'guard')!.health = 500;
    g.teleport(25.5, 5.5, 0);
    for (let t = 0; t < 0.6; t += 0.1) {
      const e = g.state().enemies.find((q) => q.id === 'guard')!;
      me(g).player.yaw = Math.atan2(e.y - 5.5, e.x - 25.5);
      g.setCondition(100);
      g.simulate({ fire: true }, 0.1);
    }
    const hurt = enemyOf(g, 'guard')!.health;
    expect(hurt).toBeLessThan(500);
    g.setCheckpointRespawn('persistent');
    expect(die(g)).toBe(true);
    expect(enemyOf(g, 'guard')!.health).toBeLessThanOrEqual(hurt);
    expect(walkIn(g)).toBe(true);
    enemyOf(g, 'guard')!.health = 1;
    expect(shootDead(g, 'guard')).toBe(true);
    g.simulate({}, 2);
    expect({ door: doorAt(g, 19) > 0.9, dead: g.dead }).toEqual({ door: true, dead: false });
  });

  it('mid-boss: switched to Normal and dying: back at the checkpoint as it was (door open, guard not yet there); walking in starts the fight again', () => {
    const g = headlessGame(arenaLevel(), { settings: settings('persistent'), story: emptyStory() });
    g.simulate({}, 2);
    stand(g, 12.5, 5.5);
    stand(g, 25.5, 5.5, 1.5);
    expect(doorAt(g, 19)).toBeLessThan(0.1);
    g.setCheckpointRespawn('normal');
    expect(die(g)).toBe(true);
    g.simulate({}, 2);
    expect({ door: doorAt(g, 19) > 0.9, guard: g.state().enemies.some((e) => e.id === 'guard') }).toEqual({ door: true, guard: false });
    stand(g, 25.5, 5.5, 1.5);
    expect({ door: doorAt(g, 19) < 0.1, guard: g.state().enemies.some((e) => e.id === 'guard' && e.mode !== 'dead') }).toEqual({ door: true, guard: true });
  });

  it('switching mid-fall, then dying before landing: back on the checkpoint standing, not still falling or hurt by the fall', () => {
    for (const to of ['persistent', 'normal'] as const) {
      const level = hall((f) => {
        const ledge: [number, number][] = [];
        for (let y = 1; y <= 10; y++) for (let x = 22; x <= 38; x++) ledge.push([x, y]);
        f = setCells(f, ledge, { floorHeight: 12 } as Partial<Cell>);
        return push(f, cpAt('cp1', 10, 5, 1));
      }, 32);
      const g = game(level, to === 'persistent' ? 'normal' : 'persistent');
      stand(g, 10.5, 5.5);
      g.teleport(24.5, 5.5, 0);
      g.simulate({}, 0.2);
      const p = (g as unknown as { player: { x: number; onGround: boolean } }).player;
      p.x = 20.5;
      p.onGround = false;
      g.simulate({}, 0.08);
      const z = g.state().z;
      expect(z).toBeGreaterThan(1);
      g.setCheckpointRespawn(to);
      expect(die(g)).toBe(true);
      const hp = g.state().health;
      g.simulate({}, 1);
      const s = g.state();
      expect({ to, near: near(g, 10.5, 5.5), z: Math.round(s.z * 10) / 10, hurt: s.health < hp, dead: g.dead }).toEqual({
        to,
        near: true,
        z: 0,
        hurt: false,
        dead: false,
      });
    }
  });

  it('switching while riding a lift, then dying on it: back on the checkpoint, and the lift can still be ridden up afterwards', () => {
    for (const to of ['persistent', 'normal'] as const) {
      const level = hall((f) => {
        const ledge: [number, number][] = [];
        for (let y = 1; y <= 10; y++) for (let x = 22; x <= 38; x++) ledge.push([x, y]);
        f = setCells(f, ledge, { floorHeight: 8 } as Partial<Cell>);
        f = setCells(f, [[21, 5]], { lift: { to: 8, wait: 3, speed: 4, touch: true } } as Partial<Cell>);
        return push(f, cpAt('cp1', 10, 5, 1));
      }, 24);
      const g = game(level, to === 'persistent' ? 'normal' : 'persistent');
      stand(g, 10.5, 5.5);
      stand(g, 21.5, 5.5, 0.6);
      const l = g.state().lifts[0];
      expect(l.pos).toBeGreaterThan(l.low);
      expect(l.pos).toBeLessThan(l.high);
      g.setCheckpointRespawn(to);
      expect(die(g)).toBe(true);
      expect(near(g, 10.5, 5.5)).toBe(true);
      // Wait for the lift to come back down by itself, then ride it up to the ledge.
      g.simulate({}, 12);
      // Ride it: the highest the player gets in 6 s (up in about 2 s, 3 s at the top, then down again with the rider).
      g.teleport(21.5, 5.5, 0);
      let top = g.state().z;
      for (let t = 0; t < 6; t += 0.1) {
        g.simulate({}, 0.1);
        top = Math.max(top, g.state().z);
      }
      expect({ to, up: top > 7, dead: g.dead }).toEqual({ to, up: true, dead: false });
    }
  });
});

describe('CKQA PWR: exploits and traps after dying', () => {
  it('a trap that shuts the way on until its guard dies is not opened by dying (no skipping the fight)', () => {
    // Door at 22 opened at the start. Taking the red key shuts it and shows a guard; killing the guard opens it again.
    let level = hall((f) => {
      const wall: [number, number][] = [];
      for (let y = 1; y <= 10; y++) if (y !== 5) wall.push([22, y]);
      f = setCells(f, wall, { kind: 'wall' } as Partial<Cell>);
      f = placeDoor(f, { x: 22, y: 5 }, { texture: 'door_metal', key: null, remote: true });
      f = placeThing(f, 'key_red', { x: 14, y: 5 }, 0, 'kr');
      f = push(f, { id: 'guard', type: 'enemy_zombie', x: 18.5, y: 9.5, props: { hidden: true } });
      return push(f, cpAt('cp1', 10, 5, 1));
    });
    const fid = level.floors[0].id;
    level = withEvents(level, [
      ev('open', { kind: 'start' }, [{ do: 'door', floor: fid, x: 22, y: 5, open: true }]),
      ev('trap', { kind: 'pickup', thing: 'kr' }, [
        { do: 'door', floor: fid, x: 22, y: 5, open: false },
        { do: 'show', thing: 'guard' },
      ]),
      ev('free', { kind: 'kill', thing: 'guard' }, [{ do: 'door', floor: fid, x: 22, y: 5, open: true }]),
    ]);
    const g = headlessGame(level, { settings: settings('persistent'), story: emptyStory() });
    g.simulate({}, 2);
    stand(g, 10.5, 5.5);
    stand(g, 14.5, 5.5, 2);
    expect(doorAt(g, 22)).toBeLessThan(0.1);
    expect(die(g)).toBe(true);
    g.simulate({}, 2);
    expect({ guardAlive: alive(g, 'guard'), doorShut: doorAt(g, 22) < 0.1 }).toEqual({ guardAlive: true, doorShut: true });
  });

  it('an arena whose lock also turns a flag on (so it cannot go off twice): after dying the exit stays shut until the guard dies, then opens', () => {
    let level = arenaLevel([{ do: 'flag', flag: 'arena', on: true }]);
    const fid = level.floors[0].id;
    level = {
      ...level,
      floors: level.floors.map((f) => {
        const wall: [number, number][] = [];
        for (let y = 1; y <= 10; y++) if (y !== 5) wall.push([34, y]);
        f = setCells(f, wall, { kind: 'wall' } as Partial<Cell>);
        return placeDoor(f, { x: 34, y: 5 }, { texture: 'door_metal', key: null, remote: true });
      }),
      story: {
        ...level.story,
        events: (level.story?.events ?? []).map((e) =>
          e.id === 'free' ? { ...e, actions: [...e.actions, { do: 'door' as const, floor: fid, x: 34, y: 5, open: true }] } : e,
        ),
      },
    };
    const g = headlessGame(level, { settings: settings('persistent'), story: emptyStory() });
    g.simulate({}, 2);
    stand(g, 12.5, 5.5);
    stand(g, 25.5, 5.5, 1.5);
    expect(die(g)).toBe(true);
    expect(walkIn(g)).toBe(true);
    g.teleport(33.5, 5.5, 0);
    me(g).player.yaw = 0;
    g.simulate({ use: true }, 0.1);
    g.simulate({}, 2);
    expect(doorAt(g, 34)).toBeLessThan(0.1);
    enemyOf(g, 'guard')!.health = 1;
    expect(shootDead(g, 'guard')).toBe(true);
    g.simulate({}, 2);
    expect(doorAt(g, 34)).toBeGreaterThan(0.9);
  });

  it('an arena that shut its way in and its way out (with a flag, so it cannot go off twice): dying opens the way back in, never the way out past the guard', () => {
    // Door 19 (in) and door 34 (out) both opened at the start; walking in shuts both, shows the guard and turns a flag on.
    let level = hall((f) => {
      for (const wx of [19, 34]) {
        const wall: [number, number][] = [];
        for (let y = 1; y <= 10; y++) if (y !== 5) wall.push([wx, y]);
        f = setCells(f, wall, { kind: 'wall' } as Partial<Cell>);
        f = placeDoor(f, { x: wx, y: 5 }, { texture: 'door_metal', key: null, remote: true });
      }
      f = push(f, { id: 'guard', type: 'enemy_zombie', x: 30.5, y: 8.5, props: { hidden: true } });
      return push(f, cpAt('cp1', 12, 5, 1));
    });
    const fid = level.floors[0].id;
    level = withEvents(level, [
      ev('open', { kind: 'start' }, [
        { do: 'door', floor: fid, x: 19, y: 5, open: true },
        { do: 'door', floor: fid, x: 34, y: 5, open: true },
      ]),
      ev('lock', { kind: 'enter', area: { floor: fid, x: 22, y: 1, w: 10, h: 10 } }, [
        { do: 'door', floor: fid, x: 19, y: 5, open: false },
        { do: 'door', floor: fid, x: 34, y: 5, open: false },
        { do: 'show', thing: 'guard' },
        { do: 'flag', flag: 'arena', on: true },
      ]),
      ev('free', { kind: 'kill', thing: 'guard' }, [
        { do: 'door', floor: fid, x: 19, y: 5, open: true },
        { do: 'door', floor: fid, x: 34, y: 5, open: true },
      ]),
    ]);
    const g = headlessGame(level, { settings: settings('persistent'), story: emptyStory() });
    g.simulate({}, 2);
    stand(g, 12.5, 5.5);
    stand(g, 25.5, 5.5, 1.5);
    expect([doorAt(g, 19) < 0.1, doorAt(g, 34) < 0.1]).toEqual([true, true]);
    expect(die(g)).toBe(true);
    expect(walkIn(g)).toBe(true);
    g.simulate({}, 2);
    expect({ guardAlive: alive(g, 'guard'), wayOutShut: doorAt(g, 34) < 0.1 }).toEqual({ guardAlive: true, wayOutShut: true });
  });

  it('the same arena upstairs (the checkpoint downstairs): dying opens the way back in, never the way out past the guard', () => {
    // Storeys are 10 high (FLOOR_SPACING): ceilings of 8 on both, so the floors do not overlap.
    // Ground: start, checkpoint at 10, a teleporter up at 30. Upstairs: arrival at 3 | door A at 10 | arena | door B at 30 | exit.
    let level = addFloor(
      hall((f) => placeThing(push(f, cpAt('cp1', 10, 5, 1)), 'teleporter', { x: 30, y: 5 }, 0, 'up', { to: 'dest' }), 8),
      'top',
    ).level;
    const top = level.floors[1].id;
    level = editFloor(level, top, (f) => {
      f = createRoom({ ...f, things: [] }, { x: 0, y: 0, w: 40, h: 12 }, { ...LOOK, ceilingHeight: 8 });
      for (const wx of [10, 30]) {
        const wall: [number, number][] = [];
        for (let y = 1; y <= 10; y++) if (y !== 5) wall.push([wx, y]);
        f = setCells(f, wall, { kind: 'wall' } as Partial<Cell>);
        f = placeDoor(f, { x: wx, y: 5 }, { texture: 'door_metal', key: null, remote: true });
      }
      f = placeThing(f, 'teleport_dest', { x: 3, y: 5 }, 0, 'dest');
      return push(f, { id: 'guard', type: 'enemy_zombie', x: 20.5, y: 8.5, props: { hidden: true } });
    });
    // The exit moves upstairs, past door B.
    level = editFloor(level, level.floors[0].id, (f) => ({ ...f, things: f.things.filter((t) => t.type !== 'exit') }));
    level = editFloor(level, top, (f) => placeThing(f, 'exit', { x: 37, y: 5 }, 0, 'exit'));
    level = withEvents(level, [
      ev('open', { kind: 'start' }, [
        { do: 'door', floor: top, x: 10, y: 5, open: true },
        { do: 'door', floor: top, x: 30, y: 5, open: true },
      ]),
      ev('lock', { kind: 'enter', area: { floor: top, x: 13, y: 1, w: 14, h: 10 } }, [
        { do: 'door', floor: top, x: 10, y: 5, open: false },
        { do: 'door', floor: top, x: 30, y: 5, open: false },
        { do: 'show', thing: 'guard' },
        { do: 'flag', flag: 'arena', on: true },
      ]),
      ev('free', { kind: 'kill', thing: 'guard' }, [
        { do: 'door', floor: top, x: 10, y: 5, open: true },
        { do: 'door', floor: top, x: 30, y: 5, open: true },
      ]),
    ]);
    const g = headlessGame(level, { settings: settings('persistent'), story: emptyStory() });
    g.simulate({}, 2);
    stand(g, 10.5, 5.5);
    expect(g.state().checkpoint).toBe(1);
    // Up (as the teleporter does), then walk in through door A (a step at a time, standing in each cell).
    g.teleport(3.5, 5.5, 1);
    g.simulate({}, 0.2);
    for (let x = 3.5; x <= 20.5; x += 0.5) {
      g.teleport(x, 5.5, 1);
      g.simulate({}, 0.05);
    }
    g.simulate({}, 1.5);
    const zUp = g.state().z;
    const upDoor = (x: number) =>
      (g as unknown as { doors: { floor: number; x: number; y: number; open: number }[] }).doors.find((d) => d.floor === 1 && d.x === x && d.y === 5)!.open;
    expect([upDoor(10) < 0.1, upDoor(30) < 0.1]).toEqual([true, true]);
    expect(die(g)).toBe(true);
    g.simulate({}, 2);
    expect({ downstairs: g.state().z < zUp - 1, guardAlive: alive(g, 'guard'), wayOutShut: upDoor(30) < 0.1 }).toEqual({
      downstairs: true,
      guardAlive: true,
      wayOutShut: true,
    });
  });

  it('a checkpoint an event hid after it was reached: the player does not come back at the start of the map', () => {
    let level = hall((f) => push(f, cpAt('cp1', 20, 5, 1)));
    const fid = level.floors[0].id;
    level = withEvents(level, [ev('collapse', { kind: 'enter', area: { floor: fid, x: 25, y: 1, w: 4, h: 10 } }, [{ do: 'hide', thing: 'cp1' }])]);
    for (const mode of ['persistent', 'normal'] as const) {
      const g = headlessGame(level, { settings: settings(mode), story: emptyStory() });
      g.simulate({}, 0.5);
      stand(g, 20.5, 5.5);
      expect(g.state().checkpoint).toBe(1);
      stand(g, 26.5, 5.5);
      stand(g, 32.5, 5.5);
      expect(die(g)).toBe(true);
      const s = g.state();
      expect({ mode, x: Math.round(s.x), dead: g.dead }).toEqual({ mode, x: 21, dead: false });
    }
  });

  it('a barricade (a solid prop the arena shows behind the player) does not shut the player out after dying', () => {
    let level = hall((f) => {
      const wall: [number, number][] = [];
      for (let y = 1; y <= 10; y++) if (y !== 5) wall.push([19, y]);
      f = setCells(f, wall, { kind: 'wall' } as Partial<Cell>);
      f = push(f, { id: 'rock', type: 'decoration', x: 19.5, y: 5.5, props: { art: 'deco_rock', solid: true, hidden: true } });
      f = push(f, { id: 'guard', type: 'enemy_zombie', x: 30.5, y: 8.5, props: { hidden: true } });
      return push(f, cpAt('cp1', 12, 5, 1));
    });
    const fid = level.floors[0].id;
    level = withEvents(level, [
      ev('lock', { kind: 'enter', area: { floor: fid, x: 22, y: 1, w: 12, h: 10 } }, [
        { do: 'show', thing: 'rock' },
        { do: 'show', thing: 'guard' },
      ]),
      ev('free', { kind: 'kill', thing: 'guard' }, [{ do: 'hide', thing: 'rock' }]),
    ]);
    const g = headlessGame(level, { settings: settings('persistent'), story: emptyStory() });
    g.simulate({}, 1);
    stand(g, 12.5, 5.5);
    stand(g, 25.5, 5.5, 1.5);
    // The barricade is up: the way back is shut.
    g.teleport(20.5, 5.5, 0);
    me(g).player.yaw = Math.PI;
    for (let t = 0; t < 1.5; t += 0.1) {
      g.setCondition(100);
      g.simulate({ forward: 1 }, 0.1);
    }
    expect(g.state().x).toBeGreaterThan(19.6);
    expect(die(g)).toBe(true);
    g.teleport(17.5, 5.5, 0);
    for (let t = 0; t < 2; t += 0.1) {
      me(g).player.yaw = 0;
      g.setCondition(100);
      g.simulate({ forward: 1 }, 0.1);
    }
    expect({ in: g.state().x > 20.5, guard: alive(g, 'guard') }).toEqual({ in: true, guard: true });
  });

  it('"Back to checkpoint" pressed twice (a double click): one comeback, nothing rolled back', () => {
    const g = game(two(), 'persistent');
    stand(g, 10.5, 5.5);
    g.teleport(14.5, 5.5, 0);
    expect(shootDead(g, 'z1')).toBe(true);
    g.teleport(22.5, 5.5, 0);
    expect(shootDead(g, 'z2')).toBe(true);
    g.damage(10000);
    expect(g.backToCheckpoint()).toBe(true);
    g.backToCheckpoint();
    expect({ z1: alive(g, 'z1'), z2: alive(g, 'z2'), dead: g.dead, near: near(g, 10.5, 5.5) }).toEqual({ z1: false, z2: false, dead: false, near: true });
    whole(g);
  });
});

// ------------------------------------------------------------------------------------------------ saves, export, old projects

/** Continue's kept checkpoint as text, as Session.tsx's checkpointToText writes it (copied: Session.tsx is a React screen). */
function checkpointToText(cp: ActiveCheckpoint): string | null {
  if (!cp.save) return null;
  return JSON.stringify({ ...cp.save, seen: [], checkpoint: { n: cp.n, id: cp.id, save: null } }, (_k, v: unknown) => {
    if (typeof v === 'number' && !Number.isFinite(v)) return { $kept: 'number', v: String(v) };
    if (ArrayBuffer.isView(v) && !(v instanceof DataView)) return { $kept: v.constructor.name, v: Array.from(v as unknown as ArrayLike<number>) };
    if (v instanceof Map) return { $kept: 'Map', v: [...v] };
    if (v instanceof Set) return { $kept: 'Set', v: [...v] };
    return v;
  });
}
/** Continue's kept checkpoint, read back as Session.tsx does (its reader is not exported). */
function readKept(text: string, levelId: string): ActiveCheckpoint | null {
  const save = JSON.parse(text, (_k, v: unknown) => {
    if (!v || typeof v !== 'object' || !('$kept' in v) || !('v' in v)) return v;
    const { $kept: kind, v: data } = v as { $kept: string; v: never };
    if (kind === 'number') return Number(data);
    if (kind === 'Map') return new Map(data);
    if (kind === 'Set') return new Set(data);
    const T = (globalThis as unknown as Record<string, { from(a: ArrayLike<number>): unknown } | undefined>)[kind];
    return T?.from(data) ?? v;
  }) as QuickSave;
  const cp = save.checkpoint;
  if (save.level !== levelId || !cp) return null;
  delete save.checkpoint;
  return { n: cp.n, id: cp.id, save };
}

describe('CKQA PWR: save, Continue, export and old projects', () => {
  it('Continue after a Persistent comeback brings back the world kept at that comeback, in the mode the project says', () => {
    const level = two();
    const g = game(level, 'persistent');
    let kept: ActiveCheckpoint | null = null;
    g.onCheckpoint = (cp) => (kept = cp);
    stand(g, 10.5, 5.5);
    g.teleport(14.5, 5.5, 0);
    expect(shootDead(g, 'z1')).toBe(true);
    expect(die(g)).toBe(true);
    const text = checkpointToText(kept!);
    expect(text).not.toBeNull();
    const back = readKept(text!, level.id);
    const g2 = headlessGame(level, { settings: settings('persistent'), story: emptyStory() });
    g2.simulate({}, 0.2);
    expect(g2.backToCheckpoint(back)).toBe(true);
    expect({ z1: alive(g2, 'z1'), near: near(g2, 10.5, 5.5), mode: g2.checkpointRespawn }).toEqual({ z1: false, near: true, mode: 'persistent' });
    whole(g2);
    // And dying there in Persistent keeps that world.
    expect(die(g2)).toBe(true);
    expect(alive(g2, 'z1')).toBe(false);
  });

  it('old projects (no setting, or a value it does not know) open as Normal Checkpoints; Persistent is kept', () => {
    const base = createProjectFromTemplate('Old', 'empty');
    for (const raw of [undefined, 'Persistent', 'PERSISTENT', true, 1, 'normal', '', null, 'persistent '] as unknown[]) {
      const json = JSON.parse(JSON.stringify(base));
      if (raw === undefined) delete json.settings.checkpointRespawn;
      else json.settings.checkpointRespawn = raw;
      const p = normalizeProject(json).project;
      expect({ raw, got: p.settings.checkpointRespawn }).toEqual({ raw, got: undefined });
      const g = headlessGame(hall(), { settings: p.settings, story: emptyStory() });
      expect(g.checkpointRespawn).toBe('normal');
    }
    const json = JSON.parse(JSON.stringify(base));
    json.settings.checkpointRespawn = 'persistent';
    expect(normalizeProject(json).project.settings.checkpointRespawn).toBe('persistent');
  });

  it('the choice survives a saved package and an exported game file (both ways)', async () => {
    for (const choice of ['persistent', undefined] as const) {
      const base = createProjectFromTemplate('Saved', 'empty');
      const p: Project = { ...base, settings: { ...base.settings, ...(choice ? { checkpointRespawn: choice } : {}) } };
      if (!choice) delete (p.settings as { checkpointRespawn?: string }).checkpointRespawn;
      const pkg = await buildPackage(p);
      expect((await readPackage(pkg)).project.settings.checkpointRespawn).toBe(choice);
      // An exported game: the package in the page's game tag (as buildGameHtml writes it), read back as Open → Import does.
      const html = new TextEncoder().encode(
        `<!DOCTYPE html><html><head><title>x</title></head><body><script type="application/x-sfm-game" id="${GAME_TAG_ID}" data-play="maps">${toBase64(pkg)}</script></body></html>`,
      );
      const inner = await packageFromExport(html);
      expect(inner).not.toBeNull();
      const again = await readPackage(inner!);
      expect(again.project.settings.checkpointRespawn).toBe(choice);
      const g = headlessGame(hall(), { settings: again.project.settings, story: emptyStory() });
      expect(g.checkpointRespawn).toBe(choice ?? 'normal');
    }
  });
});
