import { expect, test, type Page } from '@playwright/test';
import { collectErrors } from './helpers';

// The renderer: a graphics card reset, odd window sizes, cutscene cameras, big pictures, pictures
// that cannot be read, lamps behind walls, and maps with more pictures than a small card holds.

/** Keep every WebGL2 context the page makes, and the last viewports set. */
const INSTRUMENT = () => {
  const w = window as unknown as { __gl: { ctx: WebGL2RenderingContext[]; vp: number[][] } };
  w.__gl = { ctx: [], vp: [] };
  const gc = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, opts?: unknown) {
    const c = (gc as (t: string, o?: unknown) => RenderingContext | null).call(this, type, opts);
    if (type === 'webgl2' && c && !w.__gl.ctx.includes(c as WebGL2RenderingContext)) w.__gl.ctx.push(c as WebGL2RenderingContext);
    return c;
  } as typeof gc;
  const vp = WebGL2RenderingContext.prototype.viewport;
  WebGL2RenderingContext.prototype.viewport = function (x: number, y: number, ww: number, hh: number) {
    w.__gl.vp.push([x, y, ww, hh]);
    if (w.__gl.vp.length > 8) w.__gl.vp.shift();
    return vp.call(this, x, y, ww, hh);
  };
};

/** An empty project with one 10 x 10 room (cells 3..12) and the player at (4, 4) facing east. */
async function room(page: Page): Promise<void> {
  await page.addInitScript(INSTRUMENT);
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await page.evaluate(async () => {
    localStorage.setItem('sfm.play.touch', 'off');
    const sfm = window.sfm;
    await sfm.newProject('Renderer', 'empty');
    sfm.createRoom(2, 2, 12, 12);
    sfm.placePlayerStart(4, 4, 0);
  });
}

async function play(page: Page): Promise<void> {
  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  await page.evaluate(() => window.sfm.play.holdTime(true));
}

interface Picture {
  /** Mean brightness, 0 to 255, and the brightness at the centre of the screen. */
  mean: number;
  centre: number;
  /** Mean brightness of each cell of a 24 x 16 grid over the screen, top row first. */
  grid: number[];
  /** Pixels of the lamp sprite's yellow in the top half. */
  yellow: number;
  lost: boolean;
}

/** Draw one frame (without moving time on) and read the screen back. */
async function picture(page: Page): Promise<Picture> {
  return page.evaluate(() => {
    const w = window as unknown as { __gl: { ctx: WebGL2RenderingContext[] } };
    window.sfm.play.simulate({}, 0);
    const gl = w.__gl.ctx.at(-1)!;
    const c = gl.canvas as HTMLCanvasElement;
    const W = c.width;
    const H = c.height;
    const px = new Uint8Array(W * H * 4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, px);
    const lum = (x: number, y: number) => {
      const i = ((H - 1 - y) * W + x) * 4;
      return (px[i] + px[i + 1] + px[i + 2]) / 3;
    };
    const GW = 24;
    const GH = 16;
    const sums = new Array(GW * GH).fill(0);
    const counts = new Array(GW * GH).fill(0);
    let sum = 0;
    let yellow = 0;
    for (let y = 0; y < H; y += 2)
      for (let x = 0; x < W; x += 2) {
        const v = lum(x, y);
        sum += v;
        const k = Math.floor((y * GH) / H) * GW + Math.floor((x * GW) / W);
        sums[k] += v;
        counts[k]++;
        const i = ((H - 1 - y) * W + x) * 4;
        if (y < H / 2 && px[i] > 200 && px[i + 1] > 170 && px[i + 2] < px[i + 1]) yellow++;
      }
    return {
      mean: sum / (Math.ceil(W / 2) * Math.ceil(H / 2)),
      centre: lum(W >> 1, H >> 1),
      grid: sums.map((s, k) => s / Math.max(1, counts[k])),
      yellow,
      lost: gl.isContextLost(),
    };
  });
}

/** A graphics card reset: the browser loses the context, waits, then gives it back (only because the game asked for it). */
async function resetGpu(page: Page, waitMs = 200): Promise<{ lost: boolean; said: boolean }> {
  return page.evaluate(async (wait) => {
    const w = window as unknown as { __gl: { ctx: WebGL2RenderingContext[] } };
    const gl = w.__gl.ctx.at(-1)!;
    const ext = gl.getExtension('WEBGL_lose_context')!;
    const c = gl.canvas as HTMLCanvasElement;
    const restored = new Promise((r) => c.addEventListener('webglcontextrestored', r, { once: true }));
    ext.loseContext();
    await new Promise((r) => setTimeout(r, wait));
    const during = { lost: window.sfm.play.gpu().lost, said: !!document.querySelector('[data-testid=play-gpu-reset]') };
    ext.restoreContext();
    await Promise.race([restored, new Promise((r) => setTimeout(r, 3000))]);
    await new Promise((r) => setTimeout(r, 200));
    return during;
  }, waitMs);
}

/** The picture after a reset is the picture before it: the same brightness, and no part of the screen different. */
function same(before: Picture, after: Picture, what: string): void {
  expect(after.lost, what).toBe(false);
  expect(after.mean, `${what}: brightness`).toBeGreaterThan(before.mean * 0.8);
  expect(after.mean, `${what}: brightness`).toBeLessThan(before.mean * 1.2 + 1);
  const diffs = before.grid.map((v, k) => Math.abs(v - after.grid[k]));
  expect(Math.max(...diffs), `${what}: the most different part of the screen`).toBeLessThan(12);
}

/** The grid cells at the bottom middle of the screen, where the weapon in hand is drawn. */
const WEAPON_CELLS = [13, 14, 15, 16].flatMap((x) => [12, 13, 14, 15].map((y) => y * 24 + x));

/** The weapon in hand is drawn as before. */
function weaponSame(before: Picture, after: Picture, what: string): void {
  expect(Math.max(...WEAPON_CELLS.map((k) => Math.abs(before.grid[k] - after.grid[k]))), `${what}: the weapon in hand`).toBeLessThan(12);
}

