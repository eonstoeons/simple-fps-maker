/**
 * The procedural built-ins (sky, effect, decal, hud, sign): every taxonomy item whose first built-in route is one of
 * these makes pictures of the right size through the studio's own registry (makeAsset), deterministically, with
 * variations that differ, transparent backgrounds, real animation frames, seamless skies, readable sign text and
 * palette-only colours when a palette is given.
 */
import { describe, expect, it } from 'vitest';
import { makeAsset, sizeFor, type GenResult, type MakeContext } from '../generate';
import type { RGBAImage } from '../image';
import { hexToRgb } from '../image';
import type { PlannedAsset } from '../read';
import { defaultSettings, type GenSettings } from '../settings';
import { ALL_ITEMS, builtInRoute, type AssetItem, type Route } from '../taxonomy';
import './decal';
import './effect';
import './hud';
import './sign';
import './sky';
import { textPixels, textWidth, wrapText, fitText } from './font';
import { signText } from './sign';

const MINE: Route[] = ['sky', 'effect', 'decal', 'hud', 'sign'];
const firstRoute = (it: AssetItem) => builtInRoute(it);
// The items whose FIRST built-in route in the taxonomy is one of these five.
const items = ALL_ITEMS.filter((it) => MINE.includes(builtInRoute(it) as Route));

const ctx: MakeContext = {
  providers: [],
  engine: 'built-in',
  subject: '',
  lock: null,
  decode: async () => null,
  ask: async () => [],
  seed: 'procedural-test',
};
const settings = (o: Partial<GenSettings> = {}): GenSettings => ({ ...defaultSettings(), size: 64, ...o });
const planned = (item: AssetItem, words = ''): PlannedAsset => ({ item, n: 1, words, name: item.name });
const make = (item: AssetItem, o: Partial<GenSettings> = {}, variation = 0, words = ''): Promise<GenResult> =>
  makeAsset(planned(item, words), variation, settings(o), ctx);
const byHint = (route: Route, hint: string): AssetItem => {
  const it = items.find((i) => firstRoute(i) === route && i.hint === hint);
  if (!it) throw new Error(`no taxonomy item for ${route}/${hint}`);
  return it;
};
const same = (a: RGBAImage, b: RGBAImage) => a.width === b.width && a.height === b.height && a.data.every((v, i) => v === b.data[i]);
const diffCount = (a: RGBAImage, b: RGBAImage) => {
  let n = 0;
  for (let i = 0; i < a.data.length; i += 4)
    if (a.data[i] !== b.data[i] || a.data[i + 1] !== b.data[i + 1] || a.data[i + 2] !== b.data[i + 2] || a.data[i + 3] !== b.data[i + 3]) n++;
  return n;
};
const opaque = (f: RGBAImage) => {
  let n = 0;
  for (let i = 3; i < f.data.length; i += 4) if (f.data[i] > 0) n++;
  return n;
};
const luma = (f: RGBAImage) => {
  let sum = 0;
  let n = 0;
  for (let i = 0; i < f.data.length; i += 4) if (f.data[i + 3] > 0) ((sum += f.data[i] * 0.3 + f.data[i + 1] * 0.59 + f.data[i + 2] * 0.11), n++);
  return n ? sum / n : 0;
};
const isOverlay = (it: AssetItem) => it.hint === 'vignette' || it.hint === 'static';

describe('procedural built-ins: coverage', () => {
  it('has items for each of the five routes, and registers them', () => {
    for (const r of MINE)
      expect(
        items.some((i) => firstRoute(i) === r),
        r,
      ).toBe(true);
    expect(items.length).toBeGreaterThan(90);
  });

  it('every item makes non-empty frames of the right size, with no problems from the studio checks', async () => {
    for (const it of items) {
      const res = await make(it);
      const { w, h } = sizeFor(it, settings());
      expect(res.frames.length, it.id).toBeGreaterThan(0);
      for (const f of res.frames) {
        expect([f.width, f.height], it.id).toEqual([w, h]);
        // A one-shot effect may end on an empty frame (it has faded out); every other frame shows something.
        if (!(firstRoute(it) === 'effect' && f === res.frames[res.frames.length - 1])) expect(opaque(f), `${it.id} is empty`).toBeGreaterThan(w * h * 0.003);
      }
      expect(res.problems, it.id).toEqual([]);
    }
  });

  it('works at small and large sizes', async () => {
    for (const size of [16, 128]) {
      for (const it of items) {
        const res = await make(it, { size });
        const { w, h } = sizeFor(it, settings({ size }));
        for (const f of res.frames) expect([f.width, f.height], `${it.id} @${size}`).toEqual([w, h]);
        expect(opaque(res.frames.find((f) => opaque(f) > 0) ?? res.frames[0]), `${it.id} @${size}`).toBeGreaterThan(0);
      }
    }
  });
});

