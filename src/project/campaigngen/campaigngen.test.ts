import { describe, expect, it } from 'vitest';
import { placeKindById } from '../generator/places';
import { planCampaign, regenerateMission, writeAll } from './bible';
import { auditCampaign, isConfirmed } from './continuity';
import { Rng } from '../../music/rng';
import { Namer, forbiddenInText, hasForbidden, type NameStyle } from './names';
import { statusAt } from './state';
import { STORY, STUB_STORY } from './storyEntry';
import { GENRE_IDS, type CampaignSettings, type GenreChoice } from './types';
import { makeWorld } from './world';

const base: CampaignSettings = {
  length: 10,
  genre: 'zombie',
  genre2: null,
  horrorKind: 'auto',
  outbreakStart: 'auto',
  preset: null,
  seed: 'TEST',
  story: 0.6,
  combat: 0.6,
  exploration: 0.5,
  documents: 0.5,
  horror: 0.5,
  mapSize: 'small',
  difficulty: 'medium',
};

describe('World Director', () => {
  const genres: GenreChoice[] = [...GENRE_IDS, 'random'];
  it.each(genres)('%s: a whole, original, deterministic world', (genre) => {
    for (const seed of ['A1', 'B2', 'C3']) {
      const s = { ...base, genre, seed, length: 20 };
      const w = makeWorld(s);
      expect(JSON.stringify(makeWorld(s))).toBe(JSON.stringify(w));
      expect(w.places.length).toBeGreaterThanOrEqual(3);
      for (const p of w.places) {
        expect(placeKindById(p.kind), `${genre}: ${p.kind}`).toBeTruthy();
        expect(hasForbidden(p.name), p.name).toBeNull();
      }
      for (const f of w.factions) expect(hasForbidden(f.name), f.name).toBeNull();
      expect(w.threat.name).toBeTruthy();
      expect(w.factions.length).toBeGreaterThanOrEqual(2);
      expect(w.threat.enemies.length).toBeGreaterThan(0);
      expect(w.history.every((h) => h.at < 0)).toBe(true);
      expect(forbiddenInText(w.summary)).toBe(null);
      if (genre === 'zombie') expect(w.outbreak).toBeTruthy();
      if (genre === 'horror') expect(w.horror).toBeTruthy();
    }
  });

  it('explains hybrids with a bridge and rejects what does not fit', () => {
    const w = makeWorld({ ...base, genre: 'western', genre2: 'zombie' });
    expect(w.secondary).toBe('zombie');
    expect(w.bridge).toBeTruthy();
    expect(w.compat.length).toBeGreaterThan(0);
    const all = GENRE_IDS.flatMap((a) => GENRE_IDS.filter((b) => b !== a).map((b) => makeWorld({ ...base, genre: a, genre2: b, seed: `${a}${b}` })));
    for (const x of all) expect(x.bridge, `${x.primary}+${x.secondary}`).toBeTruthy();
    expect(all.some((x) => x.compat.some((c) => c.verdict === 'rejected'))).toBe(true);
  });

  it('Random Everything mixes genres coherently', () => {
    const ws = Array.from({ length: 30 }, (_, k) => makeWorld({ ...base, genre: 'random', seed: `R${k}` }));
    expect(new Set(ws.map((w) => w.primary)).size).toBeGreaterThan(5);
    expect(ws.some((w) => w.secondary)).toBe(true);
    for (const w of ws) if (w.secondary) expect(w.bridge).toBeTruthy();
  });
});

