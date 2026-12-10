/**
 * Character Studio (owner, 2026-12-10): plain words to a character, templates, the built-in drawer's sheets in the
 * game's format, the same character from every side, drawing one animation again without touching the others, a new
 * skin tone changing only skin, hand edits kept, and stored settings read back safely.
 */
import { describe, expect, it } from 'vitest';
import { animationsOf, drawCharacter, framingOf, redrawKeepingEdits, sheetProblem, viewsOf } from './draw';
import { readCharacter, varySpec } from './read';
import { SPECIES } from './spec';
import { BASE_SPEC, normalizeSpec, templateById, TEMPLATES } from './templates';
import type { RGBAImage } from '../model3d/types';

const opaque = (img: RGBAImage) => {
  let n = 0;
  for (let i = 3; i < img.data.length; i += 4) if (img.data[i] > 0) n++;
  return n;
};
const alphaOf = (img: RGBAImage) => img.data.filter((_, i) => i % 4 === 3);
const diff = (a: RGBAImage, b: RGBAImage) => {
  let n = 0;
  for (let i = 0; i < a.data.length; i += 4)
    if (a.data[i] !== b.data[i] || a.data[i + 1] !== b.data[i + 1] || a.data[i + 2] !== b.data[i + 2] || a.data[i + 3] !== b.data[i + 3]) n++;
  return n;
};
const small = (id: string, over = {}) => ({
  ...templateById(id)!.spec,
  size: 48,
  ...over,
});

describe('reading plain words into a character', () => {
  const cases: [string, string, Partial<Record<string, unknown>>][] = [
    ['A man', 'npc', { presentation: 'masculine', species: 'human' }],
    ['A woman', 'npc-woman', { presentation: 'feminine' }],
    ['An NPC', 'npc', {}],
    ['A soldier', 'soldier', { held: 'rifle', head: 'helmet' }],
    ['A scientist', 'scientist', { top: 'labcoat' }],
    ['A nurse', 'nurse', { top: 'scrubs', presentation: 'feminine' }],
    ['A zombie', 'zombie', { species: 'zombie' }],
    ['A monster', 'mutant', { species: 'mutant' }],
    ['An alien', 'alien', { species: 'alien' }],
    ['A mutant', 'mutant', {}],
    ['a robot', 'robot', { species: 'robot' }],
    ['a giant spider', 'spider', { species: 'spider' }],
    ['a security guard', 'guard', { head: 'cap' }],
    ['the player character', 'player', { role: 'player' }],
    ['a knight', 'soldier', { held: 'sword' }],
  ];
  for (const [words, template, want] of cases)
    it(`"${words}" → ${template}`, () => {
      const r = readCharacter(words);
      expect(r.template.id).toBe(template);
      for (const [k, v] of Object.entries(want)) expect(r.spec[k as keyof typeof r.spec], k).toEqual(v);
      expect(r.understood.length).toBeGreaterThan(0);
    });

  it('a detailed description: every part it names', () => {
    const r = readCharacter('a tall old woman with dark skin and long grey hair, wearing a red jacket and jeans, holding a flashlight, a bit dirty');
    expect(r.spec.presentation).toBe('feminine');
    expect(r.spec.age).toBe('elder');
    expect(r.spec.height).toBeGreaterThan(1.1);
    expect(r.spec.skin).toBe('skin9');
    expect(r.spec.hair).toBe('long');
    expect(r.spec.hairColour).toBe('#8e8c88');
    expect(r.spec.top).toBe('jacket');
    expect(r.spec.topColour).toBe('#a8282a');
    expect(r.spec.bottom).toBe('jeans');
    expect(r.spec.held).toBe('flashlight');
    expect(r.spec.dirt).toBe(2);
    // "dark skin" is skin, never the hair; "grey hair" is the hair, never the skin.
    expect(r.fixed).toEqual(expect.arrayContaining(['skin', 'hairColour', 'top', 'held']));
  });

  it('a blood-covered zombie doctor; a fast zombie; glowing eyes; an Asset Studio item with no words it knows', () => {
    const z = readCharacter('a blood-covered zombie doctor');
    expect(z.template.id).toBe('infected-doctor');
    expect(z.spec.blood).toBe(3);
    expect(readCharacter('a fast zombie').template.id).toBe('fast-zombie');
    expect(readCharacter('a demon with glowing green eyes').spec.eyes).not.toBe(templateById('demon')!.spec.eyes);
    expect(readCharacter('something odd', 'A/boss').template.id).toBe('boss');
    expect(readCharacter('qwerty').template.id).toBe('npc');
  });

  it('variations change what the words left open, never what they chose', () => {
    const r = readCharacter('a man with red hair');
    const vs = [1, 2, 3, 4].map((v) => varySpec(r.spec, r.fixed, v));
    for (const v of vs) expect(v.hairColour).toBe(r.spec.hairColour);
    expect(new Set(vs.map((v) => `${v.skin}|${v.build}|${v.topColour}`)).size).toBeGreaterThan(1);
    expect(varySpec(r.spec, r.fixed, 0)).toBe(r.spec);
  });
});

