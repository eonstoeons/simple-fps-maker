import { describe, expect, it } from 'vitest';
import { planCampaign, writeAll } from '../bible';
import { forbiddenInText } from '../names';
import { GENRE_IDS, type CampaignSettings, type GenreChoice, type MissionStory } from '../types';
import { STORY_DIRECTOR } from './index';
import { checkText } from '../../originality/check';
import { clichesIn, coherence, earlyMentions, grammarSlips, originalityOf, repetition, reviewCampaign, rolesOf, spokenLines, storyText } from './quality';
import type { StoryPlanX } from './types';
import { DYING, LINES } from './lines';
import { phrasesOf } from '../state';
import { fill } from './text';
import { ARC_SHOWN } from './cast';
import { PATTERNS } from './mysteries';
import { variants } from './quality';

/** The most of a campaign's spoken sentences (names and job titles masked) that another sample may also say. */
const SHARED_LIMIT = 0.1;

const base: CampaignSettings = {
  length: 10,
  genre: 'zombie',
  genre2: null,
  horrorKind: 'auto',
  outbreakStart: 'auto',
  preset: null,
  seed: 'STORY',
  story: 0.6,
  combat: 0.6,
  exploration: 0.5,
  documents: 0.6,
  horror: 0.5,
  mapSize: 'small',
  difficulty: 'medium',
};

function campaign(over: Partial<CampaignSettings>) {
  const { bible } = planCampaign({ ...base, ...over }, STORY_DIRECTOR);
  const w = writeAll(bible, STORY_DIRECTOR);
  return { bible, plan: bible.plan as StoryPlanX, ...w };
}

/** The highest share of repeated 6-word runs allowed in a 100-mission campaign (measured, then set with headroom). */
export const REPETITION_LIMIT = 0.3;

