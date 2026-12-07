/**
 * critic5-rcw held-out tests (fifth critic: renderer rows, combat/world rows and the weapon library).
 * Written against the frozen build in .agents/critic5-rcw/dist (served with SFM_PORT). Each test names its row.
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import { collectErrors } from './helpers';

const SHOTS = '.agents/critic5-rcw/shots/heldout';
mkdirSync(SHOTS, { recursive: true });

/** Keep every WebGL2 context the page makes. */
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

async function home(page: Page, touch: 'on' | 'off' = 'off'): Promise<void> {
  await page.addInitScript(INSTRUMENT);
  await page.addInitScript((t) => localStorage.setItem('sfm.play.touch', t), touch);
  await page.goto('/');
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
}
async function start(page: Page, hold = true): Promise<void> {
  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  await expect(page.getByTestId('play-view')).toBeVisible();
  if (hold) await page.evaluate(() => window.sfm.play.holdTime(true));
}
async function stop(page: Page): Promise<void> {
  await page.evaluate(() => window.sfm.play.stop());
  await expect(page.getByTestId('play-view')).toHaveCount(0);
}
async function brightness(page: Page, x: number, y: number, floor: number, angle: number, pitch: number): Promise<number> {
  return page.evaluate(
    ([x, y, floor, angle, pitch]) => {
      const p = window.sfm.play;
      p.teleport(x, y, floor);
      p.face(angle, pitch);
      p.simulate({}, 0);
      return p.sample().brightness;
    },
    [x, y, floor, angle, pitch] as const,
  );
}

/** A 24 x 16 grid of mean brightness over the whole screen (one frame drawn, time held). */
async function grid(page: Page): Promise<{ cells: number[]; lost: boolean }> {
  return page.evaluate(() => {
    const gl = (window as unknown as { __gl: { ctx: WebGL2RenderingContext[] } }).__gl.ctx.at(-1)!;
    window.sfm.play.simulate({}, 0);
    const W = gl.drawingBufferWidth;
    const H = gl.drawingBufferHeight;
    const px = new Uint8Array(W * H * 4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, px);
    const sums = new Array(24 * 16).fill(0);
    const n = new Array(24 * 16).fill(0);
    for (let y = 0; y < H; y += 2)
      for (let x = 0; x < W; x += 2) {
        const i = (y * W + x) * 4;
        const k = Math.floor((y * 16) / H) * 24 + Math.floor((x * 24) / W);
        sums[k] += (px[i] + px[i + 1] + px[i + 2]) / 3;
        n[k]++;
      }
    return { cells: sums.map((s, k) => s / Math.max(1, n[k])), lost: gl.isContextLost() };
  });
}
const worst = (a: number[], b: number[]) => Math.max(...a.map((v, k) => Math.abs(v - b[k])));

/** Lose the context and give it back after waitMs (or not at all). */
async function lose(page: Page, waitMs: number, back = true): Promise<boolean> {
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
    [waitMs, back] as const,
  );
}

// ------------------------------------------------------------------ RND-10

/**
 * Two storeys, the same dark 12 x 8 room on each, joined at the far east end by a lift shaft or a hole in the floor
 * above. A work light (size 2: 10 cells of glow) downstairs at the west end, 8 cells from the join. The light may come
 * up the shaft, but the floor upstairs right above the lamp is on the other side of the slab: it must stay dark.
 * And the other way round: a lamp upstairs must not light the ceiling downstairs right under it.
 */
