/**
 * CKQA: adversarial checkpoint cases in the real game, alone (owner spec Block 4 Part 11, Block 2 Part 4): dying on
 * or entering a checkpoint, two checkpoints at once, walking back over an older one, dying while a door opens or a
 * lift moves, a checkpoint crossed while a radio line plays and then an arena locks, saving right after a checkpoint
 * and reloading, ten deaths in a row, and the resource safeguard. The game's own Game class with no screen.
 */
import { describe, expect, it } from 'vitest';
import { createLevel, defaultSettings } from '../project/defaults';
import { newDialogue, newLine } from '../project/dialogue';
import { setMapPlayerStart } from '../project/maps';
import { createRoom, placeDoor, placeThing, updateCells } from '../project/ops';
import { headlessGame } from '../project/playable/headless';
import { isMelee } from '../project/rules';
import { emptyStory, type GameEvent, type Story } from '../project/story';
import type { Cell, Floor, Level, Thing } from '../project/types';
import type { ActiveCheckpoint, Game, QuickSave } from './game';

const LOOK = { wall: 'wall_concrete', floor: 'floor_concrete', ceiling: 'ceil_panels' };
const setCells = (f: Floor, list: [number, number][], patch: Partial<Cell>): Floor =>
  updateCells(
    f,
    list.map(([x, y]) => y * f.width + x),
    (c) => ({ ...c, ...patch }),
  );
const push = (f: Floor, t: Partial<Thing> & Pick<Thing, 'id' | 'type' | 'x' | 'y'>): Floor => ({ ...f, things: [...f.things, { angle: 0, props: {}, ...t }] });
const cpAt = (id: string, x: number, y: number, order: number, angle = 0) => ({
  id,
  type: 'checkpoint' as const,
  x: x + 0.5,
  y: y + 0.5,
  angle,
  props: { order },
});

/** One long hall (inside x 1..38, y 1..10), the start at (3, 5) facing east, the exit at (37, 5). */
function hall(more: (f: Floor) => Floor = (f) => f, ceiling = 16): Level {
  const base = createLevel('ckqa-adv', 42, 12);
  let f: Floor = createRoom({ ...base.floors[0], things: [] }, { x: 0, y: 0, w: 40, h: 12 }, { ...LOOK, ceilingHeight: ceiling });
  f = placeThing(f, 'exit', { x: 37, y: 5 }, 0, 'exit');
  f = more(f);
  return setMapPlayerStart({ ...base, floors: [f] }, f.id, { x: 3, y: 5 }, 0);
}

const ev = (id: string, trigger: GameEvent['trigger'], actions: GameEvent['actions'], once = true): GameEvent => ({ id, name: id, trigger, actions, once });
function withStory(level: Level, events: GameEvent[], extra: (s: Story) => void = () => {}): { level: Level; story: Story } {
  const story = emptyStory();
  extra(story);
  return { level: { ...level, story: { ...level.story, events } }, story };
}

function stand(g: Game, x: number, y: number, secs = 0.2): void {
  g.teleport(x, y, 0);
  g.simulate({}, secs);
}
const cpOf = (g: Game) => (g as unknown as { checkpoint: ActiveCheckpoint | null }).checkpoint;

