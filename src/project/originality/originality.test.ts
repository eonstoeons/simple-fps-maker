/**
 * The originality check. Recognizable fixtures (well-known names, quotations, a famous story's shape) are stored
 * base64-encoded and decoded only here, so no such text is written in the code; they are never used as templates.
 */
import { describe, expect, it } from 'vitest';
import { Rng } from '../../music/rng';
import { Namer, type NameStyle } from '../campaigngen/names';
import {
  checkCampaign,
  checkMission,
  checkName,
  checkText,
  compareWithMemory,
  fingerprint,
  isOriginalName,
  normalizeOriginalityMemory,
  originalName,
  redesign,
  remember,
  resultOf,
  seedFor,
  summaryOf,
  ORIGINALITY_NOTE,
  type CampaignLike,
} from './index';
import { featureIds } from './structure';
import { featureKey, skeleton } from './hash';
import { PLOTS } from './data';

const dec = (b64: string) => Buffer.from(b64, 'base64').toString('utf8');

// Well-known names written as they are.
const KNOWN = [
  'R29yZG9uIEZyZWVtYW4=',
  'QmxhY2sgTWVzYSBSZXNlYXJjaA==',
  'UmFjY29vbiBDaXR5',
  'V2V5bGFuZC1ZdXRhbmkgQ29ycG9yYXRpb24=',
  'VGhlIEhvZ3dhcnRzIEFubmV4',
  'WGVub21vcnBo',
  'U2VyZ2VhbnQgQ29ydGFuYSBIYWxl',
  'VW1icmVsbGEgQ29ycA==',
  'Q2Fjb2RlbW9u',
  'SXNsYSBOdWJsYXI=',
].map(dec);
// Light respellings of well-known names.
const RESPELLED = [
  'R2FuZG9sZg==',
  'SG9nd2FydHogS2VlcA==',
  'WGVub21vcmY=',
  'UmFjY29vbiBDaXR0eQ==',
  'QmxhayBNZXNh',
  'S3RodWxodSBSaXNpbmc=',
  'Vm9sZGVtbW9ydA==',
].map(dec);
// Famous quotations and slogans, alone or inside other text.
const QUOTES = [
  'SSdtIHNvcnJ5LCBEYXZlLiBJJ20gYWZyYWlkIEkgY2FuJ3QgZG8gdGhhdC4=',
  'R2V0IHRvIHRoZSBjaG9wcGVyIQ==',
  'VGhlIHJhZGlvIGNyYWNrbGVkOiBpbiBzcGFjZSBubyBvbmUgY2FuIGhlYXIgeW91IHNjcmVhbSwgdGhleSBzYWlkLg==',
  'VGhlIGNhcHRhaW4gbG9va2VkIHVwLiBBbGwgdGhvc2UgbW9tZW50cyB3aWxsIGJlIGxvc3QgaW4gdGltZSwgbGlrZSB0ZWFycyBpbiByYWluLiBUaGVuIGhlIGxlZnQu',
  'UmVtZW1iZXI6IHJlZCBidWxsIGdpdmVzIHlvdSB3aW5ncy4=',
  'WW91IHNoYWxsIG5vdCBwYXNzIQ==',
  'V2Ugc3Rvb2QgYXQgdGhlIGdhdGUuIEFiYW5kb24gYWxsIGhvcGUsIHllIHdobyBlbnRlciBoZXJlLCB3YXMgY2FydmVkIGFib3ZlIGl0Lg==',
].map(dec);
// Well-known names mentioned inside a document's text.
const MENTIONS = [
  'V2UgZm91bmQgYSBjcmF0ZSBzdGFtcGVkIHdpdGggdGhlIFVtYnJlbGxhIENvcnBvcmF0aW9uIGxvZ28u',
  'VGhlIG9sZCBtYW4gc3Bva2Ugb2YgQ3RodWxodSBiZW5lYXRoIHRoZSB3YXZlcy4=',
].map(dec);
// The shape (premise, twist, ending) of a very famous game, told in our own abstract words.
const FAMOUS_SHAPE = JSON.parse(
  dec(
    'eyJwcmVtaXNlIjogIkEgcGh5c2ljaXN0IGF0IGEgcmVtb3RlIHJlc2VhcmNoIGZhY2lsaXR5IHN1cnZpdmVzIGFuIGV4cGVyaW1lbnQgdGhhdCB0ZWFycyBvcGVuIGEgcmlmdCB0byBhbm90aGVyIGRpbWVuc2lvbi4gQWxpZW5zIHBvdXIgdGhyb3VnaCB3aGlsZSBzb2xkaWVycyBhcnJpdmUgdG8gc2lsZW5jZSBldmVyeSB3aXRuZXNzLiIsICJhbnN3ZXIiOiAiQSBteXN0ZXJpb3VzIG1hbiBpbiBhIGdyZXkgc3VpdCBoYXMgYmVlbiB3YXRjaGluZyBoaW0gYWxsIGFsb25nLiIsICJlbmRpbmciOiAiVGhlIHN0cmFuZ2VyIG9mZmVycyBoaW0gYSBqb2IgYW5kIHB1dHMgaGltIGJhY2sgaW50byBzdGFzaXMuIn0=',
  ),
) as { premise: string; answer: string; ending: string };

