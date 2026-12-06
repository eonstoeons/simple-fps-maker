import { describe, expect, it } from 'vitest';
import { BUILTIN_DECORATIONS, BUILTIN_TEXTURES } from '../assets/builtin';
import { PLACEABLE } from '../project/things';
import { SYNONYMS, hasWord, haystack, libraryMatcher, matchesSearch, thingSearchItem, type SearchItem } from './search';

const THINGS = PLACEABLE.map(thingSearchItem);
const LIBRARY: (SearchItem & { id: string })[] = [...BUILTIN_TEXTURES, ...BUILTIN_DECORATIONS, ...THINGS];
const find = (q: string, items: readonly (SearchItem & { id: string })[] = LIBRARY) => items.filter((i) => matchesSearch(q, i)).map((i) => i.id);
const all = { q: '', show: '' };
const NO_FAVS = new Set<string>();

describe('library search', () => {
  it('matches every word on its own, in the name, tags or pack', () => {
    const crates = find('military crates', BUILTIN_DECORATIONS);
    expect(crates).toEqual(expect.arrayContaining(['deco_crate', 'deco_crates', 'deco_ammo_crates']));
    expect(crates).not.toContain('deco_barrel');
    // Order and capitals do not matter.
    expect(find('Crates MILITARY', BUILTIN_DECORATIONS).sort()).toEqual([...crates].sort());
    expect(find('hospital door', BUILTIN_TEXTURES)).toEqual(expect.arrayContaining(['door_hospital', 'door_hospital_old']));
  });

  it('ignores a plural "s" both ways', () => {
    expect(find('crates', BUILTIN_DECORATIONS)).toContain('deco_crate');
    expect(find('crate', BUILTIN_DECORATIONS)).toContain('deco_crates');
    expect(find('boxes', BUILTIN_DECORATIONS)).toContain('deco_crate');
    expect(find('lamps', BUILTIN_DECORATIONS)).toContain('deco_lamp');
  });

  it('finds short words only at the start of a word', () => {
    expect(find('ice', BUILTIN_DECORATIONS)).not.toContain('deco_chair');
    expect(find('ice', BUILTIN_TEXTURES)).toContain('floor_ice');
    expect(find('bon', BUILTIN_DECORATIONS)).toEqual(['deco_bones']);
    // Longer words are found inside words too.
    expect(find('light', BUILTIN_DECORATIONS)).toContain('deco_searchlight');
  });

  it('knows dark textures by their colour', () => {
    const dark = find('dark industrial', BUILTIN_TEXTURES);
    expect(dark.length).toBeGreaterThan(2);
    for (const id of dark) expect(BUILTIN_TEXTURES.find((t) => t.id === id)!.packs).toContain('industrial');
    expect(dark).toContain('wall_riveted');
    expect(find('dark', BUILTIN_TEXTURES)).not.toContain('floor_snow');
  });

  it('finds other words for some words', () => {
    expect(find('keycard', THINGS)).toEqual(['key_red', 'key_blue', 'key_yellow']);
    expect(find('spider', THINGS)).toEqual(['enemy_skitter']);
    expect(find('monster', THINGS).length).toBe(THINGS.filter((t) => t.id.startsWith('enemy_')).length);
    expect(find('gun', BUILTIN_DECORATIONS)).toContain('deco_weapon_rack');
    expect(find('medieval')).toEqual(expect.arrayContaining(['wall_stone', 'deco_candelabra', 'deco_brazier']));
    expect(find('red keycard', THINGS)).toEqual(['key_red']);
  });

  it('only sends synonyms to words the library really has', () => {
    const hays = LIBRARY.map((i) => haystack(i));
    for (const [word, others] of Object.entries(SYNONYMS))
      for (const o of others)
        expect(
          hays.some((h) => hasWord(h, o)),
          `${word} → ${o}`,
        ).toBe(true);
  });

  it('finds weapons by kind and ammunition', () => {
    expect(find('crossbow', THINGS)).toHaveLength(8);
    expect(find('bolts', THINGS)).toEqual(expect.arrayContaining(['weapon_crossbow', 'ammo_bolts']));
    expect(find('melee', THINGS).sort()).toEqual(['weapon_axe', 'weapon_knife']);
  });

  it('shows the closest matches when nothing has every word', () => {
    const doors = BUILTIN_TEXTURES.filter((t) => t.category === 'door');
    expect(find('rusty hospital door', doors)).toEqual([]);
    const m = libraryMatcher({ ...all, q: 'rusty hospital door' }, NO_FAVS, [], doors);
    expect(m.close).toBe(true);
    const shown = doors.filter(m.test).map((t) => t.id);
    expect(shown).toEqual(expect.arrayContaining(['door_cell', 'door_hospital', 'door_hospital_old']));
    expect(shown).not.toContain('door_scifi');
    // One word: no guessing.
    const one = libraryMatcher({ ...all, q: 'zzzz' }, NO_FAVS, [], doors);
    expect(one.close).toBe(false);
    expect(doors.filter(one.test)).toEqual([]);
    // A full match: no "closest".
    const exact = libraryMatcher({ ...all, q: 'hospital door' }, NO_FAVS, [], doors);
    expect(exact.close).toBe(false);
  });

  it('keeps the pack and favourites choices while searching', () => {
    const m = libraryMatcher({ q: 'crates', show: '', pack: 'scifi' }, NO_FAVS, [], BUILTIN_DECORATIONS);
    expect(BUILTIN_DECORATIONS.filter(m.test).map((d) => d.id)).toEqual(['deco_cargo_container']);
    const favs = libraryMatcher({ q: 'crate', show: '*' }, new Set(['deco_crates']), [], BUILTIN_DECORATIONS);
    expect(BUILTIN_DECORATIONS.filter(favs.test).map((d) => d.id)).toEqual(['deco_crates']);
  });
});