describe('CKQA adversarial: reaching checkpoints', () => {
  it('dying on the very step a checkpoint is entered: it is not reached, and the death screen offers no checkpoint', () => {
    const g = headlessGame(hall((f) => push(f, cpAt('cp1', 12, 5, 1))));
    g.simulate({}, 0.2);
    g.teleport(12.5, 5.5, 0);
    g.damage(1000);
    g.simulate({}, 0.2);
    expect(g.state().checkpoint).toBe(0);
    expect(g.backToCheckpoint()).toBe(false);
  });

  it('two checkpoints a step apart reached in the same moment: the higher one counts, and the player comes back on it', () => {
    // Listed in the map with 2 before 1.
    const g = headlessGame(hall((f) => push(push(f, cpAt('cp2', 13, 5, 2)), cpAt('cp1', 12, 5, 1))));
    g.simulate({}, 0.2);
    stand(g, 13.0, 5.5, 0.05);
    expect(g.state().checkpoint).toBe(2);
    stand(g, 20.5, 5.5);
    g.damage(1000);
    expect(g.backToCheckpoint()).toBe(true);
    const s = g.state();
    expect([s.checkpoint, Math.round(s.x * 10) / 10, Math.round(s.y * 10) / 10]).toEqual([2, 13.5, 5.5]);
  });

  it('walking back over an older checkpoint changes nothing; dying brings the player to the newer one', () => {
    const g = headlessGame(hall((f) => push(push(f, cpAt('cp1', 10, 5, 1)), cpAt('cp2', 20, 5, 2))));
    g.simulate({}, 0.2);
    stand(g, 10.5, 5.5);
    stand(g, 20.5, 5.5);
    stand(g, 10.5, 5.5);
    expect(g.state().checkpoint).toBe(2);
    g.damage(1000);
    expect(g.backToCheckpoint()).toBe(true);
    expect(Math.round(g.state().x)).toBe(21);
  });

  it('CKP-23: a checkpoint crossed while a radio line plays, then an arena locks behind the player before the line ends: coming back there is not a softlock', () => {
    // Hall A (x 1..18) | wall at x 19 with a switch-only door at (19, 5), opened by the map at the start | arena B.
    // Walking into B shuts the door and shows an enemy; killing it opens the door again. A radio line plays from the start.
    const radio = newDialogue('Radio', { pause: false, lines: [newLine({ text: 'Get to the arena.' }), newLine({ text: 'Careful in there.' })] });
    let level = hall((f) => {
      const wall: [number, number][] = [];
      for (let y = 1; y <= 10; y++) if (y !== 5) wall.push([19, y]);
      f = setCells(f, wall, { kind: 'wall' } as Partial<Cell>);
      f = placeDoor(f, { x: 19, y: 5 }, { texture: 'door_metal', key: null, remote: true });
      f = push(f, { id: 'z1', type: 'enemy_zombie', x: 30.5, y: 8.5, props: { hidden: true } });
      return push(f, cpAt('cp1', 12, 5, 1));
    });
    const fid = level.floors[0].id;
    const built = withStory(
      level,
      [
        ev('open', { kind: 'start' }, [
          { do: 'door', floor: fid, x: 19, y: 5, open: true },
          { do: 'dialogue', id: radio.id },
        ]),
        ev('lock', { kind: 'enter', area: { floor: fid, x: 22, y: 1, w: 12, h: 10 } }, [
          { do: 'door', floor: fid, x: 19, y: 5, open: false },
          { do: 'show', thing: 'z1' },
        ]),
        ev('free', { kind: 'kill', thing: 'z1' }, [{ do: 'door', floor: fid, x: 19, y: 5, open: true }]),
      ],
      (s) => {
        s.dialogues = [radio];
      },
    );
    level = built.level;
    const g = headlessGame(level, { story: built.story });
    g.simulate({}, 2);
    expect(g.talk.active).toBe(true);
    const door = () => g.state().doors.find((d) => d.x === 19 && d.y === 5)!.open;
    expect(door()).toBeGreaterThan(0.9);
    // Over the checkpoint while the line is on screen, through the door and into the arena.
    stand(g, 12.5, 5.5, 0.1);
    stand(g, 17.5, 5.5, 0.1);
    stand(g, 25.5, 5.5, 1.5);
    expect(door()).toBeLessThan(0.1);
    // The line ends; then the player dies in the arena.
    for (let i = 0; i < 10 && g.talk.active; i++) g.talk.next();
    g.simulate({}, 0.2);
    // CKRT's fix (CKP-23): a checkpoint crossed during a line waits only while the player stays on it; moving on drops
    // it (missed, never a trap). Either way the player must not be shut out of the arena.
    const reached = g.state().checkpoint;
    expect([0, 1]).toContain(reached);
    g.damage(1000);
    if (reached === 0) {
      // No checkpoint: the death screen restarts the map, and the start event opens the door again.
      expect(g.backToCheckpoint()).toBe(false);
      g.restart();
      g.simulate({}, 2);
      expect({ checkpoint: g.state().checkpoint, door: door() > 0.9, alive: !g.dead }).toEqual({ checkpoint: 0, door: true, alive: true });
      // Walking over it again (the line still on screen after the restart, but standing on the pad until it ends) takes it.
      stand(g, 12.5, 5.5, 0.1);
      for (let i = 0; i < 10 && g.talk.active; i++) g.talk.next();
      g.simulate({}, 0.3);
      expect(g.state().checkpoint).toBe(1);
      return;
    }
    expect(g.backToCheckpoint()).toBe(true);
    g.simulate({}, 2);
    const s = g.state();
    // Back on checkpoint 1 in hall A. The arena must be enterable again: the door open (as when the checkpoint was crossed),
    // or at least openable by the player.
    expect(Math.round(s.x)).toBe(13);
    g.teleport(18.5, 5.5, 0);
    (g as unknown as { player: { yaw: number } }).player.yaw = 0;
    g.simulate({ use: true }, 0.1);
    g.simulate({}, 2);
    expect({ door: door() > 0.9, alive: !g.dead }).toEqual({ door: true, alive: true });
  });

  it('CKP-23 follow-up (CKP-5 again?): a checkpoint walked over during a long radio line, nothing else happening, is taken once the line ends', () => {
    // The radio line runs for its whole length (nobody presses on); the checkpoint is a few steps from the start. The
    // player walks over it and on down an empty hall: nothing in the world changes while the line plays.
    const radio = newDialogue('Radio', { pause: false, lines: [newLine({ text: 'This is a long opening briefing that keeps talking while you walk.' })] });
    let level = hall((f) => push(f, cpAt('cp1', 8, 5, 1)));
    const built = withStory(level, [ev('talk', { kind: 'start' }, [{ do: 'dialogue', id: radio.id }])], (s) => {
      s.dialogues = [radio];
    });
    level = built.level;
    const g = headlessGame(level, { story: built.story });
    g.simulate({}, 0.5);
    const talking = g.talk.active;
    // Walk over the pad and on, at walking pace (about 5 cells a second), well past it.
    for (let x = 4.5; x <= 20.5; x += 0.5) {
      g.teleport(x, 5.5, 0);
      g.simulate({}, 0.1);
    }
    const stillTalking = g.talk.active;
    // The line ends (the dialogue box moves a line that does not pause on by itself; with no screen, as it does).
    for (let i = 0; i < 10 && g.talk.active; i++) g.talk.next();
    g.simulate({}, 0.5);
    const cp = g.state().checkpoints.find((c) => c.id === 'cp1')!;
    // CKP-5's promise: not silently missed. (Coming back to it must still be safe: nothing changed since the crossing.)
    expect({ talking, stillTalking, checkpoint: g.state().checkpoint, lit: cp.lit }).toEqual({ talking: true, stillTalking: true, checkpoint: 1, lit: true });
    g.damage(1000);
    expect(g.backToCheckpoint()).toBe(true);
    expect(Math.round(g.state().x)).toBe(9);
  });
});