for (const join of ['lift', 'hole'] as const) {
  test(`HO1 (RND-10): storeys joined by a ${join} far off: a lamp does not light the room above or below it through the slab`, async ({ page }) => {
    test.setTimeout(180_000);
    await home(page);
    const look = async (lamp: 'none' | 'down' | 'up') => {
      await page.evaluate(
        async ([join, lamp]) => {
          const sfm = window.sfm;
          await sfm.newProject(`Joined by a ${join}`, 'empty');
          sfm.setEnvironment({ ambientLight: 0 });
          sfm.createRoom(2, 2, 14, 10);
          sfm.selectRoom(6, 6);
          sfm.setLight(10);
          if (join === 'lift') {
            sfm.select([{ x: 13, y: 6 }]);
            sfm.setHeights({ ceilingHeight: 16 });
            sfm.setLift([{ x: 13, y: 6 }], { to: 10, wait: 2 });
          }
          sfm.placePlayerStart(4, 4, 0);
          if (lamp === 'down') sfm.placeThing(5, 6, 'decoration', { props: { art: 'deco_work_light', size: 2 } });
          sfm.addFloor('top');
          sfm.createRoom(2, 2, 14, 10);
          sfm.selectRoom(6, 6);
          sfm.setLight(10);
          if (join === 'hole') {
            sfm.select([{ x: 13, y: 6 }]);
            if (!sfm.setTexture('floor', 'open')) throw new Error(JSON.stringify(sfm.lastError()));
          }
          if (lamp === 'up') sfm.placeThing(5, 6, 'decoration', { props: { art: 'deco_work_light', size: 2 } });
          sfm.switchFloor(0);
        },
        [join, lamp] as const,
      );
      await start(page);
      const r = {
        up: await brightness(page, 5.5, 9.5, 1, 270, -0.75),
        down: await brightness(page, 5.5, 9.5, 0, 270, 0.75),
        downFloor: await brightness(page, 5.5, 9.5, 0, 270, -0.6),
        upFloor: await brightness(page, 5.5, 3.5, 1, 90, -0.6),
      };
      if (lamp !== 'none') await page.screenshot({ path: `${SHOTS}/ho1-${join}-lamp-${lamp}.png` });
      await stop(page);
      return r;
    };
    const dark = await look('none');
    const down = await look('down');
    const up = await look('up');
    console.log(`HO1 ${join}`, JSON.stringify({ dark, down, up }));
    // Controls: each lamp lights its own room.
    expect(down.downFloor, 'the lamp downstairs lights its own floor').toBeGreaterThan(dark.downFloor + 0.03);
    expect(up.upFloor, 'the lamp upstairs lights its own floor').toBeGreaterThan(dark.upFloor + 0.03);
    // Not through the slab.
    expect.soft(down.up, 'the floor upstairs, right above the lamp downstairs').toBeLessThan(dark.up * 1.2 + 0.01);
    expect.soft(up.down, 'the ceiling downstairs, right under the lamp upstairs').toBeLessThan(dark.down * 1.2 + 0.01);
  });
}

/** New (critic5-rcw): a closed door is no wall to a lamp's light. A work light beside a closed door lights the room behind it. */
test('HO2 (RND-10, closed doors): a work light beside a closed door does not light the room behind the door', async ({ page }) => {
  test.setTimeout(120_000);
  await home(page);
  const look = async (lamp: boolean) => {
    await page.evaluate(async (lamp) => {
      const sfm = window.sfm;
      await sfm.newProject('Door and lamp', 'empty');
      sfm.setEnvironment({ ambientLight: 0 });
      sfm.createRoom(2, 2, 8, 8);
      sfm.createRoom(9, 2, 8, 8);
      for (const x of [5, 12]) {
        sfm.selectRoom(x, 5);
        sfm.setLight(10);
      }
      sfm.paint([{ x: 9, y: 5 }], 'floor');
      if (!sfm.placeDoor(9, 5)) throw new Error(JSON.stringify(sfm.lastError()));
      sfm.placePlayerStart(4, 4, 0);
      if (lamp) sfm.placeThing(8, 5, 'decoration', { props: { art: 'deco_work_light' } });
    }, lamp);
    await start(page);
    // The door is shut.
    const behind = await brightness(page, 12.5, 5.5, 0, 180, -0.25);
    if (lamp) await page.screenshot({ path: `${SHOTS}/ho2-closed-door-room-behind.png` });
    const own = await brightness(page, 5.5, 5.5, 0, 0, -0.3);
    await stop(page);
    return { behind, own };
  };
  const dark = await look(false);
  const lit = await look(true);
  console.log('HO2', JSON.stringify({ dark, lit }));
  expect(lit.own, 'its own room is lit').toBeGreaterThan(dark.own + 0.03);
  expect(lit.behind, 'the room behind the closed door').toBeLessThan(dark.behind * 1.2 + 0.01);
});

// ------------------------------------------------------------------ RND-13 / RND-15 / RND-1

