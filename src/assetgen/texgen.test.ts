import { describe, expect, it } from 'vitest';
import {
  MATERIALS,
  findMaterial,
  generateTexture,
  materialMaps,
  seamError,
  seamStats,
  type Condition,
  type Era,
  type Overlay,
  type RGBAImage,
  type TexRequest,
} from './texgen';

const gen = (material: string, extra: Partial<TexRequest> = {}) => generateTexture({ material, size: 64, seed: 'test', ...extra });
const same = (a: RGBAImage, b: RGBAImage) => a.data.length === b.data.length && a.data.every((v, i) => v === b.data[i]);
/** Mean absolute difference per colour channel, 0..255. */
function meanDiff(a: RGBAImage, b: RGBAImage): number {
  let s = 0;
  for (let i = 0; i < a.data.length; i += 4) s += Math.abs(a.data[i] - b.data[i]) + Math.abs(a.data[i + 1] - b.data[i + 1]) + Math.abs(a.data[i + 2] - b.data[i + 2]);
  return s / (3 * (a.data.length / 4));
}
function distinctColours(img: RGBAImage): Set<number> {
  const set = new Set<number>();
  for (let i = 0; i < img.data.length; i += 4) set.add((img.data[i] << 16) | (img.data[i + 1] << 8) | img.data[i + 2]);
  return set;
}
function meanLum(img: RGBAImage): number {
  let s = 0;
  for (let i = 0; i < img.data.length; i += 4) s += 0.3 * img.data[i] + 0.59 * img.data[i + 1] + 0.11 * img.data[i + 2];
  return s / (img.data.length / 4);
}
function stdLum(img: RGBAImage): number {
  const m = meanLum(img);
  let s = 0;
  for (let i = 0; i < img.data.length; i += 4) {
    const l = 0.3 * img.data[i] + 0.59 * img.data[i + 1] + 0.11 * img.data[i + 2];
    s += (l - m) * (l - m);
  }
  return Math.sqrt(s / (img.data.length / 4));
}

const SAMPLE = ['concrete', 'brick', 'metal-plate', 'wood-planks', 'floor-tiles'];

describe('catalogue', () => {
  it('has about 40 materials with unique ids and plain-language names', () => {
    expect(MATERIALS.length).toBeGreaterThanOrEqual(40);
    expect(new Set(MATERIALS.map((m) => m.id)).size).toBe(MATERIALS.length);
    for (const m of MATERIALS) {
      expect(m.name.length).toBeGreaterThan(2);
      expect(m.keywords.length).toBeGreaterThan(2);
      expect(['wall', 'floor', 'ceiling', 'any']).toContain(m.use);
    }
    const names = MATERIALS.map((m) => m.name);
    expect(names).toContain('Rusted metal');
    expect(names).toContain('Concrete panels');
  });

  it('covers every kind of surface the brief asks for', () => {
    const want = ['concrete', 'brick', 'cobblestone', 'marble', 'diamond-plate', 'corrugated', 'rusted-metal', 'grate-floor', 'tech-panel', 'hex-alien', 'alien-flesh', 'wood-planks', 'crate', 'bark', 'dirt', 'mud', 'grass', 'sand', 'gravel', 'snow', 'ice', 'water', 'lava', 'slime', 'floor-tiles', 'hospital-tiles', 'carpet', 'fabric', 'asphalt', 'glass', 'circuit-board', 'hazard-stripes', 'ceiling-tiles', 'roof-panels', 'cave-rock', 'bone-skulls', 'hell-stone'];
    const ids = new Set(MATERIALS.map((m) => m.id));
    for (const id of want) expect(ids.has(id), id).toBe(true);
  });
});

