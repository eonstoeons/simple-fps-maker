import { describe, expect, it } from 'vitest';
import { characterVoice, pickVoice, voiceKind, voiceLabel, voiceSpec, voiceTypeOf, type DeviceVoice } from './voices';
import { planCampaign } from './campaigngen/bible';
import { buildCampaign, narratorOf } from './campaigngen/build';
import { STUB_STORY } from './campaigngen/storyEntry';
import { createProject } from './defaults';
import { parseProjectJson, serializeProject } from './normalize';

// What real devices list (names as Windows/Edge, macOS and Chrome give them).
const WINDOWS: DeviceVoice[] = [
  { name: 'Microsoft David - English (United States)', lang: 'en-US', default: true },
  { name: 'Microsoft Mark - English (United States)', lang: 'en-US' },
  { name: 'Microsoft Zira - English (United States)', lang: 'en-US' },
  { name: 'Microsoft Hazel - English (United Kingdom)', lang: 'en-GB' },
  { name: 'Microsoft Aria Online (Natural) - English (United States)', lang: 'en-US' },
  { name: 'Microsoft Hortense - French (France)', lang: 'fr-FR' },
];
const CHROME: DeviceVoice[] = [
  { name: 'Google US English', lang: 'en-US' },
  { name: 'Google UK English Female', lang: 'en-GB' },
  { name: 'Google UK English Male', lang: 'en-GB' },
  { name: 'Google Deutsch', lang: 'de-DE' },
];
const MAC: DeviceVoice[] = [
  { name: 'Samantha', lang: 'en-US', default: true },
  { name: 'Daniel', lang: 'en-GB' },
  { name: 'Karen', lang: 'en-AU' },
  { name: 'Fred', lang: 'en-US' },
];

describe('VOICE: voice types that work on any device', () => {
  it('reads and writes voice settings; old settings are not voice types', () => {
    expect(voiceTypeOf('@female')).toEqual({ kind: 'female', n: 0 });
    expect(voiceTypeOf('@male:3')).toEqual({ kind: 'male', n: 2 });
    expect(voiceTypeOf('')).toBeNull();
    expect(voiceTypeOf('Microsoft Zira - English (United States)')).toBeNull();
    expect(voiceSpec('female', 0)).toBe('@female');
    expect(voiceSpec('male', 1)).toBe('@male:2');
    expect(voiceLabel('@female:2')).toBe('Female voice 2 (any device)');
    expect(voiceLabel('')).toBe("The device's usual voice");
  });

  it('tells female and male voices apart by name on Windows, Chrome and macOS, and leaves unknown ones alone', () => {
    const kinds = (vs: DeviceVoice[]) => vs.map((v) => voiceKind(v));
    expect(kinds(WINDOWS)).toEqual(['male', 'male', 'female', 'female', 'female', 'female']);
    expect(kinds(CHROME)).toEqual(['female', 'female', 'male', null]);
    expect(kinds(MAC)).toEqual(['female', 'male', 'female', 'male']);
  });

  it('a female voice type picks the device female voices, English first, natural first, then by name; variants differ', () => {
    expect(pickVoice('@female', WINDOWS).voice?.name).toMatch(/Aria/);
    expect(pickVoice('@female:2', WINDOWS).voice?.name).toMatch(/Hazel/);
    expect(pickVoice('@female:3', WINDOWS).voice?.name).toMatch(/Zira/);
    expect(pickVoice('@male', WINDOWS).voice?.name).toMatch(/David/);
    expect(pickVoice('@male:2', WINDOWS).voice?.name).toMatch(/Mark/);
    // Fewer voices than variants: round again.
    expect(pickVoice('@male:3', WINDOWS).voice?.name).toMatch(/David/);
    expect(pickVoice('@female', MAC).voice?.name).toBe('Karen');
    expect(pickVoice('@male', CHROME).voice?.name).toBe('Google UK English Male');
    // Same setting, same device: same voice.
    expect(pickVoice('@female:2', [...WINDOWS].reverse()).voice?.name).toBe(pickVoice('@female:2', WINDOWS).voice?.name);
    expect(pickVoice('@female', WINDOWS).pitch).toBe(1);
  });

  it('old settings behave as before: a name is that voice, missing or empty is the usual voice', () => {
    expect(pickVoice('Microsoft Zira - English (United States)', WINDOWS).voice?.name).toMatch(/Zira/);
    expect(pickVoice('Some Voice Not Here', WINDOWS)).toEqual({ voice: null, pitch: 1 });
    expect(pickVoice('', WINDOWS)).toEqual({ voice: null, pitch: 1 });
  });

  it('a device with no voice of the kind it can recognise: the usual voice, pitched up for female and down for male', () => {
    const odd: DeviceVoice[] = [{ name: 'eSpeak English', lang: 'en', default: true }];
    expect(pickVoice('@female', odd)).toEqual({ voice: null, pitch: 1.25 });
    expect(pickVoice('@male', odd)).toEqual({ voice: null, pitch: 0.85 });
    expect(pickVoice('@female', [])).toEqual({ voice: null, pitch: 1.25 });
    // The usual voice is already female: no change.
    expect(pickVoice('@female', [{ name: 'Samantha', lang: 'fr-FR', default: true }])).toEqual({ voice: { name: 'Samantha', lang: 'fr-FR', default: true }, pitch: 1 });
  });

  it('a character keeps one voice; characters are spread over both kinds and the variants', () => {
    expect(characterVoice('kabc_c3')).toBe(characterVoice('kabc_c3'));
    const got = new Set(Array.from({ length: 60 }, (_, k) => characterVoice(`k1_c${k}`)));
    expect([...got].filter((s) => s.startsWith('@female')).length).toBeGreaterThanOrEqual(2);
    expect([...got].filter((s) => s.startsWith('@male')).length).toBeGreaterThanOrEqual(2);
  });
});