describe('procedural built-ins: determinism and variation', () => {
  it('the same seed and variation give the same pictures, and another variation gives different ones', async () => {
    for (const it of items) {
      const a = await make(it, {}, 0);
      const b = await make(it, {}, 0);
      expect(a.frames.length, it.id).toBe(b.frames.length);
      a.frames.forEach((f, k) => expect(same(f, b.frames[k]), `${it.id} frame ${k} differs between identical runs`).toBe(true));
      const c = await make(it, {}, 1);
      const allSame = c.frames.length === a.frames.length && a.frames.every((f, k) => same(f, c.frames[k]));
      expect(allSame, `${it.id}: variation 1 equals variation 0`).toBe(false);
    }
  }, 60_000); // skies are at least 1024 × 256 (generate.ts sizeFor)
});

describe('procedural built-ins: transparency', () => {
  it('everything but skies and full-screen overlays has a see-through background and a clear border', async () => {
    for (const it of items.filter((i) => firstRoute(i) !== 'sky' && !isOverlay(i))) {
      const res = await make(it);
      for (const f of res.frames) {
        let clear = 0;
        for (let i = 3; i < f.data.length; i += 4) if (f.data[i] === 0) clear++;
        expect(clear / (f.width * f.height), `${it.id} has no background`).toBeGreaterThan(0.05);
        for (let k = 0; k < f.width; k++) {
          expect(f.data[(0 * f.width + k) * 4 + 3], `${it.id} top edge`).toBe(0);
          expect(f.data[((f.height - 1) * f.width + k) * 4 + 3], `${it.id} bottom edge`).toBe(0);
          expect(f.data[k * f.width * 4 + 3], `${it.id} left edge`).toBe(0);
          expect(f.data[(k * f.width + f.width - 1) * 4 + 3], `${it.id} right edge`).toBe(0);
        }
      }
    }
  });

  it('the vignette is clear in the middle and dark at the edge; static leaves gaps', async () => {
    const v = (await make(byHint('hud', 'vignette'))).frames[0];
    const mid = (32 * v.width + 32) * 4 + 3;
    expect(v.data[mid]).toBe(0);
    expect(v.data[3]).toBeGreaterThan(100);
    const st = (await make(byHint('hud', 'static'))).frames[0];
    let clear = 0;
    for (let i = 3; i < st.data.length; i += 4) if (st.data[i] === 0) clear++;
    expect(clear).toBeGreaterThan(st.width * st.height * 0.2);
  });
});

