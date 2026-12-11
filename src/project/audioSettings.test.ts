// The environmental audio settings in project files (owner's spatial audio spec, 2026-12-10, sections 13 and 15):
// old projects stay without them, files keep only what the creator changed, bad values are dropped or clamped.
import { describe, expect, it } from 'vitest';
import {
  AUDIO_DEFAULTS,
  audioOf,
  isTweakKey,
  normalizeAudioSettings,
  normalizeMapAcoustics,
  normalizeSoundTweak,
  withAudio,
  withSoundTweak,
} from './audioSettings';
import { createProject } from './defaults';
import { normalizeProject } from './normalize';

describe('audio settings', () => {
  it('an old project has none, and gets the automatic defaults', () => {
    const p = normalizeProject(JSON.parse(JSON.stringify(createProject('Old')))).project;
    expect(p.settings.audio).toBeUndefined();
    expect(p.levels[0].environment.acoustics).toBeUndefined();
    expect(audioOf(p.settings)).toEqual({ ...AUDIO_DEFAULTS, sounds: {} });
  });

  it('keeps what the creator set through a save and load', () => {
    const p = createProject('New');
    p.settings.audio = { environment: false, reverb: 150, quality: 'high', sounds: { 'cat:gunshot': { reverb: 40 }, pistol: { volume: 80, pitchVar: 5 } } };
    p.levels[0].environment.acoustics = { room: 'warehouse', decay: 150, materials: { wall_concrete: 'metal' } };
    const back = normalizeProject(JSON.parse(JSON.stringify(p))).project;
    expect(back.settings.audio).toEqual(p.settings.audio);
    expect(back.levels[0].environment.acoustics).toEqual(p.levels[0].environment.acoustics);
  });

  it('drops unknown or bad values and clamps numbers', () => {
    expect(normalizeAudioSettings({ environment: 'yes', reverb: 900, quality: 'ultra', bogus: 1 })).toEqual({ reverb: 200 });
    expect(normalizeAudioSettings({})).toBeUndefined();
    expect(normalizeAudioSettings('x')).toBeUndefined();
    expect(normalizeSoundTweak({ volume: -5, range: 500, spatial: false, nope: 3 })).toEqual({ volume: 0, range: 96, spatial: false });
    expect(normalizeAudioSettings({ sounds: { 'cat:nonsense': { volume: 50 }, 'BAD KEY': { volume: 50 }, ok: {} } })).toBeUndefined();
    expect(isTweakKey('cat:footstep')).toBe(true);
    expect(isTweakKey('step-metal')).toBe(true);
    expect(normalizeMapAcoustics({ room: 'castle', size: 100, decay: 10, materials: { a: 'metal', b: 'unobtainium' } })).toEqual({
      decay: 25,
      materials: { a: 'metal' },
    });
  });

  it('stores only changes: a setting back at its default is dropped', () => {
    const p = createProject('T');
    let s = withAudio(p.settings, { reverb: 150 });
    expect(s.audio).toEqual({ reverb: 150 });
    s = withAudio(s, { reverb: 100 });
    expect(s.audio).toBeUndefined();
    s = withSoundTweak(s, 'pistol', { volume: 70 });
    expect(s.audio).toEqual({ sounds: { pistol: { volume: 70 } } });
    s = withSoundTweak(s, 'pistol', null);
    expect(s.audio).toBeUndefined();
  });

  it('keeps a weapon sound tweak in the weapon settings', () => {
    const p = createProject('W');
    const w = Object.keys(p.settings.weapons)[0] as keyof typeof p.settings.weapons;
    (p.settings.weapons[w] as { sound?: unknown }).sound = { reverb: 50, junk: 1 };
    const back = normalizeProject(JSON.parse(JSON.stringify(p))).project;
    expect((back.settings.weapons[w] as { sound?: unknown }).sound).toEqual({ reverb: 50 });
  });
});
