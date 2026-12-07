/**
 * GEN-14 and GEN-7, in the standalone single file opened from file:// with the network blocked:
 * - the built-in pictures are in it as lossless WebP (much smaller), each with exactly the pixels of its PNG
 *   (decoded by the browser as the game's renderer does, with WebGL, straight alpha); the weapon pictures'
 *   colours are rounded first (GEN-16: at most 2 steps of 255, alpha never), exactly as tools/vite-webp.mjs says;
 * - a new project from every template plays; creatures, a weapon with hands, props and decorations draw
 *   with nothing missing (no checkerboard); a copy of a built-in picture still saves as a PNG;
 * - an exported web game carries only the built-in pictures it uses: it is much smaller than the app,
 *   opens offline, plays, and misses nothing (and a weapon it never gives is really left out).
 *
 * The single file: release/Simple FPS Maker.html (npm run build), or the file in SFM_SINGLE.
 */
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { readZip } from '../../src/project/zip';
import { listPngs, roundBits } from '../../tools/vite-webp.mjs';
import { collectErrors, openTab } from './helpers';

const SINGLE = resolve(process.env.SFM_SINGLE ?? 'release/Simple FPS Maker.html');
const MB = 1024 * 1024;
/** What the game says when a picture is missing. */
const MISSING = /checkerboard|did not load|left out when it was exported|no weapon picture|no picture called/i;
const LEFT_OUT = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

async function offline(ctx: BrowserContext, net: string[]): Promise<void> {
  await ctx.setOffline(true);
  await ctx.route(/^(https?|wss?|ftp):/, (r) => {
    net.push(r.request().url());
    return r.abort();
  });
}

/** Console warnings about missing pictures. */
function watchMissing(page: Page): string[] {
  const out: string[] = [];
  page.on('console', (m) => {
    if (MISSING.test(m.text())) out.push(m.text());
  });
  return out;
}

/**
 * Decoded pictures' size and a hash of their exact RGBA pixels, read back from WebGL (straight alpha, no colour
 * conversion), as the game's renderer uploads them. `bits[i]`: first round picture i's colours as the build does
 * (tools/webp-cache.py: to a multiple of 2^bits, ties to the even multiple, pixels that show only).
 */
async function pixelHashes(page: Page, urls: string[], bits: number[] = []): Promise<string[]> {
  return page.evaluate(
    async ({ list, bits }) => {
      const w = window as unknown as { __gl?: WebGL2RenderingContext };
      const gl = (w.__gl ??= document.createElement('canvas').getContext('webgl2')!);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
      gl.pixelStorei(gl.PACK_ALIGNMENT, 1);
      const tex = gl.createTexture();
      const fb = gl.createFramebuffer();
      const out: string[] = [];
      for (const [n, url] of list.entries()) {
        const img = new Image();
        img.src = url;
        await img.decode();
        const [iw, ih] = [img.naturalWidth, img.naturalHeight];
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
        gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
        const px = new Uint8Array(iw * ih * 4);
        gl.readPixels(0, 0, iw, ih, gl.RGBA, gl.UNSIGNED_BYTE, px);
        const k = bits[n] ?? 0;
        if (k) {
          const m = (1 << k) - 1;
          for (let i = 0; i < px.length; i += 4) {
            if (!px[i + 3]) continue;
            for (let c = i; c < i + 3; c++) {
              const v = px[c] + (m >> 1) + ((px[c] >> k) & 1);
              px[c] = v > 255 ? 255 : v & ~m;
            }
          }
        }
        // Two 32-bit hashes of every byte (64 bits in all).
        let a = 0x811c9dc5;
        let b = 0x9e3779b9;
        for (let i = 0; i < px.length; i++) {
          a = Math.imul(a ^ px[i], 0x01000193);
          b = Math.imul(b + px[i] + i, 0x85ebca6b) ^ (b >>> 13);
        }
        out.push(`${iw}x${ih}:${(a >>> 0).toString(16)}:${(b >>> 0).toString(16)}`);
      }
      return out;
    },
    { list: urls, bits },
  );
}

/** Hash many pictures in batches of about `budget` characters. */
async function hashAll(page: Page, urls: string[], bits: number[] = [], budget = 4_000_000): Promise<string[]> {
  const out: string[] = [];
  let start = 0;
  let size = 0;
  for (let i = 0; i < urls.length; i++) {
    size += urls[i].length;
    if (size > budget || i === urls.length - 1) {
      out.push(...(await pixelHashes(page, urls.slice(start, i + 1), bits.slice(start, i + 1))));
      start = i + 1;
      size = 0;
    }
  }
  return out;
}