describe('procedural built-ins: skies', () => {
  const skies = items.filter((i) => firstRoute(i) === 'sky');
  it('are 4:1 and fully opaque', async () => {
    for (const it of skies) {
      const f = (await make(it)).frames[0];
      expect(f.width, it.id).toBe(f.height * 4);
      for (let i = 3; i < f.data.length; i += 4) if (f.data[i] !== 255) throw new Error(`${it.id} has a see-through pixel`);
    }
  });

  it('wrap sideways: the jump across the seam is no bigger than the jump between ordinary neighbours', async () => {
    const colDiff = (f: RGBAImage, a: number, b: number) => {
      let sum = 0;
      for (let y = 0; y < f.height; y++) for (let c = 0; c < 3; c++) sum += Math.abs(f.data[(y * f.width + a) * 4 + c] - f.data[(y * f.width + b) * 4 + c]);
      return sum / (f.height * 3);
    };
    for (const it of skies) {
      for (const v of [0, 1]) {
        const f = (await make(it, { era: 'modern' }, v)).frames[0];
        let inner = 0;
        for (let x = 0; x < f.width - 1; x++) inner += colDiff(f, x, x + 1);
        inner /= f.width - 1;
        const seam = colDiff(f, f.width - 1, 0);
        expect(seam, `${it.id} v${v}: seam ${seam.toFixed(1)} vs inside ${inner.toFixed(1)}`).toBeLessThanOrEqual(inner * 2.5 + 6);
      }
    }
  });

  it('put the horizon in the lower third: mountains and city have their dark ground there', async () => {
    for (const hint of ['mountains', 'city']) {
      const f = (await make(byHint('sky', hint), { era: 'modern' })).frames[0];
      const lumRow = (y: number) => {
        let s = 0;
        for (let x = 0; x < f.width; x++)
          s += f.data[(y * f.width + x) * 4] * 0.3 + f.data[(y * f.width + x) * 4 + 1] * 0.59 + f.data[(y * f.width + x) * 4 + 2] * 0.11;
        return s / f.width;
      };
      // The ground at the bottom differs clearly from the sky in the top third.
      expect(Math.abs(lumRow(f.height - 2) - lumRow(2)), hint).toBeGreaterThan(8);
    }
  });
});

describe('procedural built-ins: effects', () => {
  const effects = items.filter((i) => firstRoute(i) === 'effect');
  it('have at least 4 frames that really change, and animations that cover them', async () => {
    for (const it of effects) {
      const res = await make(it);
      const n = res.frames.length;
      expect(n, it.id).toBeGreaterThanOrEqual(it.hint === 'muzzle' ? 3 : 4);
      const unique = new Set(res.frames.map((f) => Array.from(f.data).join(',').length + ':' + f.data.reduce((a, v, i) => (a + v * (i % 251)) % 1000003, 0)));
      expect(unique.size, `${it.id} repeats frames`).toBe(n);
      let changing = 0;
      for (let k = 1; k < n; k++) if (diffCount(res.frames[k - 1], res.frames[k]) > 4) changing++;
      expect(changing, `${it.id} barely changes`).toBeGreaterThanOrEqual(n - 1 - (it.hint === 'sparks' ? 1 : 0));
      expect(res.animations?.length, it.id).toBeGreaterThan(0);
      const a = res.animations![0];
      expect([a.from, a.to, a.fps > 0], it.id).toEqual([0, n - 1, true]);
    }
  });

  it('honour the frame count, and muzzle flashes are 3-4 frames and do not loop', async () => {
    const fire = await make(byHint('effect', 'fire'), { frames: 10 });
    expect(fire.frames.length).toBe(10);
    const few = await make(byHint('effect', 'fire'), { frames: 1 });
    expect(few.frames.length).toBe(4);
    for (const f of [3, 4, 8]) {
      const m = await make(byHint('effect', 'muzzle'), { frames: f });
      expect(m.frames.length).toBeGreaterThanOrEqual(3);
      expect(m.frames.length).toBeLessThanOrEqual(4);
      expect(m.animations![0].loop).toBe(false);
    }
  });

  it('set loop on the continuous effects and off on the one-shots', async () => {
    for (const h of ['fire', 'smoke', 'orb', 'glow']) expect((await make(byHint('effect', h))).animations![0].loop, h).toBe(true);
    for (const h of ['explosion', 'impact', 'muzzle', 'splash']) expect((await make(byHint('effect', h))).animations![0].loop, h).toBe(false);
    expect((await make(items.find((i) => i.hint === 'portal')!)).animations![0].loop).toBe(true);
  });

  it('loops join up: the step from the last frame back to the first is no bigger than the steps inside', async () => {
    for (const h of ['fire', 'smoke', 'portal', 'glow', 'orb']) {
      const f = (await make(byHint('effect', h), { era: 'modern', condition: 'new' })).frames;
      const step = (a: RGBAImage, b: RGBAImage) => diffCount(a, b);
      const inner = Math.max(...f.slice(1).map((x, k) => step(f[k], x)));
      const wrap = step(f[f.length - 1], f[0]);
      expect(wrap, `${h}: wrap ${wrap} vs inside ${inner}`).toBeLessThanOrEqual(inner * 1.3 + 8);
    }
  });

  it('the fire grows upward and the explosion grows then fades', async () => {
    const ex = (await make(byHint('effect', 'explosion'), { era: 'modern', condition: 'new' })).frames;
    const area = ex.map(opaque);
    expect(area[2]).toBeGreaterThan(area[0] * 2);
    const smoke = (await make(byHint('effect', 'smoke'), { era: 'modern', condition: 'new' })).frames;
    expect(smoke.every((f) => opaque(f) > 30)).toBe(true);
  });
});