test('after the graphics card resets (context lost, then given back) the whole game picture comes back', async ({ page }) => {
  const errors = collectErrors(page);
  await room(page);
  await play(page);
  // A lamp sprite ahead; walls, floor and ceiling all round (no sky); the weapon in hand.
  await page.evaluate(() => {
    window.sfm.play.addSprite(7.5, 4.5);
    window.sfm.play.face(0);
  });
  const before = await picture(page);
  expect(before.centre).toBeGreaterThan(8);
  expect(before.yellow).toBeGreaterThan(50);
  const during = await resetGpu(page, 700);
  // While it is gone the game waits and says what is happening.
  expect(during).toEqual({ lost: true, said: true });
  const after = await picture(page);
  same(before, after, 'after the reset');
  expect(after.centre, 'the wall ahead is drawn').toBeGreaterThan(8);
  expect(after.yellow, 'the lamp sprite is drawn').toBeGreaterThan(before.yellow * 0.8);
  weaponSame(before, after, 'after the reset');
  expect(await page.evaluate(() => window.sfm.play.gpu().lost)).toBe(false);
  await expect(page.getByTestId('play-gpu-reset')).toHaveCount(0);
  // And again (a second reset works as well as the first).
  await resetGpu(page);
  same(before, await picture(page), 'after a second reset');
  expect(errors).toEqual([]);
});

test('a graphics card reset during a cutscene, and on the death screen, gives the same picture back, weapon and all', async ({ page }) => {
  const errors = collectErrors(page);
  await room(page);
  const cut = await page.evaluate(() =>
    window.sfm.story.addCutscene('Look round', [
      { do: 'camera', floor: window.sfm.floors()[0].id, x: 10.5, y: 10.5, angle: 225, pitch: 0, seconds: 0.1 },
      { do: 'wait', seconds: 20 },
    ] as never),
  );
  await play(page);
  // The player's own view first, the weapon settled in hand, to compare with after the cutscene and after dying.
  await page.evaluate(() => {
    window.sfm.play.addSprite(7.5, 4.5);
    window.sfm.play.simulate({}, 1);
    window.sfm.play.teleport(4.5, 4.5);
    window.sfm.play.face(0);
  });
  const normal = await picture(page);
  expect(normal.yellow).toBeGreaterThan(50);
  await page.evaluate((id) => {
    window.sfm.play.playCutscene(id);
    window.sfm.play.simulate({}, 0.5);
  }, cut);
  const inCutscene = await picture(page);
  expect(inCutscene.centre).toBeGreaterThan(8);
  await resetGpu(page);
  same(inCutscene, await picture(page), 'in a cutscene');
  expect(await page.evaluate(() => window.sfm.play.state()!.story.cutscene)).toBeTruthy();
  // Once the cutscene is over: the player's view as before it, the weapon in hand and the sprite there.
  await page.evaluate(() => {
    window.sfm.play.skipCutscene();
    window.sfm.play.teleport(4.5, 4.5);
    window.sfm.play.face(0);
  });
  const back = await picture(page);
  same(normal, back, 'after the cutscene');
  weaponSame(normal, back, 'after the cutscene');
  expect(back.yellow, 'the lamp sprite after the cutscene').toBeGreaterThan(normal.yellow * 0.8);
  // The death screen.
  await page.evaluate(() => {
    window.sfm.play.damage(1000);
    window.sfm.play.simulate({}, 0.5);
  });
  expect(await page.evaluate(() => window.sfm.play.state()!.dead)).toBe(true);
  const dead = await picture(page);
  expect(dead.mean).toBeGreaterThan(4);
  await resetGpu(page);
  same(dead, await picture(page), 'on the death screen');
  // Playing again after dying: the weapon is in hand (once it has swung back into place: about three seconds).
  await page.evaluate(() => {
    window.sfm.play.restart();
    window.sfm.play.simulate({}, 1);
    window.sfm.play.teleport(4.5, 4.5);
    window.sfm.play.face(0);
    window.sfm.play.simulate({}, 4);
  });
  weaponSame(normal, await picture(page), 'after dying and starting again');
  expect(errors).toEqual([]);
});

/** A graphics card reset after which the card cannot build shaders any more (the browser gives the context back broken). */
async function resetGpuBroken(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const w = window as unknown as { __gl: { ctx: WebGL2RenderingContext[] } };
    const gl = w.__gl.ctx.at(-1)!;
    const ext = gl.getExtension('WEBGL_lose_context')!;
    const c = gl.canvas as HTMLCanvasElement;
    const restored = new Promise((r) => c.addEventListener('webglcontextrestored', r, { once: true }));
    ext.loseContext();
    await new Promise((r) => setTimeout(r, 100));
    (gl as unknown as { getShaderParameter: () => boolean }).getShaderParameter = () => false;
    ext.restoreContext();
    await Promise.race([restored, new Promise((r) => setTimeout(r, 3000))]);
    await new Promise((r) => setTimeout(r, 200));
  });
}

/** The card works again (undo resetGpuBroken). */
async function mendGpu(page: Page): Promise<void> {
  await page.evaluate(() => {
    const w = window as unknown as { __gl: { ctx: WebGL2RenderingContext[] } };
    delete (w.__gl.ctx.at(-1) as unknown as { getShaderParameter?: unknown }).getShaderParameter;
  });
}

