/**
 * Controller support (spec 2026-12-10) with a simulated standard controller: the creator's aim assist choices
 * (Game settings → Aiming), the controller's prompts, the pause menu's controller section (aim assist, strength,
 * More controller settings reached with the controller alone, a remapped button working in the game, reset), aim
 * assist seeing an enemy in front, and unplugging. The exported game's side is .agents/controller-check.mjs.
 */
import { expect, test, type Page } from '@playwright/test';
import { collectErrors } from './helpers';

declare global {
  interface Window {
    __pad: { axes: number[]; buttons: { pressed: boolean; touched: boolean; value: number }[] };
    __padOn: boolean;
    __press: (i: number, on: boolean) => void;
  }
}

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
    window.__padOn = true;
    window.__press = (i, on) => (pad.buttons[i] = { pressed: on, touched: on, value: on ? 1 : 0 });
    Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => (window.__padOn ? [pad, null, null, null] : [null, null, null, null]) });
    localStorage.setItem('sfm.padPrompt', 'off');
    localStorage.setItem('sfm.play.touch', 'off');
    localStorage.removeItem('sfm.gamepad');
  });
}

async function tap(page: Page, i: number) {
  await page.evaluate((i) => window.__press(i, true), i);
  await page.waitForTimeout(120);
  await page.evaluate((i) => window.__press(i, false), i);
  await page.waitForTimeout(120);
}

async function arena(page: Page) {
  await page.goto('/');
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
  await page.evaluate(async () => {
    const s = window.sfm;
    await s.newProject('Controller', 'empty');
    s.createRoom(2, 2, 24, 12, { roomHeight: 32 });
    s.placePlayerStart(4, 6, 0);
    s.placeThing(14, 6, 'enemy_zombie');
    s.placeThing(5, 6, 'weapon_shotgun');
  });
  await expect(page.getByTestId('editor')).toBeVisible();
}

test("the creator's aim assist choices are kept with the project", async ({ page }) => {
  const errors = collectErrors(page);
  await withPad(page);
  await arena(page);
  await page.keyboard.press('Control+k');
  await page.getByTestId('command-input').fill('aim assist');
  await page.getByTestId('command-item').first().click();
  await expect(page.getByTestId('gs-controller')).toBeVisible();
  await page.getByTestId('gs-controller-assist').getByText('None in this game').click();
  await expect(page.getByTestId('gs-controller-strength')).toHaveCount(0);
  await page.getByTestId('gs-controller-assist').getByText('Off (players can turn it on)').click();
  await page.getByTestId('gs-controller-strength').fill('70');
  await page.getByTestId('gs-controller-strength').press('Enter');
  expect(await page.evaluate(() => window.sfm.gameSettings().controller)).toMatchObject({ aimAssist: 'optional', strength: 70 });
  expect(errors).toEqual([]);
});

test('a controller: prompts, aim assist, More controller settings with the controller alone, a remapped button, reset', async ({ page }) => {
  const errors = collectErrors(page);
  await withPad(page);
  await arena(page);
  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  await expect(page.getByTestId('play-status')).toBeVisible();
  await expect(page.getByTestId('play-hint')).toContainText('Controller:');
  await expect(page.getByTestId('play-hint')).toContainText('RT shoot');
  // Aim assist sees the zombie in front.
  await page.evaluate(() => window.sfm.play.face(0));
  expect(await page.evaluate(() => window.sfm.play.aimAssist())).not.toBeNull();
  // Start: the pause menu, with the controller's section.
  await tap(page, 9);
  await expect(page.getByTestId('play-menu')).toBeVisible();
  await expect(page.getByTestId('play-pad-status')).toContainText('Test pad');
  await expect(page.getByTestId('play-pad-assist')).toBeChecked();
  // The controller alone: D-pad down to "More controller settings", A opens it.
  for (let i = 0; i < 80; i++) {
    if (await page.evaluate(() => document.activeElement?.getAttribute('data-testid') === 'play-pad-more-open')) break;
    await tap(page, 13);
  }
  await expect(page.getByTestId('play-pad-more-open')).toBeFocused();
  await tap(page, 0);
  await expect(page.getByTestId('play-pad-look-y')).toBeVisible();
  // Next weapon on A (jump takes Y).
  await page.getByTestId('play-pad-button-next').selectOption('0');
  await expect(page.getByTestId('play-pad-button-jump')).toHaveValue('3');
  await tap(page, 9);
  await expect(page.getByTestId('play-menu')).toBeHidden();
  await expect(page.getByTestId('play-hint')).toContainText('A weapon');
  await page.evaluate(() => window.sfm.play.teleport(5.5, 6.5));
  await page.waitForTimeout(400);
  const before = await page.evaluate(() => window.sfm.play.state()!.weapon);
  await tap(page, 0);
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()!.weapon)).not.toBe(before);
  // Unplugged and back.
  await page.evaluate(() => (window.__padOn = false));
  await expect(page.getByTestId('play-message')).toHaveText('Controller disconnected.');
  await page.evaluate(() => (window.__padOn = true));
  await tap(page, 2);
  await expect(page.getByTestId('play-message')).toHaveText('Controller connected.');
  // Reset puts the standard buttons back.
  await tap(page, 9);
  await page.getByTestId('play-pad-more-open').click();
  await page.getByTestId('play-pad-reset').click();
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('sfm.gamepad') ?? '{}').buttons?.next)).toBe(3);
  expect(errors).toEqual([]);
});