test('GEN-14: the standalone holds each built-in picture as WebP (when smaller) with exactly the pixels of its PNG, under the size budget', async ({
  browser,
}) => {
  test.setTimeout(1_200_000);
  const size = statSync(SINGLE).size;
  const html = readFileSync(SINGLE, 'utf8');
  const all = [...new Set(html.match(/data:image\/(?:png|webp);base64,[A-Za-z0-9+/]+=*/g) ?? [])];
  const webp = all.filter((u) => u.startsWith('data:image/webp'));
  console.log(`[size] ${SINGLE}: ${(size / MB).toFixed(1)} MB; ${webp.length} WebP and ${all.length - webp.length} PNG pictures`);
  // The owner's budget: under 50 MB, never over 95 MB.
  expect(size).toBeLessThan(50 * MB);
  expect(webp.length).toBeGreaterThan(1000);
  // The built-in pictures the app holds: every folder the app reads them from (the weapon packs too, but not their
  // block and inspect pictures, which the game does not use: src/assets/weaponPacks.ts), made well before this file
  // was built (art added while or after it was built cannot be in it yet).
  const dir = resolve('src/assets/builtin');
  const sources = listPngs(dir).sort();
  const built = statSync(SINGLE).mtimeMs;
  const needed = sources.filter(
    (f) => !/^weapons[\\/]packs[\\/].*_(block|inspect\d)\.png$/.test(relative(dir, f)) && statSync(f).mtimeMs < built - 10 * 60_000,
  );
  console.log(`[size] ${sources.length - needed.length} built-in PNGs not required (unused pack pictures, or newer than the file)`);
  const ctx = await browser.newContext();
  const net: string[] = [];
  await offline(ctx, net);
  const page = await ctx.newPage();
  await page.setContent('<!doctype html><title>pixels</title>');
  const t0 = Date.now();
  const bundle = new Set(await hashAll(page, webp));
  const source = await hashAll(
    page,
    sources.map((f) => `data:image/png;base64,${readFileSync(f).toString('base64')}`),
  );
  console.log(`[size] decoded ${webp.length} WebP and ${sources.length} PNG pictures in ${((Date.now() - t0) / 1000).toFixed(0)} s`);
  // The weapon pictures with their colours rounded, as the build does them (GEN-16).
  const rounding = sources.map((f) => roundBits(relative(dir, f)));
  const roundedAt = sources.map((_, i) => i).filter((i) => rounding[i]);
  expect(roundedAt.length).toBeGreaterThan(1000);
  const roundedHashes = await hashAll(
    page,
    roundedAt.map((i) => `data:image/png;base64,${readFileSync(sources[i]).toString('base64')}`),
    roundedAt.map((i) => rounding[i]),
  );
  const rounded = new Map(roundedAt.map((i, j) => [sources[i], roundedHashes[j]]));
  const bySource = new Map(sources.map((f, i) => [f, source[i]]));
  // Every WebP picture in the app has exactly the pixels of one of the PNGs (a weapon's: or of its rounded colours)...
  const pngHashes = new Set([...source, ...roundedHashes]);
  expect([...bundle].filter((h) => !pngHashes.has(h))).toEqual([]);
  // ...and every built-in PNG the app reads is in it with exactly its pixels (as WebP, or as PNG when that was smaller).
  const pngInApp = new Set(
    await hashAll(
      page,
      all.filter((u) => u.startsWith('data:image/png')),
    ),
  );
  const has = (h: string | undefined) => !!h && (bundle.has(h) || pngInApp.has(h));
  const missing = needed.filter((f) => !has(bySource.get(f)) && !has(rounded.get(f))).map((f) => relative(dir, f));
  console.log(`[size] ${[...rounded.values()].filter((h) => bundle.has(h)).length} weapon pictures with rounded colours`);
  expect(missing).toEqual([]);
  expect(net).toEqual([]);
  await ctx.close();
});

