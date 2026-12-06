/**
 * Phase 4: skies, the built-in library, importing pictures, sounds and sprite
 * sheets, texture adjustments, and managing a project's own assets.
 */
import { expect, test, type Page } from '@playwright/test';
import { collectErrors } from './helpers';

const SHOTS = process.env.SFM_SHOTS ?? 'test-results/play-shots';

/** A courtyard open to the sky (inside x 5…22, y 5…12) with a roofed room on its east side. Start at (7, 8) facing east. */
async function courtyard(page: Page, name: string): Promise<void> {
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await page.evaluate(async (name) => {
    const sfm = window.sfm;
    await sfm.newProject(name, 'empty');
    sfm.createRoom(4, 4, 20, 10, { ceiling: 'sky' });
    sfm.placePlayerStart(7, 8, 0);
  }, name);
  await expect(page.getByTestId('editor')).toBeVisible();
}

async function play(page: Page): Promise<void> {
  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  await expect(page.getByTestId('play-view')).toBeVisible();
  await page.evaluate(() => window.sfm.play.holdTime(true));
}

async function stop(page: Page): Promise<void> {
  await page.evaluate(() => window.sfm.play.stop());
  await expect(page.getByTestId('editor')).toBeVisible();
}

// ---------------------------------------------------------------- skies

test('four skies: each looks and lights the open courtyard differently', async ({ page }) => {
  const errors = collectErrors(page);
  await courtyard(page, 'Skies');
  // Old and new maps start with the night sky.
  expect(await page.evaluate(() => window.sfm.getLevel()!.environment.sky)).toBe('night');
  const seen: Record<string, { up: number; ground: number }> = {};
  for (const sky of ['sunny', 'cloudy', 'dusk', 'night'] as const) {
    await page.keyboard.press('Escape');
    await page.getByTestId(`prop-sky-${sky}`).click();
    await expect(page.getByTestId(`prop-sky-${sky}`)).toHaveAttribute('aria-checked', 'true');
    if (sky === 'sunny') await page.getByTestId('prop-sky').screenshot({ path: `${SHOTS}/a-sky-picker.png` });
    const env = await page.evaluate(() => window.sfm.getLevel()!.environment);
    expect(env.sky).toBe(sky);
    await play(page);
    // Look up at the sky, then down at the courtyard floor.
    const up = await page.evaluate(() => {
      window.sfm.play.face(0, 1.2);
      window.sfm.play.simulate({}, 0.05);
      return window.sfm.play.sample().brightness;
    });
    await page.evaluate(() => {
      window.sfm.play.face(0, 0.25);
      window.sfm.play.simulate({}, 0.05);
    });
    await page.screenshot({ path: `${SHOTS}/a-sky-${sky}.png` });
    const ground = await page.evaluate(() => {
      window.sfm.play.face(0, -0.9);
      window.sfm.play.simulate({}, 0.05);
      return window.sfm.play.sample().brightness;
    });
    seen[sky] = { up, ground };
    await stop(page);
  }
  // Brightest to darkest, both the sky itself and the ground it lights.
  expect(seen.sunny.up).toBeGreaterThan(seen.cloudy.up);
  expect(seen.cloudy.up).toBeGreaterThan(seen.dusk.up);
  expect(seen.dusk.up).toBeGreaterThan(seen.night.up);
  expect(seen.sunny.ground).toBeGreaterThan(seen.cloudy.ground);
  expect(seen.cloudy.ground).toBeGreaterThan(seen.night.ground);
  expect(seen.dusk.ground).toBeGreaterThan(seen.night.ground);
  // Night is dark.
  expect(seen.night.up).toBeLessThan(0.08);
  // Choosing a sky is one undo step, and the fog colour follows it.
  const before = await page.evaluate(() => window.sfm.getLevel()!.environment.fogColor);
  await page.keyboard.press('Control+z');
  const env = await page.evaluate(() => window.sfm.getLevel()!.environment);
  expect(env.sky).toBe('dusk');
  expect(env.fogColor).not.toBe(before);
  // Rain still works under any sky.
  await page.evaluate(() => window.sfm.setEnvironment({ rain: true }));
  await play(page);
  await page.evaluate(() => {
    window.sfm.play.face(0, 0.25);
    window.sfm.play.simulate({}, 0.1);
  });
  await page.screenshot({ path: `${SHOTS}/a-sky-dusk-rain.png` });
  await stop(page);
  expect(errors).toEqual([]);
});
