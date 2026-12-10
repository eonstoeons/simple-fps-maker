import { describe, expect, it } from 'vitest';
import { planOf, readAssetRequest, refineReading } from './read';
import { defaultSettings, THEMES } from './settings';
import { ALL_ITEMS, CATEGORIES, builtInRoute, customCategories, itemById, searchItems } from './taxonomy';

const OWNER_EXAMPLE =
  'Create a complete abandoned underground military research facility asset collection with a 1990s retro horror FPS aesthetic. Include damaged concrete walls, industrial flooring, rusted machinery, security doors, laboratory equipment, biological contamination, weapons, ammunition, medical supplies, enemies, warning signs and environmental decorations.';

const ids = (r: ReturnType<typeof readAssetRequest>) => r.picks.map((p) => p.item.id);

describe('the category library', () => {
  it('has categories A to P (and X, the general fallback), every item with a route and unique ids', () => {
    // X (owner, 2026-12-10): "Anything else", the one general item a reading falls back to.
    expect(CATEGORIES.map((c) => c.letter).join('')).toBe('ABCDEFGHIJKLMNOPX');
    expect(CATEGORIES.at(-1)!.items.map((i) => i.id)).toEqual(['X/general']);
    expect(new Set(ALL_ITEMS.map((i) => i.id)).size).toBe(ALL_ITEMS.length);
    for (const i of ALL_ITEMS) {
      expect(i.routes.length, i.id).toBeGreaterThan(0);
      expect(i.routes, i.id).toContain('provider');
      if (i.output === 'texture') expect(i.surface, i.id).toBeDefined();
    }
    expect(ALL_ITEMS.length).toBeGreaterThan(300);
  });
  it('search finds items by name, keyword and category', () => {
    expect(searchItems('security door')[0].id).toBe('H/security');
    expect(searchItems('rust').some((i) => i.id === 'I/rust')).toBe(true);
    expect(searchItems('crosshair')[0].id).toBe('L/crosshair');
    expect(searchItems('zzzz')).toEqual([]);
  });
  it('says honestly which items a built-in generator can make', () => {
    expect(builtInRoute(itemById('I/concrete')!)).toBe('material');
    expect(builtInRoute(itemById('K/fire')!)).toBe('effect');
    // Characters are drawn by the built-in character drawer since 2026-12-10 (owner: generate a man, an NPC, an enemy…);
    // portraits and first-person hands are not characters from every side, so they still are not.
    expect(builtInRoute(itemById('A/zombie')!)).toBe('character');
    expect(builtInRoute(itemById('A/npc')!)).toBe('character');
    expect(builtInRoute(itemById('A/portrait')!)).not.toBe('character');
    expect(builtInRoute(itemById('A/hands')!)).toBeNull();
    expect(builtInRoute(itemById('C/shotgun')!)).toBeNull();
  });
  it("every themed pack's items exist", () => {
    for (const t of THEMES) for (const p of t.picks) expect(itemById(p.item), `${t.id}: ${p.item}`).toBeDefined();
  });
  it('custom categories (Q) are kept, malformed ones left out', () => {
    const c = customCategories([{ name: 'Cyber', items: [{ name: 'Neon sign', output: 'sprite', routes: ['sign'] }, { name: '' }, { name: 'Neon sign' }] }, { bad: 1 }, 'x']);
    expect(c).toHaveLength(1);
    expect(c[0].items.map((i) => i.id)).toEqual(['Q1/neon-sign', 'Q1/neon-sign-2']);
    expect(c[0].items[0].routes).toEqual(['sign', 'provider']);
    expect(searchItems('neon', c).some((i) => i.id === 'Q1/neon-sign')).toBe(true);
  });
});

