// GAMEPLAY (owner, 2026-12-11): "generate the gameplay first, let users create the story". A gameplay-only campaign
// is complete and playable, in order, with no story content of any kind, and a story can be added afterwards.
import { describe, expect, it } from 'vitest';
import { createProject } from '../defaults';
import { parseProjectJson, serializeProject } from '../normalize';
import { checkPlayable } from '../playable';
import type { Project } from '../types';
import { planCampaign, regenerateMission } from './bible';
import { buildCampaign, gameplayCode, missionOptions, missionBrief } from './build';
import { GAMEPLAY_OBJECTIVE, chapterCount, gameplayStory } from './gameplay';
import { normalizeSettings, DEFAULT_SETTINGS } from './settings';
import { interpret } from '../request/interpret';
import { applyToSettings } from '../request/apply';
import { checkRequest } from '../request/check';

const NARRATIVE_THINGS = new Set(['document', 'npc', 'artifact']);
const STORY_ACTIONS = new Set(['cutscene', 'dialogue', 'document', 'message', 'sequence', 'text', 'camera', 'walk']);

/** Everything narrative a project holds: the story's lists, and the things on its maps that tell a story. */
function narrative(p: Project) {
  return {
    sequences: p.story.sequences.length,
    dialogues: p.story.dialogues.length,
    documents: p.story.documents.length,
    speakers: p.story.speakers.length,
    // (Sign posts that only point the way, "OUT" with an arrow, are guidance, not story.)
    things: p.levels
      .flatMap((l) => l.floors.flatMap((f) => f.things))
      .filter((t) => NARRATIVE_THINGS.has(t.type) || (t.type === 'sign_post' && !/^(OUT|EXIT|WAY OUT)$/i.test(String(t.props.text ?? '')))).length,
    // (Ambushes and second waves set off by a room, a kill or a pickup are gameplay, not story.)
    events: p.levels.flatMap((l) => l.story.events).filter((e) => e.actions.some((a) => STORY_ACTIONS.has(a.do))).length,
    intros: p.levels.filter((l) => l.story.intro || l.story.outro).length,
    campaignCards: p.campaigns.filter((c) => c.intro || c.ending).length,
    episodeCards: p.episodes.filter((e) => e.intro || e.ending).length,
  };
}

const NONE = { sequences: 0, dialogues: 0, documents: 0, speakers: 0, things: 0, events: 0, intros: 0, campaignCards: 0, episodeCards: 0 };

