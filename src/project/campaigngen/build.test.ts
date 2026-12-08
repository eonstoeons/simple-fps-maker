import { describe, expect, it } from 'vitest';
import { createProject } from '../defaults';
import { parseProjectJson, serializeProject } from '../normalize';
import { planCampaign } from './bible';
import { buildCampaign } from './build';
import { isConfirmed } from './continuity';
import { STUB_STORY } from './storyEntry';

describe('Phase B: building a campaign into a project', () => {
  it('a 5-mission zombie campaign: maps with their story, an episode per chapter, one campaign; save and reopen keep the bible', () => {
    const { bible } = planCampaign({ length: 5, genre: 'zombie', seed: 'BUILD5' }, STUB_STORY);
    (bible.plan as { craft?: unknown }).craft = { notes: ['kept verbatim'], n: 3 };
    const p0 = createProject('Test');
    const r = buildCampaign(p0, bible, { story: STUB_STORY });
    const p = r.project;
    expect(r.findings.filter(isConfirmed)).toEqual([]);
    expect(p.levels.length).toBe(p0.levels.length + 5);
    const camp = p.campaigns.find((c) => c.id === r.record.campaignId)!;
    expect(camp).toBeTruthy();
    const eps = camp.episodes.map((id) => p.episodes.find((e) => e.id === id)!);
    expect(eps.length).toBe(bible.plan.chapters.length);
    expect(eps.flatMap((e) => e.levels)).toEqual(r.record.built.map((x) => x.levelId));
    for (const id of eps.flatMap((e) => e.levels)) {
      const l = p.levels.find((x) => x.id === id)!;
      expect(l.story.intro).toBeTruthy();
      expect(p.story.sequences.some((s) => s.id === l.story.intro)).toBe(true);
      expect((l.story.objectives ?? []).length).toBeGreaterThan(0);
      const docs = l.floors.flatMap((f) => f.things).filter((t) => typeof t.props.doc === 'string' && String(t.props.doc).startsWith('doc_b_'));
      expect(docs.length).toBeGreaterThan(0);
    }
    // Save → reopen.
    const back = parseProjectJson(serializeProject(p)).project;
    expect(back.campaignPlans?.length).toBe(1);
    expect(JSON.stringify(back.campaignPlans![0].bible)).toBe(JSON.stringify(r.record.bible));
    expect((back.campaignPlans![0].bible.plan as { craft?: unknown }).craft).toEqual({ notes: ['kept verbatim'], n: 3 });
    expect(back.campaignPlans![0].built).toEqual(r.record.built);
    // An old project (no campaignPlans) loads unchanged.
    const old = parseProjectJson(serializeProject(p0)).project;
    expect('campaignPlans' in old).toBe(false);
    // Building one chapter again replaces its maps, not adds.
    const again = buildCampaign(p, bible, { story: STUB_STORY, chapters: [0], recordId: r.record.id });
    expect(again.project.levels.length).toBe(p.levels.length);
    expect(again.project.campaigns.length).toBe(p.campaigns.length);
  });

  it('broken records are dropped on load', () => {
    const p = createProject('Bad');
    const text = serializeProject({ ...p, campaignPlans: [{ id: 'x', bible: { world: {}, plan: {}, outline: [] } } as never] });
    expect(parseProjectJson(text).project.campaignPlans).toBeUndefined();
  });

  it('every story id is used once, so reopening keeps all of them (CMP-1)', () => {
    for (const seed of ['DQA-SIZE', 'IDS-2']) {
      const bible = planCampaign({ length: 6, genre: 'zombie', seed, mapSize: 'medium' }).bible;
      const p = buildCampaign(createProject('Ids'), bible).project;
      for (const xs of [p.story.speakers, p.story.dialogues, p.story.documents, p.story.sequences] as { id: string }[][]) {
        const ids = xs.map((x) => x.id);
        expect(ids.length, seed).toBe(new Set(ids).size);
      }
      const back = parseProjectJson(serializeProject(p)).project;
      expect(back.story.speakers.map((x) => x.id)).toEqual(p.story.speakers.map((x) => x.id));
      expect(back.story.dialogues.map((x) => x.id)).toEqual(p.story.dialogues.map((x) => x.id));
      // Each map's objectives say different things.
      for (const l of p.levels) {
        const texts = (l.story.objectives ?? []).map((o) => o.text);
        expect(texts.length, l.name).toBe(new Set(texts).size);
      }
    }
  });
});
