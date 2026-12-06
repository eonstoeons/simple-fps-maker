/**
 * UX round: the way back from a play-test is near the top of the pause menu; toasts
 * sit at the top, clear of the Problems panel; Export warns about a last map with no
 * exit and says how big the game will be; the save status explains itself.
 */
import { expect, test } from '@playwright/test';
import { collectErrors, dragCells } from './helpers';

const SHOTS = process.env.SFM_SHOTS ?? 'test-results/play-shots';

test('play-test: "Back to the editor" is right under Resume in the pause menu', async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await page.evaluate(async () => {
    await window.sfm.newProject('Pause', 'starter-room');
  });
  await expect(page.getByTestId('editor')).toBeVisible();
  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  await expect(page.getByTestId('play-view')).toBeVisible();
  await page.keyboard.press('Escape');
  const menu = page.getByTestId('play-menu');
  await expect(menu).toBeVisible();
  const buttons = await menu.locator('> button').evaluateAll((els) => els.map((e) => e.getAttribute('data-testid')));
  expect(buttons.slice(0, 2)).toEqual(['play-resume', 'play-exit']);
  await expect(page.getByTestId('play-exit')).toBeInViewport();
  await page.screenshot({ path: `${SHOTS}/u-pause-menu.png` });
  await page.getByTestId('play-exit').click();
  await expect(page.getByTestId('editor')).toBeVisible();
  expect(errors).toEqual([]);
});

test('export: a last map with no exit is a warning, the size is shown first; toasts sit at the top', async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('No exit', 'empty');
    sfm.createRoom(2, 2, 10, 8);
    sfm.placePlayerStart(4, 5, 0);
  });
  await expect(page.getByTestId('editor')).toBeVisible();
  // The save status says what "Unsaved" means.
  await expect(page.getByTestId('save-status')).toHaveAttribute('data-tip', /recovery copy/);
  await page.getByTestId('export-button').click();
  await expect(page.getByTestId('export-dialog')).toBeVisible();
  await expect(page.getByTestId('export-problems')).toContainText('can never finish the game');
  await expect(page.getByTestId('export-problems')).not.toContainText('Everything looks ready');
  await expect(page.getByTestId('export-size')).toContainText(/about [\d.]+ MB/);
  await page.getByTestId('export-dialog').screenshot({ path: `${SHOTS}/u-export-checks.png` });
  await page.keyboard.press('Escape');
  await page.evaluate(() => window.sfm.placeThing(8, 5, 'exit'));
  await page.getByTestId('export-button').click();
  await expect(page.getByTestId('export-problems')).toContainText('Everything looks ready');
  await page.keyboard.press('Escape');

  // A toast appears near the top of the window, and the same message does not stack up.
  await page.keyboard.press('Control+s');
  await page.keyboard.press('Control+s');
  const toasts = page.getByTestId('toasts');
  await expect(toasts.locator('.toast').first()).toBeVisible();
  const box = await toasts.boundingBox();
  expect(box!.y).toBeLessThan(200);
  const texts = await toasts.locator('.toast').allTextContents();
  expect(new Set(texts).size).toBe(texts.length);
  expect(errors).toEqual([]);
});

test('home: one click starts a ready-to-play game; the AI card explains and copies a prompt', async ({ page, context }) => {
  const errors = collectErrors(page);
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await expect(page.getByTestId('home-quick')).toBeVisible();
  await page.getByTestId('home-ai').locator('summary').click();
  await expect(page.getByTestId('home-ai-prompt')).toContainText('window.sfm');
  await page.getByTestId('home-ai-copy').click();
  await expect(page.getByTestId('home-ai-copy')).toContainText('Copied');
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain('sfm.buildLevel');
  await page.getByTestId('home').screenshot({ path: `${SHOTS}/u-home.png` });
  await page.getByTestId('quick-scifi').click();
  await expect(page.getByTestId('editor')).toBeVisible();
  expect(await page.evaluate(() => window.sfm.getProject()!.name)).toBe('Sci-fi game');
  expect(await page.evaluate(() => window.sfm.problems())).toEqual([]);
  expect(errors).toEqual([]);
});