describe('gameplay-only campaigns', () => {
  it('the setting is kept through save and reopen, and older plans read back without it', () => {
    expect(normalizeSettings({ gameplayOnly: true }).gameplayOnly).toBe(true);
    expect('gameplayOnly' in normalizeSettings({})).toBe(false);
    expect('gameplayOnly' in normalizeSettings({ gameplayOnly: 'yes' })).toBe(false);
  });

  it('are planned with no people, facts, mysteries or story text, in chapters, with bosses and rising threat', () => {
    for (const length of [1, 5, 12, 30]) {
      const { bible } = planCampaign({ length, genre: 'scifi', seed: `GP${length}`, gameplayOnly: true });
      expect(bible.outline.length, `${length}`).toBe(length);
      expect(bible.plan.characters).toEqual([]);
      expect(bible.plan.facts).toEqual([]);
      expect(bible.plan.mysteries).toEqual([]);
      expect(bible.plan.premise).toBe('');
      expect(bible.plan.ending.text).toBe('');
      expect(bible.plan.chapters.length).toBe(chapterCount(length));
      // Every map belongs to exactly one chapter, in order.
      expect(bible.plan.chapters.flatMap((c) => bible.outline.slice(c.from, c.to + 1).map((m) => m.index))).toEqual(bible.outline.map((m) => m.index));
      // Variety: never the same kind of mission twice in a row.
      for (let i = 1; i < length; i++) expect(bible.outline[i].type, `${length}: ${i}`).not.toBe(bible.outline[i - 1].type);
      if (length > 1) expect(bible.outline[length - 1].boss).toBe(true);
      if (length >= 6) expect(bible.outline.filter((m) => m.boss).length).toBeGreaterThan(1);
      // Its missions are written as gameplay only: no intro, notes, people or story objectives.
      const st = gameplayStory(bible, 0);
      expect(st.intro).toEqual([]);
      expect(st.documents).toEqual([]);
      expect(st.scenes).toEqual([]);
      expect(st.objective).toBe(GAMEPLAY_OBJECTIVE);
    }
  });

  it('weapons grow stronger through a campaign of three or more maps; difficulty and complexity rise', () => {
    const { bible } = planCampaign({ length: 10, genre: 'military', seed: 'GPARMS', gameplayOnly: true, difficulty: 'medium' });
    const opts = bible.outline.map((_, i) => missionOptions(bible, i, missionBrief(bible, i, gameplayStory(bible, i))));
    const caps = opts.map((o) => o.armsTierCap!);
    expect(caps.every((c) => typeof c === 'number')).toBe(true);
    expect(caps[0]).toBeLessThan(caps[caps.length - 1]);
    for (let i = 1; i < caps.length; i++) expect(caps[i]).toBeGreaterThanOrEqual(caps[i - 1]);
    expect(opts[0].complexity!).toBeLessThan(opts[opts.length - 1].complexity!);
    // A campaign with its story written keeps every weapon from the start, as before.
    const { bible: told } = planCampaign({ length: 10, genre: 'military', seed: 'GPARMS' });
    expect(missionOptions(told, 0, missionBrief(told, 0, gameplayStory(told, 0))).armsTierCap).toBeUndefined();
  });

  it('a 12-map campaign builds every map, playable, in order, with no story content at all; a story can be added after', () => {
    const { bible } = planCampaign({ length: 12, genre: 'zombie', seed: 'GPBUILD12', mapSize: 'small', gameplayOnly: true, narrator: 'female' });
    const p0 = createProject('Gameplay');
    const r = buildCampaign(p0, bible);
    const p = r.project;
    expect(r.built).toBe(12);
    expect(r.record.built.length).toBe(12);
    expect(r.findings).toEqual([]);
    expect(narrative(p)).toEqual(NONE);
    // One campaign, an episode per chapter, the maps in order; the game starts on the first.
    const camp = p.campaigns.find((c) => c.id === r.record.campaignId)!;
    const eps = camp.episodes.map((id) => p.episodes.find((e) => e.id === id)!);
    expect(eps.length).toBe(bible.plan.chapters.length);
    expect(eps.flatMap((e) => e.levels)).toEqual(r.record.built.map((x) => x.levelId));
    expect(p.settings.startLevelId).toBe(r.record.built[0].levelId);
    for (const { levelId } of r.record.built) {
      const l = p.levels.find((x) => x.id === levelId)!;
      const things = l.floors.flatMap((f) => f.things);
      expect(things.some((t) => t.type === 'player_start'), l.name).toBe(true);
      expect(things.some((t) => t.type === 'exit'), l.name).toBe(true);
      expect(things.some((t) => t.type.startsWith('enemy_')), l.name).toBe(true);
      expect(checkPlayable(l, { mode: 'campaign', story: p.story, strict: true }).ok, l.name).toBe(true);
      // Only the gameplay objective: reach the exit.
      expect((l.story.objectives ?? []).map((o) => o.goal)).toEqual(['exit']);
    }
    // Different maps, not one map again: no two share a layout code, even where the campaign goes back to a place.
    expect(new Set(bible.outline.map((_, i) => gameplayCode(bible, i))).size).toBe(12);
    const layout = (l: (typeof p.levels)[number]) => l.floors.map((f) => `${f.width}x${f.height}:${f.cells.map((c) => c.kind[0]).join('')}`).join('|');
    expect(new Set(p.levels.map(layout)).size).toBe(12);
    // Saved and opened again: still gameplay only.
    const back = parseProjectJson(serializeProject(p)).project;
    expect(back.campaignPlans![0].bible.settings.gameplayOnly).toBe(true);
    expect(narrative(back)).toEqual(NONE);
    // The creator's own story can go on any map afterwards (a note and an intro card on map 3).
    const l3 = back.levels.find((x) => x.id === r.record.built[2].levelId)!;
    const told: Project = {
      ...back,
      story: {
        ...back.story,
        documents: [{ id: 'doc_own', title: 'My note', text: 'Written by me.', author: 'Me', style: 'paper', kind: 'note' } as never],
      },
      levels: back.levels.map((l) =>
        l.id === l3.id ? { ...l, floors: l.floors.map((f, k) => (k === 0 ? { ...f, things: [...f.things] } : f)) } : l,
      ),
    };
    expect(parseProjectJson(serializeProject(told)).project.story.documents.map((d) => d.id)).toContain('doc_own');
    // Making one map again keeps the rest, still gameplay only.
    const again = regenerateMission(bible, 4, { newPlace: true }).bible;
    expect(again.settings.gameplayOnly).toBe(true);
    const r2 = buildCampaign(p, again, { recordId: r.record.id });
    expect(r2.project.levels.length).toBe(p.levels.length);
    expect(narrative(r2.project)).toEqual(NONE);
  }, 240000);
});

describe('a description asking for story, on a gameplay-only campaign', () => {
  it('its story requests are reported not written (never done); its gameplay requests are checked as before', () => {
    const it0 = interpret(
      'A horror campaign about a scientist trapped in an underground research facility. The people helping him are secretly responsible. Tell it through recordings and conversations. 8 missions with two boss fights, a tragic ending. The campaign is called "Deep Signal".',
      { mode: 'campaign' },
    );
    const a = applyToSettings(DEFAULT_SETTINGS, it0);
    const b = planCampaign({ ...a.settings, gameplayOnly: true }).bible;
    const lines = checkRequest(it0.requirements, b);
    const by = (id: string) => lines.find((l) => l.id === id);
    for (const id of ['player', 'twist', 'mediums', 'ending']) {
      expect(by(id)?.status, id).toBe('not');
      expect(by(id)?.how, id).toContain('gameplay only');
    }
    expect(by('maps')?.status).toBe('done');
    expect(by('bosses')?.status).toBe('done');
    expect(b.plan.title).toBe('Deep Signal');
    expect(by('title')?.status).toBe('done');
  });
});
