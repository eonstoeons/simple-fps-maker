/**
 * critic5-rcw probes (not held-out tests): graphics-card resets in many situations, with screenshots.
 * Writes .agents/critic5-rcw/shots/render-*.png and logs JSON.
 */
import { mkdirSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { collectErrors } from './helpers';

const SHOTS = '.agents/critic5-rcw/shots';
mkdirSync(SHOTS, { recursive: true });

const INSTRUMENT = () => {
  const w = window as unknown as { __gl: { ctx: WebGL2RenderingContext[] } };
  w.__gl = { ctx: [] };
  const gc = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, opts?: unknown) {
    const c = (gc as (t: string, o?: unknown) => RenderingContext | null).call(this, type, opts);
    if (type === 'webgl2' && c && !w.__gl.ctx.includes(c as WebGL2RenderingContext)) w.__gl.ctx.push(c as WebGL2RenderingContext);
    return c;
  } as typeof gc;
};

async function mean(page: Page, draw = true): Promise<{ mean: number; lost: boolean }> {
  return page.evaluate((draw) => {
    const gl = (window as unknown as { __gl: { ctx: WebGL2RenderingContext[] } }).__gl.ctx.at(-1)!;
    if (draw) window.sfm.play.simulate({}, 0);
    const W = gl.drawingBufferWidth;
    const H = gl.drawingBufferHeight;
    const px = new Uint8Array(W * H * 4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, px);
    let s = 0;
    for (let i = 0; i < px.length; i += 16) s += px[i] + px[i + 1] + px[i + 2];
    return { mean: s / (px.length / 16) / 3, lost: gl.isContextLost() };
  }, draw);
}

/** Lose the context; optionally give it back after waitMs. */
async function lose(page: Page, waitMs: number, giveBack = true): Promise<boolean> {
  return page.evaluate(
    async ([wait, back]) => {
      const w = window as unknown as { __gl: { ctx: WebGL2RenderingContext[] }; __lose?: WEBGL_lose_context };
      const gl = w.__gl.ctx.at(-1)!;
      const ext = gl.getExtension('WEBGL_lose_context')!;
      w.__lose = ext;
      const c = gl.canvas as HTMLCanvasElement;
      const restored = new Promise<boolean>((r) => c.addEventListener('webglcontextrestored', () => r(true), { once: true }));
      ext.loseContext();
      if (!back) return true;
      await new Promise((r) => setTimeout(r, wait as number));
      ext.restoreContext();
      const ok = await Promise.race([restored, new Promise<boolean>((r) => setTimeout(() => r(false), 4000))]);
      await new Promise((r) => setTimeout(r, 150));
      return ok;
    },
    [waitMs, giveBack] as const,
  );
}

async function giveBack(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const w = window as unknown as { __gl: { ctx: WebGL2RenderingContext[] }; __lose: WEBGL_lose_context };
    const c = w.__gl.ctx.at(-1)!.canvas as HTMLCanvasElement;
    const restored = new Promise((r) => c.addEventListener('webglcontextrestored', r, { once: true }));
    w.__lose.restoreContext();
    await Promise.race([restored, new Promise((r) => setTimeout(r, 3000))]);
    await new Promise((r) => setTimeout(r, 200));
  });
}

async function fightRoom(page: Page, name: string): Promise<void> {
  await page.addInitScript(INSTRUMENT);
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await page.evaluate(async (name) => {
    const sfm = window.sfm;
    await sfm.newProject(name, 'empty');
    sfm.createRoom(2, 2, 16, 12, { wall: 'wall_brick' });
    sfm.placePlayerStart(4, 8, 0);
    for (const [x, y] of [
      [12, 5],
      [13, 8],
      [12, 11],
      [15, 7],
    ])
      sfm.placeThing(x, y, 'enemy_soldier', { angle: 180 });
    sfm.placeThing(9, 5, 'decoration', { props: { art: 'deco_work_light' } });
    sfm.placeThing(9, 11, 'decoration', { props: { art: 'deco_barrel' } });
    sfm.setGameSettings({ player: { startAmmo: { bullets: 400 } }, weapons: { rifle: { start: true } } } as never);
  }, name);
}