describe('every material', () => {
  it('is real structure, not a flat colour, and has a matching height field', () => {
    for (const m of MATERIALS) {
      const r = gen(m.id);
      expect(r.image.width).toBe(64);
      expect(r.image.data.length).toBe(64 * 64 * 4);
      expect(r.height.width).toBe(64);
      expect(distinctColours(r.image).size, m.id).toBeGreaterThan(12);
      expect(stdLum(r.image), m.id).toBeGreaterThan(6);
      expect(stdLum(r.height), m.id).toBeGreaterThan(3);
      for (let i = 3; i < r.image.data.length; i += 4) {
        if (r.image.data[i] !== 255) throw new Error(m.id + ' alpha');
      }
    }
  });

  it('tiles seamlessly at 32, 64 and 128 (seam no worse than the strongest ordinary boundary inside)', () => {
    for (const m of MATERIALS) {
      for (const size of [32, 64, 128]) {
        const r = gen(m.id, { size });
        const st = seamStats(r.image);
        // Mortar lines can fall on the seam, so allow a little for random brick/tile colours.
        expect(seamError(r.image), `${m.id}@${size} ${JSON.stringify(st)}`).toBeLessThanOrEqual(0.12 * st.insideMax + 2);
      }
    }
  });

  it('the seam check does detect a texture that does not tile', () => {
    const img: RGBAImage = { width: 32, height: 32, data: new Uint8ClampedArray(32 * 32 * 4) };
    for (let y = 0; y < 32; y++) for (let x = 0; x < 32; x++) img.data.set([x * 8, y * 8, 100, 255], (y * 32 + x) * 4);
    expect(seamError(img)).toBeGreaterThan(60);
  });

  it('tiles with odd and awkward sizes too', () => {
    for (const id of ['brick', 'hex-alien', 'wood-planks', 'water']) {
      for (const size of [16, 17, 50, 100]) {
        const st = seamStats(gen(id, { size }).image);
        expect(Math.max(st.seamX - st.maxX, st.seamY - st.maxY), `${id}@${size}`).toBeLessThanOrEqual(0.15 * st.insideMax + 3);
      }
    }
  });
});

describe('determinism and variation', () => {
  it('the same request gives the same bytes; a different seed or variant differs', () => {
    for (const m of MATERIALS) {
      const a = gen(m.id, { seed: 7, condition: 'worn', overlays: ['dirt'] });
      const b = gen(m.id, { seed: 7, condition: 'worn', overlays: ['dirt'] });
      expect(same(a.image, b.image), m.id).toBe(true);
      expect(same(a.height, b.height), m.id).toBe(true);
      const c = gen(m.id, { seed: 8, condition: 'worn', overlays: ['dirt'] });
      expect(same(a.image, c.image), m.id + ' seed').toBe(false);
      const d = gen(m.id, { seed: 7, variant: 1, condition: 'worn', overlays: ['dirt'] });
      expect(same(a.image, d.image), m.id + ' variant').toBe(false);
    }
  });

  it('string and number seeds both work', () => {
    expect(same(gen('brick', { seed: 'abc' }).image, gen('brick', { seed: 'abc' }).image)).toBe(true);
    expect(same(gen('brick', { seed: 'abc' }).image, gen('brick', { seed: 'abd' }).image)).toBe(false);
  });

  it('the condition does not change the base layout (same seed, same bricks)', () => {
    const a = gen('brick', { seed: 3 });
    const b = gen('brick', { seed: 3, condition: 'worn' });
    expect(meanDiff(a.image, b.image)).toBeLessThan(45);
  });

  it('clamps the size and falls back for an unknown material with a note', () => {
    expect(generateTexture({ material: 'brick', size: 4, seed: 1 }).image.width).toBe(16);
    expect(generateTexture({ material: 'brick', size: 5000, seed: 1 }).image.width).toBe(512);
    const r = generateTexture({ material: 'no-such-thing', size: 32, seed: 1 });
    expect(r.notes.join(' ')).toMatch(/Unknown material/);
    expect(generateTexture({ material: 'rusty corrugated metal', size: 32, seed: 1 }).material.group).toBe('Metal');
  });
});

