import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { BUILTIN_TEXTURES } from '../assets/builtin';
import { normalizeProject } from '../project/normalize';
import { createProject } from '../project/defaults';
import { WEATHER_KINDS, WEATHER_NAMES } from '../project/types';
import { EMITTERS, FX_LOOKS, FX_PICTURES, IMPACTS, casingOf, countKinds, impactKind, surfaceOf, tracerEvery } from './effects';
import { WEATHER_LOOKS, lightningFlash } from './weather';
import { isSoundPreset } from './sound';

const sprites = JSON.parse(readFileSync('src/assets/builtin/sprites/sprites.json', 'utf8')).sprites as Record<string, { kind: string; packs?: string[] }>;

describe('effect pictures', () => {
  it('every effect kind has all its frames', () => {
    for (const [kind, look] of Object.entries(FX_LOOKS))
      for (let f = 0; f < look.frames; f++) expect(sprites[`fx_${kind}${f}`], `fx_${kind}${f}`).toBeDefined();
  });

  it('every picture the effects draw is in the sprite list', () => {
    for (const id of FX_PICTURES) expect(sprites[`${id}0`] ?? sprites[id], id).toBeDefined();
    for (const id of ['fx_brazier', 'fx_firebarrel', 'fx_vent', 'fx_wire']) expect(sprites[id], id).toBeDefined();
  });

  it('the older pictures that hits, blasts and shots use are all there', () => {
    for (const id of ['fx_puff', 'fx_zap', 'fx_boom', 'fx_blood', 'fx_ichor', 'fx_splinter', 'fx_fireball', 'fx_tele'])
      expect(sprites[id] ?? sprites[`${id}0`], id).toBeDefined();
  });

  it('the sounds the effects and weather call are built in, and are called', () => {
    const src = ['effects.ts', 'weather.ts', 'game.ts'].map((f) => readFileSync(`src/runtime/${f}`, 'utf8')).join(' ');
    for (const id of ['bullet-ricochet', 'steam-burst', 'drip', 'breathing', 'thunder', 'thunder-distant', 'wind-gust', 'fuse-spark']) {
      expect(isSoundPreset(id), id).toBe(true);
      expect(src.includes(`'${id}'`), id).toBe(true);
    }
  });

  it('every placeable effect is a decoration in the editor, with a pack', () => {
    for (const id of Object.keys(EMITTERS)) {
      expect(sprites[id]?.kind, id).toBe('decoration');
      expect(sprites[id].packs?.length, id).toBeGreaterThan(0);
    }
    expect(Object.keys(EMITTERS)).toContain('emit_brazier');
    expect(EMITTERS.emit_brazier.stand).toBe('fx_brazier');
    expect(EMITTERS.emit_bleedwall.mount).toBe('wall');
  });
});

