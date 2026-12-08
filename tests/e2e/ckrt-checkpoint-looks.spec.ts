/**
 * QA2-9 (owner checkpoint spec 5.7 and 11.6): a checkpoint looks like part of the place, in every theme, and can be
 * found in the dark before it is reached. One dark room per look, built in the theme's textures, a checkpoint four
 * cells ahead of the player: the game picks the theme's look; the checkpoint stands out of the dark unlit (a dim glow)
 * and brighter once reached. The pictures are kept in test-results/checkpoint-looks for people to look at.
 */
import { mkdirSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { collectErrors } from './helpers';

const SHOTS = 'test-results/checkpoint-looks';

/** Keep every WebGL2 context the page makes, to read the screen back. */
const INSTRUMENT = () => {
  const w = window as unknown as { __gl: WebGL2RenderingContext[] };
  w.__gl = [];
  const gc = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, opts?: unknown) {
    const c = (gc as (t: string, o?: unknown) => RenderingContext | null).call(this, type, opts);
    if (type === 'webgl2' && c && !w.__gl.includes(c as WebGL2RenderingContext)) w.__gl.push(c as WebGL2RenderingContext);
    return c;
  } as typeof gc;
};

/** The look, and textures of that theme (built-in texture packs). */
const LOOKS = [
  { look: 'military', wall: 'wall_bunker', floor: 'floor_metal', ceiling: 'ceil_bunker' },
  { look: 'fantasy', wall: 'wall_castle', floor: 'floor_sandstone', ceiling: 'ceil_temple' },
  { look: 'scifi', wall: 'wall_scifi', floor: 'floor_scifi', ceiling: 'ceil_scifi' },
  { look: 'horror', wall: 'wall_hospital', floor: 'floor_tile', ceiling: 'ceil_blood' },
  { look: 'wild', wall: 'wall_logs', floor: 'floor_grass', ceiling: 'sky' },
  { look: 'default', wall: 'wall_brick', floor: 'floor_wood', ceiling: 'ceil_panels' },
] as const;

/** Draw a frame and read the screen back: average brightness (0..1) of the middle (where the checkpoint is) and of the left edge. */
async function brightness(page: Page): Promise<{ middle: number; side: number }> {
  return page.evaluate(() => {
    window.sfm.play.simulate({}, 0.05);
    const gl = (window as unknown as { __gl: WebGL2RenderingContext[] }).__gl.at(-1)!;
    const c = gl.canvas as HTMLCanvasElement;
    const px = new Uint8Array(c.width * c.height * 4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.readPixels(0, 0, c.width, c.height, gl.RGBA, gl.UNSIGNED_BYTE, px);
    // (readPixels rows start at the bottom: y 25%..55% from the bottom is just under the middle of the screen.)
    const box = (x0: number, x1: number) => {
      let sum = 0;
      let n = 0;
      for (let y = Math.floor(c.height * 0.25); y < c.height * 0.55; y++)
        for (let x = Math.floor(c.width * x0); x < c.width * x1; x++) {
          const i = (y * c.width + x) * 4;
          sum += (px[i] + px[i + 1] + px[i + 2]) / 3;
          n++;
        }
      return sum / n / 255;
    };
    return { middle: box(0.44, 0.56), side: box(0.02, 0.14) };
  });
}

test.beforeAll(() => mkdirSync(SHOTS, { recursive: true }));

for (const t of LOOKS) {
  test(`checkpoint look in play: ${t.look}, found in the dark before it is reached, brighter once reached`, async ({ page }) => {
    const errors = collectErrors(page);
    await page.addInitScript(INSTRUMENT);
    await page.goto('/');
    await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
    await page.evaluate(async (t) => {
      localStorage.setItem('sfm.play.touch', 'off');
      const sfm = window.sfm;
      await sfm.newProject(`Checkpoint look ${t.look}`, 'empty');
      sfm.createRoom(4, 4, 24, 10, { wall: t.wall, floor: t.floor, ceiling: t.ceiling, roomHeight: 24 });
      sfm.selectRoom(10, 8);
      sfm.setLight(8);
      sfm.select([]);
      sfm.placePlayerStart(6, 8, 0);
      sfm.placeThing(10, 8, 'checkpoint');
      sfm.placeThing(26, 12, 'exit');
    }, t);
    expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
    await page.evaluate(() => window.sfm.play.holdTime(true));
    await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0), { timeout: 60_000 }).toBeGreaterThan(2);

    const cp = await page.evaluate(() => window.sfm.play.state()!.checkpoints[0]);
    expect({ look: cp.look, lit: cp.lit }).toEqual({ look: t.look, lit: false });

    // Unlit, in a dark room: it stands out (a dim glow), not lost in the dark.
    await page.evaluate(() => window.sfm.play.teleport(6.5, 8.5));
    const dark = await brightness(page);
    await page.getByTestId('play-canvas').screenshot({ path: `${SHOTS}/${t.look}-unlit.png` });
    expect(dark.middle, `${t.look}: the unlit checkpoint is brighter than the dark room around it`).toBeGreaterThan(dark.side + 0.02);

    // Reached, then seen again from the same place: lit, and brighter than before.
    await page.evaluate(() => {
      window.sfm.play.teleport(10.5, 8.5);
      window.sfm.play.simulate({}, 0.2);
      window.sfm.play.teleport(6.5, 8.5);
    });
    expect(await page.evaluate(() => window.sfm.play.state()!.checkpoints[0].lit)).toBe(true);
    const lit = await brightness(page);
    await page.getByTestId('play-canvas').screenshot({ path: `${SHOTS}/${t.look}-lit.png` });
    expect(lit.middle, `${t.look}: brighter once reached`).toBeGreaterThan(dark.middle + 0.01);
    expect(errors()).toEqual([]);
  });
}