test('HO3 (RND-13, RND-15): lost for good in the pause menu, on a phone: told within 15 s with buttons on screen; given back, all is well', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await home(page, 'on');
  await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('Lost for good', 'empty');
    sfm.createRoom(2, 2, 14, 12, { wall: 'wall_brick' });
    sfm.placePlayerStart(4, 8, 0);
    sfm.placeThing(9, 5, 'decoration', { props: { art: 'deco_work_light' } });
  });
  await start(page, false);
  await page.waitForTimeout(600);
  // On a phone the pause button is the touch controls' own.
  await page.getByTestId('touch-pause').click();
  await expect(page.getByTestId('play-menu')).toBeVisible();
  await lose(page, 0, false);
  const failed = page.getByTestId('play-gpu-failed');
  await expect(failed).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId('play-gpu-reset')).toHaveCount(0);
  await page.screenshot({ path: `${SHOTS}/ho3-phone-paused-lost.png` });
  // Both buttons wholly on the screen and nothing covers them.
  for (const id of ['play-gpu-retry', 'play-gpu-reload']) {
    const b = (await page.getByTestId(id).boundingBox())!;
    expect(b.x).toBeGreaterThanOrEqual(0);
    expect(b.y).toBeGreaterThanOrEqual(0);
    expect(b.x + b.width).toBeLessThanOrEqual(390);
    expect(b.y + b.height).toBeLessThanOrEqual(844);
    const top = await page.evaluate((id) => {
      const r = document.querySelector(`[data-testid=${id}]`)!.getBoundingClientRect();
      return document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)?.closest('[data-testid]')?.getAttribute('data-testid');
    }, id);
    expect(top).toBe(id);
  }
  // On a phone it says to use Load (there is no F9).
  await expect(failed).not.toContainText('F9');
  // The browser gives it back after all: the message goes, the game is still paused, and resumes drawn.
  await page.evaluate(async () => {
    const w = window as unknown as { __gl: { ctx: WebGL2RenderingContext[] }; __lose: WEBGL_lose_context };
    const c = w.__gl.ctx.at(-1)!.canvas as HTMLCanvasElement;
    const back = new Promise((r) => c.addEventListener('webglcontextrestored', r, { once: true }));
    w.__lose.restoreContext();
    await Promise.race([back, new Promise((r) => setTimeout(r, 3000))]);
    await new Promise((r) => setTimeout(r, 300));
  });
  await expect(failed).toHaveCount(0);
  await expect(page.getByTestId('play-menu')).toBeVisible();
  await page.getByTestId('play-resume').click();
  await page.evaluate(() => window.sfm.play.holdTime(true));
  const g = await grid(page);
  expect(g.lost).toBe(false);
  expect(Math.max(...g.cells)).toBeGreaterThan(20);
  expect(await page.evaluate(() => window.sfm.play.gpu())).toMatchObject({ lost: false, failed: false });
  expect(errors).toEqual([]);
});

test('HO4 (RND-1): lost while the map is still loading, then ten resets back to back mid-fight: the same picture every time', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  await home(page);
  await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('Reset while loading', 'empty');
    sfm.createRoom(2, 2, 16, 12, { wall: 'wall_brick' });
    sfm.placePlayerStart(4, 8, 0);
    for (const [x, y] of [
      [12, 5],
      [13, 8],
      [12, 11],
    ])
      sfm.placeThing(x, y, 'enemy_soldier', { angle: 180, props: { ambush: true } });
    sfm.placeThing(9, 5, 'decoration', { props: { art: 'deco_work_light' } });
  });
  const during = await page.evaluate(async () => {
    const w = window as unknown as { __gl: { ctx: WebGL2RenderingContext[] } };
    const n0 = w.__gl.ctx.length;
    window.sfm.play.start();
    for (let i = 0; i < 400 && w.__gl.ctx.length === n0; i++) await new Promise((r) => setTimeout(r, 5));
    const gl = w.__gl.ctx.at(-1)!;
    const ext = gl.getExtension('WEBGL_lose_context')!;
    const c = gl.canvas as HTMLCanvasElement;
    const back = new Promise<boolean>((r) => c.addEventListener('webglcontextrestored', () => r(true), { once: true }));
    const loading = !!document.querySelector('[data-testid=play-loading]');
    ext.loseContext();
    await new Promise((r) => setTimeout(r, 400));
    ext.restoreContext();
    return { loading, back: await Promise.race([back, new Promise<boolean>((r) => setTimeout(() => r(false), 4000))]) };
  });
  expect(during.back).toBe(true);
  await expect(page.getByTestId('play-view')).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0)).toBeGreaterThan(5);
  await page.evaluate(() => {
    window.sfm.play.holdTime(true);
    window.sfm.play.teleport(4.5, 8.5);
    window.sfm.play.face(0, 0);
  });
  const first = await grid(page);
  // The same map started cleanly, for the picture it should show.
  await stop(page);
  await start(page);
  await page.evaluate(() => {
    window.sfm.play.teleport(4.5, 8.5);
    window.sfm.play.face(0, 0);
  });
  const clean = await grid(page);
  expect(worst(first.cells, clean.cells), 'lost while loading, then given back: as if never lost').toBeLessThan(12);
  for (let i = 0; i < 10; i++) expect(await lose(page, 0)).toBe(true);
  const after = await grid(page);
  expect(after.lost).toBe(false);
  expect(worst(after.cells, clean.cells), 'after ten resets back to back').toBeLessThan(12);
  await expect(page.getByTestId('play-gpu-reset')).toHaveCount(0);
  await expect(page.getByTestId('play-gpu-failed')).toHaveCount(0);
  expect(errors).toEqual([]);
});

