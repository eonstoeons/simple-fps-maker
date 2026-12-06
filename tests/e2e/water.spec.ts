/**
 * Water: a test map with a shallow channel (half of it flowing), a deep pool
 * with an underwater tunnel under a wall to a second pool, and an acid pool.
 * Wading, swimming, breath, drowning, the underwater view and sounds, enemies
 * that swim or stay out, floating items, the editor's Water controls, and
 * water in an exported game.
 */
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { clickCell, collectErrors, problemIds } from './helpers';

const SHOTS = process.env.SFM_SHOTS ?? 'test-results/water-shots';
const sim = (page: Page, controls: Record<string, unknown>, seconds: number) =>
  page.evaluate(([c, s]) => window.sfm.play.simulate(c as never, s as number), [controls, seconds] as const);
const tp = (page: Page, x: number, y: number, angle = 0) =>
  page.evaluate(
    ([x, y, a]) => {
      window.sfm.play.teleport(x, y);
      return window.sfm.play.face(a);
    },
    [x, y, angle] as const,
  );

/**
 * One room (inside x 3…30, y 3…14, ceiling 24) split by a wall at x 18…20. Under
 * the wall, at y 7…8, a flooded tunnel (dug 16 deep, ceiling −8) joins two deep
 * pools: x 13…17, y 4…10 and x 21…23, y 5…10 (things sink in the second). Water
 * is painted as an AI or a creator would: it digs the floor down, so its top is
 * level with the room's floor. A shallow murky channel at x 7…8 runs north to
 * south; from y 9 on it flows south. An acid pool (sewer water, 8 deep) at
 * x 10…12, y 11…13. The start is at (4, 8) facing east; the exit at (28, 8) can
 * only be reached by swimming.
 */
async function waterWorld(page: Page, name: string, extra?: () => void): Promise<void> {
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await page.evaluate(async (name) => {
    const sfm = window.sfm;
    await sfm.newProject(name, 'empty');
    const cells = (x0: number, y0: number, x1: number, y1: number) => {
      const out: { x: number; y: number }[] = [];
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) out.push({ x, y });
      return out;
    };
    sfm.createRoom(2, 2, 30, 14, { roomHeight: 24 });
    sfm.paint([...cells(18, 3, 20, 6), ...cells(18, 9, 20, 14)], 'wall');
    sfm.setWater({ x: 13, y: 4, w: 5, h: 7 }, { depth: 'deep', colour: 'clear' });
    sfm.setWater({ x: 21, y: 5, w: 3, h: 6 }, { depth: 'deep', sink: true });
    // The tunnel: deep water with a low ceiling, so it is full to the top.
    sfm.setWater(cells(18, 7, 20, 8), { depth: 'deep' });
    sfm.select(cells(18, 7, 20, 8));
    sfm.setHeights({ ceilingHeight: -8 });
    sfm.setWater({ x: 7, y: 3, w: 2, h: 12 }, { depth: 'shallow', colour: 'murky' });
    sfm.setWater({ x: 7, y: 9, w: 2, h: 6 }, { current: { dir: 'south', speed: 2 } });
    sfm.setWater({ x: 10, y: 11, w: 3, h: 3 }, { depth: 8, colour: 'sewer', hazard: 'acid' });
    sfm.placePlayerStart(4, 8, 0);
    sfm.placeThing(28, 8, 'exit');
    sfm.placeThing(15, 5, 'pickup_health');
    sfm.placeThing(22, 6, 'pickup_armor');
  }, name);
  if (extra) await page.evaluate(extra);
  await expect(page.getByTestId('editor')).toBeVisible();
}

async function play(page: Page): Promise<void> {
  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  await expect(page.getByTestId('play-view')).toBeVisible();
  await page.evaluate(() => window.sfm.play.holdTime(true));
}

