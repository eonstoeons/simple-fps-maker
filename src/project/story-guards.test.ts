/**
 * Story rows from story critic 6: a "go to" anywhere in the project (STY-31), flags carried into a map (STY-34, the
 * checker's note), and guards for behaviour no other unit test pinned down (the "plays only in another episode"
 * warning, an event moved to the floor with the same number).
 */
import { describe, expect, it } from 'vitest';
import { gotoPlace, makePlan, newCampaign, newEpisode, nextPos, sideKeys, withSides, withoutEpisode } from './campaign';
import { createProject } from './defaults';
import { newChoice, newDialogue, newLine } from './dialogue';
import { addFloor } from './maps';
import { eventForMap } from './story-maps';
import { newEvent, type GameEvent } from './story';
import { buildTemplateLevel } from './templates';
import { validateGame, validateStory } from './validate';

/** Gate (episode 1) and Yard (episode 1) in the campaign; Tower (episode 2, made later, in no campaign); Spare in no episode. */
function project() {
  const p = createProject('Branches', buildTemplateLevel('two-rooms', 'Gate'));
  const yard = buildTemplateLevel('two-rooms', 'Yard');
  const tower = buildTemplateLevel('two-rooms', 'Tower');
  const roof = buildTemplateLevel('two-rooms', 'Roof');
  const spare = buildTemplateLevel('two-rooms', 'Spare');
  p.levels.push(yard, tower, roof, spare);
  const e1 = newEpisode('Episode One', [p.levels[0].id, yard.id]);
  const e2 = newEpisode('Episode Two', [tower.id, roof.id]);
  const camp = newCampaign('The Game', [e1.id]);
  p.episodes = [e1, e2];
  p.campaigns = [camp];
  // As the editor does when the first campaign is made: the export plays it.
  p.settings.export = { ...p.settings.export, play: `campaign:${camp.id}` };
  return { p, ids: { gate: p.levels[0].id, yard: yard.id, tower: tower.id, roof: roof.id, spare: spare.id, e1: e1.id, e2: e2.id, camp: camp.id } };
}

const goes = (episode: string | null, level: string | null) => ({ do: 'goto' as const, episode, level, transition: null });