test('if the graphics card comes back unable to draw, the player is told, and can try again or reload keeping the game', async ({ page }) => {
  const errors = collectErrors(page);
  await room(page);
  const project = await page.evaluate(async () => {
    await window.sfm.save();
    return window.sfm.getProject()!.id;
  });
  await play(page);
  await page.evaluate(() => {
    window.sfm.play.addSprite(7.5, 4.5);
    window.sfm.play.simulate({}, 1);
    window.sfm.play.teleport(4.5, 4.5);
    window.sfm.play.face(0);
  });
  const before = await picture(page);
  await resetGpuBroken(page);
  // Never a silent black screen: what happened and what to do, over the game.
  const failed = page.getByTestId('play-gpu-failed');
  await expect(failed).toBeVisible();
  await expect(failed).toContainText('The graphics card stopped working');
  await expect(failed).toContainText('reload the page');
  await expect(page.getByTestId('play-gpu-reset')).toHaveCount(0);
  expect(await page.evaluate(() => window.sfm.play.gpu())).toMatchObject({ lost: true, failed: true });
  // Trying again while the card is still broken: still told.
  await page.getByTestId('play-gpu-retry').click();
  await expect(failed).toBeVisible();
  // The card works again: trying again brings the whole picture back.
  await mendGpu(page);
  await page.getByTestId('play-gpu-retry').click();
  await expect(failed).toHaveCount(0);
  const after = await picture(page);
  same(before, after, 'after trying again');
  weaponSame(before, after, 'after trying again');
  expect(await page.evaluate(() => window.sfm.play.gpu())).toMatchObject({ lost: false, failed: false });

  // Broken again, somewhere else: reloading keeps where the player was, for the quick load after the reload.
  await page.evaluate(() => {
    window.sfm.play.teleport(9.5, 9.5);
    window.sfm.play.face(90);
  });
  await resetGpuBroken(page);
  await expect(failed).toBeVisible();
  await Promise.all([page.waitForEvent('load'), page.getByTestId('play-gpu-reload').click()]);
  // The page opens again (on the project, in the editor): play it.
  await page.waitForFunction(() => !!window.sfm);
  await page.evaluate((id) => window.sfm.openProject(id), project);
  await play(page);
  await expect(page.getByText('Your game from before the reload is kept')).toBeVisible();
  expect(await page.evaluate(() => window.sfm.play.state()!.x)).toBeCloseTo(4.5, 0);
  await page.getByTestId('play-pause').click();
  await page.getByTestId('play-quickload').click();
  const p = await page.evaluate(() => window.sfm.play.state()!);
  expect(p.x).toBeCloseTo(9.5, 3);
  expect(p.y).toBeCloseTo(9.5, 3);
  // The game goes on from there, drawn.
  expect((await picture(page)).mean).toBeGreaterThan(4);
  // Only the renderer's own report of the failure is in the console.
  expect(errors.filter((e) => !/could not be made again/.test(e))).toEqual([]);
});

test('if the browser never gives the picture back after a graphics card reset, the player is told after about 10 seconds', async ({ page }) => {
  const errors = collectErrors(page);
  await room(page);
  await play(page);
  await page.evaluate(() => {
    window.sfm.play.addSprite(7.5, 4.5);
    window.sfm.play.simulate({}, 1);
    window.sfm.play.teleport(4.5, 4.5);
    window.sfm.play.face(0);
  });
  const before = await picture(page);
  // The context is lost, and not given back. (A lost context has no extensions: keep it to give the context back later.)
  await page.evaluate(() => {
    const w = window as unknown as { __gl: { ctx: WebGL2RenderingContext[] }; __lose: WEBGL_lose_context };
    w.__lose = w.__gl.ctx.at(-1)!.getExtension('WEBGL_lose_context')!;
    w.__lose.loseContext();
  });
  await expect(page.getByTestId('play-gpu-reset')).toBeVisible();
  const failed = page.getByTestId('play-gpu-failed');
  await expect(failed).toHaveCount(0);
  await expect(failed).toBeVisible({ timeout: 15_000 });
  await expect(failed).toContainText('The graphics card stopped working');
  // RND-18: the message sits on its own solid card, so a menu under it never shows through its words.
  expect(await failed.locator('.play-gpu-failed-card').evaluate((e) => getComputedStyle(e).backgroundColor)).toMatch(/^rgb\(/);
  await expect(page.getByTestId('play-gpu-reset')).toHaveCount(0);
  await expect(page.getByTestId('play-gpu-reload')).toBeVisible();
  // Trying again while there is still no picture to draw on: still told.
  await page.getByTestId('play-gpu-retry').click();
  await expect(failed).toBeVisible();
  // The browser gives it back after all: the message goes and the whole picture is back.
  await page.evaluate(async () => {
    const w = window as unknown as { __gl: { ctx: WebGL2RenderingContext[] }; __lose: WEBGL_lose_context };
    const c = w.__gl.ctx.at(-1)!.canvas as HTMLCanvasElement;
    const restored = new Promise((r) => c.addEventListener('webglcontextrestored', r, { once: true }));
    w.__lose.restoreContext();
    await Promise.race([restored, new Promise((r) => setTimeout(r, 3000))]);
    await new Promise((r) => setTimeout(r, 200));
  });
  await expect(failed).toHaveCount(0);
  const after = await picture(page);
  same(before, after, 'after the picture came back');
  weaponSame(before, after, 'after the picture came back');
  expect(errors).toEqual([]);
});

/** The size of the off-screen picture and of the screen in the last frame drawn. */
async function sizes(page: Page): Promise<{ picture: number[]; canvas: number[] }> {
  return page.evaluate(() => {
    const w = window as unknown as { __gl: { ctx: WebGL2RenderingContext[]; vp: number[][] } };
    window.sfm.play.simulate({}, 0.05);
    const c = w.__gl.ctx.at(-1)!.canvas as HTMLCanvasElement;
    const vp = w.__gl.vp.slice(-2);
    return { picture: vp[0].slice(2), canvas: [c.width, c.height] };
  });
}

test('on a narrow, tall screen the low-resolution styles never draw a picture bigger than the screen', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await room(page);
  await play(page);
  for (const p of ['dos', 'enhanced', 'hires'] as const) {
    await page.evaluate((x) => window.sfm.play.setPreset(x), p);
    const s = await sizes(page);
    expect(s.picture[0], p).toBeLessThanOrEqual(s.canvas[0]);
    expect(s.picture[1], p).toBeLessThanOrEqual(s.canvas[1]);
  }
});

