import { describe, expect, it } from 'vitest';
import { BUILTIN_TEXTURES } from '../assets/builtin';
import { CONDITIONS, STRUCTURES, inGroup, kindsOf, nameWords, textureSentence } from './textureFilters';

const of = (category: string) => BUILTIN_TEXTURES.filter((t) => t.category === category);

describe('texture filters', () => {
  it('use only words the built-in textures really have, in their names or tags', () => {
    const real = new Set(BUILTIN_TEXTURES.flatMap((t) => [...nameWords(t.name), ...(t.tags ?? [])]));
    for (const g of [...CONDITIONS, ...STRUCTURES.floor, ...STRUCTURES.ceiling]) for (const w of g.words) expect(real.has(w), `${g.id}: ${w}`).toBe(true);
  });

  it('every condition finds floors and ceilings, and every kind finds textures of its own tab', () => {
    for (const g of CONDITIONS) {
      expect(
        of('floor').some((t) => inGroup(t, g)),
        `floor ${g.id}`,
      ).toBe(true);
      expect(
        of('ceiling').some((t) => inGroup(t, g)),
        `ceiling ${g.id}`,
      ).toBe(true);
    }
    for (const cat of ['floor', 'ceiling'] as const)
      for (const g of STRUCTURES[cat])
        expect(
          of(cat).some((t) => kindsOf(t, cat).has(g.id)),
          `${cat} ${g.id}`,
        ).toBe(true);
  });

  it('a kind comes from what the name says, and only then from the first tag that names one', () => {
    // Marble with a diamond pattern is stone, not metal ("diamond" plate).
    expect([...kindsOf({ name: 'Cathedral Marble Lozenges', tags: ['marble', 'diamond', 'checker'] }, 'floor')]).toEqual(['stone']);
    // Flagstones strewn with straw are stone, not a mat.
    expect([...kindsOf({ name: 'Dungeon Floor', tags: ['dungeon', 'wet', 'flagstones', 'straw'] }, 'floor')]).toEqual(['stone']);
    // Epoxy is a resin floor, not organic.
    expect([...kindsOf({ name: 'Epoxy Resin Floor', tags: ['epoxy', 'resin'] }, 'floor')]).toEqual(['concrete']);
    // Wet carpet is carpet, not a liquid.
    expect([...kindsOf({ name: 'Moldy Wet Carpet', tags: ['carpet', 'water'] }, 'floor')]).toEqual(['soft']);
    expect([...kindsOf({ name: 'Alien Soil', tags: [] }, 'floor')].sort()).toEqual(['ground', 'organic']);
    expect(kindsOf({ name: 'Mystery', tags: ['strange'] }, 'floor').size).toBe(0);
    // Glass panels in a steel frame are glass; a gold mosaic is tiles, not plaster.
    expect([...kindsOf({ name: 'Glass Floor Panels', tags: ['glass', 'transparent', 'floor', 'panels', 'steel', 'frame'] }, 'floor')]).toEqual(['glass']);
    expect([...kindsOf({ name: 'Gold Mosaic Ceiling', tags: ['ceiling', 'mosaic', 'gold', 'ornate'] }, 'ceiling')]).toEqual(['panels']);
  });

  it('a condition word counts in the name or the tags; a hairline crack or a perforated panel is not damage', () => {
    const damaged = CONDITIONS.find((g) => g.id === 'damaged')!;
    expect(inGroup({ name: 'Cracked Concrete Ceiling', tags: ['concrete', 'crack'] }, damaged)).toBe(true);
    expect(inGroup({ name: 'Concrete Floor', tags: ['concrete', 'crack', 'stain'] }, damaged)).toBe(false);
    expect(inGroup({ name: 'Perforated Steel Panels', tags: ['metal', 'perforated', 'holes'] }, damaged)).toBe(false);
    expect(inGroup({}, damaged)).toBe(false);
  });

  it('says what a texture looks like in one short sentence from its name and tags', () => {
    expect(
      textureSentence({
        name: 'Polished Concrete',
        tags: ['concrete', 'polished', 'smooth', 'glossy', 'sealed', 'ground', 'grey', 'showroom', 'warehouse', 'clean', 'new'],
      }),
    ).toBe('Grey polished concrete, smooth, glossy and sealed. For showrooms and warehouses.');
    expect(textureSentence({ name: 'Concrete Floor', tags: ['concrete', 'grey', 'crack', 'stain'] })).toBe('Grey concrete floor, cracked and stained.');
    // Nothing the name does not already say: no sentence.
    expect(textureSentence({ name: 'Metal Grating', tags: ['grate', 'metal', 'mesh'] })).toBe('');
    expect(textureSentence({})).toBe('');
    for (const t of BUILTIN_TEXTURES) {
      const s = textureSentence(t);
      if (!s) continue;
      expect(s, t.id).toMatch(/^[A-Z].*\.$/);
      expect(s, t.id).not.toMatch(/[·\n]|\b(\w+),? \1\b/);
      expect(s.length, t.id).toBeLessThan(160);
    }
  });
});