/** A small original campaign, in the shape of the campaign bible. */
function campaign(over: Partial<CampaignLike['plan']> = {}, genre = 'industrial'): CampaignLike {
  return {
    settings: { seed: 'tallow-9', genre },
    world: {
      summary: 'A river valley of salt works and pump towers, where the brine has started to sing at night.',
      factions: [{ name: 'The Brinewardens' }, { name: 'Copperlung Cooperative' }],
      places: [{ name: 'Saltmere Pumphouse' }, { name: 'Vell Crossing' }, { name: 'The Evaporation Terraces' }],
      threat: { name: 'the Choir', origin: 'A mineral bloom in the deep brine pans.', wants: 'To crystallise everything warm.' },
    },
    plan: {
      title: 'The Singing Brine',
      premise: 'A pump mechanic must keep the last salt works running while the brine pans grow a humming crystal that eats heat.',
      centralConflict: 'The cooperative wants to sell the crystal; the wardens want to drown it.',
      structure: 'siege',
      ending: { kind: 'bittersweet', text: 'The pans are flooded with river water; the works fall silent, and the valley is cold but alive.' },
      characters: [{ name: 'Odette Farrow' }, { name: 'Ilse Pruitt' }, { name: 'Cyril Gaskell' }],
      mysteries: [{ question: 'Why does the brine sing?', answer: 'The crystal hums when it drinks heat from the pumps.' }],
      beats: ['recon', 'defense', 'investigation', 'sabotage', 'siege', 'escape', 'final'].map((type, i) => ({ type, summary: `Mission ${i + 1}.` })),
      ...over,
    },
  };
}

describe('originality check: names', () => {
  it('catches well-known names written as they are', () => {
    for (const n of KNOWN) {
      const f = checkName(n);
      expect(f, n).toHaveLength(1);
      expect(f[0].area).toBe('name');
      expect(f[0].severity).toBe('high');
      expect(f[0].why).toMatch(/another game, film, book or show/);
    }
  });

  it('catches light respellings', () => {
    for (const n of RESPELLED) {
      const f = checkName(n);
      expect(f, n).toHaveLength(1);
      expect(f[0].severity).toBe('high');
    }
  });

  it('passes original generated names (the campaign generator’s syllable names and the story name pools)', () => {
    const styles: NameStyle[] = ['modern', 'frontier', 'old', 'ancient', 'future', 'wild', 'infernal'];
    let made = 0;
    let flagged = 0;
    const namer = new Namer(new Rng(1234));
    for (let i = 0; i < 1400; i++) {
      const w = namer.word(styles[i % styles.length], 2 + (i % 2));
      made++;
      if (!isOriginalName(w)) flagged++;
    }
    // A few invented words may land on a well-known name's skeleton: those are picked again, as intended.
    expect(flagged / made).toBeLessThan(0.02);
    for (const n of ['Odette Farrow', 'Brannigan Lomax', 'Saltmere Pumphouse', 'The Brinewardens', 'Kemeret of the Salt Gate', 'Halloran', 'Kerrigan Dahl'])
      expect(checkName(n), n).toEqual([]);
  });

  it('originalName picks again until a name passes, and says when none did', () => {
    const tries = [KNOWN[0], RESPELLED[0], 'Wystan Coldbrook'];
    const r = originalName((a) => tries[a] ?? 'x');
    expect(r).toEqual({ name: 'Wystan Coldbrook', ok: true, attempts: 3 });
    const never = originalName(() => KNOWN[1], 5);
    expect(never.ok).toBe(false);
    expect(never.attempts).toBe(5);
  });
});

