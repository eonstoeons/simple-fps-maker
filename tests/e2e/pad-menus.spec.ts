/**
 * A game controller in the player's menus (padNav.ts): detected on the title screen, the D-pad moves between the
 * buttons, A presses one, Start pauses the game, the D-pad works the pause menu and B resumes. The controller is a
 * stand-in for navigator.getGamepads (a real one can't be plugged into the test browser).
 */
import { expect, test, type Page } from '@playwright/test';

type Btn = { pressed: boolean; touched: boolean; value: number };
type PadWin = { __pad: { buttons: Btn[]; axes: number[] } };

async function hit(page: Page, i: number): Promise<void> {
  await page.evaluate((i) => ((window as unknown as PadWin).__pad.buttons[i] = { pressed: true, touched: true, value: 1 }), i);
  await page.waitForTimeout(120);
  await page.evaluate((i) => ((window as unknown as PadWin).__pad.buttons[i] = { pressed: false, touched: false, value: 0 }), i);
  await page.waitForTimeout(120);
}

const focused = (page: Page) => page.evaluate(() => (document.activeElement as HTMLElement | null)?.dataset.testid ?? document.activeElement?.textContent ?? '');
const inside = (page: Page, testid: string) => page.evaluate((t) => !!document.activeElement?.closest(`[data-testid="${t}"]`), testid);

test('a controller works the title screen and the pause menu, not just the game', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.addInitScript(() => {
    const pad = {
      id: 'Test Controller (STANDARD GAMEPAD Vendor: 045e Product: 02ea)',
      index: 1,
      connected: true,
      mapping: 'standard',
      timestamp: 0,
      axes: [0, 0, 0, 0],
      buttons: Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 })),
    };
    // A silent device listed first (Windows can list one): the controller in use is the one pressed.
    const ghost = { ...pad, id: 'Virtual Device', index: 0, mapping: '', axes: [0, 0, -1], buttons: Array.from({ length: 8 }, () => ({ pressed: false, touched: false, value: 0 })) };
    (window as unknown as { __pad: typeof pad }).__pad = pad;
    // The "Controller detected" box (split-screen.spec.ts tests it) would pause the game here: off.
    localStorage.setItem('sfm.padPrompt', 'off');
    Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => [ghost, pad, null, null] });
    localStorage.setItem('sfm.play.touch', 'off');
  });
  await page.goto('/');
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
  await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('Pad menus', 'empty');
    sfm.createRoom(4, 4, 20, 10, { roomHeight: 32 });
    sfm.placePlayerStart(6, 8, 0);
  });
  await expect(page.getByTestId('editor')).toBeVisible();
  await page.getByTestId('play-from-title').click();
  await expect(page.getByTestId('title-screen')).toBeVisible();

  // Detected, and the title screen's main button picked.
  await hit(page, 0 + 13); // any press: browsers show a controller only after one
  await expect(page.getByTestId('pad-toast')).toContainText('Controller detected: Test Controller');
  await expect.poll(() => inside(page, 'title-screen')).toBe(true);

  // The D-pad reaches "New game" (title-new), and A presses it.
  let found = false;
  for (let i = 0; i < 12 && !found; i++) {
    if ((await focused(page)) === 'title-new') found = true;
    else await hit(page, 13);
  }
  if (!found)
    for (let i = 0; i < 12 && !found; i++) {
      if ((await focused(page)) === 'title-new') found = true;
      else await hit(page, 12);
    }
  expect(found, 'the D-pad never reached New game').toBe(true);
  await hit(page, 0);
  await expect(page.getByTestId('title-screen')).toHaveCount(0);
  // An episode card or briefing may come first: A goes on.
  for (let i = 0; i < 6 && !(await page.getByTestId('play-canvas').isVisible().catch(() => false)); i++) await hit(page, 0);
  await expect(page.getByTestId('play-canvas')).toBeVisible({ timeout: 20_000 });
  await expect.poll(async () => (await page.evaluate(() => window.sfm.play.state()))?.frames ?? 0).toBeGreaterThan(5);

  // In play the D-pad is the game's (flashlight, weapons): no menu takes it.
  await page.waitForTimeout(600);
  // Start pauses; the D-pad then works the pause menu.
  await hit(page, 9);
  await expect(page.getByTestId('play-menu')).toBeVisible();
  await hit(page, 13);
  await expect.poll(() => inside(page, 'play-menu')).toBe(true);
  const first = await focused(page);
  await hit(page, 13);
  await expect.poll(() => focused(page)).not.toBe(first);
  // B resumes (as Esc does).
  await hit(page, 1);
  await expect(page.getByTestId('play-menu')).toHaveCount(0);
  expect(errors).toEqual([]);
});
