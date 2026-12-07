import { describe, expect, it } from 'vitest';
import { createLevel } from './defaults';
import { newDialogue, newLine } from './dialogue';
import { farthestSpot, freeCell, startSpot } from './fixes';
import { addFloor, editFloor, setMapPlayerStart } from './maps';
import { createCorridor, createRoom, placeDoor, placeThing, removeDoor, setThingProps } from './ops';
import { emptyStory, newCutscene, newDocument, newEvent, newSequence, type Story } from './story';
import { TEMPLATES, createProjectFromTemplate } from './templates';
import type { Floor, Level } from './types';
import { validateAll, validateStory } from './validate';

const tex = { wall: 'wall_concrete', floor: 'floor_concrete', ceiling: 'ceil_panels' };
const on = (l: Level, f: number, fn: (fl: Floor) => Floor) => editFloor(l, l.floors[f].id, fn);
const ids = (l: Level, story?: Story) => validateAll(l, () => true, story).map((p) => p.id.split(':')[0]);
// The events here are about what they point at: one with no actions yet ("does nothing yet") is not the point.
const storyIds = (l: Level, story?: Story) =>
  validateStory(l, story)
    .map((p) => p.id.split(':')[0])
    .filter((id) => id !== 'event-empty');

/** Two rooms joined by a corridor with a door at (10, 4); the start, if asked, in the left room. */
function twoRooms(door: { key?: 'red' | null } = {}, withStart = true): Level {
  let l = on(createLevel('t', 24, 10), 0, (f) => {
    f = createRoom(f, { x: 0, y: 0, w: 8, h: 8 }, tex);
    f = createRoom(f, { x: 13, y: 0, w: 8, h: 8 }, tex);
    f = createCorridor(f, { x: 7, y: 4 }, { x: 13, y: 4 }, { width: 1, bend: 'horizontal-first', ...tex });
    return placeDoor(f, { x: 10, y: 4 }, { texture: 'door_metal', key: door.key ?? null });
  });
  if (withStart) l = setMapPlayerStart(l, l.floors[0].id, { x: 2, y: 2 });
  return l;
}

const thingAt = (l: Level, f: number, type: Parameters<typeof placeThing>[1], x: number, y: number, props = {}) =>
  on(l, f, (fl) => placeThing(fl, type, { x, y }, 0, `t_${x}_${y}`, props));

