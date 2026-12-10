/**
 * "Go to another episode or map": where it leads in each kind of game, what the Play button plays, and that saving
 * keeps it (and a choice's actions) while old projects open as before.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { gotoPos, makePlan, mapsInTwoEpisodes, newCampaign, newEpisode, playTargetFor } from './campaign';
import { createProject } from './defaults';
import { DialogueRun, newChoice, newDialogue, newLine, type DialogueWorld } from './dialogue';
import { exportProblems } from './exporting';
import { normalizeProject, serializeProject } from './normalize';
import { readPackage } from './package';
import { emptyStory, newCutscene, newEvent, newSequence, type EventAction } from './story';
import { TEMPLATES, buildTemplateLevel, createProjectFromTemplate } from './templates';
import type { Project } from './types';
import { validateGame, validateStory } from './validate';

/** Crossroads (episode 1), Lab (episode 2) and Docks (episode 3) in one campaign, plus a map in no episode. */
function branches() {
  const p = createProject('Branches', buildTemplateLevel('two-rooms', 'Crossroads'));
  const lab = buildTemplateLevel('two-rooms', 'Lab');
  const docks = buildTemplateLevel('two-rooms', 'Docks');
  const pier = buildTemplateLevel('two-rooms', 'Pier');
  const spare = buildTemplateLevel('two-rooms', 'Spare');
  p.levels.push(lab, docks, pier, spare);
  const e1 = newEpisode('Episode One', [p.levels[0].id]);
  const e2 = newEpisode('The Lab', [lab.id]);
  const e3 = newEpisode('The Docks', [docks.id, pier.id]);
  const camp = newCampaign('Branches', [e1.id, e2.id, e3.id]);
  p.episodes = [e1, e2, e3];
  p.campaigns = [camp];
  return { p, ids: { cross: p.levels[0].id, lab: lab.id, docks: docks.id, pier: pier.id, spare: spare.id, e1: e1.id, e2: e2.id, e3: e3.id, camp: camp.id } };
}

describe('where a "go to" leads', () => {
  it('in a campaign: an episode starts at its first map (or the map named in it); a map is found in its episode', () => {
    const { p, ids } = branches();
    const plan = makePlan(p, { kind: 'campaign', id: ids.camp });
    const here = { episode: 0, level: 0 };
    expect(gotoPos(p, plan, here, { episode: ids.e3, level: null })).toEqual({ episode: 2, level: 0 });
    expect(gotoPos(p, plan, here, { episode: ids.e2, level: null })).toEqual({ episode: 1, level: 0 });
    expect(gotoPos(p, plan, here, { episode: ids.e3, level: ids.pier })).toEqual({ episode: 2, level: 1 });
    // A map not in the episode named: the episode's first map.
    expect(gotoPos(p, plan, here, { episode: ids.e3, level: ids.lab })).toEqual({ episode: 2, level: 0 });
    expect(gotoPos(p, plan, here, { episode: null, level: ids.pier })).toEqual({ episode: 2, level: 1 });
    // Somewhere the campaign does not go: nowhere (the map is then left as at its exit).
    expect(gotoPos(p, plan, here, { episode: null, level: ids.spare })).toBeNull();
    expect(gotoPos(p, plan, here, { episode: 'eps-gone', level: null })).toBeNull();
  });

  it('in a game of every map in order: an episode leads to its first map; in a game of one map, nowhere', () => {
    const { p, ids } = branches();
    const maps = makePlan(p, { kind: 'maps' });
    expect(gotoPos(p, maps, { episode: 0, level: 0 }, { episode: ids.e3, level: null })).toEqual({ episode: 0, level: 2 });
    const one = makePlan(p, { kind: 'map', id: ids.cross });
    expect(gotoPos(p, one, { episode: 0, level: 0 }, { episode: ids.e3, level: null })).toBeNull();
  });

  it("the Play button plays the map's campaign, else its episode, else every map", () => {
    const { p, ids } = branches();
    expect(playTargetFor(p, ids.docks)).toEqual({ kind: 'campaign', id: ids.camp });
    expect(playTargetFor(p, ids.spare)).toEqual({ kind: 'maps' });
    p.campaigns = [];
    expect(playTargetFor(p, ids.docks)).toEqual({ kind: 'episode', id: ids.e3 });
  });
});