describe('CKQA adversarial: CKP-25 fix (a checkpoint crossed during a radio line waits while the world is the same)', () => {
  const radioMap = (more: (f: Floor) => Floor) => {
    const radio = newDialogue('Radio', { pause: false, lines: [newLine({ text: 'A long briefing that keeps talking while you walk on.' })] });
    let level = hall((f) => more(push(f, cpAt('cp1', 8, 5, 1))));
    const built = withStory(level, [ev('talk', { kind: 'start' }, [{ do: 'dialogue', id: radio.id }])], (s) => {
      s.dialogues = [radio];
    });
    level = built.level;
    return headlessGame(level, { story: built.story });
  };
  const walkOn = (g: Game, to = 20.5) => {
    for (let x = 4.5; x <= to; x += 0.5) {
      g.teleport(x, 5.5, 0);
      g.simulate({}, 0.1);
    }
  };
  const endLine = (g: Game) => {
    for (let i = 0; i < 10 && g.talk.active; i++) g.talk.next();
    g.simulate({}, 0.5);
  };

  it('a small health vial (a Breadcrumbs vial) picked up a few steps after the pad does not lose the checkpoint', () => {
    const g = radioMap((f) => placeThing(f, 'pickup_vial', { x: 12, y: 5 }, 0, 'vial'));
    g.simulate({}, 0.5);
    g.setCondition(60);
    walkOn(g);
    expect(g.state().pickups.find((p) => p.type === 'pickup_vial')?.taken).toBe(true);
    endLine(g);
    expect(g.state().checkpoint).toBe(1);
  });

  it('a door the player opens on the way does not lose it; coming back there is safe', () => {
    const g = radioMap((f) => {
      const wall: [number, number][] = [];
      for (let y = 1; y <= 10; y++) if (y !== 5) wall.push([14, y]);
      f = setCells(f, wall, { kind: 'wall' } as Partial<Cell>);
      return placeDoor(f, { x: 14, y: 5 }, { texture: 'door_metal', key: null });
    });
    g.simulate({}, 0.5);
    walkOn(g, 12.5);
    (g as unknown as { player: { yaw: number } }).player.yaw = 0;
    g.simulate({ use: true }, 0.1);
    g.simulate({}, 1.5);
    walkOn(g, 20.5);
    endLine(g);
    expect(g.state().checkpoint).toBe(1);
    g.damage(1000);
    expect(g.backToCheckpoint()).toBe(true);
    g.simulate({}, 1);
    expect({ x: Math.round(g.state().x), dead: g.dead }).toEqual({ x: 9, dead: false });
  });

  it('a kill after the crossing drops it (the world changed): never a trap, and walking back over it takes it', () => {
    const g = radioMap((f) => push(f, { id: 'z', type: 'enemy_zombie', x: 16.5, y: 5.5 }));
    g.simulate({}, 0.5);
    walkOn(g, 12.5);
    const e = (g as unknown as { enemies: { id: string; health: number }[] }).enemies.find((q) => q.id === 'z')!;
    e.health = 1;
    for (let t = 0; t < 2 && g.state().enemies.find((q) => q.id === 'z')!.mode !== 'dead'; t += 0.1) {
      (g as unknown as { player: { yaw: number; pitch: number } }).player.yaw = 0;
      g.setCondition(100);
      g.simulate({ fire: true }, 0.1);
    }
    endLine(g);
    expect(g.state().checkpoint).toBe(0);
    stand(g, 8.5, 5.5, 0.3);
    expect(g.state().checkpoint).toBe(1);
  });
});