describe('condition and overlays', () => {
  const conditions: Condition[] = ['worn', 'weathered', 'damaged', 'destroyed'];
  it('every condition changes the image, and they differ from each other', () => {
    for (const id of SAMPLE) {
      const base = gen(id, { condition: 'new' });
      const imgs = conditions.map((c) => gen(id, { condition: c }));
      imgs.forEach((im, i) => expect(meanDiff(base.image, im.image), `${id} ${conditions[i]}`).toBeGreaterThan(1.5));
      for (let i = 0; i < imgs.length; i++) for (let j = i + 1; j < imgs.length; j++) expect(same(imgs[i].image, imgs[j].image)).toBe(false);
    }
  });

  it('destroyed is rougher than damaged, which is rougher than worn', () => {
    for (const id of ['concrete', 'brick', 'metal-plate']) {
      const base = gen(id);
      const worn = meanDiff(base.image, gen(id, { condition: 'worn' }).image);
      const dmg = meanDiff(base.image, gen(id, { condition: 'damaged' }).image);
      const dst = meanDiff(base.image, gen(id, { condition: 'destroyed' }).image);
      expect(dmg, id).toBeGreaterThan(worn * 0.8);
      expect(dst, id).toBeGreaterThan(dmg * 0.9);
    }
  });

  const overlays: Overlay[] = ['rust', 'dirt', 'blood', 'moss', 'cracks', 'scorch', 'slime', 'water-stains'];
  it('every overlay changes the image', () => {
    for (const id of SAMPLE) {
      const base = gen(id);
      for (const o of overlays) {
        const im = gen(id, { overlays: [o] });
        expect(meanDiff(base.image, im.image), `${id} ${o}`).toBeGreaterThan(0.6);
      }
    }
  });

  it('blood is visibly red', () => {
    for (const id of SAMPLE) {
      const base = gen(id);
      const r = gen(id, { overlays: ['blood'] });
      let red = 0;
      let changed = 0;
      for (let i = 0; i < r.image.data.length; i += 4) {
        const [R, G, B] = [r.image.data[i], r.image.data[i + 1], r.image.data[i + 2]];
        if (R > 90 && R > G * 2.2 && R > B * 2.2) red++;
        if (Math.abs(R - base.image.data[i]) + Math.abs(G - base.image.data[i + 1]) > 30) changed++;
      }
      expect(red / (64 * 64), `${id} red share`).toBeGreaterThan(0.04);
      expect(changed, id).toBeGreaterThan(100);
    }
  });

  it('moss and slime are green, rust is orange', () => {
    const greenShare = (img: RGBAImage) => {
      let g = 0;
      for (let i = 0; i < img.data.length; i += 4) if (img.data[i + 1] > img.data[i] * 1.15 && img.data[i + 1] > img.data[i + 2] * 1.3 && img.data[i + 1] > 50) g++;
      return g / (img.data.length / 4);
    };
    expect(greenShare(gen('concrete', { overlays: ['moss'] }).image)).toBeGreaterThan(greenShare(gen('concrete').image) + 0.05);
    expect(greenShare(gen('concrete', { overlays: ['slime'] }).image)).toBeGreaterThan(greenShare(gen('concrete').image) + 0.04);
    const orange = (img: RGBAImage) => {
      let o = 0;
      for (let i = 0; i < img.data.length; i += 4) if (img.data[i] > img.data[i + 1] * 1.4 && img.data[i + 1] > img.data[i + 2] * 1.25 && img.data[i] > 80) o++;
      return o / (img.data.length / 4);
    };
    expect(orange(gen('concrete', { overlays: ['rust'] }).image)).toBeGreaterThan(orange(gen('concrete').image) + 0.05);
  });

  it('overlays stay seamless', () => {
    for (const o of overlays) {
      const st = seamStats(gen('concrete', { overlays: [o], condition: 'destroyed' }).image);
      expect(Math.max(st.seamX - st.maxX, st.seamY - st.maxY), o).toBeLessThanOrEqual(0.12 * st.insideMax + 2);
    }
  });
});