// ------------------------------------------------------------------ RND-16 / RND-14

test('HO5 (RND-16): ceilings 24, 32 and 40 high show their plaster as one wall high does, by night and by day', async ({ page }) => {
  test.setTimeout(180_000);
  await home(page);
  const HEIGHTS = [8, 24, 32, 40];
  const PITCH = 1.15;
  for (const sky of ['night', 'sunny'] as const) {
    await page.evaluate(
      async ([sky, heights]) => {
        const sfm = window.sfm;
        await sfm.newProject(`High ceilings ${sky}`, 'empty');
        sfm.setEnvironment({ sky: sky as never, fogDensity: 0 });
        heights.forEach((h, i) => {
          if (!sfm.createRoom(1 + (i % 4) * 10, 1, 9, 9, { ceiling: 'ceil_plaster', roomHeight: h })) throw new Error(`room ${h}`);
          sfm.selectRoom(5 + (i % 4) * 10, 5);
          sfm.setLight(70);
        });
        sfm.placePlayerStart(4, 4, 0);
      },
      [sky, HEIGHTS] as const,
    );
    await start(page);
    const seen: number[][] = [];
    for (const [i, h] of HEIGHTS.entries()) {
      seen.push(
        await page.evaluate(
          ([x, p]) => {
            const pl = window.sfm.play;
            pl.teleport(x, 5.5);
            pl.face(0, p);
            pl.simulate({}, 0);
            return pl.sample().center;
          },
          [1 + i * 10 + 4.5 - (h - 5) / 8 / Math.tan(PITCH), PITCH] as const,
        ),
      );
    }
    await stop(page);
    console.log('HO5', sky, JSON.stringify(seen));
    const [ref] = seen;
    for (const [i, c] of seen.entries()) {
      const lum = (c[0] + c[1] + c[2]) / 3;
      const refLum = (ref[0] + ref[1] + ref[2]) / 3;
      expect(lum, `${sky}, ${HEIGHTS[i]} high`).toBeGreaterThan(refLum * 0.8);
      expect(lum, `${sky}, ${HEIGHTS[i]} high`).toBeLessThan(refLum * 1.25);
      expect(Math.abs(c[2] / (c[0] + c[1] + c[2]) - ref[2] / (ref[0] + ref[1] + ref[2])), `${sky}, ${HEIGHTS[i]} high: colour`).toBeLessThan(0.03);
    }
  }
});

test('HO6 (RND-14): work lights of size 1.5, 2.5 and 3 in a room 12 high under a storey light their room, not the one above or behind', async ({ page }) => {
  test.setTimeout(180_000);
  await home(page);
  const look = async (size: number) => {
    await page.evaluate(async (size) => {
      const sfm = window.sfm;
      await sfm.newProject('Sizes under a storey', 'empty');
      sfm.setEnvironment({ ambientLight: 0 });
      sfm.createRoom(2, 2, 8, 8, { roomHeight: 12 });
      sfm.createRoom(9, 2, 8, 8, { roomHeight: 12 });
      for (const x of [5, 12]) {
        sfm.selectRoom(x, 5);
        sfm.setLight(10);
      }
      sfm.placePlayerStart(4, 4, 0);
      sfm.addFloor('top');
      sfm.addFloor('top');
      sfm.switchFloor(2);
      sfm.createRoom(2, 2, 8, 8);
      sfm.selectRoom(5, 5);
      sfm.setLight(10);
      sfm.switchFloor(0);
      if (size) sfm.placeThing(6, 5, 'decoration', { props: { art: 'deco_work_light', size } });
    }, size);
    await start(page);
    const r = {
      own: await brightness(page, 4.5, 5.5, 0, 180, -0.6),
      behind: await brightness(page, 12.5, 5.5, 0, 180, -0.1),
      above: await brightness(page, 6.5, 8.5, 2, 270, -0.9),
    };
    await stop(page);
    return r;
  };
  const dark = await look(0);
  for (const size of [1.5, 2.5, 3]) {
    const r = await look(size);
    expect(r.own, `size ${size}: own room`).toBeGreaterThan(dark.own + 0.03);
    expect(r.behind, `size ${size}: behind the wall`).toBeLessThan(dark.behind * 1.2 + 0.01);
    expect(r.above, `size ${size}: the storey above`).toBeLessThan(dark.above * 1.2 + 0.01);
  }
});

// ------------------------------------------------------------------ WPN-16

