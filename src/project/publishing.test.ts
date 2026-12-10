import { describe, expect, it } from 'vitest';
import { emptyPublishing, isEmptyPublishing, itchPart, itchProblem, normalizePublishing, steamId, steamProblem } from './publishing';

const pictures = new Set(['a1', 'a2', 'a3']);
const picture = (v: unknown) => (typeof v === 'string' && pictures.has(v) ? v : null);

describe('publishing details kept with a project', () => {
  it('nothing set reads as nothing (so it is never written)', () => {
    expect(normalizePublishing(undefined, picture)).toBeUndefined();
    expect(normalizePublishing({}, picture)).toBeUndefined();
    expect(normalizePublishing({ itch: { user: '', game: '' }, license: '  ' }, picture)).toBeUndefined();
    expect(isEmptyPublishing(emptyPublishing())).toBe(true);
  });

  it('reads back what was set, repaired: itch parts lower case, Steam ids digits only, links http(s) only, pictures that exist', () => {
    const p = normalizePublishing(
      {
        itch: { user: 'Eon Studio', game: 'Dark Halls!' },
        steam: {
          appId: '480',
          depots: { windows: '481', mac: 'abc', linux: ' 483 ' },
        },
        store: {
          subtitle: 'A retro shooter\nin the dark',
          short: 'Short.',
          description: 'Long words.',
          tags: ['FPS', 'Retro', 'FPS', ''],
          links: [
            { label: 'Site', url: 'https://example.com' },
            { label: 'Bad', url: 'javascript:alert(1)' },
          ],
        },
        art: {
          cover: 'a1',
          logo: 'missing',
          screenshots: ['a2', 'a2', 'zz', 'a3'],
          graphics: { 'header-capsule': 'a1', 'Bad Key': 'a2' },
        },
        license: 'All rights reserved',
      },
      picture,
    )!;
    expect(p.itch).toEqual({ user: 'eon-studio', game: 'dark-halls' });
    expect(p.steam).toEqual({
      appId: '480',
      depots: { windows: '481', mac: '', linux: '483' },
    });
    expect(p.store.subtitle).toBe('A retro shooter in the dark');
    expect(p.store.tags).toEqual(['FPS', 'Retro']);
    expect(p.store.links).toEqual([{ label: 'Site', url: 'https://example.com' }]);
    expect(p.art).toEqual({
      cover: 'a1',
      logo: null,
      screenshots: ['a2', 'a3'],
      graphics: { 'header-capsule': 'a1' },
    });
    expect(p.license).toBe('All rights reserved');
    // Read again: the same.
    expect(normalizePublishing(JSON.parse(JSON.stringify(p)), picture)).toEqual(p);
  });

  it('says plainly what is missing for itch.io and Steam, never inventing ids', () => {
    const p = emptyPublishing();
    expect(itchProblem(p)).toBe('');
    p.itch.user = 'me';
    expect(itchProblem(p)).toMatch(/game page name/);
    p.itch.game = 'game';
    expect(itchProblem(p)).toBe('');
    expect(steamProblem(p, ['windows', 'linux'])).toMatch(/App ID, the Windows depot ID and the Linux depot ID from/);
    p.steam.appId = '480';
    p.steam.depots.windows = '481';
    expect(steamProblem(p, ['windows'])).toBe('');
    expect(steamId('12a')).toBe('');
    expect(itchPart('  My Game  ')).toBe('my-game');
  });
});
