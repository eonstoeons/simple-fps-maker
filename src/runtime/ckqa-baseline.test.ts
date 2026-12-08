/**
 * CKQA (independent checkpoint bug hunter): reproductions against the checkpoint system as it is, played in the real
 * game with no screen (src/project/playable/headless.ts: the game's own Game class). Each test states the behaviour
 * the owner's checkpoint spec asks for; one that fails is a defect logged in tests/BUGS.md as CKP-n.
 */
import { describe, expect, it } from 'vitest';
import { createLevel } from '../project/defaults';
import { newDialogue, newLine } from '../project/dialogue';
import { setMapPlayerStart } from '../project/maps';
import { createRoom, placeDoor, placeThing, updateCells } from '../project/ops';
import { headlessGame } from '../project/playable/headless';
import { emptyStory, type GameEvent, type Story } from '../project/story';
import type { Floor, Level } from '../project/types';
import type { Game } from './game';

const LOOK = { wall: 'wall_concrete', floor: 'floor_concrete', ceiling: 'ceil_panels' };

/** One long room (inside x 1..28, y 1..6), the player start at (2, 3) facing east, and checkpoints where asked. */
function hall(cps: { id: string; x: number; y: number; order: number }[], more: (f: Floor) => Floor = (f) => f): Level {
  const base = createLevel('ckqa', 32, 8);
  let f: Floor = createRoom({ ...base.floors[0], things: [] }, { x: 0, y: 0, w: 30, h: 8 }, LOOK);
  for (const c of cps) {
    f = placeThing(f, 'checkpoint', { x: Math.floor(c.x), y: Math.floor(c.y) }, 0, c.id);
    f = { ...f, things: f.things.map((t) => (t.id === c.id ? { ...t, props: { ...t.props, order: c.order } } : t)) };
  }
  f = more(f);
  const l: Level = { ...base, floors: [f] };
  return setMapPlayerStart(l, f.id, { x: 2, y: 3 }, 0);
}

const ev = (id: string, trigger: GameEvent['trigger'], actions: GameEvent['actions'], once = true): GameEvent => ({ id, name: id, trigger, actions, once });

/** The project's story (dialogues…) and the map's events, which live in level.story (see withEvents). */
type StoryAndEvents = Story & { events: GameEvent[] };
function storyWith(events: GameEvent[], extra: (s: Story) => void = () => {}): StoryAndEvents {
  const s: StoryAndEvents = { ...emptyStory(), events };
  extra(s);
  return s;
}

/** The map's events live in level.story (the game reads them there); the rest of the story comes in the options. */
const withEvents = (l: Level, s: StoryAndEvents): Level => ({ ...l, story: { ...l.story, events: s.events } });

/** Stand on a spot for a moment (the game checks checkpoints every step). */
function stand(g: Game, x: number, y: number, secs = 0.2): void {
  g.teleport(x, y, 0);
  g.simulate({}, secs);
}

describe('CKQA baseline: reaching a checkpoint', () => {
  it('CKP-5 (CKRT row, independent repro): a checkpoint walked over while a radio line is on screen still counts', () => {
    // A story map: a radio line plays as the map starts (it does not hold the game; the box reads itself out).
    const radio = newDialogue('Radio', { pause: false, lines: [newLine({ text: 'Keep moving, the bridge is ahead.' }), newLine({ text: 'Do not stop.' })] });
    const story = storyWith([ev('radio', { kind: 'start' }, [{ do: 'dialogue', id: radio.id }])], (s) => {
      s.dialogues = [radio];
    });
    const g = headlessGame(withEvents(hall([{ id: 'cp1', x: 10.5, y: 3.5, order: 1 }]), story), { story });
    g.simulate({}, 0.2);
    expect(g.talk.active).toBe(true);
    expect(g.talk.holds).toBe(false);
    // The player runs across checkpoint 1 while the line is still showing, and on.
    for (let x = 8.5; x <= 14.5; x += 0.25) stand(g, x, 3.5, 0.05);
    // The radio line ends (as the dialogue box would close it).
    for (let i = 0; i < 10 && g.talk.active; i++) g.talk.next();
    g.simulate({}, 0.5);
    expect(g.state().checkpoint).toBe(1);
  });

  it('CKP-20: a checkpoint an event has hidden cannot be reached', () => {
    // The map's events hide checkpoint 1 at the start (a builder took it out of play until later).
    const story = storyWith([ev('hide', { kind: 'start' }, [{ do: 'hide', thing: 'cp1' }])]);
    const g = headlessGame(withEvents(hall([{ id: 'cp1', x: 10.5, y: 3.5, order: 1 }]), story), { story });
    g.simulate({}, 0.2);
    stand(g, 10.5, 3.5);
    expect(g.state().checkpoint).toBe(0);
    expect(g.state().checkpoints.map((c) => c.id)).toEqual([]);
  });

  it('CKP-21: a hidden checkpoint shown, hidden and shown again is one checkpoint, not two', () => {
    const story = storyWith([
      ev('show1', { kind: 'time', seconds: 0.5 }, [{ do: 'show', thing: 'cp1' }]),
      ev('hide', { kind: 'time', seconds: 1 }, [{ do: 'hide', thing: 'cp1' }]),
      ev('show2', { kind: 'time', seconds: 1.5 }, [{ do: 'show', thing: 'cp1' }]),
    ]);
    const lvl = hall([{ id: 'cp1', x: 10.5, y: 3.5, order: 1 }]);
    lvl.floors[0].things = lvl.floors[0].things.map((t) => (t.id === 'cp1' ? { ...t, props: { ...t.props, hidden: true } } : t));
    const g = headlessGame(withEvents(lvl, story), { story });
    g.simulate({}, 2.5);
    expect(g.state().checkpoints.filter((c) => c.id === 'cp1')).toHaveLength(1);
  });
});