/**
 * Every single-round weapon Game settings gives a "with reloads" rate (the game's own and the weapon library's,
 * bows and thrown weapons with their draw): held down in the game, it fires at that rate, within 5 %.
 * Also the game's own pistol made single-round by hand (Magazine 1, 3 a second, no reload).
 */
test('HO7 (WPN-16): every single-round weapon fires at the "with reloads" rate Game settings shows for it', async ({ page }) => {
  test.setTimeout(600_000);
  await home(page);
  await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('Single-round rates', 'empty');
    sfm.createRoom(4, 4, 20, 10, { roomHeight: 32 });
    sfm.placePlayerStart(6, 8, 0);
    sfm.setGameSettings({
      weapons: { pistol: { magazine: 1, shotsPerSecond: 3, reload: 0 } },
      player: { startAmmo: { bullets: 300, shells: 60, heavy: 60, cells: 300, rockets: 30, grenades: 30, arrows: 60, bolts: 40 } },
    } as never);
  });
  await page.getByTestId('open-game-settings').click();
  await page.getByTestId('game-settings-tabs').getByText('Weapons', { exact: true }).click();
  await page.getByTestId('gs-weapons-show').selectOption('all');
  const labels: Record<string, number> = await page.evaluate(() =>
    Object.fromEntries(
      [...document.querySelectorAll('[data-testid^="gs-weapon-"][data-testid$="-real-rate"]')].map((e) => [
        e.getAttribute('data-testid')!.replace(/^gs-weapon-/, '').replace(/-real-rate$/, ''),
        Number(/≈ ([\d.]+)\/s/.exec(e.textContent ?? '')?.[1]),
      ]),
    ),
  );
  await page.getByTestId('game-settings-done').click();
  const ids = Object.keys(labels);
  // The library's single-round weapons are there too (a bow, a thrown weapon, a launcher, a flintlock).
  for (const w of ['pistol', 'rocket', 'crossbow', 'militarybow', 'flint_javelin', 'throwing_star', 'single_grenade', 'flintlock_pistol']) expect(ids, w).toContain(w);
  await start(page);
  const real: Record<string, number> = await page.evaluate((ids) => {
    const p = window.sfm.play;
    const out: Record<string, number> = {};
    for (const w of ids) {
      p.give(w as never);
      const s0 = p.simulate({ weapon: w as never }, 0.6);
      for (const [k, n] of Object.entries(s0.reserve as Record<string, number>)) if (n < 30) p.setReserve(k as never, 30);
      p.teleport(6.5, 8.5);
      p.face(0, 0.05);
      const times: number[] = [];
      let shots = p.state()!.shots;
      // Hold the trigger; a bow or a throw is let go as soon as it is fully drawn, as a player would.
      for (let t = 1; t <= 60 * 40 && times.length < 6; t++) {
        const s = p.state()!.draw >= 0.999 ? p.simulate({ fire: false }, 1 / 60) : p.fire(1 / 60);
        if (s.shots > shots) {
          times.push(t / 60);
          shots = s.shots;
        }
      }
      out[w] = times.length < 6 ? 0 : 5 / (times[5] - times[0]);
      p.simulate({}, 0.5);
    }
    return out;
  }, ids);
  const off = Object.fromEntries(ids.map((w) => [w, Math.round((real[w] / labels[w] - 1) * 1000) / 10]));
  console.log('HO7', JSON.stringify({ labels, off }));
  for (const w of ids) expect.soft(Math.abs(off[w]), `${w}: shows ≈ ${labels[w]}/s, fires ${real[w].toFixed(3)}/s`).toBeLessThanOrEqual(5);
});

// ------------------------------------------------------------------ WLD-18 / WLD-20

/** Inside x 3..14, y 3..10, 24 high. A lift at (14, 6) against the east wall, 0 → 8. A button at (3, 6) calls it. */
async function liftRoom(page: Page, name: string, lift: { wait: number; touch: boolean }, extra: 'boss' | 'none' = 'none'): Promise<void> {
  await page.evaluate(
    async ([name, lift, extra]) => {
      const sfm = window.sfm;
      await sfm.newProject(name, 'empty');
      sfm.createRoom(2, 2, 14, 10, { roomHeight: 24 });
      sfm.setLift([{ x: 14, y: 6 }], { to: 8, wait: lift.wait, touch: lift.touch });
      const button = sfm.placeThing(3, 6, 'button', { angle: 180 })!;
      if (!sfm.linkSwitch(button, 14, 6)) throw new Error(JSON.stringify(sfm.lastError()));
      sfm.placePlayerStart(5, 6, 0);
      if (extra === 'boss') {
        sfm.placeThing(10, 9, 'enemy_boss', { props: { damage: 0, health: 10000 } } as never);
        // A wall just west of the lift: a Warlord between it and the lift cannot be pushed clear, so it keeps the lift down.
        sfm.paint(
          [4, 5, 6, 7, 8].map((y) => ({ x: 12, y })),
          'wall',
        );
        // The player calls the lift from a closed room near by (in earshot; the Warlord never sees them).
        sfm.createRoom(20, 2, 6, 6);
        const far = sfm.placeThing(21, 4, 'button', { angle: 180 })!;
        if (!sfm.linkSwitch(far, 14, 6)) throw new Error(JSON.stringify(sfm.lastError()));
      }
      sfm.setGameSettings({
        player: { startAmmo: { arrows: 60, bolts: 40 } },
        weapons: { crossbow: { start: true, archery: { recover: 100 } }, longbow: { start: true, archery: { recover: 100 } }, flint_javelin: { archery: { recover: 100 } } },
      } as never);
    },
    [name, lift, extra] as const,
  );
}