describe('templates and stored settings', () => {
  it('every template is complete and reads back unchanged; species and skins all known', () => {
    for (const t of TEMPLATES) {
      expect(normalizeSpec(JSON.parse(JSON.stringify(t.spec))), t.id).toEqual(t.spec);
      expect(
        SPECIES.some((s) => s.id === t.spec.species),
        t.id,
      ).toBe(true);
    }
  });
  it('anything broken or missing is repaired, never thrown', () => {
    const s = normalizeSpec({
      template: 'zombie',
      height: 99,
      size: 7,
      skin: 'nope',
      extras: ['cape', 'bogus'],
      animations: ['walk', 'fly'],
      directions: 3,
      blood: 9,
    });
    expect(s.height).toBe(1.6);
    expect(s.size).toBe(32);
    expect(s.skin).toBe(templateById('zombie')!.spec.skin);
    expect(s.extras).toEqual(['cape']);
    expect(s.animations).toEqual(['walk']);
    expect(s.directions).toBe(templateById('zombie')!.spec.directions);
    expect(s.blood).toBe(3);
    expect(normalizeSpec(null)).toEqual(BASE_SPEC);
  });
});

describe('the built-in drawer', () => {
  it('a sheet in the game format: five views named as the game reads them, frames all the same size', () => {
    const sp = small('soldier');
    const art = drawCharacter(sp);
    const names = art.sheet.animations.map((a) => a.name);
    for (const base of ['idle', 'walk', 'attack', 'pain', 'death'])
      for (const v of ['', '-front-side', '-side', '-back-side', '-back']) expect(names, base + v).toContain(base + v);
    expect(art.sheet.frameW).toBe(48);
    expect(art.sheet.frameH).toBe(48);
    expect(art.warnings).toEqual([]);
    // The soldier fires its rifle: that is its attack; the swing is kept as "melee".
    expect(animationsOf(sp).find((a) => a.id === 'shoot')!.game).toBe('attack');
    expect(art.sheet.animations.find((a) => a.name === 'death')!.loop).toBe(false);
    expect(art.sheet.animations.find((a) => a.name === 'walk')!.loop).toBe(true);
  });

  it('the same character from every side: one framing for every view and frame, standing on the bottom row', () => {
    const sp = small('npc');
    const art = drawCharacter(sp);
    const views = viewsOf(8).map((v) => v.name);
    for (const v of views) {
      const f = art.frames.idle[v][0];
      expect(opaque(f), v).toBeGreaterThan(100);
      // Feet on the bottom rows in every view (the same ground line).
      let bottom = -1;
      for (let y = f.height - 1; y >= 0 && bottom < 0; y--) for (let x = 0; x < f.width; x++) if (f.data[(y * f.width + x) * 4 + 3] > 0) bottom = y;
      expect(bottom, v).toBeGreaterThanOrEqual(f.height - 3);
    }
    // Drawn twice: exactly the same.
    expect(diff(drawCharacter(sp).frames.walk.side[3], art.frames.walk.side[3])).toBe(0);
    // The framing covers every animation the body can make, so it does not change with the ones chosen.
    expect(framingOf({ ...sp, animations: ['idle'] })).toEqual(framingOf(sp));
  });

  it('4 directions are 3 views (the game mirrors the side); 1 direction is the front only', () => {
    expect(viewsOf(4).map((v) => v.name)).toEqual(['front', 'side', 'back']);
    const four = drawCharacter(small('zombie', { directions: 4, animations: ['idle', 'walk'] }));
    expect(four.sheet.animations.map((a) => a.name).sort()).toEqual(['idle', 'idle-back', 'idle-side', 'walk', 'walk-back', 'walk-side'].sort());
    const one = drawCharacter(small('zombie', { directions: 1, animations: ['idle', 'walk'] }));
    expect(one.sheet.animations.map((a) => a.name)).toEqual(['idle', 'walk']);
  });

  it('drawing one animation again keeps every other frame exactly; filling in only what is missing keeps what was there', () => {
    const sp = small('guard');
    const first = drawCharacter(sp);
    const keep = { image: first.image, meta: first.sheet };
    // Another seed changes the wear: only walk is drawn again, the rest copied.
    const again = drawCharacter({ ...sp, held: 'pistol' }, { only: ['walk'], keep });
    expect(diff(again.frames.idle.front[0], first.frames.idle.front[0])).toBe(0);
    expect(diff(again.frames.death.side[5], first.frames.death.side[5])).toBe(0);
    expect(diff(again.frames.walk.side[2], first.frames.walk.side[2])).toBeGreaterThan(0);
    // From 4 directions to 8: the 3 views made before are kept, the 2 new ones drawn.
    const four = drawCharacter({ ...sp, directions: 4 });
    const eight = drawCharacter({ ...sp, directions: 8, held: 'pistol' }, { missingOnly: true, keep: { image: four.image, meta: four.sheet } });
    expect(diff(eight.frames.idle.side[0], four.frames.idle.side[0])).toBe(0);
    expect(opaque(eight.frames.idle['front-side'][0])).toBeGreaterThan(100);
    expect(eight.notes[0]).toMatch(/kept as they were/);
  });

  it('a new skin tone changes only skin: the outline, clothes and every other pixel stay', () => {
    const light = drawCharacter(small('npc', { skin: 'skin1', animations: ['idle'] }));
    const deep = drawCharacter(small('npc', { skin: 'skin9', animations: ['idle'] }));
    for (const v of ['front', 'side', 'back']) {
      const a = light.frames.idle[v][0];
      const b = deep.frames.idle[v][0];
      expect(alphaOf(a)).toEqual(alphaOf(b));
      const changed = diff(a, b);
      // Face, neck, hands and forearms: some of the figure, never most of it.
      if (v !== 'back') expect(changed, v).toBeGreaterThan(4);
      expect(changed / opaque(a), v).toBeLessThan(0.3);
    }
  });

  it('drawn again with new settings, hand edits stay', () => {
    const a = drawCharacter(small('npc', { skin: 'skin2', animations: ['idle'] })).frames.idle.front[0];
    const b = drawCharacter(small('npc', { skin: 'skin8', animations: ['idle'] })).frames.idle.front[0];
    const edited = {
      width: a.width,
      height: a.height,
      data: new Uint8ClampedArray(a.data),
    };
    for (let x = 0; x < 6; x++) edited.data.set([0, 255, 0, 255], (2 * a.width + x) * 4);
    const r = redrawKeepingEdits(edited, a, b);
    expect(r.edited).toBe(6);
    for (let x = 0; x < 6; x++) expect([...r.image.data.subarray((2 * a.width + x) * 4, (2 * a.width + x) * 4 + 4)]).toEqual([0, 255, 0, 255]);
    let rest = 0;
    for (let i = 0; i < b.data.length; i += 4) if (Math.floor(i / 4 / a.width) !== 2 || (i / 4) % a.width >= 6) rest += r.image.data[i] === b.data[i] ? 0 : 1;
    expect(rest).toBe(0);
  });

  it('every template draws; the game sheet limits are checked before drawing, in plain words', () => {
    for (const t of TEMPLATES) {
      const art = drawCharacter({
        ...t.spec,
        size: 32,
        animations: ['idle', 'death'],
      });
      expect(opaque(art.frames.idle.front[0]), t.id).toBeGreaterThan(20);
      expect(art.warnings, t.id).toEqual([]);
    }
    expect(sheetProblem(small('soldier'))).toBe('');
    const all = {
      ...small('soldier'),
      animations: ['idle', 'walk', 'run', 'attack', 'shoot', 'hurt', 'stagger', 'death', 'getup', 'jump'],
    };
    expect(sheetProblem(all)).toMatch(/up to 40/);
    expect(sheetProblem({ ...all, directions: 4 })).toBe('');
    expect(sheetProblem({ ...small('npc'), animations: [] })).toMatch(/at least one/);
  });
});