describe('saving keeps a "go to" and what a choice does', () => {
  it('a choice that goes to an episode, a line and an event that go to a map, and a cutscene step: all kept', () => {
    const { p, ids } = branches();
    const between = newSequence('On the road');
    const goDocks: EventAction = { do: 'goto', episode: ids.e3, level: null, transition: between.id };
    const ask = newLine({
      text: 'Where now?',
      choices: [
        newChoice('Go to the docks', { actions: [goDocks] }),
        newChoice('Go to the lab', {
          actions: [
            { do: 'flag', flag: 'chose_lab', on: true },
            { do: 'goto', episode: ids.e2, level: null, transition: null },
          ],
        }),
      ],
    });
    const d = newDialogue('Crossroads', {
      lines: [ask, newLine({ text: 'Off you go.', actions: [{ do: 'goto', episode: null, level: ids.pier, transition: null }] })],
    });
    p.story = { ...emptyStory(), sequences: [between], dialogues: [d] };
    const l = p.levels[0];
    l.story.events.push({ ...newEvent('Leave', 'finish'), actions: [{ do: 'goto', episode: null, level: ids.lab, transition: null }] });
    l.story.cutscenes.push({ ...newCutscene('Away'), steps: [{ do: 'goto', episode: ids.e2, level: ids.lab, transition: null }] });
    const back = normalizeProject(JSON.parse(serializeProject(p))).project;
    expect(back.story.dialogues[0].lines[0].choices.map((c) => c.actions)).toEqual([ask.choices[0].actions, ask.choices[1].actions]);
    expect(back.story.dialogues[0].lines[1].actions).toEqual(d.lines[1].actions);
    expect(back.levels[0].story.events[0].actions).toEqual(l.story.events[0].actions);
    expect(back.levels[0].story.cutscenes[0].steps).toEqual(l.story.cutscenes[0].steps);
    // Opened twice, the same.
    expect(serializeProject(normalizeProject(JSON.parse(serializeProject(back))).project)).toBe(serializeProject(back));
  });

  it('a deleted episode, map or story in between is cleared from a "go to", which is kept (the checker says it goes nowhere)', () => {
    const { p, ids } = branches();
    p.levels[0].story.events.push({
      ...newEvent('Leave', 'start'),
      actions: [{ do: 'goto', episode: 'eps-deleted', level: 'map-deleted', transition: 'seq-deleted' }],
    });
    const back = normalizeProject(JSON.parse(serializeProject(p))).project;
    expect(back.levels[0].story.events[0].actions).toEqual([{ do: 'goto', episode: null, level: null, transition: null }]);
    const said = validateGame(back.levels[0], back).map((x) => x.message);
    expect(said).toContain('The event "Leave" goes to nowhere yet: no episode or map is picked.');
    expect(ids.e1).toBeTruthy();
  });

  it('an old project (choices with no actions) opens with none, and plays its choices as before', () => {
    const p = createProject('Old', buildTemplateLevel('two-rooms', 'One'));
    const raw = JSON.parse(serializeProject(p));
    raw.story = {
      dialogues: [
        { id: 'dlg-1', name: 'Old talk', lines: [{ id: 'lin-1', text: 'Hi?', choices: [{ id: 'chc-1', text: 'Hello', goto: null, when: null, set: [] }] }] },
      ],
    };
    const back = normalizeProject(raw).project;
    expect(back.story.dialogues[0].lines[0].choices[0].actions).toEqual([]);
    const done: EventAction[] = [];
    const world: DialogueWorld = { flag: () => false, hasKey: () => false, killed: () => false, setFlag: () => {}, act: (a) => done.push(a) };
    const run = new DialogueRun(back.story.dialogues[0], world);
    expect(run.choose(0)).toBe(true);
    expect({ done, over: run.done }).toEqual({ done: [], over: true });
  });

  it('picking a choice does its actions after its flags, then goes on to its line (or the dialogue ends)', () => {
    const order: string[] = [];
    const world: DialogueWorld = {
      flag: () => false,
      hasKey: () => false,
      killed: () => false,
      setFlag: (f) => order.push(`flag:${f}`),
      act: (a) => order.push(a.do === 'goto' ? `goto:${a.episode}` : a.do),
    };
    const d = newDialogue('Pick', {
      lines: [
        newLine({
          text: 'Which way?',
          choices: [newChoice('Docks', { set: [{ flag: 'docks', on: true }], actions: [{ do: 'goto', episode: 'eps-3', level: null, transition: null }] })],
        }),
      ],
    });
    const run = new DialogueRun(d, world);
    run.choose(0);
    expect({ order, over: run.done }).toEqual({ order: ['flag:docks', 'goto:eps-3'], over: true });
  });
});