describe('Campaign Director and continuity (stand-in writer)', () => {
  const cases: [number, GenreChoice, GenreChoice | null][] = [
    [1, 'zombie', null],
    [3, 'horror', null],
    [5, 'zombie', null],
    [10, 'horror', 'scifi'],
    [10, 'western', null],
    [20, 'zombie', null],
    [20, 'military', 'hell'],
    [50, 'fantasy', null],
    [100, 'random', null],
  ];
  it.each(cases)('%i missions, %s + %s: no confirmed contradiction', (length, genre, genre2) => {
    const { bible, findings } = planCampaign({ ...base, length, genre, genre2, seed: `S${length}${genre}` }, STUB_STORY);
    expect(bible.outline.length).toBe(length);
    expect(findings.filter(isConfirmed)).toEqual([]);
    // Dates in order, travel possible.
    for (let i = 1; i < length; i++) expect(bible.outline[i].start).toBeGreaterThan(bible.outline[i - 1].start + bible.outline[i - 1].duration - 1);
    const { stories, findings: wf } = writeAll(bible, STUB_STORY);
    expect(wf.filter(isConfirmed)).toEqual([]);
    expect(auditCampaign(bible, stories).filter(isConfirmed)).toEqual([]);
    // Dead characters never return; documents are never dated after their mission.
    stories.forEach((st, i) => {
      const m = bible.outline[i];
      for (const d of st.documents) expect(d.date).toBeLessThanOrEqual(m.start + m.duration);
      for (const sc of st.scenes) {
        const c = bible.plan.characters.find((x) => x.id === sc.character)!;
        expect(statusAt(c, m.start)).not.toBe('dead');
      }
    });
  });

  it('regenerating mission 27 leaves missions 1 to 26 byte-identical', () => {
    const { bible } = planCampaign({ ...base, length: 40, seed: 'REGEN' }, STUB_STORY);
    const before = writeAll(bible, STUB_STORY);
    const { bible: b2 } = regenerateMission(bible, 26);
    expect(JSON.stringify(b2.outline.slice(0, 26))).toBe(JSON.stringify(bible.outline.slice(0, 26)));
    expect(b2.outline[26].code).not.toBe(bible.outline[26].code);
    const after = writeAll(b2, STUB_STORY, 26);
    expect(JSON.stringify(after.stories)).toBe(JSON.stringify(before.stories.slice(0, 26)));
  });
});

describe("Continuity checks on the Storytelling Director's writing", () => {
  const cases: [number, GenreChoice, GenreChoice | null][] = [
    [1, 'zombie', null],
    [5, 'zombie', null],
    [10, 'horror', null],
    [10, 'western', null],
    [20, 'zombie', null],
    [20, 'scifi', 'horror'],
    [50, 'fantasy', null],
    [100, 'random', null],
  ];
  it.each(cases)('%i missions, %s + %s: no confirmed contradiction left', (length, genre, genre2) => {
    const { bible, findings } = planCampaign({ ...base, length, genre, genre2, seed: `T${length}${genre}` }, STORY);
    expect(findings.filter(isConfirmed).map((f) => f.message)).toEqual([]);
    const { stories, findings: wf } = writeAll(bible, STORY);
    expect(wf.filter(isConfirmed).map((f) => `${f.mission + 1}: ${f.message}`)).toEqual([]);
    expect(
      auditCampaign(bible, stories)
        .filter(isConfirmed)
        .map((f) => f.message),
    ).toEqual([]);
    stories.forEach((st, i) => {
      const m = bible.outline[i];
      for (const d of st.documents) expect(d.date).toBeLessThanOrEqual(m.start + m.duration);
      for (const sc of st.scenes)
        expect(
          statusAt(
            bible.plan.characters.find((x) => x.id === sc.character)!,
            m.start,
          ),
        ).not.toBe('dead');
    });
  });

  it('regenerating mission 27 leaves missions 1 to 26 byte-identical', () => {
    const { bible } = planCampaign({ ...base, length: 40, seed: 'REGEN2' }, STORY);
    const before = writeAll(bible, STORY);
    const { bible: b2 } = regenerateMission(bible, 26);
    expect(JSON.stringify(b2.outline.slice(0, 26))).toBe(JSON.stringify(bible.outline.slice(0, 26)));
    expect(JSON.stringify(writeAll(b2, STORY, 26).stories)).toBe(JSON.stringify(before.stories.slice(0, 26)));
  });
});

describe('names when the good ones run out', () => {
  it('are real generated names, never a placeholder with a number ("Place 2")', () => {
    const n = new Namer(new Rng(7));
    const styles: NameStyle[] = ['modern', 'frontier', 'old', 'ancient', 'future', 'wild', 'infernal'];
    const names: string[] = [];
    for (const st of styles) for (let i = 0; i < 6; i++) names.push(n.from('North Gate', st), n.from('the Stockade', st));
    for (const st of styles) for (let i = 0; i < 150; i++) names.push(n.person(st), n.placeRoot(st), n.signature(st));
    for (const x of names) {
      expect(x, x).not.toMatch(/\d|\bPlace\b|\bSomeone\b/);
      expect(hasForbidden(x), x).toBeNull();
    }
    expect(new Set(names.map((x) => x.toLowerCase())).size, 'all different').toBe(names.length);
  });

  it('no story text of a 100-mission campaign holds a numbered placeholder name', () => {
    const { bible } = planCampaign({ ...base, length: 100, genre: 'random', seed: 'NONUM' });
    const text = JSON.stringify({ w: bible.world, p: bible.plan.characters, s: writeAll(bible).stories });
    expect(text).not.toMatch(/\b(Place|Someone|North|South|East|West) \d+\b/);
  });
});
