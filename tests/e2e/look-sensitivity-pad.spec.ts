/**
 * LOOKS (owner, 2026-12-11: "look sensitivity doesn't work and you have to move the analog stick left and right to use
 * it and the sensitivity doesn't do anything when adjusted"): with a controller, the pause menu's Look sensitivity
 * changes how fast the right stick turns the view (it only changed the mouse before), and says so.
 */
import { expect, test, type Page } from '@playwright/test';
import { collectErrors } from './helpers';

declare global {
  interface Window {
    __pad: { axes: number[]; buttons: { pressed: boolean; touched: boolean; value: number }[] };
  }
}

test.setTimeout(180_000);

async function withPad(page: Page) {
  await page.addInitScript(() => {
    const pad = {
      id: 'Test pad (STANDARD GAMEPAD)',
      index: 0,
      connected: true,
      mapping: 'standard',
      axes: [0, 0, 0, 0],
      buttons: Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 })),
      timestamp: 0,
    };
    window.__pad = pad;
    Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => [pad, null, null, null] });
    localStorage.setItem('sfm.padPrompt', 'off');
    localStorage.setItem('sfm.play.touch', 'off');
    localStorage.removeItem('sfm.gamepad');
    localStorage.setItem('sfm.play.access', JSON.stringify({ mouse: 50 }));
  });
}

/** Degrees the view turns a second with the right stick held a little to the right (measured over half a second). */
async function stickTurn(page: Page): Promise<number> {
  await expect(page.getByTestId('play-menu')).toBeHidden();
  const yaw = () => page.evaluate(() => window.sfm.play.state()!.yaw);
  const f0 = await page.evaluate(() => window.sfm.play.state()!.frames);
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()!.frames)).toBeGreaterThan(f0 + 3);
  const a = await yaw();
  const t0 = Date.now();
  await page.evaluate(() => (window.__pad.axes[2] = 0.45));
  await page.waitForTimeout(500);
  await page.evaluate(() => (window.__pad.axes[2] = 0));
  const t1 = Date.now();
  const b = await yaw();
  return ((((b - a) % 360) + 360) % 360) / ((t1 - t0) / 1000);
}

test('Look sensitivity in the pause menu turns the controller view faster or slower', async ({ page }) => {
  const errors = collectErrors(page);
  await withPad(page);
  await page.goto('/');
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
  await page.evaluate(async () => {
    const s = window.sfm;
    await s.newProject('Pad look', 'empty');
    s.createRoom(2, 2, 24, 12, { roomHeight: 32 });
    s.placePlayerStart(4, 6, 0);
  });
  await expect(page.getByTestId('editor')).toBeVisible();
  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  await expect(page.getByTestId('play-status')).toBeVisible();
  const slow = await stickTurn(page);
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('play-menu')).toBeVisible();
  await expect(page.getByText('Mouse, controller and touch.')).toBeVisible();
  await page.getByTestId('play-mouse').fill('150');
  await page.getByTestId('play-resume').click();
  const fast = await stickTurn(page);
  console.log(`stick turn: ${slow.toFixed(1)} deg/s at 50%, ${fast.toFixed(1)} deg/s at 150%`);
  expect(slow).toBeGreaterThan(5);
  // Three times the sensitivity: about three times as fast (frame timing in a test browser varies a little).
  expect(fast).toBeGreaterThan(slow * 2.2);
  expect(fast).toBeLessThan(slow * 4);
  expect(errors).toEqual([]);
});
