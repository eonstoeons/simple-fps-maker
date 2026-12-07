/**
 * GEN-14: the built-in pictures go into the build as lossless WebP data URLs (tools/vite-webp.mjs),
 * so the single-file app is much smaller. Each must give exactly the same RGBA pixels as its PNG
 * (GEN-16: the weapon pictures' colours are rounded first, at most 2 steps of 255; tested below).
 * Python with Pillow (which the build uses too) decodes both here; tests/e2e/gauntlet-size.spec.ts
 * checks the same in the browser, from the built app itself.
 *
 * An even spread of every folder's pictures and the biggest ones are checked; SFM_WEBP_ALL=1 checks all.
 */
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, resolve, sep } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ROUND, builtinDataUrl, builtinWebp, cacheKey, fillCache, listPngs, roundBits } from '../../tools/vite-webp.mjs';

const DIR = resolve('src/assets/builtin');
const CACHE = resolve('node_modules/.cache/sfm-webp');
const PYTHON = process.env.SFM_PYTHON ?? 'python';

/** An even spread of each folder's pictures and the six biggest (or all of them with SFM_WEBP_ALL=1). */
function sample(): string[] {
  const all = listPngs(DIR).sort();
  if (process.env.SFM_WEBP_ALL) return all;
  const groups = new Map<string, string[]>();
  for (const f of all) {
    const g = relative(DIR, f).split(/[\\/]/)[0];
    groups.set(g, [...(groups.get(g) ?? []), f]);
  }
  const out = new Set<string>();
  for (const list of groups.values()) {
    const step = Math.max(1, Math.floor(list.length / 12));
    for (let i = 0; i < list.length; i += step) out.add(list[i]);
  }
  for (const f of [...all].sort((a, b) => statSync(b).size - statSync(a).size).slice(0, 6)) out.add(f);
  return [...out];
}

/** The pictures (PNG, other) whose decoded RGBA pixels or sizes differ, by Pillow. */
function differing(pairs: [string, string][], dir: string): string[] {
  const list = join(dir, 'pairs.json');
  writeFileSync(list, JSON.stringify(pairs));
  const script = [
    'import json, sys',
    'from PIL import Image',
    'bad = []',
    'for png, other in json.load(open(sys.argv[1], encoding="utf-8")):',
    '    with Image.open(png) as a, Image.open(other) as b:',
    '        if a.size != b.size or a.convert("RGBA").tobytes() != b.convert("RGBA").tobytes(): bad.append(png)',
    'print(json.dumps(bad))',
  ].join('\n');
  const r = spawnSync(PYTHON, ['-c', script, list], { encoding: 'utf8', maxBuffer: 1 << 24 });
  if (r.error || r.status !== 0) throw new Error(`Python with Pillow is needed for this test (the build uses it too): ${r.error ?? r.stderr}`);
  return JSON.parse(r.stdout.trim().split('\n').pop()!);
}