describe('era, palette, tint, brightness and lighting', () => {
  const limits: [Era, number][] = [
    ['8-bit', 16],
    ['16-bit', 32],
    ['1990s', 64],
  ];
  it('limits the number of colours for the era (every material)', () => {
    for (const [era, max] of limits) {
      for (const m of MATERIALS) {
        const n = distinctColours(gen(m.id, { era }).image).size;
        expect(n, `${m.id} ${era}`).toBeLessThanOrEqual(max);
        expect(n, `${m.id} ${era} not flat`).toBeGreaterThan(3);
      }
    }
  });

  it('8-bit uses chunky 2x2 pixels, modern keeps full colour', () => {
    const r = gen('brick', { era: '8-bit' });
    let blocky = 0;
    for (let y = 0; y < 64; y += 2) for (let x = 0; x < 64; x += 2) if (r.image.data[(y * 64 + x) * 4] === r.image.data[(y * 64 + x + 1) * 4] && r.image.data[(y * 64 + x) * 4] === r.image.data[((y + 1) * 64 + x) * 4]) blocky++;
    expect(blocky).toBe(32 * 32);
    expect(distinctColours(gen('concrete').image).size).toBeGreaterThan(100);
  });

  it('eras stay seamless', () => {
    for (const era of ['8-bit', '16-bit', '1990s'] as Era[]) {
      const st = seamStats(gen('brick', { era }).image);
      expect(Math.max(st.seamX - st.maxX, st.seamY - st.maxY), era).toBeLessThanOrEqual(0.12 * st.insideMax + 2);
    }
  });

  it('palette (Style Lock) gives only the palette colours', () => {
    const palette = ['#101820', '#e0a030', '#a04020', '#f0f0e0'];
    const allowed = new Set(palette.map((p) => parseInt(p.slice(1), 16)));
    for (const era of ['modern', '1990s', '8-bit'] as Era[]) {
      for (const id of ['brick', 'lava', 'tech-panel', 'grass']) {
        const used = distinctColours(gen(id, { palette, era }).image);
        for (const col of used) expect(allowed.has(col), `${id} ${era} ${col.toString(16)}`).toBe(true);
        expect(used.size, id).toBeGreaterThan(1);
      }
    }
  });

  it('tint pushes the colour and brightness shifts it', () => {
    const base = gen('concrete');
    const red = gen('concrete', { tint: '#ff2020' });
    const mean = (img: RGBAImage, ch: number) => {
      let s = 0;
      for (let i = ch; i < img.data.length; i += 4) s += img.data[i];
      return s / (img.data.length / 4);
    };
    expect(mean(red.image, 0) - mean(red.image, 2)).toBeGreaterThan(mean(base.image, 0) - mean(base.image, 2) + 25);
    expect(meanLum(gen('concrete', { brightness: 0.5 }).image)).toBeGreaterThan(meanLum(base.image) + 15);
    expect(meanLum(gen('concrete', { brightness: -0.5 }).image)).toBeLessThan(meanLum(base.image) - 15);
  });

  it('lighting: dark darkens, dramatic raises contrast, every mode changes the image, emissive glows', () => {
    for (const id of SAMPLE) {
      const base = gen(id);
      expect(meanLum(gen(id, { lighting: 'dark' }).image), id).toBeLessThan(meanLum(base.image) * 0.6);
      expect(stdLum(gen(id, { lighting: 'dramatic' }).image), id).toBeGreaterThan(stdLum(base.image));
      for (const l of ['dramatic', 'dark', 'ambient', 'emissive'] as const) expect(same(base.image, gen(id, { lighting: l }).image), `${id} ${l}`).toBe(false);
    }
    for (const m of MATERIALS) expect(same(gen(m.id).image, gen(m.id, { lighting: 'emissive' }).image), m.id).toBe(false);
    // tech panels and lava glow by themselves; a plain brick wall gets glowing seams
    const lit = (img: RGBAImage) => {
      let n = 0;
      for (let i = 0; i < img.data.length; i += 4) if (img.data[i] + img.data[i + 1] + img.data[i + 2] > 60) n++;
      return n;
    };
    expect(lit(gen('tech-panel').emissive)).toBeGreaterThan(40);
    expect(lit(gen('lava').emissive)).toBeGreaterThan(400);
    expect(lit(gen('brick').emissive)).toBe(0);
    expect(lit(gen('brick', { lighting: 'emissive' }).emissive)).toBeGreaterThan(40);
  });
});

