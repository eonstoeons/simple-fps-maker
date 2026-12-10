/**
 * The built-in prop generator: every taxonomy item whose first built-in route is 'prop' makes sprites of the right
 * size through the studio's own registry (makeAsset), deterministically, with variations that differ, a clear
 * border round an opaque body of sensible size, real animation frames when the words ask for them, and only palette
 * colours when a palette is given.
 *
 * PROP_SHEET=1 also writes a contact sheet of every item (and the animated ones' frames) for a person to look at.
 */
import { describe, expect, it } from 'vitest';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { makeAsset, sizeFor, type GenResult, type MakeContext } from '../generate';
import { blank, hexToRgb, type RGBAImage } from '../image';
import type { PlannedAsset } from '../read';
import { defaultSettings, normalizeSettings, type GenSettings } from '../settings';
import { ALL_ITEMS, builtInRoute, type AssetItem } from '../taxonomy';
import { encodePNG } from '../../model3d/test-helpers';
import { Paint } from './font';
import { planProp } from './prop';
import { readStyle } from './prop-kit';

const items = ALL_ITEMS.filter((it) => builtInRoute(it) === 'prop');

const ctx: MakeContext = {
  providers: [],
  engine: 'built-in',
  subject: '',
  lock: null,
  decode: async () => null,
  ask: async () => [],
  seed: 'prop-test',
};
const settings = (o: Partial<GenSettings> = {}): GenSettings => ({ ...defaultSettings(), size: 64, ...o });
const planned = (item: AssetItem, words = ''): PlannedAsset => ({ item, n: 1, words, name: item.name });
const make = (item: AssetItem, o: Partial<GenSettings> = {}, variation = 0, words = ''): Promise<GenResult> =>
  makeAsset(planned(item, words), variation, settings(o), ctx);
const byId = (id: string): AssetItem => {
  const it = items.find((i) => i.id === id);
  if (!it) throw new Error(`no prop item ${id}`);
  return it;
};
const same = (a: RGBAImage, b: RGBAImage) => a.width === b.width && a.height === b.height && a.data.every((v, i) => v === b.data[i]);
const coverage = (f: RGBAImage) => {
  let n = 0;
  for (let i = 3; i < f.data.length; i += 4) if (f.data[i] > 0) n++;
  return n / (f.width * f.height);
};
const borderClear = (f: RGBAImage) => {
  for (let x = 0; x < f.width; x++) if (f.data[x * 4 + 3] || f.data[((f.height - 1) * f.width + x) * 4 + 3]) return false;
  for (let y = 0; y < f.height; y++) if (f.data[y * f.width * 4 + 3] || f.data[(y * f.width + f.width - 1) * 4 + 3]) return false;
  return true;
};
const hardAlpha = (f: RGBAImage) => {
  for (let i = 3; i < f.data.length; i += 4) if (f.data[i] !== 0 && f.data[i] !== 255) return false;
  return true;
};
/** The opaque pixels' bounding box. */
const extent = (f: RGBAImage) => {
  let x0 = f.width;
  let y0 = f.height;
  let x1 = -1;
  let y1 = -1;
  for (let y = 0; y < f.height; y++)
    for (let x = 0; x < f.width; x++)
      if (f.data[(y * f.width + x) * 4 + 3]) {
        x0 = Math.min(x0, x);
        y0 = Math.min(y0, y);
        x1 = Math.max(x1, x);
        y1 = Math.max(y1, y);
      }
  return { w: x1 - x0 + 1, h: y1 - y0 + 1 };
};