describe('Storytelling Director', () => {
  it('is deterministic from the seed, and different seeds differ', () => {
    const a = campaign({ seed: 'DET', length: 12 });
    const b = campaign({ seed: 'DET', length: 12 });
    expect(JSON.stringify(b.plan)).toBe(JSON.stringify(a.plan));
    expect(JSON.stringify(b.stories)).toBe(JSON.stringify(a.stories));
    const c = campaign({ seed: 'DET2', length: 12 });
    expect(c.plan.title + c.plan.premise).not.toBe(a.plan.title + a.plan.premise);
  });

  it.each([1, 2, 3, 5, 8, 16, 40])('plans and writes %i mission(s) cleanly', (length) => {
    const { plan, stories, findings } = campaign({ seed: `LEN${length}`, length });
    expect(plan.beats.length).toBe(length);
    expect(plan.craft.missions[length - 1].beat).toBe('climax');
    expect(findings.filter((f) => f.class === 'contradiction').map((f) => `${f.mission + 1}: ${f.message}`)).toEqual([]);
    for (const s of stories) expect(s.intro.length).toBeGreaterThan(0);
  });

  it('gates knowledge: nobody refers to a fact before they could know it', () => {
    for (const seed of ['K1', 'K2', 'K3']) {
      const { bible, plan, stories } = campaign({ seed, length: 20, genre: 'random' });
      const facts = new Map(plan.facts.map((f) => [f.id, f]));
      stories.forEach((s, i) => {
        const end = bible.outline[i].start + bible.outline[i].duration;
        for (const d of s.documents)
          for (const id of d.refs.facts ?? []) {
            const f = facts.get(id)!;
            expect(f.at === undefined || f.at <= d.date, `${d.id} dated before ${id}`).toBe(true);
            if (d.authorId && d.truth !== 'mistaken')
              expect(
                f.knownBy.some((k) => k.who === d.authorId && k.from <= d.date),
                `${d.authorId} knows ${id}`,
              ).toBe(true);
          }
        for (const sc of s.scenes)
          for (const l of sc.lines)
            for (const id of l.refs?.facts ?? []) {
              const f = facts.get(id)!;
              const known = f.knownBy.some((k) => k.who === l.speaker && k.from <= end) || f.reveal === i;
              expect(known, `mission ${i + 1}: ${l.speaker} on ${id}`).toBe(true);
            }
      });
    }
  });

  it('never lets the dead (or the departed) speak or write later', () => {
    for (const seed of ['D1', 'D2', 'D3', 'D4']) {
      const { plan, stories } = campaign({ seed, length: 30, genre: seed === 'D2' ? 'military' : 'zombie' });
      for (const c of plan.craft.cast) {
        if (c.fate.kind === 'lives') continue;
        const death = plan.characters.find((x) => x.id === c.id)!.timeline.find((t) => t.status === 'dead' || t.status === 'missing')!;
        stories.forEach((s, i) => {
          if (i <= c.fate.mission) return;
          for (const sc of s.scenes) {
            expect(sc.character, `${c.id} gone at ${c.fate.mission + 1}, speaks in ${i + 1}`).not.toBe(c.id);
            for (const l of sc.lines) expect(l.speaker).not.toBe(c.id);
          }
          for (const d of s.documents) if (d.authorId === c.id) expect(d.date).toBeLessThan(death.at);
        });
      }
      expect(plan.craft.cast.some((c) => c.fate.kind === 'dies')).toBe(true);
    }
  });

  it('puts every clue before its answer, and every mystery is answered or deliberately open', () => {
    for (const length of [4, 12, 30, 60]) {
      const { plan, stories } = campaign({ seed: `M${length}`, length, genre: 'horror' });
      for (const m of plan.craft.mysteries) {
        expect(m.revealAt === -1 || (m.revealAt >= 0 && m.revealAt < length)).toBe(true);
        if (m.revealAt === -1) continue;
        for (const c of m.clues) expect(c.mission, `${m.id} clue`).toBeLessThan(m.revealAt);
        if (m.herring) expect(m.herring.cleared).toBeLessThanOrEqual(m.revealAt);
        // The clue is really in the written mission.
        for (const c of m.clues) {
          const s = stories[c.mission];
          const there = s.documents.some((d) => d.refs.facts?.includes(c.fact)) || s.scenes.some((sc) => sc.lines.some((l) => l.refs?.facts?.includes(c.fact)));
          expect(there, `${m.id}: ${c.fact} in mission ${c.mission + 1}`).toBe(true);
        }
        expect(stories[m.revealAt].ending.text + storyText(stories[m.revealAt])).toContain(m.revealText.slice(1, 30));
      }
      expect(plan.mysteries.length).toBe(plan.craft.mysteries.length);
    }
  });

  it('dates every clue before the mission that shows it, so no mission has to be written again for it', () => {
    const late: string[] = [];
    const rewritten: string[] = [];
    for (const [seed, length, genre] of [
      ['GRAVEWIND', 12, 'zombie'],
      ['CLUETIME', 20, 'horror'],
      ['CLUETIME2', 40, 'military'],
      ['CLUETIME3', 30, 'random'],
      ['CLUETIME4', 16, 'western'],
      ['GRAVEWIND', 20, 'fantasy'],
      ['GRAVEWIND', 20, 'ancient'],
    ] as const) {
      const { bible, findings } = campaign({ seed, length, genre });
      for (const f of bible.plan.facts) {
        if (f.reveal < 0 || f.at === undefined || !/clue|herring/.test(f.id)) continue;
        const start = bible.outline[f.reveal].start;
        if (f.at >= start) late.push(`${seed} ${f.id} at ${f.at}, shown in mission ${f.reveal + 1} starting ${start}`);
      }
      for (const x of findings) if (x.fixed && x.class === 'contradiction') rewritten.push(`${seed} ${x.subject}: ${x.message} (${x.fixed})`);
    }
    expect(late).toEqual([]);
    expect(rewritten).toEqual([]);
  }, 120000);

  it('reads coherently in the five sample campaigns (voices, choices, endings, time, echoes, writers)', () => {
    const found: string[] = [];
    const written: MissionStory[][] = [];
    const roles: string[][] = [];
    for (const over of [
      { genre: 'zombie', length: 5, seed: 'ASHFALL' },
      { genre: 'horror', horrorKind: 'cosmic', length: 12, seed: 'LANTERN' },
      { genre: 'military', length: 20, seed: 'SALTMARSH' },
      { genre: 'western', length: 10, seed: 'DRYCREEK' },
      { genre: 'random', genre2: 'random', length: 30, seed: 'EVERYTHING' },
    ] as Partial<CampaignSettings>[]) {
      const { bible, plan, stories } = campaign(over);
      written.push(stories);
      roles.push(rolesOf(plan));
      const all = stories.map(storyText).join('\n');
      for (const x of [...coherence(plan, stories, bible), ...grammarSlips(all), ...earlyMentions(plan, stories)]) found.push(`${over.seed}: ${x}`);
    }
    expect(found).toEqual([]);
    // Nobody in one campaign says another campaign's sentences word for word (names and job titles aside): of all the
    // different sentences spoken across the five, the share that two or more of them say (as QA2's storylines tool counts).
    const said = new Map<string, Set<number>>();
    written.forEach((st, i) => {
      for (const s of spokenLines(st, roles[i])) said.set(s, (said.get(s) ?? new Set<number>()).add(i));
    });
    const shared = [...said.values()].filter((x) => x.size >= 2).length;
    const total = said.size;
    console.log(`spoken sentences shared across the five samples: ${shared}/${total}`);
    expect(shared / total).toBeLessThan(SHARED_LIMIT);
  }, 120000);

  it('ends on callbacks to early setups', () => {
    for (const [seed, length] of [
      ['E1', 6],
      ['E2', 20],
      ['E3', 45],
    ] as const) {
      const { plan, stories } = campaign({ seed, length, genre: 'western' });
      const motif = plan.craft.setups.find((s) => s.id === 'motif_main')!;
      expect(motif.mission).toBeLessThanOrEqual(Math.floor(length / 3));
      const end = stories[length - 1].ending.text;
      expect(end.toLowerCase()).toContain(motif.motif.toLowerCase());
      expect(end).toContain(plan.craft.words.place0);
      // The motif is really planted early in the writing.
      expect(storyText(stories[motif.mission])).toContain(motif.motif);
    }
  });

  it('keeps phrase repetition low across a 100-mission campaign', () => {
    const { plan, stories } = campaign({ seed: 'HUNDRED', length: 100, genre: 'random' });
    const rep = repetition(stories);
    const report = reviewCampaign(plan, stories);
    console.log(
      `repetition (share of repeated 6-word runs, 100 missions): ${rep.share.toFixed(3)}; weakest: ${report.weakest}; average ${report.average}`,
      rep.top,
    );
    expect(rep.share).toBeLessThan(REPETITION_LIMIT);
  }, 120000);

  it.each([...GENRE_IDS, 'random'] as GenreChoice[])('%s: finished, original, cliché-free writing', (genre) => {
    const { bible, plan, stories, findings } = campaign({ seed: `G-${genre}`, length: 8, genre });
    const all = [plan.title, plan.premise, ...stories.map((s: MissionStory) => storyText(s))].join('\n');
    expect(all.match(/\{[A-Za-z]+\}/g)).toBe(null);
    expect(clichesIn(all)).toEqual([]);
    expect(forbiddenInText(all)).toBe(null);
    expect(
      checkText(all)
        .filter((f) => f.severity !== 'low')
        .map((f) => f.why),
    ).toEqual([]);
    expect(originalityOf(plan).map((f) => f.why)).toEqual([]);
    expect(grammarSlips(all)).toEqual([]);
    expect(earlyMentions(plan, stories)).toEqual([]);
    expect(coherence(plan, stories, bible)).toEqual([]);
    expect(findings.filter((f) => f.class === 'contradiction').map((f) => `${f.mission + 1}: ${f.message}`)).toEqual([]);
    expect(plan.craft.quality!.weakest).toBeTruthy();
  });
});