/**
 * The Warlord keeps stepping to the lift's edge and away again (5 s at a time, moved there when the lift is down),
 * while the player, in a closed room near by, calls the lift over and over whenever it is down (wait 0 and 1).
 * The lift's sound only plays when the lift really moves off: never a sound with the lift standing still.
 */
test('HO9 (WLD-18): a lift blocked and freed again and again never plays its sound without moving', async ({ page }) => {
  test.setTimeout(240_000);
  const errors = collectErrors(page);
  await home(page);
  for (const wait of [0, 1]) {
    await liftRoom(page, `Blocked again and again ${wait}`, { wait, touch: false }, 'boss');
    await start(page);
    const r = await page.evaluate(() => {
      const p = window.sfm.play;
      p.setCondition(200, 100);
      const boss = p.state()!.enemies[0].id;
      let played = p.state()!.audio.played;
      const pos: number[] = [];
      const sound: number[] = [];
      let heldFrames = 0;
      let presses = 0;
      let inPlace = false;
      for (let t = 0; t < 30 * 60; t++) {
        const lift = p.state()!.lifts[0];
        // 5 s at a time: the Warlord steps to the lift's edge as soon as the lift is down, then 5 s away from it.
        const wanted = Math.floor(t / 300) % 2 === 0;
        if (wanted && !inPlace && lift.pos === 0) {
          p.moveEnemy(boss, 13.621, 6.5);
          inPlace = true;
        } else if (!wanted && inPlace) {
          p.moveEnemy(boss, 9.5, 6.5);
          inPlace = false;
        }
        // Every 0.75 s, if the lift is down, the player presses the button in the closed room.
        let s;
        if (t % 45 === 0 && lift.pos === 0) {
          p.teleport(21.5, 4.5, 0);
          p.face(180, 0);
          s = p.use(1 / 60);
          presses++;
        } else s = p.simulate({}, 1 / 60);
        const n = s.audio.played - played;
        played = s.audio.played;
        if (n > 0 && s.audio.recent.slice(-Math.min(n, s.audio.recent.length)).includes('lift')) sound.push(t);
        pos.push(s.lifts[0].pos);
        if (inPlace && s.lifts[0].pos === 0) heldFrames++;
      }
      // A sound at frame t: the lift moves between frame t-1 and frame t+3.
      const still = sound.filter((t) => Math.abs((pos[Math.min(pos.length - 1, t + 3)] ?? 0) - (pos[Math.max(0, t - 1)] ?? 0)) < 1e-6);
      let starts = 0;
      let last = 0;
      for (let i = 1; i < pos.length; i++) {
        const d = Math.sign(pos[i] - pos[i - 1]);
        if (d !== 0 && d !== last) starts++;
        last = d;
      }
      return { sounds: sound.length, still, starts, heldFrames, presses };
    });
    await stop(page);
    console.log('HO9', wait, JSON.stringify(r));
    // The Warlord really did keep the lift down for a while, and the lift really did go now and then.
    expect(r.heldFrames, `wait ${wait}: kept down`).toBeGreaterThan(120);
    expect(r.starts, `wait ${wait}: went`).toBeGreaterThan(2);
    expect(r.still, `wait ${wait}: sounds with the lift standing still (frames)`).toEqual([]);
    expect(r.sounds, `wait ${wait}: no more sounds than starts and turns`).toBeLessThanOrEqual(r.starts);
  }
  expect(errors).toEqual([]);
});

/**
 * An arrow, a javelin and a bolt that hit the wall over a lift land on the lift where it is, and ride it: down when the
 * lift goes back down, and up when it lands on the lowered lift and the lift is called up. A quick save and load in
 * between keeps it riding.
 */
