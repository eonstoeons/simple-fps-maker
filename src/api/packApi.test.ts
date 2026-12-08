import { describe, expect, it } from 'vitest';
import { checkArgs } from './help';
import { packOptionsOf } from './packApi';

describe('sfm.generatePack options', () => {
  it('takes the short forms: name, horde { count }, arena { count, team }', () => {
    const { options, addAnyway } = packOptionsOf({
      name: 'Dead Harbour',
      horde: { count: 3, waves: 5 },
      arena: { count: 2, team: true },
      campaign: { count: 4 },
    });
    expect(options).toMatchObject({
      title: 'Dead Harbour',
      horde: 3,
      hordeWaves: 5,
      deathmatch: 2,
      team: 2,
      campaign: { count: 4, enabled: true, layout: 'straightforward' },
    });
    expect(addAnyway).toBe(false);
    expect(packOptionsOf({ arena: { count: 3, team: 1 } }).options).toMatchObject({ deathmatch: 3, team: 1 });
    expect(packOptionsOf({ campaign: false }).options.campaign?.enabled).toBe(false);
  });

  it('refuses wrong options with a plain reason', () => {
    expect(() => packOptionsOf({ theme: 'zombi' })).toThrow(/theme must be one of .*Did you mean 'zombie'/);
    expect(() => packOptionsOf({ horde: 11 })).toThrow(/horde must be a whole number from 0 to 10/);
    expect(() => packOptionsOf({ campaign: { count: 0 } })).toThrow(/campaign.count must be a whole number from 1 to 30/);
    expect(() => packOptionsOf({ campaign: { maps: 3 } })).toThrow(/campaign has no option "maps"/);
    expect(() => packOptionsOf({ themeMode: 'mixed' })).toThrow(/themeMode must be one of one, matching, random/);
    expect(() => checkArgs('generatePack', [{ hordes: 2 }])).toThrow(/has no option "hordes"/);
  });
});
