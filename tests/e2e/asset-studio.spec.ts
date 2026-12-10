/**
 * The Asset Studio, used through its window: describe, read, change it with a follow-up, generate with the built-in
 * generators, approve, add to the library (never replacing anything), and the record of how each was made survives
 * saving and opening again. An image provider is simulated (a local web UI's API answered by the test), so the
 * provider path (confirmation first, the request, background removal, fitting) is checked without a real service.
 */
import { expect, test, type Browser, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { deflateSync } from 'node:zlib';
import { collectErrors, openTab } from './helpers';

/**
 * Load the page again and open the project. The app may open the last project by itself (Settings: reopen last), so
 * the home screen can be gone before a check sees it: open it only when it is not open already.
 */
async function reopen(page: Page, id: string): Promise<void> {
  await page.reload();
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
  await expect.poll(() => page.evaluate(() => typeof window.sfm?.getProject === 'function')).toBe(true);
  if ((await page.evaluate(() => window.sfm.getProject()?.id ?? null)) !== id) await page.evaluate((pid) => window.sfm.openProject(pid), id);
  await expect(page.getByTestId('editor')).toBeVisible();
  expect(await page.evaluate(() => window.sfm.getProject()?.id)).toBe(id);
}

/** A PNG: a red square on a flat blue background (what an image provider draws on), w×h. */
function png(w: number, h: number): Buffer {
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 4 + 1)] = 0;
    for (let x = 0; x < w; x++) {
      const i = y * (w * 4 + 1) + 1 + x * 4;
      const inside = x > w * 0.3 && x < w * 0.7 && y > h * 0.25 && y < h * 0.85;
      raw[i] = inside ? 200 : 40;
      raw[i + 1] = inside ? 30 : 70;
      raw[i + 2] = inside ? 30 : 200;
      raw[i + 3] = 255;
    }
  }
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (b: Buffer) => {
    let c = 0xffffffff;
    for (const v of b) c = crcTable[(c ^ v) & 255] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const c = Buffer.alloc(4);
    c.writeUInt32BE(crc(td));
    return Buffer.concat([len, td, c]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

async function openStudio(page: Page, name: string): Promise<void> {
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await page.evaluate(async (n) => {
    localStorage.removeItem('sfm.assetgen.desc');
    localStorage.removeItem('sfm.assetgen.settings');
    localStorage.removeItem('sfm.assetgen.lock');
    localStorage.removeItem('sfm.assetgen.providers');
    localStorage.removeItem('sfm.assetgen.engine');
    localStorage.removeItem('sfm.charstudio.last');
    await window.sfm.newProject(n, 'empty');
  }, name);
  await expect(page.getByTestId('editor')).toBeVisible();
  await openTab(page, 'library');
  await page.getByTestId('lib-asset-studio').click();
  await expect(page.getByTestId('asset-studio')).toBeVisible();
}

test('describe, change, generate with the built-in generators, approve and add; nothing is replaced, and it is all kept', async ({ page }) => {
  const errors = collectErrors(page);
  await openStudio(page, 'Asset studio');
  await page.getByTestId('as-describe').fill('3 concrete wall textures and 2 rusted metal floor textures, 64 px, 1990s, worn');
  await page.getByTestId('as-read').click();
  const understood = page.getByTestId('as-understood');
  await expect(understood).toContainText('3 × Concrete');
  await expect(understood).toContainText('2 × Rust');
  // A follow-up changes what was understood instead of starting over.
  await page.getByTestId('as-refine').fill('make them darker');
  await page.getByTestId('as-refine-apply').click();
  await expect(page.getByTestId('as-changes')).toContainText('Darker');
  await expect(understood).toContainText('3 × Concrete');
  await expect(page.getByTestId('as-plan')).toContainText('5 assets × 1 variation: 5 by the built-in generators');
  await page.getByTestId('as-generate').click();
  await expect(page.locator('[data-testid^="as-job-"][data-status="done"]')).toHaveCount(5, { timeout: 30_000 });
  // Every result is shown, and only kept ones are added.
  const first = page.locator('[data-testid^="as-approve-"]').first();
  await first.uncheck();
  await expect(page.getByTestId('as-add')).toContainText('Add 4');
  await page.getByTestId('as-add').click();
  await expect(page.getByTestId('as-message')).toContainText('Added 4 assets to the library');
  const made = await page.evaluate(() => window.sfm.getProject()!.assets.filter((a) => a.gen));
  expect(made).toHaveLength(4);
  expect(made.every((a) => a.kind === 'texture' && a.width === 64 && a.height === 64)).toBe(true);
  expect(made.filter((a) => a.category === 'floor').length + made.filter((a) => a.category === 'wall').length).toBe(4);
  expect(made.every((a) => a.gen!.route === 'material' && a.gen!.item)).toBe(true);
  // The same again: the earlier results stay listed (4 in the library, the unticked one still there), new names, nothing replaced.
  await page.getByTestId('as-generate').click();
  await expect(page.locator('[data-testid^="as-job-"][data-status="added"]')).toHaveCount(4);
  await expect(page.locator('[data-testid^="as-job-"][data-status="done"]')).toHaveCount(6, { timeout: 30_000 });
  await expect(page.getByTestId('as-add')).toContainText('Add 5');
  await page.getByTestId('as-allow-alike').check();
  await page.getByTestId('as-add').click();
  await expect(page.getByTestId('as-message')).toContainText('Added 5 assets');
  const all = await page.evaluate(() => window.sfm.getProject()!.assets.filter((a) => a.gen).map((a) => ({ id: a.id, name: a.name })));
  expect(all).toHaveLength(9);
  expect(new Set(all.map((a) => a.name.toLowerCase())).size).toBe(9);
  expect(all.slice(0, 4).map((a) => a.id)).toEqual(made.map((a) => a.id));
  // Saved and opened again: the textures and how they were made are kept, and they can be painted.
  const id = await page.evaluate(async () => {
    await window.sfm.save();
    return window.sfm.getProject()!.id;
  });
  await reopen(page, id);
  const back = await page.evaluate(() => window.sfm.getProject()!.assets.filter((a) => a.gen).map((a) => ({ name: a.name, gen: a.gen })));
  expect(back).toHaveLength(9);
  expect(back[0].gen!.collection).toBeTruthy();
  expect(errors).toEqual([]);
});

test('assets no built-in generator can draw are named with the reason, never pretended', async ({ page }) => {
  const errors = collectErrors(page);
  await openStudio(page, 'Asset studio honest');
  // A weapon picture: no built-in generator draws one (characters are drawn built-in since 2026-12-10, see below).
  await page.getByTestId('as-describe').fill('a pump shotgun, and 2 rusty barrels');
  await page.getByTestId('as-read').click();
  await expect(page.getByTestId('as-plan')).toContainText('cannot be made now');
  await expect(page.getByTestId('as-cannot')).toContainText('Set up an image provider');
  await expect(page.getByTestId('as-providers')).toHaveCount(0);
  await page.getByTestId('as-tab-providers').click();
  await expect(page.getByTestId('as-providers')).toContainText('None comes with the app');
  expect(errors).toEqual([]);
});

test('an image provider (simulated): asked only after confirming, its picture cut out and fitted', async ({ page }) => {
  const errors = collectErrors(page);
  const asked: { url: string; body: Record<string, unknown> }[] = [];
  await page.route('http://127.0.0.1:7860/**', async (route) => {
    const url = route.request().url();
    if (url.endsWith('/sdapi/v1/sd-models')) return route.fulfill({ json: [{ model_name: 'test-model' }], headers: { 'Access-Control-Allow-Origin': '*' } });
    if (url.endsWith('/sdapi/v1/txt2img')) {
      asked.push({ url, body: route.request().postDataJSON() });
      return route.fulfill({ json: { images: [png(512, 512).toString('base64')] }, headers: { 'Access-Control-Allow-Origin': '*' } });
    }
    return route.fulfill({ status: 404 });
  });
  await openStudio(page, 'Asset studio provider');
  await page.getByTestId('as-tab-providers').click();
  await page.getByTestId('as-prov-kind').selectOption('a1111');
  await page.getByTestId('as-prov-add').click();
  const prov = page.locator('[data-testid^="as-prov-test-"]').first();
  await prov.click();
  await expect(page.getByTestId('as-providers')).toContainText('It answers. 1 model installed.');
  await page.getByTestId('as-describe').fill('a mutated laboratory creature, 64 px');
  // Creatures are drawn built-in since 2026-12-10: here the provider is chosen for everything, as a creator would.
  await page.getByTestId('as-engine').selectOption({ index: 2 });
  await page.getByTestId('as-read').click();
  await expect(page.getByTestId('as-plan')).toContainText('1 by an image provider');
  await page.getByTestId('as-generate').click();
  // Nothing is sent before the owner says so.
  await expect(page.getByTestId('as-confirm')).toContainText('for 1 image');
  expect(asked).toHaveLength(0);
  await page.getByTestId('as-confirm-go').click();
  await expect(page.locator('[data-testid^="as-job-"][data-status="done"]')).toHaveCount(1, { timeout: 30_000 });
  expect(asked).toHaveLength(1);
  expect(String(asked[0].body.prompt)).toMatch(/mutated laboratory creature/);
  expect(String(asked[0].body.negative_prompt)).toMatch(/watermark/);
  // The flat blue background was taken away (the corner is see-through) and the red shape kept, fitted into 64 px.
  const px = await page.locator('[data-testid^="as-preview-"]').first().evaluate((c: HTMLCanvasElement) => {
    const g = c.getContext('2d')!;
    const at = (x: number, y: number) => Array.from(g.getImageData(x, y, 1, 1).data);
    return { w: c.width, h: c.height, corner: at(0, 0), middle: at(c.width >> 1, c.height >> 1) };
  });
  expect(px.w).toBe(64);
  expect(px.corner[3]).toBe(0);
  expect(px.middle[3]).toBe(255);
  expect(px.middle[0]).toBeGreaterThan(px.middle[2]);
  await page.getByTestId('as-add').click();
  await expect(page.getByTestId('as-message')).toContainText('Added 1 asset');
  const a = await page.evaluate(() => window.sfm.getProject()!.assets.find((x) => x.gen));
  expect(a!.kind).toBe('sprite');
  expect(a!.gen!.route).toBe('provider');
  expect(a!.gen!.prompt).toMatch(/creature/);
  // The key was never put in the project.
  expect(JSON.stringify(await page.evaluate(() => window.sfm.getProject()))).not.toMatch(/127\.0\.0\.1:7860/);
  expect(errors).toEqual([]);
});

test('characters are drawn by the built-in character drawer: "a man", from every side, animated, with its settings kept', async ({ page }) => {
  const errors = collectErrors(page);
  await openStudio(page, 'Asset studio characters');
  await page.getByTestId('as-describe').fill('a man');
  await page.getByTestId('as-read').click();
  await expect(page.getByTestId('as-plan')).toContainText('built-in');
  await expect(page.getByTestId('as-generate')).toBeEnabled();
  await page.getByTestId('as-generate').click();
  await expect(page.locator('[data-testid^="as-job-"][data-status="done"]')).toHaveCount(1, { timeout: 60_000 });
  await page.getByTestId('as-add').click();
  await expect(page.getByTestId('as-message')).toContainText('Added 1 asset');
  const a = await page.evaluate(() => window.sfm.getProject()!.assets.find((x) => x.gen));
  expect(a!.kind).toBe('sprite');
  expect(a!.gen!.route).toBe('character');
  expect(a!.gen!.character!.presentation).toBe('masculine');
  const names = a!.sheet!.animations.map((x) => x.name);
  for (const n of ['idle', 'walk', 'walk-front-side', 'walk-side', 'walk-back-side', 'walk-back', 'pain', 'death']) expect(names).toContain(n);
  expect(errors).toEqual([]);
});

test('the Characters tab: describe, draw, add, use as an enemy in the game; a new skin keeping edits is a new asset', async ({ page }) => {
  const errors = collectErrors(page);
  await openStudio(page, 'Characters tab');
  await page.evaluate(() => {
    window.sfm.createRoom(2, 2, 16, 9);
    window.sfm.placePlayerStart(4, 6, 0);
    window.sfm.placeThing(9, 6, 'enemy_zombie', { angle: 180 });
  });
  await page.getByTestId('as-tab-characters').click();
  await page.getByTestId('cs-describe').fill('a zombie in a lab coat');
  await page.getByTestId('cs-read').click();
  // The reader names its starting look in its own words ("Started from: Standard zombie."): a zombie, whatever the case.
  await expect(page.getByTestId('cs-understood')).toContainText(/zombie/i);
  await page.getByTestId('cs-draw').click();
  await expect(page.getByTestId('cs-again-anim')).toBeVisible({ timeout: 60_000 });
  await page.getByTestId('cs-add').click();
  await expect(page.getByTestId('cs-use')).toBeVisible({ timeout: 30_000 });
  await page.getByTestId('cs-use-look').selectOption('enemy_zombie');
  await page.getByTestId('cs-use-look-go').click();
  const first = await page.evaluate(() => window.sfm.getProject()!.assets.find((x) => x.gen?.character)!);
  expect(first.gen!.route).toBe('character');
  expect(await page.evaluate(() => window.sfm.getProject()!.settings.looks?.enemy_zombie)).toBe(first.id);

  // Reopened with another skin tone, keeping hand edits: added as a second asset, the first untouched.
  await page.getByTestId('cs-open').selectOption(first.id);
  await page.getByTestId('cs-skin-skin2').click();
  await page.getByTestId('cs-keep-edits').click();
  await page.getByTestId('cs-add').click();
  await expect.poll(() => page.evaluate(() => window.sfm.getProject()!.assets.filter((x) => x.gen?.character).length)).toBe(2);
  const after = await page.evaluate((id) => window.sfm.getProject()!.assets.find((x) => x.id === id)!.gen!.character!.skin, first.id);
  expect(after).toBe(first.gen!.character!.skin);

  // The game draws the character's own frames for the zombie.
  await page.getByTestId('as-close').click();
  expect(await page.evaluate(() => window.sfm.play.start(20_000))).toBe(true);
  await expect
    .poll(() => page.evaluate(() => window.sfm.play.state()?.enemies.find((e) => e.type === 'zombie')?.frame ?? ''), { timeout: 10_000 })
    .toContain(first.id);
  expect(errors).toEqual([]);
});

// ---------------------------------------------------------------- a sky picture for the map

type Rgb = [number, number, number];
const apart = (a: Rgb, b: Rgb) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]);