test('R1 mid-fight: five resets in a row with time running; the game waits while lost and comes back each time', async ({ page }) => {
  test.setTimeout(180_000);
  const errors = collectErrors(page);
  await page.evaluate(() => localStorage.setItem('sfm.play.touch', 'off')).catch(() => {});
  await fightRoom(page, 'Fight reset');
  await page.evaluate(() => localStorage.setItem('sfm.play.touch', 'off'));
  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  await expect(page.getByTestId('play-view')).toBeVisible();
  await page.evaluate(() => {
    window.sfm.play.setCondition(200, 100);
    window.sfm.play.wakeAll();
    window.sfm.play.simulate({ weapon: 'rifle' }, 0.4);
  });
  await page.waitForTimeout(800);
  const out: unknown[] = [];
  for (const wait of [50, 400, 900, 0, 1500]) {
    // Fire while they fight.
    await page.evaluate(() => window.sfm.play.fire(0.3));
    const before = await page.evaluate(() => {
      const s = window.sfm.play.state()!;
      return { t: s.time, h: s.health, e: s.enemies.map((e) => [Math.round(e.x * 100), Math.round(e.y * 100), e.health]) };
    });
    // Lost, held for `wait` ms; the game state is read while lost (time must not run).
    const during = await page.evaluate(async (wait) => {
      const w = window as unknown as { __gl: { ctx: WebGL2RenderingContext[] }; __lose?: WEBGL_lose_context };
      const gl = w.__gl.ctx.at(-1)!;
      const ext = gl.getExtension('WEBGL_lose_context')!;
      const c = gl.canvas as HTMLCanvasElement;
      const restored = new Promise<boolean>((r) => c.addEventListener('webglcontextrestored', () => r(true), { once: true }));
      ext.loseContext();
      await new Promise((r) => setTimeout(r, wait));
      const s = window.sfm.play.state()!;
      const mid = { t: s.time, h: s.health, e: s.enemies.map((e) => [Math.round(e.x * 100), Math.round(e.y * 100), e.health]), lost: window.sfm.play.gpu().lost };
      ext.restoreContext();
      const ok = await Promise.race([restored, new Promise<boolean>((r) => setTimeout(() => r(false), 4000))]);
      await new Promise((r) => setTimeout(r, 300));
      return { ok, mid };
    }, wait);
    const after = await page.evaluate(() => ({ gpu: window.sfm.play.gpu(), frames: window.sfm.play.state()!.frames }));
    await page.waitForTimeout(300);
    const later = await page.evaluate(() => window.sfm.play.state()!.frames);
    out.push({ wait, before: { t: before.t, h: before.h }, during: { ok: during.ok, t: during.mid.t, h: during.mid.h, lost: during.mid.lost }, gpu: after.gpu, framesMoving: later > after.frames });
  }
  await page.screenshot({ path: `${SHOTS}/render-R1-after-5-resets-mid-fight.png` });
  const pic = await mean(page, false);
  console.log('R1', JSON.stringify({ out, pic }));
  await expect(page.getByTestId('play-gpu-reset')).toHaveCount(0);
  await expect(page.getByTestId('play-gpu-failed')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('R2 mid-cutscene in real time, and in the pause menu (lost for good there: what shows?)', async ({ page }) => {
  test.setTimeout(180_000);
  const errors = collectErrors(page);
  await fightRoom(page, 'Cutscene reset');
  const cut = await page.evaluate(() => {
    localStorage.setItem('sfm.play.touch', 'off');
    return window.sfm.story.addCutscene('Pan', [
      { do: 'camera', floor: window.sfm.floors()[0].id, x: 14.5, y: 12.5, angle: 200, pitch: 0, seconds: 2 },
      { do: 'text', text: 'The lights flicker.', seconds: 6 },
      { do: 'wait', seconds: 6 },
    ] as never);
  });
  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  await expect(page.getByTestId('play-view')).toBeVisible();
  await page.evaluate((id) => window.sfm.play.playCutscene(id), cut);
  await page.waitForTimeout(1200);
  await page.screenshot({ path: `${SHOTS}/render-R2-cutscene-before.png` });
  const ok = await lose(page, 600);
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${SHOTS}/render-R2-cutscene-after-reset.png` });
  const inCut = await page.evaluate(() => ({ cut: window.sfm.play.state()!.story.cutscene, gpu: window.sfm.play.gpu() }));
  // Pause menu: lose and never give back.
  await page.evaluate((id) => window.sfm.play.skipCutscene?.(), cut);
  await page.getByTestId('play-pause').click();
  await expect(page.getByTestId('play-menu')).toBeVisible();
  await lose(page, 0, false);
  await page.waitForTimeout(900);
  await page.screenshot({ path: `${SHOTS}/render-R2-paused-lost-1s.png` });
  const restoringShown = await page.getByTestId('play-gpu-reset').isVisible();
  await expect(page.getByTestId('play-gpu-failed')).toBeVisible({ timeout: 15_000 });
  await page.screenshot({ path: `${SHOTS}/render-R2-paused-lost-forever.png` });
  const menuStill = await page.getByTestId('play-menu').isVisible();
  // Resume from the pause menu while there is no picture: what happens?
  const resume = page.getByTestId('play-resume');
  const resumeClickable = await resume.isVisible();
  if (resumeClickable) await resume.click({ timeout: 3000 }).catch(() => {});
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${SHOTS}/render-R2-paused-lost-resumed.png` });
  const afterResume = { failed: await page.getByTestId('play-gpu-failed').isVisible(), menu: await page.getByTestId('play-menu').isVisible() };
  await giveBack(page);
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${SHOTS}/render-R2-paused-given-back.png` });
  const end = { failed: await page.getByTestId('play-gpu-failed').count(), gpu: await page.evaluate(() => window.sfm.play.gpu()) };
  console.log('R2', JSON.stringify({ ok, inCut, restoringShown, menuStill, resumeClickable, afterResume, end }));
  expect(errors).toEqual([]);
});

for (const [w, h, touch] of [
  [390, 844, 'on'],
  [844, 390, 'on'],
] as const) {
  test(`R3 phone ${w}x${h}: restoring, then lost for good, then the buttons`, async ({ page }) => {
    test.setTimeout(120_000);
    const errors = collectErrors(page);
    await page.setViewportSize({ width: w, height: h });
    await page.addInitScript((t) => localStorage.setItem('sfm.play.touch', t), touch);
    await fightRoom(page, 'Phone reset');
    await page.evaluate((t) => localStorage.setItem('sfm.play.touch', t), touch);
    expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
    await expect(page.getByTestId('play-view')).toBeVisible();
    await page.waitForTimeout(800);
    await page.screenshot({ path: `${SHOTS}/render-R3-${w}x${h}-before.png` });
    const ok = await lose(page, 900);
    await page.waitForTimeout(300);
    await page.screenshot({ path: `${SHOTS}/render-R3-${w}x${h}-after-reset.png` });
    await lose(page, 0, false);
    await page.waitForTimeout(700);
    await page.screenshot({ path: `${SHOTS}/render-R3-${w}x${h}-restoring.png` });
    await expect(page.getByTestId('play-gpu-failed')).toBeVisible({ timeout: 15_000 });
    await page.screenshot({ path: `${SHOTS}/render-R3-${w}x${h}-failed.png` });
    const box = await page.getByTestId('play-gpu-failed').boundingBox();
    const retry = await page.getByTestId('play-gpu-retry').boundingBox();
    const reload = await page.getByTestId('play-gpu-reload').boundingBox();
    const text = await page.getByTestId('play-gpu-failed').innerText();
    // What is on top at the middle of the Reload button (a touch control over it would swallow the tap)?
    const onTop = await page.evaluate(() => {
      const b = document.querySelector('[data-testid=play-gpu-reload]')!.getBoundingClientRect();
      const el = document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2);
      return el?.closest('[data-testid]')?.getAttribute('data-testid') ?? el?.tagName;
    });
    await page.getByTestId('play-gpu-retry').click();
    await giveBack(page);
    await page.waitForTimeout(500);
    const end = { failed: await page.getByTestId('play-gpu-failed').count(), gpu: await page.evaluate(() => window.sfm.play.gpu()) };
    await page.screenshot({ path: `${SHOTS}/render-R3-${w}x${h}-back.png` });
    console.log(`R3 ${w}x${h}`, JSON.stringify({ ok, box, retry, reload, viewport: [w, h], text, onTop, end }));
    expect(errors).toEqual([]);
  });
}

test('R4 lost while the map is still loading, then given back; and ten resets with no wait', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  await fightRoom(page, 'Loading reset');
  await page.evaluate(() => localStorage.setItem('sfm.play.touch', 'off'));
  const r = await page.evaluate(async () => {
    const w = window as unknown as { __gl: { ctx: WebGL2RenderingContext[] } };
    const n0 = w.__gl.ctx.length;
    window.sfm.play.start();
    // The game's context is made in an effect: wait for it, then lose it at once.
    for (let i = 0; i < 200 && w.__gl.ctx.length === n0; i++) await new Promise((r) => setTimeout(r, 5));
    const gl = w.__gl.ctx.at(-1)!;
    const ext = gl.getExtension('WEBGL_lose_context')!;
    const c = gl.canvas as HTMLCanvasElement;
    const restored = new Promise<boolean>((r) => c.addEventListener('webglcontextrestored', () => r(true), { once: true }));
    const loading = !!document.querySelector('[data-testid=play-loading]');
    ext.loseContext();
    await new Promise((r) => setTimeout(r, 500));
    ext.restoreContext();
    const ok = await Promise.race([restored, new Promise<boolean>((r) => setTimeout(() => r(false), 4000))]);
    return { loading, ok };
  });
  await expect(page.getByTestId('play-view')).toBeVisible();
  await page.waitForTimeout(1500);
  await page.evaluate(() => window.sfm.play.holdTime(true));
  const pic1 = await mean(page);
  const g1 = await page.evaluate(() => window.sfm.play.gpu());
  await page.screenshot({ path: `${SHOTS}/render-R4-lost-while-loading.png` });
  // Ten in a row.
  const oks: boolean[] = [];
  for (let i = 0; i < 10; i++) oks.push(await lose(page, 0));
  const pic2 = await mean(page);
  await page.screenshot({ path: `${SHOTS}/render-R4-ten-resets.png` });
  console.log('R4', JSON.stringify({ r, pic1, g1, oks, pic2, gpu: await page.evaluate(() => window.sfm.play.gpu()) }));
  expect(errors).toEqual([]);
});

test('R5 reset on the score screen and on the death screen in real time, then playing again', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  await fightRoom(page, 'Score reset');
  await page.evaluate(() => {
    localStorage.setItem('sfm.play.touch', 'off');
    window.sfm.placeThing(6, 8, 'exit');
  });
  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  await expect(page.getByTestId('play-view')).toBeVisible();
  await page.evaluate(() => {
    window.sfm.play.teleport(6.5, 8.5);
    window.sfm.play.simulate({}, 0.2);
  });
  await page.waitForTimeout(1500);
  const ok1 = await lose(page, 400);
  await page.screenshot({ path: `${SHOTS}/render-R5-score-after-reset.png` });
  const score = await page.evaluate(() => ({ text: document.querySelector('[data-testid=play-view]')!.textContent?.slice(0, 200), gpu: window.sfm.play.gpu() }));
  console.log('R5', JSON.stringify({ ok1, score }));
  expect(errors).toEqual([]);
});
