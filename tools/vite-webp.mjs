// Build only: the built-in pictures (src/assets/builtin/**/*.png) go into the app as
// lossless WebP data URLs instead of PNG ones, when that is smaller. The pixels are
// exactly the same (tools/webp-cache.py checks each one); the app is much smaller.
//
// The PNG files are never changed: other tools keep writing them. Each WebP is made
// once and kept in node_modules/.cache/sfm-webp, named by the PNG's SHA-256, so a
// build only converts new or changed pictures, all in one Python call (Pillow).
// Without Python and Pillow the build still works, with the PNGs (and says so).
// The dev server keeps the PNGs.
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
/** Part of every cache name: change it when the conversion changes, so old copies are not used. */
const VERSION = 'webp-lossless-m6-q80-exact-1';

/** The cache name of a PNG's WebP copy. */
export function cacheKey(png) {
  return createHash('sha256').update(VERSION).update(png).digest('hex');
}

/** Every PNG under `dir`, as absolute paths. */
export function listPngs(dir) {
  const out = [];
  const walk = (d) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.isFile() && e.name.toLowerCase().endsWith('.png')) out.push(p);
    }
  };
  if (existsSync(dir)) walk(dir);
  return out;
}

/** Make the WebP copies `files` do not have yet (one Python call). Resolves to an error message, or '' when it worked. */
export async function fillCache(files, cacheDir, log = console.log) {
  mkdirSync(cacheDir, { recursive: true });
  const jobs = new Map();
  for (const f of files) {
    const out = join(cacheDir, `${cacheKey(readFileSync(f))}.webp`);
    if (!jobs.has(out) && !existsSync(out) && !existsSync(`${out}.keep`)) jobs.set(out, [f, out]);
  }
  if (!jobs.size) return '';
  log(`sfm-webp: making lossless WebP copies of ${jobs.size} new or changed built-in pictures (once; kept in ${cacheDir})`);
  const list = join(cacheDir, `jobs-${process.pid}-${Date.now()}.json`);
  writeFileSync(list, JSON.stringify([...jobs.values()]));
  const script = join(here, 'webp-cache.py');
  const tries = process.env.SFM_PYTHON ? [[process.env.SFM_PYTHON]] : [['python'], ['py', '-3'], ['python3']];
  let why = 'Python was not found';
  for (const [cmd, ...pre] of tries) {
    const code = await new Promise((done) => {
      const p = spawn(cmd, [...pre, script, list], { stdio: ['ignore', 'inherit', 'inherit'], windowsHide: true });
      p.on('error', () => done(-1));
      p.on('exit', (c) => done(c ?? 1));
    });
    if (code === 0) {
      why = '';
      break;
    }
    if (code !== -1) {
      why = `${cmd} ${script} failed (exit code ${code}); Pillow with WebP is needed`;
      break;
    }
  }
  rmSync(list, { force: true });
  return why;
}

/** The data URL a built-in picture goes into the app as: its WebP copy when there is one and it is smaller, else the PNG. */
export function builtinDataUrl(bytes, cacheDir) {
  const png = Buffer.from(bytes);
  const webp = join(cacheDir, `${cacheKey(png)}.webp`);
  if (existsSync(webp)) {
    const w = readFileSync(webp);
    if (w.length < png.length) return { url: `data:image/webp;base64,${w.toString('base64')}`, webp: true, size: w.length };
  }
  return { url: `data:image/png;base64,${png.toString('base64')}`, webp: false, size: png.length };
}

/**
 * The Vite plugin. `dir`: the pictures to convert (default src/assets/builtin); `cacheDir`:
 * where the WebP copies are kept (default node_modules/.cache/sfm-webp).
 */
export function builtinWebp(options = {}) {
  let dir = '';
  let cacheDir = '';
  let missing = '';
  const stats = { webp: 0, png: 0, before: 0, after: 0 };
  return {
    name: 'sfm-builtin-webp',
    apply: 'build',
    enforce: 'pre',
    configResolved(config) {
      dir = resolve(config.root, options.dir ?? 'src/assets/builtin');
      cacheDir = resolve(config.root, options.cacheDir ?? 'node_modules/.cache/sfm-webp');
    },
    async buildStart() {
      Object.assign(stats, { webp: 0, png: 0, before: 0, after: 0 });
      missing = await fillCache(listPngs(dir), cacheDir);
      if (missing) this.warn(`Built-in pictures stay PNG (a bigger app): ${missing}.`);
    },
    load(id) {
      if (id.startsWith('\0')) return null;
      const q = id.indexOf('?');
      const path = q < 0 ? id : id.slice(0, q);
      if (!path.toLowerCase().endsWith('.png')) return null;
      // Only plain picture imports (`x.png`, `x.png?url`, `?url&inline`): never ?raw or anything else.
      const params = new URLSearchParams(q < 0 ? '' : id.slice(q + 1));
      if ([...params.keys()].some((k) => k !== 'url' && k !== 'inline')) return null;
      const file = resolve(path);
      const rel = relative(dir, file);
      if (!rel || rel.startsWith('..') || isAbsolute(rel)) return null;
      const png = readFileSync(file);
      const out = builtinDataUrl(png, cacheDir);
      stats[out.webp ? 'webp' : 'png']++;
      stats.before += png.length;
      stats.after += out.size;
      return { code: `export default ${JSON.stringify(out.url)};`, moduleSideEffects: false };
    },
    buildEnd() {
      const mb = (n) => (n / 1048576).toFixed(1);
      console.log(
        `sfm-webp: ${stats.webp + stats.png} built-in pictures, ${stats.webp} as WebP, ${stats.png} as PNG: ${mb(stats.before)} MB of PNG became ${mb(stats.after)} MB`,
      );
    },
  };
}