describe('CKQA adversarial: dying while things move', () => {
  it('dying while a door opens (after the checkpoint): back at the checkpoint the door is as it was then and opens again', () => {
    const g = headlessGame(
      hall((f) => {
        const wall: [number, number][] = [];
        for (let y = 1; y <= 10; y++) if (y !== 5) wall.push([16, y]);
        f = setCells(f, wall, { kind: 'wall' } as Partial<Cell>);
        f = placeDoor(f, { x: 16, y: 5 }, { texture: 'door_metal', key: null });
        return push(f, cpAt('cp1', 10, 5, 1));
      }),
    );
    g.simulate({}, 0.2);
    stand(g, 10.5, 5.5);
    g.teleport(15.5, 5.5, 0);
    (g as unknown as { player: { yaw: number } }).player.yaw = 0;
    g.simulate({ use: true }, 0.15);
    const opening = g.state().doors[0].open;
    expect(opening).toBeGreaterThan(0);
    expect(opening).toBeLessThan(0.95);
    g.damage(1000);
    expect(g.backToCheckpoint()).toBe(true);
    expect(g.state().doors[0].open).toBe(0);
    g.teleport(15.5, 5.5, 0);
    (g as unknown as { player: { yaw: number } }).player.yaw = 0;
    g.simulate({ use: true }, 0.1);
    g.simulate({}, 2);
    expect(g.state().doors[0].open).toBeGreaterThan(0.95);
  });

  it('dying while riding a lift up: back at the checkpoint the lift is down again and takes the player up', () => {
    const g = headlessGame(
      hall((f) => {
        const ledge: [number, number][] = [];
        for (let y = 1; y <= 10; y++) for (let x = 22; x <= 38; x++) ledge.push([x, y]);
        f = setCells(f, ledge, { floorHeight: 8 } as Partial<Cell>);
        f = setCells(f, [[21, 5]], { lift: { to: 8, wait: 3, speed: 4, touch: true } } as Partial<Cell>);
        return push(f, cpAt('cp1', 12, 5, 1));
      }, 24),
    );
    g.simulate({}, 0.2);
    stand(g, 12.5, 5.5);
    stand(g, 21.5, 5.5, 0.6);
    const mid = g.state().lifts[0];
    expect(mid.moving).toBe(true);
    g.damage(1000);
    expect(g.backToCheckpoint()).toBe(true);
    const l = g.state().lifts[0];
    expect(l.pos).toBe(l.low);
    stand(g, 21.5, 5.5, 4);
    expect(g.state().z).toBeGreaterThanOrEqual(7.9);
  });
});