describe('prop built-in: every item', () => {
  it('covers the 55 taxonomy items routed to it', () => {
    expect(items.length).toBe(55);
  });

  it('makes sprites of the right size with no problems, a clear border and a sensible body', async () => {
    for (const item of items) {
      const t0 = performance.now();
      const res = await make(item);
      const ms = performance.now() - t0;
      const { w, h } = sizeFor(item, settings());
      expect(res.route, item.id).toBe('prop');
      expect(res.problems, item.id).toEqual([]);
      expect(res.frames.length, item.id).toBe(1);
      const f = res.frames[0];
      expect([f.width, f.height], item.id).toEqual([w, h]);
      expect(borderClear(f), `${item.id} border`).toBe(true);
      expect(hardAlpha(f), `${item.id} alpha`).toBe(true);
      const cov = coverage(f);
      expect(cov, `${item.id} coverage`).toBeGreaterThan(0.04);
      expect(cov, `${item.id} coverage`).toBeLessThan(0.85);
      const e = extent(f);
      // Big enough to read: it spans at least half the sprite one way.
      expect(Math.max(e.w / w, e.h / h), `${item.id} extent`).toBeGreaterThan(0.5);
      expect(ms, `${item.id} time`).toBeLessThan(2500);
      expect(res.notes.join(' '), item.id).toMatch(/no image service/);
    }
  });

  it('is deterministic, and variation 1 differs from variation 0', async () => {
    for (const item of items) {
      const a = await make(item, {}, 0);
      const b = await make(item, {}, 0);
      const c = await make(item, {}, 1);
      expect(same(a.frames[0], b.frames[0]), `${item.id} same seed`).toBe(true);
      expect(same(a.frames[0], c.frames[0]), `${item.id} variation`).toBe(false);
    }
  });

  it('works at 32 and 128 pixels', async () => {
    for (const size of [32, 128]) {
      for (const item of items) {
        const res = await make(item, { size }, 2);
        const { w, h } = sizeFor(item, settings({ size }));
        expect(res.problems, `${item.id} @${size}`).toEqual([]);
        const f = res.frames[0];
        expect([f.width, f.height]).toEqual([w, h]);
        expect(borderClear(f), `${item.id} @${size} border`).toBe(true);
        expect(coverage(f), `${item.id} @${size}`).toBeGreaterThan(0.05);
      }
    }
  });
});

describe('prop built-in: words and settings', () => {
  it('lets the words pick the shape for an item with no hint', () => {
    const r = (id: string, words: string) => ({ item: byId(id), words, settings: settings(), seed: 's', variation: 0, lock: null });
    const plan = (id: string, words: string) => {
      const req = r(id, words);
      return planProp(req, readStyle(req));
    };
    expect(plan('D/weapon-pickup', 'a shotgun').kind).toBe('shotgun');
    expect(plan('D/weapon-pickup', 'rocket launcher').kind).toBe('launcher');
    expect(plan('F/barrel', 'rusty toxic waste drum')).toMatchObject({ family: 'barrel', kind: 'toxic' });
    expect(plan('F/barrel', 'wooden barrel').kind).toBe('wood');
    expect(plan('F/crate', 'treasure chest').kind).toBe('chest');
    expect(plan('F/machine', 'a big industrial fan').kind).toBe('fan');
    expect(plan('L/inventory', 'a backpack').family).toBe('backpack');
    expect(plan('L/inventory', 'gold key').family).toBe('key');
    expect(plan('F/container', 'a dumpster').kind).toBe('dumpster');
  });

  it('changes the material with words (wooden, rusty, red)', async () => {
    const barrel = byId('F/barrel');
    const plain = (await make(barrel)).frames[0];
    for (const words of ['wooden barrel', 'rusty barrel', 'red barrel', 'broken barrel', 'glowing barrel']) {
      const f = (await make(barrel, {}, 0, words)).frames[0];
      expect(same(plain, f), words).toBe(false);
    }
  });

  it('uses only the palette colours when a palette is given', async () => {
    const palette = ['#101820', '#e0f0ff', '#d03030', '#30c060', '#f0c030', '#806040'];
    const allowed = new Set(palette.map((h) => hexToRgb(h).join(',')));
    for (const id of ['F/barrel', 'D/medkit', 'F/computer', 'J/rock']) {
      const res = await make(byId(id), { paletteColors: palette });
      const f = res.frames[0];
      for (let i = 0; i < f.data.length; i += 4) {
        if (!f.data[i + 3]) continue;
        const key = `${f.data[i]},${f.data[i + 1]},${f.data[i + 2]}`;
        if (!allowed.has(key)) throw new Error(`${id} has colour ${key} outside the palette`);
      }
    }
  });

  it('makes clean sprites under every era, perspective and lighting', async () => {
    const some = ['F/barrel', 'D/keycard', 'F/locker', 'J/rock', 'O/light'].map(byId);
    const options: Partial<GenSettings>[] = [
      ...(['8-bit', '16-bit', '32-bit', '1990s', 'modern'] as const).map((era) => ({ era })),
      ...(['front', 'side', 'top-down', 'isometric', 'first-person'] as const).map((perspective) => ({ perspective })),
      ...(['neutral', 'dramatic', 'dark', 'ambient', 'emissive'] as const).map((lighting) => ({ lighting })),
      { background: 'solid', backgroundColor: '#202020' },
    ] as Partial<GenSettings>[];
    for (const item of some)
      for (const o of options) {
        const res = await make(item, o);
        expect(res.problems, `${item.id} ${JSON.stringify(o)}`).toEqual([]);
        if (o.background !== 'solid') expect(coverage(res.frames[0]), `${item.id} ${JSON.stringify(o)}`).toBeGreaterThan(0.03);
      }
  });

  it('follows lighting, tint, brightness and perspective settings', async () => {
    const crate = byId('F/crate');
    const base = (await make(crate)).frames[0];
    for (const o of [{ lighting: 'dramatic' }, { tint: '#ff0000' }, { brightness: 0.6 }, { perspective: 'top-down' }, { condition: 'destroyed' }] as Partial<GenSettings>[]) {
      const res = await make(crate, o);
      expect(res.problems).toEqual([]);
      expect(same(base, res.frames[0]), JSON.stringify(o)).toBe(false);
    }
  });
});