describe('built-in pictures as WebP (GEN-14)', () => {
  it('each picture gives exactly the same pixels from its data URL in the build as from its PNG, and is WebP only when smaller', async () => {
    const files = sample();
    expect(files.length).toBeGreaterThan(60);
    expect(await fillCache(files, CACHE)).toBe('');
    const dir = mkdtempSync(join(tmpdir(), 'sfm-webp-'));
    try {
      const pairs: [string, string][] = [];
      let webp = 0;
      let before = 0;
      let after = 0;
      files.forEach((f, i) => {
        const png = readFileSync(f);
        const out = builtinDataUrl(png, CACHE);
        const m = /^data:image\/(png|webp);base64,([A-Za-z0-9+/]+=*)$/.exec(out.url);
        expect(m, f).toBeTruthy();
        const bytes = Buffer.from(m![2], 'base64');
        expect(bytes.length).toBe(out.size);
        if (m![1] === 'webp') {
          webp++;
          expect(bytes.length, `${f}: WebP only when smaller`).toBeLessThan(png.length);
          expect(bytes.subarray(0, 4).toString('latin1') + bytes.subarray(8, 12).toString('latin1')).toBe('RIFFWEBP');
        } else expect(bytes.equals(png), f).toBe(true);
        before += png.length;
        after += bytes.length;
        const file = join(dir, `${i}.${m![1]}`);
        writeFileSync(file, bytes);
        pairs.push([f, file]);
      });
      expect(differing(pairs, dir)).toEqual([]);
      // Nearly all of them are smaller as WebP, and much smaller in all.
      expect(webp / files.length).toBeGreaterThan(0.9);
      expect(after / before).toBeLessThan(0.75);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 600_000);

  it('GEN-16: weapon pictures have their colours rounded by at most 2 steps; alpha (the hand codes) and see-through pixels never change', async () => {
    expect(ROUND).toEqual([['weapons/', 2]]);
    expect(roundBits('weapons/packs/arms-bows/energybow.png')).toBe(2);
    expect(roundBits('weapons\\pistol_idle.png'.split('\\').join(sep))).toBe(2);
    expect(roundBits('creatures/animals-large/elephant.png')).toBe(0);
    expect(roundBits('sprites/health.png')).toBe(0);
    expect(cacheKey(Buffer.from('x'), 2)).not.toBe(cacheKey(Buffer.from('x')));
    const all = listPngs(join(DIR, 'weapons')).sort();
    const step = Math.max(1, Math.floor(all.length / 24));
    const files = all.filter((_, i) => i % step === 0);
    expect(
      await fillCache(
        files,
        CACHE,
        () => {},
        () => 2,
      ),
    ).toBe('');
    const dir = mkdtempSync(join(tmpdir(), 'sfm-webp-round-'));
    try {
      const pairs: [string, string][] = files.map((f, i) => {
        const png = readFileSync(f);
        const out = builtinDataUrl(png, CACHE, 2);
        const file = join(dir, `${i}.${out.webp ? 'webp' : 'png'}`);
        writeFileSync(file, Buffer.from(out.url.slice(out.url.indexOf(',') + 1), 'base64'));
        return [f, file];
      });
      const list = join(dir, 'pairs.json');
      writeFileSync(list, JSON.stringify(pairs));
      const script = [
        'import json, sys',
        'from PIL import Image',
        'worst, bad, rounded = 0, [], 0',
        'for png, other in json.load(open(sys.argv[1], encoding="utf-8")):',
        '    with Image.open(png) as a, Image.open(other) as b:',
        '        a, b = a.convert("RGBA"), b.convert("RGBA")',
        '        if a.size != b.size: bad.append(png); continue',
        '        if a.tobytes() != b.tobytes(): rounded += 1',
        '        for p, q in zip(a.getdata(), b.getdata()):',
        '            if p[3] != q[3] or (p[3] == 0 and p != q): bad.append(png); break',
        '            worst = max(worst, abs(p[0] - q[0]), abs(p[1] - q[1]), abs(p[2] - q[2]))',
        'print(json.dumps({"worst": worst, "bad": bad, "rounded": rounded}))',
      ].join('\n');
      const r = spawnSync(PYTHON, ['-c', script, list], { encoding: 'utf8', maxBuffer: 1 << 24 });
      if (r.error || r.status !== 0) throw new Error(`Python with Pillow is needed for this test: ${r.error ?? r.stderr}`);
      const res = JSON.parse(r.stdout.trim().split('\n').pop()!);
      expect(res.bad).toEqual([]);
      expect(res.worst).toBeLessThanOrEqual(2);
      expect(res.rounded).toBeGreaterThan(files.length / 2);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
    // The plugin uses the rounded copy for a weapon picture, the exact one elsewhere.
    const plugin = builtinWebp();
    (plugin.configResolved as unknown as (c: { root: string }) => void)({ root: process.cwd() });
    const load = (id: string) => (plugin.load as unknown as (this: unknown, id: string) => { code: string } | null).call({}, id);
    const weapon = files[0].replace(/\\/g, '/');
    expect(load(`${weapon}?url`)?.code).toBe(`export default ${JSON.stringify(builtinDataUrl(readFileSync(weapon), CACHE, 2).url)};`);
    expect(builtinWebp({ round: [] }).name).toBe('sfm-builtin-webp');
  }, 600_000);

  it('a picture stays PNG when its WebP copy would not be smaller', () => {
    const cache = mkdtempSync(join(tmpdir(), 'sfm-webp-cache-'));
    try {
      const png = readFileSync(listPngs(join(DIR, 'textures'))[0]);
      writeFileSync(join(cache, `${cacheKey(png)}.webp`), Buffer.alloc(png.length + 1));
      expect(builtinDataUrl(png, cache)).toEqual({ url: `data:image/png;base64,${png.toString('base64')}`, webp: false, size: png.length });
    } finally {
      rmSync(cache, { recursive: true, force: true });
    }
  });

  it('the Vite plugin turns only built-in PNG imports into data URLs (build only)', () => {
    const plugin = builtinWebp();
    expect(plugin.apply).toBe('build');
    expect(plugin.enforce).toBe('pre');
    (plugin.configResolved as unknown as (c: { root: string }) => void)({ root: process.cwd() });
    const load = (id: string) => (plugin.load as unknown as (this: unknown, id: string) => { code: string } | null).call({}, id);
    const file = listPngs(join(DIR, 'creatures')).sort()[0].replace(/\\/g, '/');
    const want = `export default ${JSON.stringify(builtinDataUrl(readFileSync(file), CACHE).url)};`;
    expect(want).toMatch(/^export default "data:image\/webp;base64,/);
    expect(load(`${file}?url`)?.code).toBe(want);
    expect(load(file)?.code).toBe(want);
    expect(load(`${file}?url&inline`)?.code).toBe(want);
    expect(load(`${file}?raw`)).toBeNull();
    expect(load(file.replace(/\.png$/, '.json'))).toBeNull();
    // A PNG elsewhere (not a built-in picture) is left to Vite.
    const other = mkdtempSync(join(tmpdir(), 'sfm-webp-other-'));
    try {
      mkdirSync(join(other, 'x'), { recursive: true });
      writeFileSync(join(other, 'x', 'a.png'), readFileSync(file));
      expect(load(`${join(other, 'x', 'a.png').replace(/\\/g, '/')}?url`)).toBeNull();
    } finally {
      rmSync(other, { recursive: true, force: true });
    }
  });
});
