/**
 * Story that belongs to one map (events moved or copied to another map), the maps that use each shared story item
 * ("Used on"), and story only for one episode: it does not start in another, the map check says where it is still used,
 * and copying or deleting an episode leaves nothing pointing at the wrong one.
 */
import { describe, expect, it } from 'vitest';
import { copyEpisode, episodeUsers, newCampaign, newEpisode, withoutEpisode } from './campaign';
import { createProject } from './defaults';
import { newDialogue, newLine, newSpeaker } from './dialogue';
import { normalizeProject, serializeProject } from './normalize';
import { emptyStory, newCutscene, newDocument, newEvent, newSequence, scopedStory, storyActions } from './story';
import { eventForMap, storyUse } from './story-maps';
import { storyHolders } from './campaign';
import { buildTemplateLevel } from './templates';
import type { Level, Project, Thing } from './types';
import { validateGame } from './validate';

const thing = (id: string, type: string, x: number, y: number, props: Thing['props'] = {}): Thing => ({
  id,
  type: type as Thing['type'],
  x,
  y,
  angle: 0,
  props,
});

/** Reception and Lab in "The Signal", Docks in "Below", one campaign. */
function game() {
  const p = createProject('Story Run', buildTemplateLevel('two-rooms', 'Reception'));
  if (!p.story) p.story = emptyStory();
  const lab = buildTemplateLevel('two-rooms', 'Lab');
  const docks = buildTemplateLevel('two-rooms', 'Docks');
  p.levels.push(lab, docks);
  const reception = p.levels[0];
  const e1 = newEpisode('The Signal', [reception.id, lab.id]);
  const e2 = newEpisode('Below', [docks.id]);
  p.episodes = [e1, e2];
  p.campaigns = [newCampaign('Story Run', [e1.id, e2.id])];
  return { p, reception, lab, docks, e1, e2 };
}

describe('an event moved or copied to another map', () => {
  it('keeps its area on the same cells of the floor with the same number, and a copy gets a new id', () => {
    const { reception, docks } = game();
    const ev = { ...newEvent('Lobby', 'enter'), trigger: { kind: 'enter' as const, area: { floor: reception.floors[0].id, x: 3, y: 3, w: 1, h: 4 } } };
    ev.actions = [{ do: 'message', text: 'The lights flicker.' }];
    const moved = eventForMap(ev, reception, docks, false);
    expect(moved.lost).toEqual([]);
    expect(moved.event.id).toBe(ev.id);
    expect(moved.event.trigger.area).toEqual({ floor: docks.floors[0].id, x: 3, y: 3, w: 1, h: 4 });
    const copied = eventForMap(ev, reception, docks, true);
    expect(copied.event.id).not.toBe(ev.id);
    expect(copied.event.actions).toEqual(ev.actions);
    // The event given is not changed.
    expect(ev.trigger.area!.floor).toBe(reception.floors[0].id);
  });

  it('says what the other map does not have (an object, a cutscene) and leaves those parts empty there', () => {
    const { reception, lab } = game();
    reception.floors[0].things.push(thing('thg-gun', 'weapon_shotgun', 5.5, 5.5, { name: 'Old shotgun' }));
    const cut = newCutscene('Arrival');
    reception.story.cutscenes.push(cut);
    const ev = newEvent('Lobby', 'pickup');
    ev.trigger.thing = 'thg-gun';
    ev.actions = [
      { do: 'show', thing: 'thg-gun' },
      { do: 'cutscene', id: cut.id },
      { do: 'message', text: 'Got it.' },
    ];
    const { event, lost } = eventForMap(ev, reception, lab, false);
    expect(lost).toEqual([
      'the object it waits for (Old shotgun)',
      'the object it shows (Old shotgun)',
      'the cutscene “Arrival” (a cutscene belongs to one map)',
    ]);
    expect(event.trigger.thing).toBeUndefined();
    expect(event.actions).toEqual([
      { do: 'show', thing: '' },
      { do: 'cutscene', id: '' },
      { do: 'message', text: 'Got it.' },
    ]);
  });
});

