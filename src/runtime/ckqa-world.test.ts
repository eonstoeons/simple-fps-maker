/**
 * CKQA: Persistent World Respawn, the parts of owner spec Block 5 not covered by ckqa-pwr: story events never replayed
 * or farmed (§4), the player policy (§5), stable ids and deleted objects (§11), objectives (§4) and long sessions of
 * deaths (§15). Played in the real game with no screen; deaths go through Game.backToCheckpoint as the death screen does.
 */
import { describe, expect, it } from 'vitest';
import { createLevel, defaultSettings } from '../project/defaults';
import { setMapPlayerStart } from '../project/maps';
import { createRoom, placeThing } from '../project/ops';
import { headlessGame } from '../project/playable/headless';
import { newDialogue, newLine } from '../project/dialogue';
import { emptyStory, type GameEvent } from '../project/story';
import type { Floor, GameSettings, Level, Thing } from '../project/types';
import type { ActiveCheckpoint, Game, QuickSave } from './game';

const LOOK = { wall: 'wall_concrete', floor: 'floor_concrete', ceiling: 'ceil_panels' };
const push = (f: Floor, t: Partial<Thing> & Pick<Thing, 'id' | 'type' | 'x' | 'y'>): Floor => ({ ...f, things: [...f.things, { angle: 0, props: {}, ...t }] });
const cpAt = (id: string, x: number, y: number, order: number) => ({ id, type: 'checkpoint' as const, x: x + 0.5, y: y + 0.5, angle: 0, props: { order } });
const ev = (id: string, trigger: GameEvent['trigger'], actions: GameEvent['actions'], once = true): GameEvent => ({ id, name: id, trigger, actions, once });