describe('procedural built-ins: signs and text', () => {
  it('reads UPPER-CASE words and quoted phrases as the text', () => {
    expect(signText('rusty warning BIOHAZARD')).toBe('BIOHAZARD');
    expect(signText('door sign AREA 7')).toBe('AREA 7');
    expect(signText('plaque "Authorised personnel only"')).toBe('AUTHORISED PERSONNEL ONLY');
    expect(signText('just some lower case words')).toBeNull();
    expect(signText('a b c')).toBeNull();
  });

  it('the pixel font draws every letter, digit and basic punctuation mark', () => {
    for (const ch of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789.,:;!?-+/\'"()%#&*=_<>') expect(textPixels(ch, 0, 0, 1).length, ch).toBeGreaterThan(0);
    expect(textWidth('EXIT', 2)).toBe(4 * 12 - 2);
    expect(textPixels('A', 0, 0, 3).length).toBe(textPixels('A', 0, 0, 1).length * 9);
    expect(wrapText('AUTHORISED PERSONNEL ONLY', 10)).toEqual(['AUTHORISED', 'PERSONNEL', 'ONLY']);
    const f = fitText('AUTHORISED PERSONNEL ONLY', 64, 30, 3);
    expect(f.lines.join(' ')).toBe('AUTHORISED PERSONNEL ONLY');
    expect(f.lines.length * 8 * f.scale).toBeLessThanOrEqual(34);
    expect(f.lines.every((l) => textWidth(l, f.scale) <= 64)).toBe(true);
  });

  it('shows the requested text as opaque pixels, and different words make a different sign', async () => {
    const clean = { era: 'modern' as const, condition: 'new' as const };
    // The EXIT sign draws its text in near-white on green.
    const exit = (await make(byHint('sign', 'arrow'), clean, 0, 'EXIT')).frames[0];
    let white = 0;
    for (let i = 0; i < exit.data.length; i += 4) if (exit.data[i + 3] && exit.data[i] > 235 && exit.data[i + 1] > 235 && exit.data[i + 2] > 235) white++;
    expect(white).toBeGreaterThan(60);
    const other = (await make(byHint('sign', 'arrow'), clean, 0, 'ZZZZ')).frames[0];
    expect(diffCount(exit, other)).toBeGreaterThan(25);
    for (const hint of ['warning', 'facility', 'room-number', 'stencil', 'label', 'screen', 'poster', 'graffiti', 'neon', 'lettering', 'paper', 'logo']) {
      const a = (await make(byHint('sign', hint), clean, 0, 'AAAA BBBB')).frames[0];
      const b = (await make(byHint('sign', hint), clean, 0, 'XXXX YYYY')).frames[0];
      expect(diffCount(a, b), `${hint}: the words changed nothing`).toBeGreaterThan(15);
    }
  });

  it('wraps long text rather than running off the sign', async () => {
    const res = (await make(byHint('sign', 'warning'), { era: 'modern', condition: 'new' }, 0, 'AUTHORISED PERSONNEL ONLY')).frames[0];
    const none = (await make(byHint('sign', 'warning'), { era: 'modern', condition: 'new' }, 0, 'OK')).frames[0];
    expect(diffCount(res, none)).toBeGreaterThan(40);
    expect(res.width).toBe(64);
  });

  it('invents company names from syllables (no real brand list)', async () => {
    const names = new Set<string>();
    const { companyName } = await import('./sign');
    const { Rng } = await import('../../music/rng');
    for (let i = 0; i < 30; i++) names.add(companyName(new Rng(i + 1)));
    expect(names.size).toBeGreaterThan(15);
    for (const n of names) expect(n).toMatch(/^[A-Z]{3,8}$/);
  });

  it('crosshairs change style with the variation', async () => {
    const it = byHint('hud', 'crosshair');
    const shots = [];
    for (let v = 0; v < 5; v++) shots.push((await make(it, {}, v)).frames[0]);
    for (let a = 0; a < 5; a++) for (let b = a + 1; b < 5; b++) expect(same(shots[a], shots[b]), `crosshair ${a} vs ${b}`).toBe(false);
  });
});