describe('handler lines the repeat check can see', () => {
  it('every briefing, quiet and dread line of six words or more has a sentence the repeat count can track', () => {
    const blind: string[] = [];
    for (const purpose of ['open', 'brief', 'quiet', 'dread'] as const)
      for (const pool of Object.values(LINES[purpose]))
        for (const line of pool) {
          // Slots change from mission to mission, so a sentence opening with one cannot be counted: mark them first.
          const marked = line.replace(/^@\w+\s*/, '').replace(/\{[A-Za-z]+\}/g, 'SLOT');
          const fixed = phrasesOf(marked).filter((p) => !p.includes('slot'));
          // A line made only of short sentences ("Okay. Okay.") has nothing to count: the chooser handles those itself.
          if (phrasesOf(marked).length && marked.split(/\s+/).length >= 6 && !fixed.length) blind.push(`${purpose}: ${line}`);
        }
    expect(blind).toEqual([]);
  });

  it('agrees a verb with a plural filling', () => {
    expect(fill('{relief} was never coming.', { relief: 'the supply wagons' })).toBe('The supply wagons were never coming.');
    expect(fill('{relief} is late.', { relief: 'the relief column' })).toBe('The relief column is late.');
    expect(fill('Without {cargo} has gone.', { cargo: 'two crates of blasting powder' })).toContain('powder have gone');
    expect(grammarSlips('The supply wagons was never coming.')).not.toEqual([]);
    expect(grammarSlips('A crate of rations was left.')).toEqual([]);
  });

  it('clears a suspect of hoarding the same thing they were suspected of', () => {
    for (const p of PATTERNS)
      if (p.herring && p.herring.text.includes('{cargo}') && /hoard/.test(p.herring.cleared)) expect(p.herring.cleared, p.id).toContain('{cargo}');
  });

  it('never has a short answer cut loose from what it answers', () => {
    const tails = /\]\. (It|They|I|We|You|He|She) (will|does|did|is|was|can|won't|would)\./;
    const all = Object.values(LINES).flatMap((byVoice) => Object.values(byVoice).flat());
    expect(all.filter((t) => tails.test(t))).toEqual([]);
  });

  it('gives every voice last words that are not a goodbye for later, in every wording', () => {
    for (const [voice, pool] of Object.entries(DYING))
      for (const v of pool.flatMap(variants)) {
        expect(v, voice).not.toMatch(/see you|next time|never do it again|later/i);
        expect(v, voice).toMatch(/[.!?]$/);
      }
  });

  it('says a keepsake was carried unmentioned when an ending is the first to show it', () => {
    const withThing = Object.values(ARC_SHOWN)
      .flatMap((a) => [...a.deed, ...a.calm, ...a.after])
      .filter((t) => t.includes('{thing}'));
    for (const t of withThing) expect(t).toMatch(/the whole way|all this way|never mentioned|without a word/);
  });
});
