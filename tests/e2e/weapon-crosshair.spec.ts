/**
 * WPN-18 / WPN-23: no weapon may hide what the player aims at. Every non-melee weapon (the game's own and the
 * library's) in a room with plain magenta walls and nothing else in view: the share of the crosshair area (a box 8 %
 * of the screen's height across, around the middle) that is not magenta, held and aimed. The crosshair alone covers
 * about a quarter of it; iron sights reach into the lower half. Before the fix a red-dot lens, a hand or a held
 * crossbow's magazine covered all of it (0.96 to 1 aimed, 0.62 to 0.99 held).
 */
import { expect, test } from '@playwright/test';

test('no weapon hides the crosshair, held or aimed', async ({ page }) => {
  test.setTimeout(600_000);
  await page.addInitScript(() => {
    const w = window as unknown as { __gl: { ctx: WebGL2RenderingContext[] } };
    w.__gl = { ctx: [] };
    const gc = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, opts?: unknown) {
      const c = (gc as (t: string, o?: unknown) => RenderingContext | null).call(this, type, opts);
      if (type === 'webgl2' && c && !w.__gl.ctx.includes(c as WebGL2RenderingContext)) w.__gl.ctx.push(c as WebGL2RenderingContext);
      return c;
    } as typeof gc;
  });
  await page.addInitScript(() => localStorage.setItem('sfm.play.touch', 'off'));
  await page.goto('/');
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
  await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('Crosshair cover', 'empty');
    const rows = Array.from({ length: 16 }, () => Array.from({ length: 16 }, () => '#ff00ff'));
    const tex = await sfm.addArt('plain magenta', 'texture', rows, 'wall');
    if (!tex) throw new Error(JSON.stringify(sfm.lastError()));
    sfm.createRoom(4, 4, 30, 12, { roomHeight: 24, wall: tex });
    sfm.selectRoom(10, 9);
    sfm.setLight(100);
    sfm.setEnvironment({ fogDensity: 0 } as never);
    sfm.placePlayerStart(6, 10, 0);
    sfm.setGameSettings({
      aim: { mode: 'hold' },
      player: { startAmmo: { bullets: 300, shells: 60, heavy: 60, cells: 300, rockets: 30, grenades: 30, arrows: 60, bolts: 40 } },
    } as never);
  });
  await expect(page.getByTestId('editor')).toBeVisible();
  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  await expect(page.getByTestId('play-view')).toBeVisible();
  const ids = await page.evaluate(() => {
    const melee = new Set(window.sfm.weapons({ kind: 'melee' }).map((w) => w.id));
    const own = Object.keys(window.sfm.gameSettings().weapons).filter((w) => !['knife', 'axe'].includes(w));
    return [...own, ...window.sfm.weapons().filter((w) => !melee.has(w.id)).map((w) => w.id)];
  });
  expect(ids.length).toBeGreaterThan(100);
  const res = await page.evaluate(async (ids) => {
    const p = window.sfm.play;
    p.holdTime(true);
    const gl = (window as unknown as { __gl: { ctx: WebGL2RenderingContext[] } }).__gl.ctx.at(-1)!;
    const cover = (s: () => void): number => {
      s();
      const W = gl.drawingBufferWidth;
      const H = gl.drawingBufferHeight;
      const r = Math.round(H * 0.04);
      const px = new Uint8Array(4 * (2 * r) * (2 * r));
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.readPixels(Math.round(W / 2) - r, Math.round(H / 2) - r, 2 * r, 2 * r, gl.RGBA, gl.UNSIGNED_BYTE, px);
      let off = 0;
      for (let i = 0; i < px.length; i += 4) if (!(px[i] > px[i + 1] + 40 && px[i + 2] > px[i + 1] + 40)) off++;
      return Math.round((off / (px.length / 4)) * 100) / 100;
    };
    const out: Record<string, { held: number; aimed: number; frame: string | null }> = {};
    for (const w of ids) {
      p.give(w as never);
      p.simulate({ weapon: w as never }, 0.6);
      for (let i = 0; i < 60 && p.state()!.picturesLoading > 0; i++) await new Promise((ok) => setTimeout(ok, 50));
      p.teleport(6.5, 10.5);
      p.face(0, 0);
      const held = cover(() => p.simulate({}, 0.8));
      let frame: string | null = null;
      const aimed = cover(() => {
        frame = p.simulate({ aim: true }, 1).viewFrame;
      });
      p.simulate({ aim: false }, 0.6);
      out[w] = { held, aimed, frame };
    }
    return out;
  }, ids);
  // The fixed ones, by name, so a lost picture or renamed weapon shows here and not as a silent pass.
  for (const w of ['military_rifle', 'auto_grenade', 'military_smg', 'throwing_darts', 'blowgun', 'scifi_sniper', 'repeater', 'huntxbow', 'energy_pistol'])
    expect(res[w], w).toBeTruthy();
  const hiding = Object.entries(res)
    .filter(([, r]) => r.aimed >= 0.9 || r.held >= 0.6)
    .map(([w, r]) => `${w}: held ${r.held}, aimed ${r.aimed} (${r.frame})`);
  expect(hiding).toEqual([]);
});