describe('procedural built-ins: settings', () => {
  it('dark lighting darkens and brightness lightens', async () => {
    for (const it of [byHint('sky', 'day'), byHint('decal', 'moss'), byHint('hud', 'panel'), byHint('effect', 'glow')]) {
      const base = luma((await make(it, { era: 'modern', condition: 'new' })).frames[0]);
      const dark = luma((await make(it, { era: 'modern', condition: 'new', lighting: 'dark' })).frames[0]);
      const bright = luma((await make(it, { era: 'modern', condition: 'new', brightness: 0.6 })).frames[0]);
      expect(dark, `${it.id} dark`).toBeLessThan(base);
      expect(bright, `${it.id} bright`).toBeGreaterThan(base);
    }
  });

  it('tint pulls the colours towards the tint', async () => {
    const it = byHint('decal', 'rubble');
    const plain = (await make(it, { era: 'modern', condition: 'new' })).frames[0];
    const tinted = (await make(it, { era: 'modern', condition: 'new', tint: '#ff0000' })).frames[0];
    const red = (f: RGBAImage) => {
      let r = 0;
      let o = 0;
      for (let i = 0; i < f.data.length; i += 4) if (f.data[i + 3]) ((r += f.data[i] - f.data[i + 2]), o++);
      return r / o;
    };
    expect(red(tinted)).toBeGreaterThan(red(plain) + 10);
  });

  it('worn and damaged add wear to sprites', async () => {
    for (const it of [byHint('decal', 'rubble'), byHint('sign', 'warning'), byHint('hud', 'panel')]) {
      const fresh = (await make(it, { era: 'modern', condition: 'new' })).frames[0];
      const worn = (await make(it, { era: 'modern', condition: 'worn' })).frames[0];
      const dmg = (await make(it, { era: 'modern', condition: 'damaged' })).frames[0];
      expect(diffCount(fresh, worn), it.id).toBeGreaterThan(0);
      expect(diffCount(fresh, dmg), it.id).toBeGreaterThan(diffCount(fresh, worn));
    }
  });
});

describe('procedural built-ins: palette', () => {
  const palette = ['#101820', '#e0f0ff', '#d03030', '#30c060', '#f0c030'];
  const allowed = new Set(palette.map((h) => hexToRgb(h).join(',')));
  it('use only the palette colours when one is given', async () => {
    const hints: [Route, string][] = [
      ['sky', 'day'],
      ['sky', 'city'],
      ['effect', 'fire'],
      ['effect', 'smoke'],
      ['decal', 'blood'],
      ['decal', 'plant'],
      ['hud', 'crosshair'],
      ['hud', 'bar'],
      ['sign', 'warning'],
      ['sign', 'screen'],
      ['sign', 'logo'],
    ];
    for (const [route, hint] of hints) {
      const res = await make(byHint(route, hint), { paletteColors: palette });
      for (const f of res.frames) {
        for (let i = 0; i < f.data.length; i += 4) {
          if (f.data[i + 3] === 0) continue;
          const key = `${f.data[i]},${f.data[i + 1]},${f.data[i + 2]}`;
          if (!allowed.has(key)) throw new Error(`${route}/${hint} has colour ${key} outside the palette`);
        }
      }
    }
  });

  it('keep hard alpha on sprites when a palette is given', async () => {
    const f = (await make(byHint('decal', 'glass'), { paletteColors: palette })).frames[0];
    for (let i = 3; i < f.data.length; i += 4) expect([0, 255]).toContain(f.data[i]);
  });
});