describe('a "go to" leads anywhere in the project (STY-31)', () => {
  it('an episode the campaign leaves out is played after all, through its maps, and then the game ends', () => {
    const { p, ids } = project();
    const plan = makePlan(p, { kind: 'campaign', id: ids.camp });
    expect(plan.episodes.map((e) => e.name)).toEqual(['Episode One']);
    const at = gotoPlace(p, plan, { episode: 0, level: 0 }, { episode: ids.e2, level: null })!;
    expect(at.pos).toEqual({ episode: 1, level: 0 });
    expect(at.plan.episodes.map((e) => [e.name, !!e.side, e.levels])).toEqual([
      ['Episode One', false, [ids.gate, ids.yard]],
      ['Episode Two', true, [ids.tower, ids.roof]],
    ]);
    // Its own "next": Tower, then Roof, then the end.
    expect(nextPos(at.plan, at.pos)).toEqual({ pos: { episode: 1, level: 1 }, newEpisode: false });
    expect(nextPos(at.plan, { episode: 1, level: 1 })).toBeNull();
    // The campaign's own last map never goes on into it.
    expect(nextPos(at.plan, { episode: 0, level: 1 })).toBeNull();
    // A map named in it: there.
    expect(gotoPlace(p, plan, { episode: 0, level: 0 }, { episode: ids.e2, level: ids.roof })!.pos).toEqual({ episode: 1, level: 1 });
    // Going there again uses the same side episode.
    expect(gotoPlace(p, at.plan, { episode: 0, level: 1 }, { episode: ids.e2, level: null })!.plan).toBe(at.plan);
  });

  it('a map in no episode is played alone; inside the plan nothing changes; nowhere stays nowhere', () => {
    const { p, ids } = project();
    const plan = makePlan(p, { kind: 'campaign', id: ids.camp });
    const spare = gotoPlace(p, plan, { episode: 0, level: 0 }, { episode: null, level: ids.spare })!;
    expect(spare.plan.episodes[1]).toMatchObject({ episode: null, name: 'Spare', levels: [ids.spare], side: true });
    expect(nextPos(spare.plan, spare.pos)).toBeNull();
    const yard = gotoPlace(p, plan, { episode: 0, level: 0 }, { episode: null, level: ids.yard })!;
    expect(yard).toEqual({ plan, pos: { episode: 0, level: 1 } });
    expect(gotoPlace(p, plan, { episode: 0, level: 0 }, { episode: null, level: null })).toBeNull();
    expect(gotoPlace(p, plan, { episode: 0, level: 0 }, { episode: 'eps-gone', level: null })).toBeNull();
    // Play this map only: a go to elsewhere ends the game there, as the exit does.
    const one = makePlan(p, { kind: 'map', id: ids.gate });
    expect(gotoPlace(p, one, { episode: 0, level: 0 }, { episode: ids.e2, level: null })).toBeNull();
    expect(gotoPlace(p, one, { episode: 0, level: 0 }, { episode: null, level: ids.spare })).toBeNull();
  });

  it('after "Delete episode", "go to Episode Two, map Tower" goes to Tower (not on in order), and the checker warns', () => {
    const { p: before, ids } = project();
    before.levels[0].story.events.push({ ...newEvent('Up the tower'), actions: [goes(ids.e2, ids.tower)] });
    const p = withoutEpisode(before, ids.e2);
    const ev = p.levels[0].story.events[0];
    expect(ev.actions[0]).toEqual(goes(null, ids.tower));
    const plan = makePlan(p, { kind: 'campaign', id: ids.camp });
    const at = gotoPlace(p, plan, { episode: 0, level: 0 }, { episode: null, level: ids.tower })!;
    expect(at.plan.episodes[at.pos.episode].levels).toEqual([ids.tower]);
    const warned = validateGame(p.levels[0], p).find((x) => x.id.startsWith('goto-map-alone'));
    expect(warned?.severity).toBe('warning');
    expect(warned?.message).toBe('The event "Up the tower" goes to the map "Tower", which is in no episode: it plays that map alone, and then the game ends.');
  });

  it('a save keeps the side episodes, and gets them back as far as the project still has them', () => {
    const { p, ids } = project();
    const plan = makePlan(p, { kind: 'campaign', id: ids.camp });
    const at = gotoPlace(p, plan, { episode: 0, level: 0 }, { episode: ids.e2, level: null })!;
    const keys = sideKeys(at.plan);
    expect(keys).toEqual([{ episode: ids.e2, levels: [ids.tower, ids.roof] }]);
    const back = withSides(p, plan, JSON.parse(JSON.stringify(keys)));
    expect(back.episodes.map((e) => e.name)).toEqual(['Episode One', 'Episode Two']);
    expect(back.episodes[1].side).toBe(true);
    expect(withSides(p, plan, undefined)).toBe(plan);
    expect(withSides(p, plan, [{ episode: 'eps-gone', levels: [ids.tower] }])).toBe(plan);
    expect(withSides(p, plan, 'nonsense')).toBe(plan);
  });

  it('the checker: an episode in no campaign that no "go to" leads into is never reached; a "go to" it is a note', () => {
    const { p, ids } = project();
    const tower = p.levels.find((l) => l.id === ids.tower)!;
    const unreached = validateGame(tower, p).find((x) => x.id === `episode-unreached:${ids.e2}`);
    expect(unreached?.severity).toBe('warning');
    expect(unreached?.message).toBe('The episode "Episode Two" is in no campaign, and no "go to" leads there: players of "The Game" never get to it.');
    // Only on its first map.
    expect(
      validateGame(
        p.levels.find((l) => l.id === ids.roof)!,
        p,
      ).some((x) => x.id.startsWith('episode-unreached')),
    ).toBe(false);
    // A dialogue's answer leads there: reached.
    const d = newDialogue('Choice', {
      lines: [{ ...newLine({ text: 'Where to?' }), choices: [{ id: 'c1', text: 'Up', goto: null, when: null, set: [], actions: [goes(ids.e2, null)] }] }],
    });
    p.story.dialogues.push(d);
    p.levels[0].story.events.push({ ...newEvent('Talk'), actions: [{ do: 'dialogue', id: d.id }] });
    expect(validateGame(tower, p).some((x) => x.id.startsWith('episode-unreached'))).toBe(false);
    const note = validateGame(p.levels[0], p).find((x) => x.id.startsWith('goto-outside-campaign'));
    expect(note?.severity).toBe('info');
    expect(note?.message).toBe(
      'The dialogue "Choice" goes to the episode "Episode Two", which is not in the campaign "The Game": it is played there all the same, and the game ends after its last map.',
    );
    // In the campaign: no note.
    p.campaigns[0].episodes.push(ids.e2);
    expect(validateGame(p.levels[0], p).some((x) => x.id.startsWith('goto-outside-campaign'))).toBe(false);
  });
});

describe('flags carried into a map (STY-34): the checker says what will happen', () => {
  it('an event waiting for a flag only another map turns on runs as this map starts; one nothing turns on never runs', () => {
    const { p, ids } = project();
    p.levels[0].story.events.push({ ...newEvent('Meet Iris'), actions: [{ do: 'flag', flag: 'met_iris', on: true }] });
    const tower = p.levels.find((l) => l.id === ids.tower)!;
    const wait = (flag: string): GameEvent => ({
      ...newEvent(`Waits for ${flag}`, 'flag'),
      trigger: { kind: 'flag', flag },
      actions: [{ do: 'message', text: 'Hi' }],
    });
    tower.story.events.push(wait('MET_IRIS'), wait('never_set'));
    const notes = validateGame(tower, p).filter((x) => x.id.startsWith('flag-event-carried'));
    expect(notes.map((x) => [x.severity, x.message])).toEqual([
      [
        'info',
        'The event "Waits for MET_IRIS" waits for the flag "met_iris", which only other maps turn on: when it is already on as this map starts (carried from an earlier map), the event runs then, once.',
      ],
      ['info', 'The event "Waits for never_set" waits for the flag "never_set", which nothing turns on (no event, cutscene, line or answer): it never runs.'],
    ]);
    // Turned on on this map too: no note.
    tower.story.events.push({ ...newEvent('Here'), actions: [{ do: 'flag', flag: 'met_iris', on: true }] });
    expect(validateGame(tower, p).filter((x) => x.id.startsWith('flag-event-carried')).length).toBe(1);
  });
});