describe('a map in two episodes of one campaign', () => {
  it('is pointed out by the map checker and the export check, naming both episodes', () => {
    const { p, ids } = branches();
    p.episodes[0].levels.push(ids.lab);
    expect(mapsInTwoEpisodes(p, p.campaigns[0]).map((x) => x.level)).toEqual([ids.lab]);
    const lab = p.levels.find((l) => l.id === ids.lab)!;
    expect(validateGame(lab, p).map((x) => x.message)).toEqual([
      '"Lab" is in 2 episodes of the campaign "Branches" ("Episode One" and "The Lab"): players play it once in each, and those episodes share its story (events, cutscenes, objectives).',
    ]);
    const exp = exportProblems(
      p,
      { kind: 'campaign', id: ids.camp },
      'html',
      () => [],
      () => true,
    ).map((x) => x.message);
    expect(exp.filter((m) => m.startsWith('"Lab" is in 2 episodes'))).toHaveLength(1);
  });

  it('exporting every map while the project has a campaign says what it leaves out', () => {
    const { p } = branches();
    const exp = exportProblems(
      p,
      { kind: 'maps' },
      'html',
      () => [],
      () => true,
    ).map((x) => x.message);
    expect(exp.some((m) => m.startsWith('"Every map, in order" leaves out the campaign "Branches"'))).toBe(true);
  });
});

describe('old projects', () => {
  const opened = async (): Promise<[string, Project][]> => [
    ...TEMPLATES.map((t): [string, Project] => [`template ${t.id}`, createProjectFromTemplate('Old', t.id)]),
    ['release/Scripted Example.sfm', (await readPackage(new Uint8Array(readFileSync(new URL('../../release/Scripted Example.sfm', import.meta.url))))).project],
  ];

  it('every template and the released example open the same, play every map in order and get no new warnings', async () => {
    for (const [name, p] of await opened()) {
      const once = serializeProject(p);
      // SAV-36: re-saving is byte for byte the same (the strict check is back; it had been loosened to deep-equal).
      expect(serializeProject(normalizeProject(JSON.parse(once)).project), name).toBe(once);
      // No episodes: the Play button plays every map in order, as before.
      expect(playTargetFor(p, p.levels[0].id), name).toEqual({ kind: 'maps' });
      expect(makePlan(p, playTargetFor(p, p.levels[0].id)), name).toEqual(makePlan(p, { kind: 'maps' }));
      for (const l of p.levels) {
        expect(validateGame(l, p), name).toEqual([]);
        expect(
          validateStory(l, p.story).filter((x) => x.id.startsWith('cutscene-never-plays')),
          name,
        ).toEqual([]);
      }
    }
  });
});
