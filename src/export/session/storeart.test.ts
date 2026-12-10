import { describe, expect, it } from 'vitest';
import { emptyPublishing } from '../../project/publishing';
import { fitPlan, fitWords, ITCH_ART, publishingChecks, STEAM_ART } from './storeart';

describe('store pictures (itch.io cover, Steam capsules)', () => {
  it('uses the sizes the stores ask for', () => {
    expect(ITCH_ART.map((t) => [t.w, t.h])).toEqual([[630, 500]]);
    expect(Object.fromEntries(STEAM_ART.map((t) => [t.id, [t.w, t.h]]))).toEqual({
      header: [920, 430],
      small: [462, 174],
      main: [1232, 706],
      vertical: [748, 896],
      library: [600, 900],
      hero: [3840, 1240],
      logo: [1280, 720],
    });
  });

  it('fits a small pixel-art picture whole, enlarged by whole steps, centred, with bars', () => {
    const p = fitPlan(64, 48, ITCH_ART[0]);
    expect(p).toMatchObject({ w: 630, h: 500, scale: 9, sharp: true, dw: 576, dh: 432, x: 27, y: 34, bars: 'all round' });
    const words = fitWords(ITCH_ART[0], { name: 'Title art', w: 64, h: 48 }, p);
    expect(words).toContain('enlarged 9× with sharp pixels');
    expect(words).toContain('black bars all round');
  });

  it('shrinks a big picture smoothly and never crops it', () => {
    const header = STEAM_ART.find((t) => t.id === 'header')!;
    const p = fitPlan(1920, 1080, header);
    expect(p.sharp).toBe(false);
    expect(p.dw).toBeLessThanOrEqual(920);
    expect(p.dh).toBeLessThanOrEqual(430);
    expect(p.bars).toBe('sides');
    expect(fitWords(header, { name: 'Shot', w: 1920, h: 1080 }, p)).toContain('shrunk to 40%');
  });

  it('a logo keeps its own shape on a clear background (no bars), within 1280 × 720', () => {
    const logo = STEAM_ART.find((t) => t.id === 'logo')!;
    const p = fitPlan(100, 20, logo);
    expect([p.w, p.h, p.bars]).toEqual([1200, 240, 'none']);
    expect(fitWords(logo, { name: 'Logo', w: 100, h: 20 }, p)).not.toContain('bars');
  });

  it('says what is missing for a store page, and invents nothing', () => {
    const none = publishingChecks(undefined, { title: 'Night Lab', description: '', store: 'steam', art: {} });
    expect(none.join(' ')).toContain('No description yet');
    expect(none.join(' ')).toContain('No cover picture chosen');
    expect(none.join(' ')).toContain('No screenshots chosen');
    expect(none.join(' ')).toContain('None are made up here');
    expect(none.join(' ')).toContain('No licence chosen');
    const p = emptyPublishing();
    p.store.short = 'Survive.';
    p.art.cover = 'c';
    p.art.logo = 'l';
    p.art.screenshots = ['s1', 's2'];
    p.license = 'All rights reserved';
    const some = publishingChecks(p, { title: 'Night Lab', description: '', store: 'steam', art: { c: { w: 640, h: 360 }, l: { w: 200, h: 60 }, s1: { w: 1920, h: 1080 }, s2: { w: 640, h: 360 } } });
    expect(some).toEqual(['A screenshot is 640 × 360: Steam asks for 1920 × 1080 or larger.']);
    expect(publishingChecks(p, { title: 'Night Lab', description: '', store: 'itch', art: { c: { w: 640, h: 360 } } })).toEqual([]);
  });
});
