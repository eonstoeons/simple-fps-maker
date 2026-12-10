import { describe, expect, it } from 'vitest';
import { interpret } from './interpret';
import { applyToSettings } from './apply';
import { DEFAULT_SETTINGS, normalizeSettings } from '../campaigngen/settings';
import { planCampaign } from '../campaigngen/bible';
import { checkRequest } from './check';
import { resolveAt } from './types';

const OWNER_EXAMPLE = `Create an original psychological horror campaign about a scientist trapped in an underground research facility.
The people helping him are secretly responsible for the outbreak. Tell the story through recordings, environmental clues and conversations.
Give it a tragic ending, but leave a mystery for a sequel. Make it 8 missions with two major boss fights, and don't reveal the villain until the final three missions.`;

const setting = (r: ReturnType<typeof interpret>, f: string) => r.settings.find((s) => s.field === f)?.value;

describe('DESC interpret: counts', () => {
  it('reads an exact number of maps and the genre', () => {
    const r = interpret('Make a 12-map zombie campaign.');
    expect(r.campaigns).toHaveLength(1);
    expect(r.campaigns[0].maps).toEqual({ exact: 12 });
    expect(setting(r, 'genre')).toBe('zombie');
  });
  it('reads numbers written as words, minimums, maximums and ranges', () => {
    expect(interpret('A campaign with twelve missions.').campaigns[0].maps).toEqual({ exact: 12 });
    expect(interpret('I want at least ten maps.').campaigns[0].maps).toEqual({ min: 10 });
    expect(interpret('No more than six levels please.').campaigns[0].maps).toEqual({ max: 6 });
    expect(interpret('Somewhere between 5 and 7 maps.').campaigns[0].maps).toEqual({ min: 5, max: 7 });
  });
  it('keeps two campaigns apart: a main one and a separate bonus one', () => {
    const r = interpret('Make a 6-map campaign followed by a separate 3-map bonus campaign.');
    expect(r.campaigns.map((c) => [c.role, c.maps.exact])).toEqual([
      ['main', 6],
      ['bonus', 3],
    ]);
  });
  it('does not take an enemy count for a map count', () => {
    const r = interpret('Make 8 maps with at least 30 enemies on each.');
    expect(r.campaigns[0].maps).toEqual({ exact: 8 });
    expect(r.unsupported.some((u) => /30 enemies/.test(u))).toBe(true);
  });
  it('counts the maps and puts the bosses at the end ("the last three being boss fights")', () => {
    const r = interpret('A 15 map military campaign, the last three being boss fights.');
    expect(r.campaigns[0].maps).toEqual({ exact: 15 });
    expect(r.brief.bosses?.span).toBeTruthy();
    expect(resolveAt(r.brief.bosses!.span!.from, 15)).toBe(12);
  });
  it('tells campaign missions from arenas and horde maps in a game pack', () => {
    const r = interpret('A 10-mission sci-fi campaign, 3 deathmatch arenas and a horde map.', { mode: 'pack' });
    expect(r.campaigns[0].maps).toEqual({ exact: 10 });
    expect(r.pack.deathmatch).toBe(3);
    expect(r.pack.horde).toBe(1);
  });
});

describe('DESC interpret: negatives, styles, conflicts', () => {
  it('leaves out what it is told to avoid, and uses what it is told to use instead', () => {
    const r = interpret('A horror campaign. Avoid zombies. Use mutants instead.');
    expect(r.brief.enemies?.avoid).toContain('undead');
    expect(r.brief.enemies?.prefer).toContain('mutants');
    expect(setting(r, 'genre')).toBe('horror');
  });
  it('an avoided word never picks the genre', () => {
    const r = interpret('No zombies at all, I want demons in a hellish place.');
    expect(setting(r, 'genre')).toBe('hell');
    expect(r.brief.enemies?.avoid).toContain('undead');
  });
  it('style words nudge the sliders without being outright choices', () => {
    const r = interpret('A fast-paced boomer shooter with minimal story.');
    const c = r.settings.find((s) => s.field === 'combat');
    expect(c?.explicit).toBe(false);
    expect(Number(c?.value)).toBeGreaterThan(0.8);
  });
  it('says when two numbers clash', () => {
    const r = interpret('Make a 5-map campaign. Actually it should have exactly 7 maps.');
    expect(r.conflicts.length).toBeGreaterThan(0);
  });
  it('says what it cannot do instead of ignoring it', () => {
    const r = interpret('Give it vehicles and a secret ending.');
    expect(r.unsupported.some((u) => /Vehicles/.test(u))).toBe(true);
    expect(r.unsupported.some((u) => /secret ending/i.test(u))).toBe(true);
  });
  it('an empty description changes nothing', () => {
    const r = interpret('   ');
    expect(r.settings).toEqual([]);
    expect(r.campaigns).toEqual([]);
  });
});