test('water: wading, a current, swimming, breath, drowning, the tunnel, acid, and the sounds', async ({ page }) => {
  const errors = collectErrors(page);
  await waterWorld(page, 'Water Test');
  // The map checker knows swimmers can climb out: the exit beyond the tunnel is reachable.
  expect(await problemIds(page)).not.toContain('unreachable');
  expect(await page.evaluate(() => window.sfm.getWater(15, 7))).toEqual({ depth: 16, color: 'clear' });
  expect(await page.evaluate(() => window.sfm.getWater(11, 12))).toEqual({ depth: 8, color: 'sewer', hazard: 'acid' });
  expect(await page.evaluate(() => window.sfm.getWater(7, 10))).toEqual({ depth: 3, color: 'murky', current: { angle: 90, speed: 2 } });
  // Painting water dug the floor: the pool's bottom is 16 down, the tunnel's ceiling is below the top of the water.
  expect(await page.evaluate(() => window.sfm.getCell(15, 7)?.floorHeight)).toBe(-16);
  expect(await page.evaluate(() => window.sfm.getCell(19, 7))).toMatchObject({ floorHeight: -16, ceilingHeight: -8 });
  await page.screenshot({ path: `${SHOTS}/01-editor-map.png` });

  await play(page);
  // Walking on dry floor, then wading down the still half of the channel: slower, and splashy.
  await tp(page, 4.5, 4.5, 90);
  let s = await sim(page, { forward: 1 }, 0.5);
  const dry = s.y - 4.5;
  expect(s.water.in).toBe(false);
  await tp(page, 7.5, 3.5, 90);
  s = await sim(page, { forward: 1 }, 0.5);
  const wade = s.y - 3.5;
  expect(s.water).toMatchObject({ in: true, deep: false, swimming: false, under: false, color: 'murky' });
  expect(wade / dry).toBeGreaterThan(0.55);
  expect(wade / dry).toBeLessThan(0.8);
  expect(s.audio.recent).toContain('wade');
  await page.screenshot({ path: `${SHOTS}/02-wading.png` });
  // Out of the channel: up its 3-step side, which is more than a normal step.
  await tp(page, 7.5, 5.5, 180);
  s = await sim(page, { forward: 1 }, 0.6);
  expect(s.x).toBeLessThan(6.6);
  expect(s.z).toBe(0);
  expect(s.water.in).toBe(false);

  // The current pushes a player standing still.
  await tp(page, 7.5, 9.5, 0);
  s = await sim(page, {}, 1);
  expect(s.y).toBeGreaterThan(11);
  expect(Math.abs(s.x - 7.5)).toBeLessThan(0.05);

  // Walking off the edge into the deep pool: a splash, and swimming.
  await tp(page, 12.3, 6.5, 0);
  s = await sim(page, { forward: 1 }, 0.6);
  expect(s.audio.recent).toContain('water_in');
  expect(s.water.deep).toBe(true);
  s = await sim(page, { rise: 1 }, 2);
  expect(s.water).toMatchObject({ swimming: true, under: false });
  expect(s.z).toBeCloseTo(-2, 1);
  // The floating health is at the top: swimming over it picks it up.
  expect((await page.evaluate(() => window.sfm.play.state()!.pickups.find((p) => p.type === 'pickup_health')!)).z).toBeGreaterThan(-3);
  await page.screenshot({ path: `${SHOTS}/03-swimming.png` });

  // Underwater: tinted and murky, wobbling, muffled; the breath runs down.
  await tp(page, 15.5, 7.5, 0);
  s = await sim(page, {}, 0.2);
  expect(s.water).toMatchObject({ under: true, muffled: true, color: 'clear' });
  const view = await page.evaluate(() => window.sfm.play.sample());
  expect(view.center[2]).toBeGreaterThan(view.center[0] + 10);
  await page.screenshot({ path: `${SHOTS}/04-underwater.png` });
  s = await sim(page, {}, 6);
  expect(s.water.breath).toBeGreaterThan(5);
  expect(s.water.breath).toBeLessThan(7);
  await expect(page.getByTestId('play-breath')).toBeVisible();
  expect(s.audio.recent).toContain('bubbles');
  // Out of breath: drowning, 10 a second.
  const before = s.health;
  s = await sim(page, {}, 7);
  expect(s.water.breath).toBe(0);
  expect(s.health).toBeLessThanOrEqual(before - 10);
  expect(s.health).toBeGreaterThanOrEqual(before - 20);
  expect(s.audio.recent).toContain('drown');
  await expect(page.getByTestId('play-breath')).toHaveClass(/low/);
  await page.screenshot({ path: `${SHOTS}/05-drowning.png` });
  // Up for air: a gasp, and the breath comes back.
  s = await sim(page, { rise: 1 }, 2);
  expect(s.water.under).toBe(false);
  expect(s.water.muffled).toBe(false);
  expect(s.audio.recent).toContain('gasp');
  s = await sim(page, { rise: 1 }, 3);
  expect(s.water.breath).toBe(12);
  await expect(page.getByTestId('play-breath')).toBeHidden();

  // The tunnel under the wall: along the bottom into the other pool, then up and out.
  await tp(page, 17.5, 7.5, 0);
  s = await sim(page, { forward: 1 }, 2.5);
  expect(s.x).toBeGreaterThan(21);
  expect(s.water.under).toBe(true);
  s = await sim(page, { forward: 1, rise: 1 }, 3);
  expect(s.x).toBeGreaterThan(24);
  expect(s.z).toBe(0);
  expect(s.water.in).toBe(false);
  expect(s.audio.recent).toContain('water_out');
  // Things sink in this pool: the armor lies on the bottom.
  expect((await page.evaluate(() => window.sfm.play.state()!.pickups.find((p) => p.type === 'pickup_armor')!)).z).toBe(-16);

  // The acid pool burns while the player is in it.
  await tp(page, 11.5, 12.5, 0);
  const healthy = (await sim(page, {}, 0)).health;
  s = await sim(page, { rise: 1 }, 2.2);
  expect(s.hazard).toBe('acid');
  expect(s.health).toBeLessThan(healthy);
  expect(s.water.color).toBe('sewer');
  await page.screenshot({ path: `${SHOTS}/06-acid.png` });
  expect(errors).toEqual([]);
});

