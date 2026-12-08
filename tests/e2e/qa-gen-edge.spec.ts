/**
 * QA (QGN): the generator at its edges. Smallest and largest size at complexity 5 (made, checked, played at a smooth
 * frame rate); every theme once (a few looked at in play); a project with the owner's own art; many maps in a row on
 * the Generate screen (no slowdown, no memory growth); the Problems panel for kept maps; and a generated map in the
 * 3D view: select and delete work as on any map, and its stairs and daises are looked at.
 */
import { expect, test, type Page } from '@playwright/test';
import { collectErrors, openTab } from './helpers';

test.use({ actionTimeout: 30_000 });
const SHOTS = process.env.SFM_SHOTS ?? '.agents/qgn/shots';

async function fresh(page: Page, name: string, template: 'empty' | 'starter-room' = 'empty'): Promise<void> {
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await page.evaluate(() => localStorage.setItem('sfm.play.touch', 'off'));
  await page.evaluate(async ([n, t]) => window.sfm.newProject(n, t as 'empty'), [name, template] as const);
  await expect(page.getByTestId('editor')).toBeVisible();
}

const errorsOf = (page: Page) =>
  page.evaluate(() =>
    window.sfm
      .problems()
      .filter((p) => p.severity === 'error')
      .map((p) => p.message),
  );

/** Frames drawn in `ms` of real time while the game runs freely. */
async function fps(page: Page, ms = 3000): Promise<number> {
  await page.evaluate(() => window.sfm.play.holdTime(false));
  const a = await page.evaluate(() => window.sfm.play.state()!.frames);
  await page.waitForTimeout(ms);
  const b = await page.evaluate(() => window.sfm.play.state()!.frames);
  return ((b - a) * 1000) / ms;
}

test('smallest and largest at complexity 5: made, checked, smooth to play', async ({ page }) => {
  test.setTimeout(300_000);
  const errors = collectErrors(page);
  await fresh(page, 'QGN sizes');
  for (const [size, mode] of [
    ['small', 'campaign'],
    ['huge', 'campaign'],
    ['huge', 'deathmatch'],
  ] as const) {
    const r = await page.evaluate(([size, mode]) => window.sfm.generateMap({ size, mode, complexity: 5, theme: 'industrial', code: 'QGNX-0005' }), [
      size,
      mode,
    ] as const);
    expect(r, size).not.toBeNull();
    expect(r!.ok).toBe(true);
    expect(await errorsOf(page)).toEqual([]);
    const lv = await page.evaluate(() => {
      const l = window.sfm.getLevel()!;
      return { w: l.width, h: l.height, things: l.floors[0].things.length };
    });
    expect(await page.evaluate(() => window.sfm.play.start(30000))).toBe(true);
    await page.waitForTimeout(1500);
    const rate = await fps(page);
    await page.screenshot({ path: `${SHOTS}/edge-${size}-${mode}-c5.png` });
    await page.evaluate(() => window.sfm.play.stop());
    console.log(`${size} ${mode} c5: ${r!.summary.line} | ${lv.w}x${lv.h}, ${lv.things} things, made in ${r!.ms} ms, ${rate.toFixed(1)} fps headless`);
    // Headless Chrome on a busy machine: generous, but a stuck or crawling game shows.
    expect(rate, `${size} frame rate`).toBeGreaterThan(12);
    expect(r!.ms, `${size} made in`).toBeLessThan(size === 'huge' ? 15000 : 4000);
  }
  expect(errors).toEqual([]);
});