/** One long hall (inside x 1..38, y 1..10), the start at (3, 5) facing east, the exit at (37, 5); the map's id fixed. */
function hall(more: (f: Floor) => Floor = (f) => f, events: (floorId: string) => GameEvent[] = () => []): Level {
  const base = createLevel('ckqa-world', 42, 12);
  let f: Floor = createRoom({ ...base.floors[0], things: [] }, { x: 0, y: 0, w: 40, h: 12 }, { ...LOOK, ceilingHeight: 16 });
  f = placeThing(f, 'exit', { x: 37, y: 5 }, 0, 'exit');
  f = more(f);
  const l = setMapPlayerStart({ ...base, id: 'lvl-ckqa-world', floors: [f] }, f.id, { x: 3, y: 5 }, 0);
  return { ...l, story: { ...l.story, events: events(f.id) } };
}
function settings(mode: 'normal' | 'persistent'): GameSettings {
  const s: GameSettings = { ...defaultSettings('', 'x') };
  delete s.preventResourceSoftlocks;
  if (mode === 'persistent') s.checkpointRespawn = 'persistent';
  else delete s.checkpointRespawn;
  return s;
}
function game(level: Level, mode: 'normal' | 'persistent'): Game {
  const g = headlessGame(level, { settings: settings(mode), story: emptyStory() });
  g.simulate({}, 0.2);
  return g;
}
function stand(g: Game, x: number, y: number, secs = 0.3): void {
  g.teleport(x, y, 0);
  g.simulate({}, secs);
}
const me = (g: Game) => g as unknown as { player: { yaw: number; pitch: number } };
function shootDead(g: Game, id: string, secs = 15): boolean {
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
function die(g: Game): void {
  g.damage(10000);
  expect(g.dead).toBe(true);
  expect(g.backToCheckpoint()).toBe(true);
}
const shells = (g: Game) => (g.state().reserve as unknown as Record<string, number>).shells;

// ------------------------------------------------------------------ Session's Continue text (copied from Session.tsx)

function saveToText(save: QuickSave): string {
  return JSON.stringify(save, (_k, v: unknown) => {
    if (typeof v === 'number' && !Number.isFinite(v)) return { $kept: 'number', v: String(v) };
    if (ArrayBuffer.isView(v) && !(v instanceof DataView)) return { $kept: v.constructor.name, v: Array.from(v as unknown as ArrayLike<number>) };
    if (v instanceof Map) return { $kept: 'Map', v: [...v] };
    if (v instanceof Set) return { $kept: 'Set', v: [...v] };
    return v;
  });
}
function checkpointToText(cp: ActiveCheckpoint): string | null {
  if (!cp.save) return null;
  return saveToText({ ...cp.save, seen: [], checkpoint: { n: cp.n, id: cp.id, save: null } });
}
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

// ------------------------------------------------------------------ story (B5 §4)

describe('CKQA PWR world: story events are not replayed or farmed by dying', () => {
  it('a one-time event that gives shells (walking into a room) gives them once, however often the player dies and walks in again', () => {
    const level = hall(
      (f) => push(f, cpAt('cp1', 8, 5, 1)),
      (fid) => [
        ev('gift', { kind: 'enter', area: { floor: fid, x: 14, y: 1, w: 4, h: 10 } }, [
          { do: 'give', item: 'ammo_shells' },
          { do: 'message', text: 'Supplies!' },
        ]),
      ],
    );
    const g = game(level, 'persistent');
    const said: string[] = [];
    g.onMessage = (t) => said.push(t);
    stand(g, 8.5, 5.5);
    const before = shells(g);
    stand(g, 15.5, 5.5);
    const after = shells(g);
    expect(after).toBeGreaterThan(before);
    const told = said.filter((t) => /Supplies/.test(t)).length;
    for (let i = 0; i < 5; i++) {
      die(g);
      stand(g, 15.5, 5.5);
    }
    expect({ shells: shells(g), told: said.filter((t) => /Supplies/.test(t)).length }).toEqual({ shells: after, told });
    expect(g.state().story.fired).toContain('gift');
  });

  it('a one-time event on reaching the checkpoint is not run again by Persistent comebacks', () => {
    const level = hall(
      (f) => push(f, cpAt('cp1', 8, 5, 1)),
      () => [ev('cpgift', { kind: 'checkpoint', thing: 'cp1' }, [{ do: 'give', item: 'ammo_shells' }])],
    );
    const g = game(level, 'persistent');
    stand(g, 8.5, 5.5);
    const got = shells(g);
    for (let i = 0; i < 5; i++) die(g);
    expect(shells(g)).toBe(got);
  });

  it('an event set off by a kill (a reward) is not given again: the enemy stays dead', () => {
    const level = hall(
      (f) => push(push(f, cpAt('cp1', 8, 5, 1)), { id: 'z1', type: 'enemy_zombie', x: 16.5, y: 5.5 }),
      () => [ev('bounty', { kind: 'kill', thing: 'z1' }, [{ do: 'give', item: 'ammo_shells' }])],
    );
    const g = game(level, 'persistent');
    stand(g, 8.5, 5.5);
    g.teleport(12.5, 5.5, 0);
    expect(shootDead(g, 'z1')).toBe(true);
    g.simulate({}, 0.5);
    const got = shells(g);
    for (let i = 0; i < 4; i++) {
      die(g);
      g.simulate({}, 1);
    }
    expect({ shells: shells(g), z1: g.state().enemies.find((e) => e.id === 'z1')!.mode }).toEqual({ shells: got, z1: 'dead' });
  });
});

// ------------------------------------------------------------------ player policy (B5 §5)

describe('CKQA PWR world: what the player keeps', () => {
  it('weapons, keys and ammo left are kept as they were at death: nothing refilled, nothing taken; health back to the start value', () => {
    const level = hall((f) => {
      f = push(f, cpAt('cp1', 8, 5, 1));
      f = placeThing(f, 'weapon_shotgun', { x: 12, y: 7 }, 0, 'gun');
      f = placeThing(f, 'key_blue', { x: 12, y: 3 }, 0, 'kb');
      return push(f, { id: 'z1', type: 'enemy_zombie', x: 30.5, y: 5.5 });
    });
    const g = game(level, 'persistent');
    stand(g, 8.5, 5.5);
    stand(g, 12.5, 7.5, 1.5);
    stand(g, 12.5, 3.5);
    // Spend some shells.
    g.teleport(20.5, 5.5, 0);
    me(g).player.yaw = 0;
    for (let i = 0; i < 8; i++) g.simulate({ fire: true }, 0.1);
    g.simulate({}, 1);
    const s = g.state();
    const at = { owned: s.owned, keys: s.keys, reserve: s.reserve };
    die(g);
    const b = g.state();
    expect({ owned: b.owned, keys: b.keys, reserve: b.reserve }).toEqual(at);
    expect(b.health).toBe(100);
  });
});

// ------------------------------------------------------------------ stable ids, deleted objects (B5 §11)

describe('CKQA PWR world: a kept checkpoint on a map changed since (Continue after the game was updated)', () => {
  /** v1: checkpoint 1, a shotgun ahead, a zombie ahead. */
  const v1 = () =>
    hall((f) => {
      f = push(f, cpAt('cp1', 8, 5, 1));
      f = placeThing(f, 'weapon_shotgun', { x: 12, y: 7 }, 0, 'gun');
      return push(f, { id: 'z1', type: 'enemy_zombie', x: 30.5, y: 5.5 });
    });
  /** v2: the creator took the shotgun and the zombie out, and put a medkit and another zombie in. */
  const v2 = () =>
    hall((f) => {
      f = push(f, cpAt('cp1', 8, 5, 1));
      f = placeThing(f, 'pickup_medkit', { x: 14, y: 3 }, 0, 'med');
      return push(f, { id: 'z3', type: 'enemy_zombie', x: 26.5, y: 7.5 });
    });
  function keptAtCp1(mode: 'normal' | 'persistent'): string {
    const g = game(v1(), mode);
    let text: string | null = null;
    g.onCheckpoint = (cp) => (text = cp ? checkpointToText(cp) : null);
    stand(g, 8.5, 5.5);
    expect(text).not.toBeNull();
    return text!;
  }
  for (const mode of ['normal', 'persistent'] as const) {
    it(`${mode}: enemies follow the map as it is now (by id): the removed one is gone, the added one is there`, () => {
      const map = v2();
      const g = game(map, mode);
      expect(g.backToCheckpoint(readKept(keptAtCp1(mode), map.id))).toBe(true);
      expect(g.state().enemies.map((e) => `${e.id}:${e.mode === 'dead' ? 'dead' : 'alive'}`)).toEqual(['z3:alive']);
    });

    it(`${mode}: pickups follow the map as it is now: the removed shotgun is not lying there, the added medkit is`, () => {
      const map = v2();
      const g = game(map, mode);
      expect(g.backToCheckpoint(readKept(keptAtCp1(mode), map.id))).toBe(true);
      const lying = g
        .state()
        .pickups.filter((p) => !p.taken)
        .map((p) => p.type)
        .sort();
      expect(lying).toEqual(['pickup_medkit']);
    });
  }
});

// ------------------------------------------------------------------ the record kept at a comeback (Continue)

describe('CKQA PWR world: what Continue comes back to after a Persistent comeback', () => {
  it('dying while a radio line is on screen: the comeback still keeps the world for Continue (the zombie killed stays dead)', () => {
    const radio = newDialogue('Radio', { pause: false, lines: [newLine({ text: 'They are coming through the east hall.' }), newLine({ text: 'Hold on.' })] });
    const level = hall(
      (f) => push(push(f, cpAt('cp1', 8, 5, 1)), { id: 'z1', type: 'enemy_zombie', x: 16.5, y: 5.5 }),
      (fid) => [ev('radio', { kind: 'enter', area: { floor: fid, x: 20, y: 1, w: 3, h: 10 } }, [{ do: 'dialogue', id: radio.id }])],
    );
    const story = { ...emptyStory(), dialogues: [radio] };
    const g = headlessGame(level, { settings: settings('persistent'), story });
    g.simulate({}, 0.2);
    let kept: ActiveCheckpoint | null = null;
    g.onCheckpoint = (cp) => (kept = cp);
    stand(g, 8.5, 5.5);
    g.teleport(12.5, 5.5, 0);
    expect(shootDead(g, 'z1')).toBe(true);
    stand(g, 21.5, 5.5);
    expect(g.talk.active).toBe(true);
    // Killed while the line is still on screen; back at checkpoint 1 (the line may go on).
    die(g);
    g.simulate({}, 1);
    for (let i = 0; i < 10 && g.talk.active; i++) g.talk.next();
    g.simulate({}, 1);
    expect(g.state().enemies.find((e) => e.id === 'z1')!.mode).toBe('dead');
    // Quit and Continue: the game kept for Continue is the one the player came back to.
    const back = readKept(checkpointToText(kept!)!, level.id);
    const g2 = headlessGame(level, { settings: settings('persistent'), story });
    g2.simulate({}, 0.2);
    expect(g2.backToCheckpoint(back)).toBe(true);
    expect({ z1: g2.state().enemies.find((e) => e.id === 'z1')!.mode, kills: g2.state().kills }).toEqual({ z1: 'dead', kills: 1 });
  });
});

// ------------------------------------------------------------------ objectives (B5 §4)

describe('CKQA PWR world: objectives', () => {
  it('a Persistent comeback leaves the objectives done as they were; a Normal one goes back to those done at the checkpoint', () => {
    for (const mode of ['persistent', 'normal'] as const) {
      const g = game(
        hall((f) => push(f, cpAt('cp1', 8, 5, 1))),
        mode,
      );
      // The player screen keeps the objectives; the game asks it for them (saves) and tells it after a load.
      let done: string[] = [];
      const told: (string[] | null)[] = [];
      g.objectivesDone = () => [...done];
      g.onObjectives = (d) => told.push(d);
      stand(g, 8.5, 5.5);
      done = ['find-the-key', 'open-the-gate'];
      told.length = 0;
      die(g);
      const last = told.length ? told[told.length - 1] : done;
      expect({ mode, objectives: last }).toEqual({ mode, objectives: mode === 'persistent' ? ['find-the-key', 'open-the-gate'] : [] });
    }
  });
});

// ------------------------------------------------------------------ long sessions (B5 §15)

describe('CKQA PWR world: 200 deaths in a row', () => {
  it('the kept record does not grow, nothing piles up, and a death costs no more at the end than at the start', () => {
    const level = hall((f) => {
      f = push(f, cpAt('cp1', 8, 5, 1));
      f = placeThing(f, 'weapon_shotgun', { x: 12, y: 7 }, 0, 'gun');
      return push(push(f, { id: 'z1', type: 'enemy_zombie', x: 30.5, y: 5.5 }), { id: 'z2', type: 'enemy_zombie', x: 30.5, y: 8.5 });
    });
    const g = game(level, 'persistent');
    let kept: ActiveCheckpoint | null = null;
    g.onCheckpoint = (cp) => (kept = cp);
    stand(g, 8.5, 5.5);
    stand(g, 12.5, 7.5);
    const inner = g as unknown as { effects: unknown[]; doorsPassed?: unknown[] };
    const sizes: number[] = [];
    const times: number[] = [];
    for (let i = 0; i < 200; i++) {
      const t0 = performance.now();
      die(g);
      g.simulate({}, 0.2);
      times.push(performance.now() - t0);
      if (i === 9 || i === 199) sizes.push(checkpointToText(kept!)!.length);
    }
    const st = g.state();
    expect(st.pickups.length).toBe(1);
    expect(st.enemies.length).toBe(2);
    expect(inner.effects.length).toBeLessThan(50);
    expect((inner.doorsPassed ?? []).length).toBeLessThanOrEqual(8);
    // The record after death 200 is the size of the one after death 10 (a few digits either way).
    expect(Math.abs(sizes[1] - sizes[0])).toBeLessThan(64);
    const avg = (a: number[]) => a.reduce((s, v) => s + v, 0) / a.length;
    expect(avg(times.slice(-20))).toBeLessThan(Math.max(3 * avg(times.slice(10, 30)), 5));
  });
});