/** Look up at the open sky and read the colour in the middle of the picture. */
async function skyColour(page: Page): Promise<Rgb> {
  return page.evaluate(() => {
    window.sfm.play.face(0, 0.9);
    window.sfm.play.simulate({}, 0.05);
    return window.sfm.play.sample().center as [number, number, number];
  });
}
async function playHere(page: Page): Promise<Rgb> {
  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  await expect(page.getByTestId('play-view')).toBeVisible();
  await page.evaluate(() => window.sfm.play.holdTime(true));
  const c = await skyColour(page);
  await page.evaluate(() => window.sfm.play.stop());
  await expect(page.getByTestId('editor')).toBeVisible();
  return c;
}
async function offlineSky(browser: Browser, file: string): Promise<{ colour: Rgb; errors: string[]; requests: string[] }> {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await ctx.setOffline(true);
  const game = await ctx.newPage();
  const errors = collectErrors(game);
  const requests: string[] = [];
  game.on('request', (r) => {
    if (!/^(file|data|blob):/.test(r.url())) requests.push(r.url());
  });
  await game.addInitScript(() => localStorage.setItem('sfm.play.touch', 'off'));
  await game.goto(pathToFileURL(file).href);
  await expect(game.getByTestId('title-screen')).toBeVisible({ timeout: 60_000 });
  await game.getByTestId('title-new').click();
  await expect
    .poll(() => game.evaluate(() => (window.sfm.play.state()?.frames ?? 0) > 2 && !document.querySelector('[data-testid="title-screen"],[data-testid="episode-card"],[data-testid="story-sequence"]')), { timeout: 60_000 })
    .toBe(true);
  await game.evaluate(() => window.sfm.play.holdTime(true));
  const colour = await skyColour(game);
  await ctx.close();
  return { colour, errors, requests };
}