describe('originality check: text', () => {
  it('catches famous quotations and slogans, alone or inside other text', () => {
    for (const q of QUOTES) {
      const f = checkText(q);
      expect(f.length, q).toBeGreaterThan(0);
      expect(f[0].area).toBe('text');
      expect(['high', 'medium']).toContain(f[0].severity);
    }
  });

  it('catches well-known names mentioned in text', () => {
    for (const t of MENTIONS)
      expect(
        checkText(t).some((f) => f.area === 'name'),
        t,
      ).toBe(true);
  });

  it('does not flag ordinary writing that shares a few common words with a quotation', () => {
    for (const t of [
      "I'm afraid I can't do that, sergeant. The valve is rusted shut.",
      'Get to the pump house before the tide turns.',
      'No one can hear the pumps from up here, so we keep a bell by the door.',
      'The last of the crates went over the side at dawn.',
      'We held the gate until the lamps ran out of oil.',
    ])
      expect(checkText(t), t).toEqual([]);
  });

  it('checks every name and line of a written mission', () => {
    const story = {
      missionId: 'm1',
      intro: [{ title: 'Low Water', text: 'The pumps fail at dawn.' }],
      objective: 'Restart the north pump.',
      documents: [{ id: 'd1', title: 'Shift log', author: KNOWN[0], text: QUOTES[3] }],
      scenes: [],
      ending: { title: 'Pressure', text: 'The pipes groan back to life.' },
      transition: 'Upstream, the terraces have gone quiet.',
    };
    const r = checkMission(story, 4);
    expect(r.ok).toBe(false);
    expect(r.findings.map((f) => f.area).sort()).toEqual(['name', 'text']);
    expect(r.findings.every((f) => f.mission === 4)).toBe(true);
    expect(checkMission({ ...story, documents: [] }).ok).toBe(true);
  });
});

describe('originality check: story shape', () => {
  it('the hashed famous shapes use only known features', () => {
    const known = new Set(featureIds().map(featureKey));
    for (const p of PLOTS)
      for (const h of p
        .split('|')
        .slice(1)
        .flatMap((x) => x.split(' '))
        .filter(Boolean))
        expect(known.has(h), p).toBe(true);
  });

  it('flags a campaign whose premise, twist and ending together follow a very famous story', () => {
    const c = campaign({
      premise: FAMOUS_SHAPE.premise,
      mysteries: [{ answer: FAMOUS_SHAPE.answer }],
      ending: { kind: 'ambiguous', text: FAMOUS_SHAPE.ending },
    });
    const r = checkCampaign(c);
    const shape = r.findings.filter((f) => f.area === 'structure');
    expect(shape).toHaveLength(1);
    expect(shape[0].severity).toBe('medium');
    expect(r.ok).toBe(false);
  });

  it('does not flag the same premise with its own twist and ending', () => {
    const c = campaign({
      premise: FAMOUS_SHAPE.premise,
      mysteries: [{ answer: 'The rift was opened on purpose by the night cleaners, who were trying to bring their drowned village back.' }],
      ending: { kind: 'bittersweet', text: 'The cleaners close the rift from their side and stay with their village.' },
    });
    expect(checkCampaign(c).findings.filter((f) => f.area === 'structure')).toEqual([]);
  });
});