test('water: swimmers follow the player in, the others stay out', async ({ page }) => {
  const errors = collectErrors(page);
  await waterWorld(page, 'Water Enemies', () => {
    window.sfm.placeThing(10, 6, 'enemy_zombie');
    window.sfm.placeThing(10, 9, 'enemy_hound');
    // Gentle bites, so the player lives through the test.
    window.sfm.setGameSettings({ enemies: { hound: { damage: 1 }, zombie: { damage: 1 } } });
  });
  await play(page);
  await tp(page, 15.5, 7.5, 180);
  await sim(page, { rise: 1 }, 1.5);
  await page.evaluate(() => window.sfm.play.wakeAll());
  const s = await sim(page, { rise: 1 }, 4);
  const zombie = s.enemies.find((e) => e.type === 'zombie')!;
  const hound = s.enemies.find((e) => e.type === 'hound')!;
  // The zombie cannot swim: it waits at the edge.
  expect(zombie.x).toBeLessThan(13);
  expect(zombie.z).toBe(0);
  // The hound swims: in the pool, up near the player, not on the bottom.
  expect(hound.x).toBeGreaterThan(12.6);
  expect(hound.z).toBeGreaterThan(-12);
  await page.screenshot({ path: `${SHOTS}/07-enemies.png` });
  expect(errors).toEqual([]);
});