describe('DESC interpret: the owner example story', () => {
  const r = interpret(OWNER_EXAMPLE);
  it('reads the genre, the kind of horror, the length and the bosses', () => {
    expect(setting(r, 'genre')).toBe('horror');
    expect(setting(r, 'horrorKind')).toBe('psychological');
    expect(r.campaigns[0].maps).toEqual({ exact: 8 });
    expect(r.brief.bosses?.count).toBe(2);
  });
  it('reads the twist (the helpers are behind it), the reveal, the ending and the sequel', () => {
    expect(r.brief.twist?.culprit).toBe('handler');
    expect(r.brief.revealFrom).toEqual({ fromEnd: 2 });
    expect(r.brief.ending).toBe('tragic');
    expect(r.brief.sequel).toBeDefined();
    expect(r.brief.mediums).toEqual(expect.arrayContaining(['recordings', 'environment', 'conversations']));
    expect(r.brief.protagonist?.what).toMatch(/scientist/);
  });
  it('plans a campaign that does what it asked', () => {
    const a = applyToSettings({ ...DEFAULT_SETTINGS }, r);
    expect(a.settings.length).toBe(8);
    const { bible } = planCampaign({ ...a.settings, seed: 'DESCTEST' });
    expect(bible.outline).toHaveLength(8);
    expect(bible.outline.filter((m) => m.boss)).toHaveLength(2);
    expect(bible.outline[7].boss).toBe(true);
    const lines = checkRequest(r.requirements, bible);
    const bad = lines.filter((l) => l.status === 'not');
    expect(bad).toEqual([]);
    const reveal = lines.find((l) => l.id === 'reveal');
    expect(reveal?.status).toBe('done');
    // The twist in its own words, where it is revealed; the open question at the end.
    expect(JSON.stringify(bible.outline.map((m) => m.extra))).toMatch(/responsible for the outbreak/);
    expect(JSON.stringify(bible.outline[7].extra)).toMatch(/unexplained/);
  });
});

describe('DESC interpret: people, events and multi-paragraph descriptions', () => {
  const text = `A sci-fi horror campaign aboard a derelict space station.

You play as Mara Quinn, an engineer looking for her brother, Tom Quinn. Dr. Elias Hale, the station director, is the villain and caused the accident.

In the first mission you wake up alone in the medical bay. Halfway through, Tom dies in an explosion. At the end you escape in a lifeboat.

Hale says "Nobody was supposed to wake up." Make it 6 maps.`;
  const r = interpret(text);
  it('reads the people with their roles and who the villain is', () => {
    const names = (r.brief.people ?? []).map((p) => p.name);
    expect(names).toContain('Elias Hale');
    expect(names).toContain('Tom Quinn');
    expect(r.brief.people?.find((p) => p.name === 'Elias Hale')?.villain).toBe(true);
    expect(r.brief.protagonist?.name).toBe('Mara Quinn');
  });
  it('reads events in order, with where they happen, and lines as written', () => {
    expect((r.brief.events ?? []).length).toBeGreaterThanOrEqual(2);
    expect(r.brief.lines?.[0].text).toBe('Nobody was supposed to wake up.');
    expect(r.campaigns[0].maps).toEqual({ exact: 6 });
  });
  it('plans it with the people named as written', () => {
    const a = applyToSettings({ ...DEFAULT_SETTINGS }, r);
    const { bible } = planCampaign({ ...a.settings, seed: 'DESCPEOPLE' });
    const cast = bible.plan.characters.map((c) => c.name).join(' | ');
    expect(cast).toMatch(/Hale/);
    expect(cast).toMatch(/Tom Quinn/);
  });
});

describe('DESC apply: controls and text together', () => {
  it('a control set in the window wins; untouched ones follow the text; unmentioned ones are kept', () => {
    const base = normalizeSettings({ ...DEFAULT_SETTINGS, difficulty: 'easy', mapSize: 'large', story: 0.33 });
    const r = interpret('A hard 9 map western campaign.');
    const a = applyToSettings(base, r, { touched: new Set(['difficulty']) });
    expect(a.settings.difficulty).toBe('easy');
    expect(a.kept.some((k) => /Difficulty/.test(k))).toBe(true);
    expect(a.settings.genre).toBe('western');
    expect(a.settings.length).toBe(9);
    expect(a.settings.mapSize).toBe('large');
    expect(a.settings.story).toBe(0.33);
  });
  it('an unticked item is left out', () => {
    const r = interpret('A 4 map horror campaign with a tragic ending.');
    const a = applyToSettings({ ...DEFAULT_SETTINGS }, r, { dropped: new Set(['ending']) });
    expect(a.settings.brief?.ending).toBeUndefined();
  });
  it('no description: the settings and the campaign id are as before', () => {
    const a = applyToSettings({ ...DEFAULT_SETTINGS }, interpret(''));
    expect(a.settings).toEqual(normalizeSettings(DEFAULT_SETTINGS));
    expect('brief' in a.settings).toBe(false);
  });
});