describe('VOICE: generated campaigns give people their voices and an optional narrator', () => {
  const build = (extra: object) => {
    const { bible } = planCampaign({ length: 2, genre: 'zombie', seed: 'VOICE2', mapSize: 'small', ...extra }, STUB_STORY);
    return { bible, r: buildCampaign(createProject('Voices'), bible, { story: STUB_STORY }) };
  };

  it('no narrator (the default): sequences are silent as before; people speak with their own voice type, the same in every mission', () => {
    const { bible, r } = build({});
    expect(narratorOf(bible)).toBeNull();
    for (const s of r.project.story.sequences) expect([s.speak, s.voice]).toEqual([false, '']);
    const speakers = r.project.story.speakers;
    expect(speakers.length).toBeGreaterThan(0);
    for (const sp of speakers) expect(voiceTypeOf(sp.voice)).not.toBeNull();
    // A person heard on the radio and met in person sounds the same.
    const byName = new Map<string, Set<string>>();
    for (const sp of speakers) {
      const n = sp.name.replace(/ \(.*\)$/, '');
      byName.set(n, (byName.get(n) ?? new Set()).add(sp.voice));
    }
    for (const v of byName.values()) expect(v.size).toBe(1);
  });

  it('a female narrator reads every intro, chapter card and ending in one voice; the maps are the same as without one', () => {
    const plain = build({});
    const { bible, r } = build({ narrator: 'female' });
    const n = narratorOf(bible)!;
    expect(voiceTypeOf(n)?.kind).toBe('female');
    expect(r.project.story.sequences.length).toBeGreaterThan(0);
    for (const s of r.project.story.sequences) expect([s.speak, s.voice]).toEqual([true, n]);
    // Narration changes how the story is read, not the campaign: same ids, same maps.
    expect(r.record.id).toBe(plain.r.record.id);
    const shape = (p: typeof r.project) => p.levels.map((l) => JSON.stringify(l.floors.map((f) => [f.cells, f.things.map((t) => [t.type, t.x, t.y])])));
    expect(shape(r.project)).toEqual(shape(plain.r.project));
    // Save and reopen keep the narrator and the voices.
    const back = parseProjectJson(serializeProject(r.project)).project;
    expect(back.story.sequences.map((s) => s.voice)).toEqual(r.project.story.sequences.map((s) => s.voice));
    expect(back.story.speakers.map((s) => s.voice)).toEqual(r.project.story.speakers.map((s) => s.voice));
    expect(back.campaignPlans?.[0].bible.settings.narrator).toBe('female');
  });

  it('auto narrates only story-rich campaigns; seeds pick different narrator voices', () => {
    expect(narratorOf(planCampaign({ length: 2, seed: 'A1', story: 0.2, narrator: 'auto' }, STUB_STORY).bible)).toBeNull();
    expect(narratorOf(planCampaign({ length: 2, seed: 'A1', story: 0.8, narrator: 'auto' }, STUB_STORY).bible)).not.toBeNull();
    const voices = new Set(['S1', 'S2', 'S3', 'S4', 'S5', 'S6', 'S7', 'S8'].map((seed) => narratorOf(planCampaign({ length: 2, seed, narrator: 'female' }, STUB_STORY).bible)));
    expect(voices.size).toBeGreaterThan(1);
  });
});
