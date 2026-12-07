/**
 * Story overhaul audit (2026-12-07): the data side. Every test here fails on the audited build, for the
 * reason its name gives. See docs/qa/STORY_AUDIT.md and the STY-3x rows in tests/BUGS.md.
 */
import { describe, expect, it } from 'vitest';
import { newEpisode, newCampaign } from './campaign';
import { createProject } from './defaults';
import { newDialogue, newLine } from './dialogue';
import { exportProblems } from './exporting';
import { normalizeProject, serializeProject } from './normalize';
import { emptyStory, newCutscene, newEvent } from './story';
import { buildTemplateLevel } from './templates';
import { validateStory } from './validate';

describe('STY-33: what the API and the Playtest accept survives saving and exporting (both read the project through normalizeProject)', () => {
  it('a dialogue line that plays a cutscene keeps that action', () => {
    const p = createProject('Line cutscene', buildTemplateLevel('two-rooms', 'One'));
    const cut = { ...newCutscene('Radio shot'), steps: [{ do: 'text' as const, text: 'Radio cutscene', seconds: 3 }] };
    p.levels[0].story.cutscenes.push(cut);
    const d = newDialogue('Radio', { lines: [newLine({ text: 'Look at this.', actions: [{ do: 'cutscene', id: cut.id }] })] });
    p.story = { ...emptyStory(), dialogues: [d] };
    p.levels[0].story.events.push({ ...newEvent('Radio call', 'start'), actions: [{ do: 'dialogue', id: d.id }] });
    const back = normalizeProject(JSON.parse(serializeProject(p))).project;
    expect(back.story.dialogues[0].lines[0].actions).toEqual([{ do: 'cutscene', id: cut.id }]);
  });

  it('a cutscene step that starts another cutscene keeps that step', () => {
    const p = createProject('Chained cutscenes', buildTemplateLevel('two-rooms', 'One'));
    const second = { ...newCutscene('Second'), steps: [{ do: 'text' as const, text: 'Two', seconds: 2 }] };
    const first = {
      ...newCutscene('First'),
      steps: [
        { do: 'text' as const, text: 'One', seconds: 2 },
        { do: 'cutscene' as const, id: second.id },
      ],
    };
    p.levels[0].story.cutscenes.push(first, second);
    const back = normalizeProject(JSON.parse(serializeProject(p))).project;
    expect(back.levels[0].story.cutscenes.find((c) => c.name === 'First')!.steps).toEqual(first.steps);
  });
});

describe('STY-38: a campaign that plays one map in two of its episodes is pointed out', () => {
  it('the export check warns that the map is played twice and its story is shared by both episodes', () => {
    const p = createProject('Shared map', buildTemplateLevel('two-rooms', 'Map A'));
    const b = buildTemplateLevel('two-rooms', 'Map B');
    p.levels.push(b);
    // What the Campaigns tab makes by default: the first new episode takes every map; the owner adds Map B to episode 2.
    const e1 = newEpisode('Episode One', [p.levels[0].id, b.id]);
    const e2 = newEpisode('Episode Two', [b.id]);
    const c = newCampaign('Campaign', [e1.id, e2.id]);
    p.episodes = [e1, e2];
    p.campaigns = [c];
    const problems = exportProblems(
      p,
      { kind: 'campaign', id: c.id },
      'html',
      () => [],
      () => true,
    );
    // (Other warnings name Map B too, such as "has no exit": only one about the two episodes counts.)
    expect(
      problems.filter((x) => x.message.includes('Map B') && /episode|twice|more than once|both/i.test(x.message)).map((x) => x.message),
      `export problems: ${problems.map((x) => x.message).join(' | ')}`,
    ).not.toEqual([]);
  });
});

describe('STY-39: a cutscene nothing plays is pointed out (saved, but it never runs)', () => {
  it('the map checker warns about a cutscene no event, cutscene or dialogue starts', () => {
    const level = buildTemplateLevel('two-rooms', 'One');
    level.story.cutscenes.push({ ...newCutscene('Opening shot'), steps: [{ do: 'text', text: 'Hello', seconds: 2 }] });
    const problems = validateStory(level, emptyStory());
    expect(
      problems.filter((x) => x.message.includes('Opening shot')).map((x) => x.message),
      'checker messages that name the cutscene',
    ).not.toEqual([]);
  });
});