describe('CKQA adversarial: dying as a fight or the map ends', () => {
  /** Face east and fire until enemy `id` is dead (at most `secs`). */
  function shootDead(g: Game, id: string, secs = 12): boolean {
    for (let t = 0; t < secs; t += 0.1) {
      const e = g.state().enemies.find((q) => q.id === id)!;
      if (e.mode === 'dead') return true;
      const s = g.state();
      (g as unknown as { player: { yaw: number; pitch: number } }).player.yaw = Math.atan2(e.y - s.y, e.x - s.x);
      (g as unknown as { player: { yaw: number; pitch: number } }).player.pitch = 0;
      g.setCondition(100);
      g.simulate({ fire: true }, 0.1);
    }
    return g.state().enemies.find((q) => q.id === id)!.mode === 'dead';
  }

  it('dying the moment the guard whose death opens the way dies: back at the checkpoint it is alive, and killing it again still opens the way', () => {
    let level = hall((f) => {
      const wall: [number, number][] = [];
      for (let y = 1; y <= 10; y++) if (y !== 5) wall.push([24, y]);
      f = setCells(f, wall, { kind: 'wall' } as Partial<Cell>);
      f = placeDoor(f, { x: 24, y: 5 }, { texture: 'door_metal', key: null, remote: true });
      f = push(f, { id: 'guard', type: 'enemy_zombie', x: 20.5, y: 5.5, props: {} });
      return push(f, cpAt('cp1', 10, 5, 1));
    });
    const fid = level.floors[0].id;
    const built = withStory(level, [ev('open', { kind: 'kill', thing: 'guard' }, [{ do: 'door', floor: fid, x: 24, y: 5, open: true }])]);
    level = built.level;
    const g = headlessGame(level, { story: built.story });
    g.simulate({}, 0.2);
    stand(g, 10.5, 5.5);
    expect(g.state().checkpoint).toBe(1);
    g.teleport(15.5, 5.5, 0);
    expect(shootDead(g, 'guard')).toBe(true);
    g.damage(1000);
    expect(g.dead).toBe(true);
    expect(g.backToCheckpoint()).toBe(true);
    const door = () => g.state().doors.find((d) => d.x === 24)!.open;
    expect(g.state().enemies.find((q) => q.id === 'guard')!.mode).not.toBe('dead');
    expect(door()).toBeLessThan(0.1);
    g.teleport(15.5, 5.5, 0);
    expect(shootDead(g, 'guard')).toBe(true);
    g.simulate({}, 2);
    expect(door()).toBeGreaterThan(0.9);
  });

  it('hurt to death on the exit as the map ends: the map counts as finished, not as a death to go back from', () => {
    const g = headlessGame(hall((f) => push(f, cpAt('cp1', 10, 5, 1))));
    g.simulate({}, 0.2);
    stand(g, 10.5, 5.5);
    stand(g, 37.5, 5.5, 0.3);
    expect(g.state().finished).toBe(true);
    g.damage(1000);
    g.simulate({}, 0.5);
    expect({ finished: g.state().finished, dead: g.dead }).toEqual({ finished: true, dead: false });
  });
});