const ANIMATED: [string, string, string, boolean][] = [
  ['F/machine', 'spinning fan', 'idle', true],
  ['N/engine', 'running engine', 'idle', true],
  ['F/locker', 'opening locker', 'open', false],
  ['F/cabinet', 'opening cabinet', 'open', false],
  ['D/loot', 'opening treasure chest', 'open', false],
  ['F/crate', 'opening crate', 'open', false],
  ['O/light', 'flickering lamp', 'idle', true],
  ['H/terminal', 'blinking terminal', 'idle', true],
  ['F/server', 'blinking server', 'idle', true],
  ['F/barrel', 'exploding barrel', 'explode', false],
  ['D/collectible', 'spinning gem', 'idle', true],
  ['D/key', 'rotating key', 'idle', true],
  ['F/valve', 'turning valve wheel', 'idle', true],
  ['J/rock', 'rotating rock', 'idle', true],
  ['D/medkit', 'opening medkit', 'open', false],
];

describe('prop built-in: animation', () => {
  it('makes at least 4 different frames with the right animation when the words ask', async () => {
    for (const [id, words, name, loop] of ANIMATED) {
      const res = await make(byId(id), { frames: 6 }, 0, words);
      expect(res.problems, `${id} ${words}`).toEqual([]);
      expect(res.frames.length, `${id} ${words}`).toBe(6);
      for (let a = 0; a < res.frames.length; a++)
        for (let b = a + 1; b < res.frames.length; b++) expect(same(res.frames[a], res.frames[b]), `${id} ${words}: frames ${a} and ${b}`).toBe(false);
      expect(res.animations, `${id} ${words}`).toEqual([expect.objectContaining({ name, from: 0, to: 5, loop })]);
      for (const f of res.frames) expect(borderClear(f), `${id} ${words}`).toBe(true);
    }
  });

  it('makes at least 4 frames even when fewer are asked for, and none when nothing moves', async () => {
    const res = await make(byId('F/barrel'), { frames: 2 }, 0, 'exploding barrel');
    expect(res.frames.length).toBe(4);
    const still = await make(byId('F/barrel'), { frames: 8 }, 0, 'a barrel');
    expect(still.frames.length).toBe(1);
    expect(still.animations).toBeUndefined();
  });

  it('keeps one framing for every frame (the ground line stays put)', async () => {
    const res = await make(byId('F/locker'), { frames: 6 }, 0, 'opening locker');
    const bottoms = res.frames.map((f) => {
      for (let y = f.height - 1; y >= 0; y--) for (let x = 0; x < f.width; x++) if (f.data[(y * f.width + x) * 4 + 3]) return y;
      return -1;
    });
    expect(new Set(bottoms).size).toBe(1);
  });

  it('the "how objects move" setting: as the words say by default, else the chosen move or still, whatever the words', async () => {
    // Default (auto): exactly as before.
    expect(defaultSettings().motion).toBe('auto');
    expect((await make(byId('F/crate'), { frames: 6 }, 0, 'a crate')).frames.length).toBe(1);
    expect((await make(byId('F/crate'), { frames: 6, motion: 'auto' }, 0, 'opening crate')).animations).toEqual([expect.objectContaining({ name: 'open' })]);
    // A chosen move with plain words.
    const spin = await make(byId('D/collectible'), { frames: 6, motion: 'spin' }, 0, 'a gem');
    expect(spin.frames.length).toBe(6);
    expect(spin.animations).toEqual([expect.objectContaining({ name: 'idle', loop: true })]);
    expect((await make(byId('F/cabinet'), { frames: 6, motion: 'open' }, 0, 'a cabinet')).animations).toEqual([expect.objectContaining({ name: 'open', loop: false })]);
    expect((await make(byId('F/barrel'), { frames: 6, motion: 'explode' }, 0, 'a barrel')).animations).toEqual([expect.objectContaining({ name: 'explode' })]);
    expect((await make(byId('O/light'), { frames: 6, motion: 'flicker' }, 0, 'a lamp')).frames.length).toBe(6);
    // Still wins over the words.
    const still = await make(byId('F/machine'), { frames: 6, motion: 'none' }, 0, 'spinning fan');
    expect(still.frames.length).toBe(1);
    expect(still.animations).toBeUndefined();
    // Older or damaged settings read as "as the words say".
    expect(normalizeSettings({ frames: 6 }).motion).toBe('auto');
    expect(normalizeSettings({ motion: 'wobble' }).motion).toBe('auto');
    expect(normalizeSettings({ motion: 'flicker' }).motion).toBe('flicker');
  });
});