describe('bullet impacts', () => {
  it('knows what the built-in textures are made of', () => {
    const of = (id: string) => (BUILTIN_TEXTURES.some((t) => t.id === id) ? surfaceOf(id) : null);
    // Only textures that exist are checked (texture packs change).
    const want: [string, string][] = [
      ['wall_glass', 'glass'],
      ['wall_win_boarded', 'wood'],
      ['floor_snow', 'snow'],
      ['floor_ice', 'ice'],
      ['floor_lava', 'lava'],
      ['floor_acid', 'acid'],
      ['wall_flesh', 'flesh'],
      ['floor_cobble', 'stone'],
      ['wall_tapestry', 'soft'],
      ['floor_asphalt', 'stone'],
      ['wall_waterfall', 'water'],
      ['wall_ward', 'stone'],
      ['wall_shop_shelves', 'metal'],
      ['wall_chalkboard', 'wood'],
      ['door_apartment', 'wood'],
      ['wall_camo', 'soft'],
    ];
    for (const [id, surface] of want) if (of(id) !== null) expect(of(id), id).toBe(surface);
    const counts = countKinds(BUILTIN_TEXTURES.map((t) => ({ kind: surfaceOf(t.id) })));
    // Most textures are something a bullet can chip.
    expect(counts.metal).toBeGreaterThan(30);
    expect(counts.stone).toBeGreaterThan(30);
    expect(counts.wood).toBeGreaterThan(10);
    expect((counts.other ?? 0) + (counts.soft ?? 0)).toBeLessThan(BUILTIN_TEXTURES.length * 0.25);
  });

  it('every built-in texture is made of something (none falls through to the plain puff)', () => {
    const textures = JSON.parse(readFileSync('src/assets/builtin/textures/textures.json', 'utf8')) as { textures?: { id: string }[] } | { id: string }[];
    const list = Array.isArray(textures) ? textures : (textures.textures ?? []);
    expect(list.length).toBeGreaterThan(300);
    const unknown = list.map((t) => t.id).filter((id) => surfaceOf(id) === 'other');
    expect(unknown).toEqual([]);
    // The ones that used to fall through.
    expect(surfaceOf('floor_asphalt')).toBe('stone');
    expect(surfaceOf('wall_waterfall')).toBe('water');
    expect(impactKind('wall_waterfall')).toBe('ripple');
  });

  it('each surface has its effect', () => {
    expect(IMPACTS).toMatchObject({ metal: 'sparks', stone: 'dust', wood: 'splinter', earth: 'dirt', glass: 'glass' });
    expect(impactKind(null)).toBe('puff');
    expect(impactKind('no_such_texture')).toBe('puff');
  });

  it('guns throw out cases and some shots show tracers', () => {
    expect(casingOf('pistol', 'bullets')).toBe('casing');
    expect(casingOf('shotgun', 'shells')).toBe('shell');
    expect(casingOf('magnum', 'heavy')).toBeNull();
    expect(casingOf('double', 'shells')).toBeNull();
    expect(casingOf('rocket', 'rockets')).toBeNull();
    expect(tracerEvery('minigun')).toBeGreaterThan(0);
    expect(tracerEvery('pistol')).toBe(0);
  });
});

describe('weather', () => {
  it('has a look and a name for every kind', () => {
    for (const k of WEATHER_KINDS) {
      expect(WEATHER_LOOKS[k], k).toBeDefined();
      expect(WEATHER_NAMES[k].name, k).toBeTruthy();
    }
  });

  it('lightning lights up at most twice per strike, never fast', () => {
    // Count rises above half brightness in a strike, sampled every 10 ms.
    let peaks = 0;
    let above = false;
    for (let t = 0; t < 1; t += 0.01) {
      const v = lightningFlash(t);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(1);
      if (v > 0.5 && !above) peaks++;
      above = v > 0.5;
    }
    expect(peaks).toBeLessThanOrEqual(2);
    expect(lightningFlash(0.8)).toBe(0);
  });

  it('old maps open unchanged; weather is kept only when valid', () => {
    const p = createProject('Weather test');
    const raw = JSON.parse(JSON.stringify(p));
    const plain = normalizeProject(JSON.parse(JSON.stringify(raw))).project;
    expect('weather' in plain.levels[0].environment).toBe(false);
    expect('weatherStrength' in plain.levels[0].environment).toBe(false);
    expect(JSON.stringify(plain.levels[0].environment)).toBe(JSON.stringify(normalizeProject(raw).project.levels[0].environment));

    raw.levels[0].environment.weather = 'snow';
    raw.levels[0].environment.weatherStrength = 140;
    const snowy = normalizeProject(JSON.parse(JSON.stringify(raw))).project;
    expect(snowy.levels[0].environment.weather).toBe('snow');
    expect(snowy.levels[0].environment.weatherStrength).toBe(100);

    raw.levels[0].environment.weather = 'locusts';
    expect('weather' in normalizeProject(JSON.parse(JSON.stringify(raw))).project.levels[0].environment).toBe(false);
    raw.levels[0].environment.weather = 'none';
    expect('weather' in normalizeProject(JSON.parse(JSON.stringify(raw))).project.levels[0].environment).toBe(false);
  });
});
