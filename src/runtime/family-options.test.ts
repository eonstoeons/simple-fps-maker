/**
 * FAM (owner, 2026-12-11): two family-friendly player options, both off by default. Disable Gore: blood shows as a puff,
 * falling blood as water (only the look). Paintball Mode: paint colours. Both kept with the other options (sfm.play.access).
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { GORE_SHOWN, PAINTS, ballOf, shownKind } from './effects';

describe('Disable Gore: what an effect shows as', () => {
  it('off: every effect as it is', () => {
    for (const k of ['blood', 'ichor', 'bleed', 'oil', 'sparks', 'puff', 'boom', 'paintb', 'paintg']) expect(shownKind(k, false)).toBe(k);
  });
  it('on: blood and ichor show as a puff, falling blood as water; oil, sparks, smoke, blasts and paint as they are', () => {
    expect(shownKind('blood', true)).toBe('puff');
    expect(shownKind('ichor', true)).toBe('puff');
    expect(shownKind('bleed', true)).toBe('drip');
    for (const k of ['oil', 'sparks', 'dust', 'smoke', 'boom', 'blast', 'zap', 'splinter', 'paintb', 'paintg', 'pballb', 'pballg'])
      expect(shownKind(k, true), k).toBe(k);
    expect(Object.keys(GORE_SHOWN).sort()).toEqual(['bleed', 'blood', 'ichor']);
  });
  it('Paintball Mode: blue and green, each with its ball', () => {
    expect([...PAINTS]).toEqual(['paintb', 'paintg']);
    expect(PAINTS.map(ballOf)).toEqual(['pballb', 'pballg']);
  });
});

describe('the options are kept with the others', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
  });
  const storage = (init: Record<string, string>) => {
    const m = new Map(Object.entries(init));
    return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k), m };
  };
  const load = async (init: Record<string, string>) => {
    const ls = storage(init);
    vi.stubGlobal('localStorage', ls);
    vi.resetModules();
    return { ls, mod: await import('../player/prefs') };
  };

  it('a new player: both off', async () => {
    const { mod } = await load({});
    expect(mod.prefs().noGore).toBe(false);
    expect(mod.prefs().paintball).toBe(false);
  });

  it('options saved before these existed: both off, the others as they were', async () => {
    const { mod } = await load({ 'sfm.play.access': JSON.stringify({ mouse: 180, calm: true, invertY: true }) });
    expect(mod.prefs()).toMatchObject({ mouse: 180, calm: true, invertY: true, noGore: false, paintball: false });
  });

  it('turned on: kept, the other options untouched; read back on the next start', async () => {
    const { ls, mod } = await load({ 'sfm.play.access': JSON.stringify({ mouse: 180 }), 'sfm.play.bob': 'off' });
    mod.setPrefs({ noGore: true });
    mod.setPrefs({ paintball: true });
    expect(JSON.parse(ls.m.get('sfm.play.access')!)).toMatchObject({ mouse: 180, noGore: true, paintball: true });
    expect(ls.m.get('sfm.play.bob')).toBe('off');
    const again = await load(Object.fromEntries(ls.m));
    expect(again.mod.prefs()).toMatchObject({ mouse: 180, noGore: true, paintball: true, bob: false });
  });

  it('a damaged entry: both off, nothing breaks', async () => {
    const { mod } = await load({ 'sfm.play.access': '{not json' });
    expect(mod.prefs()).toMatchObject({ noGore: false, paintball: false, mouse: 100 });
  });
});