test('GEN-14 / GEN-7: offline standalone: every template plays, pictures draw, copies save as PNG; the exported game is small and misses nothing', async ({
  browser,
}) => {
  test.setTimeout(1_200_000);
  const out = mkdtempSync(join(tmpdir(), 'sfm-gauntlet-size-'));
  const net: string[] = [];
  const ctx = await browser.newContext({ acceptDownloads: true, viewport: { width: 1400, height: 860 } });
  await offline(ctx, net);
  try {
    const page = await ctx.newPage();
    const errors = collectErrors(page);
    const missing = watchMissing(page);
    await page.goto(pathToFileURL(SINGLE).href);
    await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible({ timeout: 120_000 });

    // ---- a new project from each template plays
    const templates = await page.evaluate(() => window.sfm.templates().map((t) => t.id));
    expect(templates.length).toBeGreaterThan(3);
    for (const id of templates) {
      const r = await page.evaluate(async (t) => {
        const sfm = window.sfm;
        await sfm.newProject(`Template ${t}`, t as never);
        // The empty template is an empty map: a room and a start first.
        if (!sfm.problems().every((p) => p.severity !== 'error')) {
          sfm.createRoom(2, 2, 10, 8);
          sfm.placePlayerStart(4, 5, 0);
        }
        const started = await sfm.play.start(30_000).catch((e: unknown) => String(e));
        if (started !== true) return { started, frames: 0, health: 0, dropped: -1 };
        sfm.play.holdTime(true);
        const st = sfm.play.simulate({}, 0.2);
        const gpu = sfm.play.gpu();
        sfm.play.stop();
        return { started, frames: st.frames, health: st.health, dropped: gpu.dropped };
      }, id);
      expect(r.started, `template ${id} plays`).toBe(true);
      expect(r.frames, `template ${id}`).toBeGreaterThan(0);
      expect(r.dropped, `template ${id}: pictures shown as a checkerboard`).toBe(0);
    }
    expect(missing, 'missing pictures in the templates').toEqual([]);

    // ---- creatures (a classic enemy, library creatures, a big one, a person), props, a decoration and a weapon with hands draw
    const pics = await page.evaluate(async () => {
      const sfm = window.sfm;
      await sfm.newProject('Pictures', 'empty');
      sfm.createRoom(2, 2, 24, 12);
      sfm.placePlayerStart(4, 8, 0);
      const big = sfm.creatures().find((c) => c.size > 1 && c.enemy)!;
      const prop = sfm.props()[0];
      const placed = [
        sfm.placeThing(10, 5, 'enemy_zombie' as never),
        sfm.placeThing(12, 8, 'enemy_brown_bear' as never),
        sfm.placeThing(18, 8, `enemy_${big.id}` as never),
        sfm.placeThing(10, 11, 'npc' as never, { props: { art: 'creature:ppl_scientist' } }),
        sfm.placeThing(8, 5, 'decoration' as never, { props: { art: prop.id } }),
        sfm.placeThing(8, 11, 'decoration' as never, { props: { art: 'deco_barrel' } }),
        sfm.placeThing(6, 8, 'weapon_shotgun' as never),
      ];
      sfm.setHands({ skin: 'skin7', gloves: 'tactical' } as never);
      const started = await sfm.play.start(30_000);
      sfm.play.holdTime(true);
      sfm.play.face(0);
      sfm.play.give('shotgun');
      // Take it in hand with the number keys.
      for (let n = 1; n <= 10 && sfm.play.state()!.weapon !== 'shotgun'; n++)
        for (let k = 0; k < 3 && sfm.play.state()!.weapon !== 'shotgun'; k++) {
          sfm.play.setCondition(200, 100); // the creatures are close: stay alive
          sfm.play.slot(n);
          sfm.play.simulate({}, 0.6);
        }
      sfm.play.setCondition(200, 100);
      const st = sfm.play.simulate({}, 0.3);
      const gpu = sfm.play.gpu();
      const sample = sfm.play.sample();
      return { placed, started, big: big.id, prop: prop.id, view: st.viewFrame, dropped: gpu.dropped, coverage: sample.coverage };
    });
    console.log('[size] pictures', JSON.stringify(pics));
    expect(pics.placed.every(Boolean)).toBe(true);
    expect(pics.started).toBe(true);
    expect(pics.view).toMatch(/^shotgun\//);
    expect(pics.dropped).toBe(0);
    expect(pics.coverage).toBeGreaterThan(0.3);
    await page.screenshot({ path: join(out, 'pictures.png') });
    await page.evaluate(() => window.sfm.play.stop());
    expect(missing, 'missing pictures: creatures, props, weapon').toEqual([]);

    // ---- an adjusted copy of a built-in texture is saved as a PNG (decoded from the WebP, encoded again)
    await openTab(page, 'walls');
    const from = await page.evaluate(() => window.sfm.getCell(2, 2)!.wall);
    await page.getByTestId(`tex-${from}`).click({ button: 'right' });
    await page.getByText('Make an adjusted copy…').click();
    await expect(page.getByTestId('adjust-texture')).toBeVisible();
    await page.getByTestId('adjust-brightness').fill('30');
    await page.getByTestId('adjust-save').click();
    await expect(page.getByTestId('adjust-texture')).toBeHidden();
    const copy = await page.evaluate(() => window.sfm.art().find((a) => a.adjust)!);
    expect(copy.mime).toBe('image/png');
    const backup = await page.evaluate(() => window.sfm.backupFile());
    const files = await readZip(new Uint8Array(Buffer.from(backup.base64, 'base64')));
    const name = [...files.keys()].find((k) => k.endsWith(copy.file ?? copy.id))!;
    expect(name, 'the copy is in the backup').toBeTruthy();
    expect(Buffer.from(files.get(name)!.subarray(0, 8)).toString('latin1')).toBe('\x89PNG\r\n\x1a\n');

    // ---- export a small horror game for the web
    await page.evaluate(() => window.sfm.newProject('Night Shift', 'horror'));
    await expect(page.getByTestId('editor')).toBeVisible();
    await page.getByTestId('export-button').click();
    await expect(page.getByTestId('export-dialog')).toBeVisible();
    await page.getByTestId('export-platform-html').click();
    await expect(page.getByTestId('export-size')).toBeVisible({ timeout: 60_000 });
    const estimate = await page.getByTestId('export-size').innerText();
    const [download] = await Promise.all([page.waitForEvent('download', { timeout: 240_000 }), page.getByTestId('export-go').click()]);
    const file = join(out, download.suggestedFilename());
    await download.saveAs(file);
    await expect(page.getByTestId('export-done')).toContainText('Saved', { timeout: 60_000 });
    const app = statSync(SINGLE).size;
    const game = readFileSync(file, 'utf8');
    const pkg = /<script type="application\/x-sfm-game"[^>]*>[^<]*<\/script>/.exec(game)![0].length;
    const leftOut = game.split(LEFT_OUT).length - 1;
    // Before GEN-7 an export was the whole app plus the package.
    console.log(
      `[size] horror export: ${(game.length / MB).toFixed(2)} MB (the whole app plus the package would be ${((app + pkg) / MB).toFixed(2)} MB); ${leftOut} pictures left out; dialog said "${estimate}"`,
    );
    expect(game.length).toBeLessThan((app + pkg) * 0.5);
    expect(leftOut).toBeGreaterThan(1000);
    // The size the dialog promised is about right.
    const said = Number(/([\d.]+) MB/.exec(estimate)?.[1]) * MB;
    expect(Math.abs(said - game.length) / game.length, estimate).toBeLessThan(0.15);
    await page.keyboard.press('Escape');
    expect(errors).toEqual([]);

    // ---- the exported game, offline from file://: it plays, and nothing it uses is missing
    const gamePage = await ctx.newPage();
    const gameErrors = collectErrors(gamePage);
    const gameMissing = watchMissing(gamePage);
    await gamePage.goto(pathToFileURL(file).href);
    await expect(gamePage.getByTestId('title-screen')).toBeVisible({ timeout: 120_000 });
    await gamePage.getByTestId('title-new').click();
    await expect.poll(() => gamePage.evaluate(() => window.sfm.play.state()?.frames ?? 0), { timeout: 60_000 }).toBeGreaterThan(2);
    const played = await gamePage.evaluate(() => {
      const p = window.sfm.play;
      p.holdTime(true);
      const s0 = p.state()!;
      // Every weapon the player has, taken in hand with the number keys: drawn.
      const views: Record<string, string | null> = {};
      for (let n = 1; n <= 10; n++)
        for (let k = 0; k < 3; k++) {
          p.setCondition(200, 100);
          p.slot(n);
          const st = p.simulate({}, 0.6);
          views[st.weapon] = st.viewFrame;
        }
      const moved = p.simulate({ forward: 1 }, 1);
      return { health: s0.health, owned: s0.owned, views, frames: moved.frames, gpu: p.gpu() };
    });
    console.log('[size] exported game', JSON.stringify({ ...played, gpu: undefined, dropped: played.gpu.dropped }));
    expect(played.health).toBeGreaterThan(0);
    for (const w of played.owned) expect(played.views[w], `${w} in hand`).toMatch(new RegExp(`^${w}/`));
    expect(played.frames).toBeGreaterThan(2);
    expect(played.gpu.dropped).toBe(0);
    await gamePage.screenshot({ path: join(out, 'exported-game.png') });
    expect(gameMissing, 'missing pictures in the exported game').toEqual([]);
    expect(gameErrors).toEqual([]);
    // A weapon this game never gives really is not in it: given by a script, its picture is missing (and says so).
    const notGiven = await gamePage.evaluate(() => {
      const p = window.sfm.play;
      const never = (['plasma', 'minigun', 'rocket', 'sniper'] as const).find((w) => !p.state()!.owned.includes(w))!;
      p.give(never);
      for (let n = 1; n <= 10 && p.state()!.weapon !== never; n++)
        for (let k = 0; k < 3 && p.state()!.weapon !== never; k++) {
          p.setCondition(200, 100);
          p.slot(n);
          p.simulate({}, 0.6);
        }
      return { never, view: p.state()!.viewFrame };
    });
    expect(notGiven.view).toMatch(new RegExp(`^${notGiven.never}/`));
    await expect.poll(() => gameMissing.join('\n')).toContain(`no weapon picture called "${notGiven.view}"`);
    expect(net, 'network requests').toEqual([]);
  } finally {
    await ctx.close();
    rmSync(out, { recursive: true, force: true });
  }
});