describe('material maps', () => {
  it('has the right provenance and an honest note for each map', () => {
    for (const id of ['brick', 'rusted-metal', 'lava', 'tech-panel']) {
      const r = gen(id);
      const maps = materialMaps(r);
      expect(maps.map((m) => m.kind).sort()).toEqual(['ao', 'emissive', 'height', 'metallic', 'normal', 'roughness']);
      const by = Object.fromEntries(maps.map((m) => [m.kind, m]));
      expect(by.height.provenance).toBe('generated');
      expect(by.height.image).toBe(r.height);
      expect(by.normal.provenance).toBe('derived');
      expect(by.roughness.provenance).toBe('approximated');
      expect(by.metallic.provenance).toBe('approximated');
      expect(by.ao.provenance).toBe('approximated');
      expect(by.emissive.provenance).toBe('generated');
      expect(by.roughness.note).toMatch(/Approximated from the height: not a measured material/);
      for (const m of maps) {
        expect(m.note.length).toBeGreaterThan(30);
        expect(m.note, m.kind).toMatch(/game itself uses only the colour image/);
        expect(m.image.width).toBe(64);
        expect(m.image.data.length).toBe(64 * 64 * 4);
      }
    }
  });

  it('normals point mostly up and lean the right way; maps can be picked', () => {
    const r = gen('brick');
    const n = materialMaps(r, ['normal'])[0];
    expect(materialMaps(r, ['ao', 'height']).length).toBe(2);
    let nz = 0;
    let lean = 0;
    for (let i = 0; i < n.image.data.length; i += 4) {
      nz += n.image.data[i + 2];
      lean += Math.abs(n.image.data[i] - 128) + Math.abs(n.image.data[i + 1] - 128);
    }
    expect(nz / (64 * 64)).toBeGreaterThan(190);
    expect(lean).toBeGreaterThan(5000);
  });

  it('emissive is black when nothing glows, metal is metallic, rust removes metal', () => {
    const brick = materialMaps(gen('brick'), ['emissive'])[0];
    expect(brick.image.data.every((v, i) => i % 4 === 3 || v === 0)).toBe(true);
    expect(brick.note).toMatch(/Nothing in this material glows/);
    const mean = (img: RGBAImage) => {
      let s = 0;
      for (let i = 0; i < img.data.length; i += 4) s += img.data[i];
      return s / (img.data.length / 4);
    };
    const plate = mean(materialMaps(gen('metal-plate'), ['metallic'])[0].image);
    const rusty = mean(materialMaps(gen('metal-plate', { overlays: ['rust'] }), ['metallic'])[0].image);
    expect(plate).toBeGreaterThan(180);
    expect(rusty).toBeLessThan(plate - 10);
    expect(mean(materialMaps(gen('brick'), ['metallic'])[0].image)).toBeLessThan(5);
  });
});

describe('findMaterial', () => {
  it('maps common words to materials', () => {
    const id = (s: string) => findMaterial(s)?.id;
    expect(id('rusty corrugated metal')).toBe('corrugated');
    expect(id('rusted metal')).toBe('rusted-metal');
    expect(id('damaged concrete walls')).toBe('concrete');
    expect(id('concrete panels')).toBe('concrete-panels');
    expect(id('red brick wall')).toBe('brick');
    expect(id('alien hex panels')).toBe('hex-alien');
    expect(id('rusted industrial flooring')).toBe('diamond-plate');
    expect(id('hospital bathroom tiles')).toBe('hospital-tiles');
    expect(id('wooden crate')).toBe('crate');
    expect(id('wood planks')).toBe('wood-planks');
    expect(id('toxic slime')).toBe('slime');
    expect(id('lava')).toBe('lava');
    expect(id('skulls')).toBe('bone-skulls');
    expect(id('computer wall')).toBe('tech-panel');
    expect(id('green mossy cobblestone')).toBe('cobblestone');
    expect(id('Marble floor')).toBe('marble');
    expect(id('ceiling tiles')).toBe('ceiling-tiles');
    expect(id('hazard stripes')).toBe('hazard-stripes');
    expect(id('organic alien flesh')).toBe('alien-flesh');
    expect(id('snow')).toBe('snow');
    expect(findMaterial('')).toBeNull();
    expect(findMaterial('qwertyuiop')).toBeNull();
  });
});

describe('speed', () => {
  it('256 and 512 are quick (generous limits so a busy machine does not fail the test)', () => {
    const time = (size: number, id: string, extra: Partial<TexRequest> = {}) => {
      const t0 = performance.now();
      generateTexture({ material: id, size, seed: 'speed', ...extra });
      return performance.now() - t0;
    };
    time(64, 'brick'); // warm up
    const t256 = Math.max(...SAMPLE.map((id) => time(256, id)));
    const t256heavy = time(256, 'brick', { condition: 'destroyed', overlays: ['rust', 'blood', 'moss'], lighting: 'dramatic', era: '1990s' });
    const t512 = Math.max(time(512, 'brick'), time(512, 'tech-panel'), time(512, 'cobblestone', { condition: 'damaged' }));
    // eslint-disable-next-line no-console
    console.log(`texgen timing: 256 worst of 5 = ${t256.toFixed(0)} ms, 256 heavy = ${t256heavy.toFixed(0)} ms, 512 worst of 3 = ${t512.toFixed(0)} ms`);
    expect(t256).toBeLessThan(1500);
    expect(t256heavy).toBeLessThan(2500);
    expect(t512).toBeLessThan(6000);
  });
});