describe('story checks', () => {
  it('finds nothing wrong in the built-in templates', () => {
    for (const { id: t } of TEMPLATES) {
      if (t === 'empty') continue;
      const p = createProjectFromTemplate('T', t);
      const bad = validateAll(p.levels[0], () => true, p.story).filter((x) => x.severity !== 'info');
      expect(bad, t).toEqual([]);
    }
  });

  it('warns about an event that points at a deleted object, door or cutscene', () => {
    let l = thingAt(twoRooms(), 0, 'enemy_zombie', 15, 3, { hidden: true });
    const ev = newEvent('Ambush', 'enter');
    ev.trigger.area = { floor: l.floors[0].id, x: 12, y: 3, w: 2, h: 2 };
    ev.actions = [{ do: 'show', thing: 't_15_3' }];
    l = { ...l, story: { ...l.story, events: [ev] } };
    expect(storyIds(l)).toEqual([]);
    // The enemy is deleted: the event shows nothing.
    const gone = on(l, 0, (f) => ({ ...f, things: f.things.filter((t) => t.id !== 't_15_3') }));
    const p = validateStory(gone).find((x) => x.id === `event-missing:${ev.id}`)!;
    expect(p.severity).toBe('warning');
    expect(p.message).toBe('The event "Ambush" points at an object that does not exist.');
    expect(p.hint).toContain('Until then that step does nothing.');
    // A door that is gone and a cutscene that is gone, together.
    const more = {
      ...gone,
      story: {
        ...gone.story,
        events: [
          {
            ...ev,
            actions: [...ev.actions, { do: 'door' as const, floor: gone.floors[0].id, x: 3, y: 3, open: true }, { do: 'cutscene' as const, id: 'cut_x' }],
          },
        ],
      },
    };
    expect(validateStory(more)[0].message).toBe('The event "Ambush" points at an object, a door and a cutscene that do not exist.');
  });

  it('says an event never happens when what sets it off is gone', () => {
    const l = twoRooms();
    const ev = newEvent('Killed', 'kill');
    ev.trigger.thing = 'thg_gone';
    const p = validateStory({ ...l, story: { ...l.story, events: [ev] } })[0];
    expect(p.message).toBe('The event "Killed" points at an enemy that does not exist.');
    expect(p.hint).toContain('it never happens');
    // A door trigger on a cell that is no longer a door.
    const d = newEvent('Opened', 'door');
    d.trigger.door = { floor: l.floors[0].id, x: 10, y: 4 };
    const ok = { ...l, story: { ...l.story, events: [d] } };
    expect(storyIds(ok)).toEqual([]);
    expect(storyIds(on(ok, 0, (f) => removeDoor(f, { x: 10, y: 4 })))).toEqual(['event-missing']);
  });

  it('warns about a step with nothing picked yet, and a cutscene that walks a deleted enemy', () => {
    const l = twoRooms();
    const ev = newEvent('Half done', 'start');
    ev.actions = [{ do: 'show', thing: '' }];
    const cut = newCutscene('Intro');
    cut.steps = [{ do: 'walk', thing: 'thg_gone', x: 3, y: 3 }];
    const probs = validateStory({ ...l, story: { ...l.story, events: [ev], cutscenes: [cut] } });
    expect(probs.map((p) => p.message)).toEqual([
      'The event "Half done" has a step with nothing picked yet.',
      'The cutscene "Intro" points at an enemy that does not exist.',
    ]);
  });

  it('checks story sequences, documents and dialogues only when it has the story', () => {
    const l = twoRooms();
    const ev = newEvent('Read', 'start');
    ev.actions = [
      { do: 'document', id: 'doc_gone' },
      { do: 'dialogue', id: 'dlg_gone' },
    ];
    const level = { ...l, story: { ...l.story, intro: 'seq_gone', events: [ev] } };
    expect(storyIds(level)).toEqual([]);
    const probs = validateStory(level, emptyStory());
    expect(probs.map((p) => p.id)).toEqual([`event-missing:${ev.id}`, 'map-story-missing:intro']);
    expect(probs[0].message).toBe('The event "Read" points at a document and a dialogue that do not exist.');
    const seq = newSequence('Opening');
    expect(storyIds({ ...level, story: { ...level.story, intro: seq.id, events: [] } }, { ...emptyStory(), sequences: [seq] })).toEqual([]);
  });

  it('warns about documents and computers that show nothing', () => {
    const doc = newDocument('Diary');
    const blank = { ...newDocument('Blank'), pages: [{ text: '  ', image: null }] };
    const story: Story = { ...emptyStory(), documents: [doc, blank] };
    let l = thingAt(twoRooms(), 0, 'document', 3, 3);
    l = thingAt(l, 0, 'terminal', 1, 1);
    const p = validateStory(l, story);
    expect(p.map((x) => x.message)).toEqual(['A document shows nothing: no document is chosen.', 'A wall computer shows nothing: no document is chosen.']);
    expect(p[0].at).toEqual({ x: 3, y: 3 });
    l = on(l, 0, (f) => setThingProps(setThingProps(f, 't_3_3', { doc: doc.id }), 't_1_1', { doc: blank.id }));
    expect(validateStory(l, story).map((x) => x.message)).toEqual(['A wall computer shows nothing: "Blank" has no text yet.']);
    expect(validateStory(l, { ...story, documents: [blank] }).map((x) => x.message)).toEqual([
      'A document shows nothing: its document was deleted.',
      'A wall computer shows nothing: "Blank" has no text yet.',
    ]);
    // Without the story it cannot tell, so it says nothing.
    expect(storyIds(l)).toEqual([]);
  });

  it('warns about a hidden object that no event, cutscene or dialogue shows', () => {
    const l = thingAt(twoRooms(), 0, 'enemy_demon', 16, 3, { hidden: true });
    const p = validateStory(l, emptyStory());
    expect(p.map((x) => x.message)).toEqual(['A hidden fire demon never appears: no event shows it.']);
    expect(p[0].at).toEqual({ x: 16, y: 3 });
    // An event shows it.
    const ev = newEvent('Ambush', 'start');
    ev.actions = [{ do: 'show', thing: 't_16_3' }];
    expect(storyIds({ ...l, story: { ...l.story, events: [ev] } }, emptyStory())).toEqual([]);
    // A dialogue line shows it.
    const talk = newDialogue('Warning', { lines: [newLine({ text: 'Look out!', actions: [{ do: 'show', thing: 't_16_3' }] })] });
    expect(storyIds(l, { ...emptyStory(), dialogues: [talk] })).toEqual([]);
  });

  it('names the floor on a map with several floors', () => {
    let l = addFloor(twoRooms(), 'top').level;
    l = on(l, 1, (f) => createRoom(f, { x: 0, y: 0, w: 6, h: 6 }, tex));
    l = thingAt(l, 1, 'computer', 2, 2);
    expect(validateStory(l)[0].message).toBe(`A computer console on ${l.floors[1].name} shows nothing: no document is chosen.`);
  });
});

