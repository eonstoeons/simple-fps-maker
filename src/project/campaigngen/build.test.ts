import { describe, expect, it } from 'vitest';
import { createProject } from '../defaults';
import { createProjectFromTemplate } from '../templates';
import { parseProjectJson, serializeProject } from '../normalize';
import { planCampaign } from './bible';
import { buildCampaign, buildCampaignAsync, carrierOf, startCampaignBuild, untouchedStarter } from './build';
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
    // The new project's blank Map 1 made way for the campaign; the game starts on its first map.
    expect(p.levels.length).toBe(5);
    expect(p.levels.some((l) => l.id === p0.levels[0].id)).toBe(false);
    expect(p.settings.startLevelId).toBe(r.record.built[0].levelId);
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

  it('a blank Map 1 is replaced only while untouched; the build can go a map at a time with the same result', async () => {
    const { bible } = planCampaign({ length: 3, genre: 'zombie', seed: 'BLANK3', mapSize: 'small' }, STUB_STORY);
    const blank = createProjectFromTemplate('Blank', 'empty');
    expect(untouchedStarter(blank)).toBeTruthy();
    expect(untouchedStarter(parseProjectJson(serializeProject(blank)).project), 'still blank after save and reopen').toBeTruthy();
    // Edited (a wall drawn, a sky changed, renamed) or a starter room: kept.
    const drawn = structuredClone(blank);
    drawn.levels[0].floors[0].cells[5] = { ...drawn.levels[0].floors[0].cells[5], kind: 'wall' };
    const sky = structuredClone(blank);
    sky.levels[0].environment = { ...sky.levels[0].environment, fogDensity: sky.levels[0].environment.fogDensity + 10 };
    const renamed = structuredClone(blank);
    renamed.levels[0].name = 'My yard';
    for (const kept of [drawn, sky, renamed, createProjectFromTemplate('Room', 'starter-room')]) {
      expect(untouchedStarter(kept)).toBeNull();
      const r = buildCampaign(kept, bible, { story: STUB_STORY });
      expect(r.project.levels.length).toBe(kept.levels.length + 3);
      expect(r.project.settings.startLevelId).toBe(kept.settings.startLevelId);
    }
    const sync = buildCampaign(blank, bible, { story: STUB_STORY });
    expect(sync.project.levels.length).toBe(3);
    const seen: string[] = [];
    const run = startCampaignBuild(blank, bible, { story: STUB_STORY });
    expect(run.total).toBe(3);
    const stepped = await buildCampaignAsync(blank, bible, { story: STUB_STORY, onProgress: (d, t) => seen.push(`${d}/${t}`), pause: async () => undefined });
    expect(seen).toEqual(['0/3', '1/3', '2/3', '3/3']);
    const strip = (x: unknown) => JSON.stringify(x).replace(/"(lvl|flr|thg|epi|cmp|ep|cp)_[a-z0-9]+"/g, '"id"');
    expect(strip(stepped!.record.bible)).toBe(strip(sync.record.bible));
    expect(stepped!.project.levels.map((l) => l.name)).toEqual(sync.project.levels.map((l) => l.name));
    expect(await buildCampaignAsync(blank, bible, { story: STUB_STORY, pause: async () => undefined, cancelled: () => true })).toBeNull();
  });

  it('before radios, far-off words come by telegram, letter or runner, and say so', () => {
    for (const [genre, want] of [
      ['western', 'telegram'],
      ['fantasy', 'letter'],
      ['zombie', 'radio'],
    ] as const) {
      const { bible } = planCampaign({ length: 4, genre, seed: `CARRY-${genre}`, mapSize: 'small' });
      expect(carrierOf(bible), genre).toBe(want);
      const p = buildCampaign(createProject('Carry'), bible).project;
      const far = p.story.speakers.filter((x) => x.id.startsWith('spk_c_'));
      if (want === 'radio') {
        expect(far.every((x) => x.style === 'radio' && x.radio)).toBe(true);
        continue;
      }
      expect(
        far.some((x) => x.style === 'radio' || x.radio),
        genre,
      ).toBe(false);
      const framed = p.story.dialogues.filter((d) => d.lines[0]?.id.endsWith('_via'));
      if (far.length) expect(framed.length, genre).toBeGreaterThan(0);
      for (const d of framed) expect(d.lines[0].text, genre).toMatch(want === 'telegram' ? /telegram/ : /letter/);
      expect(JSON.stringify(p.story.dialogues), genre).not.toMatch(/\(radio\)/);
    }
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