describe('CKQA adversarial: saves and repeated deaths', () => {
  it('saved right after a checkpoint, the page reloaded (Continue), then dying at once: back at the same checkpoint', () => {
    const level = hall((f) => push(placeThing(f, 'key_red', { x: 15, y: 5 }, 0, 'kr'), cpAt('cp1', 12, 5, 1)));
    const g1 = headlessGame(level);
    g1.simulate({}, 0.2);
    stand(g1, 12.5, 5.5);
    const cp = cpOf(g1)!;
    expect(cp.n).toBe(1);
    // As Session.checkpointToText keeps it: the save as text, the automap left out.
    const text = JSON.stringify({ ...cp.save, seen: [] });
    const save = JSON.parse(text) as QuickSave;
    const g2 = headlessGame(level);
    expect(g2.backToCheckpoint({ n: cp.n, id: cp.id, save })).toBe(true);
    g2.damage(1000);
    expect(g2.dead).toBe(true);
    expect(g2.backToCheckpoint()).toBe(true);
    const s = g2.state();
    expect([s.dead, s.checkpoint, Math.round(s.x * 10) / 10]).toEqual([false, 1, 12.5]);
    stand(g2, 15.5, 5.5);
    expect(g2.state().keys).toEqual(['red']);
  });

  it('ten deaths in a row at one checkpoint: the same place, kit, keys, items, enemies and story every time', () => {
    const talk = newDialogue('Commander', { lines: [newLine({ text: 'Checkpoint secured.' })] });
    let level = hall((f) => {
      f = placeThing(f, 'key_red', { x: 6, y: 5 }, 0, 'kr');
      f = placeThing(f, 'key_blue', { x: 16, y: 5 }, 0, 'kb');
      f = placeThing(f, 'ammo_bullets', { x: 17, y: 3 }, 0, 'am');
      f = placeThing(f, 'pickup_health', { x: 17, y: 7 }, 0, 'hp');
      f = push(f, { id: 'z', type: 'enemy_zombie', x: 33.5, y: 2.5, props: {} });
      return push(f, cpAt('cp1', 12, 5, 1));
    });
    const built = withStory(level, [ev('said', { kind: 'pickup', thing: 'kb' }, [{ do: 'flag', flag: 'blue_taken', on: true }])], (s) => {
      s.dialogues = [talk];
    });
    level = built.level;
    const settings = { ...defaultSettings('', level.id), preventResourceSoftlocks: true };
    const g = headlessGame(level, { story: built.story, settings });
    g.simulate({}, 0.2);
    stand(g, 6.5, 5.5);
    g.setCondition(9, 0);
    g.setReserve('bullets', 0);
    stand(g, 12.5, 5.5);
    expect(g.state().checkpoint).toBe(1);
    const look = () => {
      const s = g.state();
      return JSON.stringify({
        x: Math.round(s.x * 100) / 100,
        y: Math.round(s.y * 100) / 100,
        yaw: Math.round(s.yaw),
        hp: s.health,
        reserve: s.reserve,
        owned: s.owned,
        keys: [...s.keys].sort(),
        items: s.pickups.filter((p) => !p.taken).length,
        enemies: s.enemies.filter((e) => e.mode !== 'dead').length,
        cps: s.checkpoints.length,
        cp: s.checkpoint,
      });
    };
    const seen: string[] = [];
    for (let d = 0; d < 10; d++) {
      // After the checkpoint: take the blue key, the ammo and the health, then die.
      stand(g, 16.5, 5.5);
      stand(g, 17.5, 3.5);
      stand(g, 17.5, 7.5);
      g.damage(1000);
      expect(g.backToCheckpoint()).toBe(true);
      seen.push(look());
    }
    expect(new Set(seen).size).toBe(1);
    const s = JSON.parse(seen[0]);
    expect(s.keys).toEqual(['red']);
    expect(s.items).toBe(3);
    expect(s.hp).toBeGreaterThanOrEqual(50);
  });

  it('resource safeguard on: reached nearly dead with no ammo, back with at least half health, some ammo and a melee weapon; never more than the floor', () => {
    const level = hall((f) => push(f, cpAt('cp1', 12, 5, 1)));
    const settings = { ...defaultSettings('', level.id), preventResourceSoftlocks: true };
    const g = headlessGame(level, { settings });
    g.simulate({}, 0.2);
    g.setCondition(3, 0);
    for (const a of ['bullets', 'shells', 'rockets', 'cells'] as const) g.setReserve(a, 0);
    (g as unknown as { mags: Record<string, number> }).mags.pistol = 0;
    stand(g, 12.5, 5.5);
    g.damage(1000);
    expect(g.backToCheckpoint()).toBe(true);
    const a = g.state();
    expect(a.health).toBeGreaterThanOrEqual(50);
    expect(a.owned.some((w) => isMelee(w))).toBe(true);
    const ammo = (a.reserve as Record<string, number>).bullets ?? 0;
    expect(ammo).toBeGreaterThan(0);
    // Again: the same, not more.
    g.damage(1000);
    g.backToCheckpoint();
    const b = g.state();
    expect([b.health, (b.reserve as Record<string, number>).bullets]).toEqual([a.health, ammo]);
  });

  it('resource safeguard off (a project saved before it): back exactly as reached', () => {
    const level = hall((f) => push(f, cpAt('cp1', 12, 5, 1)));
    const settings = { ...defaultSettings('', level.id) };
    delete (settings as { preventResourceSoftlocks?: boolean }).preventResourceSoftlocks;
    const g = headlessGame(level, { settings });
    g.simulate({}, 0.2);
    g.setCondition(3, 0);
    stand(g, 12.5, 5.5);
    g.damage(1000);
    expect(g.backToCheckpoint()).toBe(true);
    expect(g.state().health).toBe(3);
  });
});