describe('fix spots', () => {
  it('puts a missing player start inside the first room, away from its edges', () => {
    const l = twoRooms({}, false);
    expect(ids(l)).toContain('no-start');
    const s = startSpot(l)!;
    expect(s.floorId).toBe(l.floors[0].id);
    // The left room's open floor is 1..6; the middle, not by a wall.
    expect(s.x).toBeGreaterThanOrEqual(2);
    expect(s.x).toBeLessThanOrEqual(5);
    expect(s.y).toBeGreaterThanOrEqual(2);
    expect(s.y).toBeLessThanOrEqual(5);
    const fixed = setMapPlayerStart(l, s.floorId, s);
    expect(ids(fixed)).not.toContain('no-start');
    expect(ids(fixed).filter((id) => id.startsWith('start'))).toEqual([]);
  });

  it('prefers the floor being edited, and finds none on an empty map', () => {
    let l = addFloor(twoRooms({}, false), 'top').level;
    l = on(l, 1, (f) => createRoom(f, { x: 10, y: 1, w: 7, h: 7 }, tex));
    expect(startSpot(l, l.floors[1].id)!.floorId).toBe(l.floors[1].id);
    expect(startSpot(l)!.floorId).toBe(l.floors[0].id);
    expect(startSpot(createLevel('e', 10, 10))).toBeNull();
  });

  it('puts a missing exit at the farthest spot the player can walk to', () => {
    const l = twoRooms();
    expect(ids(l)).toContain('no-exit');
    const s = farthestSpot(l)!;
    // The far corner of the right room.
    expect(s.x).toBeGreaterThanOrEqual(17);
    expect(freeCell(l.floors[0], s.x, s.y)).toBe(true);
    const fixed = on(l, 0, (f) => placeThing(f, 'exit', s));
    expect(ids(fixed)).not.toContain('no-exit');
    expect(ids(fixed)).not.toContain('exit-unreachable');
  });

  it('puts a key for a locked door before that door', () => {
    const l = on(twoRooms({ key: 'red' }), 0, (f) => placeThing(f, 'exit', { x: 17, y: 4 }));
    expect(ids(l)).toContain('locked-no-key');
    const s = farthestSpot(l)!;
    expect(s.x).toBeLessThan(10);
    const fixed = on(l, 0, (f) => placeThing(f, 'key_red', s));
    expect(ids(fixed)).not.toContain('locked-no-key');
    expect(ids(fixed)).not.toContain('exit-unreachable');
  });

  it('never puts things on a door, an object or the start', () => {
    const l = twoRooms();
    const f = l.floors[0];
    expect(freeCell(f, 10, 4)).toBe(false); // the door
    expect(freeCell(f, 2, 2)).toBe(false); // the player start
    expect(freeCell(f, 0, 0)).toBe(false); // a wall
    expect(freeCell(f, 3, 3)).toBe(true);
  });
});