/** Draw a frame and count the lamp-yellow pixels in the top half of the screen (the weapon is at the bottom). */
async function lampPixels(page: Page): Promise<number> {
  return page.evaluate(() => {
    const w = window as unknown as { __gl: { ctx: WebGL2RenderingContext[] } };
    window.sfm.play.simulate({}, 0.05);
    const gl = w.__gl.ctx.at(-1)!;
    const c = gl.canvas as HTMLCanvasElement;
    const h = Math.floor(c.height / 2);
    const px = new Uint8Array(c.width * h * 4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.readPixels(0, c.height - h, c.width, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
    let n = 0;
    for (let i = 0; i < px.length; i += 4) if (px[i] > 200 && px[i + 1] > 170 && px[i + 2] < px[i + 1]) n++;
    return n;
  });
}

test('in a cutscene, sprites face the cutscene camera, not the player', async ({ page }) => {
  await room(page);
  // A cutscene camera 4 cells south of the lamp, looking north at it; the player stays at the start, facing east.
  const cut = await page.evaluate(() =>
    window.sfm.story.addCutscene('Look at the lamp', [
      { do: 'camera', floor: window.sfm.floors()[0].id, x: 7.5, y: 9.5, angle: 270, pitch: 0, seconds: 0.1 },
      { do: 'wait', seconds: 20 },
    ] as never),
  );
  await play(page);
  await page.evaluate(() => window.sfm.play.addSprite(7.5, 5.5));
  await page.evaluate(() => {
    window.sfm.play.teleport(7.5, 9.5);
    window.sfm.play.face(270);
  });
  const seenByPlayer = await lampPixels(page);
  await page.evaluate((id) => {
    window.sfm.play.teleport(4.5, 4.5);
    window.sfm.play.face(0);
    window.sfm.play.playCutscene(id);
    window.sfm.play.simulate({}, 0.5);
  }, cut);
  const seenInCutscene = await lampPixels(page);
  expect(seenByPlayer).toBeGreaterThan(50);
  expect(seenInCutscene).toBeGreaterThan(seenByPlayer * 0.5);
});

test('a window wider than the graphics card allows still shows the game', async ({ page }) => {
  await room(page);
  await play(page);
  const max = await page.evaluate(() => {
    const gl = (window as unknown as { __gl: { ctx: WebGL2RenderingContext[] } }).__gl.ctx.at(-1)!;
    return gl.getParameter(gl.MAX_TEXTURE_SIZE) as number;
  });
  await page.setViewportSize({ width: max + 100, height: 200 });
  await page.waitForTimeout(300);
  const out = await page.evaluate(() => {
    const w = window as unknown as { __gl: { ctx: WebGL2RenderingContext[] } };
    window.sfm.play.simulate({}, 0.05);
    const gl = w.__gl.ctx.at(-1)!;
    return { err: gl.getError(), sample: window.sfm.play.sample() };
  });
  expect(out.err).toBe(0);
  expect(out.sample.coverage).toBeGreaterThan(0.5);
});

test("a creator's 128-pixel sprite keeps its pixels in the game", async ({ page }) => {
  await room(page);
  // 128 x 128: even columns red, odd columns blue (each stripe one pixel wide).
  await page.evaluate(async () => {
    const rows = Array.from({ length: 128 }, () => Array.from({ length: 128 }, (_, x) => (x % 2 ? '#0000ff' : '#ff0000')));
    const id = await window.sfm.addArt('Stripes', 'sprite', rows);
    window.sfm.placeThing(7, 5, 'decoration', { props: { art: id! } });
  });
  await play(page);
  expect(await page.evaluate(() => window.sfm.play.gpu())).toMatchObject({ big: 1, bigSize: 128 });
  const counts = await page.evaluate(() => {
    const w = window as unknown as { __gl: { ctx: WebGL2RenderingContext[] } };
    window.sfm.play.teleport(7.5, 7.5);
    window.sfm.play.face(270);
    const gl = w.__gl.ctx.at(-1)!;
    const c = gl.canvas as HTMLCanvasElement;
    const h = Math.floor(c.height / 2);
    const px = new Uint8Array(c.width * h * 4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.readPixels(0, c.height - h, c.width, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
    let red = 0;
    let blue = 0;
    for (let i = 0; i < px.length; i += 4) {
      if (px[i] > 2 * px[i + 2] + 40 && px[i + 1] < 40) red++;
      if (px[i + 2] > 2 * px[i] + 40 && px[i + 1] < 40) blue++;
    }
    return { red, blue };
  });
  // Both colours were drawn in equal amounts; the game shows both, not one.
  expect(Math.min(counts.red, counts.blue)).toBeGreaterThan(Math.max(counts.red, counts.blue) * 0.25);
});

test('a picture that cannot be decoded is tried once, not again and again', async ({ page }) => {
  await room(page);
  const ids = await page.evaluate(async () => {
    const rows = Array.from({ length: 16 }, () => Array.from({ length: 16 }, () => '#ff0000'));
    const art = (await window.sfm.addArt('Red', 'sprite', rows))!;
    window.sfm.placeThing(7, 5, 'decoration', { props: { art } });
    await window.sfm.save();
    const p = window.sfm.getProject()!;
    return { project: p.id, file: p.assets.find((a) => a.id === art)!.file as string };
  });
  // Spoil the stored picture (as a damaged file, or a kind of picture this browser cannot read, would be).
  await page.evaluate(
    ({ project, file }) =>
      new Promise<void>((resolve, reject) => {
        const r = indexedDB.open('simple-fps-maker');
        r.onsuccess = () => {
          const tx = r.result.transaction('files', 'readwrite');
          tx.objectStore('files').put({ key: `${project}/${file}`, projectId: project, assetId: file, data: new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]) });
          tx.oncomplete = () => {
            r.result.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
        };
      }),
    ids,
  );
  // Count picture decodes from now on.
  await page.addInitScript(() => {
    const w = window as unknown as { __decodes: number };
    w.__decodes = 0;
    const cib = window.createImageBitmap;
    window.createImageBitmap = function (...a: unknown[]) {
      w.__decodes++;
      return (cib as (...x: unknown[]) => Promise<ImageBitmap>).apply(window, a);
    } as typeof createImageBitmap;
  });
  // Reload: the app opens the project again (by itself, or from the home page).
  await page.goto('/');
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
  if ((await page.evaluate(() => window.sfm.getProject()?.id)) !== ids.project) await page.evaluate((id) => window.sfm.openProject(id), ids.project);
  await expect(page.getByTestId('editor')).toBeVisible();
  await page.waitForTimeout(500);
  const a = await page.evaluate(() => (window as unknown as { __decodes: number }).__decodes);
  await page.waitForTimeout(2000);
  const b = await page.evaluate(() => (window as unknown as { __decodes: number }).__decodes);
  await play(page);
  expect((await page.evaluate(() => window.sfm.play.sample())).coverage).toBeGreaterThan(0.5);
  expect(b - a).toBeLessThan(3);
});

test("a lamp's light does not shine through a wall into the next room", async ({ page }) => {
  await page.addInitScript(INSTRUMENT);
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  // Room A (inside x 3..8) and room B (inside x 10..15) share the wall at x = 9. No door: they are sealed apart.
  await page.evaluate(async () => {
    localStorage.setItem('sfm.play.touch', 'off');
    const sfm = window.sfm;
    await sfm.newProject('Leak', 'empty');
    sfm.createRoom(2, 2, 8, 8);
    sfm.createRoom(9, 2, 8, 8);
    sfm.setEnvironment({ ambientLight: 0 });
    sfm.selectRoom(12, 5);
    sfm.setLight(10);
    sfm.placePlayerStart(14, 5, 180);
  });
  // Room B's west wall, and room A's east wall, without and with a work light in room A by that wall.
  const look = async () => {
    await play(page);
    const s = await page.evaluate(() => {
      window.sfm.play.teleport(13.5, 5.5);
      window.sfm.play.face(180);
      const b = window.sfm.play.sample().brightness;
      window.sfm.play.teleport(4.5, 5.5);
      window.sfm.play.face(0);
      return { b, a: window.sfm.play.sample().brightness };
    });
    await page.evaluate(() => window.sfm.play.stop());
    await expect(page.getByTestId('play-view')).toHaveCount(0);
    return s;
  };
  const dark = await look();
  await page.evaluate(() => window.sfm.placeThing(8, 5, 'decoration', { props: { art: 'deco_work_light' } }));
  const lamp = await look();
  // Room B stays as dark; room A, with the lamp, is lit.
  expect(lamp.b).toBeLessThan(dark.b * 1.2 + 0.01);
  expect(lamp.a).toBeGreaterThan(dark.a + 0.03);
});

test('a lamp downstairs does not light the room upstairs through the floor between them, however thin', async ({ page }) => {
  await page.addInitScript(INSTRUMENT);
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  // Three dark rooms side by side, 8, 9 and 10 steps high, each under a room on the floor above (at 10): a floor 2 steps
  // thick, 1 step thick, and none (the ceiling below is the floor above).
  const HEIGHTS = [8, 9, 10];
  await page.evaluate(async (heights) => {
    localStorage.setItem('sfm.play.touch', 'off');
    const sfm = window.sfm;
    await sfm.newProject('Storeys', 'empty');
    sfm.setEnvironment({ ambientLight: 0 });
    heights.forEach((h, i) => {
      sfm.createRoom(2 + i * 12, 2, 10, 10, { roomHeight: h });
      sfm.selectRoom(6 + i * 12, 6);
      sfm.setLight(10);
    });
    sfm.placePlayerStart(4, 4, 0);
    sfm.addFloor();
    heights.forEach((_, i) => {
      sfm.createRoom(2 + i * 12, 2, 10, 10);
      sfm.selectRoom(6 + i * 12, 6);
      sfm.setLight(10);
    });
    sfm.switchFloor(0);
  }, HEIGHTS);
  // Upstairs, looking down at the floor right above where the lamp goes; and downstairs, towards the lamp.
  const look = async () => {
    await play(page);
    const s = await page.evaluate(
      (n) =>
        Array.from({ length: n }, (_, i) => {
          window.sfm.play.teleport(6.5 + i * 12, 8.5, 1);
          window.sfm.play.face(270, -0.9);
          const up = window.sfm.play.sample().brightness;
          window.sfm.play.teleport(6.5 + i * 12, 8.5, 0);
          window.sfm.play.face(270, -0.5);
          return { up, down: window.sfm.play.sample().brightness };
        }),
      HEIGHTS.length,
    );
    await page.evaluate(() => window.sfm.play.stop());
    await expect(page.getByTestId('play-view')).toHaveCount(0);
    return s;
  };
  const dark = await look();
  await page.evaluate((n) => {
    for (let i = 0; i < n; i++) window.sfm.placeThing(6 + i * 12, 6, 'decoration', { props: { art: 'deco_work_light' } });
  }, HEIGHTS.length);
  const lamp = await look();
  HEIGHTS.forEach((h, i) => {
    // Downstairs is lit by the lamp; upstairs stays as dark.
    expect(lamp[i].down, `a room ${h} high`).toBeGreaterThan(dark[i].down + 0.03);
    expect(lamp[i].up, `above a room ${h} high`).toBeLessThan(dark[i].up * 1.2 + 0.01);
  });
});

/**
 * Lamps of sizes 1 to 4 (a Work light reaches 5 cells a size: 20 at size 4) in a room one wall high (a lamp of size 2 and
 * more is taller than it) and in a hall 40 steps high, with or without a storey above: each lights its own room, and
 * neither the room behind the wall beside it nor the room above.
 */
test('lamps of every size light their own room, and not the room behind the wall or the one above', async ({ page }) => {
  // About 40 seconds alone; much more when the computer is busy.
  test.setTimeout(360_000);
  await page.addInitScript(INSTRUMENT);
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  const SIZES = [1, 2, 3.5, 4];
  // For each size and room height: room A (with the lamp, by its east wall) and room B behind that wall, 7 x 7 cells each.
  // On the second map a storey is built above every room A: on the floor at 10 above a low room, at 40 above a hall.
  const setups = SIZES.flatMap((size) => [8, 40].map((height) => ({ size, height })));
  const results: { storey: boolean; size: number; height: number; dark: Record<string, number>; lamp: Record<string, number> }[] = [];
  for (const storey of [false, true]) {
    const layout = await page.evaluate(
      async ({ setups, storey }) => {
        localStorage.setItem('sfm.play.touch', 'off');
        const sfm = window.sfm;
        await sfm.newProject(storey ? 'Lamps with storeys' : 'Lamps', 'empty');
        sfm.setEnvironment({ ambientLight: 0 });
        const at = setups.map((_, i) => ({ ox: 1 + (i % 3) * 15, oy: 1 + Math.floor(i / 3) * 8 }));
        setups.forEach((s, i) => {
          const { ox, oy } = at[i];
          sfm.createRoom(ox, oy, 7, 7, { roomHeight: s.height });
          sfm.createRoom(ox + 6, oy, 7, 7, { roomHeight: s.height });
          for (const x of [ox + 3, ox + 9]) {
            sfm.selectRoom(x, oy + 3);
            sfm.setLight(10);
          }
        });
        sfm.placePlayerStart(at[0].ox + 2, at[0].oy + 2, 0);
        // Floors at 10, 20, 30 and 40: a room above each low room A on the first, above each hall A on the last.
        const floors: number[] = [];
        if (storey) {
          for (let f = 1; f <= 4; f++) sfm.addFloor();
          setups.forEach((s, i) => {
            const f = s.height === 8 ? 1 : 4;
            sfm.switchFloor(f);
            sfm.createRoom(at[i].ox, at[i].oy, 7, 7);
            sfm.selectRoom(at[i].ox + 3, at[i].oy + 3);
            sfm.setLight(10);
            floors[i] = f;
          });
          sfm.switchFloor(0);
        }
        return { at, floors };
      },
      { setups, storey },
    );
    // From inside room A, looking away from the lamp at its floor; from room B, at the wall the lamp is behind; from above, down.
    const look = async () => {
      await play(page);
      const s = await page.evaluate(
        ({ at, floors }) =>
          at.map(({ ox, oy }, i) => {
            const out: Record<string, number> = {};
            window.sfm.play.teleport(ox + 3.5, oy + 3.5);
            window.sfm.play.face(180, -0.6);
            out.own = window.sfm.play.sample().brightness;
            window.sfm.play.teleport(ox + 9.5, oy + 3.5);
            window.sfm.play.face(180, 0);
            out.behind = window.sfm.play.sample().brightness;
            if (floors[i] !== undefined) {
              window.sfm.play.teleport(ox + 3.5, oy + 3.5, floors[i]);
              window.sfm.play.face(0, -0.9);
              out.above = window.sfm.play.sample().brightness;
            }
            return out;
          }),
        layout,
      );
      await page.evaluate(() => window.sfm.play.stop());
      await expect(page.getByTestId('play-view')).toHaveCount(0);
      return s;
    };
    const dark = await look();
    await page.evaluate(
      ({ setups, at }) =>
        setups.forEach((s, i) => window.sfm.placeThing(at[i].ox + 5, at[i].oy + 3, 'decoration', { props: { art: 'deco_work_light', size: s.size } })),
      { setups, at: layout.at },
    );
    const lamp = await look();
    setups.forEach((s, i) => results.push({ storey, ...s, dark: dark[i], lamp: lamp[i] }));
  }
  console.log(
    results
      .map((r) => `${r.storey ? 'storey' : 'no storey'} size ${r.size} height ${r.height}: ${JSON.stringify(r.dark)} -> ${JSON.stringify(r.lamp)}`)
      .join('\n'),
  );
  for (const r of results) {
    const what = `size ${r.size} in a room ${r.height} high${r.storey ? ' under a storey' : ''}`;
    expect(r.lamp.own, `${what}: its own room is lit`).toBeGreaterThan(r.dark.own + 0.03);
    expect(r.lamp.behind, `${what}: the room behind the wall stays dark`).toBeLessThan(r.dark.behind * 1.2 + 0.01);
    if (r.storey) expect(r.lamp.above, `${what}: the room above stays dark`).toBeLessThan(r.dark.above * 1.2 + 0.01);
  }
});

/** The average colour (0-255) of a small box round the middle of the screen. */
async function middleColour(page: Page): Promise<{ r: number; g: number; b: number; lum: number }> {
  return page.evaluate(() => {
    const w = window as unknown as { __gl: { ctx: WebGL2RenderingContext[] } };
    window.sfm.play.simulate({}, 0);
    const gl = w.__gl.ctx.at(-1)!;
    const c = gl.canvas as HTMLCanvasElement;
    const W = Math.round(c.width * 0.08);
    const H = Math.round(c.height * 0.08);
    const px = new Uint8Array(W * H * 4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.readPixels(Math.round((c.width - W) / 2), Math.round((c.height - H) / 2), W, H, gl.RGBA, gl.UNSIGNED_BYTE, px);
    let r = 0;
    let g = 0;
    let b = 0;
    for (let i = 0; i < px.length; i += 4) {
      r += px[i];
      g += px[i + 1];
      b += px[i + 2];
    }
    const n = px.length / 4;
    return { r: r / n, g: g / n, b: b / n, lum: (r + g + b) / (3 * n) };
  });
}

/**
 * Rooms with the same plaster ceiling and the same light, side by side: A one wall high (8 steps), B two walls high (16),
 * C 10 high (its ceiling where the roof starts), and D 10 high under a room on the floor above (the ceiling is that room's
 * floor). Looking straight up at a mark in the middle of each ceiling, then at the plain ceiling there.
 */
test('a ceiling two walls high (or meeting the roof or the floor above) shows its own texture and light, not the sky, by day and by night', async ({
  page,
}) => {
  test.setTimeout(300_000);
  await page.addInitScript(INSTRUMENT);
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  const ROOMS = [
    { name: 'one wall high', x: 1, height: 8 },
    { name: 'two walls high', x: 11, height: 16 },
    { name: 'up to the roof', x: 21, height: 10 },
    { name: 'under the floor above', x: 31, height: 10 },
  ];
  // Where to stand so that the middle of the screen, looking up as far as the mouse goes, is the middle of the ceiling cell.
  const PITCH = 1.15;
  const EYE = 5;
  const spot = (r: (typeof ROOMS)[number]) => ({ x: r.x + 4.5 - (r.height - EYE) / 8 / Math.tan(PITCH), y: 5.5 });
  for (const sky of ['night', 'sunny'] as const) {
    await page.evaluate(
      async ({ sky, rooms }) => {
        localStorage.setItem('sfm.play.touch', 'off');
        const sfm = window.sfm;
        await sfm.newProject(`Ceilings ${sky}`, 'empty');
        sfm.setEnvironment({ sky, fogDensity: 0 });
        for (const r of rooms) {
          sfm.createRoom(r.x, 1, 9, 9, { ceiling: 'ceil_plaster', roomHeight: r.height });
          sfm.selectRoom(r.x + 4, 5);
          sfm.setLight(70);
        }
        sfm.placePlayerStart(4, 4, 0);
        sfm.addFloor();
        sfm.createRoom(31, 1, 9, 9, { floor: 'floor_wood_dark', ceiling: 'ceil_plaster' });
        sfm.selectRoom(35, 5);
        sfm.setLight(100);
        sfm.switchFloor(0);
      },
      { sky, rooms: ROOMS },
    );
    const look = async () => {
      await play(page);
      const out = [];
      for (const r of ROOMS) {
        const at = spot(r);
        await page.evaluate(
          ([x, y, p]) => {
            window.sfm.play.teleport(x, y);
            window.sfm.play.face(0, p);
          },
          [at.x, at.y, PITCH] as const,
        );
        out.push(await middleColour(page));
      }
      await page.evaluate(() => window.sfm.play.stop());
      await expect(page.getByTestId('play-view')).toHaveCount(0);
      return out;
    };
    const plain = await look();
    // A big mark on each ceiling, right above where the middle of the screen looks.
    await page.evaluate((rooms) => {
      for (const r of rooms) window.sfm.placeThing(r.x + 4, 5, 'decoration', { props: { art: 'scorch_ceiling', size: 2 } });
    }, ROOMS);
    const marked = await look();
    console.log(
      sky,
      ROOMS.map(
        (r, i) => `${r.name}: ceiling ${[plain[i].r, plain[i].g, plain[i].b].map(Math.round)}, mark ${[marked[i].r, marked[i].g, marked[i].b].map(Math.round)}`,
      ).join('; '),
    );
    const blue = (c: { r: number; g: number; b: number }) => c.b / Math.max(1, c.r + c.g + c.b);
    const [ref, refMark] = [plain[0], marked[0]];
    expect(ref.lum, `${sky}: the ceiling one wall high is lit`).toBeGreaterThan(20);
    ROOMS.forEach((r, i) => {
      if (i === 0) return;
      const what = `${sky}, the ceiling ${r.name}`;
      // The plaster as the room's light shows it (as in the room one wall high), not the sky or the outdoor roof.
      expect(plain[i].lum, `${what}: brightness`).toBeGreaterThan(ref.lum * 0.8);
      expect(plain[i].lum, `${what}: brightness`).toBeLessThan(ref.lum * 1.25);
      expect(Math.abs(blue(plain[i]) - blue(ref)), `${what}: colour`).toBeLessThan(0.03);
      // A mark is as much lighter or darker than the ceiling round it as it is one wall high.
      expect(marked[i].lum / plain[i].lum, `${what}: the mark against the ceiling`).toBeGreaterThan((refMark.lum / ref.lum) * 0.8);
      expect(marked[i].lum / plain[i].lum, `${what}: the mark against the ceiling`).toBeLessThan((refMark.lum / ref.lum) * 1.25);
    });
  }
});

/** Is the missing-picture checkerboard (magenta and black) in the middle of the screen? Counts its magenta pixels. */
async function checkerboard(page: Page): Promise<number> {
  return page.evaluate(() => {
    const w = window as unknown as { __gl: { ctx: WebGL2RenderingContext[] } };
    window.sfm.play.simulate({}, 0);
    const gl = w.__gl.ctx.at(-1)!;
    const c = gl.canvas as HTMLCanvasElement;
    const x0 = Math.floor(c.width / 3);
    const y0 = Math.floor(c.height * 0.2);
    const W = Math.floor(c.width / 3);
    const H = Math.floor(c.height * 0.6);
    const px = new Uint8Array(W * H * 4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.readPixels(x0, y0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, px);
    let n = 0;
    // The checkerboard's #c0208a, however it is lit: strong red, blue about three quarters of it, very little green.
    for (let i = 0; i < px.length; i += 4) {
      const [r, g, b] = [px[i], px[i + 1], px[i + 2]];
      if (r > 60 && g < r * 0.3 && b > r * 0.5 && b < r * 0.95) n++;
    }
    return n;
  });
}

test('a very busy map on a small graphics card draws every enemy (none a checkerboard), shrinking props first', async ({ page }) => {
  // About a minute on its own; a busy machine (other tests running) can take several times that.
  test.setTimeout(480_000);
  const errors = collectErrors(page);
  await page.addInitScript(INSTRUMENT);
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  const placed = await page.evaluate(async () => {
    localStorage.setItem('sfm.play.touch', 'off');
    const sfm = window.sfm;
    await sfm.newProject('Full house', 'empty');
    sfm.createRoom(1, 1, 46, 46);
    sfm.placePlayerStart(24, 24, 270);
    // The nine classic enemies and the 25 biggest library creatures, 4 cells apart in rows 6 apart.
    const classic = ['soldier', 'zombie', 'demon', 'skitter', 'boss', 'alien', 'gunner', 'hound', 'bloater'];
    const lib = sfm
      .creatures()
      .filter((c) => c.group !== 'people' && !classic.includes(c.id))
      .sort((a, b) => b.size - a.size)
      .slice(0, 25);
    const enemies = [...classic, ...lib.map((c) => c.id)].map((id, i) => ({ id, x: 3 + (i % 10) * 4, y: 3 + Math.floor(i / 10) * 6 }));
    for (const e of enemies) sfm.placeThing(e.x, e.y, `enemy_${e.id}` as never);
    // 60 library props.
    const props = sfm
      .props()
      .filter((p) => p.mount !== 'wall' && p.mount !== 'ceiling')
      .slice(0, 60);
    props.forEach((p, i) => sfm.placeThing(3 + (i % 20) * 2, 27 + Math.floor(i / 20) * 2, 'decoration', { props: { art: p.id } }));
    // Every placeable effect.
    const effects = sfm.effects();
    effects.forEach((e, i) => sfm.placeThing(3 + (i % 21) * 2, 34 + Math.floor(i / 21) * 2, 'decoration', { props: { art: e.id } }));
    // 30 of the creator's own sprites, each different.
    for (let k = 0; k < 30; k++) {
      const rows = Array.from({ length: 64 }, (_, y) =>
        Array.from({ length: 64 }, (_, x) =>
          Math.abs(x - 32) + Math.abs(y - 32) < 24
            ? `#${(((k * 37 + x * 3) % 200) + 40).toString(16).padStart(2, '0')}60${(y * 3 + 30).toString(16).padStart(2, '0')}`
            : '',
        ),
      );
      const id = await sfm.addArt(`Own ${k}`, 'sprite', rows);
      sfm.placeThing(3 + (k % 15) * 3, 40 + Math.floor(k / 15) * 3, 'decoration', { props: { art: id! } });
    }
    // 40 different wall textures, on the room's south wall (behind the player while the enemies are looked at: some have magenta paint).
    const walls = sfm
      .textures()
      .filter((t) => t.category === 'wall')
      .slice(0, 40);
    walls.forEach((t, i) => sfm.paint([{ x: 3 + i, y: 46 }], 'wall', t.id));
    return { enemies, props: props.length, effects: effects.length, walls: walls.length };
  });
  expect(placed.enemies.length).toBe(34);
  expect(placed.props).toBeGreaterThanOrEqual(40);
  expect(placed.effects).toBeGreaterThanOrEqual(40);

  /** For each enemy: stand 3 cells south of it, facing it, and count checkerboard pixels round the middle of the screen. */
  const lookAtEach = async () => {
    const out: Record<string, number> = {};
    for (const e of placed.enemies) {
      await page.evaluate(
        ([x, y]) => {
          window.sfm.play.teleport(x + 0.5, y + 3.5);
          window.sfm.play.face(270);
        },
        [e.x, e.y] as const,
      );
      out[e.id] = await checkerboard(page);
    }
    return out;
  };

  // The control: a card that holds far too few pictures, so many are missing; the checkerboard is seen.
  await page.evaluate(() => window.sfm.play.limitGpu({ layers: 2 }));
  await play(page);
  const starved = await lookAtEach();
  expect(Object.values(starved).filter((n) => n > 200).length, 'the checkerboard is seen when pictures are missing').toBeGreaterThan(10);
  await page.evaluate(() => window.sfm.play.stop());
  await expect(page.getByTestId('play-view')).toHaveCount(0);

  // A card that holds only 256 pictures in one texture array (WebGL 2's least).
  await page.evaluate(() => window.sfm.play.limitGpu({ layers: 256 }));
  await play(page);
  const gpu = await page.evaluate(() => window.sfm.play.gpu());
  console.log(`busy map on a 256-layer card: ${JSON.stringify(gpu)}`);
  expect(gpu.limit).toBe(256);
  expect(gpu.arrays.length).toBeGreaterThan(1);
  const st = await page.evaluate(() => window.sfm.play.state()!);
  expect(st.enemies.filter((e) => !e.loaded).map((e) => e.type)).toEqual([]);
  const seen = await lookAtEach();
  expect(Object.entries(seen).filter(([, n]) => n > 20)).toEqual([]);
  // Nothing left out at all here: props were shrunk instead, if anything had to give.
  expect(gpu.dropped).toBe(0);
  expect(st.props.filter((p) => !p.loaded).map((p) => p.art)).toEqual([]);
  await page.evaluate(() => window.sfm.play.limitGpu({ layers: null }));
  expect(errors).toEqual([]);
});

test('when only shrinking fits, big props are drawn as one smaller picture each (never a checkerboard)', async ({ page }) => {
  test.setTimeout(300_000);
  const errors = collectErrors(page);
  await page.addInitScript(INSTRUMENT);
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  // The 12 biggest standing props in a row, the player to the south.
  const props = await page.evaluate(async () => {
    localStorage.setItem('sfm.play.touch', 'off');
    const sfm = window.sfm;
    await sfm.newProject('Big props', 'empty');
    sfm.createRoom(1, 1, 40, 14);
    sfm.placePlayerStart(20, 11, 270);
    const list = sfm
      .props()
      .filter((p) => p.mount === 'stand')
      .sort((a, b) => b.size - a.size)
      .slice(0, 12);
    list.forEach((p, i) => sfm.placeThing(3 + i * 3, 4, 'decoration', { props: { art: p.id } }));
    return list.map((p, i) => ({ id: p.id, x: 3 + i * 3 }));
  });
  // How many layers the map takes in full, then a pretend card a little too small for that.
  await play(page);
  const full = await page.evaluate(() => window.sfm.play.gpu());
  await page.evaluate(() => window.sfm.play.stop());
  await expect(page.getByTestId('play-view')).toHaveCount(0);
  const layers = Math.floor((full.arrays.reduce((a, b) => a + b, 0) - 1) / 14) - 1;
  await page.evaluate((n) => window.sfm.play.limitGpu({ layers: n }), layers);
  await play(page);
  const gpu = await page.evaluate(() => window.sfm.play.gpu());
  expect(gpu.merged).toBeGreaterThan(0);
  expect(gpu.dropped).toBe(0);
  const st = await page.evaluate(() => window.sfm.play.state()!);
  expect(st.props.filter((p) => !p.loaded).map((p) => p.art)).toEqual([]);
  for (const p of props) {
    await page.evaluate((x) => {
      window.sfm.play.teleport(x + 0.5, 8.5);
      window.sfm.play.face(270);
    }, p.x);
    expect(await checkerboard(page), p.id).toBeLessThan(20);
  }
  await page.evaluate(() => window.sfm.play.limitGpu({ layers: null }));
  expect(errors).toEqual([]);
});

test('face() keeps the pitch within what the mouse can do', async ({ page }) => {
  await room(page);
  await play(page);
  const st = await page.evaluate(() => [window.sfm.play.face(0, Math.PI / 2).pitch, window.sfm.play.face(0, -9).pitch, window.sfm.play.face(0, 0.4).pitch]);
  expect(st[0]).toBeCloseTo(1.15, 5);
  expect(st[1]).toBeCloseTo(-1.15, 5);
  expect(st[2]).toBeCloseTo(0.4, 5);
  expect((await page.evaluate(() => window.sfm.play.sample())).coverage).toBeGreaterThan(0.3);
});