describe('in the Asset Studio: words to a saved, reloadable character', () => {
  it('"a man" is made by the built-in drawer, its settings go with the picture and survive saving and loading', async () => {
    const { readAssetRequest, planOf } = await import('../assetgen/read');
    const { defaultSettings } = await import('../assetgen/settings');
    const { makeAsset } = await import('../assetgen/generate');
    const { saveFor } = await import('../assetgen/library');
    await import('../assetgen/builtins');
    const { createProject } = await import('../project/defaults');
    const { normalizeProject } = await import('../project/normalize');
    const settings = { ...defaultSettings(), size: 48 };
    const plan = planOf(readAssetRequest('a man'), settings);
    expect(plan.assets).toHaveLength(1);
    const ctx = {
      providers: [],
      engine: 'auto',
      subject: '',
      lock: null,
      decode: async () => null,
      ask: async () => [],
      seed: 't',
    } as const;
    const r = await makeAsset(plan.assets[0], 0, plan.settings, ctx as never);
    expect(r.route).toBe('character');
    expect(r.problems).toEqual([]);
    expect(r.character?.presentation).toBe('masculine');
    expect(r.animations!.map((a) => a.name)).toEqual(expect.arrayContaining(['idle', 'walk', 'walk-side', 'death-back']));
    // Another variation: another man, the same kind of sheet.
    const r2 = await makeAsset(plan.assets[0], 2, plan.settings, ctx as never);
    expect(r2.character!.seed).not.toBe(r.character!.seed);
    const save = saveFor(plan.assets[0], r, 'Man', 'People');
    expect(save.kind).toBe('sprite');
    expect(save.gen.character).toEqual(r.character);
    expect(save.sheet!.animations.find((a) => a.name === 'walk-side')!.frames).toHaveLength(8);
    // Saved and opened again: the settings come back exactly; a damaged copy is repaired, never refused.
    const p = createProject('T');
    p.assets.push({
      id: 'a1',
      name: 'Man',
      kind: 'sprite',
      mime: 'image/png',
      size: 10,
      sheet: save.sheet,
      gen: save.gen,
    } as never);
    const back = normalizeProject(JSON.parse(JSON.stringify(p))).project.assets.find((a) => a.id === 'a1')!;
    expect(back.gen!.character).toEqual(r.character);
    const broken = JSON.parse(JSON.stringify(p));
    broken.assets.find((a: { id: string }) => a.id === 'a1').gen.character = {
      skin: 42,
      held: 'laser-sword',
    };
    const repaired = normalizeProject(broken).project.assets.find((a) => a.id === 'a1')!;
    expect(repaired.gen!.character!.held).toBe('none');
    // Older assets without it read as before.
    delete p.assets.find((a) => a.id === 'a1')!.gen!.character;
    expect(normalizeProject(JSON.parse(JSON.stringify(p))).project.assets.find((a) => a.id === 'a1')!.gen).not.toHaveProperty('character');
  }, 60_000);
});