describe('reading a description', () => {
  it("the owner's example: a themed pack in the 1990s style, with every asset named", () => {
    const r = readAssetRequest(OWNER_EXAMPLE);
    expect(r.mode).toBe('pack');
    expect(r.theme?.id).toBe('military-base');
    expect(r.settings.era).toBe('1990s');
    expect(r.settings.condition).toBe('damaged');
    expect(r.settings.overlays).toEqual(expect.arrayContaining(['rust', 'slime']));
    const got = ids(r);
    for (const want of ['E/concrete', 'H/security', 'F/lab-equipment', 'D/ammo-box', 'D/medkit', 'G/warning']) expect(got, want).toContain(want);
    expect(got.some((i) => i.startsWith('F/machine') || i === 'N/industrial')).toBe(true); // rusted machinery
    expect(got.some((i) => i.startsWith('A/'))).toBe(true); // enemies
    expect(got.some((i) => i.startsWith('C/'))).toBe(true); // weapons
    expect(got.some((i) => i.startsWith('G/') && i !== 'G/warning')).toBe(true); // decorations
    expect(r.picks.find((p) => p.item.id === 'E/concrete')!.words).toMatch(/concrete walls/);
    expect(r.subject).toMatch(/military research facility/);
    expect(r.picks.find((p) => p.item.id === 'E/industrial')!.item.surface).toBe('floor'); // industrial flooring
  });
  it('numbers per category spread over the right items (mode 2)', () => {
    const r = readAssetRequest('12 environmental objects, 8 wall textures, 6 floor textures, 4 doors, 5 weapon pickups and 3 enemy variations');
    expect(r.mode).toBe('batch');
    const total = (f: (id: string) => boolean) => r.picks.filter((p) => f(p.item.id)).reduce((n, p) => n + p.count, 0);
    expect(total((i) => i.startsWith('F/'))).toBe(12);
    // (Doors are door textures on walls: counted apart.)
    const on = (w: string) => r.picks.filter((p) => p.item.output === 'texture' && p.item.category !== 'H' && (p.surface ?? p.item.surface) === w).reduce((n, p) => n + p.count, 0);
    expect(on('wall')).toBe(8);
    expect(on('floor')).toBe(6);
    expect(total((i) => i.startsWith('H/'))).toBe(4);
    expect(total((i) => i === 'D/weapon-pickup')).toBe(5);
    expect(total((i) => i.startsWith('A/'))).toBe(3);
  });
  it('one asset (mode 1), with its look', () => {
    const r = readAssetRequest('A rusted industrial security door, 128px, 16-bit, 4 variations');
    expect(r.mode).toBe('single');
    expect(ids(r)).toEqual(['H/security']);
    expect(r.settings).toMatchObject({ size: 128, era: '16-bit', variations: 4 });
    expect(r.settings.overlays).toContain('rust');
  });
  it('"no blood" keeps blood out of the look and the assets, and goes to the negative prompt', () => {
    const r = readAssetRequest('abandoned hospital asset pack, no blood');
    expect(r.theme?.id).toBe('hospital');
    expect(ids(r)).not.toContain('G/blood');
    expect(r.settings.negative).toMatch(/blood/);
    expect(r.settings.overlays ?? []).not.toContain('blood');
  });
  it('a description with no asset says what to do', () => {
    const r = readAssetRequest('hello there');
    expect(r.picks).toEqual([]);
    expect(r.notes.join(' ')).toMatch(/No asset named/);
  });

  // Owner, 2026-12-10: plain words like "a man" left the Generate button disabled. Every one of these is a request.
  it('everyday words for people, creatures, objects and effects are understood', () => {
    const want: Record<string, string> = {
      man: 'A/npc',
      'a man': 'A/npc',
      woman: 'A/npc',
      'a woman': 'A/npc',
      person: 'A/npc',
      NPC: 'A/npc',
      'a friendly villager': 'A/npc',
      'player character': 'A/player',
      'the hero': 'A/player',
      soldier: 'A/soldier',
      zombie: 'A/zombie',
      monster: 'A/mutant',
      alien: 'A/alien',
      'a shopkeeper': 'A/merchant',
      'a companion': 'A/companion',
      'a wizard': 'A/fantasy',
      'a giant spider': 'A/animal',
      chair: 'F/chair',
      desk: 'F/desk',
      door: 'H/door',
      shotgun: 'C/shotgun',
      explosion: 'K/explosion',
      'medical cabinet': 'F/cabinet',
      'abandoned hospital corridor': 'E/corridor',
    };
    for (const [words, id] of Object.entries(want)) expect(ids(readAssetRequest(words)), words).toContain(id);
    expect(ids(readAssetRequest('weapon')).every((id) => id.startsWith('C/')), 'weapon').toBe(true);
    expect(ids(readAssetRequest('weapon')).length).toBeGreaterThan(0);
  });

  it('a detailed description keeps its main asset and its details', () => {
    const r = readAssetRequest('an armored alien soldier carrying a shotgun');
    expect(ids(r)).toContain('A/soldier');
    const p = r.picks.find((x) => x.item.id === 'A/soldier')!;
    expect(p.words).toMatch(/armored/);
    expect(p.words).toMatch(/shotgun/);
  });

  it('words that name nothing in the categories are a general request, words kept', () => {
    for (const words of ['a hovercar', 'a giant snail', 'retro jukebox', 'a sentient teapot']) {
      const r = readAssetRequest(words);
      expect(ids(r), words).toEqual(['X/general']);
      expect(r.picks[0].words, words).toContain(words.replace(/^an? /, ''));
      expect(r.notes.join(' ')).toMatch(/general request/);
    }
    // The general item is only a fallback: its own words never pick it over a real one.
    expect(ids(readAssetRequest('describe a rusty barrel'))).not.toContain('X/general');
    expect(itemById('X/general')?.routes).toContain('provider');
  });
});

