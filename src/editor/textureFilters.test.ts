import { describe, expect, it } from 'vitest';
import { BUILTIN_TEXTURES } from '../assets/builtin';
import { CONDITIONS, STRUCTURES, inGroup, textureBlurb } from './textureFilters';

const of = (category: string) => BUILTIN_TEXTURES.filter((t) => t.category === category);

describe('texture filters', () => {
  it('use only tags the built-in floor and ceiling textures really have', () => {
    const real = new Set([...of('floor'), ...of('ceiling')].flatMap((t) => t.tags ?? []));
    for (const g of [...CONDITIONS, ...STRUCTURES.floor, ...STRUCTURES.ceiling]) for (const tag of g.tags) expect(real.has(tag), `${g.id}: ${tag}`).toBe(true);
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
          of(cat).some((t) => inGroup(t, g)),
          `${cat} ${g.id}`,
        ).toBe(true);
  });

  it('a blood-stained floor is bloody, and a polished one clean', () => {
    const bloody = CONDITIONS.find((g) => g.id === 'bloody')!;
    const clean = CONDITIONS.find((g) => g.id === 'clean')!;
    expect(
      of('floor')
        .filter((t) => inGroup(t, bloody))
        .every((t) => t.tags!.some((x) => bloody.tags.includes(x))),
    ).toBe(true);
    expect(inGroup({ tags: ['polished', 'marble'] }, clean)).toBe(true);
    expect(inGroup({ tags: ['marble'] }, clean)).toBe(false);
    expect(inGroup({}, clean)).toBe(false);
  });

  it('describes a texture in one line from its own tags and theme packs', () => {
    expect(textureBlurb({ tags: ['concrete', 'grey', 'crack', 'stain'], packs: ['industrial', 'urban'] })).toBe(
      'concrete, grey, crack, stain · Industrial, Urban',
    );
    expect(textureBlurb({ tags: ['ceiling', 'panels'] })).toBe('panels');
    expect(textureBlurb({})).toBe('');
    for (const t of [...of('floor'), ...of('ceiling')]) expect(textureBlurb(t)).not.toMatch(/\n/);
  });
});