test('HO8 (WLD-20): arrows, bolts and javelins that land on a lift ride it up and down, through a quick save', async ({ page }) => {
  test.setTimeout(240_000);
  const errors = collectErrors(page);
  await home(page);
  const out: Record<string, unknown> = {};
  for (const w of ['longbow', 'flint_javelin', 'crossbow']) {
    await liftRoom(page, `Riding ${w}`, { wait: 6, touch: false });
    await start(page);
    const r = await page.evaluate((w) => {
      const p = window.sfm.play;
      const press = () => {
        p.teleport(3.5, 6.5, 0);
        p.face(180, 0);
        p.use(1 / 60);
      };
      const shoot = () => {
        if (w === 'flint_javelin') p.give(w as never);
        p.simulate({ weapon: w as never }, 0.6);
        p.teleport(6.5, 6.5, 0);
        p.face(0, 0.17);
        const n = p.state()!.pickups.length;
        if (w === 'crossbow') p.fire(1 / 60);
        else {
          p.simulate({ fire: true }, 1.2);
          p.simulate({ fire: false }, 1 / 60);
        }
        p.simulate({}, 1);
        return p.state()!.pickups.length - 1 >= n ? p.state()!.pickups.length - 1 : -1;
      };
      const at = (i: number) => ({ lift: p.state()!.lifts[0].pos, z: i < 0 ? null : +p.state()!.pickups[i].z.toFixed(2), taken: i < 0 ? null : p.state()!.pickups[i].taken });
      // 1. The lift up: it lands at 8, then rides down with the lift.
      press();
      p.simulate({}, 1.5);
      const a = shoot();
      const upLanded = at(a);
      p.simulate({}, 9);
      const upAfter = at(a);
      // 2. The lift down: it lands at 0 on the lift, and rides up when the lift is called.
      const b = shoot();
      const downLanded = at(b);
      press();
      p.simulate({}, 1.5);
      const calledUp = at(b);
      // 3. A quick save up there; the lift goes down; a quick load: back up with it, and down again with it.
      const saved = p.quickSave();
      p.simulate({}, 9);
      const beforeLoad = at(b);
      p.quickLoad();
      const loaded = at(b);
      p.simulate({}, 9);
      const loadedAfter = at(b);
      return { upLanded, upAfter, downLanded, calledUp, saved, beforeLoad, loaded, loadedAfter };
    }, w);
    await stop(page);
    out[w] = r;
    const z = (o: { z: number | null }) => o.z;
    expect.soft(z(r.upLanded), `${w}: lands on the lift that is up`).toBeCloseTo(8, 1);
    expect.soft(r.upAfter.lift, `${w}: lift back down`).toBe(0);
    expect.soft(z(r.upAfter), `${w}: rode down with it`).toBeCloseTo(0, 1);
    expect.soft(z(r.downLanded), `${w}: lands on the lift that is down`).toBeCloseTo(0, 1);
    expect.soft(r.calledUp.lift, `${w}: lift called up`).toBe(8);
    expect.soft(z(r.calledUp), `${w}: rode up with it`).toBeCloseTo(8, 1);
    expect.soft(r.saved, `${w}: quick saved`).toBe(true);
    expect.soft(z(r.beforeLoad), `${w}: down again`).toBeCloseTo(0, 1);
    expect.soft(z(r.loaded), `${w}: quick loaded, up with the lift`).toBeCloseTo(8, 1);
    expect.soft(z(r.loadedAfter), `${w}: and down with it again`).toBeCloseTo(0, 1);
  }
  console.log('HO8', JSON.stringify(out));
  expect(errors).toEqual([]);
});

// ------------------------------------------------------------------ the weapon library in an export

/**
 * A web export with three library weapons (a javelin to start with, a scoped rifle and a rotary cannon to pick up),
 * opened from the disk with no network: their pictures are there, the rifle scopes, the javelin flies with its own
 * picture and leaves a javelin to pick up. The other library weapons' pictures are left out: three weapons add well
 * under a megabyte to the same game without them.
 */