describe('follow-ups change the plan instead of starting over', () => {
  const base = readAssetRequest('8 rusty barrels and 4 concrete wall textures, 64 px');
  it('"make them darker", then "much darker"', () => {
    const a = refineReading(base, 'make them darker');
    expect(a.settings.brightness).toBe(-0.25);
    expect(a.changes).toEqual(['Darker']);
    expect(ids(a)).toEqual(ids(base));
    const b = refineReading(a, 'much darker');
    expect(b.settings.brightness).toBe(-0.75);
  });
  it('more rust, cleaner, bigger, tint', () => {
    const a = refineReading(base, 'cleaner and less rusty');
    expect(a.settings.overlays).not.toContain('rust');
    expect(a.settings.condition).toBe('new');
    expect(refineReading(base, 'bigger').settings.size).toBe(128);
    expect(refineReading(base, 'make them greener').settings.tint).toBe('#3f8a3a');
    expect(refineReading(base, 'more blood').settings.overlays).toContain('blood');
  });
  it('add, remove and only', () => {
    const a = refineReading(base, 'add 3 more barrels and add security cameras');
    expect(a.picks.find((p) => p.item.id === 'F/barrel')!.count).toBe(11);
    expect(ids(a)).toContain('H/camera');
    const b = refineReading(a, 'remove the barrels');
    expect(ids(b)).not.toContain('F/barrel');
    const c = refineReading(a, 'only textures');
    expect(c.picks.every((p) => p.item.output === 'texture')).toBe(true);
  });
  it('absolute words in a follow-up ("16-bit", "glowing") and a new theme', () => {
    const a = refineReading(base, '16-bit and glowing');
    expect(a.settings.era).toBe('16-bit');
    expect(a.settings.lighting).toBe('emissive');
    const b = refineReading(base, 'same but for a haunted mansion instead');
    expect(b.theme?.id).toBe('mansion');
  });
  it('a follow-up with nothing to change says so', () => {
    expect(refineReading(base, 'hmm').notes.join(' ')).toMatch(/did not find anything to change/);
  });
});

describe('the plan', () => {
  it('the window\'s own choices win, the theme fills in, unticked lines are left out', () => {
    const r = readAssetRequest('complete haunted mansion pack in 8-bit');
    const touched = new Set(['era']);
    const { settings, assets, kept } = planOf(r, { ...defaultSettings(), era: '32-bit' }, { touched, dropped: new Set(['item:G/cobweb', 'set:lighting']) });
    expect(settings.era).toBe('32-bit');
    expect(kept).toEqual(['era']);
    expect(settings.palette).toBe('dungeon'); // the theme's style guide
    expect(settings.lighting).toBe(defaultSettings().lighting); // unticked
    expect(assets.some((a) => a.item.id === 'G/cobweb')).toBe(false);
    expect(assets.filter((a) => a.item.id === 'I/wood').map((a) => a.name)).toEqual(['Wood 1', 'Wood 2', 'Wood 3']);
  });
});

describe('found in the browser test (asset-studio.spec.ts)', () => {
  it('"2 rusted metal floor textures" is rusted metal on a floor, not every floor', () => {
    const r = readAssetRequest('3 concrete wall textures and 2 rusted metal floor textures');
    const rust = r.picks.find((p) => p.item.id === 'I/rust')!;
    expect(rust.count).toBe(2);
    expect(rust.surface ?? rust.item.surface).toBe('floor');
    expect(r.picks.map((p) => p.item.id).sort()).toEqual(['E/concrete', 'I/rust']);
  });
  it('"a mutated laboratory creature" is a creature, not a laboratory wall', () => {
    expect(readAssetRequest('a mutated laboratory creature, 64 px').picks.map((p) => p.item.id)).toEqual(['A/mutant']);
  });
  it('AUD-14: everyday names of what the built-in drawers make are read as those items, not as a general request', () => {
    const read = (s: string) => readAssetRequest(s).picks.map((p) => p.item.id);
    const cases: [string, string][] = [
      ['a gem', 'D/collectible'], ['a spinning gem', 'D/collectible'], ['three rubies', 'D/collectible'], ['a crystal', 'D/collectible'],
      ['a gold bar', 'D/collectible'], ['an idol', 'D/quest'], ['a scroll', 'D/quest'], ['a battery', 'D/battery'],
      ['a bottle', 'D/consumable'], ['a potion', 'D/consumable'], ['a candle', 'O/light'], ['a chandelier', 'O/light'], ['an orb', 'D/powerup'],
      // "pack" and "kit" in an item's own name name that item, not a pack of assets
      ['a health pack', 'D/health'], ['3 health kits', 'D/health'], ['a first aid kit', 'D/medkit'], ['a medieval health pack', 'D/health'],
    ];
    for (const [words, id] of cases) {
      expect(read(words), words).toEqual([id]);
      expect(builtInRoute(itemById(id)!), id).not.toBeNull();
    }
    expect(readAssetRequest('a medieval health pack').mode).not.toBe('pack');
    // Unchanged: a texture is still a texture, and a themed pack still a pack.
    expect(read('crystal cave walls')).toEqual(['E/interior-wall']);
    expect(read('a diamond plate floor')).toEqual(['E/floor-tiles']);
    const pack = readAssetRequest('a complete sci-fi asset collection with health packs and keycards');
    expect(pack.mode).toBe('pack');
    expect(pack.picks.map((p) => p.item.id)).toEqual(expect.arrayContaining(['D/health', 'D/keycard', 'E/wall-panels']));
  });
});