test('water: the editor Water controls, undo, and the map', async ({ page }) => {
  const errors = collectErrors(page);
  await waterWorld(page, 'Water Editor');
  await page.evaluate(() => window.sfm.setTool('select'));
  await clickCell(page, 5, 12);
  const panel = page.getByTestId('prop-water');
  await expect(panel).toBeVisible();
  await expect(page.getByTestId('prop-water-kind').getByText('Dry', { exact: true })).toHaveAttribute('aria-checked', 'true');
  await page.getByTestId('prop-water-kind').getByText('Deep', { exact: true }).click();
  expect(await page.evaluate(() => window.sfm.getWater(5, 12))).toEqual({ depth: 16, color: 'clear' });
  expect(await page.evaluate(() => window.sfm.getCell(5, 12)?.floorHeight)).toBe(-16);
  await page.getByTestId('prop-water-color').getByText('Blood', { exact: true }).click();
  await page.getByTestId('prop-water-hazard').getByText('Acid', { exact: true }).click();
  await page.getByTestId('prop-water-current').getByText('North', { exact: true }).click();
  await expect(page.getByTestId('prop-water-current-speed')).toBeVisible();
  await page.getByTestId('prop-water-sink').dispatchEvent('click');
  expect(await page.evaluate(() => window.sfm.getWater(5, 12))).toEqual({
    depth: 16,
    color: 'blood',
    hazard: 'acid',
    current: { angle: 270, speed: 2 },
    sink: true,
  });
  await panel.screenshot({ path: `${SHOTS}/08-water-panel.png` });
  // Shallow again keeps the colour; Dry drains it; undo brings it back.
  await page.getByTestId('prop-water-kind').getByText('Shallow', { exact: true }).click();
  expect(await page.evaluate(() => window.sfm.getWater(5, 12))).toMatchObject({ depth: 3, color: 'blood' });
  expect(await page.evaluate(() => window.sfm.getCell(5, 12)?.floorHeight)).toBe(-3);
  await page.getByTestId('prop-water-kind').getByText('Dry', { exact: true }).click();
  expect(await page.evaluate(() => window.sfm.getWater(5, 12))).toBeNull();
  expect(await page.evaluate(() => window.sfm.getCell(5, 12)?.floorHeight)).toBe(0);
  await page.evaluate(() => window.sfm.undo());
  expect(await page.evaluate(() => window.sfm.getWater(5, 12))).toMatchObject({ depth: 3, color: 'blood' });
  // Draining by script.
  expect(await page.evaluate(() => window.sfm.setWater([{ x: 5, y: 12 }], null))).toBe(true);
  expect(await page.evaluate(() => window.sfm.getWater(5, 12))).toBeNull();
  await page.getByTestId('map-canvas').screenshot({ path: `${SHOTS}/09-map.png` });
  expect(errors).toEqual([]);
});

test('water: an exported game has it', async ({ browser }) => {
  test.setTimeout(120_000);
  const out = resolve('test-results/exports');
  mkdirSync(out, { recursive: true });
  const ctx = await browser.newContext({ acceptDownloads: true });
  const page = await ctx.newPage();
  await page.goto(pathToFileURL(resolve('release/Simple FPS Maker.html')).href);
  await expect(page.getByTestId('home')).toBeVisible();
  await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('Wet Export', 'empty');
    sfm.createRoom(2, 2, 16, 10, { roomHeight: 24 });
    sfm.setWater({ x: 8, y: 4, w: 4, h: 5 }, { depth: 'deep', colour: 'blood' });
    sfm.placePlayerStart(4, 7, 0);
    sfm.placeThing(15, 7, 'exit');
  });
  await expect(page.getByTestId('editor')).toBeVisible();
  await page.getByTestId('export-button').click();
  await page.getByTestId('export-platform-html').click();
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByTestId('export-go').click()]);
  const file = resolve(out, 'Wet Export.html');
  await download.saveAs(file);

  const game = await ctx.newPage();
  const errors = collectErrors(game);
  await game.goto(pathToFileURL(file).href);
  await game.getByTestId('title-new').click();
  await expect.poll(() => game.evaluate(() => window.sfm.play.state()?.frames ?? 0)).toBeGreaterThan(2);
  const s = await game.evaluate(() => {
    const p = window.sfm.play;
    p.holdTime(true);
    p.teleport(9.5, 6.5);
    p.face(0);
    return p.simulate({}, 0.3);
  });
  expect(s.water).toMatchObject({ in: true, deep: true, swimming: true, under: true, color: 'blood' });
  await game.screenshot({ path: `${SHOTS}/10-exported.png` });
  expect(errors).toEqual([]);
  await ctx.close();
});