test('Room tool: a style gives the room its look, light and furniture, and the walkway stays clear', async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await page.evaluate(async () => {
    await window.sfm.newProject('Styled', 'empty');
  });
  await expect(page.getByTestId('editor')).toBeVisible();
  await page.keyboard.press('r');
  await page.getByTestId('opt-room-style').selectOption('lab');
  await dragCells(page, [4, 4], [15, 12]);
  const floor = await page.evaluate(() => window.sfm.getLevel()!.floors[0]);
  const inside = floor.cells[8 * floor.width + 9];
  expect(inside.floor).toBe('floor_lab');
  expect(floor.cells[4 * floor.width + 9].wall).toBe('wall_lab');
  const decos = floor.things.filter((t) => t.type === 'decoration');
  expect(decos.length).toBeGreaterThanOrEqual(4);
  expect(decos.map((t) => t.props.art)).toContain('deco_workbench');
  await page.screenshot({ path: `${SHOTS}/u-room-style.png` });
  // One undo takes the whole room away, furniture and all.
  await page.keyboard.press('Control+z');
  expect(await page.evaluate(() => window.sfm.getLevel()!.floors[0].things.length)).toBe(0);
  // Back to a plain room: no furniture.
  await page.getByTestId('opt-room-style').selectOption('');
  await dragCells(page, [20, 4], [28, 10]);
  expect(await page.evaluate(() => window.sfm.getLevel()!.floors[0].things.length)).toBe(0);
  expect(errors).toEqual([]);
});

test('Ctrl+K finds a command by what you type; ? shows the keys', async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await page.evaluate(async () => {
    await window.sfm.newProject('Keys', 'starter-room');
  });
  await expect(page.getByTestId('editor')).toBeVisible();
  // "zombie" + Enter: the Place Object tool with the zombie.
  await page.keyboard.press('Control+k');
  await expect(page.getByTestId('command-palette')).toBeVisible();
  await page.getByTestId('command-input').fill('zombie');
  await expect(page.getByTestId('command-item').first()).toContainText('Zombie');
  await page.getByTestId('command-palette').screenshot({ path: `${SHOTS}/u-commands.png` });
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('command-palette')).toHaveCount(0);
  await expect(page.locator('[data-tool="thing"]')).toHaveAttribute('aria-pressed', 'true');
  // Words people use: "gloves" finds the Hands settings.
  await page.getByTestId('open-commands').click();
  await page.getByTestId('command-input').fill('gloves');
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('gs-hands-preview')).toBeVisible();
  await page.keyboard.press('Escape');
  // A room style by name, with the arrow keys.
  await page.keyboard.press('Control+k');
  await page.getByTestId('command-input').fill('lab room');
  await expect(page.getByTestId('command-item').first()).toContainText('Laboratory');
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('opt-room-style')).toHaveValue('lab');
  // Nothing matches: it says so.
  await page.keyboard.press('Control+k');
  await page.getByTestId('command-input').fill('xyzzy');
  await expect(page.getByTestId('command-list')).toContainText('Nothing matches');
  await page.keyboard.press('Escape');
  // ? opens the list of keys.
  await page.keyboard.press('Shift+Slash');
  await expect(page.getByTestId('settings-dialog')).toContainText('Find a command');
  expect(errors).toEqual([]);
});

test('Settings → Show: just the basics hides the rarely needed tabs, and Everything brings them back', async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await page.evaluate(async () => {
    await window.sfm.newProject('Basics', 'starter-room');
  });
  await expect(page.getByTestId('editor')).toBeVisible();
  await expect(page.getByTestId('tab-campaigns')).toBeVisible();
  await page.getByTestId('open-settings').click();
  await page.getByTestId('settings-basics').getByText('Just the basics').click();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('tab-campaigns')).toHaveCount(0);
  await expect(page.getByTestId('bottom-panel').getByRole('tab', { name: 'Debug' })).toHaveCount(0);
  await page.evaluate(() => window.sfm.select([]));
  await page.getByTestId('open-game-settings').click();
  await expect(page.getByTestId('gs-basics-note')).toBeVisible();
  const tabs = page.getByTestId('game-settings-tabs');
  await expect(tabs.getByText('Hands')).toBeVisible();
  await expect(tabs.getByText('Looks')).toHaveCount(0);
  await page.getByTestId('game-settings').screenshot({ path: `${SHOTS}/u-basics.png` });
  // The note's button shows every tab again; it is remembered for next time.
  await page.getByTestId('gs-basics-note').getByRole('button').click();
  await expect(tabs.getByText('Looks')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('tab-campaigns')).toBeVisible();
  expect(errors).toEqual([]);
});