test('every theme once, own art in the project, Problems panel clean', async ({ page }) => {
  test.setTimeout(400_000);
  const errors = collectErrors(page);
  await fresh(page, 'QGN themes', 'starter-room');
  // The owner's own art: a texture painted on the start map, a sprite as a look.
  const art = await page.evaluate(async () => {
    const sfm = window.sfm;
    const rows = Array.from({ length: 16 }, (_, y) => Array.from({ length: 16 }, (_, x) => ((x + y) % 4 < 2 ? '#a03020' : '#202020')));
    const tex = await sfm.addArt('QGN bricks', 'texture', rows, 'wall');
    const spr = await sfm.addArt(
      'QGN blob',
      'sprite',
      Array.from({ length: 16 }, (_, y) => Array.from({ length: 16 }, (_, x) => (Math.hypot(x - 8, y - 8) < 6 ? '#30c040' : ''))),
    );
    sfm.replaceTexture(sfm.getLevel()!.floors[0].cells.find((c) => c.kind === 'wall')!.wall, tex!);
    return { tex, spr };
  });
  expect(art.tex && art.spr).toBeTruthy();
  const themes = await page.evaluate(() => window.sfm.generator.themes().map((t) => t.id));
  expect(themes.length).toBeGreaterThanOrEqual(13);
  const rows: string[] = [];
  const look = ['western', 'prehistoric', 'hell', 'ancient', 'postapoc'];
  for (const theme of themes) {
    const r = await page.evaluate((theme) => window.sfm.generateMap({ theme, size: 'small', complexity: 3, code: 'QGNA-0001' }), theme);
    expect(r, theme).not.toBeNull();
    expect(r!.ok, theme).toBe(true);
    expect(await errorsOf(page), theme).toEqual([]);
    rows.push(`${theme}: ${r!.summary.line} (score ${r!.score.total.toFixed(1)}, ${r!.ms} ms, music ${r!.music?.name ?? '-'})`);
    if (look.includes(theme)) {
      expect(await page.evaluate(() => window.sfm.play.start(20000))).toBe(true);
      await page.waitForTimeout(1200);
      await page.screenshot({ path: `${SHOTS}/edge-theme-${theme}.png` });
      await page.evaluate(() => window.sfm.play.stop());
    }
  }
  console.log(rows.join('\n'));
  // The own art is untouched and still used.
  const still = await page.evaluate((id) => {
    const p = window.sfm.getProject()!;
    return { asset: p.assets.some((a) => a.id === id), used: p.levels[0].floors[0].cells.some((c) => c.wall === id) };
  }, art.tex!);
  expect(still).toEqual({ asset: true, used: true });
  // The Problems panel, as the owner sees it, on the last kept map: no errors.
  await page.getByTestId('bottom-tab-problems').click();
  await expect(page.getByTestId('bottom-panel')).toBeVisible();
  await page.waitForTimeout(600);
  expect(await page.locator('[data-testid="problem-list"] .problem.error').count()).toBe(0);
  const shown = (await page.getByTestId('bottom-panel').textContent()) ?? '';
  console.log('problems panel:', shown.slice(0, 400));
  await page.screenshot({ path: `${SHOTS}/edge-problems-panel.png` });
  expect(errors).toEqual([]);
});

test('many maps in a row on the Generate screen: no slowdown, no memory growth', async ({ page }) => {
  test.setTimeout(400_000);
  const errors = collectErrors(page);
  await fresh(page, 'QGN many');
  await openTab(page, 'maps');
  await page.getByTestId('generate-map').click();
  const gen = page.getByTestId('gen-generate');
  await expect(gen).toHaveText(/^\s*Generate\s*$/, { timeout: 60_000 });
  await page.getByTestId('gen-size').locator('button[role="radio"]', { hasText: 'Medium' }).click();
  const cdp = await page.context().newCDPSession(page);
  const heap = async () => {
    await cdp.send('HeapProfiler.collectGarbage');
    return (await cdp.send('Runtime.getHeapUsage')).usedSize / 1e6;
  };
  const times: number[] = [];
  const mem: number[] = [await heap()];
  for (let k = 0; k < 30; k++) {
    const t0 = Date.now();
    await page.getByTestId('gen-regenerate').click();
    await expect(gen).toHaveText(/^\s*Generate\s*$/, { timeout: 60_000 });
    await expect(page.getByTestId('gen-shot')).toBeVisible({ timeout: 20_000 });
    times.push(Date.now() - t0);
    if (k % 10 === 9) mem.push(await heap());
  }
  console.log('regenerate ms', times.join(' '), '| heap MB', mem.map((m) => m.toFixed(0)).join(' '));
  const first = times.slice(0, 10).reduce((a, b) => a + b) / 10;
  const last = times.slice(-10).reduce((a, b) => a + b) / 10;
  expect(last, `later maps take ${last} ms against ${first} ms`).toBeLessThan(first * 1.8 + 300);
  expect(mem.at(-1)! - mem[1], 'heap growth over 20 more maps (MB)').toBeLessThan(60);
  expect(errors).toEqual([]);
});