test('a sky made in the Asset Studio becomes the map sky: drawn in the game, taken off again, kept, exported and offline', async ({ page, browser }) => {
  test.setTimeout(300_000);
  const errors = collectErrors(page);
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await page.evaluate(async () => {
    for (const k of ['desc', 'settings', 'lock', 'providers', 'engine']) localStorage.removeItem(`sfm.assetgen.${k}`);
    localStorage.setItem('sfm.play.touch', 'off');
    await window.sfm.newProject('Asset studio sky', 'empty');
    window.sfm.createRoom(4, 4, 20, 10, { ceiling: 'sky' });
    window.sfm.placePlayerStart(7, 8, 0);
  });
  await expect(page.getByTestId('editor')).toBeVisible();
  const drawn = await playHere(page);

  // Made in the Asset Studio: a sky picture, 4 wide to 1 high, in the library's Skies.
  await openTab(page, 'library');
  await page.getByTestId('lib-asset-studio').click();
  await page.getByTestId('as-describe').fill('a sunset sky');
  await page.getByTestId('as-read').click();
  await expect(page.getByTestId('as-plan')).toContainText('1 asset × 1 variation: 1 by the built-in generators');
  await page.getByTestId('as-generate').click();
  await expect(page.locator('[data-testid^="as-job-"][data-status="done"]')).toHaveCount(1, { timeout: 30_000 });
  await page.getByTestId('as-add').click();
  await expect(page.getByTestId('as-message')).toContainText('Added 1 asset');
  const sky = await page.evaluate(() => window.sfm.getProject()!.assets.find((a) => a.gen)!);
  expect(sky.kind).toBe('sky');
  expect(sky.width).toBe(sky.height! * 4);
  expect(sky.gen!.route).toBe('sky');
  await page.getByTestId('as-close').click();
  await expect(page.getByTestId(`art-${sky.id}`)).toBeVisible();

  // Put up as the map's sky: the game draws it instead of the drawn sky; taken off, the drawn sky is back.
  await page.keyboard.press('Escape');
  await page.getByTestId('prop-sky-picture').selectOption(sky.id);
  expect(await page.evaluate(() => window.sfm.getLevel()!.environment.skyPicture)).toBe(sky.id);
  const pictured = await playHere(page);
  // A picture of it for people to look at (the horizon two thirds of the way down, the right way up).
  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  await page.evaluate(() => {
    window.sfm.play.holdTime(true);
    window.sfm.play.face(0.6, 0.3);
    window.sfm.play.simulate({}, 0.05);
  });
  await page.screenshot({ path: resolve('.agents/asset-studio/sky-in-game.png') });
  await page.evaluate(() => window.sfm.play.stop());
  await expect(page.getByTestId('editor')).toBeVisible();
  expect(apart(pictured, drawn), `drawn ${drawn} vs picture ${pictured}`).toBeGreaterThan(40);
  await page.keyboard.press('Escape');
  await page.getByTestId('prop-sky-picture').selectOption('');
  expect(await page.evaluate(() => window.sfm.getLevel()!.environment.skyPicture)).toBeUndefined();
  expect(apart(await playHere(page), drawn)).toBeLessThan(20);
  await page.keyboard.press('Escape');
  await page.getByTestId('prop-sky-picture').selectOption(sky.id);

  // Saved and opened again: the picture loads (it used to be fetched as a sound) and the map still uses it.
  const id = await page.evaluate(async () => {
    await window.sfm.save();
    return window.sfm.getProject()!.id;
  });
  await reopen(page, id);
  expect(await page.evaluate(() => window.sfm.getLevel()!.environment.skyPicture)).toBe(sky.id);
  expect(apart(await playHere(page), pictured)).toBeLessThan(20);

  // Exported as one HTML file and played offline: the same sky, nothing fetched.
  const out = resolve('.agents/asset-studio/exports');
  mkdirSync(out, { recursive: true });
  await page.getByTestId('export-button').click();
  await page.getByTestId('export-platform-html').click();
  const [download] = await Promise.all([page.waitForEvent('download', { timeout: 90_000 }), page.getByTestId('export-go').click()]);
  const file = resolve(out, 'Sky picture.html');
  await download.saveAs(file);
  const exported = await offlineSky(browser, file);
  expect(apart(exported.colour, pictured), `exported ${exported.colour} vs editor ${pictured}`).toBeLessThan(20);
  expect(exported.requests).toEqual([]);
  expect(exported.errors).toEqual([]);
  expect(errors).toEqual([]);
});