describe('originality memory', () => {
  it('flags a campaign that reuses an earlier campaign’s structure with new names', () => {
    const first = campaign();
    const memory = remember(null, fingerprint(first, 'plan-a', 1));
    const renamed = campaign({
      title: 'The Humming Pans',
      premise: 'A boiler fitter has to keep the old pump station working while the evaporation beds grow a cold crystal.',
      characters: [{ name: 'Wren Abernethy' }, { name: 'Gil Okonjo' }],
    });
    const r = checkCampaign(renamed, { memory, id: 'plan-b' });
    const rep = r.findings.filter((f) => f.area === 'repeat');
    expect(rep.some((f) => /same shape as your earlier campaign "The Singing Brine"/.test(f.why))).toBe(true);
    expect(r.ok).toBe(false);
  });

  it('flags reused character names and does not compare a campaign with its own earlier version', () => {
    const memory = remember(null, fingerprint(campaign(), 'plan-a', 1));
    const again = campaign({ structure: 'expedition', ending: { kind: 'hopeful', text: 'They walk out together.' }, title: 'Another' }, 'western');
    const cast = compareWithMemory(fingerprint(again, 'plan-c', 2), memory).find((f) => /Odette Farrow/.test(f.why));
    expect(cast?.severity).toBe('medium');
    expect(compareWithMemory(fingerprint(campaign(), 'plan-a', 3), memory)).toEqual([]);
    // One shared name in a big cast happens by chance: noted, but no new version is needed for it.
    const crowd = ['Odette Farrow', 'Mira Calloway', 'Tobin Ashgrove', 'Petra Vance', 'Hollis Brandt', 'Sefa Moreau'].map((name) => ({ name }));
    const one = campaign(
      { structure: 'expedition', ending: { kind: 'hopeful', text: 'They walk out together.' }, title: 'Crowd', characters: crowd },
      'western',
    );
    const noted = compareWithMemory(fingerprint(one, 'plan-e', 4), memory).filter((f) => f.subject === 'the characters');
    expect(noted.map((f) => f.severity)).toEqual(['low']);
  });

  it('does not flag a different kind of campaign', () => {
    const memory = remember(null, fingerprint(campaign(), 'plan-a', 1));
    const other = campaign(
      {
        title: 'Seven Bells',
        premise: 'A courier crosses the drowned marsh towns to deliver a bell that every town claims as its own.',
        structure: 'journey',
        ending: { kind: 'hopeful', text: 'The bell is melted into seven small ones.' },
        characters: [{ name: 'Yusra Delacroix' }],
        beats: ['exploration', 'escort', 'settlement', 'pursuit', 'final'].map((type) => ({ type })),
      },
      'wilderness',
    );
    other.world = { ...other.world, factions: [{ name: 'Marsh Wardens' }], places: [{ name: 'Gullet Ferry' }, { name: 'Seven Steeples' }] };
    expect(compareWithMemory(fingerprint(other, 'plan-d', 2), memory)).toEqual([]);
  });

  it('keeps at most 60 campaigns and reads saved memories safely', () => {
    let m = remember(null, fingerprint(campaign(), 'p0', 0));
    for (let i = 1; i < 70; i++) m = remember(m, fingerprint(campaign(), `p${i}`, i));
    expect(m.campaigns).toHaveLength(60);
    expect(m.campaigns[0].id).toBe('p10');
    expect(normalizeOriginalityMemory(JSON.parse(JSON.stringify(m)))).toEqual(m);
    expect(normalizeOriginalityMemory('junk')).toBeNull();
    expect(normalizeOriginalityMemory({ campaigns: [{ id: 'x', names: [3, 'A'] }, { nope: 1 }] })?.campaigns[0].names).toEqual(['A']);
  });
});

describe('the redesign loop', () => {
  it('makes another version with a different seed stream until one is clear', () => {
    const seeds: string[] = [];
    const r = redesign(
      (a) => {
        seeds.push(seedFor('k7', a));
        return a < 2 ? KNOWN[a] : 'Vell Crossing';
      },
      (name) => resultOf(checkName(name)),
    );
    expect(r).toMatchObject({ value: 'Vell Crossing', attempts: 3, review: false });
    expect(r.result.ok).toBe(true);
    expect(new Set(seeds).size).toBe(3);
  });

  it('stops after the most attempts and asks a person to look, never calling it clear', () => {
    let calls = 0;
    const r = redesign(
      () => {
        calls++;
        return KNOWN[2];
      },
      (name) => resultOf(checkName(name)),
      4,
    );
    expect(calls).toBe(4);
    expect(r.review).toBe(true);
    expect(r.result.ok).toBe(false);
    expect(r.result.findings.at(-1)?.area).toBe('review');
    expect(summaryOf(r.result)).toMatch(/2 things to look at/);
  });

  it('never claims legal clearance', () => {
    expect(ORIGINALITY_NOTE).toMatch(/not a legal clearance/);
    expect(summaryOf(resultOf([]))).not.toMatch(/copyright|cleared|legal/i);
  });

  it('skeletons treat a changed vowel or a k for a c as the same', () => {
    expect(skeleton('Kandel')).toBe(skeleton('candel'));
    expect(skeleton('herman')).not.toBe(skeleton('hermione'));
  });
});