test('a generated map in the 3D view: select and delete, stairs and daises', async ({ page }) => {
  test.setTimeout(300_000);
  const errors = collectErrors(page);
  await fresh(page, 'QGN 3D');
  const r = await page.evaluate(() => window.sfm.generateMap({ theme: 'military', size: 'small', complexity: 4, code: 'QGN3-0001' }));
  expect(r!.ok).toBe(true);
  // A pickup to delete, with a clear floor cell west of it to stand on, and a staircase to look at.
  const spot = await page.evaluate(() => {
    const l = window.sfm.getLevel()!;
    const f = l.floors[0];
    const W = f.width;
    const at = (x: number, y: number) => f.cells[y * W + x];
    const t = f.things.find((t) => {
      if (!/^(ammo_|pickup_)/.test(t.type)) return false;
      const x = Math.floor(t.x);
      const y = Math.floor(t.y);
      for (let k = 1; k <= 3; k++) {
        const c = at(x - k, y);
        if (!c || c.kind !== 'floor' || c.door || c.floorHeight !== at(x, y).floorHeight) return false;
      }
      return !f.things.some((o) => o !== t && Math.floor(o.x) >= x - 3 && Math.floor(o.x) <= x && Math.floor(o.y) === y);
    });
    const stairs = f.cells.findIndex((c) => c.kind === 'floor' && c.stairs);
    return {
      thing: t ? { id: t.id, type: t.type, x: t.x, y: t.y, h: at(Math.floor(t.x), Math.floor(t.y)).floorHeight } : null,
      stairs: stairs >= 0 ? { x: stairs % W, y: Math.floor(stairs / W), h: f.cells[stairs].floorHeight } : null,
      W,
    };
  });
  console.log('3D spot', JSON.stringify(spot));
  expect(spot.thing, 'a pickup with room to stand west of it').not.toBeNull();
  await page.getByTestId('view-mode-split').click();
  await expect.poll(() => page.evaluate(() => window.sfm.view.sample()?.builds ?? 0)).toBeGreaterThan(0);
  const t = spot.thing!;
  await page.evaluate((t) => window.sfm.view.setCamera({ x: t.x - 2.6, y: t.y, z: t.h + 5, yaw: 0, pitch: -25 }), t);
  await page.waitForTimeout(800);
  const before = await page.evaluate(() => JSON.stringify(window.sfm.getLevel()!.floors.map((f) => f.cells)));
  const thingsBefore = await page.evaluate(() => window.sfm.getLevel()!.floors[0].things.length);
  const p = await page.evaluate((t) => window.sfm.view.screenPoint(t.x, t.y, t.h + 0.6), t);
  expect(p).not.toBeNull();
  await page.locator('.tool-btn[data-tool="select"]').click();
  await page.mouse.move(p!.x + 2, p!.y);
  await page.mouse.move(p!.x, p!.y);
  await page.waitForTimeout(200);
  await page.screenshot({ path: `${SHOTS}/edge-3d-hover.png` });
  await page.mouse.click(p!.x, p!.y);
  await page.keyboard.press('Delete');
  await expect.poll(() => page.evaluate((id) => window.sfm.getLevel()!.floors[0].things.some((x) => x.id === id), t.id)).toBe(false);
  expect(await page.evaluate(() => window.sfm.getLevel()!.floors[0].things.length)).toBe(thingsBefore - 1);
  expect(await page.evaluate(() => JSON.stringify(window.sfm.getLevel()!.floors.map((f) => f.cells)))).toBe(before);
  // Undo brings it back.
  await page.keyboard.press('Control+z');
  await expect.poll(() => page.evaluate((id) => window.sfm.getLevel()!.floors[0].things.some((x) => x.id === id), t.id)).toBe(true);
  if (spot.stairs) {
    const s = spot.stairs;
    await page.evaluate((s) => window.sfm.view.setCamera({ x: s.x + 0.5 - 3, y: s.y + 0.5 - 2, z: s.h + 9, yaw: 35, pitch: -30 }), s);
    await page.waitForTimeout(900);
    await page.screenshot({ path: `${SHOTS}/edge-3d-stairs.png` });
  }
  // From the start in the game: the first-person look at the same map.
  await page.getByTestId('view-mode-3d').click();
  await page.evaluate(() => window.sfm.view.reset());
  await page.waitForTimeout(900);
  await page.screenshot({ path: `${SHOTS}/edge-3d-overview.png` });
  expect(errors).toEqual([]);
});