describe('guards', () => {
  it('a dialogue that plays only in another episode is a warning on a map of this one (not a note)', () => {
    const { p, ids } = project();
    const d = { ...newDialogue('Iris'), scope: { episode: ids.e2 } };
    p.story.dialogues.push(d);
    p.levels[0].story.events.push({ ...newEvent('Talk'), actions: [{ do: 'dialogue', id: d.id }] });
    const x = validateGame(p.levels[0], p).find((q) => q.id === `story-other-episode:${d.id}`);
    expect(x?.severity).toBe('warning');
    expect(x?.message).toBe('The dialogue "Iris" plays only in the episode "Episode Two", and "Gate" is in "Episode One": here it does not start.');
  });

  it('an event moved to another map keeps its place on the floor with the same number (not the first floor)', () => {
    const { p, ids } = project();
    const { level: from, floor: fromUp } = addFloor(p.levels[0], 'top', 'Upstairs');
    const { level: to, floor: toUp } = addFloor(
      p.levels.find((l) => l.id === ids.yard)!,
      'top',
      'Loft',
    );
    const ev: GameEvent = { ...newEvent('Upstairs', 'enter'), trigger: { kind: 'enter', area: { floor: fromUp!.id, x: 3, y: 3, w: 2, h: 2 } } };
    const moved = eventForMap(ev, from, to, true);
    expect(moved.lost).toEqual([]);
    expect(moved.event.trigger.area).toEqual({ floor: toUp!.id, x: 3, y: 3, w: 2, h: 2 });
    expect(to.floors.indexOf(toUp!)).toBe(from.floors.indexOf(fromUp!));
    expect(to.floors.indexOf(toUp!)).not.toBe(0);
  });
});

describe('story polish (STY-53): the checker', () => {
  it('an answer with no words is a warning (the player would see only its number)', () => {
    const { p } = project();
    const d = newDialogue('Mara', { lines: [newLine({ text: 'Will you help me?', choices: [newChoice('Yes'), newChoice('  ')] })] });
    p.story.dialogues.push(d);
    p.levels[0].story.events.push({ ...newEvent('Talk'), actions: [{ do: 'dialogue', id: d.id }] });
    const x = validateStory(p.levels[0], p.story).find((q) => q.id === `dialogue-answer-blank:${d.id}`);
    expect(x?.severity).toBe('warning');
    expect(x?.message).toBe('The dialogue "Mara" has an answer with no words (after "Will you help me?"): the player sees only its number.');
    d.lines[0].choices[1].text = 'No';
    expect(validateStory(p.levels[0], p.story).some((q) => q.id.startsWith('dialogue-answer-blank'))).toBe(false);
  });

  it('"go to"s that run as each map starts, round and round, are a warning on each map of the loop', () => {
    const { p, ids } = project();
    const at = (id: string) => p.levels.find((l) => l.id === id)!;
    const startGoto = (from: string, episode: string | null, level: string | null) =>
      at(from).story.events.push({ ...newEvent('Onward'), actions: [goes(episode, level)] });
    startGoto(ids.gate, null, ids.yard);
    expect(validateGame(at(ids.gate), p).some((x) => x.id.startsWith('goto-loop'))).toBe(false);
    // Yard goes on to Episode Two (Tower), and Tower back to Gate.
    startGoto(ids.yard, ids.e2, null);
    startGoto(ids.tower, null, ids.gate);
    const x = validateGame(at(ids.yard), p).find((q) => q.id === `goto-loop:${ids.yard}`);
    expect(x?.severity).toBe('warning');
    expect(x?.message).toBe(
      '"Yard" → "Tower" → "Gate" → "Yard": each goes on to the next as it starts (a "go to" in an event that runs when the map starts), round and round, and the player never gets to play.',
    );
    expect(validateGame(at(ids.gate), p).some((q) => q.id === `goto-loop:${ids.gate}`)).toBe(true);
    // Not on a map that only leads into the loop.
    expect(validateGame(at(ids.roof), p).some((q) => q.id.startsWith('goto-loop'))).toBe(false);
    // The player walking into an area to go on: no loop.
    at(ids.tower).story.events[0].trigger = { kind: 'enter', area: { floor: at(ids.tower).floors[0].id, x: 3, y: 3, w: 1, h: 1 } };
    expect(validateGame(at(ids.yard), p).some((q) => q.id.startsWith('goto-loop'))).toBe(false);
    // A map that goes to itself as it starts.
    startGoto(ids.spare, null, ids.spare);
    expect(validateGame(at(ids.spare), p).find((q) => q.id.startsWith('goto-loop'))?.message).toBe(
      '"Spare" goes to itself as it starts (a "go to" in an event that runs when the map starts): it starts over and over, and the player never gets to play.',
    );
  });
});