// ---------------------------------------------------------------- the contact sheet (PROP_SHEET=1)

const SHEET = `${process.env.PROP_SHEET_OUT ?? process.env.TEMP ?? process.env.TMPDIR ?? '.'}/prop-contact.png`;

function sheet(cells: { img: RGBAImage; label: string }[][], cell: number, zoom: number): RGBAImage {
  const cw = cell * zoom + 4;
  const ch = cell * zoom + 12;
  const cols = Math.max(...cells.map((r) => r.length));
  const out = blank(cols * cw, cells.length * ch);
  const p = new Paint(out);
  p.rect(0, 0, out.width, out.height, [40, 40, 46]);
  cells.forEach((row, ry) =>
    row.forEach(({ img, label }, cx) => {
      const ox = cx * cw + 2;
      const oy = ry * ch + 10;
      for (let y = 0; y < cell * zoom; y++)
        for (let x = 0; x < cell * zoom; x++) {
          const chk = ((x >> 3) + (y >> 3)) & 1 ? [150, 150, 156] : [196, 196, 202];
          const sx = Math.floor(x / zoom);
          const sy = Math.floor(y / zoom);
          const i = (sy * img.width + sx) * 4;
          const on = sx < img.width && sy < img.height && img.data[i + 3] > 0;
          p.set(ox + x, oy + y, on ? [img.data[i], img.data[i + 1], img.data[i + 2]] : (chk as [number, number, number]));
        }
      p.text(label.slice(0, Math.floor((cell * zoom) / 6)), ox, oy - 9, 1, [230, 230, 230]);
    }),
  );
  return out;
}

describe.runIf(!!process.env.PROP_SHEET)('prop built-in: contact sheet', () => {
  it('writes a contact sheet of every item', async () => {
    const vars = Number(process.env.PROP_VARS || 3);
    const zoom = Number(process.env.PROP_ZOOM || 1);
    const size = Number(process.env.PROP_SIZE || 64);
    const only = process.env.PROP_ONLY ? new RegExp(process.env.PROP_ONLY) : null;
    const words = process.env.PROP_WORDS || '';
    const rows: { img: RGBAImage; label: string }[][] = [];
    let row: { img: RGBAImage; label: string }[] = [];
    const perRow = Math.max(vars, Math.floor((zoom > 1 ? 12 : 18) / vars) * vars);
    for (const item of items) {
      if (only && !only.test(item.id)) continue;
      for (let v = 0; v < vars; v++) {
        const res = await make(item, { size }, v, words);
        const req = { item, words, settings: settings({ size }), seed: 's', variation: v, lock: null };
        const plan = planProp(req, readStyle(req));
        row.push({ img: res.frames[0], label: v === 0 ? item.id.split('/')[1] : plan.kind });
        if (row.length >= perRow) (rows.push(row), (row = []));
      }
    }
    if (row.length) rows.push(row);
    if (!process.env.PROP_NOANIM)
      for (const [id, w] of ANIMATED) {
        if (only && !only.test(id)) continue;
        const res = await make(byId(id), { size, frames: 6 }, 0, w);
        rows.push(res.frames.map((img, k) => ({ img, label: k === 0 ? w : `${k}` })));
      }
    const out = process.env.PROP_OUT || SHEET;
    mkdirSync(dirname(out), { recursive: true });
    writeFileSync(out, encodePNG(sheet(rows, size, zoom)));
  }, 120000);
});