test('HO10 (weapon library, export): three library weapons in a web game opened offline', async ({ page, browser }) => {
  test.setTimeout(600_000);
  const out = mkdtempSync(join(tmpdir(), 'sfm-c5-ho-'));
  try {
    await home(page);
    const exportNow = async (name: string): Promise<{ file: string; size: number }> => {
      await page.getByTestId('export-button').click();
      await expect(page.getByTestId('export-dialog')).toBeVisible();
      await page.getByTestId('export-platform-html').click();
      const [download] = await Promise.all([page.waitForEvent('download', { timeout: 300_000 }), page.getByTestId('export-go').click()]);
      const file = join(out, `${name}.html`);
      await download.saveAs(file);
      await page.keyboard.press('Escape');
      return { file, size: readFileSync(file).length };
    };
    await page.evaluate(async () => {
      const sfm = window.sfm;
      await sfm.newProject('Three library weapons', 'empty');
      sfm.createRoom(4, 4, 20, 10, { roomHeight: 24 });
      sfm.placePlayerStart(6, 8, 0);
      sfm.placeThing(22, 11, 'exit');
    });
    const none = await exportNow('none');
    await page.evaluate(() => {
      const sfm = window.sfm;
      sfm.placeThing(8, 8, 'weapon_precision_rifle' as never);
      sfm.placeThing(9, 8, 'weapon_rotary_cannon' as never);
      sfm.setGameSettings({ weapons: { flint_javelin: { start: true, archery: { recover: 100 } } } } as never);
    });
    const three = await exportNow('three');
    console.log('HO10 sizes', none.size, three.size);
    expect(three.size - none.size, 'three library weapons add well under a megabyte').toBeLessThan(1_000_000);
    expect(three.size - none.size, 'but they are in it').toBeGreaterThan(20_000);

    const ctx = await browser.newContext();
    await ctx.setOffline(true);
    const net: string[] = [];
    await ctx.route(/^(https?|wss?|ftp):/, (r) => {
      net.push(r.request().url());
      return r.abort();
    });
    const game = await ctx.newPage();
    const errors = collectErrors(game);
    await game.addInitScript(() => localStorage.setItem('sfm.play.touch', 'off'));
    await game.goto(pathToFileURL(three.file).href);
    await expect(game.getByTestId('title-screen')).toBeVisible({ timeout: 120_000 });
    await game.getByTestId('title-new').click();
    await expect.poll(() => game.evaluate(() => window.sfm.play.state()?.frames ?? 0), { timeout: 60_000 }).toBeGreaterThan(2);
    const r = await game.evaluate(async () => {
      const p = window.sfm.play;
      p.holdTime(true);
      const res: Record<string, unknown> = { start: p.state()!.owned };
      p.teleport(8.5, 8.5);
      p.simulate({}, 0.5);
      p.teleport(9.5, 8.5);
      p.simulate({}, 0.5);
      res.owned = p.state()!.owned;
      for (const w of ['flint_javelin', 'precision_rifle', 'rotary_cannon']) {
        p.simulate({ weapon: w as never }, 0.6);
        for (let i = 0; i < 50 && p.state()!.picturesLoading > 0; i++) await new Promise((ok) => setTimeout(ok, 100));
        const idle = p.simulate({}, 0.3);
        const aim = p.simulate({ aim: true }, 1);
        p.simulate({ aim: false }, 0.5);
        res[w] = { idle: idle.viewFrame, loaded: idle.viewFrameLoaded, aim: aim.viewFrame, zoom: aim.aim.zoom };
      }
      p.simulate({ weapon: 'flint_javelin' as never }, 0.6);
      p.teleport(10.5, 8.5);
      p.face(0, 0.05);
      const pk0 = p.state()!.pickups.length;
      p.simulate({ fire: true }, 1.2);
      p.simulate({ fire: false }, 1 / 60);
      const pics = new Set<string>();
      for (let i = 0; i < 60; i++) for (const f of p.simulate({}, 1 / 30).shotsFlying) if (f.picture) pics.add(f.picture);
      res.thrown = { pics: [...pics], left: p.state()!.pickups.slice(pk0).map((k) => k.type) };
      return res;
    });
    await game.evaluate(() => {
      window.sfm.play.teleport(18.5, 8.5);
      window.sfm.play.face(0, -0.1);
      window.sfm.play.simulate({}, 0);
    });
    await game.screenshot({ path: `${SHOTS}/ho10-export-offline-javelin.png` });
    console.log('HO10', JSON.stringify(r));
    expect(r.owned).toEqual(expect.arrayContaining(['flint_javelin', 'precision_rifle', 'rotary_cannon']));
    for (const w of ['flint_javelin', 'precision_rifle', 'rotary_cannon']) expect((r[w] as { loaded: boolean }).loaded, `${w}: its picture is in the game`).toBe(true);
    expect(r.precision_rifle).toMatchObject({ aim: 'scope' });
    expect((r.precision_rifle as { zoom: number }).zoom).toBeGreaterThan(3);
    expect(r.thrown).toMatchObject({ pics: ['thrown_flint_javelin_0'], left: ['ammo_javelins'] });
    expect(net).toEqual([]);
    expect(errors).toEqual([]);
    await ctx.close();
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});