describe('CKQA baseline: coming back to a checkpoint', () => {
  it('back at the checkpoint: keys, doors and pickups as they were then; nothing taken after it comes along or doubles', () => {
    const lvl = hall([{ id: 'cp1', x: 12.5, y: 3.5, order: 1 }], (f) => {
      f = placeThing(f, 'key_red', { x: 6, y: 3 }, 0, 'kr');
      f = placeThing(f, 'key_blue', { x: 16, y: 3 }, 0, 'kb');
      return placeThing(f, 'exit', { x: 27, y: 3 }, 0, 'exit');
    });
    const g = headlessGame(lvl);
    g.simulate({}, 0.2);
    stand(g, 6.5, 3.5);
    expect(g.state().keys).toEqual(['red']);
    stand(g, 12.5, 3.5);
    expect(g.state().checkpoint).toBe(1);
    stand(g, 16.5, 3.5);
    expect([...g.state().keys].sort()).toEqual(['blue', 'red']);
    g.setCondition(0);
    expect(g.dead).toBe(true);
    expect(g.backToCheckpoint()).toBe(true);
    const s = g.state();
    expect(s.keys).toEqual(['red']);
    expect(s.pickups.filter((p) => p.type === 'key_red' && !p.taken)).toHaveLength(0);
    expect(s.pickups.filter((p) => p.type === 'key_blue' && !p.taken)).toHaveLength(1);
    expect(Math.hypot(s.x - 12.5, s.y - 3.5)).toBeLessThan(0.01);
    expect(s.dead).toBe(false);
  });

  it('CKP-22: Continue after the game was changed: an old checkpoint never puts the player inside a wall', () => {
    // Version 1 of the map: checkpoint 1 in the open middle of the hall.
    const v1 = hall([{ id: 'cp1', x: 12.5, y: 3.5, order: 1 }]);
    const g1 = headlessGame(v1);
    g1.simulate({}, 0.2);
    stand(g1, 12.5, 3.5);
    const kept = (g1 as unknown as { checkpoint: Parameters<Game['backToCheckpoint']>[0] }).checkpoint;
    expect(kept?.n).toBe(1);
    // Version 2 (the maker changed the map and exported it again): a pillar now stands where the checkpoint was, and the
    // checkpoint moved. The player's kept Continue still holds version 1's checkpoint.
    const v2 = hall([{ id: 'cp1', x: 20.5, y: 3.5, order: 1 }], (f) => updateCells(f, [3 * f.width + 12], (c) => ({ ...c, kind: 'wall' as const })));
    const g2 = headlessGame(v2);
    g2.simulate({}, 0.2);
    const ok = g2.backToCheckpoint(kept!);
    // Either the old checkpoint is refused (the map starts as new), or the player comes back somewhere they can stand.
    const s = g2.state();
    const inWall = v2.floors[0].cells[Math.floor(s.y) * v2.floors[0].width + Math.floor(s.x)].kind !== 'floor';
    expect({ ok, inWall }).not.toEqual({ ok: true, inWall: true });
  });

  it('CKP-22b: Continue after a door was added earlier in the map: the doors opened come back as the same doors', () => {
    // Version 1: one door at x 8, opened before checkpoint 1 (x 12).
    const v1 = hall([{ id: 'cp1', x: 12.5, y: 3.5, order: 1 }], (f) => placeDoor(f, { x: 8, y: 3 }, { texture: 'door_metal', key: null }));
    const g1 = headlessGame(v1);
    g1.simulate({}, 0.2);
    stand(g1, 7.5, 3.5);
    g1.simulate({ use: true }, 0.1);
    g1.simulate({}, 1.5);
    expect(g1.state().doors[0].open).toBeGreaterThan(0.9);
    stand(g1, 12.5, 3.5);
    const kept = (g1 as unknown as { checkpoint: Parameters<Game['backToCheckpoint']>[0] }).checkpoint;
    expect(kept?.n).toBe(1);
    // Version 2: a second door at x 4, before the first in the map's order.
    const v2 = hall([{ id: 'cp1', x: 12.5, y: 3.5, order: 1 }], (f) =>
      placeDoor(placeDoor(f, { x: 8, y: 3 }, { texture: 'door_metal', key: null }), { x: 4, y: 3 }, { texture: 'door_metal', key: null }),
    );
    const g2 = headlessGame(v2);
    g2.simulate({}, 0.2);
    const ok = g2.backToCheckpoint(kept!);
    if (!ok) return; // refusing an old checkpoint is fine
    const doors = g2.state().doors;
    const at4 = doors.find((d) => d.x === 4)!;
    const at8 = doors.find((d) => d.x === 8)!;
    // The door at 4 was never opened; the one at 8 was.
    expect({ at4: at4.open > 0.5, at8: at8.open > 0.5 }).toEqual({ at4: false, at8: true });
  });
});