describe('"Used on": the maps that use a dialogue, document, speaker or story sequence', () => {
  it('finds a talking character, an event, a dialogue started by another, a document on the map and a map intro', () => {
    const { p, reception, lab, docks } = game();
    const iris = newSpeaker('Dr. Iris');
    const radio = newDialogue('Radio', { lines: [newLine({ text: 'Static.' })] });
    const talk = newDialogue('Iris talks', { lines: [newLine({ speaker: iris.id, text: 'Hello.', actions: [{ do: 'dialogue', id: radio.id }] })] });
    const note = newDocument('Night log');
    const opening = newSequence('Opening');
    p.story.speakers.push(iris);
    p.story.dialogues.push(talk, radio);
    p.story.documents.push(note);
    p.story.sequences.push(opening);
    lab.floors[0].things.push(thing('thg-iris', 'npc', 5.5, 5.5, { dialogue: talk.id }));
    reception.floors[0].things.push(thing('thg-note', 'document', 6.5, 6.5, { doc: note.id }));
    const ev = newEvent('Call', 'start');
    ev.actions = [{ do: 'dialogue', id: radio.id }];
    docks.story.events.push(ev);
    docks.story.intro = opening.id;
    const use = storyUse(p.levels, p.story);
    const names = (id: string) => (use.get(id) ?? []).map((l: Level) => l.name);
    expect(names(talk.id)).toEqual(['Lab']);
    expect(names(iris.id)).toEqual(['Lab']);
    expect(names(radio.id)).toEqual(['Lab', 'Docks']);
    expect(names(note.id)).toEqual(['Reception']);
    expect(names(opening.id)).toEqual(['Docks']);
  });
});

describe('story only for one episode', () => {
  function scoped() {
    const g = game();
    const talk = newDialogue('Iris talks', { lines: [newLine({ text: 'Down to the docks.' })], scope: { episode: g.e2.id } });
    g.p.story.dialogues.push(talk);
    g.lab.floors[0].things.push(thing('thg-iris', 'npc', 5.5, 5.5, { dialogue: talk.id }));
    return { ...g, talk };
  }

  it('a dialogue moved to episode 2 cannot start in episode 1, and the map check says where it is still used', () => {
    const { p, lab, docks, e1, e2, talk } = scoped();
    expect(scopedStory(p.story, e1.id).dialogues.map((d) => d.id)).not.toContain(talk.id);
    expect(scopedStory(p.story, e2.id).dialogues.map((d) => d.id)).toContain(talk.id);
    expect(scopedStory(p.story, null).dialogues.map((d) => d.id)).not.toContain(talk.id);
    const warn = validateGame(lab, p).find((x) => x.id === `story-other-episode:${talk.id}`);
    expect(warn?.message).toBe('The dialogue "Iris talks" plays only in the episode "Below", and "Lab" is in "The Signal": here it does not start.');
    expect(validateGame(docks, p).some((x) => x.id.startsWith('story-other-episode:'))).toBe(false);
  });

  it('deleting an episode leaves no "go to" pointing at it and makes its story shared again', () => {
    const { p, reception, e2, talk } = scoped();
    const ev = newEvent('Down', 'start');
    ev.actions = [{ do: 'goto', episode: e2.id, level: null, transition: null }];
    reception.story.events.push(ev);
    talk.lines[0].actions = [{ do: 'goto', episode: e2.id, level: null, transition: null }];
    expect(episodeUsers(p, e2.id)).toEqual(['the campaign "Story Run"', '2 "go to" actions', '1 story item only for it (they become shared)']);
    const after = withoutEpisode(p, e2.id);
    const gotos = [...storyActions(storyHolders(after), after.story)].filter((a) => a.do === 'goto');
    expect(gotos.length).toBe(2);
    for (const a of gotos) expect(a.do === 'goto' && a.episode).toBe(null);
    expect(after.campaigns[0].episodes).toEqual([p.episodes[0].id]);
    expect(after.story.dialogues.find((d) => d.id === talk.id)!.scope).toBeUndefined();
    // The project given is not changed.
    expect(p.episodes.length).toBe(2);
  });

  it('a copied episode gets copies of its maps and of its own story: changing one does not change the other', () => {
    const { p, e2, talk, docks } = scoped();
    const made = copyEpisode(p, e2.id, 'Below again')!;
    const q: Project = made.project;
    expect(made.episode.name).toBe('Below again');
    expect(made.episode.levels.length).toBe(1);
    expect(made.episode.levels[0]).not.toBe(docks.id);
    const copyMap = q.levels.find((l) => l.id === made.episode.levels[0])!;
    copyMap.name = 'Changed';
    expect(q.levels.find((l) => l.id === docks.id)!.name).toBe('Docks');
    const own = q.story.dialogues.filter((d) => d.scope?.episode === made.episode.id);
    expect(own.map((d) => d.name)).toEqual([talk.name]);
    expect(own[0].id).not.toBe(talk.id);
  });

  it('old projects (no scope anywhere) read back as they were', () => {
    const { p } = game();
    p.story.dialogues.push(newDialogue('Shared', { lines: [newLine({ text: 'Hi.' })] }));
    const back = normalizeProject(JSON.parse(serializeProject(p))).project;
    expect(back.story.dialogues[0].scope).toBeUndefined();
    expect('scope' in back.story.dialogues[0]).toBe(false);
    expect(scopedStory(back.story, null)).toBe(back.story);
  });
});
